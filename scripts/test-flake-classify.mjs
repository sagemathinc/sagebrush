// ci: checks.3 order=151
// The merge queue's retry verdict (scripts/flake-classify.mjs): the failing tests named in node:test, cargo-nextest and
// web-tests logs as CI prints them (timestamps and colours included), and whether a log names them all; a retry's first
// failure forgiven only as infra or as a flake of a test the group doesn't touch, and never when the log doesn't name every
// failure; the group's diff read from git; and the command's exit codes.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classify, crateDirs, failingTests, groupDiff, lines, repoAt, resolveSources, touches } from "./flake-classify.mjs";

const SCRIPT = fileURLToPath(new URL("./flake-classify.mjs", import.meta.url));
const ts = (s) => s.split("\n").map((l) => `2026-12-03T12:00:00.0000000Z ${l}`).join("\n");
const C = (code, s) => `\x1b[${code}m${s}\x1b[0m`;
const NONE = { files: new Set(), text: "" };
let checks = 0;
const ok = (cond, what) => (assert.ok(cond, what), checks++);
const eq = (a, b, what) => (assert.deepEqual(a, b, what), checks++);

// node:test, two runs (the quarantine wrapper runs a file with a skip on its own), failures listed after each summary
const NODE = ts(`✖ RealField(p) numbers refused (4014.1ms)
ℹ tests 20
ℹ pass 18
ℹ fail 1
ℹ cancelled 0

✖ failing tests:

test at dist/test/sage-sym-mp.test.js:35:25
✖ RealField(p) numbers refused (4014.120829ms)
  AssertionError [ERR_ASSERTION]: no
      at /home/runner/work/sagebrush/sagebrush/dist/test/sage-sym-mp.test.js:52:46
ℹ tests 3
ℹ fail 1
ℹ cancelled 0

✖ failing tests:

test at /home/runner/work/sagebrush/sagebrush/dist/test/matlab.test.js:1587:25
✖ clear at the top level is quick (HARD-282-1) (20610.9ms)
  AssertionError [ERR_ASSERTION]: 20603 ms`);
{
  const { tests, complete } = failingTests(NODE);
  ok(complete, "node: both failures named");
  eq(tests.map((t) => [t.suite, t.name, t.file]), [
    ["node", "RealField(p) numbers refused", "dist/test/sage-sym-mp.test.js"],
    ["node", "clear at the top level is quick (HARD-282-1)", "dist/test/matlab.test.js"],
  ]);
  ok(tests[0].sources.includes("test/sage-sym-mp.test.ts"), "node: the test's source file");
  ok(!failingTests(NODE.replace("ℹ fail 1", "ℹ fail 2")).complete, "node: more failures counted than named");
  ok(!failingTests(NODE.replace("ℹ cancelled 0", "ℹ cancelled 1")).complete, "node: a cancelled test counts");
  const whole = failingTests(ts("ℹ fail 1\n✖ failing tests:\n\ntest at dist/test/x.test.js:1:1\n✖ dist/test/x.test.js (3ms)"));
  ok(whole.complete && whole.tests[0].wholeFile, "node: a failure of the file itself is the whole file");
  ok(!failingTests(ts("✖ some name (3ms)\nℹ fail 1")).complete, "node: a failure outside the list isn't named");
}

