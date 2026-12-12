#!/usr/bin/env bash
# Deploys a version of The Accords. Run in the folder that holds compose.yaml and .env (the Deploy
# workflow runs it in /opt/the-accords): deploy.sh <version>, for example deploy.sh v0.1.0.
# Backs up the database (keeping the 7 newest), sets ACCORDS_VERSION in .env, pulls and starts that
# version, then waits up to 120 seconds for the app to answer.
set -euo pipefail

version=${1:?usage: deploy.sh <version>}
[[ $version =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Bad version: $version" >&2; exit 1; }

touch .env
old=$(sed -n 's/^ACCORDS_VERSION=//p' .env | tail -n 1)
old=${old:-latest}

# 1. Back up, if the database is running (not the first deploy).
if docker compose ps --status running --services | grep -qx db; then
  mkdir -p backups
  file=backups/accords-$(date -u +%Y%m%dT%H%M%SZ)-$old.sql
  docker compose exec -T db pg_dump -U postgres --clean --if-exists accords >"$file.part"
  mv "$file.part" "$file"
  shopt -s nullglob
  backups=(backups/accords-*.sql)
  shopt -u nullglob
  if ((${#backups[@]} > 7)); then
    printf '%s\n' "${backups[@]}" | sort -r | tail -n +8 | xargs rm --
  fi
fi

# 2. Set the version, leaving every other line alone.
if grep -q '^ACCORDS_VERSION=' .env; then
  sed -i "s/^ACCORDS_VERSION=.*/ACCORDS_VERSION=$version/" .env
else
  [[ ! -s .env || $(tail -c 1 .env) == "" ]] || echo >>.env
  echo "ACCORDS_VERSION=$version" >>.env
fi

# 3. Pull and start.
docker compose pull
docker compose up -d

# 4. Wait for the app.
port=$(sed -n 's/^PORT=//p' .env | tail -n 1)
for ((i = 0; i < 60; i++)); do
  if curl -fs -o /dev/null "http://localhost:${port:-8080}/api/session"; then
    echo "The Accords $version is up."
    exit 0
  fi
  sleep 2
done
docker compose logs app >&2
echo "The Accords $version did not answer within 120 seconds." >&2
exit 1
