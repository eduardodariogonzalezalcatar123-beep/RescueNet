// Qué pantalla muestra la TV: el código de vinculación o el centro de operaciones (H6-E).
// Arranca con la sesión guardada si la hay; si el servidor la rechaza, la borra y vuelve
// a pedir código con un aviso. Sin React: la pantalla solo lo refleja.
import type { SessionGrant } from '../../../../../shared/contracts/auth.ts';
import type { SessionStore } from '../session/session-store.ts';

export interface PairingLike {
  start(): void;
  stop(): void;
}

export interface OperationsLike {
  start(): void;
  stop(): void;
}

export type TvScreen<P extends PairingLike, O extends OperationsLike> =
  | { readonly kind: 'pairing'; readonly pairing: P; readonly notice: string | null }
  | { readonly kind: 'operations'; readonly operations: O };

export const SESSION_LOST_NOTICE = 'La vinculación de esta pantalla se cerró. Apruébala de nuevo con el código.';

export interface TvAppOptions<P extends PairingLike, O extends OperationsLike> {
  readonly store: SessionStore;
  readonly createPairing: (onGranted: (grant: SessionGrant) => void) => P;
  readonly createOperations: (token: string, onSessionLost: () => void) => O;
}

export class TvApp<P extends PairingLike, O extends OperationsLike> {
  readonly #options: TvAppOptions<P, O>;
  readonly #listeners = new Set<(screen: TvScreen<P, O>) => void>();
  #screen: TvScreen<P, O> | null = null;

  constructor(options: TvAppOptions<P, O>) {
    this.#options = options;
  }

  get screen(): TvScreen<P, O> {
    if (!this.#screen) throw new Error('TvApp.start() no se ha llamado');
    return this.#screen;
  }

  subscribe(listener: (screen: TvScreen<P, O>) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    const token = this.#options.store.load();
    if (token) this.#showOperations(token);
    else this.#showPairing(null);
  }

  stop(): void {
    this.#leave();
    this.#screen = null;
  }

  #showPairing(notice: string | null): void {
    this.#leave();
    const pairing = this.#options.createPairing((grant) => {
      this.#options.store.save(grant.token);
      this.#showOperations(grant.token);
    });
    this.#set({ kind: 'pairing', pairing, notice });
    pairing.start();
  }

  #showOperations(token: string): void {
    this.#leave();
    let current: O | null = null;
    const operations = this.#options.createOperations(token, () => {
      // Solo si sigue siendo la sesión que se muestra.
      if (this.#screen?.kind !== 'operations' || this.#screen.operations !== current) return;
      this.#options.store.clear();
      this.#showPairing(SESSION_LOST_NOTICE);
    });
    current = operations;
    this.#set({ kind: 'operations', operations });
    operations.start();
  }

  #leave(): void {
    const screen = this.#screen;
    if (screen?.kind === 'pairing') screen.pairing.stop();
    if (screen?.kind === 'operations') screen.operations.stop();
  }

  #set(screen: TvScreen<P, O>): void {
    this.#screen = screen;
    for (const listener of this.#listeners) listener(screen);
  }
}
