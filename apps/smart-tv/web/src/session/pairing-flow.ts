// Vinculación de la TV por código (CU-01, ADR-004, H6-E). Mismo comportamiento que el
// reloj (PairingViewModel): pide un código, lo muestra y consulta cada 3 s si ya se aprobó.
// Si el código caduca (410) o el servidor ya no lo conoce (404), pide otro. Sin red,
// conserva el código y sigue intentando: no hace falta tocar nada en la TV (RNF-12).
import type { SessionGrant } from '../../../../../shared/contracts/auth.ts';
import type { ApiError, RescueNetApi } from '../net/api.ts';

export interface PairingView {
  /** Seis dígitos, o null mientras se pide. */
  readonly code: string | null;
  readonly message: string;
}

export const PAIRING_MESSAGES = {
  requesting: 'Pidiendo un código…',
  waiting: 'Esperando la aprobación en el teléfono de coordinación…',
  offline: 'Sin conexión con el servidor. Reintentando…',
  rateLimited: 'Demasiados intentos. Espera un momento…',
  serverError: 'Error del servidor. Reintentando…',
} as const;

export type PairingApi = Pick<RescueNetApi, 'createPairing' | 'claimPairing'>;

export class PairingFlow {
  readonly #api: PairingApi;
  readonly #onGranted: (grant: SessionGrant) => void;
  readonly #pollMs: number;
  readonly #listeners = new Set<(view: PairingView) => void>();
  readonly #abort = new AbortController();
  #view: PairingView = { code: null, message: PAIRING_MESSAGES.requesting };

  constructor(api: PairingApi, onGranted: (grant: SessionGrant) => void, pollMs = 3_000) {
    this.#api = api;
    this.#onGranted = onGranted;
    this.#pollMs = pollMs;
  }

  get view(): PairingView {
    return this.#view;
  }

  subscribe(listener: (view: PairingView) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    void this.#run();
  }

  stop(): void {
    this.#abort.abort();
  }

  async #run(): Promise<void> {
    const signal = this.#abort.signal;
    while (!signal.aborted) {
      const created = await this.#api.createPairing();
      if (signal.aborted) return;
      if (!created.ok) {
        this.#emit({ code: null, message: messageFor(created.error) });
        await sleep(this.#pollMs, signal);
        continue;
      }
      this.#emit({ code: created.value.code, message: PAIRING_MESSAGES.waiting });
      const grant = await this.#waitForApproval(created.value.pairingId, created.value.pollSecret, signal);
      if (grant) {
        this.#onGranted(grant);
        return;
      }
    }
  }

  /** La sesión si se aprueba; null si hay que pedir otro código (o se detuvo). */
  async #waitForApproval(pairingId: string, pollSecret: string, signal: AbortSignal): Promise<SessionGrant | null> {
    while (true) {
      await sleep(this.#pollMs, signal);
      if (signal.aborted) return null;
      const claim = await this.#api.claimPairing(pairingId, pollSecret);
      if (signal.aborted) return null;
      if (claim.ok) {
        if (claim.value.status === 'PENDING') {
          this.#emit({ ...this.#view, message: PAIRING_MESSAGES.waiting });
          continue;
        }
        // Un código de TV solo da sesiones DISPLAY; cualquier otra cosa no se usa.
        return claim.value.grant.principal.role === 'DISPLAY' ? claim.value.grant : null;
      }
      const error = claim.error;
      if (error.kind === 'server' && (error.code === 'PAIRING_EXPIRED' || error.code === 'NOT_FOUND')) return null;
      this.#emit({ ...this.#view, message: messageFor(error) });
    }
  }

  #emit(view: PairingView): void {
    this.#view = view;
    for (const listener of this.#listeners) listener(view);
  }
}

function messageFor(error: ApiError): string {
  if (error.kind === 'network') return PAIRING_MESSAGES.offline;
  if (error.kind === 'server' && error.code === 'RATE_LIMITED') return PAIRING_MESSAGES.rateLimited;
  return PAIRING_MESSAGES.serverError;
}

/** "490788" → "490 788", más fácil de dictar y de copiar desde lejos. */
export function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}
