import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// format() and str.format() as CPython 3.14's: '=' with a written '0' fill grouping its zeros, linear zero padding
// with grouping, signs and 'z' refused where CPython refuses them, Unicode digits, the builtin format()'s str subclass
// results, str.format's field scan, conversions, recursion limit and format_map (test/format_fidelity_cases.py),
// compared with CPython.
const TEST = __dirname + "/../../test/";
test("format() and str.format() are CPython 3.14's", () => {
  const name = "format_fidelity_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
