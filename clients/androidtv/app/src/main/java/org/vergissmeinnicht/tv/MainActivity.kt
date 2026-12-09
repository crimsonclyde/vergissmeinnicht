package org.vergissmeinnicht.tv

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.*
import android.widget.*
import java.io.ByteArrayInputStream

/** No JavaScript bridge. Native app launching is reachable only from the physical Menu key. */
class MainActivity : Activity() {
    private var web: WebView? = null
    private val preferences by lazy { getSharedPreferences("tv", MODE_PRIVATE) }
    private val demoOrigin = "https://vmn-tv.invalid"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(false)
        val origin = preferences.getString("origin", null)?.let { serverOrigin(it) }
        if (origin != null) open(origin, false) else setup()
    }

    private fun destroyWeb() { web?.let { it.stopLoading(); it.destroy() }; web = null }

    private fun setup() {
        destroyWeb()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(70, 32, 70, 32); setBackgroundColor(Color.rgb(20, 42, 45)) }
        layout.addView(TextView(this).apply { text = "VMN · Open horizon"; textSize = 30f; setTextColor(Color.WHITE) })
        layout.addView(TextView(this).apply { text = "Your picturesque day, on the big screen.\nConnect through your router, then sign in to VMN. Menu opens TV apps and connection settings."; textSize = 17f; setTextColor(Color.WHITE) })
        val address = EditText(this).apply { setSingleLine(); inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI; setText(preferences.getString("origin", "https://vmn.alai-aldebaran.ts.net")); contentDescription = "VMN HTTPS server address" }
        layout.addView(address)
        fun button(label: String, action: () -> Unit) { layout.addView(Button(this).apply { text = label; setOnClickListener { action() } }) }
        button("Connect to VMN") {
            val origin = serverOrigin(address.text.toString())
            if (origin == null || origin == demoOrigin) { address.error = "Enter an HTTPS origin, without a path or credentials"; return@button }
            val previous = preferences.getString("origin", null)
            if (previous != null && previous != origin) {
                CookieManager.getInstance().removeAllCookies { preferences.edit().putString("origin", origin).apply(); open(origin, false) }
                WebStorage.getInstance().deleteAllData()
            } else { preferences.edit().putString("origin", origin).apply(); open(origin, false) }
        }
        button("Preview offline demo") { open(demoOrigin, true) }
        button("Launch a TV app") { apps() }
        setContentView(ScrollView(this).apply { addView(layout) })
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
                if (!demo && path.startsWith("api/")) return null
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
        frame.addView(shortcuts())
        setContentView(frame)
        view.loadUrl("$origin/tv.html" + if (demo) "?demo=1" else "")
        view.requestFocus()
    }

    private fun refused() = WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun menu() {
        AlertDialog.Builder(this).setTitle("VMN TV").setItems(arrayOf("Back to dashboard", "Launch or pin a TV app", "Connection settings", "Forget this device's login", "About VMN")) { _, item ->
            when (item) { 1 -> apps(); 2 -> setup(); 4 -> AlertDialog.Builder(this).setTitle("VMN · Open horizon").setMessage("AGPL-3.0-only\nSource: github.com/crimsonclyde/vergissmeinnicht\nMusic and movie playback belongs to the installed apps. Default Home support depends on your TV firmware.").setPositiveButton("Close", null).show(); 3 -> {
                destroyWeb()
                CookieManager.getInstance().removeAllCookies { CookieManager.getInstance().flush(); setup() }
                WebStorage.getInstance().deleteAllData()
            } }
        }.show()
    }

    private fun apps() {
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        val installed = packageManager.queryIntentActivities(query, 0).filter { it.activityInfo.packageName != packageName }.sortedBy { it.loadLabel(packageManager).toString().lowercase() }
        if (installed.isEmpty()) { Toast.makeText(this, "No other TV apps found", Toast.LENGTH_LONG).show(); return }
        AlertDialog.Builder(this).setTitle("TV apps").setItems(installed.map { it.loadLabel(packageManager).toString() }.toTypedArray()) { _, index ->
            val info = installed[index].activityInfo
            val pins = preferences.getStringSet("pins", emptySet())?.toMutableSet() ?: mutableSetOf()
            val pinned = pins.contains(info.packageName)
            AlertDialog.Builder(this).setTitle(installed[index].loadLabel(packageManager)).setItems(arrayOf("Open app", if (pinned) "Remove from dashboard" else "Pin to dashboard")) { _, action ->
                if (action == 0) launch(info.packageName)
                else {
                    if (pinned) pins.remove(info.packageName) else if (pins.size < 12) pins.add(info.packageName)
                    else Toast.makeText(this, "Up to 12 apps can be pinned", Toast.LENGTH_LONG).show()
                    preferences.edit().putStringSet("pins", pins).apply()
                    // Rebuild only the native shortcut strip, preserving the web session and dashboard.
                    val parent = web?.parent as? LinearLayout
                    if (parent != null) { parent.removeViewAt(parent.childCount - 1); parent.addView(shortcuts()) }
                }
            }.show()
        }.show()
    }

    private fun launch(packageId: String) {
        try {
            val intent = packageManager.getLeanbackLaunchIntentForPackage(packageId) ?: packageManager.getLaunchIntentForPackage(packageId)
            if (intent != null) startActivity(intent) else Toast.makeText(this, "App unavailable. Use Apps to update your shortcuts.", Toast.LENGTH_LONG).show()
        } catch (_: Exception) { Toast.makeText(this, "This app could not be opened", Toast.LENGTH_LONG).show() }
    }

    private fun shortcuts(): HorizontalScrollView {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(24, 0, 24, 0) }
        fun shortcut(label: String, packageId: String? = null, action: () -> Unit) { row.addView(Button(this).apply {
            text = label; textSize = 13f; setOnClickListener { action() }
            if (packageId != null) try {
                val icon = packageManager.getApplicationIcon(packageId)
                val size = (24 * resources.displayMetrics.density).toInt()
                icon.setBounds(0, 0, size, size)
                setCompoundDrawables(icon, null, null, null)
                compoundDrawablePadding = (8 * resources.displayMetrics.density).toInt()
            } catch (_: Exception) { /* Label remains usable. */ }
        }) }
        shortcut("+ Apps") { apps() }
        shortcut("YouTube Music") {
            val installed = packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER), 0).map { it.activityInfo.packageName }
            val music = listOf("com.google.android.apps.youtube.music", "com.amazon.firetv.youtube", "com.google.android.youtube.tv").firstOrNull { it in installed || packageManager.getLaunchIntentForPackage(it) != null }
            if (music != null) launch(music) else Toast.makeText(this, "Install YouTube or YouTube Music, or choose it through Apps. In YouTube, open Music.", Toast.LENGTH_LONG).show()
        }
        val pins = preferences.getStringSet("pins", emptySet())?.toMutableSet() ?: mutableSetOf()
        for (packageId in pins.sorted()) {
            try { shortcut(packageManager.getApplicationLabel(packageManager.getApplicationInfo(packageId, 0)).toString(), packageId) { launch(packageId) } }
            catch (_: Exception) { pins.remove(packageId) }
        }
        preferences.edit().putStringSet("pins", pins).apply()
        return HorizontalScrollView(this).apply { addView(row); isHorizontalScrollBarEnabled = false }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU) { menu(); return true }
        return super.onKeyDown(keyCode, event)
    }
    @Deprecated("Platform back callback for Fire OS 8")
    override fun onBackPressed() {
        val view = web
        if (view == null) { super.onBackPressed(); return }
        // Let the dashboard close ambient mode first, and offer native navigation on a normal Back.
        view.evaluateJavascript("document.querySelector('.tv-fireplace') !== null") { ambient ->
            if (ambient == "true") view.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))", null) else menu()
        }
    }
    override fun onPause() { web?.onPause(); super.onPause() }
    override fun onResume() { super.onResume(); web?.onResume() }
    override fun onDestroy() { destroyWeb(); super.onDestroy() }
}
