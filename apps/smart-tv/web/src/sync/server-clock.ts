/**
 * Hora del servidor vista desde la TV (ADR-011, decisión 4). Misma regla que
 * `ServerClock` de core:sync: con cada `serverTime` recibido se calcula
 * `desfase = serverTime - horaLocal`, y los cronómetros usan `horaLocal + desfase`.
 * Así la TV, el teléfono y el reloj muestran lo mismo aunque sus relojes difieran.
 */
export class ServerClock {
  #offsetMs = 0;
  readonly #localNow: () => number;

  constructor(localNow: () => number = Date.now) {
    this.#localNow = localNow;
  }

  get offsetMs(): number {
    return this.#offsetMs;
  }

  /** Actualiza el desfase con una hora del servidor recibida a `receivedAtMs` (hora local). */
  update(serverTime: string, receivedAtMs: number): void {
    const server = Date.parse(serverTime);
    if (Number.isNaN(server)) return;
    this.#offsetMs = server - receivedAtMs;
  }

  /** Hora actual según el servidor, en milisegundos. */
  nowMs(): number {
    return this.#localNow() + this.#offsetMs;
  }

  /** Segundos transcurridos desde una marca del servidor; nunca negativos. */
  secondsSince(serverTimestamp: string): number {
    const since = Date.parse(serverTimestamp);
    if (Number.isNaN(since)) return 0;
    return Math.max(0, Math.floor((this.nowMs() - since) / 1000));
  }
}
