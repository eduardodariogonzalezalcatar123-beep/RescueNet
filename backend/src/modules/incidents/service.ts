// Casos de uso de incidentes: CU-02 alta, CU-03 lista, CU-04 detalle y bitácora,
// CU-06 edición, P-02 notas. Las transiciones de etapa son de dispatch (H2.4).
import { z } from 'zod';
import { withTransaction } from '../../platform/db.ts';
import { transactionWithFacts } from '../../platform/bus.ts';
import type { DomainBus } from '../../platform/bus.ts';
import type { Pool, Queryable } from '../../platform/db.ts';
import { AppError } from '../../platform/http-errors.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import type {
  IncidentCreate,
  IncidentDetail,
  IncidentEvent,
  IncidentListQuery,
  IncidentPage,
  OperationsSnapshot,
  IncidentUpdate,
  NoteCreate,
} from '../../../../shared/contracts/incidents.ts';
import { actorOf, appendEvent, findNoteById, listIncidentEvents } from '../audit/index.ts';
import type { Audience } from '../personnel/index.ts';
import { listBrigadists } from '../personnel/index.ts';
import { findSupportRequests } from '../support/index.ts';
import * as repo from './repository.ts';
import type { IncidentCore, ListPosition } from './repository.ts';
import { isActiveStage } from './state-machine.ts';
import { findMissionTarget } from './mission-view.ts';

export type Created<T> = { created: boolean; value: T };

/** Datos completos (con nombres): realtime decide qué recibe cada sala. */
const FULL: Audience = { includeNames: true };

export class IncidentsService {
  private readonly pool: Pool;
  private readonly bus: DomainBus;

  constructor(pool: Pool, bus: DomainBus) {
    this.pool = pool;
    this.bus = bus;
  }

  /** CU-02. Idempotente por el `id` del cliente (D-01, docs/06 §4). */
  async register(request: IncidentCreate, admin: Principal): Promise<Created<IncidentDetail>> {
    const created = await transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      if (!(await repo.incidentTypeExists(client, request.typeCode))) {
        throw validationError('typeCode', 'Tipo de incidente inexistente');
      }
      // Primero se busca: un INSERT con conflicto consumiría igualmente un número de folio
      // (la secuencia se evalúa antes de detectar el conflicto). ON CONFLICT queda como
      // protección ante dos envíos simultáneos del mismo id.
      const isNew = !(await repo.incidentExists(client, request.id)) &&
        (await repo.insertIncidentIfNew(client, request, admin.user!.id));
      if (!isNew) {
        const registered = await repo.findRegisteredValues(client, request.id);
        if (!registered || !sameContent(registered, request)) {
          throw new AppError('IDEMPOTENCY_MISMATCH', 'Ese id ya existe con otro contenido', {
            detail: 'Cada incidente nuevo debe usar un id nuevo.',
          });
        }
        return false;
      }
      await appendEvent(client, {
        incidentId: request.id,
        eventType: 'INCIDENT_REGISTERED',
        actor: actorOf(admin),
        incidentVersion: 1,
        details: {},
      });
      // Se publica tras el COMMIT (RT-04); un reintento no publica nada.
      facts.push({ type: 'IncidentRegistered', incident: (await repo.findIncidentSummary(client, request.id, FULL))! });
      return true;
    });
    return { created, value: (await repo.findIncidentDetail(this.pool, request.id, audienceOf(admin)))! };
  }

  /** CU-03. Orden: prioridad (desc), antigüedad (asc). */
  async list(query: IncidentListQuery, viewer: Principal): Promise<IncidentPage> {
    const page = await repo.listIncidents(
      this.pool,
      { scope: query.scope, stage: query.stage, priority: query.priority, limit: query.limit, after: decodeCursor(query.cursor) },
      audienceOf(viewer),
    );
    return {
      items: page.items,
      nextCursor: page.hasMore && page.last ? encodeCursor(page.last) : null,
      serverTime: new Date().toISOString(),
    };
  }

  /**
   * Foto inicial de la operación (ADR-002): incidentes activos, brigadistas y apoyos
   * pendientes en UNA petición. Se lee en una transacción REPEATABLE READ para que
   * las tres listas correspondan al mismo instante.
   */
  async operationsSnapshot(viewer: Principal): Promise<OperationsSnapshot> {
    const audience = audienceOf(viewer);
    return withTransaction(this.pool, async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const incidents = await repo.listIncidents(client, { scope: 'active' }, audience);
      const brigadists = await listBrigadists(client, {}, audience);
      const pendingSupportRequests = await findSupportRequests(client, { status: 'PENDING' }, audience);
      return {
        serverTime: new Date().toISOString(),
        incidents: incidents.items,
        brigadists: brigadists.items,
        pendingSupportRequests,
      };
    });
  }

  /** CU-04. El brigadista solo ve incidentes en los que tiene o tuvo una asignación. */
  async detail(incidentId: string, viewer: Principal): Promise<IncidentDetail> {
    const detail = await repo.findIncidentDetail(this.pool, incidentId, audienceOf(viewer));
    if (!detail) throw notFound();
    if (viewer.role === 'BRIGADIST' && !(await repo.brigadistHasAssignment(this.pool, incidentId, viewer.brigadist!.id))) {
      throw new AppError('FORBIDDEN', 'Ese incidente no te fue asignado');
    }
    return detail;
  }

  async events(incidentId: string): Promise<IncidentEvent[]> {
    if (!(await repo.incidentExists(this.pool, incidentId))) throw notFound();
    return listIncidentEvents(this.pool, incidentId);
  }

  /** CU-06. Solo en etapas activas; los mismos valores no cambian nada ni escriben en la bitácora. */
  async update(incidentId: string, request: IncidentUpdate, admin: Principal): Promise<IncidentDetail> {
    const audience = audienceOf(admin);
    await transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const incident = await repo.lockIncident(client, incidentId);
      if (!incident) throw notFound();
      if (request.expectedVersion !== undefined && request.expectedVersion !== incident.version) {
        throw await conflict(client, 'VERSION_MISMATCH', 'El incidente cambió desde que lo cargaste', incidentId, audience);
      }
      if (!isActiveStage(incident.stage)) {
        throw await conflict(client, 'INVALID_TRANSITION', 'Un incidente cerrado o cancelado no se edita', incidentId, audience);
      }

      const changes = changedFields(incident, request);
      if (changes.length === 0) return;
      const version = await repo.updateIncidentFields(client, incidentId, {
        description: request.description ?? incident.description,
        priorityCode: request.priorityCode ?? incident.priorityCode,
      });
      // Una sola entrada para toda la edición, aunque cambien varios campos (RT-01).
      await appendEvent(client, {
        incidentId,
        eventType: 'INCIDENT_UPDATED',
        actor: actorOf(admin),
        incidentVersion: version,
        details: { changes },
      });
      // Con previousPriorityCode, los clientes derivan la alerta "subió a crítico" (E7 §4).
      facts.push({
        type: 'IncidentUpdated',
        incident: (await repo.findIncidentSummary(client, incidentId, FULL))!,
        previousPriorityCode: changes.some((c) => c.field === 'priorityCode') ? incident.priorityCode : null,
        mission: await findMissionTarget(client, incidentId),
      });
    });
    return (await repo.findIncidentDetail(this.pool, incidentId, audience))!;
  }

  /** P-02. Notas en cualquier etapa; idempotentes por el `id` del cliente. */
  async addNote(incidentId: string, request: NoteCreate, admin: Principal): Promise<Created<IncidentEvent>> {
    return withTransaction(this.pool, async (client) => {
      // El bloqueo del incidente ordena dos envíos simultáneos de la misma nota.
      const incident = await repo.lockIncident(client, incidentId);
      if (!incident) throw notFound();
      const existing = await findNoteById(client, request.id);
      if (existing) {
        if (existing.incidentId !== incidentId || existing.details.text !== request.text) {
          throw new AppError('IDEMPOTENCY_MISMATCH', 'Ese id de nota ya existe con otro contenido');
        }
        return { created: false, value: existing };
      }
      const event = await appendEvent(client, {
        incidentId,
        eventType: 'NOTE_ADDED',
        actor: actorOf(admin),
        // Una nota no cambia el incidente: se registra con su versión actual.
        incidentVersion: incident.version,
        details: { noteId: request.id, text: request.text },
      });
      return { created: true, value: event };
    });
  }
}

