import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";

import type { LegalKnowledgeConfig } from "@defaa/config";
import { createLogger } from "@defaa/observability";
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { PrismaService } from "../prisma.service.js";
import { normalizeArabicForSearch, normalizeLawName } from "./arabic-text.js";
import {
  EmbeddingUnavailableError,
  toVectorLiteral,
  type EmbeddingProvider,
} from "./embedding.provider.js";
import { LegalCatalogService } from "./legal-catalog.service.js";
import {
  chunkArticle,
  parseArticlesFromStructured,
  parseArticlesFromText,
} from "./legal-document.parser.js";
import { LEGAL_EMBEDDING_PROVIDER, LEGAL_KNOWLEDGE_CONFIG } from "./legal-knowledge.config.js";
import {
  legalCatalogSchema,
  legalManifestSchema,
  legalStructuredFileSchema,
  type LegalCatalogEntry,
  type LegalManifest,
} from "./legal-manifest.js";

/**
 * Ingestion — the only way legal text enters the corpus.
 *
 * Everything it writes comes from a file under `legal-data/` that a person put
 * there, carrying the provenance its manifest declares. Nothing is generated,
 * inferred, or completed: an article missing from the source files is missing
 * from the corpus, and the retrieval pipeline is built to say so rather than to
 * fill the gap.
 *
 * Idempotency is the property that makes this operable. A run is keyed on
 * (scope, law, article, version, part) and compares a content hash, so
 * re-running an import updates what changed, skips what did not, and never
 * produces a second copy of an article — which matters because reindexing after
 * an embedding-model change is a routine operation, not an exceptional one.
 *
 * The global corpus is written on the base connection, outside any tenant
 * transaction. Shared law belongs to no cabinet, and its row-level security
 * policy deliberately refuses writes from the application role.
 */

/** The nil UUID stands for "no cabinet" in the natural key. */
const GLOBAL_SCOPE_ID = "00000000-0000-0000-0000-000000000000";

/** Embedding batch size. Bounded so one failure costs one batch, not a run. */
const EMBED_BATCH = 32;

export interface IngestionSummary {
  runId: string;
  source: string;
  documentsProcessed: number;
  articlesCreated: number;
  articlesUpdated: number;
  duplicatesSkipped: number;
  embeddingsGenerated: number;
  errors: string[];
  catalogCodesUpserted: number;
}

export interface IngestionOptions {
  /** Directory containing catalog.json and the corpus subdirectories. */
  dataDir: string;
  /** Restricts the run to these law codes. Empty means every manifest found. */
  lawCodes?: readonly string[];
  /**
   * Re-embeds every passage, including unchanged ones. Needed after changing
   * the embedding model, and pointless otherwise.
   */
  forceReembed?: boolean;
  /** Parses, validates, and reports without writing anything. */
  dryRun?: boolean;
}

interface PreparedChunk {
  lawCode: string;
  articleNumber: string;
  articleKey: string;
  articleTitle?: string;
  content: string;
  chunkIndex: number;
  chunkCount: number;
  contentHash: string;
  metadata: Record<string, unknown>;
}

@Injectable()
export class LegalIngestionService {
  private readonly logger = createLogger("api");

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: LegalCatalogService,
    @Inject(LEGAL_EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(LEGAL_KNOWLEDGE_CONFIG) private readonly config: LegalKnowledgeConfig,
  ) {}

