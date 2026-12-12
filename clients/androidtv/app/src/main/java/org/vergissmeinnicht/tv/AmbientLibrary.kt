package org.vergissmeinnicht.tv

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors

internal data class AmbientTransfer(
    val id: String, val action: String, val bytes: Long = 0, val total: Long? = null,
    val running: Boolean = true, val message: String = "",
)

internal class AmbientLibrary(private val context: Context) {
    private val worker = Executors.newSingleThreadExecutor()
    private val catalogueWorker = Executors.newSingleThreadExecutor()
    private val localPlayback = Executors.newSingleThreadExecutor()
    private val store = AmbientStorage(File(context.noBackupFilesDir, "ambient"))
    private val decoder = AmbientDecoder()
    private val cache = File(store.root, "catalogue.json")
    private val posters = File(store.root, "posters").apply { mkdirs() }
    private val preview = File(store.root, "preview.mp4")
    private val endpoint = BuildConfig.AMBIENT_CATALOGUE_URL.takeIf(String::isNotBlank)?.let(::ambientHttps)
    private val broken = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    @Volatile private var catalogue = loadCatalogue()
    @Volatile private var catalogueStatus = if (endpoint == null) "unconfigured" else "cached"
    @Volatile private var transfer: AmbientTransfer? = null
    @Volatile private var cancelled = false
    @Volatile private var readyPreview: Pair<String, Long>? = null

    private fun previewId(): String? = readyPreview?.let { (id, version) ->
        id.takeIf { catalogue.any { it.id == id && it.version == version } }
    }

    private fun loadCatalogue(): List<AmbientScene> = runCatching {
        if (cache.length() !in 1..MAX_CATALOGUE_BYTES) emptyList()
        else parseAmbientCatalogue(cache.readText(), Locale.getDefault())
    }.getOrDefault(emptyList())

    @Synchronized
    fun refresh() {
        val url = endpoint ?: return
        if (catalogueStatus == "loading") return
        catalogueStatus = "loading"
        catalogueWorker.execute {
            val temporary = File(store.root, ".pending-catalogue")
            try {
                fetch(url, temporary, null, MAX_CATALOGUE_BYTES, { false }) {}
                val verified = parseAmbientCatalogue(temporary.readText(), Locale.getDefault())
                atomicMove(temporary, cache)
                catalogue = verified
                catalogueStatus = "ready"
                val expected = verified.mapTo(mutableSetOf()) { posterName(it) }
                posters.listFiles().orEmpty().filter { it.name !in expected }.forEach { it.delete() }
            } catch (_: Exception) {
                catalogueStatus = "offline"
            } finally { temporary.delete() }
        }
    }

    private fun posterName(scene: AmbientScene) = "${scene.thumbnail.sha256}.jpg"

    fun poster(id: String, installed: Boolean): File? {
        if (installed) return store.installed().find { it.info.id == id }?.poster?.takeIf(File::isFile)
        val scene = catalogue.find { it.id == id } ?: return null
        val target = File(posters, posterName(scene))
        if (target.isFile) return target
        if (catalogueStatus != "ready") return null
        return runCatching {
            val stage = store.staging()
            try {
                val original = File(stage, "poster")
                fetch(scene.thumbnail.url, original, scene.thumbnail, MAX_POSTER_BYTES, { false }) {}
                val clean = File(stage, "poster.jpg")
                sanitizeAmbientPoster(original, clean)
                if (catalogue.any { it.thumbnail.sha256 == scene.thumbnail.sha256 }) atomicMove(clean, target)
                target.takeIf(File::isFile)
            } finally { stage.deleteRecursively() }
        }.getOrNull()
    }

    private fun bestVariant(scene: AmbientScene, displayWidth: Int, displayHeight: Int): Int? =
        preferredAmbientVariant(scene.variants, displayWidth, displayHeight, ::isSupported)

    private fun isSupported(video: AmbientVideo) = decoder.supports(video.codec, video.width, video.height, video.fps)

    fun download(id: String, variantIndex: Int?, displayWidth: Int, displayHeight: Int) {
        val scene = catalogue.find { it.id == id } ?: return
        if (catalogueStatus != "ready") { notice(id, "Download", "Refresh Discover when the internet is available."); return }
        start(id, "Download") {
            val index = variantIndex ?: bestVariant(scene, displayWidth, displayHeight)
            val variant = index?.let(scene.variants::getOrNull)?.takeIf(::isSupported)
                ?: throw AmbientProblem("No compatible video variant was found.")
            val total = variant.asset.bytes + (scene.audio?.bytes ?: 0L)
            requireAmbientSpace(store.root.usableSpace, total)
            staged { stage ->
                val video = File(stage, "video.mp4")
                val videoFile = fetch(variant.asset.url, video, variant.asset, MAX_MEDIA_BYTES, ::isCancelled) { report(it, total) }
                val format = inspectVariant(video, variant)
                val audioFile = scene.audio?.let { asset ->
                    val audio = File(stage, "audio.m4a")
                    fetch(asset.url, audio, asset, MAX_MEDIA_BYTES, ::isCancelled) { report(it + videoFile.bytes, total) }
                        .also { decoder.inspectAudio(audio) }
                }
                val poster = File(stage, "poster.jpg")
                val cachedPoster = File(posters, posterName(scene))
                if (cachedPoster.isFile) runCatching { cachedPoster.copyTo(poster) }
                if (!poster.isFile) ambientPoster(video, poster)
                commit(stage, InstalledAmbient(
                    id, scene.version, scene.title, scene.description, false, format.width, format.height,
                    format.codec, format.hasAudio, format.durationMs, scene.artist, scene.licence,
                    scene.licenceUrl.toString(), scene.source.toString(), scene.loop, videoFile, audioFile,
                ))
            }
        }
    }

