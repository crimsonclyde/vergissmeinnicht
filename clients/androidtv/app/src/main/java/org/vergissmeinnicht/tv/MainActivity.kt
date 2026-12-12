package org.vergissmeinnicht.tv

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.app.AlertDialog
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.webkit.*
import android.widget.*
import java.io.ByteArrayInputStream
import java.util.UUID
import java.util.concurrent.Executors

/** Local TV controls live outside the WebView and its network content. */
class MainActivity : Activity() {
    private var web: WebView? = null
    private var frame: FrameLayout? = null
    private val preferences by lazy { getSharedPreferences(TV_PREFERENCES, MODE_PRIVATE) }
    private val appShortcuts by lazy {
        TvAppShortcuts(this, preferences) { web?.evaluateJavascript("window.dispatchEvent(new Event('vmn-apps-changed'))", null) }
    }
    private val ambientLibrary by lazy { AmbientLibrary.get(this) }
    private var ambientPlayer: AmbientPlayer? = null
    @Volatile private var ambientPlayback = false
    private var ambientExitKey: Int? = null
    private val demoOrigin = "https://vmn-tv.invalid"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(false)
        open(configuredOrigin(), false)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.hasCategory(Intent.CATEGORY_HOME)) {
            web?.evaluateJavascript("window.dispatchEvent(new Event('vmn-go-home'))", null)
        }
    }

    private fun destroyWeb() {
        closeAmbientPlayback()
        frame?.removeAllViews()
        web?.let { it.stopLoading(); it.destroy() }
        web = null
        frame = null
    }

    private fun configuredOrigin(): String = preferences.getString("origin", null)
        ?.let(::serverOrigin)?.takeUnless { it == demoOrigin } ?: DEFAULT_ORIGIN

    // CookieManager owns the session. Flush its store without extracting cookies or blocking UI.
    private fun persistCookies() = cookieWriter.execute { CookieManager.getInstance().flush() }

    private fun setup() {
        destroyWeb()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(70, 32, 70, 32); setBackgroundColor(Color.rgb(20, 42, 45)) }
        layout.addView(TextView(this).apply { text = "VMN · Open horizon"; textSize = 30f; setTextColor(Color.WHITE) })
        layout.addView(TextView(this).apply { text = "Connection settings"; textSize = 17f; setTextColor(Color.WHITE) })
        val address = EditText(this).apply { setSingleLine(); inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI; setText(configuredOrigin()); contentDescription = "VMN HTTPS server address" }
        layout.addView(address)
        fun button(label: String, action: () -> Unit) { layout.addView(Button(this).apply { text = label; setOnClickListener { action() } }) }
        button("Connect to VMN") {
            val origin = serverOrigin(address.text.toString())
            if (origin == null || origin == demoOrigin) { address.error = "Enter an HTTPS origin, without a path or credentials"; return@button }
            if (configuredOrigin() != origin) clearLocalLogin { saveOriginAndOpen(origin) }
            else saveOriginAndOpen(origin)
        }
        button("Preview offline demo") { open(demoOrigin, true) }
        button("Launch a TV app", appShortcuts::showPicker)
        button(getString(R.string.home_settings), ::homeSettings)
        setContentView(ScrollView(this).apply { addView(layout) })
    }

    private fun saveOriginAndOpen(origin: String) {
        preferences.edit().putString("origin", origin).apply()
        open(origin, false)
    }

    private fun clearLocalLogin(onCleared: () -> Unit) {
        destroyWeb()
        WebStorage.getInstance().deleteAllData()
        CookieManager.getInstance().removeAllCookies {
            persistCookies()
            if (!isFinishing && !isDestroyed) onCleared()
        }
    }

    @Suppress("SetJavaScriptEnabled")
    private fun open(origin: String, demo: Boolean) {
        destroyWeb()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        val dashboardToken = UUID.randomUUID().toString()
        val view = WebView(this)
        web = view
        view.setBackgroundColor(Color.rgb(16, 25, 28))
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
        view.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) { request.deny() }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!sameOrigin(request.url.toString(), origin)) return true
                if (request.isForMainFrame && request.url.encodedPath == "/tv-ambient/action") {
                    if (request.hasDashboardToken(dashboardToken) && web == view) ambientAction(request.url)
                    return true
                }
                if (request.isForMainFrame && request.url.encodedPath == "/tv-apps/action") {
                    if (request.hasDashboardToken(dashboardToken) && web == view) appsAction(request.url)
                    return true
                }
                if (request.url.encodedPath == "/tv-settings/action") {
                    if (request.isForMainFrame && web == view && request.hasDashboardToken(dashboardToken) &&
                        request.url.queryParameterNames == setOf("action", "token") &&
                        request.url.getQueryParameters("action") == listOf("home")
                    ) homeSettings()
                    return true
                }
                return request.isForMainFrame && request.url.encodedPath != "/tv.html"
            }
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (!sameOrigin(request.url.toString(), origin)) return refused()
                val path = request.url.path?.removePrefix("/") ?: return refused()
                if (path.startsWith("tv-ambient/")) {
                    if (request.isForMainFrame || !request.hasDashboardToken(dashboardToken)) return refused()
                    return ambientResource(request.url) ?: refused()
                }
                if (path.startsWith("tv-apps/")) {
                    if (request.isForMainFrame || !request.hasDashboardToken(dashboardToken)) return refused()
                    return appsResource(request.url) ?: refused()
                }
                if (!demo && !request.isForMainFrame && request.method == "GET" && request.url.encodedPath == "/tv-public-weather") {
                    return if (ambientPlayback) refused() else publicTvWeather(request.url)
                }
                // The signed APK supplies the dashboard shell at the configured origin. Only API
                // requests reach VMN, so existing servers need no new page or CORS/auth changes.
                if (!demo && path.startsWith("api/")) {
                    if (ambientPlayback || request.isForMainFrame) return refused()
                    // This request follows a successful session check, password sign-in or TOTP.
                    if (path == "api/workspaces" && request.method == "GET") persistCookies()
                    return null
                }
                if (request.method != "GET" || path.contains("..") || path.contains('\\')) return refused()
                val media = TV_MEDIA.matches(path)
                if (!media && path != "tv.html" && path != "icon.svg" && !path.startsWith("assets/") && path != "third-party-notices.txt" && path != "LICENSE.txt") return refused()
                return try {
                    if (media && path.endsWith(".mp4")) return openTvVideo(assets, path, request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value)
                    val mime = when (path.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; "json" -> "application/json"; "webp" -> "image/webp"; "svg" -> "image/svg+xml"; "png" -> "image/png"; "woff2" -> "font/woff2"; else -> "application/octet-stream" }
                    WebResourceResponse(mime, "UTF-8", 200, "OK", mapOf("Content-Security-Policy" to "default-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'", "Cache-Control" to "no-store", "Referrer-Policy" to "no-referrer"), assets.open(path))
                } catch (_: Exception) { refused() }
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) runOnUiThread { AlertDialog.Builder(this@MainActivity).setTitle("Cannot open VMN").setMessage("Check the router connection and server address. Certificate errors are never bypassed.").setPositiveButton("Connection settings") { _, _ -> setup() }.setNegativeButton("Retry") { _, _ -> view.reload() }.show() }
            }
        }
        val container = FrameLayout(this).apply { setBackgroundColor(Color.rgb(16, 25, 28)) }
        frame = container
        container.addView(view, FrameLayout.LayoutParams(-1, -1))
        setContentView(container)
        view.loadUrl("$origin/tv.html?native=1" + (if (demo) "&demo=1" else "") + "#ambient=$dashboardToken")
        view.requestFocus()
    }

    private fun WebResourceRequest.hasDashboardToken(token: String): Boolean =
        method == "GET" && url.getQueryParameters("token") == listOf(token)

    @Suppress("DEPRECATION")
    private fun ambientDisplay() = windowManager.defaultDisplay.mode

    private fun ambientResource(uri: Uri): WebResourceResponse? {
        return try {
            when (uri.encodedPath) {
                "/tv-ambient/state" -> {
                    val display = ambientDisplay()
                    val state = ambientLibrary.state(display.physicalWidth, display.physicalHeight, uri.getQueryParameter("discover") == "1")
                    WebResourceResponse("application/json", "UTF-8", 200, "OK",
                        mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"),
                        ByteArrayInputStream(state.toString().toByteArray(Charsets.UTF_8)))
                }
                "/tv-ambient/poster" -> {
                    val id = uri.getQueryParameter("id")?.takeIf(ambientId::matches) ?: return null
                    val installed = uri.getQueryParameter("installed") == "1"
                    if (ambientPlayback && !installed) return null
                    val file = ambientLibrary.poster(id, installed) ?: return null
                    WebResourceResponse("image/jpeg", null, 200, "OK",
                        mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"), file.inputStream())
                }
                else -> null
            }
        } catch (_: Exception) { null }
    }

    private fun ambientAction(uri: Uri) {
        val action = uri.getQueryParameter("action")
        when (action) {
            "refresh" -> ambientLibrary.refresh()
            "cancel" -> ambientLibrary.cancel()
            "import-url" -> showAmbientUrlEntry()
            "import-file" -> openAmbientDocument()
            else -> {
                val id = uri.getQueryParameter("id")?.takeIf(ambientId::matches) ?: return
                when (action) {
                    "download" -> {
                        val display = ambientDisplay()
                        val requested = uri.getQueryParameter("variant")
                        val variant = if (requested == null) null else requested.toIntOrNull() ?: return
                        ambientLibrary.download(id, variant, display.physicalWidth, display.physicalHeight)
                    }
                    "download-preview" -> ambientLibrary.downloadPreview(id)
                    "remove" -> ambientLibrary.remove(id)
                    "play", "play-preview" -> {
                        val mode = uri.getQueryParameter("sound").takeIf { it in setOf("original", "separate") } ?: "muted"
                        val volume = (uri.getQueryParameter("volume")?.toIntOrNull() ?: 100).coerceIn(0, 100)
                        openAmbientPlayback(id, action == "play-preview", mode, volume / 100f)
                    }
                }
            }
        }
    }

    private fun showAmbientUrlEntry() {
        val url = EditText(this).apply {
            isSingleLine = true
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
            hint = "https://"
            contentDescription = "Direct HTTPS video URL"
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        AlertDialog.Builder(this).setTitle("Import a video from HTTPS")
            .setView(url).setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton("Import") { _, _ -> ambientLibrary.importUrl(url.text.toString().trim()) }.show()
    }

    @Suppress("DEPRECATION")
    private fun openAmbientDocument() {
        for (action in listOf(Intent.ACTION_OPEN_DOCUMENT, Intent.ACTION_GET_CONTENT)) {
            val picker = Intent(action).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            try { startActivityForResult(picker, AMBIENT_DOCUMENT); return }
            catch (_: ActivityNotFoundException) { /* Try the other picker intent. */ }
            catch (_: SecurityException) { /* Firmware may restrict this activity. */ }
        }
        ambientLibrary.notice("import", "Import", "No compatible file picker is available. You can import from HTTPS.")
    }

    @Deprecated("Platform file picker callback for Fire OS 8")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == AMBIENT_DOCUMENT && resultCode == RESULT_OK) {
            data?.data?.let(ambientLibrary::importDocument)
        }
    }

    private fun openAmbientPlayback(id: String, preview: Boolean, sound: String, volume: Float) {
        val container = frame ?: return
        if (ambientPlayer != null) return
        ambientPlayback = true
        val player = AmbientPlayer(this) { if (!preview) ambientLibrary.playbackFailed(id) }
        ambientPlayer = player
        web?.visibility = View.INVISIBLE
        container.addView(player, FrameLayout.LayoutParams(-1, -1))
        player.requestFocus()
        ambientLibrary.playback(id, preview) { video, audio ->
            runOnUiThread { if (ambientPlayer === player) player.load(video, audio, sound, volume) }
        }
    }

    private fun closeAmbientPlayback() {
        val player = ambientPlayer ?: return
        ambientPlayer = null
        player.close()
        frame?.removeView(player)
        ambientPlayback = false
        web?.visibility = View.VISIBLE
        web?.requestFocus()
        web?.evaluateJavascript("window.dispatchEvent(new Event('vmn-ambient-exit'))", null)
    }

    private fun appsResource(uri: Uri): WebResourceResponse? {
        return try {
            when (uri.encodedPath) {
                "/tv-apps/state" -> localResponse("application/json", appShortcuts.dashboardState().toString().toByteArray(Charsets.UTF_8))
                "/tv-apps/art" -> {
                    val id = uri.getQueryParameter("id")?.takeIf(APP_ID::matches) ?: return null
                    appShortcuts.dashboardArt(id)?.let { localResponse("image/png", it) }
                }
                else -> null
            }
        } catch (_: Exception) { null }
    }

    private fun localResponse(mime: String, bytes: ByteArray) =
        WebResourceResponse(mime, null, 200, "OK",
            mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"), ByteArrayInputStream(bytes))

    private fun appsAction(uri: Uri) {
        val action = uri.getQueryParameter("action")
        when (action) {
            "pick" -> appShortcuts.showPicker()
            "music" -> appShortcuts.openMusic()
            "open", "manage" -> {
                val id = uri.getQueryParameter("id")?.takeIf(APP_ID::matches) ?: return
                appShortcuts.openPin(id, manage = action == "manage")
            }
        }
    }

    private fun sendWebKey(key: String) {
        // Fixed platform events only. No webpage-supplied values are evaluated or sent to Android.
        val script = when (key) {
            "ChannelUp" -> "window.dispatchEvent(new KeyboardEvent('keydown', {key:'ChannelUp'}))"
            "ChannelDown" -> "window.dispatchEvent(new KeyboardEvent('keydown', {key:'ChannelDown'}))"
            else -> "window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))"
        }
        web?.evaluateJavascript(script, null)
    }

    private fun refused() = WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun menu() {
        val close = if (web == null) getString(android.R.string.cancel) else "Back to dashboard"
        val items = arrayOf(close, "Launch or pin a TV app", getString(R.string.home_settings),
            "Connection settings", "Forget this device's login", "About VMN")
        AlertDialog.Builder(this).setTitle("VMN TV").setItems(items) { _, item ->
            when (item) {
                1 -> appShortcuts.showPicker()
                2 -> homeSettings()
                3 -> setup()
                4 -> clearLocalLogin { open(configuredOrigin(), false) }
                5 -> AlertDialog.Builder(this).setTitle("VMN · Open horizon")
                    .setMessage("AGPL-3.0-only\nSource: github.com/crimsonclyde/vergissmeinnicht\nMusic and movie playback belongs to the installed apps. Default Home support depends on your TV firmware.")
                    .setPositiveButton("Close", null).show()
            }
        }.show()
    }

    private fun homeSettings() {
        val actions = mutableListOf(R.string.system_home_settings to ::chooseSystemHome)
        var title = R.string.home_settings
        if (Build.MANUFACTURER.equals("Amazon", ignoreCase = true)) {
            val optedIn = preferences.getBoolean(HOME_REDIRECT, false)
            if (optedIn) {
                val manager = getSystemService(AccessibilityManager::class.java)
                val active = manager?.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
                    ?.any {
                        val service = it.resolveInfo.serviceInfo
                        service.packageName == packageName && service.name == HomeRedirectService::class.java.name
                    } == true
                title = if (active) R.string.home_redirect_enabled else R.string.home_redirect_waiting
                actions.add(R.string.accessibility_settings to ::openAccessibilitySettings)
                actions.add(R.string.disable_home_redirect to ::disableHomeRedirect)
            } else actions.add(R.string.enable_home_redirect to ::enableHomeRedirect)
        }
        AlertDialog.Builder(this).setTitle(title).setItems(actions.map { getString(it.first) }.toTypedArray()) { _, item ->
            actions[item].second()
        }.setNegativeButton(android.R.string.cancel, null).show()
    }

    @Suppress("DEPRECATION")
    private fun chooseSystemHome() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val roles = getSystemService(RoleManager::class.java)
            if (roles != null && roles.isRoleAvailable(RoleManager.ROLE_HOME) && !roles.isRoleHeld(RoleManager.ROLE_HOME)) {
                try { startActivityForResult(roles.createRequestRoleIntent(RoleManager.ROLE_HOME), 1); return }
                catch (_: ActivityNotFoundException) { /* Try the system picker below. */ }
            }
        }
        openSettings(Settings.ACTION_HOME_SETTINGS)
    }

    private fun openAccessibilitySettings() = openSettings(Settings.ACTION_ACCESSIBILITY_SETTINGS)

    private fun openSettings(action: String) {
        try { startActivity(Intent(action)) }
        catch (_: ActivityNotFoundException) { Toast.makeText(this, R.string.home_settings_unavailable, Toast.LENGTH_LONG).show() }
        catch (_: SecurityException) { Toast.makeText(this, R.string.home_settings_unavailable, Toast.LENGTH_LONG).show() }
    }

    private fun enableHomeRedirect() {
        AlertDialog.Builder(this).setTitle(R.string.enable_home_redirect)
            .setMessage(R.string.home_redirect_consent)
            .setPositiveButton(R.string.accessibility_settings) { _, _ ->
                preferences.edit().putBoolean(HOME_REDIRECT, true).apply()
                openAccessibilitySettings()
            }.setNegativeButton(android.R.string.cancel, null).show()
    }

    private fun disableHomeRedirect() {
        preferences.edit().putBoolean(HOME_REDIRECT, false).apply()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN && ambientPlayer != null) {
            ambientExitKey = event.keyCode
            closeAmbientPlayback()
            return true
        }
        if (ambientExitKey == event.keyCode) {
            if (event.action == KeyEvent.ACTION_UP) ambientExitKey = null
            return true
        }
        if (web != null && event.keyCode in CHANNEL_KEYS) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                val key = if (event.keyCode == KeyEvent.KEYCODE_CHANNEL_UP) "ChannelUp" else "ChannelDown"
                sendWebKey(key)
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU) { menu(); return true }
        return super.onKeyDown(keyCode, event)
    }
    @Deprecated("Platform back callback for Fire OS 8")
    override fun onBackPressed() {
        if (ambientPlayer != null) { closeAmbientPlayback(); return }
        val view = web
        if (view == null) {
            if (intent.hasCategory(Intent.CATEGORY_HOME)) menu() else super.onBackPressed()
            return
        }
        // Let the dashboard close ambient mode first, and offer native navigation on a normal Back.
        view.evaluateJavascript("document.querySelector('.tv-fireplace, .tv-settings[open], .tv-news-reader[open], .tv-home-tool[open], .tv-page-apps') !== null") { overlay ->
            if (overlay == "true") sendWebKey("Escape") else menu()
        }
    }
    override fun onPause() { closeAmbientPlayback(); web?.let { it.onPause(); persistCookies() }; super.onPause() }
    override fun onResume() {
        super.onResume()
        web?.onResume()
        web?.evaluateJavascript("window.dispatchEvent(new Event('vmn-apps-changed'))", null)
    }
    override fun onDestroy() { destroyWeb(); super.onDestroy() }

    private companion object {
        const val AMBIENT_DOCUMENT = 42
        val APP_ID = Regex("[a-zA-Z0-9._]{1,255}")
        val CHANNEL_KEYS = setOf(KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_CHANNEL_DOWN)
        val TV_MEDIA = Regex("tv-media/([a-z0-9][a-z0-9-]*\\.(mp4|webp)|clips\\.json)")
        const val DEFAULT_ORIGIN = "https://vmn.alai-aldebaran.ts.net"
        val cookieWriter = Executors.newSingleThreadExecutor()
    }
}
