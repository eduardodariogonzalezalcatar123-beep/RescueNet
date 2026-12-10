// Lo que muestra el centro de operaciones, calculado a partir del estado sincronizado y
// de la hora del servidor. Sin React (H6-C): la pantalla solo pinta estos valores.
import type { Catalogs } from '../../../../../shared/contracts/catalogs.ts';
import type { PriorityCode, Stage } from '../../../../../shared/contracts/common.ts';
import type { Availability, Brigadist } from '../../../../../shared/contracts/personnel.ts';
import { OFFLINE_AFTER_SECONDS } from '../../../../../shared/contracts/personnel.ts';
import { sortedIncidents } from '../sync/operations-state.ts';
import type { OperationsState } from '../sync/operations-state.ts';

/** Etiquetas y colores del catálogo; sin catálogo (o un código nuevo), el propio código. */
export class Labels {
  readonly #types: ReadonlyMap<string, string>;
  readonly #priorities: ReadonlyMap<string, { label: string; color: string }>;
  readonly #stages: ReadonlyMap<string, string>;
  readonly #supportTypes: ReadonlyMap<string, string>;

  constructor(catalogs: Catalogs | null) {
    this.#types = new Map(catalogs?.incidentTypes.map((t) => [t.code, t.label]) ?? []);
    this.#priorities = new Map(catalogs?.priorityLevels.map((p) => [p.code, { label: p.label, color: p.colorHex }]) ?? []);
    this.#stages = new Map(catalogs?.stages.map((s) => [s.code, s.label]) ?? []);
    this.#supportTypes = new Map(catalogs?.supportTypes.map((s) => [s.code, s.label]) ?? []);
  }

  type(code: string): string {
    return this.#types.get(code) ?? code;
  }

  priority(code: PriorityCode): string {
    return this.#priorities.get(code)?.label ?? code;
  }

  /** Color de la prioridad (NOM-003, del catálogo); gris si no se conoce. */
  priorityColor(code: PriorityCode): string {
    return this.#priorities.get(code)?.color ?? '#9E9E9E';
  }

  stage(code: Stage): string {
    return this.#stages.get(code) ?? code;
  }

  supportType(code: string): string {
    return this.#supportTypes.get(code) ?? code;
  }
}

/** E1 §5: "sin conexión" si la última ubicación tiene 150 s o más (misma regla que el servidor). */
export function isOnline(brigadist: Brigadist, serverNowMs: number): boolean {
  if (!brigadist.lastLocation) return false;
  const receivedAt = Date.parse(brigadist.lastLocation.receivedAt);
  return !Number.isNaN(receivedAt) && serverNowMs - receivedAt < OFFLINE_AFTER_SECONDS * 1000;
}

export interface BoardRow {
  readonly id: string;
  readonly folio: string;
  readonly type: string;
  readonly priority: string;
  readonly priorityColor: string;
  readonly stage: string;
  /** Rechazado: la coordinación tiene que reasignarlo (E7 §4). */
  readonly needsReassignment: boolean;
  /** Indicativo del brigadista asignado; la TV no recibe nombres (R-05). */
  readonly callSign: string | null;
  readonly pendingSupport: number;
  /** RF-53: segundos en la etapa actual y desde el registro. */
  readonly secondsInStage: number;
  readonly secondsTotal: number;
}

/** RF-51 y RF-53: incidentes activos en el orden del servidor, con sus tiempos. */
export function boardRows(state: OperationsState, labels: Labels, serverNowMs: number): BoardRow[] {
  const since = (timestamp: string) => Math.max(0, Math.floor((serverNowMs - Date.parse(timestamp)) / 1000));
  return sortedIncidents(state).map((incident) => ({
    id: incident.id,
    folio: incident.folio,
    type: labels.type(incident.typeCode),
    priority: labels.priority(incident.priorityCode),
    priorityColor: labels.priorityColor(incident.priorityCode),
    stage: incident.stage === 'REJECTED' ? `${labels.stage('REJECTED')}: necesita reasignación` : labels.stage(incident.stage),
    needsReassignment: incident.stage === 'REJECTED',
    callSign: incident.assignedBrigadist?.callSign ?? null,
    pendingSupport: incident.pendingSupportCount,
    secondsInStage: since(incident.stageChangedAt),
    secondsTotal: since(incident.createdAt),
  }));
}

/** Las filas que caben y cuántas quedan fuera ("y N más"). */
export function visibleRows<T>(rows: readonly T[], max: number): { rows: readonly T[]; hidden: number } {
  return rows.length <= max ? { rows, hidden: 0 } : { rows: rows.slice(0, max), hidden: rows.length - max };
}

export interface UnitsSummary {
  /** RF-52: total por disponibilidad. */
  readonly counts: Readonly<Record<Availability, number>>;
  /** Los disponibles, por indicativo. */
  readonly available: readonly { readonly id: string; readonly callSign: string; readonly online: boolean }[];
  /** En servicio (disponibles o en misión) pero sin ubicación reciente. */
  readonly offlineInService: number;
}

export function unitsSummary(state: OperationsState, serverNowMs: number): UnitsSummary {
  const counts: Record<Availability, number> = { AVAILABLE: 0, ON_MISSION: 0, OFF_DUTY: 0 };
  const available: { id: string; callSign: string; online: boolean }[] = [];
  let offlineInService = 0;
  for (const brigadist of state.brigadists.values()) {
    counts[brigadist.availability]++;
    if (brigadist.availability === 'OFF_DUTY') continue;
    const online = isOnline(brigadist, serverNowMs);
    if (!online) offlineInService++;
    if (brigadist.availability === 'AVAILABLE') available.push({ id: brigadist.id, callSign: brigadist.callSign, online });
  }
  available.sort((a, b) => a.callSign.localeCompare(b.callSign, 'es'));
  return { counts, available, offlineInService };
}

export interface MapPoints {
  readonly incidents: readonly {
    readonly id: string;
    readonly latitude: number;
    readonly longitude: number;
    readonly color: string;
    readonly label: string;
  }[];
  /** Solo los que están en servicio y tienen ubicación (fuera de servicio no se rastrea, RNF-09). */
  readonly brigadists: readonly {
    readonly id: string;
    readonly latitude: number;
    readonly longitude: number;
    readonly availability: Availability;
    readonly online: boolean;
    readonly label: string;
  }[];
}

/** RF-50: incidentes con el color de su prioridad y brigadistas por disponibilidad. */
export function mapPoints(state: OperationsState, labels: Labels, serverNowMs: number): MapPoints {
  return {
    incidents: sortedIncidents(state).map((incident) => ({
      id: incident.id,
      latitude: incident.location.latitude,
      longitude: incident.location.longitude,
      color: labels.priorityColor(incident.priorityCode),
      label: incident.folio,
    })),
    brigadists: [...state.brigadists.values()]
      .filter((b) => b.availability !== 'OFF_DUTY' && b.lastLocation !== null)
      .map((b) => ({
        id: b.id,
        latitude: b.lastLocation!.latitude,
        longitude: b.lastLocation!.longitude,
        availability: b.availability,
        online: isOnline(b, serverNowMs),
        label: b.callSign,
      })),
  };
}

/** Cronómetro para leerse de lejos: "04:16", "1:02:05". */
export function formatChrono(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${two(s % 60)}` : `${two(minutes)}:${two(s % 60)}`;
}
