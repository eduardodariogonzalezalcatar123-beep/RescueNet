import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from './config.ts';

const DATABASE_URL = 'postgres://u:p@localhost:5432/db';

describe('loadConfig', () => {
  it('usa 0.0.0.0:3000 por defecto', () => {
    assert.deepEqual(loadConfig({ DATABASE_URL }), {
      host: '0.0.0.0',
      port: 3000,
      verificationsEnabled: false,
      databaseUrl: DATABASE_URL,
    });
  });

  it('lee HOST y PORT del entorno', () => {
    assert.deepEqual(loadConfig({ HOST: '127.0.0.1', PORT: '8080', DATABASE_URL }), {
      host: '127.0.0.1',
      port: 8080,
      verificationsEnabled: false,
      databaseUrl: DATABASE_URL,
    });
  });

  it('rechaza un PORT inválido con un mensaje claro', () => {
    for (const port of ['abc', '-1', '70000', '3.5']) {
      assert.throws(() => loadConfig({ PORT: port, DATABASE_URL }), /PORT inválido/);
    }
  });

  it('activa las verificaciones solo con RESCUENET_VERIFICATIONS=true', () => {
    assert.equal(loadConfig({ RESCUENET_VERIFICATIONS: 'true', DATABASE_URL }).verificationsEnabled, true);
    assert.equal(loadConfig({ RESCUENET_VERIFICATIONS: 'false', DATABASE_URL }).verificationsEnabled, false);
    assert.throws(() => loadConfig({ RESCUENET_VERIFICATIONS: 'yes', DATABASE_URL }), /RESCUENET_VERIFICATIONS inválido/);
  });

  it('exige DATABASE_URL', () => {
    assert.throws(() => loadConfig({}), /DATABASE_URL es obligatoria/);
  });
});
