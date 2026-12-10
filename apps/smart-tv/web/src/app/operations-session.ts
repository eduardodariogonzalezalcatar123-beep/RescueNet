// Lo que vive mientras la TV está vinculada: tiempo real, sincronización y catálogos.
// Si el servidor deja de aceptar la sesión, avisa una vez con `onSessionLost`.
import type { Catalogs } from '../../../../../shared/contracts/catalogs.ts';
import { isSessionLost, RescueNetApi } from '../net/api.ts';
import { SocketRealtime } from '../net/realtime.ts';
import { OperationsSync } from '../sync/operations-sync.ts';
import { LiveAlerts } from '../operations/alerts.ts';
import type { RealtimeConnection } from '../sync/realtime-connection.ts';

export interface OperationsSessionOptions {
  readonly token: string;
  readonly onSessionLost: () => void;
  /** Origen del servidor; '' en el navegador (mismo origen). */
  readonly baseUrl?: string;
  /** Para las pruebas; por omisión, Socket.IO. */
  readonly connection?: RealtimeConnection;
  readonly api?: Pick<RescueNetApi, 'operationsSnapshot' | 'catalogs'>;
  readonly catalogsRetryMs?: number;
  readonly log?: (message: string) => void;
}

export class OperationsSession {
  readonly sync: OperationsSync;
  /** Avisos de crítico recibidos en vivo (H7-D). */
  readonly alerts = new LiveAlerts();
  readonly #connection: RealtimeConnection;
  readonly #api: Pick<RescueNetApi, 'operationsSnapshot' | 'catalogs'>;
  readonly #onSessionLost: () => void;
  readonly #catalogsRetryMs: number;
  readonly #listeners = new Set<() => void>();
  #catalogs: Catalogs | null = null;
  #lost = false;
  #stopped = false;
  #unsubscribe: (() => void) | undefined;
  #catalogsTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: OperationsSessionOptions) {
    this.#api = options.api ?? new RescueNetApi({ baseUrl: options.baseUrl, token: () => options.token });
    this.#connection = options.connection ?? new SocketRealtime({ baseUrl: options.baseUrl, token: options.token });
    this.#onSessionLost = options.onSessionLost;
    this.#catalogsRetryMs = options.catalogsRetryMs ?? 5_000;
    this.sync = new OperationsSync({
      connection: this.#connection,
      fetchSnapshot: () => this.#api.operationsSnapshot(),
      log: options.log,
      onEvent: (event) => this.alerts.onEvent(event),
    });
  }

  /** Etiquetas y colores; null hasta cargarlos (la pantalla muestra los códigos mientras tanto). */
  get catalogs(): Catalogs | null {
    return this.#catalogs;
  }

  /** Avisa cuando cambian los catálogos; la operación se escucha con `sync.subscribe`. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    this.#unsubscribe = this.sync.subscribe((view) => {
      if (view.status.kind === 'session-lost') this.#lose();
    });
    this.sync.start();
    this.#connection.connect();
    void this.#loadCatalogs();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#catalogsTimer);
    this.#unsubscribe?.();
    this.sync.stop();
    this.#connection.close();
  }

  async #loadCatalogs(): Promise<void> {
    const result = await this.#api.catalogs();
    if (this.#stopped) return;
    if (result.ok) {
      this.#catalogs = result.value;
      for (const listener of this.#listeners) listener();
      return;
    }
    if (isSessionLost(result.error)) {
      this.#lose();
      return;
    }
    this.#catalogsTimer = setTimeout(() => void this.#loadCatalogs(), this.#catalogsRetryMs);
  }

  #lose(): void {
    if (this.#lost || this.#stopped) return;
    this.#lost = true;
    this.#onSessionLost();
  }
}
