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
