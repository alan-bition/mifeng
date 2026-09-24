#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/mifeng
mkdir -p /opt/mifeng/backups
exec 9>/opt/mifeng/backups/.lock
flock -n 9 || exit 0
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup="/opt/mifeng/backups/mifeng-${stamp}.dump"
docker compose --env-file .env.production -f compose.production.yaml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "${backup}.partial"
test -s "${backup}.partial"
docker compose --env-file .env.production -f compose.production.yaml exec -T postgres \
  pg_restore --list < "${backup}.partial" > /dev/null
mv "${backup}.partial" "$backup"
printf 'Backup completed: %s\n' "$backup"
# Retention is intentionally not automatic until a policy is confirmed.
