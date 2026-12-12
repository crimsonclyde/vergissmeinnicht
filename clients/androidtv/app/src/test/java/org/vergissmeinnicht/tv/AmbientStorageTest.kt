package org.vergissmeinnicht.tv

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File

class AmbientStorageTest {
    @get:Rule val folder = TemporaryFolder()
    private val bytes = "abc".toByteArray()
    private val hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"

    private fun copy(
        target: File, size: Long? = 3, checksum: String? = hash, free: Long = AMBIENT_RESERVE + 100,
        stop: () -> Boolean = { false }, progress: (Long) -> Unit = {},
    ) = stageAmbientFile(ByteArrayInputStream(bytes), target, size, checksum, 10, { free }, stop, progress)

    private fun commit(store: AmbientStorage, version: Long = 1): AmbientInstall {
        val stage = store.staging()
        val asset = copy(File(stage, "video.mp4"))
        val audio = copy(File(stage, "audio.m4a"))
        return store.install(stage, InstalledAmbient(
            "catalogue-test", version, "Test", "Description", false, 1280, 720, "h264", true, 6000,
            "Artist", "CC0-1.0", "https://media.example.invalid/licence", "https://media.example.invalid/source",
            "seamless", asset, audio,
        ))
    }

    @Test fun installsOnlyTheCompleteSceneAndRestoresItOffline() {
        val store = AmbientStorage(folder.newFolder())
        val installed = commit(store)
        assertTrue(installed.complete)
        val restarted = AmbientStorage(store.root)
        val restored = restarted.installed().single()
        assertEquals(installed.info, restored.info)
        assertTrue(restarted.playable(restored))
        assertEquals("abc", restored.video.readText())
        assertEquals("abc", restored.audio?.readText())
        assertTrue(restarted.storageBytes() >= 6)
        restarted.remove(restored.info.id)
        assertTrue(AmbientStorage(store.root).installed().isEmpty())
    }

    @Test fun rejectsChecksumsInsufficientSpaceAndPartialTransfersWithoutPublishingFiles() {
        val target = File(folder.root, "partial")
        assertThrows(AmbientProblem::class.java) { copy(target, checksum = "0".repeat(64)) }
        assertFalse(target.exists())
        assertThrows(AmbientProblem::class.java) { copy(target, free = AMBIENT_RESERVE + 2) }
        assertFalse(target.exists())
        assertThrows(AmbientProblem::class.java) { copy(target, size = 5) }
        assertFalse(target.exists())
        val seen = mutableListOf<Long>()
        assertThrows(AmbientProblem::class.java) { copy(target, stop = { seen.isNotEmpty() }, progress = seen::add) }
        assertEquals(listOf(3L), seen)
        assertFalse(target.exists())
        assertEquals(AmbientFile(3, hash), copy(target, progress = { assertEquals(3L, it) }))
    }

    @Test fun discardsAnInterruptedUpdateAndKeepsTheLastInstalledVersion() {
        val store = AmbientStorage(folder.newFolder())
        val old = commit(store)
        val interrupted = store.staging()
        copy(File(interrupted, "video.mp4"))
        val restarted = AmbientStorage(store.root)
        assertFalse(interrupted.exists())
        assertEquals(old, restarted.installed().single())
        val update = commit(restarted, 2)
        assertFalse(old.directory.exists())
        assertEquals(update, restarted.installed().single())
    }

    @Test fun refusesMissingAndSameSizeCorruptAssetsOnRestart() {
        val store = AmbientStorage(folder.newFolder())
        val installed = commit(store)
        installed.video.writeText("bad")
        assertFalse(AmbientStorage(store.root).playable(installed))
        installed.audio!!.delete()
        assertFalse(installed.complete)
        assertFalse(store.playable(installed))
    }

    @Test fun rejectsNonMp4AndTruncatedContainerHeaders() {
        val disguised = File(folder.root, "video.mp4").apply { writeText("<html>wrong format</html>") }
        val tooShort = File(folder.root, "short.mp4").apply { writeBytes(byteArrayOf(0, 0, 0, 20, 102, 116, 121, 112)) }
        assertThrows(AmbientProblem::class.java) { requireAmbientMp4(disguised) }
        assertThrows(AmbientProblem::class.java) { requireAmbientMp4(tooShort) }
    }
}
