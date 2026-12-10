// Máquina de estados del incidente (E1 §4, M-05). Función pura y fuente única de
// las transiciones: la base de datos solo valida que la etapa sea una de las 9 (E5 §4).
import type { Stage } from '../../../../shared/contracts/common.ts';

export type StageActor = 'ADMIN' | 'BRIGADIST';

/**
 * Para cada etapa, los destinos permitidos y quién puede provocarlos.
 * Cancelar se permite desde cualquier etapa activa (E1 §4 tabla, CU-07).
 */
const TRANSITIONS: Readonly<Record<Stage, Readonly<Partial<Record<Stage, StageActor>>>>> = {
  REGISTERED: { ASSIGNED: 'ADMIN', CANCELLED: 'ADMIN' },
  ASSIGNED: { ACCEPTED: 'BRIGADIST', REJECTED: 'BRIGADIST', CANCELLED: 'ADMIN' },
  REJECTED: { ASSIGNED: 'ADMIN', CANCELLED: 'ADMIN' },
  ACCEPTED: { EN_ROUTE: 'BRIGADIST', CANCELLED: 'ADMIN' },
  EN_ROUTE: { ON_SITE: 'BRIGADIST', CANCELLED: 'ADMIN' },
  ON_SITE: { CONTROLLED: 'BRIGADIST', CANCELLED: 'ADMIN' },
  CONTROLLED: { CLOSED: 'ADMIN', CANCELLED: 'ADMIN' },
  CLOSED: {},
  CANCELLED: {},
};

const TERMINAL_STAGES: ReadonlySet<Stage> = new Set(['CLOSED', 'CANCELLED']);

export function isActiveStage(stage: Stage): boolean {
  return !TERMINAL_STAGES.has(stage);
}

export type TransitionCheck =
  | { ok: true }
  | { ok: false; reason: 'INVALID_TRANSITION' }
  | { ok: false; reason: 'FORBIDDEN'; requiredActor: StageActor };

/** ¿Puede `actor` llevar el incidente de `from` a `to`? */
export function checkTransition(from: Stage, to: Stage, actor: StageActor): TransitionCheck {
  const requiredActor = TRANSITIONS[from][to];
  if (!requiredActor) return { ok: false, reason: 'INVALID_TRANSITION' };
  if (requiredActor !== actor) return { ok: false, reason: 'FORBIDDEN', requiredActor };
  return { ok: true };
}

/** Quién puede llevar un incidente a `to`: cada destino tiene un solo actor (E1 §4). */
export function targetActor(to: Stage): StageActor | undefined {
  for (const targets of Object.values(TRANSITIONS)) {
    if (targets[to]) return targets[to];
  }
  return undefined;
}

/** Destinos alcanzables desde `from`, con su actor. */
export function allowedTargets(from: Stage): readonly { to: Stage; actor: StageActor }[] {
  return Object.entries(TRANSITIONS[from]).map(([to, actor]) => ({ to: to as Stage, actor: actor! }));
}

/** Efecto de la transición sobre la disponibilidad del brigadista asignado (E1 §4 y §8.1-3). */
export type AvailabilityEffect = 'TO_ON_MISSION' | 'TO_AVAILABLE' | 'NONE';

export function availabilityEffect(to: Stage): AvailabilityEffect {
  if (to === 'ASSIGNED') return 'TO_ON_MISSION';
  if (to === 'REJECTED' || to === 'CLOSED' || to === 'CANCELLED') return 'TO_AVAILABLE';
  return 'NONE';
}
