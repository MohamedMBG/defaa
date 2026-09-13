#!/usr/bin/env bash
# Verified compressed snapshot of current S3 object bytes and metadata.
set -euo pipefail
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"
# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a
stamp="${BACKUP_STAMP:-$(date -u +%Y%m%dT%H%M%SZ)}"
[[ "$stamp" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || exit 2
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" run --rm --no-deps \
  backup-tools backup "documents-${stamp}.zip" "${RETENTION_DAYS:-14}"
