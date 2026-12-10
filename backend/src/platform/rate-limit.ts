// Límite de intentos con contadores en memoria (docs/06 §5, decisiones H2-F y H2-G).
// Basta con un solo proceso (ADR-001); los contadores se pierden al reiniciar.
import { AppError } from './http-errors.ts';

export interface RateLimitRule {
  readonly limit: number;
  readonly windowMs: number;
}

interface Window {
  count: number;
  resetAt: number;
}

/** Ventana fija por clave: como mucho `limit` eventos cada `windowMs`. */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly rule: RateLimitRule;
  private readonly now: () => number;

  constructor(rule: RateLimitRule, now: () => number = Date.now) {
    this.rule = rule;
    this.now = now;
  }

  /** Lanza RATE_LIMITED si `key` ya agotó su ventana. No cuenta nada. */
  assertAllowed(key: string): void {
    const window = this.current(key);
    if (window && window.count >= this.rule.limit) {
      throw new AppError('RATE_LIMITED', 'Demasiados intentos; espera antes de reintentar', {
        retryAfterSeconds: (window.resetAt - this.now()) / 1000,
      });
    }
  }

  /** Cuenta un evento para `key`. */
  record(key: string): void {
    const now = this.now();
    const window = this.current(key);
    if (window) {
      window.count += 1;
    } else {
      this.windows.set(key, { count: 1, resetAt: now + this.rule.windowMs });
      this.pruneIfLarge(now);
    }
  }

  /** Comprueba y cuenta en un paso: para límites sobre todas las peticiones. */
  hit(key: string): void {
    this.assertAllowed(key);
    this.record(key);
  }

  /** Olvida `key`, p. ej. tras un login correcto. */
  reset(key: string): void {
    this.windows.delete(key);
  }

  private current(key: string): Window | undefined {
    const window = this.windows.get(key);
    if (window && window.resetAt <= this.now()) {
      this.windows.delete(key);
      return undefined;
    }
    return window;
  }

  /** Evita que el mapa crezca sin límite con claves que ya caducaron. */
  private pruneIfLarge(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}

const MINUTE = 60_000;

/** Límites aprobados (H2-G). */
export const RATE_LIMITS = {
  loginFailuresPerUser: { limit: 5, windowMs: 15 * MINUTE },
  loginFailuresPerIp: { limit: 20, windowMs: 15 * MINUTE },
  pairingCreatePerIp: { limit: 10, windowMs: 5 * MINUTE },
  pairingClaimPerIp: { limit: 60, windowMs: MINUTE },
  pairingApproveFailuresPerSession: { limit: 5, windowMs: 15 * MINUTE },
  /** Un punto de ubicación cada 5 s por sesión; el reloj envía cada 15 o 60 s (H5-E2, ADR-003). */
  locationReportsPerSession: { limit: 1, windowMs: 5_000 },
} as const satisfies Record<string, RateLimitRule>;
