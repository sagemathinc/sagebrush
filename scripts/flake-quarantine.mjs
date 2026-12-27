#!/usr/bin/env node
// The automatic flake quarantine's detector: a test that failed in a CI run and passed on the same code, in a change
// that doesn't touch it, is a flake.  Hourly, from ci.yml's runs (the trains and stress runs, pull requests whose head
// branch is batch/*, and the pushes to master and track/* branches: the merge queue is no longer used, and its retry
// records, which this read until Dec 13 2026, stopped coming, so it saw nothing for days), each such test gets:
//   - one issue (labels flake-quarantine and tech-debt), naming it, every run it failed in, and its 2-day deadline;
//     an issue open past the deadline is escalated (label flake-escalated, and a comment saying so), once;
//   - an entry in test/quarantine.json (scripts/quarantine.mjs: skipped in the gate, run in the long tier), expiring 7
//     days after its issue opened, through one pull request from QUARANTINE_BRANCH that changes only that file, opened
//     by the pins App so CI runs on it; it is queued by a person after its review, never by this script.  A security,
//     unsafe-Rust or records test, and a web suite, get an entry like any other (no flaky test stays on the gate:
//     William, Dec 13 2026; they still run nightly), and their issue says what they are and that their owner fixes
//     them; a web entry is its whole suite (scripts/web-tests.mjs skips a listed suite, never one test in it).  A test
//     it can't skip (a file CI runs outside the wrapper, a failure of a whole file) gets its issue only, which says why;
//   - when an entry expires with its issue still open, the issue is escalated, and the entry left as it is: the test
//     isn't put back on the gate, and the entry isn't renewed, without a person deciding; an entry whose issue was
//     closed leaves the list in the same pull request, the test back on the gate; closed other than as fixed (not
//     planned, a duplicate, no reason), the issue says so, once.
// More than MAX_NEW new flaky tests in one run is not flakiness: one "many tests flaky at once" issue instead.
//
// "Passed on the same code" is one of (the same job, its name with its matrix values, in both):
//   - another attempt of the same run (a rerun: GitHub's run attempts), the job failing in one and passing in another;
//   - another run of the same event at the same tree (the stress sweep: ten batch/stress-* pull requests whose heads
//     differ only by empty commits or workflow-only edits, so their head commits' trees are compared, not their shas;
//     a push's run and a pull request's never compare, since the gate skips the quarantined tests a push runs).
// The failing tests are parsed from the failed job's own log (scripts/flake-classify.mjs's failingTests), and the
// passing job's log must show each of them run and passed (a job passes with a quarantined test skipped).  A run whose
// change touches the test (a train's pull request at the revision the run tested, every commit of a push) doesn't
// count: a new flaky test is its change's bug.  A stress run's failures are checked against no change (it has none of
// its own).  Whatever isn't known (a log naming only some failures, a change GitHub can't list whole, or without a
// file's patch) counts for nothing: a test is quarantined only when shown flaky.
//
//   node scripts/flake-quarantine.mjs [--hours N] [--dry-run]
//            the runs created in the last N hours (default 4); --dry-run prints what it would do.
//            Environment: GITHUB_TOKEN (actions read, issues write), GH_TOKEN (the pins App's: contents and pull
//            requests write, for QUARANTINE_BRANCH and its pull request only), GITHUB_REPOSITORY.
//
// The runs run pull requests' code, so nothing a run uploaded is read: its jobs, their conclusions and their logs come
// from GitHub's own records, and a log is parsed as text here.
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { crateDirs, failingTests, lines, repoAt, resolveSources, touches } from "./flake-classify.mjs";
import { LIST, MAX_DAYS, UNWIRED, problems } from "./quarantine.mjs";

export const LABEL = "flake-quarantine", ESCALATED = "flake-escalated", DEBT = "tech-debt";
export const QUARANTINE_BRANCH = "pins/quarantine";
export const DEADLINE_DAYS = 2, MAX_NEW = 5;
export const HEALTH_TITLE = "Merge queue: many tests flaky at once";
// (a security, unsafe-Rust or records test: quarantined like any other since Dec 13 2026, its issue naming its owner)
const PROTECTED = /security|unsafe|records/i;
// (the body's first line only: a test name quoted further down can't pose as the marker)
const MARK = /^<!-- flake-quarantine (\{.*?\}) -->/;

