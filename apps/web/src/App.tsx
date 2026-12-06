import { useEffect, useState } from 'react';
import { api } from './api';
import type { Me } from './api';
import { ChoosePassword, SignIn } from './SignIn';
import { Home } from './Home';
import { pendingInviteKey } from './games';

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api<Me>('GET', 'session')
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setReady(true));
  }, []);

  if (!ready) return <main aria-busy="true">Loading…</main>;
  if (me?.mustChangePassword) return <ChoosePassword onChosen={setMe} />;
  if (me) return <Home me={me} onChange={setMe} />;
  const invite = /^\/join\/([\w-]+)$/.exec(window.location.pathname);
  if (invite?.[1]) localStorage.setItem(pendingInviteKey, invite[1]);
  return <SignIn onSignedIn={setMe} />;
}
