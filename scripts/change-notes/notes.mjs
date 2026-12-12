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
  [/@[a-z0-9][\w-]*/i, "an @handle"],
  [/\bsagebrush-(?:[a-z]+-)?(?:tests|sec|cx|astra|daybreak|gpu|math|sage|python|rlead|queue|board|land|cli|latex|fleet|space|macapp|agents-ui|numeric-lead|copy|cocalc)\d*\b/i, "an agent's name"],
  [/\b(?:tests|sec|cx|astra|daybreak|grader|gpu|math)\d+\b/i, "an agent's name"],
  [/\b(?:codex|rlead|numeric-lead)\b/i, "a reviewer's name"],
  [/\bround (?:[12]|one|two)\b|\bfinal round\b/i, "review rounds"],
  [/\bcarr(?:y|ies|ied)\b(?=\s+(?:from|at|check|over from|for the (?:review|head)))|\bcarry[- ]check\b/i, "a review carry"],
  [/\b(?:size|sec|security|tests|correctness|review|merge|coordinator)\s+lanes?\b|\blanes?\s+(?:check|verdict|review|passed|cleared)\b/i, "a review lane"],
  [/\b(?:SEC|TESTS|HOLD|CLEAR)\b/, "review verdicts"],
  [/\b(?:Q4L|K9T)(?:-[A-Z0-9]+)?\b/i, "a customer's code name"],
  [/\bthis PR\b|\bpull requests?\b|\bPRs?\b/i, "talk of pull requests"],
  [/\bCI\b|\bcode review\b|\breviewers?\b/i, "talk of CI or review"],
  [/(?:^|[\s(`'"])\/[A-Za-z0-9._-]+\/[A-Za-z0-9._\/-]*/, "an absolute path"],
  [new RegExp(PUBLIC_TEXT, "i"), "a path or name the repository never shows"],
];

/** Problems with a note's shape, by the contract above; [] when it is good.  A problem never repeats the note's own
 * text (it is logged, and fed back to the model). */
export function validate(note) {
  const p = [];
  if (!note || typeof note !== "object" || Array.isArray(note)) return ["not an object"];
  const { headline, summary, tags, audience } = note;
  if (audience !== "user" && audience !== "internal") p.push(`audience must be "user" or "internal"`);
  if (typeof headline !== "string" || !headline.trim()) p.push("no headline (a string)");
  else {
    if (/[\r\n]/.test(headline)) p.push("the headline is more than one line");
    if (headline.trim().split(/\s+/).length > LIMITS.headlineWords) p.push(`the headline is over ${LIMITS.headlineWords} words`);
    if (headline.length > LIMITS.headlineChars) p.push(`the headline is over ${LIMITS.headlineChars} characters`);
    if (/\.\s*$/.test(headline)) p.push("the headline ends with a full stop");
  }
  // (an empty summary is the fallback's alone: an internal note headed with one of its wordings)
  if (typeof summary !== "string" || (!summary.trim() && !(audience === "internal" && FALLBACKS.includes(headline)))) p.push("no summary (a string)");
  else {
    if (summary.length > LIMITS.summaryChars) p.push(`the summary is over ${LIMITS.summaryChars} characters`);
    if (sentences(summary) > LIMITS.summarySentences) p.push(`the summary is over ${LIMITS.summarySentences} sentences`);
  }
  if (!Array.isArray(tags) || !tags.length) p.push("no tags (a list)");
  else if (!tags.every((t) => typeof t === "string")) p.push("a tag that isn't a string");
  else {
    const bad = tags.filter((t) => !TAGS.includes(t)).length;
    if (bad) p.push(`${bad} tag${bad === 1 ? "" : "s"} not in the list`);
    if (tags.length > LIMITS.tags) p.push(`more than ${LIMITS.tags} tags`);
    if (new Set(tags).size !== tags.length) p.push("a tag repeated");
    if (audience === "internal" && !tags.includes("internal")) p.push('an internal note carries the "internal" tag');
    if (audience === "user" && tags.includes("internal")) p.push('a note for users doesn\'t carry "internal"');
  }
  return p;
}

/** How many sentences: inline code counted as one word (its dots aren't full stops), then each full stop, question
 * or exclamation mark followed by a space or the end. */
export function sentences(text) {
  // (and a common abbreviation's dots aren't either: e.g., i.e., etc., vs., cf.)
  const t = text.replace(/`[^`]*`/g, "x").replace(/\b(?:e\.g|i\.e|etc|vs|cf)\./gi, "x").trim();
  return t ? t.split(/(?<=[.!?])\s+(?=\S)/).length : 0;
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

/** The label that keeps a pull request's note off the site (a fix not yet public): no note at all, not even the
 * fallback, and no model run. */
export const NO_NOTE = "no-change-note";
export const noNote = (pr) => Array.isArray(pr.labels) && pr.labels.some((l) => (typeof l === "string" ? l : l?.name) === NO_NOTE);

export const FALLBACKS = ["Internal change", "Internal update", "Maintenance", "Update"];

/** The note when nothing better passes: an internal change, said as such (the first wording the gate lets through);
 * null when the gate lets none through, so that no note is written. */
export function fallback(extra = []) {
  for (const headline of FALLBACKS) {
    const note = { headline, summary: "", tags: ["internal"], audience: "internal" };
    if (!gate(note, extra).length) return note;
  }
  return null;
}

/** An author's own note: the body's "## For users" section (a level-2 heading, closing hashes allowed, never one inside
 * a fenced code block), up to the next heading of level 1 or 2; its first line the headline, the rest the summary, and
 * a line "Tags: a, b" its tags (else "new").  Null without the section, or with nothing in it. */
export function forUsers(body) {
  const lines = String(body ?? "").split(/\r?\n/);
  let fence = null, start = -1, end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
    if (fence) continue;
    const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (!h) continue;
    if (start < 0) { if (h[1].length === 2 && /^for users$/i.test(h[2])) start = i + 1; }
    else if (h[1].length <= 2) { end = i; break; }
  }
  if (start < 0) return null;
  const sec = lines.slice(start, end).map((l) => l.trim()).filter(Boolean);
  if (!sec.length) return null;
  let tags = ["new"];
  const rest = [];
  for (const l of sec.slice(1)) {
    const t = /^tags:\s*(.+)$/i.exec(l);
    if (t) tags = t[1].split(/[,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    else rest.push(l);
  }
  return { headline: sec[0].replace(/^[#*\s]+|[*\s]+$/g, ""), summary: rest.join(" "), tags, audience: "user" };
}

/** What a model is asked, for one pull request: its title, body and changed files (names and line counts, never the
 * diff), and the note's rules.  The answer is one JSON object. */
export function prompt(pr, feedback = null) {
  const all = pr.files ?? [];
  const files = all.slice(0, 60).map((f) => `${f.filename} (+${f.additions} -${f.deletions})`).join("\n") + (all.length > 60 ? `\n(and ${all.length - 60} more files${pr.filesCapped ? ", at least" : ""})` : "");
  const body = pr.body ?? "";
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
${body.slice(0, 6000)}${body.length > 6000 ? `\n(the description goes on for ${body.length - 6000} more characters)` : ""}
`;
}

/** The JSON object in a model's answer (the first balanced {...} that parses), or null.  Each candidate is found by
 * matching braces outside strings, so a long answer is read once per opening brace, not once per pair of braces. */
export function parseAnswer(text) {
  const s = String(text ?? "");
  for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i + 1)) {
    let depth = 0, str = false, esc = false, j = i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; continue; }
      if (c === '"') str = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) break;
    }
    if (j >= s.length) return null;
    try {
      const o = JSON.parse(s.slice(i, j + 1));
      if (o && typeof o === "object" && !Array.isArray(o)) return o;
    } catch {}
  }
  return null;
}

/** A note checked and gated, the "## For users" section first, then up to two model answers (the second told what was
 * wrong with the first), else the fallback.  `ask(promptText)` returns the model's text.  The result says where it
 * came from (source) and what was refused on the way. */
export async function makeNote(pr, ask, extra = []) {
  if (noNote(pr)) return { note: null, source: "no-change-note", refused: [], runFailed: false };
  const own = forUsers(pr.body);
  if (own) {
    const problems = [...validate(own), ...gate(own, extra)];
    if (!problems.length) return { note: own, source: "for-users", refused: [] };
    // (an author's section that doesn't pass is said, and the model writes the note instead)
    var ownRefused = [`for-users: ${problems.join("; ")}`];
  }
  const refused = ownRefused ?? [];
  let feedback = null, runFailed = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let answer = null, failed = null;
    try { answer = parseAnswer(await ask(prompt(pr, feedback))); } catch (e) { failed = "the model run failed"; runFailed = true; }
    // (fields taken as they are: a number or a list where a string belongs is refused, never turned into text)
    const note = answer && { headline: typeof answer.headline === "string" ? answer.headline.trim() : answer.headline, summary: typeof answer.summary === "string" ? answer.summary.trim() : answer.summary, tags: answer.tags, audience: answer.audience };
    const shape = note ? validate(note) : [failed ?? "no JSON object in the answer"];
    const problems = shape.length ? shape : gate(note, extra);
    if (!problems.length) return { note, source: "model", refused, runFailed };
    refused.push(`model: ${problems.join("; ")}`);
    feedback = problems.join("; ");
  }
  const fb = fallback(extra);
  return fb ? { note: fb, source: "fallback", refused, runFailed } : { note: null, source: "none", refused: [...refused, "fallback: every wording refused by the gate"], runFailed };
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
