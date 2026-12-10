package com.rescuenet.mobile.ui.directory

import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.await
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Directorio de solo consulta (CU-20). */
class DirectoryViewModelTest {
    private val server = FakeServer()
    private val scope = testScope()

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    @Test
    fun loadsTheNumbersWithTheirSourcesAndRetries() = runBlocking {
        server.reply("GET", "/reference/directory", 503, "")
        val vm = DirectoryViewModel(RescueNetApi(server.url) { "token" }, scope)
        vm.state.await("error") { it.error != null }
        server.reply("GET", "/reference/directory", 200, fixture("directory"))
        vm.load()
        val loaded = vm.state.await("cargado") { it.directory != null }
        assertEquals(listOf("911", "089"), loaded.directory!!.items.map { it.number })
        assertTrue(loaded.directory!!.sources.all { it.url.startsWith("https://www.gob.mx/") })
        assertEquals(null, loaded.error)
    }
}
