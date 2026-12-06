import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { Me } from './api';

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [creating, setCreating] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // Set once the server says this Player has two-factor on.
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const answer = await api<Me | { codeNeeded: true }>(
        'POST',
        creating ? 'sign-up' : 'sign-in',
        { username, password, ...(code === null ? {} : { code }) },
      );
      if ('codeNeeded' in answer) setCode('');
      else onSignedIn(answer);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (code !== null) {
    return (
      <main>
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
      </main>
    );
  }

  return (
    <main>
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
        <button type="submit">{creating ? 'Create account' : 'Sign in'}</button>
      </form>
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
    </main>
  );
}
