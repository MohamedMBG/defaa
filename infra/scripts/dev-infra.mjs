#!/usr/bin/env node
/**
 * Brings the local Docker stack up before `pnpm dev` starts the apps.
 *
 * Without this the API boots faster than Postgres exists and dies with
 * `PrismaClientInitializationError: Can't reach database server`, which shows
 * up in the browser as an ECONNREFUSED proxy error on /api/v1/auth/login.
 *
 * On Windows the Docker daemon is often simply not started yet, so we try to
 * launch Docker Desktop once before giving up with an actionable message.
 *
 * It also brings the database itself to a usable state: committed migrations
 * are applied, and a database with no cabinet is seeded. Without that a fresh
 * clone starts with an empty schema, OIDC login succeeds at Keycloak, finds no
 * membership to scope a session to, and the callback bounces the browser back
 * to the login screen with `?auth_error=NO_ACTIVE_MEMBERSHIP` — which reads as
 * "logging in does nothing".
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const composeFile = path.join(repoRoot, "infra", "docker", "docker-compose.yml");
const envFile = path.join(repoRoot, ".env");

/** Services `pnpm dev` cannot start without. Mailpit and ClamAV may lag behind. */
const REQUIRED_SERVICES = ["postgres", "redis", "keycloak"];
const DAEMON_TIMEOUT_MS = 180_000;
const HEALTH_TIMEOUT_MS = 240_000;
const POLL_INTERVAL_MS = 2_000;

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: "utf8", shell: false, ...options });
}

function log(message) {
  console.log(`[dev-infra] ${message}`);
}

function fail(message) {
  console.error(`[dev-infra] ${message}`);
  process.exit(1);
}

function daemonReachable() {
  return run("docker", ["info", "--format", "{{.ServerVersion}}"]).status === 0;
}

function tryStartDockerDesktop() {
  if (process.platform !== "win32") return false;
  const candidates = [
    path.join(process.env.LOCALAPPDATA ?? "", "Programs", "DockerDesktop", "Docker Desktop.exe"),
    path.join(process.env.ProgramFiles ?? "", "Docker", "Docker", "Docker Desktop.exe"),
  ];
  const executable = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!executable) return false;
  log("Docker daemon is not running. Starting Docker Desktop...");
  spawn(executable, [], { detached: true, stdio: "ignore" }).unref();
  return true;
}

async function waitForDaemon() {
  if (daemonReachable()) return;
  if (!tryStartDockerDesktop()) {
    fail("Docker daemon is not reachable. Start Docker, then run `pnpm dev` again.");
  }
  const deadline = Date.now() + DAEMON_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    if (daemonReachable()) {
      log("Docker daemon is ready.");
      return;
    }
  }
  fail("Docker Desktop did not become ready in time. Start it manually, then rerun `pnpm dev`.");
}

function composeUp() {
  log("Starting local infrastructure...");
  const result = run("docker", ["compose", "--env-file", envFile, "-f", composeFile, "up", "-d"], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    fail("`docker compose up -d` failed. See the output above.");
  }
}

/** @returns {'healthy' | 'unhealthy' | 'pending'} */
function serviceState(service) {
  const ids = run("docker", [
    "compose",
    "--env-file",
    envFile,
    "-f",
    composeFile,
    "ps",
    "-q",
    service,
  ]);
  const containerId = ids.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
  if (!containerId) return "pending";

  const inspect = run("docker", [
    "inspect",
    "--format",
    "{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}",
    containerId,
  ]);
  if (inspect.status !== 0) return "pending";

  const [status, health] = inspect.stdout.trim().split("|");
  if (status !== "running") return status === "exited" ? "unhealthy" : "pending";
  if (health === "none" || health === "healthy") return "healthy";
  return health === "unhealthy" ? "unhealthy" : "pending";
}

