import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// What scatter returns, read back through PathCollection's getters (test/mpl_scatter_getters_cases.py), against what
// Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): get_offsets, get_sizes, get_array,
// get_facecolors and get_edgecolors for default, given, listed, single, 'none' and mapped colors (masked values, a
// changed norm), alpha (one, or per point), edges, buffer sizes, negative sizes, a named color cycle and set_offsets.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "default ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns scalar ('float64', [[1.0, 3.0], [2.0, 4.0]], [20], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\ns list ('float64', [[1.0, 3.0], [2.0, 4.0]], [10, 20], None, [[0.172549, 0.627451, 0.172549, 1.0]], [[0.172549, 0.627451, 0.172549, 1.0]])\ns floats ('float64', [[1.0, 3.0], [2.0, 4.0]], [4.5, 9.0], None, [[0.839216, 0.152941, 0.156863, 1.0]], [[0.839216, 0.152941, 0.156863, 1.0]])\ncolor name ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ncolor hex ('float64', [[1.0, 3.0]], [36.0], None, [[0.0, 1.0, 0.0, 0.501961]], [[0.0, 1.0, 0.0, 0.501961]])\nc colors ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nc rgb rows ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nalpha ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.5]], [[1.0, 0.0, 0.0, 0.5]])\nedge ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0, 1.0]])\nedge alpha ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25]], [[0.0, 0.0, 0.0, 0.25]])\nint arrays ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.580392, 0.403922, 0.741176, 1.0]], [[0.580392, 0.403922, 0.741176, 1.0]])\nempty ('float64', [], [36.0], None, [[0.54902, 0.337255, 0.294118, 1.0]], [[0.54902, 0.337255, 0.294118, 1.0]])\nmapped, drawn ('float64', [[1.0, 1.0], [2.0, 2.0], [3.0, 3.0]], [36.0], [1.0, 2.0, 3.0], [[0.267004, 0.004874, 0.329415, 1.0], [0.127568, 0.566949, 0.550556, 1.0], [0.993248, 0.906157, 0.143936, 1.0]], [[0.267004, 0.004874, 0.329415, 1.0], [0.127568, 0.566949, 0.550556, 1.0], [0.993248, 0.906157, 0.143936, 1.0]])\nmapped gray alpha, drawn ('float64', [[1.0, 1.0], [2.0, 2.0]], [36.0], [0.0, 10.0], [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.5]])\nset_offsets ('float64', [[5.0, 6.0], [7.0, 8.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\npyplot ('float64', [[0.5, 1.5]], [50], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nset_offsets 3 columns ('float64', [[5.0, 6.0], [7.0, 8.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\nc single name ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nc one-item list ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nc one rgb row ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.2, 0.3, 0.4, 1.0]], [[0.2, 0.3, 0.4, 1.0]])\nc red no points ('float64', [], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ncolor none alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [], [])\nc none ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [], [])\nalpha per point colors ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]], [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]])\ns array.array ('float64', [[1.0, 3.0], [2.0, 4.0]], [5.25, 7.5], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns memoryview ('float64', [[1.0, 3.0], [2.0, 4.0]], [5.25, 7.5], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\nmasked rows [[0.267004, 0.004874, 0.329415, 1.0], [0.0, 0.0, 0.0, 0.0]] [[0.267004, 0.004874, 0.329415, 1.0], [0.0, 0.0, 0.0, 0.0]]\nlog masked alpha [[0.0, 0.0, 0.0, 0.0], [0.993248, 0.906157, 0.143936, 0.4]] [[0.0, 0.0, 0.0, 0.0], [0.993248, 0.906157, 0.143936, 0.4]]\nmapped edge alpha [[1.0, 0.0, 0.0, 0.2], [1.0, 0.0, 0.0, 0.7]]\nnorm changed [[0.0, 0.0, 0.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]] (0.0, 2.0)\ncycle by name ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\ns array.array q ('float64', [[1.0, 3.0], [2.0, 4.0]], [5, 7], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns array.array Q ('float64', [[1.0, 3.0], [2.0, 4.0]], [5, 7], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\nc list changed after ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nC0 after context ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ntransparent black alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.5]])\ntransparent name alpha ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.3]], [[0.0, 0.0, 0.0, 0.3]])\nmapped nan x [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 1.0, 0.5]]\nmapped nan size [[0.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 1.0, 1.0]]\nlisted transparent alpha [[0.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.7]]\nmarker x edgecolors ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker + edgecolors none ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker o edgecolors ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\nalpha-aware colormap [[1.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.4]] [[1.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.4]]\nsizes kept [5, 7] [5.0, 7.0] uint64 [5, 7]\nc none in list alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]])\nmarker asterisk tuple ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nrc scatter.marker x ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker x edgecolors list ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker star tuple ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\nunfilled warning [\"You passed an edgecolor/edgecolors ('blue') for an unfilled marker ('+').  Matplotlib is ignoring the edgecolor in favor of the facecolor.  This behavior may change in the future.\"]\nplotnonfinite [[0.0, 0.0, 0.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0], [1.0, 1.0, 1.0, 1.0]]\ncolormap own call on left out [[0.0, 1.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0]]\nalpha list subclass ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]], [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]])\nalpha memoryview ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]], [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]])\nplotnonfinite scaling [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]]\ncolormap own call data [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]] [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\nmapped alpha memoryview [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha array changed [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]]\nalpha column array [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha nested list [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha float32 to the colormap [[0.0, 1.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 1.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nplotnonfinite all positions [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0]]\ns negative ('float64', [[1.0, 3.0], [2.0, 4.0]], [1, -1], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ns negative scalar ('float64', [[1.0, 3.0], [2.0, 4.0]], [-1], None, [[0.0, 0.0, 1.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\n";

