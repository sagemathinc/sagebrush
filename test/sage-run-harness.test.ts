import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// sage-tests/run.py says how a file died: a run that ends with a signal, a nonzero status, the time limit or no
// output printed only "DIFF" and an empty diff side, so a CI log did not say what had happened. The runner is copied
// beside a stand-in for dist/src/cli.js that runs each .sage file as JavaScript.
const RUN = join(__dirname, "..", "..", "sage-tests", "run.py");

function harness(programs: Record<string, [string, string]>, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sage-run-"));
  try {
    mkdirSync(join(dir, "sage-tests"));
    mkdirSync(join(dir, "dist", "src"), { recursive: true });
    copyFileSync(RUN, join(dir, "sage-tests", "run.py"));
    writeFileSync(join(dir, "dist", "src", "cli.js"), "eval(require('fs').readFileSync(process.argv[3], 'utf8'));\n");
    for (const [name, [code, expected]] of Object.entries(programs)) {
      writeFileSync(join(dir, "sage-tests", `${name}.sage`), code);
      writeFileSync(join(dir, "sage-tests", `${name}.out`), expected);
    }
    // no -v: what ended a run is printed without it
    return spawnSync("python3", [join(dir, "sage-tests", "run.py"), "test_"], { encoding: "utf8", env: { ...process.env, ...env } });
  } finally {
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
