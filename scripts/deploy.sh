#!/usr/bin/env bash
# Deploys a version of The Accords. Run in the folder that holds compose.yaml and .env (the Deploy
# workflow copies this script and the version's compose.yaml there as compose.yaml.new, then runs it
# in /opt/the-accords): deploy.sh <version>, for example deploy.sh v0.1.0.
# Backs up the database (keeping the 7 newest), puts compose.yaml.new in place, pulls and starts that
# version and waits up to 120 seconds for the app to answer. Only then is ACCORDS_VERSION in .env
# set, so .env always names the last version that came up.
set -euo pipefail
umask 077 # backups hold every account's data

version=${1:?usage: deploy.sh <version>}
[[ $version =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Bad version: $version" >&2; exit 1; }

touch .env
old=$(sed -n 's/^ACCORDS_VERSION=//p' .env | tail -n 1)
old=${old:-latest}

# 1. Back up, if the database is running (not the first deploy).
services=$(docker compose ps --status running --services 2>/dev/null || true)
if grep -qx db <<<"$services"; then
  mkdir -p backups
  file=backups/accords-$(date -u +%Y%m%dT%H%M%SZ)-$old.sql
  docker compose exec -T db pg_dump -U postgres --clean --if-exists accords </dev/null >"$file.part"
  mv "$file.part" "$file"
  shopt -s nullglob
  backups=(backups/accords-*.sql)
  shopt -u nullglob
  if ((${#backups[@]} > 7)); then
    printf '%s\n' "${backups[@]}" | sort -r | tail -n +8 | xargs rm --
  fi
fi

# 2. The version's compose.yaml, then pull and start (never build: there is no code here).
if [[ -f compose.yaml.new ]]; then mv compose.yaml.new compose.yaml; fi
export ACCORDS_VERSION=$version
docker compose pull
docker compose up -d --no-build

# 3. Wait for the app (/api/config answers without signing in).
port=$(sed -n 's/^PORT=//p' .env | tail -n 1)
up=
for ((i = 0; i < 60; i++)); do
  if curl -fs -o /dev/null "http://localhost:${port:-8080}/api/config"; then up=1; break; fi
  sleep 2
done
if [[ -z $up ]]; then
  docker compose logs app >&2
  echo "The Accords $version did not answer within 120 seconds. .env still names $old." >&2
  exit 1
fi

# 4. Record the version, leaving every other line alone.
if grep -q '^ACCORDS_VERSION=' .env; then
  sed -i "s/^ACCORDS_VERSION=.*/ACCORDS_VERSION=$version/" .env
else
  [[ ! -s .env || $(tail -c 1 .env) == "" ]] || echo >>.env
  echo "ACCORDS_VERSION=$version" >>.env
fi
echo "The Accords $version is up."
