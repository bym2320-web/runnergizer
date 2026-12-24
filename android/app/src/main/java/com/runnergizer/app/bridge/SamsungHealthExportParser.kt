package com.runnergizer.app.bridge

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * 삼성헬스 공식 [설정 -> 개인 데이터 다운로드] 폴더 파서.
 * 폴더 안의 com.samsung.shealth.exercise.*.csv (1년치 전체 러닝 기록)와
 * jsons/com.samsung.shealth.exercise/.../*location_data.json (실제 뛴 GPS 경로)을
 * 한 번에 매칭해 초경량 연간 결산(Wrapped) JSON으로 변환합니다.
 */
object SamsungHealthExportParser {

    private val DATE_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd")
    private val TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    private data class DocEntry(
        val docId: String,
        val name: String,
        val size: Long
    )

    fun parseExportFolderToYearlyJson(
        resolver: ContentResolver,
        treeUri: Uri,
        targetYear: Int
    ): String {
        val rootDocId = try {
            DocumentsContract.getTreeDocumentId(treeUri)
        } catch (e: Exception) {
            return errorJson("선택한 삼성헬스 폴더를 열 수 없습니다: ${e.message}")
        }

        val csvFiles = mutableListOf<DocEntry>()
        val jsonMap = HashMap<String, String>(512) // fileName(lowercase) -> docId
        scanFolderRecursive(resolver, treeUri, rootDocId, depth = 0, csvFiles = csvFiles, jsonMap = jsonMap)

        if (csvFiles.isEmpty()) {
            return errorJson(
                "선택한 폴더에서 삼성헬스 운동 기록 파일(com.samsung.shealth.exercise...csv)을 찾지 못했어요. " +
                    "삼성헬스 → 설정 → 개인 데이터 다운로드로 생성된 폴더를 선택해 주세요."
            )
        }

        // 가장 큰/최신 exercise CSV 파일 우선 선택 (보통 1개)
        val mainCsv = csvFiles.maxByOrNull { it.size } ?: csvFiles.first()
        val csvUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, mainCsv.docId)

        val runsArr = JSONArray()
        val seenKeys = HashSet<String>()
        var totalKm = 0.0
        var totalDurSec = 0L
        var totalEleM = 0.0
        var totalCal = 0L
        var realGpsCount = 0
        var totalParsedRows = 0

