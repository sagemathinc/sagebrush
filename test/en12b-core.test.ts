import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Python runtime semantics as CPython 3.14's: next() sends None, -inf powers, code-point strip, Python's whitespace,
// empty needles in reversed intervals, str-subclass arguments (test/en12b_core_cases.py),
// compared with CPython.
const TEST = __dirname + "/../../test/";
test("generator next, -inf powers, strip, whitespace, empty needles and str-subclass arguments are CPython's", () => {
  const name = "en12b_core_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
