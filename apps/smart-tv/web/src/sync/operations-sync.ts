// Mantiene al día la operación de la TV con GET /snapshot/operations y los eventos de la
// sala `displays` (ADR-002, E7 §5, CU-S1). Mismo comportamiento que SnapshotSync de
// core:sync. En cada conexión, no solo en la primera:
//   1. guarda los eventos que lleguen;
//   2. pide la foto inicial;
//   3. aplica la foto y después los eventos guardados, descartando los viejos por versión;
//   4. pasa a modo en vivo.
// Un evento ilegible provoca una resincronización completa. JavaScript atiende cada entrada
// de una en una, así que no hay carreras; una foto de una conexión anterior se descarta
// por su número de generación.
import type { OperationsSnapshot } from '../../../../../shared/contracts/incidents.ts';
import type { ApiError, ApiResult } from '../net/api.ts';
import { isSessionLost } from '../net/api.ts';
import { applyEvent, fromSnapshot } from './operations-state.ts';
import type { OperationsEvent, OperationsState } from './operations-state.ts';
import type { ConnectionState, RealtimeConnection, RealtimeMessage } from './realtime-connection.ts';
import { ServerClock } from './server-clock.ts';

export type SyncStatus =
  /** Sin tiempo real: lo que se muestra puede estar desactualizado. */
  | { readonly kind: 'offline'; readonly reason: string | null }
  /** Conectado, pidiendo la foto inicial. */
  | { readonly kind: 'syncing' }
  /** Foto aplicada y eventos en vivo. */
  | { readonly kind: 'live' }
  /** La foto falló; se reintenta sola. */
  | { readonly kind: 'retrying'; readonly error: ApiError }
  /** El servidor ya no acepta la sesión: hay que volver a emparejar. */
  | { readonly kind: 'session-lost' }
  /** Rechazo por otro motivo (p. ej. versión de protocolo). */
  | { readonly kind: 'rejected'; readonly code: string | null; readonly message: string };

export interface SyncView {
  readonly status: SyncStatus;
  /** null hasta aplicar la primera foto. */
  readonly data: OperationsState | null;
}

export interface OperationsSyncOptions {
  readonly connection: RealtimeConnection;
  readonly fetchSnapshot: () => Promise<ApiResult<OperationsSnapshot>>;
  readonly clock?: ServerClock;
  readonly retryDelayMs?: number;
  readonly now?: () => number;
  readonly log?: (message: string) => void;
  /** Cada evento recibido en vivo, nunca la foto (E7 §4): de aquí salen los avisos. */
  readonly onEvent?: (event: OperationsEvent) => void;
}

