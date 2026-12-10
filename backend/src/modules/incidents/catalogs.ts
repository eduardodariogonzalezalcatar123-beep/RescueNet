// GET /catalogs (docs/06 §2.1). Tipos y prioridades salen de sus tablas (D-03);
// etapas, motivos de rechazo y tipos de apoyo están ligados al código y sus
// etiquetas son las aprobadas en E5 §4 y E2 (P-03, P-04).
import type { Pool } from '../../platform/db.ts';
import { DEFAULT_MAP_DEFAULTS } from '../../../../shared/contracts/catalogs.ts';
import type { Catalogs, MapDefaults } from '../../../../shared/contracts/catalogs.ts';
import type { RejectionReason, Stage, SupportType } from '../../../../shared/contracts/common.ts';

const STAGES: readonly { code: Stage; label: string; active: boolean }[] = [
  { code: 'REGISTERED', label: 'Registrado', active: true },
  { code: 'ASSIGNED', label: 'Asignado', active: true },
  { code: 'REJECTED', label: 'Rechazado', active: true },
  { code: 'ACCEPTED', label: 'Aceptado', active: true },
  { code: 'EN_ROUTE', label: 'En camino', active: true },
  { code: 'ON_SITE', label: 'En sitio', active: true },
  { code: 'CONTROLLED', label: 'Controlado', active: true },
  { code: 'CLOSED', label: 'Cerrado', active: false },
  { code: 'CANCELLED', label: 'Cancelado', active: false },
];

const REJECTION_REASONS: readonly { code: RejectionReason; label: string }[] = [
  { code: 'BUSY', label: 'Ocupado' },
  { code: 'TOO_FAR', label: 'Demasiado lejos' },
  { code: 'NO_EQUIPMENT', label: 'Sin equipo adecuado' },
  { code: 'OTHER', label: 'Otro' },
];

const SUPPORT_TYPES: readonly { code: SupportType; label: string }[] = [
  { code: 'MEDICAL', label: 'Médico' },
  { code: 'FIRE', label: 'Bomberos' },
  { code: 'SECURITY', label: 'Seguridad' },
  { code: 'STAFF', label: 'Refuerzo de personal' },
  { code: 'OTHER', label: 'Otro' },
];

export async function loadCatalogs(pool: Pool, mapDefaults: MapDefaults = DEFAULT_MAP_DEFAULTS): Promise<Catalogs> {
  const [types, priorities] = await Promise.all([
    pool.query<{ code: string; label: string }>('SELECT code, label_es AS label FROM incident_types ORDER BY code'),
    pool.query<{ code: string; label: string; rank: number; colorHex: string }>(
      'SELECT code, label_es AS label, rank, color_hex AS "colorHex" FROM priority_levels ORDER BY rank',
    ),
  ]);
  return {
    // La clave de ícono se deriva del código (FIRE → fire); los íconos llegan con la simbología (H8).
    incidentTypes: types.rows.map((type) => ({ ...type, iconKey: type.code.toLowerCase() })),
    priorityLevels: priorities.rows,
    stages: [...STAGES],
    rejectionReasons: [...REJECTION_REASONS],
    supportTypes: [...SUPPORT_TYPES],
    mapDefaults,
  };
}
