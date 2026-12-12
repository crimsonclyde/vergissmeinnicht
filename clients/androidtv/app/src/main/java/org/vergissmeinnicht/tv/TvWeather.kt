package org.vergissmeinnicht.tv

import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

private const val MAX_WEATHER_BYTES = 16_384
private val coordinate = Regex("-?[0-9]{1,3}(\\.[0-9]{1,2})?")

/** Fixed, anonymous weather lookup. The private WebView origin and its cookies stay on the TV. */
internal fun publicTvWeather(uri: Uri): WebResourceResponse {
    val latitude = weatherCoordinate(uri, "latitude", 90.0)
    val longitude = weatherCoordinate(uri, "longitude", 180.0)
    if (latitude == null || longitude == null || uri.queryParameterNames != setOf("latitude", "longitude")) {
        return weatherResponse(400, "Bad Request")
    }
    val url = URL(
        "https://api.open-meteo.com/v1/forecast?latitude=$latitude&longitude=$longitude" +
            "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_min,temperature_2m_max" +
            "&timezone=auto&forecast_days=5",
    )
    val connection = url.openConnection() as HttpsURLConnection
    return try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 3500
        connection.readTimeout = 3500
        connection.setRequestProperty("Accept", "application/json")
        if (connection.responseCode != 200) return weatherResponse(502, "Bad Gateway")
        connection.inputStream.use { input ->
            val bytes = ByteArrayOutputStream()
            val buffer = ByteArray(1024)
            while (true) {
                val count = input.read(buffer)
                if (count == -1) break
                if (bytes.size() + count > MAX_WEATHER_BYTES) return weatherResponse(502, "Bad Gateway")
                bytes.write(buffer, 0, count)
            }
            weatherResponse(200, "OK", bytes.toByteArray())
        }
    } catch (_: Exception) { weatherResponse(502, "Bad Gateway") }
    finally { connection.disconnect() }
}

private fun weatherCoordinate(uri: Uri, name: String, limit: Double): String? {
    val value = uri.getQueryParameters(name).singleOrNull() ?: return null
    return value.takeIf { coordinate.matches(it) && (it.toDoubleOrNull() ?: Double.NaN) in -limit..limit }
}

private fun weatherResponse(code: Int, status: String, bytes: ByteArray = ByteArray(0)) =
    WebResourceResponse("application/json", "UTF-8", code, status, mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(bytes))
