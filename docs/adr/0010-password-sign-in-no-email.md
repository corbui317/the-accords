# Username and password sign-in, no email

Players sign in with a username and password, and anyone who reaches the site can create an account unless the **Operator** switches on invite-only (below). Google sign-in switches on only when the Operator sets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. We chose this so a server needs no mail setup: email links (our first choice) need an SMTP server, and passkeys need HTTPS, which an Operator may not have.

Two-factor (an authenticator app) is optional per Player. A forgotten password is reset by the **Operator**, the first account on the server (handed over with `accords make-operator`), either with `accords reset-password <username>` or a button on the Operator page. Either way a temporary password is shown once, the Player's two-factor is cleared, and they must choose a new password at the next sign-in.

## Amended: invite codes

A shared join code leaks the moment a friend forwards it, so the Operator page makes single-use invite codes instead. A code is 60 random bits, shown once when made and stored only as its SHA-256; it works for one account, expires after 7 days and can be revoked while unused. The Operator's invite-only switch lives in the database (`service_config`, key `invite_only`), not in the environment, and when it is on a new account by password or by Google needs a code. The code is used up in the transaction that creates the account, so a sign-up that fails for another reason (a taken username) leaves it usable. A wrong code counts against the address in the sign-in throttle. A database that already has accounts when the migration runs starts invite-only, so a server that was closed stays closed; the Operator can switch it off.
