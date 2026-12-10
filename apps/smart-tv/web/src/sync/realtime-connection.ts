// Lo que la sincronización necesita del tiempo real, sin depender de Socket.IO:
// así se prueba con una conexión falsa (H6-C). La implementación real está en net/realtime.ts.
import type { OperationsEvent } from './operations-state.ts';

export type ConnectionState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'connecting' }
  | { readonly kind: 'connected' }
  /** Sin conexión; Socket.IO reintenta solo (E7 §5: 1 s a 10 s). */
  | { readonly kind: 'disconnected'; readonly reason: string | null }
  /** El servidor rechazó el handshake (E7 §1.1): no se reintenta. */
  | { readonly kind: 'rejected'; readonly code: string | null; readonly message: string };

export type RealtimeMessage =
  | { readonly kind: 'event'; readonly event: OperationsEvent; readonly receivedAtMs: number }
  /** Un evento que no cumple su esquema: provoca una resincronización completa (E7 §5). */
  | { readonly kind: 'malformed'; readonly name: string; readonly error: string };

export interface RealtimeConnection {
  readonly state: ConnectionState;
  /** Devuelve la función para dejar de escuchar. */
  onState(listener: (state: ConnectionState) => void): () => void;
  onMessage(listener: (message: RealtimeMessage) => void): () => void;
  connect(): void;
  close(): void;
}
