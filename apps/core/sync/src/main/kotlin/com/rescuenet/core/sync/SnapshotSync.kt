package com.rescuenet.core.sync

import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.ConnectionState
import com.rescuenet.core.network.RealtimeMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** En qué punto está la sincronización; la interfaz lo muestra como indicador de conexión. */
sealed interface SyncStatus {
    /** Sin conexión en tiempo real: lo que se muestra puede estar desactualizado. */
    data class Offline(val reason: String?) : SyncStatus

    /** Conectado, pidiendo la foto inicial (CU-S1). */
    data object Syncing : SyncStatus

    /** Foto aplicada y eventos en vivo. */
    data object Live : SyncStatus

    /** La foto inicial falló; se reintentará sola. */
    data class Retrying(val error: ApiError) : SyncStatus

    /** El servidor ya no acepta la sesión: hay que volver a iniciar sesión. */
    data object SessionLost : SyncStatus

    /** El servidor rechazó la conexión por otro motivo (p. ej. versión de protocolo). */
    data class Rejected(val code: String?, val message: String) : SyncStatus
}

/** Lo que observa la interfaz: el estado de la sincronización y el último estado conocido. */
data class SyncView<T : Any>(
    val status: SyncStatus,
    /** null hasta aplicar la primera foto. */
    val data: T?,
)

/**
 * Cómo se pasa de una foto inicial y unos eventos a un estado. Cada app tiene el
 * suyo: la operación completa (smartphone y TV) o la misión del reloj.
 */
interface SyncModel<S : Any, T : Any> {
    /** `serverTime` de la foto, para el desfase de reloj (ADR-011). */
    fun serverTimeOf(snapshot: S): String

    /** Estado a partir de la foto; [previous] es el último conocido, o null. */
    fun fromSnapshot(snapshot: S, previous: T?): T

    /** Aplica un evento; devuelve el mismo objeto si no cambia nada (p. ej. un evento viejo). */
    fun apply(state: T, payload: RtPayload): T
}

/**
 * Mantiene al día un estado con la foto inicial y los eventos de tiempo real
 * (ADR-002, E7 §5, CU-S1). Lo usan [OperationsSync] y [MissionSync].
 *
 * En cada conexión, no solo en la primera:
 * 1. guarda los eventos que lleguen;
 * 2. pide la foto inicial;
 * 3. aplica la foto y después los eventos guardados, descartando los viejos por versión;
 * 4. pasa a modo en vivo.
 *
 * Un evento que no se puede interpretar provoca una resincronización completa (E7 §5).
 * Todo el estado se modifica desde un único bucle, en el orden en que llegan las
 * entradas: no hay carreras entre eventos, conexiones y respuestas de la foto.
 *
 * @param connection estado de la conexión de Socket.IO.
 * @param messages eventos ya decodificados; conviene suscribirse antes de conectar.
 * @param fetchSnapshot la foto inicial (p. ej. GET /snapshot/operations).
 * @param model cómo se construye y se actualiza el estado.
 * @param log mensajes de diagnóstico (eventos ilegibles, reintentos).
 * @param onEvent cada evento recibido en vivo, antes de aplicarlo; nunca la foto inicial.
 *   Sirve para las alertas (E7 §4), que solo se derivan de eventos en vivo.
 */
