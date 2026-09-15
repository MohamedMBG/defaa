import type { LegalKnowledgeConfig } from "@defaa/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuditService } from "../audit/audit.service.js";
import {
  LEGAL_SYSTEM_PROMPT,
  LegalAnswerService,
  LegalKnowledgeUnavailableError,
  buildUserPrompt,
  requestsVerbatimText,
} from "./legal-answer.service.js";
import type { RerankedChunk } from "./legal-reranker.js";
import { INSUFFICIENT_SOURCES_ANSWER } from "./legal-relevance.js";
import type { LegalRetrievalResult, LegalRetrievalService } from "./legal-retrieval.service.js";
import { chunkFixture } from "./legal-retrieval.fixtures.js";

const actor = {
  cabinetId: "cabinet-1",
  actorUserId: "user-1",
  membershipId: "membership-1",
  requestId: "request-1",
};

function passage(overrides: Parameters<typeof chunkFixture>[0] = {}): RerankedChunk {
  return {
    chunk: chunkFixture(overrides),
    score: 0.8,
    features: {
      fusion: 0.8,
      strategyScores: { lexical: 0.8 },
      exactArticleMatch: false,
      lawMatch: false,
      tokenOverlap: 0.5,
      authority: 0.92,
      current: true,
      trusted: true,
    },
  };
}

function retrievalResult(overrides: Partial<LegalRetrievalResult> = {}): LegalRetrievalResult {
  const accepted = overrides.decision?.accepted ?? [passage()];
  const references = overrides.references ?? [];
  return {
    currentReferences: overrides.currentReferences ?? references,
    references,
    candidates: [],
    ranked: accepted,
    decision: {
      sufficient: true,
      confidence: "high",
      accepted,
      diagnostics: {
        reason: "sufficient",
        candidateCount: accepted.length,
        acceptedCount: accepted.length,
        topScore: 0.8,
        exactRequested: false,
        exactFound: false,
        lexicalSupport: true,
      },
    },
    strategies: { exact: 0, lexical: accepted.length, vector: 0 },
    ...overrides,
  };
}

