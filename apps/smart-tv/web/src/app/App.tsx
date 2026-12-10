import { useEffect, useState } from 'react';
import { HealthResponse } from '@contracts/health.ts';

// Pantalla mínima de H1.2 (VT-06): consulta /api/v1/health y valida la respuesta
// con el esquema Zod compartido. Se reemplaza por el centro de operaciones en H6.

type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; health: HealthResponse }
  | { kind: 'error'; message: string };

export function App() {
  const [state, setState] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    async function loadHealth() {
      try {
        const response = await fetch('/api/v1/health', { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`El servidor respondió HTTP ${response.status}`);
        }
        const parsed = HealthResponse.safeParse(await response.json());
        if (!parsed.success) {
          throw new Error('La respuesta no cumple el contrato HealthResponse');
        }
        setState({ kind: 'ok', health: parsed.data });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    }

    void loadHealth();
    return () => controller.abort();
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <p style={{ fontWeight: 600 }}>SIMULACIÓN: no se contacta ningún servicio de emergencia real.</p>
      <h1>RescueNet · Centro de operaciones</h1>
      {state.kind === 'loading' && <p>Consultando el servidor…</p>}
      {state.kind === 'ok' && (
        <p>
          Servidor: {state.health.status} · hora del servidor: {state.health.serverTime}
        </p>
      )}
      {state.kind === 'error' && <p role="alert">Error: {state.message}</p>}
    </main>
  );
}
