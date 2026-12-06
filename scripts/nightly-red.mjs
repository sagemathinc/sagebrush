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
// and the scripts' own "FAIL"/"FAILED:" summaries.  Each once, in order, without the log's timestamps.
export function failuresIn(log) {
  const out = [];
  const add = (s) => {
    s = s.trim();
    if (s && !out.includes(s)) out.push(s);
  };
  for (const raw of String(log).split("\n")) {
    // (node:test indents a nested subtest's lines: the ✖ and not-ok forms are read at any indent)
    const line = raw.replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z /, "").replace(/\r$/, "").trimStart();
    let m;
    if ((m = /^FAILED ([\w./-]+): (.+?)(?: \(exit [^)]*\))?(?: after [\d.]+s)?$/.exec(line))) add(`${m[1]}: ${m[2]}`);
    // (a TAP "# TODO" or "# SKIP" directive marks a row node:test doesn't count as failed)
    else if ((m = /^not ok \d+ - (.+)$/.exec(line))) {
      if (!/\s#\s*(TODO|SKIP)\b/i.test(m[1])) add(m[1]);
    }
    else if ((m = /^✖ (.+?)(?: \([\d.]+m?s\))?$/.exec(line)) && !/^failing tests:?$/.test(m[1])) add(m[1]);
  }
  return out;
}

// The comment (or the new issue's body) for a run's failed jobs: [{name, url, failures: [...]}]
export function report(run, jobs) {
  // (every failed job and its log first, then the names: the cut below can drop names, never a job's link)
  const lines = [`The nightly run ${run.url} (${run.sha.slice(0, 12)}, ${run.date}) failed:`, ""];
  for (const j of jobs) lines.push(`- **${j.name}** ([log](${j.url}))`);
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

// The open nightly-red issue's number, or null: every page of the open issues read, whatever their labels (a person may
// relabel it: a lookup by label made a second issue), the newest first, matched by its exact title.  (`api` returns one page's array: a test's stand-in, or gh.)
export function findOpen(api, repo) {
  // (until a short page: the open issues may run past 5,000; the bound only stops a reader that never ends)
  for (let page = 1; page <= 1000; page++) {
    const items = api(`repos/${repo}/issues?state=open&per_page=100&page=${page}`);
    if (!Array.isArray(items)) throw new Error("nightly-red: the open issues can't be read");
    const hit = items.find((i) => i.title === TITLE && !i.pull_request);
    if (hit) return hit.number;
    if (items.length < 100) return null;
  }
  throw new Error("nightly-red: more than 100,000 open issues: the lookup stops");
}

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28, input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });

function main() {
  const repo = process.env.GITHUB_REPOSITORY, id = process.env.GITHUB_RUN_ID;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "") || !/^\d+$/.test(id ?? "")) throw new Error("nightly-red: needs GITHUB_REPOSITORY and GITHUB_RUN_ID");
  const run = JSON.parse(gh(["api", `repos/${repo}/actions/runs/${id}`]));
  if (run.event !== "schedule") throw new Error(`nightly-red: only for the nightly run (this one is ${run.event})`);
  const jobs = gh(["api", "--paginate", `repos/${repo}/actions/runs/${id}/jobs?per_page=100`, "--jq", ".jobs[] | select(.conclusion == \"failure\" or .conclusion == \"timed_out\") | {id, name, html_url}"])
    .split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((j) => j.name !== "ci" && j.name !== "nightly-red");
  const failed = jobs.map((j) => {
    let log = "";
    try {
      log = gh(["api", `repos/${repo}/actions/jobs/${j.id}/logs`]);
    } catch {}
    return { name: j.name, url: j.html_url, failures: failuresIn(log) };
  });
  const body = report({ url: run.html_url, sha: run.head_sha, date: run.created_at.slice(0, 10) }, failed);
  const open = findOpen((path) => JSON.parse(gh(["api", path])), repo);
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
