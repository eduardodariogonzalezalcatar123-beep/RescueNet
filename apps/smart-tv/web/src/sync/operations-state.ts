// La operación tal como la ve la TV: incidentes activos, brigadistas y apoyos pendientes
// (ADR-002). Mismas reglas de orden que OperationsState de core:sync (E7 §5), aplicadas
// sin mutar: un evento viejo o repetido devuelve el mismo objeto (E7 §6).
import type { IncidentSummary, OperationsSnapshot } from '../../../../../shared/contracts/incidents.ts';
import type { Brigadist, LastLocation } from '../../../../../shared/contracts/personnel.ts';
import type { SupportRequest } from '../../../../../shared/contracts/support.ts';
import type { PriorityCode, Stage } from '../../../../../shared/contracts/common.ts';
import type { RealtimeEventName, RealtimePayload } from '../../../../../shared/contracts/realtime.ts';

export interface OperationsState {
  /** Solo activos (E1 §4); los cerrados y cancelados salen de aquí. */
  readonly incidents: ReadonlyMap<string, IncidentSummary>;
  readonly brigadists: ReadonlyMap<string, Brigadist>;
  readonly pendingSupport: ReadonlyMap<string, SupportRequest>;
  /** Última versión conocida de cada incidente, también de los que ya salieron. */
  readonly incidentVersions: ReadonlyMap<string, number>;
  /** Solicitudes ya atendidas: RESOLVED nunca vuelve a PENDING. */
  readonly resolvedSupport: ReadonlySet<string>;
}

/** Un evento ya validado con su esquema (los de misión no llegan a la sala `displays`). */
export type OperationsEvent = {
  [E in RealtimeEventName]: { readonly name: E; readonly payload: RealtimePayload<E> };
}[RealtimeEventName];

export const EMPTY_OPERATIONS: OperationsState = {
  incidents: new Map(),
  brigadists: new Map(),
  pendingSupport: new Map(),
  incidentVersions: new Map(),
  resolvedSupport: new Set(),
};

const PRIORITY_RANK: Record<PriorityCode, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

export function isActiveStage(stage: Stage): boolean {
  return stage !== 'CLOSED' && stage !== 'CANCELLED';
}

/**
 * Estado a partir de la foto inicial. Conserva las versiones ya conocidas de incidentes
 * que la foto no trae (cerrados mientras tanto): un evento viejo no los hace reaparecer.
 */
export function fromSnapshot(snapshot: OperationsSnapshot, previous: OperationsState = EMPTY_OPERATIONS): OperationsState {
  const incidentVersions = new Map(previous.incidentVersions);
  for (const incident of snapshot.incidents) incidentVersions.set(incident.id, incident.version);
  return {
    incidents: new Map(snapshot.incidents.map((incident) => [incident.id, incident])),
    brigadists: new Map(snapshot.brigadists.map((brigadist) => [brigadist.id, brigadist])),
    pendingSupport: new Map(snapshot.pendingSupportRequests.map((request) => [request.id, request])),
    incidentVersions,
    resolvedSupport: previous.resolvedSupport,
  };
}

/** Aplica un evento con las reglas de E7 §5. */
export function applyEvent(state: OperationsState, event: OperationsEvent): OperationsState {
  switch (event.name) {
    case 'incident.registered':
    case 'incident.changed':
      return withIncident(state, event.payload.incident);
    case 'brigadist.changed':
      return withBrigadist(state, event.payload.brigadist);
    case 'brigadist.location':
      return withLocation(state, event.payload.brigadistId, event.payload.lastLocation);
    case 'support.requested':
    case 'support.resolved':
      return withSupport(state, event.payload.supportRequest);
    default:
      return state;
  }
}

/** Orden del tablero (CU-03), el mismo del servidor y del teléfono: prioridad, antigüedad, id. */
export function sortedIncidents(state: OperationsState): IncidentSummary[] {
  return [...state.incidents.values()].sort(
    (a, b) =>
      PRIORITY_RANK[b.priorityCode] - PRIORITY_RANK[a.priorityCode] ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function withIncident(state: OperationsState, incident: IncidentSummary): OperationsState {
  const known = state.incidentVersions.get(incident.id);
  if (known !== undefined && incident.version <= known) return state;
  const incidents = new Map(state.incidents);
  if (isActiveStage(incident.stage)) incidents.set(incident.id, incident);
  else incidents.delete(incident.id);
  return { ...state, incidents, incidentVersions: new Map(state.incidentVersions).set(incident.id, incident.version) };
}

function withBrigadist(state: OperationsState, brigadist: Brigadist): OperationsState {
  const known = state.brigadists.get(brigadist.id);
  if (known && brigadist.version <= known.version) return state;
  // Si la carga trae una ubicación más vieja que la conocida, se conserva la conocida.
  const lastLocation = newerLocation(known?.lastLocation ?? null, brigadist.lastLocation);
  return { ...state, brigadists: new Map(state.brigadists).set(brigadist.id, { ...brigadist, lastLocation }) };
}

function withLocation(state: OperationsState, brigadistId: string, candidate: LastLocation): OperationsState {
  const known = state.brigadists.get(brigadistId);
  if (!known) return state;
  const lastLocation = newerLocation(known.lastLocation, candidate);
  if (lastLocation === known.lastLocation) return state;
  return { ...state, brigadists: new Map(state.brigadists).set(brigadistId, { ...known, lastLocation }) };
}

function withSupport(state: OperationsState, request: SupportRequest): OperationsState {
  if (state.resolvedSupport.has(request.id)) return state;
  const pendingSupport = new Map(state.pendingSupport);
  if (request.status === 'RESOLVED') {
    pendingSupport.delete(request.id);
    return { ...state, pendingSupport, resolvedSupport: new Set(state.resolvedSupport).add(request.id) };
  }
  pendingSupport.set(request.id, request);
  return { ...state, pendingSupport };
}

/** La ubicación más reciente según `receivedAt` (hora del servidor). */
export function newerLocation(known: LastLocation | null, candidate: LastLocation | null): LastLocation | null {
  if (!known) return candidate;
  if (!candidate) return known;
  const knownAt = Date.parse(known.receivedAt);
  const candidateAt = Date.parse(candidate.receivedAt);
  if (Number.isNaN(knownAt)) return candidate;
  if (Number.isNaN(candidateAt)) return known;
  return candidateAt > knownAt ? candidate : known;
}
