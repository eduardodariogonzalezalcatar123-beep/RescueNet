package com.rescuenet.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** La regla de H4-A: conexión directa solo a la red local. */
class ServerAddressTest {
    private fun valid(host: String, port: String = "") = (ServerAddress.parse(host, port) as ServerAddress.Parsed.Valid).address
    private fun invalid(host: String, port: String = "") = (ServerAddress.parse(host, port) as ServerAddress.Parsed.Invalid).message

    @Test
    fun privateRangesAndLocalhostAreLocal() {
        for (host in listOf("10.0.0.1", "10.255.255.254", "172.16.0.1", "172.31.255.255", "192.168.1.83", "127.0.0.1", "10.0.2.2", "localhost", "LOCALHOST")) {
            assertTrue(host, valid(host).isLocalNetwork)
        }
    }

    @Test
    fun everythingElseNeedsConfirmation() {
        for (host in listOf("172.15.0.1", "172.32.0.1", "192.169.0.1", "100.64.0.1", "8.8.8.8", "servidor.local", "rescuenet.example.org")) {
            assertFalse(host, valid(host).isLocalNetwork)
        }
    }

    @Test
    fun acceptsTheUsualWaysOfWritingIt() {
        assertEquals(ServerAddress("192.168.1.83", 3000), valid("192.168.1.83"))
        assertEquals(ServerAddress("192.168.1.83", 3000), valid(" http://192.168.1.83/ ", "3000"))
        assertEquals(ServerAddress("192.168.1.83", 8080), valid("192.168.1.83:8080", "3000"))
        assertEquals(ServerAddress("servidor.local", 3000), valid("Servidor.Local"))
        assertEquals("http://192.168.1.83:3000", valid("192.168.1.83").url)
    }

    @Test
    fun rejectsWhatCannotWork() {
        assertEquals("Escribe la IP del servidor", invalid("  "))
        assertTrue(invalid("300.1.1.1").contains("0 a 255"))
        assertTrue(invalid("192.168.1").isNotEmpty())
        assertTrue(invalid("192.168.1.83", "70000").contains("Puerto"))
        assertTrue(invalid("192.168.1.83", "0").contains("Puerto"))
        assertTrue(invalid("https://192.168.1.83").contains("https"))
        assertTrue(invalid("fe80::1").contains("IPv6"))
        assertTrue(invalid("mi servidor").isNotEmpty())
    }
}
