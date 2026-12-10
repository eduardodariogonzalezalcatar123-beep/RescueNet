// Tiempos de atención por incidente (RF-64, E5 §5). Se calculan al consultar,
// desde la primera entrada en cada etapa registrada en la bitácora.
import type { Queryable } from '../../platform/db.ts';
import type { Stage } from '../../../../shared/contracts/common.ts';
import type { Timings } from '../../../../shared/contracts/incidents.ts';

/** Tiempos de atención desde la primera entrada en cada etapa (E5 §5). */
export async function computeTimings(db: Queryable, incidentId: string, createdAt: Date): Promise<Timings> {
  const { rows } = await db.query<{ stage: Stage; enteredAt: Date }>(
    `SELECT to_stage AS stage, min(occurred_at) AS "enteredAt"
       FROM incident_events WHERE incident_id = $1 AND to_stage IS NOT NULL
      GROUP BY to_stage`,
    [incidentId],
  );
  const entered = new Map<Stage, Date>(rows.map((row) => [row.stage, row.enteredAt]));
  entered.set('REGISTERED', createdAt);
  return timingsFrom(entered);
}

/** Pura, para probarla sin base de datos. */
export function timingsFrom(entered: ReadonlyMap<Stage, Date>): Timings {
  const seconds = (from: Stage, to: Stage): number | null => {
    const start = entered.get(from);
    const end = entered.get(to);
    return start && end ? Math.floor((end.getTime() - start.getTime()) / 1000) : null;
  };
  return {
    assignmentSeconds: seconds('REGISTERED', 'ASSIGNED'),
    responseSeconds: seconds('REGISTERED', 'ACCEPTED'),
    travelSeconds: seconds('EN_ROUTE', 'ON_SITE'),
    onSiteSeconds: seconds('ON_SITE', 'CONTROLLED'),
    totalSeconds: seconds('REGISTERED', 'CLOSED'),
    stageEnteredAt: Object.fromEntries([...entered].map(([stage, at]) => [stage, at.toISOString()])),
  };
}

