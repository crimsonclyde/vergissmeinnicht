package org.vergissmeinnicht.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TvMediaTest {
    @Test fun supportsSeekingAndSuffixRanges() {
        assertEquals(0L..99L, videoRange("bytes=0-", 100))
        assertEquals(15L..29L, videoRange("bytes=15-29", 100))
        assertEquals(75L..99L, videoRange("bytes=-25", 100))
        assertEquals(80L..99L, videoRange("bytes=80-1000", 100))
    }

    @Test fun rejectsMalformedAndUnsatisfiableRanges() {
        for (invalid in listOf("bytes=", "bytes=100-", "bytes=50-25", "bytes=0-10,20-30", "bytes=-0", "bytes=999999999999999999999-")) {
            assertNull(invalid, videoRange(invalid, 100))
        }
        assertNull(videoRange("bytes=0-", 0))
    }
}
