import http from "node:http";
import { validateRuntimeEnv } from "@dossier-calm/config";
import { createLogger } from "@dossier-calm/observability";

const env = validateRuntimeEnv();
const logger = createLogger("worker", env.LOG_LEVEL);

const server = http.createServer((request, response) => {
  if (request.url === "/health/live") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", service: "worker", version: env.APP_VERSION }));
    return;
  }

  if (request.url === "/health/ready") {
    const ready = Boolean(env.REDIS_URL);
    response.writeHead(ready ? 200 : 503, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        status: ready ? "ok" : "degraded",
        service: "worker",
        version: env.APP_VERSION,
        checks: [{ name: "redis", status: ready ? "configured" : "missing_configuration" }],
      }),
    );
    return;
  }

  response.writeHead(404, { "content-type": "application/json" });
  response.end(JSON.stringify({ status: "not_found" }));
});

server.listen(env.WORKER_HEALTH_PORT, () => {
  logger.info("worker.health_server.started", {
    port: env.WORKER_HEALTH_PORT,
    version: env.APP_VERSION,
  });
});