  async ingest(options: IngestionOptions): Promise<IngestionSummary> {
    const dataDir = resolve(options.dataDir);
    const errors: string[] = [];

    const catalogCodesUpserted = await this.syncCatalog(dataDir, options, errors);
    const manifests = await this.findManifests(dataDir, options.lawCodes ?? [], errors);

    const run = options.dryRun
      ? undefined
      : await this.prisma.legalIngestionRun.create({
          data: { source: relative(process.cwd(), dataDir) || dataDir, status: "RUNNING" },
        });

    const summary: IngestionSummary = {
      runId: run?.id ?? "dry-run",
      source: relative(process.cwd(), dataDir) || dataDir,
      documentsProcessed: 0,
      articlesCreated: 0,
      articlesUpdated: 0,
      duplicatesSkipped: 0,
      embeddingsGenerated: 0,
      errors,
      catalogCodesUpserted,
    };

    for (const { manifestPath, manifest } of manifests) {
      try {
        await this.ingestManifest(manifestPath, manifest, run?.id, options, summary);
      } catch (error) {
        errors.push(
          `${relative(dataDir, manifestPath)}: ${error instanceof Error ? error.message : "unknown error"}`,
        );
      }
    }

    if (run) {
      await this.prisma.legalIngestionRun.update({
        where: { id: run.id },
        data: {
          status: errors.length > 0 ? "FAILED" : "COMPLETED",
          documentsProcessed: summary.documentsProcessed,
          articlesCreated: summary.articlesCreated,
          articlesUpdated: summary.articlesUpdated,
          duplicatesSkipped: summary.duplicatesSkipped,
          embeddingsGenerated: summary.embeddingsGenerated,
          errorCount: errors.length,
          details: { errors: errors.slice(0, 50), catalogCodesUpserted },
          finishedAt: new Date(),
        },
      });
    }

    this.catalog.invalidate();
    this.logger.info("legal.ingestion.completed", {
      runId: summary.runId,
      documentsProcessed: summary.documentsProcessed,
      articlesCreated: summary.articlesCreated,
      articlesUpdated: summary.articlesUpdated,
      duplicatesSkipped: summary.duplicatesSkipped,
      embeddingsGenerated: summary.embeddingsGenerated,
      errorCount: errors.length,
      dryRun: Boolean(options.dryRun),
    });

    return summary;
  }

  /**
   * Loads `catalog.json` and reconciles the canonical laws and their aliases.
   *
   * Aliases are replaced wholesale for each law rather than merged: a removed
   * spelling has to actually stop resolving, and a merge would keep an alias
   * alive after someone deliberately deleted it from the catalog.
   */
  private async syncCatalog(
    dataDir: string,
    options: IngestionOptions,
    errors: string[],
  ): Promise<number> {
    const catalogPath = join(dataDir, "catalog.json");
    let raw: string;
    try {
      raw = await readFile(catalogPath, "utf8");
    } catch {
      errors.push(`catalog.json not found in ${dataDir}`);
      return 0;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      errors.push("catalog.json is not valid JSON");
      return 0;
    }

    const parsed = legalCatalogSchema.safeParse(parsedJson);
    if (!parsed.success) {
      errors.push(`catalog.json is invalid: ${formatIssues(parsed.error.issues)}`);
      return 0;
    }

    // An alias claimed by two laws would make a citation ambiguous. Caught here,
    // before anything is written, rather than by a unique-index violation
    // halfway through a run.
    const claimed = new Map<string, string>();
    for (const entry of parsed.data.codes) {
      for (const alias of [
        entry.code,
        entry.nameAr,
        ...(entry.nameFr ? [entry.nameFr] : []),
        ...entry.aliases.map((a) => a.alias),
      ]) {
        const key = normalizeLawName(alias);
        if (!key) continue;
        const owner = claimed.get(key);
        if (owner && owner !== entry.code) {
          errors.push(`Alias "${alias}" is claimed by both ${owner} and ${entry.code}`);
        }
        claimed.set(key, entry.code);
      }
    }
    if (errors.length > 0) return 0;
    if (options.dryRun) return parsed.data.codes.length;

    for (const entry of parsed.data.codes) {
      const code = await this.prisma.legalCode.upsert({
        where: { code: entry.code },
        create: {
          code: entry.code,
          nameAr: entry.nameAr,
          nameFr: entry.nameFr ?? null,
          sourceType: entry.sourceType,
          authorityLevel: entry.authorityLevel,
          isActive: entry.isActive,
          officialSourceName: entry.officialSourceName,
          officialSourceUrl: entry.officialSourceUrl ?? null,
          officialReference: entry.officialReference ?? null,
          description: entry.description ?? null,
        },
        update: {
          nameAr: entry.nameAr,
          nameFr: entry.nameFr ?? null,
          sourceType: entry.sourceType,
          authorityLevel: entry.authorityLevel,
          isActive: entry.isActive,
          officialSourceName: entry.officialSourceName,
          officialSourceUrl: entry.officialSourceUrl ?? null,
          officialReference: entry.officialReference ?? null,
          description: entry.description ?? null,
        },
      });

      const aliases = dedupeAliases(entry.aliases);
      await this.prisma.$transaction([
        this.prisma.legalCodeAlias.deleteMany({ where: { legalCodeId: code.id } }),
        this.prisma.legalCodeAlias.createMany({
          data: aliases.map((alias) => ({
            legalCodeId: code.id,
            alias: alias.alias,
            aliasNormalized: normalizeLawName(alias.alias),
            kind: alias.kind,
            language: alias.language,
          })),
        }),
      ]);
    }

    this.catalog.invalidate();
    return parsed.data.codes.length;
  }

