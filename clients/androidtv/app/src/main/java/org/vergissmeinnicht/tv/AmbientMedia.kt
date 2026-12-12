package org.vergissmeinnicht.tv

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.os.Build
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.Inet6Address
import java.net.InetAddress
import java.net.Proxy
import java.net.Socket
import java.net.URI
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.HttpsURLConnection

internal fun publicAmbientAddress(address: InetAddress): Boolean {
    if (address.isAnyLocalAddress || address.isLoopbackAddress || address.isLinkLocalAddress ||
        address.isSiteLocalAddress || address.isMulticastAddress) return false
    val b = address.address.map { it.toInt() and 255 }
    if (address is Inet6Address) {
        if (b[0] !in 32..63) return false
        return !(b[0] == 32 && (b[1] == 2 ||
            b[1] == 1 && (b[2] <= 1 || b[2] == 13 && b[3] == 184))) &&
            !(b[0] == 63 && b[1] == 255 && b[2] <= 15)
    }
    return when (b[0]) {
        0, 10, 127, 224, 240, 255 -> false
        100 -> b[1] !in 64..127
        169 -> b[1] != 254
        172 -> b[1] !in 16..31
        192 -> b[1] != 168 && !(b[1] == 0 && b[2] in setOf(0, 2)) && b[1] != 88
        198 -> b[1] !in 18..19 && !(b[1] == 51 && b[2] == 100)
        203 -> !(b[1] == 0 && b[2] == 113)
        else -> b[0] < 224
    }
}

internal fun <T> readAmbientHttps(uri: URI, limit: Long, consume: (HttpsURLConnection, Long?) -> T): T {
    val safe = ambientHttps(uri.toASCIIString())
    val addresses = InetAddress.getAllByName(safe.host)
    if (addresses.isEmpty() || !addresses.all(::publicAmbientAddress)) {
        throw AmbientProblem("Use an HTTPS address on the public internet.")
    }
    val connection = safe.toURL().openConnection(Proxy.NO_PROXY) as HttpsURLConnection
    try {
        connection.sslSocketFactory = AmbientSockets(connection.sslSocketFactory, addresses.toSet())
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 8_000
        connection.readTimeout = 8_000
        connection.setRequestProperty("Accept-Encoding", "identity")
        connection.setRequestProperty("User-Agent", "VMN-Ambient/1")
        if (connection.responseCode != 200) throw AmbientProblem("The host did not return a file. Use a direct HTTPS address.")
        val size = connection.contentLengthLong.takeIf { it >= 0 }
        if (size != null && size !in 1..limit) throw AmbientProblem("The file is larger than allowed or empty.")
        return consume(connection, size)
    } finally {
        connection.disconnect()
    }
}


// Check the connected peer before TLS can send application data. The HTTPS implementation
// still checks the certificate and original hostname; a DNS change must not change the peer.
private class AmbientSockets(
    private val system: SSLSocketFactory, private val addresses: Set<InetAddress>,
) : SSLSocketFactory() {
    override fun getDefaultCipherSuites(): Array<String> = system.defaultCipherSuites
    override fun getSupportedCipherSuites(): Array<String> = system.supportedCipherSuites

    override fun createSocket(socket: Socket, host: String, port: Int, autoClose: Boolean): Socket {
        if (socket.inetAddress !in addresses) {
            socket.close()
            throw SSLException("The HTTPS peer changed during lookup.")
        }
        return system.createSocket(socket, host, port, autoClose)
    }

    override fun createSocket(host: String, port: Int): Socket = unsupported()
    override fun createSocket(host: String, port: Int, local: InetAddress, localPort: Int): Socket = unsupported()
    override fun createSocket(address: InetAddress, port: Int): Socket = unsupported()
    override fun createSocket(address: InetAddress, port: Int, local: InetAddress, localPort: Int): Socket = unsupported()

    private fun unsupported(): Nothing = throw SSLException("The HTTPS peer could not be checked.")
}

internal data class AmbientVideoInfo(
    val codec: String, val width: Int, val height: Int, val durationMs: Long, val hasAudio: Boolean,
)

internal class AmbientDecoder {
    private val codecs by lazy { MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filterNot { it.isEncoder } }
    private data class VideoSize(val codec: String, val width: Int, val height: Int, val fps: Int)
    private val known = java.util.concurrent.ConcurrentHashMap<VideoSize, Boolean>()

    fun supports(codec: String, width: Int, height: Int, fps: Int): Boolean =
        known.computeIfAbsent(VideoSize(codec, width, height, fps)) {
            supports(codec, width, height, fps, null)
        }

