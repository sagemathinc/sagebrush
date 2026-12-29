#!/usr/bin/env node
// When the nightly run (ci.yml's schedule, its long tier) fails, one open issue says so: "Nightly long tier is red",
// labelled backlog, made the first time and commented on after that, naming the failed jobs and, where their logs say,
// the failing suites and tests.  Nothing else watched the nightly run (the CI health ruling, Dec 1 2026: a flake moved to
// the long tier must still be seen).  When a nightly run passes, the issue stays open for a person to close.
//
//   node scripts/nightly-red.mjs       (ci.yml's nightly-red job: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID,
//                                       GITHUB_SERVER_URL from the runner)
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const TITLE = "Nightly long tier is red";
export const LABEL = "backlog";
const MAX_NAMES = 30;
// (each name and the whole body bounded: a very long failure line must not push the body past GitHub's 65,536
// characters, where the issue call would fail and the run go unreported)
const MAX_NAME = 300, MAX_BODY = 60000;

// The failing suites and tests a job's log names: the web-tests runner's FAILED lines, node:test's not-ok and ✖ lines,
// and the rows ("FAIL A14-1: ...") of a suite that never came to its end.  Each once, without the log's timestamps.
export function failuresIn(log) {
  const out = [], rows = [];
  const add = (s, to = out) => {
    s = s.trim();
    if (s && !to.includes(s)) to.push(s);
  };
  for (const raw of String(log).split("\n")) {
    // (node:test indents a nested subtest's lines: the ✖ and not-ok forms are read at any indent)
    const line = raw.replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z /, "").replace(/\r$/, "").trimStart();
    let m;
    if ((m = /^FAILED ([\w./-]+): (.+?)(?: \(exit [^)]*\))?(?: after [\d.]+s)?$/.exec(line))) { rows.length = 0; add(`${m[1]}: ${m[2]}`); }
    // (a suite that passed: what it printed names no failure)
    else if (/^END [\w./-]+: /.test(line)) rows.length = 0;
    // (a TAP "# TODO" or "# SKIP" directive marks a row node:test doesn't count as failed)
    else if ((m = /^not ok \d+ - (.+)$/.exec(line))) {
      if (!/\s#\s*(TODO|SKIP)\b/i.test(m[1])) add(m[1]);
    }
    else if ((m = /^✖ (.+?)(?: \([\d.]+m?s\))?$/.exec(line)) && !/^failing tests:?$/.test(m[1])) add(m[1]);
    // (a suite's own rows: its FAILED line stands for them, and a job stopped at its time limit has none after them)
    else if ((m = /^FAIL (.+)$/.exec(line))) add(m[1], rows);
  }
  return [...new Set([...out, ...rows])];
}

// The jobs to report, of a run's: the failed ones, and those stopped before their end, which GitHub calls "cancelled" at
// a time limit too, or "timed_out".  (ci only adds the others up)
export const reported = (jobs) => jobs.filter((j) => ["failure", "timed_out", "cancelled"].includes(j.conclusion) && j.name !== "ci" && j.name !== "nightly-red").map((j) => ({ ...j, stopped: j.conclusion !== "failure" }));

// The comment (or the new issue's body) for a run's failed jobs: [{name, url, stopped, failures: [...]}]
export function report(run, jobs) {
  // (every failed job and its log first, then the names: the cut below can drop names, never a job's link)
  const lines = [`The nightly run ${run.url} (${run.sha.slice(0, 12)}, ${run.date}) failed:`, ""];
  for (const j of jobs) lines.push(`- **${j.name}** ([log](${j.url}))${j.stopped ? ": stopped before its end (its time limit, or by hand)" : ""}`);
  lines.push("", "What their logs name:", "");
  for (const j of jobs) {
    lines.push(`- **${j.name}**`);
    for (const f of j.failures.slice(0, MAX_NAMES)) lines.push(`  - \`${(f.length > MAX_NAME ? f.slice(0, MAX_NAME) + "..." : f).replace(/`/g, "'")}\``);
    if (j.failures.length > MAX_NAMES) lines.push(`  - ... and ${j.failures.length - MAX_NAMES} more`);
    if (!j.failures.length) lines.push("  - (no failing test named in its log: see the log)");
  }
  lines.push("", "A test that fails here repeatedly is a flake to fix or a real regression; the CI flake rule applies.");
  const text = lines.join("\n");
  // (cut at a line's end, never inside a name's code span: an unclosed backtick would let the rest render as markdown)
  return text.length > MAX_BODY ? text.slice(0, text.lastIndexOf("\n", MAX_BODY)) + `\n\n(cut at ${MAX_BODY} characters: see the run)` : text;
}

// The open nightly-red issue's number, or null: the newest of the open issues the workflow's own login made, whatever
// their labels (a person may relabel it: a lookup by label made a second issue), matched by its exact title.  `list`
// returns every page's items (gh, or a test's stand-in).  (Not all open issues, and never a page's number: GitHub
// refuses page=100 of a long list with a 422, and seven red nights went unreported, Dec 23-29 2026.)
export const BOT = "github-actions[bot]";
export function findOpen(list, repo) {
  const items = list(`repos/${repo}/issues?state=open&creator=${encodeURIComponent(BOT)}&per_page=100`);
  if (!Array.isArray(items)) throw new Error("nightly-red: the open issues can't be read");
  return items.find((i) => i.title === TITLE && !i.pull_request)?.number ?? null;
}

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28, input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });

function main() {
  const repo = process.env.GITHUB_REPOSITORY, id = process.env.GITHUB_RUN_ID;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "") || !/^\d+$/.test(id ?? "")) throw new Error("nightly-red: needs GITHUB_REPOSITORY and GITHUB_RUN_ID");
  const run = JSON.parse(gh(["api", `repos/${repo}/actions/runs/${id}`]));
  if (run.event !== "schedule") throw new Error(`nightly-red: only for the nightly run (this one is ${run.event})`);
  const jobs = gh(["api", "--paginate", `repos/${repo}/actions/runs/${id}/jobs?per_page=100`, "--jq", ".jobs[] | {id, name, html_url, conclusion}"]).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const failed = reported(jobs).map((j) => {
    let log = "";
    try {
      log = gh(["api", `repos/${repo}/actions/jobs/${j.id}/logs`]);
    } catch {}
    return { name: j.name, url: j.html_url, stopped: j.stopped, failures: failuresIn(log) };
  });
  const body = report({ url: run.html_url, sha: run.head_sha, date: run.created_at.slice(0, 10) }, failed);
  const open = findOpen((path) => gh(["api", "--paginate", path, "--jq", ".[] | {number, title, pull_request}"]).split("\n").filter(Boolean).map((l) => JSON.parse(l)), repo);
  if (open !== null) {
    gh(["api", `repos/${repo}/issues/${open}/comments`, "-F", "body=@-"], body);
    console.log(`nightly-red: commented on #${open}`);
  } else {
    const n = JSON.parse(gh(["api", `repos/${repo}/issues`, "-f", `title=${TITLE}`, "-f", `labels[]=${LABEL}`, "-F", "body=@-", "--jq", "{number}"], body)).number;
    console.log(`nightly-red: opened #${n}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
