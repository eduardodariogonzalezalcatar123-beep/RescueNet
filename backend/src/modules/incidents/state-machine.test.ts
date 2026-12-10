// Todas las transiciones válidas e inválidas (docs/09, pruebas de H2).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Stage } from '../../../../shared/contracts/common.ts';
import type { Stage as StageType } from '../../../../shared/contracts/common.ts';
import { allowedTargets, availabilityEffect, checkTransition, isActiveStage, targetActor } from './state-machine.ts';
import type { StageActor } from './state-machine.ts';

/** Tabla de E1 §4, escrita aparte del código para compararla. */
const EXPECTED: readonly [StageType, StageType, StageActor][] = [
  ['REGISTERED', 'ASSIGNED', 'ADMIN'],
  ['ASSIGNED', 'ACCEPTED', 'BRIGADIST'],
  ['ASSIGNED', 'REJECTED', 'BRIGADIST'],
  ['REJECTED', 'ASSIGNED', 'ADMIN'],
  ['ACCEPTED', 'EN_ROUTE', 'BRIGADIST'],
  ['EN_ROUTE', 'ON_SITE', 'BRIGADIST'],
  ['ON_SITE', 'CONTROLLED', 'BRIGADIST'],
  ['CONTROLLED', 'CLOSED', 'ADMIN'],
  ['REGISTERED', 'CANCELLED', 'ADMIN'],
  ['ASSIGNED', 'CANCELLED', 'ADMIN'],
  ['REJECTED', 'CANCELLED', 'ADMIN'],
  ['ACCEPTED', 'CANCELLED', 'ADMIN'],
  ['EN_ROUTE', 'CANCELLED', 'ADMIN'],
  ['ON_SITE', 'CANCELLED', 'ADMIN'],
  ['CONTROLLED', 'CANCELLED', 'ADMIN'],
];
const ACTORS: readonly StageActor[] = ['ADMIN', 'BRIGADIST'];

describe('máquina de estados del incidente', () => {
  it('recorre las 9 × 9 × 2 combinaciones: solo las de E1 §4 son válidas', () => {
    let valid = 0;
    for (const from of Stage.options) {
      for (const to of Stage.options) {
        const expected = EXPECTED.find(([f, t]) => f === from && t === to);
        for (const actor of ACTORS) {
          const result = checkTransition(from, to, actor);
          const label = `${from} → ${to} por ${actor}`;
          if (!expected) {
            assert.deepEqual(result, { ok: false, reason: 'INVALID_TRANSITION' }, label);
          } else if (expected[2] === actor) {
            assert.deepEqual(result, { ok: true }, label);
            valid++;
          } else {
            assert.deepEqual(result, { ok: false, reason: 'FORBIDDEN', requiredActor: expected[2] }, label);
          }
        }
      }
    }
    assert.equal(valid, EXPECTED.length);
  });

  it('cada destino tiene un solo actor; REGISTERED no es destino de nadie', () => {
    for (const stage of Stage.options) {
      const actors = new Set(EXPECTED.filter(([, to]) => to === stage).map(([, , actor]) => actor));
      assert.ok(actors.size <= 1, stage);
      assert.equal(targetActor(stage), [...actors][0], stage);
    }
  });

  it('las etapas terminales no tienen salida y las activas sí', () => {
    for (const stage of Stage.options) {
      assert.equal(allowedTargets(stage).length === 0, !isActiveStage(stage), stage);
    }
    assert.deepEqual(Stage.options.filter((s) => !isActiveStage(s)), ['CLOSED', 'CANCELLED']);
  });

  it('el brigadista se libera al rechazar, cerrar o cancelar, y queda en misión al asignar (E1 §8.1)', () => {
    assert.equal(availabilityEffect('ASSIGNED'), 'TO_ON_MISSION');
    for (const stage of ['REJECTED', 'CLOSED', 'CANCELLED'] as const) assert.equal(availabilityEffect(stage), 'TO_AVAILABLE');
    for (const stage of ['ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED'] as const) assert.equal(availabilityEffect(stage), 'NONE');
  });
});
