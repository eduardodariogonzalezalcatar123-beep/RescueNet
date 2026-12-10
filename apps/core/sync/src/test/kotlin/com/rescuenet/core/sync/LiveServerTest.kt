package com.rescuenet.core.sync

import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.IncidentCreate
import com.rescuenet.core.model.IncidentDetail
import com.rescuenet.core.model.IncidentLocation
import com.rescuenet.core.model.LocationReport
import com.rescuenet.core.model.LocationSource
import com.rescuenet.core.model.PairingDeviceType
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.RtMissionEndReason
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.StageCommand
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.PairingClaim
import com.rescuenet.core.network.RealtimeClient
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * El cliente compartido contra el backend real, en la JVM y sin teléfono (H4.2).
 * Solo corre con RESCUENET_IT_SERVER (p. ej. http://192.168.1.83:3000) y
 * SEED_DEMO_PASSWORD. Deja el incidente que crea cancelado.
 */
class LiveServerTest {
    private val server: String? = System.getenv("RESCUENET_IT_SERVER")
    private val password: String? = System.getenv("SEED_DEMO_PASSWORD")

    @Test
    fun synchronizesWithTheRealServer() = runBlocking {
        assumeTrue("RESCUENET_IT_SERVER o SEED_DEMO_PASSWORD no definidos: se omite", server != null && password != null)
        var token: String? = null
        val api = RescueNetApi(server!!) { token }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

        // CU-01: un error de credenciales se distingue de un error de red.
        val wrong = api.login("admin", "contrasena-equivocada")
        assertTrue("credenciales incorrectas: $wrong", (wrong as ApiResult.Failure).error is ApiError.Server)
        val grant = (api.login("admin", password!!) as ApiResult.Success).value
        token = grant.token

        val realtime = RealtimeClient(server, token = grant.token)
        val sync = OperationsSync(scope, realtime.state, realtime.messages(), api::operationsSnapshot, log = ::println)
        try {
            sync.start()
            realtime.connect()
            withTimeout(10_000) { sync.view.first { it.status == SyncStatus.Live } }

            // D1 por REST; el incidente aparece en la vista por el evento en vivo.
            val id = UUID.randomUUID().toString()
            val sentAt = System.currentTimeMillis()
            val created = api.createIncident(
                IncidentCreate(id, "FIRE", PriorityCode.HIGH, "Simulación: prueba de integración de core:sync", IncidentLocation(19.4326, -99.1332)),
            )
            assertEquals(201, (created as ApiResult.Success).status)
            withTimeout(5_000) { sync.view.first { id in (it.operations?.incidents ?: emptyMap()) } }
            val latency = System.currentTimeMillis() - sentAt
            println("LiveServerTest: de la petición a la lista en $latency ms")
            assertTrue("RNF-01: $latency ms", latency < 2_000)

            // Cerrar un incidente recién registrado no está permitido: error de negocio con el estado vigente.
            // (Avanzar a ON_SITE sería FORBIDDEN, porque es un comando del brigadista.)
            val invalid = (api.changeStage(id, StageCommand.close()) as ApiResult.Failure).error as ApiError.Server
            assertEquals(ProblemCode.INVALID_TRANSITION, invalid.code)
            val current = RescueNetJson.decodeFromJsonElement(IncidentDetail.serializer(), invalid.problem.current!!)
            assertEquals(Stage.REGISTERED, current.stage)

            // Cancelado: sale de los activos.
            api.changeStage(id, StageCommand.cancel("Simulación: fin de la prueba de integración"))
            withTimeout(5_000) { sync.view.first { it.operations?.incidents?.containsKey(id) == false } }

            // Logout: el servidor cierra el socket y la sesión deja de valer.
            api.logout()
            withTimeout(5_000) { sync.view.first { it.status is SyncStatus.Offline } }
            assertTrue((api.me() as ApiResult.Failure).error.isSessionLost)
        } finally {
            sync.stop()
            realtime.close()
            scope.cancel()
        }
    }

    /**
     * El reloj de B-01 (H5.2): emparejamiento por código, misión en vivo, aceptación,
     * límite de ubicación (H5-E2) y cancelación. Deja el incidente cancelado y cierra
     * las dos sesiones.
     */
    @Test
    fun watchFollowsItsMissionWithTheRealServer() = runBlocking {
        assumeTrue("RESCUENET_IT_SERVER o SEED_DEMO_PASSWORD no definidos: se omite", server != null && password != null)
        var adminToken: String? = null
        var watchToken: String? = null
        val admin = RescueNetApi(server!!) { adminToken }
        val watch = RescueNetApi(server) { watchToken }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        adminToken = (admin.login("admin", password!!) as ApiResult.Success).value.token

        // Emparejamiento (CU-01): el reloj pide un código, el administrador lo aprueba para B-01.
        val pairing = (watch.createPairing(PairingDeviceType.WATCH) as ApiResult.Success).value
        assertTrue((watch.claimPairing(pairing.pairingId, pairing.pollSecret) as ApiResult.Success).value is PairingClaim.Pending)
        val b01 = (admin.brigadists() as ApiResult.Success).value.items.single { it.callSign == "B-01" }
        assertEquals(200, (admin.approvePairing(pairing.code, b01.id) as ApiResult.Success).status)
        val granted = (watch.claimPairing(pairing.pairingId, pairing.pollSecret) as ApiResult.Success).value as PairingClaim.Granted
        watchToken = granted.grant.token

        val realtime = RealtimeClient(server, token = granted.grant.token)
        val sync = MissionSync(scope, realtime.state, realtime.messages(), watch::watchSnapshot, log = ::println)
        var incidentId: String? = null
        try {
            sync.start()
            realtime.connect()
            withTimeout(10_000) { sync.view.first { it.status == SyncStatus.Live } }
            sync.applyBrigadist((watch.setAvailability(Availability.AVAILABLE) as ApiResult.Success).value)
            assertEquals(204, (watch.reportLocation(location()) as ApiResult.Success).status)
            val tooSoon = (watch.reportLocation(location()) as ApiResult.Failure).error as ApiError.Server
            assertEquals(ProblemCode.RATE_LIMITED, tooSoon.code)

            // D1 y D2: el administrador registra y asigna; la misión llega al reloj en vivo.
            val id = UUID.randomUUID().toString().also { incidentId = it }
            admin.createIncident(IncidentCreate(id, "FIRE", PriorityCode.HIGH, "Simulación: prueba de integración del reloj", IncidentLocation(19.4326, -99.1332)))
            val sentAt = System.currentTimeMillis()
            admin.assign(id, b01.id)
            withTimeout(5_000) { sync.view.first { it.mission?.mission?.incidentId == id } }
            val latency = System.currentTimeMillis() - sentAt
            println("LiveServerTest: de la asignación al reloj en $latency ms")
            assertTrue("RNF-01: $latency ms", latency < 2_000)

            // D3: acepta; la respuesta se aplica sin esperar al evento.
            sync.applyCommandResult((watch.changeStage(id, StageCommand.accept()) as ApiResult.Success).value)
            withTimeout(5_000) { sync.view.first { it.mission?.mission?.stage == Stage.ACCEPTED } }

            // El administrador cancela: el reloj sabe por qué terminó y vuelve a estar disponible.
            admin.changeStage(id, StageCommand.cancel("Simulación: fin de la prueba de integración del reloj"))
            incidentId = null
            val ended = withTimeout(5_000) { sync.view.first { it.mission?.mission == null && it.mission?.lastEnded != null } }
            assertEquals(RtMissionEndReason.CANCELLED, ended.mission!!.lastEnded!!.reason)
            assertEquals(Availability.AVAILABLE, ended.mission!!.brigadist.availability)
        } finally {
            incidentId?.let { admin.changeStage(it, StageCommand.cancel("Simulación: prueba interrumpida")) }
            watch.logout()
            admin.logout()
            sync.stop()
            realtime.close()
            scope.cancel()
        }
    }

    private fun location() = LocationReport(19.4330, -99.1340, 10.0, LocationSource.SIMULATED, java.time.Instant.now().toString())
}