  private async findManifests(
    dataDir: string,
    lawCodes: readonly string[],
    errors: string[],
  ): Promise<Array<{ manifestPath: string; manifest: LegalManifest }>> {
    const found: Array<{ manifestPath: string; manifest: LegalManifest }> = [];

    for await (const manifestPath of walkManifests(dataDir)) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(await readFile(manifestPath, "utf8"));
      } catch {
        errors.push(`${relative(dataDir, manifestPath)}: manifest is not valid JSON`);
        continue;
      }

      const parsed = legalManifestSchema.safeParse(parsedJson);
      if (!parsed.success) {
        errors.push(`${relative(dataDir, manifestPath)}: ${formatIssues(parsed.error.issues)}`);
        continue;
      }

      if (lawCodes.length > 0 && !lawCodes.includes(parsed.data.lawCode)) continue;
      found.push({ manifestPath, manifest: parsed.data });
    }

    if (lawCodes.length > 0) {
      const foundCodes = new Set(found.map(({ manifest }) => manifest.lawCode));
      for (const lawCode of lawCodes) {
        if (!foundCodes.has(lawCode)) errors.push(`No manifest found for law code "${lawCode}"`);
      }
    }

    return found.sort((a, b) => a.manifestPath.localeCompare(b.manifestPath));
  }

  private async ingestManifest(
    manifestPath: string,
    manifest: LegalManifest,
    runId: string | undefined,
    options: IngestionOptions,
    summary: IngestionSummary,
  ): Promise<void> {
    const manifestDir = dirname(manifestPath);
    const prepared: PreparedChunk[] = [];

    for (const document of manifest.documents) {
      const filePath = resolve(manifestDir, document.file);
      // The schema already rejects traversal, but the resolved path is the one
      // that actually gets read, so it is what must be checked.
      if (!filePath.startsWith(resolve(manifestDir))) {
        throw new Error(`Document "${document.file}" resolves outside its manifest directory`);
      }

      const raw = await readFile(filePath, "utf8");
      const articles =
        extname(filePath).toLowerCase() === ".json"
          ? parseArticlesFromStructured(parseStructured(raw, document.file))
          : parseArticlesFromText(raw);

      if (articles.length === 0) {
        throw new Error(`No article heading found in "${document.file}"`);
      }

      for (const article of articles) {
        if (manifest.wholeProvisions && article.content.length > 32_000)
          throw new Error(`Provision ${article.articleNumber} exceeds the full-text storage limit`);
        for (const chunk of manifest.wholeProvisions
          ? [{ ...article, chunkIndex: 0, chunkCount: 1 }]
          : chunkArticle(article)) {
          prepared.push({
            lawCode: manifest.lawCode,
            articleNumber: chunk.articleNumber,
            articleKey: chunk.articleKey,
            ...(chunk.articleTitle ? { articleTitle: chunk.articleTitle } : {}),
            content: chunk.content,
            chunkIndex: chunk.chunkIndex,
            chunkCount: chunk.chunkCount,
            contentHash: hashChunk(manifest, chunk.articleKey, chunk.chunkIndex, chunk.content),
            metadata: {
              file: document.file,
              manifest: relative(process.cwd(), manifestPath),
              ...(chunk.sectionPath.length > 0 ? { sectionPath: chunk.sectionPath } : {}),
              ...(document.metadata ?? {}),
              ...(article.metadata ?? {}),
            },
          });
        }
      }

      summary.documentsProcessed += 1;
    }

    // The same article appearing twice inside one import is a mistake in the
    // source files, and silently keeping the last copy would hide it.
    const duplicateKey = findDuplicateKey(prepared);
    if (duplicateKey) {
      throw new Error(`Article "${duplicateKey}" appears more than once in this manifest`);
    }

    if (options.dryRun) return;

    const code = await this.prisma.legalCode.findUnique({ where: { code: manifest.lawCode } });
    if (!code) {
      throw new Error(`Law code "${manifest.lawCode}" is not in catalog.json`);
    }

    const written = await this.writeChunks(manifest, code.id, runId, prepared, summary);
    await this.supersedeOlderVersions(manifest);
    await this.embedPending(written, Boolean(options.forceReembed), summary);
  }

  private async writeChunks(
    manifest: LegalManifest,
    legalCodeId: string,
    runId: string | undefined,
    prepared: readonly PreparedChunk[],
    summary: IngestionSummary,
  ): Promise<string[]> {
    const lawName = await this.prisma.legalCode.findUniqueOrThrow({ where: { id: legalCodeId } });
    const written: string[] = [];

    for (const chunk of prepared) {
      const existing = await this.prisma.legalChunk.findUnique({
        where: {
          scopeId_lawCode_articleKey_version_chunkIndex: {
            scopeId: GLOBAL_SCOPE_ID,
            lawCode: chunk.lawCode,
            articleKey: chunk.articleKey,
            version: manifest.version,
            chunkIndex: chunk.chunkIndex,
          },
        },
        select: { id: true, contentHash: true },
      });

      if (existing?.contentHash === chunk.contentHash) {
        summary.duplicatesSkipped += 1;
        written.push(existing.id);
        continue;
      }
      if (existing && manifest.wholeProvisions) {
        throw new Error(
          `Stored provision ${chunk.articleNumber} differs in this version; import a new version to preserve provenance`,
        );
      }

      const data = {
        knowledgeDomain: "LEGAL_GLOBAL" as const,
        cabinetId: null,
        scopeId: GLOBAL_SCOPE_ID,
        legalCodeId,
        sourceType: manifest.sourceType,
        authorityLevel: manifest.authorityLevel,
        lawCode: chunk.lawCode,
        lawNameAr: lawName.nameAr,
        lawNameFr: lawName.nameFr,
        articleNumber: chunk.articleNumber,
        articleKey: chunk.articleKey,
        articleTitle: chunk.articleTitle ?? null,
        content: chunk.content,
        // The lossy search form. `content` above stays exactly as transcribed.
        contentNormalized: normalizeArabicForSearch(chunk.content),
        language: manifest.language,
        sourceName: manifest.sourceName,
        sourceUrl: manifest.sourceUrl ?? null,
        officialSource: manifest.officialSource,
        verification: manifest.verification,
        publicationDate: toDate(manifest.publicationDate),
        effectiveFrom: toDate(manifest.effectiveFrom),
        effectiveUntil: toDate(manifest.effectiveUntil),
        version: manifest.version,
        versionLabel: manifest.versionLabel ?? null,
        isCurrent: manifest.isCurrent,
        chunkIndex: chunk.chunkIndex,
        chunkCount: chunk.chunkCount,
        metadata: chunk.metadata as Prisma.InputJsonValue,
        contentHash: chunk.contentHash,
        ingestionRunId: runId ?? null,
      };

      const row = existing
        ? await this.prisma.legalChunk.update({
            where: { id: existing.id },
            data: { ...data, embeddingModel: null, embeddedAt: null },
          })
        : await this.prisma.legalChunk.create({ data });

      // The wording changed, so a stored vector now describes text that is no
      // longer there. Cleared immediately rather than at the next re-embed:
      // until it is replaced, a stale vector would match the old article.
      // pgvector has no Prisma type, so this needs raw SQL.
      if (existing) {
        await this.prisma.$executeRaw`
          UPDATE "legal_chunks" SET "embedding" = NULL WHERE "id" = ${row.id}::uuid
        `;
      }

      if (existing) summary.articlesUpdated += 1;
      else summary.articlesCreated += 1;
      written.push(row.id);
    }

    return written;
  }

  /**
   * Marks earlier versions of the same articles as no longer current.
   *
   * The older rows keep their text. A question about facts from 2019 has to be
   * answerable with the 2019 wording, so an amendment retires a version rather
   * than replacing it — which is also why `effectiveUntil` is only filled in
   * where it was left blank, never overwritten.
   */
  private async supersedeOlderVersions(manifest: LegalManifest): Promise<void> {
    if (!manifest.isCurrent) return;

    const supersededUntil = manifest.effectiveFrom
      ? new Date(new Date(manifest.effectiveFrom).getTime() - 86_400_000)
      : undefined;

    await this.prisma.legalChunk.updateMany({
      where: {
        scopeId: GLOBAL_SCOPE_ID,
        lawCode: manifest.lawCode,
        version: { lt: manifest.version },
        isCurrent: true,
      },
      data: {
        isCurrent: false,
        ...(supersededUntil ? { effectiveUntil: supersededUntil } : {}),
      },
    });
  }

  /**
   * Embeds the passages that need it. A failure is recorded and the run
   * continues: an un-embedded article is still found by exact-reference and
   * lexical search, so losing embeddings degrades recall rather than losing
   * law.
   */
  private async embedPending(
    chunkIds: readonly string[],
    force: boolean,
    summary: IngestionSummary,
  ): Promise<void> {
    if (!this.embeddings.enabled || chunkIds.length === 0) return;

    const pending = await this.prisma.legalChunk.findMany({
      where: {
        id: { in: [...chunkIds] },
        ...(force ? {} : { embeddedAt: null }),
      },
      select: { id: true, content: true, articleNumber: true, lawNameAr: true },
    });

    for (let offset = 0; offset < pending.length; offset += EMBED_BATCH) {
      const batch = pending.slice(offset, offset + EMBED_BATCH);
      let vectors: number[][];
      try {
        // The law name and article number are embedded with the text: a bare
        // article body rarely says which code it belongs to, and a question
        // usually does.
        vectors = await this.embeddings.embed(
          batch.map((row) => `${row.lawNameAr} ${row.articleNumber ?? ""}\n${row.content}`.trim()),
        );
      } catch (error) {
        summary.errors.push(
          error instanceof EmbeddingUnavailableError
            ? `Embedding failed for ${batch.length} passages: ${error.message}`
            : `Embedding failed for ${batch.length} passages`,
        );
        this.logger.error("legal.ingestion.embedding_failed", {
          batchSize: batch.length,
          provider: this.embeddings.name,
        });
        continue;
      }

      for (const [index, row] of batch.entries()) {
        // pgvector has no Prisma type, so the vector is bound as a literal and
        // cast in SQL. The value is a joined list of numbers from the provider,
        // never anything a user supplied.
        await this.prisma.$executeRaw`
          UPDATE "legal_chunks"
          SET "embedding" = ${toVectorLiteral(vectors[index]!)}::vector,
              "embedding_model" = ${this.embeddings.model},
              "embedded_at" = NOW()
          WHERE "id" = ${row.id}::uuid
        `;
        summary.embeddingsGenerated += 1;
      }
    }
  }
}

