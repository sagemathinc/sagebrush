#!/usr/bin/env node
// Every job of ci.yml is in its `ci` summary, the one required check: in the summary's `needs` and in its RESULTS
// line, which fails on a failed or cancelled job.  A merge queue group runs affected-only since Dec 1 2026, so most of
// a group's jobs are skipped, and a job the summary doesn't list could be skipped, or fail, without stopping the merge.
// The only jobs outside it are NOT_GATED, each with its reason.  (A selected job that is skipped because a job it
// needs failed or was cancelled is caught already: that job's own result is in RESULTS.)
//   problems(text, notGated = NOT_GATED) -> [string]   (empty when the summary lists every job)
//   node scripts/check-ci-summary.mjs [workflow]   (default .github/workflows/ci.yml)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SUMMARY = "ci";
export const NOT_GATED = new Map([
  // (master's pin commit, after a push's publication: it runs after the merge, so it can't gate one)
  ["wasm-pins", "a master push's pin commit, after the merge"],
  // (the nightly schedule's report of its own failures: it needs the summary)
  ["nightly-report", "the nightly run's failure issue, after the summary"],
  // (outside the summary since it was added, #1496, and kept so by decision, Dec 1 2026: the nightly full run reports
  // its failures, ci.yml's nightly-report)
  ["windows-smoke", "not gated by decision; reported by nightly"],
]);

// The jobs (two-space keys under `jobs:`) and, for the summary, its needs list and the jobs its RESULTS names
export function problems(text, notGated = NOT_GATED) {
  const body = String(text).split(/\njobs:\n/)[1];
  if (body === undefined) return ["no jobs: block"];
  // (a job id: letters, digits, "-" and "_", starting with a letter or "_", as GitHub allows; a YAML comment may follow
  // the colon, as may a needs entry: Codex on #3313)
  const KEY = /^ {2}([A-Za-z_][A-Za-z0-9_-]*):[ \t]*(?:#[^\n]*)?\n/gm;
  const names = [...body.matchAll(KEY)].map((m) => m[1]);
  if (!names.includes(SUMMARY)) return [`no ${SUMMARY} job`];
  const block = body.split(new RegExp(`^ {2}${SUMMARY}:[ \\t]*(?:#[^\\n]*)?\\n`, "m"))[1].split(/^ {2}[A-Za-z_][A-Za-z0-9_-]*:[ \t]*(?:#[^\n]*)?\n/m)[0];
  const needsText = /^ {4}needs:[ \t]*(?:#[^\n]*)?\n((?: {6}- [A-Za-z_][A-Za-z0-9_-]*[ \t]*(?:#[^\n]*)?\n)+)/m.exec(block)?.[1];
  if (!needsText) return [`the ${SUMMARY} job has no needs list`];
  // (each entry its own line, its comment stripped first: text in a comment names no job, SEC on #3313)
  // (a comment runs to the newline, whatever it holds: "." would stop at U+2028 or U+2029, Codex on #3313)
  const needs = new Set(needsText.split("\n").filter(Boolean).map((l) => /^ {6}- ([A-Za-z_][A-Za-z0-9_-]*)[ \t]*(?:#[^\n]*)?$/.exec(l)?.[1]).filter(Boolean));
  const resultsText = /RESULTS: >-\n((?: {12}.*\n)+)/.exec(block)?.[1];
  if (!resultsText) return [`the ${SUMMARY} job has no RESULTS line`];
  const results = new Set([...resultsText.matchAll(/\$\{\{ needs\.([A-Za-z_][A-Za-z0-9_-]*)\.result \}\}/g)].map((m) => m[1]));
  const out = [];
  for (const name of names) {
    if (name === SUMMARY) continue;
    const gated = !notGated.has(name);
    if (gated && !needs.has(name)) out.push(`${name} isn't in ${SUMMARY}'s needs`);
    if (gated && !results.has(name)) out.push(`${name} isn't in ${SUMMARY}'s RESULTS`);
    if (!gated && (needs.has(name) || results.has(name))) out.push(`${name} is NOT_GATED but in ${SUMMARY}: drop it from NOT_GATED`);
  }
  for (const n of needs) if (!names.includes(n)) out.push(`${SUMMARY} needs ${n}, which isn't a job`);
  for (const n of results) if (!needs.has(n)) out.push(`${SUMMARY}'s RESULTS reads ${n}, which it doesn't need`);
  for (const n of notGated.keys()) if (!names.includes(n)) out.push(`NOT_GATED lists ${n}, which isn't a job`);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", ".github", "workflows", "ci.yml");
  const p = problems(readFileSync(file, "utf8"));
  for (const x of p) console.error(`FAIL ${x}`);
  console.log(p.length ? `the ci summary misses ${p.length}` : "every job is in the ci summary");
  process.exit(p.length ? 1 : 0);
}
