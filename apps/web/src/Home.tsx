import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export function Home({ session }: { session: Session }) {
  const [name, setName] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const userId = session.user.id;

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
        <button type="button" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </header>
      <h1>Your Games</h1>
      <p>You are not in any Games yet.</p>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
