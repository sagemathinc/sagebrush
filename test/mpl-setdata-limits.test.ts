import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A line's set_xdata, set_ydata and set_data (test/mpl_setdata_limits_cases.py), against what Matplotlib 3.11.1 printed
// for the same program (CPython 3.14.10, NumPy 2.5.1): the drawn data changes, the Axes' data limits don't (the
// autoscaled limits stay those of the data plotted, new data autoscaling from them), with set limits, a shared axis,
// log axes (the scale set before or after) and pyplot; the new data read back and drawn.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "set_ydata ((-0.5, 10.5), (-0.05, 1.05))\nset_xdata ((-0.1, 2.1), (-0.1, 2.1))\nset_data ((-0.05, 1.05), (-0.05, 1.05))\nset_data one pair ((-0.05, 1.05), (-0.05, 1.05))\nread before set ((-0.05, 1.05), (-0.05, 1.05))\nset then more data ((-0.15, 3.15), (-0.15, 3.15))\ntwo lines, first changed ((-0.1, 2.1), (-0.1, 2.1))\nafter set_ylim ((-0.05, 1.05), (0.0, 5.0))\nshared x ((-0.05, 1.05), (0.0, 1.0))\npyplot ((-0.05, 1.05), (-0.05, 1.05))\nlog x, scale first (0.891251, 11.220185)\nlog x, scale after (0.891251, 11.220185)\nlog y, scale first (0.891251, 11.220185)\nlog y, scale after (0.891251, 11.220185)\nset_xdata data and drawing ([0.25, 0.75], [0.0, 1.0], (-0.05, 1.05), (-0.05, 1.05), True)\nset_ydata data and drawing ([0.0, 1.0], [0.75, 0.25], (-0.05, 1.05), (-0.05, 1.05), True)\nset_data data and drawing ([0.25, 0.75], [0.75, 0.25], (-0.05, 1.05), (-0.05, 1.05), True)\n";

test("set_xdata/set_ydata/set_data keep the Axes' data limits, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_setdata_limits_cases.py"]), expected);
});
