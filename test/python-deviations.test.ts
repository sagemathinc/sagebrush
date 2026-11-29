import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The documented deviations from CPython (design/python-deviations.md), pinned: a change to any of these lines is a
// change to that list.
const run = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trim();

test("every NaN is one object: the shared NaN as CPython's, NaNs computed apart equal inside containers", () => {
  // (as CPython's: one NaN object)
  assert.equal(run("import math\nx = float('nan')\nprint([x] == [x], math.nan in [math.nan], x in {x}, sorted([(x, 1), (x, 0)]))"), "True True True [(nan, 0), (nan, 1)]");
  // (the deviation: NaNs computed apart)
  assert.equal(run("x, y = float('nan'), float('nan')\nprint(x is y, [x] == [y], len({x, y}), hash(x))"), "True True 1 0");
});
