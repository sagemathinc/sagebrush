import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, openSync, closeSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// sage-tests/run.py says how a file died: a run that ends with a signal, a nonzero status, the time limit or no
// output printed only "DIFF" and an empty diff side, so a CI log did not say what had happened. The runner is copied
// beside a stand-in for dist/src/cli.js that runs each .sage file as JavaScript.
const RUN = join(__dirname, "..", "..", "sage-tests", "run.py");

function harness(programs: Record<string, [string, string | null]>, env: Record<string, string> = {}, args = ["test_"], log?: string, weights: string | null = "{\"test_none\": 1}") {
  const dir = mkdtempSync(join(tmpdir(), "sage-run-")), out = log === undefined ? "pipe" : openSync(log, "w");
  try {
    mkdirSync(join(dir, "sage-tests"));
    mkdirSync(join(dir, "dist", "src"), { recursive: true });
    copyFileSync(RUN, join(dir, "sage-tests", "run.py"));
    if (weights !== null) writeFileSync(join(dir, "sage-tests", "run.weights.json"), weights);
    writeFileSync(join(dir, "dist", "src", "cli.js"), "eval(require('fs').readFileSync(process.argv[3], 'utf8'));\n");
    for (const [name, [code, expected]] of Object.entries(programs)) {
      writeFileSync(join(dir, "sage-tests", `${name}.sage`), code);
      if (expected !== null) writeFileSync(join(dir, "sage-tests", `${name}.out`), expected);
    }
    // no -v: what ended a run is printed without it
    return spawnSync("python3", [join(dir, "sage-tests", "run.py"), ...args], { encoding: "utf8", env: { ...process.env, ...env }, stdio: ["ignore", out, "pipe"] });
  } finally {
    if (out !== "pipe") closeSync(out);
    rmSync(dir, { recursive: true, force: true });
  }
}

test("sage-tests/run.py: a file that dies reports its status or signal, stderr tail and run time", { skip: process.platform === "win32" }, () => {
  const r = harness({
    test_a_signal: ["process.kill(process.pid, 'SIGKILL')", "1\n"],
    test_b_status: ["for (let i = 1; i <= 30; i++) console.error('line ' + i); process.exitCode = 3", "1\n"],
    test_c_silent: ["", "1\n"],
    test_d_differs: ["console.log(2)", "1\n"],
    test_e_ok: ["console.log(1)", "1\n"],
  });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const block = (name: string) => r.stdout.split(new RegExp(`^(?=test_|\\d+/)`, "m")).find((b) => b.startsWith(name))!;
  assert.match(block("test_a_signal"), /DIFF[^]*killed by SIGKILL \(signal 9\); run time [\d.]+ s; stdout empty\n  stderr: empty/);
  assert.match(block("test_b_status"), /exit code 3; run time [\d.]+ s[^]*stderr, last 20 lines:\n  \| line 11\n/);
  assert.match(block("test_b_status"), /\| line 30\n/);
  assert.match(block("test_c_silent"), /exit code 0; run time [\d.]+ s; stdout empty/);
  assert.doesNotMatch(block("test_d_differs"), /run time/); // an ordinary difference stays as it was
  assert.match(r.stdout, /1\/5 identical/);
});

