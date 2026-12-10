package com.rescuenet.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pantalla de reintento de la app contenedora (decisión H6-H). */
class ShellGateTest {

    /** Ejecuta en el acto lo inmediato y guarda lo programado para lanzarlo a mano. */
    private class FakeScheduler : ShellScheduler {
        val delayed = mutableListOf<Pair<Long, () -> Unit>>()

        override fun background(block: () -> Unit) = block()

        override fun main(delayMillis: Long, block: () -> Unit): Cancellable {
            if (delayMillis == 0L) {
                block()
                return Cancellable {}
            }
            val entry = delayMillis to block
            delayed += entry
            return Cancellable { delayed.remove(entry) }
        }

        fun runDelayed() {
            val pending = delayed.toList()
            delayed.clear()
            pending.forEach { it.second() }
        }
    }

    private fun gate(vararg results: ProbeResult): Triple<ShellGate, FakeScheduler, MutableList<ShellState>> {
        val queue = ArrayDeque(results.toList())
        val probed = mutableListOf<String>()
        val scheduler = FakeScheduler()
        val states = mutableListOf<ShellState>()
        val gate = ShellGate(
            serverUrl = "http://10.0.2.2:3000/",
            probe = { url -> probed += url; if (queue.size > 1) queue.removeFirst() else queue.first() },
            scheduler = scheduler,
            onState = { states += it },
        )
        return Triple(gate, scheduler, states)
    }

    @Test
    fun withTheServerUpItLoadsTheTvWeb() {
        val (gate, scheduler, states) = gate(ProbeResult.OK)
        gate.start()
        assertEquals(listOf(ShellState.Checking, ShellState.Ready("http://10.0.2.2:3000/tv/")), states)
        assertTrue(scheduler.delayed.isEmpty())
    }

    @Test
    fun withoutServerItSaysSoAndRetriesEveryFiveSeconds() {
        val (gate, scheduler, states) = gate(ProbeResult.UNREACHABLE, ProbeResult.UNREACHABLE, ProbeResult.OK)
        gate.start()
        val unreachable = states.last() as ShellState.Unreachable
        assertEquals("No se puede conectar con http://10.0.2.2:3000", unreachable.title)
        assertEquals(listOf(5_000L), scheduler.delayed.map { it.first })

        scheduler.runDelayed()
        assertTrue(states.last() is ShellState.Unreachable)
        scheduler.runDelayed()
        assertEquals(ShellState.Ready("http://10.0.2.2:3000/tv/"), states.last())
        assertTrue("ya no reintenta", scheduler.delayed.isEmpty())
    }

    @Test
    fun aServerWithoutTheTvWebSaysHowToBuildIt() {
        val (gate, _, states) = gate(ProbeResult.NOT_BUILT)
        gate.start()
        val state = states.last() as ShellState.Unreachable
        assertTrue(state.detail, state.detail.contains("npm run tv:build"))
    }

    @Test
    fun aFailedPageAfterLoadingGoesBackToRetryingAndReloads() {
        val (gate, scheduler, states) = gate(ProbeResult.OK)
        gate.start()
        gate.onPageFailed()
        assertTrue(states.last() is ShellState.Unreachable)
        scheduler.runDelayed()
        assertEquals(ShellState.Ready("http://10.0.2.2:3000/tv/"), states.last())
        assertEquals(2, states.count { it is ShellState.Ready })
    }

    @Test
    fun aPageErrorWhileAlreadyRetryingDoesNotStackRetries() {
        val (gate, scheduler, _) = gate(ProbeResult.UNREACHABLE)
        gate.start()
        gate.onPageFailed()
        assertEquals(1, scheduler.delayed.size)
    }

    @Test
    fun stoppedItNoLongerRetries() {
        val (gate, scheduler, states) = gate(ProbeResult.UNREACHABLE, ProbeResult.OK)
        gate.start()
        gate.stop()
        assertTrue(scheduler.delayed.isEmpty())
        assertTrue(states.last() is ShellState.Unreachable)
    }
}
