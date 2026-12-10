// Bus interno de hechos de dominio (E3 §2.5, ADR-001): un emisor en memoria del
// propio proceso, sin colas externas. Basta con un solo proceso de backend (RNF-17).
//
// Los hechos se publican SOLO después del COMMIT (RT-04): `transactionWithFacts`
// junta los hechos durante la transacción y los entrega al bus cuando se confirma.
// Si la transacción falla, se descartan. Cada hecho lleva el estado resultante,
// leído dentro de la misma transacción (decisión H3-A), con datos completos:
// `realtime` decide qué recibe cada sala (p. ej. sin displayName para la TV).
import type { PriorityCode } from '../../../shared/contracts/common.ts';
import type { WatchMission } from '../../../shared/contracts/dispatch.ts';
import type { IncidentSummary } from '../../../shared/contracts/incidents.ts';
import type { Brigadist, LastLocation } from '../../../shared/contracts/personnel.ts';
import type { RtMissionEndReason } from '../../../shared/contracts/realtime.ts';
import type { SupportRequest } from '../../../shared/contracts/support.ts';
import { withTransaction } from './db.ts';
import type { DbClient, Pool } from './db.ts';

/** Misión vigente de un brigadista, para avisar a su reloj. */
export interface MissionTarget {
  brigadistId: string;
  mission: WatchMission;
}

export type DomainFact =
  | { type: 'IncidentRegistered'; incident: IncidentSummary }
  | {
      type: 'IncidentUpdated';
      incident: IncidentSummary;
      /** Solo si cambió la prioridad. */
      previousPriorityCode: PriorityCode | null;
      /** Si tiene asignación activa, su reloj recibe mission.changed. */
      mission: MissionTarget | null;
    }
  | {
      type: 'IncidentStageChanged';
      change: 'ACCEPTED' | 'REJECTED' | 'STAGE_CHANGED' | 'CLOSED' | 'CANCELLED';
      incident: IncidentSummary;
      /** Solo mientras la asignación sigue activa (aceptar y avanzar). */
      mission: MissionTarget | null;
    }
  | { type: 'AssignmentCreated'; incident: IncidentSummary; mission: MissionTarget }
  | {
      type: 'AssignmentEnded';
      assignmentId: string;
      incidentId: string;
      folio: string;
      reason: RtMissionEndReason;
      incidentVersion: number;
      brigadist: Brigadist;
    }
  | { type: 'AvailabilityChanged'; brigadist: Brigadist }
  | { type: 'LocationUpdated'; brigadistId: string; lastLocation: LastLocation }
  /** H7: solicitudes de apoyo (decisión H3-D). */
  | { type: 'SupportRequested' | 'SupportResolved'; supportRequest: SupportRequest; incident: IncidentSummary; mission: MissionTarget | null }
  /** Logout: realtime desconecta los sockets de la sesión (E7 §1.2). */
  | { type: 'SessionRevoked'; sessionId: string };

export type FactType = DomainFact['type'];
export type FactListener = (fact: DomainFact) => void;

export class DomainBus {
  private readonly listeners = new Set<FactListener>();

  /** Devuelve una función para cancelar la suscripción. */
  subscribe(listener: FactListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Entrega los hechos en orden a cada suscriptor. Un suscriptor que falla no
   * afecta a los demás ni a la petición: el cambio ya está confirmado y el
   * cliente lo recupera al resincronizar (E7 §6).
   */
  publish(...facts: DomainFact[]): void {
    for (const fact of facts) {
      for (const listener of this.listeners) {
        try {
          listener(fact);
        } catch (error) {
          console.error(`Bus: un suscriptor falló con ${fact.type}:`, error);
        }
      }
    }
  }
}

/**
 * Ejecuta `work` en una transacción y publica los hechos que agregó a `facts`
 * solo si la transacción se confirma (RT-04).
 */
export async function transactionWithFacts<T>(
  pool: Pool,
  bus: DomainBus,
  work: (client: DbClient, facts: DomainFact[]) => Promise<T>,
): Promise<T> {
  const facts: DomainFact[] = [];
  const result = await withTransaction(pool, (client) => work(client, facts));
  bus.publish(...facts);
  return result;
}
