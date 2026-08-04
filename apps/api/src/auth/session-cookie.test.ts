import { describe, expect, it } from "vitest";

import { createSessionToken, readSessionToken } from "./session-cookie.js";

const SECRET = "test-session-secret-at-least-32-chars-long";
const now = 1_000_000;

describe("session cookie", () => {
  it("round-trips an authentic, unexpired token", () => {
    const token = createSessionToken({ sid: "sess-1", exp: now + 3600 }, SECRET);

    expect(readSessionToken(token, SECRET, now)).toEqual({ sid: "sess-1", exp: now + 3600 });
  });

  it("rejects an expired token", () => {
    const token = createSessionToken({ sid: "sess-1", exp: now - 1 }, SECRET);

    expect(readSessionToken(token, SECRET, now)).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const token = createSessionToken({ sid: "sess-1", exp: now + 3600 }, SECRET);

    expect(readSessionToken(token, "another-secret-at-least-32-chars-long", now)).toBeNull();
  });

  it("rejects a tampered payload", () => {
    const token = createSessionToken({ sid: "sess-1", exp: now + 3600 }, SECRET);
    const forged = Buffer.from(JSON.stringify({ sid: "admin", exp: now + 3600 }), "utf8").toString(
      "base64url",
    );
    const tampered = `${forged}.${token.split(".")[1]}`;

    expect(readSessionToken(tampered, SECRET, now)).toBeNull();
  });

  it("rejects malformed input", () => {
    expect(readSessionToken("", SECRET, now)).toBeNull();
    expect(readSessionToken("no-dot", SECRET, now)).toBeNull();
    expect(readSessionToken("a.b.c", SECRET, now)).toBeNull();
    expect(readSessionToken("not-base64.sig", SECRET, now)).toBeNull();
  });
});
