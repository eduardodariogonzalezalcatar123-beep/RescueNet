import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SESSION_LOST_NOTICE, TvApp } from './tv-app.ts';
import { SessionStore } from '../session/session-store.ts';
import type { SessionGrant } from '../../../../../shared/contracts/auth.ts';

class FakePairing {
  started = false;
  stopped = false;
  readonly onGranted: (grant: SessionGrant) => void;
  constructor(onGranted: (grant: SessionGrant) => void) {
    this.onGranted = onGranted;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeOperations {
  started = false;
  stopped = false;
  readonly token: string;
  readonly onSessionLost: () => void;
  constructor(token: string, onSessionLost: () => void) {
    this.token = token;
    this.onSessionLost = onSessionLost;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

function setup(saved: string | null) {
  const store = new SessionStore(null);
  if (saved) store.save(saved);
  const app = new TvApp({
    store,
    createPairing: (onGranted) => new FakePairing(onGranted),
    createOperations: (token, onLost) => new FakeOperations(token, onLost),
  });
  return { store, app };
}

const grant = { token: 'token-nuevo' } as SessionGrant;

describe('TvApp: código o centro de operaciones (H6-E)', () => {
  it('sin sesión pide código; al aprobarse la guarda y conecta', () => {
    const { store, app } = setup(null);
    app.start();
    const screen = app.screen;
    assert.ok(screen.kind === 'pairing' && screen.pairing.started && screen.notice === null);
    screen.pairing.onGranted(grant);
    assert.equal(store.load(), 'token-nuevo');
    const next = app.screen;
    assert.ok(next.kind === 'operations' && next.operations.started && next.operations.token === 'token-nuevo');
    assert.ok(screen.pairing.stopped);
  });

  it('con sesión guardada conecta directamente, sin código (tras reiniciar la TV)', () => {
    const { app } = setup('token-guardado');
    app.start();
    const screen = app.screen;
    assert.ok(screen.kind === 'operations' && screen.operations.token === 'token-guardado');
  });

  it('sesión rechazada: la borra y vuelve al código con un aviso', () => {
    const { store, app } = setup('token-revocado');
    app.start();
    const operations = app.screen;
    assert.ok(operations.kind === 'operations');
    operations.operations.onSessionLost();
    assert.equal(store.load(), null);
    assert.ok(operations.operations.stopped);
    const screen = app.screen;
    assert.ok(screen.kind === 'pairing' && screen.notice === SESSION_LOST_NOTICE && screen.pairing.started);
  });

  it('un aviso tardío de una sesión anterior no borra la nueva', () => {
    const { store, app } = setup('token-viejo');
    app.start();
    const old = app.screen;
    assert.ok(old.kind === 'operations');
    old.operations.onSessionLost();
    const pairing = app.screen;
    assert.ok(pairing.kind === 'pairing');
    pairing.pairing.onGranted(grant);
    old.operations.onSessionLost(); // llega tarde
    assert.equal(store.load(), 'token-nuevo');
    assert.equal(app.screen.kind, 'operations');
  });
});
