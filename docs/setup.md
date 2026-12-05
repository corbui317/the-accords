# Setup

One-off setup of the accounts and keys The Accords needs: Supabase, Google sign-in, Web Push and Vercel.

## Run the wizard

```
scripts/setup-wizard.sh
```

Run it from a terminal with `bash`, `node`/`npx` and (recommended) the `gh` CLI signed in (`gh auth login`). The `supabase` CLI is optional.

It has nine stages. Each one opens the right page, tells you what to click and asks you to paste the value back:

1. Supabase: account, project, project ref, URL, publishable key, database password, personal access token. It asks for no server key, and on a re-run it removes the old `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` lines from `.env.local` (an earlier version of the wizard saved them).
2. Google sign-in: Google Cloud project, consent screen (External, Testing, friends as test users), OAuth client with the Supabase callback URL `https://<ref>.supabase.co/auth/v1/callback`, then enabling Google in Supabase and setting the Site URL and Redirect URLs (`http://localhost:5173` and your Vercel domain).
3. Email sign-in and two-factor: reminders only (the built-in mailer is rate-limited; add custom SMTP before real play) and enabling TOTP (email-link Players must enrol an authenticator app; Google sign-ins skip it). Do not add an `allow_password_sessions` row to `service_config` in production: it exists only in the local seed and would let password sessions skip the second factor.
4. Web Push: generates VAPID keys with `npx web-push generate-vapid-keys` and asks for `VAPID_SUBJECT` (`mailto:you@example.com`).
5. Vercel: import `corbui317/the-accords`, framework Vite, the three `VITE_` variables for Production and Preview. Root and build settings are finalised after milestone 2 lands.
6. Save values: sets the GitHub Actions secrets and the Supabase Edge Function secrets (prints the command if the `supabase` CLI is missing).
7. Database: prints the `link` and `db push` commands.
8. Scheduler key: you create the secret key named `scheduler` and paste it (hidden); the wizard stores it in Vault and sets `resolver_url`. With `psql` installed it connects to the hosted database with `SUPABASE_PROJECT_REF` and `SUPABASE_DB_PASSWORD`, sending the key on standard input only (never an argument, a file or the screen). Without `psql`, or if the connection fails (the direct database host is IPv6-only on some plans), it prints the SQL for the dashboard SQL editor with a placeholder. It comes before the functions on purpose.
9. Deploy the functions: prints the three `functions deploy` commands with the right `verify_jwt` settings, then the reminder to turn the legacy keys off.

Values are saved as you go to `.env.local` (git-ignored, mode 0600), so you can stop with Ctrl-C and re-run. Finished stages offer to be skipped; any stage can be skipped or redone. Secrets are typed hidden and never printed. Redoing stage 1 or 8 is safe (to rotate the scheduler key, delete the old one first: "Deploy to production", step 7): `.env.local` entries are replaced, and the Vault secret is created or updated. Set `WIZARD_ENV_FILE` to use a different file.

## Manual fallback

Do the same by hand: copy `.env.example` to `.env.local` and fill in every name below, then

```
gh secret set SUPABASE_ACCESS_TOKEN
gh secret set SUPABASE_PROJECT_REF
gh secret set SUPABASE_DB_PASSWORD
supabase secrets set VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com --project-ref <ref>
```

Add the three `VITE_` variables to the Vercel project (Production and Preview), enable the Google provider and TOTP in the Supabase dashboard, and set the Auth Site URL and Redirect URLs. Then follow "Deploy to production" below (database, functions, `scheduler` key in Vault).

## Environment contract

This list is the single source of truth for variable names. Code and the wizard use exactly these.

Browser (Vite, public):

- `VITE_SUPABASE_URL`: the Supabase project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable key (`sb_publishable_...`)
- `VITE_VAPID_PUBLIC_KEY`: Web Push public key

Server only (Supabase Edge Function secrets, never in the browser bundle):

- No Supabase secret key is stored in `.env.local`: Edge Functions get `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` from Supabase, and the database's `scheduler` key lives in Vault (see below)
- `VAPID_PRIVATE_KEY`: Web Push private key
- `VAPID_SUBJECT`: `mailto:` contact for Web Push

Supabase Auth provider config (dashboard, or `supabase/config.toml` via env):

- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (in `supabase/config.toml` these are `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` for local)

CI / deploy (GitHub Actions secrets):

- `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`: for `supabase link`, `supabase db push`, `supabase functions deploy`

