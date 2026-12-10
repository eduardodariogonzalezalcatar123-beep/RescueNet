package com.rescuenet.watch.duty

import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.SupportRequest
import com.rescuenet.core.sync.MissionState
import com.rescuenet.core.sync.SyncView
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf

/**
 * Punto de encuentro entre el servicio en primer plano y las pantallas: el servicio
 * publica aquí su sesión y las pantallas observan la misión en vivo sin enlazarse
 * al servicio (mismo proceso).
 */
class DutyHub {
    private val session = MutableStateFlow<DutySession?>(null)
    private val _sessionLost = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** La misión en vivo, o null si el servicio no está en marcha. */
    @OptIn(ExperimentalCoroutinesApi::class)
    val live: Flow<SyncView<MissionState>?> = session.flatMapLatest { it?.view ?: flowOf(null) }

    /** El servicio se detuvo porque el servidor rechazó la sesión. */
    val sessionLost: SharedFlow<Unit> = _sessionLost

    val running: Boolean get() = session.value != null

    fun attach(duty: DutySession) {
        session.value = duty
    }

    fun detach(duty: DutySession) {
        session.compareAndSet(duty, null)
    }

    fun reportSessionLost() {
        _sessionLost.tryEmit(Unit)
    }

    /** Respuestas REST de las pantallas, aplicadas en el mismo bucle que los eventos. */
    fun applyBrigadist(brigadist: Brigadist) = session.value?.sync?.applyBrigadist(brigadist)

    fun applyCommandResult(result: CommandResult) = session.value?.sync?.applyCommandResult(result)

    fun applySupportRequest(request: SupportRequest) = session.value?.sync?.applySupportRequest(request)

    fun dismissLastEnded() = session.value?.sync?.dismissLastEnded()
}
