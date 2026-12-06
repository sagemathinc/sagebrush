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
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*$/;
const OUTCOMES = ["pass", "fail", "conflict", "infra"];
const ORDER = ["pass", "fail", "conflict", "infra", "no result"];

// (accept: only the lines it accepts are kept, so a later line for another head can't displace the one wanted)
export function parseResults(text, accept = () => true) {
  const out = new Map();
  for (const l of text.split("\n")) {
    // (at the line's start, after at most a console timestamp: never inside another line, such as a job's sb-log tail)
    const m = /^(?:\[[^\]]*\]\s*)?sb-result (\{.*)$/.exec(l.replace(/\r$/, ""));
    if (!m) continue;
    let r;
    try { r = JSON.parse(m[1]); } catch { continue; }
    if (r?.v !== 1 || !Number.isInteger(r.pr) || !SHA.test(String(r.head)) || !OUTCOMES.includes(r.outcome)) continue;
    if (!accept(r)) continue;
    out.set(r.pr, r);
  }
  return out;
}

// Each launched PR's line, from its own file only: its own PR, the head launched and, given, the master launched
export function readOwn(prs, base, master = null) {
  const out = new Map();
  for (const { pr, head, file } of prs) {
    const path = typeof file === "string" && file ? join(base, file) : null;
    const accept = (r) => r.pr === pr && r.head === head && (master === null || r.master === master);
    out.set(pr, path && existsSync(path) ? parseResults(readFileSync(path, "utf8"), accept) : new Map());
  }
  return out;
}

const names = (xs) => (Array.isArray(xs) ? xs.filter((x) => JOB.test(String(x))) : []);

// The control's line (master itself, pr 0, head = master) from its own file: each job's state on master (pass, fail,
// flaky, missing), or null when there's no usable control (none, or one that was infra or a conflict)
export function controlStates(text, master) {
  const c = parseResults(text, (r) => r.pr === 0 && r.head === master && r.master === master).get(0);
  if (!c || (c.outcome !== "pass" && c.outcome !== "fail") || c.truncated || !c.jobs || typeof c.jobs !== "object") return null;
  return new Map(Object.entries(c.jobs).filter(([n, v]) => JOB.test(n) && Array.isArray(v) && ["pass", "fail", "flaky", "missing"].includes(v[0])).map(([n, v]) => [n, v[0]]));
}
// The jobs that pass on master (controlStates' passes), or null
export function controlPasses(text, master) {
  const s = controlStates(text, master);
  return s && new Set([...s].filter(([, v]) => v === "pass").map(([n]) => n));
}

// results: a Map from each launched PR to ITS OWN file's parsed lines (parseResults of that file alone); control: each
// job's state on master (controlStates), or null for no control
export function table({ master, prs, results, control = null }) {
  const rows = prs.map(({ pr, head }) => {
    const r = results.get(pr)?.get(pr);
    if (!r || r.head !== head || r.master !== master) return { pr, outcome: "no result", fail: [], flaky: [], missing: [], env: [], minutes: null, engine: null };
    const row = { pr, outcome: r.outcome, fail: names(r.fail), flaky: names(r.flaky), missing: names(r.missing), env: [], minutes: Number.isFinite(r.minutes) ? r.minutes : null, engine: r.engine === "rebuilt" ? "rebuilt" : r.engine === "pinned" ? "pinned" : null };
    // (a job that the control ran and that failed or was missing there too is the environment's; one the control didn't
    //  run, or passed, counts against the PR. A line cut to fit (truncated) may not list every failure: its own outcome
    //  stands)
    if (control && !r.truncated && (row.outcome === "pass" || row.outcome === "fail")) {
      const envOf = (n) => ["fail", "missing"].includes(control.get(n));
      row.env = [...row.fail, ...row.missing].filter(envOf);
      row.fail = row.fail.filter((n) => !envOf(n));
      row.missing = row.missing.filter((n) => !envOf(n));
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
    ...(control ? [`Against a control run of master itself: ${[...control.values()].filter((v) => v === "pass").length} jobs pass there; a job that fails or is missing on master too is listed as env and not counted. A job that flaked on the control can hide a real failure of that job here, so env is worth a second look.`, ""] : []),
    "Each row is read only from its own PR's VM. A PR's own code runs as the same user as its run, so a row is only as honest as that PR's code: a PR can forge its own row, never another's. The merge queue's CI stays the authority.",
    "",
    "| PR | outcome | failed jobs | missing | flaky (failed, then passed alone) | env (fails on master too) | engine | min |",
    "|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| #${r.pr} | ${r.outcome} | ${r.fail.join(", ")} | ${r.missing.join(", ")} | ${r.flaky.join(", ")} | ${r.env.join(", ")} | ${r.engine ?? ""} | ${r.minutes ?? ""} |`),
  ];
  return lines.join("\n") + "\n";
}

// (whether node was started with this file: node's own import.meta.main where it has one (24.2+); ctl-1 runs ci/pretest
//  through /opt/pretest-ctl/current, a link that a deploy may swap while it starts)
const isMain = () => {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  // (an older node: its entry's URL is argv[1] as given under --preserve-symlinks-main, else argv[1]'s real path; only
  //  that one is compared, so the entry and a copy of it imported by its other path are never both main)
  const keep = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? "").split(/\s+/)].includes("--preserve-symlinks-main");
  try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }
};
if (isMain()) {
  const argv = process.argv.slice(2);
  const at = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
  const master = at("--master"), prsFile = at("--prs"), controlFile = at("--control");
  if (!SHA.test(String(master)) || !prsFile) {
    console.error("usage: table.mjs --master SHA --prs prs.jsonl");
    process.exit(2);
  }
  const prs = readFileSync(prsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const control = controlFile ? controlStates(readFileSync(controlFile, "utf8"), master) : null;
  if (controlFile && !control) {
    console.error(`table.mjs: ${controlFile} has no control line (pr 0, head = master ${master})`);
    process.exit(2);
  }
  process.stdout.write(table({ master, prs, results: readOwn(prs, dirname(prsFile), master), control }));
}
