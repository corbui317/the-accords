# Setup

One-off setup of the accounts and keys The Accords needs: Supabase, Google sign-in, Web Push and Vercel.

## Run the wizard

```
scripts/setup-wizard.sh
```

Run it from a terminal with `bash`, `node`/`npx` and (recommended) the `gh` CLI signed in (`gh auth login`). The `supabase` CLI is optional.

It has six stages. Each one opens the right page, tells you what to click and asks you to paste the value back:

1. Supabase: account, project, project ref, URL, publishable key, database password, personal access token.
2. Google sign-in: Google Cloud project, consent screen (External, Testing, friends as test users), OAuth client with the Supabase callback URL `https://<ref>.supabase.co/auth/v1/callback`, then enabling Google in Supabase and setting the Site URL and Redirect URLs (`http://localhost:5173` and your Vercel domain).
3. Email sign-in and two-factor: reminders only (the built-in mailer is rate-limited; add custom SMTP before real play) and enabling TOTP (email-link Players must enrol an authenticator app; Google sign-ins skip it). Do not add an `allow_password_sessions` row to `service_config` in production: it exists only in the local seed and would let password sessions skip the second factor.
4. Web Push: generates VAPID keys with `npx web-push generate-vapid-keys` and asks for `VAPID_SUBJECT` (`mailto:you@example.com`).
5. Vercel: import `corbui317/the-accords`, framework Vite, the three `VITE_` variables for Production and Preview. Root and build settings are finalised after milestone 2 lands.
6. Save values: sets the GitHub Actions secrets and the Supabase Edge Function secrets (prints the command if the `supabase` CLI is missing).

Values are saved as you go to `.env.local` (git-ignored, mode 0600), so you can stop with Ctrl-C and re-run. Finished stages offer to be skipped; any stage can be skipped or redone. Secrets are typed hidden and never printed. Set `WIZARD_ENV_FILE` to use a different file.

## Manual fallback

Do the same by hand: copy `.env.example` to `.env.local` and fill in every name below, then

```
gh secret set SUPABASE_ACCESS_TOKEN
gh secret set SUPABASE_PROJECT_REF
gh secret set SUPABASE_DB_PASSWORD
supabase secrets set VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com --project-ref <ref>
```

Add the three `VITE_` variables to the Vercel project (Production and Preview), enable the Google provider and TOTP in the Supabase dashboard, and set the Auth Site URL and Redirect URLs.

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

## Scheduled Phase resolution (production)

A cron job (pg_cron, created by the migrations) calls the `resolve-phases` Edge Function every minute through pg_net. The database must know where the function is. Create a secret API key named `scheduler` (Project Settings, API Keys, Create new secret key), then run once in the Supabase SQL editor (replace the project ref and key):

```sql
insert into public.service_config (key, value) values
  ('resolver_url', 'https://<project-ref>.supabase.co/functions/v1/resolve-phases')
on conflict (key) do update set value = excluded.value;
select vault.create_secret('<scheduler secret key>', 'scheduler_key');
```

To replace the key later: `select vault.update_secret((select id from vault.secrets where name = 'scheduler_key'), '<new key>');`. The database sends it on the `apikey` header; `resolve-phases` and `send-notifications` accept only that key (they are deployed with `--no-verify-jwt`; `save-orders` keeps JWT verification on).

Until this is done Phases only resolve when something calls the function directly.

## Notifications (production)

Web Push needs the VAPID secrets on Supabase and the public key in the Vercel build:

```
supabase secrets set VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com --project-ref <ref>
supabase functions deploy send-notifications --no-verify-jwt
```

`VITE_VAPID_PUBLIC_KEY` goes in the Vercel project (Production and Preview) and must be the public half of the same key pair (`npx web-push generate-vapid-keys` makes both). The scheduled job and the "new Phase" trigger reach `send-notifications` through the same `resolver_url` row and Vault `scheduler_key` as Phase resolution, so nothing more is needed once those are set. Do not add a `push_sender` row to `service_config` in production: it exists only in the local seed and turns real sending off.
