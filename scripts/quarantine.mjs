#!/usr/bin/env node
// The flake quarantine (design: a test that fails merge groups it doesn't belong to stops failing them, and is named and
// tracked): test/quarantine.json lists the quarantined tests, and the CI steps that run them read it here, so no test
// file is ever edited to quarantine a test.  A quarantined test is skipped in pull request, merge group and push runs,
// and still runs in the long tier (the nightly), where its result is reported.
//
//   node scripts/quarantine.mjs check     the list is well formed; an entry past its expiry is reported (a warning, never
//                                         a failure: it keeps its skip until someone decides, which it comes to)
//   node scripts/quarantine.mjs node      the node --test arguments, NUL-separated: --test-skip-pattern=^name$ for each
//                                         node entry (the name exactly, as a test's own name or its full nested name)
//   node scripts/quarantine.mjs nextest   cargo-nextest's arguments, NUL-separated: -E and one filter excluding every
//                                         rust entry, or nothing
//
// SB_QUARANTINE=off (the long tier) prints no arguments: every test runs.  The skipped tests are listed on stderr, so the
// job's log says what didn't run.
//
// An entry: {suite, name, file?, binary?, issue, since, expires, evidence}.  suite is node or rust; name is the test's
// name (a rust name is its path, a::b::c); file is a node test's file (dist/test/x.test.js), binary a rust test's
// nextest binary id, which narrows the filter to it; issue is the issue tracking it; since and expires are dates
// (YYYY-MM-DD), expires at most 7 days after since; evidence is the failed runs' ids.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LIST = fileURLToPath(new URL("../test/quarantine.json", import.meta.url));
export const MAX_DAYS = 7;
const SUITES = new Set(["node", "rust"]);
const KEYS = new Set(["suite", "name", "file", "binary", "issue", "since", "expires", "evidence"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// (a rust test's path, and a nextest binary id: nothing a filter expression would read as syntax)
const RUST_NAME = /^[A-Za-z_][A-Za-z0-9_]*(::[A-Za-z_][A-Za-z0-9_]*)*$/;
const BINARY = /^[A-Za-z0-9_-]+(::[A-Za-z0-9_-]+)?(\/[A-Za-z0-9_-]+)?$/;
const NODE_FILE = /^(dist\/test|target)\/[A-Za-z0-9._-]+\.test\.js$/;

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86400000;

// The problems with a list (an array of entries), each a line; none when it is well formed.
export function problems(list) {
  if (!Array.isArray(list)) return ["the list is not an array"];
  const out = [], seen = new Set();
  list.forEach((e, i) => {
    const at = `entry ${i}${e && typeof e.name === "string" ? ` (${e.name})` : ""}`;
    if (!e || typeof e !== "object" || Array.isArray(e)) return out.push(`${at}: not an object`);
    for (const k of Object.keys(e)) if (!KEYS.has(k)) out.push(`${at}: unknown key ${k}`);
    if (!SUITES.has(e.suite)) out.push(`${at}: suite must be ${[...SUITES].join(" or ")}`);
    if (typeof e.name !== "string" || !e.name.trim() || e.name.length > 300 || /[\0\n\r]/.test(e.name)) out.push(`${at}: name must be one line, 1 to 300 characters`);
    else if (e.suite === "rust" && !RUST_NAME.test(e.name)) out.push(`${at}: a rust name is a test path, a::b::c`);
    if (e.suite === "node" && !(typeof e.file === "string" && NODE_FILE.test(e.file))) out.push(`${at}: a node entry names its file, dist/test/x.test.js`);
    if (e.suite !== "node" && "file" in e) out.push(`${at}: file is for node entries`);
    if ("binary" in e && (e.suite !== "rust" || typeof e.binary !== "string" || !BINARY.test(e.binary))) out.push(`${at}: binary is a rust entry's nextest binary id`);
    if (!Number.isInteger(e.issue) || e.issue <= 0) out.push(`${at}: issue must be the tracking issue's number`);
    const dates = DATE.test(e.since ?? "") && DATE.test(e.expires ?? "") && Number.isFinite(day(e.since)) && Number.isFinite(day(e.expires));
    if (!dates) out.push(`${at}: since and expires must be dates, YYYY-MM-DD`);
    else if (!(day(e.expires) > day(e.since) && day(e.expires) - day(e.since) <= MAX_DAYS)) out.push(`${at}: expires must be 1 to ${MAX_DAYS} days after since`);
    if (!Array.isArray(e.evidence) || !e.evidence.length || !e.evidence.every((r) => Number.isInteger(r) && r > 0)) out.push(`${at}: evidence must list the failed runs' ids`);
    const key = `${e.suite}\0${e.name}\0${e.binary ?? ""}`;
    if (seen.has(key)) out.push(`${at}: listed twice`);
    seen.add(key);
  });
  return out;
}

// The entries past their expiry on a date (YYYY-MM-DD, today's by default).
export function expired(list, today = new Date().toISOString().slice(0, 10)) {
  return list.filter((e) => day(e.expires) < day(today));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// node --test's arguments for a list's node entries.
export function nodeArgs(list) {
  return list.filter((e) => e.suite === "node").map((e) => `--test-skip-pattern=^${escape(e.name)}$`);
}

// cargo-nextest's arguments for a list's rust entries: one filter, every entry's test excluded.
export function nextestArgs(list) {
  const terms = list.filter((e) => e.suite === "rust").map((e) => (e.binary ? `(binary_id(=${e.binary}) & test(=${e.name}))` : `test(=${e.name})`));
  return terms.length ? ["-E", `not (${terms.join(" | ")})`] : [];
}

export function read(file = LIST) {
  const list = JSON.parse(readFileSync(file, "utf8"));
  const bad = problems(list);
  if (bad.length) throw new Error(`${file}:\n${bad.join("\n")}`);
  return list;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2];
  const file = process.env.SB_QUARANTINE_LIST || LIST;
  let list;
  try {
    list = read(file);
  } catch (err) {
    console.error(`::error::the flake quarantine list is malformed: ${err.message}`);
    process.exit(1);
  }
  const off = process.env.SB_QUARANTINE === "off";
  if (cmd === "check") {
    for (const e of expired(list)) console.log(`::warning::quarantine expired: ${e.suite} "${e.name}" (#${e.issue}, expired ${e.expires})`);
    console.log(`quarantine: ${list.length} entries, ${expired(list).length} expired`);
  } else if (cmd === "node" || cmd === "nextest") {
    const suite = cmd === "node" ? "node" : "rust";
    const mine = list.filter((e) => e.suite === suite);
    if (off) console.error(`quarantine: the long tier, so the ${mine.length} quarantined ${suite} tests run`);
    else for (const e of mine) console.error(`quarantine: skipped here (it runs nightly): "${e.name}" (#${e.issue}, until ${e.expires})`);
    const args = off ? [] : cmd === "node" ? nodeArgs(list) : nextestArgs(list);
    process.stdout.write(args.map((a) => `${a}\0`).join(""));
  } else {
    console.error("usage: node scripts/quarantine.mjs check | node | nextest");
    process.exit(2);
  }
}
