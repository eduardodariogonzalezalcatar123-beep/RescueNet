package com.rescuenet.mobile.data

import android.content.Context
import com.rescuenet.core.model.ServerAddress

/** El último servidor que respondió, para no escribirlo cada vez (ADR-011, H4-A). */
data class SavedServer(
    val address: ServerAddress,
    /** El usuario ya confirmó conectar a esta dirección aunque no sea de una red local. */
    val nonLocalConfirmed: Boolean,
)

interface ServerSettingsStore {
    fun load(): SavedServer?
    fun save(server: SavedServer)
}

class SharedPreferencesServerSettings(context: Context) : ServerSettingsStore {
    private val prefs = context.getSharedPreferences("server", Context.MODE_PRIVATE)

    override fun load(): SavedServer? {
        val host = prefs.getString(KEY_HOST, null) ?: return null
        val port = prefs.getInt(KEY_PORT, ServerAddress.DEFAULT_PORT)
        return SavedServer(ServerAddress(host, port), prefs.getBoolean(KEY_NON_LOCAL_CONFIRMED, false))
    }

    override fun save(server: SavedServer) {
        prefs.edit()
            .putString(KEY_HOST, server.address.host)
            .putInt(KEY_PORT, server.address.port)
            .putBoolean(KEY_NON_LOCAL_CONFIRMED, server.nonLocalConfirmed)
            .apply()
    }

    private companion object {
        const val KEY_HOST = "host"
        const val KEY_PORT = "port"
        const val KEY_NON_LOCAL_CONFIRMED = "nonLocalConfirmed"
    }
}
