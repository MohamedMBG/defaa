import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { LegalKnowledgeConfig } from "@dossier-calm/config";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaService } from "../prisma.service.js";
import { normalizeArabicForSearch } from "./arabic-text.js";
import {
  CachedEmbeddingProvider,
  DeterministicEmbeddingProvider,
  toVectorLiteral,
} from "./embedding.provider.js";
import { LegalCatalogService } from "./legal-catalog.service.js";
import { LegalChunkRepository } from "./legal-chunk.repository.js";
import { LegalIngestionService } from "./legal-ingestion.service.js";
import { DeterministicLegalReranker } from "./legal-reranker.js";
import { LegalRetrievalService } from "./legal-retrieval.service.js";

/**
 * End-to-end retrieval against a live, migrated PostgreSQL with pgvector.
 *
 * DB-gated like the rest of the integration suite: hybrid retrieval is
 * `to_tsquery`, a generated `tsvector`, an HNSW index, and row-level security,
 * and none of that can be simulated in a unit test without testing a
 * simulation instead of the thing that ships.
 *
 * The corpus here is the test fixture tree under `__fixtures__/legal-data`,
 * imported through the real ingestion pipeline, plus a few synthetic rows for
 * the version and tenancy cases. Every row is `TEST_FIXTURE`, and retrieval is
 * configured to allow that — which is itself part of what is being proven, since
 * the default excludes them.
 */

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DATA_DIR = join(here, "__fixtures__", "legal-data");
const EMBEDDING_DIMENSIONS = 1024;
const GLOBAL_SCOPE_ID = "00000000-0000-0000-0000-000000000000";

