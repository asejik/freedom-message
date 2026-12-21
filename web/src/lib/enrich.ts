// Pure helpers for Admin Auto-Enrich (/api/admin/enrich), kept here so they can be unit tested.

/**
 * Groq's free tier accepts about 8,000 tokens a minute per model (about 30K characters with the
 * prompt and reply), so a whole sermon (median 66K characters) is refused. Instead of only the
 * first 15K characters, send evenly spaced excerpts that cover it from beginning to end.
 * On Groq's Dev tier this could be raised to send whole sermons.
 */
export const MAX_TRANSCRIPT_CHARS = 20_000;
const EXCERPTS = 8;
const GAP = "\n\n[…]\n\n";

/** The transcript text to send, or null when there is none: no transcript means no AI summary (P10-05). */
export function transcriptForEnrichment(transcript: unknown): string | null {
  if (typeof transcript !== "string" || !transcript.trim()) return null;
  const text = transcript.trim();
  if (text.length <= MAX_TRANSCRIPT_CHARS) return text;
  const size = Math.floor(MAX_TRANSCRIPT_CHARS / EXCERPTS);
  const step = (text.length - size) / (EXCERPTS - 1);
  return Array.from({ length: EXCERPTS }, (_, i) => text.slice(Math.round(i * step), Math.round(i * step) + size)).join(GAP);
}

export const ENRICH_SYSTEM_PROMPT = `You are a careful sermon archivist for a church audio library.
You are given the transcript of one sermon (long sermons come as excerpts from beginning to end, separated by […]). Describe only what the preacher actually says in it; never add teaching, stories or scriptures that are not in the transcript.
Return a valid JSON object with EXACTLY the following keys:
{
  "title": "A clear title for the sermon, taken from the message itself",
  "preacher": "The preacher's name if the transcript states it (e.g. Apostle Muyiwa Areo, Pastor Temitope Areo), otherwise null",
  "date_preached": "The date in YYYY-MM-DD format only if the transcript states it, otherwise null",
  "summary": "A 2-3 paragraph summary of the sermon's main message and teachings, covering the whole sermon from beginning to end (About this Sermon)",
  "tags": ["3 to 6 high-level thematic tags, e.g. Faith, Grace, Spiritual Authority, Purpose, Healing"],
  "key_verses": ["3 to 6 Bible references the preacher reads or names in this transcript, e.g. Ephesians 1:16-23. Never list a verse the preacher does not use; fewer is fine"],
  "prayer_focus": "A bulleted list of 3-6 prayer points drawn from the sermon, one per line, each starting with •"
}`;

export type Enrichment = {
  title: string | null;
  preacher: string | null;
  date_preached: string | null;
  summary: string | null;
  tags: string[];
  key_verses: string[];
  prayer_focus: string | null;
};

const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

const list = (value: unknown, maxItems: number, maxLength: number): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim().slice(0, maxLength)).slice(0, maxItems)
    : [];

/** Keeps only well-formed fields from the model's JSON reply; anything else is left empty for the admin to fill. */
export function parseEnrichment(reply: unknown): Enrichment {
  const r = reply !== null && typeof reply === "object" ? (reply as Record<string, unknown>) : {};
  const date = text(r.date_preached, 10);
  const points = list(r.prayer_focus, 8, 300);
  return {
    title: text(r.title, 200),
    preacher: text(r.preacher, 100),
    date_preached: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    summary: text(r.summary, 5000),
    tags: list(r.tags, 8, 60),
    key_verses: list(r.key_verses, 8, 80),
    prayer_focus: text(r.prayer_focus, 3000) ?? (points.length > 0 ? points.map((p) => `• ${p}`).join("\n") : null),
  };
}
