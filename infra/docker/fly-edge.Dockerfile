FROM caddy:2-alpine

# render-edge.Dockerfile strips Caddy's low-port bind capability because
# Render's restricted runtime rejects that file capability at process start.
# Fly Machines run this container as root inside its own per-app VM rather
# than a shared restricted runtime, so the capability check that fails on
# Render never triggers here, and there is nothing to strip.

COPY infra/docker/fly.Caddyfile /etc/caddy/Caddyfile

EXPOSE 8080
