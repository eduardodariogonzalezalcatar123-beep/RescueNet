package com.rescuenet.core.network

/** Estado de la conexión en tiempo real, tal como lo ve la interfaz. */
sealed interface ConnectionState {
    /** Aún no se ha llamado a connect(). */
    data object Idle : ConnectionState

    /** Conectando o reconectando; [attempt] es 0 en la primera conexión. */
    data class Connecting(val attempt: Int) : ConnectionState

    data object Connected : ConnectionState

    /** Conexión perdida; el cliente reintentará solo. */
    data class Disconnected(val reason: String) : ConnectionState

    /**
     * El servidor rechazó el handshake (docs/07 §1.1). No se reintenta:
     * hace falta otra sesión o actualizar la app.
     * [code] es "UNAUTHENTICATED", "UNSUPPORTED_PROTOCOL" o null si el error es de red.
     */
    data class Rejected(val code: String?, val message: String) : ConnectionState
}
