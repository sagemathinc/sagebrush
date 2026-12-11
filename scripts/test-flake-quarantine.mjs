// ci: checks.3 order=152
// The flake quarantine's detector (scripts/flake-quarantine.mjs), its plan without GitHub: a new flake gets one issue
// and, once the issue exists, an entry expiring 7 days after it opened; a flake seen again adds its run to its issue;
// a test it can't or mustn't skip gets its issue only; more than MAX_NEW new flakes at once is one health issue; an
// issue past its deadline, and an expired entry whose issue is open, are escalated once and the entry kept; a fixed
// issue's entry leaves the list; the list it proposes is well formed; and its workflow runs it only from master's
// schedule or a dispatch, on GitHub's machines, with the App's key in a master-only environment.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESCALATED, HEALTH_TITLE, MAX_NEW, collectReruns, compareDiff, ghWith, issueBody, keyOf, listPrAction, nextList, noSkip, plan, readIssue, rerunFlips, rerunSource, skipReason, twoPrs } from "./flake-quarantine.mjs";

let checks = 0;
const eq = (a, b, what = "") => (assert.deepEqual(a, b, what), checks++);
const ok = (c, what) => (assert.ok(c, what), checks++);
const URL_ = "https://github.com/o/r";
const T = (name, extra = {}) => ({ suite: "rust", name, binary: "sagebrush-sym::trace_stop", ...extra });
const issue = (number, test, runs, created, extra = {}) => ({ number, state: "open", state_reason: null, labels: ["flake-quarantine"], created_at: `${created}T10:00:00Z`, body: issueBody(test, runs, created, URL_, noSkip(test)), ...extra });
const TODAY = "2026-12-03";

// the issue body carries the flake, and reads back exactly (a name that would close the HTML comment included)
{
  const t = T("a_b", { sources: ["x"], touched: false });
  eq(readIssue({ body: issueBody(t, [5, 7], TODAY, URL_, null) }), { key: keyOf(t), test: { suite: "rust", name: "a_b", binary: "sagebrush-sym::trace_stop" }, runs: [5, 7] });
  const n = { suite: "node", name: "evil --> <b>x</b> `y`", file: "dist/test/x.test.js" };
  const b = issueBody(n, [1], TODAY, URL_, null);
  eq(b.split("\n")[0].split("-->").length, 2, "the marker line: only its own end");
  eq(readIssue({ body: b }).test.name, n.name);
  ok(b.includes("- due: 2026-12-05"), "the 2-day deadline");
  ok(b.includes("until 2026-12-10"), "the 7-day quarantine");
  eq(readIssue({ body: "no marker" }), null);
  eq(readIssue({ body: "<!-- flake-quarantine {bad} -->" }), null);
}

// what can't or mustn't be skipped by the bot
{
  eq(noSkip(T("x")), null);
  eq(noSkip({ suite: "node", name: "t", file: "dist/test/x.test.js" }), null);
  ok(noSkip({ suite: "node", name: "t", file: "dist/test/security.test.js" }).startsWith("a security"), "security");
  ok(noSkip(T("unsafe_alloc_counts")).startsWith("a security"), "unsafe");
  ok(noSkip({ suite: "node", name: "records census", file: "dist/test/x.test.js" }).startsWith("a security"), "records");
  ok(noSkip({ suite: "web", name: "web/x.mjs" }).startsWith("a web suite"), "web");
  ok(/also run by/.test(noSkip({ suite: "node", name: "t", file: "dist/test/matlab.test.js" })), "a file outside the wrapper");
  ok(/whole file/.test(noSkip({ suite: "node", name: "dist/test/x.test.js", file: "dist/test/x.test.js", wholeFile: true })), "a whole file");
}

