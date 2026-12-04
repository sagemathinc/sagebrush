#!/usr/bin/env node
// The one-night run's table: every PR's `sb-result` line (ci/pretest/oneshot.mjs), collected by the launcher from the
// VMs' serial consoles, as one markdown table against the one pinned master.
//
//   node ci/pretest/table.mjs --master SHA --prs prs.jsonl [--control FILE] > table.md
//
// --control FILE: the console of the run of master itself (oneshot --pr 0). A job that fails or is missing there too
// is the environment's, shown as "env" and not counted; a PR fails only on jobs that pass on master.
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
    // (at the line's start, after at most a console timestamp: never inside another line, such as a job's sb-log tail)
    const m = /^(?:\[[^\]]*\]\s*)?sb-result (\{.*)$/.exec(l.replace(/\r$/, ""));
    if (!m) continue;
    let r;
    try { r = JSON.parse(m[1]); } catch { continue; }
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

// The control's line (master itself, pr 0, head = master) from its own file: the jobs that pass on master, or null
export function controlPasses(text, master) {
  const c = parseResults(text).get(0);
  if (!c || c.head !== master || c.master !== master || !c.jobs || typeof c.jobs !== "object") return null;
  return new Set(Object.entries(c.jobs).filter(([n, v]) => JOB.test(n) && Array.isArray(v) && v[0] === "pass").map(([n]) => n));
}

// results: a Map from each launched PR to ITS OWN file's parsed lines (parseResults of that file alone); control: the
// set of jobs that pass on master (controlPasses), or null for no control
export function table({ master, prs, results, control = null }) {
  const rows = prs.map(({ pr, head }) => {
    const r = results.get(pr)?.get(pr);
    if (!r || r.head !== head || (r.master !== undefined && r.master !== master)) return { pr, outcome: "no result", fail: [], flaky: [], missing: [], env: [], minutes: null, engine: null };
    const row = { pr, outcome: r.outcome, fail: names(r.fail), flaky: names(r.flaky), missing: names(r.missing), env: [], minutes: Number.isFinite(r.minutes) ? r.minutes : null, engine: r.engine === "rebuilt" ? "rebuilt" : r.engine === "pinned" ? "pinned" : null };
    if (control && (row.outcome === "pass" || row.outcome === "fail")) {
      // (only a job that passes on master counts against the PR; the rest is the environment's)
      row.env = [...row.fail, ...row.missing].filter((n) => !control.has(n));
      row.fail = row.fail.filter((n) => control.has(n));
      row.missing = row.missing.filter((n) => control.has(n));
      row.outcome = row.fail.length || row.missing.length ? "fail" : "pass";
    }
    return row;
  });
  rows.sort((x, y) => ORDER.indexOf(x.outcome) - ORDER.indexOf(y.outcome) || x.pr - y.pr);
  const count = (o) => rows.filter((r) => r.outcome === o).length;
  const lines = [
    `# Every ready PR against master ${master.slice(0, 12)}`,
    "",
    `${rows.length} PRs: ${ORDER.map((o) => `${count(o)} ${o}`).join(", ")}; ${rows.filter((r) => r.flaky.length).length} with a flaky job.`,
    "",
    ...(control ? [`Against a control run of master itself: ${control.size} jobs pass there; a job that fails or is missing on master too is listed as env and not counted. A job that flaked on the control can hide a real failure of that job here, so env is worth a second look.`, ""] : []),
    "Each row is read only from its own PR's VM. A PR's own code runs as the same user as its run, so a row is only as honest as that PR's code: a PR can forge its own row, never another's. The merge queue's CI stays the authority.",
    "",
    "| PR | outcome | failed jobs | missing | flaky (failed, then passed alone) | env (fails on master too) | engine | min |",
    "|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| #${r.pr} | ${r.outcome} | ${r.fail.join(", ")} | ${r.missing.join(", ")} | ${r.flaky.join(", ")} | ${r.env.join(", ")} | ${r.engine ?? ""} | ${r.minutes ?? ""} |`),
  ];
  return lines.join("\n") + "\n";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const argv = process.argv.slice(2);
  const at = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
  const master = at("--master"), prsFile = at("--prs"), controlFile = at("--control");
  if (!SHA.test(String(master)) || !prsFile) {
    console.error("usage: table.mjs --master SHA --prs prs.jsonl");
    process.exit(2);
  }
  const prs = readFileSync(prsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const control = controlFile ? controlPasses(readFileSync(controlFile, "utf8"), master) : null;
  if (controlFile && !control) {
    console.error(`table.mjs: ${controlFile} has no control line (pr 0, head = master ${master})`);
    process.exit(2);
  }
  process.stdout.write(table({ master, prs, results: readOwn(prs, dirname(prsFile)), control }));
}
