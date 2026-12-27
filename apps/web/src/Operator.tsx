import { useEffect, useState } from 'react';
import { api } from './api';

type Player = { username: string; displayName: string };
type Invite = { id: string; createdBy: string; createdAt: string; expiresAt: string };

const when = (iso: string) => new Date(iso).toLocaleString();

// The Operator page: the invite codes that let friends sign up, every Player on the server, and a
// password reset for each.
export function Operator() {
  const [players, setPlayers] = useState<Player[]>([]);
  // The temporary password just made, shown once.
  const [reset, setReset] = useState<{ username: string; password: string } | null>(null);
  const [inviteOnly, setInviteOnly] = useState(false);
  const [invites, setInvites] = useState<Invite[]>([]);
  // The invite code just made, shown once.
  const [made, setMade] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Player[]>('GET', 'operator/players')
      .then(setPlayers)
      .catch((err: Error) => setError(err.message));
    api<{ inviteOnly: boolean; invites: Invite[] }>('GET', 'operator/invites')
      .then((r) => {
        setInviteOnly(r.inviteOnly);
        setInvites(r.invites);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  async function reloadInvites() {
    const r = await api<{ inviteOnly: boolean; invites: Invite[] }>('GET', 'operator/invites');
    setInvites(r.invites);
  }

  async function switchInviteOnly(on: boolean) {
    setError('');
    try {
      await api('PUT', 'operator/invite-only', { inviteOnly: on });
      setInviteOnly(on);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function makeInvite() {
    setError('');
    try {
      setMade(await api<{ code: string; expiresAt: string }>('POST', 'operator/invites'));
      await reloadInvites();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function revoke(id: string) {
    setError('');
    try {
      await api('POST', 'operator/invites/revoke', { id });
      await reloadInvites();
    } catch (err) {
      setError((err as Error).message);
    }
  }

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
      <h3>Invite codes</h3>
      <label>
        <input
          type="checkbox"
          checked={inviteOnly}
          onChange={(e) => switchInviteOnly(e.target.checked)}
        />{' '}
        Invite-only: new accounts need an invite code
      </label>
      <p>
        <button type="button" onClick={makeInvite}>
          Make an invite code
        </button>
      </p>
      {made && (
        <p role="status">
          New invite code: <code data-testid="invite-code">{made.code}</code>. It works once and
          expires {when(made.expiresAt)}. It is not shown again, so pass it on privately.
        </p>
      )}
      {invites.length === 0 ? (
        <p>No unused invite codes.</p>
      ) : (
        <table aria-label="Unused invite codes">
          <thead>
            <tr>
              <th>Made</th>
              <th>Expires</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {invites.map((i) => (
              <tr key={i.id}>
                <td>{when(i.createdAt)}</td>
                <td>{when(i.expiresAt)}</td>
                <td>
                  <button
                    type="button"
                    aria-label={`Revoke the invite made ${when(i.createdAt)}`}
                    onClick={() => revoke(i.id)}
                  >
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Players</h3>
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
