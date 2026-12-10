import { useSyncExternalStore } from 'react';

/** Conecta un objeto con `subscribe` (sin React) a la pantalla. `get` debe devolver un valor estable. */
export function useSubscription<T>(subscribe: (listener: () => void) => () => void, get: () => T): T {
  return useSyncExternalStore(subscribe, get, get);
}
