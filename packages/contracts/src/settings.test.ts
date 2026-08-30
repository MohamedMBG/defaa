import { describe, expect, it } from "vitest";

import { cabinetSettingsUpdateSchema } from "./settings.js";

describe("cabinetSettingsUpdateSchema", () => {
  it("accepts cabinet identity and member notification preferences", () => {
    expect(
      cabinetSettingsUpdateSchema.parse({
        name: "مكتب موكل",
        address: "الدار البيضاء",
        ice: "001234567000089",
        timezone: "Africa/Casablanca",
        notifEmail: true,
        notifDeadline: false,
        notifAssignment: true,
      }),
    ).toMatchObject({ name: "مكتب موكل", notifDeadline: false });
  });

  it("rejects unknown fields", () => {
    expect(
      cabinetSettingsUpdateSchema.safeParse({
        name: "مكتب",
        address: "",
        ice: "",
        timezone: "Africa/Casablanca",
        notifEmail: true,
        notifDeadline: true,
        notifAssignment: false,
        cabinetId: "leak",
      }).success,
    ).toBe(false);
  });
});
