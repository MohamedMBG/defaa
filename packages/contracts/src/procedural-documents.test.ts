import { describe, expect, it } from "vitest";

import {
  PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR,
  PROCEDURAL_DOCUMENT_REQUEST_TYPES,
  proceduralDocumentRequestTypeSchema,
} from "./procedural-documents.js";

describe("unified procedural request types", () => {
  it("keeps the three Arabic-first choices stable", () => {
    expect(PROCEDURAL_DOCUMENT_REQUEST_TYPES).toEqual([
      "notification",
      "enforcement",
      "notification_and_enforcement",
    ]);
    expect(PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR).toEqual({
      notification: "طلب تبليغ",
      enforcement: "طلب تنفيذ",
      notification_and_enforcement: "طلب تبليغ وتنفيذ",
    });
  });

  it("rejects arbitrary request types at the contract boundary", () => {
    expect(proceduralDocumentRequestTypeSchema.safeParse("notification").success).toBe(true);
    expect(proceduralDocumentRequestTypeSchema.safeParse("service").success).toBe(false);
  });
});
