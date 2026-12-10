package com.rescuenet.mobile.ui.detail

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.GeoPoint
import com.rescuenet.core.model.IncidentDetail
import com.rescuenet.core.model.IncidentEvent
import com.rescuenet.core.model.IncidentUpdate
import com.rescuenet.core.model.NoteCreate
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.StageCommand
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

/** Brigadistas disponibles para asignar, con su distancia al incidente (CU-05, RF-14). */
data class CandidatesState(
    val loading: Boolean = true,
    val items: List<Brigadist> = emptyList(),
    val error: String? = null,
)

data class DetailUiState(
    val loading: Boolean = true,
    val detail: IncidentDetail? = null,
    val events: List<IncidentEvent> = emptyList(),
    val error: String? = null,
    /** Un comando en curso (asignar, cerrar, cancelar). */
    val busy: Boolean = false,
    /** Por qué falló el último comando; se borra al intentar otro. */
    val actionError: String? = null,
    /** Lista de asignación abierta; null si está cerrada. */
    val candidates: CandidatesState? = null,
    /** Cuenta los comandos terminados bien: al cambiar, la pantalla cierra su diálogo. */
    val done: Int = 0,
)

/**
 * Detalle, bitácora y tiempos de un incidente (CU-04), y los comandos del
 * administrador sobre él: asignar (CU-05), editar (CU-06), cerrar (CU-08),
 * cancelar (CU-07), añadir nota y atender apoyos (CU-09).
 * Se recarga solo cuando la operación en vivo trae una versión más nueva ([liveVersion]).
 */
