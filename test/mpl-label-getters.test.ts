import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.get_xlabel, get_ylabel and get_title (test/mpl_label_getters_cases.py), against what Matplotlib 3.11.1 printed
// for the same program (CPython 3.14.10, NumPy 2.5.1): labels and titles as set, '' for None or none set, the title per
// location read as Matplotlib reads it (case-insensitive, numpy strings), rcParams['axes.titlelocation'] (validated when
// set) the default, titles cleared with the Axes, pyplot and Axes.set, and the errors for an unknown loc.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "none set ('', '', '', '', '')\nset ('x', 'y', 't', '', '')\nnon-string ('5', '2.5', \"('a', 1)\", '', '')\nNone ('', '', '', '', '')\nnewline 'a\\nb'\nthree titles ('', '', 'C', 'L', 'R')\ntitle replaced 'b'\nleft only ('', '', '', 'L', '')\nbad get_title loc \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nbad set_title loc \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nAxes.set ('X', 'Y', 'T', '', '')\nrc titlelocation ('', '', '', 'Z', '')\npyplot ('px', 'py', 'pt', '', '')\ntwo axes (('first', '', '', '', ''), ('', '', 'second', '', ''))\nloc uppercase ('T', 'T')\nloc numpy str 'T'\nbad loc case \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nget_title None \"AttributeError: 'NoneType' object has no attribute 'lower'\"\nset_title loc 3 \"AttributeError: 'int' object has no attribute 'lower'\"\nclear ('', '', '', '', '')\ncla ('', '', '', '', '')\nplt.cla ('', '', '', '', '')\nbad rc titlelocation [\"Key axes.titlelocation: 'middle' is not a valid value for axes.titlelocation; supported values are ['left', 'center', 'right']\", \"Key axes.titlelocation: 'LEFT' is not a valid value for axes.titlelocation; supported values are ['left', 'center', 'right']\", ('center', 'T')]\nrc string-like ('str', 'str', ('', '', '', 'T', ''))\nrc str subclass ('str', 'right', ('', '', '', '', 'T'))\n";

test("Axes label and title getters as Matplotlib's: text set, per-location titles, pyplot, Axes.set, bad loc", () => {
  assert.equal(run([TEST + "mpl_label_getters_cases.py"]), expected);
});

test("axes.titlelocation is validated but not drawn: a style setting it still says so", () => {
  // (Sagebrush draws every title centered; Matplotlib places it, so the style warning stays)
  const out = run(["-c", `import warnings, matplotlib, matplotlib.pyplot as plt
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    with matplotlib.style.context({"axes.titlelocation": "right"}):
        fig, ax = plt.subplots(); ax.set_title("OnlyTitle")
print(any("axes.titlelocation" in str(x.message) for x in w), ax.get_title("right"))`]);
  assert.equal(out, "True OnlyTitle\n");
});

test("a text= Text property overrides the string given to set_title, set_xlabel and set_ylabel, as Matplotlib's", () => {
  // (Matplotlib 3.11.1 applies the Text kwargs after the string: 'B' for each; 3D Axes' labels the same)
  const out = run(["-c", `import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.set_title("A", text="B"); ax.set_xlabel("A", text="B"); ax.set_ylabel("A", text="B")
ax.set_title("A", loc="left", text=None)
print(repr((ax.get_title(), ax.get_xlabel(), ax.get_ylabel(), ax.get_title("left"))))
a = plt.figure().add_subplot(projection="3d")
a.set_xlabel("A", text="B"); a.set_ylabel("A", text="B"); a.set_zlabel("A", text="B")
print(repr((a.get_xlabel(), a.get_ylabel(), a.get_zlabel())))`]);
  assert.equal(out, "('B', 'B', 'B', '')\n('B', 'B', 'B')\n");
});
