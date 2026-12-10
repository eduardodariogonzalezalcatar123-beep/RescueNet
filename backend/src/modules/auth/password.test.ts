import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from './password.ts';

describe('contraseñas con scrypt', () => {
  it('verifica la contraseña correcta y rechaza una incorrecta', async () => {
    const stored = await hashPassword('demo-segura-123');
    assert.match(stored, /^scrypt\$131072\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    assert.equal(await verifyPassword('demo-segura-123', stored), true);
    assert.equal(await verifyPassword('demo-segura-124', stored), false);
  });

  it('usa una sal distinta en cada hash', async () => {
    assert.notEqual(await hashPassword('igual-igual'), await hashPassword('igual-igual'));
  });

  it('normaliza Unicode: la misma contraseña escrita de dos formas valida', async () => {
    const composed = 'contraseña'; // ñ como un solo carácter
    const decomposed = 'contraseña'; // n + tilde combinada
    assert.equal(await verifyPassword(decomposed, await hashPassword(composed)), true);
  });

  it('rechaza hashes con formato desconocido sin lanzar', async () => {
    for (const stored of ['', 'texto', 'bcrypt$x$y', 'scrypt$0$8$1$AA==$AA==', 'scrypt$abc$8$1$AA==$AA==']) {
      assert.equal(await verifyPassword('lo-que-sea', stored), false, stored);
    }
  });
});
