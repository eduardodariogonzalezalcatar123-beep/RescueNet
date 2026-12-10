package com.rescuenet.mobile.ui.alerts

import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.RtIncidentChange
import com.rescuenet.core.model.RtIncidentChanged
import com.rescuenet.core.model.RtIncidentRegistered
import com.rescuenet.core.model.RtSupportEvent
import com.rescuenet.core.model.SupportStatus
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.ui.common.CatalogLabels
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Las cuatro alertas del smartphone (E7 §4, H7-C) con eventos reales del servidor. */
class PhoneAlertsTest {
    private val labels = CatalogLabels(RescueNetJson.decodeFromString(Catalogs.serializer(), fixture("catalogs")))
    private val registered = RescueNetJson.decodeFromString(RtIncidentRegistered.serializer(), fixture("rt.incident-registered")) // alta
    private val upgraded = RescueNetJson.decodeFromString(RtIncidentChanged.serializer(), fixture("rt.incident-changed.updated")) // alta → crítica
    private val requested = RescueNetJson.decodeFromString(RtSupportEvent.serializer(), fixture("rt.support-requested"))

    @Test
    fun aNewIncidentAlertsOnlyIfCritical() {
        assertNull(alertOf(registered, labels))
        val critical = registered.copy(incident = registered.incident.copy(priorityCode = PriorityCode.CRITICAL))
        val alert = alertOf(critical, labels)!!
        assertEquals("Incidente crítico nuevo: INC-000001", alert.title)
        assertEquals(registered.incident.id, alert.incidentId)
    }

    @Test
    fun anUpgradeToCriticalAlertsWithThePreviousPriority() {
        val alert = alertOf(upgraded, labels)!!
        assertEquals("INC-000001 subió a crítico", alert.title)
        assertEquals("Antes: alta. Simulación.", alert.text)
        // Ya era crítico, o cambió otra cosa: no hay alerta.
        assertNull(alertOf(upgraded.copy(previousPriorityCode = PriorityCode.CRITICAL), labels))
        assertNull(alertOf(upgraded.copy(previousPriorityCode = null), labels))
        assertNull(alertOf(upgraded.copy(incident = upgraded.incident.copy(priorityCode = PriorityCode.HIGH), previousPriorityCode = PriorityCode.LOW), labels))
        assertNull(alertOf(upgraded.copy(change = RtIncidentChange.ACCEPTED), labels))
    }

    @Test
    fun aRejectionAndASupportRequestAlert() {
        val rejected = alertOf(upgraded.copy(change = RtIncidentChange.REJECTED, previousPriorityCode = null), labels)!!
        assertEquals("Misión rechazada: INC-000001", rejected.title)
        val support = alertOf(requested, labels)!!
        assertEquals("Apoyo solicitado: INC-000001", support.title)
        assertEquals("B-01 pide médico. Simulación: no se contacta a nadie.", support.text)
        // Atendida: no es una alerta.
        assertNull(alertOf(requested.copy(supportRequest = requested.supportRequest.copy(status = SupportStatus.RESOLVED)), labels))
    }

    @Test
    fun aRepeatedEventDoesNotRepeatTheAlert() {
        val posted = mutableListOf<PhoneAlert>()
        val alerts = PhoneAlerts({ labels }, { posted += it })
        alerts.onEvent(upgraded)
        alerts.onEvent(upgraded) // tras reconectar, el mismo evento otra vez
        alerts.onEvent(requested)
        alerts.onEvent(registered) // no es alerta
        assertEquals(listOf("critical-up", "support"), posted.map { it.key.substringBefore(':') })
    }
}
