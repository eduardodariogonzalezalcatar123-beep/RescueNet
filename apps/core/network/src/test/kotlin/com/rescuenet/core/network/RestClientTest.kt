package com.rescuenet.core.network

import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.LocationReport
import com.rescuenet.core.model.LocationSource
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.RealtimeEvent
import com.rescuenet.core.model.RtIncidentChanged
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.StageCommand
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetSocketAddress
import java.net.ServerSocket

/** Traducción de respuestas HTTP a [ApiResult], contra un servidor local de prueba. */
class RestClientTest {
    private data class Seen(val method: String, val path: String, val authorization: String?, val body: String)

    private val seen = mutableListOf<Seen>()
    private var reply: Pair<Int, String> = 200 to "{}"

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            seen += Seen(
                exchange.requestMethod,
                exchange.requestURI.toString(),
                exchange.requestHeaders.getFirst("Authorization"),
                exchange.requestBody.readBytes().decodeToString(),
            )
            val (status, body) = reply
            val bytes = body.encodeToByteArray()
            exchange.sendResponseHeaders(status, if (status == 204) -1 else bytes.size.toLong())
            if (status != 204) exchange.responseBody.use { it.write(bytes) }
            exchange.close()
        }
        start()
    }
    private val baseUrl = "http://127.0.0.1:${server.address.port}"
    private var token: String? = "secreto"
    private val api = RescueNetApi(baseUrl) { token }

    @After
    fun tearDown() = server.stop(0)

    @Test
    fun successIsDecodedWithItsTypeAndSendsTheToken() = runBlocking {
        reply = 200 to """{"status":"ok","serverTime":"2026-12-09T12:00:00.000Z","extra":true}"""
        val result = api.health()
        assertEquals("ok", (result as ApiResult.Success).value.status)
        assertEquals(Seen("GET", "/api/v1/health", "Bearer secreto", ""), seen.single())
    }

    @Test
    fun withoutSessionNoAuthorizationHeaderIsSent() = runBlocking {
        token = null
        reply = 200 to """{"status":"ok","serverTime":"2026-12-09T12:00:00.000Z"}"""
        api.health()
        assertNull(seen.single().authorization)
    }

    @Test
    fun commandsSendTheExactContractBody() = runBlocking {
        reply = 409 to """{"type":"/problems/invalid-transition","title":"No","status":409,"code":"INVALID_TRANSITION","current":{"id":"x"}}"""
        val result = api.changeStage("abc-123", StageCommand.close("Sin lesionados"))
        val request = seen.single()
        assertEquals("POST", request.method)
        assertEquals("/api/v1/incidents/abc-123/stage", request.path)
        assertEquals("""{"target":"CLOSED","note":"Sin lesionados"}""", request.body)

        val error = (result as ApiResult.Failure).error as ApiError.Server
        assertEquals(ProblemCode.INVALID_TRANSITION, error.code)
        assertTrue(error.problem.current != null)
    }

    @Test
    fun anExpiredSessionIsRecognizable() = runBlocking {
        reply = 401 to """{"type":"/problems/unauthenticated","title":"Sesión inválida","status":401,"code":"UNAUTHENTICATED"}"""
        val error = (api.me() as ApiResult.Failure).error
        assertTrue(error.isSessionLost)
    }

    @Test
    fun anErrorThatIsNotProblemJsonIsUnexpected() = runBlocking {
        reply = 502 to "<html>Bad Gateway</html>"
        val error = (api.catalogs() as ApiResult.Failure).error as ApiError.Unexpected
        assertEquals(502, error.status)
    }

    @Test
    fun aSuccessOutsideTheContractIsUnexpected() = runBlocking {
        reply = 200 to """{"status":"ok"}"""
        val error = (api.health() as ApiResult.Failure).error as ApiError.Unexpected
        assertTrue(error.message, error.message.contains("fuera de contrato"))
    }

    @Test
    fun noServerIsANetworkError() = runBlocking {
        val closedPort = ServerSocket(0).use { it.localPort }
        val result = RescueNetApi("http://127.0.0.1:$closedPort").health()
        assertTrue((result as ApiResult.Failure).error is ApiError.Network)
    }

    @Test
    fun logoutAcceptsAnEmptyResponse() = runBlocking {
        reply = 204 to ""
        assertEquals(Unit, (api.logout() as ApiResult.Success).value)
        assertEquals("POST", seen.single().method)
    }

    @Test
    fun queryParametersAreEncodedAndOmittedWhenNull() = runBlocking {
        reply = 200 to """{"items":[],"serverTime":"2026-12-09T12:00:00.000Z"}"""
        api.listIncidents(scope = IncidentScope.ALL, stage = Stage.ON_SITE, priority = PriorityCode.CRITICAL, cursor = "a b+c")
        api.listIncidents()
        assertEquals("/api/v1/incidents?scope=all&stage=ON_SITE&priority=CRITICAL&cursor=a+b%2Bc", seen[0].path)
        assertEquals("/api/v1/incidents?scope=active", seen[1].path)
    }

    @Test
    fun pairingClaimDistinguishesPendingGrantedAndExpired() = runBlocking {
        token = null
        reply = 202 to """{"status":"PENDING","expiresAt":"2026-12-09T12:00:26.000Z"}"""
        assertEquals(PairingClaim.Pending("2026-12-09T12:00:26.000Z"), (api.claimPairing("p 1", "s") as ApiResult.Success).value)
        assertEquals(Seen("POST", "/api/v1/pairing/p+1/claim", null, """{"pollSecret":"s"}"""), seen.single())

        reply = 200 to """{"token":"t","principal":{"sessionId":"00000000-0000-4000-8000-000000000001","role":"BRIGADIST",
            "deviceType":"WATCH","brigadist":{"id":"b","callSign":"B-01","displayName":"Brigadista B-01"}}}"""
        val granted = (api.claimPairing("p", "s") as ApiResult.Success).value as PairingClaim.Granted
        assertEquals("t", granted.grant.token)

        reply = 410 to """{"type":"/problems/pairing-expired","title":"Caducado","status":410,"code":"PAIRING_EXPIRED"}"""
        val expired = (api.claimPairing("p", "s") as ApiResult.Failure).error as ApiError.Server
        assertEquals(ProblemCode.PAIRING_EXPIRED, expired.code)
    }

    @Test
    fun watchEndpointsUseTheirMethodsAndBodies() = runBlocking {
        reply = 409 to """{"type":"/problems/on-mission","title":"Con misión","status":409,"code":"ON_MISSION"}"""
        val onMission = api.setAvailability(Availability.OFF_DUTY) as ApiResult.Failure
        assertEquals(ProblemCode.ON_MISSION, (onMission.error as ApiError.Server).code)
        assertEquals(Seen("PUT", "/api/v1/me/availability", "Bearer secreto", """{"availability":"OFF_DUTY"}"""), seen.last())

        reply = 204 to ""
        api.reportLocation(LocationReport(19.43, -99.13, 8.0, LocationSource.SIMULATED, "2026-12-09T12:00:00.000Z"))
        assertEquals("/api/v1/me/location", seen.last().path)
        assertTrue(seen.last().body.contains("\"source\":\"SIMULATED\""))
    }
}

class RealtimeMessageTest {
    @Test
    fun decodesKnownPayloadsAndFlagsUnreadableOnes() {
        val json = """{"serverTime":"2026-12-09T12:00:00.000Z","change":"CLOSED","incident":{"id":"i","folio":"INC-000001",
            "typeCode":"FIRE","priorityCode":"HIGH","stage":"CLOSED","stageChangedAt":"2026-12-09T12:00:00.000Z",
            "location":{"latitude":19.4,"longitude":-99.1},"createdAt":"2026-12-09T11:00:00.000Z","version":7,
            "assignedBrigadist":null,"pendingSupportCount":0}}"""
        val message = RealtimeMessage.decode(RealtimeEvent.INCIDENT_CHANGED, json, receivedAtMillis = 42)
        val payload = (message as RealtimeMessage.Event).payload as RtIncidentChanged
        assertEquals(7, payload.incident.version)
        assertEquals(42, message.receivedAtMillis)

        val broken = RealtimeMessage.decode(RealtimeEvent.INCIDENT_CHANGED, """{"serverTime":"x"}""", receivedAtMillis = 1)
        assertTrue(broken is RealtimeMessage.Malformed)
    }
}
