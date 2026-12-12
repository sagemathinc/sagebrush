import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// tempfile.TemporaryFile and NamedTemporaryFile (in the mode asked for: written, then read back), codecs.open (with
// CPython 3.14's DeprecationWarning), and os.system, which refuses: no shell. test/stdlib_files_cases.py; its .out
// is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/stdlib_files_cases.py");
const OUT = join(ROOT, "test/stdlib_files_cases.out");
const run = (args: string[]) => execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

test("tempfile and codecs.open, as CPython 3.14.10", () => {
  assert.equal(run([CASES]), readFileSync(OUT, "utf8"));
});

test("stdlib_files_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (CPython runs the command; Sagebrush has no shell, so os.system refuses rather than pretend an exit status)
test("os.system refuses with NotImplementedError, the same function as posix.system", () => {
  const out = run(["-c", "import os, posix\ntry:\n    os.system('echo hi')\nexcept NotImplementedError as e:\n    print(type(e).__name__, e)\nprint(posix.system is os.system)"]);
  assert.equal(out, "NotImplementedError os.system is not supported in Sagebrush: there is no shell to run commands in\nTrue\n");
});
