package org.vergissmeinnicht.tv

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

internal const val AMBIENT_RESERVE = 32L * 1024 * 1024

internal class AmbientProblem(message: String) : IOException(message)

internal data class AmbientFile(val bytes: Long, val sha256: String)

internal data class InstalledAmbient(
    val id: String, val version: Long, val title: String, val description: String, val personal: Boolean,
    val width: Int, val height: Int, val codec: String, val hasAudio: Boolean, val durationMs: Long,
    val artist: String, val licence: String, val licenceUrl: String, val sourceUrl: String, val loop: String,
    val video: AmbientFile, val audio: AmbientFile?,
) {
    val bytes get() = video.bytes + (audio?.bytes ?: 0)
}
internal data class AmbientInstall(val directory: File, val info: InstalledAmbient) {
    val video get() = File(directory, "video.mp4")
    val audio get() = info.audio?.let { File(directory, "audio.m4a") }
    val poster get() = File(directory, "poster.jpg")
    val complete get() = video.isFile && video.length() == info.video.bytes &&
        (info.audio == null || audio?.let { it.isFile && it.length() == info.audio.bytes } == true)
}

internal class AmbientStorage(internal val root: File) {
    private val verified = ConcurrentHashMap<File, Pair<Long, AmbientFile>>()
    private val generation = Regex("scene-[0-9a-f-]{36}")

    init {
        check(root.isDirectory || root.mkdirs())
        root.listFiles().orEmpty().filter { it.name.startsWith(".pending-") || it.name.startsWith(".removed-") }
            .forEach { it.deleteRecursively() }
        records().groupBy { it.info.id }.values.forEach { installs ->
            installs.drop(1).forEach { it.directory.deleteRecursively() }
        }
        // Preview clips are deliberately ephemeral.
        File(root, "preview.mp4").delete()
    }

    private fun records() = root.listFiles().orEmpty().mapNotNull { directory ->
        if (directory.isDirectory && generation.matches(directory.name)) {
            runCatching { AmbientInstall(directory, readRecord(File(directory, "scene.dat"))) }.getOrNull()
        } else null
    }.sortedWith(compareByDescending<AmbientInstall> { it.info.version }
        .thenByDescending { File(it.directory, "scene.dat").lastModified() }
        .thenByDescending { it.directory.name })

    fun installed(): List<AmbientInstall> = records().distinctBy { it.info.id }
    fun storageBytes(): Long = root.walkTopDown().filter { it.isFile && !it.relativeTo(root).path.startsWith(".pending-") }.sumOf { it.length() }
    fun staging(): File = File(root, ".pending-${UUID.randomUUID()}").apply { check(mkdir()) }

    fun install(stage: File, info: InstalledAmbient): AmbientInstall {
        require(stage.parentFile == root && stage.name.startsWith(".pending-"))
        val previous = records().filter { it.info.id == info.id }
        if (previous.any { it.info.version > info.version }) throw AmbientProblem("A newer scene is already installed.")
        check(AmbientInstall(stage, info).complete)
        writeRecord(File(stage, "scene.dat"), info)
        val destination = File(root, "scene-${UUID.randomUUID()}")
        atomicMove(stage, destination)
        val result = AmbientInstall(destination, info)
        verified[result.video] = result.video.lastModified() to info.video
        val audio = result.audio
        if (audio != null && info.audio != null) verified[audio] = audio.lastModified() to info.audio
        previous.forEach(::retire)
        return result
    }

    fun remove(id: String) {
        records().filter { it.info.id == id }.forEach(::retire)
    }

    private fun retire(install: AmbientInstall) {
        verified.remove(install.video)
        install.audio?.let(verified::remove)
        val removed = File(root, ".removed-${UUID.randomUUID()}")
        atomicMove(install.directory, removed)
        removed.deleteRecursively()
    }

    fun playable(install: AmbientInstall): Boolean {
        if (!install.complete) return false
        return runCatching {
            verify(install.video, install.info.video) &&
                (install.info.audio == null || verify(requireNotNull(install.audio), install.info.audio))
        }.getOrDefault(false)
    }

    private fun verify(file: File, expected: AmbientFile): Boolean {
        val stamp = file.lastModified() to expected
        if (verified[file] == stamp) return true
        val matches = file.inputStream().use { digestAmbient(it) } == expected.sha256
        if (matches) verified[file] = stamp
        return matches
    }
}

