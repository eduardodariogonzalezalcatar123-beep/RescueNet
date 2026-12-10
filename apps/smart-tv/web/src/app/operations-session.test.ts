import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OperationsSession } from './operations-session.ts';
import type { ApiResult } from '../net/api.ts';
import type { Catalogs } from '../../../../../shared/contracts/catalogs.ts';
import type { OperationsSnapshot } from '../../../../../shared/contracts/incidents.ts';
import { catalogsFixture, FakeConnection, snapshotFixture, until } from '../test-support/fixtures.ts';

const lost = { ok: false, error: { kind: 'server', status: 401, code: 'UNAUTHENTICATED', title: 'Sesión no válida' } } as const;

function setup(catalogs: ApiResult<Catalogs>[]) {
  const connection = new FakeConnection();
  let catalogCalls = 0;
  let lostCount = 0;
  const session = new OperationsSession({
    token: 't',
    onSessionLost: () => lostCount++,
    connection,
    api: {
      operationsSnapshot: async (): Promise<ApiResult<OperationsSnapshot>> => ({ ok: true, value: snapshotFixture() }),
      catalogs: async () => catalogs[Math.min(catalogCalls++, catalogs.length - 1)]!,
    },
    catalogsRetryMs: 5,
  });
  return { connection, session, lostCount: () => lostCount, catalogCalls: () => catalogCalls };
}

describe('OperationsSession (TV)', () => {
  it('sincroniza y carga los catálogos, reintentando si fallan', async () => {
    const { connection, session, catalogCalls } = setup([{ ok: false, error: { kind: 'network', message: 'x' } }, { ok: true, value: catalogsFixture() }]);
    session.start();
    connection.setState({ kind: 'connected' });
    await until('en vivo', () => session.sync.view.status.kind === 'live');
    await until('catálogos', () => session.catalogs !== null);
    assert.equal(catalogCalls(), 2);
    session.stop();
  });

  it('avisa una sola vez si el servidor rechaza la sesión', async () => {
    const { connection, session, lostCount } = setup([lost]);
    session.start();
    connection.setState({ kind: 'rejected', code: 'UNAUTHENTICATED', message: 'Sesión no válida' });
    await until('aviso', () => lostCount() > 0);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(lostCount(), 1);
    session.stop();
  });
});
