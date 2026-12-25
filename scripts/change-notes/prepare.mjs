#!/usr/bin/env node
// Adds generate.mjs's lines to the notes file the site's deploys read (scripts/change-notes/notes.jsonl, one note a line,
// by pull request): every note, old and new, is checked and gated again with the private names, those of pull requests
// labelled no-change-note now (read live) are left out, and only the number, headline, summary, tags and audience are kept.
// To take notes out alone, give /dev/null for NOTES.jsonl; with none left the file is empty, and the page shows none.
// The file is public: it goes in by a pull request, and web/cloud/deploy/site-changes.mjs stores it at the next deploy.
//   node scripts/change-notes/prepare.mjs NOTES.jsonl PRIVATE [OUT]      (env REPO, and gh signed in; PRIVATE: the list of
//                                                                        names never to show, as generate.mjs's --private)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NO_NOTE, gate, privateNames, validate } from "./notes.mjs";

export const NOTES_FILE = fileURLToPath(new URL("notes.jsonl", import.meta.url));

/** The notes in `text` (JSON lines, generate.mjs's or the notes file's; a later line for the same pull request wins, and one
 * that is refused takes the earlier one back), by number, and how many lines were refused.  `hidden`: pull requests that
 * have none; `names`: the private ones. */
export function readNotes(text, hidden = new Set(), names = []) {
  const notes = new Map();
  let refused = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let o = null;
    try { o = JSON.parse(line); } catch {}
    const number = o?.pr ?? o?.number;
    if (!Number.isSafeInteger(number) || number < 1) { refused++; continue; }
    // (a fallback says nothing of the change: the page says as much without one, and a note there is stays)
    if (o.source === "fallback") continue;
    const note = { headline: o.headline, summary: o.summary, tags: o.tags, audience: o.audience };
    notes.delete(number);
    if (validate(note).length || gate(note, names).length) { refused++; continue; }
    if (!hidden.has(number)) notes.set(number, { number, ...note });
  }
  return { notes: [...notes.values()].sort((a, b) => a.number - b.number), refused };
}

const asWritten = ({ number, headline, summary, tags, audience }) => JSON.stringify({ number, headline, summary, tags, audience });

/** The numbers of the lines of the notes file's text that aren't a note exactly as this script writes it: another field, a
 * field twice, a blank line, a merge's marker, a last line without its end; or that are a second note for the same pull
 * request.  An empty file is right: no notes. */
export function badLines(text) {
  const seen = new Set(), lines = text.split("\n"), bad = lines.pop() === "" ? [] : [lines.length + 1];
  for (const [i, l] of lines.entries()) {
    let o = null;
    try { o = JSON.parse(l); } catch {}
    if (!Number.isSafeInteger(o?.number) || seen.has(o.number) || l !== asWritten(o)) bad.push(i + 1);
    seen.add(o?.number);
  }
  return bad;
}

/** A file's text; an error when it isn't UTF-8 (a byte order mark is kept, so its line is refused). */
export const utf8 = (file) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, list, out = NOTES_FILE] = process.argv.slice(2), repo = process.env.REPO;
  if (!list || !repo) throw new Error("usage: REPO=owner/name node scripts/change-notes/prepare.mjs NOTES.jsonl PRIVATE [OUT]");
  const names = privateNames(readFileSync(list, "utf8"));
  if (!names.length) throw new Error("no names in the private list (refusing to run without them)");
  // (every page: a list cut short would publish a note that must not be; gh fails on any page's error)
  const labelled = execFileSync("gh", ["api", "--paginate", `repos/${repo}/issues?state=all&labels=${NO_NOTE}&per_page=100`, "--jq", ".[].number"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const have = existsSync(out) ? utf8(out) : "";
  // (a line of the file itself that isn't as written, a merge's marker say, is an error: writing the rest would lose its note)
  const bad = badLines(have);
  if (bad.length) throw new Error(`line ${bad[0]} of the notes file isn't a note as this script writes it, or is a second one: nothing written`);
  // (and one that breaks a rule of a note's shape is for a person to mend: left out, it would be lost without a word)
  for (const [i, l] of have.split("\n").slice(0, -1).entries()) { const p = validate(JSON.parse(l)); if (p.length) throw new Error(`line ${i + 1} of the notes file: ${p.join("; ")}: nothing written`); }
  const { notes, refused } = readNotes(`${have}\n${utf8(input)}`, new Set(labelled.split("\n").filter(Boolean).map(Number)), names);
  if (!notes.length && !existsSync(out)) throw new Error("no usable note, and no file to take one out of: nothing written");
  writeFileSync(out, notes.map((x) => asWritten(x) + "\n").join(""));
  console.log(`notes: ${notes.length} in the file, ${refused} lines refused, ${names.length} private names looked for${notes.length ? "" : "; the file is empty now: the next deploy takes every note off the page"}`);
}
