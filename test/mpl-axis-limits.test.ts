import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.axis and pyplot.axis (test/mpl_axis_limits_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1): the limits (xmin, xmax, ymin, ymax) returned with no argument, a list of
// four, the keyword form, a bool, 'on'/'off' and the string options ('tight' keeping the margins, each option
// autoscaling again first), the limits after, and the errors for a list of another length, an unknown string or keyword; shared x
// limits left autoscaling by a query, 'on' after a pie or after 'off'.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "no argument (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntuple (-1.0, 3.0, 0.5, 2.5) (-1.0, 3.0, 0.5, 2.5)\nkeywords (-1.0, 2.1, -0.2, 10.0) (-1.0, 2.1, -0.2, 10.0)\nkeyword xmax only (-0.1, 5.0, -0.2, 4.2) (-0.1, 5.0, -0.2, 4.2)\noff (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\non (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nFalse (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nTrue (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nOFF uppercase (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nequal (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nscaled (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nsquare (-0.1, 4.3, -0.2, 4.2) (-0.1, 4.3, -0.2, 4.2)\nimage (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist of three 'TypeError: The first argument to axis() must be an iterable of the form [xmin, xmax, ymin, ymax]' (-0.1, 2.1, -0.2, 4.2)\nunknown string \"ValueError: Unrecognized string 'middle' to axis; try 'on' or 'off'\" (-0.1, 2.1, -0.2, 4.2)\nunknown keyword \"TypeError: axis() got an unexpected keyword argument 'zmin'\" (-0.1, 2.1, -0.2, 4.2)\nlist and keyword \"TypeError: axis() got an unexpected keyword argument 'xmin'\" (0.0, 1.0, 0.0, 1.0)\ntight then more data (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist then more data (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\npyplot (0.9, 3.1, 1.8, 6.2) (0.0, 4.0, 0.0, 8.0) (0.9, 3.1, 1.8, 6.2)\nshared query after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared ymin after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared all None after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\npie then on 0\npie then True 0\noff then on True 0\nshared scaled read first ((-0.25, 5.25), (-0.25, 5.25))\nshared tight read first ((-0.25, 5.25), (-0.25, 5.25))\nshared image read first ((-0.25, 5.25), (-0.25, 5.25))\n";

test("Axes.axis returns the limits as Matplotlib's: no argument, a list, keywords, the string options, errors", () => {
  assert.equal(run([TEST + "mpl_axis_limits_cases.py"]), expected);
});
