// Ciclo operativo (CU-05, 07, 08, 11, 12, 13). Cada comando, en UNA transacción:
// etapa del incidente, asignación, disponibilidad del brigadista y bitácora (docs/03, ADR-010).
// Orden de bloqueo fijo: primero el incidente, después el brigadista (evita interbloqueos).
import { transactionWithFacts } from '../../platform/bus.ts';
import { withTransaction } from '../../platform/db.ts';
import type { DomainBus, DomainFact } from '../../platform/bus.ts';
import type { DbClient, Pool } from '../../platform/db.ts';
import { AppError } from '../../platform/http-errors.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import type { CommandResult, StageCommand, WatchSnapshot } from '../../../../shared/contracts/dispatch.ts';
import type { EventType } from '../../../../shared/contracts/incidents.ts';
import { actorOf, appendEvent } from '../audit/index.ts';
import {
  audienceOf,
  availabilityEffect,
  checkTransition,
  findActiveMission,
  findIncidentDetail,
  findIncidentSummary,
  findMissionTarget,
  lockIncident,
  setIncidentStage,
  targetActor,
} from '../incidents/index.ts';
import type { IncidentCore } from '../incidents/index.ts';
import { findBrigadists, lockBrigadist, setAvailability } from '../personnel/index.ts';
import * as repo from './repository.ts';
import type { AssignmentRow } from './repository.ts';

export class DispatchService {
  private readonly pool: Pool;
  private readonly bus: DomainBus;

  constructor(pool: Pool, bus: DomainBus) {
    this.pool = pool;
    this.bus = bus;
  }

  /** CU-05. Incidente en REGISTERED o REJECTED y brigadista AVAILABLE. */
  async assign(incidentId: string, brigadistId: string, admin: Principal): Promise<CommandResult> {
    const changed = await transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const incident = await lockExistingIncident(client, incidentId);
      const latest = await repo.findLatestAssignment(client, incidentId);
      // Reintento: ya está asignado a ese mismo brigadista.
      if (incident.stage === 'ASSIGNED' && latest?.status === 'ACTIVE' && latest.brigadistId === brigadistId) return false;

      if (checkTransition(incident.stage, 'ASSIGNED', 'ADMIN').ok !== true) {
        throw await incidentConflict(client, 'INCIDENT_NOT_ASSIGNABLE', 'El incidente ya no se puede asignar', incidentId, admin);
      }
      const brigadist = await lockBrigadist(client, brigadistId);
      if (!brigadist) throw new AppError('NOT_FOUND', 'Brigadista inexistente o inactivo');
      if (brigadist.availability !== 'AVAILABLE') {
        const current = (await findBrigadists(client, [brigadistId], audienceOf(admin))).get(brigadistId);
        throw new AppError('BRIGADIST_UNAVAILABLE', 'El brigadista ya no está disponible', {
          detail: `${brigadist.callSign} está ${brigadist.availability === 'ON_MISSION' ? 'en misión' : 'fuera de servicio'}.`,
          current,
        });
      }

      const assignmentId = await repo.insertAssignment(client, { incidentId, brigadistId, assignedBy: admin.user!.id });
      const version = await setIncidentStage(client, incidentId, 'ASSIGNED');
      await setAvailability(client, brigadistId, 'ON_MISSION');
      await appendEvent(client, {
        incidentId,
        eventType: 'ASSIGNED',
        fromStage: incident.stage,
        toStage: 'ASSIGNED',
        actor: actorOf(admin),
        incidentVersion: version,
        assignmentId,
        details: { brigadistId, callSign: brigadist.callSign },
      });
      // Hechos con el estado ya escrito (H3-A); se publican tras el COMMIT (RT-04).
      const mission = (await findActiveMission(client, brigadistId))!;
      facts.push(
        { type: 'AssignmentCreated', incident: await summaryOf(client, incidentId), mission: { brigadistId, mission } },
        { type: 'AvailabilityChanged', brigadist: await brigadistOf(client, brigadistId) },
      );
      return true;
    });
    return this.result(changed, incidentId, admin);
  }

  /** CU-07, 08, 11, 12, 13. Destino explícito; repetirlo con la misma asignación no cambia nada. */
  async changeStage(incidentId: string, command: StageCommand, principal: Principal): Promise<CommandResult> {
    const target = command.target;
    const actor = principal.role === 'ADMIN' ? 'ADMIN' : principal.role === 'BRIGADIST' ? 'BRIGADIST' : undefined;
    // Permiso por destino, antes de mirar el incidente: el brigadista no cierra ni cancela.
    if (!actor || targetActor(target) !== actor) {
      throw new AppError('FORBIDDEN', 'Tu rol no puede llevar el incidente a esa etapa');
    }

    const changed = await transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const incident = await lockExistingIncident(client, incidentId);
      const latest = await repo.findLatestAssignment(client, incidentId);

      if (actor === 'BRIGADIST') {
        const own = latest !== undefined && latest.brigadistId === principal.brigadist!.id;
        // Reintento: ya está en el destino por esta misma asignación.
        if (incident.stage === target && own) return false;
        // Cancelada, reasignada o nunca suya: el reloj vuelve a su foto inicial (docs/06 §3).
        if (!own || latest.status !== 'ACTIVE') {
          throw new AppError('NOT_ASSIGNED_TO_YOU', 'Esta misión ya no es tuya');
        }
      } else if (incident.stage === target) {
        return false;
      }

      if (checkTransition(incident.stage, target, actor).ok !== true) {
        throw await incidentConflict(client, 'INVALID_TRANSITION', 'La etapa actual no permite ese cambio', incidentId, principal);
      }
      await this.applyTransition(client, incident, latest, command, principal, facts);
      return true;
    });
    return this.result(changed, incidentId, principal);
  }

  private async applyTransition(
    client: DbClient,
    incident: IncidentCore,
    latest: AssignmentRow | undefined,
    command: StageCommand,
    principal: Principal,
    facts: DomainFact[],
  ): Promise<void> {
    const target = command.target;
    const active = latest?.status === 'ACTIVE' ? latest : undefined;
    // Se bloquea al brigadista (después del incidente) solo si cambia su disponibilidad.
    if (active && availabilityEffect(target) === 'TO_AVAILABLE') {
      await lockBrigadist(client, active.brigadistId);
    }

    let eventType: EventType = 'STAGE_CHANGED';
    let details: Record<string, unknown> = {};
    switch (command.target) {
      case 'ACCEPTED':
        await repo.markAccepted(client, active!.id);
        eventType = 'ACCEPTED';
        break;
      case 'REJECTED':
        await repo.endAssignment(client, active!.id, 'REJECTED', command.reason);
        eventType = 'REJECTED';
        details = { reason: command.reason };
        break;
      case 'CLOSED':
        await repo.endAssignment(client, active!.id, 'COMPLETED');
        eventType = 'CLOSED';
        details = command.note ? { note: command.note } : {};
        break;
      case 'CANCELLED':
        // Se puede cancelar sin asignación activa (REGISTERED o REJECTED).
        if (active) await repo.endAssignment(client, active.id, 'CANCELLED');
        eventType = 'CANCELLED';
        details = { reason: command.reason };
        break;
      default:
        break; // EN_ROUTE, ON_SITE, CONTROLLED: solo cambia la etapa.
    }

    const version = await setIncidentStage(client, incident.id, target);
    if (active && availabilityEffect(target) === 'TO_AVAILABLE') {
      await setAvailability(client, active.brigadistId, 'AVAILABLE');
    }
    await appendEvent(client, {
      incidentId: incident.id,
      eventType,
      fromStage: incident.stage,
      toStage: target,
      actor: actorOf(principal),
      incidentVersion: version,
      ...(latest && { assignmentId: latest.id }),
      details,
    });

    // Hechos con el estado ya escrito (H3-A); se publican tras el COMMIT (RT-04).
    const change = target === 'EN_ROUTE' || target === 'ON_SITE' || target === 'CONTROLLED' ? 'STAGE_CHANGED' : target;
    facts.push({
      type: 'IncidentStageChanged',
      change,
      incident: await summaryOf(client, incident.id),
      // Mientras la asignación sigue activa, el reloj recibe mission.changed.
      mission: await findMissionTarget(client, incident.id),
    });
    if (active && availabilityEffect(target) === 'TO_AVAILABLE') {
      const brigadist = await brigadistOf(client, active.brigadistId);
      facts.push(
        {
          type: 'AssignmentEnded',
          assignmentId: active.id,
          incidentId: incident.id,
          folio: (await summaryOf(client, incident.id)).folio,
          reason: target as 'REJECTED' | 'CLOSED' | 'CANCELLED',
          incidentVersion: version,
          brigadist,
        },
        { type: 'AvailabilityChanged', brigadist },
      );
    }
  }

  /** GET /me/mission. */
  mission(brigadist: Principal): Promise<WatchSnapshot> {
    return watchSnapshot(this.pool, brigadist);
  }

  private async result(changed: boolean, incidentId: string, viewer: Principal): Promise<CommandResult> {
    const incident = (await findIncidentDetail(this.pool, incidentId, audienceOf(viewer)))!;
    return { changed, incident, serverTime: new Date().toISOString() };
  }
}

