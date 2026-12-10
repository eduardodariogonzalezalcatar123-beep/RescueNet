package com.rescuenet.watch.ui

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.WatchMission
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import com.rescuenet.core.sync.MissionState
import com.rescuenet.core.sync.SyncStatus
import com.rescuenet.core.sync.SyncView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Arranca y detiene el servicio en primer plano; aplica respuestas REST a la misión en vivo. */
interface DutyControl {
    fun start()
    fun stop()
}

/** Cómo está la conexión en vivo, para el indicador de la pantalla. */
enum class LiveStatus { OFF, CONNECTING, LIVE, OFFLINE }

data class HomeUiState(
    val brigadist: Brigadist? = null,
    val mission: WatchMission? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val live: LiveStatus = LiveStatus.OFF,
) {
    val onDuty: Boolean get() = brigadist?.availability != Availability.OFF_DUTY
}

/**
 * Pantalla principal del reloj: indicativo, *En servicio* / *Fuera de servicio*
 * (CU-16) y misión activa.
 *
 * En servicio, el estado llega en vivo desde el servicio en primer plano
 * ([liveView], H5.4); fuera de servicio no hay servicio y se consulta por REST.
 * Las acciones siempre van por REST y su respuesta se aplica también a la misión en vivo.
 */
class HomeViewModel(
    private val api: RescueNetApi,
    private val duty: DutyControl,
    private val onSessionLost: () -> Unit,
    liveView: Flow<SyncView<MissionState>?> = flowOf(null),
    private val applyLive: (Brigadist) -> Unit = {},
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    private val rest = MutableStateFlow(HomeUiState(busy = true))

    val state: StateFlow<HomeUiState> = combine(rest, liveView) { rest, live ->
        val data = live?.data
        when {
            live == null -> rest
            data == null -> rest.copy(live = LiveStatus.CONNECTING)
            else -> rest.copy(
                brigadist = data.brigadist,
                mission = data.mission,
                live = when (live.status) {
                    SyncStatus.Live -> LiveStatus.LIVE
                    is SyncStatus.Offline -> LiveStatus.OFFLINE
                    else -> LiveStatus.CONNECTING
                },
            )
        }
    }.stateIn(scope, SharingStarted.Eagerly, rest.value)

    init {
        refresh()
    }

    fun refresh() {
        rest.update { it.copy(busy = true, error = null) }
        scope.launch {
            when (val result = api.watchSnapshot()) {
                is ApiResult.Success -> {
                    rest.value = HomeUiState(result.value.brigadist, result.value.mission)
                    syncDuty(result.value.brigadist.availability)
                }
                is ApiResult.Failure -> fail(result.error)
            }
        }
    }

    fun setOnDuty(onDuty: Boolean) {
        if (rest.value.busy) return
        rest.update { it.copy(busy = true, error = null) }
        scope.launch {
            when (val result = api.setAvailability(if (onDuty) Availability.AVAILABLE else Availability.OFF_DUTY)) {
                is ApiResult.Success -> {
                    rest.update { it.copy(brigadist = result.value, busy = false) }
                    applyLive(result.value)
                    syncDuty(result.value.availability)
                }
                is ApiResult.Failure -> fail(result.error)
            }
        }
    }

    /** El servicio funciona mientras el brigadista está en servicio. */
    private fun syncDuty(availability: Availability) {
        if (availability == Availability.OFF_DUTY) duty.stop() else duty.start()
    }

    private fun fail(error: ApiError) {
        if (error.isSessionLost) {
            onSessionLost()
            return
        }
        val message = when {
            error is ApiError.Server && error.code == ProblemCode.ON_MISSION -> "Con una misión activa no puedes salir de servicio."
            error is ApiError.Network -> "Sin conexión con el servidor."
            else -> "Error del servidor."
        }
        rest.update { it.copy(busy = false, error = message) }
    }
}
