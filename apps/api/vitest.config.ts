import { defineConfig } from "vitest/config";

/**
 * The integration suites talk to a real, migrated PostgreSQL: RLS cannot be
 * exercised any other way. Each of them builds its own PrismaService, and
 * Prisma sizes a client's pool from the host's CPU count, so running every file
 * at full parallelism opened far more connections than the server accepts and
 * failed with "Unable to start a transaction in the given time" — a defect of
 * the test run, never of the code under test.
 *
 * Two limits fix it together: fewer workers, and a small pool per client with
 * enough patience to wait for a free connection. The DB-gated files skip
 * themselves entirely when DATABASE_URL is unset (an offline unit run), which
 * is why the URL is only rewritten when there is one.
 */
const databaseUrl = process.env.DATABASE_URL;

function boundedPool(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set("connection_limit", "5");
  parsed.searchParams.set("pool_timeout", "30");
  return parsed.toString();
}

export default defineConfig({
  test: {
    maxWorkers: 4,
    ...(databaseUrl ? { env: { DATABASE_URL: boundedPool(databaseUrl) } } : {}),
  },
});
