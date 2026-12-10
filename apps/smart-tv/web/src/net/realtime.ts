// Conexión Socket.IO de la TV (docs/07-eventos-socketio.md). El servidor la une a la sala
// `displays` a partir de la sesión (RNF-08); la TV solo escucha los eventos operativos.
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { RealtimeEvents, RtConnectError } from '../../../../../shared/contracts/realtime.ts';
import type { OperationsEvent } from '../sync/operations-state.ts';
import type { ConnectionState, RealtimeConnection, RealtimeMessage } from '../sync/realtime-connection.ts';

/** Versión de los eventos que entiende esta TV (E7 §1). */
export const REALTIME_PROTOCOL = 1;

/** Los eventos de la sala `displays` (E7 §3); los de misión son solo del reloj. */
export const DISPLAY_EVENTS = [
  'incident.registered',
  'incident.changed',
  'brigadist.changed',
  'brigadist.location',
  'support.requested',
  'support.resolved',
] as const;

export interface SocketRealtimeOptions {
  /** Origen del servidor; '' en el navegador (mismo origen, ADR-009). */
  readonly baseUrl?: string;
  readonly token: string;
  readonly now?: () => number;
}

export class SocketRealtime implements RealtimeConnection {
  readonly #socket: Socket;
  readonly #now: () => number;
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  readonly #messageListeners = new Set<(message: RealtimeMessage) => void>();
  #state: ConnectionState = { kind: 'idle' };
  #closed = false;

  constructor(options: SocketRealtimeOptions) {
    this.#now = options.now ?? Date.now;
    const url = options.baseUrl ?? '';
    this.#socket = io(url || undefined, {
      autoConnect: false,
      auth: { token: options.token, protocol: REALTIME_PROTOCOL },
      // E7 §5: espera inicial de 1 s, máximo de 10 s, aleatorización de 0,5.
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 10_000,
      randomizationFactor: 0.5,
    });

    this.#socket.on('connect', () => this.#setState({ kind: 'connected' }));
    this.#socket.on('connect_error', (error: Error & { data?: unknown }) => {
      const rejected = RtConnectError.safeParse(error.data);
      if (rejected.success) {
        // Rechazo del servidor (sesión revocada, protocolo): Socket.IO no reintenta.
        this.#setState({ kind: 'rejected', code: rejected.data.code, message: error.message });
      } else {
        this.#setState({ kind: 'disconnected', reason: error.message });
      }
    });
    this.#socket.on('disconnect', (reason) => {
      if (this.#closed) return;
      this.#setState({ kind: 'disconnected', reason });
      // E7 §1.2: el servidor cortó la sesión (logout o revocación) y Socket.IO no reconecta
      // solo. Un intento más deja que el handshake diga UNAUTHENTICATED (como en core:network).
      if (reason === 'io server disconnect') this.#socket.connect();
    });

    for (const name of DISPLAY_EVENTS) {
      this.#socket.on(name, (raw: unknown) => this.#onEvent(name, raw));
    }
  }

  get state(): ConnectionState {
    return this.#state;
  }

  onState(listener: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }

  onMessage(listener: (message: RealtimeMessage) => void): () => void {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }

  connect(): void {
    this.#closed = false;
    this.#setState({ kind: 'connecting' });
    this.#socket.connect();
  }

  close(): void {
    this.#closed = true;
    this.#socket.disconnect();
    this.#setState({ kind: 'idle' });
  }

  #onEvent(name: (typeof DISPLAY_EVENTS)[number], raw: unknown): void {
    const parsed = RealtimeEvents[name].safeParse(raw);
    const message: RealtimeMessage = parsed.success
      ? { kind: 'event', event: { name, payload: parsed.data } as OperationsEvent, receivedAtMs: this.#now() }
      : { kind: 'malformed', name, error: parsed.error.message };
    for (const listener of this.#messageListeners) listener(message);
  }

  #setState(state: ConnectionState): void {
    this.#state = state;
    for (const listener of this.#stateListeners) listener(state);
  }
}
