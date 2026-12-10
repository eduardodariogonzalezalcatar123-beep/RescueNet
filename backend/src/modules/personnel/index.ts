// API pública del módulo personnel (docs/03).
export { brigadistRef, findBrigadists, OFFLINE_AFTER_SECONDS } from './brigadist-view.ts';
export type { Audience } from './brigadist-view.ts';
export { lockBrigadist, setAvailability } from './repository.ts';
export type { LockedBrigadist } from './repository.ts';
export { PersonnelService, distanceMeters, listBrigadists } from './service.ts';
export { createPersonnelRouter } from './routes.ts';
