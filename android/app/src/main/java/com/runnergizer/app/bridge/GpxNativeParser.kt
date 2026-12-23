package com.runnergizer.app.bridge

import android.util.Xml
import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import java.io.InputStream
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 대용량(3~10MB+) 삼성헬스/가민/스트라바 GPX 파일을 안드로이드 네이티브(XmlPullParser 스트리밍)로
 * 초고속 파싱해 가벼운 workout JSON으로 변환합니다.
 * WebView JS 문자열 크기 제한이나 메모리 부족 없이 풀마라톤 GPX도 0.2초 내에 처리합니다.
 */
object GpxNativeParser {

    private val DATE_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd")
    private val TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    private data class RawPt(
        val lat: Double,
        val lng: Double,
        val ele: Double,
        val hasEle: Boolean,
        val tMs: Long,
        val hr: Int,
        val cad: Int
    )

    private data class TrkPt(
        val lat: Double,
        val lng: Double,
        val ele: Double,
        val hasEle: Boolean,
        val tMs: Long,
        val hr: Int,
        val cad: Int,
        val cumDistM: Double
    )

    fun parseGpxStreamToWorkoutJson(input: InputStream, fileName: String): String {
        val parser = Xml.newPullParser()
        parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false)
        parser.setInput(input, "UTF-8")

        var trackName = ""
        val rawPts = ArrayList<RawPt>(4096)

        var inTrkPt = false
        var lat = Double.NaN
        var lng = Double.NaN
        var ele = 0.0
        var hasEle = false
        var tMs = -1L
        var hr = 0
        var cad = 0
        var currentTag = ""
        var startMs = -1L

        var eventType = parser.eventType
        while (eventType != XmlPullParser.END_DOCUMENT) {
            when (eventType) {
                XmlPullParser.START_TAG -> {
                    val tag = parser.name.substringAfterLast(':').lowercase()
                    currentTag = tag
                    if (tag == "trkpt" || tag == "rtept") {
                        inTrkPt = true
                        lat = parser.getAttributeValue(null, "lat")?.toDoubleOrNull() ?: Double.NaN
                        lng = parser.getAttributeValue(null, "lon")?.toDoubleOrNull() ?: Double.NaN
                        ele = 0.0
                        hasEle = false
                        tMs = -1L
                        hr = 0
                        cad = 0
                    }
                }
                XmlPullParser.TEXT -> {
                    val text = parser.text?.trim() ?: ""
                    if (text.isNotEmpty()) {
                        if (!inTrkPt && currentTag == "name" && trackName.isEmpty()) {
                            trackName = text
                        } else if (inTrkPt) {
                            when (currentTag) {
                                "ele" -> {
                                    text.toDoubleOrNull()?.let {
                                        ele = it
                                        hasEle = true
                                    }
                                }
                                "time" -> {
                                    parseIsoToMillis(text)?.let { tMs = it }
                                }
                                "hr", "heartrate" -> {
                                    val v = text.toDoubleOrNull()?.roundToInt() ?: 0
                                    if (v in 35..230) hr = v
                                }
                                "cad", "cadence", "runcadence" -> {
                                    var v = text.toDoubleOrNull()?.roundToInt() ?: 0
                                    if (v in 40..240) {
                                        if (v < 120) v *= 2
                                        cad = v
                                    }
                                }
                            }
                        }
                    }
                }
                XmlPullParser.END_TAG -> {
                    val tag = parser.name.substringAfterLast(':').lowercase()
                    if (tag == "trkpt" || tag == "rtept") {
                        if (!lat.isNaN() && !lng.isNaN()) {
                            if (startMs < 0L && tMs > 0L) startMs = tMs
                            val resolvedMs = if (tMs > 0L) tMs else if (startMs > 0L) startMs + rawPts.size * 1000L else rawPts.size * 1000L
                            rawPts.add(RawPt(lat, lng, ele, hasEle, resolvedMs, hr, cad))
                        }
                        inTrkPt = false
                    }
                    currentTag = ""
                }
            }
            eventType = parser.next()
        }