open class SnapshotSync<S : Any, T : Any>(
    private val scope: CoroutineScope,
    private val connection: Flow<ConnectionState>,
    private val messages: Flow<RealtimeMessage>,
    private val fetchSnapshot: suspend () -> ApiResult<S>,
    private val model: SyncModel<S, T>,
    val clock: ServerClock = ServerClock(),
    private val retryDelayMillis: Long = 2_000,
    private val localMillis: () -> Long = System::currentTimeMillis,
    private val log: (String) -> Unit = {},
    private val onEvent: (RtPayload) -> Unit = {},
) {
    private val _view = MutableStateFlow(SyncView<T>(SyncStatus.Offline(null), null))
    val view: StateFlow<SyncView<T>> = _view.asStateFlow()

    private sealed interface Input {
        data class Connection(val state: ConnectionState) : Input
        data class Message(val message: RealtimeMessage) : Input
        data class SnapshotLoaded(val generation: Int, val result: ApiResult<Any>, val receivedAtMillis: Long) : Input
        data class Retry(val generation: Int) : Input
        class LocalChange(val transform: (Any) -> Any) : Input
    }

    private val inputs = Channel<Input>(Channel.UNLIMITED)
    private var generation = 0
    private var connected = false
    private var syncing = false
    private val pending = mutableListOf<RealtimeMessage.Event>()
    private val jobs = mutableListOf<Job>()

    /** Empieza a escuchar. Se llama una vez, antes de conectar el cliente de tiempo real. */
    fun start() {
        check(jobs.isEmpty()) { "La sincronización ya está en marcha" }
        jobs += scope.launch { messages.collect { inputs.send(Input.Message(it)) } }
        jobs += scope.launch { connection.collect { inputs.send(Input.Connection(it)) } }
        jobs += scope.launch { for (input in inputs) handle(input) }
    }

    fun stop() {
        jobs.forEach { it.cancel() }
        jobs.clear()
    }

    /**
     * Aplica un cambio conocido por una respuesta REST (p. ej. la disponibilidad que
     * acaba de fijar el reloj), en el mismo bucle que los eventos. Sin foto, se ignora.
     */
    fun applyLocal(transform: (T) -> T) {
        @Suppress("UNCHECKED_CAST")
        inputs.trySend(Input.LocalChange { transform(it as T) })
    }

    private fun handle(input: Input) {
        when (input) {
            is Input.Connection -> onConnection(input.state)
            is Input.Message -> onMessage(input.message)
            is Input.SnapshotLoaded -> onSnapshot(input)
            is Input.Retry -> if (input.generation == generation && connected) resync()
            is Input.LocalChange -> _view.value.data?.let { current ->
                @Suppress("UNCHECKED_CAST")
                _view.value = _view.value.copy(data = input.transform(current) as T)
            }
        }
    }

    private fun onConnection(state: ConnectionState) {
        when (state) {
            ConnectionState.Connected -> {
                connected = true
                resync()
            }
            is ConnectionState.Rejected -> {
                connected = false
                syncing = false
                generation++
                val status = if (state.code == ProblemCode.UNAUTHENTICATED.name) SyncStatus.SessionLost else SyncStatus.Rejected(state.code, state.message)
                publish(status)
            }
            is ConnectionState.Disconnected -> goOffline(state.reason)
            is ConnectionState.Connecting, ConnectionState.Idle -> if (connected || _view.value.status !is SyncStatus.Offline) goOffline(null)
        }
    }

    private fun goOffline(reason: String?) {
        connected = false
        generation++ // una foto en curso ya no sirve: al reconectar se pide otra
        syncing = false
        publish(SyncStatus.Offline(reason))
    }

    private fun onMessage(message: RealtimeMessage) {
        when (message) {
            is RealtimeMessage.Malformed -> {
                log("Evento ${message.eventName} ilegible (${message.error}): se resincroniza")
                if (connected) resync()
            }
            is RealtimeMessage.Event -> {
                clock.update(message.payload.serverTime, message.receivedAtMillis)
                onEvent(message.payload)
                val current = _view.value.data
                if (syncing || current == null || _view.value.status != SyncStatus.Live) {
                    // Antes de tener la foto, o mientras llega, se guardan (E7 §5).
                    pending += message
                } else {
                    val next = model.apply(current, message.payload)
                    if (next !== current) _view.value = _view.value.copy(data = next)
                }
            }
        }
    }

    private fun resync() {
        val current = ++generation
        // Lo que llegó antes de pedir la foto ya está en ella: el servidor emite tras el commit (RT-04).
        pending.clear()
        syncing = true
        publish(SyncStatus.Syncing)
        scope.launch {
            val result = fetchSnapshot()
            @Suppress("UNCHECKED_CAST")
            inputs.send(Input.SnapshotLoaded(current, result as ApiResult<Any>, localMillis()))
        }
    }

    private fun onSnapshot(loaded: Input.SnapshotLoaded) {
        if (loaded.generation != generation) return // la conexión cambió mientras tanto
        syncing = false
        when (val result = loaded.result) {
            is ApiResult.Success -> {
                @Suppress("UNCHECKED_CAST")
                val snapshot = result.value as S
                clock.update(model.serverTimeOf(snapshot), loaded.receivedAtMillis)
                var state = model.fromSnapshot(snapshot, _view.value.data)
                for (event in pending) state = model.apply(state, event.payload)
                pending.clear()
                _view.value = SyncView(SyncStatus.Live, state)
            }
            is ApiResult.Failure -> {
                if (result.error is ApiError.Server && (result.error as ApiError.Server).code == ProblemCode.UNAUTHENTICATED) {
                    publish(SyncStatus.SessionLost)
                    return
                }
                log("Foto inicial fallida: ${result.error}; se reintenta en $retryDelayMillis ms")
                publish(SyncStatus.Retrying(result.error))
                val retryGeneration = generation
                scope.launch {
                    delay(retryDelayMillis)
                    inputs.send(Input.Retry(retryGeneration))
                }
            }
        }
    }

    private fun publish(status: SyncStatus) {
        _view.value = _view.value.copy(status = status)
    }
}
