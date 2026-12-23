import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Properties given to the calls that make an Axes, with shared axes, errorbar, fill_between, quiver and reads of the limits
// in between (test/mpl_props_limits_cases.py), against what Matplotlib 3.11.1 printed for the same program (CPython 3.14.10,
// NumPy 2.5.1), in test/mpl_props_limits_cases.out.
const TEST = __dirname + "/../../test/mpl_props_limits_cases";

test("limits, autoscaling, margins and ticks of Axes made with properties are Matplotlib's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + ".py"], { encoding: "utf8" });
  assert.equal(out, readFileSync(TEST + ".out", "utf8"));
});
