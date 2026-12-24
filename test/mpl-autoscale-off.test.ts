import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// autoscale(False) after the view was read (test/mpl_autoscale_off_cases.py), against what Matplotlib 3.11.1 printed
// for the same program (CPython 3.14.10, NumPy 2.5.1): the read view kept on the axes turned off, the others
// autoscaled to the data added after. With no read in between, Sagebrush differs (design/python-deviations.md, #7354).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "get_xlim, autoscale(False) [(-0.25, 5.25), (-0.25, 5.25), False, False]\nget_xlim, axis='both' [(-0.25, 5.25), (-0.25, 5.25), False, False]\nget_xlim, axis='x' [(-0.25, 5.25), (-1.0, 21.0), False, True]\nget_xlim, axis='y' [(-0.5, 10.5), (-0.25, 5.25), True, False]\nget_ylim, autoscale(False) [(-0.25, 5.25), (-0.25, 5.25), False, False]\nget_ylim, axis='both' [(-0.25, 5.25), (-0.25, 5.25), False, False]\nget_ylim, axis='x' [(-0.25, 5.25), (-1.0, 21.0), False, True]\nget_ylim, axis='y' [(-0.5, 10.5), (-0.25, 5.25), True, False]\naxis(), autoscale(False) [(-0.25, 5.25), (-0.25, 5.25), False, False]\naxis(), axis='both' [(-0.25, 5.25), (-0.25, 5.25), False, False]\naxis(), axis='x' [(-0.25, 5.25), (-1.0, 21.0), False, True]\naxis(), axis='y' [(-0.5, 10.5), (-0.25, 5.25), True, False]\nx off, scatter [(-0.25, 5.25), (-1.5, 31.5), False, True]\noff, two plots [(-0.25, 5.25), (-0.25, 5.25), False, False]\ny off, bar [(-0.42, 8.82), (-0.25, 5.25), True, False]\n";

test("autoscale(False) after a limit read keeps the view read, as Matplotlib's: both axes, x, y; later plot, scatter, bar", () => {
  assert.equal(run([TEST + "mpl_autoscale_off_cases.py"]), expected);
});
