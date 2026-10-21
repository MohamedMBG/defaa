import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuditService } from "../audit/audit.service.js";
import { AssistantService, AssistantUnavailableError } from "./assistant.service.js";

// Product-use guidance only. Moroccan legal questions are answered by
// LegalKnowledgeModule against the stored corpus, and are covered by that
// module's tests — this service must not grow a second, ungrounded path back.

const actor = {
  cabinetId: "cabinet-1",
  actorUserId: "user-1",
  membershipId: "membership-1",
  requestId: "request-1",
};

function service(input?: { apiKey?: string; model?: string }) {
  const audit = { record: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  return {
    audit,
    service: new AssistantService(
      { apiKey: input?.apiKey, model: input?.model ?? "openai/gpt-oss-20b" },
      audit,
    ),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("AssistantService", () => {
  it("uses the configured Groq model and audits no chat content", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: "إجابة مختصرة" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { audit, service: subject } = service({ apiKey: "test-key" });

    await expect(
      subject.chat({ message: "كيف أضيف موكلاً؟", feature: "clients", ...actor }),
    ).resolves.toMatchObject({
      reply: "إجابة مختصرة",
    });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.groq.com/openai/v1/chat/completions",
      expect.objectContaining({ method: "POST" }),
    );
    const request = fetch.mock.calls[0]?.[1] as RequestInit;
    // Reasoning must not be able to spend the whole reply budget.
    expect(JSON.parse(request.body as string)).toMatchObject({
      model: "openai/gpt-oss-20b",
      reasoning_effort: "low",
      max_completion_tokens: 1500,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "assistant.chat.completed",
        metadata: { feature: "clients", membershipId: "membership-1" },
      }),
    );
    expect(JSON.stringify((audit.record as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
      "كيف أضيف موكلاً؟",
    );
  });

  it("does not call Groq when no API key is configured", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { service: subject } = service();

    await expect(
      subject.chat({ message: "اختبار", feature: "general", ...actor }),
    ).rejects.toBeInstanceOf(AssistantUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not expose a rejected provider response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("invalid", { status: 401 })));
    const { service: subject } = service({ apiKey: "test-key" });

    await expect(
      subject.chat({ message: "اختبار", feature: "general", ...actor }),
    ).rejects.toBeInstanceOf(AssistantUnavailableError);
  });

  it("has no path that answers a legal question from model memory", () => {
    // The guidance assistant is not a legal research tool. Any method here that
    // took a legal question would bypass the retrieval, relevance, and citation
    // gates that make a legal answer verifiable.
    expect(
      Object.getOwnPropertyNames(AssistantService.prototype).filter((name) =>
        /legal|research|law/i.test(name),
      ),
    ).toEqual([]);
  });
});
