# @accords/web

The Accords web app: React + Vite, served by the app server in `apps/server` (Node and Postgres). Database migrations live in `apps/server/migrations`. Operators: see `docs/setup.md`. Security model and how to report a problem: see `SECURITY.md` at the repo root.

## Run it locally

Needs Docker. From the repo root:

```
docker compose up --build                                       # the app as Operators run it, on http://localhost:8080
docker compose -f compose.yaml -f compose.dev.yaml up --build   # development: Vite with hot reload on http://localhost:5173
```

Operators need only `compose.yaml`: its `app` service uses the published image `ghcr.io/corbui317/the-accords:latest` (built and pushed on every push to main by `.github/workflows/publish.yml`, tagged `latest` and the commit sha, for amd64 and arm64), and `build: .` alongside it lets `docker compose up --build` build the same image from the code. The image runs as the `node` user. With `DOMAIN` set (for example in `.env`), the `proxy` service (Caddy, `caddy reverse-proxy`) serves `https://$DOMAIN` on ports 80 and 443 with an automatic certificate and forwards to the app; without it the service has 0 replicas (`replicas: 0${DOMAIN:+1}`), so plain `docker compose up -d` serves only http on 8080. Try it locally with `DOMAIN=localhost docker compose up -d` and `curl -k https://localhost` (Caddy's own CA).

The app server (`apps/server`) applies `apps/server/migrations` on start (each once, recorded in `accords_migrations`; a plain-Postgres baseline, ADR 0012, and the changes since, and a database made by the old migrations stops the server with a message to wipe it), makes its session secret on first start, serves `apps/web/dist` and the JSON API under `/api/`. The dev override also restarts the server when `apps/server` changes and publishes the database on `127.0.0.1:5432`. The game service talks to the server's game API (see The game service), and the server resolves Phases and sends push notifications itself (see Resolving Phases, Installing and notifications).

## Commands (run from the repo root)

| Command                                                                 | What it does                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| `docker compose up --build -d`                                          | Build and start the server on http://localhost:8080             |
| `docker compose down -v`                                                | Stop it and delete the database                                 |
| `npm run dev -w @accords/web`                                           | Vite dev server on port 5173                                    |
| `npm run build -w @accords/web`                                         | Typecheck and build to `apps/web/dist`                          |
| `npm run test:db`                                                       | Game service scenario and RLS tests against `docker compose up` |
| `npm run test:e2e`                                                      | Playwright end-to-end tests (desktop and phone viewports)       |
| `npm run typecheck && npm run lint && npm run format:check && npm test` | The other checks CI runs                                        |

## End-to-end tests

`npm run test:e2e` runs against the server on http://localhost:8080 (`BASE_URL` for another address), starting it with `docker compose up --build` if it is not running. Browsers: `npx playwright install chromium`, or set `PW_CHROMIUM_PATH` to an existing Chromium binary. Every spec signs up its own Players through the UI with the helpers in `e2e/support/sign-in.ts` (see Sign-in).

CI runs these in the `e2e` job of `.github/workflows/ci.yml`: it starts the server with `docker compose up --build -d`, runs `npm run test:db` and `npm run test:e2e`, prints the logs on failure and ends with `docker compose down -v`. `test/sign-up-extras.test.ts` needs port 8081 free.

## Environment variables

All optional, read by `compose.yaml` from a git-ignored `.env` next to it; `.env.example` and `docs/setup.md` list them. The browser bundle needs none (Web Push included: the server makes its key pair on first start, see Installing and notifications). `PORT` changes the published port (default 8080).

App server (all optional): `DOMAIN` (HTTPS through the bundled proxy, see above), `VAPID_SUBJECT`, a `mailto:` or `https:` contact for push services (default `https://$DOMAIN`, else `mailto:operator@example.com`).

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: turn on "Sign in with Google"; the Operator registers the redirect URI `https://<domain>/api/google/callback` on a Web application OAuth client in Google Cloud. `GOOGLE_AUTH_URL` and `GOOGLE_TOKEN_URL` exist only so tests can stand in for Google.

## Sign-in

- Username and password (ADR 0010): `POST /api/sign-up` and `POST /api/sign-in` take `{ username, password }` and set an HTTP-only session cookie signed with the server's secret; `POST /api/sign-out` clears it and ends the session on the server by bumping `session_version`, which signs the Player out on every device; `GET /api/session` returns `{ id, username, displayName }` or 401. Usernames are 3 to 20 lower-case letters, digits or underscores, unique and fixed (`public.accounts`); passwords are hashed with scrypt. Wrong passwords and wrong invite codes are counted in memory (`src/throttle.ts`): from the 6th wrong password an account waits a minute (doubling to an hour), from the 21st failure an address (the last `x-forwarded-for` entry when `DOMAIN` is set; IPv6 per /64) waits 30 seconds (doubling to 15 minutes), and the password routes allow 60 requests a minute per address; they answer 429 with `Retry-After`. At most two scrypt checks run at once, with 32 waiting, then 503.
- Display name: stored in `profiles.display_name` (`PUT /api/profile`); a new Player is asked for one after sign-up.
- E2E helpers: `signUp(page, uniqueUsername('label'))` in `e2e/support/sign-in.ts`.
- E2E helper for a named Player: `signUpNamed(page, 'Ada')` (on an open invite page it signs up there).
- Two-factor (optional, ADR 0010): the Security page (`/security`, `src/Security.tsx`) adds an authenticator app: `POST /api/two-factor/new` returns a fresh `{ secret, uri }` (nothing stored), `PUT /api/two-factor { secret, code }` turns it on once a code from that secret checks out, `DELETE /api/two-factor { code }` removes it, given a current code from the app. TOTP (RFC 6238, SHA-1, 30 s, six digits, one step of drift) is in `apps/server/src/totp.ts`, on `node:crypto`. `POST /api/sign-in` for a Player with it on answers `{ codeNeeded: true }` and sets no cookie until the same request also carries a right `code`. A code is accepted once (`accounts.totp_last_step`); after five wrong codes in a row an account's codes are refused for five minutes. `GET /api/session` includes `twoFactor`.
- The Operator (ADR 0010): `accounts.is_operator`, held by exactly one account (unique partial index). The first account to sign up becomes it (sign-ups take an advisory lock); `accords make-operator <username>` moves it. `GET /api/session` includes `operator`; only the Operator sees the Operator link and page (`/operator`, `src/Operator.tsx`) and may call `GET /api/operator/players` and `POST /api/operator/reset-password { username }` (others get 403).
- Password reset (`resetPassword` in `apps/server/src/accounts.ts`, from the Operator page or `docker compose exec app accords reset-password <username>`): sets a temporary password (returned or printed once), clears two-factor, sets `must_change_password` and bumps `session_version`. Session cookies carry the version they were issued at, so the reset ends the Player's sessions. While `mustChangePassword` is true every API call but `GET /api/session`, `POST /api/sign-out` and `POST /api/password { password }` answers 403, and the app shows only the Choose a new password screen.
- Passkeys (ADR 0010, `src/passkeys.ts`, `@simplewebauthn/server`; the screens use `@simplewebauthn/browser`): offered only when `x-forwarded-proto` is `https` and the host is a domain name (`GET /api/config` answers `passkeys`); over HTTP the routes answer 404 and the screens hide them. `POST /api/passkeys/sign-in-options` and `POST /api/passkeys/sign-in` (`{ response }`) sign in, answering `{ codeNeeded }` with an `accords_passkey` cookie for a Player with two-factor on, whose code goes to `POST /api/passkeys/code`. Signed in: `GET /api/passkeys` lists them; `POST /api/passkeys/proof-options` (`{ action: 'add' | 'remove' }`) makes the options for a fresh assertion; `POST /api/passkeys/register-options` and `POST /api/passkeys/remove` need `{ password }` or `{ assertion }` (the former also `id` for remove); `POST /api/passkeys/register` (`{ response }`) finishes an add. Challenges are single use, in memory, and expire after five minutes. Tests: `test/passkeys.test.ts` (a software authenticator in `test/authenticator.ts`) and `e2e/passkeys.spec.ts` (Chromium's virtual authenticator behind a throwaway HTTPS proxy).
- Extras by env (`GET /api/config` answers `{ inviteOnly, setupCode, google, passkeys }`; `setupCode` is true until the first account exists, when sign-up needs `setup` (the code in the server log, `src/setup-code.ts`; `?setup=` for Google; `service_config.setup_code = 'off'` in tests) instead of an invite code, which the sign-in screen reads): with invite-only on (the Operator page; `src/invites.ts`) the Create an account form has an Invite code field and `POST /api/sign-up` refuses a missing, wrong, used, revoked or expired `invite`. The Operator makes, lists and revokes codes with `GET`/`POST /api/operator/invites`, `POST /api/operator/invites/revoke` and `PUT /api/operator/invite-only`. With both Google variables set the screen links to `GET /api/google/start` (`?invite=` carried along), which redirects to Google (authorization code flow, `state` and PKCE kept in a signed `accords_google` cookie). `GET /api/google/callback` trades the code for the ID token (`apps/server/src/google.ts` checks `iss`, `aud`, `exp`), finds the account by `accounts.google_sub` or makes one (username from the email address, with a suffix if taken; an invite code applies; same path as sign-up, so the first account is still the Operator), then redirects to `/` signed in, to `/?google=code` when the Player has two-factor on (the code goes to `POST /api/google/code`), or to `/?google=invite` / `/?google=failed`. Google accounts have no password until the Operator resets one. The redirect URI is built from the request's `Host` and `x-forwarded-proto`. Tests: `test/sign-up-extras.test.ts` starts a second app server on port 8081 with the extras and a stand-in token endpoint (`apps/server/test/google-stub.ts`).
- `accords` is `apps/server/bin/accords` (runs `src/cli.ts`), linked onto `PATH` in the image. Tests: `test/operator.test.ts` (`accords()` in `test/support.ts` runs it in the app container) and `e2e/operator.spec.ts` (desktop only: two projects at once would take the role from each other).
- `e2e/support/totp.ts` has `totpCode(secret, at)` and `freshTotpCode(secret)`.

## The game service

Every change to a Game goes through one Postgres function in `apps/server/migrations`, called through the app server as the signed-in Player. This is the pattern for every later ticket (Orders, resolution, Host tools, Draw votes):

- The server's game API (`apps/server/src/game.ts`): `POST /api/rpc/<function>` with named arguments (`{ "p_game": ... }`) calls one of a whitelisted set of functions; `GET /api/read/<name>?id=<id>` runs one of a whitelisted set of reads (Games, Seats, members, Phases, Orders, Draw votes, push subscriptions, profiles); `POST /api/orders` saves Orders. Each runs in a transaction as role `accords_player` with the Player's id in the setting `accords.player_id` (`asPlayer` in `src/db.ts`), so `current_player()`, row-level security and the functions' own checks decide. Database refusals come back as HTTP 400 with the function's message. To expose a new function or read, add it to the list in `packages/api/src/index.ts`.

- Tables have row-level security with **read policies only**. Nothing writes a table directly (a test checks this). "Can read" is `is_game_member(game_id)`; use it in the policy of every new Game table, and use a stricter policy where secrecy needs it (Orders).
- Each operation is `security definer`, `set search_path = ''`, takes `public.current_player()` as the caller, checks the rules, and `raise exception '<plain English>'` when the request is not allowed. Lock the Game row (`select ... for update`) when the operation depends on its status.
- End each migration that adds functions by revoking `execute` from `public` and granting it to `accords_player` (Postgres grants new functions to everyone by default).
- `apps/web/src/game-service.ts` is the typed doorway: one method per function plus the reads RLS allows. Add a method there, then call it from screens and tests. Errors surface as `Error(message)`.
- Operations that need the rules engine (saving Orders, resolving a Phase) cannot run inside Postgres. They run in the app server, which calls the database as its owner. The starting position is the one exception: `map_starts` holds a copy of each Map's `initialState`, and `test/map-starts.test.ts` fails if a Map in the catalogue has none or it drifts from the engine (add a migration inserting or replacing the row when a Map is added or changes).

Tables so far: `games` (Game Settings, status, invite code, current Phase), `game_members` (Players who joined, the Host included), `seats` (one per Nation; Player or Computer; `user_id` null means Civil Disorder once the Game starts), `phases` (Deadline, `state_before`, `results`), `map_starts`. A Seat is created per Nation at creation; Nations are dealt (random Games) or claimed (pick Games) and any member still without a Seat at start is dealt a free one. The invite is a column on `games` (`invite_code`), not a separate table.

Operations so far: `create_game`, `game_preview` (what an invite link shows before joining), `join_game`, `claim_nation`, `start_game`, and the Host tools below.

Host tools (all refuse anyone but the Host, and Games not in play): `set_paused` (resume moves the open Deadline later by the length of the pause), `extend_deadline`, `reassign_nation` (takes the Nation from its Player, who leaves the Game and loses their Orders; returns a Seat invite code), `leave_in_civil_disorder`, `seat_invites` (the codes, Host only). A Seat invite is a row in `seat_invites`; `/join/<code>` and `join_game` accept it as well as a lobby code. After two Missed Orders in a row (`seats.missed_count >= 2`, `seatsToPrompt` in `src/host.ts`) the Game screen's "Host tools" section asks the Host to hand the Nation on or leave it in Civil Disorder. Civil Disorder is whatever Seat has no Player: `sync_civil_disorder` and the resolver keep `civilDisorder` in the Phase position in step with the Seats.

### Tests

`npm run test:db` (needs `docker compose up --build -d` at the repo root; `ACCORDS_URL` for another address) runs `apps/web/test/*.test.ts`: scenario tests that call the game service as different Players (`newPlayer()` in `test/support.ts` signs up through the API and gives the Player's own session, like the browser) and RLS tests. `adminSql()` runs SQL as the database owner (through `docker compose exec db psql`), `passDeadline()` moves a Deadline into the past and `resolveNow()` runs `apps/server/src/resolve-now.ts` in the app container. Put new scenarios in `test/game-service.test.ts` and read-access checks in `test/rls.test.ts`.

### Routes

`/` Games list, `/new` create a Game, `/join/<invite code>` (works signed out: the code is kept through sign-in), `/games/<id>` lobby and, once started, the Game screen.

### The Map drawing

`packages/maps/data/europe.svg` is our own stylised drawing (named by `art` in `europe.json`), generated by `node scripts/draw-europe-map.mjs` from a layout table in that script (`--check` lists adjacencies not drawn as shared borders). It has one `<path id="<province>">` per Province, `<circle id="label-<province>">` label anchors and `<circle id="unit-<province>">` Unit anchors, plus `unit-<province>-<coast>` for the coasts of Spain, St Petersburg and Bulgaria. `@accords/maps` exports `europeArt` (parsed) and `parseArt`. `src/Board.tsx` draws a `GameState` on it; Nation colours come from the Map data. `orrenmark.svg` is the second Map's drawing, in the same layout, generated by `node scripts/draw-orrenmark-map.mjs`; `artCatalogue` holds each Map's parsed drawing by Map id. The last zoom-out step fits the whole board in the window. Screenshot baselines live in `e2e/board.spec.ts-snapshots` (regenerate with `npx playwright test board --update-snapshots`).

### Orders and the rules engine

How the server checks Orders (decision for every engine-dependent operation): **the engine stays the single source of legality, and it runs in the app server.**

- `POST /api/orders` (`saveOrders` in `apps/server/src/game.ts`, called by `saveOrders` in `game-service.ts`) reads the Phase's `state_before` and the caller's Seat, runs `checkOrders` (`packages/engine/src/intake.ts`, built on the engine's `legalOrders` and `legalBuilds`) and rejects any Order not in the list or a second Order for one Unit. Only then does it call the `save_orders` database function as the database owner.
- `save_orders` is not callable by Players (not granted to `accords_player`, and not in the server's function list), so nobody can skip the check; the `orders` table has no write policies. The database function still checks the Seat, the Game being active and not paused, the Phase being current and unresolved, and the Deadline.
- The browser offers exactly the same list (`legalFor` in `packages/engine/src/intake.ts`, narrowed tap by tap in `src/order-entry.ts`), so a rejection only happens to a tampered or stale request.

Secrecy: `orders` read policy is "a Seat reads its own row, or any member reads once the Phase has `resolved_at`". Who has submitted is shown through `phase_submissions(phase)` (Seat and flag only), never the Orders. `set_submitted` flips the flag without touching the Orders (a Seat with no saved Orders submits an empty list: every Unit holds). Saving Orders in the app withdraws a submission; saving through `saveOrders` takes a `submitted` argument.

Order entry in the app: tap one of your Units (blue outline), choose Hold / Move / Support / Convoy / Retreat / Disband, tap highlighted Provinces (green outline); a choice that is still ambiguous (a coast, a Move by Convoy) shows buttons. Orders save as they change. E2E: `e2e/orders.spec.ts` taps with real mouse clicks at each Province's `data-tap-x/y` anchor (`tapProvince`).

### Resolving Phases

The app server resolves Phases (`apps/server/src/resolve.ts`): it runs the engine's `adjudicate` and stores the outcome through `resolve_phase` (not callable by Players), which is idempotent per Phase (a second call returns null) and, under the Game lock, refuses (null) when the Deadline or the Orders have changed since the server read them. A Phase resolves when its Deadline has passed or every Seat with something to order has submitted (`pendingNations`); paused Games and finished Games are skipped.

What wakes it (`apps/server/src/background.ts`, nothing to configure): a timer in the server every minute looks at every open Phase (`candidate_phases()`), and the database sends `NOTIFY resolve_phase` through `poke_resolver(phase)` when a Seat submits (trigger on `orders`) or the Host resumes the Game, which the server listens for, so the last submission resolves the Phase at once. The NOTIFY is delivered when the transaction commits; an empty payload means every open Phase.

In tests, simulate a Deadline with `passDeadline()` and resolve with `resolveNow()` (`apps/server/src/resolve-now.ts` in the app container), see `apps/web/test/resolution.test.ts`. While the tests run, `service_config.resolver = 'manual'` (set by `test/global-setup.ts` for `test:db` and the e2e run, removed when they finish; never set by an Operator) keeps the minute timer from resolving Phases, so a Phase whose Deadline a test has just passed waits for `resolveNow()` (a Seat submitting still resolves at once). The timer's own tests, `test/timer/`, run after the others with the timer on (`vitest.timer.config.ts`, part of `npm run test:db`).

### Retreat and Winter adjustment Phases

The same Order entry covers all three kinds of Phase. In a **retreat** Phase the Board draws dislodged Units (dashed red outline, `data-dislodged`) beside the attacker; tap one to Retreat (highlighted Provinces) or Disband. In **Winter** a Nation with Supply Centers to spare sees its free home Supply Centers highlighted: tap one, then choose the Army or Fleet (and coast) button. A Nation with too many Units taps the Units to disband (any it does not choose are disbanded by the engine). `checkOrders` also caps builds at the surplus and disbands at the shortfall (`adjustment()` in `packages/engine/src/intake.ts`). The Winter Phase is stored with `season = 'winter'`.

Tests: `test/retreats-adjustments.test.ts` crafts a position by rewriting the current Phase's `kind`/`state_before` with `adminSql()`, then plays through the real functions; `e2e/retreats-adjustments.spec.ts` does the same with the UI. Reuse that approach to test any Phase-specific screen.

### Results and history

The Game screen can show any past Phase: "Earlier" / "Later" buttons (a nav labelled History) step through `sortPhases(phases)` (play order: year, season, kind; never sort by Deadline). A past Phase draws its `state_before` with arrows from `results` (`resultMarks`, `resultHighlights` in `src/history.ts`): moves have arrowheads, support and convoy are dashed, failed Orders are red (`data-failed="true"`), dislodged Units and standoffs are outlined. The Game tab lists each Order with its outcome. Every member can read a resolved Phase's Orders (RLS), tested in `test/history.test.ts`.

### Draws and the end of a Game

`vote_draw(game, agree)` (`gameService.voteDraw`) records a Nation's vote for the open Phase in `draw_votes` (members read them; nobody writes them directly). Any Nation still in the Game (not in `state_before.eliminated`) with a Player can vote; the first yes is the proposal. When every such Seat has voted yes, the Game becomes `finished` and the open Phase gets `resolved_at` (no results), which stops the resolver and every Deadline. Civil Disorder and Computer Seats cannot vote, so they do not block a Draw. Votes are per Phase: a new Phase starts with none. Voting is refused while paused.

The Game screen shows a "Game over" region (Solo Victory from `state.winner`; otherwise a Draw shared by the Nations not eliminated) above the final Map, and a "Draw" section with votes and buttons. Tests: `test/draw.test.ts`, `e2e/game-end.spec.ts`.

### Installing and notifications

`public/manifest.webmanifest`, `public/sw.js` and the icons make the app installable (`main.tsx` registers the service worker; `e2e/installable.spec.ts` asks Chromium for installability errors). The service worker caches nothing; it shows pushes and opens the Game when one is tapped.

Players turn notifications on and off per device on `/notifications` (`src/push.ts`, `Notifications.tsx`): `save_push_subscription` / `remove_push_subscription` (`gameService.savePushSubscription` / `removePushSubscription`) store the browser's subscription in `push_subscriptions` (own rows readable; https endpoints only).

The app server sends them (`apps/server/src/notify.ts`, tables and `notification_candidates()` in the baseline migration). It asks `notification_candidates()` who is due: `new_phase` to Seats with Orders to give when a Phase opens (only within its first hour), and `deadline_soon` in the last hour before the Deadline (a quarter of the Phase length if shorter) to Seats that have not submitted. Paused and finished Games are skipped. Each (Phase, Seat, kind) is claimed in `notifications_sent` before sending, so double triggers never double-notify; if every push service answers with a temporary error the claim is released and the next run retries. A 404/410 from a push service deletes that subscription. It runs on the server's minute timer and when a Phase opens (the `phase_opened` trigger calls `poke_notifier()`, which sends `NOTIFY send_notifications`; see `apps/server/src/background.ts`).

Web Push itself (VAPID signature, aes128gcm encryption) is `apps/server/src/webpush.ts`, plain Web Crypto, tested with `npm test`. The server makes a P-256 VAPID key pair on first start and keeps the private key in `server_secrets` (`vapid_private_key`), so it survives restarts and upgrades; it works the public key out of the private one and hands only that to the browser (`GET /api/push-key`, read by `src/push.ts` when a Player turns notifications on).

Tests use a fake sender: with `service_config.push_sender = 'fake'` (set by the tests through `fakePushSender()`, never by an Operator) every push is recorded in `push_deliveries` with status `fake` instead of being sent; real sends are recorded there too (`sent`, `gone`, `failed`). Scenario tests: `apps/web/test/notifications.test.ts` (helpers `subscribe`, `notifyNow`, `deliveriesTo`, `fakePushSender` in `test/support.ts`; `notifyNow()` runs `apps/server/src/notify-now.ts` in the app container). The e2e test stubs the browser's `subscribe` call because headless Chromium cannot reach a push service.