const SHA = /^[0-9a-f]{40}$/;
const day = (iso) => iso.slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const keyOf = (t) => JSON.stringify([t.suite, t.name, t.file ?? null, t.binary ?? null]);
// (a name in an issue: one line, bounded, in a code span that can't be closed early)
const code = (s) => "`" + String(s).replace(/[`\r\n]/g, "'").slice(0, 300) + "`";

// Why a test can't be skipped automatically; null when it can.  (A security, unsafe-Rust or records test, and a web
// suite, were never skipped by the bot until Dec 13 2026; now they are, and ownerNote says so in their issue.)
export function noSkip(t) {
  if (t.wholeFile) return "the whole file failed, not one test";
  if (t.suite === "node" && Object.hasOwn(UNWIRED, t.file)) return `${t.file} is also run by ${UNWIRED[t.file]}, which doesn't read the list`;
  if (t.suite !== "node" && t.suite !== "rust" && t.suite !== "web") return `a ${t.suite} test`;
  return null;
}

export const isProtected = (t) => PROTECTED.test(`${t.name} ${t.file ?? ""} ${t.binary ?? ""}`);

// What a test's issue says of a test whose owner must look at it, quarantined or not; null for any other.
export function ownerNote(t) {
  if (isProtected(t)) return "a security, unsafe-Rust or records test: its owner fixes it (quarantined like any other since Dec 13 2026; it still runs nightly)";
  // (a web suite's name doesn't say whether it is a security or records suite: test-frame-ancestors.mjs and
  // test-signer-gate-census.mjs are, and PROTECTED misses them)
  if (t.suite === "web") return "a web suite, quarantined whole: it may guard security or records (its name doesn't say), so its owner fixes it";
  return null;
}

// Why a test gets its issue only: noSkip's reasons, or its entry wouldn't be a well-formed list entry (a name too long,
// a rust path or binary id a filter can't take): the list is never proposed malformed, so one such test can't stop the
// others' entries
export function skipReason(t) {
  const why = noSkip(t);
  if (why) return why;
  const bad = problems([entry(t, 1, "2026-01-01", [1])]);
  return bad.length ? `its entry would be malformed (${bad[0].replace(/^entry 0(?: \(.*\))?: /, "")})` : null;
}

const entry = (t, issue, since, runs) => ({ suite: t.suite, name: t.name, ...(t.file ? { file: t.file } : {}), ...(t.binary ? { binary: t.binary } : {}), issue, since, expires: addDays(since, MAX_DAYS), evidence: runs.slice(0, 20) });

// An issue's flake: {key, test, runs} from its marker, or null.
export function readIssue(issue) {
  if (issue.title === HEALTH_TITLE) return null;
  const m = MARK.exec(issue.body ?? "");
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    if (!v.test || !Array.isArray(v.runs)) return null;
    return { key: keyOf(v.test), test: v.test, runs: v.runs.filter((r) => Number.isInteger(r)) };
  } catch {
    return null;
  }
}

export function issueBody(test, runs, opened, repoUrl, why) {
  const { sources, touched, ...plain } = test;
  const lines = [
    `<!-- flake-quarantine ${JSON.stringify({ test: plain, runs }).replace(/-->/g, "--\\u003e")} -->`,
    `A CI run failed on this test, and the same job passed on the same code (another attempt of the run, or another run at the same tree), in a change that doesn't touch the test: a flake (the CI flake rule).`,
    "",
    `- suite: ${test.suite}`,
    `- test: ${code(test.name)}`,
    ...(test.file ? [`- file: ${code(test.file)}`] : []),
    ...(test.binary ? [`- nextest binary: ${code(test.binary)}`] : []),
    `- due: ${addDays(opened, DEADLINE_DAYS)} (fixed, or escalated)`,
    ...(ownerNote(test) ? [`- owner: ${ownerNote(test)}`] : []),
    why ? `- not quarantined automatically: ${why}` : `- quarantined in test/quarantine.json until ${addDays(opened, MAX_DAYS)}: skipped in the gate, still run in the long tier`,
    "",
    "Failed in:",
    ...runs.map((r) => `- ${repoUrl}/actions/runs/${r}`),
    "",
    "A fix changes the test only, and removes its entry from test/quarantine.json in the same pull request.",
  ];
  return lines.join("\n");
}

// What to do, from the flakes found, the open and recently closed flake issues, and the list: a plan, no side effects.
//   flakes: [{test, run}]; issues: [{number, state, state_reason, labels: [names], created_at, body}]; list: entries
export function plan({ flakes, issues, list, today }) {
  const byKey = new Map();
  for (const i of issues) {
    const f = readIssue(i);
    // (an open issue wins over a closed one for the same test, whichever the list gives first)
    if (f && (i.state === "open" || byKey.get(f.key)?.state !== "open")) byKey.set(f.key, { ...i, flake: f });
  }
  const found = new Map();
  for (const { test, run } of flakes) {
    const k = keyOf(test);
    const e = found.get(k) ?? { test, runs: [] };
    if (!e.runs.includes(run)) e.runs.push(run);
    found.set(k, e);
  }
  const out = { open: [], update: [], escalate: [], health: null, add: [], remove: [] };
  const fresh = [...found.entries()].filter(([k]) => byKey.get(k)?.state !== "open");
  if (fresh.length > MAX_NEW) {
    out.health = { count: fresh.length, tests: fresh.map(([, e]) => e.test.name), runs: [...new Set(fresh.flatMap(([, e]) => e.runs))] };
  } else {
    for (const [, e] of fresh) out.open.push({ test: e.test, runs: e.runs.sort((a, b) => a - b), why: skipReason(e.test) });
  }
  for (const [k, e] of found) {
    const i = byKey.get(k);
    if (i?.state !== "open") continue;
    const runs = [...new Set([...i.flake.runs, ...e.runs])].sort((a, b) => a - b);
    if (runs.length > i.flake.runs.length) out.update.push({ number: i.number, test: i.flake.test, runs, created: day(i.created_at) });
  }
  // the deadline, and an expired entry with its issue open: escalated once
  const escalated = new Set();
  for (const i of issues) {
    if (i.state !== "open" || !readIssue(i) || i.labels.includes(ESCALATED)) continue;
    if (addDays(day(i.created_at), DEADLINE_DAYS) < today) out.escalate.push({ number: i.number, why: `open past its ${DEADLINE_DAYS}-day deadline` }), escalated.add(i.number);
  }
  for (const e of list) {
    const i = issues.find((x) => x.number === e.issue);
    if (!i) continue;
    if (i.state === "open" && e.expires < today && !i.labels.includes(ESCALATED) && !escalated.has(i.number)) {
      out.escalate.push({ number: i.number, why: `its quarantine expired ${e.expires}: the entry stays until a person decides (fix, or renew)` });
      escalated.add(i.number);
    }
    if (i.state === "closed") {
      // (a closed issue never keeps its test off the gate: closed as fixed, the fix's pull request should have taken the
      // entry out; closed otherwise, a person chose not to fix it here, which they are told)
      out.remove.push(e);
      if (i.state_reason !== "completed" && !i.labels.includes(ESCALATED) && !escalated.has(i.number)) {
        out.escalate.push({ number: i.number, why: `closed (${i.state_reason ?? "no reason"}) while its test was quarantined: the entry leaves the list, and the test runs in the gate again` });
        escalated.add(i.number);
      }
    }
  }
  // entries for every open flake issue whose test can be skipped and isn't listed (the issue number known: an issue
  // opened in this run is added on the next one)
  const listed = new Set(list.map((e) => keyOf({ suite: e.suite, name: e.name, file: e.file, binary: e.binary })));
  for (const [k, i] of byKey) {
    if (i.state !== "open" || listed.has(k) || skipReason(i.flake.test)) continue;
    const since = day(i.created_at);
    if (addDays(since, MAX_DAYS) < today) continue; // (past its 7 days before it was ever listed: escalated instead)
    out.add.push(entry(i.flake.test, i.number, since, i.flake.runs));
  }
  return out;
}

// The list after a plan: its removals gone, its additions appended; refused unless well formed.
export function nextList(list, p) {
  const gone = new Set(p.remove.map((e) => keyOf(e)));
  const next = [...list.filter((e) => !gone.has(keyOf(e))), ...p.add];
  const bad = problems(next);
  if (bad.length) throw new Error(`flake-quarantine: the new list is malformed:\n${bad.join("\n")}`);
  return next;
}

// ---- GitHub
const sleepSync = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// (gh with exactly this token: the workflow's for reading runs, jobs, commits and logs and for issues, the App's only for
// the list's branch and pull request; raw: the answer's bytes)
export const ghWith = (token, raw = false) => (args, input) =>
  execFileSync("gh", args, { encoding: raw ? "buffer" : "utf8", maxBuffer: raw ? 1 << 24 : 1 << 28, input, env: { ...process.env, GH_TOKEN: token }, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
// (the same as a promise, for questions asked beside each other)
export const ghAsk = (token) => (args) => new Promise((ok, no) => execFile("gh", args, { maxBuffer: 1 << 28, env: { ...process.env, GH_TOKEN: token } }, (e, out) => (e ? no(e) : ok(out))));
const json = (s) => (s.trim() ? JSON.parse(s) : null);

// What collect asks first, the runs of an event and the jobs of a run's each attempt, as gh's arguments.
const paged = (path) => ["api", "--paginate", "--slurp", path];
const runsPath = (repo, event, since) => `repos/${repo}/actions/workflows/ci.yml/runs?event=${event}&created=>=${since}&per_page=100`;
// (a rerun's jobs in smaller pages: GitHub takes about 10 s to list 70 of them at once, and answers 502 past that)
const jobsPaths = (repo, r) => Array.from({ length: r.run_attempt ?? 1 }, (_, i) => `repos/${repo}/actions/runs/${r.id}/attempts/${i + 1}/jobs?per_page=${i ? 30 : 100}`);
// (the runs whose jobs are read, each once: a run that starts while the list is read moves the others down it, so one can
// be at the end of a page and at the start of the next)
const wanted = (runs, repo) => [...new Map(runs.filter((r) => r.status === "completed" && sourceOf(r, repo)).map((r) => [r.id, r])).values()];

// gh, with those answers read ahead, `width` at a time: two days have hundreds of runs, a second or more each, and one after
// another they took over 20 minutes (Dec 24 2026).  Only an answer is kept, given once; a question that failed here is
// asked again by collect, which has the retries and says what stays unread.  ask is gh as a promise.
export async function readAhead(gh, ask, repo, since, width = 8) {
  const got = new Map();
  const all = async (paths) => {
    const left = [...paths];
    await Promise.all(Array.from({ length: width }, async () => {
      for (let p; (p = left.shift()) !== undefined; ) {
        try {
          got.set(p, await ask(paged(p)));
        } catch {}
      }
    }));
  };
  const lists = ["pull_request", "push"].map((event) => runsPath(repo, event, since));
  await all(lists);
  const runs = lists.flatMap((p) => json(got.get(p) ?? "") ?? []).flatMap((p) => p.workflow_runs ?? []);
  await all(wanted(runs, repo).flatMap((r) => jobsPaths(repo, r)));
  return (args, input) => {
    const p = args.at(-1);
    if (input !== undefined || !got.has(p) || JSON.stringify(args) !== JSON.stringify(paged(p))) return gh(args, input);
    const s = got.get(p);
    got.delete(p);
    return s;
  };
}

// What a ci.yml run is to the detector: "train" or "stress" (a pull request from this repository whose head branch is
// batch/*, batch/stress-* the stress sweep's), "push" (to master or a track/* branch), or null (not read: any other
// pull request, a fork's batch/* branch included, a merge group, the schedule, a dispatch).
export function sourceOf(run, repo) {
  const branch = String(run.head_branch ?? "");
  if (run.event === "pull_request") {
    if (run.head_repository?.full_name !== repo || !branch.startsWith("batch/")) return null;
    return branch.startsWith("batch/stress-") ? "stress" : "train";
  }
  if (run.event === "push" && (branch === "master" || branch.startsWith("track/"))) return "push";
  return null;
}

// A change's diff as flake-classify's touches reads it, from GitHub's file list ({filename, previous_filename, patch,
// changes}): {files, text}; undefined when a changed file comes without its patch (GitHub leaves out a large one's), so
// its changed lines, which may name the test, aren't known (a binary file, or a rename alone, changes no line).
export function diffOf(files) {
  const names = new Set(), text = [];
  for (const f of files) {
    names.add(f.filename);
    if (f.previous_filename) names.add(f.previous_filename);
    if (typeof f.patch !== "string" && !(f.changes === 0)) return undefined;
    for (const l of String(f.patch ?? "").split("\n")) if (/^[+-]/.test(l)) text.push(l.slice(1));
  }
  return { files: names, text: text.join("\n") };
}

// Whether a job's log shows the test run and passed: a job passes with a test it didn't run (a quarantined test or web
// suite, skipped in the gate; a suite that skips itself), so its success alone proves nothing (the review of #14267).
//   rust: nextest's PASS line for its binary and name; node: node:test's "✔ NAME" (the spec reporter doesn't say the
//   file: a test of the same name in another file of the job counts); web: web-tests' START line naming its script,
//   and no FAILED line naming it.  A whole file's failure names no test, so it is never shown passed.
export function passedIn(log, t) {
  const ls = lines(log);
  if (t.suite === "rust")
    return ls.some((l) => {
      const m = /^\s*PASS\s+\[\s*[\d.]+s\]\s+(?:\(\s*\d+\/\d+\)\s+)?(\S+)\s+(\S+)\s*$/.exec(l);
      return !!m && m[1] === t.binary && m[2] === t.name;
    });
  if (t.suite === "node") return !t.wholeFile && ls.some((l) => /^\s*✔ (.+?)(?: \([\d.]+m?s\))?$/.exec(l)?.[1] === t.name);
  if (t.suite === "web") {
    const names = (l, re) => re.test(l) && l.split(/\s+/).includes(t.name);
    return ls.some((l) => names(l, /^START \S+: /)) && !ls.some((l) => names(l, /^FAILED /));
  }
  return false;
}

// The flakes among runs: [{test, run}].  runs: [{id, event, tree, jobs: [{id, name, conclusion}] (every attempt's),
// diff()}]: diff() is the run's change ({files, text}), null for a stress run (no change of its own), undefined when
// it isn't known (a run whose failures then don't count).  The runs of one event at one tree are one group (a run
// without a tree, its own); within a group, a job that failed (in an attempt of a run) and passed (in another attempt
// of it, or in another run) under the same name: each test its failed attempt's log names, all of them, that a passed
// one's log shows passing (passedIn) is a flake, except one the failed run's change touches.  log(job id) is a job's
// log.
export function flakesIn(runs, logOf, crates = {}, at = repoAt()) {
  const logs = new Map();
  const log = (id) => (logs.has(id) ? logs.get(id) : (logs.set(id, logOf(id)), logs.get(id)));
  const groups = new Map();
  for (const r of runs) {
    const k = r.tree ? `${r.event}\0${r.tree}` : `run\0${r.id}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out = [];
  for (const group of groups.values()) {
    const byName = new Map();
    for (const r of group)
      for (const j of r.jobs) {
        const e = byName.get(j.name) ?? { failed: [], passed: [] };
        if (j.conclusion === "failure") e.failed.push({ job: j, run: r });
        else if (j.conclusion === "success") e.passed.push(j);
        byName.set(j.name, e);
      }
    for (const [name, e] of byName) {
      if (!e.passed.length) continue;
      for (const { job, run } of e.failed) {
        const { tests, complete } = failingTests(log(job.id), crates);
        if (!complete) {
          console.error(`flake-quarantine: run ${run.id}'s ${name} (job ${job.id}): its log doesn't name every failure: skipped`);
          continue;
        }
        const diff = run.diff();
        if (diff === undefined) {
          console.error(`flake-quarantine: run ${run.id}: its change isn't known, so whether it touches ${tests.map((t) => t.name).join(", ")} isn't: skipped`);
          continue;
        }
        for (const test of tests) {
          if (diff && touches(diff, resolveSources({ ...test, sources: [...(test.sources ?? [])] }, at, crates))) {
            console.error(`flake-quarantine: run ${run.id}: ${test.name} failed and passed, but its change touches it: its own bug, not a flake`);
            continue;
          }
          if (!e.passed.some((j) => passedIn(log(j.id), test))) {
            console.error(`flake-quarantine: run ${run.id}: ${test.name} failed, and no passing ${name} shows it passed (skipped there, or not run): not a flake`);
            continue;
          }
          out.push({ test: { ...test, sources: undefined, touched: undefined }, run: run.id });
        }
      }
    }
  }
  return out;
}

// The flakes in ci.yml's trains, stress runs and pushes created since `since` (ISO): [{test, run}], each read from
// GitHub.  (A change GitHub lists 300 files of, its comparison's limit, isn't known whole, so its run's failures don't
// count.)  A run whose jobs GitHub doesn't give is left out and added to `unread`, so that one doesn't keep every other
// run's flakes from being filed; `pause` waits that many ms before a question GitHub failed at is asked again.
export function collect(gh, repo, since, crates, at = repoAt(), { unread = [], pause = sleepSync } = {}) {
  const pages = (path) => json(gh(paged(path))) ?? [];
  // (GitHub's own errors, 5xx, pass: asked three times in all)
  const again = (f) => {
    for (let n = 1; ; n++) {
      try {
        return f();
      } catch (e) {
        if (n === 3 || !/\(HTTP 5\d\d\)/.test(String(e.message))) throw e;
        pause(n * 5000);
      }
    }
  };
  const runs = wanted(["pull_request", "push"].flatMap((event) => pages(runsPath(repo, event, since))).flatMap((p) => p.workflow_runs ?? []), repo);
  // every attempt's jobs (a job a rerun didn't rerun is listed once, by its id)
  const jobsOf = (r) => {
    const seen = new Map();
    for (const path of jobsPaths(repo, r))
      for (const p of again(() => pages(path)))
        for (const j of p.jobs ?? []) seen.set(j.id, { id: j.id, name: j.name, conclusion: j.conclusion });
    return [...seen.values()];
  };
  const withJobs = runs.flatMap((r) => {
    try {
      return [{ r, jobs: jobsOf(r) }];
    } catch (e) {
      console.error(`flake-quarantine: run ${r.id}'s jobs unreadable, left out: ${String(e.message).trim().split("\n").at(-1)}`);
      unread.push(r.id);
      return [];
    }
  });
  if (!withJobs.some(({ jobs }) => jobs.some((j) => j.conclusion === "failure"))) return [];
  const commits = new Map();
  const commit = (sha) => {
    if (!commits.has(sha)) {
      try {
        commits.set(sha, json(gh(["api", `repos/${repo}/commits/${sha}`])));
      } catch (e) {
        console.error(`flake-quarantine: commit ${sha} unreadable: ${String(e.message).split("\n")[0]}`);
        commits.set(sha, null);
      }
    }
    return commits.get(sha);
  };
  // (a change between two commits, base...head as GitHub compares them, from their merge base: undefined when it can't
  // be read, or lists 300 files, GitHub's limit, so it may not be whole)
  const compare = (base, head) => {
    if (!SHA.test(base ?? "") || !SHA.test(head ?? "")) return undefined;
    try {
      const files = json(gh(["api", `repos/${repo}/compare/${base}...${head}`]))?.files;
      return Array.isArray(files) && files.length < 300 ? diffOf(files) : undefined;
    } catch (e) {
      console.error(`flake-quarantine: ${base}...${head} unreadable: ${String(e.message).split("\n")[0]}`);
      return undefined;
    }
  };
  // (a branch's pushes, {after: before}, from the repository's activity: a run records only the push's last commit)
  const pushes = new Map();
  const pushedBefore = (branch, after) => {
    if (!pushes.has(branch)) {
      const m = new Map();
      try {
        for (const a of json(gh(["api", `repos/${repo}/activity?ref=${encodeURIComponent(`refs/heads/${branch}`)}&activity_type=push&per_page=100`])) ?? []) m.set(a.after, a.before);
      } catch (e) {
        console.error(`flake-quarantine: ${branch}'s pushes unreadable: ${String(e.message).split("\n")[0]}`);
      }
      pushes.set(branch, m);
    }
    return pushes.get(branch).get(after);
  };
  // the run's change: a stress run's, none; a train's, its pull request at the revision the run tested (its base then
  // to its head then, not the pull request as it is now); a push's, every commit it pushed (before...after, not only
  // the last; a new branch's push, whose before is zeros, isn't known)
  const diff = (r) => () => {
    const kind = sourceOf(r, repo);
    if (kind === "stress") return null;
    if (kind === "push") {
      const before = pushedBefore(r.head_branch, r.head_sha);
      return before && !/^0+$/.test(before) ? compare(before, r.head_sha) : undefined;
    }
    // (from the merge base of its base and the head the run tested: what the pull request changes at that revision,
    // whatever it has been pushed since)
    return compare(r.pull_requests?.[0]?.base?.sha, r.head_sha);
  };
  const log = (id) => {
    try {
      return gh(["api", `repos/${repo}/actions/jobs/${id}/logs`]);
    } catch (e) {
      console.error(`flake-quarantine: job ${id}'s log unreadable: ${String(e.message).split("\n")[0]}`);
      return "";
    }
  };
  return flakesIn(withJobs.map(({ r, jobs }) => ({ id: r.id, event: r.event, tree: commit(r.head_sha)?.commit?.tree?.sha ?? null, jobs, diff: diff(r) })), log, crates, at);
}

async function main(argv) {
  const dry = argv.includes("--dry-run");
  const h = argv.indexOf("--hours");
  const hours = h >= 0 ? Number(argv[h + 1]) : 4;
  if (!(hours > 0 && hours <= 72)) throw new Error("flake-quarantine: --hours is 1 to 72");
  const repo = process.env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("flake-quarantine: GITHUB_REPOSITORY isn't owner/name");
  if (!process.env.GITHUB_TOKEN) throw new Error("flake-quarantine: needs GITHUB_TOKEN");
  const gh = ghWith(process.env.GITHUB_TOKEN), ask = ghAsk(process.env.GITHUB_TOKEN);
  const repoUrl = `https://github.com/${repo}`;
  const now = new Date(), today = day(now.toISOString());
  const since = new Date(now - hours * 3600000).toISOString().slice(0, 19) + "Z";
  const unread = [];
  const flakes = collect(await readAhead(gh, ask, repo, since), repo, since, crateDirs(), repoAt(), { unread });
  // (red at the end, the other runs' flakes filed: a run left out isn't passed over in silence)
  if (unread.length) process.exitCode = 1;
  const issues = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/issues?labels=${LABEL}&state=all&since=${addDays(today, -60)}T00:00:00Z&per_page=100`]))
    .flat().filter((i) => !i.pull_request).map((i) => ({ ...i, labels: i.labels.map((l) => l.name) }));
  const list = JSON.parse(readFileSync(LIST, "utf8"));
  const p = plan({ flakes, issues, list, today });
  console.log(JSON.stringify({ flakes: flakes.length, open: p.open.length, update: p.update.length, escalate: p.escalate.length, health: !!p.health, add: p.add.length, remove: p.remove.length }));
  if (dry) return console.log(JSON.stringify(p, null, 2));
  const say = (n, body) => gh(["api", `repos/${repo}/issues/${n}/comments`, "-F", "body=@-"], body);
  if (p.health) {
    const open = issues.find((i) => i.state === "open" && i.title === HEALTH_TITLE);
    const body = `${p.health.count} tests failed and passed on the same code within ${hours} hours: more likely master or the machines are broken than ${p.health.count} tests flaky. Nothing was quarantined.\n\n${p.health.tests.slice(0, 30).map((t) => `- ${code(t)}`).join("\n")}\n\nRuns: ${p.health.runs.slice(0, 30).map((r) => `${repoUrl}/actions/runs/${r}`).join(" ")}`;
    if (open) say(open.number, body);
    else gh(["api", `repos/${repo}/issues`, "-f", `title=${HEALTH_TITLE}`, "-f", `labels[]=${LABEL}`, "-f", `labels[]=${ESCALATED}`, "-F", "body=@-"], body);
  }
  for (const o of p.open) {
    const n = json(gh(["api", `repos/${repo}/issues`, "-f", `title=Flaky test: ${o.test.name.replace(/[\r\n]/g, " ").slice(0, 200)}`, "-f", `labels[]=${LABEL}`, "-f", `labels[]=${DEBT}`, ...(isProtected(o.test) ?["-f", `labels[]=${ESCALATED}`] : []), "-F", "body=@-"], issueBody(o.test, o.runs, today, repoUrl, o.why))).number;
    console.log(`flake-quarantine: opened #${n} for ${o.test.name}`);
  }
  for (const u of p.update) {
    gh(["api", "-X", "PATCH", `repos/${repo}/issues/${u.number}`, "-F", "body=@-"], issueBody(u.test, u.runs, u.created, repoUrl, skipReason(u.test)));
    say(u.number, `Failed again, and passed on the same code:${u.runs.slice(-3).map((r) => `${repoUrl}/actions/runs/${r}`).join(" ")}`);
  }
  for (const e of p.escalate) {
    gh(["api", `repos/${repo}/issues/${e.number}/labels`, "-f", `labels[]=${ESCALATED}`]);
    say(e.number, `Escalated: ${e.why}.`);
  }
  if (p.add.length || p.remove.length) propose(list, p, repo);
}