        try {
            resolver.openInputStream(csvUri)?.use { stream ->
                BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { reader ->
                    var headerCols: List<String>? = null
                    var line: String? = null
                    var lineNo = 0
                    while (true) {
                        line = reader.readLine() ?: break
                        lineNo++
                        val raw = line.trim()
                        if (raw.isEmpty()) continue
                        val cols = parseCsvLine(raw)
                        if (headerCols == null) {
                            // 삼성헬스 CSV 1행은 메타("com.samsung.shealth.exercise,1,1,..."), 2행이 실제 헤더
                            val hasExerciseHeader = cols.any { c ->
                                val lc = c.lowercase()
                                lc.endsWith("exercise_type") || lc == "exercise_type" ||
                                    lc.endsWith("start_time") || lc == "start_time"
                            }
                            if (hasExerciseHeader) {
                                headerCols = cols.map { it.trim().lowercase() }
                            }
                            continue
                        }

                        val h = headerCols!!
                        val idxType = findCol(h, "exercise_type")
                        val idxStart = findCol(h, "start_time")
                        val idxOffset = findCol(h, "time_offset")
                        val idxDur = findCol(h, "duration")
                        val idxDist = findCol(h, "distance")
                        val idxCal = findCol(h, "calorie")
                        val idxEle = findCol(h, "altitude_gain", "elevation_gain")
                        val idxLocJson = findCol(h, "location_data")
                        val idxUuid = findCol(h, "datauuid")

                        if (idxType < 0 || idxStart < 0 || idxDist < 0) continue
                        val typeVal = cols.getOrNull(idxType)?.trim()?.toDoubleOrNull()?.toInt() ?: -1
                        // 삼성헬스 러닝 코드: 1002(달리기), 1003(트레드밀 달리기)
                        if (typeVal != 1002 && typeVal != 1003) continue
                        totalParsedRows++

                        val startRaw = cols.getOrNull(idxStart)?.trim() ?: ""
                        val offsetRaw = if (idxOffset >= 0) cols.getOrNull(idxOffset)?.trim() ?: "" else ""
                        val zoned = parseSamsungDateTime(startRaw, offsetRaw) ?: continue
                        if (targetYear in 2020..2035 && zoned.year != targetYear) continue

                        val distRaw = cols.getOrNull(idxDist)?.trim()?.toDoubleOrNull() ?: 0.0
                        // 삼성헬스 CSV distance는 미터(m) 단위
                        val distM = if (distRaw > 100.0) distRaw else distRaw * 1000.0
                        if (distM < 100.0) continue
                        val distKm = (floor((distM / 1000.0 + 1e-6) * 100.0) / 100.0).coerceAtLeast(0.1)

                        val durRaw = if (idxDur >= 0) cols.getOrNull(idxDur)?.trim()?.toDoubleOrNull() ?: 0.0 else 0.0
                        // 삼성헬스 CSV duration은 밀리초(ms) 단위
                        val durSec = when {
                            durRaw > 100_000.0 -> (durRaw / 1000.0).roundToInt().toLong()
                            durRaw >= 60.0 -> durRaw.roundToInt().toLong()
                            else -> (distKm * 360.0).roundToInt().toLong()
                        }.coerceAtLeast(60L)

                        val calVal = if (idxCal >= 0) cols.getOrNull(idxCal)?.trim()?.toDoubleOrNull()?.roundToInt() ?: 0 else 0
                        val finalCal = if (calVal > 10) calVal else (distKm * 65.0).roundToInt()
                        val eleVal = if (idxEle >= 0) cols.getOrNull(idxEle)?.trim()?.toDoubleOrNull()?.coerceAtLeast(0.0) ?: 0.0 else 0.0
                        val uuid = if (idxUuid >= 0) cols.getOrNull(idxUuid)?.trim().orEmpty() else ""

                        val dateStr = DATE_FMT.format(zoned)
                        val timeStr = TIME_FMT.format(zoned)
                        val dedupKey = if (uuid.isNotEmpty()) "sh_$uuid" else "${dateStr}_${timeStr}_${(distKm * 10).roundToInt()}"
                        if (!seenKeys.add(dedupKey)) continue

                        // 실제 GPS 경로 JSON 파일 매칭 (location_data 컬럼 -> jsons/com.samsung.shealth.exercise/...)
                        val locFileName = if (idxLocJson >= 0) cols.getOrNull(idxLocJson)?.trim().orEmpty() else ""
                        var miniRoute: JSONArray? = null
                        if (locFileName.isNotEmpty()) {
                            val baseName = locFileName.substringAfterLast('/').lowercase()
                            val docId = jsonMap[baseName]
                                ?: if (uuid.isNotEmpty()) jsonMap["${uuid.lowercase()}.location_data.json"] else null
                            if (docId != null) {
                                miniRoute = parseSamsungLocationJsonToMiniRoute(resolver, treeUri, docId)
                                if (miniRoute != null && miniRoute.length() >= 2) {
                                    realGpsCount++
                                }
                            }
                        }

                        totalKm += distKm
                        totalDurSec += durSec
                        totalEleM += eleVal
                        totalCal += finalCal

                        runsArr.put(
                            JSONObject().apply {
                                put("id", dedupKey)
                                put("date", dateStr)
                                put("time", timeStr)
                                put("distKm", distKm)
                                put("durationSec", durSec.toInt())
                                put("eleM", eleVal.roundToInt())
                                put("calories", finalCal)
                                put("hasRealGps", miniRoute != null && miniRoute.length() >= 2)
                                if (miniRoute != null) put("miniRoute", miniRoute)
                            }
                        )
                    }
                }
            }
        } catch (e: Exception) {
            return errorJson("삼성헬스 CSV 분석 중 오류가 발생했습니다: ${e.message}")
        }

        if (runsArr.length() == 0) {
            return errorJson(
                "${targetYear}년 삼성헬스 달리기 기록을 찾지 못했어요. (전체 러닝 행 ${totalParsedRows}건 확인)"
            )
        }

