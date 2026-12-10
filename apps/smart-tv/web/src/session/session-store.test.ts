import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SESSION_KEY, SessionStore } from './session-store.ts';
import type { KeyValueStorage } from './session-store.ts';

class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

describe('SessionStore (TV)', () => {
  it('guarda, recupera tras "recargar" y borra el token', () => {
    const storage = new MemoryStorage();
    new SessionStore(storage).save('token-de-la-tv');
    assert.equal(new SessionStore(storage).load(), 'token-de-la-tv');
    new SessionStore(storage).clear();
    assert.equal(new SessionStore(storage).load(), null);
  });

  it('un dato corrupto se trata como sin sesión', () => {
    const storage = new MemoryStorage();
    storage.setItem(SESSION_KEY, '{no es json');
    assert.equal(new SessionStore(storage).load(), null);
    storage.setItem(SESSION_KEY, JSON.stringify({ token: 42 }));
    assert.equal(new SessionStore(storage).load(), null);
  });

  it('sin almacenamiento (o si falla), en memoria', () => {
    const failing: KeyValueStorage = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
      removeItem: () => {},
    };
    for (const storage of [null, failing]) {
      const store = new SessionStore(storage);
      store.save('t');
      assert.equal(store.load(), 't');
      store.clear();
      assert.equal(store.load(), null);
    }
  });
});
