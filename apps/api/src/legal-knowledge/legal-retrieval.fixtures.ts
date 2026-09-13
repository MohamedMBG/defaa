import type { LegalChunkRecord } from "./legal-chunk.repository.js";

/**
 * Synthetic passages for the retrieval unit tests.
 *
 * Explicitly fabricated and marked `TEST_FIXTURE`, which retrieval excludes
 * unless fixtures are enabled. They exist to exercise ranking and relevance
 * logic — whether an exact article outranks a semantic neighbour, whether a
 * superseded version is preferred over a current one — and none of them is a
 * transcription of Moroccan law. The two real articles used by the ingestion
 * tests live in `__fixtures__/legal-data/`, with their own provenance.
 */
export function chunkFixture(overrides: Partial<LegalChunkRecord> = {}): LegalChunkRecord {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    knowledgeDomain: "LEGAL_GLOBAL",
    cabinetId: null,
    sourceType: "LEGISLATION",
    authorityLevel: "LEGISLATION",
    lawCode: "DOC",
    lawNameAr: "قانون الالتزامات والعقود",
    lawNameFr: "Code des obligations et des contrats",
    articleNumber: "230",
    articleKey: "230",
    articleTitle: null,
    content: "نص اختباري حول القوة الملزمة للعقد بين المتعاقدين.",
    contentNormalized: "نص اختباري حول القوه الملزمه للعقد بين المتعاقدين",
    language: "AR",
    sourceName: "مادة اختبار",
    sourceUrl: null,
    officialSource: false,
    verification: "TEST_FIXTURE",
    publicationDate: null,
    effectiveFrom: null,
    effectiveUntil: null,
    version: 1,
    versionLabel: null,
    isCurrent: true,
    chunkIndex: 0,
    chunkCount: 1,
    ...overrides,
  };
}
