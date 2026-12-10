// Los ejemplos de shared/fixtures cumplen su esquema Zod (R-06, H4-D).
// Si un contrato cambia, esta prueba falla hasta regenerar los ejemplos con
// `npm run fixtures:generate`; entonces fallan las pruebas de Kotlin que los leen
// hasta actualizar los tipos de core:model.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FIXTURE_SCHEMAS } from './schemas.ts';

const DIR = import.meta.dirname;

describe('ejemplos JSON compartidos', () => {
  it('hay exactamente un archivo por cada ejemplo del mapa', async () => {
    const files = (await readdir(DIR)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length)).sort();
    assert.deepEqual(files, Object.keys(FIXTURE_SCHEMAS).sort());
  });

  for (const [name, schema] of Object.entries(FIXTURE_SCHEMAS)) {
    it(`${name} cumple su esquema`, async () => {
      schema.parse(JSON.parse(await readFile(join(DIR, `${name}.json`), 'utf8')));
    });
  }

  it('no contienen tokens ni secretos reales', async () => {
    for (const name of Object.keys(FIXTURE_SCHEMAS)) {
      const text = await readFile(join(DIR, `${name}.json`), 'utf8');
      for (const match of text.matchAll(/"(token|pollSecret)":\s*"([^"]*)"/g)) {
        assert.match(match[2]!, /normalizado/, `${name}: ${match[1]} sin normalizar`);
      }
    }
  });
});
