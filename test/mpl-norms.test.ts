import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib.colors' norms (test/mpl_norms_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json):
// Normalize's inverse, autoscale, autoscale_None, scaled and process_value; LogNorm (nonpositive values, clip, autoscaling,
// inverse, errors, integer and float32 data), TwoSlopeNorm (asymmetric slopes, autoscaling, ordering errors, inverse) and
// BoundaryNorm (fewer and more colors than regions, clip, extend, NaN, errors, not invertible).
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("Normalize's methods, LogNorm, TwoSlopeNorm and BoundaryNorm as matplotlib's (test/mpl_norms_cases.py)", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "mpl_norms_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_norms_cases.py"]);
});
