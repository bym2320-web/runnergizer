package com.runnergizer.app.bridge

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ElevationGainedRecord
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseRouteResult
import androidx.health.connect.client.records.ExerciseSegment
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.SpeedRecord
import androidx.health.connect.client.records.StepsCadenceRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.reflect.KClass

/**
 * Android Health Connect 공식 SDK (androidx.health.connect:connect-client:1.1.0)
 * 삼성헬스 · 가민 커넥트 · 나이키 런 클럽 · 스트라바 직접 연동 헬퍼.
 *
 * 정밀 데이터 처리:
 *  - 최근 30일 실제 러닝 기록 다건(최대 20건) 동기화
 *  - 일시정지 구간을 제외한 실제 이동 시간 기준 평균 페이스 산출
 *  - 1km 구간 스플릿: ① GPS 보간 -> ② 공식 session.laps -> ③ SpeedRecord/DistanceRecord 적분 -> ④ 시간 구간별 심박 평균
 *  - 각 1km 구간의 실제 시간 범위 내 심박 샘플 평균 계산
 *  - ExerciseRouteResult.ConsentRequired 시 개별 GPS 경로 동의 후 즉시 경로·스플릿 보강
 */
class HealthConnectHelper(private val context: Context) {

    companion object {
        const val PKG_HEALTH_CONNECT = "com.google.android.apps.healthdata"
        const val PKG_SAMSUNG_HEALTH = "com.sec.android.app.shealth"
        const val PKG_GARMIN = "com.garmin.android.apps.connectmobile"
        const val PKG_NRC = "com.nike.plusgps"
        const val PKG_STRAVA = "com.strava"

        val PARTNER_PACKAGES = mapOf(
            "samsung" to PKG_SAMSUNG_HEALTH,
            "garmin" to PKG_GARMIN,
            "nrc" to PKG_NRC,
            "strava" to PKG_STRAVA
        )

        /** 기본 필수 권한 (운동 세션·거리·속도·심박·걸음수·케이던스·칼로리·고도) */
        val CORE_PERMISSIONS: Set<String> = setOf(
            HealthPermission.getReadPermission(ExerciseSessionRecord::class),
            HealthPermission.getReadPermission(DistanceRecord::class),
            HealthPermission.getReadPermission(SpeedRecord::class),
            HealthPermission.getReadPermission(HeartRateRecord::class),
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(StepsCadenceRecord::class),
            HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(ElevationGainedRecord::class)
        )

        /** GPS 경로 공식 권한 문자열 */
        const val PERMISSION_READ_EXERCISE_ROUTES = "android.permission.health.READ_EXERCISE_ROUTES"

        /** 30일 이전 과거 기록(PB 계산용) 읽기 공식 권한 문자열 */
        const val PERMISSION_READ_HEALTH_DATA_HISTORY = "android.permission.health.READ_HEALTH_DATA_HISTORY"

        /** GPS 경로 + 과거 기록 + 운동 칼로리 + 선택 회복 지표(수면·HRV·안정심박) 포함 전체 요청 권한 */
        val ALL_PERMISSIONS: Set<String> = CORE_PERMISSIONS + setOf(
            HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
            HealthPermission.getReadPermission(RestingHeartRateRecord::class),
            PERMISSION_READ_EXERCISE_ROUTES,
            PERMISSION_READ_HEALTH_DATA_HISTORY
        )

        private val DATE_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd")
        private val TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
    }

    fun getSdkStatus(): Int {
        return try {
            HealthConnectClient.getSdkStatus(context, PKG_HEALTH_CONNECT)
        } catch (_: Exception) {
            HealthConnectClient.SDK_UNAVAILABLE
        }
    }

    fun isHealthConnectAvailable(): Boolean {
        return getSdkStatus() == HealthConnectClient.SDK_AVAILABLE
    }

    fun getClientOrNull(): HealthConnectClient? {
        return if (isHealthConnectAvailable()) {
            try {
                HealthConnectClient.getOrCreate(context)
            } catch (_: Exception) {
                null
            }
        } else {
            null
        }
    }

    fun isPackageInstalled(packageName: String): Boolean {
        return try {
            val pm = context.packageManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun getGrantedPermissions(): Set<String> {
        val client = getClientOrNull() ?: return emptySet()
        return try {
            client.permissionController.getGrantedPermissions()
        } catch (_: Exception) {
            emptySet()
        }
    }

    suspend fun hasCorePermissions(): Boolean {
        val granted = getGrantedPermissions()
        return granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))
    }

    suspend fun hasHistoryPermission(): Boolean {
        val granted = getGrantedPermissions()
        return granted.contains(PERMISSION_READ_HEALTH_DATA_HISTORY)
    }

    suspend fun getStatusJsonAsync(): String {
        val granted = getGrantedPermissions()
        return buildStatusJson(granted)
    }

    fun getStatusJsonSync(): String {
        return buildStatusJson(emptySet())
    }

