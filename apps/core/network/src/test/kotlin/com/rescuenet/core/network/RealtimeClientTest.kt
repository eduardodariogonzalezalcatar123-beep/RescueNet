package com.rescuenet.core.network

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

class RealtimeClientTest {

    @Test
    fun handshakeSendsProtocolAsTextAndTokenWhenPresent() {
        assertEquals(mapOf("protocol" to "1"), RealtimeClient.handshakeAuth(token = null))
        assertEquals(mapOf("protocol" to "1", "token" to "abc"), RealtimeClient.handshakeAuth(token = "abc"))
    }

    /**
     * Integración con el backend real (VT-02, en la JVM). Solo corre si se define
     * RESCUENET_VT_SERVER, p. ej. http://localhost:3000, con RESCUENET_VERIFICATIONS=true.
     */
    @Test
    fun receivesVerificationTicksFromRealServer() = runBlocking {
        val server = System.getenv("RESCUENET_VT_SERVER")
        assumeTrue("RESCUENET_VT_SERVER no definido: se omite la integración", server != null)

        RealtimeClient(server!!, namespace = "/vt").use { client ->
            val tick = withTimeout(10_000) {
                client.connect()
                client.state.first { it == ConnectionState.Connected }
                client.events("vt.tick").first()
            }
            assertTrue("carga inesperada: $tick", tick.contains("\"seq\"") && tick.contains("\"serverTime\""))
        }
    }

    @Test
    fun mainNamespaceRejectsWithoutSession() = runBlocking {
        val server = System.getenv("RESCUENET_VT_SERVER")
        assumeTrue("RESCUENET_VT_SERVER no definido: se omite la integración", server != null)

        RealtimeClient(server!!).use { client ->
            client.connect()
            val state = withTimeout(10_000) { client.state.first { it is ConnectionState.Rejected } }
            assertEquals("UNAUTHENTICATED", (state as ConnectionState.Rejected).code)
        }
    }
}