// cargo-nextest, coloured, each failure repeated after the Summary
const RUST = ts(`${C("32;1", "        PASS")} [   0.005s] ( 166/1361) ${C("35;1", "sagebrush-arith")} ${C("36", "snf::tests")}::${C("34;1", "a_failed_check")}
${C("31;1", "        FAIL")} [   0.028s] (1272/1361) ${C("35;1", "sagebrush-sym::trace_stop")} ${C("34;1", "a_stopped_traced_integration")}
    ${C("31;1", "thread 'a_stopped_traced_integration' (11564) panicked at sym/tests/trace_stop.rs:53:5:")}
${C("31;1", "     SIGSEGV")} [   1.000s] (1300/1361) ${C("35;1", "sagebrush-arith")} ${C("36", "snf::tests")}::${C("34;1", "it_crashes")}
${C("31;1", "     Summary")} [ 176.676s] 1361 tests run: 1359 passed, 2 failed, 42 skipped
${C("31;1", "        FAIL")} [   0.028s] (1272/1361) ${C("35;1", "sagebrush-sym::trace_stop")} ${C("34;1", "a_stopped_traced_integration")}
${C("31;1", "     SIGSEGV")} [   1.000s] (1300/1361) ${C("35;1", "sagebrush-arith")} ${C("36", "snf::tests")}::${C("34;1", "it_crashes")}
error: test run failed`);
const CRATES = { "sagebrush-sym": "engine/sym", "sagebrush-arith": "engine/arith" };
{
  ok(!lines(RUST).some((l) => l.includes("\x1b")), "colours stripped");
  const { tests, complete } = failingTests(RUST, CRATES);
  ok(complete, "rust: both failures named");
  eq(tests.map((t) => [t.name, t.binary]), [
    ["a_stopped_traced_integration", "sagebrush-sym::trace_stop"],
    ["snf::tests::it_crashes", "sagebrush-arith"],
  ]);
  eq(tests[0].sources.slice(0, 2), ["engine/sym/tests/trace_stop.rs", "engine/sym/tests/trace_stop/main.rs"], "rust: the panic's file, the test's file");
  ok(tests[1].sources.includes("engine/arith/src/snf/tests.rs") && tests[1].sources.includes("engine/arith/src/snf.rs"), "rust: a unit test's module files");
  ok(!failingTests(RUST.replace("2 failed", "3 failed"), CRATES).complete, "rust: more failures counted than named");
  ok(!failingTests(RUST.replace("2 failed,", "2 failed, 1 timed out,"), CRATES).complete, "rust: a timed-out test counts");
}

// scripts/web-tests.mjs
const WEB = ts(`FAIL: the longest task, 1194 ms, is over 1000 ms
FAILED web-runner: CHROME=google-chrome bun web/workspace/test-workspace-migrate-time.mjs (exit 1) after 6.7s
FAILED web-browser/notebook: node web/test-notebook-blocks.mjs (exit 1)
##[error]Process completed with exit code 1.`);
{
  const { tests, complete } = failingTests(WEB);
  ok(complete, "web: both suites named");
  eq(tests.map((t) => [t.suite, t.name, t.target]), [
    ["web", "web/workspace/test-workspace-migrate-time.mjs", "web-runner"],
    ["web", "web/test-notebook-blocks.mjs", "web-browser/notebook"],
  ]);
  ok(!failingTests(WEB + "\n" + ts("FAILED web-runner: something else (exit 1)")).complete, "web: a FAILED line without its script");
  ok(!failingTests(ts("all passed\n##[error]Process completed with exit code 1.")).complete, "nothing named: not complete");
  ok(!failingTests(ts("FAIL notebook/sage-plots (11.4 s)")).complete, "an unknown runner's FAIL line names nothing");
}

