import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { needsMore } from "../src/interactive";
import "../src/compile";

// Issues #10968 (compile's flags), #12997 (a module's __dict__ is globals()), #11048 (a header with no body is
// incomplete), #11250 (entry points of distributions on sys.path), #14131 and #14132 (zlib's Z_BLOCK, Z_PARTIAL_FLUSH).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/python_small_more_cases.py");
const OUT = join(ROOT, "test/python_small_more_cases.out");

test("module dicts, compile()'s flags, importlib.metadata on sys.path and zlib's flushes, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 100, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `python_small_more_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("python_small_more_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("the prompt and Jupyter want more where CPython 3.14.10's codeop does", () => {
  // (codeop.compile_command(s) is None)
  const more = [
    "def f():",
    "def f():\n",
    "def f():\n\n",
    "for i in x:\n\n",
    "if 1:\n  pass\nelse:\n\n",
    "class A:\n  def g(self):\n\n",
    "@d\n\n",
    "def f():\n  # c\n\n",
    "try:\n  1\n\n",
    "with a:\n\n\n",
    "@d\ndef f():\n\n",
    "async def f():\n\n",
    "for i in range(3): # hi\n\n",
    "def f():\n  if 1:\n\n",
  ];
  // (complete, or an error more text cannot mend)
  const done = [
    "def f():\n    return 1\n\n",
    "if 1:\n    x=1\n",
    "def f(:\n\n",
    "x=1\n\n",
    "def f(): pass\n\n",
    "def f():\nx=1\n\n",
  ];
  assert.deepEqual(more.filter((s) => !needsMore(s)), []);
  assert.deepEqual(done.filter((s) => needsMore(s)), []);
});
