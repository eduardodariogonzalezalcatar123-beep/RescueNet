package com.rescuenet.core.sync

import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.IncidentSummary
import com.rescuenet.core.model.LastLocation
import com.rescuenet.core.model.OperationsSnapshot
import com.rescuenet.core.model.RtBrigadistChanged
import com.rescuenet.core.model.RtBrigadistLocation
import com.rescuenet.core.model.RtIncidentChanged
import com.rescuenet.core.model.RtIncidentRegistered
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.model.RtSupportEvent
import com.rescuenet.core.model.SupportRequest
import com.rescuenet.core.model.SupportStatus

/**
 * La operación tal como la ven el smartphone y la TV: incidentes activos,
 * brigadistas y solicitudes de apoyo pendientes (ADR-002).
 *
 * Es inmutable: [apply] devuelve un estado nuevo, o el mismo si el evento es más
 * viejo que lo que ya se conoce (reglas de orden de E7 §5). Así los eventos
 * duplicados o desordenados son inofensivos (E7 §6).
 */
data class OperationsState(
    /** Solo activos (E1 §4); los cerrados y cancelados salen de aquí. */
    val incidents: Map<String, IncidentSummary>,
    val brigadists: Map<String, Brigadist>,
    val pendingSupport: Map<String, SupportRequest>,
    /** Última versión conocida de cada incidente, también de los que ya salieron. */
    private val incidentVersions: Map<String, Int>,
    /** Solicitudes ya atendidas: RESOLVED nunca vuelve a PENDING. */
    private val resolvedSupport: Set<String>,
) {
    /** Orden de la lista (CU-03), el mismo del servidor: prioridad, antigüedad, id. */
    val sortedIncidents: List<IncidentSummary>
        get() = incidents.values.sortedWith(
            compareByDescending<IncidentSummary> { it.priorityCode.ordinal }
                .thenBy { ServerClock.parseOrNull(it.createdAt) }
                .thenBy { it.id },
        )

    fun versionOf(incidentId: String): Int? = incidentVersions[incidentId]

    /** Aplica un evento con las reglas de E7 §5. Los eventos de misión no afectan a esta vista. */
    fun apply(payload: RtPayload): OperationsState = when (payload) {
        is RtIncidentRegistered -> withIncident(payload.incident)
        is RtIncidentChanged -> withIncident(payload.incident)
        is RtBrigadistChanged -> withBrigadist(payload.brigadist)
        is RtBrigadistLocation -> withLocation(payload)
        is RtSupportEvent -> withSupport(payload.supportRequest)
        else -> this
    }

    private fun withIncident(incident: IncidentSummary): OperationsState {
        val known = incidentVersions[incident.id]
        if (known != null && incident.version <= known) return this
        return copy(
            incidents = if (incident.stage.isActive) incidents + (incident.id to incident) else incidents - incident.id,
            incidentVersions = incidentVersions + (incident.id to incident.version),
        )
    }

    private fun withBrigadist(brigadist: Brigadist): OperationsState {
        val known = brigadists[brigadist.id]
        if (known != null && brigadist.version <= known.version) return this
        // Si la carga trae una ubicación más vieja que la conocida, se conserva la conocida.
        val location = newerLocation(known?.lastLocation, brigadist.lastLocation)
        return copy(brigadists = brigadists + (brigadist.id to brigadist.copy(lastLocation = location)))
    }

    private fun withLocation(event: RtBrigadistLocation): OperationsState {
        val known = brigadists[event.brigadistId] ?: return this
        val location = newerLocation(known.lastLocation, event.lastLocation)
        if (location === known.lastLocation) return this
        return copy(brigadists = brigadists + (known.id to known.copy(lastLocation = location)))
    }

    private fun withSupport(request: SupportRequest): OperationsState {
        if (request.id in resolvedSupport) return this
        return if (request.status == SupportStatus.RESOLVED) {
            copy(pendingSupport = pendingSupport - request.id, resolvedSupport = resolvedSupport + request.id)
        } else {
            copy(pendingSupport = pendingSupport + (request.id to request))
        }
    }

    companion object {
        val EMPTY = OperationsState(emptyMap(), emptyMap(), emptyMap(), emptyMap(), emptySet())

        /**
         * Estado a partir de la foto inicial. Conserva las versiones ya conocidas de
         * incidentes que la foto no trae (cerrados mientras tanto): un evento viejo
         * de esos incidentes no los hará reaparecer.
         */
        fun fromSnapshot(snapshot: OperationsSnapshot, previous: OperationsState = EMPTY): OperationsState =
            OperationsState(
                incidents = snapshot.incidents.associateBy { it.id },
                brigadists = snapshot.brigadists.associateBy { it.id },
                pendingSupport = snapshot.pendingSupportRequests.associateBy { it.id },
                incidentVersions = previous.incidentVersions + snapshot.incidents.associate { it.id to it.version },
                resolvedSupport = previous.resolvedSupport,
            )

        /** La ubicación más reciente según `receivedAt` (hora del servidor). */
        internal fun newerLocation(known: LastLocation?, candidate: LastLocation?): LastLocation? {
            if (known == null) return candidate
            if (candidate == null) return known
            val knownAt = ServerClock.parseOrNull(known.receivedAt) ?: return candidate
            val candidateAt = ServerClock.parseOrNull(candidate.receivedAt) ?: return known
            return if (candidateAt.isAfter(knownAt)) candidate else known
        }
    }
}
