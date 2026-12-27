import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { Me } from './api';
import { Passkeys } from './Passkeys';

// Optional two-factor and passkeys. Two-factor: add an authenticator app (scan or type its secret, confirm with a code) or
// remove it (with a current code from it).
export function Security({ me, onChange }: { me: Me; onChange: (me: Me) => void }) {
  const [adding, setAdding] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>) {
    setError('');
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      onChange(await api<Me>('PUT', 'two-factor', { secret: adding?.secret, code }));
      setAdding(null);
      setCode('');
    });
  }

  async function remove(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      onChange(await api<Me>('DELETE', 'two-factor', { code }));
      setCode('');
    });
  }

  return (
    <section className="paper" aria-labelledby="security">
      <h2 id="security">Security</h2>
      {me.twoFactor ? (
        <>
          <p>Your authenticator app is on: sign-in asks for a code after your password.</p>
          <p>To remove it, enter the code it shows now.</p>
          <form onSubmit={remove}>
            <label>
              Code
              <input
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button type="submit">Remove authenticator app</button>
          </form>
        </>
      ) : adding ? (
        <>
          <p>
            Add this account to your authenticator app with the link below or by typing the secret,
            then enter the code it shows.
          </p>
          <p>
            <a href={adding.uri}>Open in authenticator app</a>
          </p>
          <p>
            Secret: <code data-testid="totp-secret">{adding.secret}</code>
          </p>
          <form onSubmit={confirm}>
            <label>
              Code
              <input
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button type="submit">Turn on</button>
          </form>
        </>
      ) : (
        <>
          <p>Two-factor is off. Add an authenticator app to be asked for a code at sign-in.</p>
          <button
            type="button"
            onClick={() => run(async () => setAdding(await api('POST', 'two-factor/new')))}
          >
            Add authenticator app
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <Passkeys hasPassword={me.hasPassword} />
    </section>
  );
}
