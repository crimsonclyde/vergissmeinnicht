package org.vergissmeinnicht.tv

import android.util.JsonReader
import android.util.JsonToken
import java.io.StringReader
import java.net.URI
import java.util.Locale

internal val ambientId = Regex("[a-z0-9][a-z0-9-]{0,62}")
internal val ambientDigest = Regex("[0-9a-f]{64}")
internal const val MAX_MEDIA_BYTES = 8L * 1024 * 1024 * 1024
internal const val MAX_POSTER_BYTES = 384L * 1024
internal const val MAX_PREVIEW_BYTES = 24L * 1024 * 1024
internal const val MAX_CATALOGUE_BYTES = 512L * 1024

internal data class AmbientAsset(val url: URI, val bytes: Long, val sha256: String)
internal data class AmbientVideo(
    val asset: AmbientAsset, val codec: String, val width: Int, val height: Int, val fps: Int,
    val durationMs: Long, val hasAudio: Boolean,
)
internal data class AmbientScene(
    val id: String, val version: Long, val title: String, val description: String,
    val category: String, val seasons: List<String>, val loop: String,
    val thumbnail: AmbientAsset, val preview: AmbientVideo, val variants: List<AmbientVideo>,
    val audio: AmbientAsset?, val artist: String, val source: URI, val licence: String, val licenceUrl: URI,
)

internal fun preferredAmbientVariant(
    videos: List<AmbientVideo>, displayWidth: Int, displayHeight: Int, supported: (AmbientVideo) -> Boolean,
): Int? {
    fun fits(video: AmbientVideo) = video.width <= displayWidth && video.height <= displayHeight
    return videos.indices.filter { supported(videos[it]) }.minWithOrNull(
        compareBy<Int> { !fits(videos[it]) }
            .thenBy {
                val video = videos[it]
                val area = video.width * video.height
                if (fits(video)) -area else area
            }
            .thenBy { videos[it].asset.bytes },
    )
}

internal fun ambientHttps(value: String): URI {
    require(value.length in 1..2048 && value == value.trim())
    val uri = URI.create(value)
    val host = uri.host ?: throw IllegalArgumentException("Invalid HTTPS host")
    require(uri.scheme.equals("https", true) && uri.rawUserInfo == null && uri.rawFragment == null)
    require(uri.port == -1 || uri.port == 443)
    // Require a public DNS name. Addresses are checked separately after resolution.
    require(host.matches(Regex("(?i)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\\.[a-z][a-z0-9-]*")))
    require(!host.endsWith(".local", true) && !host.endsWith(".localhost", true) && !host.contains(".."))
    return uri
}

internal fun parseAmbientCatalogue(json: String, locale: Locale): List<AmbientScene> =
    JsonReader(StringReader(json)).use { reader ->
        val document = readAmbientJson(reader, 0)
        require(reader.peek() == JsonToken.END_DOCUMENT)
        validateAmbientCatalogue(document, locale)
    }

private fun readAmbientJson(reader: JsonReader, depth: Int): Any? {
    require(depth <= 12)
    return when (reader.peek()) {
        JsonToken.BEGIN_OBJECT -> {
            reader.beginObject()
            val fields = mutableMapOf<String, Any?>()
            while (reader.hasNext()) {
                val name = reader.nextName()
                require(name !in fields)
                fields[name] = readAmbientJson(reader, depth + 1)
            }
            reader.endObject()
            fields
        }
        JsonToken.BEGIN_ARRAY -> {
            reader.beginArray()
            val items = mutableListOf<Any?>()
            while (reader.hasNext()) items.add(readAmbientJson(reader, depth + 1))
            reader.endArray()
            items
        }
        JsonToken.STRING -> reader.nextString()
        JsonToken.NUMBER -> reader.nextString().let { it.toLongOrNull() ?: it.toDouble() }
        JsonToken.BOOLEAN -> reader.nextBoolean()
        JsonToken.NULL -> { reader.nextNull(); null }
        else -> throw IllegalArgumentException("Invalid catalogue JSON")
    }
}

