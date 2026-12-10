// Cliente REST de la TV (docs/api/openapi.yaml). Solo lee: la TV no modifica datos (RF-57).
// Cada respuesta se valida con su esquema compartido (ADR-007): si el servidor no cumple
// el contrato, se trata como un error y no como datos.
import type { z } from 'zod';
import { PairingCreated, PairingPending, SessionGrant } from '../../../../../shared/contracts/auth.ts';
import { Catalogs } from '../../../../../shared/contracts/catalogs.ts';
import { OperationsSnapshot } from '../../../../../shared/contracts/incidents.ts';
import { Problem } from '../../../../../shared/contracts/problem.ts';
import type { ProblemCode } from '../../../../../shared/contracts/problem.ts';

export type ApiError =
  /** El servidor respondió con un error RFC 9457 (o con otro estado sin cuerpo válido). */
  | { readonly kind: 'server'; readonly status: number; readonly code: ProblemCode | null; readonly title: string }
  /** No hubo respuesta: servidor apagado, red caída o tiempo agotado. */
  | { readonly kind: 'network'; readonly message: string }
  /** La respuesta no cumple el contrato. */
  | { readonly kind: 'invalid'; readonly message: string };

export type ApiResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ApiError };

export type PairingClaim =
  | { readonly status: 'PENDING'; readonly expiresAt: string }
  | { readonly status: 'GRANTED'; readonly grant: SessionGrant };

export function isSessionLost(error: ApiError): boolean {
  return error.kind === 'server' && error.code === 'UNAUTHENTICATED';
}

export interface RescueNetApiOptions {
  /** Origen del servidor; '' en el navegador (mismo origen, ADR-009). */
  readonly baseUrl?: string;
  readonly token?: () => string | null;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

export class RescueNetApi {
  readonly #base: string;
  readonly #token: () => string | null;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;

  constructor(options: RescueNetApiOptions = {}) {
    this.#base = `${(options.baseUrl ?? '').replace(/\/+$/, '')}/api/v1`;
    this.#token = options.token ?? (() => null);
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.#timeoutMs = options.timeoutMs ?? 10_000;
  }

  /** POST /pairing: la TV pide un código para que lo apruebe un administrador (ADR-004). */
  createPairing(): Promise<ApiResult<PairingCreated>> {
    return this.#request('POST', '/pairing', { deviceType: 'TV' }, { 201: PairingCreated });
  }

  /** POST /pairing/{id}/claim: 202 mientras está pendiente; 200 entrega el token una sola vez. */
  async claimPairing(pairingId: string, pollSecret: string): Promise<ApiResult<PairingClaim>> {
    const result = await this.#request('POST', `/pairing/${encodeURIComponent(pairingId)}/claim`, { pollSecret }, {
      200: SessionGrant,
      202: PairingPending,
    });
    if (!result.ok) return result;
    const value = result.value;
    return {
      ok: true,
      value: 'token' in value ? { status: 'GRANTED', grant: value } : { status: 'PENDING', expiresAt: value.expiresAt },
    };
  }

  /** GET /snapshot/operations: foto inicial (sin nombres de brigadistas para la TV, R-05). */
  operationsSnapshot(): Promise<ApiResult<OperationsSnapshot>> {
    return this.#request('GET', '/snapshot/operations', undefined, { 200: OperationsSnapshot });
  }

  /** GET /catalogs: etiquetas y colores de tipos, prioridades y etapas. */
  catalogs(): Promise<ApiResult<Catalogs>> {
    return this.#request('GET', '/catalogs', undefined, { 200: Catalogs });
  }

  async #request<S extends Record<number, z.ZodType>>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    schemas: S,
  ): Promise<ApiResult<z.infer<S[keyof S]>>> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = this.#token();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response: Response;
    try {
      response = await this.#fetch(`${this.#base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (error) {
      return { ok: false, error: { kind: 'network', message: error instanceof Error ? error.message : String(error) } };
    }

    const json: unknown = await response.json().catch(() => undefined);
    const schema = schemas[response.status];
    if (schema) {
      const parsed = schema.safeParse(json);
      return parsed.success
        ? { ok: true, value: parsed.data as z.infer<S[keyof S]> }
        : { ok: false, error: { kind: 'invalid', message: `${method} ${path}: respuesta ${response.status} fuera del contrato` } };
    }
    const problem = Problem.safeParse(json);
    return {
      ok: false,
      error: {
        kind: 'server',
        status: response.status,
        code: problem.success ? problem.data.code : null,
        title: problem.success ? problem.data.title : `HTTP ${response.status}`,
      },
    };
  }
}