    fun downloadPreview(id: String) {
        val scene = catalogue.find { it.id == id } ?: return
        if (catalogueStatus != "ready") { notice(id, "Preview", "Refresh Discover when the internet is available."); return }
        start(id, "Preview") {
            staged { stage ->
                val file = File(stage, "video.mp4")
                fetch(scene.preview.asset.url, file, scene.preview.asset, MAX_PREVIEW_BYTES, ::isCancelled) {
                    report(it, scene.preview.asset.bytes)
                }
                inspectVariant(file, scene.preview)
                synchronized(this) {
                    checkCancelled()
                    atomicMove(file, preview)
                    readyPreview = id to scene.version
                }
            }
        }
    }

    fun importUrl(value: String) {
        val url = runCatching { ambientHttps(value) }.getOrElse {
            notice("import", "Import", "Enter a direct HTTPS video address without credentials.")
            return
        }
        importVideo(title = { url.path.substringAfterLast('/').takeIf { it.endsWith(".mp4", true) }?.dropLast(4) }) { target ->
            fetch(url, target, null, MAX_MEDIA_BYTES, ::isCancelled, onSize = { report(0, it) }) { report(it, transfer?.total) }
        }
    }

    fun importDocument(uri: Uri) {
        if (uri.scheme != "content") { notice("import", "Import", "The file provider did not return a readable video."); return }
        importVideo(title = {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0)?.substringBeforeLast('.') else null
            }
        }) { target ->
            val resolver = context.contentResolver
            val mime = resolver.getType(uri)
            if (mime != null && !mime.startsWith("video/") && mime != "application/octet-stream") {
                throw AmbientProblem("Choose a supported MP4 video.")
            }
            val descriptor = resolver.openAssetFileDescriptor(uri, "r") ?: throw AmbientProblem("The file could not be opened.")
            descriptor.use {
                val size = it.length.takeIf { length -> length >= 0 }
                if (size != null && size !in 1..MAX_MEDIA_BYTES) throw AmbientProblem("The file is larger than allowed or empty.")
                it.createInputStream().use { input ->
                    stageAmbientFile(input, target, size, null, MAX_MEDIA_BYTES, { store.root.usableSpace }, ::isCancelled) {
                        report(it, size)
                    }
                }
            }
        }
    }

    private fun importVideo(title: () -> String?, copy: (File) -> AmbientFile) {
        start("import", "Import") {
            val name = runCatching { title() }.getOrNull()?.filterNot(Char::isISOControl)?.trim()?.take(100)
                ?.takeIf(String::isNotBlank) ?: "Personal video"
            staged { stage ->
                val file = File(stage, "video.mp4")
                val asset = copy(file)
                checkCancelled()
                val info = decoder.inspectVideo(file)
                ambientPoster(file, File(stage, "poster.jpg"))
                commit(stage, InstalledAmbient(
                    "personal-${UUID.randomUUID()}", 1, name, "Imported on this TV", true,
                    info.width, info.height, info.codec, info.hasAudio, info.durationMs,
                    "", "", "", "", "repeat", asset, null,
                ))
            }
        }
    }

    fun remove(id: String) {
        start(id, "Remove") { store.remove(id); broken.remove(id) }
    }

    fun playback(id: String, isPreview: Boolean, callback: (File?, File?) -> Unit) {
        localPlayback.execute {
            if (isPreview) {
                callback(preview.takeIf { previewId() == id && it.isFile }, null)
            } else {
                val install = store.installed().find { it.info.id == id }
                if (install != null && store.playable(install)) {
                    broken.remove(id)
                    callback(install.video, install.audio)
                } else {
                    if (install != null) broken.add(id)
                    callback(null, null)
                }
            }
        }
    }

    fun playbackFailed(id: String) { broken.add(id) }

    fun state(displayWidth: Int, displayHeight: Int, includeCatalogue: Boolean): JSONObject = JSONObject().apply {
        put("catalogueStatus", catalogueStatus)
        put("previewId", previewId())
        put("storageBytes", store.storageBytes())
        put("installed", JSONArray(store.installed().map { install ->
            val info = install.info
            JSONObject().put("id", info.id).put("version", info.version).put("title", info.title)
                .put("description", info.description).put("width", info.width).put("height", info.height)
                .put("codec", info.codec).put("durationMs", info.durationMs).put("hasAudio", info.hasAudio)
                .put("hasSeparateAudio", info.audio != null).put("bytes", info.bytes).put("personal", info.personal)
                .put("artist", info.artist).put("licence", info.licence).put("sourceUrl", info.sourceUrl)
                .put("licenceUrl", info.licenceUrl).put("loop", info.loop)
                .put("available", install.complete && info.id !in broken).put("thumbnail", install.poster.isFile)
        }))
        if (includeCatalogue) put("catalogue", JSONArray(catalogue.map { scene ->
            JSONObject().put("id", scene.id).put("version", scene.version).put("title", scene.title)
                .put("description", scene.description).put("category", scene.category).put("seasons", JSONArray(scene.seasons))
                .put("artist", scene.artist).put("licence", scene.licence).put("licenceUrl", scene.licenceUrl.toString())
                .put("sourceUrl", scene.source.toString()).put("loop", scene.loop)
                .put("autoVariant", bestVariant(scene, displayWidth, displayHeight))
                .put("audioBytes", scene.audio?.bytes ?: 0L).put("previewBytes", scene.preview.asset.bytes)
                .put("variants", JSONArray(scene.variants.map { video ->
                    JSONObject().put("codec", video.codec).put("width", video.width).put("height", video.height)
                        .put("bytes", video.asset.bytes).put("durationMs", video.durationMs).put("hasAudio", video.hasAudio)
                        .put("supported", isSupported(video))
                }))
        }))
        transfer?.let { job ->
            put("transfer", JSONObject().put("id", job.id).put("action", job.action).put("bytes", job.bytes)
                .put("total", job.total).put("running", job.running).put("message", job.message))
        }
    }

    @Synchronized
    fun notice(id: String, action: String, message: String) {
        if (transfer?.running != true) transfer = AmbientTransfer(id, action, running = false, message = message)
    }

    @Synchronized
    fun cancel() { cancelled = true }

    @Synchronized
    private fun start(id: String, action: String, work: () -> Unit) {
        if (transfer?.running == true) return
        cancelled = false
        transfer = AmbientTransfer(id, action)
        worker.execute {
            val message = try {
                work()
                when (action) {
                    "Import" -> "Video added to My Scenes."
                    "Preview" -> "Preview ready."
                    "Remove" -> "Scene removed."
                    else -> "Scene installed."
                }
            } catch (problem: AmbientProblem) {
                problem.message.orEmpty()
            } catch (_: Exception) {
                if (cancelled) "Transfer cancelled." else "This action could not finish. Check the connection or file and try again."
            }
            transfer = transfer?.copy(running = false, message = message)
        }
    }

    private fun report(bytes: Long, total: Long?) { transfer = transfer?.copy(bytes = bytes, total = total) }
    private fun isCancelled() = cancelled
    private fun checkCancelled() { if (cancelled) throw AmbientProblem("Transfer cancelled.") }

    private fun commit(stage: File, info: InstalledAmbient) = synchronized(this) {
        checkCancelled()
        store.install(stage, info)
        broken.remove(info.id)
    }

    private fun staged(work: (File) -> Unit) {
        val stage = store.staging()
        try { work(stage) } finally { stage.deleteRecursively() }
    }

    private fun inspectVariant(file: File, variant: AmbientVideo): AmbientVideoInfo {
        val info = decoder.inspectVideo(file)
        if (info.codec != variant.codec || info.width != variant.width || info.height != variant.height ||
            info.hasAudio != variant.hasAudio || kotlin.math.abs(info.durationMs - variant.durationMs) > 1000) {
            throw AmbientProblem("The downloaded media does not match the catalogue.")
        }
        return info
    }

    private fun fetch(
        url: java.net.URI, target: File, asset: AmbientAsset?, limit: Long, stop: () -> Boolean,
        onSize: (Long?) -> Unit = {}, progress: (Long) -> Unit,
    ): AmbientFile {
        if (stop()) throw AmbientProblem("Transfer cancelled.")
        return readAmbientHttps(url, asset?.bytes ?: limit) { connection, size ->
            if (asset != null && size != null && size != asset.bytes) throw AmbientProblem("The file size does not match the catalogue.")
            val expected = asset?.bytes ?: size
            onSize(expected)
            connection.inputStream.use {
                stageAmbientFile(it, target, expected, asset?.sha256, limit, { store.root.usableSpace }, stop, progress)
            }
        }
    }

    companion object {
        @Volatile private var instance: AmbientLibrary? = null
        @Synchronized fun get(context: Context): AmbientLibrary =
            instance ?: AmbientLibrary(context.applicationContext).also { instance = it }
    }
}
