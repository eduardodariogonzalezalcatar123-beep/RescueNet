// Los contratos de eventos coinciden con E7 §3 y con los esquemas Rt* de openapi.yaml.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RealtimeEvents, RtIncidentChange, RtMissionEnded } from './realtime.ts';

const e7 = readFileSync(new URL('../../docs/07-eventos-socketio.md', import.meta.url), 'utf8');
const openapi = readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8');

describe('contratos de tiempo real', () => {
  it('son exactamente los 9 eventos del catálogo de E7 §3', () => {
    const catalog = e7.slice(e7.indexOf('## 3. Catálogo'), e7.indexOf('### 3.1'));
    const inDoc = [...catalog.matchAll(/^\| `([a-z]+\.[a-z]+)` \|/gm)].map((m) => m[1]).sort();
    assert.deepEqual(Object.keys(RealtimeEvents).sort(), inDoc);
  });

  it('los valores de change y de reason coinciden con openapi.yaml', () => {
    const changeLine = openapi.slice(openapi.indexOf('RtIncidentChange:'), openapi.indexOf('RtIncidentRegistered:'));
    for (const value of RtIncidentChange.options) assert.ok(changeLine.includes(value), value);
    const ended = openapi.slice(openapi.indexOf('RtMissionEnded:'));
    for (const value of RtMissionEnded.shape.reason.options) assert.ok(ended.includes(value), value);
  });

  it('todas las cargas exigen serverTime', () => {
    for (const [name, schema] of Object.entries(RealtimeEvents)) {
      assert.ok('serverTime' in schema.shape, name);
      assert.equal(schema.safeParse({}).success, false, name);
    }
  });
});
