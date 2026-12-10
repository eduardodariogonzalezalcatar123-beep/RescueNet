import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainBus, transactionWithFacts } from './bus.ts';
import type { DomainFact } from './bus.ts';
import type { DbClient, Pool } from './db.ts';

/** Pool falso: registra las sentencias y permite que una falle. */
function fakePool(failOn?: string): { pool: Pool; log: string[] } {
  const log: string[] = [];
  const client = {
    query: async (sql: string) => {
      log.push(sql);
      if (failOn && sql === failOn) throw new Error(`falla en ${sql}`);
      return { rows: [], rowCount: 0 };
    },
    release: () => log.push('release'),
  } as unknown as DbClient;
  return { pool: { connect: async () => client } as unknown as Pool, log };
}

const revoked = (sessionId: string): DomainFact => ({ type: 'SessionRevoked', sessionId });

describe('bus interno', () => {
  it('entrega los hechos en orden a todos los suscriptores', () => {
    const bus = new DomainBus();
    const a: string[] = [];
    const b: string[] = [];
    bus.subscribe((fact) => a.push((fact as { sessionId: string }).sessionId));
    bus.subscribe((fact) => b.push((fact as { sessionId: string }).sessionId));
    bus.publish(revoked('1'), revoked('2'));
    assert.deepEqual(a, ['1', '2']);
    assert.deepEqual(b, ['1', '2']);
  });

  it('un suscriptor que falla no impide que los demás reciban el hecho', () => {
    const bus = new DomainBus();
    const received: string[] = [];
    const originalError = console.error;
    console.error = () => {};
    try {
      bus.subscribe(() => {
        throw new Error('suscriptor roto');
      });
      bus.subscribe((fact) => received.push(fact.type));
      bus.publish(revoked('1'));
    } finally {
      console.error = originalError;
    }
    assert.deepEqual(received, ['SessionRevoked']);
  });

  it('cancelar la suscripción deja de entregar', () => {
    const bus = new DomainBus();
    let count = 0;
    const unsubscribe = bus.subscribe(() => count++);
    bus.publish(revoked('1'));
    unsubscribe();
    bus.publish(revoked('2'));
    assert.equal(count, 1);
  });
});

describe('transactionWithFacts (RT-04)', () => {
  it('publica los hechos después del COMMIT, no antes', async () => {
    const { pool, log } = fakePool();
    const bus = new DomainBus();
    bus.subscribe(() => log.push('publicado'));
    await transactionWithFacts(pool, bus, async (client, facts) => {
      await client.query('UPDATE');
      facts.push(revoked('1'));
      assert.ok(!log.includes('publicado'), 'no se publica dentro de la transacción');
    });
    assert.deepEqual(log, ['BEGIN', 'UPDATE', 'COMMIT', 'release', 'publicado']);
  });

  it('si la transacción falla, no publica nada', async () => {
    const { pool } = fakePool('COMMIT');
    const bus = new DomainBus();
    let published = 0;
    bus.subscribe(() => published++);
    await assert.rejects(
      transactionWithFacts(pool, bus, async (_client, facts) => {
        facts.push(revoked('1'));
      }),
    );
    assert.equal(published, 0);
  });

  it('si el trabajo lanza un error, no publica y propaga el error', async () => {
    const { pool } = fakePool();
    const bus = new DomainBus();
    let published = 0;
    bus.subscribe(() => published++);
    await assert.rejects(
      transactionWithFacts(pool, bus, async (_client, facts) => {
        facts.push(revoked('1'));
        throw new Error('regla violada');
      }),
      /regla violada/,
    );
    assert.equal(published, 0);
  });
});
