package com.rescuenet.mobile.ui.connection

import androidx.lifecycle.ViewModel
import com.rescuenet.core.network.ApiResult
import com.rescuenet.mobile.data.SavedServer
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.ui.ApiFactory
import com.rescuenet.mobile.ui.common.LOCAL_NETWORK_DENIED
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Resultado de "Probar conexión". */
sealed interface ConnectionCheck {
    data object Running : ConnectionCheck

    data class Reachable(val server: SavedServer, val latencyMs: Long) : ConnectionCheck

    data class Failed(val message: String) : ConnectionCheck
}

data class ConnectionUiState(
    val host: String,
    val port: String,
    /** Error al interpretar lo escrito (antes de probar). */
    val inputError: String? = null,
    /** Dirección fuera de la red local, esperando confirmación (H4-A). */
    val pendingConfirmation: ServerAddress? = null,
    val check: ConnectionCheck? = null,
) {
    /** El servidor que se puede usar: el probado con éxito, si no se cambió lo escrito. */
    val readyServer: SavedServer? get() = (check as? ConnectionCheck.Reachable)?.server
}

/**
 * Pantalla de conexión (ADR-011, decisión H4-A): IP y puerto, prueba con
 * GET /health midiendo el tiempo, y confirmación para direcciones que no son de una
 * red local.
 */
class ConnectionViewModel(
    initial: SavedServer?,
    private val apis: ApiFactory,
    private val nanoTime: () -> Long = System::nanoTime,
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope

    /** Direcciones fuera de la red local que el usuario ya aceptó. */
    private var confirmed: ServerAddress? = initial?.takeIf { it.nonLocalConfirmed }?.address

    private val _state = MutableStateFlow(
        ConnectionUiState(
            host = initial?.address?.host.orEmpty(),
            port = (initial?.address?.port ?: ServerAddress.DEFAULT_PORT).toString(),
        ),
    )
    val state: StateFlow<ConnectionUiState> = _state.asStateFlow()

    fun onHostChange(value: String) = _state.update { it.copy(host = value, inputError = null, check = null) }

    fun onPortChange(value: String) =
        _state.update { it.copy(port = value.filter(Char::isDigit).take(5), inputError = null, check = null) }

    /**
     * Prueba lo escrito. [localNetworkAllowed] es false si Android negó el permiso
     * de red local: entonces una IP privada no puede funcionar y se explica por qué.
     */
    fun test(localNetworkAllowed: Boolean) {
        val current = _state.value
        val address = when (val parsed = ServerAddress.parse(current.host, current.port)) {
            is ServerAddress.Parsed.Invalid -> {
                _state.update { it.copy(inputError = parsed.message, check = null) }
                return
            }
            is ServerAddress.Parsed.Valid -> parsed.address
        }
        if (!address.isLocalNetwork && address != confirmed) {
            _state.update { it.copy(pendingConfirmation = address, check = null) }
            return
        }
        if (address.isLocalNetwork && !localNetworkAllowed) {
            _state.update { it.copy(check = ConnectionCheck.Failed(LOCAL_NETWORK_DENIED)) }
            return
        }
        run(address)
    }

    /** El usuario acepta conectar sin cifrar a una dirección fuera de la red local. */
    fun confirmNonLocal() {
        val address = _state.value.pendingConfirmation ?: return
        confirmed = address
        _state.update { it.copy(pendingConfirmation = null) }
        run(address)
    }

    fun cancelConfirmation() = _state.update { it.copy(pendingConfirmation = null) }

    private fun run(address: ServerAddress) {
        _state.update { it.copy(check = ConnectionCheck.Running, inputError = null) }
        scope.launch {
            val started = nanoTime()
            val result = apis.create(address.url) { null }.health()
            val latencyMs = (nanoTime() - started) / 1_000_000
            val check = when (result) {
                is ApiResult.Success ->
                    ConnectionCheck.Reachable(SavedServer(address, nonLocalConfirmed = !address.isLocalNetwork), latencyMs)
                is ApiResult.Failure -> ConnectionCheck.Failed(describe(result.error))
            }
            // Si mientras tanto se cambió lo escrito, el resultado ya no corresponde.
            _state.update { state ->
                val stillSame = (ServerAddress.parse(state.host, state.port) as? ServerAddress.Parsed.Valid)?.address == address
                if (stillSame && state.check == ConnectionCheck.Running) state.copy(check = check) else state
            }
        }
    }
}
