package org.vergissmeinnicht.tv

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.app.AlertDialog
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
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
import java.util.concurrent.Executors

/** Local TV controls live outside the WebView and its network content. */
class MainActivity : Activity() {
    private var web: WebView? = null
    private val preferences by lazy { getSharedPreferences(TV_PREFERENCES, MODE_PRIVATE) }
    private val appShortcuts by lazy { TvAppShortcuts(this, preferences) }
    private val demoOrigin = "https://vmn-tv.invalid"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(false)
        open(configuredOrigin(), false)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    private fun destroyWeb() { web?.let { it.stopLoading(); it.destroy() }; web = null }

    private fun configuredOrigin(): String = preferences.getString("origin", null)
        ?.let(::serverOrigin)?.takeUnless { it == demoOrigin } ?: DEFAULT_ORIGIN

    // CookieManager owns the session. Flush its store without extracting cookies or blocking UI.
    private fun persistCookies() = cookieWriter.execute { CookieManager.getInstance().flush() }

    private fun setup() {
        destroyWeb()
        appShortcuts.detachStrip()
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
        val view = WebView(this)
        web = view
        view.setBackgroundColor(Color.rgb(20, 42, 45))
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = true
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
        view.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) { request.deny() }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !sameOrigin(request.url.toString(), origin)
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (!sameOrigin(request.url.toString(), origin)) return refused()
                val path = request.url.path?.removePrefix("/") ?: return refused()
                // The signed APK supplies the dashboard shell at the configured origin. Only API
                // requests reach VMN, so existing servers need no new page or CORS/auth changes.
                if (!demo && path.startsWith("api/")) {
                    // This request follows a successful session check, password sign-in or TOTP.
                    if (path == "api/workspaces" && request.method == "GET") persistCookies()
                    return null
                }
                if (request.method != "GET" || path.contains("..") || path.contains('\\')) return refused()
                if (path != "tv.html" && path != "icon.svg" && !path.startsWith("assets/") && path != "third-party-notices.txt" && path != "LICENSE.txt") return refused()
                return try {
                    val mime = when (path.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; "webp" -> "image/webp"; "svg" -> "image/svg+xml"; "png" -> "image/png"; "woff2" -> "font/woff2"; else -> "application/octet-stream" }
                    WebResourceResponse(mime, "UTF-8", 200, "OK", mapOf("Content-Security-Policy" to "default-src 'self'; object-src 'none'; base-uri 'none'", "Cache-Control" to "no-store"), assets.open(path))
                } catch (_: Exception) { refused() }
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) runOnUiThread { AlertDialog.Builder(this@MainActivity).setTitle("Cannot open VMN").setMessage("Check the router connection and server address. Certificate errors are never bypassed.").setPositiveButton("Connection settings") { _, _ -> setup() }.setNegativeButton("Retry") { _, _ -> view.reload() }.show() }
            }
        }
        val frame = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.rgb(20, 42, 45)) }
        frame.addView(view, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        frame.addView(appShortcuts.createStrip())
        setContentView(frame)
        view.loadUrl("$origin/tv.html" + if (demo) "?demo=1" else "")
        view.requestFocus()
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
                    ?.any { it.resolveInfo.serviceInfo.name == HomeRedirectService::class.java.name } == true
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

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU) { menu(); return true }
        return super.onKeyDown(keyCode, event)
    }
    @Deprecated("Platform back callback for Fire OS 8")
    override fun onBackPressed() {
        val view = web
        if (view == null) {
            if (intent.hasCategory(Intent.CATEGORY_HOME)) menu() else super.onBackPressed()
            return
        }
        // Let the dashboard close ambient mode first, and offer native navigation on a normal Back.
        view.evaluateJavascript("document.querySelector('.tv-fireplace') !== null") { ambient ->
            if (ambient == "true") view.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))", null) else menu()
        }
    }
    override fun onPause() { web?.let { it.onPause(); persistCookies() }; super.onPause() }
    override fun onResume() { super.onResume(); web?.onResume() }
    override fun onDestroy() { destroyWeb(); super.onDestroy() }

    private companion object {
        const val DEFAULT_ORIGIN = "https://vmn.alai-aldebaran.ts.net"
        val cookieWriter = Executors.newSingleThreadExecutor()
    }
}
