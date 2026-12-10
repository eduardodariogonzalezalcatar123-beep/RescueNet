package com.rescuenet.mobile.ui.home

import android.Manifest
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.rescuenet.core.session.StoredSession
import com.rescuenet.core.sync.operations
import com.rescuenet.mobile.ui.create.CreateIncidentScreen
import com.rescuenet.mobile.ui.create.CreateIncidentViewModel
import com.rescuenet.mobile.ui.detail.IncidentDetailScreen
import com.rescuenet.mobile.ui.directory.DirectoryScreen
import com.rescuenet.mobile.ui.directory.DirectoryViewModel
import com.rescuenet.mobile.ui.detail.IncidentDetailViewModel
import com.rescuenet.mobile.ui.pairing.PairingScreen
import com.rescuenet.mobile.ui.pairing.PairingViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map

/** Pantallas dentro de la sesión. Se guarda como texto para sobrevivir a la rotación. */
private object Routes {
    const val LIST = "list"
    const val CREATE = "create"
    const val PAIRING = "pairing"
    const val DIRECTORY = "directory"
    const val DETAIL = "detail/"
}

/** Inicio del administrador: lista en vivo, detalle, alta de incidente y vinculación. */
@Composable
fun HomeScreen(
    operations: OperationsViewModel,
    session: StoredSession,
    /** Incidente de una alerta tocada (H7-C); se abre y se vacía. */
    openIncident: MutableStateFlow<String?>,
    onLogout: () -> Unit,
    onSessionLost: () -> Unit,
) {
    val sessionLost by operations.sessionLost.collectAsStateWithLifecycle()
    LaunchedEffect(sessionLost) { if (sessionLost) onSessionLost() }
    val state by operations.state.collectAsStateWithLifecycle()

    var route by rememberSaveable { mutableStateOf(Routes.LIST) }
    // Cada visita al alta crea un formulario nuevo (con su propio id, D-01).
    var createVisit by rememberSaveable { mutableStateOf(0) }
    BackHandler(enabled = route != Routes.LIST) { route = Routes.LIST }

    // H7-C: el permiso de notificaciones se pide al entrar; si se niega, la lista en vivo sigue igual.
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) { askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) }

    val toOpen by openIncident.collectAsStateWithLifecycle()
    LaunchedEffect(toOpen) {
        toOpen?.let {
            route = Routes.DETAIL + it
            openIncident.value = null
        }
    }

    when {
        route == Routes.CREATE -> {
            val create: CreateIncidentViewModel = viewModel(
                key = "create-$createVisit",
                factory = viewModelFactory { initializer { CreateIncidentViewModel(operations.api) } },
            )
            CreateIncidentScreen(create, state.labels, onCreated = { route = Routes.DETAIL + it }, onBack = { route = Routes.LIST })
        }
        route == Routes.PAIRING -> {
            val pairing: PairingViewModel = viewModel(
                key = "pairing",
                factory = viewModelFactory { initializer { PairingViewModel(operations.api) } },
            )
            PairingScreen(pairing, onBack = { route = Routes.LIST })
        }
        route == Routes.DIRECTORY -> {
            val directory: DirectoryViewModel = viewModel(
                key = "directory",
                factory = viewModelFactory { initializer { DirectoryViewModel(operations.api) } },
            )
            DirectoryScreen(directory, onBack = { route = Routes.LIST })
        }
        route.startsWith(Routes.DETAIL) -> {
            val incidentId = route.removePrefix(Routes.DETAIL)
            val detail: IncidentDetailViewModel = viewModel(
                key = "detail-$incidentId",
                factory = viewModelFactory {
                    initializer {
                        IncidentDetailViewModel(incidentId, operations.api, operations.view.map { it.operations?.versionOf(incidentId) })
                    }
                },
            )
            IncidentDetailScreen(detail, state.labels, operations.clock, state.brigadists, onBack = { route = Routes.LIST })
        }
        else -> IncidentListScreen(
            operations,
            session,
            onOpen = { route = Routes.DETAIL + it },
            onCreate = {
                createVisit++
                route = Routes.CREATE
            },
            onPairing = { route = Routes.PAIRING },
            onDirectory = { route = Routes.DIRECTORY },
            onLogout = onLogout,
        )
    }
}
