// Cliente Socket.IO de pruebas: registra todos los eventos recibidos y permite
// esperar uno concreto con un plazo máximo, sin pausas fijas.
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';

export interface ReceivedEvent {
  event: string;
  payload: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- se valida con los contratos
  receivedAt: number;
}

export class TestSocket {
  readonly socket: Socket;
  readonly events: ReceivedEvent[] = [];
  private waiters: { match: (e: ReceivedEvent) => boolean; resolve: (e: ReceivedEvent) => void }[] = [];

  constructor(url: string, auth: Record<string, unknown>) {
    // WebSocket directo y sin reconexión: cada prueba controla sus conexiones.
    this.socket = io(url, { auth, transports: ['websocket'], reconnection: false, forceNew: true });
    this.socket.onAny((event: string, payload: unknown) => {
      const received = { event, payload, receivedAt: Date.now() };
      this.events.push(received);
      this.waiters = this.waiters.filter((waiter) => {
        if (!waiter.match(received)) return true;
        waiter.resolve(received);
        return false;
      });
    });
  }

  /** Resuelve al conectar; rechaza con el `data.code` del connect_error. */
  connected(timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('sin conexión a tiempo')), timeoutMs);
      this.socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      this.socket.once('connect_error', (error: Error & { data?: { code?: string } }) => {
        clearTimeout(timer);
        reject(Object.assign(new Error(error.message), { code: error.data?.code }));
      });
    });
  }

  /** Espera el primer evento (ya recibido o futuro) que cumpla `match`. */
  waitFor(event: string, match: (payload: any) => boolean = () => true, timeoutMs = 3000): Promise<ReceivedEvent> {
    const predicate = (e: ReceivedEvent) => e.event === event && match(e.payload);
    const already = this.events.find(predicate);
    if (already) return Promise.resolve(already);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no llegó "${event}" en ${timeoutMs} ms`)), timeoutMs);
      this.waiters.push({
        match: predicate,
        resolve: (e) => {
          clearTimeout(timer);
          resolve(e);
        },
      });
    });
  }

  /** Espera la desconexión y devuelve su motivo. */
  disconnected(timeoutMs = 3000): Promise<string> {
    if (this.socket.disconnected && this.socket.id === undefined) return Promise.resolve('ya desconectado');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no se desconectó a tiempo')), timeoutMs);
      this.socket.once('disconnect', (reason: string) => {
        clearTimeout(timer);
        resolve(reason);
      });
    });
  }

  close(): void {
    this.socket.close();
  }
}
