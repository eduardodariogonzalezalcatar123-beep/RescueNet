package com.rescuenet.core.sync

import com.rescuenet.core.model.OperationsSnapshot
import com.rescuenet.core.model.ProblemCode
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

/** Lo que observa la interfaz: el estado de la sincronización y la última operación conocida. */
data class SyncView(
    val status: SyncStatus,
    /** null hasta aplicar la primera foto. */
    val operations: OperationsState?,
)

/**
 * Mantiene al día la operación del smartphone (y de la TV) con la foto inicial y
 * los eventos de tiempo real (ADR-002, E7 §5, CU-S1).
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
 * @param fetchSnapshot GET /snapshot/operations.
 * @param log mensajes de diagnóstico (eventos ilegibles, reintentos).
 */
class OperationsSync(
    private val scope: CoroutineScope,
    private val connection: Flow<ConnectionState>,
    private val messages: Flow<RealtimeMessage>,
    private val fetchSnapshot: suspend () -> ApiResult<OperationsSnapshot>,
    val clock: ServerClock = ServerClock(),
    private val retryDelayMillis: Long = 2_000,
    private val localMillis: () -> Long = System::currentTimeMillis,
    private val log: (String) -> Unit = {},
) {
    private val _view = MutableStateFlow(SyncView(SyncStatus.Offline(null), null))
    val view: StateFlow<SyncView> = _view.asStateFlow()

    private sealed interface Input {
        data class Connection(val state: ConnectionState) : Input
        data class Message(val message: RealtimeMessage) : Input
        data class SnapshotLoaded(val generation: Int, val result: ApiResult<OperationsSnapshot>, val receivedAtMillis: Long) : Input
        data class Retry(val generation: Int) : Input
    }

    private val inputs = Channel<Input>(Channel.UNLIMITED)
    private var generation = 0
    private var connected = false
    private var syncing = false
    private val pending = mutableListOf<RealtimeMessage.Event>()
    private val jobs = mutableListOf<Job>()

    /** Empieza a escuchar. Se llama una vez, antes de conectar el cliente de tiempo real. */
    fun start() {
        check(jobs.isEmpty()) { "OperationsSync ya está en marcha" }
        jobs += scope.launch { messages.collect { inputs.send(Input.Message(it)) } }
        jobs += scope.launch { connection.collect { inputs.send(Input.Connection(it)) } }
        jobs += scope.launch { for (input in inputs) handle(input) }
    }

    fun stop() {
        jobs.forEach { it.cancel() }
        jobs.clear()
    }

    private fun handle(input: Input) {
        when (input) {
            is Input.Connection -> onConnection(input.state)
            is Input.Message -> onMessage(input.message)
            is Input.SnapshotLoaded -> onSnapshot(input)
            is Input.Retry -> if (input.generation == generation && connected) resync()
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
                val operations = _view.value.operations
                if (syncing || operations == null || _view.value.status != SyncStatus.Live) {
                    // Antes de tener la foto, o mientras llega, se guardan (E7 §5).
                    pending += message
                } else {
                    val next = operations.apply(message.payload)
                    if (next !== operations) _view.value = _view.value.copy(operations = next)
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
            inputs.send(Input.SnapshotLoaded(current, result, localMillis()))
        }
    }

    private fun onSnapshot(loaded: Input.SnapshotLoaded) {
        if (loaded.generation != generation) return // la conexión cambió mientras tanto
        syncing = false
        when (val result = loaded.result) {
            is ApiResult.Success -> {
                clock.update(result.value.serverTime, loaded.receivedAtMillis)
                var operations = OperationsState.fromSnapshot(result.value, _view.value.operations ?: OperationsState.EMPTY)
                for (event in pending) operations = operations.apply(event.payload)
                pending.clear()
                _view.value = SyncView(SyncStatus.Live, operations)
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
