#!/usr/bin/env node
// The automatic flake quarantine's detector (the merge queue's retries, scripts/flake-classify.mjs): a test whose
// first attempt failed in a merge group and whose retry passed, with the group not touching it, is a flake.  Hourly, from
// the merge-group runs' retry records, each such test gets:
//   - one issue (labels flake-quarantine and tech-debt), naming it, every run it failed in, and its 2-day deadline;
//     an issue open past the deadline is escalated (label flake-escalated, and a comment saying so), once;
//   - an entry in test/quarantine.json (scripts/quarantine.mjs: skipped in the gate, run in the long tier), expiring 7
//     days after its issue opened, through one pull request from QUARANTINE_BRANCH that changes only that file, opened
//     by the pins App so CI runs on it; it is queued by a person after its review, never by this script.  A test it
//     can't skip (a file CI runs outside the wrapper, a failure of a whole file) or must not skip (a web suite, a
//     security, unsafe-Rust or records test) gets its issue only, which says why;
//   - when an entry expires with its issue still open, the issue is escalated, and the entry left as it is: the test
//     isn't put back on the gate, and the entry isn't renewed, without a person deciding; an entry whose issue was
//     closed leaves the list in the same pull request, the test back on the gate; closed other than as fixed (not
//     planned, a duplicate, no reason), the issue says so, once.
// More than MAX_NEW new flaky tests in one run is not flakiness: one "many tests flaky at once" issue instead.
//
// A second source, for pull requests' and trains' runs (merging goes through trains and pull requests now, not the merge
// queue, so its retry records are rare): a ci.yml run of a pull request, or of a train's batch/* branch, that was re-run
// (GitHub's "re-run", run_attempt above 1) and in which a job that failed in one attempt passed in a later one.  An
// attempt re-runs the same commit on the same merge ref, so the same job failing and then passing is the flake rule's
// "failed, then passed on the same commit".  As in a merge group, a test the run's own changes touch (its file, or its
// name in a changed line: the pull request's diff from GitHub's compare, read here) is never a flake, it is that pull
// request's bug; and a diff GitHub doesn't give in full (300 files or more, a file without its patch) proves nothing,
// so such a run is skipped (fail closed).  One pull request's own test failing on every attempt never passes in a later
// one, so it is never read as a flake.  And a pull request's run alone never opens an issue (so never quarantines): its
// own race in a helper its diff doesn't name would look exactly like a flake, and the quarantine would then skip the
// test that catches it.  Pull request evidence only adds runs to a test's open issue, or counts when something
// independent agrees: a merge group's retry, a train's (batch/*) run, or the same fail-then-pass in two different pull
// requests (different branches and different heads).
//
//   node scripts/flake-quarantine.mjs [--hours N] [--dry-run]
//            the merge-group runs, and the re-run pull request and train runs, created in the last N hours (default 4);
//            --dry-run prints what it would do.
//            Environment: GITHUB_TOKEN (actions read, issues write), GH_TOKEN (the pins App's: contents and pull
//            requests write, for QUARANTINE_BRANCH and its pull request only), GITHUB_REPOSITORY.
//
// The retry records are artifacts of merge-group runs, which run pull requests' code, so a record is read as a pointer
// and nothing more: its first and retried jobs are read back from GitHub (in this run, the first failed, the retry
// passed), and the failing tests are parsed from the first job's own log here.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crateDirs, failingTests, repoAt, resolveSources, touches } from "./flake-classify.mjs";
import { LIST, MAX_DAYS, UNWIRED, problems } from "./quarantine.mjs";

export const LABEL = "flake-quarantine", ESCALATED = "flake-escalated", DEBT = "tech-debt";
export const QUARANTINE_BRANCH = "pins/quarantine";
export const DEADLINE_DAYS = 2, MAX_NEW = 5;
export const HEALTH_TITLE = "Merge queue: many tests flaky at once";
// (never skipped by a bot: a security, unsafe-Rust or records test goes to a person)
const PROTECTED = /security|unsafe|records/i;
// (the body's first line only: a test name quoted further down can't pose as the marker)
const MARK = /^<!-- flake-quarantine (\{.*?\}) -->/;

