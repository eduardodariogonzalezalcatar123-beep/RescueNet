// Errores RFC 9457 (docs/api/openapi.yaml, components.schemas.Problem; docs/06 §3).
import { z } from 'zod';

export const ProblemCode = z.enum([
  'VALIDATION_FAILED', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'INVALID_TRANSITION',
  'INCIDENT_NOT_ASSIGNABLE', 'BRIGADIST_UNAVAILABLE', 'NOT_ASSIGNED_TO_YOU', 'VERSION_MISMATCH',
  'IDEMPOTENCY_MISMATCH', 'ON_MISSION', 'NOT_IN_SERVICE', 'PAIRING_EXPIRED', 'RATE_LIMITED', 'INTERNAL_ERROR',
]);
export type ProblemCode = z.infer<typeof ProblemCode>;

export const ProblemFieldError = z.object({ path: z.string(), message: z.string() });
export type ProblemFieldError = z.infer<typeof ProblemFieldError>;

export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: ProblemCode,
  detail: z.string().optional(),
  /** Solo en VALIDATION_FAILED: un elemento por campo inválido. */
  errors: z.array(ProblemFieldError).optional(),
  /** En 409: el estado vigente del recurso afectado. */
  current: z.unknown().optional(),
});
export type Problem = z.infer<typeof Problem>;
