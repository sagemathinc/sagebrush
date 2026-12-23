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
    "try:\n  x\n\n",
    "try:\n  x\nexcept A:\n\n",
    "@d\n@e\n\n",
    "class A:\n  def f(self):\n\n",
    "if 1:\n  x\nelse:\n\n",
    "if 1:\n  x\nelif y:\n\n",
    "for x in y:\n  # c\n\n",
    "for x in y: # c\n\n",
    "def f():\n  return (\n\n",
    "def f():\n  '''a\n\n",
    "while 1:\n  if 2:\n\n",
    "while 1:\n  if 2:\n    x\n  else:\n\n",
    "with a:\n\n",
    "match x:\n\n",
    "match x:\n  case 1:\n\n",
    "try:\n  x\nfinally:\n\n",
    "async def f():\n  async with a:\n\n",
    "if 1:\n\f\n",
    "if 1:\n\t\n",
    "def f():\n  if 1: pass\n  else:\n\n",
    "def f():\n  @d\n\n",
    "class A:\n  @d\n  # c\n\n",
    "if 1:\n  def f(a=[\n\n",
    "x[1:\n\n",
    "{1:\n\n",
    "if 1:\\\n\n",
    "class A:\n\n\n",
    "for x in y:\n  try:\n    a\n\n",
  ];
  // (complete, or an error more text cannot mend: one inside the first statement, or in code after it)
  const done = [
    "def f():\n    return 1\n\n",
    "if 1:\n    x=1\n",
    "def f(:\n\n",
    "x=1\n\n",
    "def f(): pass\n\n",
    "def f():\nx=1\n\n",
    "def f():\n    pass\n\u0085\n",
    "def f():\n  x = \\\n\n",
    "if True:\n  pass\nif False:\n\n",
    "class A:\n  def f(self):\n    pass\n\n",
    "def f():\n  x y\n\n",
    "def f():\nx\n\n",
    "def f():\n  x\n y\n\n",
    "if 1:\n  x = 'a\n\n",
    "if 1:\n  x = 1 +\n\n",
    "try:\n  x\ny\n\n",
    "if 1:\n  x\n\f\n",
    "if 1:\n\u00a0\n",
    "if 1:\n\u2003\n",
    "def f():\n    pass\n\u3000\n",
    "if x:\n  y\nif z:\n  w\n\n",
    "@d\nx\n\n",
    "if 1:\n  global\n\n",
    "lambda:\n\n",
    "x: int:\n\n",
    "else:\n\n",
    "except:\n\n",
    "def f():\n  x = 1 # \\\n\n",
    "def f():\n  '\\\n\n",
    "def f():\n    pass\n    \\\u0005\n",
    "def f():\n  x;\n\n",
    "for x in y:\n  try:\n    a\n  except B:\n    c\n\n",
  ];
  assert.deepEqual(more.filter((s) => !needsMore(s)), []);
  assert.deepEqual(done.filter((s) => needsMore(s)), []);
});
