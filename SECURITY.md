# Security

The Accords is run by an Operator for their friends. This file says which versions get fixes, how to report a problem privately, and what the server does and does not protect against, so an Operator can judge it before hosting other people.

## Supported versions

Only the latest release gets fixes. There is no older branch to patch: a fix goes into the next release and the `latest` image. To update, see "Updating" in [docs/setup.md](docs/setup.md).

## Reporting a problem

Please do not open a public issue for a security problem. Report it privately as a GitHub security advisory: on the repository's Security tab choose "Report a vulnerability" (or go to `https://github.com/corbui317/the-accords/security/advisories/new`). Only you and the maintainer can see the report. Say what you did, what happened, and which version you ran. You will get an answer, and a fix is released before the advisory is published.

## In scope

- Signing in as, or acting as, another Player without their password, passkey or session.
- Skipping a protection listed below: the sign-in throttle, the origin check, invite-only sign-up, the setup code for the first account, two-factor, the Operator-only pages, or row-level security (one Player reading or changing another's private data, such as another Nation's Orders).
- Making the server connect to an address on its own network through push notifications.
- Injecting script into the app, or loading the app in someone else's page, despite the headers.
- Anything that lets one Player see Orders before a Phase resolves, or change a Game they have no Seat in.

## Out of scope

- The machine, Docker, the database volume and backups. Whoever controls them controls the server: the Operator can read every Game, and a database backup holds the session secret, the authenticator-app secrets (kept as text) and every Player's password hash. Protect the backups.
- TLS. The app server speaks plain HTTP and trusts the proxy in front of it (the bundled Caddy with `DOMAIN`, or a Cloudflare Tunnel) to provide HTTPS. It sends no HSTS header because it does not know it is the only thing on the domain.
- Setting `TRUST_CLOUDFLARE` when the port can be reached without the tunnel: the address the throttle uses can then be faked (the setup docs say how to avoid it).
- Denial of service by sheer traffic, and a lost or stolen unlocked device.
- A Player sharing their own password, invite code or session.
- Reports that need an old browser without the features listed here, or that only apply to the Vite development server.

## Security model

Where a protection lives is given as a file under `apps/server/src` unless stated otherwise.

**Passwords** (`accounts.ts`). A password is at least 8 characters and is stored only as a scrypt hash with its own random salt, never as text. Comparing is constant-time. Signing in as a name that has no account runs the same scrypt work on a dummy hash, so the response time does not say which names exist. At most two password checks run at once with 32 more waiting; past that the server answers 503 and asks the caller to retry, so a burst of sign-ins cannot use up the server's memory.

**Throttle** (`throttle.ts`, `address.ts`, used in `main.ts` and `accounts.ts`). Every route that takes a password (sign-in, sign-up, password change, Operator reset, and adding or removing a passkey with a password) spends a budget of 60 requests a minute per address. Wrong passwords pause the account from the 6th failure (a minute, doubling to an hour); wrong passwords and wrong invite codes pause the address from the 21st (30 seconds, doubling to 15 minutes). A check is counted when it starts, so many guesses sent at once gain nothing. The account key is the account itself, however the username was typed, or the name as typed when no account has it. IPv6 addresses count per /64. Wrong two-factor codes lock the account's codes for five minutes after five. All of this is in memory and starts over when the server restarts, which is acceptable because the pauses are minutes long.

**Two-factor** (`totp.ts`, `accounts.ts`). Optional per Player: a six-digit code from an authenticator app, accepted once per 30-second step, asked for after a password, a passkey or Google. A Player turns it off with a current code. An Operator reset clears it, and removes the Player's passkeys too.

