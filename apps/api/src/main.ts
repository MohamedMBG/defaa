import "reflect-metadata";

import { validateRuntimeEnv } from "@dossier-calm/config";
import { createLogger } from "@dossier-calm/observability";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";

import { AppModule } from "./app.module.js";

const env = validateRuntimeEnv();
const logger = createLogger("api", env.LOG_LEVEL);
const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });

/**
 * The API answers JSON and file downloads, never HTML, so the framing and
 * content-type headers matter more here than a page policy: a browser must not
 * sniff a stored document into something executable, and no response may be
 * embedded in a frame. CSP is disabled because it governs a document this
 * server does not serve — the web app sets its own.
 */
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "same-origin" },
    referrerPolicy: { policy: "no-referrer" },
  }),
);

/**
 * No CORS. The web app calls `/api/v1` on its own origin and the session cookie
 * is SameSite; allowing another origin would be the only way a cross-site page
 * could reach an authenticated endpoint, so it stays off.
 *
 * Behind a TLS terminator the proxy is what knows the client's address and the
 * original scheme. Express has to be told to trust it, or every request would
 * look like it came from the proxy — which would make the login rate limit
 * count the whole internet as one client.
 */
if (env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.setGlobalPrefix("api/v1");
app.enableShutdownHooks();
await app.listen(env.API_PORT);

logger.info("api.started", {
  port: env.API_PORT,
  version: env.APP_VERSION,
});
