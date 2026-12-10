package com.rescuenet.core.network

import io.socket.client.IO
import io.socket.client.Manager
import io.socket.client.Socket
import io.socket.emitter.Emitter
import com.rescuenet.core.model.RealtimeEvent
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.buffer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import org.json.JSONObject
import java.net.URI

/**
 * Cliente Socket.IO de solo recepción (ADR-002, docs/07).
 *
 * Es el único lugar del código Kotlin que conoce la biblioteca de Socket.IO
 * (docs/08 RSK-05): si hubiera que cambiarla, el cambio queda aquí.
 *
 * @param serverUrl URL base del backend, p. ej. "http://192.168.1.83:3000".
 * @param namespace espacio de nombres; "/" en producción, "/vt" en VT-02.
 * @param token token de sesión (ADR-004); null mientras no hay autenticación.
 */
class RealtimeClient(
    serverUrl: String,
    namespace: String = "/",
    token: String? = null,
) : RealtimeConnection {

    private val _state = MutableStateFlow<ConnectionState>(ConnectionState.Idle)
    override val state: StateFlow<ConnectionState> = _state.asStateFlow()

    private val socket: Socket = IO.socket(
        URI.create(serverUrl.trimEnd('/') + namespace),
        IO.Options.builder()
            .setAuth(handshakeAuth(token))
            .setReconnection(true)
            // Reconexión de E7 §5: 1 s al principio, como mucho 10 s, con aleatorización 0.5.
            .setReconnectionDelay(RECONNECTION_DELAY_MS)
            .setReconnectionDelayMax(RECONNECTION_DELAY_MAX_MS)
            .setRandomizationFactor(RANDOMIZATION_FACTOR)
            .build(),
    )

    init {
        socket.on(Socket.EVENT_CONNECT) { _state.value = ConnectionState.Connected }
        socket.on(Socket.EVENT_DISCONNECT) { args ->
            val reason = args.firstOrNull()?.toString() ?: "desconocido"
            _state.value = ConnectionState.Disconnected(reason)
            // Socket.IO no reintenta cuando corta el servidor, y el servidor solo corta al
            // revocar la sesión (E7 §1.2: logout, otro reloj vinculado). Se reintenta una vez:
            // el saludo se rechaza con UNAUTHENTICATED y la app sabe que perdió la sesión
            // (hallazgo de H5.4: sin esto el reloj quedaba "Sin conexión" para siempre).
            if (reason == SERVER_DISCONNECT) socket.connect()
        }
        socket.on(Socket.EVENT_CONNECT_ERROR) { args -> onConnectError(args.firstOrNull()) }
        socket.io().on(Manager.EVENT_RECONNECT_ATTEMPT) { args ->
            _state.value = ConnectionState.Connecting(attempt = (args.firstOrNull() as? Int) ?: 1)
        }
    }

    override fun connect() {
        _state.value = ConnectionState.Connecting(attempt = 0)
        socket.connect()
    }

    /**
     * Eventos [eventName] del servidor, con su carga como texto JSON.
     * Se decodifican con kotlinx.serialization en quien los consume (core:model).
     */
    fun events(eventName: String): Flow<String> = callbackFlow {
        val listener = Emitter.Listener { args -> trySend(args.firstOrNull()?.toString() ?: "null") }
        socket.on(eventName, listener)
        awaitClose { socket.off(eventName, listener) }
    }

    /**
     * Los 9 eventos de E7 §3, decodificados con su tipo y en el orden en que llegaron.
     * Conviene suscribirse **antes** de [connect], para no perder los primeros (E7 §5).
     * El búfer no tiene límite: un consumidor lento no pierde eventos.
     */
    override fun messages(): Flow<RealtimeMessage> = callbackFlow {
        val listeners = RealtimeEvent.entries.associateWith { event ->
            Emitter.Listener { args ->
                val json = args.firstOrNull()?.toString() ?: "null"
                trySend(RealtimeMessage.decode(event, json, System.currentTimeMillis()))
            }
        }
        listeners.forEach { (event, listener) -> socket.on(event.wireName, listener) }
        awaitClose { listeners.forEach { (event, listener) -> socket.off(event.wireName, listener) } }
    }.buffer(Channel.UNLIMITED)

    override fun close() {
        socket.off()
        socket.io().off()
        socket.disconnect()
        _state.value = ConnectionState.Idle
    }

    private fun onConnectError(error: Any?) {
        // Rechazo del middleware del servidor: {"message": "...", "data": {"code": "..."}}.
        val code = (error as? JSONObject)?.optJSONObject("data")?.optString("code")?.takeIf { it.isNotEmpty() }
        if (code != null) {
            _state.value = ConnectionState.Rejected(code, error.optString("message"))
            return
        }
        // Error de red: la biblioteca reintenta por su cuenta con espera creciente.
        _state.value = ConnectionState.Disconnected((error as? Exception)?.message ?: error.toString())
    }

    companion object {
        /** Motivo de Socket.IO cuando el servidor cierra el socket. */
        private const val SERVER_DISCONNECT = "io server disconnect"

        /** Versión del protocolo de eventos (docs/07 §1.1, S-05). */
        const val PROTOCOL_VERSION = 1

        const val RECONNECTION_DELAY_MS = 1_000L
        const val RECONNECTION_DELAY_MAX_MS = 10_000L
        const val RANDOMIZATION_FACTOR = 0.5

        /**
         * Datos del handshake. El cliente Java 2.x solo admite textos en `auth`,
         * así que `protocol` viaja como "1"; el servidor lo acepta (hallazgo de VT-02).
         */
        internal fun handshakeAuth(token: String?): Map<String, String> = buildMap {
            put("protocol", PROTOCOL_VERSION.toString())
            if (token != null) put("token", token)
        }
    }
}
