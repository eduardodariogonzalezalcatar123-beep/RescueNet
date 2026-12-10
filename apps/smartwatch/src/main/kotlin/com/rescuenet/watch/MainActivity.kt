package com.rescuenet.watch

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.wear.compose.material3.MaterialTheme
import com.rescuenet.watch.ui.HomeScreen
import com.rescuenet.watch.ui.HomeViewModel
import com.rescuenet.watch.ui.MissionPanel
import com.rescuenet.watch.ui.MissionScreen
import com.rescuenet.watch.ui.MissionViewModel
import com.rescuenet.watch.ui.NoticeScreen
import com.rescuenet.watch.ui.PairingScreen
import com.rescuenet.watch.ui.PairingViewModel
import com.rescuenet.watch.ui.PermissionsScreen
import com.rescuenet.watch.ui.StartingScreen
import com.rescuenet.watch.ui.WatchAppViewModel
import com.rescuenet.watch.ui.WatchPermissions
import com.rescuenet.watch.ui.WatchScreen

/** La app del brigadista (ADR-003): aviso, permisos, emparejamiento y pantalla principal. */
class MainActivity : ComponentActivity() {

    private val container get() = (application as WatchApplication).container
    private var missingPermissions by mutableStateOf(emptyList<String>())
    private var app: WatchAppViewModel? = null

    private val permissionRequest = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        missingPermissions = WatchPermissions.missing(this)
        app?.onPermissionsResult()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        missingPermissions = WatchPermissions.missing(this)
        setContent {
            MaterialTheme {
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                    val app = viewModel {
                        WatchAppViewModel(
                            container.serverUrl, container.sessions, container.apis,
                            permissionsGranted = { WatchPermissions.missing(this@MainActivity).isEmpty() },
                            onSignedOut = container.dutyControl::stop,
                        )
                    }.also { this@MainActivity.app = it }
                    val screen by app.screen.collectAsStateWithLifecycle()
                    // El servicio se detuvo porque el servidor rechazó la sesión (p. ej. otro reloj, H5-E1).
                    LaunchedEffect(app) { container.duty.sessionLost.collect { app.onSessionLost() } }
                    // Cada visita a una pantalla tiene su propio ViewModel (como en el teléfono).
                    key(screen.visit) {
                        when (val current = screen) {
                            is WatchScreen.Notice -> NoticeScreen(onContinue = app::acknowledgeNotice)
                            is WatchScreen.Permissions -> PermissionsScreen(
                                missing = missingPermissions,
                                onRequest = { permissionRequest.launch(WatchPermissions.required.toTypedArray()) },
                                onOpenSettings = ::openAppSettings,
                            )
                            is WatchScreen.Starting -> StartingScreen()
                            is WatchScreen.Pairing -> {
                                val pairing = viewModel(key = "pairing-${current.visit}") {
                                    PairingViewModel(container.serverUrl, container.apis.create { null })
                                }
                                val paired = pairing.state.collectAsStateWithLifecycle().value.paired
                                LaunchedEffect(paired) { paired?.let(app::onPaired) }
                                PairingScreen(pairing, current.notice)
                            }
                            is WatchScreen.Home -> {
                                val token = current.session.token
                                val home = viewModel(key = "home-${current.visit}") {
                                    HomeViewModel(
                                        api = container.apis.create { token },
                                        duty = container.dutyControl,
                                        onSessionLost = app::onSessionLost,
                                        liveView = container.duty.live,
                                        applyLive = { container.duty.applyBrigadist(it) },
                                    )
                                }
                                val mission = viewModel(key = "mission-${current.visit}") {
                                    MissionViewModel(
                                        api = container.apis.create { token },
                                        liveView = container.duty.live,
                                        applyResult = { container.duty.applyCommandResult(it) },
                                        applySupport = { container.duty.applySupportRequest(it) },
                                        dismissEnded = { container.duty.dismissLastEnded() },
                                        onSessionLost = app::onSessionLost,
                                        loadCatalogs = { container.catalogs(token) },
                                    )
                                }
                                // Con misión (o un final sin ver) se muestra la misión; "Ver misión" abre aquí.
                                val panel = mission.state.collectAsStateWithLifecycle().value.panel
                                if (panel == MissionPanel.None) {
                                    HomeScreen(home, current.session.displayName, onUnpair = app::unpair)
                                } else {
                                    MissionScreen(mission)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Vuelve de Ajustes con los permisos ya concedidos.
        missingPermissions = WatchPermissions.missing(this)
        app?.onPermissionsResult()
    }

    private fun openAppSettings() {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
    }
}
