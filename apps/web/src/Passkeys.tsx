import { useEffect, useState } from 'react';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { api } from './api';

type Passkey = { id: string; createdAt: string; lastUsedAt: string | null; transports: string[] };
type Proof = { password: string } | { assertion: unknown };

const when = (iso: string) => new Date(iso).toLocaleDateString();

// Passkeys (offered on HTTPS only): sign in with a key on this device instead of a password. Adding
// or removing one asks for the password, or, with the password left empty, a passkey you already
// have, so someone holding only your session cannot add their own way in.
export function Passkeys({ hasPassword }: { hasPassword: boolean }) {
  const [offered, setOffered] = useState(false);
  const [list, setList] = useState<Passkey[]>([]);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ passkeys: boolean }>('GET', 'config')
      .then(async (config) => {
        if (!config.passkeys || !browserSupportsWebAuthn()) return;
        setList(await api<Passkey[]>('GET', 'passkeys'));
        setOffered(true);
      })
      .catch(() => {});
  }, []);

  if (!offered) return null;

  async function proof(action: 'add' | 'remove'): Promise<Proof> {
    if (password) return { password };
    if (list.length === 0) throw new Error('Enter your password');
    const optionsJSON = await api<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
      'POST',
      'passkeys/proof-options',
      { action },
    );
    return { assertion: await startAuthentication({ optionsJSON }) };
  }

  async function run(action: () => Promise<void>) {
    setError('');
    try {
      await action();
      setPassword('');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const add = () =>
    run(async () => {
      const given = await proof('add');
      const optionsJSON = await api<Parameters<typeof startRegistration>[0]['optionsJSON']>(
        'POST',
        'passkeys/register-options',
        given,
      );
      const response = await startRegistration({ optionsJSON });
      setList(await api<Passkey[]>('POST', 'passkeys/register', { response }));
    });

  const remove = (id: string) =>
    run(async () => {
      const given = await proof('remove');
      setList(await api<Passkey[]>('POST', 'passkeys/remove', { id, ...given }));
    });

  return (
    <section aria-labelledby="passkeys">
      <h3 id="passkeys">Passkeys</h3>
      <p>
        A passkey signs you in with this device's screen lock, fingerprint or security key, instead
        of a password. You can add one for each of your devices.
      </p>
      {list.length === 0 ? (
        <p>You have no passkeys.</p>
      ) : (
        <ul aria-label="Your passkeys">
          {list.map((p, i) => (
            <li key={p.id}>
              Passkey {i + 1}, added {when(p.createdAt)}, last used{' '}
              {p.lastUsedAt ? when(p.lastUsedAt) : 'never'}{' '}
              <button
                type="button"
                aria-label={`Remove passkey ${i + 1}`}
                onClick={() => remove(p.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {hasPassword ? (
        <label>
          Password, to add or remove a passkey
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      ) : (
        <p>You have no password, so one of your passkeys confirms each change.</p>
      )}
      {hasPassword && list.length > 0 && (
        <p>Leave the password empty to confirm with one of your passkeys instead.</p>
      )}
      <button type="button" onClick={add}>
        Add a passkey
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
