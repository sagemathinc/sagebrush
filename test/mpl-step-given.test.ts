import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.step's arguments and data (test/mpl_step_given_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1), and its markevery as drawn.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "empty format [['1']]\nempty format, two groups [['1', '2'], ['3', '4']]\n2**53 + 1 [['9007199254740993']]\nDecimals [['0.1', '0.2']]\nFractions [['1/3', '2/3']]\nx read back ['9007199254740993', '9007199254740995']\n";

test("step reads an empty format as the format and gives back its values exactly, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_step_given_cases.py"]), expected);
});

test("step's markevery draws the markers it keeps: every 2nd of 4, a slice, a list, a mask; a fraction refused", () => {
  // (Matplotlib 3.11.1 draws 2 markers for markevery=2 on 4 points; the others as its markevery reads them)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
def count(**kw):
    fig, ax = plt.subplots()
    p = ax.step([0, 1, 2, 3], [0, 1, 0, 1], "o", **kw)[0]._prim
    plt.close(fig)
    return len(p.marker_xs)
print(count(), count(markevery=2), count(markevery=(1, 2)), count(markevery=slice(0, 3)), count(markevery=[0, 3]),
      count(markevery=[True, False, False, True]))
try:
    count(markevery=0.5)
except NotImplementedError:
    print("refused")`]);
  assert.equal(out, "4 2 2 3 2 2\nrefused\n");
});

test("step's markevery picks Matplotlib's markers by position (negative strides, (start, N), True); refuses others when drawn", () => {
  // (Matplotlib 3.11.1's _mark_every_path: an integer N is (0, N), the points [start::N]; anything else iterable a NumPy
  // fancy index, ValueError when the markers are drawn if it isn't one; a line without markers, or no points, draws)
  const out = run(["-c", `import matplotlib.pyplot as plt, io
def picked(fmt="o", xs=(0, 1, 2, 3), **kw):
    fig, ax = plt.subplots()
    p = ax.step(list(xs), [1, 4, 2, 3][:len(xs)], fmt, **kw)[0]._prim
    try:
        fig.savefig(io.StringIO(), format="svg")
        return [int(v) for v in p.marker_xs]
    except ValueError:
        return "ValueError when drawn"
    finally:
        plt.close(fig)
for me in (-2, (-1, 2), (2, -1), True, 2, [0, 3], slice(1, None, 2), [True, False], [0.5, 2.5], ["0", "2"], (0, 1, 2)):
    print(repr(me), picked(markevery=me))
print("no markers, [10]:", picked("-", markevery=[10]))
print("no points, [0]:", picked(xs=(), markevery=[0]))
fig, ax = plt.subplots()
try:
    ax.step([0, 1, 2, 3], [1, 4, 2, 3], "o", markevery=0.5)
except NotImplementedError:
    print("fraction refused, nothing drawn:", ax._prims == [])`]);
  assert.equal(out, [
    "-2 [0]", "(-1, 2) [3]", "(2, -1) [2, 1, 0]", "True [0, 1, 2, 3]", "2 [0, 2]", "[0, 3] [0, 3]", "slice(1, None, 2) [1, 3]",
    "[True, False] ValueError when drawn", "[0.5, 2.5] ValueError when drawn", "['0', '2'] ValueError when drawn",
    "(0, 1, 2) ValueError when drawn", "no markers, [10]: []", "no points, [0]: []", "fraction refused, nothing drawn: True", "",
  ].join("\n"));
});

test("a step line's data set again draws all its markers; Decimal x has float midpoints; values typed as NumPy types them", () => {
  // (Matplotlib 3.11.1: six markers after set_data with six points, set_ydata before set_xdata too; where='mid' with
  // x [Decimal('0.1'), 0.5] steps at 0.3; [2**53 + 1, 0.5] a float array; a 2-D integer array's columns integers)
  const out = run(["-c", `import matplotlib.pyplot as plt, io
from decimal import Decimal
fig, ax = plt.subplots()
l, = ax.step([0, 1, 2, 3], [1, 4, 2, 3], "o")
l.set_data([0, 1, 2, 3, 4, 5], [1, 4, 2, 3, 5, 6])
fig.savefig(io.StringIO(), format="svg")
print(len(l._prim.marker_xs))
l.set_ydata([1, 2])
l.set_xdata([0, 1])
print(len(l._prim.marker_xs))
for line in ax.step([Decimal("0.1"), 0.5], [[1, 3], [2, 4]], where="mid"):
    print([(type(v).__name__, v) for v in line._prim.xs])
print([(type(v).__name__, v) for v in ax.step([0, 1], [2**53 + 1, 0.5])[0].get_ydata()])
print([int(v) for v in ax.step([0, 1], [[2**53 + 1, 1], [2**53 + 3, 2]])[0].get_ydata()])`]);
  assert.equal(out, "6\n2\n" + "[('float', 0.1), ('float', 0.3), ('float', 0.3), ('float', 0.5)]\n".repeat(2) +
    "[('float', 9007199254740992.0), ('float', 0.5)]\n[9007199254740993, 9007199254740995]\n");
});

test("step's markevery as a range, a line with markers refusing a bad selector when drawn, zero-size markers drawing; values past int64 floats", () => {
  // (Matplotlib 3.11.1: range(1, 4, 2) markers [1, 3] with 'o-' and 'o'; 'o-' with [10] ValueError when saved; 'o' with
  // markersize=0 and [10] saved; [[2**63 + 1, 1], [-1, 2]] and [2**63 + 1, 5] read back as floats)
  const out = run(["-c", `import matplotlib.pyplot as plt, io
def go(fmt, **kw):
    fig, ax = plt.subplots()
    l = ax.step([0, 1, 2, 3], [1, 4, 2, 3], fmt, **kw)[0]
    try:
        fig.savefig(io.StringIO(), format="svg")
        return [int(v) for v in l._prim.marker_xs]
    except ValueError:
        return "ValueError"
print(go("o-", markevery=range(1, 4, 2)), go("o", markevery=range(1, 4, 2)), go("o-", markevery=[10]), go("o", markersize=0, markevery=[10]))
fig, ax = plt.subplots()
print([type(v).__name__ for v in ax.step([0, 1], [[2**63 + 1, 1], [-1, 2]])[0].get_ydata()],
      [type(v).__name__ for v in ax.step([0, 1], [2**63 + 1, 5])[0].get_ydata()])`]);
  assert.equal(out, "[1, 3] [1, 3] ValueError []\n['float', 'float'] ['float', 'float']\n");
});
