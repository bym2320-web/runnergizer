package com.runnergizer.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.contracts.ExerciseRouteRequestContract
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.runnergizer.app.bridge.GpxNativeParser
import com.runnergizer.app.bridge.HealthBridge
import com.runnergizer.app.bridge.HealthConnectHelper
import com.runnergizer.app.bridge.RaceAlertReceiver
import com.runnergizer.app.bridge.ReelVideoEncoder
import com.runnergizer.app.bridge.SamsungHealthExportParser
import com.runnergizer.app.ota.OtaUpdateManager
import com.runnergizer.app.widget.KkulrunWidgetProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.nio.charset.StandardCharsets
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class MainActivity : AppCompatActivity() {

    companion object {
        private const val BUNDLED_APP_URL =
            "https://appassets.androidplatform.net/assets/www/index.html"
        private const val OTA_APP_URL =
            "https://appassets.androidplatform.net/ota/index.html"
    }

    private lateinit var webView: WebView
    private lateinit var healthHelper: HealthConnectHelper
    private lateinit var otaManager: OtaUpdateManager
    private lateinit var otaDir: File
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingSyncPlatform: String? = null
    private var pendingSyncDateYmd: String? = null
    private var pendingSyncYear: Int? = null
    private var pendingExportYear: Int = 2026
    private var pendingRouteSessionId: String? = null
    private var pendingBackupJson: String? = null
    private var pendingMediaBytes: ByteArray? = null
    private val pendingSharedWorkoutFiles = mutableListOf<Pair<String, String>>()
    private val pendingNativeWorkoutJsons = mutableListOf<String>()
    private var isWebPageLoaded: Boolean = false
    private var runningOtaVersionCode: Int = 0

    private data class ChunkedMediaBuffer(
        val fileName: String,
        val mimeType: String,
        val base64Builder: StringBuilder = StringBuilder()
    )
    private val chunkedUploads = ConcurrentHashMap<String, ChunkedMediaBuffer>()
    private val activeReelEncoders = ConcurrentHashMap<String, ReelVideoEncoder>()
    @Volatile
    private var lastSavedReelFile: File? = null

    // Android 13+ 알림 런타임 권한 요청 런처 (마라톤 대회 접수 알림용)
    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    // 삼성헬스 [설정 -> 개인 데이터 다운로드] 폴더 선택 (2026년 전체 기록 + 실제 GPS 경로 1회 일괄 불러오기!)
    private val samsungExportFolderLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { treeUri: Uri? ->
        if (treeUri == null) {
            val cancelJson = JSONObject().apply {
                put("ok", false)
                put("cancelled", true)
                put("year", pendingExportYear)
            }.toString()
            dispatchJsCallbackWhenReady("window.onRunnergizerYearlyRunsLoaded", cancelJson, retriesLeft = 10)
            return@registerForActivityResult
        }
        try {
            contentResolver.takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
        } catch (_: Exception) {}
        val year = pendingExportYear
        Toast.makeText(this, "📂 삼성헬스 ${year}년 전체 기록과 GPS 경로를 분석하고 있어요...", Toast.LENGTH_SHORT).show()
        lifecycleScope.launch {
            val resultJson = withContext(Dispatchers.IO) {
                SamsungHealthExportParser.parseExportFolderToYearlyJson(contentResolver, treeUri, year)
            }
            dispatchJsCallbackWhenReady("window.onRunnergizerYearlyRunsLoaded", resultJson, retriesLeft = 15)
        }
    }

    // 삼성헬스 GPX 폴더 1회 연결 (이후 기록 동기화 시 폴더 내 GPX 자동 스캔·병합!)
    private val gpxFolderPickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { treeUri: Uri? ->
        if (treeUri == null) return@registerForActivityResult
        try {
            contentResolver.takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
            getSharedPreferences("rg_native_prefs", MODE_PRIVATE)
                .edit()
                .putString("gpx_folder_uri", treeUri.toString())
                .apply()
            Toast.makeText(this, "📂 GPX 폴더가 연결되었어요! 이제 자동으로 GPS·고도를 합쳐드려요 ⚡", Toast.LENGTH_LONG).show()
            refreshHealthConnectStatusAsync()
            scanSavedGpxFolderAsync(showEmptyToast = false)
        } catch (e: Exception) {
            Toast.makeText(this, "GPX 폴더 권한 저장 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    // Health Connect 개별 운동 GPS 경로 동의 팝업 런처 (ExerciseRouteResult.ConsentRequired 대응)
    private val exerciseRouteLauncher = registerForActivityResult(
        ExerciseRouteRequestContract()
    ) { route: ExerciseRoute? ->
        val sessionId = pendingRouteSessionId
        pendingRouteSessionId = null
        if (sessionId.isNullOrBlank()) return@registerForActivityResult
        if (route == null) {
            val err = JSONObject().apply {
                put("ok", false)
                put("error", "GPS 경로 접근 동의가 취소되었거나 경로 데이터가 없습니다.")
            }.toString()
            dispatchJsCallback("window.onRunnergizerRouteLoaded", err)
            return@registerForActivityResult
        }
        lifecycleScope.launch {
            val payload = withContext(Dispatchers.IO) {
                healthHelper.buildRoutePayloadForSession(sessionId, route)
            }
            dispatchJsCallback("window.onRunnergizerRouteLoaded", payload)
        }
    }

    // Google Health Connect 공식 권한 요청 런처 (삼성헬스·가민·NRC·스트라바 직접 연결)
    private val healthConnectPermissionLauncher = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { grantedPermissions: Set<String> ->
        refreshHealthConnectStatusAsync()
        val hasExerciseRead = grantedPermissions.contains(
            HealthPermission.getReadPermission(ExerciseSessionRecord::class)
        )
        val platformToSync = pendingSyncPlatform
        val dateToSync = pendingSyncDateYmd
        val yearToSync = pendingSyncYear
        pendingSyncPlatform = null
        pendingSyncDateYmd = null
        pendingSyncYear = null

        if (hasExerciseRead) {
            Toast.makeText(this, "헬스 커넥트 직접 연결이 완료되었습니다 ⚡", Toast.LENGTH_SHORT).show()
            if (yearToSync != null) {
                fetchHealthConnectYearRunsAsync(platformToSync ?: "samsung", yearToSync)
            } else if (!dateToSync.isNullOrBlank()) {
                fetchHealthConnectDateRunsAsync(platformToSync ?: "samsung", dateToSync)
            } else if (platformToSync != null) {
                fetchHealthConnectRunsAsync(platformToSync)
            }
        } else if (platformToSync != null) {
            val errPayload = JSONObject().apply {
                put("ok", false)
                put("native", true)
                put("needsPermission", true)
                put("error", "헬스 커넥트 운동 기록 읽기 권한을 허용해 주셔야 삼성헬스 기록을 바로 불러올 수 있어요.")
            }.toString()
            dispatchJsCallback("window.onRunnergizerNativeSync", errPayload)
        }
    }

    // HTML <input type="file"> (GPX/TCX/CSV 업로드 & SNS 배경 사진 선택)
    private val webFileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        val callback = fileChooserCallback
        fileChooserCallback = null
        callback?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
    }

    // 네이티브 브릿지 직접 GPX/TCX/CSV 읽기 (대용량 GPX는 Kotlin 스트리밍 파서로 초고속 처리)
    private val workoutFilePickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        processWorkoutFileUri(uri)
    }

    // 앱 데이터 JSON 백업 파일 저장
    private val exportStateBackupLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri: Uri? ->
        val json = pendingBackupJson
        pendingBackupJson = null
        if (uri == null || json == null) return@registerForActivityResult
        try {
            contentResolver.openOutputStream(uri)?.use { out ->
                out.write(json.toByteArray(StandardCharsets.UTF_8))
            }
            Toast.makeText(this, "꿀런 백업 파일(JSON)이 저장되었어요 🐷", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "백업 저장 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    // SNS 카드(PNG) / 위성 코스 릴스 동영상(WebM/MP4) 안전 저장
    private val exportMediaLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("*/*")
    ) { uri: Uri? ->
        val bytes = pendingMediaBytes
        pendingMediaBytes = null
        if (uri == null || bytes == null) return@registerForActivityResult
        try {
            contentResolver.openOutputStream(uri)?.use { out ->
                out.write(bytes)
            }
            Toast.makeText(this, "SNS 이미지/동영상이 저장되었어요 ⚡", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "미디어 저장 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    // 앱 데이터 JSON 백업 파일 복원
    private val importStateBackupLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        try {
            val content = contentResolver.openInputStream(uri)?.use { stream ->
                stream.readBytes().toString(StandardCharsets.UTF_8)
            } ?: ""
            dispatchJsCallback("window.onRunnergizerStateRestored", content)
        } catch (e: Exception) {
            Toast.makeText(this, "백업 파일을 읽지 못했어요: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        window.statusBarColor = Color.parseColor("#0B0E17")
        window.navigationBarColor = Color.parseColor("#0B0E17")
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false

        healthHelper = HealthConnectHelper(this)
        otaManager = OtaUpdateManager(this)
        otaManager.prepareOnLaunch()

        otaDir = File(filesDir, "www_ota").apply { mkdirs() }
        webView = findViewById(R.id.webview_main)
        webView.setBackgroundColor(Color.parseColor("#0B0E17"))

        // 1순위: 로컬 자동 업데이트된 www_ota (/ota/), 2순위 폴백: APK 내장 assets/www (/assets/)
        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/ota/", WebViewAssetLoader.InternalStoragePathHandler(this, otaDir))
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        // 최신 안드로이드(14/15/16) WebView 보안 강화 설정 (HTTPS 전용, file:// 우회 차단)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                return try {
                    val mimeTypes = fileChooserParams?.acceptTypes
                        ?.filter { it.isNotBlank() }
                        ?.toTypedArray()
                    // 안드로이드에서 .gpx/.tcx/.csv는 MIME 타입 필터 시 회색 비활성화되므로 이미지 전용일 때만 필터 유지
                    val isImageOnly = !mimeTypes.isNullOrEmpty() &&
                        mimeTypes.all { it.startsWith("image/") }
                    val launchTypes = if (isImageOnly) mimeTypes!! else arrayOf("*/*")
                    webFileChooserLauncher.launch(launchTypes)
                    true
                } catch (_: Exception) {
                    fileChooserCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                val origin = request?.origin?.toString() ?: ""
                if (origin.startsWith("https://appassets.androidplatform.net")) {
                    runOnUiThread {
                        request?.grant(request.resources)
                    }
                } else {
                    request?.deny()
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                var response = assetLoader.shouldInterceptRequest(url)
                val pathStr = url.path ?: ""
                if (response == null && pathStr.startsWith("/ota/")) {
                    val fallbackUri = url.buildUpon()
                        .path("/assets/www/" + pathStr.removePrefix("/ota/"))
                        .build()
                    response = assetLoader.shouldInterceptRequest(fallbackUri)
                }
                if (response != null && pathStr.endsWith(".webp", ignoreCase = true)) {
                    response.mimeType = "image/webp"
                } else if (response != null && pathStr.endsWith(".mp4", ignoreCase = true)) {
                    response.mimeType = "video/mp4"
                }
                return response
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url?.toString() ?: return false
                if (url.startsWith("https://appassets.androidplatform.net/")) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                } catch (_: Exception) {
                    false
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true && runningOtaVersionCode > 0) {
                    rollbackToBundledAndReload()
                }
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?
            ) {
                if (request?.isForMainFrame == true &&
                    (errorResponse?.statusCode ?: 200) >= 400 &&
                    runningOtaVersionCode > 0
                ) {
                    rollbackToBundledAndReload()
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                isWebPageLoaded = true
                otaManager.markBootOk()
                refreshHealthConnectStatusAsync()
                dispatchOtaStatusToWeb()
                deliverPendingSharedWorkoutFile()
            }
        }

        webView.addJavascriptInterface(
            HealthBridge(this, webView, healthHelper, otaManager),
            "RunnergizerNative"
        )

        loadActiveLocalBundle()
        checkOtaUpdateAsync(force = false)
        handleIncomingShareIntent(intent)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingShareIntent(intent)
    }

    @Suppress("DEPRECATION")
    private fun handleIncomingShareIntent(incoming: Intent?) {
        if (incoming == null) return
        val uris = mutableListOf<Uri>()
        when (incoming.action) {
            Intent.ACTION_SEND -> {
                val extraUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    incoming.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                if (extraUri != null) {
                    uris.add(extraUri)
                } else {
                    incoming.clipData?.let { cd ->
                        for (i in 0 until cd.itemCount) {
                            cd.getItemAt(i).uri?.let { uris.add(it) }
                        }
                    }
                }
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                }
                if (!list.isNullOrEmpty()) {
                    uris.addAll(list)
                } else {
                    incoming.clipData?.let { cd ->
                        for (i in 0 until cd.itemCount) {
                            cd.getItemAt(i).uri?.let { uris.add(it) }
                        }
                    }
                }
            }
            Intent.ACTION_VIEW -> {
                incoming.data?.let { uris.add(it) }
            }
            else -> return
        }
        if (uris.isEmpty()) return
        for (u in uris.distinct()) {
            processWorkoutFileUri(u)
        }
    }

    private fun processWorkoutFileUri(uri: Uri) {
        lifecycleScope.launch {
            try {
                val fileName = withContext(Dispatchers.IO) { resolveFileName(uri) }
                val lower = fileName.lowercase()
                if (lower.endsWith(".apk") || lower.endsWith(".zip") || lower.endsWith(".pdf") ||
                    lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") ||
                    lower.endsWith(".mp4") || lower.endsWith(".mov")) {
                    Toast.makeText(this@MainActivity, "러닝 기록 파일(GPX·TCX·CSV)만 불러올 수 있어요.", Toast.LENGTH_SHORT).show()
                    return@launch
                }

                // 삼성헬스 일회용 공유 URI는 2번 열면 차단되는 기기가 있으므로 메모리에 딱 1번만 안전하게 읽음!
                val rawBytes = withContext(Dispatchers.IO) {
                    contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: ByteArray(0)
                }
                if (rawBytes.isEmpty()) {
                    Toast.makeText(this@MainActivity, "공유된 GPX 파일 내용이 비어 있거나 접근할 수 없어요.", Toast.LENGTH_LONG).show()
                    return@launch
                }

                val headLen = minOf(rawBytes.size, 4096)
                val headText = String(rawBytes, 0, headLen, StandardCharsets.UTF_8)
                val looksLikeGpx = lower.endsWith(".gpx") ||
                    lower.endsWith(".gpx.xml") ||
                    headText.contains("<gpx", ignoreCase = true) ||
                    headText.contains("<trkpt", ignoreCase = true)

                if (looksLikeGpx) {
                    val parsedJson = withContext(Dispatchers.IO) {
                        ByteArrayInputStream(rawBytes).use { stream ->
                            GpxNativeParser.parseGpxStreamToWorkoutJson(stream, fileName)
                        }
                    }
                    synchronized(pendingNativeWorkoutJsons) {
                        pendingNativeWorkoutJsons.add(parsedJson)
                    }
                    if (isWebPageLoaded) {
                        deliverPendingSharedWorkoutFile()
                    }
                    // 과거 날짜 GPX를 삼성헬스에서 공유한 경우, 해당 날짜 삼성헬스 공식 수치도 자동 병합
                    val gpxDate = try {
                        JSONObject(parsedJson).optJSONObject("workout")?.optString("date", "") ?: ""
                    } catch (_: Exception) {
                        ""
                    }
                    if (gpxDate.matches(Regex("^\\d{4}-\\d{2}-\\d{2}$"))) {
                        val hasPerm = withContext(Dispatchers.IO) { healthHelper.hasCorePermissions() }
                        if (hasPerm) {
                            fetchHealthConnectDateRunsAsync("samsung", gpxDate)
                        }
                    }
                } else {
                    val content = String(rawBytes, StandardCharsets.UTF_8)
                    if (content.isBlank()) return@launch
                    synchronized(pendingSharedWorkoutFiles) {
                        pendingSharedWorkoutFiles.add(fileName to content)
                    }
                    if (isWebPageLoaded) {
                        deliverPendingSharedWorkoutFile()
                    }
                }
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "GPX 파일을 읽지 못했어요: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun deliverPendingSharedWorkoutFile() {
        val nativeBatch = synchronized(pendingNativeWorkoutJsons) {
            val copy = pendingNativeWorkoutJsons.toList()
            pendingNativeWorkoutJsons.clear()
            copy
        }
        for (nativeJson in nativeBatch) {
            dispatchJsCallbackWhenReady("window.onRunnergizerNativeWorkoutJson", nativeJson, retriesLeft = 20)
        }
        val textBatch = synchronized(pendingSharedWorkoutFiles) {
            val copy = pendingSharedWorkoutFiles.toList()
            pendingSharedWorkoutFiles.clear()
            copy
        }
        for (pair in textBatch) {
            dispatchTwoArgJsCallbackWhenReady("window.onRunnergizerNativeFileLoaded", pair.first, pair.second, retriesLeft = 20)
        }
    }

    override fun onResume() {
        super.onResume()
        refreshHealthConnectStatusAsync()
        checkOtaUpdateAsync(force = false)
        // 삼성헬스 등에서 GPX를 내보내고 앱으로 돌아왔을 때 새 GPX 파일을 자동 감지·병합
        if (isWebPageLoaded && hasSavedGpxFolder()) {
            scanSavedGpxFolderAsync(showEmptyToast = false, onlyNew = true)
        }
    }

    /**
     * 100% 로컬 로드(오프라인에서도 0.1초 즉시 실행):
     * 자동 업데이트된 www_ota 가 있으면 /ota/index.html, 아니면 내장 /assets/www/index.html 로드
     */
    fun loadActiveLocalBundle() {
        runOnUiThread {
            if (otaManager.isOtaActive()) {
                runningOtaVersionCode = otaManager.appliedVersionCode()
                otaManager.markBootPendingIfActive()
                webView.loadUrl(OTA_APP_URL)
            } else {
                runningOtaVersionCode = 0
                webView.loadUrl(BUNDLED_APP_URL)
            }
        }
    }

    fun applyOtaAndReload() {
        runOnUiThread {
            webView.clearCache(true)
            loadActiveLocalBundle()
        }
    }

    fun rollbackToBundledAndReload() {
        otaManager.rollbackToBundled()
        runningOtaVersionCode = 0
        runOnUiThread {
            webView.clearCache(true)
            webView.loadUrl(BUNDLED_APP_URL)
            Toast.makeText(this, "초기 내장 버전으로 안전하게 복구했어요.", Toast.LENGTH_SHORT).show()
        }
    }

    fun checkOtaUpdateAsync(force: Boolean) {
        lifecycleScope.launch {
            val res = otaManager.checkAndUpdate(force = force)
            dispatchOtaStatusToWeb()
            if (res.status == "updated") {
                val qVer = JSONObject.quote(res.versionName)
                val qNotes = JSONObject.quote(res.notes.ifBlank { res.message })
                runOnUiThread {
                    if (::webView.isInitialized) {
                        webView.evaluateJavascript(
                            "window.onRunnergizerOtaReady && window.onRunnergizerOtaReady($qVer, $qNotes);",
                            null
                        )
                    }
                }
            } else if (force) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, res.message, Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    fun getOtaStatusJson(): String = otaManager.statusJson(runningOtaVersionCode)

    private fun dispatchOtaStatusToWeb() {
        dispatchJsCallback("window.onRunnergizerOtaStatus", getOtaStatusJson())
    }

    fun getSecurityChecklistJson(): String {
        return JSONObject().apply {
            put("androidSdk", Build.VERSION.SDK_INT)
            put("httpsOnly", true)
            put("mixedContentBlocked", true)
            put("fileUrlAccessBlocked", true)
            put("dangerousPermissionsZero", true)
            put("healthConnectAvailable", healthHelper.isHealthConnectAvailable())
            put("otaEnabled", otaManager.getManifestUrl().isNotEmpty())
            put("otaActive", otaManager.isOtaActive())
        }.toString()
    }

    fun requestHealthConnectPermissions(autoSyncPlatform: String?) {
        val status = healthHelper.getSdkStatus()
        if (status == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
            Toast.makeText(this, "헬스 커넥트 앱 설치/업데이트가 필요합니다.", Toast.LENGTH_LONG).show()
            healthHelper.openHealthConnectSettings()
            return
        }
        if (status != HealthConnectClient.SDK_AVAILABLE) {
            Toast.makeText(this, "이 기기에서는 Health Connect를 지원하지 않습니다.", Toast.LENGTH_LONG).show()
            return
        }

        pendingSyncPlatform = autoSyncPlatform
        try {
            healthConnectPermissionLauncher.launch(HealthConnectHelper.ALL_PERMISSIONS)
        } catch (_: Exception) {
            try {
                // Android 14+ 일부 기기에서 READ_EXERCISE_ROUTES 일괄 요청이 거절돼도 활동칼로리·수면·과거기록은 정상 요청
                val withoutRoute = HealthConnectHelper.ALL_PERMISSIONS - HealthConnectHelper.PERMISSION_READ_EXERCISE_ROUTES
                healthConnectPermissionLauncher.launch(withoutRoute)
            } catch (_: Exception) {
                try {
                    healthConnectPermissionLauncher.launch(HealthConnectHelper.CORE_PERMISSIONS)
                } catch (_: Exception) {
                    healthHelper.openHealthConnectSettings()
                }
            }
        }
    }

    fun syncFromHealthConnect(platform: String) {
        lifecycleScope.launch {
            val hasPerm = withContext(Dispatchers.IO) { healthHelper.hasCorePermissions() }
            val hasHistory = withContext(Dispatchers.IO) { healthHelper.hasHistoryPermission() }
            if (!hasPerm) {
                requestHealthConnectPermissions(autoSyncPlatform = platform)
                return@launch
            }
            // 과거 기록 권한이 아직 없고 1회도 물어보지 않았으면 PB(10K/하프/풀) 정확 조회를 위해 1회 요청
            val prefs = getSharedPreferences("rg_native_prefs", MODE_PRIVATE)
            if (!hasHistory && !prefs.getBoolean("history_perm_asked", false)) {
                prefs.edit().putBoolean("history_perm_asked", true).apply()
                requestHealthConnectPermissions(autoSyncPlatform = platform)
                return@launch
            }
            fetchHealthConnectRunsAsync(platform)
        }
    }

    fun syncDateFromHealthConnect(platform: String, dateYmd: String) {
        if (!dateYmd.matches(Regex("^\\d{4}-\\d{2}-\\d{2}$"))) return
        lifecycleScope.launch {
            val hasPerm = withContext(Dispatchers.IO) { healthHelper.hasCorePermissions() }
            if (!hasPerm) {
                pendingSyncDateYmd = dateYmd
                requestHealthConnectPermissions(autoSyncPlatform = platform)
                return@launch
            }
            fetchHealthConnectDateRunsAsync(platform, dateYmd)
        }
    }

    fun syncYearFromHealthConnect(platform: String, year: Int) {
        lifecycleScope.launch {
            val hasPerm = withContext(Dispatchers.IO) { healthHelper.hasCorePermissions() }
            val hasHistory = withContext(Dispatchers.IO) { healthHelper.hasHistoryPermission() }
            if (!hasPerm || !hasHistory) {
                pendingSyncYear = year
                requestHealthConnectPermissions(autoSyncPlatform = platform)
                return@launch
            }
            fetchHealthConnectYearRunsAsync(platform, year)
        }
    }

    private fun fetchHealthConnectYearRunsAsync(platform: String, year: Int) {
        lifecycleScope.launch {
            val resultJson = withContext(Dispatchers.IO) {
                healthHelper.readYearlyRunningSummaryJson(platform, year)
            }
            val parsed = try { JSONObject(resultJson) } catch (_: Exception) { null }
            if (parsed != null && parsed.optBoolean("needsHistoryPermission", false)) {
                pendingSyncYear = year
                requestHealthConnectPermissions(autoSyncPlatform = platform)
                return@launch
            }
            dispatchJsCallbackWhenReady("window.onRunnergizerYearlyRunsLoaded", resultJson, retriesLeft = 15)
            refreshHealthConnectStatusAsync()
        }
    }

    private fun fetchHealthConnectDateRunsAsync(platform: String, dateYmd: String) {
        lifecycleScope.launch {
            val resultJson = withContext(Dispatchers.IO) {
                healthHelper.readRunningWorkoutsByDateJson(platform, dateYmd)
            }
            val parsed = try { JSONObject(resultJson) } catch (_: Exception) { null }
            if (parsed != null && parsed.optBoolean("needsHistoryPermission", false)) {
                pendingSyncDateYmd = dateYmd
                requestHealthConnectPermissions(autoSyncPlatform = platform)
                return@launch
            }
            dispatchJsCallback("window.onRunnergizerNativeSync", resultJson)
            refreshHealthConnectStatusAsync()
        }
    }

    private fun fetchHealthConnectRunsAsync(platform: String) {
        lifecycleScope.launch {
            val resultJson = withContext(Dispatchers.IO) {
                healthHelper.readLatestRunningWorkoutsJson(platform)
            }
            dispatchJsCallback("window.onRunnergizerNativeSync", resultJson)
            refreshHealthConnectStatusAsync()
            // 연결된 삼성헬스 GPX 폴더가 있으면 새 GPX 파일도 자동으로 스캔해 기존 기록에 GPS·고도 자동 병합!
            if (hasSavedGpxFolder()) {
                scanSavedGpxFolderAsync(showEmptyToast = false)
            }
        }
    }

    fun hasSavedGpxFolder(): Boolean {
        val raw = getSharedPreferences("rg_native_prefs", MODE_PRIVATE).getString("gpx_folder_uri", null)
        return !raw.isNullOrBlank()
    }

    fun launchGpxFolderPicker() {
        try {
            gpxFolderPickerLauncher.launch(null)
        } catch (e: Exception) {
            Toast.makeText(this, "폴더 선택 창을 열지 못했어요: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }

    fun launchSamsungExportFolderPicker(year: Int) {
        pendingExportYear = if (year in 2020..2035) year else 2026
        try {
            samsungExportFolderLauncher.launch(null)
        } catch (e: Exception) {
            Toast.makeText(this, "삼성헬스 폴더 선택 창을 열지 못했어요: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }

    private fun collectGpxFilesRecursive(
        treeUri: Uri,
        parentDocId: String,
        depth: Int,
        out: MutableList<Triple<String, String, Long>>
    ) {
        if (depth > 3 || out.size >= 80) return
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
        val subFolders = mutableListOf<String>()
        try {
            contentResolver.query(
                childrenUri,
                arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED
                ),
                null,
                null,
                null
            )?.use { cursor ->
                val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                val modIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                while (cursor.moveToNext()) {
                    val cid = if (idIdx >= 0) cursor.getString(idIdx) else null
                    val cname = if (nameIdx >= 0) cursor.getString(nameIdx) else null
                    val cmime = if (mimeIdx >= 0) cursor.getString(mimeIdx) else null
                    val cmod = if (modIdx >= 0) cursor.getLong(modIdx) else 0L
                    if (cid.isNullOrBlank() || cname.isNullOrBlank()) continue
                    if (cmime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        if (!cname.startsWith(".")) subFolders.add(cid)
                    } else {
                        val lower = cname.lowercase()
                        if (lower.endsWith(".gpx") || lower.endsWith(".gpx.xml")) {
                            out.add(Triple(cid, cname, cmod))
                        }
                    }
                }
            }
        } catch (_: Exception) {}
        for (folderId in subFolders) {
            collectGpxFilesRecursive(treeUri, folderId, depth + 1, out)
        }
    }

    fun scanSavedGpxFolderAsync(showEmptyToast: Boolean, onlyNew: Boolean = false) {
        val prefs = getSharedPreferences("rg_native_prefs", MODE_PRIVATE)
        val rawUri = prefs.getString("gpx_folder_uri", null)
        if (rawUri.isNullOrBlank()) {
            if (showEmptyToast) Toast.makeText(this, "먼저 삼성헬스 GPX 폴더를 1회 연결해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }
        val lastScannedMod = if (onlyNew) prefs.getLong("gpx_folder_last_mod", 0L) else 0L
        lifecycleScope.launch {
            try {
                val treeUri = Uri.parse(rawUri)
                val (parsedList, newestMod) = withContext(Dispatchers.IO) {
                    val out = mutableListOf<String>()
                    val docId = DocumentsContract.getTreeDocumentId(treeUri)
                    val candidates = mutableListOf<Triple<String, String, Long>>()
                    collectGpxFilesRecursive(treeUri, docId, 0, candidates)
                    val maxMod = candidates.maxOfOrNull { it.third } ?: 0L
                    val filtered = if (onlyNew && lastScannedMod > 0L) {
                        candidates.filter { it.third > lastScannedMod }
                    } else {
                        candidates
                    }
                    // 최신 GPX 최대 12개 자동 스캔 (하위 폴더 포함)
                    filtered.sortedByDescending { it.third }.take(12).forEach { (cid, cname, _) ->
                        try {
                            val fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, cid)
                            val json = contentResolver.openInputStream(fileUri)?.use { stream ->
                                GpxNativeParser.parseGpxStreamToWorkoutJson(stream, cname)
                            }
                            if (!json.isNullOrBlank()) out.add(json)
                        } catch (_: Exception) {}
                    }
                    out to maxMod
                }
                if (newestMod > 0L) {
                    prefs.edit().putLong("gpx_folder_last_mod", newestMod).apply()
                }
                if (parsedList.isEmpty()) {
                    if (showEmptyToast) Toast.makeText(this@MainActivity, "연결된 폴더(하위 폴더 포함)에 GPX 파일이 없습니다.", Toast.LENGTH_SHORT).show()
                } else {
                    for (json in parsedList) {
                        dispatchJsCallback("window.onRunnergizerNativeWorkoutJson", json)
                    }
                }
            } catch (_: Exception) {
                if (showEmptyToast) Toast.makeText(this@MainActivity, "GPX 폴더 접근 권한이 만료되어 다시 연결해 주세요.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun refreshHealthConnectStatusAsync() {
        if (!::webView.isInitialized) return
        lifecycleScope.launch {
            val statusJson = withContext(Dispatchers.IO) {
                healthHelper.getStatusJsonAsync()
            }
            dispatchJsCallback("window.onRunnergizerNativeReady", statusJson)
        }
    }

    fun requestExerciseRouteForSession(sessionId: String) {
        if (!healthHelper.isHealthConnectAvailable()) {
            Toast.makeText(this, "Health Connect를 사용할 수 없습니다.", Toast.LENGTH_SHORT).show()
            return
        }
        pendingRouteSessionId = sessionId
        try {
            exerciseRouteLauncher.launch(sessionId)
        } catch (e: Exception) {
            pendingRouteSessionId = null
            Toast.makeText(this, "GPS 경로 동의 창을 열지 못했어요: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    fun launchWorkoutFilePicker() {
        try {
            workoutFilePickerLauncher.launch(arrayOf("*/*"))
        } catch (_: Exception) {
            Toast.makeText(this, "파일 선택창을 열지 못했어요.", Toast.LENGTH_SHORT).show()
        }
    }

    fun saveStateBackupFile(fileName: String, jsonContent: String) {
        pendingBackupJson = jsonContent
        try {
            exportStateBackupLauncher.launch(fileName.ifBlank { "kkulrun_backup.json" })
        } catch (_: Exception) {
            Toast.makeText(this, "백업 파일 저장 창을 열지 못했어요.", Toast.LENGTH_SHORT).show()
        }
    }

    fun launchStateRestorePicker() {
        try {
            importStateBackupLauncher.launch(arrayOf("application/json", "text/plain", "*/*"))
        } catch (_: Exception) {
            Toast.makeText(this, "백업 파일 선택 창을 열지 못했어요.", Toast.LENGTH_SHORT).show()
        }
    }

    fun beginReelVideoEncoder(width: Int, height: Int, fps: Int): String {
        return try {
            val safeW = if (width in 320..1080) (width / 16) * 16 else 720
            val safeH = if (height in 320..1920) (height / 16) * 16 else 1280
            val safeFps = fps.coerceIn(12, 30)
            val id = UUID.randomUUID().toString()
            val outDir = File(cacheDir, "shared_media").apply { mkdirs() }
            val outFile = File(outDir, "reel_$id.mp4")
            val encoder = ReelVideoEncoder(outFile, safeW, safeH, safeFps)
            encoder.start()
            activeReelEncoders[id] = encoder
            id
        } catch (_: Exception) {
            ""
        }
    }

    fun encodeReelVideoFrame(sessionId: String, jpegBase64: String): Boolean {
        val encoder = activeReelEncoders[sessionId] ?: return false
        return encoder.encodeJpegBase64(jpegBase64)
    }

    fun cancelReelVideoEncoder(sessionId: String) {
        val encoder = activeReelEncoders.remove(sessionId) ?: return
        encoder.cancel()
    }

    fun finishReelVideoEncoder(sessionId: String, fileName: String) {
        val encoder = activeReelEncoders.remove(sessionId) ?: return
        lifecycleScope.launch {
            try {
                val (durationMs, bytes, mp4File) = withContext(Dispatchers.IO) {
                    val durMs = encoder.finish()
                    val f = encoder.outputFile
                    val data = if (f.exists() && f.length() > 0L) f.readBytes() else ByteArray(0)
                    Triple(durMs, data, f)
                }
                if (bytes.isEmpty()) {
                    val errJson = JSONObject().apply {
                        put("ok", false)
                        put("error", "MP4 동영상 생성 결과가 비어 있습니다.")
                    }.toString()
                    dispatchJsCallback("window.onRunnergizerReelVideoSaved", errJson)
                    return@launch
                }
                val safeMp4Name = fileName.ifBlank { "kkulrun_reel.mp4" }
                    .replace(Regex("\\.(webm|mp4)$", RegexOption.IGNORE_CASE), "") + ".mp4"
                lastSavedReelFile = mp4File
                saveMediaBytes(safeMp4Name, bytes, durationMs)
                val okJson = JSONObject().apply {
                    put("ok", true)
                    put("fileName", safeMp4Name)
                    put("durationSec", (durationMs / 1000.0).toInt().coerceAtLeast(1))
                    put("sizeBytes", bytes.size)
                }.toString()
                dispatchJsCallback("window.onRunnergizerReelVideoSaved", okJson)
            } catch (e: Exception) {
                val errJson = JSONObject().apply {
                    put("ok", false)
                    put("error", "MP4 저장 실패: ${e.message}")
                }.toString()
                dispatchJsCallback("window.onRunnergizerReelVideoSaved", errJson)
            }
        }
    }

    fun shareLastSavedReelVideo(caption: String) {
        val file = lastSavedReelFile
        if (file == null || !file.exists() || file.length() <= 0L) {
            Toast.makeText(this, "먼저 코스 릴스 동영상을 녹화해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val uri = FileProvider.getUriForFile(
                this,
                "${BuildConfig.APPLICATION_ID}.fileprovider",
                file
            )
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "video/mp4"
                putExtra(Intent.EXTRA_STREAM, uri)
                if (caption.isNotBlank()) {
                    putExtra(Intent.EXTRA_TEXT, caption)
                }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(shareIntent, "SNS에 코스 릴스 공유"))
        } catch (e: Exception) {
            Toast.makeText(this, "SNS 공유 준비 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    fun beginChunkedMediaUpload(fileName: String, mimeType: String): String {
        val id = UUID.randomUUID().toString()
        chunkedUploads[id] = ChunkedMediaBuffer(fileName, mimeType)
        return id
    }

    fun appendChunkedMediaUpload(uploadId: String, base64Chunk: String) {
        chunkedUploads[uploadId]?.base64Builder?.append(base64Chunk)
    }

    fun finishChunkedMediaUpload(uploadId: String, mode: String, caption: String) {
        val buf = chunkedUploads.remove(uploadId) ?: return
        lifecycleScope.launch {
            try {
                val bytes = withContext(Dispatchers.IO) {
                    Base64.decode(buf.base64Builder.toString(), Base64.DEFAULT)
                }
                if (mode == "share") {
                    shareMediaBytes(buf.fileName, buf.mimeType, bytes, caption)
                } else {
                    saveMediaBytes(buf.fileName, bytes)
                }
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "동영상 처리 실패: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    fun saveMediaBase64(fileName: String, base64OrDataUrl: String) {
        try {
            val pureBase64 = if (base64OrDataUrl.contains(",")) {
                base64OrDataUrl.substringAfter(",")
            } else {
                base64OrDataUrl
            }
            val bytes = Base64.decode(pureBase64, Base64.DEFAULT)
            saveMediaBytes(fileName, bytes)
        } catch (e: Exception) {
            pendingMediaBytes = null
            Toast.makeText(this, "미디어 변환/저장 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun saveMediaBytes(fileName: String, bytes: ByteArray, durationMs: Long = 0L) {
        try {
            val safeName = fileName.ifBlank { "kkulrun_reel.png" }
            val lower = safeName.lowercase()
            val isVideo = lower.endsWith(".mp4") || lower.endsWith(".webm")
            val mime = when {
                lower.endsWith(".mp4") -> "video/mp4"
                lower.endsWith(".webm") -> "video/webm"
                lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
                else -> "image/png"
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val collection = if (isVideo) {
                    MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                } else {
                    MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                }
                val relDir = if (isVideo) {
                    "${Environment.DIRECTORY_MOVIES}/KKULRUN"
                } else {
                    "${Environment.DIRECTORY_PICTURES}/KKULRUN"
                }
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, relDir)
                    if (isVideo && durationMs > 0L) {
                        put(MediaStore.Video.Media.DURATION, durationMs)
                    }
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(collection, values)
                if (uri != null) {
                    contentResolver.openOutputStream(uri)?.use { out ->
                        out.write(bytes)
                    }
                    values.clear()
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                    contentResolver.update(uri, values, null, null)
                    Toast.makeText(
                        this,
                        if (isVideo) "🎬 갤러리(Movies/KKULRUN)에 전체 동영상이 저장되었어요!"
                        else "📸 갤러리(Pictures/KKULRUN)에 이미지가 저장되었어요!",
                        Toast.LENGTH_LONG
                    ).show()
                    return
                }
            }

            pendingMediaBytes = bytes
            exportMediaLauncher.launch(safeName)
        } catch (e: Exception) {
            pendingMediaBytes = null
            Toast.makeText(this, "미디어 저장 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    fun shareMediaBase64(fileName: String, mimeType: String, base64OrDataUrl: String, caption: String) {
        try {
            val pureBase64 = if (base64OrDataUrl.contains(",")) {
                base64OrDataUrl.substringAfter(",")
            } else {
                base64OrDataUrl
            }
            val bytes = Base64.decode(pureBase64, Base64.DEFAULT)
            shareMediaBytes(fileName, mimeType, bytes, caption)
        } catch (e: Exception) {
            Toast.makeText(this, "SNS 공유 준비 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun shareMediaBytes(fileName: String, mimeType: String, bytes: ByteArray, caption: String) {
        try {
            val safeName = fileName.ifBlank { "kkulrun_share.png" }.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val shareDir = File(cacheDir, "shared_media").apply { mkdirs() }
            val outFile = File(shareDir, safeName)
            outFile.writeBytes(bytes)

            val uri = FileProvider.getUriForFile(
                this,
                "${BuildConfig.APPLICATION_ID}.fileprovider",
                outFile
            )
            val resolvedMime = mimeType.ifBlank {
                if (safeName.endsWith(".mp4")) "video/mp4"
                else if (safeName.endsWith(".webm")) "video/webm"
                else "image/png"
            }
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = resolvedMime
                putExtra(Intent.EXTRA_STREAM, uri)
                if (caption.isNotBlank()) {
                    putExtra(Intent.EXTRA_TEXT, caption)
                }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(shareIntent, "SNS에 러닝 기록 공유"))
        } catch (e: Exception) {
            Toast.makeText(this, "SNS 공유 준비 실패: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                try {
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                } catch (_: Exception) {}
            }
        }
    }

    fun scheduleRaceAlert(
        raceId: String,
        raceName: String,
        regOpenDate: String,
        alertBody: String
    ): Boolean {
        if (raceId.isBlank() || regOpenDate.isBlank()) return false
        val openDate = try {
            LocalDate.parse(regOpenDate.trim())
        } catch (_: Exception) {
            return false
        }
        val am = getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        runOnUiThread { requestNotificationPermissionIfNeeded() }

        val zone = ZoneId.systemDefault()
        val nowMs = System.currentTimeMillis()
        val baseReqCode = (raceId.hashCode() and 0x1FFFFFFF) * 2
        val cleanName = raceName.ifBlank { "마라톤 대회" }
        val cleanBody = alertBody.trim()

        val dMinus1Ms = openDate.minusDays(1).atTime(9, 0).atZone(zone).toInstant().toEpochMilli()
        val dDayMs = openDate.atTime(8, 30).atZone(zone).toInstant().toEpochMilli()

        val schedules = listOf(
            Triple(
                baseReqCode,
                dMinus1Ms,
                "🐷 내일 접수 시작! $cleanName" to (
                    if (cleanBody.isNotEmpty()) cleanBody
                    else "내일($regOpenDate) $cleanName 접수가 시작돼요. 꿀런에서 미리 확인해 보세요!"
                )
            ),
            Triple(
                baseReqCode + 1,
                dDayMs,
                "🔥 오늘 접수 오픈! $cleanName" to (
                    if (cleanBody.isNotEmpty()) cleanBody
                    else "오늘 $cleanName 접수가 열려요! 늦기 전에 신청해 보세요."
                )
            )
        )

        var ok = true
        for ((reqCode, triggerMs, copy) in schedules) {
            val intent = Intent(this, RaceAlertReceiver::class.java).apply {
                putExtra(RaceAlertReceiver.EXTRA_RACE_ID, raceId)
                putExtra(RaceAlertReceiver.EXTRA_RACE_NAME, cleanName)
                putExtra(RaceAlertReceiver.EXTRA_ALERT_TITLE, copy.first)
                putExtra(RaceAlertReceiver.EXTRA_ALERT_BODY, copy.second)
            }
            val pi = PendingIntent.getBroadcast(
                this,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            try {
                if (triggerMs > nowMs + 5_000L) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
                } else {
                    am.cancel(pi)
                }
            } catch (_: Exception) {
                ok = false
            }
        }
        return ok
    }

    fun cancelRaceAlert(raceId: String): Boolean {
        if (raceId.isBlank()) return false
        val am = getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        val baseReqCode = (raceId.hashCode() and 0x1FFFFFFF) * 2
        return try {
            for (offset in 0..1) {
                val intent = Intent(this, RaceAlertReceiver::class.java)
                val pi = PendingIntent.getBroadcast(
                    this,
                    baseReqCode + offset,
                    intent,
                    PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
                )
                if (pi != null) {
                    am.cancel(pi)
                    pi.cancel()
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    fun updateHomeWidgetData(
        headline: String,
        workoutTitle: String,
        workoutMeta: String,
        ddayLabel: String,
        badgeText: String,
        weekKm: String = "",
        energyText: String = "",
        sleepText: String = ""
    ) {
        try {
            KkulrunWidgetProvider.saveAndRefresh(
                applicationContext,
                headline,
                workoutTitle,
                workoutMeta,
                ddayLabel,
                badgeText,
                weekKm,
                energyText,
                sleepText
            )
        } catch (_: Exception) {}
    }

    private fun dispatchJsCallback(fnName: String, jsonPayload: String) {
        if (!::webView.isInitialized) return
        val quoted = JSONObject.quote(jsonPayload)
        runOnUiThread {
            webView.evaluateJavascript("$fnName && $fnName($quoted);", null)
        }
    }

    private fun dispatchJsCallbackWhenReady(fnName: String, jsonPayload: String, retriesLeft: Int) {
        if (!::webView.isInitialized) return
        val quoted = JSONObject.quote(jsonPayload)
        runOnUiThread {
            val script = "(function(){ if (typeof $fnName === 'function') { $fnName($quoted); return 'ok'; } return 'wait'; })()"
            webView.evaluateJavascript(script) { res ->
                if (res != "\"ok\"" && retriesLeft > 0) {
                    webView.postDelayed({
                        dispatchJsCallbackWhenReady(fnName, jsonPayload, retriesLeft - 1)
                    }, 220L)
                }
            }
        }
    }

    private fun dispatchTwoArgJsCallbackWhenReady(fnName: String, arg1: String, arg2: String, retriesLeft: Int) {
        if (!::webView.isInitialized) return
        val q1 = JSONObject.quote(arg1)
        val q2 = JSONObject.quote(arg2)
        runOnUiThread {
            val script = "(function(){ if (typeof $fnName === 'function') { $fnName($q1, $q2); return 'ok'; } return 'wait'; })()"
            webView.evaluateJavascript(script) { res ->
                if (res != "\"ok\"" && retriesLeft > 0) {
                    webView.postDelayed({
                        dispatchTwoArgJsCallbackWhenReady(fnName, arg1, arg2, retriesLeft - 1)
                    }, 220L)
                }
            }
        }
    }

    private fun resolveFileName(uri: Uri): String {
        var name = "workout.gpx"
        try {
            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0 && cursor.moveToFirst()) {
                    name = cursor.getString(idx) ?: name
                }
            }
        } catch (_: Exception) {
            uri.lastPathSegment?.takeIf { it.isNotBlank() }?.let { name = it }
        }
        return name
    }
}
