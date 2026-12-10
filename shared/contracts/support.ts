// Solicitudes de apoyo (docs/api/openapi.yaml: SupportRequest; V-07).
import { z } from 'zod';
import { BrigadistRef } from './auth.ts';
import { SupportType, Timestamp, Uuid } from './common.ts';
import { GeoPoint } from './geo.ts';

export const SupportRequest = z.object({
  id: Uuid,
  incidentId: Uuid,
  incidentFolio: z.string().optional(),
  brigadist: BrigadistRef,
  supportType: SupportType,
  status: z.enum(['PENDING', 'RESOLVED']),
  location: GeoPoint.nullable().optional(),
  createdAt: Timestamp,
  resolvedAt: Timestamp.nullable().optional(),
  resolutionNote: z.string().nullable().optional(),
});
export type SupportRequest = z.infer<typeof SupportRequest>;

/** POST /incidents/{incidentId}/support-requests (CU-15). */
export const SupportRequestCreate = z.strictObject({ supportType: SupportType });
export type SupportRequestCreate = z.infer<typeof SupportRequestCreate>;

/** POST /support-requests/{id}/resolve (CU-09). El cuerpo es opcional. */
export const SupportResolveRequest = z.strictObject({ note: z.string().trim().max(500).optional() });
export type SupportResolveRequest = z.infer<typeof SupportResolveRequest>;

/** GET /support-requests. */
export const SupportRequestList = z.object({ items: z.array(SupportRequest) });
export type SupportRequestList = z.infer<typeof SupportRequestList>;
