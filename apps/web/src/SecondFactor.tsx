import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

type Status =
  | { kind: 'checking' }
  | { kind: 'ok' }
  | { kind: 'unreachable' }
  | { kind: 'enrol' }
  | { kind: 'code'; factorId: string };

// Lets a session through only when the server says it may play (see the second_factor migration):
// Google sign-ins and sessions that entered a code pass; an email-link session is asked to enrol an
// authenticator app, or to enter its code when it already has one.
export function SecondFactorGate({ session, children }: { session: Session; children: ReactNode }) {
  const [status, setStatus] = useState<Status>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus({ kind: 'checking' });
    (async () => {
      const probe = await supabase.rpc('session_ok');
      let next: Status = { kind: 'ok' };
      if (probe.error && probe.status !== 403) {
        // The server did not answer properly (network, 5xx): that says nothing about the factor.
        next = { kind: 'unreachable' };
      } else if (probe.error) {
        const factors = await supabase.auth.mfa.listFactors();
        const verified = factors.data?.totp[0]; // listFactors only returns verified factors in `totp`
        next = verified ? { kind: 'code', factorId: verified.id } : { kind: 'enrol' };
      }
      if (!cancelled) setStatus(next);
    })();
    return () => {
      cancelled = true;
    };
    // A new token means the assurance level may have changed (code entered, factor removed).
  }, [session.access_token, attempt]);

  if (status.kind === 'checking') return <main aria-busy="true">Loading…</main>;
  if (status.kind === 'unreachable') {
    return (
      <main>
        <p role="alert">We could not check your sign-in just now. Check your connection.</p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
        <SignOut />
      </main>
    );
  }
  if (status.kind === 'enrol') return <EnrolScreen />;
  if (status.kind === 'code') return <CodeScreen factorId={status.factorId} />;
  return <>{children}</>;
}

function SignOut() {
  return (
    <button type="button" onClick={() => supabase.auth.signOut()}>
      Sign out
    </button>
  );
}

function CodeScreen({ factorId }: { factorId: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    if (error) setError(error.message);
  }

  return (
    <main>
      <h1>Enter your code</h1>
      <p>Open your authenticator app and type the six-digit code for The Accords.</p>
      <form onSubmit={submit}>
        <label>
          Code
          <input
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <button type="submit">Verify</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <SignOut />
    </main>
  );
}

function EnrolScreen() {
  return (
    <main>
      <h1>Set up a second factor</h1>
      <p>
        You signed in with an email link, so we ask for a code from an authenticator app as well.
        Signing in with Google skips this.
      </p>
      <Enrol />
      <SignOut />
    </main>
  );
}

// Adds an authenticator app: shows the QR code and secret, then checks the first code.
export function Enrol({ onDone }: { onDone?: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function start() {
    setError('');
    // Drop a half-finished enrolment left by an earlier visit.
    const all = await supabase.auth.mfa.listFactors();
    for (const f of all.data?.all ?? []) {
      if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `Authenticator ${new Date().toISOString()}`,
    });
    if (error) setError(error.message);
    else setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!factor) return;
    setError('');
    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: code.trim(),
    });
    if (error) setError(error.message);
    else {
      setFactor(null);
      setCode('');
      onDone?.();
    }
  }

  if (!factor) {
    return (
      <>
        <button type="button" onClick={start}>
          Set up authenticator app
        </button>
        {error && <p role="alert">{error}</p>}
      </>
    );
  }
  return (
    <form onSubmit={verify}>
      <p>Scan this with your authenticator app, or type the secret in by hand.</p>
      <img src={factor.qr} alt="QR code for your authenticator app" width={180} height={180} />
      <p>
        Secret: <code data-testid="totp-secret">{factor.secret}</code>
      </p>
      <label>
        Code
        <input
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      <button type="submit">Verify and finish</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

// Settings: see, remove and re-enrol the authenticator app.
export function Security() {
  const [factors, setFactors] = useState<{ id: string; created: string }[] | null>(null);
  const [error, setError] = useState('');

  async function load() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) setError(error.message);
    else setFactors(data.totp.map((f) => ({ id: f.id, created: f.created_at })));
  }
  useEffect(() => {
    load();
  }, []);

  async function remove(id: string) {
    setError('');
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) setError(error.message);
    else {
      // A new token tells the gate the session no longer has a second factor.
      await supabase.auth.refreshSession();
      await load();
    }
  }

  return (
    <section aria-label="Security">
      <h2>Two-factor authentication</h2>
      {factors === null ? (
        <p aria-busy="true">Loading…</p>
      ) : factors.length === 0 ? (
        <p>No authenticator app is set up.</p>
      ) : (
        <ul>
          {factors.map((f) => (
            <li key={f.id}>
              Authenticator app (added {new Date(f.created).toLocaleDateString()}){' '}
              <button type="button" onClick={() => remove(f.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <Enrol onDone={load} />
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
