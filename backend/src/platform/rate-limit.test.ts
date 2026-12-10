import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from './rate-limit.ts';
import { AppError } from './http-errors.ts';

function limiter(limit: number, windowMs: number) {
  let now = 1_000_000;
  const instance = new RateLimiter({ limit, windowMs }, () => now);
  return { instance, advance: (ms: number) => (now += ms) };
}

describe('RateLimiter', () => {
  it('permite hasta el límite y luego lanza RATE_LIMITED con Retry-After', () => {
    const { instance } = limiter(3, 60_000);
    for (let i = 0; i < 3; i++) instance.hit('ip');
    assert.throws(
      () => instance.hit('ip'),
      (error: unknown) =>
        error instanceof AppError && error.code === 'RATE_LIMITED' && error.options.retryAfterSeconds === 60,
    );
  });

  it('cuenta por clave de forma independiente', () => {
    const { instance } = limiter(1, 60_000);
    instance.hit('a');
    instance.hit('b');
    assert.throws(() => instance.hit('a'));
  });

  it('reinicia el contador al terminar la ventana', () => {
    const { instance, advance } = limiter(1, 60_000);
    instance.hit('ip');
    advance(60_000);
    instance.hit('ip');
  });

  it('assertAllowed no cuenta; record sí (para contar solo fallos)', () => {
    const { instance } = limiter(2, 60_000);
    instance.assertAllowed('u');
    instance.assertAllowed('u');
    instance.assertAllowed('u');
    instance.record('u');
    instance.record('u');
    assert.throws(() => instance.assertAllowed('u'));
  });

  it('reset olvida la clave', () => {
    const { instance } = limiter(1, 60_000);
    instance.hit('u');
    instance.reset('u');
    instance.hit('u');
  });
});
