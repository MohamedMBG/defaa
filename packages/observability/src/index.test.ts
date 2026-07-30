import { describe, expect, it } from "vitest";
import { redactObject } from "./index.js";

describe("redactObject", () => {
  it("redacts sensitive legal, identity, and credential fields", () => {
    const redacted = redactObject({
      requestId: "req_123",
      accessToken: "secret-token",
      client: {
        email: "client@example.invalid",
        phone: "+212600000000",
        confidentialNote: "private legal note",
      },
      dossierRef: "CIV-2026-0135",
    });

    expect(redacted).toEqual({
      requestId: "req_123",
      accessToken: "[REDACTED]",
      client: {
        email: "[REDACTED]",
        phone: "[REDACTED]",
        confidentialNote: "[REDACTED]",
      },
      dossierRef: "CIV-2026-0135",
    });
  });
});
