import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The limits after a plot that makes no line (test/mpl_plot_empty_limits_cases.py), against what Matplotlib 3.11.1
// printed for the same program (CPython 3.14.10, NumPy 2.5.1): each axis plot scales autoscales from no data.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "fresh [(0.0, 1.0), (0.0, 1.0)]\nplot() [(-0.055, 0.055), (-0.055, 0.055)]\nplot([], []) [(-0.055, 0.055), (-0.055, 0.055)]\nplot([]) [(-0.055, 0.055), (-0.055, 0.055)]\nno columns [(-0.055, 0.055), (-0.055, 0.055)]\nplot() then data [(0.95, 2.05), (2.95, 4.05)]\ndata then plot() [(0.95, 2.05), (2.95, 4.05)]\nplot(scalex=False) [(0.0, 1.0), (-0.055, 0.055)]\nplot() then set_xlim [(2.0, 3.0), (-0.055, 0.055)]\nplot(nan) [(-0.055, 0.055), (-0.055, 0.055)]\nscatter empty [(-0.055, 0.055), (-0.055, 0.055)]\nplot() log [(0.891251, 11.220185), (-0.055, 0.055)]\nplot() twice [(-0.055, 0.055), (-0.055, 0.055)]\n";

test("a plot that makes no line still autoscales the axes it scales, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_plot_empty_limits_cases.py"]), expected);
});
