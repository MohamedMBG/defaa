import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuditService } from "../audit/audit.service.js";
import { AssistantService, AssistantUnavailableError } from "./assistant.service.js";

const actor = {
  cabinetId: "cabinet-1",
  userId: "user-1",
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
    expect(request.body).toContain("openai/gpt-oss-20b");
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "assistant.chat.completed",
        metadata: { feature: "clients", membershipId: "membership-1" },
      }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain("كيف أضيف موكلاً؟");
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
});
