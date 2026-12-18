import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// range (exact past 2**53, index/count by equality for non-ints, CPython's hash, bool) and hash(None), as CPython 3.14.10.
// test/range_fidelity_cases.py; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/range_fidelity_cases.py");
const OUT = join(ROOT, "test/range_fidelity_cases.out");

test("range and hash(None), as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("range_fidelity_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// Stop reaches a wide range's searches by equality and its iterator (sum's loop): with Ctrl-C already flagged,
// each raises KeyboardInterrupt within its first 65536 items, where the range holds 200000, so without the poll
// it would finish and return.
test("Stop reaches a wide range's equality searches and its iterator", () => {
  const c = require(join(__dirname, "../src/compile.js"));
  const setup = "class Miss:\n    def __eq__(self, o): return False\nr = range(2**60, 2**60 + 200000)\n";
  for (const expr of ["Miss() in r", "r.index(Miss())", "r.count(Miss())", "sum(r)", "sum(reversed(r))"]) {
    const m = c.execModule(setup, "<range-stop>", "range_stop");
    Atomics.or(c.R.INTR, 0, 1);
    try {
      m.got = "?";
      c.execModule(`import range_stop as m\ntry:\n    m.r and (${expr.replace(/\b(r|Miss)\b/g, "m.$1")})\n    m.got = 'finished'\nexcept KeyboardInterrupt:\n    m.got = 'KeyboardInterrupt'\n`, "<range-stop>", "range_stop_run");
    } finally {
      Atomics.and(c.R.INTR, 0, ~1);
    }
    assert.equal(m.got, "KeyboardInterrupt", expr);
  }
});
