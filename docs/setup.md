# Running The Accords

You need a machine with Docker (Docker Desktop, or Docker Engine with the Compose plugin).

```
curl -O https://raw.githubusercontent.com/corbui317/the-accords/main/compose.yaml
docker compose up -d
```

The server is on `http://<host>:8080`. The first account created becomes the Operator.

## The first account

Until the first account exists, whoever reaches the server first could become its Operator, so sign-up (by password or Google) needs a setup code. The server prints it to its log when it starts:

```
docker compose logs app
Setup code for the first account: XXXX-XXXX-XXXX
```

Enter it in the Setup code field when you create the account. The same code is printed again at every restart until the first account is made; making the account uses it up, and after that sign-up follows the invite-only setting below. Wrong codes count against the address's sign-in throttle.

## Letting friends sign up

On the Operator page, make an invite code and send it to one friend. A code works once and expires after 7 days; it is shown only when you make it, and you can revoke an unused one from the same page. Tick Invite-only there to make every new account (by password or Google) need a code; with it off, anyone who can reach the server can sign up. A server that already has accounts when it is upgraded to this version starts invite-only, so one that was closed to strangers stays closed; untick it if you want sign-up open.

## Optional settings

Put any of these in a file named `.env` next to `compose.yaml`, one `NAME=value` per line, then run `docker compose up -d` again. `.env.example` in the repo lists them.

- `DOMAIN`: a domain for automatic HTTPS. Point its DNS at this machine and open ports 80 and 443; the server is then on `https://<domain>`.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: "Sign in with Google". In Google Cloud, create an OAuth client (Web application) with the redirect URI `https://<domain>/api/google/callback`. Needs HTTPS (`DOMAIN`).
- `VAPID_SUBJECT`: a `mailto:` or `https:` address push services may use to reach you (default `https://<domain>`).
- `PORT`: the port for plain HTTP (default 8080).
- `BIND_ADDRESS`: the address that port listens on (default all). Set `127.0.0.1` to reach it only from this machine, for example behind a tunnel.
- `TRUST_CLOUDFLARE`: set to `true` behind a Cloudflare Tunnel (below).
- `ACCORDS_VERSION`: the version to run (below).

Push notifications, installing the app on a phone and passkeys need HTTPS, so set `DOMAIN` (or use a Cloudflare Tunnel) for those. Once the server is on HTTPS, Players can add passkeys under Security and sign in with them instead of a password.

## Running behind a Cloudflare Tunnel

1. In Cloudflare Zero Trust, open Networks, then Tunnels, and add a public hostname to your tunnel. Point it at `http://localhost:8080` (use your `PORT` if you changed it). Cloudflare gives it HTTPS.
2. Leave `DOMAIN` empty, so the bundled proxy stays off. Push and installing on a phone work over the tunnel's HTTPS; set `VAPID_SUBJECT` to a real `mailto:` or `https:` address.
3. Put `TRUST_CLOUDFLARE=true` and `BIND_ADDRESS=127.0.0.1` in `.env` and run `docker compose up -d`. Sign-in throttling then tells visitors apart by the address Cloudflare reports, so one Player's wrong passwords cannot lock everyone out.

Only set `TRUST_CLOUDFLARE` when every request comes through the tunnel, because anyone who can reach the port directly could fake that address. `BIND_ADDRESS=127.0.0.1` makes sure of that when `cloudflared` runs on the same machine. It is ignored when `DOMAIN` is set.

## Pinning a version

By default `docker compose pull` fetches the newest release. To stay on one, put `ACCORDS_VERSION=v0.1.0` in `.env` and run `docker compose pull && docker compose up -d`. Change it to upgrade. `ACCORDS_VERSION=edge` runs the latest merge to main, which may be unfinished.

## Security

What the server protects against, what it leaves to you (HTTPS, backups, the machine) and how to report a problem privately are in [SECURITY.md](../SECURITY.md).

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

## Moving to another machine

1. On the old machine, back up (above) and note the version (`ACCORDS_VERSION` in `.env`, or the release you last pulled).
2. On the new machine, set up as above with the same `.env` settings and `ACCORDS_VERSION`, and run `docker compose up -d` once so the database exists.
3. Copy `accords.sql` over and restore it (above). A backup restores only into the same version.
4. Check that you can sign in, then stop the old machine with `docker compose down` so only one runs.

## For maintainers

### Releasing

Every merge to main, once its checks pass, publishes the image as `:edge` and `:<sha>`. To release it:

