// Ejemplos de shared/fixtures/ (los mismos que usan las pruebas de core:sync) y una
// conexión de tiempo real falsa. Solo para pruebas: usa node:fs.
import { readFileSync } from 'node:fs';
import { OperationsSnapshot } from '../../../../../shared/contracts/incidents.ts';
import { Catalogs } from '../../../../../shared/contracts/catalogs.ts';
import { RealtimeEvents } from '../../../../../shared/contracts/realtime.ts';
import type { RealtimeEventName } from '../../../../../shared/contracts/realtime.ts';
import type { OperationsEvent } from '../sync/operations-state.ts';
import type { ConnectionState, RealtimeConnection, RealtimeMessage } from '../sync/realtime-connection.ts';

const DIR = new URL('../../../../../shared/fixtures/', import.meta.url);

export function rawFixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
}

export const snapshotFixture = () => OperationsSnapshot.parse(rawFixture('operations-snapshot.display'));
export const catalogsFixture = () => Catalogs.parse(rawFixture('catalogs'));

/** Un evento validado con su esquema, a partir de un ejemplo; `edit` lo modifica antes. */
export function eventFixture<E extends RealtimeEventName>(
  name: E,
  file: string,
  edit: (raw: any) => void = () => {},
): OperationsEvent {
  const raw = rawFixture(file) as any;
  edit(raw);
  return { name, payload: RealtimeEvents[name].parse(raw) } as OperationsEvent;
}

/** Conexión de tiempo real controlada por la prueba. */
export class FakeConnection implements RealtimeConnection {
  state: ConnectionState = { kind: 'idle' };
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  readonly #messageListeners = new Set<(message: RealtimeMessage) => void>();

  onState(listener: (state: ConnectionState) => void) {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }
  onMessage(listener: (message: RealtimeMessage) => void) {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }
  connect() {}
  close() {}

  setState(state: ConnectionState) {
    this.state = state;
    for (const listener of this.#stateListeners) listener(state);
  }
  emit(event: OperationsEvent, receivedAtMs = Date.now()) {
    for (const listener of this.#messageListeners) listener({ kind: 'event', event, receivedAtMs });
  }
  emitMalformed(name: string) {
    for (const listener of this.#messageListeners) listener({ kind: 'malformed', name, error: 'no cumple el esquema' });
  }
}

/** Una promesa que la prueba resuelve cuando quiere (p. ej. una foto que tarda). */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Espera a que se cumpla una condición (por omisión, máximo 2 s). */
export async function until(what: string, condition: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`No se cumplió: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
