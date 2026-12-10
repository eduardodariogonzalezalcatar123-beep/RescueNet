package com.rescuenet.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.rescuenet.mobile.AppContainer
import com.rescuenet.mobile.ui.connection.ConnectionScreen
import com.rescuenet.mobile.ui.connection.ConnectionViewModel
import com.rescuenet.mobile.ui.home.HomeScreen
import com.rescuenet.mobile.ui.home.OperationsViewModel
import com.rescuenet.mobile.ui.login.LoginScreen
import com.rescuenet.mobile.ui.login.LoginViewModel

/** Muestra la pantalla que decide [AppViewModel]. Cada visita tiene su propio ViewModel. */
@Composable
fun RescueNetRoot(container: AppContainer) {
    val app: AppViewModel = viewModel(
        factory = viewModelFactory { initializer { AppViewModel(container.settings, container.sessions, container.apis) } },
    )
    val screen by app.screen.collectAsStateWithLifecycle()

    when (val current = screen) {
        is AppScreen.Starting -> Starting()
        is AppScreen.Connection -> {
            val vm: ConnectionViewModel = viewModel(
                key = "connection-${current.visit}",
                factory = viewModelFactory { initializer { ConnectionViewModel(current.saved, container.apis) } },
            )
            ConnectionScreen(vm, current.notice, onContinue = app::onServerReady)
        }
        is AppScreen.Login -> {
            val vm: LoginViewModel = viewModel(
                key = "login-${current.visit}",
                factory = viewModelFactory { initializer { LoginViewModel(current.server, container.apis, container.sessions) } },
            )
            LoginScreen(vm, current.server, current.notice, onLoggedIn = app::onLoggedIn, onChangeServer = app::changeServer)
        }
        is AppScreen.Home -> {
            val operations: OperationsViewModel = viewModel(
                key = "home-${current.visit}",
                factory = viewModelFactory {
                    initializer {
                        OperationsViewModel(current.server, current.session, container.apis, container.realtime, log = container.log, alerts = container.alerts)
                    }
                },
            )
            HomeScreen(
                operations,
                current.session,
                openIncident = container.openIncident,
                onLogout = app::logout,
                onSessionLost = app::onSessionLost,
            )
        }
    }
}

@Composable
private fun Starting() {
    Surface(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            CircularProgressIndicator()
            Spacer(Modifier.height(16.dp))
            Text("Comprobando la sesión…")
        }
    }
}
