import type { User } from "@supabase/supabase-js";
import { getServiceClient } from "@/lib/server/service-client";
import { getErrorMessage } from "@/lib/utils";
import { createAttemptLimiter } from "@/lib/server/rate-limit";

// Writes to the messages_admin_log / messages_error_log tables. Logging must never
// break the request it describes, so every failure here is swallowed (and printed
// to the server log). Until the 2026-10-03_4 migration runs, inserts simply fail.

const clip = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : null);

/** Path without the query string (queries can contain what visitors typed into search). */
export function pathOnly(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  const path = pathOrUrl.startsWith("http") ? new URL(pathOrUrl).pathname : pathOrUrl.split("?")[0];
  return clip(path, 300);
}

/** Records one admin action in the append-only audit log. */
export async function logAdminAction(
  user: User,
  action: string,
  target: { type: string; id?: string | null } | null,
  details: Record<string, unknown> = {}
): Promise<void> {
  try {
    const db = getServiceClient();
    if (!db) return;
    const { error } = await db.from("messages_admin_log").insert({
      actor_id: user.id,
      actor_email: user.email ?? null,
      action: action.slice(0, 64),
      target_type: target?.type ?? null,
      target_id: clip(target?.id ?? null, 200),
      details,
    });
    if (error) console.error("[ADMIN LOG] not recorded:", error.message);
  } catch (err) {
    console.error("[ADMIN LOG] not recorded:", getErrorMessage(err));
  }
}

const ERROR_RETENTION_DAYS = 90;

// At most 30 reports a minute per server instance, so a bot that triggers an error in a
// loop can't fill the shared database. Extra reports in that minute go to the server log only.
const ERROR_LOG_LIMIT_PER_MINUTE = 30;
const errorLogLimiter = createAttemptLimiter(ERROR_LOG_LIMIT_PER_MINUTE, 60_000);

/** Records an error in messages_error_log, occasionally pruning reports older than 90 days. */
export async function recordError(entry: {
  source: "server" | "browser";
  error: unknown;
  path?: string | null;
  context?: string | null;
  userAgent?: string | null;
  stack?: string | null;
  digest?: string | null;
}): Promise<void> {
  try {
    if (errorLogLimiter.isBlocked("all")) {
      console.error("[ERROR LOG] limit reached, not recorded:", getErrorMessage(entry.error));
      return;
    }
    errorLogLimiter.record("all");
    const db = getServiceClient();
    if (!db) return;
    const stack = entry.stack ?? (entry.error instanceof Error ? entry.error.stack ?? null : null);
    const { error } = await db.from("messages_error_log").insert({
      source: entry.source,
      message: clip(getErrorMessage(entry.error), 1000) ?? "Unknown error",
      digest: clip(entry.digest ?? null, 100),
      path: pathOnly(entry.path),
      context: clip(entry.context ?? null, 200),
      user_agent: clip(entry.userAgent ?? null, 300),
      stack: clip(stack, 4000),
    });
    if (error) {
      console.error("[ERROR LOG] not recorded:", error.message);
      return;
    }
    // Reports older than 90 days are deleted daily by the keep-alive GitHub Action
    // (database function messages_prune_error_log). This prune, on roughly 1 insert in 20,
    // is a backup in case that job stops.
    if (Math.random() < 0.05) {
      const cutoff = new Date(Date.now() - ERROR_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
      await db.from("messages_error_log").delete().lt("created_at", cutoff);
    }
  } catch (err) {
    console.error("[ERROR LOG] not recorded:", getErrorMessage(err));
  }
}
