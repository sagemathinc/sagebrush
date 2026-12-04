#!/usr/bin/env node
// The one-night run's table: every PR's `sb-result` line (ci/pretest/oneshot.mjs), collected by the launcher from the
// VMs' serial consoles, as one markdown table against the one pinned master.
//
//   node ci/pretest/table.mjs --master SHA --prs prs.jsonl results.txt [more.txt ...] > table.md
//
// prs.jsonl is the launch list ({pr, head} per line): a PR in it with no line is "no result".  The inputs may hold
// anything else (console noise); only `sb-result {json}` lines count, the last per PR, and only for the head that
// was launched.  Every value shown is checked against its form, so a line can't put links or markup in the table.
import { readFileSync } from "node:fs";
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

const names = (xs) => (Array.isArray(xs) ? xs.filter((x) => JOB.test(String(x))) : []);

export function table({ master, prs, results }) {
  const rows = prs.map(({ pr, head }) => {
    const r = results.get(pr);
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
  const files = argv.filter((x, i) => !["--master", "--prs"].includes(x) && !["--master", "--prs"].includes(argv[i - 1]));
  if (!SHA.test(String(master)) || !prsFile || !files.length) {
    console.error("usage: table.mjs --master SHA --prs prs.jsonl results.txt ...");
    process.exit(2);
  }
  const prs = readFileSync(prsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const results = new Map();
  for (const f of files) for (const [k, v] of parseResults(readFileSync(f, "utf8"))) results.set(k, v);
  process.stdout.write(table({ master, prs, results }));
}
