package com.rescuenet.core.model

/**
 * Dirección del servidor escrita en la pantalla de conexión del teléfono y de la TV
 * (ADR-011, decisión H4-A; en la TV, revisión de H6-H del 2026-12-10).
 *
 * [isLocalNetwork] decide si se puede conectar directamente: solo las IP privadas
 * (10/8, 172.16/12, 192.168/16) y localhost. Cualquier otra dirección, incluido un
 * nombre de host, necesita una confirmación explícita, porque el tráfico (y la
 * contraseña) viaja sin cifrar.
 */
data class ServerAddress(val host: String, val port: Int) {

    /** URL base para la API y Socket.IO, p. ej. "http://192.168.1.83:3000". */
    val url: String get() = "http://$host:$port"

    val isLocalNetwork: Boolean get() = host.equals("localhost", ignoreCase = true) || isPrivateIpv4(host)

    sealed interface Parsed {
        data class Valid(val address: ServerAddress) : Parsed
        data class Invalid(val message: String) : Parsed
    }

    companion object {
        const val DEFAULT_PORT = 3000

        private val HOSTNAME = Regex("^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$")

        /**
         * Interpreta lo que se escribió. Acepta "192.168.1.83", "http://192.168.1.83"
         * o "192.168.1.83:3000" en el campo del host; el puerto del host manda sobre [portInput].
         */
        fun parse(hostInput: String, portInput: String): Parsed {
            var host = hostInput.trim().removePrefix("http://").removePrefix("HTTP://").trimEnd('/')
            var portText = portInput.trim()
            if (host.startsWith("https://", ignoreCase = true)) {
                return Parsed.Invalid("El servidor de la demo usa http, no https")
            }
            if (host.count { it == ':' } == 1) {
                portText = host.substringAfter(':')
                host = host.substringBefore(':')
            }
            if (host.isEmpty()) return Parsed.Invalid("Escribe la IP del servidor")
            if (host.contains(':')) return Parsed.Invalid("Las direcciones IPv6 no se admiten; usa la IPv4 del servidor")
            if (looksLikeIpv4(host) && ipv4Octets(host) == null) return Parsed.Invalid("IP no válida: cada número va de 0 a 255")
            if (ipv4Octets(host) == null && !HOSTNAME.matches(host)) return Parsed.Invalid("Dirección no válida")

            val port = if (portText.isEmpty()) DEFAULT_PORT else portText.toIntOrNull()
            if (port == null || port !in 1..65535) return Parsed.Invalid("Puerto no válido (1 a 65535)")
            return Parsed.Valid(ServerAddress(host.lowercase(), port))
        }

        private fun looksLikeIpv4(host: String) = host.all { it.isDigit() || it == '.' }

        private fun ipv4Octets(host: String): List<Int>? {
            val parts = host.split('.')
            if (parts.size != 4) return null
            val octets = parts.map { part -> part.toIntOrNull()?.takeIf { part.length in 1..3 && it in 0..255 } ?: return null }
            return octets
        }

        internal fun isPrivateIpv4(host: String): Boolean {
            val (a, b) = ipv4Octets(host) ?: return false
            return a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || a == 127
        }
    }
}
