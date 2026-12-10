package com.rescuenet.core.network

import com.rescuenet.core.model.AssignRequest
import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.BrigadistList
import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.GeoPoint
import com.rescuenet.core.model.HealthResponse
import com.rescuenet.core.model.IncidentCreate
import com.rescuenet.core.model.IncidentDetail
import com.rescuenet.core.model.IncidentEvent
import com.rescuenet.core.model.IncidentEventList
import com.rescuenet.core.model.IncidentPage
import com.rescuenet.core.model.IncidentUpdate
import com.rescuenet.core.model.LoginRequest
import com.rescuenet.core.model.NoteCreate
import com.rescuenet.core.model.OperationsSnapshot
import com.rescuenet.core.model.PairingApproveRequest
import com.rescuenet.core.model.PairingApproved
import com.rescuenet.core.model.Principal
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.SessionGrant
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.StageCommand
import java.net.URLEncoder

/** Qué incidentes lista GET /incidents. */
enum class IncidentScope(val wireValue: String) { ACTIVE("active"), CLOSED("closed"), CANCELLED("cancelled"), ALL("all") }

/**
 * Los endpoints de la API /api/v1 que usa el smartphone (docs/api/openapi.yaml),
 * cada uno con su tipo. Las rutas y los cuerpos solo se escriben aquí.
 */
class RescueNetApi(private val rest: RestClient) {

    constructor(serverUrl: String, tokenProvider: () -> String? = { null }) : this(RestClient(serverUrl, tokenProvider))

    // ── Servidor y sesión (CU-01) ──────────────────────────────────────────

    suspend fun health(): ApiResult<HealthResponse> =
        rest.call<Unit, HealthResponse>(HttpMethod.GET, "/health", HealthResponse.serializer())

    suspend fun login(username: String, password: String): ApiResult<SessionGrant> =
        rest.call(HttpMethod.POST, "/auth/login", SessionGrant.serializer(), LoginRequest(username, password), LoginRequest.serializer())

    suspend fun me(): ApiResult<Principal> = rest.call<Unit, Principal>(HttpMethod.GET, "/me", Principal.serializer())

    suspend fun logout(): ApiResult<Unit> = rest.callNoContent<Unit>(HttpMethod.POST, "/auth/logout")

    /** El smartphone aprueba el código que muestra un reloj (con brigadista) o una TV (sin él). */
    suspend fun approvePairing(code: String, brigadistId: String? = null): ApiResult<PairingApproved> =
        rest.call(
            HttpMethod.POST, "/pairing/approve", PairingApproved.serializer(),
            PairingApproveRequest(code, brigadistId), PairingApproveRequest.serializer(),
        )

    // ── Operación (CU-03, CU-04, CU-S1) ────────────────────────────────────

    suspend fun catalogs(): ApiResult<Catalogs> = rest.call<Unit, Catalogs>(HttpMethod.GET, "/catalogs", Catalogs.serializer())

    suspend fun operationsSnapshot(): ApiResult<OperationsSnapshot> =
        rest.call<Unit, OperationsSnapshot>(HttpMethod.GET, "/snapshot/operations", OperationsSnapshot.serializer())

    suspend fun listIncidents(
        scope: IncidentScope = IncidentScope.ACTIVE,
        stage: Stage? = null,
        priority: PriorityCode? = null,
        cursor: String? = null,
    ): ApiResult<IncidentPage> = rest.call<Unit, IncidentPage>(
        HttpMethod.GET,
        "/incidents" + query("scope" to scope.wireValue, "stage" to stage?.name, "priority" to priority?.name, "cursor" to cursor),
        IncidentPage.serializer(),
    )

    suspend fun incident(incidentId: String): ApiResult<IncidentDetail> =
        rest.call<Unit, IncidentDetail>(HttpMethod.GET, "/incidents/${segment(incidentId)}", IncidentDetail.serializer())

    suspend fun incidentEvents(incidentId: String): ApiResult<IncidentEventList> =
        rest.call<Unit, IncidentEventList>(HttpMethod.GET, "/incidents/${segment(incidentId)}/events", IncidentEventList.serializer())

    /** Disponibles y su distancia al incidente, si se da [near] (CU-05, RF-14). */
    suspend fun brigadists(availability: Availability? = null, near: GeoPoint? = null): ApiResult<BrigadistList> =
        rest.call<Unit, BrigadistList>(
            HttpMethod.GET,
            "/brigadists" + query(
                "availability" to availability?.name,
                "nearLat" to near?.latitude?.toString(),
                "nearLon" to near?.longitude?.toString(),
            ),
            BrigadistList.serializer(),
        )

    // ── Comandos (CU-02, CU-05, CU-08) ─────────────────────────────────────
    // Todos son seguros de reintentar: el alta y las notas llevan id del cliente
    // (D-01, P-02) y los demás nombran su destino (ADR-010).

    /** 201 la primera vez; 200 si ese id ya existía con el mismo contenido. */
    suspend fun createIncident(request: IncidentCreate): ApiResult<IncidentDetail> =
        rest.call(HttpMethod.POST, "/incidents", IncidentDetail.serializer(), request, IncidentCreate.serializer())

    suspend fun updateIncident(incidentId: String, request: IncidentUpdate): ApiResult<IncidentDetail> =
        rest.call(HttpMethod.PATCH, "/incidents/${segment(incidentId)}", IncidentDetail.serializer(), request, IncidentUpdate.serializer())

    suspend fun addNote(incidentId: String, request: NoteCreate): ApiResult<IncidentEvent> =
        rest.call(HttpMethod.POST, "/incidents/${segment(incidentId)}/notes", IncidentEvent.serializer(), request, NoteCreate.serializer())

    suspend fun assign(incidentId: String, brigadistId: String): ApiResult<CommandResult> =
        rest.call(
            HttpMethod.POST, "/incidents/${segment(incidentId)}/assignment", CommandResult.serializer(),
            AssignRequest(brigadistId), AssignRequest.serializer(),
        )

    suspend fun changeStage(incidentId: String, command: StageCommand): ApiResult<CommandResult> =
        rest.call(HttpMethod.POST, "/incidents/${segment(incidentId)}/stage", CommandResult.serializer(), command, StageCommand.serializer())

    internal companion object {
        fun segment(value: String): String = URLEncoder.encode(value, Charsets.UTF_8)

        /** "?a=1&b=2" con los valores no nulos, o "" si no hay ninguno. */
        fun query(vararg params: Pair<String, String?>): String {
            val present = params.filter { it.second != null }
            if (present.isEmpty()) return ""
            return present.joinToString("&", prefix = "?") { (key, value) -> "$key=${URLEncoder.encode(value, Charsets.UTF_8)}" }
        }
    }
}