async function waitForServices() {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  const pending = new Set(REQUIRED_SERVICES);
  while (pending.size > 0) {
    for (const service of [...pending]) {
      const state = serviceState(service);
      if (state === "healthy") {
        pending.delete(service);
        log(`${service} is ready.`);
      } else if (state === "unhealthy") {
        fail(`${service} is unhealthy. Inspect it with \`pnpm infra:logs ${service}\`.`);
      }
    }
    if (pending.size === 0) break;
    if (Date.now() >= deadline) {
      fail(`Timed out waiting for: ${[...pending].join(", ")}.`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

/**
 * `--import-realm` only provisions a realm that does not exist yet, so realms
 * created before the MOWAKIL login theme was added still point at the stock
 * Keycloak theme. Re-apply the branding settings on every start; the call is
 * idempotent and cheap.
 */
function applyRealmBranding() {
  const kcadm = "/opt/keycloak/bin/kcadm.sh";
  const script = [
    `${kcadm} config credentials --server http://localhost:8080 --realm master`,
    '--user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"',
    `&& ${kcadm} update realms/dossier-calm -s loginTheme=mowakil -s displayName=موكل`,
  ].join(" ");

  const result = run(
    "docker",
    [
      "compose",
      "--env-file",
      envFile,
      "-f",
      composeFile,
      "exec",
      "-T",
      "keycloak",
      "sh",
      "-c",
      script,
    ],
    { stdio: "pipe" },
  );

  if (result.status !== 0) {
    // Branding is cosmetic — a failure here must not block the dev servers.
    console.warn("[dev-infra] Could not apply the Keycloak login theme automatically.");
    console.warn((result.stderr || result.stdout || "").trim().split(/\r?\n/).slice(-3).join("\n"));
    return;
  }
  log("Keycloak login theme is set to mowakil.");
}

/**
 * `pnpm` is a `.cmd` shim on Windows, which Node 24 refuses to spawn without a
 * shell (EINVAL). The whole invocation is therefore passed as one shell command
 * string with an empty argument list: nothing is concatenated on our behalf
 * (DEP0190), and every command below is a fixed literal with no interpolation.
 */
function pnpmRun(command) {
  return run(`pnpm ${command}`, [], { cwd: repoRoot, stdio: "inherit", shell: true });
}

/**
 * Applies the committed migrations. `migrate deploy` never prompts and never
 * drops data, so it is safe to run on every start; a database already at the
 * latest migration is left untouched.
 */
function applyMigrations() {
  log("Applying database migrations...");
  const result = pnpmRun("--filter @dossier-calm/database prisma:deploy");
  if (result.status !== 0) {
    fail("`prisma migrate deploy` failed. See the output above.");
  }
}

/**
 * @returns {number | null} rows in `cabinets`, or null when the question could
 * not be answered (table absent, psql unavailable).
 */
function cabinetCount() {
  const result = run("docker", [
    "compose",
    "--env-file",
    envFile,
    "-f",
    composeFile,
    "exec",
    "-T",
    "postgres",
    "sh",
    "-c",
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select count(*) from cabinets"',
  ]);
  if (result.status !== 0) return null;

  const count = Number.parseInt(result.stdout.trim(), 10);
  return Number.isNaN(count) ? null : count;
}

/**
 * Seeds only when no cabinet exists. Re-seeding on every start would also
 * delete the fixed-id sample work of a developer who seeded with
 * DEV_SEED_SAMPLE_WORK once, so an already-bootstrapped database is left alone.
 */
function seedWhenEmpty() {
  const count = cabinetCount();
  if (count === null) {
    console.warn("[dev-infra] Could not check whether the database is seeded; skipping the seed.");
    return;
  }
  if (count > 0) {
    log("Database already has a cabinet; skipping the seed.");
    return;
  }

  log("Empty database — seeding the development cabinet...");
  const result = pnpmRun("--filter @dossier-calm/api seed:dev");
  if (result.status !== 0) {
    fail("`pnpm db:seed` failed. See the output above.");
  }
}

await waitForDaemon();
composeUp();
await waitForServices();
applyRealmBranding();
applyMigrations();
seedWhenEmpty();
log("Local infrastructure is ready.");
