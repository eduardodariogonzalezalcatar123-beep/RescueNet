package com.rescuenet.core.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Los tipos de Kotlin leen los ejemplos reales del servidor (R-06, decisión H4-D).
 *
 * Los ejemplos los genera `npm run fixtures:generate` y se validan con Zod en
 * shared/fixtures/fixtures.test.ts. Si un contrato cambia, al regenerarlos fallan
 * estas pruebas hasta actualizar los tipos de este módulo.
 */
class FixturesTest {
    private val dir = File(System.getProperty("rescuenet.fixturesDir") ?: error("Falta rescuenet.fixturesDir"))

    /** Cada ejemplo de shared/fixtures/schemas.ts con su tipo de Kotlin. */
    private val types: Map<String, KSerializer<*>> = mapOf(
        "health" to HealthResponse.serializer(),
        "session-grant.admin" to SessionGrant.serializer(),
        "session-grant.watch" to SessionGrant.serializer(),
        "principal.admin" to Principal.serializer(),
        "catalogs" to Catalogs.serializer(),
        "problem.validation-failed" to Problem.serializer(),
        "problem.invalid-transition" to Problem.serializer(),
        "pairing-created" to PairingCreated.serializer(),
        "pairing-pending" to PairingPending.serializer(),
        "pairing-approved.watch" to PairingApproved.serializer(),
        "brigadist.availability" to Brigadist.serializer(),
        "brigadist-list.near" to BrigadistList.serializer(),
        "incident-detail.registered" to IncidentDetail.serializer(),
        "incident-detail.closed" to IncidentDetail.serializer(),
        "incident-page.active" to IncidentPage.serializer(),
        "incident-events.closed" to IncidentEventList.serializer(),
        "command-result.assigned" to CommandResult.serializer(),
        "operations-snapshot.admin" to OperationsSnapshot.serializer(),
        "operations-snapshot.display" to OperationsSnapshot.serializer(),
        "watch-snapshot.on-mission" to WatchSnapshot.serializer(),
        "support-request.pending" to SupportRequest.serializer(),
        "support-request.resolved" to SupportRequest.serializer(),
        "support-request-list.pending" to SupportRequestList.serializer(),
        "directory" to Directory.serializer(),
        "rt.incident-registered" to RealtimeEvent.INCIDENT_REGISTERED.serializer,
        "rt.incident-changed.assigned" to RealtimeEvent.INCIDENT_CHANGED.serializer,
        "rt.incident-changed.updated" to RealtimeEvent.INCIDENT_CHANGED.serializer,
        "rt.brigadist-changed" to RealtimeEvent.BRIGADIST_CHANGED.serializer,
        "rt.brigadist-location" to RealtimeEvent.BRIGADIST_LOCATION.serializer,
        "rt.mission-assigned" to RealtimeEvent.MISSION_ASSIGNED.serializer,
        "rt.mission-changed" to RealtimeEvent.MISSION_CHANGED.serializer,
        "rt.mission-ended" to RealtimeEvent.MISSION_ENDED.serializer,
        "rt.support-requested" to RealtimeEvent.SUPPORT_REQUESTED.serializer,
        "rt.support-resolved" to RealtimeEvent.SUPPORT_RESOLVED.serializer,
    )

    /**
     * Estricto: todo campo que envía el servidor debe existir en el tipo de Kotlin.
     * La app usa [RescueNetJson], que ignora campos nuevos para tolerar un servidor
     * más reciente; aquí se exige que los tipos estén completos.
     */
    private val strictJson = Json(from = RescueNetJson) { ignoreUnknownKeys = false }

    private fun <T> read(name: String, serializer: KSerializer<T>): T =
        strictJson.decodeFromString(serializer, File(dir, "$name.json").readText())

    @Test
    fun everyFixtureHasAKotlinType() {
        val files = dir.listFiles { f -> f.name.endsWith(".json") }!!.map { it.name.removeSuffix(".json") }.sorted()
        assertEquals("Ejemplo sin tipo de Kotlin, o tipo sin ejemplo", files, types.keys.sorted())
    }

