package com.rescuenet.core.sync

import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.RtSupportEvent
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.SupportStatus
import com.rescuenet.core.model.SupportType
import com.rescuenet.core.model.SupportRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Reglas de orden de E7 §5: los eventos viejos, repetidos o desordenados son inofensivos. */
class OperationsStateTest {
    private val incidentId = Samples.registered.incident.id

    @Test
    fun snapshotLoadsActiveIncidentsAndBrigadists() {
        val state = OperationsState.fromSnapshot(Samples.snapshot)
        assertEquals(Samples.snapshot.incidents.size, state.incidents.size)
        assertEquals(Samples.snapshot.brigadists.size, state.brigadists.size)
    }

    @Test
    fun appliesOnlyNewerIncidentVersions() {
        val state = OperationsState.EMPTY.apply(Samples.incidentEvent(version = 3, stage = Stage.ACCEPTED))
        assertSame("versión igual: se descarta", state, state.apply(Samples.incidentEvent(version = 3, stage = Stage.EN_ROUTE)))
        assertSame("versión menor: se descarta", state, state.apply(Samples.incidentEvent(version = 2, stage = Stage.ASSIGNED)))
        val newer = state.apply(Samples.incidentEvent(version = 4, stage = Stage.EN_ROUTE))
        assertEquals(Stage.EN_ROUTE, newer.incidents.getValue(incidentId).stage)
    }

    @Test
    fun closedIncidentLeavesAndOldEventsCannotBringItBack() {
        val active = OperationsState.EMPTY.apply(Samples.incidentEvent(version = 5, stage = Stage.ON_SITE))
        val closed = active.apply(Samples.incidentEvent(version = 7, stage = Stage.CLOSED))
        assertFalse(incidentId in closed.incidents)
        assertSame(closed, closed.apply(Samples.incidentEvent(version = 6, stage = Stage.CONTROLLED)))
        assertEquals(7, closed.versionOf(incidentId))
    }

    @Test
    fun snapshotKeepsKnownVersionsOfIncidentsItNoLongerHas() {
        // El incidente se cerró mientras el teléfono estaba desconectado: la foto ya no lo trae.
        val before = OperationsState.EMPTY.apply(Samples.incidentEvent(version = 5, stage = Stage.ON_SITE))
        val after = OperationsState.fromSnapshot(Samples.emptySnapshot(), previous = before)
        assertTrue(after.incidents.isEmpty())
        assertSame("un evento viejo no lo hace reaparecer", after, after.apply(Samples.incidentEvent(version = 4, stage = Stage.EN_ROUTE)))
    }

    @Test
    fun brigadistVersionAndLocationRules() {
        val base = Samples.brigadistChanged
        val state = OperationsState.EMPTY.apply(base)
        val brigadist = state.brigadists.getValue(base.brigadist.id)
        assertSame("misma versión", state, state.apply(base))

        // La ubicación se ordena por receivedAt, no por versión.
        val newer = Samples.location.copy(
            brigadistId = brigadist.id,
            lastLocation = Samples.location.lastLocation.copy(latitude = 19.5, receivedAt = "2030-01-01T00:00:00.000Z"),
        )
        val moved = state.apply(newer)
        assertEquals(19.5, moved.brigadists.getValue(brigadist.id).lastLocation!!.latitude, 0.0)
        val older = newer.copy(lastLocation = newer.lastLocation.copy(latitude = 1.0, receivedAt = "2020-01-01T00:00:00.000Z"))
        assertSame("ubicación más vieja", moved, moved.apply(older))

        // Un cambio de disponibilidad con una ubicación más vieja conserva la más reciente.
        val availability = base.copy(brigadist = brigadist.copy(version = brigadist.version + 1, lastLocation = older.lastLocation))
        val afterAvailability = moved.apply(availability)
        assertEquals(19.5, afterAvailability.brigadists.getValue(brigadist.id).lastLocation!!.latitude, 0.0)
        assertEquals(brigadist.version + 1, afterAvailability.brigadists.getValue(brigadist.id).version)
    }

    @Test
    fun resolvedSupportNeverReturnsToPending() {
        val request = SupportRequest(
            id = "s-1", incidentId = incidentId, brigadist = Samples.assigned.incident.assignedBrigadist!!,
            supportType = SupportType.MEDICAL, status = SupportStatus.PENDING, createdAt = "2026-12-09T12:00:00.000Z",
        )
        val pending = OperationsState.EMPTY.apply(RtSupportEvent("2026-12-09T12:00:00.000Z", request))
        assertTrue("s-1" in pending.pendingSupport)
        val resolved = pending.apply(RtSupportEvent("2026-12-09T12:00:01.000Z", request.copy(status = SupportStatus.RESOLVED)))
        assertFalse("s-1" in resolved.pendingSupport)
        assertSame(resolved, resolved.apply(RtSupportEvent("2026-12-09T12:00:02.000Z", request)))
    }

    @Test
    fun listIsSortedByPriorityThenAgeThenId() {
        val base = Samples.registered.incident
        val state = listOf(
            base.copy(id = "a", priorityCode = PriorityCode.LOW, createdAt = "2026-12-09T10:00:00.000Z"),
            base.copy(id = "b", priorityCode = PriorityCode.CRITICAL, createdAt = "2026-12-09T11:00:00.000Z"),
            base.copy(id = "c", priorityCode = PriorityCode.CRITICAL, createdAt = "2026-12-09T10:30:00.000Z"),
            base.copy(id = "d", priorityCode = PriorityCode.HIGH, createdAt = "2026-12-09T09:00:00.000Z"),
        ).fold(OperationsState.EMPTY) { acc, incident -> acc.apply(Samples.registered.copy(incident = incident)) }
        assertEquals(listOf("c", "b", "d", "a"), state.sortedIncidents.map { it.id })
    }

    @Test
    fun missionEventsDoNotChangeOperations() {
        val state = OperationsState.fromSnapshot(Samples.snapshot)
        val mission = com.rescuenet.core.model.RtMissionEnded(
            "2026-12-09T12:00:00.000Z", "a", incidentId, "INC-000001",
            com.rescuenet.core.model.RtMissionEndReason.CLOSED, 9, Samples.brigadistChanged.brigadist,
        )
        assertSame(state, state.apply(mission))
        assertNull(OperationsState.newerLocation(null, null))
    }
}

class ServerClockTest {
    @Test
    fun correctsTheLocalClockWithServerTime() {
        var local = 1_000_000L
        val clock = ServerClock { local }
        // El servidor va 90 s adelantado respecto al teléfono.
        clock.update("1970-01-01T00:18:10.000Z", receivedAtMillis = 1_000_000L)
        assertEquals(90_000L, clock.offsetMillis)
        assertEquals(1_090_000L, clock.now().toEpochMilli())

        local += 30_000
        assertEquals("30 s desde la marca del servidor", 30, clock.secondsSince("1970-01-01T00:18:10.000Z"))
        assertEquals("nunca negativo", 0, clock.secondsSince("2030-01-01T00:00:00.000Z"))
    }

    @Test
    fun ignoresUnreadableTimes() {
        val clock = ServerClock { 0 }
        clock.update("no es una fecha", receivedAtMillis = 0)
        assertEquals(0, clock.offsetMillis)
        assertEquals(0, clock.secondsSince("tampoco"))
    }
}