test("sage-tests/run.py: the time limit is reported for the file, not raised out of the runner", () => {
  const r = harness({ test_slow: ["console.log(1); setTimeout(() => {}, 60000)", "1\n"] }, { SAGEBRUSH_SAGE_TEST_TIMEOUT: "3" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /stopped at the 3 s time limit; run time [\d.]+ s; 1 lines of stdout/);
  assert.match(r.stdout, /0\/1 identical/);
});

test("sage-tests/run.py: each file's seconds, and at the end the slowest first, at most 20", { skip: process.platform === "win32" }, () => {
  const programs: Record<string, [string, string]> = { test_slow: ["setTimeout(() => console.log(1), 1500)", "1\n"], test_wrong: ["console.log(2)", "1\n"] };
  for (let i = 10; i < 31; i++) programs[`test_${i}`] = ["console.log(1)", "1\n"];
  const r = harness(programs);
  assert.match(r.stdout, /^test_10\.sage +ok  \(1 lines\)  \d+\.\d s$/m, r.stdout + r.stderr);
  const lines = r.stdout.trimEnd().split("\n"), at = lines.findIndex((l) => l.startsWith("  the 20 slowest, "));
  assert.match(lines[at], /^  the 20 slowest, \d+ of \d+ s in all:$/);
  const rows = lines.slice(at + 1, -1).map((l) => l.match(/^ +(\d+\.\d) s  (test_\w+\.sage)$/)!);
  assert.equal(rows.length, 20);
  assert.equal(rows[0][2], "test_slow.sage");
  const seconds = rows.map((m) => Number(m[1]));
  assert.deepEqual(seconds, [...seconds].sort((a, b) => b - a));
  assert.equal(lines.at(-1), "22/23 identical");
  assert.equal(r.status, 1);
});

test("sage-tests/run.py --shard K/N: each file in exactly one shard, a filter first, anything else refused", () => {
  const programs: Record<string, [string, string]> = {};
  for (let i = 10; i < 17; i++) programs[`test_${i}`] = ["console.log(1)", "1\n"];
  programs.other_1 = programs.test_other = ["console.log(1)", "1\n"];
  const ran = (args: string[]) => {
    const r = harness(programs, {}, args);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.split("\n").filter((l) => / ok /.test(l)).map((l) => l.split(".sage")[0]).sort(); // (they come as they end)
  };
  assert.deepEqual(ran(["--shard", "1/2"]), ["test_10", "test_12", "test_14", "test_16"]);
  assert.deepEqual(ran(["-v", "--shard", "2/2"]), ["test_11", "test_13", "test_15", "test_other"]);
  assert.deepEqual([1, 2, 3].flatMap((k) => ran(["--shard", `${k}/3`])).sort(), ran([]));
  assert.deepEqual(ran(["--shard", "2/2", "test_1"]), ["test_11", "test_13", "test_15"]);
  // (test_10 left out by the filter, before its first match: split first, the halves would be the other way round)
  assert.deepEqual(ran(["--shard", "1/2", "test_11", "test_12", "test_13"]), ["test_11", "test_13"]);
  for (const bad of [["--shard"], ["--shard", "0/2"], ["--shard", "3/2"], ["--shard", "1"], ["--shard", "-v"], ["--shard=1/2"], ["--shard", "1/2", "--shard", "2/2"], ["--shard", "1/2", "--shard=2/2"], ["--shard=2/2", "--shard", "1/2"], ["--shard", "1/2", "--regen"]]) {
    const r = harness(programs, {}, bad);
    assert.equal(r.status, 1, bad.join(" "));
    assert.match(r.stderr, /--shard takes K\/N/, bad.join(" "));
    assert.equal(r.stdout, "", bad.join(" "));
  }
});

test("sage-tests/run.py --shard K/N deals by the seconds in run.weights.json: a file that isn't in it is the median one; without the file nothing runs", () => {
  const programs: Record<string, [string, string]> = {}, weights = { test_a: 90, test_b: 50, test_c: 40, test_d: 10, test_e: 10, test_f: 10, test_gone: 10 };
  for (const name of ["test_a", "test_b", "test_c", "test_d", "test_e", "test_f", "test_new"]) programs[name] = ["console.log('ran')", "ran\n"];
  const text = JSON.stringify(Object.fromEntries(Object.entries(weights).map(([f, s]) => [`${f}.sage`, s])));
  const list = (k: number, n: number, w: string | null = text) => harness(programs, {}, ["-v", "--shard", `${k}/${n}`, "--list"], undefined, w);
  const names = (k: number, n: number) => list(k, n).stdout.split("\n").filter(Boolean).map((l) => l.replace(".sage", "")).join(" ");
  // (90 | 50 + 40, then 10 each in turn: --list names the files and runs none)
  assert.deepEqual([names(1, 2), names(2, 2)], ["test_a test_d test_f", "test_b test_c test_e test_new"]);
  assert.deepEqual([names(1, 3), names(2, 3), names(3, 3)], ["test_a", "test_b test_e test_new", "test_c test_d test_f"]);
  for (const bad of [null, "", "{}", "[1]", '{"test_a.sage": "1"}']) {
    const r = list(1, 2, bad);
    assert.equal(r.status, 1, String(bad));
    assert.match(r.stderr, /--shard can't read .*run\.weights\.json/, String(bad));
    assert.equal(r.stdout, "");
  }
});

test("sage-tests/run.py --weigh LOG...: the median of each file's seconds, whole and at least 1, from CI's job logs", () => {
  const dir = mkdtempSync(join(tmpdir(), "sage-run-weigh-"));
  const line = (f: string, s: string, how = "ok") => `2026-12-30T01:02:03.4567890Z ${f.padEnd(24)} ${how}  (3 lines)  ${s} s\n`;
  try {
    writeFileSync(join(dir, "1"), "x\n" + line("test_a.sage", "3.0") + line("test_long_name_of_a_file_b.sage", "0.2") + line("test_gone.sage", "9.0") + "2026-12-30T01:02:03Z      3.0 s  test_a.sage\n");
    writeFileSync(join(dir, "2"), line("test_a.sage", "5.0") + line("test_long_name_of_a_file_b.sage", "600.0", "DIFF"));
    writeFileSync(join(dir, "3"), line("test_a.sage", "4.4"));
    const programs: Record<string, [string, string]> = { test_a: ["", ""], test_long_name_of_a_file_b: ["", ""] };
    const r = harness(programs, {}, ["--weigh", join(dir, "1"), join(dir, "2"), join(dir, "3")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { "test_a.sage": 4, "test_long_name_of_a_file_b.sage": 1 });
    writeFileSync(join(dir, "1"), "nothing\n");
    for (const args of [["--weigh"], ["--weigh", join(dir, "1")]]) assert.equal(harness(programs, {}, args).status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sage-tests/run.py: a file's line comes when it ends, not behind a slow one before it", { skip: process.platform === "win32" }, () => {
  // (test_a ends only once test_b's line is out: the runner's output goes to a file that test_a reads)
  const dir = mkdtempSync(join(tmpdir(), "sage-run-order-")), log = join(dir, "log");
  try {
    const wait = `const fs = require("fs"), end = Date.now() + 20000; (function look() { if (fs.readFileSync(${JSON.stringify(log)}, "utf8").includes("test_b.sage")) console.log(1); else if (Date.now() < end) setTimeout(look, 50); else console.log("test_b's line never came"); })()`;
    const r = harness({ test_a: [wait, "1\n"], test_b: ["console.log(1)", "1\n"] }, { SAGEBRUSH_CPUS: "2" }, ["test_"], log);
    assert.equal(r.status, 0, readFileSync(log, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sage-tests/run.py: Ctrl+C or a missing .out ends the run without starting the files still waiting", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sage-run-stop-")), log = join(dir, "started");
  const run = (first: string, expected: string | null) => {
    writeFileSync(log, "");
    const starts = (name: string) => `require("fs").appendFileSync(${JSON.stringify(log)}, "${name} "); `;
    const programs: Record<string, [string, string | null]> = { test_1: [starts("test_1") + first, expected] };
    for (let i = 2; i < 9; i++) programs[`test_${i}`] = [starts(`test_${i}`) + "setTimeout(() => console.log(1), 1000)", "1\n"];
    const r = harness(programs, { SAGEBRUSH_CPUS: "1" });
    return { r, started: readFileSync(log, "utf8") };
  };
  try {
    // (the one worker may take a file or two before the runner has stopped the rest; the last one is seconds away)
    const stopped = run("process.kill(process.ppid, 'SIGINT'); setTimeout(() => console.log(1), 2000)", "1\n");
    assert.match(stopped.started, /^test_1 /);
    assert.doesNotMatch(stopped.started, /test_8/);
    assert.match(stopped.r.stderr, /KeyboardInterrupt/);
    assert.notEqual(stopped.r.status, 0);
    const missing = run("", null);
    assert.doesNotMatch(missing.started, /test_8/);
    assert.match(missing.r.stderr, /FileNotFoundError/);
    assert.notEqual(missing.r.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
