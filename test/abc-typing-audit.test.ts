import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Audit B1872: dict views and merges, list/tuple subclass iteration, generic alias parameters, type() bases, as CPython 3.14.10.
// test/abc_typing_audit_cases.py; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/abc_typing_audit_cases.py");
const OUT = join(ROOT, "test/abc_typing_audit_cases.out");

test("audit B1872 (dict views, dict merges, list-subclass iteration, generic aliases, type bases), as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("abc_typing_audit_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// Stop reaches a list or tuple subclass with its own __iter__ as it is listed ([*x], (*x,), list(), extend): with
// Ctrl-C already flagged, each raises KeyboardInterrupt within its first 65536 items of 200000, where without the
// poll it would finish.
test("Stop reaches a list or tuple subclass's own iterator as it is listed", () => {
  const c = require(join(__dirname, "../src/compile.js"));
  const setup = "class L(list):\n    def __iter__(self):\n        return iter(range(200000))\nclass T(tuple):\n    def __iter__(self):\n        return iter(range(200000))\nx, y = L([1]), T((1,))\n";
  for (const expr of ["[*x]", "(*y,)", "list(x)", "tuple(y)", "[0].extend(x)"]) {
    const m = c.execModule(setup, "<subclass-stop>", "subclass_stop");
    Atomics.or(c.R.INTR, 0, 1);
    try {
      m.got = "?";
      c.execModule(`import subclass_stop as m\ntry:\n    ${expr.replace(/\b(x|y)\b/g, "m.$1")}\n    m.got = 'finished'\nexcept KeyboardInterrupt:\n    m.got = 'KeyboardInterrupt'\n`, "<subclass-stop>", "subclass_stop_run");
    } finally {
      Atomics.and(c.R.INTR, 0, ~1);
    }
    assert.equal(m.got, "KeyboardInterrupt", expr);
  }
});
