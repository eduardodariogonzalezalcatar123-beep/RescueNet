package com.rescuenet.watch.ui

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.DeviceType
import com.rescuenet.core.model.Role
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import com.rescuenet.core.session.SessionStore
import com.rescuenet.core.session.StoredSession
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Crea el cliente de la API con una forma de obtener el token (el servidor es fijo, H5-A). */
fun interface ApiFactory {
    fun create(tokenProvider: () -> String?): RescueNetApi
}

/** Qué pantalla muestra el reloj. [visit] distingue dos visitas a la misma pantalla. */
sealed interface WatchScreen {
    val visit: Int

    /** Aviso de simulación al abrir (RF-70, mismo texto que en el teléfono). */
    data class Notice(override val visit: Int) : WatchScreen

    data class Permissions(override val visit: Int) : WatchScreen

    data class Starting(override val visit: Int) : WatchScreen

    data class Pairing(val notice: String?, override val visit: Int) : WatchScreen

    data class Home(val session: StoredSession, override val visit: Int) : WatchScreen
}

/**
 * Navegación y sesión del reloj (CU-01 para el reloj, ADR-004).
 *
 * Aviso → permisos (si faltan) → con sesión guardada se comprueba con GET /me; sin
 * sesión, emparejamiento por código. Si el servidor no responde, la sesión se
 * conserva y la pantalla principal reintenta: solo se borra si el servidor la rechaza.
 */
class WatchAppViewModel(
    private val serverUrl: String,
    private val sessions: SessionStore,
    private val apis: ApiFactory,
    private val permissionsGranted: () -> Boolean,
    /** Al perder o cerrar la sesión: detener el servicio en primer plano. */
    private val onSignedOut: () -> Unit = {},
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    private var visits = 0
    private val _screen = MutableStateFlow<WatchScreen>(WatchScreen.Notice(nextVisit()))
    val screen: StateFlow<WatchScreen> = _screen.asStateFlow()

    fun acknowledgeNotice() {
        if (permissionsGranted()) openSession() else show { WatchScreen.Permissions(it) }
    }

    /** Volvió del diálogo del sistema o de Ajustes; solo cuenta en la pantalla de permisos. */
    fun onPermissionsResult() {
        if (_screen.value is WatchScreen.Permissions && permissionsGranted()) openSession()
    }

    fun onPaired(session: StoredSession) {
        sessions.save(session)
        show { WatchScreen.Home(session, it) }
    }

    /** "Desvincular": cierra la sesión en el servidor (si responde) y la borra del reloj. */
    fun unpair() {
        val home = _screen.value as? WatchScreen.Home ?: return
        onSignedOut()
        scope.launch {
            apis.create { home.session.token }.logout()
            sessions.clear()
            show { WatchScreen.Pairing(UNPAIRED, it) }
        }
    }

    /** El servidor ya no acepta la sesión: otro reloj se vinculó (H5-E1) o se cerró. */
    fun onSessionLost() {
        onSignedOut()
        sessions.clear()
        show { WatchScreen.Pairing(SESSION_LOST, it) }
    }

    private fun openSession() {
        val session = sessions.load()
        if (session == null || session.serverUrl != serverUrl) {
            sessions.clear()
            show { WatchScreen.Pairing(null, it) }
            return
        }
        show { WatchScreen.Starting(it) }
        scope.launch {
            when (val me = apis.create { session.token }.me()) {
                is ApiResult.Success ->
                    if (me.value.role == Role.BRIGADIST && me.value.deviceType == DeviceType.WATCH) {
                        show { WatchScreen.Home(session, it) }
                    } else {
                        sessions.clear()
                        show { WatchScreen.Pairing(null, it) }
                    }
                is ApiResult.Failure ->
                    if (me.error.isSessionLost) onSessionLost() else show { WatchScreen.Home(session, it) }
            }
        }
    }

    private fun nextVisit() = ++visits

    private inline fun show(screen: (visit: Int) -> WatchScreen) {
        _screen.value = screen(nextVisit())
    }

    companion object {
        const val SESSION_LOST = "La sesión de este reloj se cerró (¿se vinculó otro reloj?). Vincúlalo de nuevo."
        const val UNPAIRED = "Reloj desvinculado."
    }
}

/** El mismo ámbito que usa `viewModelScope` por omisión: hilo principal, sin propagar fallos. */
fun mainScope(): CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
