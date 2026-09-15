import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgresql://defaa:replace-me-local-only@localhost:5432/defaa",
};

const result = spawnSync("pnpm", ["exec", "prisma", ...process.argv.slice(2)], {
  env,
  shell: true,
  stdio: "inherit",
});

process.exit(result.status ?? 1);