        return JSONObject().apply {
            put("ok", true)
            put("native", true)
            put("source", "samsung_export")
            put("year", targetYear)
            put("historyPermissionGranted", true)
            put("partial30DaysOnly", false)
            put("totalRuns", runsArr.length())
            put("realGpsCount", realGpsCount)
            put("totalKm", (totalKm * 10.0).roundToInt() / 10.0)
            put("totalDurationSec", totalDurSec)
            put("totalElevationM", totalEleM.roundToInt())
            put("totalCalories", totalCal)
            put("runs", runsArr)
        }.toString()
    }

    private fun scanFolderRecursive(
        resolver: ContentResolver,
        treeUri: Uri,
        parentDocId: String,
        depth: Int,
        csvFiles: MutableList<DocEntry>,
        jsonMap: MutableMap<String, String>
    ) {
        if (depth > 4) return
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
        val subDirs = mutableListOf<Pair<String, String>>()
        try {
            resolver.query(
                childrenUri,
                arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_SIZE
                ),
                null,
                null,
                null
            )?.use { cursor ->
                val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                val sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                while (cursor.moveToNext()) {
                    val cid = if (idIdx >= 0) cursor.getString(idIdx) else null
                    val cname = if (nameIdx >= 0) cursor.getString(nameIdx) else null
                    val cmime = if (mimeIdx >= 0) cursor.getString(mimeIdx) else null
                    val csize = if (sizeIdx >= 0) cursor.getLong(sizeIdx) else 0L
                    if (cid.isNullOrBlank() || cname.isNullOrBlank()) continue
                    val lc = cname.lowercase()
                    if (cmime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        // 필요한 폴더만 탐색해 대용량 삼성헬스 백업 폴더도 1~2초 만에 초고속 스캔!
                        val shouldEnter = when (depth) {
                            0 -> lc.startsWith("samsunghealth") || lc == "jsons" || lc.contains("exercise")
                            1 -> lc == "jsons" || lc.contains("exercise") || lc.length <= 2
                            else -> lc.contains("exercise") || lc.length <= 2
                        }
                        if (shouldEnter) {
                            subDirs.add(cid to cname)
                        }
                    } else {
                        if (lc.contains("shealth.exercise.") && lc.endsWith(".csv")) {
                            csvFiles.add(DocEntry(cid, cname, csize))
                        } else if (lc.endsWith(".json") && (lc.contains("location_data") || depth >= 2)) {
                            jsonMap[lc] = cid
                        }
                    }
                }
            }
        } catch (_: Exception) {}

        for ((dirId, _) in subDirs) {
            scanFolderRecursive(resolver, treeUri, dirId, depth + 1, csvFiles, jsonMap)
        }
    }

    private fun parseSamsungLocationJsonToMiniRoute(
        resolver: ContentResolver,
        treeUri: Uri,
        docId: String
    ): JSONArray? {
        return try {
            val uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
            val text = resolver.openInputStream(uri)?.use { stream ->
                stream.readBytes().toString(StandardCharsets.UTF_8)
            } ?: return null
            val arr = JSONArray(text)
            if (arr.length() < 4) return null

            val lats = DoubleArray(arr.length())
            val lngs = DoubleArray(arr.length())
            var validCount = 0
            var minLat = Double.POSITIVE_INFINITY
            var maxLat = Double.NEGATIVE_INFINITY
            var minLng = Double.POSITIVE_INFINITY
            var maxLng = Double.NEGATIVE_INFINITY

            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val lat = obj.optDouble("latitude", Double.NaN)
                val lng = obj.optDouble("longitude", Double.NaN)
                if (lat.isNaN() || lng.isNaN() || (kotlin.math.abs(lat) < 0.0001 && kotlin.math.abs(lng) < 0.0001)) {
                    continue
                }
                lats[validCount] = lat
                lngs[validCount] = lng
                if (lat < minLat) minLat = lat
                if (lat > maxLat) maxLat = lat
                if (lng < minLng) minLng = lng
                if (lng > maxLng) maxLng = lng
                validCount++
            }
            if (validCount < 4) return null

            val latSpan = (maxLat - minLat).coerceAtLeast(0.0002)
            val cosLat = cos(Math.toRadians((minLat + maxLat) / 2.0)).coerceAtLeast(0.2)
            val lngSpan = ((maxLng - minLng) * cosLat).coerceAtLeast(0.0002)
            val maxSpan = maxOf(latSpan, lngSpan)
            val ox = (maxSpan - lngSpan) / 2.0
            val oy = (maxSpan - latSpan) / 2.0

            val maxPts = 32
            val step = if (validCount > maxPts) (validCount - 1).toDouble() / (maxPts - 1).toDouble() else 1.0
            val cnt = minOf(maxPts, validCount)
            val out = JSONArray()
            for (k in 0 until cnt) {
                val idx = (k * step).roundToInt().coerceIn(0, validCount - 1)
                val nx = (((lngs[idx] - minLng) * cosLat + ox) / maxSpan).coerceIn(0.0, 1.0)
                val ny = (((maxLat - lats[idx]) + oy) / maxSpan).coerceIn(0.0, 1.0)
                out.put(JSONArray().put((nx * 1000.0).roundToInt() / 1000.0).put((ny * 1000.0).roundToInt() / 1000.0))
            }
            out
        } catch (_: Exception) {
            null
        }
    }

    private fun findCol(headers: List<String>, vararg suffixes: String): Int {
        for (suf in suffixes) {
            val exact = headers.indexOfFirst { it == suf || it.endsWith(".$suf") }
            if (exact >= 0) return exact
        }
        return -1
    }

    private fun parseSamsungDateTime(raw: String, offsetRaw: String): java.time.ZonedDateTime? {
        if (raw.isBlank()) return null
        val zone = ZoneId.systemDefault()
        // 1) Epoch millis 숫자 형태
        val asLong = raw.toLongOrNull()
        if (asLong != null && asLong > 1_000_000_000_000L) {
            return Instant.ofEpochMilli(asLong).atZone(zone)
        }
        // 2) "yyyy-MM-dd HH:mm:ss.SSS" (삼성헬스 CSV 표준: UTC 기준 저장 + time_offset = "UTC+0900")
        val clean = raw.replace('T', ' ').substringBefore('Z').trim()
        val ldt = try {
            val parts = clean.split('.', limit = 2)[0]
            LocalDateTime.parse(parts, DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"))
        } catch (_: Exception) {
            try {
                LocalDateTime.parse(clean.take(16), DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))
            } catch (_: Exception) {
                return null
            }
        }
        val mOff = Regex("([+-])(\\d{2}):?(\\d{2})").find(offsetRaw)
        return if (mOff != null) {
            val sign = if (mOff.groupValues[1] == "-") -1 else 1
            val h = mOff.groupValues[2].toIntOrNull() ?: 0
            val m = mOff.groupValues[3].toIntOrNull() ?: 0
            val off = ZoneOffset.ofTotalSeconds(sign * (h * 3600 + m * 60))
            // 삼성헬스 CSV의 start_time은 UTC 시각이며 time_offset을 더해 로컬 시각으로 복원
            ldt.atOffset(ZoneOffset.UTC).atZoneSameInstant(off)
        } else {
            ldt.atZone(zone)
        }
    }

    private fun parseCsvLine(line: String): List<String> {
        val out = ArrayList<String>(48)
        val cur = StringBuilder()
        var inQuote = false
        var i = 0
        while (i < line.length) {
            val ch = line[i]
            if (ch == '"') {
                if (inQuote && i + 1 < line.length && line[i + 1] == '"') {
                    cur.append('"')
                    i++
                } else {
                    inQuote = !inQuote
                }
            } else if (ch == ',' && !inQuote) {
                out.add(cur.toString())
                cur.setLength(0)
            } else {
                cur.append(ch)
            }
            i++
        }
        out.add(cur.toString())
        return out
    }

    private fun errorJson(msg: String): String {
        return JSONObject().apply {
            put("ok", false)
            put("native", true)
            put("error", msg)
        }.toString()
    }
}
