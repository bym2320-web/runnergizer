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
import kotlin.math.floor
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
                val built = buildWorkoutJsonFromSession(client, session, preferredPlatform)
                if (built != null) {
                    workoutsArr.put(built)
                }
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
                val built = buildWorkoutJsonFromSession(client, session, preferredPlatform)
                if (built != null) {
                    workoutsArr.put(built)
                }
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
     * 특정 연도(예: 2026년 1월 1일 ~ 12월 31일)의 전체 러닝 기록을 Health Connect에서 초고속 일괄 조회합니다.
     * 앱 설치 이전 기록까지 READ_HEALTH_DATA_HISTORY 권한으로 모두 끌어와 연간 결산(Wrapped) 릴스에 사용합니다.
     */
    suspend fun readYearlyRunningSummaryJson(
        preferredPlatform: String,
        year: Int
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

        val zone = ZoneId.systemDefault()
        val yearStart = LocalDate.of(year, 1, 1).atStartOfDay(zone).toInstant()
        val yearEndRaw = LocalDate.of(year + 1, 1, 1).atStartOfDay(zone).toInstant()
        val now = Instant.now()
        val yearEnd = if (yearEndRaw.isAfter(now)) now else yearEndRaw

        if (!yearEnd.isAfter(yearStart)) {
            return JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("empty", true)
                put("year", year)
                put("error", "${year}년 기간에 아직 기록이 없습니다.")
            }.toString()
        }

        val granted = getGrantedPermissions()
        val hasHistory = granted.contains(PERMISSION_READ_HEALTH_DATA_HISTORY)
        val isOlderThan30Days = yearStart.isBefore(now.minus(29L, ChronoUnit.DAYS))
        val effectiveStart = if (isOlderThan30Days && !hasHistory) now.minus(30L, ChronoUnit.DAYS) else yearStart

        return try {
            val allSessions = mutableListOf<ExerciseSessionRecord>()
            var nextToken: String? = null
            var pages = 0
            do {
                val resp = client.readRecords(
                    ReadRecordsRequest(
                        recordType = ExerciseSessionRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(effectiveStart, yearEnd),
                        pageToken = nextToken
                    )
                )
                allSessions.addAll(resp.records)
                nextToken = resp.pageToken
                pages++
            } while (!nextToken.isNullOrBlank() && pages < 25)

            val allRunning = allSessions
                .filter {
                    it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING ||
                        it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
                }
                .sortedBy { it.startTime }

            if (allRunning.isEmpty()) {
                return JSONObject().apply {
                    put("ok", false)
                    put("native", true)
                    put("empty", true)
                    put("year", year)
                    put("historyPermissionGranted", hasHistory)
                    put("needsHistoryPermission", isOlderThan30Days && !hasHistory)
                    put("error", "${year}년 헬스 커넥트 러닝 기록을 찾지 못했어요.")
                }.toString()
            }

            val preferredPkg = PARTNER_PACKAGES[preferredPlatform]
            val scoped = if (preferredPkg != null && allRunning.any { it.metadata.dataOrigin.packageName == preferredPkg }) {
                allRunning.filter { it.metadata.dataOrigin.packageName == preferredPkg }
            } else {
                allRunning
            }.take(400)

            val runsArr = JSONArray()
            var totalKm = 0.0
            var totalDurSec = 0L
            var totalEleM = 0.0
            var totalCal = 0L

            for (session in scoped) {
                val range = TimeRangeFilter.between(session.startTime, session.endTime)
                val originFilter = setOf(session.metadata.dataOrigin)
                val agg = try {
                    client.aggregate(
                        AggregateRequest(
                            metrics = setOf(
                                DistanceRecord.DISTANCE_TOTAL,
                                ExerciseSessionRecord.EXERCISE_DURATION_TOTAL,
                                ElevationGainedRecord.ELEVATION_GAINED_TOTAL,
                                TotalCaloriesBurnedRecord.ENERGY_TOTAL
                            ),
                            timeRangeFilter = range,
                            dataOriginFilter = originFilter
                        )
                    )
                } catch (_: Exception) {
                    try {
                        client.aggregate(
                            AggregateRequest(
                                metrics = setOf(
                                    DistanceRecord.DISTANCE_TOTAL,
                                    ExerciseSessionRecord.EXERCISE_DURATION_TOTAL,
                                    ElevationGainedRecord.ELEVATION_GAINED_TOTAL,
                                    TotalCaloriesBurnedRecord.ENERGY_TOTAL
                                ),
                                timeRangeFilter = range
                            )
                        )
                    } catch (_: Exception) {
                        null
                    }
                }

                var distM = agg?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters ?: 0.0
                var miniRouteJson: JSONArray? = null
                var routeDistM = 0.0
                val routeRes = session.exerciseRouteResult
                if (routeRes is ExerciseRouteResult.Data && routeRes.exerciseRoute.route.size >= 4) {
                    val locs = routeRes.exerciseRoute.route
                    var minLat = Double.POSITIVE_INFINITY
                    var maxLat = Double.NEGATIVE_INFINITY
                    var minLng = Double.POSITIVE_INFINITY
                    var maxLng = Double.NEGATIVE_INFINITY
                    for (i in locs.indices) {
                        val l = locs[i]
                        if (l.latitude < minLat) minLat = l.latitude
                        if (l.latitude > maxLat) maxLat = l.latitude
                        if (l.longitude < minLng) minLng = l.longitude
                        if (l.longitude > maxLng) maxLng = l.longitude
                        if (i > 0) {
                            val d = haversineMeters(locs[i - 1].latitude, locs[i - 1].longitude, l.latitude, l.longitude)
                            if (d < 500.0) routeDistM += d
                        }
                    }
                    val latSpan = (maxLat - minLat).coerceAtLeast(0.0002)
                    val cosLat = cos(Math.toRadians((minLat + maxLat) / 2.0)).coerceAtLeast(0.2)
                    val lngSpan = ((maxLng - minLng) * cosLat).coerceAtLeast(0.0002)
                    val maxSpan = maxOf(latSpan, lngSpan)
                    val maxPts = 28
                    val step = if (locs.size > maxPts) (locs.size - 1).toDouble() / (maxPts - 1).toDouble() else 1.0
                    val cnt = minOf(maxPts, locs.size)
                    val mr = JSONArray()
                    for (k in 0 until cnt) {
                        val l = locs[(k * step).roundToInt().coerceIn(0, locs.lastIndex)]
                        val nx = (((l.longitude - minLng) * cosLat) / maxSpan).coerceIn(0.0, 1.0)
                        val ny = ((maxLat - l.latitude) / maxSpan).coerceIn(0.0, 1.0)
                        mr.put(JSONArray().put((nx * 1000.0).roundToInt() / 1000.0).put((ny * 1000.0).roundToInt() / 1000.0))
                    }
                    miniRouteJson = mr
                }
                if (distM < 50.0 && routeDistM >= 50.0) distM = routeDistM
                if (distM < 100.0) continue

                val elapsed = Duration.between(session.startTime, session.endTime).seconds.coerceAtLeast(60L)
                val segActive = computeActiveDurationSec(session, elapsed)
                val aggActive = agg?.get(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL)?.seconds ?: elapsed
                var activeSec = minOf(segActive, aggActive).coerceIn(60L, elapsed)
                if (activeSec >= elapsed - 3L) {
                    val spAvg = try {
                        client.aggregate(
                            AggregateRequest(
                                metrics = setOf(SpeedRecord.SPEED_AVG),
                                timeRangeFilter = range,
                                dataOriginFilter = originFilter
                            )
                        )[SpeedRecord.SPEED_AVG]?.inMetersPerSecond ?: 0.0
                    } catch (_: Exception) {
                        0.0
                    }
                    if (spAvg in 1.2..7.5) {
                        val implied = floor(distM / spAvg).toLong()
                        if (implied in maxOf(60L, (elapsed * 0.15).toLong())..(elapsed - 15L)) {
                            activeSec = implied
                        }
                    }
                }

                val distKm = (floor((distM / 1000.0 + 1e-6) * 100.0) / 100.0).coerceAtLeast(0.1)
                val eleM = (agg?.get(ElevationGainedRecord.ELEVATION_GAINED_TOTAL)?.inMeters ?: 0.0).coerceAtLeast(0.0)
                val kcal = (agg?.get(TotalCaloriesBurnedRecord.ENERGY_TOTAL)?.inKilocalories ?: (distKm * 65.0)).roundToInt()
                val zonedStart = session.startTime.atZone(zone)

                totalKm += distKm
                totalDurSec += activeSec
                totalEleM += eleM
                totalCal += kcal

                runsArr.put(
                    JSONObject().apply {
                        put("id", "hc_${session.metadata.id}")
                        put("date", DATE_FMT.format(zonedStart))
                        put("time", TIME_FMT.format(zonedStart))
                        put("distKm", distKm)
                        put("durationSec", activeSec.toInt())
                        put("eleM", eleM.roundToInt())
                        put("calories", kcal)
                        if (miniRouteJson != null) put("miniRoute", miniRouteJson)
                    }
                )
            }

            JSONObject().apply {
                put("ok", true)
                put("native", true)
                put("year", year)
                put("historyPermissionGranted", hasHistory)
                put("partial30DaysOnly", isOlderThan30Days && !hasHistory)
                put("totalRuns", runsArr.length())
                put("totalKm", (totalKm * 10.0).roundToInt() / 10.0)
                put("totalDurationSec", totalDurSec)
                put("totalElevationM", totalEleM.roundToInt())
                put("totalCalories", totalCal)
                put("runs", runsArr)
            }.toString()
        } catch (_: SecurityException) {
            JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsHistoryPermission", isOlderThan30Days)
                put("needsPermission", !isOlderThan30Days)
                put("year", year)
                put("error", "2026년 전체 기록을 불러오려면 헬스 커넥트 [과거 데이터 접근] 권한을 허용해 주세요.")
            }.toString()
        } catch (e: Exception) {
            errorJson("${year}년 연간 기록 조회 중 오류가 발생했습니다: ${e.message}")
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
        val rawDistKm = (parsed.totalDistM / 1000.0).coerceAtLeast(0.1)
        val elapsedSec = Duration.between(startTime, endTime).seconds.coerceAtLeast(60L)
        val routeIntervals = computeActiveIntervalsFromRoute(parsed.routePts, startTime)
        val routeActiveSec = totalDurationSec(routeIntervals)
        val durSec = if (routeActiveSec in 60L..elapsedSec) routeActiveSec else elapsedSec
        val routeHasPause = durSec < elapsedSec - 3L
        val cleanRouteEle = computeDistanceBasedElevationGain(parsed.routePts, startTime, routeIntervals, routeHasPause)
        val avgPaceSec = floor(durSec.toDouble() / rawDistKm + 1e-4).toInt().coerceIn(150, 1200)
        val splits = computeSplitsFromRoute(parsed.routePts, hrSamples, startTime, avgHr)

        return JSONObject().apply {
            put("ok", true)
            put("workoutId", "hc_$sessionId")
            put("hcSessionId", sessionId)
            put("routeStatus", "data")
            put("elevationGain", cleanRouteEle.roundToInt())
            put("gpsTrack", parsed.gpsTrackJson)
            put("route", parsed.routeArrayJson)
            if (splits.length() > 0) {
                put("splits", splits)
            }
            put("routeActiveDurationSec", durSec.toInt())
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
    ): JSONObject? {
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
        // SpeedRecord / StepsCadenceRecord 집계는 권한 미허용 시 핵심 집계를 깨지 않도록 독립 조회
        val aggSpeedAvgMps = try {
            val spAgg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(SpeedRecord.SPEED_AVG),
                    timeRangeFilter = range,
                    dataOriginFilter = originFilter
                )
            )
            spAgg[SpeedRecord.SPEED_AVG]?.inMetersPerSecond ?: 0.0
        } catch (_: Exception) {
            try {
                client.aggregate(
                    AggregateRequest(
                        metrics = setOf(SpeedRecord.SPEED_AVG),
                        timeRangeFilter = range
                    )
                )[SpeedRecord.SPEED_AVG]?.inMetersPerSecond ?: 0.0
            } catch (_: Exception) {
                0.0
            }
        }
        val aggCadRate = try {
            val cdAgg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(StepsCadenceRecord.RATE_AVG),
                    timeRangeFilter = range,
                    dataOriginFilter = originFilter
                )
            )
            cdAgg[StepsCadenceRecord.RATE_AVG] ?: 0.0
        } catch (_: Exception) {
            try {
                client.aggregate(
                    AggregateRequest(
                        metrics = setOf(StepsCadenceRecord.RATE_AVG),
                        timeRangeFilter = range
                    )
                )[StepsCadenceRecord.RATE_AVG] ?: 0.0
            } catch (_: Exception) {
                0.0
            }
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

        // 2. 속도 레코드 (레코드 구간 + 샘플 전체 조회)
        val allSpeedRecords = try {
            readAllRecords(client, SpeedRecord::class, range)
        } catch (_: Exception) {
            emptyList()
        }
        val scopedSpeedRecords = filterByOriginOrAll(allSpeedRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .sortedBy { it.startTime }
        val speedSamples = scopedSpeedRecords
            .flatMap { it.samples }
            .sortedBy { it.time }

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

        // 4. GPS 경로를 먼저 파싱해 활성 구간 판정과 고도·스플릿에 모두 활용
        var gpsTrack = JSONArray()
        var routeArray = JSONArray()
        var routePts: List<RoutePoint> = emptyList()
        var routeDistM = 0.0
        var routeEleGain = 0.0
        var routeNeedsConsent = false
        var routeStatus = "no_data"

        val preliminaryAvgHr = aggResult?.get(HeartRateRecord.BPM_AVG)?.toInt()?.takeIf { it in 35..230 }
            ?: if (hrSamples.isNotEmpty()) hrSamples.map { it.beatsPerMinute }.average().roundToInt() else 0

        when (val routeResult = session.exerciseRouteResult) {
            is ExerciseRouteResult.Data -> {
                routeStatus = "data"
                val parsed = parseRouteLocations(routeResult.exerciseRoute.route, session.startTime, hrSamples, preliminaryAvgHr)
                gpsTrack = parsed.gpsTrackJson
                routeArray = parsed.routeArrayJson
                routePts = parsed.routePts
                routeDistM = parsed.totalDistM
                routeEleGain = parsed.eleGain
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

        // 5. 실제 활성 운동 시간 및 활성 구간(일시정지 제외) 6단계 정밀 추출
        val elapsedSec = Duration.between(session.startTime, session.endTime).seconds.coerceAtLeast(60L)
        val aggActiveSec = aggResult?.get(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL)?.seconds ?: elapsedSec
        val effectiveDistM = if (distanceMeters > 50.0) distanceMeters else routeDistM

        // 거리 50m 미만 & 속도 샘플도 없는 실수/취소 빈 세션(예: 10초 만에 취소한 0.0km 세션)은 제외
        if (effectiveDistM < 50.0 && speedSamples.size < 3) {
            return null
        }

        val activeTimeline = resolveActiveTimeline(
            session = session,
            elapsedSec = elapsedSec,
            aggActiveSec = aggActiveSec,
            officialDistM = effectiveDistM,
            distRecords = distRecords,
            speedRecords = scopedSpeedRecords,
            speedSamples = speedSamples,
            aggSpeedAvgMps = aggSpeedAvgMps,
            routePts = routePts
        )
        var activeDurationSec = activeTimeline.activeDurationSec
        val activeIntervals = activeTimeline.intervals
        val hasConfirmedPause = activeDurationSec < elapsedSec - 3L

        // 일시정지가 확인된 경우(speed_gaps_verified 등) 구간 경계 1~4초 손실을 삼성헬스 공식 평균속도(SPEED_AVG) 역산값으로 1초 단위 정밀 보정
        // 예: rawDistM=5009.9m, aggSpeedAvgMps=2.694 m/s -> 5009.9 / 2.694 = 1859.65s -> 1859s (30:59 정확 일치!)
        if (hasConfirmedPause && effectiveDistM >= 500.0 && aggSpeedAvgMps in 1.2..7.5) {
            val speedImpliedSec = floor(effectiveDistM / aggSpeedAvgMps).toLong()
            if (speedImpliedSec in 60L..elapsedSec && abs(speedImpliedSec - activeDurationSec) <= 15L) {
                activeDurationSec = speedImpliedSec
            }
        }

        // 6. 평균/최대 심박수 (삼성헬스 공식 기준: 활성 구간 심박 샘플 단순 산술 평균 반올림 -> 141bpm / 151bpm 정확 일치!)
        val aggAvgHr = aggResult?.get(HeartRateRecord.BPM_AVG)?.toInt() ?: 0
        val aggMaxHr = aggResult?.get(HeartRateRecord.BPM_MAX)?.toInt() ?: 0
        val activeHrSamples = if (hasConfirmedPause && hrSamples.isNotEmpty()) {
            hrSamples.filter { isInstantInIntervals(it.time, activeIntervals, toleranceMs = 2000L) }
        } else {
            hrSamples
        }
        val effectiveHrSamples = if (activeHrSamples.size >= 3) activeHrSamples else hrSamples
        val avgHr = when {
            effectiveHrSamples.size >= 3 ->
                effectiveHrSamples.map { it.beatsPerMinute }.average().roundToInt()
            aggAvgHr in 35..230 -> aggAvgHr
            else -> 0
        }
        val maxHr = when {
            hasConfirmedPause && effectiveHrSamples.isNotEmpty() ->
                maxOf(avgHr, effectiveHrSamples.maxOf { it.beatsPerMinute }.toInt())
            aggMaxHr in 35..230 -> maxOf(avgHr, aggMaxHr)
            effectiveHrSamples.isNotEmpty() -> maxOf(avgHr, effectiveHrSamples.maxOf { it.beatsPerMinute }.toInt())
            else -> 0
        }

        // 7. 케이던스 (1순위 활성 구간 StepsCadenceRecord 시간 가중 평균 -> 2순위 일시정지 제외 StepsRecord / 순수 운동시간(분))
        val allCadRecords = try {
            readAllRecords(client, StepsCadenceRecord::class, range)
        } catch (_: Exception) {
            emptyList()
        }
        val scopedCadSamples = filterByOriginOrAll(allCadRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .flatMap { it.samples }
            .filter { it.rate > 40.0 && it.rate < 240.0 }
            .sortedBy { it.time }

        val activeCadSamples = if (hasConfirmedPause && scopedCadSamples.isNotEmpty()) {
            scopedCadSamples.filter { isInstantInIntervals(it.time, activeIntervals, toleranceMs = 2000L) }
        } else {
            scopedCadSamples
        }
        val effectiveCadSamples = if (activeCadSamples.size >= 3) activeCadSamples else scopedCadSamples

        var cadence = if (effectiveCadSamples.isNotEmpty()) {
            val rawRates = effectiveCadSamples.map { it.rate }
            val isSingleFoot = rawRates.none { it >= 135.0 } && rawRates.average() < 115.0
            val normalizedPairs = effectiveCadSamples.map { sample ->
                sample.time to (if (isSingleFoot) sample.rate * 2.0 else sample.rate)
            }
            val runningPairs = normalizedPairs.filter { it.second >= 120.0 }
            val targetPairs = if (runningPairs.size >= (normalizedPairs.size * 0.4).toInt().coerceAtLeast(3)) {
                runningPairs
            } else {
                normalizedPairs
            }
            computeTimeWeightedAveragePairs(targetPairs).roundToInt().coerceIn(100, 235)
        } else {
            0
        }

        if (cadence == 0 && aggCadRate > 40.0 && aggCadRate < 240.0 && !hasConfirmedPause) {
            val normAggCad = if (aggCadRate < 115.0) aggCadRate * 2.0 else aggCadRate
            cadence = normAggCad.roundToInt().coerceIn(100, 235)
        }

        var debugStepsUsed = 0.0
        if (cadence == 0) {
            val allStepRecords = try {
                readAllRecords(client, StepsRecord::class, range)
            } catch (_: Exception) {
                emptyList()
            }
            val scopedSteps = filterByOriginOrAll(allStepRecords, originPkg) { it.metadata.dataOrigin.packageName }
            val aggSteps = aggResult?.get(StepsRecord.COUNT_TOTAL)?.toDouble() ?: 0.0

            val totalSteps = if (hasConfirmedPause && scopedSteps.size >= 2) {
                // 일시정지 구간 안에 완전히 갇힌 걸음 버킷만 제외하고, 활성 구간과 겹치는 버킷은 온전히 포함
                val pauseIntervals = subtractIntervals(
                    TimeInterval(session.startTime.toEpochMilli(), session.endTime.toEpochMilli()),
                    activeIntervals
                )
                var activeBucketSteps = 0.0
                var pausedOnlySteps = 0.0
                for (sr in scopedSteps) {
                    val sMs = sr.startTime.toEpochMilli()
                    val eMs = sr.endTime.toEpochMilli()
                    if (eMs <= sMs) continue
                    val fullyInPause = pauseIntervals.any { p -> sMs >= p.startMs - 1000L && eMs <= p.endMs + 1000L }
                    if (fullyInPause) {
                        pausedOnlySteps += sr.count
                    } else {
                        val recMs = (eMs - sMs).toDouble()
                        val ovStart = maxOf(sMs, session.startTime.toEpochMilli())
                        val ovEnd = minOf(eMs, session.endTime.toEpochMilli())
                        val ratio = ((ovEnd - ovStart).coerceAtLeast(0L) / recMs).coerceIn(0.0, 1.0)
                        activeBucketSteps += sr.count * ratio
                    }
                }
                if (aggSteps > 100.0 && pausedOnlySteps > 0.0 && pausedOnlySteps < aggSteps * 0.45) {
                    (aggSteps - pausedOnlySteps).coerceAtLeast(100.0)
                } else if (aggSteps > 100.0 && activeBucketSteps > aggSteps * 1.15) {
                    // 중복 기록(일상+운동) 방지: 공식 aggSteps 상한 적용
                    aggSteps
                } else if (activeBucketSteps > 100.0) {
                    activeBucketSteps
                } else {
                    aggSteps
                }
            } else if (aggSteps > 100.0) {
                aggSteps
            } else {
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
            debugStepsUsed = totalSteps
            val denomMin = activeDurationSec / 60.0
            if (totalSteps > 100.0 && denomMin >= 1.0) {
                val estCad = floor(totalSteps / denomMin + 1e-4).toInt()
                if (estCad in 110..235) {
                    cadence = estCad
                }
            }
        }

        // 8. 소모 칼로리 (삼성헬스는 TotalCaloriesBurnedRecord가 공식 '운동 칼로리'(514kcal)이고 ActiveCalories는 일부(183kcal)만 내려옴!)
        var activeKcal = try {
            val activeAgg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                    timeRangeFilter = range,
                    dataOriginFilter = originFilter
                )
            )
            activeAgg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: 0.0
        } catch (_: Exception) {
            0.0
        }
        if (activeKcal <= 10.0) {
            activeKcal = try {
                val activeAggAny = client.aggregate(
                    AggregateRequest(
                        metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                        timeRangeFilter = range
                    )
                )
                activeAggAny[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: 0.0
            } catch (_: Exception) {
                0.0
            }
        }
        if (activeKcal <= 10.0) {
            activeKcal = try {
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
        val kcal = if (originPkg == PKG_SAMSUNG_HEALTH) {
            if (totalKcal > 10.0) totalKcal else activeKcal
        } else {
            if (activeKcal > 10.0) activeKcal else totalKcal
        }

        // 9. 획득 고도 (삼성헬스 공식 ElevationGainedRecord 최우선! ±5초 경계 허용 + 세션 매칭 우선 + 일상 계단·일시정지 제외 + 0m 공식값 보존)
        val eleRange = TimeRangeFilter.between(
            session.startTime.minusSeconds(5),
            session.endTime.plusSeconds(5)
        )
        val allEleRecords = try {
            readAllRecords(client, ElevationGainedRecord::class, eleRange)
        } catch (_: Exception) {
            emptyList()
        }
        val scopedEleRecords = filterByOriginOrAll(allEleRecords, originPkg) { it.metadata.dataOrigin.packageName }
            .sortedBy { it.startTime }
        val aggEleObj = aggResult?.get(ElevationGainedRecord.ELEVATION_GAINED_TOTAL)
        val aggEleGain = aggEleObj?.inMeters

        // GPS 경로가 있고 일시정지 구간이 확인됐다면, 일시정지 중 GPS 고도 드리프트를 제외한 거리 기반 고도로 재계산
        if (routePts.size >= 4) {
            routeEleGain = computeDistanceBasedElevationGain(routePts, session.startTime, activeIntervals, hasConfirmedPause)
        }

        val eleResolved = resolveOfficialElevationGain(
            session = session,
            scopedEleRecords = scopedEleRecords,
            aggEleGain = aggEleGain,
            activeIntervals = activeIntervals,
            hasConfirmedPause = hasConfirmedPause,
            routeEleGain = routeEleGain
        )
        val elevationGain = eleResolved.meters
        val hasOfficialElevation = eleResolved.isOfficial
        val elevationSource = eleResolved.source

        // 최종 거리 (삼성헬스 공식 표시 기준: 소수점 둘째 자리 절사! 5.006km -> 5.00km)
        // 평균 페이스는 절사 전 정밀 거리(rawDistKm)로 계산 후 삼성헬스 동일 초 단위 절사!
        var rawDistKm = distanceMeters / 1000.0
        if (rawDistKm < 0.05 && routeDistM > 50.0) {
            rawDistKm = routeDistM / 1000.0
        }
        val safeRawDistKm = rawDistKm.coerceAtLeast(0.1)
        val finalDistKm = (floor((safeRawDistKm + 1e-6) * 100.0) / 100.0).coerceAtLeast(0.1)

        // 평균 페이스: 정밀 거리(rawDistKm) 기준 반올림 -> 1859/5.0099=371.06 (6'11"), 2189/7.0031=312.58 (5'13") 정확 일치!
        val avgPaceSec = (activeDurationSec.toDouble() / safeRawDistKm).roundToInt().coerceIn(150, 1200)
        val finalCalories = if (kcal > 10.0) kcal.roundToInt() else (finalDistKm * 65.0).roundToInt()

        val hcDebugObj = JSONObject().apply {
            put("origin", originPkg)
            put("elapsedSec", elapsedSec)
            put("aggActiveSec", aggActiveSec)
            put("activeSec", activeDurationSec)
            put("method", activeTimeline.method)
            put("intervalCount", activeIntervals.size)
            put("segCount", session.segments.size)
            put("lapCount", session.laps.size)
            put("distRecCount", distRecords.size)
            put("speedRecCount", scopedSpeedRecords.size)
            put("speedSampleCount", speedSamples.size)
            put("aggSpeedMps", (aggSpeedAvgMps * 1000.0).roundToInt() / 1000.0)
            put("rawDistM", (effectiveDistM * 10.0).roundToInt() / 10.0)
            put("hrCount", hrSamples.size)
            put("aggAvgHr", aggAvgHr)
            put("cadSampleCount", scopedCadSamples.size)
            put("aggCadRate", (aggCadRate * 10.0).roundToInt() / 10.0)
            put("stepsUsed", debugStepsUsed.roundToInt())
            put("routePts", routePts.size)
            put("routeStatus", routeStatus)
            put("activeKcal", activeKcal.roundToInt())
            put("totalKcal", totalKcal.roundToInt())
            put("eleSource", elevationSource)
            put("hasOfficialEle", hasOfficialElevation)
            put("aggEleM", aggEleGain?.let { (it * 10.0).roundToInt() / 10.0 } ?: -1.0)
            put("eleRecCount", scopedEleRecords.size)
            put("routeEleM", (routeEleGain * 10.0).roundToInt() / 10.0)
            put("eleRecs", eleResolved.debugSummary)
        }

        // 8. 1km 정밀 스플릿 산출 (4단계 우선순위 · 일시정지 구간 제외!)
        val splits = computeAccurateSplits(
            session = session,
            routePts = routePts,
            distRecords = distRecords,
            speedSamples = speedSamples,
            hrSamples = effectiveHrSamples,
            activeIntervals = activeIntervals,
            hasConfirmedPause = hasConfirmedPause,
            totalDistKm = safeRawDistKm,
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
            put("hasOfficialElevation", hasOfficialElevation)
            put("elevationSource", elevationSource)
            put("calories", finalCalories)
            put("splits", splits)
            put("gpsTrack", gpsTrack)
            put("route", routeArray)
            put("hcDebug", hcDebugObj)
        }
    }

    private data class TimeInterval(val startMs: Long, val endMs: Long)

    private data class ElevationResolved(
        val meters: Double,
        val isOfficial: Boolean,
        val source: String,
        val debugSummary: String
    )

    /**
     * 삼성헬스 공식 상승고도(ElevationGainedRecord) 정밀 추출:
     *  1) 세션 시작·종료 시각과 ±15초 이내로 정확히 매칭되는 운동 전용 레코드 최우선 (일상 계단 혼입 차단, 0m 공식값 보존!)
     *  2) 세션 범위(±5초) 안에 완전히 포함되며 일시정지 구간에 갇히지 않은 레코드 합산 (중복 방지 위해 공식 집계와 교차 비교)
     *  3) Health Connect 공식 ELEVATION_GAINED_TOTAL 집계값이 존재하면(0.0m 포함) 그대로 채택
     *  4) 삼성헬스가 ElevationGainedRecord를 단 1건도 내려주지 않은 경우에만 GPS 경로 거리 기반 상승고도로 폴백
     */
    private fun resolveOfficialElevationGain(
        session: ExerciseSessionRecord,
        scopedEleRecords: List<ElevationGainedRecord>,
        aggEleGain: Double?,
        activeIntervals: List<TimeInterval>,
        hasConfirmedPause: Boolean,
        routeEleGain: Double
    ): ElevationResolved {
        val sessStartMs = session.startTime.toEpochMilli()
        val sessEndMs = session.endTime.toEpochMilli()
        val debugParts = scopedEleRecords.take(8).joinToString(",") { r ->
            val ds = ((r.startTime.toEpochMilli() - sessStartMs) / 1000L)
            val de = ((r.endTime.toEpochMilli() - sessEndMs) / 1000L)
            "${(r.elevation.inMeters * 10.0).roundToInt() / 10.0}m(${ds}s..${de}s)"
        }

        // 1순위: 운동 세션 전체와 시작/종료 시각이 정확히 매칭(±15초)되는 삼성헬스 공식 운동 고도 레코드
        val exactSessionRecs = scopedEleRecords.filter { r ->
            abs(r.startTime.toEpochMilli() - sessStartMs) <= 15_000L &&
                abs(r.endTime.toEpochMilli() - sessEndMs) <= 15_000L
        }
        if (exactSessionRecs.isNotEmpty()) {
            // 중복 레코드가 여러 개면 가장 최근/대표 1건(또는 최대값)을 사용해 2배 합산 방지
            val best = exactSessionRecs.maxByOrNull { it.elevation.inMeters } ?: exactSessionRecs.first()
            return ElevationResolved(
                meters = best.elevation.inMeters.coerceAtLeast(0.0),
                isOfficial = true,
                source = "hc_session_record",
                debugSummary = debugParts
            )
        }

        // 2순위: 세션 내부(±5초)에 완전히 포함된 분할 ElevationGainedRecord들 (일상 계단 버킷 및 일시정지 구간 제외)
        val containedRecs = scopedEleRecords.filter { r ->
            r.startTime.toEpochMilli() >= sessStartMs - 5_000L &&
                r.endTime.toEpochMilli() <= sessEndMs + 5_000L
        }
        if (containedRecs.isNotEmpty()) {
            val pauseIntervals = if (hasConfirmedPause) {
                subtractIntervals(TimeInterval(sessStartMs, sessEndMs), activeIntervals)
            } else {
                emptyList()
            }
            val activeEleRecs = if (pauseIntervals.isNotEmpty()) {
                containedRecs.filterNot { r ->
                    val sMs = r.startTime.toEpochMilli()
                    val eMs = r.endTime.toEpochMilli()
                    pauseIntervals.any { p -> sMs >= p.startMs - 1000L && eMs <= p.endMs + 1000L }
                }
            } else {
                containedRecs
            }
            val sumActive = activeEleRecs.sumOf { it.elevation.inMeters.coerceAtLeast(0.0) }
            // 중복 구간(겹치는 레코드) 합산으로 뻥튀기되는 것을 방지: aggEleGain이 있고 sumActive보다 작으면 aggEleGain 채택
            val chosen = if (aggEleGain != null && aggEleGain >= 0.0 && sumActive > aggEleGain * 1.15) {
                aggEleGain
            } else {
                sumActive
            }
            return ElevationResolved(
                meters = chosen.coerceAtLeast(0.0),
                isOfficial = true,
                source = "hc_records",
                debugSummary = debugParts
            )
        }

        // 3순위: Health Connect 공식 중복제거 집계 ELEVATION_GAINED_TOTAL (값이 0.0m여도 레코드가 있었으면 공식값 인정)
        if (aggEleGain != null && aggEleGain >= 0.0) {
            return ElevationResolved(
                meters = aggEleGain,
                isOfficial = true,
                source = "hc_aggregate",
                debugSummary = debugParts
            )
        }

        // 4순위: 삼성헬스가 ElevationGainedRecord를 아예 제공하지 않았을 때만 GPS 거리 기반 상승고도로 폴백
        if (routeEleGain > 0.0) {
            return ElevationResolved(
                meters = routeEleGain,
                isOfficial = false,
                source = "gps_fallback",
                debugSummary = debugParts
            )
        }

        return ElevationResolved(
            meters = 0.0,
            isOfficial = false,
            source = "none",
            debugSummary = debugParts
        )
    }

    /**
     * 일시정지 구간의 GPS 고도 드리프트를 제외하고, 거리 기반(~40m 창) 이동평균 + 히스테리시스로
     * GPS 고도 노이즈 뻥튀기를 억제한 현실적인 누적 상승고도를 산출합니다.
     */
    private fun computeDistanceBasedElevationGain(
        routePts: List<RoutePoint>,
        sessionStart: Instant,
        activeIntervals: List<TimeInterval>,
        hasConfirmedPause: Boolean
    ): Double {
        if (routePts.size < 4) return 0.0
        val startEpoch = sessionStart.toEpochMilli()
        val activePts = if (hasConfirmedPause && activeIntervals.isNotEmpty()) {
            routePts.filter { pt ->
                val tMs = startEpoch + (pt.tSec * 1000.0).toLong()
                activeIntervals.any { iv -> tMs >= iv.startMs - 2000L && tMs <= iv.endMs + 2000L }
            }
        } else {
            routePts
        }
        val pts = if (activePts.size >= 4) activePts else routePts
        // 모두 0.0m(고도 미기록)이면 0 반환
        val minAlt = pts.minOf { it.ele }
        val maxAlt = pts.maxOf { it.ele }
        val span = maxAlt - minAlt
        if (span < 0.8) return 0.0

        // 약 40m 거리 반경(±20m) 내 포인트 평균으로 1초 단위 GPS 고도 출렁임 제거
        val halfRadiusM = if (span < 15.0) 25.0 else 20.0
        val smoothed = DoubleArray(pts.size)
        var lo = 0
        var hi = 0
        var winSum = 0.0
        for (i in pts.indices) {
            val d = pts[i].cumDistM
            while (hi < pts.size && pts[hi].cumDistM <= d + halfRadiusM) {
                winSum += pts[hi].ele
                hi++
            }
            while (lo < i && pts[lo].cumDistM < d - halfRadiusM) {
                winSum -= pts[lo].ele
                lo++
            }
            val cnt = (hi - lo).coerceAtLeast(1)
            smoothed[i] = winSum / cnt
        }

        // 히스테리시스 임계값: GPS ±2m 노이즈 뻥튀기 방지 (평지 1.8m, 일반 2.8m, 산악 3.5m)
        val threshold = when {
            span < 15.0 -> 1.8
            span < 50.0 -> 2.8
            else -> 3.5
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

    private data class ActiveTimeline(
        val activeDurationSec: Long,
        val intervals: List<TimeInterval>,
        val method: String
    )

    private fun mergeIntervals(raw: List<TimeInterval>, gapToleranceMs: Long = 0L): List<TimeInterval> {
        val valid = raw.filter { it.endMs > it.startMs }.sortedBy { it.startMs }
        if (valid.isEmpty()) return emptyList()
        val out = mutableListOf(valid.first())
        for (i in 1 until valid.size) {
            val cur = valid[i]
            val last = out.last()
            if (cur.startMs <= last.endMs + gapToleranceMs) {
                if (cur.endMs > last.endMs) {
                    out[out.lastIndex] = TimeInterval(last.startMs, cur.endMs)
                }
            } else {
                out.add(cur)
            }
        }
        return out
    }

    private fun subtractIntervals(base: TimeInterval, removes: List<TimeInterval>): List<TimeInterval> {
        if (base.endMs <= base.startMs) return emptyList()
        val mergedRem = mergeIntervals(removes)
        if (mergedRem.isEmpty()) return listOf(base)
        val out = mutableListOf<TimeInterval>()
        var cursor = base.startMs
        for (rem in mergedRem) {
            if (rem.endMs <= cursor) continue
            if (rem.startMs >= base.endMs) break
            if (rem.startMs > cursor) {
                out.add(TimeInterval(cursor, minOf(rem.startMs, base.endMs)))
            }
            cursor = maxOf(cursor, rem.endMs)
        }
        if (cursor < base.endMs) {
            out.add(TimeInterval(cursor, base.endMs))
        }
        return out
    }

    private fun totalDurationSec(intervals: List<TimeInterval>): Long {
        val ms = intervals.sumOf { (it.endMs - it.startMs).coerceAtLeast(0L) }
        return (ms / 1000.0).roundToInt().toLong()
    }

    private fun isInstantInIntervals(inst: Instant, intervals: List<TimeInterval>, toleranceMs: Long = 0L): Boolean {
        val t = inst.toEpochMilli()
        return intervals.any { t >= it.startMs - toleranceMs && t <= it.endMs + toleranceMs }
    }

    /**
     * 삼성헬스 · 가민 · NRC · 스트라바 모든 일시정지 저장 패턴을 포괄하는 6단계 활성 운동 구간 추출 엔진.
     *  1) session.segments (PAUSE/REST 차감 OR 활성 RUNNING 세그먼트 합집합)
     *  2) Health Connect 공식 EXERCISE_DURATION_TOTAL
     *  3) 분할 DistanceRecord 활성 구간 (거리 > 0.5m 구간이 공식 거리 90%+ 커버 시)
     *  4) GPS ExerciseRoute 실측 이동 구간 (제자리 정지·저속 정지 제외)
     *  5) SpeedRecord 레코드 공백 및 샘플 공백·저속 정지 제외 (공식 거리와 물리적 적분 거리 교차검증 필수!)
     *  6) SpeedRecord.SPEED_AVG 공식 평균 속도 기반 보정 (위 1~5가 일시정지 미탐지 시 최후 교차검증)
     */
    private fun resolveActiveTimeline(
        session: ExerciseSessionRecord,
        elapsedSec: Long,
        aggActiveSec: Long,
        officialDistM: Double,
        distRecords: List<DistanceRecord>,
        speedRecords: List<SpeedRecord>,
        speedSamples: List<SpeedRecord.Sample>,
        aggSpeedAvgMps: Double,
        routePts: List<RoutePoint>
    ): ActiveTimeline {
        val baseInterval = TimeInterval(session.startTime.toEpochMilli(), session.endTime.toEpochMilli())
        val baseList = listOf(baseInterval)
        val minReasonableSec = maxOf(60L, (elapsedSec * 0.15).toLong())

        // 1) session.segments (PAUSE/REST 차감 + 활성 세그먼트 합집합 모두 지원!)
        val segs = session.segments
        if (segs.isNotEmpty()) {
            val pauseSegs = segs.filter {
                it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE ||
                    it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST
            }
            if (pauseSegs.isNotEmpty()) {
                val activeList = subtractIntervals(
                    baseInterval,
                    pauseSegs.map { TimeInterval(it.startTime.toEpochMilli(), it.endTime.toEpochMilli()) }
                )
                val sec = totalDurationSec(activeList)
                if (sec in minReasonableSec..(elapsedSec - 3L)) {
                    val finalSec = if (aggActiveSec in minReasonableSec until sec) aggActiveSec else sec
                    return ActiveTimeline(finalSec, activeList, "segments_pause")
                }
            }
            val activeSegs = segs.filter {
                it.segmentType != ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE &&
                    it.segmentType != ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST
            }
            if (activeSegs.isNotEmpty()) {
                val mergedActive = mergeIntervals(
                    activeSegs.map { TimeInterval(it.startTime.toEpochMilli(), it.endTime.toEpochMilli()) },
                    gapToleranceMs = 2_000L
                )
                val sec = totalDurationSec(mergedActive)
                if (sec in minReasonableSec..(elapsedSec - 3L)) {
                    val finalSec = if (aggActiveSec in minReasonableSec until sec) aggActiveSec else sec
                    return ActiveTimeline(finalSec, mergedActive, "segments_active")
                }
            }
        }

        // 2) 공식 EXERCISE_DURATION_TOTAL이 이미 일시정지를 제외한 값을 준 경우 우선 시간 기준 확보
        val hasAggPause = aggActiveSec in minReasonableSec..(elapsedSec - 3L)

        // 3) 분할 DistanceRecord 활성 구간 (삼성헬스가 일시정지를 비우고 여러 DistanceRecord로 기록한 경우)
        if (distRecords.size >= 2) {
            val movingDistRecs = distRecords.filter { it.distance.inMeters > 0.5 }
            val coveredDistM = movingDistRecs.sumOf { it.distance.inMeters }
            if (movingDistRecs.isNotEmpty() && (officialDistM <= 50.0 || coveredDistM >= officialDistM * 0.90)) {
                val mergedDist = mergeIntervals(
                    movingDistRecs.map { TimeInterval(it.startTime.toEpochMilli(), it.endTime.toEpochMilli()) },
                    gapToleranceMs = 5_000L
                )
                val sec = totalDurationSec(mergedDist)
                if (sec in minReasonableSec..(elapsedSec - 5L)) {
                    val finalSec = if (hasAggPause && abs(aggActiveSec - sec) <= 15L) aggActiveSec else sec
                    return ActiveTimeline(finalSec, mergedDist, "dist_records")
                }
            }
        }

        // 4) GPS ExerciseRoute 실측 이동 구간
        if (routePts.size >= 6) {
            val routeIntervals = computeActiveIntervalsFromRoute(routePts, session.startTime)
            val sec = totalDurationSec(routeIntervals)
            if (sec in minReasonableSec..(elapsedSec - 5L)) {
                val finalSec = if (hasAggPause && abs(aggActiveSec - sec) <= 15L) aggActiveSec else sec
                return ActiveTimeline(finalSec, routeIntervals, "gps_route")
            }
        }

        // 5A) 분할 SpeedRecord 레코드 자체의 공백 (일시정지 구간에 SpeedRecord 자체가 끊긴 경우)
        if (speedRecords.size >= 2) {
            val mergedSpRecs = mergeIntervals(
                speedRecords.map { TimeInterval(it.startTime.toEpochMilli(), it.endTime.toEpochMilli()) },
                gapToleranceMs = 8_000L
            )
            val sec = totalDurationSec(mergedSpRecs)
            if (sec in minReasonableSec..(elapsedSec - 5L)) {
                val finalSec = if (hasAggPause && abs(aggActiveSec - sec) <= 15L) aggActiveSec else sec
                return ActiveTimeline(finalSec, mergedSpRecs, "speed_records")
            }
        }

        // 5B) SpeedRecord 샘플 공백(dt > 10초) 및 연속 저속 정지(< 0.35 m/s) 분석 + 공식 거리 교차검증!
        if (speedSamples.size >= 6) {
            val speedTimeline = resolveActiveIntervalsFromSpeedSamples(
                samples = speedSamples,
                sessionStartMs = baseInterval.startMs,
                sessionEndMs = baseInterval.endMs,
                elapsedSec = elapsedSec,
                officialDistM = officialDistM,
                minReasonableSec = minReasonableSec
            )
            if (speedTimeline != null) {
                val finalSec = if (hasAggPause && abs(aggActiveSec - speedTimeline.activeDurationSec) <= 15L) {
                    aggActiveSec
                } else {
                    speedTimeline.activeDurationSec
                }
                return ActiveTimeline(finalSec, speedTimeline.intervals, speedTimeline.method)
            }
        }

        // 2-fallback) 공식 EXERCISE_DURATION_TOTAL이 일시정지를 제외해줬으나 상세 구간을 못 찾은 경우
        if (hasAggPause) {
            return ActiveTimeline(aggActiveSec, baseList, "agg_duration")
        }

        // 6) 최후 교차검증: Health Connect 공식 SpeedRecord.SPEED_AVG 또는 이동 중 속도 평균으로 일시정지 감지
        val movingSpeedMps = when {
            aggSpeedAvgMps in 1.2..7.5 -> aggSpeedAvgMps
            speedSamples.size >= 6 -> {
                val running = speedSamples.map { it.speed.inMetersPerSecond }.filter { it in 1.2..7.5 }
                if (running.size >= 4) running.average() else 0.0
            }
            else -> 0.0
        }
        if (officialDistM >= 500.0 && movingSpeedMps in 1.2..7.5) {
            val impliedSec = (officialDistM / movingSpeedMps).roundToInt().toLong()
            // 공식 거리 / 평균 속도로 역산한 시간이 경과 시간보다 15초 이상 짧고 합리적 러닝 페이스 범위면 채택!
            if (impliedSec in minReasonableSec..(elapsedSec - 15L)) {
                return ActiveTimeline(impliedSec, baseList, "speed_avg_implied")
            }
        }

        return ActiveTimeline(elapsedSec, baseList, "elapsed")
    }

    private fun computeActiveIntervalsFromRoute(pts: List<RoutePoint>, sessionStart: Instant): List<TimeInterval> {
        if (pts.size < 2) return emptyList()
        val startEpoch = sessionStart.toEpochMilli()
        val n = pts.size
        val moving = BooleanArray(n) { true }
        moving[0] = false
        var lowRunStart = -1
        var lowRunSec = 0.0

        for (i in 1 until n) {
            val dt = (pts[i].tSec - pts[i - 1].tSec).coerceAtLeast(0.0)
            val segM = (pts[i].cumDistM - pts[i - 1].cumDistM).coerceAtLeast(0.0)
            if (dt <= 0.0) {
                moving[i] = false
                continue
            }
            if (dt > 10.0) {
                if (lowRunStart >= 1 && lowRunSec < 10.0) {
                    for (k in lowRunStart until i) moving[k] = true
                }
                lowRunStart = -1
                lowRunSec = 0.0
                // 10초 초과 공백: 평균 이동 속도가 0.40 m/s 미만(또는 15m 미만 제자리)이면 일시정지!
                moving[i] = segM >= 15.0 && (segM / dt) >= 0.40
                continue
            }
            val v = segM / dt
            if (v < 0.35) {
                if (lowRunStart < 0) lowRunStart = i
                lowRunSec += dt
                moving[i] = false
            } else {
                if (lowRunStart >= 1 && lowRunSec < 10.0) {
                    for (k in lowRunStart until i) moving[k] = true
                }
                lowRunStart = -1
                lowRunSec = 0.0
                moving[i] = true
            }
        }
        if (lowRunStart >= 1 && lowRunSec < 10.0) {
            for (k in lowRunStart until n) moving[k] = true
        }

        val rawIntervals = mutableListOf<TimeInterval>()
        for (i in 1 until n) {
            if (moving[i]) {
                val sMs = startEpoch + (pts[i - 1].tSec * 1000.0).toLong()
                val eMs = startEpoch + (pts[i].tSec * 1000.0).toLong()
                if (eMs > sMs) rawIntervals.add(TimeInterval(sMs, eMs))
            }
        }
        return mergeIntervals(rawIntervals, gapToleranceMs = 2_000L)
    }

    /**
     * SpeedRecord 샘플에서 일시정지(공백 dt > 10초 또는 저속 < 0.35 m/s 10초 이상 연속)를 탐지하되,
     * 반드시 공식 거리(officialDistM)와 적분 거리를 교차검증해 정상 주행 오판을 0%로 차단합니다!
     */
    private fun resolveActiveIntervalsFromSpeedSamples(
        samples: List<SpeedRecord.Sample>,
        sessionStartMs: Long,
        sessionEndMs: Long,
        elapsedSec: Long,
        officialDistM: Double,
        minReasonableSec: Long
    ): ActiveTimeline? {
        if (samples.size < 6) return null

        // 샘플 간격 중앙값(median)을 구해 정상 샘플링 주기를 파악 (예: 삼성헬스 1~5초 vs 드문 샘플링 30초)
        val dts = mutableListOf<Long>()
        for (i in 1 until samples.size) {
            val d = Duration.between(samples[i - 1].time, samples[i].time).toMillis()
            if (d > 0L) dts.add(d)
        }
        if (dts.isEmpty()) return null
        dts.sort()
        val medianDtMs = dts[dts.size / 2]
        // 공백 임계값: 최소 10초, 정상 주기의 3.5배 이상
        val gapThresholdMs = maxOf(10_000L, minOf(45_000L, (medianDtMs * 3.5).toLong()))

        val n = samples.size
        val segActive = BooleanArray(n) { true }
        segActive[0] = false
        var lowRunStart = -1
        var lowRunMs = 0L

        var distWithGapsM = 0.0
        var distWithoutGapsM = 0.0

        for (i in 1 until n) {
            val dtMs = Duration.between(samples[i - 1].time, samples[i].time).toMillis()
            if (dtMs <= 0L) {
                segActive[i] = false
                continue
            }
            val vPrev = samples[i - 1].speed.inMetersPerSecond.coerceIn(0.0, 9.0)
            val vCurr = samples[i].speed.inMetersPerSecond.coerceIn(0.0, 9.0)
            val avgV = (vPrev + vCurr) / 2.0
            val dtSec = dtMs / 1000.0
            distWithGapsM += avgV * dtSec

            if (dtMs > gapThresholdMs) {
                if (lowRunStart >= 1 && lowRunMs < 10_000L) {
                    for (k in lowRunStart until i) segActive[k] = true
                }
                lowRunStart = -1
                lowRunMs = 0L
                segActive[i] = false
                continue
            }

            if (avgV < 0.35) {
                if (lowRunStart < 0) lowRunStart = i
                lowRunMs += dtMs
                segActive[i] = false
            } else {
                if (lowRunStart >= 1 && lowRunMs < 10_000L) {
                    for (k in lowRunStart until i) segActive[k] = true
                }
                lowRunStart = -1
                lowRunMs = 0L
                segActive[i] = true
            }
        }
        if (lowRunStart >= 1 && lowRunMs < 10_000L) {
            for (k in lowRunStart until n) segActive[k] = true
        }

        val activeList = mutableListOf<TimeInterval>()
        for (i in 1 until n) {
            if (segActive[i]) {
                val sMs = samples[i - 1].time.toEpochMilli()
                val eMs = samples[i].time.toEpochMilli()
                val dtSec = (eMs - sMs) / 1000.0
                val avgV = ((samples[i - 1].speed.inMetersPerSecond + samples[i].speed.inMetersPerSecond) / 2.0)
                    .coerceIn(0.0, 9.0)
                distWithoutGapsM += avgV * dtSec
                if (eMs > sMs) activeList.add(TimeInterval(sMs, eMs))
            }
        }

        // 세션 시작~첫 샘플, 마지막 샘플~세션 종료의 소폭 여백(<= gapThresholdMs)은 정상 주행으로 포함
        val firstSampleMs = samples.first().time.toEpochMilli()
        val lastSampleMs = samples.last().time.toEpochMilli()
        if (firstSampleMs - sessionStartMs in 1L..gapThresholdMs && samples.first().speed.inMetersPerSecond >= 0.35) {
            activeList.add(0, TimeInterval(sessionStartMs, firstSampleMs))
        }
        if (sessionEndMs - lastSampleMs in 1L..gapThresholdMs && samples.last().speed.inMetersPerSecond >= 0.35) {
            activeList.add(TimeInterval(lastSampleMs, sessionEndMs))
        }

        val merged = mergeIntervals(activeList, gapToleranceMs = 2_000L)
        val activeSec = totalDurationSec(merged)
        if (activeSec !in minReasonableSec..(elapsedSec - 5L)) return null

        // 핵심 물리 교차검증: 공백을 뺀 적분 거리가 공식 거리(officialDistM)와 일치하는지 확인!
        if (officialDistM >= 500.0) {
            val errWithout = abs(distWithoutGapsM - officialDistM)
            val errWith = abs(distWithGapsM - officialDistM)
            val withinTolerance = distWithoutGapsM >= officialDistM * 0.80 && distWithoutGapsM <= officialDistM * 1.22
            if (!withinTolerance || errWithout > errWith * 1.05) {
                // 공백을 빼니 공식 거리가 부족해짐 -> 단순 드문 샘플링이었으므로 공백 차감 취소, 확실한 연속 저속 정지만 차감!
                val confirmedPauseSec = computeConfirmedPauseSecFromSpeed(samples)
                if (confirmedPauseSec >= 10L) {
                    val cand = elapsedSec - confirmedPauseSec
                    if (cand in minReasonableSec..(elapsedSec - 5L)) {
                        return ActiveTimeline(cand, listOf(TimeInterval(sessionStartMs, sessionEndMs)), "speed_low_only")
                    }
                }
                return null
            }
        }

        return ActiveTimeline(activeSec, merged, "speed_gaps_verified")
    }

    private fun computeTimeWeightedAveragePairs(pairs: List<Pair<Instant, Double>>): Double {
        if (pairs.isEmpty()) return 0.0
        if (pairs.size == 1) return pairs.first().second
        var weightedSum = 0.0
        var totalWeight = 0.0
        for (i in pairs.indices) {
            val prevT = if (i == 0) pairs[i].first else pairs[i - 1].first
            val nextT = if (i == pairs.lastIndex) pairs[i].first else pairs[i + 1].first
            val w = Duration.between(prevT, nextT).toMillis().coerceIn(1000L, 30_000L) / 2000.0
            weightedSum += pairs[i].second * w
            totalWeight += w
        }
        return if (totalWeight > 0.0) weightedSum / totalWeight else pairs.map { it.second }.average()
    }

    private fun computeTimeWeightedAvgHrInIntervals(
        samples: List<HeartRateRecord.Sample>,
        intervals: List<TimeInterval>
    ): Int {
        if (samples.isEmpty()) return 0
        if (samples.size == 1) return samples.first().beatsPerMinute.toInt()
        val pairs = samples.map { it.time to it.beatsPerMinute.toDouble() }
        return computeTimeWeightedAveragePairs(pairs).roundToInt()
    }

    private fun <T> filterByOriginOrAll(records: List<T>, originPkg: String, pkgOf: (T) -> String): List<T> {
        if (records.isEmpty()) return records
        val matched = records.filter { pkgOf(it) == originPkg }
        return if (matched.isNotEmpty()) matched else records
    }

    /**
     * 일시정지(PAUSE/REST) 제외 또는 활성(RUNNING) 세그먼트 합산으로 실제 이동 시간 산출
     */
    private fun computeActiveDurationSec(session: ExerciseSessionRecord, elapsedSec: Long): Long {
        val segs = session.segments
        if (segs.isEmpty()) return elapsedSec
        val pauseSegs = segs.filter {
            it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE ||
                it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST
        }
        if (pauseSegs.isNotEmpty()) {
            val activeList = subtractIntervals(
                TimeInterval(session.startTime.toEpochMilli(), session.endTime.toEpochMilli()),
                pauseSegs.map { TimeInterval(it.startTime.toEpochMilli(), it.endTime.toEpochMilli()) }
            )
            val active = totalDurationSec(activeList)
            if (active in 60L..elapsedSec) return active
        }
        val activeSegs = segs.filter {
            it.segmentType != ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE &&
                it.segmentType != ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST
        }
        if (activeSegs.isNotEmpty()) {
            val merged = mergeIntervals(
                activeSegs.map { TimeInterval(it.startTime.toEpochMilli(), it.endTime.toEpochMilli()) },
                gapToleranceMs = 2_000L
            )
            val active = totalDurationSec(merged)
            if (active in 60L..elapsedSec) return active
        }
        return elapsedSec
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
        activeIntervals: List<TimeInterval>,
        hasConfirmedPause: Boolean,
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

        // 3순위 A: SpeedRecord 샘플 적분으로 1km별 실제 페이스 + 심박 계산 (일시정지 공백 완전 제외!)
        if (speedSamples.size >= 5) {
            val speedSplits = computeSplitsFromSpeedSamples(
                samples = speedSamples,
                hrSamples = hrSamples,
                activeIntervals = activeIntervals,
                hasConfirmedPause = hasConfirmedPause,
                totalDistKm = totalDistKm,
                avgHr = avgHr
            )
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
                        timeRangeFilter = range,
                        dataOriginFilter = setOf(session.metadata.dataOrigin)
                    )
                )
            } catch (_: Exception) {
                try {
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
            }
            val distM = agg?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters ?: 0.0
            val distKm = distM / 1000.0
            if (distKm < 9.95) continue

            val is10k = distKm in 9.95..11.2
            val isHalf = distKm in 21.0..22.5
            val isFull = distKm in 42.0..44.0
            if (!is10k && !isHalf && !isFull) continue

            val elapsed = Duration.between(session.startTime, session.endTime).seconds.coerceAtLeast(60L)
            val aggActive = agg?.get(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL)?.seconds ?: elapsed
            val aggSpeed = try {
                client.aggregate(
                    AggregateRequest(
                        metrics = setOf(SpeedRecord.SPEED_AVG),
                        timeRangeFilter = range,
                        dataOriginFilter = setOf(session.metadata.dataOrigin)
                    )
                )[SpeedRecord.SPEED_AVG]?.inMetersPerSecond ?: 0.0
            } catch (_: Exception) {
                0.0
            }
            val speedRecs = try {
                readAllRecords(client, SpeedRecord::class, range)
            } catch (_: Exception) {
                emptyList()
            }
            val scopedSpeedRecs = filterByOriginOrAll(speedRecs, originPkg) { it.metadata.dataOrigin.packageName }
                .sortedBy { it.startTime }
            val speedSamples = scopedSpeedRecs.flatMap { it.samples }.sortedBy { it.time }
            val distRecs = try {
                readAllRecords(client, DistanceRecord::class, range)
            } catch (_: Exception) {
                emptyList()
            }
            val scopedDistRecs = filterByOriginOrAll(distRecs, originPkg) { it.metadata.dataOrigin.packageName }
                .sortedBy { it.startTime }
            val activeSec = resolveActiveTimeline(
                session = session,
                elapsedSec = elapsed,
                aggActiveSec = aggActive,
                officialDistM = distM,
                distRecords = scopedDistRecs,
                speedRecords = scopedSpeedRecs,
                speedSamples = speedSamples,
                aggSpeedAvgMps = aggSpeed,
                routePts = emptyList()
            ).activeDurationSec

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
        activeIntervals: List<TimeInterval>,
        hasConfirmedPause: Boolean,
        totalDistKm: Double,
        avgHr: Int
    ): JSONArray {
        val arr = JSONArray()
        if (samples.size < 2) return arr

        // 샘플링 주기 기반 최대 허용 간격(일시정지 공백이 구간 페이스에 섞이는 것 원천 차단!)
        val dts = mutableListOf<Long>()
        for (i in 1 until samples.size) {
            val d = Duration.between(samples[i - 1].time, samples[i].time).toMillis()
            if (d > 0L) dts.add(d)
        }
        val medianDtMs = if (dts.isNotEmpty()) {
            dts.sort()
            dts[dts.size / 2]
        } else 1000L
        val maxGapSec = if (hasConfirmedPause) {
            maxOf(10.0, minOf(45.0, (medianDtMs * 3.5) / 1000.0))
        } else {
            300.0
        }

        fun isSegActiveForSplit(prev: SpeedRecord.Sample, curr: SpeedRecord.Sample): Boolean {
            val dtSec = Duration.between(prev.time, curr.time).toMillis() / 1000.0
            if (dtSec <= 0.0 || dtSec > maxGapSec) return false
            val v = ((prev.speed.inMetersPerSecond + curr.speed.inMetersPerSecond) / 2.0).coerceIn(0.0, 9.0)
            if (v < 0.35) return false
            if (hasConfirmedPause && activeIntervals.isNotEmpty()) {
                val midMs = (prev.time.toEpochMilli() + curr.time.toEpochMilli()) / 2L
                if (!activeIntervals.any { midMs >= it.startMs - 1000L && midMs <= it.endMs + 1000L }) {
                    return false
                }
            }
            return true
        }

        // 출발선 대기 구간(속도 < 0.35 m/s)은 건너뛰고 실제 달리기 시작 지점부터 계산
        val firstMovingIdx = samples.indexOfFirst { it.speed.inMetersPerSecond >= 0.35 }.coerceAtLeast(0)
        if (firstMovingIdx >= samples.lastIndex) return arr

        var rawTotalM = 0.0
        for (i in (firstMovingIdx + 1) until samples.size) {
            val prev = samples[i - 1]
            val curr = samples[i]
            if (!isSegActiveForSplit(prev, curr)) continue
            val dt = Duration.between(prev.time, curr.time).toMillis() / 1000.0
            val v = ((prev.speed.inMetersPerSecond + curr.speed.inMetersPerSecond) / 2.0)
                .coerceIn(0.0, 9.0)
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
            if (!isSegActiveForSplit(prev, curr)) continue
            val dt = Duration.between(prev.time, curr.time).toMillis() / 1000.0
            val v = ((prev.speed.inMetersPerSecond + curr.speed.inMetersPerSecond) / 2.0)
                .coerceIn(0.0, 9.0)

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
