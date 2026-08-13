import { describe, expect, it } from "vitest";
import { authErrorMessageKey } from "./auth-errors";

describe("authErrorMessageKey", () => {
  it("returns null when no auth_error is present", () => {
    expect(authErrorMessageKey(null)).toBeNull();
  });

  it("maps known reasons to their dedicated i18n key", () => {
    expect(authErrorMessageKey("PROVIDER_ERROR")).toBe("auth.error.providerError");
    expect(authErrorMessageKey("NO_ACTIVE_MEMBERSHIP")).toBe("auth.error.noMembership");
  });

  it("maps other known OIDC failure reasons to the generic login-failed key", () => {
    for (const reason of ["EXPIRED", "STATE_MISMATCH", "MISSING_CODE", "NONCE_MISMATCH"]) {
      expect(authErrorMessageKey(reason)).toBe("auth.error.loginFailed");
    }
  });

  it("maps an unrecognized value to the generic unknown key rather than echoing it", () => {
    const key = authErrorMessageKey("<script>alert(1)</script>");
    expect(key).toBe("auth.error.unknown");
    expect(key).not.toContain("<script>");
  });
});
