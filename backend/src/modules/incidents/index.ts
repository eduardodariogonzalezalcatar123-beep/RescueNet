// API pública del módulo incidents (docs/03).
export { IncidentsService, audienceOf } from './service.ts';
export { createIncidentsRouter } from './routes.ts';
export { allowedTargets, availabilityEffect, checkTransition, isActiveStage, targetActor } from './state-machine.ts';
export { bumpIncidentVersion, findIncidentDetail, findIncidentSummary, lockIncident, setIncidentStage } from './repository.ts';
export { findActiveMission, findMissionTarget } from './mission-view.ts';
export type { MissionTarget } from './mission-view.ts';
export type { IncidentCore } from './repository.ts';
export type { AvailabilityEffect, StageActor, TransitionCheck } from './state-machine.ts';
