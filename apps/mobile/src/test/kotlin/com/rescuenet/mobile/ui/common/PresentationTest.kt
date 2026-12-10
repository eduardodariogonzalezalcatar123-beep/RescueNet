package com.rescuenet.mobile.ui.common

import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.IncidentEventList
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.Stage
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.ui.detail.describeActor
import com.rescuenet.mobile.ui.detail.describeEvent
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class FormatTest {
    @Test
    fun elapsedTimeForTimers() {
        assertEquals("45 s", formatElapsed(45))
        assertEquals("12 min", formatElapsed(12 * 60 + 30))
        assertEquals("1 h 05 min", formatElapsed(3_600 + 5 * 60))
    }

    @Test
    fun attentionDurations() {
        assertEquals("—", formatDuration(null))
        assertEquals("0 s", formatDuration(0))
        assertEquals("2 min 05 s", formatDuration(125))
        assertEquals("2 h 00 min", formatDuration(7_200))
    }

    @Test
    fun timersUseServerTimeAndNeverGoNegative() {
        val now = Instant.parse("2026-12-09T12:01:30Z")
        assertEquals(90, secondsSince("2026-12-09T12:00:00.000Z", now))
        assertEquals(0, secondsSince("2026-12-09T13:00:00.000Z", now))
        assertEquals(0, secondsSince("no es una fecha", now))
    }

    @Test
    fun timesAreShownInThePhoneZone() {
        assertEquals("06:00:24", formatTime("2026-12-09T12:00:24.000Z", ZoneId.of("America/Mexico_City")))
        assertEquals("09/12 06:00", formatDateTime("2026-12-09T12:00:24.000Z", ZoneId.of("America/Mexico_City")))
    }
}

class LabelsTest {
    private val catalogs = RescueNetJson.decodeFromString(Catalogs.serializer(), fixture("catalogs"))

    @Test
    fun labelsComeFromTheServerCatalog() {
        val labels = CatalogLabels(catalogs)
        val critical = catalogs.priorityLevels.first { it.code == PriorityCode.CRITICAL }
        assertEquals(critical.label, labels.priority(PriorityCode.CRITICAL))
        assertEquals(catalogs.incidentTypes.first { it.code == "FIRE" }.label, labels.type("FIRE"))
        assertEquals(0xFF000000 or critical.colorHex.removePrefix("#").toLong(16), labels.priorityColor(PriorityCode.CRITICAL).value.toLong() ushr 32 or 0)
    }

    @Test
    fun withoutCatalogThereAreReadableDefaults() {
        val labels = CatalogLabels(null)
        assertEquals("En camino", labels.stage(Stage.EN_ROUTE))
        assertEquals("Crítica", labels.priority(PriorityCode.CRITICAL))
        assertEquals("CODIGO_NUEVO", labels.type("CODIGO_NUEVO"))
    }
}

class EventDescriptionsTest {
    private val labels = CatalogLabels(RescueNetJson.decodeFromString(Catalogs.serializer(), fixture("catalogs")))
    private val events = RescueNetJson.decodeFromString(IncidentEventList.serializer(), fixture("incident-events.closed")).items

    @Test
    fun theEventLogReadsInPlainSpanish() {
        val lines = events.map { describeEvent(it, labels) }
        assertEquals("Incidente registrado", lines[0])
        assertEquals("Asignado a B-01", lines[1])
        assertEquals("Editado: prioridad ${labels.priority(PriorityCode.HIGH)} → ${labels.priority(PriorityCode.CRITICAL)}", lines[2])
        assertEquals("Misión aceptada", lines[3])
        assertEquals("${labels.stage(Stage.ACCEPTED)} → ${labels.stage(Stage.EN_ROUTE)}", lines[4])
        assertEquals("Solicitó apoyo: ${labels.supportType("MEDICAL")}", lines[7])
        assertEquals("Apoyo atendido: Simulación: se coordinó por radio", lines[8])
        assertEquals("Nota: Simulación: se solicitó ventilar el área", lines[9])
        assertEquals("Incidente cerrado: Simulación: sin lesionados", lines[10])
    }

    @Test
    fun theActorSaysWhoAndFromWhichDevice() {
        assertEquals("Coordinación (ejemplo), smartphone", describeActor(events[0]))
        assertEquals("Brigadista B-01, reloj", describeActor(events[3]))
    }
}