1. On GitHub open Releases, then Draft a new release.
2. Wait until that commit's CI run on main has finished its `publish` job. Create a new tag `vX.Y.Z` (the first is `v0.1.0`) on that commit, and give it a title. Leave Set as a pre-release unticked: pre-releases are not retagged or deployed.
3. Click Publish release.

The Release workflow retags that commit's image as `:vX.Y.Z` and `:latest`, without a rebuild, then deploys it to the server. It fails if the commit has no image, for example when the tag is not on main.

### Branch protection on main

1. In the repository open Settings, then Rules, then Rulesets, then New ruleset, then New branch ruleset.
2. Name it `main`, set Enforcement status to Active, and under Target branches choose Add target, then Include default branch.
3. Tick Require status checks to pass, click Add checks, and add `check` and `e2e`.
4. Leave Require a pull request before merging unticked, or tick it with 0 required approvals.
5. Click Create.

### Server setup

Once, on the Linux server (Docker with the Compose plugin and Tailscale installed, and the Cloudflare Tunnel from above):

1. Make the user and the folder:

   ```
   sudo useradd --create-home --shell /bin/bash --groups docker deploy
   sudo mkdir -p /opt/the-accords /home/deploy/.ssh
   sudo chown deploy:deploy /opt/the-accords
   ```

2. On any machine make a key with no passphrase: `ssh-keygen -t ed25519 -N '' -f deploy_key`. Put `deploy_key.pub` in `/home/deploy/.ssh/authorized_keys` on the server, then run `sudo chown -R deploy:deploy /home/deploy/.ssh && sudo chmod 700 /home/deploy/.ssh && sudo chmod 600 /home/deploy/.ssh/authorized_keys`.
3. Put your settings in `/opt/the-accords/.env` (see Optional settings; at least `TRUST_CLOUDFLARE=true`, `BIND_ADDRESS=127.0.0.1` and `VAPID_SUBJECT`). The first deploy needs nothing else in that folder.
4. Get the server's host key for `DEPLOY_KNOWN_HOSTS`: run `ssh-keyscan -H <tailnet name or IP>` from a machine on your tailnet, and check it against `/etc/ssh/ssh_host_ed25519_key.pub` on the server.

### Tailscale

1. In the Tailscale admin console open Access controls and add the tag and a rule that lets it reach only SSH on the server (replace the address with the server's tailnet IP):

   ```
   "tagOwners": { "tag:ci": ["autogroup:admin"] },
   "acls": [{ "action": "accept", "src": ["tag:ci"], "dst": ["100.x.y.z:22"] }]
   ```

   If you use `grants` instead of `acls`, the equivalent is `{ "src": ["tag:ci"], "dst": ["100.x.y.z"], "ip": ["tcp:22"] }`.

2. Open Settings, then OAuth clients, then Generate OAuth client. Give it the Auth Keys scope with write access and the tag `tag:ci`. Copy the client ID and secret for the secrets below.

### GitHub secrets

1. In the repository open Settings, then Environments, then New environment, and name it `production`.
2. Under Environment secrets add:
   - `TS_OAUTH_CLIENT_ID` and `TS_OAUTH_SECRET`: from the Tailscale OAuth client.
   - `DEPLOY_HOST`: the server's tailnet name or IP.
   - `DEPLOY_SSH_KEY`: the whole contents of `deploy_key` (the private key).
   - `DEPLOY_KNOWN_HOSTS`: the line from `ssh-keyscan`.

### What a deploy does

It copies `scripts/deploy.sh` from main and that release's `compose.yaml` to `/opt/the-accords`, and runs the script there. The script backs up the database to `backups/accords-<time>-<old version>.sql` (readable only by `deploy`; the 7 newest are kept), puts the new `compose.yaml` in place, runs `docker compose pull` and `up -d`, and fails, printing the app's logs, if `/api/config` does not answer within 120 seconds. Only when the app is up does it set `ACCORDS_VERSION` in `.env`, so `.env` always names the last version that came up. Deploys never overlap: a second one waits for the first.

### Rollback

On GitHub open Actions, then Release, then Run workflow, and enter the older version (for example `v0.1.0`). It deploys that version without retagging. If the newer version had changed the database, the older app stops on start; restore the backup from before the upgrade (the newest file in `backups/` named for the older version) as in Backup and restore, using `docker compose` in `/opt/the-accords`. Restore only in that case: a backup taken by the older version restores fine into it, but anything done since is lost.

## Developing

See `apps/web/README.md`.
