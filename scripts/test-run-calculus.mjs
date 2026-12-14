#!/usr/bin/env node
// ci: checks.6 order=37
// sage-tests/run_calculus.py's exit status (#5427): an interpreter that prints a passing transcript and then dies (a
// signal, a nonzero exit: a WebAssembly abort at exit) fails the run, and so does a crash importing sagebrush.sage.
// A copy of the runner in a scratch tree without dist/ (so only the CPython run is made), with a stub interpreter
// (SAGEBRUSH_PYTHON) that prints the corpus's expected transcript.
//   node scripts/test-run-calculus.mjs
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "run-calculus-"));
let failed = 0;
let total = 0;
try {
  mkdirSync(join(tmp, "sage-tests"));
  mkdirSync(join(tmp, "engine", "sym"), { recursive: true });
  copyFileSync(join(root, "sage-tests", "run_calculus.py"), join(tmp, "sage-tests", "run_calculus.py"));
  symlinkSync(join(root, "engine", "sym", "corpus"), join(tmp, "engine", "sym", "corpus"));
  const stub = join(tmp, "py");
  writeFileSync(stub, `#!/usr/bin/env python3
import json, os, signal, sys
mode = os.environ["STUB_MODE"]
def die():
    if mode == "ff7":
        sys.stderr.flush()
        sys.stderr.buffer.write(b"\\xff not UTF-8\\n")
        sys.stderr.flush()
        sys.exit(7)
    if mode == "term":
        os.kill(os.getpid(), signal.SIGTERM)
    sys.exit(int(mode) if mode.isdigit() else 0)
if sys.argv[1:] == ["-c", "import sagebrush.sage"]:
    if mode.startswith("probe-latin1-"):
        # (an import warning or traceback in Latin-1)
        sys.stderr.buffer.write(b"UserWarning: caf\\xe9\\n")
        sys.stderr.flush()
        if mode == "probe-latin1-term":
            os.kill(os.getpid(), signal.SIGTERM)
        sys.exit(int(mode[-1]))
    if mode == "probe-term":
        os.kill(os.getpid(), signal.SIGTERM)
    sys.exit(0)
C = ${JSON.stringify(join(root, "engine", "sym", "corpus"))}
load = lambda n: json.load(open(os.path.join(C, n + ".json")))
blocks = ["y(x) == _C" for c in load("odes")]
blocks += ["0 | 0" for c in load("limits") if c["maxima"]]
blocks += ["x" for c in load("integrals")]
blocks += [c["out"].strip("\\n") for c in load("calculus")]
out = ("---\\n" + "".join(b + "\\n---\\n" for b in blocks)).encode()
if mode == "latin1-out":
    # (an integral, -1/2/x^2, printed in Latin-1: byte 0xbd for its half)
    out = out.replace(b"---\\nx\\n---", b"---\\n-\\xbd/x^2\\n---", 1)
sys.stdout.flush()
sys.stdout.buffer.write(out)
sys.stdout.flush()
sys.stderr.write("stub: dying (%s)\\n" % mode)
die()
`);
  chmodSync(stub, 0o755);
  // (-X utf8: the runner decodes its children's output as UTF-8 whatever this machine's locale; -I ignores
  //  PYTHONUTF8.  "ascii": the C locale without UTF-8 mode, where the runner's stdout is ASCII.)
  const run = (mode, locale) =>
    spawnSync("python3", ["-I", "-X", locale === "ascii" ? "utf8=0" : "utf8", join(tmp, "sage-tests", "run_calculus.py")], {
      encoding: "utf8",
      env: { ...process.env, SAGEBRUSH_PYTHON: stub, STUB_MODE: mode, ...(locale === "ascii" ? { LC_ALL: "C" } : {}) },
    });
  const rows = [
    // [mode, expected exit, a line the output must have]
    ["0", 0, /^CPython +\d+\/\d+$/m], // (the control: the stub's transcript passes)
    ["term", 1, /^CPython +killed by signal 15 .*stub: dying \(term\)/m],
    ["3", 1, /^CPython +exited with 3 .*stub: dying \(3\)/m],
    ["probe-term", 1, /^CPython: import sagebrush\.sage in .* killed by signal 15/m],
    // (output that isn't UTF-8: a Latin-1 import warning, a Latin-1 traceback, a stray 0xff from a dying engine)
    ["probe-latin1-0", 0, /^CPython +\d+\/\d+$/m],
    ["probe-latin1-1", 1, /^CPython: skipped \(no sagebrush package in /m],
    ["ff7", 1, /^CPython +exited with 7 [^]*\\xff not UTF-8/m],
    // (a transcript that isn't UTF-8 fails, though its counts would pass: the integral is "found")
    ["latin1-out", 1, /^CPython +output is not utf-8: .*0xbd/m],
    // (a crashing import's Latin-1 warning, shown where the runner's stdout is ASCII)
    ["probe-latin1-term", 1, /^CPython: import sagebrush\.sage in .* killed by signal 15 UserWarning: caf\\xe9/m, "ascii"],
  ];
  total = rows.length;
  for (const [mode, status, line, locale] of rows) {
    const r = run(mode, locale);
    const ok = r.status === status && line.test(r.stdout) && !/Traceback/.test(r.stderr);
    console.log(`${ok ? "ok  " : "FAIL"} ${mode}: exit ${r.status} (want ${status})`);
    if (!ok) {
      failed++;
      process.stdout.write(r.stdout + r.stderr);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (failed) {
  console.log(`FAIL run_calculus.py exit status: ${failed} of ${total}`);
  process.exit(1);
}
console.log("all passed");
