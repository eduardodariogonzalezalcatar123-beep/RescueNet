package com.rescuenet.tv

import com.rescuenet.core.model.ServerAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Dirección del servidor escrita en la TV (revisión de H6-H): solo la red local. */
class TvServerRulesTest {

    private fun valid(host: String, port: String = "") = (TvServerRules.check(host, port) as TvServerRules.Checked.Valid).address
    private fun invalid(host: String, port: String = "") = (TvServerRules.check(host, port) as TvServerRules.Checked.Invalid).message

    @Test
    fun acceptsLocalNetworkAddresses() {
        assertEquals(ServerAddress("192.168.1.11", 3000), valid("192.168.1.11"))
        assertEquals(ServerAddress("192.168.1.11", 8080), valid("http://192.168.1.11:8080/", "3000"))
        assertEquals(ServerAddress("10.0.2.2", 3000), valid("10.0.2.2", "3000"))
        assertEquals(ServerAddress("localhost", 3000), valid("localhost"))
    }

    @Test
    fun rejectsAnythingOutsideTheLocalNetwork() {
        for (host in listOf("8.8.8.8", "100.64.0.1", "servidor.local", "rescuenet.example.org")) {
            assertTrue(host, invalid(host).startsWith("La TV solo se conecta a la red local"))
        }
    }

    @Test
    fun reportsInputErrorsFromTheSharedParser() {
        assertEquals("Escribe la IP del servidor", invalid("  "))
        assertEquals("Puerto no válido (1 a 65535)", invalid("192.168.1.11", "70000"))
        assertEquals("El servidor de la demo usa http, no https", invalid("https://192.168.1.11"))
    }

    @Test
    fun suggestsTheBuildDefaultOnlyIfItIsLocal() {
        assertEquals(ServerAddress("10.0.2.2", 3000), TvServerRules.suggested("http://10.0.2.2:3000"))
        assertNull(TvServerRules.suggested("http://8.8.8.8:3000"))
    }
}
