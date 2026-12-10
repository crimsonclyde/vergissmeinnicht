package org.vergissmeinnicht.tv

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent

/** Observes Amazon Home window transitions. Never requests key events or window content. */
class HomeRedirectService : AccessibilityService() {
    private val preferences by lazy { getSharedPreferences(TV_PREFERENCES, Context.MODE_PRIVATE) }
    private var lastRedirect: Long? = null
    private val preferenceChanged = SharedPreferences.OnSharedPreferenceChangeListener { settings, key ->
        if (key == HOME_REDIRECT && !settings.getBoolean(HOME_REDIRECT, false)) disableSelf()
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        preferences.registerOnSharedPreferenceChangeListener(preferenceChanged)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        if (!preferences.getBoolean(HOME_REDIRECT, false)) return
        if (!isAmazonHome(event.packageName?.toString(), event.className?.toString())) return
        val now = SystemClock.elapsedRealtime()
        if (lastRedirect?.let { now - it < 750 } == true) return
        lastRedirect = now
        val home = Intent(this, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_HOME)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        startActivity(home)
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        preferences.unregisterOnSharedPreferenceChangeListener(preferenceChanged)
        super.onDestroy()
    }
}

internal const val TV_PREFERENCES = "tv"
internal const val HOME_REDIRECT = "fire-tv-home-redirect"

internal fun isAmazonHome(packageName: String?, className: String?): Boolean =
    packageName == "com.amazon.tv.launcher" && (
        className == "com.amazon.tv.launcher.ui.HomeActivity_vNext" ||
            className == "com.amazon.tv.launcher.ui.HomeActivity"
        )
