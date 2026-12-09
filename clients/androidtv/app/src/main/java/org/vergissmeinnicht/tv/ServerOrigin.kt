package org.vergissmeinnicht.tv

import java.net.URI

/** Only an HTTPS origin: no credentials, paths, query strings or fragments. */
fun serverOrigin(value: String): String? = try {
    val uri = URI(value.trim())
    if (uri.scheme != "https" || uri.host.isNullOrEmpty() || uri.rawUserInfo != null ||
        uri.rawQuery != null || uri.rawFragment != null || (uri.rawPath != "" && uri.rawPath != "/") ||
        uri.port < -1 || uri.port == 0 || uri.port > 65535) null
    else URI("https", null, uri.host.lowercase(), uri.port, null, null, null).toASCIIString()
} catch (_: Exception) { null }

fun sameOrigin(url: String, origin: String): Boolean = try {
    val uri = URI(url)
    val base = URI(origin)
    uri.scheme == "https" && uri.host.equals(base.host, ignoreCase = true) &&
        (if (uri.port == -1) 443 else uri.port) == (if (base.port == -1) 443 else base.port) && uri.rawUserInfo == null
} catch (_: Exception) { false }
