import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { LicenseController } from "./license.controller.js";
import type { LicenseService } from "./license.service.js";
import { REQUIRE_PERMISSION } from "../permissions.guard.js";

describe("licence API contract", () => {
  it("requires cabinet management permission for activation", () => {
    expect(Reflect.getMetadata(REQUIRE_PERMISSION, LicenseController.prototype.activate)).toBe(
      "cabinet.manage",
    );
  });
  it("does not expose cabinet status without an active session", () => {
    const status = vi.fn();
    const controller = new LicenseController({ status } as unknown as LicenseService);
    expect(() => controller.get({})).toThrow();
    expect(status).not.toHaveBeenCalled();
  });
  it("rejects oversized tokens and body-supplied cabinet identifiers", () => {
    const activate = vi.fn();
    const controller = new LicenseController({ activate } as unknown as LicenseService);
    for (const body of [{ token: "x".repeat(4097) }, { token: "key", cabinetId: "other" }])
      expect(() => controller.activate({}, body)).toThrow();
    expect(activate).not.toHaveBeenCalled();
  });
});
