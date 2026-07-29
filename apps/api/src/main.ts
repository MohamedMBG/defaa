import "reflect-metadata";

import { validateRuntimeEnv } from "@dossier-calm/config";
import { createLogger } from "@dossier-calm/observability";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

const env = validateRuntimeEnv();
const logger = createLogger("api", env.LOG_LEVEL);
const app = await NestFactory.create(AppModule, { bufferLogs: true });

app.setGlobalPrefix("api/v1");
await app.listen(env.API_PORT);

logger.info("api.started", {
  port: env.API_PORT,
  version: env.APP_VERSION,
});
