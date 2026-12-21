import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { isMessagesAdmin } from '@/utils/supabase/admin';
import Groq from 'groq-sdk';
import { getErrorMessage } from "@/lib/utils";
import { id3TagSize, parseId3 } from "@/lib/id3";
import { detectImageMime } from "@/lib/images";
import { ENRICH_SYSTEM_PROMPT, parseEnrichment, transcriptForEnrichment } from "@/lib/enrich";

const GROQ_TIMEOUT_MS = 45_000; // enrichment sends up to 20k characters of transcript

// SDK defaults are a 60 s timeout and 2 retries per call, so a slow Groq could hold a
// request for minutes. Every Groq step here is best-effort, so fail fast instead.
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
  timeout: GROQ_TIMEOUT_MS,
  maxRetries: 1,
});

// Primary and fallback models, all listed on Groq on 2026-12-21. Each has its own per-minute
// token allowance, so a fallback also helps when Ask AI has just used up gpt-oss-120b's.
const GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b"
];

/**
 * Validates that an audio URL is a valid public HTTP/HTTPS URL and not an internal/private address (SSRF mitigation).
 */
function isSafePublicUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    
    // Block localhost and loopback
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') return false;
    // Block cloud metadata (AWS, GCP, Azure) and private networks (RFC 1918 / RFC 3927)
    if (host.startsWith('169.254.') || host.startsWith('10.') || host.startsWith('192.168.')) return false;
    if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)) return false;
    
    return true;
  } catch {
    return false;
  }
}

/** True for https?://archive.org or any *.archive.org host (where all sermon audio lives). */
function isArchiveOrgUrl(urlString: string): boolean {
  try {
    const { protocol, hostname } = new URL(urlString);
    const host = hostname.toLowerCase();
    return ['http:', 'https:'].includes(protocol) && (host === 'archive.org' || host.endsWith('.archive.org'));
  } catch {
    return false;
  }
}

const AUDIO_FETCH_TIMEOUT_MS = 20_000;
const FIRST_CHUNK_BYTES = 256 * 1024; // enough for the text tags of any file
// The cover is sent back to the browser as base64 inside the JSON response, and
// Vercel caps a response at 4.5 MB, so larger tags are not downloaded in full.
const MAX_TAG_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/**
 * Fetches a byte range, following redirects by hand so that every hop is checked
 * to still be on archive.org (archive.org/download/... redirects to a storage node).
 */