    private fun supports(codec: String, width: Int, height: Int, fps: Int, format: MediaFormat?): Boolean {
        val mime = if (codec == "hevc") MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC
        return codecs.any { decoder ->
            val hardware = if (Build.VERSION.SDK_INT >= 29) decoder.isHardwareAccelerated
                else !decoder.name.startsWith("OMX.google.") && !decoder.name.startsWith("c2.android.")
            (width <= 1920 && height <= 1080 || hardware) && runCatching {
                val capabilities = decoder.getCapabilitiesForType(mime)
                capabilities.videoCapabilities.areSizeAndRateSupported(width, height, fps.toDouble()) &&
                    (format == null || capabilities.isFormatSupported(format))
            }.getOrDefault(false)
        }
    }

    fun inspectVideo(file: File): AmbientVideoInfo = withMp4(file) { extractor ->
        val tracks = (0 until extractor.trackCount).map(extractor::getTrackFormat)
        val format = tracks.singleOrNull { it.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
            ?: throw AmbientProblem("Choose an MP4 with one H.264 or HEVC video track.")
        val codec = when (format.getString(MediaFormat.KEY_MIME)) {
            MediaFormat.MIMETYPE_VIDEO_AVC -> "h264"
            MediaFormat.MIMETYPE_VIDEO_HEVC -> "hevc"
            else -> throw AmbientProblem("This video codec is unsupported. Try H.264 or HEVC in MP4.")
        }
        val width = format.getInteger(MediaFormat.KEY_WIDTH)
        val height = format.getInteger(MediaFormat.KEY_HEIGHT)
        val fps = runCatching { format.getInteger(MediaFormat.KEY_FRAME_RATE) }.getOrDefault(30)
        val duration = format.getLong(MediaFormat.KEY_DURATION) / 1000
        if (width !in 1..3840 || height !in 1..3840 || minOf(width, height) > 2160 ||
            fps !in 1..120 || duration <= 0 || !supports(codec, width, height, fps, format)) {
            throw AmbientProblem("The video is unsupported on this TV. Try a 1080p H.264 MP4.")
        }
        val audio = tracks.filter { it.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
        if (audio.any { it.getString(MediaFormat.KEY_MIME) != MediaFormat.MIMETYPE_AUDIO_AAC }) {
            throw AmbientProblem("Use AAC audio or remove the audio track.")
        }
        AmbientVideoInfo(codec, width, height, duration, audio.isNotEmpty())
    }

    fun inspectAudio(file: File) = withMp4(file) { extractor ->
        if (extractor.trackCount != 1 || extractor.getTrackFormat(0).getString(MediaFormat.KEY_MIME) != MediaFormat.MIMETYPE_AUDIO_AAC) {
            throw AmbientProblem("The independent audio must be an AAC M4A file.")
        }
    }
}

private fun <T> withMp4(file: File, inspect: (MediaExtractor) -> T): T {
    try {
        requireAmbientMp4(file)
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(file.absolutePath)
            return inspect(extractor)
        } finally {
            extractor.release()
        }
    } catch (problem: AmbientProblem) {
        throw problem
    } catch (_: Exception) {
        throw AmbientProblem("The media file is unsupported or damaged.")
    }
}

internal fun requireAmbientMp4(file: File) {
    val valid = runCatching {
        RandomAccessFile(file, "r").use { input ->
            val atomSize = input.readInt()
            atomSize in 16..4096 && atomSize <= input.length() && input.readInt() == 0x66747970
        }
    }.getOrDefault(false)
    if (!valid) throw AmbientProblem("This file is not a supported MP4 or M4A.")
}

internal fun ambientPoster(video: File, target: File) {
    if (Build.VERSION.SDK_INT < 27) return
    runCatching {
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(video.absolutePath)
            retriever.getScaledFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 640, 360)
                ?.let { bitmap ->
                    try { FileOutputStream(target).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) } }
                    finally { bitmap.recycle() }
                }
        } finally {
            retriever.release()
        }
    }
}

internal fun sanitizeAmbientPoster(source: File, target: File) {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(source.absolutePath, bounds)
    if (bounds.outWidth !in 1..1280 || bounds.outHeight !in 1..720 ||
        bounds.outMimeType !in setOf("image/jpeg", "image/png", "image/webp")) throw AmbientProblem("Invalid scene thumbnail.")
    val bitmap = BitmapFactory.decodeFile(source.absolutePath) ?: throw AmbientProblem("Invalid scene thumbnail.")
    try {
        FileOutputStream(target).use { stream ->
            if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 85, stream)) throw AmbientProblem("Invalid scene thumbnail.")
            stream.fd.sync()
        }
    } finally {
        bitmap.recycle()
    }
}
