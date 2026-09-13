#!/usr/bin/env bash
# Restore into an EMPTY private bucket. Failure leaves the application stopped.
set -euo pipefail
[[ $# == 1 && "$1" =~ ^documents-[0-9]{8}T[0-9]{6}Z\.zip$ ]] || {
  echo "usage: $0 documents-<UTC-stamp>.zip" >&2; exit 2;
}
name="$1"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"
# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a
compose() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }
read -r -p "Restore ${name} into empty bucket ${S3_BUCKET}? [type RESTORE] " confirm
[[ "$confirm" == RESTORE ]] || { echo aborted; exit 1; }
compose stop caddy api worker web
compose run --rm --no-deps backup-tools restore "$name"
echo "restore: verified object bytes. Applications remain stopped; inspect the paired database."
