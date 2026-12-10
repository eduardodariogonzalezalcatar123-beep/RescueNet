// Validación de entradas con Zod (ADR-007). Un cuerpo inválido produce
// 400 VALIDATION_FAILED con un elemento por campo (docs/06 §3).
import type { z } from 'zod';
import { AppError } from './http-errors.ts';

/** Valida `body` con `schema` o lanza AppError VALIDATION_FAILED. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  throw new AppError('VALIDATION_FAILED', 'Datos inválidos', {
    errors: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  });
}
