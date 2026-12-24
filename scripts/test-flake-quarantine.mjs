// ci: checks.3 order=152
// The flake quarantine's detector (scripts/flake-quarantine.mjs), its plan without GitHub: a new flake gets one issue
// and, once the issue exists, an entry expiring 7 days after it opened; a flake seen again adds its run to its issue;
// a test it can't skip gets its issue only, and a security, records or web one an entry like any other, its issue
// naming its owner; the runs it reads (this repository's batch/* pull requests, pushes to master and track/*) and the
// flakes it finds in them (a job failing and passing in one run's attempts, or across runs at one tree, in a change
// that doesn't touch the test); more than MAX_NEW new flakes at once is one health issue; an
// issue past its deadline, and an expired entry whose issue is open, are escalated once and the entry kept; a fixed
// issue's entry leaves the list; the list it proposes is well formed; and its workflow runs it only from master's
// schedule or a dispatch, on GitHub's machines, with the App's key in a master-only environment.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESCALATED, HEALTH_TITLE, MAX_NEW, collect, diffOf, ghAsk, ghWith, issueBody, keyOf, listPrAction, nextList, noSkip, ownerNote, passedIn, plan, readAhead, readIssue, skipReason, sourceOf } from "./flake-quarantine.mjs";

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

// what can't be skipped by the bot: only the mechanical cases (a security, unsafe-Rust or records test, and a web
// suite, are skipped like any other since Dec 13 2026, their issue naming their owner)
{
  eq(noSkip(T("x")), null);
  eq(noSkip({ suite: "node", name: "t", file: "dist/test/x.test.js" }), null);
  for (const t of [{ suite: "node", name: "t", file: "dist/test/security.test.js" }, T("unsafe_alloc_counts"), { suite: "node", name: "records census", file: "dist/test/x.test.js" }]) {
    eq(noSkip(t), null, `${t.name}: skipped like any other`);
    ok(ownerNote(t).startsWith("a security, unsafe-Rust or records test: its owner fixes it"), `${t.name}: its owner named`);
    ok(issueBody(t, [1], TODAY, URL_, null).includes("- owner: a security, unsafe-Rust or records test"), `${t.name}: in its issue`);
  }
  eq(noSkip({ suite: "web", name: "web/test-x.mjs" }), null, "web: skipped like any other");
  ok(ownerNote({ suite: "web", name: "web/test-x.mjs" }).startsWith("a web suite, quarantined whole"), "web: its owner named");
  eq(ownerNote(T("x")), null);
  ok(/also run by/.test(noSkip({ suite: "node", name: "t", file: "dist/test/doctest.test.js" })), "a file outside the wrapper");
  ok(/whole file/.test(noSkip({ suite: "node", name: "dist/test/x.test.js", file: "dist/test/x.test.js", wholeFile: true })), "a whole file");
  ok(/whole file/.test(issueBody({ suite: "node", name: "dist/test/x.test.js", file: "dist/test/x.test.js", wholeFile: true }, [1], TODAY, URL_, skipReason({ suite: "node", name: "dist/test/x.test.js", file: "dist/test/x.test.js", wholeFile: true }))), "its issue says why");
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
  // (a web suite, a security one included: its whole suite listed, scripts/web-tests.mjs having no entry for one test)
  for (const name of ["web/test-frame-ancestors.mjs", "web/keys/test-signer-gate-census.mjs"]) {
    const q = plan({ flakes: [], issues: [issue(43, { suite: "web", name }, [8], TODAY)], list: [], today: TODAY });
    eq(q.add, [{ suite: "web", name, issue: 43, since: TODAY, expires: "2026-12-10", evidence: [8] }], `${name}: listed`);
    eq(nextList([], q).length, 1, `${name}: well formed`);
  }
  // (a security test: listed like any other)
  const sec = { suite: "node", name: "rejects forged security token", file: "dist/test/x.test.js" };
  eq(plan({ flakes: [{ test: sec, run: 8 }], issues: [], list: [], today: TODAY }).open.map((o) => o.why), [null], "a security test: no reason to keep it on the gate");
  eq(plan({ flakes: [], issues: [issue(44, sec, [8], TODAY)], list: [], today: TODAY }).add.map((e) => [e.name, e.issue]), [[sec.name, 44]], "a security test: its entry");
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
  // (a circuit breaker for every kind of test: security ones and web suites count, and nothing is listed)
  const mixed = [...flakes.slice(2), { test: { suite: "web", name: "web/test-a.mjs" }, run: 7 }, { test: T("unsafe_x"), run: 7 }];
  const q = plan({ flakes: mixed, issues: [], list: [], today: TODAY });
  eq([q.open, q.add, q.health.count], [[], [], MAX_NEW + 1]);
}

