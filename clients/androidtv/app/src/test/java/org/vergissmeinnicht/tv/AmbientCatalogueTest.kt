package org.vergissmeinnicht.tv

import org.junit.Assert.*
import org.junit.Test
import java.net.InetAddress
import java.util.Locale

class AmbientCatalogueTest {
    private val blob = mapOf(
        "url" to "https://media.example.invalid/fixture.mp4",
        "bytes" to 10_000L,
        "sha256" to "a".repeat(64),
    )
    private val clip = blob + mapOf(
        "codec" to "h264", "width" to 1280L, "height" to 720L, "durationMs" to 10_000L,
        "fps" to 24L, "hasAudio" to true,
    )
    private val entry = mapOf(
        "id" to "winter-coast", "version" to 1L, "title" to mapOf("en" to "Coast", "de" to "Küste"),
        "description" to mapOf("en" to "A test scene"), "seasons" to listOf("winter"), "category" to "nature",
        "loop" to "seamless", "preview" to clip, "thumbnail" to blob, "variants" to listOf(clip),
        "audio" to blob, "attribution" to mapOf(
            "artist" to "Fixture artist", "sourceUrl" to "https://media.example.invalid/source",
            "licence" to "CC-BY-4.0", "licenceUrl" to "https://media.example.invalid/licence",
        ),
    )
    private fun catalogue(vararg scenes: Map<String, Any>) =
        validateAmbientCatalogue(mapOf("schemaVersion" to 1L, "scenes" to scenes.toList()), Locale.GERMANY)

    @Test fun validatesAndLocalizesScenesWithAnEnglishFallback() {
        val scene = catalogue(entry).single()
        assertEquals("catalogue-winter-coast", scene.id)
        assertEquals("Küste", scene.title)
        assertEquals("A test scene", scene.description)
        assertEquals(10_000L, scene.audio?.bytes)
        assertEquals("h264", scene.variants.single().codec)
        assertTrue(catalogue().isEmpty())
    }

    @Test fun prefersUhdOnAnEligibleDisplayAndFallsBackToSupportedSmallerVideo() {
        val hd = catalogue(entry).single().variants.single().copy(width = 1920, height = 1080)
        val uhd = hd.copy(width = 3840, height = 2160, codec = "hevc")
        val variants = listOf(hd, uhd)
        assertEquals(1, preferredAmbientVariant(variants, 3840, 2160) { true })
        assertEquals(0, preferredAmbientVariant(variants, 3840, 2160) { it.codec != "hevc" })
        assertEquals(0, preferredAmbientVariant(variants, 1920, 1080) { true })
        assertEquals(0, preferredAmbientVariant(variants, 1280, 720) { true })
        assertNull(preferredAmbientVariant(variants, 3840, 2160) { false })
    }

    @Test fun rejectsUnsupportedSchemaAndDuplicateIds() {
        assertThrows(IllegalArgumentException::class.java) {
            validateAmbientCatalogue(mapOf("schemaVersion" to 2L, "scenes" to emptyList<Any>()), Locale.ENGLISH)
        }
        assertThrows(IllegalArgumentException::class.java) { catalogue(entry, entry) }
    }

    @Test fun rejectsUnsafeMetadataAssetsAndUnsupportedVariantFormats() {
        val badEntries = listOf(
            entry + ("id" to "../escape"),
            entry + ("thumbnail" to (blob + ("sha256" to "bad"))),
            entry + ("thumbnail" to (blob + ("bytes" to MAX_POSTER_BYTES + 1))),
            entry + ("variants" to listOf(clip, clip)),
            entry + ("variants" to listOf(clip + ("codec" to "av1"))),
            entry + ("variants" to listOf(clip + ("url" to "http://media.example.invalid/movie.mp4"))),
            entry + ("preview" to (clip + ("durationMs" to 31_000L))),
            entry + ("attribution" to mapOf("licence" to "CC-BY-ND-4.0")),
        )
        badEntries.forEach { bad ->
            assertThrows(IllegalArgumentException::class.java) { catalogue(bad) }
        }
    }

    @Test fun publicHttpsRefusesCredentialsLocalAddressesAlternatePortsAndFragments() {
        listOf(
            "http://media.example.invalid/file", "file:///video.mp4", "https://127.0.0.1/file",
            "https://files.local/video", "https://media.example.invalid:444/file", "https://[::1]/file",
            "https://someone@media.example.invalid/file", "https://media.example.invalid/file#player",
        ).forEach { url -> assertThrows(IllegalArgumentException::class.java) { ambientHttps(url) } }
        assertEquals("/a.mp4", ambientHttps("https://media.example.invalid/a.mp4?token=short").path)
        listOf("127.0.0.1", "10.1.2.3", "100.72.7.7", "169.254.1.1", "192.168.1.4", "::1", "fd00::1", "2001:db8::1", "2002::1")
            .forEach { assertFalse(it, publicAmbientAddress(InetAddress.getByName(it))) }
        assertTrue(publicAmbientAddress(InetAddress.getByName("8.8.8.8")))
    }
}
