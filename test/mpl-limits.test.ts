import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's axis limits (test/mpl_limits_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json):
// set_xlim/set_ylim's xmin/xmax/ymin/ymax aliases and errors, auto=True/None/False, NaN and infinite limits refused, the
// limits returned, data without a finite point (-0.055 to 0.055, or the view set before), and rcParams["axes.autolimit_mode"]
// "round_numbers".
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("axis limits as matplotlib's: aliases, auto, NaN limits refused, nonfinite data (test/mpl_limits_cases.py)", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "mpl_limits_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_limits_cases.py"]);
});