// What a changed list does to the open list pull request: one in the queue is left alone (a force-push would drop it,
// and reset every group behind it); an approved one is closed and a new one opened (an approval covers what it saw:
// entries pushed after it would be queued unreviewed); else it is updated.
export function listPrAction({ queued, approved }) {
  return queued ? "leave" : approved ? "replace" : "update";
}

// The list's pull request, from QUARANTINE_BRANCH with the pins App's token: master's list plus the plan, exactly
// test/quarantine.json.  A pull request already in the queue is left alone (a force-push would drop it, and reset every
// group behind it): the next run, after it merges, proposes the rest.
function propose(list, p, repo) {
  if (!process.env.GH_TOKEN) throw new Error("flake-quarantine: needs GH_TOKEN (the pins App's) to propose the list");
  const app = ghWith(process.env.GH_TOKEN);
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const owner = repo.split("/")[0];
  const open = JSON.parse(app(["api", `repos/${repo}/pulls?state=open&base=master&head=${owner}:${QUARANTINE_BRANCH}&per_page=10`]));
  if (open.length > 1) throw new Error(`flake-quarantine: ${open.length} open pull requests from ${QUARANTINE_BRANCH} (at most one: look)`);
  let pr = open[0] ?? null;
  if (pr) {
    const q = JSON.parse(app(["api", "graphql", "-f", "query=query($id: ID!) { node(id: $id) { ... on PullRequest { mergeQueueEntry { state } } } }", "-f", `id=${pr.node_id}`]));
    const reviews = JSON.parse(app(["api", "--paginate", "--slurp", `repos/${repo}/pulls/${pr.number}/reviews?per_page=100`])).flat();
    const act = listPrAction({ queued: !!q?.data?.node?.mergeQueueEntry, approved: reviews.some((r) => r.state === "APPROVED") });
    if (act === "leave") return console.log(`flake-quarantine: #${pr.number} is in the merge queue: left alone`);
    if (act === "replace") {
      app(["api", `repos/${repo}/issues/${pr.number}/comments`, "-F", "body=@-"], "Closed by the flake quarantine: the list has changed since this was approved; the new list is in a new pull request, for its own review.");
      app(["api", "-X", "PATCH", `repos/${repo}/pulls/${pr.number}`, "-f", "state=closed"]);
      pr = null;
    }
  }
  writeFileSync(LIST, JSON.stringify(nextList(list, p), null, 2) + "\n");
  if (git("diff", "--name-only") !== "test/quarantine.json") throw new Error("flake-quarantine: the change isn't exactly test/quarantine.json");
  const slug = process.env.APP_SLUG;
  if (!/^[\w-]+$/.test(slug ?? "")) throw new Error("flake-quarantine: APP_SLUG isn't the App's slug");
  const id = JSON.parse(app(["api", `/users/${slug}[bot]`])).id;
  const title = `test/quarantine.json: ${p.add.length} quarantined, ${p.remove.length} released`;
  git("-c", `user.name=${slug}[bot]`, "-c", `user.email=${id}+${slug}[bot]@users.noreply.github.com`, "commit", "-q", "-m", title, "--", "test/quarantine.json");
  const head = git("rev-parse", "HEAD");
  git("push", "-q", "--force", "origin", `${head}:refs/heads/${QUARANTINE_BRANCH}`);
  const body = [
    "The flake quarantine's list (scripts/flake-quarantine.mjs): exactly test/quarantine.json. It is queued after its review.",
    "",
    ...p.add.map((e) => `- quarantined until ${e.expires}: ${code(e.name)} (#${e.issue})`),
    ...p.remove.map((e) => `- released (#${e.issue} closed as fixed): ${code(e.name)}`),
  ].join("\n");
  const r = pr
    ? JSON.parse(app(["api", "-X", "PATCH", `repos/${repo}/pulls/${pr.number}`, "-f", `title=${title}`, "-F", "body=@-"], body))
    : JSON.parse(app(["api", "-X", "POST", `repos/${repo}/pulls`, "-f", `head=${QUARANTINE_BRANCH}`, "-f", "base=master", "-f", `title=${title}`, "-F", "body=@-"], body));
  console.log(`flake-quarantine: pull request #${r.number} at ${head}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