function build(input?: {
  retrieval?: LegalRetrievalResult;
  config?: Partial<LegalKnowledgeConfig>;
}) {
  const audit = { record: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const retrieve = vi.fn().mockResolvedValue(input?.retrieval ?? retrievalResult());
  const retrieval = { retrieve } as unknown as LegalRetrievalService;

  const config: LegalKnowledgeConfig = {
    enabled: true,
    groqApiKey: "test-key",
    answerModel: "llama-3.3-70b-versatile",
    embedding: { provider: "none", model: "none", dimensions: 1024 },
    candidateCount: 24,
    contextSize: 8,
    minRelevanceScore: 0.32,
    allowTestFixtures: true,
    ...input?.config,
  };

  return { audit, retrieve, service: new LegalAnswerService(retrieval, audit, config) };
}

function groqResponse(body: unknown): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

const question = { question: "ما هي القوة الملزمة للعقد؟", includeHistorical: false, ...actor };

afterEach(() => vi.unstubAllGlobals());

describe("LegalAnswerService", () => {
  it("answers from the retrieved passages and resolves the model's handles", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "العقد المنشأ على وجه صحيح يقوم مقام القانون بين طرفيه SOURCE_1.",
        citations: [{ sourceId: "SOURCE_1", claim: "القوة الملزمة للعقد" }],
        confidence: "high",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { service, audit } = build();

    const answer = await service.ask(question);

    expect(answer.grounded).toBe(true);
    expect(answer.insufficientSources).toBe(false);
    expect(answer.answer).toContain("[1]");
    expect(answer.answer).not.toContain("SOURCE_1");
    expect(answer.citations).toHaveLength(1);
    expect(answer.citations[0]).toMatchObject({ marker: 1, lawCode: "DOC", articleNumber: "230" });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "assistant.legal_knowledge.answered",
        metadata: expect.objectContaining({ grounded: true, citationCount: 1 }),
      }),
    );
  });

  it("sends the passages and the grounding rules, and nothing about the cabinet", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "SOURCE_1",
        citations: [{ sourceId: "SOURCE_1" }],
        confidence: "medium",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { service } = build();

    await service.ask(question);

    const body = (fetch.mock.calls[0]?.[1] as RequestInit).body as string;
    expect(body).toContain("llama-3.3-70b-versatile");
    expect(body).toContain("SOURCE_1");
    expect(body).toContain("لا تخترع أي فصل أو مادة");
    // The model is answering a question about the law. It has no business
    // knowing which firm asked, and a cabinet id in a prompt is a cabinet id in
    // a third party's logs.
    expect(body).not.toContain("cabinet-1");
    expect(body).not.toContain("membership-1");
  });

  it("uses earlier legal turns only as context and still requires current citations", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "يلزم التحقق من المستندات SOURCE_1.",
        citations: [{ sourceId: "SOURCE_1" }],
        confidence: "medium",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { service, retrieve } = build();
    const conversation = [
      { role: "user" as const, content: "ما أثر الفصل 230 من قانون الالتزامات والعقود؟" },
      { role: "assistant" as const, content: "أثره يتوقف على صحة العقد [1]." },
    ];

    await service.ask({ ...question, question: "ما الذي ينبغي التحقق منه؟", conversation });

    expect(retrieve).toHaveBeenCalledWith(
      expect.objectContaining({ contextQuestion: conversation[0]?.content }),
    );
    const request = JSON.parse((fetch.mock.calls[0]?.[1] as RequestInit).body as string) as {
      messages: Array<{ content: string }>;
    };
    expect(request.messages[1]?.content).toContain("سياق المحادثة السابق للفهم فقط");
    expect(request.messages[1]?.content).toContain(conversation[0]!.content);
    expect(request.messages[1]?.content).toContain("ما الذي ينبغي التحقق منه؟");
  });

  it("analyzes a cited article unless the lawyer explicitly asks for its exact text", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "ينظم النص أثر العقد الصحيح SOURCE_1.",
        citations: [{ sourceId: "SOURCE_1" }],
        confidence: "medium",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const reference = {
      referenceType: "article" as const,
      articleNumber: "230",
      lawCode: "DOC",
    };
    const article = passage({
      officialSource: true,
      sourceUrl: "https://adala.justice.gov.ma/law.pdf",
    });
    article.features.exactArticleMatch = true;
    const { service, retrieve } = build();
    // Keep the retrieved article in the exact-match set used for citation
    // validation; explicit analysis must still call the model.
    retrieve.mockResolvedValueOnce(
      retrievalResult({
        references: [reference],
        currentReferences: [reference],
        ranked: [article],
        decision: {
          sufficient: true,
          confidence: "high",
          accepted: [article],
          diagnostics: {
            reason: "sufficient",
            candidateCount: 1,
            acceptedCount: 1,
            topScore: 0.8,
            exactRequested: true,
            exactFound: true,
            lexicalSupport: true,
          },
        },
      }),
    );

    const answer = await service.ask({
      ...question,
      question: "حلل أثر الفصل 230 من قانون الالتزامات والعقود.",
    });

    expect(answer.grounded).toBe(true);
    expect(answer.answer).toContain("ينظم النص");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("returns the stored provision when the lawyer explicitly asks for the text", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const reference = {
      referenceType: "article" as const,
      articleNumber: "230",
      lawCode: "DOC",
    };
    const article = passage({
      officialSource: true,
      sourceUrl: "https://adala.justice.gov.ma/law.pdf",
    });
    article.features.exactArticleMatch = true;
    const { service, retrieve } = build({
      retrieval: retrievalResult({
        references: [reference],
        currentReferences: [reference],
        ranked: [article],
        decision: {
          sufficient: true,
          confidence: "high",
          accepted: [article],
          diagnostics: {
            reason: "sufficient",
            candidateCount: 1,
            acceptedCount: 1,
            topScore: 1,
            exactRequested: true,
            exactFound: true,
            lexicalSupport: true,
          },
        },
      }),
    });

    const answer = await service.ask({ ...question, question: "نص الفصل 230 ق.ل.ع" });

    expect(answer.answer).toContain(article.chunk.content);
    expect(answer.citations).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(retrieve).toHaveBeenCalledOnce();
  });

  it("returns the insufficient-sources answer when retrieval found nothing usable", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { service } = build({
      retrieval: retrievalResult({
        decision: {
          sufficient: false,
          confidence: "low",
          accepted: [],
          diagnostics: {
            reason: "no-candidate-above-threshold",
            candidateCount: 3,
            acceptedCount: 0,
            topScore: 0.1,
            exactRequested: false,
            exactFound: false,
            lexicalSupport: false,
          },
        },
      }),
    });

    const answer = await service.ask(question);

    expect(answer).toMatchObject({
      answer: INSUFFICIENT_SOURCES_ANSWER,
      citations: [],
      grounded: false,
      insufficientSources: true,
    });
    // The model is never asked to write about a corpus gap: there is nothing
    // for it to be grounded in, and a fluent answer would be the worst outcome.
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never leaks an internal relevance diagnostic to the reader", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { service } = build({
      retrieval: retrievalResult({
        decision: {
          sufficient: false,
          confidence: "low",
          accepted: [],
          diagnostics: {
            reason: "cited-article-not-in-corpus",
            candidateCount: 1,
            acceptedCount: 0,
            topScore: 0.9,
            exactRequested: true,
            exactFound: false,
            lexicalSupport: true,
          },
        },
      }),
    });

    const answer = await service.ask(question);
    expect(answer.answer).not.toContain("cited-article-not-in-corpus");
    expect(answer.answer).not.toMatch(/تعذر اجتياز|threshold|score/i);
  });

  it("withholds the answer when every citation the model made was invented", async () => {
    // The model wrote a confident legal explanation and attributed it to a
    // source that does not exist. Publishing the prose without the citation
    // would be the unverifiable answer this pipeline exists to prevent.
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "طبقاً للفصل 9999 من قانون الالتزامات والعقود SOURCE_999 فإن…",
        citations: [{ sourceId: "SOURCE_999" }],
        confidence: "high",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { service, audit } = build();

    const answer = await service.ask(question);

    expect(answer.grounded).toBe(false);
    expect(answer.insufficientSources).toBe(true);
    expect(answer.answer).toBe(INSUFFICIENT_SOURCES_ANSWER);
    expect(answer.answer).not.toContain("9999");
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ insufficientReason: "model-cited-nothing" }),
      }),
    );
  });

  it("drops an invented citation but keeps the real ones", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "القاعدة في SOURCE_1 وأيضاً SOURCE_42.",
        citations: [{ sourceId: "SOURCE_1" }, { sourceId: "SOURCE_42" }],
        confidence: "high",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { service } = build();

    const answer = await service.ask(question);

    expect(answer.grounded).toBe(true);
    expect(answer.citations).toHaveLength(1);
    expect(answer.answer).toContain("[1]");
    expect(answer.answer).not.toContain("SOURCE_42");
  });

  it("honours the model declaring the passages insufficient", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "لا تكفي المراجع.",
        citations: [{ sourceId: "SOURCE_1" }],
        confidence: "low",
        insufficientSources: true,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { service } = build();

    const answer = await service.ask(question);
    expect(answer.insufficientSources).toBe(true);
    expect(answer.citations).toEqual([]);
  });

  it("treats model output that does not satisfy the schema as a provider failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(groqResponse({ citations: [{ sourceId: "SOURCE_1" }] })),
    );
    const { service } = build();

    await expect(service.ask(question)).rejects.toBeInstanceOf(LegalKnowledgeUnavailableError);
  });

  it("treats malformed JSON as a provider failure rather than an answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }), {
          status: 200,
        }),
      ),
    );
    const { service } = build();

    await expect(service.ask(question)).rejects.toBeInstanceOf(LegalKnowledgeUnavailableError);
  });

  it("does not report more confidence than the retrieved evidence supports", async () => {
    const fetch = vi.fn().mockResolvedValue(
      groqResponse({
        answer: "SOURCE_1",
        citations: [{ sourceId: "SOURCE_1" }],
        confidence: "high",
        insufficientSources: false,
      }),
    );
    vi.stubGlobal("fetch", fetch);

    const weak = retrievalResult();
    weak.decision.confidence = "low";
    const { service } = build({ retrieval: weak });

    expect((await service.ask(question)).confidence).toBe("low");
  });

  it("does not call the provider when no key is configured", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { service } = build({ config: { groqApiKey: undefined } });

    await expect(service.ask(question)).rejects.toBeInstanceOf(LegalKnowledgeUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not retrieve anything while the capability is disabled", async () => {
    const { service, retrieve } = build({ config: { enabled: false } });

    await expect(service.ask(question)).rejects.toBeInstanceOf(LegalKnowledgeUnavailableError);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("rate-limits one membership without affecting another", async () => {
    // A fresh Response per call: a body can only be read once.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        groqResponse({
          answer: "SOURCE_1",
          citations: [{ sourceId: "SOURCE_1" }],
          confidence: "high",
          insufficientSources: false,
        }),
      ),
    );
    const { service } = build();

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await service.ask(question);
    }

    await expect(service.ask(question)).rejects.toBeInstanceOf(LegalKnowledgeUnavailableError);
    await expect(service.ask({ ...question, membershipId: "membership-2" })).resolves.toMatchObject(
      { grounded: true },
    );
  });

  it("audits ids and counts, never the question or the answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        groqResponse({
          answer: "جواب سري عن القوة الملزمة",
          citations: [{ sourceId: "SOURCE_1" }],
          confidence: "high",
          insufficientSources: false,
        }),
      ),
    );
    const { service, audit } = build();

    await service.ask(question);

    const recorded = JSON.stringify((audit.record as ReturnType<typeof vi.fn>).mock.calls);
    expect(recorded).not.toContain(question.question);
    expect(recorded).not.toContain("جواب سري");
    expect(recorded).not.toContain("قانون الالتزامات والعقود");
  });
});