**Passkeys** (`passkeys.ts`). A Player on an HTTPS server can hold up to 20 passkeys and sign in with one. The relying party ID is the request's host and the expected origin is `https://<host>`; over plain HTTP the routes do not exist. Each sign-in checks and stores the signature counter. Adding or removing a passkey needs the current password or a fresh passkey assertion made for that action, so a stolen session alone cannot add its own way in; the last way in cannot be removed. A user-verified authenticator (PIN, fingerprint, face) is required. A passkey sign-in still asks for the two-factor code. Passkey sign-in is not throttled because an assertion cannot be guessed. Challenges are single use and expire after five minutes.

**Invites** (`invites.ts`). With invite-only on (the Operator page), a new account by password or by Google needs an invite code. A code is 60 random bits, shown once and stored only as its SHA-256, works for one account and expires after 7 days; the Operator can revoke it before it is used. It is used up in the same transaction that creates the account.

**Setup code** (`setup-code.ts`). While no account exists, sign-up by password or by Google needs a setup code, so a stranger reaching a fresh server first cannot become its Operator. The code is 60 random bits derived from a secret kept in the database; the server prints it to its log at every start until it is used, and checks sign-ups against its SHA-256 (`service_config`, key `setup_code_hash`). It is checked again, and used up, in the transaction that creates the first account, which also holds the sign-up lock. A wrong code counts against the address throttle like a wrong invite code. Anyone who can read the server log can read the code, which is the same trust as the Operator's shell.

**Sessions** (`accounts.ts`, `main.ts`). The session is a cookie holding the account id, a session version and the time, signed with HMAC-SHA256 using a secret the server makes on first start and keeps in the database. It is `HttpOnly` and `SameSite=Lax`, and lasts a year. Signing out, and an Operator password reset, bump the account's session version, which ends the session on every device at once. The Google sign-in checks `state` and PKCE and the ID token's issuer, audience and expiry; it takes the token straight from Google over TLS and does not check its signature.

**Origin check** (`security.ts`, `main.ts`). Every API request that is not a GET or HEAD must carry an `Origin` (or, without one, a `Referer`) whose host is the host the request was sent to, or it is refused with 403. A page on another site can make a browser send our cookie, but not our Origin. The Google callback is a GET navigation and is not affected.

**Cookie name** (`accounts.ts`, `main.ts`). On HTTPS the session cookie is `__Host-accords_session`, which a browser accepts only from the exact host, with `Secure` and no `Domain`, so another site on the same parent domain cannot plant one. Over HTTP it stays `accords_session`. Both names are read (the `__Host-` one first) so nobody is signed out by the rename, signing in on HTTPS clears the old name, and a name that arrives twice with different values gets no session.

**Headers** (`security.ts`). Every response carries `Content-Security-Policy` (scripts, styles, images, fonts and connections from this server only, no framing, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: same-origin`.

**Push guard** (`netguard.ts`, `webpush.ts`, `game.ts`, `notify.ts`). A Player chooses where the server sends push notifications, so an address must be `https:`, with no credentials, and its host must not be or resolve to a loopback, private, link-local (including the cloud metadata address), CGNAT, multicast or reserved address. Names are checked inside the DNS lookup of the connection that is made, so a name cannot answer one thing now and another later; IP addresses, in any textual form and IPv4-mapped IPv6 too, are checked when saved and before each send. A send gives up after 10 seconds, follows no redirects, and at most six run at once per notification. A Player keeps at most 20 subscriptions (a database function, `apps/server/migrations`).

**Row-level security** (`db.ts`, `apps/server/migrations`). Every request made for a Player runs in a transaction as the database role `accords_player` with the Player's id set, and Postgres row-level security decides what rows that Player can see or change. The server's own connection is the database owner, so the tables only the server may touch (accounts, passkeys, invites, secrets, settings) are closed to `accords_player` altogether. Orders are saved through the server, which checks them with the rules engine first.

**What is not protected.** The Operator and anyone with the database can read everything. A Player's display name is visible to the Players who share a Game with them, and a Game's contents to its members as the rules allow (a Seat sees its own Orders only until the Phase resolves). A forgotten password is reset by the Operator, who then knows a temporary password until the Player replaces it.
