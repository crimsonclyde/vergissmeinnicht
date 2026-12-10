package org.vergissmeinnicht.tv

import org.junit.Assert.*
import org.junit.Test

class ServerOriginTest {
    @Test fun acceptsHttpsOriginOnly() {
        assertEquals("https://vmn.example", serverOrigin(" https://VMN.example/ "))
        assertEquals("https://vmn.example:8443", serverOrigin("https://vmn.example:8443"))
        for (invalid in listOf("http://vmn.example", "javascript:alert(1)", "file:///tmp/login", "https://user:secret@vmn.example", "https://vmn.example/path", "https://vmn.example?token=secret", "https://vmn.example#fragment", "https://vmn.example:0", "https://vmn.example:65536", "https://", "https://vmn.example\\@evil.example")) assertNull(invalid, serverOrigin(invalid))
    }
    @Test fun deniesOriginConfusionAndExternalIntents() {
        val origin = "https://vmn.example"
        assertTrue(sameOrigin("https://VMN.example:443/tv.html", origin))
        for (invalid in listOf("https://vmn.example.evil.example", "https://evil.example/?vmn.example", "http://vmn.example", "https://vmn.example:8443", "https://evil.example@vmn.example", "intent://vmn.example", "file:///android_asset/tv.html")) assertFalse(invalid, sameOrigin(invalid, origin))
    }
}
