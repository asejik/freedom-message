import crypto from "crypto";
import { createClient } from "@/utils/supabase/server";
import { isMessagesAdmin } from "@/utils/supabase/admin";

export const TRANSCRIPTS_COOKIE_NAME = "messages_transcripts_auth";

/**
 * Returns the configured passcode for the private transcripts portal.
 */
export function getTranscriptsPasscode(): string {
  return (
    process.env.TRANSCRIPTS_ACCESS_PASSCODE?.trim() ||
    process.env.TRANSCRIPTS_ACCESS_KEY?.trim() ||
    ""
  );
}

/**
 * Validates a user-submitted passcode in constant time.
 */
export function validatePasscode(input: string): boolean {
  const target = getTranscriptsPasscode();
  if (!target || !input) return false;

  const a = Buffer.from(input.trim());
  const b = Buffer.from(target);

  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** How long a sign-in lasts: the browser cookie's max age and the server's limit. */
export const TRANSCRIPTS_SESSION_SECONDS = 30 * 24 * 60 * 60;

const TOKEN_VERSION = "v2";

function signExpiry(passcode: string, expiresAt: number): string {
  // The passcode is the HMAC key, so a cookie can't be forged or re-dated without it,
  // and changing the passcode still signs everyone out.
  return crypto.createHmac("sha256", passcode).update(`${TOKEN_VERSION}.${expiresAt}`).digest("hex");
}

/**
 * Creates the cookie value: "v2.<expiry in unix seconds>.<signature>".
 */
export function createTranscriptsSessionToken(passcode: string): string {
  const expiresAt = Math.floor(Date.now() / 1000) + TRANSCRIPTS_SESSION_SECONDS;
  return `${TOKEN_VERSION}.${expiresAt}.${signExpiry(passcode, expiresAt)}`;
}

/**
 * Accepts the cookie only if it was signed with the current passcode, hasn't expired,
 * and doesn't claim to last longer than one session.
 */
export function verifyTranscriptsSessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const passcode = getTranscriptsPasscode();
  if (!passcode) return false;

  const match = /^v2\.(\d{1,12})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return false;

  const expiresAt = Number(match[1]);
  const now = Math.floor(Date.now() / 1000);
  if (expiresAt <= now || expiresAt > now + TRANSCRIPTS_SESSION_SECONDS) return false;

  const a = Buffer.from(match[2]);
  const b = Buffer.from(signExpiry(passcode, expiresAt));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Extracts the cookie value from the request headers.
 */
export function extractTranscriptsCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${TRANSCRIPTS_COOKIE_NAME}=([^;]+)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null; // A malformed value (e.g. "%E0") counts as no cookie, not a crash
  }
}

/**
 * High-level access check for transcripts API routes:
 * Authorized if:
 * 1. Valid private transcripts session cookie is present, OR
 * 2. User is authenticated as a verified Messages administrator.
 */
export async function verifyTranscriptsAccess(
  request: Request
): Promise<{ authorized: boolean; reason?: string }> {
  // 1. Check unit session cookie
  const cookieVal = extractTranscriptsCookie(request);
  if (cookieVal && verifyTranscriptsSessionToken(cookieVal)) {
    return { authorized: true };
  }

  // 2. Fall back to check if request is from a logged-in admin
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user && isMessagesAdmin(user)) {
      return { authorized: true };
    }
  } catch {
    // Auth check error; fall through to unauthorized
  }

  return { authorized: false, reason: "Unauthorized: Invalid or missing transcripts passcode." };
}
