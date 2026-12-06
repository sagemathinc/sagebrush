import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.plot and pyplot.plot with x and y of different first dimensions (test/mpl_plot_lengths_cases.py), against what
// Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): its ValueError and message for lists,
// 2-D arrays, a scalar, a format string and a later pair, raised before anything is added (the limits as before), and
// equal lengths still drawing.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "lists 3 and 2 'ValueError: x and y must have same first dimension, but have shapes (3,) and (2,)' (0.0, 1.0, 0.0, 1.0)\nlists 2 and 3 'ValueError: x and y must have same first dimension, but have shapes (2,) and (3,)' (0.0, 1.0, 0.0, 1.0)\nformat string 'ValueError: x and y must have same first dimension, but have shapes (3,) and (2,)' (0.0, 1.0, 0.0, 1.0)\n2-D y 'ValueError: x and y must have same first dimension, but have shapes (3,) and (2, 4)' (0.0, 1.0, 0.0, 1.0)\n2-D x 'ValueError: x and y must have same first dimension, but have shapes (4, 2) and (3,)' (0.0, 1.0, 0.0, 1.0)\n2-D both 'ValueError: x and y must have same first dimension, but have shapes (3, 2) and (4, 2)' (0.0, 1.0, 0.0, 1.0)\nempty and one 'ValueError: x and y must have same first dimension, but have shapes (0,) and (1,)' (0.0, 1.0, 0.0, 1.0)\nscalar x 'ValueError: x and y must have same first dimension, but have shapes (1,) and (2,)' (0.0, 1.0, 0.0, 1.0)\nsecond pair 'ValueError: x and y must have same first dimension, but have shapes (3,) and (2,)' (0.0, 1.0, 0.0, 1.0)\nsecond pair with formats 'ValueError: x and y must have same first dimension, but have shapes (3,) and (2,)' (0.0, 1.0, 0.0, 1.0)\nequal lengths 'lines 1' (0.9, 3.1, 0.9, 3.1)\n2-D columns match 'lines 2' (0.9, 3.1, -0.055, 0.055)\ny only 'lines 1' (-0.1, 2.1, 0.9, 3.1)\narray.array x 'lines 1' (0.9, 3.1, 0.9, 3.1)\ndeque x 'lines 1' (0.9, 3.1, 0.6, 9.4)\ndict values and keys 'lines 1' (0.95, 2.05, 0.95, 2.05)\nbig ints 'lines 1' (1.0895108218534703e+18, 1.2163321873602237e+18, -0.05, 1.05)\ndeque lengths differ 'ValueError: x and y must have same first dimension, but have shapes (3,) and (2,)' (0.0, 1.0, 0.0, 1.0)\narray.array lengths differ 'ValueError: x and y must have same first dimension, but have shapes (2,) and (3,)' (0.0, 1.0, 0.0, 1.0)\nafter a line 'lines 1' (-0.5, 10.5, -0.5, 10.5)\npyplot 'x and y must have same first dimension, but have shapes (3,) and (2,)' (0.0, 1.0)\n";

test("plot with x and y of different first dimensions raises Matplotlib's ValueError before drawing", () => {
  assert.equal(run([TEST + "mpl_plot_lengths_cases.py"]), expected);
});
