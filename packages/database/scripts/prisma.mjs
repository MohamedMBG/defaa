import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  DATABASE_URL:
    process.env.DATABASE_URL ??
    "postgresql://dossier_calm:replace-me-local-only@localhost:5432/dossier_calm",
};

const result = spawnSync("pnpm", ["exec", "prisma", ...process.argv.slice(2)], {
  env,
  shell: true,
  stdio: "inherit",
});

process.exit(result.status ?? 1);
