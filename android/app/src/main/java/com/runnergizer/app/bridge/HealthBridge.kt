package com.runnergizer.app.bridge

import android.content.Intent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import com.runnergizer.app.BuildConfig
import com.runnergizer.app.MainActivity
import com.runnergizer.app.ota.OtaUpdateManager
import org.json.JSONObject

/**
 * WebView JavaScript <-> Android Native (Health Connect + 완전 자동 OTA + 백업) 통신 브릿지.
 * 웹앱에서 window.RunnergizerNative 로 접근합니다.
 */
class HealthBridge(
    private val activity: MainActivity,
    private val webView: WebView,
    private val helper: HealthConnectHelper,
    private val otaManager: OtaUpdateManager
) {

    @JavascriptInterface
    fun isNativeAndroid(): Boolean = true

    @JavascriptInterface
    fun getPlatform(): String = "android"

    @JavascriptInterface
    fun getAppVersion(): String = BuildConfig.BUNDLED_VERSION_NAME

    @JavascriptInterface
    fun getHealthConnectStatusJson(): String {
        activity.refreshHealthConnectStatusAsync()
        return helper.getStatusJsonSync()
    }

    @JavascriptInterface
    fun getSecurityChecklistJson(): String = activity.getSecurityChecklistJson()

    // ------------------------------------------------------------------
    // 완전 자동 OTA 업데이트 제어 브릿지
    // ------------------------------------------------------------------
    @JavascriptInterface
    fun getOtaStatusJson(): String = activity.getOtaStatusJson()

    @JavascriptInterface
    fun checkOtaUpdateNow() {
        activity.checkOtaUpdateAsync(force = true)
    }

    @JavascriptInterface
    fun applyOtaNow() {
        activity.applyOtaAndReload()
    }

    @JavascriptInterface
    fun rollbackToBundled() {
        activity.rollbackToBundledAndReload()
    }

    @JavascriptInterface
    fun getOtaUrl(): String = otaManager.getManifestOverride()

    @JavascriptInterface
    fun setOtaUrl(url: String): Boolean {
        val ok = otaManager.setManifestOverride(url)
        if (ok) {
            activity.checkOtaUpdateAsync(force = true)
        }
        return ok
    }

    @JavascriptInterface
    fun reloadApp() {
        activity.applyOtaAndReload()
    }

    // ------------------------------------------------------------------
    // Health Connect & 삼성헬스 직접 연동
    // ------------------------------------------------------------------
    @JavascriptInterface
    fun openHealthConnectSettings(): Boolean {
        activity.runOnUiThread {
            helper.openHealthConnectSettings()
        }
        return true
    }

    @JavascriptInterface
    fun openSamsungHealthSyncSettings(): Boolean {
        activity.runOnUiThread {
            helper.openSamsungHealthSyncSettings()
        }
        return true
    }

    @JavascriptInterface
    fun requestHealthPermissions() {
        activity.runOnUiThread {
            activity.requestHealthConnectPermissions(autoSyncPlatform = null)
        }
    }

    @JavascriptInterface
    fun openPartnerApp(appId: String): Boolean {
        activity.runOnUiThread {
            val launched = helper.openPartnerApp(appId)
            if (!launched) {
                Toast.makeText(activity, "앱이 설치되어 있지 않아 스토어로 이동합니다.", Toast.LENGTH_SHORT).show()
            }
        }
        return true
    }

    @JavascriptInterface
    fun syncTodayRuns(platform: String): String {
        val target = platform.ifBlank { "samsung" }
        activity.runOnUiThread {
            activity.syncFromHealthConnect(target)
        }
        return JSONObject().apply {
            put("ok", true)
            put("async", true)
            put("platform", target)
        }.toString()
    }

    @JavascriptInterface
    fun syncDateRuns(platform: String, dateYmd: String): String {
        val target = platform.ifBlank { "samsung" }
        val cleanDate = dateYmd.trim()
        activity.runOnUiThread {
            activity.syncDateFromHealthConnect(target, cleanDate)
        }
        return JSONObject().apply {
            put("ok", true)
            put("async", true)
            put("platform", target)
            put("date", cleanDate)
        }.toString()
    }

    @JavascriptInterface
    fun syncYearRuns(platform: String, year: Int): String {
        val target = platform.ifBlank { "samsung" }
        val safeYear = if (year in 2020..2035) year else 2026
        activity.runOnUiThread {
            activity.syncYearFromHealthConnect(target, safeYear)
        }
        return JSONObject().apply {
            put("ok", true)
            put("async", true)
            put("platform", target)
            put("year", safeYear)
        }.toString()
    }

    @JavascriptInterface
    fun requestExerciseRoute(sessionId: String) {
        if (sessionId.isBlank()) return
        activity.runOnUiThread {
            activity.requestExerciseRouteForSession(sessionId)
        }
    }

    @JavascriptInterface
    fun openWorkoutFilePicker() {
        activity.runOnUiThread {
            activity.launchWorkoutFilePicker()
        }
    }

    @JavascriptInterface
    fun pickGpxFolder() {
        activity.runOnUiThread {
            activity.launchGpxFolderPicker()
        }
    }

    @JavascriptInterface
    fun pickSamsungExportFolder(year: Int) {
        val safeYear = if (year in 2020..2035) year else 2026
        activity.runOnUiThread {
            activity.launchSamsungExportFolderPicker(safeYear)
        }
    }

    @JavascriptInterface
    fun hasGpxFolder(): Boolean = activity.hasSavedGpxFolder()

    @JavascriptInterface
    fun scanGpxFolderNow() {
        activity.runOnUiThread {
            activity.scanSavedGpxFolderAsync(showEmptyToast = true)
        }
    }

    @JavascriptInterface
    fun saveStateBackupFile(fileName: String, jsonContent: String) {
        activity.runOnUiThread {
            activity.saveStateBackupFile(fileName, jsonContent)
        }
    }

    @JavascriptInterface
    fun openStateRestorePicker() {
        activity.runOnUiThread {
            activity.launchStateRestorePicker()
        }
    }

    @JavascriptInterface
    fun beginMediaUpload(fileName: String, mimeType: String): String {
        return activity.beginChunkedMediaUpload(fileName, mimeType)
    }

    @JavascriptInterface
    fun appendMediaChunk(uploadId: String, base64Chunk: String) {
        activity.appendChunkedMediaUpload(uploadId, base64Chunk)
    }

    @JavascriptInterface
    fun finishMediaUpload(uploadId: String, mode: String, caption: String) {
        activity.runOnUiThread {
            activity.finishChunkedMediaUpload(uploadId, mode, caption)
        }
    }

    @JavascriptInterface
    fun beginReelVideo(width: Int, height: Int, fps: Int): String {
        return activity.beginReelVideoEncoder(width, height, fps)
    }

    @JavascriptInterface
    fun encodeReelFrame(sessionId: String, jpegBase64: String): Boolean {
        return activity.encodeReelVideoFrame(sessionId, jpegBase64)
    }

    @JavascriptInterface
    fun finishReelVideo(sessionId: String, fileName: String) {
        activity.finishReelVideoEncoder(sessionId, fileName)
    }

    @JavascriptInterface
    fun cancelReelVideo(sessionId: String) {
        activity.cancelReelVideoEncoder(sessionId)
    }

    @JavascriptInterface
    fun shareLastReelVideo(caption: String) {
        activity.runOnUiThread {
            activity.shareLastSavedReelVideo(caption)
        }
    }

    @JavascriptInterface
    fun saveMediaDataUrl(fileName: String, dataUrlOrBase64: String) {
        activity.runOnUiThread {
            activity.saveMediaBase64(fileName, dataUrlOrBase64)
        }
    }

    @JavascriptInterface
    fun shareMediaDataUrl(fileName: String, mimeType: String, dataUrlOrBase64: String, caption: String) {
        activity.runOnUiThread {
            activity.shareMediaBase64(fileName, mimeType, dataUrlOrBase64, caption)
        }
    }

    @JavascriptInterface
    fun scheduleRaceAlert(raceId: String, raceName: String, regOpenDate: String, alertBody: String): Boolean {
        return activity.scheduleRaceAlert(raceId, raceName, regOpenDate, alertBody)
    }

    @JavascriptInterface
    fun cancelRaceAlert(raceId: String): Boolean {
        return activity.cancelRaceAlert(raceId)
    }

    @JavascriptInterface
    fun updateHomeWidget(
        headline: String,
        workoutTitle: String,
        workoutMeta: String,
        ddayLabel: String,
        badgeText: String,
        weekKm: String,
        energyText: String,
        sleepText: String
    ) {
        activity.updateHomeWidgetData(
            headline,
            workoutTitle,
            workoutMeta,
            ddayLabel,
            badgeText,
            weekKm,
            energyText,
            sleepText
        )
    }

    @JavascriptInterface
    fun shareWorkoutText(title: String, text: String) {
        activity.runOnUiThread {
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, text)
            }
            activity.startActivity(Intent.createChooser(intent, "꿀런 기록 공유"))
        }
    }

    @JavascriptInterface
    fun showToast(message: String) {
        activity.runOnUiThread {
            Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
        }
    }
}