internal fun validateAmbientCatalogue(document: Any?, locale: Locale): List<AmbientScene> {
    val root = Fields(document)
    require(root.number("schemaVersion", 1) == 1L)
    val scenes = root.list("scenes", 80).map { raw ->
        val scene = Fields(raw)
        val id = "catalogue-" + scene.text("id", 53).also { require(ambientId.matches(it)) }
        val variants = scene.list("variants", 8).map { video(it, MAX_MEDIA_BYTES) }
        require(variants.isNotEmpty())
        require(variants.map { listOf(it.codec, it.width, it.height, it.fps) }.distinct().size == variants.size)
        val preview = video(scene.value("preview"), MAX_PREVIEW_BYTES)
        require(preview.codec == "h264" && preview.width <= 1280 && preview.height <= 720 && preview.durationMs <= 30_000)
        val attribution = Fields(scene.value("attribution"))
        val licence = attribution.text("licence", 40)
        require(licence in setOf("CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "Public-Domain"))
        AmbientScene(
            id, scene.number("version", Int.MAX_VALUE.toLong()), scene.localized("title", locale, 100),
            scene.localized("description", locale, 600), scene.text("category", 40),
            scene.list("seasons", 8).map { text(it, 30) }.distinct(),
            scene.text("loop", 20).also { require(it in setOf("seamless", "repeat")) },
            asset(scene.value("thumbnail"), MAX_POSTER_BYTES), preview, variants,
            scene.value("audio")?.let { asset(it, MAX_MEDIA_BYTES) },
            attribution.text("artist", 160), ambientHttps(attribution.text("sourceUrl", 2048)), licence,
            ambientHttps(attribution.text("licenceUrl", 2048)),
        )
    }
    require(scenes.map { it.id }.distinct().size == scenes.size)
    return scenes
}

private fun asset(raw: Any?, limit: Long): AmbientAsset {
    val fields = Fields(raw)
    val digest = fields.text("sha256", 64).also { require(ambientDigest.matches(it)) }
    return AmbientAsset(ambientHttps(fields.text("url", 2048)), fields.number("bytes", limit), digest)
}

private fun video(raw: Any?, limit: Long): AmbientVideo {
    val fields = Fields(raw)
    val codec = fields.text("codec", 8).also { require(it == "h264" || it == "hevc") }
    return AmbientVideo(
        asset(raw, limit), codec, fields.number("width", 3840).toInt(), fields.number("height", 2160).toInt(),
        fields.number("fps", 120).toInt(), fields.number("durationMs", 86_400_000), fields.value("hasAudio") as Boolean,
    )
}

private fun text(value: Any?, limit: Int): String = (value as? String)
    ?.takeIf { it.isNotBlank() && it.length <= limit && it.none(Char::isISOControl) }
    ?: throw IllegalArgumentException("Invalid catalogue text")

private class Fields(raw: Any?) {
    private val fields = raw as? Map<*, *> ?: throw IllegalArgumentException("Invalid catalogue object")
    fun value(key: String) = fields[key]
    fun text(key: String, limit: Int) = text(value(key), limit)
    fun number(key: String, max: Long): Long =
        (value(key) as? Long)?.takeIf { it in 1..max } ?: throw IllegalArgumentException("Invalid catalogue number")
    fun list(key: String, max: Int): List<*> =
        (value(key) as? List<*>)?.takeIf { it.size <= max } ?: throw IllegalArgumentException("Invalid catalogue list")
    fun localized(key: String, locale: Locale, limit: Int): String {
        val translations = Fields(value(key)).fields
        require(translations.size <= 32)
        translations.forEach { (tag, value) ->
            require(tag is String && tag.matches(Regex("[a-zA-Z0-9-]{2,35}")))
            text(value, limit)
        }
        val english = text(translations["en"], limit)
        return translations.entries.firstOrNull { (it.key as String).equals(locale.toLanguageTag(), true) }?.value as? String
            ?: translations.entries.firstOrNull { (it.key as String).equals(locale.language, true) }?.value as? String
            ?: english
    }
}
