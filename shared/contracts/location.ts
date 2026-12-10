// Cuerpo de POST /api/v1/me/location (docs/api/openapi.yaml, components.schemas.LocationReport).
import { z } from 'zod';

export const LocationSource = z.enum(['GPS', 'NETWORK', 'SIMULATED']);
export type LocationSource = z.infer<typeof LocationSource>;

export const LocationReport = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).optional(),
  source: LocationSource,
  /** Hora del dispositivo: solo informativa, el servidor usa la suya (ADR-011). */
  recordedAt: z.iso.datetime({ offset: true }),
});
export type LocationReport = z.infer<typeof LocationReport>;
