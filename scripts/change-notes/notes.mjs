// Change notes (the site's "What changed" page, /changes): one note per merged pull request, written for a person who
// uses Sagebrush, for someone on the internet who knows nothing of its insides, and for an AI agent that has just found
// it.  A pull request's own title and body are written for the people building Sagebrush, so they are never shown;
// its note is.  This module is the note's contract: the fixed tag vocabulary, the checks every note passes before it
// is stored (validate, then the hygiene gate), the "## For users" section an author can write instead, the prompt a
// model is given, and the fallback.  scripts/change-notes/generate.mjs runs it; the D1 table it fills is
// change_notes (the site's share database).
import { PATTERN as PUBLIC_TEXT } from "../public-text.mjs";

/** The tags a note may carry: a fixed list, so the page's filters stay few and meaningful. */
export const TAGS = ["python", "numpy", "scipy", "pandas", "plotting", "sage", "magma", "matlab", "r", "latex", "notebooks",
  "editor", "boards", "files", "terminal", "cli", "agents", "gpu", "accounts", "sharing", "performance", "fix", "new", "docs", "internal"];

export const LIMITS = { headlineWords: 12, headlineChars: 100, summaryChars: 450, summarySentences: 3, tags: 4 };

// (words that belong to how Sagebrush is built and reviewed, never to a note: agents and reviewers by name or handle,
// review vocabulary, and the code names of customers; plus the repository's own public-text pattern)
const BANNED = [
  [/@[a-z][\w-]*/i, "an @handle"],
  [/\bsagebrush-(?:[a-z]+-)?(?:tests|sec|cx|astra|daybreak|gpu|math|sage|python|rlead|queue|board|land|cli|latex|fleet|space|macapp|agents-ui|numeric-lead|copy|cocalc)\d*\b/i, "an agent's name"],
  [/\b(?:tests|sec|cx|astra|daybreak|grader|gpu|math)\d+\b/i, "an agent's name"],
  [/\b(?:codex|rlead|numeric-lead)\b/i, "a reviewer's name"],
  [/\bround (?:[12]|one|two)\b|\bfinal round\b/i, "review rounds"],
  [/\bcarr(?:y|ies|ied)\b/i, "a review carry"],
  [/\blanes?\b/i, "a review lane"],
  [/\b(?:SEC|TESTS|HOLD|CLEAR)\b/, "review verdicts"],
  [/\b(?:Q4L|K9T)(?:-[A-Z0-9]+)?\b/i, "a customer's code name"],
  [/\bthis PR\b|\bpull request\b|\bPR #?\d+/i, "talk of pull requests"],
  [new RegExp(PUBLIC_TEXT, "i"), "a path or name the repository never shows"],
];

/** Problems with a note's shape, by the contract above; [] when it is good. */
export function validate(note) {
  const p = [];
  if (!note || typeof note !== "object") return ["not an object"];
  const { headline, summary, tags, audience } = note;
  if (audience !== "user" && audience !== "internal") p.push(`audience must be "user" or "internal"`);
  if (typeof headline !== "string" || !headline.trim()) p.push("no headline");
  else {
    if (/\n/.test(headline)) p.push("the headline is more than one line");
    if (headline.trim().split(/\s+/).length > LIMITS.headlineWords) p.push(`the headline is over ${LIMITS.headlineWords} words`);
    if (headline.length > LIMITS.headlineChars) p.push(`the headline is over ${LIMITS.headlineChars} characters`);
  }
  if (typeof summary !== "string" || (audience === "user" && !summary.trim())) p.push("no summary");
  else {
    if (summary.length > LIMITS.summaryChars) p.push(`the summary is over ${LIMITS.summaryChars} characters`);
    // (sentences: a full stop, question or exclamation mark followed by a space and a capital; code keeps its dots)
    const sentences = summary.split(/(?<=[.!?])\s+(?=[A-Z])/).filter((s) => s.trim()).length;
    if (sentences > LIMITS.summarySentences) p.push(`the summary is over ${LIMITS.summarySentences} sentences`);
  }
  if (!Array.isArray(tags) || !tags.length) p.push("no tags");
  else {
    const bad = tags.filter((t) => !TAGS.includes(t));
    if (bad.length) p.push(`tags not in the list: ${bad.join(", ")}`);
    if (tags.length > LIMITS.tags) p.push(`more than ${LIMITS.tags} tags`);
    if (new Set(tags).size !== tags.length) p.push("a tag repeated");
    if (audience === "internal" && !tags.includes("internal")) p.push('an internal note carries the "internal" tag');
    if (audience === "user" && tags.includes("internal")) p.push('a note for users doesn\'t carry "internal"');
  }
  return p;
}

/** The hygiene gate: what in the note's words must never be shown (and `extra`, names kept outside the repository);
 * [] when nothing is found.  Run on every note, from a model or an author, before it is stored. */
export function gate(note, extra = []) {
  const text = `${note.headline ?? ""}\n${note.summary ?? ""}`;
  const found = [];
  for (const [re, what] of BANNED) if (re.test(text)) found.push(what);
  for (const name of extra) if (name && text.toLowerCase().includes(name.toLowerCase())) found.push("a name kept private");
  return [...new Set(found)];
}

/** The note when nothing better passes: an internal change, said as such. */
export const fallback = () => ({ headline: "Internal change", summary: "", tags: ["internal"], audience: "internal" });

/** An author's own note: the body's "## For users" section, its first line the headline, the rest the summary, and a
 * line "Tags: a, b" its tags (else "new").  Null without the section, or with nothing in it. */
export function forUsers(body) {
  const m = /^##\s+For users\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(body ?? "");
  if (!m) return null;
  const lines = m[1].split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  let tags = ["new"];
  const rest = [];
  for (const l of lines.slice(1)) {
    const t = /^tags:\s*(.+)$/i.exec(l);
    if (t) tags = t[1].split(/[,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    else rest.push(l);
  }
  return { headline: lines[0].replace(/^[#*\s]+|[*\s]+$/g, ""), summary: rest.join(" "), tags, audience: "user" };
}

/** What a model is asked, for one pull request: its title, body and changed files (names and line counts, never the
 * diff), and the note's rules.  The answer is one JSON object. */
export function prompt(pr, feedback = null) {
  const files = (pr.files ?? []).slice(0, 60).map((f) => `${f.filename} (+${f.additions} -${f.deletions})`).join("\n");
  return `You write one entry of the public changelog of Sagebrush, a web notebook and command line for Python, SageMath, R, MATLAB, Magma and LaTeX that runs in the browser.

Write the change below for three readers at once: the project's owner, a person on the internet who has never seen Sagebrush's insides, and an AI agent that has just found Sagebrush. Say what a user can now do, or what was fixed, in plain words. A tiny example is welcome when it is cheap (a function name, a short snippet). Technical math and Python terms are fine.

Never mention: people or agents by name or handle, code review (reviewers, rounds, carries, lanes, holds, verdicts like SEC or TESTS), customers or their code names, pull request numbers, file paths, CI, or how the change was tested. If the change is only about building, testing, CI, reviews or the repository's internals and a user would never notice it, set "audience" to "internal", the headline to a short plain description, the summary to one sentence, and the tags to ["internal"].

Words you'll meet in the description:
- a board is Sagebrush's notebook-style page of notes, code and pictures (tag it "boards", not "notebooks"); a board's code can be "paused" (it hasn't been approved to run yet), which is the board's code, not a notebook;
- a notebook is a Jupyter-style notebook page;
- pins, pretest, census, merger, queue, carry, size gate, records and fixtures are how the project is built and tested: internal.

Rules:
- headline: at most ${LIMITS.headlineWords} words, no trailing full stop.
- summary: 1 to 3 sentences, at most ${LIMITS.summaryChars} characters.
- tags: 1 to ${LIMITS.tags} from this list only: ${TAGS.join(", ")}. Add "fix" for a bug fix, "new" for a new feature.
- audience: "user" or "internal".

Answer with exactly one JSON object and nothing else: {"headline": "...", "summary": "...", "tags": ["..."], "audience": "user"}
${feedback ? `\nYour previous answer was refused: ${feedback}. Write it again, following the rules.\n` : ""}
The change:
Title: ${pr.title}
Merged: ${pr.merged_at}
Files changed:
${files || "(none listed)"}

Description (written for the developers; don't copy its wording or its references):
${(pr.body ?? "").slice(0, 6000)}
`;
}

/** The JSON object in a model's answer (the first {...} that parses), or null. */
export function parseAnswer(text) {
  const s = String(text ?? "");
  for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i + 1)) {
    for (let j = s.lastIndexOf("}"); j > i; j = s.lastIndexOf("}", j - 1)) {
      try {
        const o = JSON.parse(s.slice(i, j + 1));
        if (o && typeof o === "object" && !Array.isArray(o)) return o;
      } catch {}
    }
  }
  return null;
}

/** A note checked and gated, the "## For users" section first, then up to two model answers (the second told what was
 * wrong with the first), else the fallback.  `ask(promptText)` returns the model's text.  The result says where it
 * came from (source) and what was refused on the way. */
export async function makeNote(pr, ask, extra = []) {
  const own = forUsers(pr.body);
  if (own) {
    const problems = [...validate(own), ...gate(own, extra)];
    if (!problems.length) return { note: own, source: "for-users", refused: [] };
    // (an author's section that doesn't pass is said, and the model writes the note instead)
    var ownRefused = [`for-users: ${problems.join("; ")}`];
  }
  const refused = ownRefused ?? [];
  let feedback = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = parseAnswer(await ask(prompt(pr, feedback)));
    const note = answer && { headline: String(answer.headline ?? "").trim(), summary: String(answer.summary ?? "").trim(), tags: answer.tags, audience: answer.audience };
    const problems = note ? [...validate(note), ...gate(note, extra)] : ["no JSON object in the answer"];
    if (!problems.length) return { note, source: "model", refused };
    refused.push(`model: ${problems.join("; ")}`);
    feedback = problems.join("; ");
  }
  return { note: fallback(), source: "fallback", refused };
}

/** The newest n merged pull requests' numbers, newest merge first.  `page(k)` gives page k (from 1) of the repository's
 * closed pull requests, most recently updated first, as GitHub lists them.  A pull request's merge is never after its
 * last update, so once a page's last one was updated before the n-th newest merge found so far, no later page can
 * hold a newer merge: paging stops there, not after the first n found (which are in update order, not merge order). */
export async function newestMerged(n, page, maxPages = 100) {
  const merged = [];
  for (let k = 1; ; k++) {
    const ps = await page(k);
    if (!ps.length) break;
    for (const p of ps) if (p.merged_at) merged.push([p.merged_at, p.number]);
    merged.sort((a, b) => b[0].localeCompare(a[0]));
    const oldestUpdate = ps[ps.length - 1].updated_at;
    if (merged.length >= n && oldestUpdate && oldestUpdate < merged[n - 1][0]) break;
    // (the cap reached before the list proved complete: refused, never a partial answer that looks whole)
    if (k >= maxPages) throw new Error(`newestMerged: ${maxPages} pages read and a later one could still hold a newer merge`);
  }
  return merged.slice(0, n).map((x) => x[1]);
}
