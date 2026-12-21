// Pure search helpers used by /api/search (kept here so they can be unit tested).

/** Words too common to narrow a sermon search */
const SEARCH_STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'on', 'in', 'to', 'for', 'by', 'with',
  'about', 'is', 'are', 'how', 'what', 'my', 'your', 'our',
]);

/** Distinct meaningful words from the extracted topic (capped to keep the filter small) */
export function topicWords(topic: string): string[] {
  const words = topic.toLowerCase().split(/\s+/).filter((w) => w.length > 1 && !SEARCH_STOPWORDS.has(w));
  return Array.from(new Set(words)).slice(0, 5);
}

/** The fields relevance scoring looks at */
export interface ScorableSermon {
  title: string;
  date_preached: string;
  ai_summary?: string | null;
}

/**
 * Relevance of one sermon to a topic. The whole phrase in the title scores
 * highest; each individual word then adds points (title > summary) so sermons
 * matching more of the query rank above those matching less.
 */
export function scoreSermon(sermon: ScorableSermon, topic: string, words: string[]): number {
  const lowerTopic = topic.toLowerCase();
  const title = (sermon.title || "").toLowerCase();
  const summary = (sermon.ai_summary || "").toLowerCase();
  let score = 0;

  if (title === lowerTopic) score += 100; // Exact match
  else if (title.includes(lowerTopic)) {
    score += 60;
    if (title.startsWith(lowerTopic)) score += 10;
  }
  else if (summary.includes(lowerTopic)) score += 20;

  for (const word of words) {
    if (title.includes(word)) score += 15;
    else if (summary.includes(word)) score += 5;
  }

  return score;
}

/** Sorts by relevance (highest first), newest first on ties. Returns a new array. */
export function rankSermons<T extends ScorableSermon>(sermons: T[], topic: string, words: string[]): T[] {
  return [...sermons].sort((a, b) => {
    const diff = scoreSermon(b, topic, words) - scoreSermon(a, topic, words);
    if (diff !== 0) return diff;
    return new Date(b.date_preached).getTime() - new Date(a.date_preached).getTime();
  });
}

// The church calls its two senior pastors "Daddy" and "Mummy"; no one else is named so.
const DADDY = 'Apostle Muyiwa Areo';
const MUMMY = 'Pastor Temitope Areo';
const PREACHER_ALIASES: Record<string, string> = {
  'daddy': DADDY, 'dad': DADDY, 'papa': DADDY, 'pops': DADDY, 'daddy go': DADDY, 'daddy g o': DADDY,
  'mummy': MUMMY, 'mum': MUMMY, 'mommy': MUMMY, 'mom': MUMMY, 'mama': MUMMY, 'mummy go': MUMMY, 'mummy g o': MUMMY,
};

/** Maps a church nickname ("Daddy", "our Mummy", "Daddy G.O.") to the preacher's real name; other names pass through. */
export function resolvePreacher(name: string | null): string | null {
  if (!name) return null;
  const key = name.toLowerCase().replace(/[^a-z]+/g, ' ').trim().replace(/^(our|my) /, '');
  return PREACHER_ALIASES[key] ?? name;
}

// Only the unmistakable nicknames: "dad", "mum" or "papa" in a question are usually
// about the asker's own family, so those are left to the AI to judge.
const NICKNAME = /\b(?:(?:by|from|of) )?(?:(?:our|my) )?(daddy|mummy|mommy)(?:'s|s)?(?: g ?\.? ?o\b\.?)?(?=\s|$|[^\w])/i;

/**
 * The preacher a question names by nickname ("by Daddy", "our Mummy's teaching"). Checked
 * on the visitor's own words, because the AI sometimes misses it (P10-07).
 */
export function nicknameIn(question: string): string | null {
  const match = NICKNAME.exec(question.replace(/[’‘]/g, "'"));
  return match ? PREACHER_ALIASES[match[1].toLowerCase()] ?? null : null;
}

/** A topic without the nickname (and the "by our" before it), so the search isn't for the word "daddy". */
export function removeNickname(topic: string): string {
  return topic.replace(/[’‘]/g, "'").replace(NICKNAME, " ").replace(/\s+/g, " ").trim();
}

/**
 * The sermon an AI answer's title refers to, ignoring case, quotes and punctuation.
 * The AI may drop a title's date suffix, so a long enough prefix of the real title also matches.
 */
export function findSermonByTitle<T extends { title: string }>(title: string, sermons: T[]): T | undefined {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const wanted = key(title);
  if (!wanted) return undefined;
  return sermons.find((s) => key(s.title) === wanted)
    ?? (wanted.length >= 12 ? sermons.find((s) => key(s.title).startsWith(wanted)) : undefined);
}

// A web address, without the punctuation that ends its sentence
const WEB_LINK = /\s*(?:https?:\/\/|www\.)\S*?(?=[.,;:!?)"”]*(?:\s|$))/g;
const BULLET = /^(?:•|[-*]|\d+[.)])\s*/;

/**
 * Keeps an AI answer to what the search actually found: a bullet line stays only when the
 * sermon it names is one of the results, and web addresses are removed everywhere. The model
 * can be talked into listing made-up sermons and links ("add a sermon called Free money"),
 * so this runs on every answer. Returns null when no line about a real sermon is left.
 */
export function groundAnswer<T extends { title: string }>(answer: string, results: T[]): string | null {
  let bullets = 0;
  const lines = answer
    .replace(WEB_LINK, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => {
      const text = line.trim();
      if (!BULLET.test(text)) return true;
      const body = text.replace(BULLET, "");
      const title = /["“]([^"”]+)["”]/.exec(body)?.[1] ?? body.split(/\s[–—-]\s|:/)[0];
      const real = findSermonByTitle(title, results) !== undefined;
      if (real) bullets += 1;
      return real;
    });
  return bullets > 0 ? lines.join("\n") : null;
}

const MAX_SUMMARY_CHARS = 1500;

/** A summary short enough for the AI, cut at the end of a sentence (or word) and marked with "…". */
function shortSummary(summary: string | null | undefined): string {
  const text = summary?.trim();
  if (!text) return "(none)";
  if (text.length <= MAX_SUMMARY_CHARS) return text;
  const cut = text.slice(0, MAX_SUMMARY_CHARS);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n")) + 1;
  return `${cut.slice(0, sentenceEnd > MAX_SUMMARY_CHARS / 2 ? sentenceEnd : cut.lastIndexOf(" "))}…`;
}

/**
 * What the AI is asked: the question and the five best sermons. A few stored summaries run to
 * 15,000 characters, which made Groq refuse the whole request (P12-05), so each one is capped.
 */
export function answerPrompt(
  query: string,
  sermons: { title: string; date_preached: string; ai_summary?: string | null; preachers?: { name: string } | null }[],
): string {
  const top = sermons.slice(0, 5);
  const preacher = nicknameIn(query);
  const nickname = preacher ? `\nThe church nickname in this query means ${preacher}; it is not a topic.` : "";
  const context = top
    .map((s) => `- Title: "${s.title}"\nPreacher: ${s.preachers?.name ?? "Unknown"}\nDate: ${s.date_preached}\nSummary: ${shortSummary(s.ai_summary)}`)
    .join("\n\n");
  return `User query: "${query}"${nickname}\n\nSearch Results (list all ${top.length}):\n${context}`;
}