export function audienceOf(viewer: Principal): Audience {
  return { includeNames: viewer.role !== 'DISPLAY' };
}

function sameContent(registered: IncidentCore, request: IncidentCreate): boolean {
  return (
    registered.typeCode === request.typeCode &&
    registered.priorityCode === request.priorityCode &&
    registered.description === request.description &&
    registered.latitude === request.location.latitude &&
    registered.longitude === request.location.longitude &&
    registered.locationReference === (request.location.reference ?? null)
  );
}

function changedFields(incident: IncidentCore, request: IncidentUpdate) {
  const changes: { field: 'description' | 'priorityCode'; old: string; new: string }[] = [];
  if (request.description !== undefined && request.description !== incident.description) {
    changes.push({ field: 'description', old: incident.description, new: request.description });
  }
  if (request.priorityCode !== undefined && request.priorityCode !== incident.priorityCode) {
    changes.push({ field: 'priorityCode', old: incident.priorityCode, new: request.priorityCode });
  }
  return changes;
}

async function conflict(
  db: Queryable,
  code: 'VERSION_MISMATCH' | 'INVALID_TRANSITION',
  title: string,
  incidentId: string,
  audience: Audience,
): Promise<AppError> {
  // 409 con el estado vigente: el cliente se actualiza sin otra petición (docs/06 §3).
  return new AppError(code, title, { current: await repo.findIncidentDetail(db, incidentId, audience) });
}

// ── Cursor opaco (docs/06: limit + cursor) ─────────────────────────────────

const CursorPayload = z.tuple([z.number().int(), z.string().min(1).max(64), z.uuid()]);

function encodeCursor(position: ListPosition): string {
  return Buffer.from(JSON.stringify([position.rank, position.createdAt, position.id])).toString('base64url');
}

function decodeCursor(cursor: string | undefined): ListPosition | undefined {
  if (cursor === undefined) return undefined;
  try {
    const [rank, createdAt, id] = CursorPayload.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    if (Number.isNaN(Date.parse(createdAt))) throw new Error('fecha inválida');
    return { rank, createdAt, id };
  } catch {
    throw validationError('cursor', 'Cursor inválido');
  }
}

function notFound(): AppError {
  return new AppError('NOT_FOUND', 'Incidente inexistente');
}

function validationError(path: string, message: string): AppError {
  return new AppError('VALIDATION_FAILED', 'Datos inválidos', { errors: [{ path, message }] });
}
