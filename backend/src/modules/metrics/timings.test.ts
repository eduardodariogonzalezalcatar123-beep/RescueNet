import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { timingsFrom } from './timings.ts';
import type { Stage } from '../../../../shared/contracts/common.ts';

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, seconds));

describe('tiempos de atención (E5 §5)', () => {
  it('calcula cada indicador entre las primeras entradas a sus etapas', () => {
    const entered = new Map<Stage, Date>([
      ['REGISTERED', at(0)], ['ASSIGNED', at(10)], ['ACCEPTED', at(25)], ['EN_ROUTE', at(30)],
      ['ON_SITE', at(50)], ['CONTROLLED', at(58)], ['CLOSED', at(59)],
    ]);
    const timings = timingsFrom(entered);
    assert.deepEqual(
      [timings.assignmentSeconds, timings.responseSeconds, timings.travelSeconds, timings.onSiteSeconds, timings.totalSeconds],
      [10, 25, 20, 8, 59],
    );
    assert.equal(Object.keys(timings.stageEnteredAt).length, 7);
  });

  it('deja en null los hitos que aún no ocurrieron', () => {
    const timings = timingsFrom(new Map<Stage, Date>([['REGISTERED', at(0)], ['ASSIGNED', at(5)]]));
    assert.equal(timings.assignmentSeconds, 5);
    assert.equal(timings.responseSeconds, null);
    assert.equal(timings.totalSeconds, null);
  });
});
