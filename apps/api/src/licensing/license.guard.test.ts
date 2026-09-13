import { describe, expect, it, vi } from "vitest";
import type { ExecutionContext } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import { LicenseGuard } from "./license.guard.js";
import type { LicenseService } from "./license.service.js";

function fixture(canWrite = false, recovery = false) {
  const status = vi.fn().mockResolvedValue({ canWrite });
  const guard = new LicenseGuard(
    { getAllAndOverride: () => recovery } as unknown as Reflector,
    { status } as unknown as LicenseService,
  );
  const context = (method: string, cabinetId: string | undefined = "cabinet-a") =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ method, cabinetId, requestId: "test" }) }),
      getHandler: () => () => {},
      getClass: () => class {},
    }) as unknown as ExecutionContext;
  return { guard, status, context };
}
describe("global licence enforcement", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"])("blocks unlicensed %s requests", async (method) => {
    const { guard, context, status } = fixture();
    await expect(guard.canActivate(context(method))).rejects.toMatchObject({
      problem: { status: 403, code: "LICENSE_REQUIRED" },
    });
    expect(status).toHaveBeenCalledWith("cabinet-a");
  });
  it.each(["GET", "HEAD", "OPTIONS"])("preserves %s access to existing records", async (method) => {
    const { guard, context, status } = fixture();
    await expect(guard.canActivate(context(method))).resolves.toBe(true);
    expect(status).not.toHaveBeenCalled();
  });
  it("allows licensed writes and recovery endpoints", async () => {
    for (const setup of [fixture(true), fixture(false, true)])
      await expect(setup.guard.canActivate(setup.context("POST"))).resolves.toBe(true);
  });
  it("fails closed when licence storage is unavailable", async () => {
    const { guard, context, status } = fixture();
    status.mockRejectedValue(new Error("unavailable"));
    await expect(guard.canActivate(context("POST"))).rejects.toThrow("unavailable");
  });
});
