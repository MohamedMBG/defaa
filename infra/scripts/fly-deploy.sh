#!/bin/sh
# Deploys the Defaa stack to Fly.io in the order the topology requires: the
# private api and web apps first, then the public edge that proxies to them,
# so the edge never comes up pointing at an app that does not exist yet. Safe
# to re-run — every step checks current state before changing anything.
#
#   infra/scripts/fly-deploy.sh
#
# Run from the repository root. Each `flyctl deploy` below needs the whole
# pnpm workspace as its Docker build context, which only the repository root
# provides.
#
# This script never contains a secret value. DATABASE_URL, SESSION_SECRET,
# GROQ_API_KEY (api) and REDIS_URL (worker, if deployed) are set once with
# `flyctl secrets set ... -a <app>` and are not this script's concern beyond
# checking that the api app has been given the two it cannot start without.
# See docs/runbooks/fly-deploy.md.
set -eu

FLYCTL="${FLYCTL:-flyctl}"
ORG="${FLY_ORG:-personal}"

app_exists() {
  # `flyctl apps list` prints one row per app with the name in the first
  # column; skipping the header row and matching the whole field avoids
  # "defaa-api" also matching a hypothetical "defaa-api-2".
  "$FLYCTL" apps list 2>/dev/null | awk 'NR>1 {print $1}' | grep -qx "$1"
}

ensure_app() {
  name="$1"
  if app_exists "$name"; then
    echo "fly-deploy: app $name already exists"
  else
    echo "fly-deploy: creating app $name"
    "$FLYCTL" apps create "$name" --org "$ORG"
  fi
}

ensure_private_ipv6() {
  app="$1"
  # A private app is reachable over flycast only once it has a private IPv6
  # address; `flyctl ips list` already returns nothing for an app that has
  # never had one allocated, so an empty grep is the "not yet allocated" case.
  if "$FLYCTL" ips list -a "$app" 2>/dev/null | grep -q "private_v6"; then
    echo "fly-deploy: $app already has a private IPv6 address"
  else
    echo "fly-deploy: allocating a private IPv6 address for $app"
    "$FLYCTL" ips allocate-v6 --private -a "$app"
  fi
}

require_secret() {
  app="$1"
  secret="$2"
  # `flyctl secrets list` names the secret in the first column, sometimes
  # prefixed with a bare `*` or `!` deployment-status marker; strip that
  # before comparing so a staged-but-undeployed secret still counts as set.
  if ! "$FLYCTL" secrets list -a "$app" 2>/dev/null \
      | awk -v want="$secret" 'NR>1 { name=$1; sub(/^[*!]/, "", name); if (name == want) found=1 } END { exit !found }'; then
    echo "fly-deploy: $secret is not set on $app" >&2
    echo "fly-deploy: set it before deploying, for example:" >&2
    echo "  flyctl secrets set $secret=... -a $app" >&2
    exit 1
  fi
}

echo "fly-deploy: ensuring apps exist"
ensure_app defaa-api
ensure_app defaa-web
ensure_app defaa-edge
ensure_app defaa-clamav

echo "fly-deploy: ensuring private networking is allocated"
ensure_private_ipv6 defaa-api
ensure_private_ipv6 defaa-web
ensure_private_ipv6 defaa-clamav

# The API entrypoint runs `prisma migrate deploy` before it starts listening,
# so a missing DATABASE_URL fails the very first deploy at container start
# rather than at request time. Checking here turns that into a clear message
# before any image is even built.
echo "fly-deploy: checking required secrets on defaa-api"
require_secret defaa-api DATABASE_URL
require_secret defaa-api SESSION_SECRET

# Deployed before the API because the API refuses to start in production
# without a scanner address that resolves; see fly/clamav/fly.toml.
echo "fly-deploy: deploying defaa-clamav"
"$FLYCTL" deploy --config fly/clamav/fly.toml --remote-only .

echo "fly-deploy: deploying defaa-api"
"$FLYCTL" deploy --config fly/api/fly.toml --remote-only .

echo "fly-deploy: deploying defaa-web"
"$FLYCTL" deploy --config fly/web/fly.toml --remote-only .

# The edge is deployed last because it is the only public app: it is the
# first thing a person will try, and it should come up already pointing at
# api and web machines that exist.
echo "fly-deploy: deploying defaa-edge"
"$FLYCTL" deploy --config fly/edge/fly.toml --remote-only .

echo "fly-deploy: done"
echo "fly-deploy: public URL is https://defaa-edge.fly.dev"