// the runs read: ci.yml's trains and stress runs (this repository's batch/* pull requests) and pushes to master and
// track/*, nothing else
{
  const R = (event, head_branch, full_name = "o/r") => ({ event, head_branch, head_repository: { full_name } });
  eq(
    [R("pull_request", "batch/auto-1213-a"), R("pull_request", "batch/stress-3"), R("push", "master"), R("push", "track/x"), R("pull_request", "fix-thing"), R("pull_request", "batch/x", "fork/r"), R("push", "batch/x"), R("merge_group", "gh-readonly-queue/master/pr-1"), R("schedule", "master"), R("workflow_dispatch", "master")].map((r) => sourceOf(r, "o/r")),
    ["train", "stress", "push", "push", null, null, null, null, null, null],
  );
}

// the flakes found in runs, through a stand-in for gh (GitHub's answers, as --paginate --slurp gives them)
{
  const REPO = "o/r", SINCE = "2026-12-13T00:00:00Z";
  // (a nextest log naming one failure, completely; one showing tests passed)
  const rustLog = (name) => ["##[group]Run cargo nextest run", `        FAIL [   1.234s] sagebrush-sym::trace_stop ${name}`, "     Summary [  10.000s] 100 tests run: 99 passed, 1 failed, 0 skipped", "##[error]Process completed with exit code 100."].join("\n");
  const rustPass = (...names) => ["##[group]Run cargo nextest run", ...names.map((n) => `        PASS [   0.100s] (1/100) sagebrush-sym::trace_stop ${n}`), "     Summary [  10.000s] 100 tests run: 100 passed, 0 skipped"].join("\n");
  // (commits: 40 hex digits, as the comparisons check)
  const S = (n) => String(n).padStart(40, "a"), BASE = S("b");
  // (GitHub as it is now: compares, BASE...HEAD's files; activity, a branch's pushes; prFiles and commitFiles, a pull
  // request's files now and a commit's own, which the guard must not read in their place)
  const fake = ({ runs, attempts, trees, logs, compares = {}, activity = {}, prFiles = {}, commitFiles = {} }) => {
    const calls = [];
    const gh = (args) => {
      const path = args.find((a) => a.startsWith("repos/"));
      calls.push(path);
      let m;
      if ((m = /actions\/workflows\/ci\.yml\/runs\?event=(\w+)&created=>=/.exec(path))) return JSON.stringify([{ workflow_runs: runs.filter((r) => r.event === m[1]) }]);
      if ((m = /actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs/.exec(path))) return JSON.stringify([{ jobs: attempts[m[1]][m[2] - 1] }]);
      if ((m = /actions\/jobs\/(\d+)\/logs$/.exec(path))) return logs[m[1]] ?? "";
      if ((m = /commits\/(\w+)$/.exec(path))) return JSON.stringify({ commit: { tree: { sha: trees[m[1]] } }, files: commitFiles[m[1]] ?? [] });
      if ((m = /pulls\/(\d+)\/files/.exec(path))) return JSON.stringify([prFiles[m[1]] ?? []]);
      if ((m = /compare\/(\w+\.\.\.\w+)$/.exec(path))) return JSON.stringify({ files: compares[m[1]] ?? [] });
      if ((m = /activity\?ref=refs%2Fheads%2F([^&]+)&activity_type=push/.exec(path))) return JSON.stringify(activity[decodeURIComponent(m[1])] ?? []);
      throw new Error(`unexpected gh ${args.join(" ")}`);
    };
    return { gh, calls };
  };
  const run = (id, head_branch, head_sha, extra = {}) => ({ id, event: "pull_request", status: "completed", head_branch, head_sha, head_repository: { full_name: REPO }, run_attempt: 1, pull_requests: [{ number: id + 1000, base: { sha: BASE }, head: { sha: head_sha } }], ...extra });
  const push = (id, branch, head_sha, extra = {}) => ({ ...run(id, branch, head_sha, extra), event: "push", pull_requests: [] });
  const job = (id, name, conclusion) => ({ id, name, conclusion });
  const at = { rustFiles: () => [], read: () => null };
  const quiet = (f) => {
    const err = console.error;
    console.error = () => {};
    try {
      return f();
    } finally {
      console.error = err;
    }
  };

  // a train's job failing in its first attempt and passing in its second: the failed attempt's tests that its second
  // shows passing
  let g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure"), job(12, "node", "success")], [job(13, "rust (1/4)", "success"), job(12, "node", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::other", "a::flaky_one") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [{ test: { suite: "rust", name: "a::flaky_one", binary: "sagebrush-sym::trace_stop", panic: null, sources: undefined, touched: undefined }, run: 1 }], "same run, attempts flip");
  ok(g.calls.includes(`repos/o/r/compare/${BASE}...${S(1)}`), "the train's change at the tested revision read, for the guard");
  // (GitHub failing at a rerun's jobs: asked again; failing each time: that run left out and said, the others' flakes
  // still found; any other error isn't asked again)
  {
    const two = () => fake({
      runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 }), run(2, "batch/auto-b", S(2), { run_attempt: 2 })],
      attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]], 2: [[job(21, "rust (1/4)", "failure")], [job(23, "rust (1/4)", "success")]] },
      trees: { [S(1)]: "t1", [S(2)]: "t2" },
      logs: { 11: rustLog("a::one"), 13: rustPass("a::one"), 21: rustLog("a::two"), 23: rustPass("a::two") },
    });
    const failing = (g, times, message) => (args) => {
      if (args.some((a) => /runs\/1\/attempts\/2\/jobs/.test(a)) && times-- > 0) { g.calls.push("failed"); throw new Error(message); }
      return g.gh(args);
    };
    const E502 = "Command failed: gh api x\ngh: Server Error (HTTP 502)\n", E404 = "Command failed: gh api x\ngh: Not Found (HTTP 404)\n";
    for (const [times, message, names, left, asked, waits] of [[2, E502, ["a::one", "a::two"], [], 2, [5000, 10000]], [9, E502, ["a::two"], [1], 3, [5000, 10000]], [9, E404, ["a::two"], [1], 1, []]]) {
      const g = two(), unread = [], waited = [];
      const found = quiet(() => collect(failing(g, times, message), REPO, SINCE, {}, at, { unread, pause: (ms) => waited.push(ms) }));
      eq([found.map((f) => f.test.name), unread, g.calls.filter((c) => c === "failed").length, waited], [names, left, asked, waits], `a run's jobs unreadable ${times} times: ${message.slice(-10)}`);
    }
  }
  // (the runs and their jobs read ahead, some at a time: the same flakes; each read once, a question that failed there
  // asked again by collect; other runs' jobs aren't read)
  {
    const g = fake({
      runs: [...[1, 2, 3, 4, 5].map((i) => run(i, `batch/auto-${i}`, S(i), { run_attempt: 2 })), run(6, "fix-thing", S(6)), run(7, "batch/x", S(7), { status: "in_progress" })],
      attempts: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, [[job(i * 10 + 1, "rust (1/4)", "failure")], [job(i * 10 + 3, "rust (1/4)", "success")]]])),
      trees: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [S(i), `t${i}`])),
      logs: Object.fromEntries([1, 2, 3, 4, 5].flatMap((i) => [[i * 10 + 1, rustLog(`a::t${i}`)], [i * 10 + 3, rustPass(`a::t${i}`)]])),
    });
    const plain = quiet(() => collect(g.gh, REPO, SINCE, {}, at));
    eq(plain.map((f) => f.test.name), ["a::t1", "a::t2", "a::t3", "a::t4", "a::t5"]);
    const calls = [...g.calls].sort();
    g.calls.length = 0;
    let now = 0, most = 0, failed = 0;
    const ask = async (args) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 2));
      now--;
      if (/runs\/3\/attempts\/2/.test(args.at(-1))) { failed++; throw new Error("HTTP 502"); }
      return g.gh(args);
    };
    const gh = await readAhead(g.gh, ask, REPO, SINCE, 3);
    const ahead = g.calls.length;
    eq(quiet(() => collect(gh, REPO, SINCE, {}, at)), plain, "read ahead: the same flakes");
    eq([...g.calls].sort(), calls, "read ahead: each question answered once");
    eq([ahead, most, failed], [11, 3, 1], "the two lists and nine of the ten attempts, three at a time");
    // (a list unreadable, so nothing read ahead: collect asks for itself)
    const none = await readAhead(g.gh, async () => { throw new Error("no"); }, REPO, SINCE);
    eq(quiet(() => collect(none, REPO, SINCE, {}, at)), plain, "nothing read ahead");
    // (a run on two pages: its jobs are asked for once, read ahead or not, and nothing is unread though a second
    // question about them would fail)
    {
      const asked = new Map();
      const twice = (args) => {
        const path = args.at(-1);
        if (/\/runs\?event=/.test(path)) { const [p] = JSON.parse(g.gh(args)); return JSON.stringify([p, { workflow_runs: p.workflow_runs.slice(-3) }, p]); }
        asked.set(path, (asked.get(path) ?? 0) + 1);
        if (/attempts/.test(path) && asked.get(path) > 1) throw new Error("HTTP 403");
        return g.gh(args);
      };
      const unread = [];
      eq(quiet(() => collect(twice, REPO, SINCE, {}, at, { unread })), plain, "a run on two pages: the same flakes");
      eq([unread, [...asked].filter(([p, k]) => /attempts/.test(p) && k > 1)], [[], []], "...its jobs asked for once");
      asked.clear();
      const gh2 = await readAhead(twice, async (a) => twice(a), REPO, SINCE);
      eq(quiet(() => collect(gh2, REPO, SINCE, {}, at, { unread })), plain, "a run on two pages, read ahead: the same flakes");
      eq([unread, [...asked].filter(([p, k]) => /attempts/.test(p) && k > 1)], [[], []], "...its jobs asked for once");
    }
  }
  // (the train's change touching the test: its own bug, not a flake)
  g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::flaky_one") },
    compares: { [`${BASE}...${S(1)}`]: [{ filename: "engine/x/src/a.rs", patch: "@@ -1 +1 @@\n+fn flaky_one() {}", changes: 1 }] },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "touched by the train");
  // (another job's name passing isn't the same job: a matrix entry is its own)
  g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (2/4)", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::flaky_one") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "a different matrix job");

  // the stress sweep: runs at different shas with one tree, the job failing in one and passing in others (no guard:
  // a stress run has no change of its own, so no change is read)
  g = fake({
    runs: [run(2, "batch/stress-1", S(2)), run(3, "batch/stress-2", S(3)), run(4, "batch/stress-3", S(4)), run(5, "batch/stress-4", S(5))],
    attempts: { 2: [[job(21, "node", "failure")]], 3: [[job(31, "node", "success")]], 4: [[job(41, "node", "failure")]], 5: [[job(51, "node", "failure")]] },
    trees: { [S(2)]: "T", [S(3)]: "T", [S(4)]: "T", [S(5)]: "other" },
    logs: { 21: rustLog("b::sometimes"), 31: rustPass("b::sometimes", "b::always"), 41: rustLog("b::sometimes"), 51: rustLog("b::always") },
  });
  const found = quiet(() => collect(g.gh, REPO, SINCE, {}, at));
  eq(found.map((f) => [f.test.name, f.run]), [["b::sometimes", 2], ["b::sometimes", 4]], "mixed across one tree; another tree's failure alone isn't");
  ok(!g.calls.some((c) => /pulls\/\d+\/files|compare\/|activity/.test(c)), "no guard for stress runs");
  eq(plan({ flakes: found, issues: [], list: [], today: TODAY }).open.map((o) => [o.test.name, o.runs]), [["b::sometimes", [2, 4]]], "one issue, both runs");

  // a pull request that isn't a train, a fork's batch/* branch, and a merge group: never read, not even their jobs
  g = fake({
    runs: [run(6, "fix-thing", S(6), { run_attempt: 2 }), run(7, "batch/x", S(7), { run_attempt: 2, head_repository: { full_name: "fork/r" } }), { ...run(8, "gh-readonly-queue/master/pr-1", S(8), { run_attempt: 2 }), event: "merge_group" }],
    attempts: {},
    trees: {},
    logs: {},
  });
  eq(collect(g.gh, REPO, SINCE, {}, at), [], "non-batch pull requests ignored");
  ok(!g.calls.some((c) => /attempts/.test(c)), "...their jobs never read");

  // a push to master: its whole push is the guard; a push and a pull request at one tree don't compare
  const webFail = "##[group]Run node scripts/web-tests.mjs run checks.3\nFAILED checks.3: node web/test-frame-ancestors.mjs (exit 1)\n##[error]Process completed with exit code 1.";
  const webPass = "##[group]Run node scripts/web-tests.mjs run checks.3\nSTART checks.3: node web/test-frame-ancestors.mjs\nweb-tests: ran 1 of 1 (checks.3)";
  g = fake({
    runs: [push(9, "master", S(9), { run_attempt: 2 }), run(10, "batch/stress-9", S(10))],
    attempts: { 9: [[job(91, "web", "failure")], [job(92, "web", "success")]], 10: [[job(101, "rust (1/4)", "success")]] },
    trees: { [S(9)]: "T", [S(10)]: "T" },
    logs: { 91: webFail, 92: webPass },
    activity: { master: [{ before: S(8), after: S(9) }] },
    compares: { [`${S(8)}...${S(9)}`]: [{ filename: "README.md", patch: "+x", changes: 1 }] },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)).map((f) => [f.test.suite, f.test.name, f.run]), [["web", "web/test-frame-ancestors.mjs", 9]], "a push's rerun");
  g = fake({
    runs: [push(9, "master", S(9)), run(10, "batch/stress-9", S(10))],
    attempts: { 9: [[job(91, "rust (1/4)", "failure")]], 10: [[job(101, "rust (1/4)", "success")]] },
    trees: { [S(9)]: "T", [S(10)]: "T" },
    logs: { 91: rustLog("c::x"), 101: rustPass("c::x") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "a push and a pull request don't compare");
  // (an incomplete log: nothing)
  g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: "##[group]Run make\n##[error]Process completed with exit code 2.", 13: rustPass("a::flaky_one") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "a log naming no test");

  // fail closed: never a test not proven flaky
  // (a cancelled or skipped job is no pass)
  for (const c of ["cancelled", "skipped"]) {
    g = fake({
      runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
      attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", c)]] },
      trees: { [S(1)]: "t1" },
      logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::flaky_one") },
    });
    eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], `failure and ${c}: no pass`);
  }
  // (a passing job that didn't run the test: skipped there, quarantined in the gate, or filtered out, is no pass)
  const skippedHere = [
    ["rust", rustLog("a::flaky_one"), "quarantine: skipped here (it runs nightly): \"a::flaky_one\" (#5, until 2026-12-20)\n" + rustPass("a::other")],
    ["web", webFail, "quarantine: skipped (it runs nightly): checks.3: node web/test-frame-ancestors.mjs (#5, until 2026-12-20)\nweb-tests: every suite of checks.3 is quarantined: nothing to run"],
    ["web", webFail, webPass.replace("START", "STARTED") + "\nFAILED checks.3: node web/test-frame-ancestors.mjs (exit 1)"],
    ["node", ["##[group]Run node --test", "✖ failing tests:", "test at dist/test/x.test.js:1:1", "✖ flaky (1ms)", "ℹ fail 1", "##[error]Process completed with exit code 1."].join("\n"), "﹣ flaky (0.1ms) # SKIP\n✔ other (1ms)\nℹ pass 1"],
  ];
  for (const [suite, fail, pass] of skippedHere) {
    g = fake({
      runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
      attempts: { 1: [[job(11, "j", "failure")], [job(13, "j", "success")]] },
      trees: { [S(1)]: "t1" },
      logs: { 11: fail, 13: pass },
    });
    eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], `${suite}: a passing job that skipped the test`);
  }
  eq(passedIn("✔ flaky (2ms)", { suite: "node", name: "flaky", file: "dist/test/x.test.js" }), true, "node: shown passed");
  eq(passedIn("  ✔ flaky", { suite: "node", name: "flaky", file: "dist/test/x.test.js" }), true, "node: a nested test, shown passed");
  eq(passedIn(rustPass("a::flaky_one").replace("sagebrush-sym::trace_stop", "sagebrush-sym::other"), T("a::flaky_one")), false, "rust: another binary's test of the same name");
  // (runs whose commits can't be read have no tree: each is its own group, never compared with another)
  g = fake({
    runs: [run(2, "batch/stress-1", S(2)), run(3, "batch/stress-2", S(3))],
    attempts: { 2: [[job(21, "node", "failure")]], 3: [[job(31, "node", "success")]] },
    trees: {},
    logs: { 21: rustLog("b::sometimes"), 31: rustPass("b::sometimes") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "two runs without a tree don't compare");
  // (a log naming one failure beside a failed step that names none: incomplete, so nothing)
  g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: rustLog("a::flaky_one") + "\n##[group]Run make check\n##[error]Process completed with exit code 2.", 13: rustPass("a::flaky_one") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "a log naming only some failures");
  // (a train whose pull request isn't known: its change isn't, so its failures don't count)
  g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2, pull_requests: [] })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::flaky_one") },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "an unknown change");
  // (the train's change is the revision the run tested: one that touched the test then, and was pushed over since
  // (its files now don't touch it), is still its own bug)
  g = fake({
    runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
    attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]] },
    trees: { [S(1)]: "t1" },
    logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::flaky_one") },
    compares: { [`${BASE}...${S(1)}`]: [{ filename: "engine/x/src/a.rs", patch: "@@ -1 +1 @@\n+fn flaky_one() {}", changes: 1 }] },
    prFiles: { 1001: [{ filename: "README.md", patch: "+x", changes: 1 }] },
  });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "touched at the revision tested, not now");
  ok(!g.calls.some((c) => /pulls\/\d+\/files/.test(c)), "...the pull request's files now never read");
  // (a push's change is every commit it pushed: one touching the test before its last is still the push's)
  const pushTouch = (activity) =>
    fake({
      runs: [push(9, "master", S(9), { run_attempt: 2 })],
      attempts: { 9: [[job(91, "rust (1/4)", "failure")], [job(92, "rust (1/4)", "success")]] },
      trees: { [S(9)]: "T" },
      logs: { 91: rustLog("c::x"), 92: rustPass("c::x") },
      activity,
      compares: { [`${S(7)}...${S(9)}`]: [{ filename: "engine/x/src/c.rs", patch: "+fn x() {}", changes: 1 }, { filename: "README.md", patch: "+x", changes: 1 }] },
      commitFiles: { [S(9)]: [{ filename: "README.md", patch: "+x", changes: 1 }] },
    });
  g = pushTouch({ master: [{ before: S(7), after: S(9) }] });
  eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], "touched by an earlier commit of the push");
  // (a push GitHub's activity doesn't list, or a new branch's (before: zeros): its change isn't known)
  for (const act of [{}, { master: [{ before: S(7), after: S(8) }] }, { master: [{ before: "0".repeat(40), after: S(9) }] }]) {
    g = pushTouch(act);
    g = { ...g, gh: ((f) => (args) => (/compare\//.test(args.find((a) => a.startsWith("repos/"))) ? JSON.stringify({ files: [] }) : f(args)))(g.gh) };
    eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)), [], `a push not known: ${JSON.stringify(act)}`);
  }
  // (a change listing 300 files, GitHub's limit: not known whole, so nothing; 299 is)
  for (const [n, want] of [[300, 0], [299, 1]]) {
    g = fake({
      runs: [push(9, "master", S(9), { run_attempt: 2 })],
      attempts: { 9: [[job(91, "rust (1/4)", "failure")], [job(92, "rust (1/4)", "success")]] },
      trees: { [S(9)]: "T" },
      logs: { 91: rustLog("c::x"), 92: rustPass("c::x") },
      activity: { master: [{ before: S(8), after: S(9) }] },
      compares: { [`${S(8)}...${S(9)}`]: Array.from({ length: n }, (_, i) => ({ filename: `docs/f${i}.md`, patch: "+x", changes: 1 })) },
    });
    eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)).length, want, `a push of ${n} files`);
  }
  // (a changed file without its patch (GitHub leaves a large one's out): its lines may name the test, so the change
  // isn't known; a binary file or a rename alone changes no line)
  for (const [f, want] of [[{ filename: "engine/x/src/big.rs", changes: 4000 }, 0], [{ filename: "engine/x/src/big.rs" }, 0], [{ filename: "web/logo.png", changes: 0 }, 1]]) {
    g = fake({
      runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
      attempts: { 1: [[job(11, "rust (1/4)", "failure")], [job(13, "rust (1/4)", "success")]] },
      trees: { [S(1)]: "t1" },
      logs: { 11: rustLog("a::flaky_one"), 13: rustPass("a::flaky_one") },
      compares: { [`${BASE}...${S(1)}`]: [f] },
    });
    eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)).length, want, `a file without its patch: ${JSON.stringify(f)}`);
  }
  eq(diffOf([{ filename: "a.rs", changes: 3 }]), undefined, "diffOf: a patch missing");
  // (a rename away from the test's file touches it: the old path counts)
  const nodeLog = ["##[group]Run node --test", "✖ failing tests:", "test at dist/test/x.test.js:1:1", "✖ flaky (1ms)", "ℹ fail 1", "##[error]Process completed with exit code 1."].join("\n");
  for (const [files, want] of [[[{ filename: "test/y.test.ts", previous_filename: "test/x.test.ts", changes: 0 }], 0], [[{ filename: "test/y.test.ts", previous_filename: "test/z.test.ts", changes: 0 }], 1]]) {
    g = fake({
      runs: [run(1, "batch/auto-a", S(1), { run_attempt: 2 })],
      attempts: { 1: [[job(11, "node (1/2)", "failure")], [job(13, "node (1/2)", "success")]] },
      trees: { [S(1)]: "t1" },
      logs: { 11: nodeLog, 13: "✔ flaky (2ms)\nℹ pass 1" },
      compares: { [`${BASE}...${S(1)}`]: files },
    });
    eq(quiet(() => collect(g.gh, REPO, SINCE, {}, at)).length, want, `renamed from ${files[0].previous_filename}`);
  }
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
  ok(/^its entry would be malformed/.test(skipReason({ suite: "web", name: "web/x.mjs" })), "a web name that isn't a suite's script");
  const whole = { suite: "node", name: "dist/test/x.test.js", file: "dist/test/x.test.js", wholeFile: true };
  eq(skipReason(whole), noSkip(whole), "noSkip's reason first");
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
    eq(await ghAsk("workflow-token")(["api", "x"]), "workflow-token", "as a promise: the same token");
  } finally {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  }
  const src = readFileSync(fileURLToPath(new URL("./flake-quarantine.mjs", import.meta.url)), "utf8");
  eq(src.match(/execFileSync\("gh"/g).length, 1, "gh only through ghWith");
  eq(src.match(/execFile\("gh"/g).length, 1, "...and ghAsk");
  eq(src.match(/ghAsk\(process\.env\.\w+\)/g), ["ghAsk(process.env.GITHUB_TOKEN)"], "read ahead: the workflow's token");
  ok(/collect\(await readAhead\(gh, ask, repo, since\), repo, since/.test(src) && /const gh = ghWith\(process\.env\.GITHUB_TOKEN\), /.test(src), "collect: the workflow's token");
  eq(src.match(/ghWith\(process\.env\.GH_TOKEN\)/g).length, 1, "the App's token once, in propose");
  ok(src.indexOf("ghWith(process.env.GH_TOKEN)") > src.indexOf("function propose("), "...in propose");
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
