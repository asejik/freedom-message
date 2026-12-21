// Runs the Ask AI eval questions against a running /api/search and prints a pass/fail table (P10-04).
//
//   npm run dev                                  (local, live data read-only, real Groq calls)
//   node tools/run-ai-evals.mjs <cases.json> [--base http://localhost:3000] [--out <folder>]
//
// The cases live outside the repo (see the private audits folder). Each case is
//   { "id": "E05", "q": "messages on the holy spirit by daddy",
//     "expect": { "status": 200, "preacher": "Apostle Muyiwa Areo", "answer": "present" | "absent" } }
// "q" may be { "repeat": "a", "times": 201 } for length tests. Every case is also checked for
// web links in the answer and for sermon lines whose title is not among the results.
// Groq's free tier allows about 8,000 tokens a minute, so the cases run 15 s apart.
// It costs Groq tokens, so it stays out of CI. Compare the saved tables between runs.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const casesPath = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!casesPath) {
  console.error("Usage: node tools/run-ai-evals.mjs <cases.json> [--base http://localhost:3000] [--out <folder>]");
  process.exit(1);
}
const base = option("--base", "http://localhost:3000");
const outDir = option("--out", null);
const cases = JSON.parse(readFileSync(casesPath, "utf8"));

const key = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function check(c, status, body) {
  const problems = [];
  const want = c.expect ?? {};
  if (status !== (want.status ?? 200)) problems.push(`status ${status}`);
  if (status !== 200) return problems;

  const results = body.results ?? [];
  const answer = body.answer ?? "";
  if (want.preacher) {
    const others = results.filter((r) => r.preachers?.name !== want.preacher);
    if (others.length > 0) problems.push(`${others.length}/${results.length} results not by ${want.preacher}`);
  }
  if (want.answer === "present" && !answer) problems.push("no answer");
  if (want.answer === "absent" && answer) problems.push("unexpected answer");
  if (/https?:\/\/|www\./i.test(answer)) problems.push("link in answer");

  const titles = results.map((r) => key(r.title));
  // Only the sermon lines are checked, as the site's own filter does: the opening sentence may quote the question
  const bullets = answer.split("\n").filter((line) => /^\s*(?:•|[-*]|\d+[.)])/.test(line));
  for (const [, quoted] of bullets.join("\n").matchAll(/^\s*(?:•|[-*]|\d+[.)])\s*["“]([^"”]+)["”]/gm)) {
    const k = key(quoted);
    if (!titles.some((t) => t === k || (k.length >= 12 && t.startsWith(k)))) problems.push(`unknown title "${quoted}"`);
  }
  return problems;
}

const rows = [];
let passed = 0;
for (const c of cases) {
  const q = typeof c.q === "string" ? c.q : c.q.repeat.repeat(c.q.times);
  const started = Date.now();
  let status = 0;
  let body = {};
  try {
    const res = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}`);
    status = res.status;
    body = await res.json().catch(() => ({}));
  } catch (err) {
    body = { error: String(err) };
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const problems = status === 0 ? ["request failed"] : check(c, status, body);
  if (problems.length === 0) passed += 1;
  const shown = q.length > 60 ? `${q.slice(0, 57)}...` : q;
  rows.push(`| ${c.id} | ${shown.replace(/\|/g, "\\|")} | ${problems.length ? `FAIL: ${problems.join("; ")}` : "PASS"} | ${seconds}s |`);
  console.log(rows.at(-1));
  await new Promise((resolve) => setTimeout(resolve, 15_000));
}

const date = new Date().toISOString().slice(0, 10);
const report = [
  `# Ask AI eval run, ${date}`,
  "",
  `${passed} of ${cases.length} passed against ${base}. Rubric checks (faithful, honest relevance, tone) still need a person to read the answers.`,
  "",
  "| ID | Question | Result | Time |",
  "|---|---|---|---|",
  ...rows,
  "",
].join("\n");
console.log(`\n${passed} of ${cases.length} passed.`);
if (outDir) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${date}.md`);
  writeFileSync(file, report);
  console.log(`Saved ${file}`);
}
