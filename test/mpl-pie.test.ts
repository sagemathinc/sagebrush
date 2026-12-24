import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.pie (test/mpl_pie_cases.py) against what Matplotlib 3.11.1 printed for the same program (CPython 3.14.10,
// NumPy 2.5.1): wedge angles, centers and radii, the percentage texts drawn, the errors, the PieContainer.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "partial pie [(0.0, 90.0, (0.0, 0.0), 1.0)]\nunnormalized over 1 'ValueError: Cannot plot an unnormalized pie with sum(x) > 1'\nclockwise [(-90.0, 0.0, (0.0, 0.0), 1.0), (-360.0, -90.0, (0.0, 0.0), 1.0)]\nexploded [(0.0, 180.0, (0.0, 0.25), 1.0), (180.0, 360.0, (0.0, 0.0), 1.0)]\ntiny weights [(0.0, 180.0, (0.0, 0.0), 1.0), (180.0, 360.0, (0.0, 0.0), 1.0)]\nhuge weight [(0.0, 360.0, (0.0, 0.0), 1.0)]\nhuge start angle [(-1e+16, -9999999999999640.0, (0.0, 0.0), 1.0)]\nradius and center [(0.0, 180.0, (1.0, 1.0), 2.0), (180.0, 360.0, (1.0, 1.0), 2.0)]\nnegative \"ValueError: Wedge sizes 'x' must be non negative values\"\nall zero 'ValueError: All wedge sizes are zero'\n2-D 'ValueError: x must be 1D'\npercentages rounded ['57%', '42%']\npartial percentage ['25%']\nliteral autopct ['fixed']\nblank autopct []\nlabels ['a', 'b']\nPieContainer ['PieContainer', 2, 2, [0.3333333333333333, 0.6666666666666666], 2, 2, 2]\n";

test("Axes.pie is Matplotlib's: partial, clockwise and exploded pies, extreme weights and angles, percentages, errors", () => {
  assert.equal(run([TEST + "mpl_pie_cases.py"]), expected);
});

test("a pie's wedges are drawn as Matplotlib's: a huge start angle a whole disc, a clockwise first wedge below its center", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
def paths(fig):
    return [[tuple(float(v) for v in p.split()) for p in d.split("L")] for d in re.findall(r'<path d="M([^"Z]*)Z" fill="#[0-9a-f]{6}"', fig._svg())]
fig, ax = plt.subplots()
ax.pie([1], startangle=-1e16)
pts = paths(fig)[0]  # the disc's outline alone, no line from its center, as matplotlib's Wedge of 360 degrees
print(abs(pts[0][0] - pts[-1][0]) < 0.01 and abs(pts[0][1] - pts[-1][1]) < 0.01, len(pts) > 100)
fig, ax = plt.subplots()
ax.pie([1, 3], counterclock=False)
first = paths(fig)[0]
cy = first[0][1]
print(all(y >= cy - 0.01 for _, y in first[1:]))`]);
  // (the SVG's y grows downward: below the center is y >= the center's)
  assert.equal(out, "True True\nTrue\n");
});

const expectedReview = "f32 pct [['', ''], ['58%', '42%']]\nf32 unnorm [72.0, 360.0]\ncenter limits ([3.75, 6.25], [3.75, 6.25])\ninf !! ValueError Wedge sizes must be finite numbers\nnan unnorm !! ValueError Wedge sizes must be finite numbers\nzeros unnorm !! ValueError All wedge sizes are zero\nempty unnorm !! ValueError All wedge sizes are zero\noverflow 2 [0.0, 0.0]\noverflow 4 [0.0, 0.0, 0.0, 0.0]\napi (True, True, 'x', '100', 'TypeError')\nlive (([0.8181818181818182, 0.18181818181818182], [9.0, 2.0]), 'read-only')\nblank True\nstr startangle !! TypeError 'startangle' must be an instance of numbers.Real, not a str\nlabels msg !! ValueError 'labels' must be of length 'x', not 1\nradius msg !! ValueError 'radius' must be a positive number, not 0\n";

test("pie as Matplotlib 3.11.1's: float32 arithmetic, limits about the center, sizes refused, the container's API (test/mpl_pie_review_cases.py)", () => {
  assert.equal(run([TEST + "mpl_pie_review_cases.py"]), expectedReview);
});

test("pie of a huge clockwise start angle: the wedge's arc collapses to a point (no area), as Matplotlib 3.11.1's Path.arc", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt
fig, ax = plt.subplots()
for kw in (dict(startangle=1e18, counterclock=False), dict()):
    p = ax.pie([1], **kw).wedges[0]._prim
    xs, ys = p.xs, p.ys
    print(round(0.5 * abs(sum(xs[i] * ys[(i + 1) % len(xs)] - xs[(i + 1) % len(xs)] * ys[i] for i in range(len(xs)))), 2))`]);
  assert.equal(out, "0.0\n3.14\n");
});

