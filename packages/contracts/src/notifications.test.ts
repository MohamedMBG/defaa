import { describe, expect, it } from "vitest";

import { dossierNoteCreateSchema, notificationReadSchema } from "./notifications.js";

describe("notification contracts", () => {
  it("requires non-empty dossier note text", () => {
    expect(dossierNoteCreateSchema.safeParse({ text: "  " }).success).toBe(false);
    expect(dossierNoteCreateSchema.parse({ text: "  ملاحظة داخلية  " })).toEqual({
      text: "ملاحظة داخلية",
    });
  });

  it("defaults a notification update to read", () => {
    expect(notificationReadSchema.parse({})).toEqual({ read: true });
  });
});
