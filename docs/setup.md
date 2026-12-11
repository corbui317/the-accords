# Running The Accords

You need a machine with Docker (Docker Desktop, or Docker Engine with the Compose plugin).

```
curl -O https://raw.githubusercontent.com/corbui317/the-accords/main/compose.yaml
docker compose up -d
```

The server is on `http://<host>:8080`. The first account created becomes the Operator.

## Optional settings

Put any of these in a file named `.env` next to `compose.yaml`, one `NAME=value` per line, then run `docker compose up -d` again. `.env.example` in the repo lists them.

- `DOMAIN`: a domain for automatic HTTPS. Point its DNS at this machine and open ports 80 and 443; the server is then on `https://<domain>`.
- `JOIN_CODE`: new accounts need this code. Tell it to your friends.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: "Sign in with Google". In Google Cloud, create an OAuth client (Web application) with the redirect URI `https://<domain>/api/google/callback`. Needs HTTPS (`DOMAIN`).
- `VAPID_SUBJECT`: a `mailto:` or `https:` address push services may use to reach you (default `https://<domain>`).
- `PORT`: the port for plain HTTP (default 8080).

Push notifications and installing the app on a phone need HTTPS, so set `DOMAIN` for those.

## Operator commands

The Operator page in the app lists the Players and can reset a password. The same from the command line:

```
docker compose exec app accords reset-password <username>   # prints a temporary password
docker compose exec app accords make-operator <username>
```

## Updating

```
docker compose pull && docker compose up -d
```

## Starting over (a database from an older version)

Early versions of The Accords made their database with a long list of migrations. They were squashed into one baseline, with no conversion. If the app stops on start saying the database was made by an older version, wipe it, which deletes every Game and account, and start again:

```
docker compose down -v && docker compose up -d
```

To keep the data, take a backup first (below); it restores only into a database made by the same version.

## Backup and restore

Back up to `accords.sql`:

```
docker compose exec -T db pg_dump -U postgres --clean --if-exists accords > accords.sql
```

Restore it (on this machine or a new one where `docker compose up -d` has run once):

```
docker compose stop app && docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres -d accords < accords.sql && docker compose start app
```

## Developing

See `apps/web/README.md`.