        if (rawPts.size < 2) {
            return JSONObject().apply {
                put("ok", false)
                put("error", "GPX 파일에 GPS 경로 포인트가 부족합니다.")
            }.toString()
        }

        // 0. 실제 GPS 좌표 기준 3D 거리 산출 (좌표 평균 스무딩은 산악·커브 코스 거리를 ~2% 깎아먹으므로 원본 좌표 + 명백한 GPS 튐만 제거)
        val n = rawPts.size
        val pts = ArrayList<TrkPt>(n)
        var totalDistM = 0.0
        pts.add(TrkPt(rawPts[0].lat, rawPts[0].lng, rawPts[0].ele, rawPts[0].hasEle, rawPts[0].tMs, rawPts[0].hr, rawPts[0].cad, 0.0))
        for (i in 1 until n) {
            val dtSec = ((rawPts[i].tMs - rawPts[i - 1].tMs) / 1000.0).coerceAtLeast(0.0)
            val horizM = haversineMeters(rawPts[i - 1].lat, rawPts[i - 1].lng, rawPts[i].lat, rawPts[i].lng)
            val dEle = if (rawPts[i].hasEle && rawPts[i - 1].hasEle) (rawPts[i].ele - rawPts[i - 1].ele).coerceIn(-20.0, 20.0) else 0.0
            val seg = sqrt(horizM * horizM + dEle * dEle)
            val isJump = seg >= 1500.0 || (dtSec > 0.0 && dtSec <= 10.0 && (seg / dtSec) > 25.0)
            if (!isJump) {
                totalDistM += seg
            }
            val r = rawPts[i]
            pts.add(TrkPt(r.lat, r.lng, r.ele, r.hasEle, r.tMs, r.hr, r.cad, totalDistM))
        }

        // 1. 확실한 장시간 정지(20초 이상 완전 정지 < 0.15 m/s, 또는 30초 이상 기록 공백 중 제자리 정지 < 15m)만 제외
        //    GPS 신호가 잠시 끊긴 뒤 이동해 나온 구간(segM >= 15m)은 달린 시간으로 유지!
        val firstMs = pts.first().tMs
        val elapsedSec = ((pts.last().tMs - firstMs) / 1000.0).roundToInt().coerceAtLeast(60)
        val isSegMoving = BooleanArray(n) { true }
        isSegMoving[0] = false
        var lowRunStart = -1
        var lowRunMs = 0L
        for (i in 1 until n) {
            val dtMs = pts[i].tMs - pts[i - 1].tMs
            val segM = pts[i].cumDistM - pts[i - 1].cumDistM
            if (dtMs <= 0L) {
                isSegMoving[i] = false
                continue
            }
            if (dtMs > 30_000L) {
                if (lowRunStart >= 1 && lowRunMs < 20_000L) {
                    for (k in lowRunStart until i) isSegMoving[k] = true
                }
                lowRunStart = -1
                lowRunMs = 0L
                // 제자리에 멈춰 있었던 공백(< 15m)만 정지로 제외, 이동한 공백은 유지
                isSegMoving[i] = segM >= 15.0
                continue
            }
            val v = segM / (dtMs / 1000.0)
            if (v < 0.15) {
                if (lowRunStart < 0) lowRunStart = i
                lowRunMs += dtMs
                isSegMoving[i] = false
            } else {
                if (lowRunStart >= 1 && lowRunMs < 20_000L) {
                    for (k in lowRunStart until i) isSegMoving[k] = true
                }
                lowRunStart = -1
                lowRunMs = 0L
                isSegMoving[i] = true
            }
        }
        if (lowRunStart >= 1 && lowRunMs < 20_000L) {
            for (k in lowRunStart until n) isSegMoving[k] = true
        }

