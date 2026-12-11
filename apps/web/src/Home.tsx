import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import type { Me } from './api';
import { GamesList } from './GamesList';
import { GameScreen } from './GameScreen';
import { Join } from './Join';
import { Link } from './Link';
import { Notifications } from './Notifications';
import { NewGame } from './NewGame';
import { Operator } from './Operator';
import { Security } from './Security';
import { Settings } from './Settings';
import { pendingInviteKey } from './games';
import { navigate, usePath } from './router';

export function Home({ me, onChange }: { me: Me; onChange: (me: Me | null) => void }) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const name = me.displayName;
  const userId = me.id;
  const path = usePath();

  // An invite link opened while signed out: carry on to it after sign-in.
  useEffect(() => {
    const code = localStorage.getItem(pendingInviteKey);
    if (code) {
      localStorage.removeItem(pendingInviteKey);
      navigate(`/join/${code}`);
    }
  }, []);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      onChange(await api<Me>('PUT', 'profile', { displayName: draft }));
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function signOut() {
    await api('POST', 'sign-out');
    onChange(null);
  }

  const naming = (name === '' || editing) && path !== '/settings';
  return (
    <main>
      <header className="paper">
        {name !== '' && <span>{name}</span>}
        {name !== '' && !editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(name);
              setEditing(true);
            }}
          >
            Change name
          </button>
        )}
        {name !== '' && <Link to="/notifications">Notifications</Link>}
        {name !== '' && <Link to="/security">Security</Link>}
        <Link to="/settings">Settings</Link>
        {name !== '' && me.operator && <Link to="/operator">Operator</Link>}
        <button type="button" onClick={signOut}>
          Sign out
        </button>
      </header>
      {naming ? (
        <div className="paper">
          <h1>Your display name</h1>
          <form onSubmit={saveName}>
            <label>
              Display name
              <input
                required
                maxLength={40}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </label>
            <button type="submit">Save name</button>
          </form>
        </div>
      ) : path === '/security' ? (
        <Security me={me} onChange={onChange} />
      ) : path === '/settings' ? (
        <Settings />
      ) : path === '/operator' && me.operator ? (
        <Operator />
      ) : (
        route(path, userId)
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function route(path: string, userId: string) {
  const join = /^\/join\/([\w-]+)$/.exec(path);
  if (join?.[1]) return <Join code={join[1]} />;
  const game = /^\/games\/([\w-]+)$/.exec(path);
  if (game?.[1]) return <GameScreen key={game[1]} id={game[1]} userId={userId} />;
  if (path === '/new') return <NewGame />;
  if (path === '/notifications') return <Notifications />;
  return <GamesList />;
}
