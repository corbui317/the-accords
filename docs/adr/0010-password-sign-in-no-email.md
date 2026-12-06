# Username and password sign-in, no email

Players sign in with a username and password, and anyone who reaches the site can create an account unless the **Operator** sets a `JOIN_CODE`. Google sign-in switches on only when the Operator sets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. We chose this so a server needs no mail setup: email links (our first choice) need an SMTP server, and passkeys need HTTPS, which an Operator may not have.

Two-factor (an authenticator app) is optional per Player. A forgotten password is reset by the **Operator**, the first account on the server (handed over with `accords make-operator`), either with `accords reset-password <username>` or a button on the Operator page. Either way a temporary password is shown once, the Player's two-factor is cleared, and they must choose a new password at the next sign-in.
