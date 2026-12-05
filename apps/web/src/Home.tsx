import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { GamesList } from './GamesList';
import { GameScreen } from './GameScreen';
import { Join } from './Join';
import { Link } from './Link';
import { Notifications } from './Notifications';
import { Security } from './SecondFactor';
import { NewGame } from './NewGame';
import { pendingInviteKey } from './games';
import { navigate, usePath } from './router';

export function Home({ session }: { session: Session }) {
  const [name, setName] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const userId = session.user.id;
  const path = usePath();

  // An invite link opened while signed out: carry on to it after sign-in.
  useEffect(() => {
    const code = localStorage.getItem(pendingInviteKey);
    if (code) {
      localStorage.removeItem(pendingInviteKey);
      navigate(`/join/${code}`);
    }
  }, []);

  useEffect(() => {
    supabase
      .from('profiles')
      .select('display_name')
      .eq('id', userId)
      .single()
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else setName(data.display_name);
      });
  }, [userId]);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setError('');
    const next = draft.trim();
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: next })
      .eq('id', userId);
    if (error) setError(error.message);
    else {
      setName(next);
      setEditing(false);
    }
  }

  if (name === null) {
    return <main aria-busy="true">{error ? <p role="alert">{error}</p> : 'Loading…'}</main>;
  }

  if (name === '' || editing) {
    return (
      <main>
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
        {error && <p role="alert">{error}</p>}
      </main>
    );
  }

  return (
    <main>
      <header>
        <span>{name}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(name);
            setEditing(true);
          }}
        >
          Change name
        </button>
        <Link to="/notifications">Notifications</Link>
        <Link to="/security">Security</Link>
        <button type="button" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </header>
      {route(path, userId)}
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
  if (path === '/security') return <Security />;
  if (path === '/notifications') return <Notifications />;
  return <GamesList />;
}
