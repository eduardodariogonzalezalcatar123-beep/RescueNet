package com.rescuenet.core.sync

import com.rescuenet.core.model.OperationsSnapshot
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.ConnectionState
import com.rescuenet.core.network.RealtimeMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow

/** La operación completa del smartphone (y de la TV): incidentes, brigadistas y apoyos. */
object OperationsModel : SyncModel<OperationsSnapshot, OperationsState> {
    override fun serverTimeOf(snapshot: OperationsSnapshot): String = snapshot.serverTime

    override fun fromSnapshot(snapshot: OperationsSnapshot, previous: OperationsState?): OperationsState =
        OperationsState.fromSnapshot(snapshot, previous ?: OperationsState.EMPTY)

    override fun apply(state: OperationsState, payload: RtPayload): OperationsState = state.apply(payload)
}

/** La última operación conocida, o null hasta la primera foto. */
val SyncView<OperationsState>.operations: OperationsState? get() = data

/**
 * Mantiene al día la operación del smartphone (y de la TV) con
 * GET /snapshot/operations y los eventos de las salas admins o displays (E7 §5).
 */
class OperationsSync(
    scope: CoroutineScope,
    connection: Flow<ConnectionState>,
    messages: Flow<RealtimeMessage>,
    fetchSnapshot: suspend () -> ApiResult<OperationsSnapshot>,
    clock: ServerClock = ServerClock(),
    retryDelayMillis: Long = 2_000,
    localMillis: () -> Long = System::currentTimeMillis,
    log: (String) -> Unit = {},
    /** Cada evento en vivo, para las alertas del smartphone (E7 §4). */
    onEvent: (RtPayload) -> Unit = {},
) : SnapshotSync<OperationsSnapshot, OperationsState>(
    scope, connection, messages, fetchSnapshot, OperationsModel, clock, retryDelayMillis, localMillis, log, onEvent,
)
