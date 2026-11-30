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

// A grouped zero fill wider than the longest string is a MemoryError at once, as a str's padding is (CPython tries
// to build it): never a count that cannot advance past 2**53
test("an oversized grouped zero fill is refused up front", () => {
  const py = "for s in ('0=12009599006321326,', '012009599006321326_', '0=12009599006321326,.1f', '0=600000000,'):\n" +
    "    for v in (0, 0.0):\n" +
    "        try:\n            format(v, s)\n        except MemoryError:\n            print('MemoryError')\n";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", py], { encoding: "utf8", timeout: 30000 });
  assert.equal(got, "MemoryError\n".repeat(8));
});

// At the longest string itself: a width equal to the limit is refused when its grouped zeros come out one longer
// (a separator would lead: CPython gives 536870889 characters), and the longest that fits is built
test("a grouped zero fill at the longest string's length", () => {
  const py = "for v, s in ((0, '0=536870888,'), (0.0, '0=536870888,.3f')):\n" +
    "    try:\n        format(v, s)\n    except MemoryError:\n        print('MemoryError')\n" +
    "print(len(format(0, '0=536870887,')), len(format(0.0, '0=536870887,.3f')))\n";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", py], { encoding: "utf8", timeout: 60000 });
  assert.equal(got, "MemoryError\nMemoryError\n536870887 536870887\n");
});
