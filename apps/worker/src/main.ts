import http from "node:http";
import {
  buildDeadlineReminderConfig,
  buildSmtpConfig,
  validateRuntimeEnv,
} from "@dossier-calm/config";
import { createLogger } from "@dossier-calm/observability";
import { PrismaClient } from "@prisma/client";

import { DeadlineReminderService, PrismaDeadlineReminderStore } from "./deadline-reminders.js";
import { SmtpDeadlineReminderMailer, smtpReady } from "./smtp-mailer.js";

const env = validateRuntimeEnv();
const logger = createLogger("worker", env.LOG_LEVEL);
const deadlineReminderConfig = buildDeadlineReminderConfig(env);
const smtpConfig = buildSmtpConfig(env);
const prisma = deadlineReminderConfig.enabled ? new PrismaClient() : null;

let reminderTimer: NodeJS.Timeout | null = null;
let reminderRunning = false;

const server = http.createServer((request, response) => {
  if (request.url === "/health/live") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", service: "worker", version: env.APP_VERSION }));
    return;
  }

  if (request.url === "/health/ready") {
    const checks = [
      { name: "redis", status: env.REDIS_URL ? "configured" : "missing_configuration" },
      {
        name: "deadline_reminders",
        status: deadlineReminderConfig.enabled ? "enabled" : "disabled",
      },
      ...(deadlineReminderConfig.enabled
        ? [
            { name: "database", status: env.DATABASE_URL ? "configured" : "missing_configuration" },
            { name: "smtp", status: smtpReady(env) ? "configured" : "missing_configuration" },
          ]
        : []),
    ];
    const ready = Boolean(env.REDIS_URL) && smtpReady(env);
    response.writeHead(ready ? 200 : 503, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        status: ready ? "ok" : "degraded",
        service: "worker",
        version: env.APP_VERSION,
        checks,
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

async function runDeadlineReminders(reminders: DeadlineReminderService): Promise<void> {
  if (reminderRunning) {
    logger.warn("deadline_reminders.run_skipped", { reason: "already_running" });
    return;
  }

  reminderRunning = true;
  try {
    const result = await reminders.runOnce();
    logger.info("deadline_reminders.run_finished", { ...result });
  } catch (error) {
    logger.error("deadline_reminders.run_failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  } finally {
    reminderRunning = false;
  }
}

async function startDeadlineReminderLoop(): Promise<void> {
  if (!deadlineReminderConfig.enabled || !prisma || !smtpConfig.enabled) {
    logger.info("deadline_reminders.disabled");
    return;
  }

  await prisma.$connect();
  const reminders = new DeadlineReminderService(
    new PrismaDeadlineReminderStore(prisma),
    new SmtpDeadlineReminderMailer(smtpConfig),
    {
      windowHours: deadlineReminderConfig.windowHours,
      batchSize: deadlineReminderConfig.batchSize,
      maxAttempts: deadlineReminderConfig.maxAttempts,
      appBaseUrl: env.APP_BASE_URL,
    },
  );

  await runDeadlineReminders(reminders);
  reminderTimer = setInterval(
    () => void runDeadlineReminders(reminders),
    deadlineReminderConfig.intervalSeconds * 1000,
  );
  logger.info("deadline_reminders.started", {
    intervalSeconds: deadlineReminderConfig.intervalSeconds,
    windowHours: deadlineReminderConfig.windowHours,
    batchSize: deadlineReminderConfig.batchSize,
  });
}

void startDeadlineReminderLoop();

async function shutdown(): Promise<void> {
  if (reminderTimer) {
    clearInterval(reminderTimer);
    reminderTimer = null;
  }

  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prisma) await prisma.$disconnect();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown().finally(() => process.exit(0));
  });
}
