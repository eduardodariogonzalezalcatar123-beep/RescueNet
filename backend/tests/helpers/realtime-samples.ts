// Cargas de ejemplo que cumplen los contratos, para probar el enrutamiento.
import type { WatchMission } from '../../../shared/contracts/dispatch.ts';
import type { IncidentSummary } from '../../../shared/contracts/incidents.ts';
import type { Brigadist } from '../../../shared/contracts/personnel.ts';
import type { SupportRequest } from '../../../shared/contracts/support.ts';

export const BRIGADIST_ID = '00000000-0000-4000-8000-0000000000b1';
export const OTHER_BRIGADIST_ID = '00000000-0000-4000-8000-0000000000b2';
export const INCIDENT_ID = '00000000-0000-4000-8000-0000000000c1';
const NOW = '2026-12-09T18:42:07.512Z';

export const incident: IncidentSummary = {
  id: INCIDENT_ID,
  folio: 'INC-000123',
  typeCode: 'FIRE',
  priorityCode: 'CRITICAL',
  stage: 'ACCEPTED',
  stageChangedAt: NOW,
  location: { latitude: 19.4326, longitude: -99.1332, reference: 'Simulación' },
  createdAt: NOW,
  version: 3,
  assignedBrigadist: { id: BRIGADIST_ID, callSign: 'B-07', displayName: 'Brigadista Ficticio' },
  pendingSupportCount: 1,
};

export const brigadist: Brigadist = {
  id: BRIGADIST_ID,
  callSign: 'B-07',
  displayName: 'Brigadista Ficticio',
  availability: 'ON_MISSION',
  availabilityChangedAt: NOW,
  version: 4,
  lastLocation: { latitude: 19.43, longitude: -99.13, accuracyM: 8, source: 'SIMULATED', receivedAt: NOW },
  online: true,
  activeIncidentId: INCIDENT_ID,
};

export const mission: WatchMission = {
  assignmentId: '00000000-0000-4000-8000-0000000000a1',
  incidentId: INCIDENT_ID,
  folio: 'INC-000123',
  typeCode: 'FIRE',
  priorityCode: 'CRITICAL',
  description: 'Simulación',
  location: { latitude: 19.4326, longitude: -99.1332, reference: null },
  stage: 'ACCEPTED',
  stageChangedAt: NOW,
  version: 3,
  assignedAt: NOW,
  supportRequests: [],
};

export const supportRequest: SupportRequest = {
  id: '00000000-0000-4000-8000-0000000000d1',
  incidentId: INCIDENT_ID,
  incidentFolio: 'INC-000123',
  brigadist: { id: BRIGADIST_ID, callSign: 'B-07', displayName: 'Brigadista Ficticio' },
  supportType: 'MEDICAL',
  status: 'PENDING',
  location: null,
  createdAt: NOW,
  resolvedAt: null,
  resolutionNote: null,
};