        var movingMs = 0L
        for (i in 1 until n) {
            if (isSegMoving[i]) {
                val dtMs = pts[i].tMs - pts[i - 1].tMs
                if (dtMs > 0L) movingMs += dtMs
            }
        }
        val movingSec = (movingMs / 1000.0).roundToInt()
        val durationSec = if (movingSec >= 60 && movingSec >= (elapsedSec * 0.6).toInt()) movingSec else elapsedSec

        // 2. 누적 상승고도 계산 (일시정지 구간 GPS 드리프트 제외 + 거리 기반 ~40m 이동평균 + 히스테리시스 -> GPS 노이즈 뻥튀기 방지!)
        val movingElePts = ArrayList<TrkPt>(n)
        for (i in 0 until n) {
            if (pts[i].hasEle && (i == 0 || isSegMoving[i])) {
                movingElePts.add(pts[i])
            }
        }
        val elePts = if (movingElePts.size >= 4) movingElePts else pts.filter { it.hasEle }
        var eleGain = 0.0
        if (elePts.size >= 4) {
            val minE = elePts.minOf { it.ele }
            val maxE = elePts.maxOf { it.ele }
            val eleSpan = maxE - minE
            if (eleSpan >= 0.8) {
                val halfRadiusM = if (eleSpan < 15.0) 25.0 else 20.0
                val smoothed = DoubleArray(elePts.size)
                var lo = 0
                var hi = 0
                var winSum = 0.0
                for (i in elePts.indices) {
                    val d = elePts[i].cumDistM
                    while (hi < elePts.size && elePts[hi].cumDistM <= d + halfRadiusM) {
                        winSum += elePts[hi].ele
                        hi++
                    }
                    while (lo < i && elePts[lo].cumDistM < d - halfRadiusM) {
                        winSum -= elePts[lo].ele
                        lo++
                    }
                    val cnt = (hi - lo).coerceAtLeast(1)
                    smoothed[i] = winSum / cnt
                }
                val threshold = when {
                    eleSpan < 15.0 -> 1.8
                    eleSpan < 50.0 -> 2.8
                    else -> 3.5
                }
                var refEle = smoothed[0]
                for (i in 1 until smoothed.size) {
                    val diff = smoothed[i] - refEle
                    if (diff >= threshold && diff < 30.0) {
                        eleGain += diff
                        refEle = smoothed[i]
                    } else if (diff <= -threshold) {
                        refEle = smoothed[i]
                    }
                }
            }
        }

        // 3. 평균/최대 심박 & 케이던스 (GPX에 포함된 경우)
        val hrList = pts.map { it.hr }.filter { it > 35 }
        val avgHr = if (hrList.isNotEmpty()) hrList.average().roundToInt() else 0
        val maxHr = if (hrList.isNotEmpty()) hrList.max() else 0
        val cadList = pts.map { it.cad }.filter { it > 40 }
        val cadence = if (cadList.isNotEmpty()) cadList.average().roundToInt() else 0

        // 4. 정밀 1km 스플릿 (일시정지 제외 순수 이동 시간 + 선형 보간 + 구간 고도차)
        val splits = JSONArray()
        var nextKm = 1
        var splitStartIdx = 0
        var splitStartEle = pts.first().ele
        var splitActiveSec = 0.0

        for (i in 1 until pts.size) {
            val prev = pts[i - 1]
            val curr = pts[i]
            val segM = curr.cumDistM - prev.cumDistM
            val dtSec = ((curr.tMs - prev.tMs) / 1000.0).coerceAtLeast(0.0)
            val isMoving = isSegMoving[i]

            var consumedDt = 0.0
            while (curr.cumDistM >= nextKm * 1000.0 && nextKm <= 60) {
                val targetM = nextKm * 1000.0
                val frac = if (segM > 0.01) ((targetM - prev.cumDistM) / segM).coerceIn(0.0, 1.0) else 1.0
                val dtPart = if (isMoving) dtSec * frac else 0.0
                val splitSec = (splitActiveSec + (dtPart - consumedDt)).roundToInt().coerceIn(150, 960)
                val crossEle = prev.ele + (curr.ele - prev.ele) * frac
                val eleDiff = (crossEle - splitStartEle).roundToInt()

                var hrSum = 0
                var hrCnt = 0
                for (k in splitStartIdx..i) {
                    if (pts[k].hr > 35) {
                        hrSum += pts[k].hr
                        hrCnt++
                    }
                }
                val splitHr = if (hrCnt > 0) (hrSum.toDouble() / hrCnt).roundToInt() else avgHr

                splits.put(
                    JSONObject().apply {
                        put("km", nextKm)
                        put("distKm", 1.0)
                        put("paceSec", splitSec)
                        put("hr", splitHr)
                        put("eleDiff", eleDiff)
                    }
                )
                splitStartIdx = i
                splitStartEle = crossEle
                consumedDt = dtPart
                splitActiveSec = 0.0
                nextKm++
            }
            if (isMoving) {
                splitActiveSec += (dtSec - consumedDt)
            }
        }

