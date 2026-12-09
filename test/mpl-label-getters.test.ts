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

test("set_title, set_xlabel and set_ylabel return their Text, as Matplotlib's: the same one each time, its text the Axes'", () => {
  // (#4041: they returned None; Matplotlib 3.11.1 returns a Text)
  const out = run(["-c", `import matplotlib.pyplot as plt
fig, ax = plt.subplots()
r = [f("T") for f in (ax.set_title, ax.set_xlabel, ax.set_ylabel)]
print([type(x).__name__ for x in r], [x.get_text() for x in r])
print(ax.set_title("A", fontsize=20) is r[0], ax.set_xlabel("x") is r[1], ax.set_ylabel("y") is r[2])
print(r[0].get_fontsize(), ax.set_title("A").get_fontsize(), r[1].get_fontsize(), r[2].get_ha(), r[0].get_va())
r[0].set_text("B"); r[1].set_text(None); r[2].set_text(3)
print(repr(ax.get_title()), repr(ax.get_xlabel()), repr(ax.get_ylabel()))
left = ax.set_title("L", loc="left"); left.set_text("LL")
print(left is r[0], left.get_ha(), ax.get_title("left"), ax.get_title())
print([type(f("p")).__name__ for f in (plt.title, plt.xlabel, plt.ylabel)])
ax.cla(); print(repr(r[0].get_text()))`]);
  assert.equal(out, "['Text', 'Text', 'Text'] ['T', 'T', 'T']\nTrue True True\n20.0 12.0 10.0 center baseline\n" +
    "'B' '' '3'\nFalse left LL B\n['Text', 'Text', 'Text']\n''\n");
});