// a new flake: an issue now, its entry on the next run (when the issue's number is known)
{
  const p = plan({ flakes: [{ test: T("a"), run: 9 }, { test: T("a"), run: 8 }], issues: [], list: [], today: TODAY });
  eq(p.open.map((o) => [o.test.name, o.runs, o.why]), [["a", [8, 9], null]]);
  eq([p.add, p.update, p.escalate, p.remove, p.health], [[], [], [], [], null]);
  const p2 = plan({ flakes: [], issues: [issue(40, T("a"), [8, 9], TODAY)], list: [], today: TODAY });
  eq(p2.add, [{ suite: "rust", name: "a", binary: "sagebrush-sym::trace_stop", issue: 40, since: TODAY, expires: "2026-12-10", evidence: [8, 9] }]);
  eq(nextList([], p2).length, 1, "a well-formed list");
  eq(plan({ flakes: [], issues: [issue(40, T("a"), [8], TODAY)], list: nextList([], p2), today: TODAY }).add, [], "listed already");
  eq(plan({ flakes: [], issues: [issue(41, { suite: "web", name: "web/x.mjs" }, [8], TODAY)], list: [], today: TODAY }).add, [], "a web suite: its issue only");
  // (a security web suite's name says nothing: the framing and SignerGate census suites, never listed by the bot)
  for (const name of ["web/test-frame-ancestors.mjs", "web/keys/test-signer-gate-census.mjs"])
    eq(plan({ flakes: [], issues: [issue(43, { suite: "web", name }, [8], TODAY)], list: [], today: TODAY }).add, [], `${name}: its issue only`);
  eq(plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-20")], list: [], today: TODAY }).add, [], "past its 7 days, never listed");
}

// seen again: its issue gets the run, no new issue
{
  const p = plan({ flakes: [{ test: T("a"), run: 12 }, { test: T("a"), run: 8 }], issues: [issue(40, T("a"), [8], TODAY)], list: [], today: TODAY });
  eq(p.open, []);
  eq(p.update.map((u) => [u.number, u.runs]), [[40, [8, 12]]]);
  eq(plan({ flakes: [{ test: T("a"), run: 8 }], issues: [issue(40, T("a"), [8], TODAY)], list: [], today: TODAY }).update, [], "a run it has");
  // (a fixed and closed issue's test flaking again: a new issue)
  const closed = issue(40, T("a"), [8], "2026-11-01", { state: "closed", state_reason: "completed" });
  // (an open issue and a closed one for the same test, in either order: the open one is the issue)
  for (const both of [[issue(41, T("a"), [8], TODAY), closed], [closed, issue(41, T("a"), [8], TODAY)]]) {
    const q = plan({ flakes: [{ test: T("a"), run: 60 }], issues: both, list: [], today: TODAY });
    eq([q.open.length, q.update.map((u) => u.number)], [0, [41]]);
  }
  eq(plan({ flakes: [{ test: T("a"), run: 50 }], issues: [closed], list: [], today: TODAY }).open.length, 1);
}

// too many at once: one health issue, nothing quarantined
{
  const flakes = Array.from({ length: MAX_NEW + 1 }, (_, i) => ({ test: T(`t${i}`), run: 100 + i }));
  const p = plan({ flakes, issues: [], list: [], today: TODAY });
  eq([p.open.length, p.health.count], [0, MAX_NEW + 1]);
  eq(plan({ flakes: flakes.slice(1), issues: [], list: [], today: TODAY }).open.length, MAX_NEW, "MAX_NEW is fine");
}

// the deadline and the expiry: escalated once, the entry kept; a fixed issue's entry released
{
  const entry = { suite: "rust", name: "a", binary: "sagebrush-sym::trace_stop", issue: 40, since: "2026-11-25", expires: "2026-12-02", evidence: [8] };
  let p = plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-25")], list: [entry], today: TODAY });
  eq(p.escalate.map((e) => e.number), [40], "once, though both apply");
  eq([p.remove, p.add], [[], []], "kept, not renewed");
  p = plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-25", { labels: ["flake-quarantine", ESCALATED] })], list: [entry], today: TODAY });
  eq(p.escalate, [], "escalated already");
  p = plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-30")], list: [], today: TODAY });
  eq(p.escalate.map((e) => e.why), ["open past its 2-day deadline"], "due Dec 2, escalated Dec 3");
  eq(plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-12-01")], list: [], today: TODAY }).escalate.length, 0, "due today: not yet");
  const fixed = issue(40, T("a"), [8], "2026-11-25", { state: "closed", state_reason: "completed" });
  p = plan({ flakes: [], issues: [fixed], list: [entry], today: TODAY });
  eq(p.remove, [entry]);
  eq(nextList([entry], p), []);
  for (const reason of ["not_planned", "duplicate", null]) {
    const q = plan({ flakes: [], issues: [{ ...fixed, state_reason: reason }], list: [entry], today: TODAY });
    eq(q.remove, [entry], `closed ${reason}: back on the gate`);
    eq(q.escalate.map((e) => [e.number, /^closed \((not_planned|duplicate|no reason)\)/.test(e.why)]), [[40, true]], `closed ${reason}: said once`);
    eq(plan({ flakes: [], issues: [{ ...fixed, state_reason: reason, labels: ["flake-quarantine", ESCALATED] }], list: [entry], today: TODAY }).escalate, [], "said already");
  }
  eq(p.escalate, [], "closed as fixed: nothing to say");
}

// a marker only on the body's first line, and never in the health issue (a test name quoted there can't pose as one)
{
  const b = issueBody(T("a"), [1], TODAY, URL_, null);
  ok(readIssue({ body: b }) !== null);
  eq(readIssue({ body: "x\n" + b }), null, "not on the first line");
  eq(readIssue({ title: HEALTH_TITLE, body: b }), null, "the health issue");
}

// a test whose entry would be malformed: its issue only, and the others' entries still proposed
{
  const long = { suite: "node", name: "n".repeat(301), file: "dist/test/x.test.js" };
  const badRust = T("not a path!");
  const badBin = T("a", { binary: "x y" });
  for (const t of [long, badRust, badBin]) ok(/^its entry would be malformed/.test(skipReason(t)), `refused: ${t.name.slice(0, 20)} ${t.binary ?? ""}`);
  eq(skipReason(T("a")), null);
  eq(skipReason({ suite: "web", name: "web/x.mjs" }), noSkip({ suite: "web", name: "web/x.mjs" }), "noSkip's reason first");
  const p = plan({ flakes: [], issues: [issue(40, long, [8], TODAY), issue(41, T("b"), [9], TODAY)], list: [], today: TODAY });
  eq(p.add.map((e) => e.issue), [41]);
  eq(nextList([], p).length, 1, "proposed, well formed");
  eq(plan({ flakes: [{ test: long, run: 3 }], issues: [], list: [], today: TODAY }).open[0].why.startsWith("its entry would be malformed"), true);
}

// the list pull request: left alone in the queue, replaced once approved (an approval covers only what it saw)
eq([listPrAction({ queued: true, approved: true }), listPrAction({ queued: true, approved: false }), listPrAction({ queued: false, approved: true }), listPrAction({ queued: false, approved: false })], ["leave", "leave", "replace", "update"]);

// gh runs with exactly the token it is given (a stand-in gh on PATH prints the one it sees), and the detector reads
// runs, artifacts and logs with the workflow's token, the App's only proposing the list
{
  const dir = mkdtempSync(join(tmpdir(), "sb-flake-quarantine-gh-"));
  const path = process.env.PATH;
  try {
    writeFileSync(join(dir, "gh"), '#!/bin/sh\nprintf %s "$GH_TOKEN"\n');
    chmodSync(join(dir, "gh"), 0o755);
    process.env.PATH = `${dir}:${path}`;
    eq(ghWith("workflow-token")(["api", "x"]), "workflow-token");
    eq(ghWith("workflow-token", true)(["api", "x"]).toString(), "workflow-token", "raw: the same token");
  } finally {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  }
  const src = readFileSync(fileURLToPath(new URL("./flake-quarantine.mjs", import.meta.url)), "utf8");
  eq(src.match(/execFileSync\("gh"/g).length, 1, "gh only through ghWith");
  ok(/collect\(gh, ghWith\(process\.env\.GITHUB_TOKEN, true\), repo/.test(src) && /const gh = ghWith\(process\.env\.GITHUB_TOKEN\);/.test(src), "collect: the workflow's token");
  eq(src.match(/ghWith\(process\.env\.GH_TOKEN\)/g).length, 1, "the App's token once, in propose");
  ok(src.indexOf("ghWith(process.env.GH_TOKEN)") > src.indexOf("function propose("), "...in propose");
}

// pull requests' and trains' re-run runs: a job that failed in one attempt and passed in a later one, on the same
// commit, with a test the run's own changes don't touch, is a flake; a pull request's own test failing on every
// attempt, or one its diff touches, is not; a diff GitHub doesn't give in full proves nothing
{
  const J = (id, name, run_attempt, conclusion) => ({ id, name, run_id: 7, run_attempt, conclusion });
  eq(rerunFlips([J(1, "node-tests (1)", 1, "failure"), J(2, "node-tests (1)", 2, "success"), J(3, "checks", 1, "success")]).map((f) => [f.failed.id, f.passed.id]), [[1, 2]]);
  eq(rerunFlips([J(1, "node-tests (1)", 1, "failure"), J(2, "node-tests (1)", 2, "failure")]), [], "failed on every attempt: its own bug");
  eq(rerunFlips([J(1, "x", 2, "success"), J(2, "x", 1, "failure")]).map((f) => [f.failed.id, f.passed.id]), [[2, 1]], "attempt order, not list order");
  eq(rerunFlips([J(1, "x", 1, "success"), J(2, "x", 2, "failure")]), [], "passed, then failed: not this rule");
  eq(rerunFlips([J(1, "x", 1, "cancelled"), J(2, "x", 2, "success")]), [], "a cancelled attempt isn't a failure");
  const R = "o/r";
  ok(rerunSource({ event: "pull_request", head_repository: { full_name: R } }, R), "a pull request's run");
  ok(!rerunSource({ event: "pull_request", head_repository: { full_name: "fork/r" } }, R), "a fork's: not read");
  ok(rerunSource({ event: "push", head_branch: "batch/auto-1211-1600" }, R), "a train's batch/* push");
  ok(!rerunSource({ event: "push", head_branch: "master" }, R), "master's push: not this source");
  const d = compareDiff({ files: [{ filename: "src/a.ts", patch: "@@ -1 +1 @@\n-old\n+new line" }, { filename: "b.bin", changes: 0 }] });
  eq([[...d.files], d.text], [["src/a.ts", "b.bin"], "old\nnew line"]);
  eq(compareDiff({ files: Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}`, patch: "" })) }), null, "300 files: maybe truncated");
  eq(compareDiff({ files: [{ filename: "big.ts", changes: 5000 }] }), null, "a file without its patch");
  eq(compareDiff({}), null);

  // collectReruns against a stand-in gh: the API's answers by path
  const LOG = (name) => `2026-12-11T10:00:00.0000000Z ##[group]Run node scripts/quarantine.mjs run\n✖ failing tests:\n\ntest at dist/test/stdlib-logging.test.js:625:1\n✖ ${name} (691ms)\n##[error]Process completed with exit code 1.\n`;
  // (a stand-in gh: each list by event, and the compare paths asked for, recorded)
  const fake = (byEvent, jobs, cmp, log, asked = []) => (args) => {
    const path = args.find((a) => a.startsWith("repos/"));
    const ev = /\/workflows\/ci\.yml\/runs\?event=(\w+)/.exec(path);
    if (ev) return (byEvent[ev[1]] ?? []).map((r) => JSON.stringify(r)).join("\n");
    if (/\/jobs\?filter=all/.test(path)) return jobs.map((j) => JSON.stringify(j)).join("\n");
    if (/\/compare\//.test(path)) return asked.push(path), JSON.stringify(cmp);
    if (/\/jobs\/\d+\/logs$/.test(path)) return log;
    throw new Error(`unexpected ${path}`);
  };
  const run = { id: 7, event: "pull_request", head_branch: "lane/x", head_sha: "h", head_repository: { full_name: R }, pull_requests: [{ base: { sha: "b" } }] };
  const flip = [J(1, "node-tests (1)", 1, "failure"), J(2, "node-tests (1)", 2, "success")];
  const NAME = "sys.stdout.write's count keeps no payload alive";
  const noRepo = { rustFiles: () => [], read: () => null };
  const untouched = { files: [{ filename: "lib/numpy/x.py", patch: "+y = 1" }] };
  const asked = [];
  const got = collectReruns(fake({ pull_request: [run] }, flip, untouched, LOG(NAME), asked), R, "2026-12-11T00:00:00Z", {}, noRepo);
  ok(got.length >= 1 && got.every((f) => f.run === 7), `a pull request run's flake found (${JSON.stringify(got.map((f) => f.test.name))})`);
  eq(got[0].pr, { branch: `${R}:lane/x`, head: "h" }, "...as pull request evidence, needing corroboration");
  eq(asked, [`repos/${R}/compare/b...h?per_page=100`], "diffed against the pull request's base");
  eq(collectReruns(fake({ pull_request: [run] }, [J(1, "node-tests (1)", 1, "failure"), J(2, "node-tests (1)", 2, "failure")], untouched, LOG(NAME)), R, "x", {}, noRepo), [], "its own test failing on every attempt: no flake");
  eq(collectReruns(fake({ pull_request: [run] }, flip, { files: [{ filename: "test/stdlib-logging.test.ts", patch: `+test("${NAME}", () => {})` }] }, LOG(NAME)), R, "x", {}, noRepo), [], "a test its diff touches: its own bug");
  eq(collectReruns(fake({ pull_request: [run] }, flip, { files: [{ filename: "big.ts", changes: 9 }] }, LOG(NAME)), R, "x", {}, noRepo), [], "a diff not given in full: skipped");
  // (a log that names a failing test but not every failure (a later step failed naming none): proves nothing)
  const vague = "2026-12-11T10:00:01.0000000Z ##[group]Run pnpm build\nsomething broke\n##[error]Process completed with exit code 1.\n";
  eq(collectReruns(fake({ pull_request: [run] }, flip, untouched, LOG(NAME) + vague), R, "x", {}, noRepo), [], "an incomplete log: skipped");
  // a train: its batch/* push run is queried, diffed against master, and independent evidence; a train's pull request run too
  const push = { id: 8, event: "push", head_branch: "batch/auto-1211-1600", head_sha: "t", head_repository: { full_name: R }, pull_requests: [] };
  const pushJobs = flip.map((j) => ({ ...j, run_id: 8 }));
  const tAsked = [];
  const tg = collectReruns(fake({ push: [push] }, pushJobs, untouched, LOG(NAME), tAsked), R, "x", {}, noRepo);
  ok(tg.length >= 1 && tg.every((f) => f.run === 8 && !f.pr), "a train's push run: queried, counted, independent");
  eq(tAsked, [`repos/${R}/compare/master...t?per_page=100`], "a train's push diffed against master");
  const trainPr = { ...run, id: 9, head_branch: "batch/auto-1211-1600", head_sha: "u", pull_requests: [{ base: { sha: "m" } }] };
  const pAsked = [];
  const tp = collectReruns(fake({ pull_request: [trainPr] }, flip.map((j) => ({ ...j, run_id: 9 })), untouched, LOG(NAME), pAsked), R, "x", {}, noRepo);
  ok(tp.length >= 1 && tp.every((f) => f.run === 9 && !f.pr), "a train's pull request run: independent");
  eq(pAsked, [`repos/${R}/compare/m...u?per_page=100`], "diffed against the train's base");
  eq(collectReruns(fake({ push: [{ ...push, head_branch: "master" }] }, pushJobs, untouched, LOG(NAME)), R, "x", {}, noRepo), [], "master's push: not read");

  // a pull request's run alone opens nothing; it extends an open issue; two different pull requests, or an independent
  // source, open one
  const t = { suite: "node", name: NAME, file: "dist/test/stdlib-logging.test.js" };
  const A = { branch: `${R}:lane/a`, head: "ha" }, B = { branch: `${R}:lane/b`, head: "hb" };
  eq(plan({ flakes: [{ test: t, run: 1, pr: A }], issues: [], list: [], today: TODAY }).open, [], "one pull request: no issue");
  eq(plan({ flakes: [{ test: t, run: 1, pr: A }, { test: t, run: 2, pr: { ...A, head: "ha2" } }], issues: [], list: [], today: TODAY }).open, [], "the same branch pushed again: still one pull request");
  eq(plan({ flakes: [{ test: t, run: 1, pr: A }, { test: t, run: 2, pr: { ...B, head: "ha" } }], issues: [], list: [], today: TODAY }).open, [], "the same head on another branch: one change");
  eq(plan({ flakes: [{ test: t, run: 1, pr: A }, { test: t, run: 2, pr: B }], issues: [], list: [], today: TODAY }).open.map((o) => o.runs), [[1, 2]], "two pull requests: opened");
  eq(plan({ flakes: [{ test: t, run: 1, pr: A }, { test: t, run: 3 }], issues: [], list: [], today: TODAY }).open.map((o) => o.runs), [[1, 3]], "corroborated by a train or merge group: opened");
  const ex = plan({ flakes: [{ test: t, run: 5, pr: A }], issues: [issue(40, t, [3], TODAY)], list: [], today: TODAY });
  eq([ex.open, ex.update.map((u) => [u.number, u.runs])], [[], [[40, [3, 5]]]], "one pull request, an open issue: extended");
  eq([twoPrs([A, B]), twoPrs([A]), twoPrs([])], [true, false, false]);
  // (end to end: one pull request's re-run, collected and planned, opens no issue)
  eq(plan({ flakes: got, issues: [], list: [], today: TODAY }).open, [], "collected from one pull request: no issue");
}

// a malformed list is never proposed
assert.throws(() => nextList([], { add: [{ suite: "rust", name: "bad name!", issue: 1, since: TODAY, expires: "2026-12-30", evidence: [1] }], remove: [] }), /malformed/);
checks++;

// the workflow: master's schedule or a dispatch only, GitHub's machines, the key in its master-only environment
{
  const wf = readFileSync(fileURLToPath(new URL("../.github/workflows/flake-quarantine.yml", import.meta.url)), "utf8");
  ok(/^on:\n  schedule:\n    - cron: "[^"]+"\n  workflow_dispatch:/m.test(wf), "schedule and dispatch, nothing else");
  ok(!/pull_request|merge_group|push:/.test(wf), "no event that runs a pull request's code");
  ok(/runs-on: ubuntu-24\.04\n/.test(wf) && !/self-hosted|SB_CI_RUNNER|CI_RUNNER/.test(wf), "GitHub's machine");
  ok(/environment: wasm-pins\n/.test(wf), "the App's key only through its master-only environment");
  ok(/if: github\.repository == 'sagemathinc\/sagebrush' && github\.ref == 'refs\/heads\/master'/.test(wf), "master only");
  ok(/permissions:\n  contents: read\n  actions: read\n  issues: write\n/.test(wf), "the workflow token's permissions");
}

console.log(`flake-quarantine: ${checks} checks ok`);