        // 마지막 1km 미만 잔여 구간(>= 50m) 포함 (예: 5.36km의 6번 구간 0.36km)
        val remM = totalDistM - (nextKm - 1) * 1000.0
        if (remM >= 50.0 && splitActiveSec >= 10.0) {
            val remKm = remM / 1000.0
            val paceSec = (splitActiveSec / remKm).roundToInt().coerceIn(150, 960)
            val eleDiff = (pts.last().ele - splitStartEle).roundToInt()
            var hrSum = 0
            var hrCnt = 0
            for (k in splitStartIdx until pts.size) {
                if (pts[k].hr > 35) {
                    hrSum += pts[k].hr
                    hrCnt++
                }
            }
            val splitHr = if (hrCnt > 0) (hrSum.toDouble() / hrCnt).roundToInt() else avgHr
            splits.put(
                JSONObject().apply {
                    put("km", nextKm)
                    put("distKm", (remKm * 100.0).roundToInt() / 100.0)
                    put("paceSec", paceSec)
                    put("hr", splitHr)
                    put("eleDiff", eleDiff)
                }
            )
        }

        // 5. WebView 릴스/지도 렌더링용 320pt 다운샘플링 + 순간 페이스 포함
        val gpsTrack = JSONArray()
        val routeArray = JSONArray()
        val maxPts = 320
        val step = if (pts.size > maxPts) (pts.size - 1).toDouble() / (maxPts - 1).toDouble() else 1.0
        val count = minOf(maxPts, pts.size)
        for (i in 0 until count) {
            val srcIdx = (i * step).roundToInt().coerceIn(0, pts.lastIndex)
            val pt = pts[srcIdx]
            val winLo = (srcIdx - 12).coerceAtLeast(0)
            val winHi = (srcIdx + 12).coerceAtMost(pts.lastIndex)
            val winDistKm = (pts[winHi].cumDistM - pts[winLo].cumDistM) / 1000.0
            val winTimeSec = (pts[winHi].tMs - pts[winLo].tMs) / 1000.0
            val localPace = if (winDistKm > 0.02 && winTimeSec > 3.0) {
                (winTimeSec / winDistKm).roundToInt().coerceIn(150, 900)
            } else 0

            val ptLat = (pt.lat * 1_000_000.0).roundToInt() / 1_000_000.0
            val ptLng = (pt.lng * 1_000_000.0).roundToInt() / 1_000_000.0
            gpsTrack.put(
                JSONObject().apply {
                    put("lat", ptLat)
                    put("lng", ptLng)
                    put("ele", (pt.ele * 10.0).roundToInt() / 10.0)
                    put("t", ((pt.tMs - firstMs) / 1000L).toInt().coerceAtLeast(0))
                    if (pt.hr > 35) put("hr", pt.hr)
                    if (localPace > 0) put("paceSec", localPace)
                }
            )
            routeArray.put(JSONArray().put(ptLat).put(ptLng))
        }