const day = (iso) => iso.slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const keyOf = (t) => JSON.stringify([t.suite, t.name, t.file ?? null, t.binary ?? null]);
// (a name in an issue: one line, bounded, in a code span that can't be closed early)
const code = (s) => "`" + String(s).replace(/[`\r\n]/g, "'").slice(0, 300) + "`";

// Why a test can't, or mustn't, be skipped automatically; null when it can.
export function noSkip(t) {
  if (PROTECTED.test(`${t.name} ${t.file ?? ""} ${t.binary ?? ""}`)) return "a security, unsafe-Rust or records test: a person decides";
  // (a web suite's name doesn't say whether it is a security or records suite: test-frame-ancestors.mjs and
  // test-signer-gate-census.mjs are, and PROTECTED misses them; scripts/web-tests.mjs skips a listed one, but only a
  // person lists it)
  if (t.suite === "web") return "a web suite: its name doesn't say whether it guards security or records, so a person decides";
  if (t.wholeFile) return "the whole file failed, not one test";
  if (t.suite === "node" && Object.hasOwn(UNWIRED, t.file)) return `${t.file} is also run by ${UNWIRED[t.file]}, which doesn't read the list`;
  if (t.suite !== "node" && t.suite !== "rust") return `a ${t.suite} test`;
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
    `A CI run (a merge group's, a pull request's or a train's) failed on this test, and the same job passed when run again on the same commit, with changes that don't touch the test: a flake (the CI flake rule).`,
    "",
    `- suite: ${test.suite}`,
    `- test: ${code(test.name)}`,
    ...(test.file ? [`- file: ${code(test.file)}`] : []),
    ...(test.binary ? [`- nextest binary: ${code(test.binary)}`] : []),
    `- due: ${addDays(opened, DEADLINE_DAYS)} (fixed, or escalated)`,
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
  for (const { test, run, pr } of flakes) {
    const k = keyOf(test);
    const e = found.get(k) ?? { test, runs: [], prs: [], independent: false };
    if (!e.runs.includes(run)) e.runs.push(run);
    if (pr) e.prs.push(pr);
    else e.independent = true;
    found.set(k, e);
  }
  // (pull request evidence alone opens nothing: see the header; it extends an open issue below)
  for (const [k, e] of found) if (byKey.get(k)?.state !== "open" && !e.independent && !twoPrs(e.prs)) found.delete(k);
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

// Whether pull request evidence comes from two different pull requests: two runs whose branches differ and whose heads
// differ (pr: {branch, head}, the branch with its repository).
export function twoPrs(prs) {
  for (const a of prs) for (const b of prs) if (a.branch !== b.branch && a.head !== b.head) return true;
  return false;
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
// (gh with exactly this token: the workflow's for reading runs, artifacts and logs and for issues, the App's only for
// the list's branch and pull request; raw: the answer's bytes)
export const ghWith = (token, raw = false) => (args, input) =>
  execFileSync("gh", args, { encoding: raw ? "buffer" : "utf8", maxBuffer: raw ? 1 << 24 : 1 << 28, input, env: { ...process.env, GH_TOKEN: token }, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
const json = (s) => (s.trim() ? JSON.parse(s) : null);

// The flakes in the merge-group runs created since `since` (ISO): [{test, run}], each read back from GitHub.
export function collect(gh, ghRaw, repo, since, crates) {
  const runs = gh(["api", "--paginate", `repos/${repo}/actions/workflows/ci.yml/runs?event=merge_group&created=>=${since}&per_page=100`, "--jq", ".workflow_runs[] | select(.status == \"completed\") | .id"])
    .split("\n").filter(Boolean).map(Number);
  const out = [];
  const dir = mkdtempSync(join(tmpdir(), "sb-flake-quarantine-"));
  try {
    for (const run of runs) {
      const arts = gh(["api", "--paginate", `repos/${repo}/actions/runs/${run}/artifacts?per_page=100`, "--jq", ".artifacts[] | select(.name | startswith(\"retry-record-\")) | select(.expired | not) | .id"])
        .split("\n").filter(Boolean).map(Number);
      for (const art of arts) {
        let rec;
        try {
          writeFileSync(join(dir, "a.zip"), ghRaw(["api", `repos/${repo}/actions/artifacts/${art}/zip`]));
          rec = JSON.parse(execFileSync("unzip", ["-p", join(dir, "a.zip"), "retry-record.json"], { encoding: "utf8", maxBuffer: 1 << 24 }));
        } catch (e) {
          console.error(`flake-quarantine: run ${run}'s artifact ${art} unreadable: ${String(e.message).split("\n")[0]}`);
          continue;
        }
        if (rec?.decision?.decision !== "flaky") continue;
        const job = (u) => Number(/\/actions\/runs\/(\d+)\/job\/(\d+)$/.exec(u ?? "")?.[2] ?? /^(\d+)$/.exec(String(u))?.[1] ?? NaN);
        const [first, retry] = [job(rec.attempt1?.log_url), job(rec.attempt2?.log_url)];
        if (!Number.isInteger(first) || !Number.isInteger(retry)) continue;
        const j1 = json(gh(["api", `repos/${repo}/actions/jobs/${first}`])), j2 = json(gh(["api", `repos/${repo}/actions/jobs/${retry}`]));
        // (both jobs this run's, the first failed and the retry passed, as GitHub says, not as the record says)
        if (j1?.run_id !== run || j2?.run_id !== run || j1.conclusion !== "failure" || j2.conclusion !== "success") {
          console.error(`flake-quarantine: run ${run}: the record's jobs ${first}/${retry} don't read back as a failure and a passing retry: skipped`);
          continue;
        }
        const { tests, complete } = failingTests(gh(["api", `repos/${repo}/actions/jobs/${first}/logs`]), crates);
        if (!complete) continue;
        for (const test of tests) out.push({ test: { ...test, sources: undefined, touched: undefined }, run });
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

// The jobs of a re-run run that failed in one attempt and passed in a later one: [{failed, passed}] (job objects), one
// per job name, the first failed attempt with the first later pass.
export function rerunFlips(jobs) {
  const byName = new Map();
  for (const j of jobs) {
    if (!Number.isInteger(j.run_attempt)) continue;
    (byName.get(j.name) ?? byName.set(j.name, []).get(j.name)).push(j);
  }
  const out = [];
  for (const js of byName.values()) {
    js.sort((a, b) => a.run_attempt - b.run_attempt);
    const failed = js.find((j) => j.conclusion === "failure");
    const passed = failed && js.find((j) => j.run_attempt > failed.run_attempt && j.conclusion === "success");
    if (passed) out.push({ failed, passed });
  }
  return out;
}

// A pull request's changes from GitHub's compare answer, as flake-classify.mjs's groupDiff gives a merge group's:
// {files, text}, or null when the answer isn't the whole diff (300 files or more, or a changed file without its patch).
export function compareDiff(cmp) {
  const fs = cmp?.files;
  if (!Array.isArray(fs) || fs.length >= 300) return null;
  const files = new Set(), text = [];
  for (const f of fs) {
    files.add(f.filename);
    if (f.previous_filename) files.add(f.previous_filename);
    if (typeof f.patch !== "string") {
      if (f.changes === 0) continue; // (a rename or mode change only: nothing to read)
      return null;
    }
    for (const l of f.patch.split("\n")) if (/^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l)) text.push(l.slice(1));
  }
  return { files, text: text.join("\n") };
}

// Whether a ci.yml run is one this source reads: a pull request's (from this repository: a fork's runs are on GitHub's
// machines with no secrets, but its code is no more trusted for that), or a push to a train's batch/* branch.
export const rerunSource = (r, repo) =>
  (r.event === "pull_request" && r.head_repository?.full_name === repo) || (r.event === "push" && /^batch\//.test(r.head_branch ?? ""));

// The flakes in pull requests' and trains' re-run runs created since `since`: [{test, run}].
export function collectReruns(gh, repo, since, crates, repo_ = repoAt()) {
  const runs = [];
  for (const event of ["pull_request", "push"]) {
    const out = gh(["api", "--paginate", `repos/${repo}/actions/workflows/ci.yml/runs?event=${event}&created=>=${since}&per_page=100`, "--jq",
      '.workflow_runs[] | select(.status == "completed" and .run_attempt > 1) | {id, event, head_branch, head_sha, head_repository: {full_name: .head_repository.full_name}, pull_requests: [.pull_requests[] | {base: {sha: .base.sha}}]} | tojson'])
      .split("\n").filter(Boolean).map((l) => JSON.parse(l));
    runs.push(...out.filter((r) => rerunSource(r, repo)));
  }
  const out = [];
  for (const r of runs) {
    const jobs = gh(["api", "--paginate", `repos/${repo}/actions/runs/${r.id}/jobs?filter=all&per_page=100`, "--jq", ".jobs[] | {id, name, run_id, run_attempt, conclusion} | tojson"])
      .split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((j) => j.run_id === r.id);
    const flips = rerunFlips(jobs);
    if (!flips.length) continue;
    // (the run's own changes: a pull request's against its base; a train's push against master, its merge base there)
    const base = r.event === "pull_request" ? r.pull_requests?.[0]?.base?.sha : "master";
    if (!base) { console.error(`flake-quarantine: run ${r.id}: no pull request base to diff against: skipped`); continue; }
    let diff;
    try { diff = compareDiff(json(gh(["api", `repos/${repo}/compare/${base}...${r.head_sha}?per_page=100`]))); } catch { diff = null; }
    if (!diff) { console.error(`flake-quarantine: run ${r.id}: its diff isn't readable in full: skipped (fail closed)`); continue; }
    for (const { failed } of flips) {
      const { tests, complete } = failingTests(gh(["api", `repos/${repo}/actions/jobs/${failed.id}/logs`]), crates);
      if (!complete) continue;
      for (const t of tests) {
        if (touches(diff, resolveSources({ ...t, sources: [...(t.sources ?? [])] }, repo_, crates))) continue;
        // (a pull request's own run is evidence that needs corroboration (plan); a train's is independent)
        const pr = r.event === "pull_request" && !/^batch\//.test(r.head_branch ?? "") ? { branch: `${r.head_repository?.full_name}:${r.head_branch}`, head: r.head_sha } : undefined;
        out.push({ test: { ...t, sources: undefined, touched: undefined }, run: r.id, ...(pr ? { pr } : {}) });
      }
    }
  }
  return out;
}

function main(argv) {
  const dry = argv.includes("--dry-run");
  const h = argv.indexOf("--hours");
  const hours = h >= 0 ? Number(argv[h + 1]) : 4;
  if (!(hours > 0 && hours <= 72)) throw new Error("flake-quarantine: --hours is 1 to 72");
  const repo = process.env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("flake-quarantine: GITHUB_REPOSITORY isn't owner/name");
  if (!process.env.GITHUB_TOKEN) throw new Error("flake-quarantine: needs GITHUB_TOKEN");
  const gh = ghWith(process.env.GITHUB_TOKEN);
  const repoUrl = `https://github.com/${repo}`;
  const now = new Date(), today = day(now.toISOString());
  const since = new Date(now - hours * 3600000).toISOString().slice(0, 19) + "Z";
  const crates = crateDirs();
  const flakes = [...collect(gh, ghWith(process.env.GITHUB_TOKEN, true), repo, since, crates), ...collectReruns(gh, repo, since, crates)];
  const issues = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/issues?labels=${LABEL}&state=all&since=${addDays(today, -60)}T00:00:00Z&per_page=100`]))
    .flat().filter((i) => !i.pull_request).map((i) => ({ ...i, labels: i.labels.map((l) => l.name) }));
  const list = JSON.parse(readFileSync(LIST, "utf8"));
  const p = plan({ flakes, issues, list, today });
  console.log(JSON.stringify({ flakes: flakes.length, open: p.open.length, update: p.update.length, escalate: p.escalate.length, health: !!p.health, add: p.add.length, remove: p.remove.length }));
  if (dry) return console.log(JSON.stringify(p, null, 2));
  const say = (n, body) => gh(["api", `repos/${repo}/issues/${n}/comments`, "-F", "body=@-"], body);
  if (p.health) {
    const open = issues.find((i) => i.state === "open" && i.title === HEALTH_TITLE);
    const body = `${p.health.count} tests failed and then passed on a retry or re-run within ${hours} hours: more likely master or the machines are broken than ${p.health.count} tests flaky. Nothing was quarantined.\n\n${p.health.tests.slice(0, 30).map((t) => `- ${code(t)}`).join("\n")}\n\nRuns: ${p.health.runs.slice(0, 30).map((r) => `${repoUrl}/actions/runs/${r}`).join(" ")}`;
    if (open) say(open.number, body);
    else gh(["api", `repos/${repo}/issues`, "-f", `title=${HEALTH_TITLE}`, "-f", `labels[]=${LABEL}`, "-f", `labels[]=${ESCALATED}`, "-F", "body=@-"], body);
  }
  for (const o of p.open) {
    const n = json(gh(["api", `repos/${repo}/issues`, "-f", `title=Flaky test: ${o.test.name.replace(/[\r\n]/g, " ").slice(0, 200)}`, "-f", `labels[]=${LABEL}`, "-f", `labels[]=${DEBT}`, ...(o.why?.startsWith("a security") ? ["-f", `labels[]=${ESCALATED}`] : []), "-F", "body=@-"], issueBody(o.test, o.runs, today, repoUrl, o.why))).number;
    console.log(`flake-quarantine: opened #${n} for ${o.test.name}`);
  }
  for (const u of p.update) {
    gh(["api", "-X", "PATCH", `repos/${repo}/issues/${u.number}`, "-F", "body=@-"], issueBody(u.test, u.runs, u.created, repoUrl, skipReason(u.test)));
    say(u.number, `Failed again, then passed on its retry or re-run: ${u.runs.slice(-3).map((r) => `${repoUrl}/actions/runs/${r}`).join(" ")}`);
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
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
