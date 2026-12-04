#!/usr/bin/env node
// The one-night run's table: every PR's `sb-result` line (ci/pretest/oneshot.mjs), collected by the launcher from the
// VMs' serial consoles, as one markdown table against the one pinned master.
//
//   node ci/pretest/table.mjs --master SHA --prs prs.jsonl > table.md
//
// prs.jsonl is the launch list, one {pr, head, file} per line: `file` is that PR's own VM's console output (relative
// to prs.jsonl), and a PR's row is read ONLY from its own file, so one VM can't write another PR's row (PR code runs
// as the same user as the run, so a VM can forge its own row, which the table says).  A PR with no line is "no
// result".  The files may hold anything else (console noise); only `sb-result {json}` lines count, the last one, and
// only for the PR and head that were launched there.  Every value shown is checked against its form, so a line can't
// put links or markup in the table.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*$/;
const OUTCOMES = ["pass", "fail", "conflict", "infra"];
const ORDER = ["pass", "fail", "conflict", "infra", "no result"];

export function parseResults(text) {
  const out = new Map();
  for (const l of text.split("\n")) {
    const i = l.indexOf("sb-result {");
    if (i < 0) continue;
    let r;
    try { r = JSON.parse(l.slice(i + "sb-result ".length)); } catch { continue; }
    if (r?.v !== 1 || !Number.isInteger(r.pr) || !SHA.test(String(r.head)) || !OUTCOMES.includes(r.outcome)) continue;
    out.set(r.pr, r);
  }
  return out;
}

// Each launched PR's lines, from its own file only
export function readOwn(prs, base) {
  const out = new Map();
  for (const { pr, file } of prs) {
    const path = typeof file === "string" && file ? join(base, file) : null;
    out.set(pr, path && existsSync(path) ? parseResults(readFileSync(path, "utf8")) : new Map());
  }
  return out;
}

const names = (xs) => (Array.isArray(xs) ? xs.filter((x) => JOB.test(String(x))) : []);

// results: a Map from each launched PR to ITS OWN file's parsed lines (parseResults of that file alone)
export function table({ master, prs, results }) {
  const rows = prs.map(({ pr, head }) => {
    const r = results.get(pr)?.get(pr);
    if (!r || r.head !== head || (r.master !== undefined && r.master !== master)) return { pr, outcome: "no result", fail: [], flaky: [], missing: [], minutes: null, engine: null };
    return { pr, outcome: r.outcome, fail: names(r.fail), flaky: names(r.flaky), missing: names(r.missing), minutes: Number.isFinite(r.minutes) ? r.minutes : null, engine: r.engine === "rebuilt" ? "rebuilt" : r.engine === "pinned" ? "pinned" : null };
  });
  rows.sort((x, y) => ORDER.indexOf(x.outcome) - ORDER.indexOf(y.outcome) || x.pr - y.pr);
  const count = (o) => rows.filter((r) => r.outcome === o).length;
  const lines = [
    `# Every ready PR against master ${master.slice(0, 12)}`,
    "",
    `${rows.length} PRs: ${ORDER.map((o) => `${count(o)} ${o}`).join(", ")}; ${rows.filter((r) => r.flaky.length).length} with a flaky job.`,
    "",
    "Each row is read only from its own PR's VM. A PR's own code runs as the same user as its run, so a row is only as honest as that PR's code: a PR can forge its own row, never another's. The merge queue's CI stays the authority.",
    "",
    "| PR | outcome | failed jobs | missing | flaky (failed, then passed alone) | engine | min |",
    "|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| #${r.pr} | ${r.outcome} | ${r.fail.join(", ")} | ${r.missing.join(", ")} | ${r.flaky.join(", ")} | ${r.engine ?? ""} | ${r.minutes ?? ""} |`),
  ];
  return lines.join("\n") + "\n";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const argv = process.argv.slice(2);
  const at = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
  const master = at("--master"), prsFile = at("--prs");
  if (!SHA.test(String(master)) || !prsFile) {
    console.error("usage: table.mjs --master SHA --prs prs.jsonl");
    process.exit(2);
  }
  const prs = readFileSync(prsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  process.stdout.write(table({ master, prs, results: readOwn(prs, dirname(prsFile)) }));
}
