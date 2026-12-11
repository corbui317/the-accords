import { useEffect, useState } from 'react';
import { api } from './api';

type Player = { username: string; displayName: string };

// The Operator page: every Player on the server, and a password reset for each.
export function Operator() {
  const [players, setPlayers] = useState<Player[]>([]);
  // The temporary password just made, shown once.
  const [reset, setReset] = useState<{ username: string; password: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Player[]>('GET', 'operator/players')
      .then(setPlayers)
      .catch((err: Error) => setError(err.message));
  }, []);

  async function resetPassword(username: string) {
    if (!window.confirm(`Reset ${username}'s password? They will be signed out everywhere.`)) {
      return;
    }
    setError('');
    try {
      const { password } = await api<{ password: string }>('POST', 'operator/reset-password', {
        username,
      });
      setReset({ username, password });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="paper" aria-labelledby="operator">
      <h2 id="operator">Operator</h2>
      {reset && (
        <p role="status">
          Temporary password for {reset.username}:{' '}
          <code data-testid="temporary-password">{reset.password}</code>. Pass it on privately: it
          is not shown again. They choose a new password when they sign in, and their two-factor is
          off.
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>Username</th>
            <th>Display name</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p.username}>
              <td>{p.username}</td>
              <td>{p.displayName}</td>
              <td>
                <button
                  type="button"
                  aria-label={`Reset password for ${p.username}`}
                  onClick={() => resetPassword(p.username)}
                >
                  Reset password
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
