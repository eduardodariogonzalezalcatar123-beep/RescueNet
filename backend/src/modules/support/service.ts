// Solicitudes de apoyo (CU-15 pedir, CU-09 atender, CU-19 ver). Cada comando, en UNA transacción:
// solicitud, versión del incidente y bitácora (docs/03, ADR-010). Se bloquea primero el incidente,
// como en dispatch, así dos toques casi simultáneos no crean dos solicitudes del mismo tipo (P-05).
//
// Simulación (RNF-10): pedir o atender apoyo solo cambia datos; nunca se contacta a nadie.
import { transactionWithFacts } from '../../platform/bus.ts';
import type { DomainBus } from '../../platform/bus.ts';
import type { DbClient, Pool } from '../../platform/db.ts';
import { AppError } from '../../platform/http-errors.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import type { SupportType } from '../../../../shared/contracts/common.ts';
import type { SupportRequest } from '../../../../shared/contracts/support.ts';
import { actorOf, appendEvent } from '../audit/index.ts';
import {
  audienceOf,
  bumpIncidentVersion,
  findIncidentDetail,
  findIncidentSummary,
  findMissionTarget,
  lockIncident,
} from '../incidents/index.ts';
import * as repo from './repository.ts';
import { findSupportRequests } from './view.ts';

/** CU-15: se puede pedir apoyo desde que se acepta la misión hasta que se controla. */
const SUPPORT_STAGES = new Set(['ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED']);

/** Datos completos (con nombres): realtime decide qué recibe cada sala. */
const FULL = { includeNames: true };

export interface SupportResult {
  /** false: ya existía una pendiente del mismo tipo (200) o ya estaba atendida. */
  created: boolean;
  supportRequest: SupportRequest;
}

export class SupportService {
  private readonly pool: Pool;
  private readonly bus: DomainBus;

  constructor(pool: Pool, bus: DomainBus) {
    this.pool = pool;
    this.bus = bus;
  }

  /** CU-15. Solo el brigadista con la asignación activa, entre ACCEPTED y CONTROLLED. */
  async request(incidentId: string, supportType: SupportType, brigadist: Principal): Promise<SupportResult> {
    const brigadistId = brigadist.brigadist!.id;
    return transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const incident = await lockIncident(client, incidentId);
      if (!incident) throw new AppError('NOT_FOUND', 'Incidente inexistente');
      const active = await repo.findActiveAssignment(client, incidentId);
      if (!active || active.brigadistId !== brigadistId) {
        throw new AppError('NOT_ASSIGNED_TO_YOU', 'Esta misión ya no es tuya');
      }
      if (!SUPPORT_STAGES.has(incident.stage)) {
        const current = await findIncidentDetail(client, incidentId, audienceOf(brigadist));
        throw new AppError('INVALID_TRANSITION', 'En esta etapa no se puede pedir apoyo', {
          detail: 'Se pide apoyo después de aceptar la misión y antes del cierre.',
          current,
        });
      }

      // Toques repetidos: se responde con la pendiente del mismo tipo (P-05).
      const existing = await repo.findPendingOfType(client, incidentId, supportType);
      if (existing) return { created: false, supportRequest: await supportOf(client, existing) };

      const id = await repo.insertSupportRequest(client, { incidentId, assignmentId: active.id, brigadistId, supportType });
      const version = await bumpIncidentVersion(client, incidentId);
      await appendEvent(client, {
        incidentId,
        eventType: 'SUPPORT_REQUESTED',
        actor: actorOf(brigadist),
        incidentVersion: version,
        assignmentId: active.id,
        supportRequestId: id,
        details: { supportType },
      });
      const supportRequest = await supportOf(client, id);
      facts.push({
        type: 'SupportRequested',
        supportRequest,
        incident: (await findIncidentSummary(client, incidentId, FULL))!,
        mission: await findMissionTarget(client, incidentId),
      });
      return { created: true, supportRequest };
    });
  }

  /** CU-09. Solo ADMIN. Si ya estaba atendida, la devuelve sin cambios. */
  async resolve(supportRequestId: string, note: string | undefined, admin: Principal): Promise<SupportRequest> {
    return transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      // El incidente se bloquea antes que la solicitud (mismo orden que request).
      const found = await repo.findSupportCore(client, supportRequestId);
      if (!found) throw new AppError('NOT_FOUND', 'Solicitud de apoyo inexistente');
      await lockIncident(client, found.incidentId);
      const support = (await repo.findSupportCore(client, supportRequestId))!;
      if (support.status === 'RESOLVED') return supportOf(client, supportRequestId);

      await repo.markResolved(client, supportRequestId, admin.user!.id, note || undefined);
      const version = await bumpIncidentVersion(client, support.incidentId);
      await appendEvent(client, {
        incidentId: support.incidentId,
        eventType: 'SUPPORT_RESOLVED',
        actor: actorOf(admin),
        incidentVersion: version,
        supportRequestId,
        details: note ? { note } : {},
      });
      const supportRequest = await supportOf(client, supportRequestId);
      facts.push({
        type: 'SupportResolved',
        supportRequest,
        incident: (await findIncidentSummary(client, support.incidentId, FULL))!,
        mission: await findMissionTarget(client, support.incidentId),
      });
      return supportRequest;
    });
  }

  /** CU-09, CU-19. ADMIN y DISPLAY; la TV las recibe sin nombres (R-05). */
  async list(status: SupportRequest['status'], viewer: Principal): Promise<SupportRequest[]> {
    return findSupportRequests(this.pool, { status }, audienceOf(viewer));
  }
}

async function supportOf(client: DbClient, id: string): Promise<SupportRequest> {
  return (await findSupportRequests(client, { id }, FULL))[0]!;
}
