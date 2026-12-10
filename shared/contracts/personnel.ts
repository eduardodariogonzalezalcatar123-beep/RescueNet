// Brigadistas (docs/api/openapi.yaml: Brigadist, Availability, LastLocation; E1 §5).
import { z } from 'zod';
import { BrigadistRef } from './auth.ts';
import { Timestamp, Uuid } from './common.ts';
import { GeoPoint } from './geo.ts';
import { LocationSource } from './location.ts';

/**
 * Segundos sin ubicación tras los que un brigadista se muestra "sin conexión" (E1 §5).
 * 150 s: dos veces y media el envío del reloj estando disponible (60 s), para que un punto
 * perdido no lo marque desconectado (H5.6). El servidor lo calcula en `online`; la TV lo
 * vuelve a calcular con el paso del tiempo, porque no hay evento cuando una ubicación envejece (H6-D).
 */
export const OFFLINE_AFTER_SECONDS = 150;

export const Availability = z.enum(['AVAILABLE', 'ON_MISSION', 'OFF_DUTY']);
export type Availability = z.infer<typeof Availability>;

export const LastLocation = GeoPoint.extend({
  accuracyM: z.number().min(0).nullable().optional(),
  source: LocationSource,
  receivedAt: Timestamp,
});
export type LastLocation = z.infer<typeof LastLocation>;

export const Brigadist = BrigadistRef.extend({
  availability: Availability,
  availabilityChangedAt: Timestamp,
  version: z.number().int().min(1),
  lastLocation: LastLocation.nullable(),
  /** Calculado: última ubicación reciente (E1 §5). */
  online: z.boolean(),
  activeIncidentId: Uuid.nullable().optional(),
  /** Solo si se pidió nearLat/nearLon. */
  distanceMeters: z.number().optional(),
});
export type Brigadist = z.infer<typeof Brigadist>;

export const AvailabilityUpdate = z.strictObject({ availability: z.enum(['AVAILABLE', 'OFF_DUTY']) });
export type AvailabilityUpdate = z.infer<typeof AvailabilityUpdate>;

/** Parámetros de GET /brigadists. `nearLat` y `nearLon` van juntos. */
export const BrigadistListQuery = z
  .strictObject({
    availability: Availability.optional(),
    nearLat: z.coerce.number().min(-90).max(90).optional(),
    nearLon: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((query) => (query.nearLat === undefined) === (query.nearLon === undefined), {
    message: 'nearLat y nearLon se envían juntos',
    path: ['nearLat'],
  });
export type BrigadistListQuery = z.infer<typeof BrigadistListQuery>;

export const BrigadistList = z.object({ items: z.array(Brigadist), serverTime: Timestamp });
export type BrigadistList = z.infer<typeof BrigadistList>;
