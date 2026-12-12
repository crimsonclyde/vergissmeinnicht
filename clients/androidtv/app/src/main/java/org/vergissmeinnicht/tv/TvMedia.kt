package org.vergissmeinnicht.tv

import android.content.res.AssetManager
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.InputStream

/** Serves seekable, packaged clips without reading a 4K file into memory. */
internal fun openTvVideo(assets: AssetManager, path: String, range: String?): WebResourceResponse {
    val file = assets.openFd(path)
    val size = file.length
    val requested = range?.let { videoRange(it, size) }
    if (range != null && requested == null) {
        file.close()
        return WebResourceResponse("video/mp4", null, 416, "Range Not Satisfiable",
            mapOf("Content-Range" to "bytes */$size"), ByteArrayInputStream(ByteArray(0)))
    }
    val start = requested?.first ?: 0L
    val end = requested?.last ?: size - 1
    val count = end - start + 1
    val stream = try { file.createInputStream() } catch (error: Exception) { file.close(); throw error }
    try {
        if (start > 0) {
            var remaining = start
            while (remaining > 0) {
                val skipped = stream.skip(remaining)
                if (skipped <= 0) throw IllegalArgumentException("Unable to seek in TV media")
                remaining -= skipped
            }
        }
        val headers = mutableMapOf("Accept-Ranges" to "bytes", "Content-Length" to count.toString())
        if (requested == null) return WebResourceResponse("video/mp4", null, 200, "OK", headers, stream)
        headers["Content-Range"] = "bytes $start-$end/$size"
        return WebResourceResponse("video/mp4", null, 206, "Partial Content", headers, LimitedStream(stream, count))
    } catch (error: Exception) { stream.close(); throw error }
}

private val rangePattern = Regex("bytes=([0-9]*)-([0-9]*)")

internal fun videoRange(value: String, size: Long): LongRange? {
    if (size <= 0) return null
    val (first, last) = rangePattern.matchEntire(value)?.destructured ?: return null
    if (first.isEmpty()) {
        val length = last.toLongOrNull()?.takeIf { it > 0 } ?: return null
        return (size - minOf(size, length)) until size
    }
    val start = first.toLongOrNull()?.takeIf { it < size } ?: return null
    val end = if (last.isEmpty()) size - 1 else last.toLongOrNull()?.let { minOf(it, size - 1) } ?: return null
    return if (start <= end) start..end else null
}

private class LimitedStream(stream: InputStream, private var remaining: Long) : FilterInputStream(stream) {
    override fun read(): Int {
        if (remaining == 0L) return -1
        return super.read().also { if (it >= 0) remaining-- }
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        if (remaining == 0L) return -1
        return super.read(buffer, offset, minOf(remaining, length.toLong()).toInt()).also { if (it > 0) remaining -= it }
    }

    override fun skip(count: Long): Long = super.skip(minOf(count, remaining)).also { remaining -= it }
    override fun available(): Int = minOf(super.available().toLong(), remaining).toInt()
}