        val totalDistKm = ((totalDistM / 1000.0).coerceAtLeast(0.1) * 100.0).roundToInt() / 100.0
        val avgPaceSec = (durationSec / totalDistKm).roundToInt().coerceIn(150, 1200)
        val resolvedStartMs = if (startMs > 0L) startMs else parseFileNameDateMillis(fileName)
        val startInst = if (resolvedStartMs > 0L) Instant.ofEpochMilli(resolvedStartMs) else Instant.now()
        val zonedStart = startInst.atZone(ZoneId.systemDefault())
        val rawTitle = trackName.ifBlank { fileName }.replace(Regex("\\.gpx$", RegexOption.IGNORE_CASE), "").trim()
        val isRawTimestamp = Regex("^\\d{8}[_-]?\\d{4,6}$").matches(rawTitle)
        val title = if (rawTitle.isBlank() || isRawTimestamp) {
            "${zonedStart.monthValue}월 ${zonedStart.dayOfMonth}일 야외 러닝"
        } else {
            rawTitle
        }
        // 심박·운동시간·상승고도를 반영한 칼로리 추정 (GPX에 칼로리 필드가 없을 때 단순 거리×65 과소평가 보정)
        val estCalories = if (avgHr > 60) {
            val durMin = durationSec / 60.0
            val hrKcal = ((-55.0969 + 0.6309 * avgHr + 0.1988 * 72.0 + 0.2017 * 35.0) / 4.184) * durMin
            val climbBonus = eleGain * 0.45
            maxOf(hrKcal + climbBonus, totalDistKm * 72.0 + climbBonus).roundToInt()
        } else {
            (totalDistKm * 72.0 + eleGain * 0.45).roundToInt()
        }

        val workout = JSONObject().apply {
            put("id", "gpx_${startInst.epochSecond}_${(totalDistKm * 100).roundToInt()}")
            put("date", DATE_FMT.format(zonedStart))
            put("startTime", TIME_FMT.format(zonedStart))
            put("time", TIME_FMT.format(zonedStart))
            put("title", title)
            put("location", "GPS 야외 코스")
            put("source", "gpx")
            put("sourceName", "GPX 파일")
            put("distance", totalDistKm)
            put("distanceKm", totalDistKm)
            put("gpxRawDistKm", totalDistKm)
            put("durationSec", durationSec)
            put("duration", durationSec)
            put("avgPaceSec", avgPaceSec)
            put("avgHr", avgHr)
            put("maxHr", maxHr)
            put("cadence", cadence)
            put("elevationGain", eleGain.roundToInt())
            put("elevation", eleGain.roundToInt())
            put("calories", estCalories)
            put("splits", splits)
            put("gpsTrack", gpsTrack)
            put("route", routeArray)
        }

        return JSONObject().apply {
            put("ok", true)
            put("nativeGpx", true)
            put("rawPointCount", pts.size)
            put("workout", workout)
        }.toString()
    }

    private fun parseIsoToMillis(text: String): Long? {
        val clean = text.trim()
        return try {
            Instant.parse(clean).toEpochMilli()
        } catch (_: Exception) {
            try {
                // +0900 (콜론 없는 오프셋) -> +09:00 보정
                val normalized = clean.replace(Regex("([+-]\\d{2})(\\d{2})$"), "$1:$2")
                java.time.OffsetDateTime.parse(normalized).toInstant().toEpochMilli()
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun parseFileNameDateMillis(fileName: String): Long {
        val m = Regex("(\\d{4})(\\d{2})(\\d{2})[_-](\\d{2})(\\d{2})(\\d{2})").find(fileName) ?: return -1L
        return try {
            val ldt = java.time.LocalDateTime.of(
                m.groupValues[1].toInt(),
                m.groupValues[2].toInt(),
                m.groupValues[3].toInt(),
                m.groupValues[4].toInt(),
                m.groupValues[5].toInt(),
                m.groupValues[6].toInt()
            )
            ldt.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        } catch (_: Exception) {
            -1L
        }
    }

    private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLon / 2) * sin(dLon / 2)
        return r * 2.0 * atan2(sqrt(a), sqrt(1.0 - a))
    }
}
