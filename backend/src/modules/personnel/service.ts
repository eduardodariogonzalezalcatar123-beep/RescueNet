// Disponibilidad (CU-16, E1 §5) y lista de brigadistas (CU-05, CU-18; RF-14).
import { transactionWithFacts } from '../../platform/bus.ts';
import type { DomainBus } from '../../platform/bus.ts';
import type { Pool, Queryable } from '../../platform/db.ts';
import { AppError } from '../../platform/http-errors.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import type { AvailabilityUpdate, Brigadist, BrigadistList, BrigadistListQuery } from '../../../../shared/contracts/personnel.ts';
import { findBrigadists } from './brigadist-view.ts';
import type { Audience } from './brigadist-view.ts';
import * as repo from './repository.ts';

export class PersonnelService {
  private readonly pool: Pool;
  private readonly bus: DomainBus;

  constructor(pool: Pool, bus: DomainBus) {
    this.pool = pool;
    this.bus = bus;
  }

  list(query: BrigadistListQuery, audience: Audience): Promise<BrigadistList> {
    return listBrigadists(this.pool, query, audience);
  }

  /** CU-16. Destino explícito: repetirlo es inofensivo. Con misión activa, 409 ON_MISSION. */
  async setOwnAvailability(request: AvailabilityUpdate, brigadist: Principal): Promise<Brigadist> {
    const brigadistId = brigadist.brigadist!.id;
    await transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const locked = await repo.lockBrigadist(client, brigadistId);
      if (!locked) throw new AppError('NOT_FOUND', 'Brigadista inexistente o inactivo');
      if (locked.availability === 'ON_MISSION') {
        const current = (await findBrigadists(client, [brigadistId], { includeNames: true })).get(brigadistId);
        throw new AppError('ON_MISSION', 'No puedes cambiar tu disponibilidad con una misión activa', { current });
      }
      // Repetir el mismo destino no cambia nada ni publica nada.
      if (locked.availability !== request.availability) {
        await repo.setAvailability(client, brigadistId, request.availability);
        const brigadist = (await findBrigadists(client, [brigadistId], { includeNames: true })).get(brigadistId)!;
        facts.push({ type: 'AvailabilityChanged', brigadist });
      }
    });
    return (await findBrigadists(this.pool, [brigadistId], { includeNames: true })).get(brigadistId)!;
  }
}

/** Con `nearLat`/`nearLon` añade la distancia (solo informativa) y ordena por ella. */
export async function listBrigadists(db: Queryable, query: BrigadistListQuery, audience: Audience): Promise<BrigadistList> {
  const ids = await repo.listBrigadistIds(db, query.availability);
  const byId = await findBrigadists(db, ids, audience);
  let items = ids.map((id) => byId.get(id)!);
  if (query.nearLat !== undefined && query.nearLon !== undefined) {
    const near = { latitude: query.nearLat, longitude: query.nearLon };
    items = items
      .map((brigadist) =>
        brigadist.lastLocation ? { ...brigadist, distanceMeters: Math.round(distanceMeters(near, brigadist.lastLocation)) } : brigadist,
      )
      // Sin ubicación conocida, al final; empates por indicativo.
      .sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity) || a.callSign.localeCompare(b.callSign));
  }
  return { items, serverTime: new Date().toISOString() };
}

const EARTH_RADIUS_M = 6_371_008.8;

/** Distancia de gran círculo (haversine). Suficiente para distancias de una ciudad. */
export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
