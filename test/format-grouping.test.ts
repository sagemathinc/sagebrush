import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// format() specs as CPython 3.14's: fractional-digit grouping, the omitted float type's exponent cutoff, the
// grouping checked against the presentation type (test/format_grouping_cases.py),
// compared with CPython.
const TEST = __dirname + "/../../test/";
test("format() grouping and the omitted float type are CPython 3.14's", () => {
  const name = "format_grouping_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
