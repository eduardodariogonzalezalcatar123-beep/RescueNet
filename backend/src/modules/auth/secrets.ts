// Tokens, secretos y códigos de emparejamiento (ADR-004). Solo se guardan sus hashes (D-10).
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** Token opaco de sesión: 32 bytes aleatorios en base64url (43 caracteres). */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Secreto que solo conoce el dispositivo que pidió el código (D-09). Mismo formato que el token. */
export const generatePollSecret = generateToken;

/** Código de 6 dígitos con un generador criptográfico, con ceros a la izquierda. */
export function generatePairingCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Compara dos hashes hexadecimales en tiempo constante. */
export function hashesEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}
