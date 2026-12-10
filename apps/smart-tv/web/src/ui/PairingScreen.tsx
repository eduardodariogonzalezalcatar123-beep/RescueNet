import { formatCode } from '../session/pairing-flow.ts';
import type { PairingFlow } from '../session/pairing-flow.ts';
import { useSubscription } from './use-subscription.ts';
import { Frame } from './Frame.tsx';

/** Vinculación (CU-01, ADR-004): el código se lee de lejos y se aprueba desde el teléfono. */
export function PairingScreen({ pairing, notice }: { pairing: PairingFlow; notice: string | null }) {
  const view = useSubscription((listener) => pairing.subscribe(listener), () => pairing.view);
  return (
    <Frame>
      <section className="pairing">
        {notice && <p className="pairing-notice" role="alert">{notice}</p>}
        <h1>Vincula esta pantalla</h1>
        <p className="pairing-code" aria-live="polite">{view.code ? formatCode(view.code) : '··· ···'}</p>
        <p className="pairing-help">
          En el teléfono de coordinación: <strong>Vincular</strong> → <strong>TV del centro de operaciones</strong>, y escribe este código.
        </p>
        <p className="pairing-message">{view.message}</p>
      </section>
    </Frame>
  );
}