async function lockExistingIncident(client: DbClient, incidentId: string): Promise<IncidentCore> {
  const incident = await lockIncident(client, incidentId);
  if (!incident) throw new AppError('NOT_FOUND', 'Incidente inexistente');
  return incident;
}

/** 409 con el incidente vigente en `current`: el cliente se actualiza sin otra petición. */
async function incidentConflict(
  client: DbClient,
  code: 'INVALID_TRANSITION' | 'INCIDENT_NOT_ASSIGNABLE',
  title: string,
  incidentId: string,
  viewer: Principal,
): Promise<AppError> {
  const current = await findIncidentDetail(client, incidentId, audienceOf(viewer));
  return new AppError(code, title, { current });
}

/** Foto inicial del reloj (ADR-002): su disponibilidad y su misión activa, si hay. */
async function watchSnapshot(pool: Pool, brigadist: Principal): Promise<WatchSnapshot> {
  const brigadistId = brigadist.brigadist!.id;
  return withReadSnapshot(pool, async (client) => {
    const self = (await findBrigadists(client, [brigadistId], { includeNames: true })).get(brigadistId);
    if (!self) throw new AppError('NOT_FOUND', 'Brigadista inexistente o inactivo');
    return { serverTime: new Date().toISOString(), brigadist: self, mission: await findActiveMission(client, brigadistId) };
  });
}

/** Lecturas coherentes entre sí: una transacción REPEATABLE READ de solo lectura. */
async function withReadSnapshot<T>(pool: Pool, work: (client: DbClient) => Promise<T>): Promise<T> {
  return withTransaction(pool, async (client) => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return work(client);
  });
}

/** Datos completos (con nombres): realtime decide qué recibe cada sala. */
const FULL = { includeNames: true };

async function summaryOf(client: DbClient, incidentId: string) {
  return (await findIncidentSummary(client, incidentId, FULL))!;
}

async function brigadistOf(client: DbClient, brigadistId: string) {
  return (await findBrigadists(client, [brigadistId], FULL)).get(brigadistId)!;
}