export class OperationsSync {
  readonly clock: ServerClock;
  readonly #connection: RealtimeConnection;
  readonly #fetchSnapshot: () => Promise<ApiResult<OperationsSnapshot>>;
  readonly #retryDelayMs: number;
  readonly #now: () => number;
  readonly #log: (message: string) => void;
  readonly #onEvent: (event: OperationsEvent) => void;
  readonly #listeners = new Set<(view: SyncView) => void>();
  #view: SyncView = { status: { kind: 'offline', reason: null }, data: null };
  #generation = 0;
  #connected = false;
  #syncing = false;
  #pending: Extract<RealtimeMessage, { kind: 'event' }>[] = [];
  #unsubscribe: (() => void)[] = [];
  #retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: OperationsSyncOptions) {
    this.#connection = options.connection;
    this.#fetchSnapshot = options.fetchSnapshot;
    this.clock = options.clock ?? new ServerClock(options.now);
    this.#retryDelayMs = options.retryDelayMs ?? 2_000;
    this.#now = options.now ?? Date.now;
    this.#log = options.log ?? (() => {});
    this.#onEvent = options.onEvent ?? (() => {});
  }

  get view(): SyncView {
    return this.#view;
  }

  /** La función devuelta deja de escuchar. */
  subscribe(listener: (view: SyncView) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Empieza a escuchar; se llama antes de conectar el tiempo real. */
  start(): void {
    if (this.#unsubscribe.length > 0) throw new Error('La sincronización ya está en marcha');
    this.#unsubscribe = [
      this.#connection.onMessage((message) => this.#onMessage(message)),
      this.#connection.onState((state) => this.#onConnection(state)),
    ];
    if (this.#connection.state.kind === 'connected') this.#onConnection(this.#connection.state);
  }

  stop(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe = [];
    this.#generation++;
    clearTimeout(this.#retryTimer);
  }

  #onConnection(state: ConnectionState): void {
    switch (state.kind) {
      case 'connected':
        this.#connected = true;
        this.#resync();
        break;
      case 'rejected':
        this.#connected = false;
        this.#syncing = false;
        this.#generation++;
        this.#publish(
          state.code === 'UNAUTHENTICATED'
            ? { kind: 'session-lost' }
            : { kind: 'rejected', code: state.code, message: state.message },
        );
        break;
      case 'disconnected':
        this.#goOffline(state.reason);
        break;
      case 'connecting':
      case 'idle':
        if (this.#connected || this.#view.status.kind !== 'offline') this.#goOffline(null);
        break;
    }
  }

  #goOffline(reason: string | null): void {
    this.#connected = false;
    this.#generation++; // una foto en curso ya no sirve: al reconectar se pide otra
    this.#syncing = false;
    this.#publish({ kind: 'offline', reason });
  }

  #onMessage(message: RealtimeMessage): void {
    if (message.kind === 'malformed') {
      this.#log(`Evento ${message.name} ilegible (${message.error}): se resincroniza`);
      if (this.#connected) this.#resync();
      return;
    }
    this.clock.update(message.event.payload.serverTime, message.receivedAtMs);
    this.#onEvent(message.event);
    const current = this.#view.data;
    if (this.#syncing || current === null || this.#view.status.kind !== 'live') {
      // Antes de tener la foto, o mientras llega, se guardan (E7 §5).
      this.#pending.push(message);
      return;
    }
    const next = applyEvent(current, message.event);
    if (next !== current) this.#emit({ ...this.#view, data: next });
  }

  #resync(): void {
    const generation = ++this.#generation;
    clearTimeout(this.#retryTimer);
    // Lo que llegó antes de pedir la foto ya está en ella: el servidor emite tras el commit (RT-04).
    this.#pending = [];
    this.#syncing = true;
    this.#publish({ kind: 'syncing' });
    void this.#fetchSnapshot().then((result) => this.#onSnapshot(generation, result, this.#now()));
  }

  #onSnapshot(generation: number, result: ApiResult<OperationsSnapshot>, receivedAtMs: number): void {
    if (generation !== this.#generation) return; // la conexión cambió mientras tanto
    this.#syncing = false;
    if (result.ok) {
      this.clock.update(result.value.serverTime, receivedAtMs);
      let state = fromSnapshot(result.value, this.#view.data ?? undefined);
      for (const message of this.#pending) state = applyEvent(state, message.event);
      this.#pending = [];
      this.#emit({ status: { kind: 'live' }, data: state });
      return;
    }
    if (isSessionLost(result.error)) {
      this.#publish({ kind: 'session-lost' });
      return;
    }
    this.#log(`Foto inicial fallida (${JSON.stringify(result.error)}); se reintenta en ${this.#retryDelayMs} ms`);
    this.#publish({ kind: 'retrying', error: result.error });
    this.#retryTimer = setTimeout(() => {
      if (generation === this.#generation && this.#connected) this.#resync();
    }, this.#retryDelayMs);
  }

  #publish(status: SyncStatus): void {
    this.#emit({ ...this.#view, status });
  }

  #emit(view: SyncView): void {
    this.#view = view;
    for (const listener of this.#listeners) listener(view);
  }
}
