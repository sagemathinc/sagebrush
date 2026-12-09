import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.axis and pyplot.axis (test/mpl_axis_limits_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1): the limits (xmin, xmax, ymin, ymax) returned with no argument, a list of
// four, the keyword form, a bool, 'on'/'off' and the string options ('tight' keeping the margins, each option
// autoscaling again first), the limits after, and the errors for a list of another length, an unknown string or keyword; shared x
// limits left autoscaling by a query, 'on' after a pie or after 'off', ticks set on a pie drawn (#4176): major and
// minor, not after an 'off' before the pie, kept by pie(frame=True), cleared on a shared sibling by cla, one outside the
// view leaving the pie as it was, and the minor labels tight_layout counts.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "no argument (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntuple (-1.0, 3.0, 0.5, 2.5) (-1.0, 3.0, 0.5, 2.5)\nkeywords (-1.0, 2.1, -0.2, 10.0) (-1.0, 2.1, -0.2, 10.0)\nkeyword xmax only (-0.1, 5.0, -0.2, 4.2) (-0.1, 5.0, -0.2, 4.2)\noff (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\non (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nFalse (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nTrue (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nOFF uppercase (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nequal (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nscaled (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nsquare (-0.1, 4.3, -0.2, 4.2) (-0.1, 4.3, -0.2, 4.2)\nimage (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist of three 'TypeError: The first argument to axis() must be an iterable of the form [xmin, xmax, ymin, ymax]' (-0.1, 2.1, -0.2, 4.2)\nunknown string \"ValueError: Unrecognized string 'middle' to axis; try 'on' or 'off'\" (-0.1, 2.1, -0.2, 4.2)\nunknown keyword \"TypeError: axis() got an unexpected keyword argument 'zmin'\" (-0.1, 2.1, -0.2, 4.2)\nlist and keyword \"TypeError: axis() got an unexpected keyword argument 'xmin'\" (0.0, 1.0, 0.0, 1.0)\ntight then more data (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist then more data (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntypes ('float64', 'float64', 'float64', 'float64') ('float64', 'float64', 'float64', 'float64')\noverridden getters (3.0, 4.0, 15.0, 18.0)\npyplot (0.9, 3.1, 1.8, 6.2) (0.0, 4.0, 0.0, 8.0) (0.9, 3.1, 1.8, 6.2)\nshared query after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared ymin after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared all None after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\npie then on 0\npie then True 0\noff then on True 0\nshared scaled read first ((-0.25, 5.25), (-0.25, 5.25))\nshared scaled emit False read first ((-0.25, 5.25), (-0.25, 5.25))\nshared scaled drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared tight drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared image drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared tight read first ((-0.25, 5.25), (-0.25, 5.25))\nshared image read first ((-0.25, 5.25), (-0.25, 5.25))\npie set_xticks 1\npie off set_xticks on 1\npie set_xticks off on 1\noff pie set_xticks 0\noff pie set_xticks on 1\npie frame=True [0.0] [0.5] (-1.1, 1.1, -1.1, 1.1)\nshared pie cla lead [-1.0, -0.5, 0.0, 0.5, 1.0]\nshared pie cla follower [-1.0, -0.5, 0.0, 0.5, 1.0]\npie minor labels 2\npie tick outside the view True\ntight_layout minor pie 0.4742\ntight_layout minor plot 0.605\n";

test("Axes.axis returns the limits as Matplotlib's: no argument, a list, keywords, the string options, errors", () => {
  assert.equal(run([TEST + "mpl_axis_limits_cases.py"]), expected);
});

test("tick_params(bottom=False, left=False) draws no tick marks, on a pie's frameless Axes or a plot's", () => {
  // (Matplotlib 3.11.1 draws no x tick mark after bottom=False, nor a y one after left=False, and both again after
  // reset=True; a pie with a tick drawn as nothing is the same pie, tight_layout's y0 with a minor tick turned off is
  // 0.05, and a pie's minor y label is drawn whole: black-box runs)
  const out = run([TEST + "mpl_tick_marks_cases.py"]);
  assert.equal(out, "pie x 0\npie x shown 1\nplot x 0\nplot y 0\nplot y minor 0\nplot x reset 1\nplot x minor reset 1\n" +
    "pie hidden tick True\ntight_layout minor off 0.05\npie minor y label on the canvas True\n");
});
