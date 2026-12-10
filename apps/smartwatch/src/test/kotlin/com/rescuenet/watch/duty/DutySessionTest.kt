package com.rescuenet.watch.duty

import com.rescuenet.core.model.LocationReport
import com.rescuenet.core.model.LocationSource
import com.rescuenet.core.model.RealtimeEvent
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.WatchMission
import com.rescuenet.core.network.ConnectionState
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.watch.FakeLocation
import com.rescuenet.watch.FakeRealtime
import com.rescuenet.watch.FakeServer
import com.rescuenet.watch.await
import com.rescuenet.watch.fixture
import com.rescuenet.watch.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.math.abs

/** La sesión de servicio del reloj (H5.4) con servidor, tiempo real y ubicación falsos. */
class DutySessionTest {
    private val server = FakeServer()
    private val scope = testScope()
    private val realtime = FakeRealtime()
    private val location = FakeLocation()
    private val alerts = CopyOnWriteArrayList<WatchMission>()
    private val criticals = CopyOnWriteArrayList<WatchMission>()
    @Volatile private var lost = false
    @Volatile private var withdrawn = 0

    /** Sin la espera de 5 s entre envíos; esa regla del servidor se prueba en el backend. */
    private val intervals = LocationIntervals(minGapMillis = 0)

    private val duty = DutySession(
        scope = scope,
        api = RescueNetApi(server.url) { "token-del-reloj" },
        realtime = realtime,
        location = location,
        onNewMission = { alerts += it },
        onSessionLost = { lost = true },
        onBecameCritical = { criticals += it },
        onAlertWithdrawn = { withdrawn++ },
        intervals = intervals,
    )

    @After
    fun tearDown() {
        duty.stop()
        scope.cancel()
        server.close()
    }

    private fun snapshot(availability: String = "AVAILABLE", withMission: Boolean = false): String {
        val base = fixture("watch-snapshot.on-mission").replace("\"availability\": \"ON_MISSION\"", "\"availability\": \"$availability\"")
        return if (withMission) base else base.replace(Regex("\"mission\": \\{[\\s\\S]*\\}\\s*\\}\\s*$"), "\"mission\": null }")
    }

    private fun sentReports() = server.requestsTo("/me/location").map { RescueNetJson.decodeFromString(LocationReport.serializer(), it.body) }

    private suspend fun awaitReports(what: String, count: Int) = withTimeout(5_000) {
        while (server.requestsTo("/me/location").size < count) delay(10)
    }.let { sentReports() }.also { assertTrue(what, it.size >= count) }

    private var fixClock = System.currentTimeMillis()

    /** Un punto nuevo de la fuente, un segundo posterior al anterior. */
    private fun fix(latitude: Double) = LocationFix(latitude, -99.1332, 8.0, LocationSource.GPS, fixClock).also { fixClock += 1_000 }

