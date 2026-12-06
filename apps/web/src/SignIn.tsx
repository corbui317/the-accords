import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { Me } from './api';

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [creating, setCreating] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      onSignedIn(await api<Me>('POST', creating ? 'sign-up' : 'sign-in', { username, password }));
    } catch (err) {
      setError((err as Error).message);
    }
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
