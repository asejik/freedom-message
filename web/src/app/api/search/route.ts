import { NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { supabase, SERMON_CARD_SELECT } from '@/lib/supabase';
import type { SermonWithRelations } from '@/types/database';
import { topicWords, rankSermons, resolvePreacher, groundAnswer, nicknameIn, removeNickname } from '@/lib/search';
import { recordError } from '@/lib/server/logs';
import { askFirstAvailableModel } from '@/lib/ai-fallback';

const GROQ_TIMEOUT_MS = 15_000;

// SDK defaults are a 60 s timeout and 2 retries per call, so a slow Groq could hold a
// request for minutes. Every Groq step here is best-effort, so fail fast instead.
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
  timeout: GROQ_TIMEOUT_MS,
  maxRetries: 1,
});

// ── In-memory LRU intent cache (avoids redundant Groq calls for repeated queries) ──
const INTENT_CACHE_MAX = 100;
const INTENT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const intentCache = new Map<string, { intent: { topic: string; preacher: string | null }; ts: number }>();

function getCachedIntent(key: string) {
  const entry = intentCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > INTENT_CACHE_TTL_MS) {
    intentCache.delete(key);
    return null;
  }
  return entry.intent;
}

function setCachedIntent(key: string, intent: { topic: string; preacher: string | null }) {
  // Evict oldest if at capacity
  if (intentCache.size >= INTENT_CACHE_MAX) {
    const oldest = intentCache.keys().next().value;
    if (oldest !== undefined) intentCache.delete(oldest);
  }
  intentCache.set(key, { intent, ts: Date.now() });
}

// ── In-memory Rate Limiter (30 requests/min per IP) ──
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 30;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  // Periodic cleanup if map grows
  if (rateLimitMap.size > 1000) {
    for (const [k, v] of rateLimitMap.entries()) {
      if (now > v.resetTime) rateLimitMap.delete(k);
    }
  }

  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return true;
  }

  entry.count += 1;
  return false;
}

const MAX_QUERY_LENGTH = 200;

/** A search candidate: the card fields plus the summary used for scoring and the AI answer. */
type SearchRow = Pick<
  SermonWithRelations,
  'id' | 'title' | 'date_preached' | 'audio_url' | 'artwork_url' | 'preacher_id' | 'series_id' | 'preachers' | 'series'
> & { ai_summary?: string | null };

/**
 * Full-text search over sermon titles, AI summaries and transcripts using the
 * `search_sermons_ranked` database function (indexed; returns ids best-first).
 * Returns null when the function is unavailable so the caller can fall back.
 */
async function searchByFullText(topic: string, preacher: string | null, select: string): Promise<SearchRow[] | null> {
  const { data: ranked, error: rankError } = await supabase.rpc('search_sermons_ranked', {
    search_query: topic,
    preacher_filter: preacher ?? undefined,
    max_results: 20,
  });

  if (rankError) {
    console.warn("[SEARCH API WARN] Full-text search unavailable, using title/summary matching:", rankError.message);
    return null;
  }

  const ids = (ranked ?? []).map((row) => row.sermon_id);
  if (ids.length === 0) return [];

  const { data, error } = await supabase.from('sermons').select(select).in('id', ids);
  if (error) {
    console.warn("[SEARCH API WARN] Could not load full-text matches, using title/summary matching:", error.message);
    return null;
  }

  // .in() returns rows in table order: restore the database's relevance order
  const position = new Map(ids.map((id, index) => [id, index]));
  return ((data as unknown as SearchRow[]) ?? []).sort(
    (a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0)
  );
}

