package com.rescuenet.tv

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Consulta `/tv/` con tiempos de espera cortos: la TV no debe quedarse colgada esperando. */
fun probeTv(url: String, timeoutMillis: Int = 3_000): ProbeResult {
    val connection = try {
        URL(url).openConnection() as HttpURLConnection
    } catch (_: IOException) {
        return ProbeResult.UNREACHABLE
    }
    return try {
        connection.connectTimeout = timeoutMillis
        connection.readTimeout = timeoutMillis
        connection.requestMethod = "GET"
        when (connection.responseCode) {
            in 200..299 -> ProbeResult.OK
            404 -> ProbeResult.NOT_BUILT
            else -> ProbeResult.UNREACHABLE
        }
    } catch (_: IOException) {
        ProbeResult.UNREACHABLE
    } finally {
        connection.disconnect()
    }
}
