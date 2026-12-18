import { useEffect, useState } from 'react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import type { FormEvent } from 'react';
import { api } from './api';
import type { Me } from './api';

// What the server has switched on (invite-only sign-up, Google sign-in, passkeys on HTTPS).
type Config = { inviteOnly: boolean; setupCode: boolean; google: boolean; passkeys: boolean };

// Where a Google sign-in comes back with ?google=…: a code is needed, or it was refused.
const googleErrors: Record<string, string> = {
  setup:
    'The first account needs the setup code from the server log. Enter it, then sign in again.',
  invite: 'New accounts need an invite code from the Operator. Enter it, then sign in again.',
  failed: 'Google sign-in did not work. Try again.',
};

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [config, setConfig] = useState<Config>({
    inviteOnly: false,
    setupCode: false,
    google: false,
    passkeys: false,
  });
  // Read when the screen opens (and taken off the address below), so it applies only once.
  const [googleReturn, setGoogleReturn] = useState(() =>
    new URLSearchParams(window.location.search).get('google'),
  );
  const [creating, setCreating] = useState(googleReturn === 'invite' || googleReturn === 'setup');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [setup, setSetup] = useState('');
  // Set once the server says this Player has two-factor on.
  const [code, setCode] = useState<string | null>(googleReturn === 'code' ? '' : null);
  const [error, setError] = useState(googleErrors[googleReturn ?? ''] ?? '');
  // Set when the first step was a passkey, so the two-factor code goes to the passkey route.
  const [viaPasskey, setViaPasskey] = useState(false);

  useEffect(() => {
    api<Config>('GET', 'config')
      .then(setConfig)
      .catch(() => {});
    if (new URLSearchParams(window.location.search).has('google')) {
      window.history.replaceState(null, '', '/');
    }
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const answer = await api<Me | { codeNeeded: true }>(
        'POST',
        viaPasskey
          ? 'passkeys/code'
          : googleReturn === 'code'
            ? 'google/code'
            : creating
              ? 'sign-up'
              : 'sign-in',
        {
          username,
          password,
          ...(creating && config.setupCode ? { setup } : {}),
          ...(creating && config.inviteOnly && !config.setupCode ? { invite } : {}),
          ...(code === null ? {} : { code }),
        },
      );
      if ('codeNeeded' in answer) setCode('');
      else onSignedIn(answer);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function signInWithPasskey() {
    setError('');
    try {
      const optionsJSON = await api<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
        'POST',
        'passkeys/sign-in-options',
        {},
      );
      const response = await startAuthentication({ optionsJSON });
      const answer = await api<Me | { codeNeeded: true }>('POST', 'passkeys/sign-in', { response });
      if ('codeNeeded' in answer) {
        setViaPasskey(true);
        setCode('');
      } else {
        onSignedIn(answer);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const googleQuery = new URLSearchParams();
  if (config.setupCode && setup) googleQuery.set('setup', setup);
  else if (invite) googleQuery.set('invite', invite);
  const googleLink = `/api/google/start${googleQuery.toString() ? `?${googleQuery}` : ''}`;

  if (code !== null) {
    return (
      <main>
        <div className="paper">
          <h1>The Accords</h1>
          <h2>Enter your code</h2>
          <form onSubmit={submit}>
            <label>
              Code
              <input
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button type="submit">Verify</button>
          </form>
          <p>Open your authenticator app for the six-digit code.</p>
          {error && <p role="alert">{error}</p>}
          <button
            type="button"
            onClick={() => {
              setCode(null);
              setViaPasskey(false);
              setGoogleReturn(null);
              setError('');
            }}
          >
            Back to sign in
          </button>
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="paper">
        <h1>The Accords</h1>
        <h2>{creating ? 'Create an account' : 'Sign in'}</h2>
        <form onSubmit={submit}>
          <label>
            Username
            <input
              required
              autoComplete="username"
              autoCapitalize="none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={creating ? 8 : undefined}
              autoComplete={creating ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {creating && config.setupCode && (
            <label>
              Setup code
              <input
                required
                autoCapitalize="characters"
                autoComplete="off"
                value={setup}
                onChange={(e) => setSetup(e.target.value)}
              />
              <small>
                This is the first account, so it becomes the Operator. The code is in the server
                log: run <code>docker compose logs app</code>.
              </small>
            </label>
          )}
          {creating && config.inviteOnly && !config.setupCode && (
            <label>
              Invite code
              <input
                required
                autoCapitalize="characters"
                autoComplete="off"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
              />
            </label>
          )}
          <button type="submit">{creating ? 'Create account' : 'Sign in'}</button>
        </form>
        {config.google && (
          <p>
            <a href={googleLink}>Sign in with Google</a>
          </p>
        )}
        {config.passkeys && !creating && browserSupportsWebAuthn() && (
          <p>
            <button type="button" onClick={signInWithPasskey}>
              Sign in with a passkey
            </button>
          </p>
        )}
        {creating && <p>Your username can't be changed later. Your display name can.</p>}
        <button
          type="button"
          onClick={() => {
            setCreating(!creating);
            setError('');
          }}
        >
          {creating ? 'I already have an account' : 'Create an account'}
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </main>
  );
}

// After the Operator reset their password, a Player chooses a new one before anything else.
export function ChoosePassword({ onChosen }: { onChosen: (me: Me) => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      onChosen(await api<Me>('POST', 'password', { password }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main>
      <div className="paper">
        <h1>Choose a new password</h1>
        <p>Your password was reset. Choose a new one to carry on.</p>
        <form onSubmit={submit}>
          <label>
            New password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button type="submit">Save password</button>
        </form>
        {error && <p role="alert">{error}</p>}
      </div>
    </main>
  );
}
