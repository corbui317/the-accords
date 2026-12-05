import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { configured, supabase } from './supabase';
import { SignIn } from './SignIn';
import { Home } from './Home';
import { SecondFactorGate } from './SecondFactor';
import { pendingInviteKey } from './games';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!configured) {
    return (
      <main>
        <h1>The Accords</h1>
        <p role="alert">
          VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not set. See apps/web/README.md.
        </p>
      </main>
    );
  }
  if (!ready) return <main aria-busy="true">Loading…</main>;
  if (session) {
    return (
      <SecondFactorGate session={session}>
        <Home session={session} />
      </SecondFactorGate>
    );
  }
  const invite = /^\/join\/([\w-]+)$/.exec(window.location.pathname);
  if (invite?.[1]) localStorage.setItem(pendingInviteKey, invite[1]);
  return <SignIn />;
}
