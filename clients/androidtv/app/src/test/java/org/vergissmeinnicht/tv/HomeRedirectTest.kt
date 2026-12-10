package org.vergissmeinnicht.tv

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeRedirectTest {
    @Test fun onlyAmazonHomeActivitiesCanTriggerRedirect() {
        val amazon = "com.amazon.tv.launcher"
        val home = "com.amazon.tv.launcher.ui.HomeActivity_vNext"
        assertTrue(isAmazonHome(amazon, home))
        assertTrue(isAmazonHome(amazon, "com.amazon.tv.launcher.ui.HomeActivity"))
        assertFalse(isAmazonHome("com.example.other", home))
        assertFalse(isAmazonHome(amazon, "com.amazon.tv.launcher.ui.SettingsActivity"))
        assertFalse(isAmazonHome(amazon, "com.amazon.tv.launcher.ui.HomeActivity_vNextPreview"))
        assertFalse(isAmazonHome(amazon, null))
        assertFalse(isAmazonHome(null, home))
    }
}
