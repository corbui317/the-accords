# @accords/web

The Accords web app: React + Vite, backed by Supabase (Postgres, Auth, later Realtime and Edge Functions). Migrations live in `supabase/` at the repo root.

## Run it locally

Needs Node 22+ and Docker.

```
npm ci
npm run db:start      # starts local Supabase (Docker) and applies supabase/migrations
npx supabase status -o env   # shows the local API URL and keys
```

Create `.env.local` in the repo root (git-ignored) with the local values:

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
```

Then `npm run dev -w @accords/web` and open http://localhost:5173.

## Commands (run from the repo root)

| Command                                                                 | What it does                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| `npm run db:start`                                                      | Start local Supabase (skips Studio and other unneeded services) |
| `npm run db:reset`                                                      | Re-create the local database from `supabase/migrations`         |
| `npm run db:stop`                                                       | Stop local Supabase (only one project can run at a time)        |
| `npm run dev -w @accords/web`                                           | Vite dev server on port 5173                                    |
| `npm run build -w @accords/web`                                         | Typecheck and build to `apps/web/dist`                          |
| `npm run test:e2e`                                                      | Playwright end-to-end tests (desktop and phone viewports)       |
| `npm run typecheck && npm run lint && npm run format:check && npm test` | The other checks CI runs                                        |

Sign-in emails sent by local Supabase appear in the Mailpit inbox at http://127.0.0.1:54324.

## End-to-end tests

`npm run test:e2e` builds and serves the app on port 4173, pointed at the running local Supabase (read from `npx supabase status`), so start it first. Browsers: `npx playwright install chromium`, or set `PW_CHROMIUM_PATH` to an existing Chromium binary.

Helpers in `apps/web/e2e/support/sign-in.ts`:

- `testSignIn(page, email, baseURL)`: the test-only sign-in. It uses the service role key (never available to the app) to generate a magic link and opens it. Use it to start any test as a signed-in Player.
- `emailedLink(email)`: reads the real sign-in email from the local Mailpit inbox, to test the email-link flow itself.

CI runs these in the `e2e` job of `.github/workflows/ci.yml`, which starts local Supabase first.

## Environment variables

Names are fixed by `docs/setup.md`; no values are committed. Locally, put them in the git-ignored `.env.local`; `.env.example` lists every name.

Browser (public, built into the bundle): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY` (used from the notifications ticket on). Never put the service role key or any VAPID private key in a `VITE_` variable.

The service role key is used only by tests (read from local Supabase) and by Edge Functions.

## Sign-in

- Email link: `signInWithOtp`. The link returns to the app origin, which must be in the Auth redirect URLs (`supabase/config.jsonc` for local; the Supabase dashboard in production, see `docs/setup.md`).
- Display name: stored in `profiles.display_name`; a new Player is asked for one after first sign-in.
- Google: the "Sign in with Google" button is always shown. It works once the Google provider is enabled with a client ID and secret. Production: `scripts/setup-wizard.sh` (stage 2) or the dashboard. Local: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in the environment before `npm run db:start` (the Google block in `supabase/config.jsonc` reads them), and add `http://127.0.0.1:54321/auth/v1/callback` as an authorised redirect URI on the Google OAuth client. Without them the button shows Supabase's error.
- Two-factor (TOTP) is enabled in config; the enrolment screen comes in a later ticket.