internal fun atomicMove(source: File, destination: File) {
    Files.move(source.toPath(), destination.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
}

internal fun requireAmbientSpace(available: Long, bytes: Long) {
    if (available < AMBIENT_RESERVE || bytes > available - AMBIENT_RESERVE) {
        throw AmbientProblem("There is not enough free storage for this scene.")
    }
}

internal fun stageAmbientFile(
    input: InputStream, target: File, size: Long?, hash: String?, limit: Long, available: () -> Long,
    cancelled: () -> Boolean, progress: (Long) -> Unit,
): AmbientFile {
    val digest = MessageDigest.getInstance("SHA-256")
    var written = 0L
    var nextCheck = 0L
    val timeoutSeconds = if (limit <= MAX_CATALOGUE_BYTES) 30L else if (limit <= MAX_PREVIEW_BYTES) 300L else 1800L
    val deadline = System.nanoTime() + timeoutSeconds * 1_000_000_000
    requireAmbientSpace(available(), size ?: 0L)
    val result = try {
        FileOutputStream(target).use { output ->
            val buffer = ByteArray(128 * 1024)
            while (true) {
                if (cancelled()) throw AmbientProblem("Transfer cancelled.")
                if (System.nanoTime() >= deadline) throw AmbientProblem("The transfer took too long.")
                val count = input.read(buffer)
                if (count < 0) break
                written += count
                if (written > limit || size != null && written > size) throw AmbientProblem("The file is larger than expected.")
                if (written >= nextCheck) {
                    requireAmbientSpace(available(), count.toLong())
                    nextCheck = written + 4L * 1024 * 1024
                }
                output.write(buffer, 0, count)
                digest.update(buffer, 0, count)
                progress(written)
            }
            if (cancelled()) throw AmbientProblem("Transfer cancelled.")
            if (written == 0L || size != null && written != size) throw AmbientProblem("The transfer was incomplete.")
            val actual = hexDigest(digest.digest())
            if (hash != null && actual != hash) throw AmbientProblem("The file failed its SHA-256 integrity check.")
            output.fd.sync()
            AmbientFile(written, actual)
        }
    } catch (error: Exception) {
        target.delete()
        throw error
    }
    return result
}

private fun digestAmbient(input: InputStream): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(128 * 1024)
    while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
    }
    return hexDigest(digest.digest())
}

private fun hexDigest(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }

private fun writeRecord(file: File, info: InstalledAmbient) {
    FileOutputStream(file).use { stream ->
        val output = DataOutputStream(stream)
        with(output) {
            writeInt(1)
            writeUTF(info.id); writeLong(info.version); writeUTF(info.title); writeUTF(info.description)
            writeBoolean(info.personal); writeInt(info.width); writeInt(info.height); writeUTF(info.codec)
            writeBoolean(info.hasAudio); writeLong(info.durationMs)
            writeUTF(info.artist); writeUTF(info.licence); writeUTF(info.licenceUrl); writeUTF(info.sourceUrl); writeUTF(info.loop)
            writeFile(info.video)
            writeBoolean(info.audio != null)
            info.audio?.let { writeFile(it) }
        }
        output.flush()
        stream.fd.sync()
    }
}

private fun readRecord(file: File): InstalledAmbient = DataInputStream(file.inputStream().buffered()).use { input ->
    with(input) {
        require(readInt() == 1)
        val id = readUTF().also { require(ambientId.matches(it)) }
        InstalledAmbient(
            id, readLong(), readUTF(), readUTF(), readBoolean(), readInt(), readInt(), readUTF(),
            readBoolean(), readLong(), readUTF(), readUTF(), readUTF(), readUTF(), readUTF(),
            readFile(), if (readBoolean()) readFile() else null,
        ).also { require(read() == -1) }
    }
}

private fun DataOutputStream.writeFile(file: AmbientFile) {
    writeLong(file.bytes)
    writeUTF(file.sha256)
}

private fun DataInputStream.readFile() = AmbientFile(
    readLong().also { require(it in 1..MAX_MEDIA_BYTES) },
    readUTF().also { require(ambientDigest.matches(it)) },
)
