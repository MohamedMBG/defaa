// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useLegalAssistant } from "@/hooks/use-legal-assistant";
import { askLegalQuestion } from "@/lib/api/legal";

vi.mock("@/lib/api/legal", () => ({ askLegalQuestion: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ useLocation: () => ({ pathname: "/assistant" }) }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const mockedAskLegalQuestion = vi.mocked(askLegalQuestion);
let assistant: ReturnType<typeof useLegalAssistant>;

function Probe() {
  assistant = useLegalAssistant();
  return null;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useLegalAssistant", () => {
  it("starts in product mode and keeps legal follow-up context after legal analysis is selected", async () => {
    mockedAskLegalQuestion.mockImplementation(async (question) => ({
      answer: `جواب عن ${question}`,
      citations: [],
      grounded: true,
      insufficientSources: false,
      confidence: "medium",
      detectedReferences: [],
    }));
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ reply: "إرشاد النظام" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    render(<Probe />);

    expect(assistant.mode).toBe("product");
    act(() => assistant.setMode("legal"));
    await act(async () => assistant.sendMessage("ما أثر الفصل 230؟"));
    expect(mockedAskLegalQuestion).toHaveBeenLastCalledWith("ما أثر الفصل 230؟", {
      conversation: [],
    });

    await act(async () => assistant.sendMessage("ما الذي أتحقق منه؟"));
    expect(mockedAskLegalQuestion).toHaveBeenLastCalledWith("ما الذي أتحقق منه؟", {
      conversation: [
        { role: "user", content: "ما أثر الفصل 230؟" },
        { role: "assistant", content: "جواب عن ما أثر الفصل 230؟" },
      ],
    });

    act(() => assistant.setMode("product"));
    await act(async () => assistant.sendMessage("كيف أضيف موكلاً؟"));
    expect(fetch).toHaveBeenCalledOnce();
    expect(mockedAskLegalQuestion).toHaveBeenCalledTimes(2);
  });
});