describe("LEGAL_SYSTEM_PROMPT", () => {
  it("carries every grounding rule the pipeline depends on", () => {
    for (const rule of [
      "اعتمد في المعلومات القانونية على المراجع المقدمة",
      "لا تخترع أي فصل أو مادة أو قرار قضائي",
      "لا تستخدم ذاكرتك",
      "لا تخترع روابط",
      "ميّز بوضوح بين النص القانوني والاجتهاد القضائي",
      "أعط الأولوية للنصوص الرسمية السارية",
      "خطوات العمل المقترحة",
      "كل قاعدة أو خطوة قانونية",
      "لا تغيّر أي سجل أو موعد",
      "حلل الوقائع المذكورة وحدها",
      "insufficientSources",
    ]) {
      expect(LEGAL_SYSTEM_PROMPT).toContain(rule);
    }
  });

  it("restricts the model to the supplied handles", () => {
    expect(LEGAL_SYSTEM_PROMPT).toContain("المعرّفات المسموح بها هي فقط");
    expect(LEGAL_SYSTEM_PROMPT).toContain("سيُرفض");
  });

  it("marks prior turns as context rather than a legal source", () => {
    const prompt = buildUserPrompt("ما الذي ينبغي التحقق منه؟", "[SOURCE_1]\nنص قانوني", [
      { role: "assistant", content: "الجواب السابق [1]" },
    ]);

    expect(prompt).toContain("سياق المحادثة السابق للفهم فقط، وليس مرجعاً قانونياً");
    expect(prompt).toContain("السؤال الحالي:");
  });
});

describe("requestsVerbatimText", () => {
  it("only treats an explicit text request as a verbatim quotation", () => {
    expect(requestsVerbatimText("أعطني نص الفصل 230 من ق.ل.ع")).toBe(true);
    expect(requestsVerbatimText("نص الفصل ٢٣٠ ق.ل.ع")).toBe(true);
    expect(requestsVerbatimText("أعطني الفصل ٢٣٠ من ق.ل.ع")).toBe(true);
    expect(requestsVerbatimText("ما أثر الفصل 230 من ق.ل.ع؟")).toBe(false);
    expect(requestsVerbatimText("حلل مقتضيات المادة 15 من القانون 49.16")).toBe(false);
  });
});
