import { describe, expect, it } from "vitest";

describe("worker bootstrap", () => {
  it("uses a dedicated worker health port by default", async () => {
    const { validateRuntimeEnv } = await import("@defaa/config");

    expect(validateRuntimeEnv({}).WORKER_HEALTH_PORT).toBe(3002);
  });
});
