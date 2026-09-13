import { describe, expect, it } from "vitest";

import { enforcementFileCreateSchema, enforcementFileUpdateSchema } from "./enforcement-files.js";

const ids = {
  dossierId: "11111111-1111-4111-8111-111111111111",
  clientId: "22222222-2222-4222-8222-222222222222",
  debtorPartyId: "33333333-3333-4333-8333-333333333333",
};

describe("enforcement file contracts", () => {
  it("requires the originating dossier, client, debtor, and judgment", () => {
    const result = enforcementFileCreateSchema.safeParse({
      ...ids,
      court: "المحكمة التجارية بالدار البيضاء",
      judgmentReference: "2026/123",
      judgmentDate: "2026-01-15",
      subject: "تنفيذ الحكم",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.steps).toEqual([]);
  });

  it("rejects negative execution amounts and empty updates", () => {
    expect(
      enforcementFileCreateSchema.safeParse({
        ...ids,
        court: "المحكمة",
        judgmentReference: "1",
        judgmentDate: "2026-01-15",
        subject: "تنفيذ",
        amountMad: -1,
      }).success,
    ).toBe(false);
    expect(enforcementFileUpdateSchema.safeParse({}).success).toBe(false);
  });
});
