import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
  it("returns API liveness without dependency checks", async () => {
    const controller = new HealthController();

    await expect(controller.live()).toMatchObject({ status: "ok", service: "api" });
  });
});
