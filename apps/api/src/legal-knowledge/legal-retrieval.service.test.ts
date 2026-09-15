import type { LegalKnowledgeConfig } from "@defaa/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLawAliasResolver } from "./legal-reference.parser.js";
import { LegalRetrievalService } from "./legal-retrieval.service.js";

describe("LegalRetrievalService conversation context", () => {
  afterEach(() => vi.restoreAllMocks());

  it("resolves references from the prior turn without treating a follow-up as an exact quote request", async () => {
    const repository = {
      findByReference: vi.fn().mockResolvedValue([]),
      searchLexical: vi.fn().mockResolvedValue([]),
      searchVector: vi.fn().mockResolvedValue([]),
      searchByLawName: vi.fn().mockResolvedValue([]),
    };
    const embeddingProvider = {
      enabled: true,
      embed: vi.fn().mockResolvedValue([[0.1, 0.2]]),
      name: "test",
      model: "test",
      dimensions: 2,
    };
    const reranker = { rerank: vi.fn().mockReturnValue([]) };
    const prisma = {
      withTenant: vi.fn(async (_cabinetId: string, query: (tx: object) => Promise<unknown>) =>
        query({}),
      ),
    };
    const catalog = {
      resolver: vi.fn().mockResolvedValue(
        createLawAliasResolver([
          {
            code: "DOC",
            nameAr: "قانون الالتزامات والعقود",
            aliases: ["ق.ل.ع"],
          },
        ]),
      ),
    };
    const config: LegalKnowledgeConfig = {
      enabled: true,
      answerModel: "test",
      embedding: { provider: "none", model: "none", dimensions: 2 },
      candidateCount: 24,
      contextSize: 8,
      minRelevanceScore: 0.32,
      allowTestFixtures: false,
    };
    const service = new LegalRetrievalService(
      prisma as never,
      repository as never,
      catalog as never,
      embeddingProvider as never,
      reranker as never,
      config,
    );

    const result = await service.retrieve({
      question: "وضح ذلك باختصار",
      contextQuestion: "ما أثر الفصل 230 من قانون الالتزامات والعقود؟",
      cabinetId: "cabinet-1",
      includeHistorical: false,
      requestId: "request-1",
    });

    expect(result.currentReferences).toEqual([]);
    expect(result.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          referenceType: "article",
          articleNumber: "230",
          lawCode: "DOC",
        }),
      ]),
    );
    expect(repository.findByReference).toHaveBeenCalledWith(
      {},
      ["230"],
      ["DOC"],
      expect.objectContaining({ includeHistorical: false }),
    );
    // The reference in the earlier turn resolves deterministically. It does
    // not turn the short follow-up into a verbatim-text request.
    expect(repository.searchLexical).not.toHaveBeenCalled();
    expect(embeddingProvider.embed).not.toHaveBeenCalled();
  });
});
