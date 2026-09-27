FROM caddy:2-alpine

# The official image marks the Caddy binary with cap_net_bind_service so it can
# bind ports below 1024. Render terminates TLS before this container and sends
# traffic to PORT=10000, but its restricted runtime rejects that file capability
# while executing the binary. Remove the unnecessary capability at build time.
RUN setcap -r /usr/bin/caddy

COPY infra/docker/render.Caddyfile /etc/caddy/Caddyfile

EXPOSE 10000
