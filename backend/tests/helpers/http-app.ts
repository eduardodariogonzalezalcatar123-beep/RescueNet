// Arranca la app en un puerto libre y ofrece un cliente JSON mínimo con fetch.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { createApp } from '../../src/app.ts';
import { createRealtime } from '../../src/modules/realtime/index.ts';
import type { DomainBus } from '../../src/platform/bus.ts';
import type { AppDependencies } from '../../src/app.ts';

export interface JsonResponse {
  status: number;
  headers: Headers;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- se valida con los esquemas del contrato
}

export interface TestApp {
  /** Raíz del servidor (para Socket.IO). */
  readonly origin: string;
  request(method: string, path: string, options?: { token?: string; body?: unknown; rawBody?: string }): Promise<JsonResponse>;
  close(): Promise<void>;
}

/**
 * Arranca la app en un puerto libre. Con `bus`, monta también Socket.IO sobre el
 * mismo servidor HTTP, igual que main.ts.
 */
export async function startApp(deps: AppDependencies & { bus?: DomainBus }): Promise<TestApp> {
  const server: Server = createServer(createApp(deps));
  const io = deps.bus
    ? createRealtime(server, { verificationsEnabled: false, bus: deps.bus, authenticate: (token) => deps.auth.authenticate(token) })
    : undefined;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  const baseUrl = `${origin}/api/v1`;

  return {
    origin,
    async request(method, path, options = {}) {
      const headers: Record<string, string> = {};
      if (options.token) headers.authorization = `Bearer ${options.token}`;
      let body: string | undefined;
      if (options.rawBody !== undefined || options.body !== undefined) {
        headers['content-type'] = 'application/json';
        body = options.rawBody ?? JSON.stringify(options.body);
      }
      const response = await fetch(baseUrl + path, { method, headers, body });
      const text = await response.text();
      return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined };
    },
    close: async () => {
      // io.close() también cierra el servidor HTTP.
      if (io) await io.close();
      else await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
