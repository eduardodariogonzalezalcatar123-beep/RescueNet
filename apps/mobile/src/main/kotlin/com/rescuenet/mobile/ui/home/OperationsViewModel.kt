package com.rescuenet.mobile.ui.home

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.IncidentSummary
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.Stage
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.IncidentScope
import com.rescuenet.core.network.RealtimeConnection
import com.rescuenet.core.session.StoredSession
import com.rescuenet.core.sync.OperationsState
import com.rescuenet.core.sync.OperationsSync
import com.rescuenet.core.sync.ServerClock
import com.rescuenet.core.sync.SyncStatus
import com.rescuenet.core.sync.SyncView
import com.rescuenet.core.sync.operations
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.ui.ApiFactory
import com.rescuenet.mobile.ui.alerts.AlertSink
import com.rescuenet.mobile.ui.alerts.PhoneAlerts
import com.rescuenet.mobile.ui.common.CatalogLabels
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Crea la conexión de tiempo real de una sesión. */
fun interface RealtimeFactory {
    fun create(serverUrl: String, token: String): RealtimeConnection
}

/** Qué lista se ve: los activos en vivo, o el historial por REST (CU-03). */
enum class ListScope { ACTIVE, CLOSED, CANCELLED }

data class ListFilters(
    val scope: ListScope = ListScope.ACTIVE,
    val priority: PriorityCode? = null,
    /** Solo para los activos. */
    val stage: Stage? = null,
)

/** Historial de cerrados o cancelados: paginado y sin tiempo real. */
data class HistoryState(
    val loading: Boolean = false,
    val items: List<IncidentSummary> = emptyList(),
    val nextCursor: String? = null,
    val error: String? = null,
)

data class OperationsUiState(
    val status: SyncStatus,
    /** false hasta aplicar la primera foto inicial. */
    val loaded: Boolean,
    val filters: ListFilters,
    /** Lo que se muestra: los activos filtrados, o el historial. */
    val incidents: List<IncidentSummary>,
    val activeCount: Int,
    val brigadists: Map<String, Brigadist>,
    val labels: CatalogLabels,
    val history: HistoryState,
)

/**
 * La operación en vivo del smartphone (CU-03, CU-S1): foto inicial más eventos
 * con [OperationsSync], catálogo para los textos, filtros e historial.
 */
class OperationsViewModel(
    server: ServerAddress,
    session: StoredSession,
    apis: ApiFactory,
    realtimeFactory: RealtimeFactory,
    log: (String) -> Unit = {},
    /** Dónde se publican las alertas derivadas de los eventos en vivo (E7 §4, H7-C). */
    alerts: AlertSink = AlertSink {},
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    val api = apis.create(server.url) { session.token }
    private val realtime = realtimeFactory.create(server.url, session.token).also { addCloseable(it) }
    private val catalogs = MutableStateFlow<Catalogs?>(null)
    private val phoneAlerts = PhoneAlerts(labels = { CatalogLabels(catalogs.value) }, sink = alerts)
    private val sync = OperationsSync(scope, realtime.state, realtime.messages(), api::operationsSnapshot, log = log, onEvent = phoneAlerts::onEvent)

    /** Hora del servidor para los cronómetros (ADR-011). */
    val clock: ServerClock get() = sync.clock
    val view: StateFlow<SyncView<OperationsState>> get() = sync.view

    private val filters = MutableStateFlow(ListFilters())
    private val history = MutableStateFlow(HistoryState())

    val state: StateFlow<OperationsUiState> = combine(sync.view, catalogs, filters, history) { view, catalogs, filters, history ->
        val operations = view.operations
        val active = operations?.sortedIncidents.orEmpty()
        OperationsUiState(
            status = view.status,
            loaded = operations != null,
            filters = filters,
            incidents = if (filters.scope == ListScope.ACTIVE) {
                active.filter { (filters.priority == null || it.priorityCode == filters.priority) && (filters.stage == null || it.stage == filters.stage) }
            } else {
                history.items
            },
            activeCount = active.size,
            brigadists = operations?.brigadists.orEmpty(),
            labels = CatalogLabels(catalogs),
            history = history,
        )
    }.stateIn(
        scope,
        SharingStarted.Eagerly,
        OperationsUiState(SyncStatus.Offline(null), false, ListFilters(), emptyList(), 0, emptyMap(), CatalogLabels(null), HistoryState()),
    )

    /** true cuando el servidor ya no acepta la sesión: la app vuelve al login. */
    val sessionLost: StateFlow<Boolean> = sync.view.map { it.status == SyncStatus.SessionLost }
        .stateIn(scope, SharingStarted.Eagerly, false)

    init {
        sync.start()
        realtime.connect()
        // El catálogo se pide con la primera sincronización; si falla, en la siguiente.
        scope.launch {
            while (catalogs.value == null) {
                sync.view.first { it.status == SyncStatus.Live }
                (api.catalogs() as? ApiResult.Success)?.let { catalogs.value = it.value }
                if (catalogs.value == null) sync.view.first { it.status != SyncStatus.Live }
            }
        }
    }

    fun setScope(scope: ListScope) {
        filters.update { ListFilters(scope = scope, priority = it.priority) }
        if (scope != ListScope.ACTIVE) loadHistory(reset = true)
    }

    fun setPriority(priority: PriorityCode?) {
        filters.update { it.copy(priority = priority) }
        if (filters.value.scope != ListScope.ACTIVE) loadHistory(reset = true)
    }

    fun setStage(stage: Stage?) = filters.update { it.copy(stage = stage) }

    /** Siguiente página del historial, o la primera si [reset]. */
    fun loadHistory(reset: Boolean = false) {
        val current = filters.value
        val apiScope = when (current.scope) {
            ListScope.ACTIVE -> return
            ListScope.CLOSED -> IncidentScope.CLOSED
            ListScope.CANCELLED -> IncidentScope.CANCELLED
        }
        val cursor = if (reset) null else history.value.nextCursor ?: return
        history.update { if (reset) HistoryState(loading = true) else it.copy(loading = true, error = null) }
        scope.launch {
            val result = api.listIncidents(scope = apiScope, priority = current.priority, cursor = cursor)
            if (filters.value != current) return@launch // el filtro cambió mientras tanto
            history.update { state ->
                when (result) {
                    is ApiResult.Success -> state.copy(
                        loading = false,
                        items = (if (reset) emptyList() else state.items) + result.value.items,
                        nextCursor = result.value.nextCursor,
                    )
                    is ApiResult.Failure -> state.copy(loading = false, error = describe(result.error))
                }
            }
        }
    }
}