test("pie, as Matplotlib 3.11.1: integers past 2**53 kept, their fractions as int64 division; a huge angle's arc as Path.arc's Beziers; set_visible and set_label kept", () => {
  // (Matplotlib: values [2**53 + 1, 2**53 + 3], fractions [0.4999999999999999, 0.5000000000000001]; autopct of
  // [12947848928690173, 9570149208162302] '57%', '42%'; the wedge of startangle=2e18 clockwise, its Bezier arc sampled
  // at 9 points a segment, 0.2135 square units, an ordinary one 3.1403; a blank text hidden stays hidden when given
  // text; a renamed wedge's legend entry renamed)
  const out = run(["-c", `import matplotlib.pyplot as plt, io
fig, ax = plt.subplots()
r = ax.pie([2**53 + 1, 2**53 + 3])
print([int(v) for v in r.values.tolist()], [float(v) for v in r.fracs])
r = ax.pie([12947848928690173, 9570149208162302], autopct="%.0f%%")
print([t.get_text() for t in r.texts[-1]])
for kw in (dict(startangle=2e18, counterclock=False), dict()):
    p = ax.pie([1], **kw).wedges[0]._prim
    xs, ys = p.xs, p.ys
    print(round(0.5 * abs(sum(xs[i] * ys[(i + 1) % len(xs)] - xs[(i + 1) % len(xs)] * ys[i] for i in range(len(xs)))), 4))
def svg(fig):
    b = io.StringIO()
    fig.savefig(b, format="svg")
    return b.getvalue()
for which in (1, 2):
    fig, ax = plt.subplots()
    t = ax.pie([1], autopct=lambda _: "")[which][0]
    t.set_visible(False)
    t.set_text("edited text")
    print("edited text" in svg(fig))
fig, ax = plt.subplots()
w = ax.pie([1], labels=["initial"]).wedges[0]
w.set_label("renamed")
ax.legend()
print(w.get_label(), "renamed" in svg(fig))`]);
  assert.equal(out, "[9007199254740993, 9007199254740995] [0.4999999999999999, 0.5000000000000001]\n['57%', '42%']\n0.2135\n3.1403\nFalse\nFalse\nrenamed True\n");
});

test("pie's wedges: matplotlib.patches not loaded with pyplot; the class pyplot._PieWedge, a Wedge, pickled and isinstance-checked", () => {
  // (the class is made when first needed, so importing pyplot doesn't load matplotlib.patches (the size gate's
  // engine/lib/sci.pre); it is still pyplot._PieWedge, as pickle and isinstance read it)
  const out = run(["-c", `import sys, pickle
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
print("loaded", "matplotlib.patches" in sys.modules)
w = plt.pie([2, 3])[0]
import matplotlib.patches as mp
print(type(w[0]).__name__, isinstance(w[0], plt._PieWedge), isinstance(w[0], mp.Wedge))
r = pickle.loads(pickle.dumps(w))
print([type(x).__name__ for x in r], [(x.theta1, x.theta2) for x in r])`]);
  assert.equal(out, "loaded False\n_PieWedge True True\n['_PieWedge', '_PieWedge'] [(0.0, 144.0), (144.0, 360.0)]\n");
});

