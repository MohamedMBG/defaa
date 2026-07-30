import { describe, expect, it } from "vitest";
import { z } from "zod";
import { formatEnvIssues, validateRuntimeEnv } from "./index.js";

describe("validateRuntimeEnv", () => {
  it("applies safe local defaults", () => {
    const env = validateRuntimeEnv({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.API_PORT).toBe(3001);
    expect(env.WORKER_HEALTH_PORT).toBe(3002);
  });

  it("rejects invalid dependency URLs", () => {
    expect(() => validateRuntimeEnv({ DATABASE_URL: "not-a-url" })).toThrow(z.ZodError);
  });

  it("formats validation issues without exposing raw environment dumps", () => {
    const result = runtimeFailure({ REDIS_URL: "redis-local" });

    expect(result).toContain("REDIS_URL");
    expect(result).not.toContain("DATABASE_URL");
  });
});

function runtimeFailure(input: NodeJS.ProcessEnv) {
  try {
    validateRuntimeEnv(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return formatEnvIssues(error);
    }
  }

  throw new Error("Expected validation failure");
}
