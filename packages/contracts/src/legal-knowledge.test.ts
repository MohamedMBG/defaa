import { describe, expect, it } from "vitest";

import { legalAskSchema } from "./legal-knowledge.js";

describe("legalAskSchema conversation context", () => {
  it("accepts a short, role-tagged conversation for follow-up questions", () => {
    expect(
      legalAskSchema.safeParse({
        question: "ما الخطوة التالية؟",
        conversation: [
          { role: "user", content: "اشرح الفصل 230 من قانون الالتزامات والعقود." },
          { role: "assistant", content: "يرد الفصل على أثر العقد الصحيح [1]." },
        ],
      }).success,
    ).toBe(true);
  });

  it("rejects unbounded context, oversized turns, and extra fields", () => {
    expect(
      legalAskSchema.safeParse({
        question: "ما الخطوة التالية؟",
        conversation: Array.from({ length: 7 }, () => ({ role: "user", content: "سؤال" })),
      }).success,
    ).toBe(false);
    expect(
      legalAskSchema.safeParse({
        question: "ما الخطوة التالية؟",
        conversation: [{ role: "assistant", content: "س".repeat(601) }],
      }).success,
    ).toBe(false);
    expect(
      legalAskSchema.safeParse({ question: "ما الخطوة التالية؟", cabinetId: "another-cabinet" })
        .success,
    ).toBe(false);
  });
});