async function fetchArchiveRange(url: string, from: number, to: number): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isArchiveOrgUrl(current)) throw new Error("The audio link redirected away from archive.org.");
    const res = await fetch(current, {
      headers: { Range: `bytes=${from}-${to}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(AUDIO_FETCH_TIMEOUT_MS),
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      current = new URL(location, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`Audio download failed (HTTP ${res.status}).`);
    return res;
  }
  throw new Error("The audio link redirected too many times.");
}

/** Reads at most `limit` bytes of a response, then stops the download. */
async function readBytes(res: Response, limit: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (received < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
  }
  await reader.cancel();
  return Buffer.concat(chunks).subarray(0, limit);
}

/**
 * Downloads only the ID3 tag at the start of an archive.org MP3 (not the audio)
 * and returns its text fields plus the embedded cover image, if any.
 */
async function readAudioTags(audioUrl: string) {
  const firstRes = await fetchArchiveRange(audioUrl, 0, FIRST_CHUNK_BYTES - 1);
  let bytes = await readBytes(firstRes, FIRST_CHUNK_BYTES);

  const tagSize = id3TagSize(bytes);
  if (tagSize === null) {
    return { tag: null, image: null, note: "This audio file has no embedded details or artwork (no ID3 tag)." };
  }

  let note: string | null = null;
  if (tagSize > bytes.length) {
    if (tagSize > MAX_TAG_BYTES) {
      note = "The embedded artwork is too large to extract automatically. Please upload it instead.";
    } else if (firstRes.status === 206) {
      const restRes = await fetchArchiveRange(audioUrl, bytes.length, tagSize - 1);
      if (restRes.status === 206) {
        bytes = Buffer.concat([bytes, await readBytes(restRes, tagSize - bytes.length)]);
      } else {
        await restRes.body?.cancel();
      }
    }
  }

  const tag = parseId3(bytes);
  const mime = tag.picture ? detectImageMime(tag.picture) : null;
  const image = tag.picture && mime ? { mime, base64: tag.picture.toString('base64') } : null;
  if (!image && !note) {
    note = tag.picture
      ? "The embedded artwork is in a format that can't be used (only JPEG, PNG and WebP)."
      : "No embedded artwork was found in this audio file.";
  }
  return { tag, image, note };
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // 1. Verify Authentication
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isMessagesAdmin(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const { audio_url, transcript_text, title: inputTitle } = body;

    if (!audio_url && !transcript_text && !inputTitle) {
      return NextResponse.json({ error: "Please provide an audio URL, transcript, or title to enrich." }, { status: 400 });
    }

    if (audio_url && typeof audio_url === 'string' && !isSafePublicUrl(audio_url.trim())) {
      return NextResponse.json({ error: "Invalid audio URL. Only public HTTP/HTTPS URLs are allowed." }, { status: 400 });
    }

    const result: {
      title?: string | null;
      preacher?: string | null;
      series?: string | null;
      date_preached?: string | null;
      /** Cover found inside the MP3; the form compresses and uploads it. */
      artwork_image?: { mime: string; base64: string } | null;
      ai_summary?: string | null;
      ai_tags?: string[];
      key_verses?: string[];
      prayer_focus?: string | null;
      audio_error?: string | null;
      ai_error?: string | null;
      /** Why no summary was written, shown to the admin. */
      ai_note?: string | null;
    } = {
      title: inputTitle || null,
      preacher: null,
      series: null,
      date_preached: null,
      artwork_image: null,
      ai_summary: null,
      ai_tags: [],
      key_verses: [],
      prayer_focus: null,
    };

    // 2. Audio Metadata & Artwork Extraction (if audio_url provided)
    //    The tag is downloaded server-side, so only allow the host the library
    //    actually uses rather than any "public-looking" URL.
    if (audio_url && audio_url.trim() && !isArchiveOrgUrl(audio_url.trim())) {
      result.audio_error = "Automatic audio details are only read from archive.org links.";
    } else if (audio_url && audio_url.trim()) {
      try {
        const { tag, image, note } = await readAudioTags(audio_url.trim());
        if (tag) {
          if (tag.title && !result.title) result.title = tag.title;
          if (tag.artist) result.preacher = tag.artist;
          if (tag.album) result.series = tag.album;
          if (tag.date) {
            // Tags hold "2024", "2024-05" or a full timestamp; the form needs YYYY-MM-DD.
            const [, year, month, day] = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(tag.date) ?? [];
            if (year) result.date_preached = `${year}-${month ?? '01'}-${day ?? '01'}`;
          }
        }
        result.artwork_image = image;
        if (note) result.audio_error = note;
      } catch (audioErr) {
        console.warn("[ENRICH API] Audio extraction note:", getErrorMessage(audioErr));
        result.audio_error = getErrorMessage(audioErr) || "Audio metadata extraction skipped or failed";
      }
    }

    // 3. AI Enrichment with Groq, only from a transcript: a title alone would make the model
    //    invent a summary of a sermon it never heard (P10-05)
    const effectiveTitle = result.title || inputTitle || "";
    const textForAnalysis = transcriptForEnrichment(transcript_text);

    if (!textForAnalysis) {
      result.ai_note = "Add a transcript to generate the summary, prayer focus, tags and key verses.";
    } else if (process.env.GROQ_API_KEY) {
      let aiSuccess = false;

      for (const model of GROQ_MODELS) {
        try {
          const completion = await groq.chat.completions.create({
            model,
            messages: [
              { role: "system", content: ENRICH_SYSTEM_PROMPT },
              { role: "user", content: `Sermon Title (if known): ${effectiveTitle || "Unknown"}\n\nTranscript:\n${textForAnalysis}` }
            ],
            temperature: 0.3,
            response_format: { type: "json_object" }
          });

          // Only well-formed fields are used; anything odd is left empty for the admin
          const parsedAI = parseEnrichment(JSON.parse(completion.choices[0]?.message?.content || '{}'));

          if (parsedAI.title && !result.title) result.title = parsedAI.title;
          if (parsedAI.preacher && !result.preacher) result.preacher = parsedAI.preacher;
          if (parsedAI.date_preached && !result.date_preached) result.date_preached = parsedAI.date_preached;
          result.ai_summary = parsedAI.summary;
          result.ai_tags = parsedAI.tags;
          result.key_verses = parsedAI.key_verses;
          result.prayer_focus = parsedAI.prayer_focus;

          aiSuccess = true;
          result.ai_error = null;
          break; // Successfully enriched with current model
        } catch (aiErr) {
          console.warn(`[ENRICH API] Model ${model} failed, trying next fallback:`, getErrorMessage(aiErr));
          result.ai_error = getErrorMessage(aiErr);
        }
      }

      if (!aiSuccess) {
        console.error("[ENRICH API] All Groq models failed:", result.ai_error);
      }
    }

    return NextResponse.json({ data: result });

  } catch (error) {
    console.error("[ENRICH API] Server error:", error);
    return NextResponse.json(
      { error: getErrorMessage(error) || "Internal server error during enrichment" },
      { status: 500 }
    );
  }
}