// every failed step must name its failures: a check script, a Python suite or a build beside a named flaky test isn't
// forgiven (each step as the runner logs it: "##[group]Run ...", its output, "##[error]Process completed ...")
{
  const step = (cmd, body, exit) => ts(`##[group]Run ${cmd}\n${cmd}\n##[endgroup]\n${body}${exit === undefined ? "" : `\n##[error]Process completed with exit code ${exit}.`}`);
  const flakyNode = step("node scripts/quarantine.mjs run -- node --test --files dist/test/old.test.js", "ℹ fail 1\n✖ failing tests:\n\ntest at dist/test/old.test.js:3:1\n✖ an old flaky test (5ms)", 1);
  ok(failingTests(flakyNode).complete, "one failed step, its failure named");
  ok(failingTests(step("npm ci", "added 1 package") + "\n" + flakyNode).complete, "a step that passed names nothing, and needn't");
  for (const [what, other] of [
    ["a check script", step("node scripts/check-x.mjs", "AssertionError [ERR_ASSERTION]: the census has 3 entries the group added, expected 2", 1)],
    ["a Python suite", step("python3 -m unittest", "FAIL: test_save (t.T)\nFAILED (failures=1)", 1)],
    ["a build", step("npx tsc -p .", "x.ts(3,1): error TS2322: Type 'string' is not assignable", 2)],
  ]) {
    ok(!failingTests(flakyNode + "\n" + other).complete, `${what} after a named flaky test`);
    ok(!failingTests(other + "\n" + flakyNode).complete, `${what} before a named flaky test`);
    eq(classify({ conclusion: "failure", log: flakyNode + "\n" + other, diff: NONE }).decision, "unknown", what);
  }
  ok(failingTests(step("nextest", lines(RUST).join("\n"), 100)).complete, "nextest's step, its Summary's repeats included");
  ok(failingTests(step("node scripts/web-tests.mjs run web-browser", lines(WEB).filter((l) => !l.startsWith("##[error]")).join("\n"), 1)).complete, "the web runner's step");
}

// a timed-out first attempt names no test: forgiven only when the group changes none
{
  const v = (files, text = "") => classify({ conclusion: "timed_out", diff: { files: new Set(files), text } }).decision;
  eq(v(["lib/x.ts", "web/workspace/index.ts"]), "infra");
  for (const f of ["test/new-thing.test.ts", "engine/sym/tests/trace_stop.rs", "web/workspace/test-export.mjs", "engine/py/test_audit.py", "lib/x_test.py", "test/helpers/a.mjs"]) eq(v([f]), "touched", f);
  eq(v(["engine/arith/src/snf.rs"], "    #[test]\n    fn hangs() {"), "touched", "a rust #[test] in a changed line");
  eq(v(["engine/arith/src/snf.rs"], "fn helper() {"), "infra");
}

// the second review's cases: a test's files found in the repository, a log cut short, a runner's own error, other
// node layouts, a web suite running node:test, nextest's leak statuses
{
  const d = (files, text = "") => ({ files: new Set(files), text });
  const v = (log, diff, repo = {}) => classify({ conclusion: "failure", log, diff, crates: CRATES, repo: { rustFiles: () => [], read: () => null, ...repo } });
  const step = (cmd, body) => ts(`##[group]Run ${cmd}\n##[endgroup]\n${body}\n##[error]Process completed with exit code 100.`);
  // (a unit test in a module whose file a #[path] names: no panic line to say where it lives)
  const binom = (status) => step("nextest", `     ${status} [   1.000s] (1/9) sagebrush-arith binomial::tests::big_row\n     Summary [ 1.0s] 9 tests run: 8 passed, 1 ${status === "TIMEOUT" ? "timed out" : "failed"}, 0 skipped`);
  const at = { rustFiles: (dir, fn) => (dir === "engine/arith" && fn === "big_row" ? ["engine/arith/src/binomial_tests.rs"] : []) };
  for (const status of ["TIMEOUT", "SIGABRT"]) {
    eq(v(binom(status), d(["engine/arith/src/binomial_tests.rs"]), at).decision, "touched", `${status}: the #[path] file changed`);
    eq(v(binom(status), d(["engine/arith/src/lib.rs"], "mod other;"), at).decision, "flaky", `${status}: an unrelated module declaration`);
  }
  // (cut short: a nextest failure with no Summary)
  eq(v(step("nextest", "        FAIL [   0.1s] (1/9) sagebrush-sym::trace_stop a_stopped_traced_integration"), NONE).decision, "unknown", "nextest without its Summary");
  // (web-tests in WORKERS: a suite that couldn't start, beside a named failure)
  eq(v(step("node scripts/web-tests.mjs run web-runner", "web-tests: bun: spawn bun ENOENT\nFAILED web-runner: bun web/workspace/test-export.mjs (exit 1) after 3.0s"), NONE).decision, "unknown", "a launch failure");
  // (a wrapper suite running another: the other's file counts)
  const wrapper = { read: (p) => (p === "web/help/test-help.mjs" ? 'execFileSync("bun", [join(here, "test-help-page.mjs")])' : p === "web/help/test-help-page.mjs" ? "x" : null) };
  const wlog = step("node scripts/web-tests.mjs run web-help", "FAILED web-help: node web/help/test-help.mjs (exit 1)");
  eq(v(wlog, d(["web/help/test-help-page.mjs"]), wrapper).decision, "touched", "the suite it runs changed");
  eq(v(wlog, d(["web/help/other.mjs"]), wrapper).decision, "flaky");
  // (node:test naming a checked-in test file, and a compiled module's row, by absolute path)
  const nlog = step("node --test", "ℹ fail 2\n✖ failing tests:\n\ntest at test/semantics.test.js:3:1\n✖ a semantics row (1ms)\n\ntest at /home/runner/work/sagebrush/sagebrush/dist/lib/magma/maps.js:10:5\n✖ a maps row (2ms)");
  eq(v(nlog, d(["lib/other.ts"])).decision, "flaky", "both named");
  eq(v(nlog, d(["test/semantics.test.js"])).decision, "touched");
  eq(v(nlog, d(["lib/magma/maps.ts"])).decision, "touched", "the compiled row's source");
  // (a web suite that runs node:test: its own totals belong to the suite the FAILED line names)
  eq(v(step("node scripts/web-tests.mjs run web-runner", "ℹ tests 3\nℹ fail 1\nFAILED web-runner: node --test web/x/test-y.mjs (exit 1)"), NONE).decision, "flaky");
  // (nextest: a leaky pass is no failure; FAIL + LEAK is one)
  eq(v(step("nextest", "        FAIL [   0.1s] (1/2) sagebrush-sym::trace_stop t1\n     Summary [ 0.2s] 2 tests run: 1 passed (1 leaky), 1 failed, 0 skipped"), NONE).decision, "flaky", "1 leaky");
  const leak = v(step("nextest", "  FAIL + LEAK [   0.1s] (1/3) sagebrush-sym::trace_stop t1\n        FAIL [   0.1s] (2/3) sagebrush-sym::trace_stop t2\n     Summary [ 0.2s] 3 tests run: 1 passed, 2 failed, 0 skipped"), NONE);
  eq([leak.decision, leak.tests.map((t) => t.name)], ["flaky", ["t1", "t2"]], "FAIL + LEAK named");
}

// the final review's cases: a one-test nextest run; the same failure in two steps, each held to its own Summary
{
  const step = (body) => ts(`##[group]Run nextest\n##[endgroup]\n${body}\n##[error]Process completed with exit code 100.`);
  const fail = "        FAIL [   0.1s] (1/1) sagebrush-sym::trace_stop t1";
  const sum = "     Summary [ 0.2s] 1 test run: 0 passed, 1 failed, 5 skipped";
  const v = (log) => classify({ conclusion: "failure", log, diff: NONE, crates: CRATES }).decision;
  eq(v(step(`${fail}\n${sum}`)), "flaky", "1 test run");
  eq(v(step(`${fail}\n${sum}`) + "\n" + step(fail)), "unknown", "the second step cut before its Summary");
  eq(v(step(`${fail}\n${sum}`) + "\n" + step(`${fail}\n${sum}`)), "flaky", "two complete steps");
}

// the repository lookups themselves, on this checkout
{
  const r = repoAt();
  eq(r.rustFiles("engine/sym", "a_stopped_traced_integration_leaves_tracing_off"), ["engine/sym/tests/trace_stop.rs"]);
  eq(r.rustFiles("engine/sym", "no_such_test_fn_anywhere"), []);
  eq(r.read("no/such/file.mjs"), null);
  const t = resolveSources({ suite: "web", name: "web/workspace/test-workspace-migrate-time.mjs", sources: ["web/workspace/test-workspace-migrate-time.mjs"] }, r, {});
  ok(t.sources.includes("web/test-port.mjs"), "a module the suite imports by a relative path");
}

// the command classifies with the repository at the head (its checkout): a static check, as CI's checkout is shallow
{
  const src = readFileSync(SCRIPT, "utf8");
  const cli = src.slice(src.indexOf("if (process.argv[1]"));
  ok(/\brepo: repoAt\(\),/.test(cli) && /\bcrates: needsLog \? crateDirs\(\)/.test(cli), "forgive passes the checkout's crates and files");
}

// the verdicts
{
  const v = (o) => classify({ diff: NONE, crates: CRATES, ...o }).decision;
  eq(v({ conclusion: "cancelled" }), "infra");
  eq(v({ conclusion: "timed_out" }), "infra");
  eq(v({ conclusion: "failure", infra: "lost_runner", log: "" }), "infra", "a lost machine is infra whatever the log");
  eq(v({ conclusion: "success" }), "unknown", "no failure to forgive");
  eq(v({ conclusion: "failure", log: ts("error: build failed") }), "unknown", "no test named");
  eq(v({ conclusion: "failure", log: NODE }), "flaky");
  eq(v({ conclusion: "failure", log: RUST }), "flaky");
  eq(v({ conclusion: "failure", log: WEB }), "flaky");
  eq(v({ conclusion: "failure", log: NODE.replace("ℹ fail 1", "ℹ fail 2") }), "unknown", "some failures unnamed");
  const d = (files, text = "") => ({ files: new Set(files), text });
  eq(v({ conclusion: "failure", log: NODE, diff: d(["test/matlab.test.ts"]) }), "touched", "the test's file changed");
  eq(v({ conclusion: "failure", log: NODE, diff: d(["lib/x.ts"], '  test("RealField(p) numbers refused", () => {') }), "touched", "the test's title in a changed line");
  eq(v({ conclusion: "failure", log: RUST, diff: d(["engine/sym/tests/trace_stop.rs"]) }), "touched", "a rust test's file");
  eq(v({ conclusion: "failure", log: RUST, diff: d(["engine/arith/src/other.rs"], "fn it_crashes() {") }), "touched", "a rust test added");
  eq(v({ conclusion: "failure", log: RUST, diff: d(["engine/arith/src/other.rs"], "fn it_crashes_more() {") }), "flaky", "another fn's name");
  eq(v({ conclusion: "failure", log: WEB, diff: d(["web/test-notebook-blocks.mjs"]) }), "touched", "a web suite's script");
  eq(v({ conclusion: "failure", log: WEB, diff: d(["web/workspace/index.ts", "ci.yml"], "bun web/workspace/test-workspace-migrate-time.mjs") }), "touched", "a web suite named in a changed line");
  eq(v({ conclusion: "failure", log: WEB, diff: d(["web/workspace/index.ts"], "const x = 1;") }), "flaky", "the code under test, not the test");
  const r = classify({ conclusion: "failure", log: NODE, diff: d(["test/matlab.test.ts"]) });
  eq(r.tests.map((t) => t.touched), [false, true], "each test marked");
  ok(touches(d([], "x"), { suite: "node", name: "short", sources: [] }) === false, "a very short title isn't searched for");
}

// the group's diff, from git (a scratch repository under its own temp directory)
{
  const dir = mkdtempSync(join(tmpdir(), "sb-flake-classify-"));
  try {
    const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: dir, encoding: "utf8" }).trim();
    git("init", "-q");
    writeFileSync(join(dir, "a.txt"), "one\n");
    writeFileSync(join(dir, "gone.txt"), "x\n");
    git("add", ".");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(dir, "a.txt"), "one\nfn added_test() {}\n");
    git("rm", "-q", "gone.txt");
    writeFileSync(join(dir, "new.txt"), "new\n");
    git("add", ".");
    git("commit", "-qm", "head");
    const g = groupDiff(base, git("rev-parse", "HEAD"), dir);
    eq([...g.files].sort(), ["a.txt", "gone.txt", "new.txt"], "added, changed and removed files");
    ok(/fn added_test\(\) \{\}/.test(g.text) && g.text.includes("x") && !g.text.includes("one"), "changed lines only");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// the workspace's crates, read from this checkout
{
  const c = crateDirs();
  eq(c["sagebrush-sym"], "engine/sym");
  eq(c["sagebrush-arith"], "engine/arith");
}

