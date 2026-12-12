package org.vergissmeinnicht.tv

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ResolveInfo
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.AbsListView
import android.widget.BaseAdapter
import android.widget.FrameLayout
import android.widget.GridView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/** Local artwork and launch targets come only from the platform's installed TV app list. */
internal class TvAppShortcuts(
    private val activity: Activity, private val preferences: SharedPreferences, private val onPinsChanged: () -> Unit,
) {
    private val packageManager = activity.packageManager

    private data class TvApp(val info: ResolveInfo, val label: String) {
        val packageId: String get() = info.activityInfo.packageName
    }

    private fun installedApps(): List<TvApp> {
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        return packageManager.queryIntentActivities(query, 0)
            .filterNot {
                val id = it.activityInfo.packageName
                id == activity.packageName || id == VMN_PACKAGE || id.startsWith("$VMN_PACKAGE.")
            }
            .map { TvApp(it, it.loadLabel(packageManager).toString()) }
            .sortedBy { it.label.lowercase() }
            .distinctBy { it.packageId }
    }

    private fun pins(): Set<String> = preferences.getStringSet("pins", emptySet()).orEmpty()

    fun dashboardState(): JSONObject {
        val installed = installedApps()
        val saved = pins()
        fun tileInfo(id: String, label: String, hasArt: Boolean) =
            JSONObject().put("id", id).put("label", label.take(140)).put("hasArt", hasArt)
        val tiles = installed.filter { it.packageId in saved }.take(MAX_PINS)
            .map { tileInfo(it.packageId, it.label, true) }
        return JSONObject().put("pins", JSONArray(tiles))
            .put("music", tileInfo("music", "YouTube Music", musicApp(installed) != null))
    }

    private fun musicPackage(apps: List<TvApp>) = MUSIC_PACKAGES.firstOrNull { id ->
        apps.any { it.packageId == id } || packageManager.getLaunchIntentForPackage(id) != null
    }

    private fun musicApp(apps: List<TvApp>) = musicPackage(apps)?.let { id -> apps.find { it.packageId == id } }

    fun openMusic() {
        val id = musicPackage(installedApps())
        if (id == null) message("Install YouTube or YouTube Music. In YouTube, open Music.")
        else launch(id)
    }

    fun openPin(packageId: String, manage: Boolean) {
        if (packageId !in pins()) return
        val app = installedApps().find { it.packageId == packageId } ?: return
        if (manage) appActions(app) else launch(app.packageId)
    }

    fun dashboardArt(id: String): ByteArray? {
        val pinned = pins()
        if (id != "music" && id !in pinned) return null
        val apps = installedApps()
        val app = if (id == "music") musicApp(apps) else apps.find { it.packageId == id }
        if (app == null) return null
        val banner = app.info.activityInfo.loadBanner(packageManager)
        val art = banner ?: app.info.loadIcon(packageManager)
        val bitmap = Bitmap.createBitmap(320, 180, Bitmap.Config.ARGB_8888)
        return try {
            val width = art.intrinsicWidth.coerceAtLeast(1)
            val height = art.intrinsicHeight.coerceAtLeast(1)
            val limit = if (banner == null) 136.0 else 180.0
            val scale = minOf(320.0 / width, limit / height)
            val left = (320 - width * scale) / 2
            val top = (180 - height * scale) / 2
            art.setBounds(left.roundToInt(), top.roundToInt(), (320 - left).roundToInt(), (180 - top).roundToInt())
            art.draw(Canvas(bitmap))
            ByteArrayOutputStream().use { output ->
                if (bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)) output.toByteArray() else null
            }
        } finally { bitmap.recycle() }
    }

    fun showPicker() {
        val apps = installedApps()
        if (apps.isEmpty()) { message("No other TV apps found"); return }
        val saved = pins()
        val grid = GridView(activity).apply {
            numColumns = GridView.AUTO_FIT
            columnWidth = dp(132)
            stretchMode = GridView.STRETCH_COLUMN_WIDTH
            horizontalSpacing = dp(10)
            verticalSpacing = dp(10)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            clipToPadding = false
            setDrawSelectorOnTop(true)
            setSelector(GradientDrawable().apply {
                setColor(Color.TRANSPARENT)
                cornerRadius = dp(10).toFloat()
                setStroke(dp(3), FOCUS)
            })
            adapter = object : BaseAdapter() {
                override fun getCount() = apps.size
                override fun getItem(position: Int) = apps[position]
                override fun getItemId(position: Int) = position.toLong()
                override fun getView(position: Int, recycled: View?, parent: ViewGroup): View {
                    val app = getItem(position)
                    val pinned = app.packageId in saved
                    return tile(app, pinned).apply {
                        layoutParams = AbsListView.LayoutParams(MATCH_PARENT, dp(106))
                        background = card(TILE, Color.TRANSPARENT)
                    }
                }
            }
        }
        val picker = AlertDialog.Builder(activity)
            .setTitle("TV apps")
            .setView(grid)
            .setNegativeButton("Close", null)
            .create()
        grid.setOnItemClickListener { _, _, position, _ ->
            picker.dismiss()
            appActions(apps[position], fromPicker = true)
        }
        picker.show()
        val display = activity.resources.displayMetrics
        val columns = minOf(4, apps.size)
        val rows = (apps.size + columns - 1) / columns
        grid.layoutParams = grid.layoutParams.apply {
            height = minOf(display.heightPixels / 2, dp(rows * 116 + 12))
        }
        picker.window?.setLayout(minOf(display.widthPixels - dp(32), dp(columns * 164 + 28)), WRAP_CONTENT)
        grid.requestFocus()
        grid.setSelection(0)
    }

    private fun appActions(app: TvApp, fromPicker: Boolean = false) {
        val pinned = app.packageId in pins()
        val pinLabel = if (pinned) "Remove from dashboard" else "Pin to dashboard"
        val options = if (fromPicker) arrayOf(pinLabel, "Open app") else arrayOf("Open app", pinLabel)
        val dialog = AlertDialog.Builder(activity).setTitle(app.label).setItems(options) { _, choice ->
            if (options[choice] == pinLabel) {
                val installed = installedApps().mapTo(mutableSetOf()) { it.packageId }
                val next = pins().filterTo(mutableSetOf()) { it in installed }
                if (!next.remove(app.packageId)) {
                    if (next.size >= MAX_PINS) { message("Up to $MAX_PINS apps can be pinned"); return@setItems }
                    next.add(app.packageId)
                }
                preferences.edit().putStringSet("pins", next).apply()
                onPinsChanged()
            } else launch(app.packageId)
        }.setNegativeButton(if (fromPicker) "Back to apps" else "Close") { _, _ -> if (fromPicker) showPicker() }
            .create()
        if (fromPicker) dialog.setOnCancelListener { showPicker() }
        dialog.show()
    }

    private fun tile(app: TvApp, pinned: Boolean): LinearLayout {
        val label = app.label
        return LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(5), dp(4), dp(5), dp(3))
            contentDescription = if (pinned) "$label, pinned" else label
            val art = FrameLayout(activity).apply {
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                background = card(ART, Color.TRANSPARENT, radius = 6)
                clipToOutline = true
            }
            val banner = app.info.activityInfo.loadBanner(packageManager)
            val icon = if (banner == null) app.info.loadIcon(packageManager) else null
            if (banner != null || icon != null) {
                val image = ImageView(activity).apply {
                    setImageDrawable(banner ?: icon)
                    scaleType = if (banner != null) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER_INSIDE
                    if (banner == null) setPadding(dp(5), dp(5), dp(5), dp(5))
                }
                art.addView(image, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            } else {
                art.addView(TextView(activity).apply {
                    text = label.take(1)
                    textSize = 29f
                    setTextColor(FOCUS)
                    gravity = Gravity.CENTER
                }, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            }
            if (pinned) {
                art.addView(TextView(activity).apply {
                    text = "✓"
                    textSize = 14f
                    gravity = Gravity.CENTER
                    setTextColor(PANEL)
                    background = card(FOCUS, Color.TRANSPARENT, radius = 12)
                }, FrameLayout.LayoutParams(dp(22), dp(22), Gravity.TOP or Gravity.END).apply {
                    topMargin = dp(3)
                    marginEnd = dp(3)
                })
            }
            addView(art, LinearLayout.LayoutParams(MATCH_PARENT, dp(75)))
            addView(TextView(activity).apply {
                text = label
                textSize = 14f
                gravity = Gravity.CENTER
                setTextColor(ColorStateList.valueOf(Color.WHITE))
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                isSingleLine = true
                ellipsize = TextUtils.TruncateAt.END
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
    }

    private fun launch(packageId: String) {
        val intent = packageManager.getLeanbackLaunchIntentForPackage(packageId)
            ?: packageManager.getLaunchIntentForPackage(packageId)
        if (intent == null) { message("App unavailable. Use Apps to update your shortcuts."); return }
        try { activity.startActivity(intent) }
        catch (_: ActivityNotFoundException) { message("This app could not be opened.") }
        catch (_: SecurityException) { message("This app could not be opened.") }
    }

    private fun message(text: String) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()
    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density).roundToInt()

    private fun card(fill: Int, stroke: Int, radius: Int = 10) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = dp(radius).toFloat()
        setStroke(dp(2), stroke)
    }

    private companion object {
        const val VMN_PACKAGE = "org.vergissmeinnicht.tv"
        const val MAX_PINS = 12
        val PANEL = Color.rgb(16, 33, 37)
        val TILE = Color.rgb(31, 54, 59)
        val ART = Color.rgb(13, 27, 31)
        val FOCUS = Color.rgb(241, 220, 165)
        val MUSIC_PACKAGES = listOf("com.google.android.apps.youtube.music", "com.amazon.firetv.youtube", "com.google.android.youtube.tv")
    }
}
