package com.rescuenet.core.network

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow

/**
 * Lo que las apps necesitan de la conexión en tiempo real (E7). La implementa
 * [RealtimeClient]; las pruebas usan una falsa, sin Socket.IO (RSK-05).
 */
interface RealtimeConnection : AutoCloseable {
    val state: StateFlow<ConnectionState>

    /** Suscribirse antes de [connect] para no perder los primeros eventos. */
    fun messages(): Flow<RealtimeMessage>

    fun connect()
}
