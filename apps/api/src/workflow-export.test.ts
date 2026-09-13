import { describe, expect, it } from "vitest";

import { renderWorkflowPdf, renderWorkflowWord } from "./workflow-export.js";

const data = {
  title: "ملف التنفيذ",
  clientName: "موكل تجريبي",
  otherPartyLabel: "المنفذ ضده",
  otherPartyName: "طرف تجريبي",
  court: "محكمة تجريبية",
  subject: "تنفيذ حكم",
  referenceLabel: "مرجع الحكم",
  reference: "2026/1",
  dateLabel: "تاريخ الحكم",
  date: new Date("2026-01-15T00:00:00.000Z"),
  amount: 1200,
  steps: [{ label: "إيداع الطلب", status: "PENDING", dueAt: null }],
};

describe("workflow exports", () => {
  it("renders a UTF-8 RTL Word-compatible document", () => {
    const output = renderWorkflowWord(data).toString("utf8");
    expect(output).toContain('dir="rtl"');
    expect(output).toContain("ملف التنفيذ");
  });
  it("renders an Arabic-font PDF document", async () => {
    const output = await renderWorkflowPdf(data);
    expect(output.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(output.byteLength).toBeGreaterThan(10_000);
    expect(output.toString("latin1")).toContain("Amiri");
  });
});
