#!/usr/bin/env bash
# Linux host timer. Sends fixed operational codes, never legal records or logs.
set -euo pipefail
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"
# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a
: "${ALERT_WEBHOOK_URL:?configure an HTTPS endpoint accepting JSON text}"
: "${BACKUP_DIR:?absolute backup directory required}"
[[ "$ALERT_WEBHOOK_URL" == https://* ]] || exit 2
compose() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }
alert() {
  logger -t dossier-monitor -- "$1"
  curl --silent --show-error --fail --max-time 20 --retry 2 \
    -H 'Content-Type: application/json' --data "{\"text\":\"dossier-calm: $1\"}" \
    "$ALERT_WEBHOOK_URL" >/dev/null
}
trap 'alert monitor-check-failed' ERR
for service in postgres redis minio clamav api worker web caddy; do
  id="$(compose ps -a -q "$service")"
  if [[ -z "$id" ]]; then alert "process-missing-$service"; continue; fi
  state="$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}}' "$id")"
  case "$state" in
    'running healthy 0'|'running none 0') ;;
    *) alert "process-failure-$service" ;;
  esac
done
curl --silent --fail --max-time 20 "${APP_BASE_URL:?}/api/v1/health/ready" >/dev/null || alert readiness-failed
# Overlap polls intentionally; deduplicate repeated codes at the alert receiver.
logs="$(compose logs --since 10m --no-log-prefix worker)"
if printf '%s\n' "$logs" | grep -Eq 'deadline_reminders.run_failed|"failed"[[:space:]]*:[[:space:]]*[1-9]|deadline_reminders.disabled'; then
  alert deadline-reminders-failed
fi
if ! printf '%s\n' "$logs" | grep -q deadline_reminders.run_finished; then
  alert deadline-reminders-stalled
fi
if systemctl is-failed --quiet dossier-backup.service; then alert backup-failed; fi
recent="$(find "$BACKUP_DIR" -maxdepth 1 -name 'pair-*.sha256' -mmin -1500 -print -quit)"
[[ -n "$recent" ]] || alert backup-missing-or-stale
for path in "$BACKUP_DIR" /var/lib/docker /var/log; do
  used="$(df -P "$path" | awk 'END {gsub(/%/, "", $5); print $5}')"
  [[ "$used" =~ ^[0-9]+$ ]] || exit 1
  if (( used >= 85 )); then alert disk-space-low; fi
  inodes="$(df -Pi "$path" | awk 'END {gsub(/%/, "", $5); print $5}')"
  [[ "$inodes" =~ ^[0-9]+$ ]] || exit 1
  if (( inodes >= 85 )); then alert disk-inodes-low; fi
done
# Operator-maintained earliest expiry across all cabinets. No licence tokens.
if [[ "${LICENSE_MONITOR_EXPIRY_UTC:-}" != permanent ]]; then
  expiry="$(date -u -d "${LICENSE_MONITOR_EXPIRY_UTC:?set earliest UTC expiry or permanent}" +%s)"
  now="$(date -u +%s)"
  if (( expiry - now <= 30 * 86400 )); then alert licence-expiring; fi
fi
echo 'monitor: checks completed'