Vercel builds the web app from the repo through its GitHub integration; the Vercel project environment gets the three `VITE_` variables.

Local development uses `supabase start` (Docker) and a git-ignored `.env.local`; `.env.example` lists every name with no values.

## Deploy to production

The wizard's stages 7 (database), 8 (scheduler key) and 9 (functions) do steps 2, 3, 5 and 6 with you. The order matters: the `scheduler` key must exist before the functions are deployed. In order:

1. Put the publishable key into Vercel as `VITE_SUPABASE_PUBLISHABLE_KEY`, together with `VITE_SUPABASE_URL` and `VITE_VAPID_PUBLIC_KEY` (Production and Preview).
2. `supabase link --project-ref <ref>`, then `supabase db push`. Never run `supabase/seed.sql` in production: it is local-only.
3. Create a secret API key named `scheduler` (Project Settings, API Keys, Create new secret key). Copy it once. Never save it to `.env.local` or any file, and never commit it (GitHub push protection blocks `sb_secret_` keys).
4. `supabase secrets set VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com --project-ref <ref>`. Only these two: Supabase provides its own keys (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`) to Edge Functions automatically.
5. In the Supabase SQL editor (or through the wizard), point the database at the function and store the key, replacing `<ref>` and the key:
   ```sql
   insert into public.service_config (key, value) values
     ('resolver_url', 'https://<ref>.supabase.co/functions/v1/resolve-phases')
   on conflict (key) do update set value = excluded.value;
   select vault.create_secret('<scheduler key>', 'scheduler_key');
   ```
   The Supabase CLI (3.5.0) has no `db query` command, so this is the SQL editor or `psql`.
6. Deploy the functions, after the `scheduler` key exists:
   ```
   supabase functions deploy save-orders
   supabase functions deploy resolve-phases --no-verify-jwt
   supabase functions deploy send-notifications --no-verify-jwt
   ```
   `save-orders` keeps JWT verification on (Players' sign-in token). The other two are called by the database, check the `apikey` header against the project's secret keys themselves, and accept only a secret key (the `scheduler` one). Redeploy `resolve-phases` and `send-notifications` after creating or rotating the `scheduler` key, to be safe: it is not known whether a running function sees a new key without a redeploy.
7. To rotate the key later: key names are unique, so the new key cannot be named `scheduler` while the old one exists.
   1. Delete the old key named `scheduler` (Project Settings, API Keys). Until the next two steps are done the database's calls are refused; that is fine.
   2. Create a new secret key named `scheduler` and copy it.
   3. Update Vault (SQL editor, or re-run wizard stage 8, which does the same):
      ```sql
      select vault.update_secret((select id from vault.secrets where name = 'scheduler_key'), '<new key>');
      ```
   4. Redeploy `resolve-phases` and `send-notifications` (step 6).

   Phases resolve again within a minute; nothing else changes.

8. Never add an `allow_password_sessions` or `push_sender` row to `service_config` in production. They exist only in the local seed: the first lets password sessions skip the second factor, the second turns real push sending off.
9. Verify a Phase resolves (submit Orders in a test Game; it resolves within a minute), then turn the legacy API keys off in the dashboard (Project Settings, API Keys, Legacy anon, service_role API keys). That also kills any legacy key that was ever copied; it can be undone there if something was missed.

## Scheduled Phase resolution (production)

A cron job (pg_cron, created by the migrations) calls the `resolve-phases` Edge Function every minute through pg_net. The database sends the Vault secret `scheduler_key` on the `apikey` header; it learns where the function is from the `resolver_url` row of `service_config` (step 5 above). `resolve-phases` and `send-notifications` accept only a secret key, checked in our own code against `SUPABASE_SECRET_KEYS`.

Until steps 2 to 6 are done Phases only resolve when something calls the function directly.

## Notifications (production)

Web Push needs the VAPID secrets on Supabase and the public key in the Vercel build:

```
supabase secrets set VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com --project-ref <ref>
```

(`send-notifications` is deployed in step 6 above, with `--no-verify-jwt`.)

`VITE_VAPID_PUBLIC_KEY` goes in the Vercel project (Production and Preview) and must be the public half of the same key pair (`npx web-push generate-vapid-keys` makes both). The scheduled job and the "new Phase" trigger reach `send-notifications` through the same `resolver_url` row and Vault `scheduler_key` as Phase resolution, so nothing more is needed once those are set. Do not add a `push_sender` row to `service_config` in production: it exists only in the local seed and turns real sending off.
