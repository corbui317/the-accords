# Supabase's publishable and secret keys, not the legacy anon and service_role keys

Supabase retires its legacy API keys (the `anon` and `service_role` JWTs) in early 2027. We move to the new keys before the first deploy, so production never runs on legacy keys and there is no second key swap later.

- **Browser:** the publishable key, in `VITE_SUPABASE_PUBLISHABLE_KEY` (renamed from `VITE_SUPABASE_ANON_KEY`).
- **Save Orders** (called by Players): keeps Supabase's sign-in token check (`verify_jwt` on) and reads the secret key it needs from `SUPABASE_SECRET_KEYS`.
- **Resolve Phases and send notifications** (called by the database on a schedule): `verify_jwt` off, and a short check in our own code that accepts only our secret key on the `apikey` header. No `@supabase/server` dependency.
- **The database's key for those calls:** a separate named secret key, `scheduler`, kept in Supabase Vault rather than a plain table, sent on the `apikey` header. It can be replaced without touching anything else.
- **No server key on Corey's computer:** `.env.local` and the setup wizard hold no secret Supabase key. The wizard stores the `scheduler` key in Vault with one command.
- **Legacy keys are turned off** in the Supabase project right after the first deploy. That also invalidates any legacy key that was ever copied.
- **Out of scope:** Supabase's separate JWT signing keys upgrade. Player sign-in tokens and the second-factor check are unaffected by this change.

## Consequences

- Local development and tests use the new-style keys the Supabase CLI provides.
- Turning legacy keys off can be undone in the dashboard if something was missed.
