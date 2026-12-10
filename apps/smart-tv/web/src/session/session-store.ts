// Sesión de la TV guardada en localStorage (ADR-004, ADR-009): la app contenedora habilita
// el almacenamiento DOM del WebView. El token es opaco y solo sirve para esta pantalla de
// solo lectura; si el almacenamiento falla, se guarda en memoria y se pide código al reiniciar.

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SESSION_KEY = 'rescuenet.tv.session.v1';

export class SessionStore {
  readonly #storage: KeyValueStorage | null;
  #memory: string | null = null;

  constructor(storage: KeyValueStorage | null) {
    this.#storage = storage;
  }

  load(): string | null {
    try {
      const raw = this.#storage?.getItem(SESSION_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === 'object' && parsed !== null && typeof (parsed as { token?: unknown }).token === 'string') {
          return (parsed as { token: string }).token;
        }
      }
    } catch {
      // Almacenamiento no disponible o dato corrupto: se trata como sin sesión.
    }
    return this.#memory;
  }

  save(token: string): void {
    this.#memory = token;
    try {
      this.#storage?.setItem(SESSION_KEY, JSON.stringify({ token }));
    } catch {
      // Sin almacenamiento: queda en memoria hasta recargar.
    }
  }

  clear(): void {
    this.#memory = null;
    try {
      this.#storage?.removeItem(SESSION_KEY);
    } catch {
      // Nada que borrar.
    }
  }
}

/** El localStorage del navegador, si existe y se puede usar. */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
