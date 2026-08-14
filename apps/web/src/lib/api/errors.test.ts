import { describe, expect, it } from "vitest";
import {
  ApiError,
  apiErrorFromNetworkFailure,
  apiErrorFromResponse,
  messageKeyFor,
} from "./errors";

function problemResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const validProblem = {
  type: "https://dossier-calm.invalid/problems/validation-failed",
  title: "Validation failed",
  status: 422,
  code: "VALIDATION_FAILED",
  detail: "One or more fields are invalid.",
  requestId: "req-123",
  errors: [{ field: "email", code: "INVALID_FORMAT", messageKey: "party.field.email" }],
};

describe("apiErrorFromResponse", () => {
  it("parses a well-formed problem-details body into an ApiError", async () => {
    const error = await apiErrorFromResponse(problemResponse(422, validProblem));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(error.requestId).toBe("req-123");
    expect(error.fieldErrors).toEqual(validProblem.errors);
    expect(error.detail).toBe("One or more fields are invalid.");
  });

  it("never exposes detail as the rendered message", async () => {
    const error = await apiErrorFromResponse(problemResponse(422, validProblem));
    expect(messageKeyFor(error)).not.toContain(error.detail);
  });

  it("falls back to a safe typed error on non-JSON bodies", async () => {
    const response = new Response("<html>not json</html>", { status: 500 });
    const error = await apiErrorFromResponse(response);
    expect(error.code).toBe("MALFORMED_RESPONSE");
    expect(error.status).toBe(500);
  });

  it("falls back to a safe typed error when the body doesn't match the contract", async () => {
    const error = await apiErrorFromResponse(problemResponse(400, { foo: "bar" }));
    expect(error.code).toBe("MALFORMED_RESPONSE");
  });
});

describe("apiErrorFromNetworkFailure", () => {
  it("produces a typed network error", () => {
    const error = apiErrorFromNetworkFailure();
    expect(error.code).toBe("NETWORK_FAILURE");
    expect(error.status).toBe(0);
  });
});

describe("messageKeyFor", () => {
  it.each([
    ["AUTHENTICATION_REQUIRED", "api.error.authenticationRequired"],
    ["AUTHORIZATION_DENIED", "api.error.authorizationDenied"],
    ["RESOURCE_NOT_FOUND", "api.error.notFound"],
    ["CONFLICT", "api.error.conflict"],
    ["VALIDATION_FAILED", "api.error.validation"],
    ["NETWORK_FAILURE", "api.error.network"],
    ["MALFORMED_RESPONSE", "api.error.network"],
  ])("maps code %s to %s", (code, key) => {
    const error = new ApiError({ status: 500, code, detail: "x" });
    expect(messageKeyFor(error)).toBe(key);
  });
});
