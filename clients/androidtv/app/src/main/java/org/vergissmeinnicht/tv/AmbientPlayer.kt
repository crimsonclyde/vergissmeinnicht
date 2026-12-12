package org.vergissmeinnicht.tv

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.view.Gravity
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.widget.FrameLayout
import android.widget.ImageView
import java.io.File

/** Uses a native Surface so decoded UHD frames do not travel through the WebView compositor. */
internal class AmbientPlayer(context: Context, private val failed: () -> Unit) : FrameLayout(context) {
    private val videoSurface = SurfaceView(context)
    private val fallback = ImageView(context).apply {
        setBackgroundColor(Color.rgb(21, 25, 23))
        scaleType = ImageView.ScaleType.CENTER_CROP
        runCatching { context.assets.open("tv-media/fireplace.webp").use { setImageBitmap(BitmapFactory.decodeStream(it)) } }
    }
    private var videoPlayer: MediaPlayer? = null
    private var audioPlayer: MediaPlayer? = null
    private var files: Pair<File, File?>? = null
    private var mode = "muted"
    private var volume = 0f
    private var surface: SurfaceHolder? = null
    private var closed = false
    private var videoWidth = 0
    private var videoHeight = 0
    private var audioReady = false
    private var videoReady = false
    private val timeout = Runnable { if (!videoReady) showFallback() }

    init {
        setBackgroundColor(Color.BLACK)
        isFocusableInTouchMode = true
        contentDescription = "Ambient Mode. Press any key to return."
        addView(videoSurface, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER))
        addView(fallback, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        videoSurface.holder.addCallback(object : SurfaceHolder.Callback {
            override fun surfaceCreated(holder: SurfaceHolder) { surface = holder; prepare() }
            override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit
            override fun surfaceDestroyed(holder: SurfaceHolder) { surface = null; releasePlayers() }
        })
        addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> fitVideo() }
    }

    fun load(video: File?, audio: File?, soundMode: String, level: Float) {
        if (closed) return
        if (video == null) { showFallback(); return }
        files = video to audio
        mode = soundMode
        volume = level.coerceIn(0f, 1f)
        prepare()
    }

    private fun player(file: File): MediaPlayer = MediaPlayer().apply {
        try {
            setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
            setDataSource(file.absolutePath)
            isLooping = true
        } catch (error: Exception) {
            release()
            throw error
        }
    }

    private fun prepare() {
        val holder = surface ?: return
        val (video, audio) = files ?: return
        if (closed || videoPlayer != null) return
        try {
            val separate = mode == "separate" && audio != null
            val videoVolume = if (mode == "original" || mode == "separate" && !separate) volume else 0f
            val player = player(video)
            videoPlayer = player
            player.setDisplay(holder)
            player.setVolume(videoVolume, videoVolume)
            player.setOnVideoSizeChangedListener { _, w, h -> videoWidth = w; videoHeight = h; fitVideo() }
            player.setOnErrorListener { _, _, _ -> showFallback(); true }
            player.setOnInfoListener { _, what, _ ->
                if (what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) {
                    videoReady = true
                    removeCallbacks(timeout)
                    fallback.visibility = INVISIBLE
                    startAudio()
                }
                false
            }
            player.setOnPreparedListener {
                if (videoPlayer == it) {
                    fitVideo()
                    runCatching { it.start() }.onFailure { showFallback() }
                }
            }
            if (separate && volume > 0) prepareAudio(requireNotNull(audio))
            postDelayed(timeout, 12_000)
            player.prepareAsync()
        } catch (_: Exception) { showFallback() }
    }

    private fun prepareAudio(file: File) {
        try {
            val player = player(file)
            audioPlayer = player
            player.setVolume(volume, volume)
            player.setOnErrorListener { _, _, _ -> releaseAudio(); true }
            player.setOnPreparedListener { if (audioPlayer == it) { audioReady = true; startAudio() } }
            player.prepareAsync()
        } catch (_: Exception) { releaseAudio() }
    }

    private fun startAudio() {
        if (audioReady && videoReady) runCatching { audioPlayer?.start() }.onFailure { releaseAudio() }
    }

    private fun fitVideo() {
        if (videoWidth <= 0 || videoHeight <= 0 || width <= 0 || height <= 0) return
        val ratio = minOf(width.toDouble() / videoWidth, height.toDouble() / videoHeight)
        val fittedWidth = (videoWidth * ratio).toInt()
        val fittedHeight = (videoHeight * ratio).toInt()
        val params = videoSurface.layoutParams as LayoutParams
        if (params.width != fittedWidth || params.height != fittedHeight) {
            params.width = fittedWidth
            params.height = fittedHeight
            videoSurface.layoutParams = params
            videoSurface.holder.setFixedSize(videoWidth, videoHeight)
        }
    }

    private fun showFallback() {
        files = null
        fallback.visibility = VISIBLE
        videoSurface.visibility = INVISIBLE
        releasePlayers()
        contentDescription = "Scene unavailable. Press any key to return."
        failed()
    }

    private fun releaseAudio() {
        audioPlayer?.release()
        audioPlayer = null
        audioReady = false
    }

    private fun releasePlayers() {
        removeCallbacks(timeout)
        releaseAudio()
        videoPlayer?.release()
        videoPlayer = null
        videoReady = false
    }

    fun close() { closed = true; releasePlayers() }
}
