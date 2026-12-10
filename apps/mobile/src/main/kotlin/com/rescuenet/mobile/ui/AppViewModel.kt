package com.rescuenet.mobile.ui

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Role
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import com.rescuenet.core.session.SessionStore
import com.rescuenet.core.session.StoredSession
import com.rescuenet.mobile.data.SavedServer
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.data.ServerSettingsStore
import com.rescuenet.mobile.ui.common.describe
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Crea el cliente de la API para un servidor y una forma de obtener el token. */
fun interface ApiFactory {
    fun create(serverUrl: String, tokenProvider: () -> String?): RescueNetApi
}

/** Qué pantalla muestra la app. [visit] distingue dos visitas a la misma pantalla. */
sealed interface AppScreen {
    val visit: Int

    data class Starting(override val visit: Int) : AppScreen

    data class Connection(val saved: SavedServer?, val notice: String?, override val visit: Int) : AppScreen

    data class Login(val server: ServerAddress, val notice: String?, override val visit: Int) : AppScreen

    data class Home(val server: ServerAddress, val session: StoredSession, override val visit: Int) : AppScreen
}

/**
 * Navegación y sesión de la app (decisión H4-C: navegación propia, sin biblioteca).
 *
 * Al abrir: sin servidor guardado → conexión; sin sesión → login; con sesión → se
 * comprueba con GET /me. Si el servidor no responde, se vuelve a la pantalla de
 * conexión sin borrar la sesión; si la sesión ya no vale, al login.
 */
class AppViewModel(
    private val settings: ServerSettingsStore,
    private val sessions: SessionStore,
    private val apis: ApiFactory,
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    private var visits = 0
    private val _screen = MutableStateFlow<AppScreen>(AppScreen.Starting(nextVisit()))
    val screen: StateFlow<AppScreen> = _screen.asStateFlow()

    init {
        val saved = settings.load()
        if (saved == null) show { AppScreen.Connection(null, null, it) } else openSession(saved)
    }

    /** La pantalla de conexión comprobó el servidor y el usuario pulsó "Continuar". */
    fun onServerReady(server: SavedServer) {
        settings.save(server)
        openSession(server)
    }

    fun onLoggedIn(session: StoredSession) {
        val server = settings.load()?.address ?: return
        show { AppScreen.Home(server, session, it) }
    }

    fun changeServer() {
        show { AppScreen.Connection(settings.load(), null, it) }
    }

    /** Cierra la sesión en el servidor (si responde) y la borra del teléfono. */
    fun logout() {
        val home = _screen.value as? AppScreen.Home ?: return
        scope.launch {
            apis.create(home.server.url) { home.session.token }.logout()
            sessions.clear()
            show { AppScreen.Login(home.server, "Sesión cerrada.", it) }
        }
    }

    /** El servidor ya no acepta la sesión (expiró o se cerró en otro sitio). */
    fun onSessionLost() {
        val server = settings.load()?.address ?: return
        sessions.clear()
        show { AppScreen.Login(server, SESSION_LOST, it) }
    }

    private fun openSession(saved: SavedServer) {
        val session = sessions.load()
        if (session == null || session.serverUrl != saved.address.url) {
            show { AppScreen.Login(saved.address, null, it) }
            return
        }
        show { AppScreen.Starting(it) }
        scope.launch {
            when (val me = apis.create(saved.address.url) { session.token }.me()) {
                is ApiResult.Success ->
                    if (me.value.role == Role.ADMIN) {
                        show { AppScreen.Home(saved.address, session, it) }
                    } else {
                        sessions.clear()
                        show { AppScreen.Login(saved.address, null, it) }
                    }
                is ApiResult.Failure ->
                    if (me.error.isSessionLost) {
                        sessions.clear()
                        show { AppScreen.Login(saved.address, SESSION_LOST, it) }
                    } else {
                        show { AppScreen.Connection(saved, "No se pudo comprobar la sesión. ${describe(me.error)}", it) }
                    }
            }
        }
    }

    private fun nextVisit() = ++visits

    private inline fun show(screen: (visit: Int) -> AppScreen) {
        _screen.value = screen(nextVisit())
    }

    companion object {
        const val SESSION_LOST = "Tu sesión expiró o se cerró en otro dispositivo. Inicia sesión de nuevo."
    }
}

/** El mismo ámbito que usa `viewModelScope` por omisión: hilo principal, sin propagar fallos. */
fun mainScope(): CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
