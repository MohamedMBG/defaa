import { describe, expect, it } from "vitest";

import {
  notificationFileCreateSchema,
  notificationFileUpdateSchema,
  notificationStepUpdateSchema,
} from "./notification-files.js";

const ids = {
  dossierId: "11111111-1111-4111-8111-111111111111",
  clientId: "22222222-2222-4222-8222-222222222222",
  partyToNotifyId: "33333333-3333-4333-8333-333333333333",
};

describe("notification file contracts", () => {
  it("accepts a minimal internal notification workflow", () => {
    const parsed = notificationFileCreateSchema.parse({
      ...ids,
      address: "شارع الحسن الثاني، الرباط",
      type: "JUDICIAL",
      subject: "تبليغ الحكم",
      court: "المحكمة الابتدائية بالرباط",
    });
    expect(parsed.steps).toEqual([]);
  });

  it("rejects an empty update and unknown fields", () => {
    expect(notificationFileUpdateSchema.safeParse({}).success).toBe(false);
    expect(notificationFileUpdateSchema.safeParse({ status: "DRAFT", extra: true }).success).toBe(
      false,
    );
  });

  it("allows clearing a step date and notes", () => {
    expect(notificationStepUpdateSchema.parse({ dueAt: null, notes: null })).toEqual({
      dueAt: null,
      notes: null,
    });
  });
});