test("scatter's PathCollection getters as Matplotlib's: offsets, sizes, mapped values, face and edge colors", () => {
  assert.equal(run([TEST + "mpl_scatter_getters_cases.py"]), expected);
});

test("scatter with a negative size: made, the negative point not drawn, as matplotlib's", () => {
  const svg = run(["-c", "import matplotlib.pyplot as plt, io\nplt.scatter([1, 2], [3, 4], s=[1, -1], color='r')\n"
    + "plt.scatter([1, 2], [3, 4], s=-1, color='b')\nb = io.StringIO()\nplt.savefig(b, format='svg')\nprint(b.getvalue())"]);
  assert.equal((svg.match(/<circle [^>]*fill="#ff0000"/g) ?? []).length, 1);
  assert.equal((svg.match(/<circle [^>]*fill="#0000ff"/g) ?? []).length, 0);
  assert.doesNotMatch(svg, /="nan"/);
});

test("scatter's sizes checked as matplotlib's: one size for all, a count or strings refused, a 0-d size with mapped colors", () => {
  // (Matplotlib 3.11.1, black-box: s=[-1] or a 0-d negative array is every point's, nothing drawn, both exports work;
  // two sizes for three points, three for two, or numeric strings: ValueError at the call, the axes left unchanged)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, io
def circles(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); fig.savefig(io.BytesIO(), format="png")
    return b.getvalue().count("<circle")
for name, s, c in (("one negative", [-1], ["r", "b"]), ("one negative array", np.array([-1]), ["r", "b"]),
                   ("one positive", [64], ["r", "b"]), ("0-d negative mapped", np.array(-1), [1, 2]),
                   ("0-d mapped", np.array(9), [1, 2])):
    fig, ax = plt.subplots()
    p = ax.scatter([1, 10], [4, 8], s=s, c=c)
    print(name, p.get_sizes().tolist(), circles(fig))
for name, x, s in (("two for three", [1, 2, 3], [64, -1]), ("three for two", [1, 2], [64, -1, -2]),
                   ("two for three positive", [1, 2, 3], [64, 9]), ("strings", [1, 2], ["64", "-1"])):
    fig, ax = plt.subplots()
    try:
        ax.scatter(x, [4, 5, 6][:len(x)], s=s)
        print(name, "made")
    except ValueError as e:
        print(name, e, ax.get_xlim() == (0.0, 1.0), circles(fig))
`]);
  assert.equal(out, "one negative [-1] 0\none negative array [-1] 0\none positive [64] 2\n0-d negative mapped [-1] 0\n"
    + "0-d mapped [9] 2\n"
    + ["two for three", "three for two", "two for three positive", "strings"].map((n) =>
      `${n} s must be a scalar, or float array-like with the same size as x and y True 0\n`).join(""));
});

test("scatter's sizes from any sequence, and a one-item size not finite leaving its points out, as matplotlib's", () => {
  // (Matplotlib 3.11.1, black-box: a deque or UserList of sizes is taken as numbers, get_sizes [64, 9], both drawn; a
  // single point whose one size is inf or NaN, colors mapped, is masked: x limits (-0.055, 0.055), clim (0, 0), no marker)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, io
from collections import deque, UserList
def svg(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); fig.savefig(io.BytesIO(), format="png"); return b.getvalue()
for s in (deque([64, 9]), UserList([64, 9])):
    fig, ax = plt.subplots(); p = ax.scatter([1, 10], [4, 5], s=s, c=["r", "b"])
    print(type(s).__name__, p.get_sizes().tolist(), svg(fig).count("<circle"))
for s in ([float("inf")], np.array([np.nan])):
    fig, ax = plt.subplots(); p = ax.scatter([10], [4], s=s, c=[7])
    v = svg(fig)
    print([round(float(t), 3) for t in ax.get_xlim()], [float(t) for t in p.get_clim()], v.count("<circle"), "inf" in v)
`]);
  assert.equal(out, "deque [64, 9] 2\nUserList [64, 9] 2\n[-0.055, 0.055] [0.0, 0.0] 0 False\n"
    + "[-0.055, 0.055] [0.0, 0.0] 0 False\n");
});