    @Test
    fun everyFixtureDecodes() {
        val failures = types.mapNotNull { (name, serializer) ->
            runCatching { read(name, serializer) }.exceptionOrNull()?.let { "$name: ${it.message}" }
        }
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    @Test
    fun closedIncidentKeepsTimingsAndAssignment() {
        val detail = read("incident-detail.closed", IncidentDetail.serializer())
        assertEquals(Stage.CLOSED, detail.stage)
        assertEquals(AssignmentStatus.COMPLETED, detail.assignment?.status)
        assertTrue(Stage.CLOSED in detail.timings.stageEnteredAt)
        assertEquals("Frente a la entrada principal", detail.location.reference)
    }

    @Test
    fun eventLogDetailsStayReadable() {
        val events = read("incident-events.closed", IncidentEventList.serializer()).items
        assertEquals(EventType.INCIDENT_REGISTERED, events.first().eventType)
        val update = events.first { it.eventType == EventType.INCIDENT_UPDATED }
        assertTrue(update.details.containsKey("changes"))
    }

    @Test
    fun displaySnapshotHasNoNames() {
        val snapshot = read("operations-snapshot.display", OperationsSnapshot.serializer())
        assertTrue(snapshot.brigadists.isNotEmpty())
        snapshot.brigadists.forEach { assertNull(it.displayName) }
        snapshot.incidents.forEach { assertNull(it.assignedBrigadist?.displayName) }
    }

    @Test
    fun priorityRaiseCarriesPreviousPriority() {
        val event = read("rt.incident-changed.updated", RtIncidentChanged.serializer())
        assertEquals(RtIncidentChange.UPDATED, event.change)
        assertEquals(PriorityCode.HIGH, event.previousPriorityCode)
        assertEquals(PriorityCode.CRITICAL, event.incident.priorityCode)
    }

    @Test
    fun conflictCarriesCurrentIncident() {
        val problem = read("problem.invalid-transition", Problem.serializer())
        assertEquals(ProblemCode.INVALID_TRANSITION, problem.code)
        val current = strictJson.decodeFromJsonElement(IncidentDetail.serializer(), problem.current!!)
        assertEquals(Stage.ACCEPTED, current.stage)
    }

    @Test
    fun everyRealtimeEventNameIsKnown() {
        assertEquals(RealtimeEvent.MISSION_ENDED, RealtimeEvent.fromWireName("mission.ended"))
        assertNull(RealtimeEvent.fromWireName("vt.tick"))
        assertEquals(9, RealtimeEvent.entries.size)
    }
}

/**
 * Los cuerpos que el teléfono envía. El servidor los valida con esquemas estrictos:
 * un campo desconocido o un `null` donde no se admite es un 400.
 */
class RequestEncodingTest {
    private fun <T> json(serializer: KSerializer<T>, value: T) = RescueNetJson.encodeToString(serializer, value)

    @Test
    fun incidentCreateOmitsEmptyReference() {
        val body = IncidentCreate(
            id = "6f1c2a4e-9b7d-4e21-8a3f-0c5d7e9b1a24", typeCode = "FIRE", priorityCode = PriorityCode.HIGH,
            description = "Humo", location = IncidentLocation(19.43, -99.13),
        )
        assertEquals(
            """{"id":"6f1c2a4e-9b7d-4e21-8a3f-0c5d7e9b1a24","typeCode":"FIRE","priorityCode":"HIGH","description":"Humo","location":{"latitude":19.43,"longitude":-99.13}}""",
            json(IncidentCreate.serializer(), body),
        )
    }

    @Test
    fun stageCommandsMatchTheDiscriminatedUnion() {
        val encode = { command: StageCommand -> json(StageCommand.serializer(), command) }
        assertEquals("""{"target":"ACCEPTED"}""", encode(StageCommand.accept()))
        assertEquals("""{"target":"REJECTED","reason":"TOO_FAR"}""", encode(StageCommand.reject(RejectionReason.TOO_FAR)))
        assertEquals("""{"target":"CLOSED"}""", encode(StageCommand.close("  ")))
        assertEquals("""{"target":"CLOSED","note":"Sin lesionados"}""", encode(StageCommand.close("Sin lesionados")))
        assertEquals("""{"target":"CANCELLED","reason":"Duplicado"}""", encode(StageCommand.cancel(" Duplicado ")))
    }

    @Test(expected = IllegalArgumentException::class)
    fun cancelWithoutReasonIsRejected() {
        StageCommand.cancel("   ")
    }

    @Test
    fun incidentUpdateSendsOnlyChangedFields() {
        assertEquals(
            """{"priorityCode":"CRITICAL"}""",
            json(IncidentUpdate.serializer(), IncidentUpdate(priorityCode = PriorityCode.CRITICAL)),
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun emptyIncidentUpdateIsRejected() {
        IncidentUpdate()
    }

    @Test
    fun pairingApprovalForTvOmitsBrigadist() {
        assertEquals("""{"code":"123456"}""", json(PairingApproveRequest.serializer(), PairingApproveRequest("123456")))
    }
}
