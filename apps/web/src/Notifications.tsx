import { useEffect, useState } from 'react';
import { pushState, turnOff, turnOn } from './push';
import type { PushState } from './push';

const explanation: Record<PushState, string> = {
  unsupported:
    'This browser cannot show notifications. On an iPhone, add the app to your Home Screen first.',
  unconfigured: 'Notifications are not set up for this copy of the app.',
  blocked:
    'Notifications are blocked for this site. Allow them in your browser settings, then try again.',
  off: 'Notifications are off on this device.',
  on: 'Notifications are on for this device. You will hear when a new Phase starts, and shortly before a Deadline if you have not submitted.',
};

export function Notifications() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    pushState().then(setState, (e: Error) => setError(e.message));
  }, []);

  async function change(action: () => Promise<PushState>) {
    setBusy(true);
    setError('');
    try {
      setState(await action());
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <h1>Notifications</h1>
      {state === null ? !error && <p>Loading…</p> : <p role="status">{explanation[state]}</p>}
      {(state === 'off' || state === 'blocked') && (
        <button type="button" disabled={busy} onClick={() => change(turnOn)}>
          Turn on notifications
        </button>
      )}
      {state === 'on' && (
        <button type="button" disabled={busy} onClick={() => change(turnOff)}>
          Turn off notifications
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
