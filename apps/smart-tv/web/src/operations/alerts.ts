// Destacados de la TV (RF-56, E7 §4, H7-D). Una alerta no es una entidad: se deriva.
//   - Apoyo pendiente y misión rechazada son estados: se muestran mientras duren, también
//     después de reconectar (la TV es una pantalla de pared; borrarlos al resincronizar
//     escondería algo que sigue sin atenderse).
//   - Crítico nuevo y subida a crítico son avisos: solo por eventos en vivo, 60 s, y nunca
//     dos veces el mismo (S-09).
// Solo cuentan los incidentes activos: un apoyo pendiente de un incidente ya cerrado no se
// destaca (decisión de H7.5).
import type { OperationsEvent, OperationsState } from '../sync/operations-state.ts';
import type { Labels } from './view.ts';

export const CRITICAL_HIGHLIGHT_MS = 60_000;
/** Alertas que caben en la franja; el resto se resume en "y N más". */
export const MAX_STRIP_ALERTS = 3;

export type AlertKind = 'support' | 'rejected' | 'critical';

/** Colores de la franja y del borde de la fila (el texto también dice el tipo: no solo color). */
export const ALERT_COLORS: Readonly<Record<Exclude<AlertKind, 'critical'>, string>> = {
  support: '#ffb74d',
  rejected: '#ef9a9a',
};

export interface LiveCritical {
  readonly key: string;
  readonly incidentId: string;
  readonly upgraded: boolean;
  /** Hora del servidor del evento. */
  readonly atMs: number;
}

/** Crítico nuevo o subida a crítico según E7 §4; null para cualquier otro evento. */
export function criticalOf(event: OperationsEvent): LiveCritical | null {
  const atMs = Date.parse(event.payload.serverTime);
  if (event.name === 'incident.registered') {
    const { incident } = event.payload;
    if (incident.priorityCode !== 'CRITICAL') return null;
    return { key: `critical-new:${incident.id}`, incidentId: incident.id, upgraded: false, atMs };
  }
  if (event.name === 'incident.changed') {
    const { incident, change, previousPriorityCode } = event.payload;
    if (change !== 'UPDATED' || incident.priorityCode !== 'CRITICAL') return null;
    if (previousPriorityCode == null || previousPriorityCode === 'CRITICAL') return null;
    return { key: `critical-up:${incident.id}:${incident.version}`, incidentId: incident.id, upgraded: true, atMs };
  }
  return null;
}

/** Guarda los avisos de crítico recibidos en vivo; cada uno una sola vez. */
export class LiveAlerts {
  readonly #seen = new Set<string>();
  #recent: LiveCritical[] = [];

  onEvent(event: OperationsEvent): void {
    const critical = criticalOf(event);
    if (!critical || this.#seen.has(critical.key)) return;
    this.#seen.add(critical.key);
    this.#recent = [...this.#recent.filter((c) => c.atMs > critical.atMs - CRITICAL_HIGHLIGHT_MS), critical];
  }

  /** Los que siguen dentro de sus 60 s. */
  recent(serverNowMs: number): readonly LiveCritical[] {
    return this.#recent.filter((c) => serverNowMs - c.atMs < CRITICAL_HIGHLIGHT_MS);
  }
}

export interface StripAlert {
  readonly key: string;
  readonly kind: AlertKind;
  readonly incidentId: string;
  /** Tipo en palabras, al inicio de la línea. */
  readonly tag: string;
  readonly text: string;
  readonly color: string;
}

/** Franja de alertas: apoyos, luego rechazos (los más viejos primero), luego críticos (el más reciente primero). */
export function alertStrip(
  state: OperationsState,
  live: readonly LiveCritical[],
  labels: Labels,
): StripAlert[] {
  const support = [...state.pendingSupport.values()]
    .filter((request) => state.incidents.has(request.incidentId))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((request) => ({
      key: `support:${request.id}`,
      kind: 'support' as const,
      incidentId: request.incidentId,
      tag: 'Apoyo',
      text: `${state.incidents.get(request.incidentId)!.folio}: ${request.brigadist.callSign} pide ${labels.supportType(request.supportType).toLowerCase()}`,
      color: ALERT_COLORS.support,
    }));
  const rejected = [...state.incidents.values()]
    .filter((incident) => incident.stage === 'REJECTED')
    .sort((a, b) => Date.parse(a.stageChangedAt) - Date.parse(b.stageChangedAt))
    .map((incident) => ({
      key: `rejected:${incident.id}`,
      kind: 'rejected' as const,
      incidentId: incident.id,
      tag: 'Rechazo',
      text: `${incident.folio}: reasignar`,
      color: ALERT_COLORS.rejected,
    }));
  const critical = [...live]
    .filter((c) => state.incidents.get(c.incidentId)?.priorityCode === 'CRITICAL')
    .sort((a, b) => b.atMs - a.atMs)
    .map((c) => ({
      key: c.key,
      kind: 'critical' as const,
      incidentId: c.incidentId,
      tag: 'Crítico',
      text: `${state.incidents.get(c.incidentId)!.folio}: ${c.upgraded ? 'subió a crítico' : 'incidente nuevo'}`,
      color: labels.priorityColor('CRITICAL'),
    }));
  return [...support, ...rejected, ...critical];
}

/** Color del borde de cada fila con alerta: el de su alerta más importante (la primera de la franja). */
export function alertBorders(alerts: readonly StripAlert[]): ReadonlyMap<string, string> {
  const borders = new Map<string, string>();
  for (const alert of alerts) if (!borders.has(alert.incidentId)) borders.set(alert.incidentId, alert.color);
  return borders;
}