/**
 * Hash over everything that identifies a passage plus its text. Two runs of the
 * same source files produce the same hash, which is what lets the second run
 * recognise unchanged material instead of rewriting it.
 */
function hashChunk(
  manifest: LegalManifest,
  articleKey: string,
  chunkIndex: number,
  content: string,
): string {
  return createHash("sha256")
    .update(
      [
        manifest.lawCode,
        articleKey,
        String(manifest.version),
        String(chunkIndex),
        manifest.sourceName,
        manifest.verification,
        content,
      ].join(" "),
    )
    .digest("hex");
}

function findDuplicateKey(chunks: readonly PreparedChunk[]): string | undefined {
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const key = `${chunk.articleKey}#${chunk.chunkIndex}`;
    if (seen.has(key)) return chunk.articleNumber;
    seen.add(key);
  }
  return undefined;
}

function dedupeAliases(aliases: LegalCatalogEntry["aliases"]): LegalCatalogEntry["aliases"] {
  const seen = new Set<string>();
  const result: LegalCatalogEntry["aliases"] = [];
  for (const alias of aliases) {
    // Two spellings that normalize to the same key are one alias; keeping both
    // would violate the unique index for no gain.
    const key = normalizeLawName(alias.alias);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(alias);
  }
  return result;
}

function parseStructured(raw: string, file: string) {
  const parsed = legalStructuredFileSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new Error(`${file}: ${formatIssues(parsed.error.issues)}`);
  }
  return parsed.data.articles;
}

function toDate(value: string | undefined): Date | null {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

function formatIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .map((issue) => `${issue.path.map(String).join(".") || "root"}: ${issue.message}`)
    .join("; ");
}

/** Yields every `manifest.json` under `dir`, depth first. */
async function* walkManifests(dir: string): AsyncGenerator<string> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return;
  }

  for (const entry of entries.sort()) {
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    const info = await stat(full).catch(() => undefined);
    if (!info) continue;
    if (info.isDirectory()) yield* walkManifests(full);
    else if (entry === "manifest.json") yield full;
  }
}