    @Test
    fun sendsLocationWithServerTimeAndSpeedsUpWithAMission() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot())
        server.reply("POST", "/me/location", 204 to "")
        location.latest.value = fix(19.43)
        duty.start()

        // Disponible: un punto, con la hora corregida al reloj del servidor (la foto dice 12:00:12).
        val first = awaitReports("primer punto", 1).first()
        val skew = abs(Instant.parse(first.recordedAt).toEpochMilli() - Instant.parse("2026-12-09T12:00:12.000Z").toEpochMilli())
        assertTrue("hora corregida con el desfase (diferencia $skew ms)", skew < 2_000)
        assertEquals(listOf("DISPONIBLE"), location.modes)

        // Llega una misión: aviso y la fuente pasa a su ritmo de misión; cada punto nuevo se envía.
        realtime.emit(RealtimeEvent.MISSION_ASSIGNED, fixture("rt.mission-assigned"))
        duty.view.await("con misión") { it.data?.mission != null }
        withTimeout(5_000) { while (location.modes.size < 2) delay(10) }
        assertEquals(listOf("DISPONIBLE", "MISION"), location.modes)
        for (latitude in listOf(19.431, 19.432, 19.433)) {
            location.latest.value = fix(latitude)
            awaitReports("punto $latitude", sentReports().size + 1)
        }
        assertEquals(listOf(19.43, 19.431, 19.432, 19.433), sentReports().map { it.latitude })
        assertEquals(1, alerts.size)
        assertEquals("Bearer token-del-reloj", server.requestsTo("/me/location").last().authorization)
    }

    /** La misión del ejemplo (alta, versión 2) con otra prioridad y versión. */
    private fun missionChange(priority: String, version: Int) = fixture("rt.mission-changed")
        .replace("\"change\": \"ACCEPTED\"", "\"change\": \"UPDATED\"")
        .replace("\"priorityCode\": \"CRITICAL\"", "\"priorityCode\": \"$priority\"")
        .replace("\"version\": 4", "\"version\": $version")

    @Test
    fun vibratesOnceWhenTheMissionBecomesCritical() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot())
        server.reply("POST", "/me/location", 204 to "")
        duty.start()
        duty.view.await("en vivo") { it.data != null }
        realtime.emit(RealtimeEvent.MISSION_ASSIGNED, fixture("rt.mission-assigned")) // prioridad alta
        duty.view.await("asignada") { it.data?.mission != null }
        assertTrue("una misión nueva no es una subida", criticals.isEmpty())

        realtime.emit(RealtimeEvent.MISSION_CHANGED, missionChange("CRITICAL", 3))
        duty.view.await("crítica") { it.data?.mission?.priorityCode?.name == "CRITICAL" }
        withTimeout(5_000) { while (criticals.isEmpty()) delay(10) }

        // Otro cambio que la mantiene crítica (aceptar): no vuelve a vibrar.
        realtime.emit(RealtimeEvent.MISSION_CHANGED, missionChange("CRITICAL", 4).replace("\"change\": \"UPDATED\"", "\"change\": \"ACCEPTED\""))
        duty.view.await("versión 4") { it.data?.mission?.version == 4 }
        delay(100)
        assertEquals(1, criticals.size)
        assertEquals("CRITICAL", criticals.single().priorityCode.name)
    }

    @Test
    fun aMissionThatArrivesCriticalOnlyGetsTheNewMissionAlert() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot())
        server.reply("POST", "/me/location", 204 to "")
        duty.start()
        duty.view.await("en vivo") { it.data != null }
        realtime.emit(RealtimeEvent.MISSION_ASSIGNED, fixture("rt.mission-assigned").replace("\"priorityCode\": \"HIGH\"", "\"priorityCode\": \"CRITICAL\""))
        duty.view.await("asignada") { it.data?.mission != null }
        delay(100)
        assertEquals(1, alerts.size)
        assertTrue(criticals.isEmpty())
    }

    @Test
    fun alertsOncePerAssignmentEvenIfItChangesOrResyncs() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot())
        server.reply("POST", "/me/location", 204 to "")
        duty.start()
        duty.view.await("en vivo") { it.data != null }
        realtime.emit(RealtimeEvent.MISSION_ASSIGNED, fixture("rt.mission-assigned"))
        duty.view.await("asignada") { it.data?.mission != null }

        // El administrador corrige la descripción antes de que la acepte: sigue ASSIGNED, versión 3.
        val updated = fixture("rt.mission-changed")
            .replace("\"change\": \"ACCEPTED\"", "\"change\": \"UPDATED\"")
            .replace("\"stage\": \"ACCEPTED\"", "\"stage\": \"ASSIGNED\"")
            .replace("\"version\": 4", "\"version\": 3")
            .replace(Regex("\"description\": \"[^\"]*\""), "\"description\": \"Simulación: descripción corregida\"")
        realtime.emit(RealtimeEvent.MISSION_CHANGED, updated)
        duty.view.await("corregida") { it.data?.mission?.description == "Simulación: descripción corregida" }

        // Se corta la conexión y, al volver, la foto trae la misma asignación todavía sin aceptar.
        realtime.state.value = ConnectionState.Disconnected("transport close")
        duty.view.await("sin conexión") { it.status is com.rescuenet.core.sync.SyncStatus.Offline }
        val current = snapshot("ON_MISSION", withMission = true).replace("\"version\": 2,", "\"version\": 3,")
        server.reply("GET", "/me/mission", 200 to current)
        realtime.state.value = ConnectionState.Connected
        duty.view.await("resincronizada") { it.status == com.rescuenet.core.sync.SyncStatus.Live && it.data?.mission?.version == 3 }
        delay(100)
        assertEquals("un solo aviso por asignación", 1, alerts.size)
    }

    @Test
    fun theAlertIsWithdrawnOnceTheMissionNoLongerWaits() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot())
        server.reply("POST", "/me/location", 204 to "")
        duty.start()
        duty.view.await("en vivo") { it.data != null }
        realtime.emit(RealtimeEvent.MISSION_ASSIGNED, fixture("rt.mission-assigned"))
        duty.view.await("asignada") { it.data?.mission != null }
        delay(100)
        assertEquals("mientras espera respuesta, el aviso sigue", 0, withdrawn)

        realtime.emit(RealtimeEvent.MISSION_CHANGED, fixture("rt.mission-changed"))
        duty.view.await("versión 4") { it.data?.mission?.version == 4 }
        delay(100)
        assertEquals(1, withdrawn)
        assertEquals("se avisó una vez", 1, alerts.size)
    }

    @Test
    fun aFixIsSentOnceAndNeverAnOlderOne() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot())
        server.reply("POST", "/me/location", 204 to "")
        val first = fix(19.43)
        location.latest.value = first
        duty.start()
        awaitReports("primer punto", 1)

        // La fuente no ha entregado nada nuevo: no se repite el mismo punto (hallazgo de H5.6).
        delay(300)
        assertEquals(1, sentReports().size)
        // Un punto anterior al enviado (p. ej. el de getCurrentLocation llegando tarde) tampoco.
        location.latest.value = first.copy(latitude = 19.40, deviceTimeMillis = first.deviceTimeMillis - 5_000)
        delay(200)
        assertEquals(1, sentReports().size)
        location.latest.value = fix(19.44)
        assertEquals(listOf(19.43, 19.44), awaitReports("punto nuevo", 2).map { it.latitude })
    }

    @Test
    fun offDutySendsNothing() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot("OFF_DUTY"))
        server.reply("POST", "/me/location", 204 to "")
        location.latest.value = fix(19.43)
        duty.start()
        duty.view.await("foto") { it.data != null }
        delay(500)
        assertTrue(server.requestsTo("/me/location").isEmpty())
        assertTrue(location.modes.isEmpty())
    }

    @Test
    fun aRevokedSessionStopsTheService() = runBlocking {
        server.reply("GET", "/me/mission", 401 to FakeServer.UNAUTHENTICATED)
        duty.start()
        withTimeout(5_000) { while (!lost) delay(10) }
        Unit
    }

    @Test
    fun ongoingStatusTextSummarizesTheState() = runBlocking {
        server.reply("GET", "/me/mission", 200 to snapshot("ON_MISSION", withMission = true))
        server.reply("POST", "/me/location", 204 to "")
        duty.start()
        val view = duty.view.await("con misión") { it.data?.mission != null }
        assertEquals("INC-000001 · Asignada", DutyService.statusText(view))
    }
}
