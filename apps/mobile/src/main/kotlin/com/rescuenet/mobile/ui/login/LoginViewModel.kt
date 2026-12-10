package com.rescuenet.mobile.ui.login

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.DeviceType
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.Role
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.session.SessionStore
import com.rescuenet.core.session.StoredSession
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.ui.ApiFactory
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class LoginUiState(
    val username: String = "",
    val busy: Boolean = false,
    val error: String? = null,
    /** Sesión iniciada y guardada: la pantalla avisa a la app. */
    val loggedIn: StoredSession? = null,
)

/** CU-01 en el smartphone: solo el administrador entra (el brigadista usa el reloj). */
class LoginViewModel(
    private val server: ServerAddress,
    private val apis: ApiFactory,
    private val sessions: SessionStore,
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    private val _state = MutableStateFlow(LoginUiState())
    val state: StateFlow<LoginUiState> = _state.asStateFlow()

    fun onUsernameChange(value: String) = _state.update { it.copy(username = value.trim(), error = null) }

    fun onPasswordEdited() = _state.update { it.copy(error = null) }

    /** La contraseña no se guarda en el estado: solo viaja en la petición de login. */
    fun submit(password: String) {
        val current = _state.value
        if (current.busy) return
        if (current.username.isEmpty() || password.isEmpty()) {
            _state.update { it.copy(error = "Escribe el usuario y la contraseña") }
            return
        }
        _state.update { it.copy(busy = true, error = null) }
        scope.launch {
            val result = apis.create(server.url) { null }.login(current.username, password)
            val outcome: Pair<String?, StoredSession?> = when (result) {
                is ApiResult.Failure -> loginError(result.error) to null
                is ApiResult.Success -> {
                    val principal = result.value.principal
                    if (principal.role != Role.ADMIN || principal.deviceType != DeviceType.PHONE) {
                        "Esta app es solo para el administrador." to null
                    } else {
                        val session = StoredSession(
                            serverUrl = server.url,
                            token = result.value.token,
                            displayName = principal.user?.displayName ?: current.username,
                        )
                        sessions.save(session)
                        null to session
                    }
                }
            }
            val (error, session) = outcome
            _state.update {
                it.copy(busy = false, error = error, loggedIn = session)
            }
        }
    }

    private fun loginError(error: ApiError): String =
        if (error is ApiError.Server && error.code == ProblemCode.UNAUTHENTICATED) {
            "Usuario o contraseña incorrectos."
        } else {
            describe(error)
        }
}
