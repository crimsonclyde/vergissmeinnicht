package org.vergissmeinnicht.tv

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ResolveInfo
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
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
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import kotlin.math.roundToInt

/** Local artwork and launch targets come only from the platform's installed TV app list. */
internal class TvAppShortcuts(private val activity: Activity, private val preferences: SharedPreferences) {
    private val packageManager = activity.packageManager
    private var strip: LinearLayout? = null

    private data class TvApp(val info: ResolveInfo, val label: String) {
        val packageId: String get() = info.activityInfo.packageName
    }

    private fun installedApps(): List<TvApp> {
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        return packageManager.queryIntentActivities(query, 0)
            .filter { it.activityInfo.packageName != activity.packageName }
            .map { TvApp(it, it.loadLabel(packageManager).toString()) }
            .sortedBy { it.label.lowercase() }
            .distinctBy { it.packageId }
    }

    private fun pins(): Set<String> = preferences.getStringSet("pins", emptySet()).orEmpty()

    fun createStrip(): View {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(20), dp(4), dp(20), dp(4))
        }
        strip = row
        renderStrip(installedApps())
        return HorizontalScrollView(activity).apply {
            setBackgroundColor(PANEL)
            isHorizontalScrollBarEnabled = false
            addView(row)
        }
    }

    fun detachStrip() {
        strip = null
    }

    private fun renderStrip(apps: List<TvApp>, focusApps: Boolean = false) {
        val row = strip ?: return
        val saved = pins()
        val pinned = apps.filter { it.packageId in saved }
        if (pinned.size != saved.size) preferences.edit().putStringSet("pins", pinned.map { it.packageId }.toSet()).apply()
        row.removeAllViews()
        fun addTile(label: String, app: TvApp?, symbol: String, action: () -> Unit): View {
            val tile = tile(label, app, symbol, large = false).apply {
                isFocusable = true
                background = tileBackground()
                setOnClickListener { action() }
            }
            row.addView(tile, LinearLayout.LayoutParams(dp(132), dp(72)).apply { marginEnd = dp(8) })
            return tile
        }
        val add = addTile("+ Apps", null, "+", ::showPicker)
        for (app in pinned) {
            val tile = addTile(app.label, app, "", { launch(app.packageId) })
            tile.setOnLongClickListener { appActions(app); true }
        }
        val musicId = MUSIC_PACKAGES.firstOrNull { id ->
            apps.any { it.packageId == id } || packageManager.getLaunchIntentForPackage(id) != null
        }
        addTile("YouTube Music", apps.firstOrNull { it.packageId == musicId }, "♫") {
            if (musicId == null) message("Install YouTube or YouTube Music. In YouTube, open Music.")
            else launch(musicId)
        }
        if (focusApps) add.requestFocus()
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
                    return tile(app.label, app, "", large = true, pinned = pinned).apply {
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
                val next = pins().toMutableSet()
                if (!next.remove(app.packageId)) {
                    if (next.size >= MAX_PINS) { message("Up to $MAX_PINS apps can be pinned"); return@setItems }
                    next.add(app.packageId)
                }
                preferences.edit().putStringSet("pins", next).apply()
                renderStrip(installedApps(), focusApps = true)
            } else launch(app.packageId)
        }.setNegativeButton(if (fromPicker) "Back to apps" else "Close") { _, _ -> if (fromPicker) showPicker() }
            .create()
        if (fromPicker) dialog.setOnCancelListener { showPicker() }
        dialog.show()
    }

    private fun tile(label: String, app: TvApp?, symbol: String, large: Boolean, pinned: Boolean = false): LinearLayout {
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
            val banner = app?.info?.activityInfo?.loadBanner(packageManager)
            val icon = if (banner == null) app?.info?.loadIcon(packageManager) else null
            if (banner != null || icon != null) {
                val image = ImageView(activity).apply {
                    setImageDrawable(banner ?: icon)
                    scaleType = if (banner != null) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER_INSIDE
                    if (banner == null) setPadding(dp(5), dp(5), dp(5), dp(5))
                }
                art.addView(image, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            } else {
                art.addView(TextView(activity).apply {
                    text = symbol.ifEmpty { label.take(1) }
                    textSize = if (large) 29f else 25f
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
            addView(art, LinearLayout.LayoutParams(MATCH_PARENT, dp(if (large) 75 else 45)))
            addView(TextView(activity).apply {
                text = label
                textSize = if (large) 14f else 12f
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

    private fun tileBackground(): Drawable = StateListDrawable().apply {
        addState(intArrayOf(android.R.attr.state_focused), card(TILE, FOCUS))
        addState(intArrayOf(android.R.attr.state_pressed), card(TILE, FOCUS))
        addState(intArrayOf(), card(TILE, Color.TRANSPARENT))
    }

    private companion object {
        const val MAX_PINS = 12
        val PANEL = Color.rgb(16, 33, 37)
        val TILE = Color.rgb(31, 54, 59)
        val ART = Color.rgb(13, 27, 31)
        val FOCUS = Color.rgb(241, 220, 165)
        val MUSIC_PACKAGES = listOf("com.google.android.apps.youtube.music", "com.amazon.firetv.youtube", "com.google.android.youtube.tv")
    }
}
