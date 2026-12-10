import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QUIET_WARNINGS, oracleArgs } from "./numpy-oracle";

// The NumPy oracle's warnings keep their location, category and message but not the source line that
// warned (#4228): a synthetic script, run as `python3 script` and through oracleArgs, gives the same
// stdout, exit status and stderr, less the lines that echo its source. No NumPy needed.
test("the oracle's Python warnings omit the source line and keep everything else", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-numpy-oracle-"));
  try {
    writeFileSync(join(dir, "helper.py"), 'import warnings\ndef f():\n    warnings.warn("synthetic", RuntimeWarning)  # SOURCE_MARK_PY\n');
    const script = join(dir, "s.py");
    writeFileSync(
      script,
      "import array, os, sys, warnings\n" +
        "import helper\n" +
        "helper.f()\n" +
        "array.array('u')  # SOURCE_MARK_C\n" +
        'warnings.warn("in main", UserWarning)  # SOURCE_MARK_MAIN\n' +
        "print('stdout', __name__, sys.argv == [__file__], os.path.basename(__file__))\n" +
        "sys.exit(3)\n",
    );
    const plain = spawnSync("python3", [script], { encoding: "utf8" });
    const quiet = spawnSync("python3", oracleArgs(script), { encoding: "utf8" });
    assert.equal(plain.stdout, "stdout __main__ True s.py\n");
    assert.equal(quiet.stdout, plain.stdout);
    assert.equal(plain.status, 3);
    assert.equal(quiet.status, plain.status);
    // the stock lines are there without the wrapper: the test sees what it removes
    assert.match(plain.stderr, /SOURCE_MARK_PY/);
    assert.match(plain.stderr, /SOURCE_MARK_C/);
    assert.match(plain.stderr, /SOURCE_MARK_MAIN/);
    assert.doesNotMatch(quiet.stderr, /SOURCE_MARK/);
    assert.equal(quiet.stderr, plain.stderr.split("\n").filter(line => !line.includes("SOURCE_MARK")).join("\n"));
    assert.match(quiet.stderr, /helper\.py:3: RuntimeWarning: synthetic\n/);
    assert.match(quiet.stderr, /s\.py:4: DeprecationWarning: The 'u' type code is deprecated/);
    assert.match(quiet.stderr, /s\.py:5: UserWarning: in main\n/);

    // the probe's -c code, with QUIET_WARNINGS first
    const probe = spawnSync("python3", ["-c", QUIET_WARNINGS + 'warnings.warn("probe", RuntimeWarning)  # SOURCE_MARK_PROBE\nprint("ok")'], { encoding: "utf8" });
    assert.equal(probe.status, 0);
    assert.equal(probe.stdout, "ok\n");
    assert.equal(probe.stderr, "<string>:4: RuntimeWarning: probe\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
