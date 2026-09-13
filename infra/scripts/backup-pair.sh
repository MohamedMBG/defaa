#!/usr/bin/env bash
# Quiesced database/document recovery point; no automatic restart on failure.
set -euo pipefail
umask 077
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"
# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a
: "${BACKUP_DIR:?set BACKUP_DIR to an absolute host directory}"
[[ "$BACKUP_DIR" == /* ]] || exit 2
mkdir -p "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/.backup.lock"
flock -n 9 || { echo 'backup: another backup is running' >&2; exit 1; }
export BACKUP_STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
export ENV_FILE COMPOSE_FILE
compose() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }
trap 'echo "backup: FAILED; inspect before restarting applications" >&2' ERR
compose stop caddy api worker web
bash infra/scripts/backup-postgres.sh
bash infra/scripts/backup-documents.sh
compose run --rm --no-deps backup-tools seal "$BACKUP_STAMP"
compose start api worker web caddy
echo "backup: pair ${BACKUP_STAMP} complete; encrypted off-host copy still required"
