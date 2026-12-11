# Plain-Postgres baseline, no hosted-platform stand-ins

The database schema is one baseline migration (`apps/server/migrations/20260101000000_baseline.sql`) for plain Postgres. The 23 migrations written first for a hosted platform are gone, and so are the things that made them run on plain Postgres: the roles `anon`, `authenticated`, `service_role` and `authenticator`, the `auth.users` table, `auth.uid()` read from token claims, the pg_cron and Realtime stand-ins, and `sql/compat.sql`, which ran on every start.

Row-level security stays. The server runs each request made for a Player in a transaction with `set local role accords_player` and the setting `accords.player_id` set to the Player's id; `public.current_player()` reads it. `accords_player` is the one role the schema creates, because the server's own connection is the database owner and bypasses row-level security. Each account is a row in `public.accounts`, whose trigger makes the Player's profile.

## Considered options

- **Keep the stand-ins and add a baseline on top**: rejected, the point is that an Operator and a contributor read one schema with nothing made up in it.
- **Convert old databases**: rejected, the Operators are friends running small servers and no conversion has a user. On start the server checks `accords_migrations`; a database that recorded a migration this server does not have stops with a message to wipe it (`docker compose down -v`), and the setup docs say the same.

## Consequences

- A new schema change is a new migration after the baseline, written for plain Postgres.
- Old data cannot be carried over. Back up with `pg_dump` and restore only into the same version.