// the command: exit 0 only when forgiven, 2 on bad arguments; one JSON object on stdout
{
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: "utf8" });
  let r = run("forgive", "--job", "web-runner", "--conclusion", "cancelled");
  eq([r.status, JSON.parse(r.stdout).decision], [0, "infra"]);
  r = run("forgive", "--job", "web-runner", "--conclusion", "failure", "--infra", "shutdown");
  eq([r.status, JSON.parse(r.stdout).decision], [0, "infra"]);
  r = run("forgive", "--job", "web-runner", "--conclusion", "success");
  eq([r.status, JSON.parse(r.stdout).decision], [1, "unknown"]);
  eq(run("forgive", "--job", "x", "--conclusion", "failure", "--infra", "bored").status, 2, "an unknown infra reason");
  eq(run("forgive", "--job", "x", "--conclusion", "failure").status, 2, "a failure needs its log and the group's commits");
  eq(run("forgive", "--job", "x", "--conclusion", "timed_out").status, 2, "a timeout needs the group's commits");
  eq(run("forgive", "--job", "x", "--conclusion", "timed_out", "--infra", "lost_runner").status, 0, "a lost machine needs nothing more");
  eq(run("forgive", "--job", "x", "--job", "y", "--conclusion", "cancelled").status, 2, "an option twice");
  eq(run("judge").status, 2);
  const dir = mkdtempSync(join(tmpdir(), "sb-flake-classify-cli-"));
  try {
    writeFileSync(join(dir, "log"), WEB);
    // (commits this checkout doesn't have: no verdict, so no forgiveness)
    r = run("forgive", "--job", "x", "--conclusion", "failure", "--log", join(dir, "log"), "--base", "0".repeat(40), "--head", "1".repeat(40));
    eq([r.status, JSON.parse(r.stdout).decision], [1, "unknown"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`flake-classify: ${checks} checks ok`);
