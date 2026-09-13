#!/usr/bin/env bash
# Takes a compressed, timestamped dump of the production database from inside
# the running postgres container, then prunes dumps older than the retention
# window.
#
#   infra/scripts/backup-postgres.sh
#
# A dump written into the container's /backups is on the host at $BACKUP_DIR
# (docker-compose.prod.yml mounts it). That mount is the whole point: a dump
# that lives only inside the container dies with the container.
#
# This script does NOT copy the dump off the host. A backup on the same machine
# as the database survives a bad migration and nothing else — see
# docs/runbooks/deployment.md for the off-host copy, which is the part that
# survives losing the machine.
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

# shellcheck disable=SC1090
set -a && source "$ENV_FILE" && set +a

stamp="${BACKUP_STAMP:-$(date -u +%Y%m%dT%H%M%SZ)}"
target="/backups/${POSTGRES_DB}-${stamp}.dump"

echo "backup: writing ${target}"
# Custom format (-Fc): compressed, and restorable table by table with pg_restore.
compose exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$target"

# Verify before pruning anything: a dump that cannot be listed is not a backup.
echo "backup: verifying ${target}"
compose exec -T postgres pg_restore --list "$target" >/dev/null

echo "backup: pruning dumps older than ${RETENTION_DAYS} days"
compose exec -T postgres \
  find /backups -name "${POSTGRES_DB}-*.dump" -type f -mtime "+${RETENTION_DAYS}" -delete

echo "backup: done"
