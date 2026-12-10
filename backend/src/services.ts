// Crea los servicios de los módulos sobre un mismo pool. Lo usan main.ts y las pruebas.
import type { Pool } from './platform/db.ts';
import { DomainBus } from './platform/bus.ts';
import { AuthService } from './modules/auth/index.ts';
import type { AuthServiceOptions } from './modules/auth/index.ts';
import { DispatchService } from './modules/dispatch/index.ts';
import { IncidentsService } from './modules/incidents/index.ts';
import { PersonnelService } from './modules/personnel/index.ts';
import { SupportService } from './modules/support/index.ts';
import { TrackingService } from './modules/tracking/index.ts';
import type { TrackingServiceOptions } from './modules/tracking/index.ts';

export function createServices(
  pool: Pool,
  options: { bus?: DomainBus; auth?: AuthServiceOptions; tracking?: TrackingServiceOptions } = {},
) {
  const bus = options.bus ?? new DomainBus();
  return {
    pool,
    bus,
    auth: new AuthService(pool, bus, options.auth),
    incidents: new IncidentsService(pool, bus),
    dispatch: new DispatchService(pool, bus),
    personnel: new PersonnelService(pool, bus),
    support: new SupportService(pool, bus),
    tracking: new TrackingService(pool, bus, options.tracking),
  };
}
