// Lectura de solicitudes de apoyo en el formato del contrato. Crear y atender
// solicitudes (CU-15, CU-09) está en service.ts.
import type { Queryable } from '../../platform/db.ts';
import type { SupportRequest } from '../../../../shared/contracts/support.ts';
import { brigadistRef } from '../personnel/index.ts';
import type { Audience } from '../personnel/index.ts';

export interface SupportFilter {
  id?: string;
  incidentId?: string;
  status?: SupportRequest['status'];
}

export async function findSupportRequests(db: Queryable, filter: SupportFilter, audience: Audience): Promise<SupportRequest[]> {
  const { rows } = await db.query<{
    id: string;
    incidentId: string;
    folio: string;
    brigadistId: string;
    callSign: string;
    displayName: string;
    supportType: SupportRequest['supportType'];
    status: SupportRequest['status'];
    latitude: number | null;
    longitude: number | null;
    createdAt: Date;
    resolvedAt: Date | null;
    resolutionNote: string | null;
  }>(
    `SELECT s.id, s.incident_id AS "incidentId", i.folio, s.brigadist_id AS "brigadistId", b.call_sign AS "callSign", u.display_name AS "displayName",
            s.support_type AS "supportType", s.status, s.latitude, s.longitude, s.created_at AS "createdAt",
            s.resolved_at AS "resolvedAt", s.resolution_note AS "resolutionNote"
       FROM support_requests s
       JOIN incidents i ON i.id = s.incident_id
       JOIN brigadists b ON b.user_id = s.brigadist_id
       JOIN users u ON u.id = s.brigadist_id
      WHERE ($1::uuid IS NULL OR s.incident_id = $1) AND ($2::text IS NULL OR s.status = $2) AND ($3::uuid IS NULL OR s.id = $3)
      ORDER BY s.created_at, s.id`,
    [filter.incidentId ?? null, filter.status ?? null, filter.id ?? null],
  );
  return rows.map((row) => ({
    id: row.id,
    incidentId: row.incidentId,
    incidentFolio: row.folio,
    brigadist: brigadistRef({ id: row.brigadistId, callSign: row.callSign, displayName: row.displayName }, audience),
    supportType: row.supportType,
    status: row.status,
    location: row.latitude !== null && row.longitude !== null ? { latitude: row.latitude, longitude: row.longitude } : null,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolutionNote: row.resolutionNote,
  }));
}
