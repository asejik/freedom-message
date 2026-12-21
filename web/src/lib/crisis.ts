// Spots an Ask AI question from someone who may be in danger, so the page can show people
// to call before any sermons. A fixed list, not AI: it gives the same answer every time and
// still works when the AI is down. It leans towards showing help ("sermons about suicide"
// shows it too), which costs nothing because the sermons still follow. Sermon language such
// as "dying to self" or "kill the flesh" must not trigger it (see crisis.test.ts).

const CRISIS_PATTERNS: RegExp[] = [
  // Suicide and self-harm
  /\b(kill|killing|hang|hurt|hurting|harm|harming|cut|cutting) (myself|my self)\b/,
  /\b(end|ending|take|taking) my (own )?life\b/,
  /\b(want|wanna|wish|going) to die\b/,
  /\bdont want to (live|be alive|be here)\b/,
  /\bbetter off (dead|without me)\b/,
  /\bend it all\b/,
  /\bsuicid(e|al)\b/,
  /\bself harm\b/,
  /\boverdose\b/,
  // Nigerian Pidgin
  /\bi wan die\b/,
  /\bmake i die\b/,
  /\btired of (life|living)\b/,
  // Abuse and danger
  /\b(beat|beats|beating|hit|hits|hitting) me\b/,
  /\b(abuse|abuses|abusing|abused) me\b/,
  /\bbeing abused\b/,
  /\brape(d)?\b/,
  /\bmolest(ed|ing)?\b/,
  /\b(threatening|threatened|wants|want|going) to kill me\b/,
  /\b(i am|im) in danger\b/,
];

/** True when the question suggests the person asking may be in danger. */
export function isCrisisQuery(question: string): boolean {
  const text = question
    .toLowerCase()
    .replace(/['’‘]/g, "") // "don't" and "don’t" -> "dont"
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return text !== "" && CRISIS_PATTERNS.some((pattern) => pattern.test(text));
}
