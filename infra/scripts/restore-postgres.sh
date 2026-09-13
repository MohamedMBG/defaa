#!/usr/bin/env bash
# Restores a dump taken by backup-postgres.sh into the running database.
#
#   infra/scripts/restore-postgres.sh dossier_calm-20260904T101500Z.dump
#
# WARNING: this overwrites the current contents of the database. It stops the
# application containers first so nothing writes during the restore, and leaves
# them stopped afterwards so the restore can be inspected before traffic
# resumes.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <dump-file-name-in-backup-dir>" >&2
  exit 2
fi

DUMP_NAME="$1"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

# shellcheck disable=SC1090
set -a && source "$ENV_FILE" && set +a

read -r -p "Restore ${DUMP_NAME} over ${POSTGRES_DB}? This cannot be undone. [type RESTORE] " confirm
[[ "$confirm" == "RESTORE" ]] || { echo "aborted"; exit 1; }

echo "restore: stopping application containers"
compose stop api worker web

echo "restore: applying /backups/${DUMP_NAME}"
# --clean --if-exists drops what the dump replaces; --single-transaction makes a
# failed restore leave the database as it was rather than half-written.
compose exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  --clean --if-exists --single-transaction "/backups/${DUMP_NAME}"

echo "restore: done. Application containers are still stopped."
echo "restore: verify the data, then: compose up -d api worker web"
