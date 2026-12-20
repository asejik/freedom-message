import crypto from "crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  validatePasscode,
  getTranscriptsPasscode,
  createTranscriptsSessionToken,
  verifyTranscriptsSessionToken,
  extractTranscriptsCookie,
  verifyTranscriptsAccess,
  TRANSCRIPTS_COOKIE_NAME,
} from "./transcripts-auth";

describe("transcripts-auth", () => {
  const originalPasscode = process.env.TRANSCRIPTS_ACCESS_PASSCODE;
  const originalKey = process.env.TRANSCRIPTS_ACCESS_KEY;

  beforeEach(() => {
    delete process.env.TRANSCRIPTS_ACCESS_KEY;
    process.env.TRANSCRIPTS_ACCESS_PASSCODE = "unit-test-passcode-123";
  });

  afterEach(() => {
    process.env.TRANSCRIPTS_ACCESS_PASSCODE = originalPasscode;
    process.env.TRANSCRIPTS_ACCESS_KEY = originalKey;
  });

  it("retrieves passcode from env or fallback key", () => {
    expect(getTranscriptsPasscode()).toBe("unit-test-passcode-123");

    delete process.env.TRANSCRIPTS_ACCESS_PASSCODE;
    process.env.TRANSCRIPTS_ACCESS_KEY = "fallback-key-456";
    expect(getTranscriptsPasscode()).toBe("fallback-key-456");

    delete process.env.TRANSCRIPTS_ACCESS_KEY;
    expect(getTranscriptsPasscode()).toBe("");
  });

  it("validates passcode correctly and rejects incorrect or empty input", () => {
    expect(validatePasscode("unit-test-passcode-123")).toBe(true);
    expect(validatePasscode("  unit-test-passcode-123  ")).toBe(true);
    expect(validatePasscode("wrong-code")).toBe(false);
    expect(validatePasscode("")).toBe(false);

    delete process.env.TRANSCRIPTS_ACCESS_PASSCODE;
    expect(validatePasscode("unit-test-passcode-123")).toBe(false);
  });

  it("creates and verifies HMAC session tokens", () => {
    const token = createTranscriptsSessionToken("unit-test-passcode-123");
    expect(token).toMatch(/^v2\.\d+\.[0-9a-f]{64}$/); // version.expiry.sha256 hex

    expect(verifyTranscriptsSessionToken(token)).toBe(true);
    expect(verifyTranscriptsSessionToken("invalid-token")).toBe(false);
    expect(verifyTranscriptsSessionToken(null)).toBe(false);
    expect(verifyTranscriptsSessionToken(undefined)).toBe(false);

    // If passcode in env changes, previous tokens are invalidated
    process.env.TRANSCRIPTS_ACCESS_PASSCODE = "new-different-passcode";
    expect(verifyTranscriptsSessionToken(token)).toBe(false);
  });

  describe("session expiry", () => {
    const DAY = 24 * 60 * 60 * 1000;

    afterEach(() => {
      vi.useRealTimers();
    });

    it("a fresh sign-in works for 30 days and is refused one second later", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
      const token = createTranscriptsSessionToken("unit-test-passcode-123");

      vi.setSystemTime(new Date("2027-01-31T11:59:59Z"));
      expect(verifyTranscriptsSessionToken(token)).toBe(true);

      vi.setSystemTime(new Date("2027-01-31T12:00:01Z"));
      expect(verifyTranscriptsSessionToken(token)).toBe(false);
    });

    it("refuses the old fixed-value cookie that never expired", () => {
      const oldStyle = crypto
        .createHmac("sha256", "messages_transcripts_portal_salt_v1")
        .update("unit-test-passcode-123")
        .digest("hex");
      expect(verifyTranscriptsSessionToken(oldStyle)).toBe(false);
    });

    it("refuses a cookie whose expiry date was edited", () => {
      const token = createTranscriptsSessionToken("unit-test-passcode-123");
      const [version, expiry, signature] = token.split(".");
      // An earlier date stays inside the 30-day window, so only the signature can refuse it
      const edited = `${version}.${Number(expiry) - 60}.${signature}`;
      expect(verifyTranscriptsSessionToken(edited)).toBe(false);
    });

    it("refuses a correctly signed cookie dated more than 30 days ahead", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-03-01T00:00:00Z"));
      const farFuture = createTranscriptsSessionToken("unit-test-passcode-123");
      vi.setSystemTime(new Date(Date.parse("2027-03-01T00:00:00Z") - 31 * DAY));
      expect(verifyTranscriptsSessionToken(farFuture)).toBe(false);
    });

    it("refuses malformed values", () => {
      for (const bad of ["v2", "v2..", "v2.abc.def", "v2.1.2.3", ".", "v2.99999999999.zz"]) {
        expect(verifyTranscriptsSessionToken(bad)).toBe(false);
      }
    });

    it("gives two sign-ins at different times different values", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
      const first = createTranscriptsSessionToken("unit-test-passcode-123");
      vi.setSystemTime(new Date("2027-01-01T12:00:05Z"));
      const second = createTranscriptsSessionToken("unit-test-passcode-123");
      expect(first).not.toBe(second);
    });
  });

  it("extracts transcripts cookie from Request header", () => {
    const validReq = new Request("http://localhost/api/transcripts", {
      headers: {
        cookie: `some_other=1; ${TRANSCRIPTS_COOKIE_NAME}=test_token_val; another=2`,
      },
    });
    expect(extractTranscriptsCookie(validReq)).toBe("test_token_val");

    const emptyReq = new Request("http://localhost/api/transcripts");
    expect(extractTranscriptsCookie(emptyReq)).toBe(null);
  });

  it("verifies transcripts access via cookie", async () => {
    const token = createTranscriptsSessionToken("unit-test-passcode-123");
    const authedReq = new Request("http://localhost/api/transcripts", {
      headers: {
        cookie: `${TRANSCRIPTS_COOKIE_NAME}=${token}`,
      },
    });

    const authedResult = await verifyTranscriptsAccess(authedReq);
    expect(authedResult.authorized).toBe(true);

    const unauthedReq = new Request("http://localhost/api/transcripts");
    const unauthedResult = await verifyTranscriptsAccess(unauthedReq);
    expect(unauthedResult.authorized).toBe(false);
    expect(unauthedResult.reason).toContain("Unauthorized");
  });
});
