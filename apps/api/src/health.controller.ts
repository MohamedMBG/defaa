import { validateRuntimeEnv } from "@dossier-calm/config";
import { Controller, Get, Res } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { checkTcpDependency } from "./dependency-checks.js";

/**
 * Liveness and readiness. Exempt from the request ceiling: an orchestrator
 * polls these on a fixed schedule, and a throttled probe would read as an
 * unhealthy service and restart a healthy one.
 */
@SkipThrottle()
@Controller()
export class HealthController {
  @Get("health/live")
  live() {
    const env = validateRuntimeEnv();

    return {
      status: "ok",
      service: "api",
      version: env.APP_VERSION,
    };
  }

  @Get("health/ready")
  async ready(@Res({ passthrough: true }) response: { status: (statusCode: number) => void }) {
    const env = validateRuntimeEnv();
    const checks = await Promise.all([
      checkTcpDependency("database", env.DATABASE_URL),
      checkTcpDependency("redis", env.REDIS_URL),
    ]);
    const ready = checks.every((check) => check.status === "ok");

    if (!ready) {
      response.status(503);
    }

    return {
      status: ready ? "ok" : "degraded",
      service: "api",
      version: env.APP_VERSION,
      checks,
    };
  }

  @Get("version")
  version() {
    const env = validateRuntimeEnv();

    return {
      service: "api",
      version: env.APP_VERSION,
    };
  }
}