class IncidentDetailViewModel(
    private val incidentId: String,
    private val api: RescueNetApi,
    liveVersion: Flow<Int?>,
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    private val loads = Mutex()
    private val _state = MutableStateFlow(DetailUiState())
    val state: StateFlow<DetailUiState> = _state.asStateFlow()

    init {
        scope.launch {
            liveVersion.filterNotNull().distinctUntilChanged().collect { version ->
                val shown = _state.value.detail?.version
                if (shown == null || version > shown) reload()
            }
        }
        refresh()
    }

    fun refresh() {
        scope.launch { reload() }
    }

    private suspend fun reload() = loads.withLock {
        _state.update { it.copy(loading = true) }
        val detail = api.incident(incidentId)
        val events = api.incidentEvents(incidentId)
        _state.update { state ->
            when {
                detail is ApiResult.Failure -> state.copy(loading = false, error = describe(detail.error))
                events is ApiResult.Failure -> state.copy(loading = false, error = describe(events.error))
                else -> state.copy(
                    loading = false,
                    error = null,
                    detail = (detail as ApiResult.Success).value,
                    events = (events as ApiResult.Success).value.items,
                )
            }
        }
    }

    // ── Asignar (CU-05) ────────────────────────────────────────────────────

    fun openAssignment() {
        _state.update { it.copy(candidates = CandidatesState(), actionError = null) }
        loadCandidates()
    }

    fun closeAssignment() = _state.update { it.copy(candidates = null) }

    private fun loadCandidates() {
        val location = _state.value.detail?.location
        scope.launch {
            val result = api.brigadists(Availability.AVAILABLE, location?.let { GeoPoint(it.latitude, it.longitude) })
            _state.update { state ->
                if (state.candidates == null) return@update state // se cerró mientras tanto
                state.copy(
                    candidates = when (result) {
                        is ApiResult.Success -> CandidatesState(loading = false, items = result.value.items)
                        is ApiResult.Failure -> CandidatesState(loading = false, error = describe(result.error))
                    },
                )
            }
        }
    }

    fun assign(brigadistId: String) = command(
        run = { api.assign(incidentId, brigadistId) },
        onConflict = { code ->
            // 4a: el brigadista dejó de estar disponible: se refresca la lista (RNF-05).
            if (code == ProblemCode.BRIGADIST_UNAVAILABLE) loadCandidates() else _state.update { it.copy(candidates = null) }
        },
        onSuccess = { _state.update { it.copy(candidates = null) } },
    )

    // ── Cerrar (CU-08) y cancelar (CU-07) ──────────────────────────────────

    fun close(note: String) = command(run = { api.changeStage(incidentId, StageCommand.close(note)) })

    fun cancel(reason: String) {
        if (reason.isBlank()) {
            _state.update { it.copy(actionError = "Escribe el motivo de la cancelación.") }
            return
        }
        command(run = { api.changeStage(incidentId, StageCommand.cancel(reason)) })
    }

    // ── Editar (CU-06) ─────────────────────────────────────────────────────

    /**
     * Envía solo lo que cambió, con la versión que se está viendo: si otro administrador
     * lo cambió antes, el servidor responde VERSION_MISMATCH y se recargan los datos nuevos.
     */
    fun edit(description: String, priority: PriorityCode) {
        val detail = _state.value.detail ?: return
        val text = description.trim()
        if (text.isEmpty()) {
            _state.update { it.copy(actionError = "La descripción no puede quedar vacía.") }
            return
        }
        val newText = text.takeIf { it != detail.description }
        val newPriority = priority.takeIf { it != detail.priorityCode }
        if (newText == null && newPriority == null) {
            _state.update { it.copy(actionError = "No hay cambios que guardar.") }
            return
        }
        val update = IncidentUpdate(description = newText, priorityCode = newPriority, expectedVersion = detail.version)
        request(run = { api.updateIncident(incidentId, update) }, apply = { state, updated -> state.copy(detail = updated) })
    }

    // ── Nota (bitácora) ───────────────────────────────────────────────────

    /** Id de la nota en curso: se reutiliza al reintentar para no duplicarla (P-02). */
    private var noteId: String = UUID.randomUUID().toString()

    fun addNote(text: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) {
            _state.update { it.copy(actionError = "Escribe la nota.") }
            return
        }
        val id = noteId
        request(
            run = { api.addNote(incidentId, NoteCreate(id, trimmed)) },
            apply = { state, _ -> state },
            onSuccess = { noteId = UUID.randomUUID().toString() },
        )
    }

    // ── Atender apoyo (CU-09) ─────────────────────────────────────────────

    /** Simulación: atender solo registra que la coordinación lo gestionó; no contacta a nadie. */
    fun resolveSupport(supportRequestId: String, note: String) = request(
        run = { api.resolveSupport(supportRequestId, note) },
        apply = { state, resolved ->
            val detail = state.detail ?: return@request state
            state.copy(detail = detail.copy(supportRequests = detail.supportRequests.map { if (it.id == resolved.id) resolved else it }))
        },
    )

    fun dismissActionError() = _state.update { it.copy(actionError = null) }

    private fun command(
        run: suspend () -> ApiResult<CommandResult>,
        onConflict: (ProblemCode?) -> Unit = {},
        onSuccess: () -> Unit = {},
    ) = request(run = run, apply = { state, result -> state.copy(detail = result.incident) }, onConflict = onConflict, onSuccess = onSuccess)

    /**
     * Ejecuta un comando. Si el servidor lo rechaza por conflicto (otro cambio llegó
     * antes), se muestra el motivo y se recarga el detalle para ver el estado real.
     * Al terminar bien, [done] cambia: la pantalla cierra el diálogo que lo pidió.
     */
    private fun <T> request(
        run: suspend () -> ApiResult<T>,
        apply: (DetailUiState, T) -> DetailUiState,
        onConflict: (ProblemCode?) -> Unit = {},
        onSuccess: () -> Unit = {},
    ) {
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, actionError = null) }
        scope.launch {
            when (val result = run()) {
                is ApiResult.Success -> {
                    _state.update { apply(it, result.value).copy(busy = false, done = it.done + 1) }
                    onSuccess()
                    reload() // la bitácora nueva
                }
                is ApiResult.Failure -> {
                    _state.update { it.copy(busy = false, actionError = describe(result.error)) }
                    val server = result.error as? ApiError.Server
                    if (server != null && server.problem.status == 409) {
                        onConflict(server.code)
                        reload()
                    }
                }
            }
        }
    }
}