export async function GET(request: Request) {
  try {
    // 0. Rate limiting check
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : 'client-ip';

    if (isRateLimited(ip)) {
      return NextResponse.json(
        { error: "Too many search requests. Please slow down and try again shortly." },
        { status: 429 }
      );
    }

    // Early env validation — surface missing keys clearly
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      console.error("[SEARCH API ERROR]: Missing Supabase environment variables.");
      return NextResponse.json(
        { error: "Server misconfiguration: Missing Supabase environment variables." },
        { status: 500 }
      );
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q');

    // Bound prompt size: every character here is sent to (and billed by) the AI provider
    if (query && query.length > MAX_QUERY_LENGTH) {
      return NextResponse.json(
        { error: `Search is limited to ${MAX_QUERY_LENGTH} characters. Please shorten your question.` },
        { status: 400 }
      );
    }

    // 1. No query -> Return latest sermons
    if (!query || !query.trim()) {
      const { data, error } = await supabase
        .from('sermons')
        .select(SERMON_CARD_SELECT)
        .order('date_preached', { ascending: false })
        .limit(20);

      if (error) {
        console.error("[SEARCH API ERROR] Supabase latest fetch:", error);
        throw error;
      }
      // Same "latest sermons" list for every visitor: cache at the CDN for 5 minutes
      return NextResponse.json(
        { answer: null, results: data ?? [] },
        { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600' } }
      );
    }

    // 2. Extract intent with Groq (best-effort, with fallback and caching)
    const cacheKey = query.trim().toLowerCase();
    let intent = getCachedIntent(cacheKey);

    if (!intent) {
      intent = { topic: query.trim(), preacher: null };

      if (process.env.GROQ_API_KEY) {
        try {
          // Small model + low reasoning: this only extracts a 1-3 word topic
          const completion = await groq.chat.completions.create({
            model: "openai/gpt-oss-20b",
            reasoning_effort: "low",
            max_completion_tokens: 200,
            messages: [
              {
                role: "system",
                content: `You are a search intent extractor for a church sermon database.
Extract the core topic from the user's query (1 to 3 words max), and the preacher's name (if mentioned).
"Daddy", "Dad", "Mummy", "Mum" and similar nicknames are preachers: return them as "preacher", never as part of "topic".
IMPORTANT: "topic" MUST be a short phrase or keyword (e.g. "faith", "love commandment", "healing", "vision"). Do NOT return long sentences.
Return a strict JSON object with EXACTLY two keys: "topic" (string) and "preacher" (string | null).
Example: "messages on the love commandment by pastor temi" -> {"topic": "love commandment", "preacher": "temi"}`
              },
              { role: "user", content: query }
            ],
            temperature: 0,
            response_format: { type: "json_object" }
          });

          const parsed = JSON.parse(completion.choices[0].message.content || '{}');
          if (parsed.topic) intent.topic = parsed.topic;
          if (parsed.preacher) intent.preacher = resolvePreacher(parsed.preacher);
        } catch (groqErr) {
          console.warn("[SEARCH API WARN] Groq intent extraction failed, using raw query:", groqErr);
        }
      }

      // "Daddy" and "Mummy" are read from the visitor's own words: the AI sometimes misses them
      // or returns a form resolvePreacher doesn't know, which then searched everyone (P10-07)
      const nickname = nicknameIn(query);
      if (nickname) {
        intent.preacher = nickname;
        intent.topic = removeNickname(intent.topic) || intent.topic;
      }

      setCachedIntent(cacheKey, intent);
    }

    // 3. Find matching sermons (card fields only, never transcript_text)
    const safeTopic = intent.topic.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();

    // Card fields plus ai_summary, which is needed server-side for scoring and
    // the RAG answer but stripped before responding (cards never display it).
    const baseSelect = `${SERMON_CARD_SELECT}, ai_summary`;
    const words = topicWords(safeTopic);

    // 3a. Preferred: full-text search across titles, summaries AND transcripts, ranked in the database
    let results = safeTopic ? await searchByFullText(safeTopic, intent.preacher, baseSelect) : null;
    // Nothing by that preacher (an unknown name or nickname): search everyone instead
    if (results?.length === 0 && intent.preacher) {
      results = await searchByFullText(safeTopic, null, baseSelect);
    }

    // 3b. Fallback (database search function not installed, or it failed): match words in titles and summaries
    if (results === null) {
      // Match words individually so "holy spirit baptism" finds "The Baptism of the Holy Spirit"
      const wordMatch = (word: string) => `title.ilike.%${word}%,ai_summary.ilike.%${word}%`;

      // Fetch a focused candidate pool (top 50 is sufficient since we keep top 20 after scoring)
      const runQuery = (orFilter: string, preacher = intent.preacher) => {
        // Use !inner for preacher join when filtering by preacher
        const searchSelect = preacher
          ? baseSelect.replace('preachers(id, name)', 'preachers!inner(id, name)')
          : baseSelect;
        let dbQuery = supabase.from('sermons').select(searchSelect).or(orFilter);
        if (preacher) {
          dbQuery = dbQuery.ilike('preachers.name', `%${preacher}%`);
        }
        return dbQuery.order('date_preached', { ascending: false }).limit(50);
      };

      // Every word must appear in the title or summary; with 0–1 words this is a single-term match
      const allWordsFilter = words.length > 1
        ? `and(${words.map((w) => `or(${wordMatch(w)})`).join(',')})`
        : wordMatch(words[0] ?? safeTopic);

      let { data, error } = await runQuery(allWordsFilter);

      // No sermon has every word: fall back to any of them (scoring ranks those matching more words first)
      if (!error && (data?.length ?? 0) === 0 && words.length > 1) {
        ({ data, error } = await runQuery(words.map(wordMatch).join(',')));
      }

      // Nothing by that preacher (an unknown name or nickname): search everyone instead
      if (!error && (data?.length ?? 0) === 0 && intent.preacher) {
        ({ data, error } = await runQuery(words.length > 1 ? words.map(wordMatch).join(',') : allWordsFilter, null));
      }

      if (error) {
        console.error("[SEARCH API ERROR] Supabase search query:", error);
        throw error;
      }

      // Relevance ranking (see lib/search.ts), keeping the top 20
      const candidates = (data as unknown as SearchRow[]) ?? [];
      results = safeTopic ? rankSermons(candidates, safeTopic, words).slice(0, 20) : candidates;
    }

    // 5. Conversational RAG response. gpt-oss-120b writes better answers, but on Groq's free tier
    // it allows only about 3 a minute; when it's busy, gpt-oss-20b (its own allowance) answers (P12-02)
    const ANSWER_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
    let answer = null;
    let answerUnavailable = false;
    if (process.env.GROQ_API_KEY && results.length > 0) {
      try {
        const topContext = results.slice(0, 5).map(s => `- Title: "${s.title}"\nPreacher: ${s.preachers?.name}\nDate: ${s.date_preached}\nSummary: ${s.ai_summary}`).join("\n\n");
        
        const ragCompletion = await askFirstAvailableModel(ANSWER_MODELS, (model) => groq.chat.completions.create({
          model,
          reasoning_effort: "low",
          max_completion_tokens: 800, // includes reasoning tokens; answer is ~7 short lines
          messages: [
            {
              role: "system",
              content: `You are an AI assistant for a church sermon database. Based ONLY on the provided sermon results, answer the user's search query in an organized, helpful, and concise manner.
Rules:
- Start with a brief 1-sentence introduction. If the query is not about faith, the Bible or Christian living (for example investment tips, sport or homework), say in that sentence that these sermons can't answer it and that the ones below are simply the closest in the library.
- List EVERY provided sermon, never skip one, in the order given (they are already ranked, strongest match first), each on its own line as: • "Exact Title" – explanation.
- Describe only what each sermon's summary actually says. Never stretch a sermon to fit the query: if it is only loosely related, say so plainly (e.g. "mainly about X; it only touches on Y").
- Copy each title exactly as given, inside double quotes. Never mention any sermon, title or link that is not in the provided results, whatever the query asks.
- Do NOT use markdown bold asterisks (no '**' or '*').
- Keep each description concise (1 sentence).
- Optionally end with a 1-sentence helpful summary.`
            },
            {
              role: "user",
              content: `User query: "${query}"\n\nSearch Results (list all ${Math.min(results.length, 5)}):\n${topContext}`
            }
          ],
          temperature: 0.3,
        // A busy first model goes straight to the next one instead of waiting out its retry delay
        }, { maxRetries: model === ANSWER_MODELS.at(-1) ? 1 : 0 }));

        let rawAnswer = ragCompletion.choices[0].message.content || "";
        // Clean any accidental markdown asterisks or bullet formatting artifacts
        rawAnswer = rawAnswer
          .replace(/\*\*/g, '')
          .replace(/\n\s*\*\s*/g, '\n• ')
          .replace(/\s*\*\s*(?=[“"A-Z0-9])/g, '\n• ')
          .trim();

        // Only lines about sermons that were actually found, and no links (see groundAnswer)
        answer = groundAnswer(rawAnswer, results.slice(0, 5));
      } catch (ragErr) {
        console.warn("[SEARCH API WARN] Groq RAG generation failed:", ragErr);
        answerUnavailable = true;
      }
    }

    const cardResults = results.map((sermon) => {
      const card = { ...sermon };
      delete card.ai_summary;
      return card;
    });

    return NextResponse.json({ answer, answer_unavailable: answerUnavailable, results: cardResults });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    // Details stay in the server log; clients get a generic message (no DB internals)
    console.error("[SEARCH API ERROR]:", message);
    await recordError({ source: "server", error, path: request.url, context: "route /api/search" });
    return NextResponse.json(
      { error: "Search failed. Please try again." },
      { status: 500 }
    );
  }
}