test("#17038: a pie's axis labels are drawn (its frame and ticks off), hidden by set_axis_off and drawn again by set_axis_on or axis('on'), as matplotlib 3.11.1's", () => {
  // (matplotlib draws the labels as glyph paths; here each label is a <text> element: drawn or not, per state)
  assert.equal(run(["-c", [
    "import io, re",
    "import matplotlib.pyplot as plt",
    "def state(label, steps):",
    "    fig, ax = plt.subplots(); ax.pie([1, 2]); ax.set_xlabel('XLABEL'); ax.set_ylabel('YLAB')",
    "    for st in steps: st(ax)",
    "    buf = io.StringIO(); fig.savefig(buf, format='svg'); t = buf.getvalue()",
    "    print(label, bool(re.search(r'>XLABEL<', t)), bool(re.search(r'>YLAB<', t)), ax.axison)",
    "    plt.close('all')",
    "state('pie', [])",
    "state('off', [lambda a: a.set_axis_off()])",
    "state('off-on', [lambda a: a.set_axis_off(), lambda a: a.set_axis_on()])",
    "state('axis-off-on', [lambda a: a.axis('off'), lambda a: a.axis('on')])",
  ].join("\n")]), "pie True True True\noff False False False\noff-on True True True\naxis-off-on True True True\n");
});

test("#17038 Codex round 1: a pie's labels fit on the canvas (room for them with no ticks), and a label set visible=False or alpha=0 isn't drawn, as matplotlib 3.11.1's", () => {
  // (each label's <text> anchor inside the canvas, its glyphs too: x within [8, W - 8], y within [12, H]; a hidden
  // label not drawn at all, before or after set_axis_off / set_axis_on)
  assert.equal(run(["-c", [
    "import io, re",
    "import matplotlib.pyplot as plt",
    "def show(label, figsize=None, setup=None, steps=()):",
    "    fig, ax = plt.subplots(figsize=figsize) if figsize else plt.subplots()",
    "    ax.pie([1, 2]); setup(ax)",
    "    for st in steps: st(ax)",
    "    buf = io.StringIO(); fig.savefig(buf, format='svg'); t = buf.getvalue()",
    "    W, H = [float(v) for v in re.search(r'width=\"([0-9.]+)[a-z]*\" height=\"([0-9.]+)', t).groups()]",
    "    labs = [(s, 8 <= float(x) <= W - 8 and 12 <= float(y) <= H) for x, y, s in re.findall(r'<text x=\"([-0-9.]+)\" y=\"([-0-9.]+)\"[^>]*>([^<]*)<', t) if s in ('x', 'XLABEL', 'YLAB', 'YNAME')]",
    "    print(label, labs); plt.close('all')",
    "show('x', setup=lambda a: a.set_xlabel('x'))",
    "show('x-on', setup=lambda a: a.set_xlabel('x'), steps=[lambda a: a.set_axis_off(), lambda a: a.set_axis_on()])",
    "show('4x6', figsize=(4, 6), setup=lambda a: (a.set_xlabel('XLABEL'), a.set_ylabel('YLAB')))",
    "show('hidden', setup=lambda a: a.set_ylabel('YNAME', visible=False), steps=[lambda a: a.set_axis_off(), lambda a: a.set_axis_on()])",
    "show('alpha0', setup=lambda a: a.set_ylabel('YNAME', alpha=0))",
    "fig, ax = plt.subplots(); ax.plot([1, 2]); ax.set_xlabel('XLABEL', visible=False)",
    "buf = io.StringIO(); fig.savefig(buf, format='svg'); print('plot-hidden', '>XLABEL<' in buf.getvalue(), ax.get_xlabel())",
  ].join("\n")]), "x [('x', True)]\nx-on [('x', True)]\n4x6 [('XLABEL', True), ('YLAB', True)]\nhidden []\nalpha0 []\nplot-hidden False XLABEL\n");
});
