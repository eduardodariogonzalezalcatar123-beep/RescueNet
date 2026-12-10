package com.rescuenet.mobile.ui.pairing

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.PairingApproved
import com.rescuenet.core.model.PairingDeviceType
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class PairingUiState(
    val code: String = "",
    val deviceType: PairingDeviceType = PairingDeviceType.WATCH,
    val brigadistId: String? = null,
    val brigadists: List<Brigadist> = emptyList(),
    val brigadistsError: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val approved: PairingApproved? = null,
) {
    val canSubmit: Boolean
        get() = !busy && CODE.matches(code) && (deviceType == PairingDeviceType.TV || brigadistId != null)

    companion object {
        val CODE = Regex("^[0-9]{6}$")
    }
}

/**
 * Aprobación de un código de emparejamiento (H4-E, ADR-004): el reloj o la TV
 * muestran seis dígitos y el administrador los aprueba aquí. Para un reloj se
 * elige además el brigadista que lo usará.
 */
class PairingViewModel(private val api: RescueNetApi, scope: CoroutineScope = mainScope()) : ViewModel(scope) {

    private val scope = scope
    private val _state = MutableStateFlow(PairingUiState())
    val state: StateFlow<PairingUiState> = _state.asStateFlow()

    init {
        scope.launch {
            when (val result = api.brigadists()) {
                is ApiResult.Success -> _state.update { it.copy(brigadists = result.value.items.sortedBy { b -> b.callSign }) }
                is ApiResult.Failure -> _state.update { it.copy(brigadistsError = describe(result.error)) }
            }
        }
    }

    fun setCode(text: String) {
        val digits = text.filter(Char::isDigit).take(6)
        _state.update { it.copy(code = digits, error = null, approved = null) }
    }

    fun setDeviceType(type: PairingDeviceType) = _state.update { it.copy(deviceType = type, error = null, approved = null) }

    fun setBrigadist(id: String) = _state.update { it.copy(brigadistId = id, error = null, approved = null) }

    fun approve() {
        val current = _state.value
        if (!current.canSubmit) return
        _state.update { it.copy(busy = true, error = null) }
        scope.launch {
            val brigadist = if (current.deviceType == PairingDeviceType.WATCH) current.brigadistId else null
            when (val result = api.approvePairing(current.code, brigadist)) {
                // Se limpia el código: uno aprobado ya no sirve otra vez.
                is ApiResult.Success -> _state.update { it.copy(busy = false, approved = result.value, code = "") }
                is ApiResult.Failure -> _state.update { it.copy(busy = false, error = describe(result.error)) }
            }
        }
    }
}
