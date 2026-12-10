import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { oracleEnv } from "./numpy-oracle";

// The NumPy oracle's warnings keep their location, category and message but not the source line that
// warned (#4228), and its scripts still run as `python3 script`: each case below, run with the stock
// environment and with the oracle's, gives the same stdout, exit status and stderr, less the lines that
// echo source. The first test needs no NumPy; the second runs numpyOracle itself.
const python = (args: string[], cwd: string, env: NodeJS.ProcessEnv) => spawnSync("python3", args, { cwd, env, encoding: "utf8" });
const withoutSource = (stderr: string) =>
  stderr
    .split("\n")
    .filter(line => !line.includes("SOURCE_MARK"))
    .join("\n");

test("the oracle's Python warnings omit the source line, and its scripts run as python3's", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-numpy-oracle-"));
  try {
    writeFileSync(join(dir, "helper.py"), 'import warnings\ndef f():\n    warnings.warn("synthetic", RuntimeWarning)  # SOURCE_MARK_PY\n');
    writeFileSync(
      join(dir, "s.py"),
      "import array, os, sys, warnings\n" +
        "import helper\n" +
        "helper.f()\n" +
        // a warning raised from C (array's 'u' is deprecated from CPython 3.13 on)
        "if sys.version_info >= (3, 13): array.array('u')  # SOURCE_MARK_C\n" +
        'warnings.warn("in main", UserWarning)  # SOURCE_MARK_MAIN\n' +
        "print('stdout', __name__, sys.argv, os.path.isabs(__file__), os.path.basename(__file__), sys.path[0] == os.path.dirname(os.path.realpath(__file__)))\n" +
        "print(repr(__package__), type(__loader__).__name__, __spec__)\n" +
        "sys.exit(3)\n",
    );
    const c13 = python(["-c", "import sys; print(sys.version_info >= (3, 13))"], dir, process.env).stdout.trim() === "True";
    // absolute and relative script paths, a missing script, and -c (the probe's form) importing a module that warns
    for (const args of [[join(dir, "s.py")], ["s.py"], ["missing.py"], ["-c", "import helper; helper.f(); print('c')"]]) {
      const plain = python(args, dir, process.env);
      const quiet = python(args, dir, oracleEnv);
      const what = args.join(" ");
      assert.equal(quiet.stdout, plain.stdout, what + ": stdout");
      assert.equal(quiet.status, plain.status, what + ": exit status");
      assert.equal(quiet.stderr, withoutSource(plain.stderr), what + ": stderr, less the source lines");
      assert.doesNotMatch(quiet.stderr, /SOURCE_MARK|^\s/m, what + ": no source line");
      if (args[0] === "missing.py") {
        assert.equal(plain.status, 2);
        assert.match(quiet.stderr, /can't open file '.*missing\.py': \[Errno 2\]/);
        continue;
      }
      // the stock lines are there without the oracle's environment: the test sees what it removes
      assert.match(plain.stderr, /SOURCE_MARK_PY/, what);
      assert.match(quiet.stderr, /helper\.py:3: RuntimeWarning: synthetic\n/, what);
      if (args[0] === "-c") {
        assert.equal(plain.stdout, "c\n");
        continue;
      }
      assert.equal(plain.status, 3);
      assert.equal(plain.stdout, `stdout __main__ ['${args[0]}'] True s.py True\nNone SourceFileLoader None\n`);
      assert.match(plain.stderr, /SOURCE_MARK_MAIN/);
      assert.match(quiet.stderr, /s\.py:5: UserWarning: in main\n/);
      if (c13) {
        assert.match(plain.stderr, /SOURCE_MARK_C/);
        assert.match(quiet.stderr, /s\.py:4: DeprecationWarning: The 'u' type code is deprecated/);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// numpyOracle itself, in a child process whose stderr is the test's: NumPy's warnings from C (a ufunc's,
// located at the script's line) and from NumPy's own Python (linspace's multiply, located in NumPy).
const hasNumpy = python(["-c", "import numpy"], tmpdir(), process.env).status === 0;
test("numpyOracle prints NumPy's warnings without their source lines", { skip: hasNumpy ? false : "no NumPy for python3" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-numpy-oracle-"));
  try {
    const script = join(dir, "np.py");
    writeFileSync(
      script,
      "import numpy as np\n" +
        "print(np.log(np.zeros(1)).tolist())  # SOURCE_MARK_UFUNC\n" +
        "print(np.linspace(0.0, np.inf, 3).tolist())\n",
    );
    const want = "[-inf]\n[nan, inf, inf]\n";
    const plain = python([script], dir, { ...oracleEnv, PYTHONPATH: process.env.PYTHONPATH ?? "" });
    assert.equal(plain.stdout, want);
    // the stock lines: a ufunc's (the script's) and one of NumPy's own
    assert.match(plain.stderr, /SOURCE_MARK_UFUNC/);
    assert.match(plain.stderr, /numpy.*\.py:\d+: RuntimeWarning: invalid value encountered in multiply\n\s+\S/);
    const run = spawnSync(
      process.execPath,
      ["-e", `process.stdout.write(require(${JSON.stringify(join(__dirname, "numpy-oracle.js"))}).numpyOracle(${JSON.stringify(script)}).join("\\n"))`],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, want);
    assert.equal(run.stderr, withoutSource(plain.stderr).replace(/(RuntimeWarning: invalid value encountered in multiply\n)\s+\S.*\n/g, "$1"));
    assert.match(run.stderr, /np\.py:2: RuntimeWarning: divide by zero encountered in log\n/);
    assert.doesNotMatch(run.stderr, /SOURCE_MARK|^\s/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
