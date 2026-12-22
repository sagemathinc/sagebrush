#!/usr/bin/env node
// The notes to publish, from generate.mjs's lines: each checked and gated again, those of pull requests labelled
// no-change-note now (read live, whatever the lines say) left out, and only the number, headline, summary, tags and audience
// kept.  web/cloud/deploy/site-changes.mjs stores the file it writes; this runs apart from it, where no secret is.
//   node scripts/change-notes/prepare.mjs NOTES.jsonl OUT.json      (env REPO, and gh signed in)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NO_NOTE, gate, validate } from "./notes.mjs";

/** The notes in `text` (JSON lines; a later line for the same pull request wins, and one that is refused takes the
 * earlier one back), and how many lines were refused.  `hidden`: pull requests that have none. */
export function readNotes(text, hidden = new Set()) {
  const notes = new Map();
  let refused = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let o = null;
    try { o = JSON.parse(line); } catch {}
    if (!o || typeof o !== "object" || !Number.isSafeInteger(o.pr) || o.pr < 1) { refused++; continue; }
    const note = { headline: o.headline, summary: o.summary, tags: o.tags, audience: o.audience };
    notes.delete(o.pr);
    if (validate(note, { isFallback: o.source === "fallback" }).length || gate(note).length) { refused++; continue; }
    if (!hidden.has(o.pr)) notes.set(o.pr, { number: o.pr, ...note });
  }
  return { notes: [...notes.values()], refused };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, out] = process.argv.slice(2), repo = process.env.REPO;
  if (!out || !repo) throw new Error("usage: REPO=owner/name node scripts/change-notes/prepare.mjs NOTES.jsonl OUT.json");
  // (every page: a list cut short would publish a note that must not be; gh fails on any page's error)
  const labelled = execFileSync("gh", ["api", "--paginate", `repos/${repo}/issues?state=all&labels=${NO_NOTE}&per_page=100`, "--jq", ".[].number"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const { notes, refused } = readNotes(readFileSync(input, "utf8"), new Set(labelled.split("\n").filter(Boolean).map(Number)));
  if (!notes.length) throw new Error("no usable note: nothing written");
  writeFileSync(out, JSON.stringify({ format: "sagebrush-notes-1", notes }) + "\n");
  console.log(`notes: ${notes.length} to publish, ${refused} lines refused`);
}
