// Errores HTTP en formato RFC 9457 (docs/06 §3). Los servicios lanzan AppError;
// el manejador final lo convierte en application/problem+json.
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import type { Problem, ProblemCode } from '../../../shared/contracts/problem.ts';

const STATUS_BY_CODE: Record<ProblemCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  INCIDENT_NOT_ASSIGNABLE: 409,
  BRIGADIST_UNAVAILABLE: 409,
  NOT_ASSIGNED_TO_YOU: 409,
  VERSION_MISMATCH: 409,
  IDEMPOTENCY_MISMATCH: 409,
  ON_MISSION: 409,
  NOT_IN_SERVICE: 409,
  PAIRING_EXPIRED: 410,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

export interface AppErrorOptions {
  readonly detail?: string;
  readonly errors?: Problem['errors'];
  /** En 409: estado vigente del recurso (docs/06 §3). */
  readonly current?: unknown;
  /** En 429: segundos de espera (cabecera Retry-After). */
  readonly retryAfterSeconds?: number;
}

export class AppError extends Error {
  readonly code: ProblemCode;
  readonly title: string;
  readonly options: AppErrorOptions;

  constructor(code: ProblemCode, title: string, options: AppErrorOptions = {}) {
    super(title);
    this.code = code;
    this.title = title;
    this.options = options;
  }

  get status(): number {
    return STATUS_BY_CODE[this.code];
  }
}

export function sendProblem(res: Response, error: AppError): void {
  const problem: Problem = {
    type: `/problems/${error.code.toLowerCase().replaceAll('_', '-')}`,
    title: error.title,
    status: error.status,
    code: error.code,
    ...(error.options.detail !== undefined && { detail: error.options.detail }),
    ...(error.options.errors !== undefined && { errors: error.options.errors }),
    ...(error.options.current !== undefined && { current: error.options.current }),
  };
  if (error.options.retryAfterSeconds !== undefined) {
    res.set('Retry-After', String(Math.max(1, Math.ceil(error.options.retryAfterSeconds))));
  }
  res.status(error.status).type('application/problem+json').json(problem);
}

/** Rutas inexistentes bajo /api/v1. */
export const notFoundHandler: RequestHandler = (_req, res) => {
  sendProblem(res, new AppError('NOT_FOUND', 'Recurso inexistente'));
};

/**
 * Manejador final. Un error inesperado responde 500 sin detalles internos
 * (docs/06 §3) y se registra completo en el log del servidor.
 */
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof AppError) {
    sendProblem(res, error);
    return;
  }
  // JSON mal formado o cuerpo demasiado grande (express.json).
  const status = (error as { status?: unknown }).status;
  if (status === 400 || status === 413) {
    sendProblem(res, new AppError('VALIDATION_FAILED', 'Cuerpo de la petición inválido', {
      detail: status === 413 ? 'El cuerpo es demasiado grande' : 'El cuerpo no es JSON válido',
    }));
    return;
  }
  console.error('Error inesperado:', error);
  sendProblem(res, new AppError('INTERNAL_ERROR', 'Error interno del servidor'));
};
