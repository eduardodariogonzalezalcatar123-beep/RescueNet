package com.rescuenet.tv

import android.content.Context
import com.rescuenet.core.model.ServerAddress

/**
 * Dirección del servidor de la TV (revisión de H6-H, 2026-12-10): se escribe en la propia TV
 * y se guarda, para no recompilar al cambiar de red. Misma validación que el teléfono
 * ([ServerAddress]), pero la TV solo admite la red local: no hay confirmación para otras
 * direcciones, porque el tráfico va sin cifrar (RSK-10) y en la demo el servidor está en la LAN.
 */
object TvServerRules {

    sealed interface Checked {
        data class Valid(val address: ServerAddress) : Checked
        data class Invalid(val message: String) : Checked
    }

    fun check(hostInput: String, portInput: String): Checked =
        when (val parsed = ServerAddress.parse(hostInput, portInput)) {
            is ServerAddress.Parsed.Invalid -> Checked.Invalid(parsed.message)
            is ServerAddress.Parsed.Valid ->
                if (parsed.address.isLocalNetwork) {
                    Checked.Valid(parsed.address)
                } else {
                    Checked.Invalid("La TV solo se conecta a la red local: usa la IP del servidor (10.x, 172.16-31.x o 192.168.x)")
                }
        }

    /** Valor sugerido la primera vez: `-Prescuenet.tvServerUrl` (por omisión http://10.0.2.2:3000). */
    fun suggested(defaultUrl: String): ServerAddress? =
        (check(defaultUrl, "") as? Checked.Valid)?.address
}

interface TvServerStore {
    fun load(): ServerAddress?
    fun save(address: ServerAddress)
}

class SharedPreferencesTvServerStore(context: Context) : TvServerStore {
    private val prefs = context.getSharedPreferences("server", Context.MODE_PRIVATE)

    override fun load(): ServerAddress? {
        val host = prefs.getString(KEY_HOST, null) ?: return null
        val address = ServerAddress(host, prefs.getInt(KEY_PORT, ServerAddress.DEFAULT_PORT))
        // Lo guardado pasó por check(); si no fuera de la red local, se vuelve a pedir.
        return address.takeIf { it.isLocalNetwork }
    }

    override fun save(address: ServerAddress) {
        prefs.edit().putString(KEY_HOST, address.host).putInt(KEY_PORT, address.port).apply()
    }

    private companion object {
        const val KEY_HOST = "host"
        const val KEY_PORT = "port"
    }
}