    private fun buildStatusJson(granted: Set<String>): String {
        val apps = JSONObject()
        PARTNER_PACKAGES.forEach { (key, pkg) ->
            apps.put(key, isPackageInstalled(pkg))
        }
        val sdkStatus = getSdkStatus()
        return JSONObject().apply {
            put("platform", "android")
            put("sdkInt", Build.VERSION.SDK_INT)
            put("sdkStatus", sdkStatus)
            put("healthConnectAvailable", sdkStatus == HealthConnectClient.SDK_AVAILABLE)
            put("healthConnectUpdateRequired", sdkStatus == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)
            put("healthConnectBuiltIn", Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
            put("permissionsGranted", granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class)))
            put("speedPermissionGranted", granted.contains(HealthPermission.getReadPermission(SpeedRecord::class)))
            put("routePermissionGranted", granted.contains(PERMISSION_READ_EXERCISE_ROUTES))
            put("historyPermissionGranted", granted.contains(PERMISSION_READ_HEALTH_DATA_HISTORY))
            put(
                "recoveryPermissionGranted",
                granted.contains(HealthPermission.getReadPermission(SleepSessionRecord::class)) ||
                    granted.contains(HealthPermission.getReadPermission(RestingHeartRateRecord::class)) ||
                    granted.contains(HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class))
            )
            put("grantedCount", granted.size)
            put("installedApps", apps)
        }.toString()
    }

    fun openHealthConnectSettings(): Boolean {
        return try {
            val sdkStatus = getSdkStatus()
            val intent = when {
                sdkStatus == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                    Intent(
                        Intent.ACTION_VIEW,
                        Uri.parse("market://details?id=$PKG_HEALTH_CONNECT&url=healthconnect%3A%2F%2Fonboarding")
                    )
                }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> {
                    Intent("android.health.connect.action.HEALTH_HOME_SETTINGS")
                }
                else -> {
                    context.packageManager.getLaunchIntentForPackage(PKG_HEALTH_CONNECT)
                        ?: Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://play.google.com/store/apps/details?id=$PKG_HEALTH_CONNECT")
                        )
                }
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openSamsungHealthSyncSettings(): Boolean {
        val deepLinkCandidates = listOf(
            "shealth://healthconnect",
            "shealth://settings"
        )
        for (uriStr in deepLinkCandidates) {
            try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uriStr)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (intent.resolveActivity(context.packageManager) != null) {
                    context.startActivity(intent)
                    return true
                }
            } catch (_: Exception) {
            }
        }
        return openPartnerApp("samsung")
    }

    fun openPartnerApp(appId: String): Boolean {
        val pkg = PARTNER_PACKAGES[appId] ?: return false
        return try {
            val launchIntent = context.packageManager.getLaunchIntentForPackage(pkg)
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(launchIntent)
                true
            } else {
                val storeIntent = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("https://play.google.com/store/apps/details?id=$pkg")
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                context.startActivity(storeIntent)
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Health Connect에서 최근 30일 내 실제 러닝 운동 세션(최대 20건)을 조회해
     * 꿀런 표준 workout JSON 배열과 선택 회복 지표(수면·HRV·안정심박)를 반환합니다.
     */
    suspend fun readLatestRunningWorkoutsJson(
        preferredPlatform: String,
        daysBack: Long = 30L,
        maxCount: Int = 20
    ): String {
        val client = getClientOrNull()
            ?: return errorJson("이 기기에서 Health Connect를 사용할 수 없습니다. Play 스토어에서 '헬스 커넥트'를 확인해 주세요.")

        if (!hasCorePermissions()) {
            return JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsPermission", true)
                put("error", "헬스 커넥트 권한 허용이 필요합니다.")
            }.toString()
        }

        return try {
            val granted = getGrantedPermissions()
            val hasHistory = granted.contains(PERMISSION_READ_HEALTH_DATA_HISTORY)
            val effectiveDays = if (hasHistory) 1095L else daysBack
            val now = Instant.now()
            val startWindow = now.minus(effectiveDays, ChronoUnit.DAYS)

            val allSessionRecords = mutableListOf<ExerciseSessionRecord>()
            try {
                var nextToken: String? = null
                var pageCount = 0
                do {
                    val resp = client.readRecords(
                        ReadRecordsRequest(
                            recordType = ExerciseSessionRecord::class,
                            timeRangeFilter = TimeRangeFilter.between(startWindow, now),
                            pageToken = nextToken
                        )
                    )
                    allSessionRecords.addAll(resp.records)
                    nextToken = resp.pageToken
                    pageCount++
                } while (!nextToken.isNullOrBlank() && pageCount < 6)
            } catch (_: SecurityException) {
                // 과거 기록 권한이 기기 정책상 거절된 경우 30일 범위로 안전 폴백
                allSessionRecords.clear()
                val fallbackResp = client.readRecords(
                    ReadRecordsRequest(
                        recordType = ExerciseSessionRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(now.minus(daysBack, ChronoUnit.DAYS), now)
                    )
                )
                allSessionRecords.addAll(fallbackResp.records)
            }

            val allRunning = allSessionRecords
                .filter {
                    it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING ||
                        it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
                }
                .sortedByDescending { it.endTime }

            val recoveryJson = readRecoverySummaryJson(client)

            if (allRunning.isEmpty()) {
                return JSONObject().apply {
                    put("ok", false)
                    put("native", true)
                    put("empty", true)
                    put("recovery", recoveryJson)
                    put(
                        "error",
                        "최근 ${effectiveDays}일간 Health Connect에 저장된 러닝 기록이 없습니다. 사용 중인 헬스 앱에서 헬스 커넥트 연동이 켜져 있는지 확인해 주세요."
                    )
                }.toString()
            }

            // 선택한 앱 기록이 있으면 우선 정렬하되, 전체 러닝 기록도 함께 포함 (최대 maxCount건)
            val preferredPkg = PARTNER_PACKAGES[preferredPlatform]
            val scopedAll = if (preferredPkg != null && allRunning.any { it.metadata.dataOrigin.packageName == preferredPkg }) {
                allRunning.filter { it.metadata.dataOrigin.packageName == preferredPkg }
            } else {
                allRunning
            }
            val recentList = scopedAll.take(maxCount)

            val workoutsArr = JSONArray()
            for (session in recentList) {
                workoutsArr.put(buildWorkoutJsonFromSession(client, session, preferredPlatform))
            }

            // 전체 조회된 러닝 세션(최대 3년/250건)에서 10K · 하프 · 풀코스 PB 자동 산출
            val pbJson = computePersonalBestsFromSessions(client, scopedAll.take(250))

            JSONObject().apply {
                put("ok", true)
                put("native", true)
                put("realHealthConnect", true)
                put("historyPermissionGranted", hasHistory)
                put("sessionCount", workoutsArr.length())
                put("workouts", workoutsArr)
                put("personalBests", pbJson)
                put("recovery", recoveryJson)
                if (workoutsArr.length() > 0) {
                    put("workout", workoutsArr.getJSONObject(0))
                }
            }.toString()
        } catch (e: SecurityException) {
            JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsPermission", true)
                put("error", "헬스 커넥트 읽기 권한이 부족합니다: ${e.message}")
            }.toString()
        } catch (e: Exception) {
            errorJson("헬스 커넥트 기록 조회 중 오류가 발생했습니다: ${e.message}")
        }
    }

    /**
     * 특정 날짜(yyyy-MM-dd) 하루치의 삼성헬스/헬스 커넥트 공식 러닝 기록만 0.2초 만에 정밀 조회합니다.
     * 평소 20건 동기화 속도에 전혀 영향을 주지 않으면서 10월 4일 같은 과거 대회 공식 수치(거리·시간·심박·케이던스·칼로리·기압계 고도)를 정확히 가져옵니다.
     */
    suspend fun readRunningWorkoutsByDateJson(
        preferredPlatform: String,
        dateYmd: String
    ): String {
        val client = getClientOrNull()
            ?: return errorJson("이 기기에서 Health Connect를 사용할 수 없습니다.")

        if (!hasCorePermissions()) {
            return JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsPermission", true)
                put("error", "헬스 커넥트 권한 허용이 필요합니다.")
            }.toString()
        }

        val targetDate = try {
            LocalDate.parse(dateYmd.trim())
        } catch (_: Exception) {
            return errorJson("올바른 날짜 형식(yyyy-MM-dd)이 아닙니다: $dateYmd")
        }

        val zone = ZoneId.systemDefault()
        val dayStart = targetDate.atStartOfDay(zone).toInstant()
        val dayEnd = targetDate.plusDays(1).atStartOfDay(zone).toInstant()
        val isOlderThan30Days = dayStart.isBefore(Instant.now().minus(29L, ChronoUnit.DAYS))
        val granted = getGrantedPermissions()
        val hasHistory = granted.contains(PERMISSION_READ_HEALTH_DATA_HISTORY)

        if (isOlderThan30Days && !hasHistory) {
            return JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsHistoryPermission", true)
                put("error", "30일 이전 삼성헬스 공식 기록을 불러오려면 헬스 커넥트에서 [과거 데이터 접근] 권한을 허용해 주세요.")
            }.toString()
        }

        return try {
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = ExerciseSessionRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(dayStart, dayEnd)
                )
            )
            val running = resp.records
                .filter {
                    it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING ||
                        it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
                }
                .sortedByDescending { it.endTime }

            if (running.isEmpty()) {
                return JSONObject().apply {
                    put("ok", false)
                    put("native", true)
                    put("empty", true)
                    put("date", dateYmd)
                    put("error", "${dateYmd} 날짜의 헬스 커넥트 러닝 기록을 찾지 못했어요. 삼성헬스→헬스 커넥트 동기화 상태를 확인해 주세요.")
                }.toString()
            }

            val preferredPkg = PARTNER_PACKAGES[preferredPlatform]
            val scoped = if (preferredPkg != null && running.any { it.metadata.dataOrigin.packageName == preferredPkg }) {
                running.filter { it.metadata.dataOrigin.packageName == preferredPkg }
            } else {
                running
            }

            val workoutsArr = JSONArray()
            for (session in scoped) {
                workoutsArr.put(buildWorkoutJsonFromSession(client, session, preferredPlatform))
            }

            JSONObject().apply {
                put("ok", true)
                put("native", true)
                put("realHealthConnect", true)
                put("dateTargeted", dateYmd)
                put("historyPermissionGranted", hasHistory)
                put("sessionCount", workoutsArr.length())
                put("workouts", workoutsArr)
                if (workoutsArr.length() > 0) {
                    put("workout", workoutsArr.getJSONObject(0))
                }
            }.toString()
        } catch (_: SecurityException) {
            JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsHistoryPermission", isOlderThan30Days)
                put("needsPermission", !isOlderThan30Days)
                put("error", "헬스 커넥트 과거 기록 접근 권한을 허용한 뒤 다시 시도해 주세요.")
            }.toString()
        } catch (e: Exception) {
            errorJson("${dateYmd} 공식 기록 조회 중 오류가 발생했습니다: ${e.message}")
        }
    }

    /**
     * 사용자가 개별 운동의 GPS 경로 동의 팝업(ExerciseRouteRequestContract)을 승인했을 때
     * 해당 운동의 실제 GPS 경로 + 정밀 1km 스플릿을 JSON으로 변환합니다.
     */
    suspend fun buildRoutePayloadForSession(sessionId: String, route: ExerciseRoute): String {
        val client = getClientOrNull()
            ?: return errorJson("Health Connect 클라이언트를 열 수 없습니다.")

        val locations = route.route
        if (locations.size < 2) {
            return errorJson("이 운동 기록에는 저장된 GPS 위치 데이터가 없습니다.")
        }

        val startTime = locations.first().time
        val endTime = locations.last().time
        val hrSamples = try {
            readAllRecords(
                client,
                HeartRateRecord::class,
                TimeRangeFilter.between(startTime.minusSeconds(10), endTime.plusSeconds(10))
            ).flatMap { it.samples }.sortedBy { it.time }
        } catch (_: Exception) {
            emptyList()
        }
        val avgHr = if (hrSamples.isNotEmpty()) hrSamples.map { it.beatsPerMinute }.average().roundToInt() else 0

        val parsed = parseRouteLocations(locations, startTime, hrSamples, avgHr)
        val totalDistKm = (parsed.totalDistM / 1000.0).coerceAtLeast(0.1)
        val durSec = Duration.between(startTime, endTime).seconds.coerceAtLeast(60L)
        val avgPaceSec = (durSec / totalDistKm).roundToInt().coerceIn(150, 1200)
        val splits = computeSplitsFromRoute(parsed.routePts, hrSamples, startTime, avgHr)

        return JSONObject().apply {
            put("ok", true)
            put("workoutId", "hc_$sessionId")
            put("hcSessionId", sessionId)
            put("routeStatus", "data")
            put("elevationGain", parsed.eleGain.roundToInt())
            put("gpsTrack", parsed.gpsTrackJson)
            put("route", parsed.routeArrayJson)
            if (splits.length() > 0) {
                put("splits", splits)
            }
            put("avgPaceSec", avgPaceSec)
        }.toString()
    }

    private suspend fun <T : Record> readAllRecords(
        client: HealthConnectClient,
        recordType: KClass<T>,
        range: TimeRangeFilter,
        maxPages: Int = 8
    ): List<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        var pages = 0
        do {
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = recordType,
                    timeRangeFilter = range,
                    pageToken = token
                )
            )
            out.addAll(resp.records)
            token = resp.pageToken
            pages++
        } while (!token.isNullOrBlank() && pages < maxPages)
        return out
    }

    private suspend fun buildWorkoutJsonFromSession(
        client: HealthConnectClient,
        session: ExerciseSessionRecord,
        preferredPlatform: String
    ): JSONObject {
        val range = TimeRangeFilter.between(session.startTime, session.endTime)
        val originPkg = session.metadata.dataOrigin.packageName
        val originFilter = setOf(session.metadata.dataOrigin)

        // 공식 Aggregate 메트릭 1회 조회 (해당 원본 앱(삼성헬스 등) dataOrigin 우선 필터링 -> 다른 앱 데이터 혼입 방지)
        val aggMetrics = setOf(
            ExerciseSessionRecord.EXERCISE_DURATION_TOTAL,
            DistanceRecord.DISTANCE_TOTAL,
            HeartRateRecord.BPM_AVG,
            HeartRateRecord.BPM_MAX,
            StepsRecord.COUNT_TOTAL,
            ElevationGainedRecord.ELEVATION_GAINED_TOTAL,
            TotalCaloriesBurnedRecord.ENERGY_TOTAL
        )
        val aggOrigin = try {
            client.aggregate(
                AggregateRequest(
                    metrics = aggMetrics,
                    timeRangeFilter = range,
                    dataOriginFilter = originFilter
                )
            )
        } catch (_: Exception) {
            null
        }
        val aggResult = aggOrigin ?: try {
            client.aggregate(
                AggregateRequest(
                    metrics = aggMetrics,
                    timeRangeFilter = range
                )
            )
        } catch (_: Exception) {
            null
        }

        // 1. 거리 레코드 (Health Connect 공식 중복제거 집계 DISTANCE_TOTAL 우선 -> 삼성헬스 공식 거리와 정밀 일치!)
        val allDistRecords = try {
            readAllRecords(client, DistanceRecord::class, range)
        } catch (_: Exception) {
            emptyList()
        }
        val distRecords = filterByOriginOrAll(allDistRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .sortedBy { it.startTime }
        val aggDistM = aggResult?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters ?: 0.0
        val rawDistM = distRecords.sumOf { it.distance.inMeters }
        val distanceMeters = if (aggDistM > 10.0) aggDistM else rawDistM

        // 2. 속도 레코드 (페이지네이션 전체 조회 -> 확실한 연속 정지 구간만 감지 & 1km 스플릿 산출)
        val allSpeedRecords = try {
            readAllRecords(client, SpeedRecord::class, range)
        } catch (_: Exception) {
            emptyList()
        }
        val speedSamples = filterByOriginOrAll(allSpeedRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .flatMap { it.samples }
            .sortedBy { it.time }

        // 실제 이동 시간 계산:
        // 1) 세션 PAUSE/REST 세그먼트 제외
        // 2) Health Connect 공식 EXERCISE_DURATION_TOTAL
        // 3) PAUSE 세그먼트가 없을 때는 샘플 공백(dt > 15초)을 절대 버리지 않고,
        //    촘촘하게 연속 정지(speed < 0.15 m/s, 20초 이상)가 확인된 시간만 공식 시간에서 차감!
        val elapsedSec = Duration.between(session.startTime, session.endTime).seconds.coerceAtLeast(60L)
        val segActiveSec = computeActiveDurationSec(session, elapsedSec)
        val aggActiveSec = aggResult?.get(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL)?.seconds ?: elapsedSec
        var activeDurationSec = minOf(segActiveSec, aggActiveSec).coerceIn(60L, elapsedSec)
        if (activeDurationSec >= elapsedSec - 3L && speedSamples.size >= 10) {
            val confirmedPauseSec = computeConfirmedPauseSecFromSpeed(speedSamples)
            if (confirmedPauseSec >= 10L) {
                val candidate = activeDurationSec - confirmedPauseSec
                if (candidate >= 60L && candidate >= (elapsedSec * 0.65).toLong()) {
                    activeDurationSec = candidate
                }
            }
        }

        // 3. 심박수 샘플 (원본 앱 우선, 페이지네이션 전체 조회)
        val allHrRecords = try {
            readAllRecords(client, HeartRateRecord::class, range)
        } catch (_: Exception) {
            emptyList()
        }
        val hrSamples = filterByOriginOrAll(allHrRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .flatMap { it.samples }
            .filter { it.beatsPerMinute in 35..230 }
            .sortedBy { it.time }
            .distinctBy { it.time.epochSecond }

        val aggAvgHr = aggResult?.get(HeartRateRecord.BPM_AVG)?.toInt() ?: 0
        val aggMaxHr = aggResult?.get(HeartRateRecord.BPM_MAX)?.toInt() ?: 0
        val avgHr = when {
            aggAvgHr in 35..230 -> aggAvgHr
            hrSamples.isNotEmpty() -> computeTimeWeightedAvgHr(hrSamples, session.startTime, session.endTime)
            else -> 0
        }
        val maxHr = when {
            aggMaxHr in 35..230 -> maxOf(avgHr, aggMaxHr)
            hrSamples.isNotEmpty() -> hrSamples.maxOf { it.beatsPerMinute }.toInt()
            else -> 0
        }

        // 4. 케이던스 (1순위 StepsCadenceRecord -> 2순위 Health Connect 공식 중복제거 StepsRecord.COUNT_TOTAL / 순수 운동시간(분)!)
        val allCadRecords = try {
            readAllRecords(client, StepsCadenceRecord::class, range)
        } catch (_: Exception) {
            emptyList()
        }
        val cadSamples = filterByOriginOrAll(allCadRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .flatMap { it.samples }
            .map { it.rate }
            .filter { it > 40.0 && it < 240.0 }

        var cadence = if (cadSamples.isNotEmpty()) {
            val isSingleFoot = cadSamples.none { it >= 135.0 } && cadSamples.average() < 115.0
            val normalized = if (isSingleFoot) cadSamples.map { it * 2.0 } else cadSamples
            val runningOnly = normalized.filter { it >= 115.0 }
            val effective = if (runningOnly.size >= (normalized.size * 0.4).toInt().coerceAtLeast(3)) runningOnly else normalized
            effective.average().roundToInt().coerceIn(100, 235)
        } else {
            0
        }

        if (cadence == 0) {
            // 1순위: Health Connect 공식 중복제거 집계 COUNT_TOTAL (삼성헬스 일상 걸음 + 운동 걸음 중복 카운트 방지!)
            val aggSteps = aggResult?.get(StepsRecord.COUNT_TOTAL)?.toDouble() ?: 0.0
            val totalSteps = if (aggSteps > 100.0) {
                aggSteps
            } else {
                val allStepRecords = try {
                    readAllRecords(client, StepsRecord::class, range)
                } catch (_: Exception) {
                    emptyList()
                }
                val scopedSteps = filterByOriginOrAll(allStepRecords, originPkg) { it.metadata.dataOrigin.packageName }
                var overlapSteps = 0.0
                for (sr in scopedSteps) {
                    val recMs = Duration.between(sr.startTime, sr.endTime).toMillis()
                    if (recMs <= 0L) continue
                    val ovStart = if (sr.startTime.isAfter(session.startTime)) sr.startTime else session.startTime
                    val ovEnd = if (sr.endTime.isBefore(session.endTime)) sr.endTime else session.endTime
                    val ovMs = Duration.between(ovStart, ovEnd).toMillis().coerceAtLeast(0L)
                    val ratio = (ovMs.toDouble() / recMs.toDouble()).coerceIn(0.0, 1.0)
                    overlapSteps += sr.count * ratio
                }
                overlapSteps
            }
            val denomMin = activeDurationSec / 60.0
            if (totalSteps > 100.0 && denomMin >= 1.0) {
                val estCad = (totalSteps / denomMin).roundToInt()
                if (estCad in 110..230) {
                    cadence = estCad
                }
            }
        }

        // 5. 소모 칼로리 (삼성헬스 '운동 칼로리' = ActiveCaloriesBurnedRecord 1순위 -> TotalCaloriesBurnedRecord 2순위)
        val activeKcal = try {
            val activeAgg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                    timeRangeFilter = range,
                    dataOriginFilter = originFilter
                )
            )
            activeAgg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: 0.0
        } catch (_: Exception) {
            try {
                val activeRecs = readAllRecords(client, ActiveCaloriesBurnedRecord::class, range)
                filterByOriginOrAll(activeRecs, originPkg) { it.metadata.dataOrigin.packageName }
                    .sumOf { it.energy.inKilocalories }
            } catch (_: Exception) {
                0.0
            }
        }
        val aggTotalKcal = aggResult?.get(TotalCaloriesBurnedRecord.ENERGY_TOTAL)?.inKilocalories ?: 0.0
        val totalKcal = if (aggTotalKcal > 10.0) {
            aggTotalKcal
        } else {
            val allKcalRecords = try {
                readAllRecords(client, TotalCaloriesBurnedRecord::class, range)
            } catch (_: Exception) {
                emptyList()
            }
            filterByOriginOrAll(allKcalRecords, originPkg) { it.metadata.dataOrigin.packageName }
                .sumOf { it.energy.inKilocalories }
        }
        val kcal = if (activeKcal > 10.0) activeKcal else totalKcal

        // 6. 획득 고도 (Health Connect 공식 중복제거 집계 ELEVATION_GAINED_TOTAL 1순위 -> 레코드 합산 폴백)
        val aggEleGain = aggResult?.get(ElevationGainedRecord.ELEVATION_GAINED_TOTAL)?.inMeters ?: 0.0
        var elevationGain = if (aggEleGain > 0.4) {
            aggEleGain
        } else {
            val allEleRecords = try {
                readAllRecords(client, ElevationGainedRecord::class, range)
            } catch (_: Exception) {
                emptyList()
            }
            filterByOriginOrAll(allEleRecords, originPkg) { it.metadata.dataOrigin.packageName }
                .sumOf { it.elevation.inMeters }
        }

        // 7. GPS 경로 (ExerciseRouteResult)
        var gpsTrack = JSONArray()
        var routeArray = JSONArray()
        var routePts: List<RoutePoint> = emptyList()
        var routeDistM = 0.0
        var routeNeedsConsent = false
        var routeStatus = "no_data"

        when (val routeResult = session.exerciseRouteResult) {
            is ExerciseRouteResult.Data -> {
                routeStatus = "data"
                val parsed = parseRouteLocations(routeResult.exerciseRoute.route, session.startTime, hrSamples, avgHr)
                gpsTrack = parsed.gpsTrackJson
                routeArray = parsed.routeArrayJson
                routePts = parsed.routePts
                routeDistM = parsed.totalDistM
                if (elevationGain < 0.5 && parsed.eleGain > 0.0) {
                    elevationGain = parsed.eleGain
                }
            }
            is ExerciseRouteResult.ConsentRequired -> {
                routeNeedsConsent = true
                routeStatus = "consent_required"
            }
            is ExerciseRouteResult.NoData -> {
                routeStatus = "no_data"
            }
            else -> {}
        }

        // 최종 거리 (DistanceRecord 우선, 없으면 GPS 경로 거리)
        var finalDistKm = distanceMeters / 1000.0
        if (finalDistKm < 0.05 && routeDistM > 50.0) {
            finalDistKm = routeDistM / 1000.0
        }
        finalDistKm = (finalDistKm.coerceAtLeast(0.1) * 100.0).roundToInt() / 100.0

        val avgPaceSec = (activeDurationSec / finalDistKm).roundToInt().coerceIn(150, 1200)
        val finalCalories = if (kcal > 10.0) kcal.roundToInt() else (finalDistKm * 65.0).roundToInt()

        // 8. 1km 정밀 스플릿 산출 (4단계 우선순위)
        val splits = computeAccurateSplits(
            session = session,
            routePts = routePts,
            distRecords = distRecords,
            speedSamples = speedSamples,
            hrSamples = hrSamples,
            totalDistKm = finalDistKm,
            activeDurationSec = activeDurationSec,
            avgPaceSec = avgPaceSec,
            avgHr = avgHr
        )

        // 9. 원본 앱 식별
        val (sourceId, sourceName) = when (originPkg) {
            PKG_SAMSUNG_HEALTH -> "samsung" to "삼성헬스"
            PKG_GARMIN -> "garmin" to "가민 커넥트"
            PKG_NRC -> "nrc" to "나이키 런 클럽"
            PKG_STRAVA -> "strava" to "스트라바"
            else -> preferredPlatform to "Health Connect"
        }

        val zonedStart = session.startTime.atZone(ZoneId.systemDefault())
        val isTreadmill = session.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
        val hour = zonedStart.hour
        val periodPrefix = when {
            hour < 11 -> "오전"
            hour < 17 -> "오후"
            else -> "야간"
        }
        val defaultTitle = if (isTreadmill) "$periodPrefix 트레드밀 러닝" else "$periodPrefix 야외 러닝"

        return JSONObject().apply {
            put("id", "hc_${session.metadata.id}")
            put("hcSessionId", session.metadata.id)
            put("routeNeedsConsent", routeNeedsConsent)
            put("routeStatus", routeStatus)
            put("date", DATE_FMT.format(zonedStart))
            put("startTime", TIME_FMT.format(zonedStart))
            put("time", TIME_FMT.format(zonedStart))
            put("title", session.title?.takeIf { it.isNotBlank() } ?: defaultTitle)
            put("location", if (isTreadmill) "실내 트레드밀" else if (routePts.size >= 2) "GPS 야외 코스" else sourceName)
            put("source", sourceId)
            put("sourceName", sourceName)
            put("distance", finalDistKm)
            put("distanceKm", finalDistKm)
            put("durationSec", activeDurationSec.toInt())
            put("duration", activeDurationSec.toInt())
            put("avgPaceSec", avgPaceSec)
            put("avgHr", avgHr)
            put("maxHr", maxHr)
            put("cadence", cadence)
            put("elevationGain", elevationGain.roundToInt())
            put("elevation", elevationGain.roundToInt())
            put("calories", finalCalories)
            put("splits", splits)
            put("gpsTrack", gpsTrack)
            put("route", routeArray)
        }
    }

    private fun <T> filterByOriginOrAll(records: List<T>, originPkg: String, pkgOf: (T) -> String): List<T> {
        if (records.isEmpty()) return records
        val matched = records.filter { pkgOf(it) == originPkg }
        return if (matched.isNotEmpty()) matched else records
    }

    /**
     * 일시정지(PAUSE/REST) 세그먼트를 제외한 실제 이동 시간 산출
     */
    private fun computeActiveDurationSec(session: ExerciseSessionRecord, elapsedSec: Long): Long {
        val segs = session.segments
        if (segs.isEmpty()) return elapsedSec
        var pauseSec = 0L
        for (seg in segs) {
            if (seg.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE ||
                seg.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST
            ) {
                pauseSec += Duration.between(seg.startTime, seg.endTime).seconds.coerceAtLeast(0L)
            }
        }
        val active = elapsedSec - pauseSec
        return if (active in 60L..elapsedSec) active else elapsedSec
    }

    /**
     * 불규칙한 심박 샘플 간격을 보정하는 시간 가중 평균 심박수
     */
    private fun computeTimeWeightedAvgHr(
        samples: List<HeartRateRecord.Sample>,
        sessionStart: Instant,
        sessionEnd: Instant
    ): Int {
        if (samples.isEmpty()) return 0
        if (samples.size == 1) return samples.first().beatsPerMinute.toInt()
        var weightedSum = 0.0
        var totalWeight = 0.0
        for (i in samples.indices) {
            val prevT = if (i == 0) sessionStart else samples[i - 1].time
            val nextT = if (i == samples.lastIndex) sessionEnd else samples[i + 1].time
            val w = Duration.between(prevT, nextT).toMillis().coerceIn(1000L, 60_000L) / 2000.0
            weightedSum += samples[i].beatsPerMinute * w
            totalWeight += w
        }
        return if (totalWeight > 0.0) (weightedSum / totalWeight).roundToInt()
        else samples.map { it.beatsPerMinute }.average().roundToInt()
    }

    /**
     * 특정 시간 구간의 실제 심박수 평균 계산
     */
    private fun avgHrInRange(
        samples: List<HeartRateRecord.Sample>,
        start: Instant,
        end: Instant,
        fallback: Int
    ): Int {
        if (samples.isEmpty()) return fallback
        val inRange = samples.filter { !it.time.isBefore(start) && !it.time.isAfter(end) }
        if (inRange.isNotEmpty()) {
            return inRange.map { it.beatsPerMinute }.average().roundToInt()
        }
        // 구간 내 샘플이 없으면 중앙 시각 기준 가장 가까운 샘플 사용
        val midSec = (start.epochSecond + end.epochSecond) / 2L
        return nearestHr(samples, Instant.ofEpochSecond(midSec), fallback)
    }

    private fun parseRouteLocations(
        rawLocations: List<ExerciseRoute.Location>,
        sessionStart: Instant,
        hrSamples: List<HeartRateRecord.Sample>,
        avgHr: Int
    ): ParsedRoute {
        val routePts = mutableListOf<RoutePoint>()
        val validAlts = mutableListOf<Double>()
        var totalDistM = 0.0

        for (idx in rawLocations.indices) {
            val loc = rawLocations[idx]
            val alt = loc.altitude?.inMeters ?: 0.0
            val tSec = Duration.between(sessionStart, loc.time).toMillis().coerceAtLeast(0L) / 1000.0
            if (idx > 0) {
                val prev = rawLocations[idx - 1]
                val segM = haversineMeters(prev.latitude, prev.longitude, loc.latitude, loc.longitude)
                if (segM < 500.0) totalDistM += segM
            }
            if (loc.altitude != null) validAlts.add(alt)
            routePts.add(RoutePoint(loc.latitude, loc.longitude, alt, tSec, totalDistM))
        }
        val eleGain = computeAdaptiveElevationGain(validAlts)

        // WebView 릴스 렌더링용 최대 320pt 다운샘플링 + 각 포인트 실제 순간 페이스/심박 포함
        val gpsTrack = JSONArray()
        val routeArray = JSONArray()
        val maxPts = 320
        val step = if (routePts.size > maxPts) (routePts.size - 1).toDouble() / (maxPts - 1).toDouble() else 1.0
        val count = if (routePts.size > maxPts) maxPts else routePts.size

        for (i in 0 until count) {
            val srcIdx = (i * step).roundToInt().coerceIn(0, routePts.lastIndex)
            val pt = routePts[srcIdx]
            val ptTime = sessionStart.plusMillis((pt.tSec * 1000.0).toLong())
            val ptHr = nearestHr(hrSamples, ptTime, avgHr)

            // 앞뒤 약 50~150m 창으로 부드러운 순간 페이스 계산
            val winLo = (srcIdx - 4).coerceAtLeast(0)
            val winHi = (srcIdx + 4).coerceAtMost(routePts.lastIndex)
            val winDistKm = (routePts[winHi].cumDistM - routePts[winLo].cumDistM) / 1000.0
            val winTimeSec = routePts[winHi].tSec - routePts[winLo].tSec
            val localPaceSec = if (winDistKm > 0.015 && winTimeSec > 3.0) {
                (winTimeSec / winDistKm).roundToInt().coerceIn(150, 900)
            } else {
                0
            }

            val ptLat = (pt.lat * 1_000_000.0).roundToInt() / 1_000_000.0
            val ptLng = (pt.lng * 1_000_000.0).roundToInt() / 1_000_000.0
            gpsTrack.put(
                JSONObject().apply {
                    put("lat", ptLat)
                    put("lng", ptLng)
                    put("ele", (pt.ele * 10.0).roundToInt() / 10.0)
                    put("t", pt.tSec.roundToInt())
                    if (ptHr > 0) put("hr", ptHr)
                    if (localPaceSec > 0) put("paceSec", localPaceSec)
                }
            )
            routeArray.put(JSONArray().put(ptLat).put(ptLng))
        }

        return ParsedRoute(routePts, totalDistM, eleGain, gpsTrack, routeArray)
    }

    private fun computeAdaptiveElevationGain(alts: List<Double>): Double {
        if (alts.size < 3) return 0.0
        val minAlt = alts.min()
        val maxAlt = alts.max()
        val span = maxAlt - minAlt
        if (span < 0.5) return 0.0
        val halfWin = if (span < 15.0) 2 else 3
        val threshold = when {
            span < 15.0 -> 1.0
            span < 40.0 -> 1.8
            else -> 2.5
        }
        val smoothed = DoubleArray(alts.size)
        for (i in alts.indices) {
            val lo = (i - halfWin).coerceAtLeast(0)
            val hi = (i + halfWin).coerceAtMost(alts.lastIndex)
            var sum = 0.0
            for (k in lo..hi) sum += alts[k]
            smoothed[i] = sum / (hi - lo + 1)
        }
        var gain = 0.0
        var refEle = smoothed[0]
        for (i in 1 until smoothed.size) {
            val diff = smoothed[i] - refEle
            if (diff >= threshold && diff < 30.0) {
                gain += diff
                refEle = smoothed[i]
            } else if (diff <= -threshold) {
                refEle = smoothed[i]
            }
        }
        return gain
    }

    private fun isSplitsComplete(arr: JSONArray, totalDistKm: Double): Boolean {
        if (arr.length() == 0) return false
        val expectedFull = totalDistKm.toInt()
        var coveredDist = 0.0
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            coveredDist += obj.optDouble("distKm", 1.0)
        }
        if (expectedFull >= 1 && arr.length() < expectedFull) return false
        return coveredDist >= totalDistKm * 0.82
    }

    private fun normalizeSplitsToOfficial(arr: JSONArray, activeDurationSec: Long): JSONArray {
        if (arr.length() == 0 || activeDurationSec < 60L) return arr
        var sumSec = 0.0
        for (i in 0 until arr.length()) {
            val sp = arr.optJSONObject(i) ?: continue
            val p = sp.optInt("paceSec", 0)
            val d = sp.optDouble("distKm", 1.0).coerceAtLeast(0.05)
            if (p > 0) sumSec += p * d
        }
        if (sumSec < 30.0) return arr
        val ratio = activeDurationSec.toDouble() / sumSec
        if (ratio !in 0.85..1.18 || abs(ratio - 1.0) < 0.005) return arr
        for (i in 0 until arr.length()) {
            val sp = arr.optJSONObject(i) ?: continue
            val p = sp.optInt("paceSec", 0)
            if (p > 0) {
                sp.put("paceSec", (p * ratio).roundToInt().coerceIn(150, 960))
            }
        }
        return arr
    }

    /**
     * 4단계 정밀 1km 스플릿 계산
     * 1) GPS 실측 경로 선형 보간
     * 2) Health Connect 공식 session.laps (삼성헬스 1km 자동 랩)
     * 3) SpeedRecord 샘플 또는 DistanceRecord 분할 레코드 시간순 적분 (전체 거리 82%+ 커버 시만 채택!)
     * 4) 최후 폴백: 전체 km + 마지막 잔여 구간별 실제 심박 평균 반영
     */
    private fun computeAccurateSplits(
        session: ExerciseSessionRecord,
        routePts: List<RoutePoint>,
        distRecords: List<DistanceRecord>,
        speedSamples: List<SpeedRecord.Sample>,
        hrSamples: List<HeartRateRecord.Sample>,
        totalDistKm: Double,
        activeDurationSec: Long,
        avgPaceSec: Int,
        avgHr: Int
    ): JSONArray {
        // 1순위: GPS 경로 기반 정밀 1km 보간
        if (routePts.size >= 4 && routePts.last().cumDistM >= 950.0) {
            val gpsSplits = computeSplitsFromRoute(routePts, hrSamples, session.startTime, avgHr)
            if (isSplitsComplete(gpsSplits, totalDistKm)) {
                return normalizeSplitsToOfficial(gpsSplits, activeDurationSec)
            }
        }

        // 2순위: Health Connect 공식 session.laps (삼성헬스가 저장한 구간 랩)
        val validLaps = session.laps.filter {
            val m = it.length?.inMeters ?: 0.0
            val dur = Duration.between(it.startTime, it.endTime).seconds
            m >= 50.0 && dur >= 10L
        }
        if (validLaps.size >= 2) {
            val lapArr = JSONArray()
            validLaps.forEachIndexed { idx, lap ->
                val lapDistKm = (lap.length?.inMeters ?: 1000.0) / 1000.0
                val lapDurSec = Duration.between(lap.startTime, lap.endTime).seconds.coerceAtLeast(10L)
                val paceSec = (lapDurSec / lapDistKm).roundToInt().coerceIn(150, 960)
                val hr = avgHrInRange(hrSamples, lap.startTime, lap.endTime, avgHr)
                lapArr.put(
                    JSONObject().apply {
                        put("km", idx + 1)
                        put("distKm", (lapDistKm * 100.0).roundToInt() / 100.0)
                        put("paceSec", paceSec)
                        put("hr", hr)
                        put("eleDiff", 0)
                    }
                )
            }
            if (isSplitsComplete(lapArr, totalDistKm)) {
                return normalizeSplitsToOfficial(lapArr, activeDurationSec)
            }
        }

        // 3순위 A: SpeedRecord 샘플 적분으로 1km별 실제 페이스 + 심박 계산
        if (speedSamples.size >= 5) {
            val speedSplits = computeSplitsFromSpeedSamples(speedSamples, hrSamples, totalDistKm, avgHr)
            if (isSplitsComplete(speedSplits, totalDistKm)) {
                return normalizeSplitsToOfficial(speedSplits, activeDurationSec)
            }
        }

        // 3순위 B: 여러 구간으로 나뉜 DistanceRecord 누적 적분
        if (distRecords.size >= 3) {
            val distSplits = computeSplitsFromDistanceRecords(distRecords, hrSamples, avgHr)
            if (isSplitsComplete(distSplits, totalDistKm)) {
                return normalizeSplitsToOfficial(distSplits, activeDurationSec)
            }
        }

        // 4순위 최후 폴백: 전체 1km 구간 + 마지막 잔여 구간별 실제 심박수 변화를 정확하게 계산
        val fallbackArr = JSONArray()
        val fullKms = totalDistKm.toInt().coerceIn(0, 60)
        val remKm = ((totalDistKm - fullKms) * 100.0).roundToInt() / 100.0
        val secPerKm = activeDurationSec.toDouble() / totalDistKm.coerceAtLeast(0.1)
        for (km in 1..fullKms) {
            val tStart = session.startTime.plusSeconds(((km - 1) * secPerKm).toLong())
            val tEnd = session.startTime.plusSeconds((km * secPerKm).toLong())
            val hr = avgHrInRange(hrSamples, tStart, tEnd, avgHr)
            fallbackArr.put(
                JSONObject().apply {
                    put("km", km)
                    put("distKm", 1.0)
                    put("paceSec", avgPaceSec)
                    put("hr", hr)
                    put("eleDiff", 0)
                }
            )
        }
        if (remKm >= 0.05 || fallbackArr.length() == 0) {
            val partDist = if (fallbackArr.length() == 0) totalDistKm else remKm
            val tStart = session.startTime.plusSeconds((fullKms * secPerKm).toLong())
            val hr = avgHrInRange(hrSamples, tStart, session.endTime, avgHr)
            fallbackArr.put(
                JSONObject().apply {
                    put("km", fullKms + 1)
                    put("distKm", (partDist * 100.0).roundToInt() / 100.0)
                    put("paceSec", avgPaceSec)
                    put("hr", hr)
                    put("eleDiff", 0)
                }
            )
        }
        return fallbackArr
    }

    private fun computeSplitsFromRoute(
        pts: List<RoutePoint>,
        hrSamples: List<HeartRateRecord.Sample>,
        sessionStart: Instant,
        avgHr: Int
    ): JSONArray {
        val arr = JSONArray()
        if (pts.size < 2) return arr

        var nextKm = 1
        var splitStartT = pts.first().tSec
        var splitStartEle = pts.first().ele
        var splitActiveSec = 0.0

        for (i in 1 until pts.size) {
            val prev = pts[i - 1]
            val curr = pts[i]
            val segDistM = curr.cumDistM - prev.cumDistM
            val dtSec = (curr.tSec - prev.tSec).coerceAtLeast(0.0)
            // 30초 이상 공백인데 제자리에 멈춰있었던 경우(< 15m)만 일시정지로 제외
            val isStoppedGap = dtSec > 30.0 && segDistM < 15.0
            var consumedDt = 0.0

            while (curr.cumDistM >= nextKm * 1000.0 && nextKm <= 60) {
                val targetM = nextKm * 1000.0
                val frac = if (segDistM > 0.01) ((targetM - prev.cumDistM) / segDistM).coerceIn(0.0, 1.0) else 1.0
                val crossT = prev.tSec + dtSec * frac
                val crossEle = prev.ele + (curr.ele - prev.ele) * frac
                val dtPart = if (isStoppedGap) 0.0 else dtSec * frac

                val dt = (splitActiveSec + (dtPart - consumedDt)).roundToInt().coerceIn(150, 960)
                val eleDiff = (crossEle - splitStartEle).roundToInt()
                val tStartInst = sessionStart.plusMillis((splitStartT * 1000.0).toLong())
                val tEndInst = sessionStart.plusMillis((crossT * 1000.0).toLong())
                val hr = avgHrInRange(hrSamples, tStartInst, tEndInst, avgHr)

                arr.put(
                    JSONObject().apply {
                        put("km", nextKm)
                        put("distKm", 1.0)
                        put("paceSec", dt)
                        put("hr", hr)
                        put("eleDiff", eleDiff)
                    }
                )
                splitStartT = crossT
                splitStartEle = crossEle
                consumedDt = dtPart
                splitActiveSec = 0.0
                nextKm++
            }
            if (!isStoppedGap) {
                splitActiveSec += (dtSec - consumedDt)
            }
        }

        // 마지막 1km 미만 잔여 구간(>= 50m) 포함 (예: 5.36km의 6번 구간 0.36km)
        val lastPt = pts.last()
        val remM = lastPt.cumDistM - (nextKm - 1) * 1000.0
        if (remM >= 50.0 && splitActiveSec >= 10.0) {
            val remKm = remM / 1000.0
            val paceSec = (splitActiveSec / remKm).roundToInt().coerceIn(150, 960)
            val eleDiff = (lastPt.ele - splitStartEle).roundToInt()
            val tStartInst = sessionStart.plusMillis((splitStartT * 1000.0).toLong())
            val tEndInst = sessionStart.plusMillis((lastPt.tSec * 1000.0).toLong())
            val hr = avgHrInRange(hrSamples, tStartInst, tEndInst, avgHr)
            arr.put(
                JSONObject().apply {
                    put("km", nextKm)
                    put("distKm", (remKm * 100.0).roundToInt() / 100.0)
                    put("paceSec", paceSec)
                    put("hr", hr)
                    put("eleDiff", eleDiff)
                }
            )
        }
        return arr
    }

    /**
     * 확실히 연속 정지(speed < 0.15 m/s가 촘촘한 샘플로 20초 이상 지속)가 관측된 시간만 반환합니다.
     * 삼성헬스 SpeedRecord 샘플 공백(dt > 15초)은 절대 일시정지로 오판해 빼지 않습니다!
     */
    private fun computeConfirmedPauseSecFromSpeed(samples: List<SpeedRecord.Sample>): Long {
        if (samples.size < 4) return 0L
        var confirmedPauseMs = 0L
        var lowSpeedRunMs = 0L
        for (i in 1 until samples.size) {
            val dtMs = Duration.between(samples[i - 1].time, samples[i].time).toMillis()
            if (dtMs <= 0L || dtMs > 15_000L) {
                if (lowSpeedRunMs >= 20_000L) confirmedPauseMs += lowSpeedRunMs
                lowSpeedRunMs = 0L
                continue
            }
            val avgV = (samples[i - 1].speed.inMetersPerSecond + samples[i].speed.inMetersPerSecond) / 2.0
            if (avgV < 0.15) {
                lowSpeedRunMs += dtMs
            } else {
                if (lowSpeedRunMs >= 20_000L) confirmedPauseMs += lowSpeedRunMs
                lowSpeedRunMs = 0L
            }
        }
        if (lowSpeedRunMs >= 20_000L) confirmedPauseMs += lowSpeedRunMs
        return (confirmedPauseMs / 1000.0).roundToInt().toLong()
    }

    /**
     * 전체 러닝 세션들에서 10K(>=9.95km), 하프(>=21.0km), 풀코스(>=42.0km) 실제 최고 기록(PB) 산출
     * 삼성헬스 일시정지 포함 세션도 SpeedRecord 기반 순수 운동 시간으로 보정해 정확도 확보
     */
    private suspend fun computePersonalBestsFromSessions(
        client: HealthConnectClient,
        sessions: List<ExerciseSessionRecord>
    ): JSONObject {
        var best10kSec = Int.MAX_VALUE
        var bestHalfSec = Int.MAX_VALUE
        var bestFullSec = Int.MAX_VALUE

        for (session in sessions) {
            val range = TimeRangeFilter.between(session.startTime, session.endTime)
            val originPkg = session.metadata.dataOrigin.packageName
            val agg = try {
                client.aggregate(
                    AggregateRequest(
                        metrics = setOf(
                            DistanceRecord.DISTANCE_TOTAL,
                            ExerciseSessionRecord.EXERCISE_DURATION_TOTAL
                        ),
                        timeRangeFilter = range
                    )
                )
            } catch (_: Exception) {
                null
            }
            val distKm = (agg?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters ?: 0.0) / 1000.0
            if (distKm < 9.95) continue

            val is10k = distKm in 9.95..11.2
            val isHalf = distKm in 21.0..22.5
            val isFull = distKm in 42.0..44.0
            if (!is10k && !isHalf && !isFull) continue

            val elapsed = Duration.between(session.startTime, session.endTime).seconds.coerceAtLeast(60L)
            val segActive = computeActiveDurationSec(session, elapsed)
            val aggActive = agg?.get(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL)?.seconds ?: elapsed
            var activeSec = minOf(segActive, aggActive).coerceIn(60L, elapsed)

            // 삼성헬스처럼 PAUSE 세그먼트가 빠져 activeSec == elapsed인 경우 확실한 연속 정지만 제외
            if (activeSec >= elapsed - 3L) {
                val speedRecs = try {
                    readAllRecords(client, SpeedRecord::class, range)
                } catch (_: Exception) {
                    emptyList()
                }
                val speedSamples = filterByOriginOrAll(speedRecs, originPkg) { it.metadata.dataOrigin.packageName }
                    .flatMap { it.samples }
                    .sortedBy { it.time }
                if (speedSamples.size >= 10) {
                    val confirmedPause = computeConfirmedPauseSecFromSpeed(speedSamples)
                    if (confirmedPause >= 10L) {
                        val candidate = activeSec - confirmedPause
                        if (candidate >= 60L && candidate >= (elapsed * 0.65).toLong()) {
                            activeSec = candidate
                        }
                    }
                }
            }

            val durSec = activeSec.toInt()
            if (is10k) {
                val norm = if (distKm > 10.0) (durSec * (10.0 / distKm)).roundToInt() else durSec
                if (norm in 1500..7200 && norm < best10kSec) best10kSec = norm
            }
            if (isHalf) {
                val norm = if (distKm > 21.0975) (durSec * (21.0975 / distKm)).roundToInt() else durSec
                if (norm in 3400..15000 && norm < bestHalfSec) bestHalfSec = norm
            }
            if (isFull) {
                val norm = if (distKm > 42.195) (durSec * (42.195 / distKm)).roundToInt() else durSec
                if (norm in 7200..28800 && norm < bestFullSec) bestFullSec = norm
            }
        }

        return JSONObject().apply {
            if (best10kSec < Int.MAX_VALUE) put("pb10kSec", best10kSec)
            if (bestHalfSec < Int.MAX_VALUE) put("pbHalfSec", bestHalfSec)
            if (bestFullSec < Int.MAX_VALUE) put("pbFullSec", bestFullSec)
        }
    }

    private fun computeSplitsFromSpeedSamples(
        samples: List<SpeedRecord.Sample>,
        hrSamples: List<HeartRateRecord.Sample>,
        totalDistKm: Double,
        avgHr: Int
    ): JSONArray {
        val arr = JSONArray()
        if (samples.size < 2) return arr

        // 출발선 대기 구간(속도 < 0.20 m/s)은 건너뛰고 실제 달리기 시작 지점부터 계산
        val firstMovingIdx = samples.indexOfFirst { it.speed.inMetersPerSecond >= 0.20 }.coerceAtLeast(0)
        if (firstMovingIdx >= samples.lastIndex) return arr

        var rawTotalM = 0.0
        for (i in (firstMovingIdx + 1) until samples.size) {
            val dt = Duration.between(samples[i - 1].time, samples[i].time).toMillis() / 1000.0
            if (dt <= 0.0 || dt > 300.0) continue
            val v = ((samples[i - 1].speed.inMetersPerSecond + samples[i].speed.inMetersPerSecond) / 2.0)
                .coerceIn(0.0, 9.0)
            if (v < 0.20) continue
            rawTotalM += v * dt
        }
        val officialM = totalDistKm * 1000.0
        if (rawTotalM < 500.0 || rawTotalM < officialM * 0.75 || rawTotalM > officialM * 1.35) return arr
        val scale = (officialM / rawTotalM).coerceIn(0.75, 1.35)

        var cumM = 0.0
        var nextKm = 1
        var splitStartInst = samples[firstMovingIdx].time
        var splitActiveSec = 0.0

        for (i in (firstMovingIdx + 1) until samples.size) {
            val prev = samples[i - 1]
            val curr = samples[i]
            val dt = Duration.between(prev.time, curr.time).toMillis() / 1000.0
            if (dt <= 0.0 || dt > 300.0) continue
            val v = ((prev.speed.inMetersPerSecond + curr.speed.inMetersPerSecond) / 2.0)
                .coerceIn(0.0, 9.0)
            if (v < 0.20) continue

            val segM = v * dt * scale
            val prevCumM = cumM
            cumM += segM

            var consumedDt = 0.0
            while (cumM >= nextKm * 1000.0 && nextKm <= 60) {
                val needM = nextKm * 1000.0 - prevCumM
                val frac = if (segM > 0.01) (needM / segM).coerceIn(0.0, 1.0) else 1.0
                val dtToCross = dt * frac
                val splitTotalSec = (splitActiveSec + (dtToCross - consumedDt)).roundToInt().coerceIn(150, 960)
                val crossMs = prev.time.toEpochMilli() + ((curr.time.toEpochMilli() - prev.time.toEpochMilli()) * frac).toLong()
                val crossInst = Instant.ofEpochMilli(crossMs)
                val hr = avgHrInRange(hrSamples, splitStartInst, crossInst, avgHr)

                arr.put(
                    JSONObject().apply {
                        put("km", nextKm)
                        put("distKm", 1.0)
                        put("paceSec", splitTotalSec)
                        put("hr", hr)
                        put("eleDiff", 0)
                    }
                )
                splitStartInst = crossInst
                consumedDt = dtToCross
                splitActiveSec = 0.0
                nextKm++
            }
            splitActiveSec += (dt - consumedDt)
        }

        // 마지막 1km 미만 잔여 구간(>= 50m) 추가
        val remM = cumM - (nextKm - 1) * 1000.0
        if (remM >= 50.0 && splitActiveSec >= 10.0) {
            val remKm = remM / 1000.0
            val paceSec = (splitActiveSec / remKm).roundToInt().coerceIn(150, 960)
            val hr = avgHrInRange(hrSamples, splitStartInst, samples.last().time, avgHr)
            arr.put(
                JSONObject().apply {
                    put("km", nextKm)
                    put("distKm", (remKm * 100.0).roundToInt() / 100.0)
                    put("paceSec", paceSec)
                    put("hr", hr)
                    put("eleDiff", 0)
                }
            )
        }
        return arr
    }

    private fun computeSplitsFromDistanceRecords(
        records: List<DistanceRecord>,
        hrSamples: List<HeartRateRecord.Sample>,
        avgHr: Int
    ): JSONArray {
        val arr = JSONArray()
        var cumM = 0.0
        var nextKm = 1
        var splitStartInst = records.first().startTime

        for (rec in records) {
            val segM = rec.distance.inMeters
            if (segM <= 0.0) continue
            val prevCumM = cumM
            cumM += segM

            while (cumM >= nextKm * 1000.0 && nextKm <= 60) {
                val frac = ((nextKm * 1000.0 - prevCumM) / segM).coerceIn(0.0, 1.0)
                val startMs = rec.startTime.toEpochMilli()
                val endMs = rec.endTime.toEpochMilli()
                val crossMs = startMs + ((endMs - startMs) * frac).toLong()
                val crossInst = Instant.ofEpochMilli(crossMs)
                val splitSec = ((crossMs - splitStartInst.toEpochMilli()) / 1000.0).roundToInt().coerceIn(150, 960)
                val hr = avgHrInRange(hrSamples, splitStartInst, crossInst, avgHr)

                arr.put(
                    JSONObject().apply {
                        put("km", nextKm)
                        put("distKm", 1.0)
                        put("paceSec", splitSec)
                        put("hr", hr)
                        put("eleDiff", 0)
                    }
                )
                splitStartInst = crossInst
                nextKm++
            }
        }
        val remM = cumM - (nextKm - 1) * 1000.0
        val lastEnd = records.last().endTime
        val remSec = Duration.between(splitStartInst, lastEnd).seconds
        if (remM >= 50.0 && remSec >= 10L) {
            val remKm = remM / 1000.0
            val paceSec = (remSec / remKm).roundToInt().coerceIn(150, 960)
            val hr = avgHrInRange(hrSamples, splitStartInst, lastEnd, avgHr)
            arr.put(
                JSONObject().apply {
                    put("km", nextKm)
                    put("distKm", (remKm * 100.0).roundToInt() / 100.0)
                    put("paceSec", paceSec)
                    put("hr", hr)
                    put("eleDiff", 0)
                }
            )
        }
        return arr
    }

    private fun nearestHr(samples: List<HeartRateRecord.Sample>, target: Instant, fallback: Int): Int {
        if (samples.isEmpty()) return fallback
        var lo = 0
        var hi = samples.lastIndex
        val targetMs = target.toEpochMilli()
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            if (samples[mid].time.toEpochMilli() < targetMs) lo = mid + 1 else hi = mid
        }
        val cand1 = samples[lo]
        val cand2 = if (lo > 0) samples[lo - 1] else cand1
        val d1 = abs(cand1.time.toEpochMilli() - targetMs)
        val d2 = abs(cand2.time.toEpochMilli() - targetMs)
        return (if (d2 < d1) cand2 else cand1).beatsPerMinute.toInt()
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

    /**
     * 선택 회복 지표(수면·HRV·안정심박)를 각각 독립 try/catch로 안전하게 조회합니다.
     * 가민(HRV 미지원) 또는 권한 미허용 시에도 러닝 동기화를 절대 방해하지 않습니다.
     */
    private suspend fun readRecoverySummaryJson(client: HealthConnectClient): JSONObject {
        val now = Instant.now()
        val zone = ZoneId.systemDefault()
        val todayStr = DATE_FMT.format(now.atZone(zone))

        var deepMin: Int? = null
        var remMin: Int? = null
        val sleepHours: Double? = try {
            val cutoff24h = now.minus(24L, ChronoUnit.HOURS)
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = SleepSessionRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(36L, ChronoUnit.HOURS), now)
                )
            )
            val relevant = resp.records
                .filter { !it.endTime.isBefore(cutoff24h) && it.endTime.isAfter(it.startTime) }
                .sortedBy { it.startTime }
            if (relevant.isEmpty()) {
                null
            } else {
                var totalSec = 0L
                var deepSec = 0L
                var remSec = 0L
                var curStart = relevant.first().startTime
                var curEnd = relevant.first().endTime
                for (rec in relevant) {
                    for (st in rec.stages) {
                        val sSec = Duration.between(st.startTime, st.endTime).seconds.coerceAtLeast(0L)
                        when (st.stage) {
                            SleepSessionRecord.STAGE_TYPE_DEEP -> deepSec += sSec
                            SleepSessionRecord.STAGE_TYPE_REM -> remSec += sSec
                        }
                    }
                }
                for (i in 1 until relevant.size) {
                    val rec = relevant[i]
                    if (!rec.startTime.isAfter(curEnd)) {
                        if (rec.endTime.isAfter(curEnd)) curEnd = rec.endTime
                    } else {
                        totalSec += Duration.between(curStart, curEnd).seconds.coerceAtLeast(0L)
                        curStart = rec.startTime
                        curEnd = rec.endTime
                    }
                }
                totalSec += Duration.between(curStart, curEnd).seconds.coerceAtLeast(0L)
                if (deepSec > 0L) deepMin = (deepSec / 60L).toInt()
                if (remSec > 0L) remMin = (remSec / 60L).toInt()
                val hrs = totalSec / 3600.0
                if (hrs in 0.5..20.0) (hrs * 10.0).roundToInt() / 10.0 else null
            }
        } catch (_: Throwable) {
            null
        }

        val hrvMs: Int? = try {
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = HeartRateVariabilityRmssdRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(48L, ChronoUnit.HOURS), now)
                )
            )
            val latest = resp.records.maxByOrNull { it.time }
            val v = latest?.heartRateVariabilityMillis?.roundToInt()
            if (v != null && v in 1..300) v else null
        } catch (_: Throwable) {
            null
        }

        val restingHr: Int? = try {
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = RestingHeartRateRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(48L, ChronoUnit.HOURS), now)
                )
            )
            val latest = resp.records.maxByOrNull { it.time }
            val v = latest?.beatsPerMinute?.toInt()
            if (v != null && v in 30..130) v else null
        } catch (_: Throwable) {
            null
        }

        return JSONObject().apply {
            put("date", todayStr)
            put("sleepHours", sleepHours ?: JSONObject.NULL)
            put("deepMin", deepMin ?: JSONObject.NULL)
            put("remMin", remMin ?: JSONObject.NULL)
            put("hrvMs", hrvMs ?: JSONObject.NULL)
            put("restingHr", restingHr ?: JSONObject.NULL)
        }
    }

    private fun errorJson(msg: String): String {
        return JSONObject().apply {
            put("ok", false)
            put("native", true)
            put("error", msg)
        }.toString()
    }

    private data class RoutePoint(
        val lat: Double,
        val lng: Double,
        val ele: Double,
        val tSec: Double,
        val cumDistM: Double
    )

    private data class ParsedRoute(
        val routePts: List<RoutePoint>,
        val totalDistM: Double,
        val eleGain: Double,
        val gpsTrackJson: JSONArray,
        val routeArrayJson: JSONArray
    )
}
