import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { buildLegalKnowledgeConfig, validateRuntimeEnv } from "@dossier-calm/config";
import { createLogger } from "@dossier-calm/observability";

import { PrismaService } from "../prisma.service.js";
import { createEmbeddingProvider } from "./embedding.provider.js";
import { LegalCatalogService } from "./legal-catalog.service.js";
import { LegalIngestionService, type IngestionSummary } from "./legal-ingestion.service.js";

/**
 * Operator entry point for the Moroccan legal corpus.
 *
 *   pnpm legal:ingest              import or update everything under legal-data/
 *   pnpm legal:ingest -- --law DOC restrict to one code
 *   pnpm legal:reindex             re-embed the whole corpus after a model change
 *   pnpm legal:verify              parse and validate without writing
 *
 * Deliberately a command rather than an admin endpoint. Ingestion writes the
 * shared corpus every cabinet is answered from, so it is not something a
 * signed-in user of any firm should be able to trigger — and the row-level
 * security policy on `legal_chunks` refuses global writes from the application
 * role for the same reason. This runs as the migration role, out of band, with
 * the source files in front of the person running it.
 *
 * Idempotent: running it twice updates what changed and skips the rest.
 */

interface CliOptions {
  command: "ingest" | "reindex" | "verify";
  dataDir: string;
  lawCodes: string[];
}

const logger = createLogger("legal-cli");

/**
 * `legal-data/` at the repository root, resolved from this file rather than
 * from the working directory: pnpm runs a workspace script with the package as
 * its cwd, so a cwd-relative default would look for the corpus inside
 * `apps/api/`. `--dir` still overrides, and so does LEGAL_DATA_DIR.
 */
const DEFAULT_DATA_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "legal-data",
);

function parseArgs(argv: readonly string[]): CliOptions | { error: string } {
  const [command, ...rest] = argv;
  if (command !== "ingest" && command !== "reindex" && command !== "verify") {
    return { error: `Unknown command "${command ?? ""}". Use ingest, reindex, or verify.` };
  }

  let dataDir = process.env.LEGAL_DATA_DIR ?? DEFAULT_DATA_DIR;
  const lawCodes: string[] = [];

  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (flag === "--dir" && value) {
      dataDir = value;
      index += 1;
    } else if (flag === "--law" && value) {
      lawCodes.push(value.toUpperCase());
      index += 1;
    } else {
      return { error: `Unrecognised argument "${flag}"` };
    }
  }

  return { command, dataDir, lawCodes };
}

export async function runLegalCli(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if ("error" in parsed) {
    logger.error("legal.cli.usage", { message: parsed.error });
    return 2;
  }

  const env = validateRuntimeEnv();
  if (parsed.command !== "verify" && !env.DATABASE_URL) {
    logger.error("legal.cli.usage", { message: "DATABASE_URL is required" });
    return 2;
  }

  const config = buildLegalKnowledgeConfig(env);
  const embeddings = createEmbeddingProvider(config.embedding);

  // A reindex whose whole purpose is regenerating vectors cannot do its job
  // without a provider, and finishing silently would leave the operator
  // believing the corpus was re-embedded.
  if (parsed.command === "reindex" && !embeddings.enabled) {
    logger.error("legal.cli.usage", {
      message:
        "reindex needs an embedding provider; set EMBEDDING_PROVIDER and EMBEDDING_API_KEY first",
    });
    return 2;
  }

  const prisma = new PrismaService();
  const catalog = new LegalCatalogService(prisma);
  const ingestion = new LegalIngestionService(prisma, catalog, embeddings, config);

  try {
    if (parsed.command !== "verify") await prisma.$connect();
    const summary = await ingestion.ingest({
      dataDir: resolve(process.cwd(), parsed.dataDir),
      lawCodes: parsed.lawCodes,
      forceReembed: parsed.command === "reindex",
      dryRun: parsed.command === "verify",
    });

    report(parsed.command, summary, embeddings.enabled ? embeddings.model : undefined);
    return summary.errors.length > 0 ? 1 : 0;
  } finally {
    if (parsed.command !== "verify") await prisma.$disconnect();
  }
}

function report(command: string, summary: IngestionSummary, embeddingModel?: string): void {
  const lines = [
    "",
    `قاعدة المعرفة القانونية — ${command}`,
    `  source                ${summary.source}`,
    `  catalog codes         ${summary.catalogCodesUpserted}`,
    `  documents processed   ${summary.documentsProcessed}`,
    `  articles created      ${summary.articlesCreated}`,
    `  articles updated      ${summary.articlesUpdated}`,
    `  duplicates skipped    ${summary.duplicatesSkipped}`,
    `  embeddings generated  ${summary.embeddingsGenerated}${embeddingModel ? ` (${embeddingModel})` : " (no embedding provider)"}`,
    `  errors                ${summary.errors.length}`,
  ];

  for (const error of summary.errors) lines.push(`    - ${error}`);
  lines.push("");

  // Written to stdout rather than through the structured logger: this is an
  // operator report read at a terminal, not an application event.
  process.stdout.write(`${lines.join("\n")}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const code = await runLegalCli(process.argv.slice(2));
  process.exitCode = code;
}