describeDb("Moroccan legal knowledge base", () => {
  const prisma = new PrismaService();
  const catalog = new LegalCatalogService(prisma);
  const embeddings = new CachedEmbeddingProvider(
    new DeterministicEmbeddingProvider(EMBEDDING_DIMENSIONS),
  );

  const config: LegalKnowledgeConfig = {
    enabled: true,
    answerModel: "test-model",
    embedding: {
      provider: "deterministic",
      model: "deterministic-hash-v1",
      dimensions: EMBEDDING_DIMENSIONS,
    },
    candidateCount: 24,
    contextSize: 8,
    minRelevanceScore: 0.32,
    // Proving the fixture corpus is reachable at all requires opting in, which
    // is the same switch production is forbidden from setting.
    allowTestFixtures: true,
  };

  const ingestion = new LegalIngestionService(prisma, catalog, embeddings, config);
  const retrieval = new LegalRetrievalService(
    prisma,
    new LegalChunkRepository(),
    catalog,
    embeddings,
    new DeterministicLegalReranker(),
    config,
  );

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();

  beforeAll(async () => {
    await prisma.$connect();

    // Ranking is relative: a production corpus ingested into the same database
    // outranks this small fixture corpus, and the assertions below then fail
    // while describing the wrong rows. Say why, once, instead.
    const foreignChunks = await prisma.legalChunk.count({
      where: { verification: { not: "TEST_FIXTURE" } },
    });
    if (foreignChunks > 0) {
      throw new Error(
        `This suite needs a database whose legal corpus is empty; the one in ` +
          `DATABASE_URL already holds ${foreignChunks} ingested chunk(s). Point it at a ` +
          `dedicated test database (docs/runbooks/local-development.md).`,
      );
    }

    for (const [id, name] of [
      [cabinetA, "مكتب الاختبار أ"],
      [cabinetB, "مكتب الاختبار ب"],
    ] as const) {
      await prisma.cabinet.upsert({ where: { id }, create: { id, name }, update: {} });
    }

    await ingestion.ingest({ dataDir: FIXTURE_DATA_DIR });
    await seedVersionedArticle();
    await seedPrivateMaterial(cabinetA, "ملاحظة داخلية سرية لمكتب أ حول صياغة شرط جزائي.");
    await seedPrivateMaterial(cabinetB, "ملاحظة داخلية سرية لمكتب ب حول صياغة شرط جزائي.");
  }, 120_000);

  afterAll(async () => {
    await prisma.legalChunk.deleteMany({
      where: {
        OR: [{ cabinetId: { in: [cabinetA, cabinetB] } }, { verification: "TEST_FIXTURE" }],
      },
    });
    await prisma.legalIngestionRun.deleteMany({ where: { source: { contains: "__fixtures__" } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: [cabinetA, cabinetB] } } });
    await prisma.$disconnect();
  });

  // -------------------------------------------------------------------------
  // Ingestion
  // -------------------------------------------------------------------------

  it("imports the fixture corpus with its provenance intact", async () => {
    const chunks = await prisma.legalChunk.findMany({
      where: { lawCode: "DOC", verification: "TEST_FIXTURE", articleKey: { in: ["230", "231"] } },
      orderBy: { articleKey: "asc" },
    });

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({
      knowledgeDomain: "LEGAL_GLOBAL",
      cabinetId: null,
      scopeId: GLOBAL_SCOPE_ID,
      lawCode: "DOC",
      lawNameAr: "قانون الالتزامات والعقود",
      articleNumber: "230",
      // A fixture is never allowed to claim an official publisher.
      officialSource: false,
      verification: "TEST_FIXTURE",
      isCurrent: true,
    });
    // The canonical text is stored exactly as transcribed; the lossy form is a
    // separate column used only for matching.
    expect(chunks[0]?.content).toContain("المنشأة");
    expect(chunks[0]?.contentNormalized).toBe(normalizeArabicForSearch(chunks[0]!.content));
    expect(chunks[0]?.contentNormalized).not.toContain("المنشأة");
  });

  it("registers the catalog aliases so a shorthand resolves to the same law", async () => {
    const aliases = await prisma.legalCodeAlias.findMany({
      where: { legalCode: { code: "DOC" } },
    });
    expect(aliases.map((alias) => alias.alias)).toContain("ق.ل.ع");

    const resolver = await catalog.resolver();
    expect(resolver.resolve("ق.ل.ع")?.code).toBe("DOC");
    expect(resolver.resolve("قانون الالتزامات والعقود")?.code).toBe("DOC");
    expect(resolver.resolve("DOC")?.code).toBe("DOC");
  });

  it("importing the same files twice creates no duplicate article", async () => {
    const before = await prisma.legalChunk.count({ where: { verification: "TEST_FIXTURE" } });
    const summary = await ingestion.ingest({ dataDir: FIXTURE_DATA_DIR });
    const after = await prisma.legalChunk.count({ where: { verification: "TEST_FIXTURE" } });

    expect(after).toBe(before);
    expect(summary.articlesCreated).toBe(0);
    // The content hash is what makes the second run a no-op rather than a
    // rewrite, which is what makes reindexing a routine operation.
    expect(summary.duplicatesSkipped).toBeGreaterThanOrEqual(2);
    expect(summary.errors).toEqual([]);
  }, 60_000);

  it("verify parses and validates without writing", async () => {
    const before = await prisma.legalChunk.count();
    const summary = await ingestion.ingest({ dataDir: FIXTURE_DATA_DIR, dryRun: true });

    expect(await prisma.legalChunk.count()).toBe(before);
    expect(summary.runId).toBe("dry-run");
    expect(summary.errors).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Retrieval
  // -------------------------------------------------------------------------

  it("puts the cited article first for an explicit reference", async () => {
    const result = await retrieve("اشرح الفصل 230 من قانون الالتزامات والعقود");

    expect(result.references[0]).toMatchObject({ articleNumber: "230", lawCode: "DOC" });
    expect(result.decision.sufficient).toBe(true);
    expect(result.decision.accepted[0]?.chunk.articleNumber).toBe("230");
    expect(result.decision.accepted[0]?.features.exactArticleMatch).toBe(true);
    expect(result.strategies.exact).toBeGreaterThan(0);
  });

  it("resolves the same citation written as an abbreviation with Arabic numerals", async () => {
    const result = await retrieve("ما مضمون الفصل ٢٣٠ ق.ل.ع؟");

    expect(result.references[0]).toMatchObject({ articleNumber: "230", lawCode: "DOC" });
    expect(result.decision.accepted[0]?.chunk.articleNumber).toBe("230");
  });

  it("retrieves the governing provision for a question that cites nothing", async () => {
    const result = await retrieve("ما هي القوة الملزمة للعقد في القانون المغربي؟");

    expect(result.references).toEqual([]);
    expect(result.decision.sufficient).toBe(true);
    expect(result.decision.accepted.map((entry) => entry.chunk.articleNumber)).toContain("230");
    expect(result.strategies.lexical).toBeGreaterThan(0);
  });

  it("reports insufficient sources for an article the corpus does not hold", async () => {
    // The neighbouring articles are in the corpus and score well. Returning one
    // of them as «الفصل 9999» is the failure being prevented.
    const result = await retrieve("اشرح الفصل 9999 من قانون الالتزامات والعقود");

    expect(result.decision.sufficient).toBe(false);
    expect(result.decision.diagnostics.reason).toBe("cited-article-not-in-corpus");
    expect(result.decision.accepted).toEqual([]);
  });

  it("reports insufficient sources for a subject the corpus does not cover", async () => {
    const result = await retrieve(
      "ما هي مسطرة التصريح بالإفلاس أمام المحكمة التجارية بالدار البيضاء؟",
    );

    expect(result.decision.sufficient).toBe(false);
    expect(result.decision.accepted).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Versioning
  // -------------------------------------------------------------------------

  it("prefers the version in force and keeps the superseded one stored", async () => {
    const versions = await prisma.legalChunk.findMany({
      where: { lawCode: "DOC", articleKey: "9001" },
      orderBy: { version: "asc" },
    });

    expect(versions).toHaveLength(2);
    expect(versions[0]).toMatchObject({ version: 1, isCurrent: false });
    expect(versions[1]).toMatchObject({ version: 2, isCurrent: true });

    const current = await retrieve("ما هي قاعدة الوديعة المنصوص عليها في هذا النص التجريبي؟");
    const retrievedVersions = current.decision.accepted
      .filter((entry) => entry.chunk.articleKey === "9001")
      .map((entry) => entry.chunk.version);

    expect(retrievedVersions).not.toContain(1);
  });

  it("returns the superseded wording when the question is about the past", async () => {
    const historical = await retrieve("ما هي قاعدة الوديعة المنصوص عليها في هذا النص التجريبي؟", {
      includeHistorical: true,
      asOfDate: "2019-06-01",
    });

    const matched = historical.ranked.filter((entry) => entry.chunk.articleKey === "9001");
    expect(matched.map((entry) => entry.chunk.version)).toContain(1);
    // The 2022 text had not been enacted in 2019 and must not answer for it.
    expect(matched.map((entry) => entry.chunk.version)).not.toContain(2);
  });

  // -------------------------------------------------------------------------
  // Tenancy
  // -------------------------------------------------------------------------

  it("gives every cabinet the same shared law", async () => {
    const question = "ما هي القوة الملزمة للعقد في القانون المغربي؟";
    const [forA, forB] = await Promise.all([
      retrieve(question, { cabinetId: cabinetA }),
      retrieve(question, { cabinetId: cabinetB }),
    ]);

    const ids = (result: Awaited<ReturnType<typeof retrieve>>) =>
      result.decision.accepted
        .filter((entry) => entry.chunk.knowledgeDomain === "LEGAL_GLOBAL")
        .map((entry) => entry.chunk.id)
        .sort();

    expect(ids(forA)).toEqual(ids(forB));
    expect(ids(forA).length).toBeGreaterThan(0);
  });

  it("never returns another cabinet's private material", async () => {
    const forA = await retrieve("صياغة شرط جزائي في ملاحظة داخلية", { cabinetId: cabinetA });
    const forB = await retrieve("صياغة شرط جزائي في ملاحظة داخلية", { cabinetId: cabinetB });

    const privateOf = (result: Awaited<ReturnType<typeof retrieve>>) =>
      result.ranked
        .filter((entry) => entry.chunk.knowledgeDomain === "CABINET_PRIVATE")
        .map((entry) => entry.chunk.cabinetId);

    expect(privateOf(forA)).not.toHaveLength(0);
    expect(new Set(privateOf(forA))).toEqual(new Set([cabinetA]));
    expect(new Set(privateOf(forB))).toEqual(new Set([cabinetB]));
  });

  it("row-level security, not an application filter, is what enforces that", async () => {
    // Read as the application role with cabinet B's context, asking for cabinet
    // A's rows by id. The database returns nothing.
    const leaked = await prisma.withTenant(
      cabinetB,
      (tx) =>
        tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "legal_chunks" WHERE "cabinet_id" = ${cabinetA}::uuid
      `,
    );

    expect(leaked).toEqual([]);
  });

  it("a cabinet cannot write into the shared corpus", async () => {
    // The RLS write policy admits CABINET_PRIVATE rows for the active cabinet
    // only, so one firm can never alter the law another firm is answered from.
    await expect(
      prisma.withTenant(
        cabinetA,
        (tx) =>
          tx.$executeRaw`
          INSERT INTO "legal_chunks" (
            "id", "knowledge_domain", "cabinet_id", "scope_id", "law_code",
            "law_name_ar", "article_key", "content", "content_normalized",
            "source_name", "content_hash", "updated_at"
          ) VALUES (
            gen_random_uuid(), 'LEGAL_GLOBAL', NULL, ${GLOBAL_SCOPE_ID}::uuid, 'DOC',
            'قانون الالتزامات والعقود', '9999', 'نص مدسوس', 'نص مدسوس',
            'مهاجم', ${"0".repeat(64)}, NOW()
          )
        `,
      ),
    ).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // Fixtures
  // -------------------------------------------------------------------------

  it("excludes test fixtures when they are not explicitly enabled", async () => {
    const strict = new LegalRetrievalService(
      prisma,
      new LegalChunkRepository(),
      catalog,
      embeddings,
      new DeterministicLegalReranker(),
      { ...config, allowTestFixtures: false },
    );

    const result = await strict.retrieve({
      question: "اشرح الفصل 230 من قانون الالتزامات والعقود",
      cabinetId: cabinetA,
      includeHistorical: false,
      requestId: randomUUID(),
    });

    expect(result.ranked.every((entry) => entry.chunk.verification !== "TEST_FIXTURE")).toBe(true);
    expect(result.decision.sufficient).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function retrieve(
    question: string,
    options: { cabinetId?: string; includeHistorical?: boolean; asOfDate?: string } = {},
  ) {
    return retrieval.retrieve({
      question,
      cabinetId: options.cabinetId ?? cabinetA,
      includeHistorical: options.includeHistorical ?? false,
      ...(options.asOfDate ? { asOfDate: options.asOfDate } : {}),
      requestId: randomUUID(),
    });
  }

  /**
   * Two versions of one synthetic article. Explicitly fabricated and labelled
   * as such: the point is the version machinery, and inventing a plausible
   * amendment to a real Moroccan article — even in a test — would put text into
   * the corpus that no source ever published.
   */
  async function seedVersionedArticle(): Promise<void> {
    const shared = {
      knowledgeDomain: "LEGAL_GLOBAL" as const,
      scopeId: GLOBAL_SCOPE_ID,
      lawCode: "DOC",
      lawNameAr: "قانون الالتزامات والعقود",
      articleNumber: "9001",
      articleKey: "9001",
      sourceName: "مادة اختبار — نص تجريبي غير حقيقي",
      officialSource: false,
      verification: "TEST_FIXTURE" as const,
    };

    const oldText = "نص تجريبي: تخضع الوديعة في هذه النسخة القديمة لقاعدة اختبارية أولى.";
    const newText = "نص تجريبي: تخضع الوديعة في هذه النسخة السارية لقاعدة اختبارية ثانية.";

    await upsertChunk({
      ...shared,
      content: oldText,
      version: 1,
      versionLabel: "نسخة 2018",
      isCurrent: false,
      effectiveFrom: new Date("2018-01-01"),
      effectiveUntil: new Date("2021-12-31"),
    });
    await upsertChunk({
      ...shared,
      content: newText,
      version: 2,
      versionLabel: "نسخة 2022",
      isCurrent: true,
      effectiveFrom: new Date("2022-01-01"),
    });
  }

  async function seedPrivateMaterial(cabinetId: string, content: string): Promise<void> {
    await upsertChunk({
      knowledgeDomain: "CABINET_PRIVATE",
      cabinetId,
      scopeId: cabinetId,
      lawCode: "CABINET_NOTE",
      lawNameAr: "مذكرات داخلية",
      articleNumber: null,
      articleKey: `note-${cabinetId}`,
      content,
      sourceName: "المكتب",
      officialSource: false,
      verification: "TEST_FIXTURE",
      sourceType: "DOCTRINE",
      authorityLevel: "DOCTRINE",
      version: 1,
      isCurrent: true,
    });
  }

  /**
   * Writes a synthetic passage the way ingestion would: the search form and the
   * content hash are derived here rather than supplied, so a test can never
   * seed a row whose normalized text disagrees with its canonical text.
   */
  async function upsertChunk(
    input: Omit<Prisma.LegalChunkUncheckedCreateInput, "contentNormalized" | "contentHash">,
  ): Promise<void> {
    const data = {
      ...input,
      contentNormalized: normalizeArabicForSearch(input.content),
      contentHash: hash(`${input.lawCode}:${input.articleKey}:${input.version}:${input.content}`),
    };

    const row = await prisma.legalChunk.upsert({
      where: {
        scopeId_lawCode_articleKey_version_chunkIndex: {
          scopeId: data.scopeId,
          lawCode: data.lawCode,
          articleKey: data.articleKey,
          version: data.version ?? 1,
          chunkIndex: 0,
        },
      },
      create: data,
      update: data,
    });

    const [vector] = await embeddings.embed([`${input.lawNameAr} ${input.content}`]);
    await prisma.$executeRaw`
      UPDATE "legal_chunks"
      SET "embedding" = ${toVectorLiteral(vector!)}::vector,
          "embedding_model" = ${embeddings.model},
          "embedded_at" = NOW()
      WHERE "id" = ${row.id}::uuid
    `;
  }
});

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
