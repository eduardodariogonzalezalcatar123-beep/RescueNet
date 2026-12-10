import type { TvApp } from './tv-app.ts';
import type { PairingFlow } from '../session/pairing-flow.ts';
import type { OperationsSession } from './operations-session.ts';
import { useSubscription } from '../ui/use-subscription.ts';
import { PairingScreen } from '../ui/PairingScreen.tsx';
import { OperationsScreen } from '../ui/OperationsScreen.tsx';

export type RescueNetTv = TvApp<PairingFlow, OperationsSession>;

/** Muestra la pantalla que decide `TvApp`: el código o el centro de operaciones. */
export function App({ app }: { app: RescueNetTv }) {
  const screen = useSubscription((listener) => app.subscribe(listener), () => app.screen);
  return screen.kind === 'pairing' ? (
    <PairingScreen key="pairing" pairing={screen.pairing} notice={screen.notice} />
  ) : (
    <OperationsScreen key="operations" operations={screen.operations} />
  );
}
