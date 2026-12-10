package com.rescuenet.watch.ui

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.PairingDeviceType
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.PairingClaim
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.session.StoredSession
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class PairingUiState(
    /** Seis dígitos para dictar al administrador; null mientras se pide. */
    val code: String? = null,
    val message: String = REQUESTING,
    /** La sesión ya recogida: la pantalla avisa a la navegación. */
    val paired: StoredSession? = null,
) {
    companion object {
        const val REQUESTING = "Pidiendo código…"
        const val WAITING = "Díctalo al administrador para vincular este reloj"
        const val OFFLINE = "Sin conexión con el servidor. Reintentando…"
    }
}

/**
 * Emparejamiento del reloj por código (CU-01, ADR-004, docs/06 §5).
 *
 * Pide un código, lo muestra y consulta cada [pollMillis] si ya se aprobó. Si el
 * código caduca (410) o desaparece (404), pide otro. Sin red, conserva el código y
 * sigue intentando: no hace falta tocar nada en el reloj.
 */
class PairingViewModel(
    private val serverUrl: String,
    private val api: RescueNetApi,
    scope: CoroutineScope = mainScope(),
    private val pollMillis: Long = 3_000,
) : ViewModel(scope) {

    private val _state = MutableStateFlow(PairingUiState())
    val state: StateFlow<PairingUiState> = _state.asStateFlow()

    init {
        scope.launch { run() }
    }

    private suspend fun CoroutineScope.run() {
        while (isActive) {
            val created = when (val result = api.createPairing(PairingDeviceType.WATCH)) {
                is ApiResult.Success -> result.value
                is ApiResult.Failure -> {
                    _state.update { it.copy(code = null, message = messageFor(result.error)) }
                    delay(pollMillis)
                    continue
                }
            }
            _state.value = PairingUiState(code = created.code, message = PairingUiState.WAITING)
            val session = waitForApproval(created.pairingId, created.pollSecret) ?: continue
            _state.update { it.copy(paired = session) }
            return
        }
    }

    /** La sesión si se aprueba; null si hay que pedir otro código. */
    private suspend fun waitForApproval(pairingId: String, pollSecret: String): StoredSession? {
        while (true) {
            delay(pollMillis)
            when (val claim = api.claimPairing(pairingId, pollSecret)) {
                is ApiResult.Success -> when (val value = claim.value) {
                    is PairingClaim.Pending -> _state.update { it.copy(message = PairingUiState.WAITING) }
                    is PairingClaim.Granted -> {
                        val callSign = value.grant.principal.brigadist?.callSign ?: return null
                        return StoredSession(serverUrl, value.grant.token, callSign)
                    }
                }
                is ApiResult.Failure -> {
                    val error = claim.error
                    if (error is ApiError.Server && error.code in NEW_CODE) return null
                    _state.update { it.copy(message = messageFor(error)) }
                }
            }
        }
    }

    private fun messageFor(error: ApiError): String = when {
        error is ApiError.Server && error.code == ProblemCode.RATE_LIMITED -> "Demasiados intentos. Espera un momento…"
        error is ApiError.Network -> PairingUiState.OFFLINE
        else -> "Error del servidor. Reintentando…"
    }

    private companion object {
        /** Caducado o ya recogido, o el servidor ya no lo conoce: otro código. */
        val NEW_CODE = setOf(ProblemCode.PAIRING_EXPIRED, ProblemCode.NOT_FOUND)
    }
}
