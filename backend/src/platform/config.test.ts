import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAP_DEFAULTS } from '../../../shared/contracts/catalogs.ts';
import { DEFAULT_TV_DIR, loadConfig, parseDemoArea } from './config.ts';

const DATABASE_URL = 'postgres://u:p@localhost:5432/db';

describe('loadConfig', () => {
  it('usa 0.0.0.0:3000 por defecto', () => {
    assert.deepEqual(loadConfig({ DATABASE_URL }), {
      host: '0.0.0.0',
      port: 3000,
      verificationsEnabled: false,
      databaseUrl: DATABASE_URL,
      tvDir: DEFAULT_TV_DIR,
      mapDefaults: DEFAULT_MAP_DEFAULTS,
    });
  });

  it('lee HOST y PORT del entorno', () => {
    assert.deepEqual(loadConfig({ HOST: '127.0.0.1', PORT: '8080', DATABASE_URL }), {
      host: '127.0.0.1',
      port: 8080,
      verificationsEnabled: false,
      databaseUrl: DATABASE_URL,
      tvDir: DEFAULT_TV_DIR,
      mapDefaults: DEFAULT_MAP_DEFAULTS,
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

  it('zona de la demo (H7-A): "lat,lon[,zoom]", zoom 14 por omisión; sin variable, la CDMX', () => {
    // Monterrey: una ciudad cualquiera, solo para la prueba.
    assert.deepEqual(loadConfig({ RESCUENET_DEMO_AREA: '25.6866, -100.3161', DATABASE_URL }).mapDefaults, {
      center: { latitude: 25.6866, longitude: -100.3161 },
      zoom: 14,
    });
    assert.equal(parseDemoArea('25.6866,-100.3161,16').zoom, 16);
    assert.deepEqual(loadConfig({ RESCUENET_DEMO_AREA: '', DATABASE_URL }).mapDefaults, DEFAULT_MAP_DEFAULTS);
  });

  it('rechaza una zona inválida sin repetir el valor en el mensaje', () => {
    for (const raw of ['25.6', '95,10', '25,-190', 'a,b', '25,-100,0', '25,-100,20', '25,,14', '1,2,3,4']) {
      assert.throws(
        () => parseDemoArea(raw),
        (error: Error) => /RESCUENET_DEMO_AREA inválida/.test(error.message) && !error.message.includes(raw),
        raw,
      );
    }
  });

  it('exige DATABASE_URL', () => {
    assert.throws(() => loadConfig({}), /DATABASE_URL es obligatoria/);
  });
});
