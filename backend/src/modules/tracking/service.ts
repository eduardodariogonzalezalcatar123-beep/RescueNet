// Ubicación de brigadistas (CU-14; RF-30…33; D-06; P-06).
import { transactionWithFacts } from '../../platform/bus.ts';
import type { DomainBus } from '../../platform/bus.ts';
import type { Pool } from '../../platform/db.ts';
import { AppError } from '../../platform/http-errors.ts';
import { RATE_LIMITS, RateLimiter } from '../../platform/rate-limit.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import type { LocationReport } from '../../../../shared/contracts/location.ts';
import type { TrackPoint } from '../../../../shared/contracts/tracking.ts';
import { lockBrigadist } from '../personnel/index.ts';

export type LocationOutcome = 'ACCEPTED' | 'IGNORED_OLDER';

/** Una marca más de 5 s en el futuro se trata como hora de recepción (H5-E3). */
export const MAX_FUTURE_SKEW_MS = 5_000;

export interface TrackingServiceOptions {
  now?: () => number;
  /** Intervalo mínimo entre puntos de una misma sesión; 0 lo desactiva (pruebas). */
  minReportIntervalMs?: number;
}

export class TrackingService {
  private readonly pool: Pool;
  private readonly bus: DomainBus;
  private readonly now: () => number;
  private readonly reportsPerSession: RateLimiter | undefined;

  constructor(pool: Pool, bus: DomainBus, options: TrackingServiceOptions = {}) {
    this.pool = pool;
    this.bus = bus;
    this.now = options.now ?? Date.now;
    const intervalMs = options.minReportIntervalMs ?? RATE_LIMITS.locationReportsPerSession.windowMs;
    this.reportsPerSession = intervalMs > 0 ? new RateLimiter({ limit: 1, windowMs: intervalMs }, this.now) : undefined;
  }

  /**
   * Guarda la última ubicación; con misión activa, también el punto del recorrido (D-06).
   * Fuera de servicio: 409 NOT_IN_SERVICE (P-06). Un punto con `recordedAt` anterior
   * al último aceptado se ignora (llegó tarde por la red o por un reintento).
   * Como mucho un punto cada 5 s por sesión: el exceso recibe 429 (H5-E2).
   */
  async report(report: LocationReport, brigadist: Principal): Promise<LocationOutcome> {
    this.reportsPerSession?.hit(brigadist.sessionId);
    const brigadistId = brigadist.brigadist!.id;
    const recordedAt = effectiveRecordedAt(new Date(report.recordedAt), this.now());
    return transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const locked = await lockBrigadist(client, brigadistId);
      if (!locked) throw new AppError('NOT_FOUND', 'Brigadista inexistente o inactivo');
      if (locked.availability === 'OFF_DUTY') {
        throw new AppError('NOT_IN_SERVICE', 'Estás fuera de servicio: no se registra tu ubicación');
      }
      if (locked.lastRecordedAt && recordedAt <= locked.lastRecordedAt) return 'IGNORED_OLDER';

      const { rows } = await client.query<{ receivedAt: Date }>(
        `UPDATE brigadists SET last_latitude = $2, last_longitude = $3, last_accuracy_m = $4,
                last_location_source = $5, last_location_at = now(), last_location_recorded_at = $6
          WHERE user_id = $1
          RETURNING last_location_at AS "receivedAt"`,
        [brigadistId, report.latitude, report.longitude, report.accuracyM ?? null, report.source, recordedAt],
      );
      // Recorrido solo durante una misión (D-06, privacidad RNF-09).
      await client.query(
        `INSERT INTO location_points (brigadist_id, assignment_id, latitude, longitude, accuracy_m, source, recorded_at)
         SELECT $1, a.id, $2, $3, $4, $5, $6 FROM assignments a WHERE a.brigadist_id = $1 AND a.status = 'ACTIVE'`,
        [brigadistId, report.latitude, report.longitude, report.accuracyM ?? null, report.source, recordedAt],
      );
      // Un punto ignorado (más antiguo) no publica nada.
      facts.push({
        type: 'LocationUpdated',
        brigadistId,
        lastLocation: {
          latitude: report.latitude,
          longitude: report.longitude,
          accuracyM: report.accuracyM ?? null,
          source: report.source,
          receivedAt: rows[0]!.receivedAt.toISOString(),
        },
      });
      return 'ACCEPTED';
    });
  }

  /** RF-33. Puntos de todas las asignaciones del incidente, en orden de recepción. */
  async track(incidentId: string): Promise<TrackPoint[]> {
    const exists = await this.pool.query('SELECT 1 FROM incidents WHERE id = $1', [incidentId]);
    if (exists.rowCount !== 1) throw new AppError('NOT_FOUND', 'Incidente inexistente');
    const { rows } = await this.pool.query<{
      latitude: number;
      longitude: number;
      accuracyM: number | null;
      source: TrackPoint['source'];
      receivedAt: Date;
    }>(
      `SELECT p.latitude, p.longitude, p.accuracy_m AS "accuracyM", p.source, p.received_at AS "receivedAt"
         FROM location_points p JOIN assignments a ON a.id = p.assignment_id
        WHERE a.incident_id = $1
        ORDER BY p.received_at, p.id`,
      [incidentId],
    );
    return rows.map((row) => ({ ...row, receivedAt: row.receivedAt.toISOString() }));
  }
}

/**
 * Hora con la que se ordena un punto (H5-E3). Si el reloj del dispositivo va
 * adelantado más de MAX_FUTURE_SKEW_MS, se usa la hora de recepción: si no, los
 * puntos siguientes se ignorarían como "más antiguos" hasta que su hora la alcance.
 */
export function effectiveRecordedAt(recordedAt: Date, nowMs: number): Date {
  return recordedAt.getTime() > nowMs + MAX_FUTURE_SKEW_MS ? new Date(nowMs) : recordedAt;
}
