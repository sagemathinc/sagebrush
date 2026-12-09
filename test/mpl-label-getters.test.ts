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

test("each Axes title is drawn at its location, and axes.titlelocation places one (#4038)", () => {
  // (Matplotlib draws every location's title: the left one starting at the Axes' left edge, the center one centered,
  // the right one ending at its right edge; a style setting axes.titlelocation is drawn, so it gives no warning)
  const out = run(["-c", `import io, re, warnings, matplotlib, matplotlib.pyplot as plt
def drawn(fig):
    b = io.StringIO(); fig.savefig(b, format="svg")
    return re.findall(r'<text x="([0-9.]+)"[^>]*text-anchor="(\\w+)"[^>]*>(L|C|R|OnlyTitle)<', b.getvalue())
fig, ax = plt.subplots()
ax.set_title("L", loc="left"); ax.set_title("C"); ax.set_title("R", loc="right")
d = drawn(fig)
print([(a, t) for _, a, t in d], float(d[0][0]) < float(d[1][0]) < float(d[2][0]))
fig.tight_layout()
print([(a, t) for _, a, t in drawn(fig)])
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    with matplotlib.style.context({"axes.titlelocation": "right"}):
        fig, ax = plt.subplots(); ax.set_title("OnlyTitle")
print(any("axes.titlelocation" in str(x.message) for x in w), [(a, t) for _, a, t in drawn(fig)])`]);
  assert.equal(out, "[('start', 'L'), ('middle', 'C'), ('end', 'R')] True\n[('start', 'L'), ('middle', 'C'), ('end', 'R')]\nFalse [('end', 'OnlyTitle')]\n");
});
