import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LocationReport } from './location.ts';

const valid = {
  latitude: 19.4326,
  longitude: -99.1332,
  accuracyM: 5,
  source: 'SIMULATED',
  recordedAt: '2026-12-09T17:20:00.000-06:00',
};

describe('contrato LocationReport', () => {
  it('acepta un reporte válido, con o sin precisión', () => {
    assert.equal(LocationReport.safeParse(valid).success, true);
    const { accuracyM: _omitted, ...withoutAccuracy } = valid;
    assert.equal(LocationReport.safeParse(withoutAccuracy).success, true);
  });

  it('rechaza coordenadas fuera de rango', () => {
    assert.equal(LocationReport.safeParse({ ...valid, latitude: 91 }).success, false);
    assert.equal(LocationReport.safeParse({ ...valid, longitude: -181 }).success, false);
  });

  it('rechaza campos desconocidos (additionalProperties: false)', () => {
    assert.equal(LocationReport.safeParse({ ...valid, speed: 3 }).success, false);
  });

  it('rechaza una fuente o una fecha inválidas', () => {
    assert.equal(LocationReport.safeParse({ ...valid, source: 'WIFI' }).success, false);
    assert.equal(LocationReport.safeParse({ ...valid, recordedAt: 'ayer' }).success, false);
  });
});
