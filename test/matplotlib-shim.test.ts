import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { inflateSync } from "node:zlib";

// lib/matplotlib against matplotlib itself: the expected values below are what
// CPython's matplotlib 3.11.1 prints for the same programs.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

/** the RGBA rows of a data: URL PNG as lib/matplotlib writes it (filter 0 rows; RGBA or a palette) */
function png(url: string): number[][][] {
  const b = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  let i = 8, w = 0, h = 0, kind = 0, plte: Buffer | null = null, trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i), t = b.toString("latin1", i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n);
    if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); kind = d[9]; }
    if (t === "PLTE") plte = d;
    if (t === "tRNS") trns = d;
    if (t === "IDAT") idat.push(d);
    i += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(idat)), bpp = kind === 3 ? 1 : 4, rows: number[][][] = [];
  for (let y = 0; y < h; y++) {
    const row: number[][] = [];
    for (let x = 0; x < w; x++) {
      const o = y * (w * bpp + 1) + 1 + x * bpp;
      row.push(kind === 3 ? [plte![3 * raw[o]], plte![3 * raw[o] + 1], plte![3 * raw[o] + 2], trns ? trns[raw[o]] : 255] : [...raw.subarray(o, o + 4)]);
    }
    rows.push(row);
  }
  return rows;
}

test("imshow: limits, extent and clim as matplotlib's; row 0 at the top with origin='upper'", () => {
  const out = run(`
import matplotlib.pyplot as plt
import numpy as np
A = np.array([[0.0, 1.0, 2.0], [3.0, 4.0, np.nan]])
for kw in [{}, {"origin": "lower"}, {"extent": [0, 10, 0, 5]}, {"extent": [0, 10, 5, 0], "origin": "lower"}, {"aspect": "auto"}]:
    fig, ax = plt.subplots()
    im = ax.imshow(A, **kw)
    print(kw, tuple(float(v) for v in ax.get_xlim()), tuple(float(v) for v in ax.get_ylim()), [float(v) for v in im.get_extent()], tuple(float(v) for v in im.get_clim()))
fig, ax = plt.subplots()
im = ax.imshow(np.zeros((2, 3, 3), dtype=np.uint8))
print("rgb", tuple(float(v) for v in ax.get_xlim()), tuple(float(v) for v in ax.get_ylim()))
for origin in ["upper", "lower"]:
    fig, ax = plt.subplots()
    ax.imshow(np.array([[0, 0], [0, 9]]), cmap="gray", origin=origin)
    print(fig._repr_svg_())
`);
  const lines = out.split("\n");
  assert.deepEqual(lines.slice(0, 6), [
    "{} (-0.5, 2.5) (1.5, -0.5) [-0.5, 2.5, 1.5, -0.5] (0.0, 4.0)",
    "{'origin': 'lower'} (-0.5, 2.5) (-0.5, 1.5) [-0.5, 2.5, -0.5, 1.5] (0.0, 4.0)",
    "{'extent': [0, 10, 0, 5]} (0.0, 10.0) (0.0, 5.0) [0.0, 10.0, 0.0, 5.0] (0.0, 4.0)",
    "{'extent': [0, 10, 5, 0], 'origin': 'lower'} (0.0, 10.0) (5.0, 0.0) [0.0, 10.0, 5.0, 0.0] (0.0, 4.0)",
    "{'aspect': 'auto'} (-0.5, 2.5) (1.5, -0.5) [-0.5, 2.5, 1.5, -0.5] (0.0, 4.0)",
    "rgb (-0.5, 2.5) (1.5, -0.5)",
  ]);
  // the picture: the white cell (9) is row 1; with origin 'upper' it is drawn at the bottom
  // (the PNG as stored, not flipped), with 'lower' at the top (the PNG flipped vertically)
  const svgs = lines.slice(6).join("\n").split("</svg>").slice(0, 2);
  for (const [k, svg] of svgs.entries()) {
    const m = /<image href="(data:image\/png;base64,[^"]+)"[^>]*?(transform="matrix\(([^)]*)\)")?\/>/.exec(svg)!;
    assert.ok(m, "an image");
    const rows = png(m[1]);
    assert.deepEqual(rows[0][0], [0, 0, 0, 255]);
    assert.deepEqual(rows[1][1], [255, 255, 255, 255]);
    const flipped = m[3] !== undefined && m[3].split(" ")[3] === "-1";
    assert.equal(flipped, k === 1);
  }
});

test("contourf: matplotlib's levels and limits; bands end where Z crosses a level, not at the grid's points", () => {
  const out = run(`
import matplotlib.pyplot as plt
import numpy as np
x = np.linspace(-3, 3, 7); y = np.linspace(-2, 2, 5)
X, Y = np.meshgrid(x, y)
for Z in [X**2 + Y**2, np.sin(X) * Y * 10]:
    fig, ax = plt.subplots()
    cs = ax.contourf(X, Y, Z)
    print([float(v) for v in cs.levels], tuple(float(v) for v in ax.get_xlim()), tuple(float(v) for v in ax.get_ylim()))
fig, ax = plt.subplots()
cs = ax.contourf(X**2 + Y**2, 5)
print([float(v) for v in cs.levels], tuple(float(v) for v in ax.get_xlim()), tuple(float(v) for v in ax.get_ylim()))
x = np.array([0.0, 1.0, 2.0]); y = np.array([0.0, 1.0])
X, Y = np.meshgrid(x, y)
fig, ax = plt.subplots()
ax.contourf(X, Y, X * 2.0, levels=[0, 1, 3, 4], cmap="gray")
print(fig._repr_svg_())
`);
  const lines = out.split("\n");
  assert.deepEqual(lines.slice(0, 3), [
    "[0.0, 2.0, 4.0, 6.0, 8.0, 10.0, 12.0, 14.0] (-3.0, 3.0) (-2.0, 2.0)",
    "[-20.0, -15.0, -10.0, -5.0, 0.0, 5.0, 10.0, 15.0, 20.0] (-3.0, 3.0) (-2.0, 2.0)",
    "[0.0, 2.5, 5.0, 7.5, 10.0, 12.5, 15.0] (0.0, 6.0) (0.0, 4.0)",
  ]);
  // Z = 2x on a 3-point grid crosses the levels 1 and 3 at x = 0.5 and 1.5: a quarter
  // and three quarters of the way across (matplotlib draws the bands there too)
  const url = /<image href="(data:image\/png;base64,[^"]+)"/.exec(lines.slice(3).join("\n"))![1];
  const row = png(url)[0];
  const edges: number[] = [];
  for (let i = 1; i < row.length; i++) if (row[i].join() !== row[i - 1].join()) edges.push(i / row.length);
  assert.equal(edges.length, 2);
  assert.ok(Math.abs(edges[0] - 0.25) < 0.01 && Math.abs(edges[1] - 0.75) < 0.01, String(edges));
});

// (expected as matplotlib 3.11.1's, run on the same program)
test("plt.axes: a new Axes every call, a rect, an Axes made current, properties by keyword; errors as matplotlib's", () => {
  const out = run(`
import matplotlib.pyplot as plt
def t(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, e)
fig = plt.figure()
a = plt.axes()
b = plt.axes()
print(len(fig.axes), a is b, plt.gca() is b, a.figure is fig)
plt.close("all")
plt.plot([1, 2])
c = plt.axes()
print(len(plt.gcf().axes), plt.gca() is c)
plt.close("all")
ax = plt.axes(xlim=(0, 10), ylim=(-2, 2), title="T")
print(ax.get_xlim(), ax.get_ylim(), "T" in ax.figure._repr_svg_())
plt.close("all")
ax = plt.axes([0.1, 0.2, 0.3, 0.4], ylim=(0, 3))
print(ax.get_ylim(), len(plt.gcf().axes))
d = plt.subplot()
plt.axes(ax)
print(plt.gca() is ax)
t("bad kw", lambda: plt.axes(foo=1))
t("rect 3", lambda: plt.axes((0.1, 0.1, 0.8)))
t("polar", lambda: plt.axes(projection="polar"))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "2 False True True",
    "2 True",
    "(np.float64(0.0), np.float64(10.0)) (np.float64(-2.0), np.float64(2.0)) True",
    "(np.float64(0.0), np.float64(3.0)) 1",
    "True",
    "bad kw AttributeError Axes.set() got an unexpected keyword argument 'foo'",
    "rect 3 TypeError plt.axes(rect): rect is [left, bottom, width, height], not (0.1, 0.1, 0.8)",
    "polar NotImplementedError plt.axes(projection='polar'): Sagebrush draws rectilinear and 3-D Axes only",
  ]);
});

test("plt.axes(ax) selects ax without reordering fig.axes (the panels' draw order): overlapping Axes draw the same; pyplot then draws on ax; a new Axes is current", () => {
  const out = run(`
import matplotlib.pyplot as plt
import re
def two(select):
    fig = plt.figure()
    a = plt.axes([0.1, 0.1, 0.6, 0.6])
    b = plt.axes([0.3, 0.3, 0.6, 0.6])
    a.set_title("A"); b.set_title("B")
    if select:
        plt.axes(a)
    return fig, a, b
fig0, _, _ = two(False)
fig, a, b = two(True)
svg = lambda f: re.sub(r"sbclip[0-9]+", "sbclip", f._repr_svg_())
print("order kept", fig.axes == [a, b], "current", plt.gca() is a, "same picture", svg(fig) == svg(fig0))
plt.plot([1, 2, 3])
print("plot on selected", a.get_ylim() != (0.0, 1.0), b.get_ylim() == (0.0, 1.0))
plt.axes(b); plt.axes(a)
print("reselect", fig.axes == [a, b], plt.gca() is a)
c = plt.axes([0.5, 0.5, 0.2, 0.2])
print("new is current", plt.gca() is c, fig.axes == [a, b, c])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "order kept True current True same picture True",
    "plot on selected True True",
    "reselect True True",
    "new is current True True",
  ]);
});

test("errorbar: scalar, 1-D and (2, N) errors as matplotlib's (limits, errors); fmt '' a line", () => {
  const out = run(`
import matplotlib.pyplot as plt
import numpy as np
import re
x = np.array([1.0, 2.0, 3.0]); y = np.array([2.0, 4.0, 3.0])
for kw in [{"yerr": 0.5}, {"yerr": [0.1, 0.2, 0.3]}, {"yerr": [[0.1, 0.2, 0.3], [1.0, 2.0, 3.0]]}, {"xerr": [[0.5, 0.5, 0.5], [0.1, 0.1, 2.0]], "yerr": 0.2},
           {"yerr": np.array([[1.0, 1.0, 1.0], [0.0, 0.0, 0.0]])}]:
    fig, ax = plt.subplots()
    ax.errorbar(x, y, fmt="o", **kw)
    print(tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim()))
fig, ax = plt.subplots()
for kw in [{"yerr": [[1, 2], [3, 4]]}, {"yerr": [-1, 0, 1]}, {"xerr": [[0.1, 0.2, 0.3]] * 3}]:
    try:
        ax.errorbar([1, 2, 3], [1, 2, 3], **kw)
    except ValueError as e:
        print(e)
fig, ax = plt.subplots()
ax.errorbar([1, 2, 3], [2, 4, 3], yerr=[[0.1, 0.2, 0.3], [1, 2, 3]], capsize=3)
print(re.search(r'aria-label="([^"]*)"', fig._repr_svg_()).group(1))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(0.9, 3.1) (1.35, 4.65)",
    "(0.9, 3.1) (1.785, 4.315)",
    "(0.9, 3.1) (1.695, 6.205)",
    "(0.275, 5.225) (1.68, 4.32)",
    "(0.9, 3.1) (0.85, 4.15)",
    "'yerr' (shape: (2, 2)) must be a scalar or a 1D or (2, n) array-like whose shape matches 'y' (shape: (3,))",
    "'yerr' must not contain negative values",
    "'xerr' (shape: (3, 3)) must be a scalar or a 1D or (2, n) array-like whose shape matches 'x' (shape: (3,))",
    // (the bars, their lower and their upper caps, as matplotlib's two caplines, and the data as a line)
    "Plot: line through 6 points, 3 points, 3 points, line through 3 points; x from 0.9 to 3.1, y from 1.695 to 6.205",
  ]);
});

test("colorbar of any mappable: images, scatters colored by values, ScalarMappable, contour sets; pyplot's current image", () => {
  const out = run(`
import matplotlib.pyplot as plt
import matplotlib.cm as cm
from matplotlib.colors import Normalize
import numpy as np
fig, ax = plt.subplots()
ax.imshow(np.array([[0.0, 1.0], [3.0, 4.0]]))
try:
    plt.colorbar()
except RuntimeError as e:
    print("ax.imshow is not current:", e)
fig = plt.figure()
plt.imshow(np.array([[0.0, 1.0], [3.0, 4.0]]))
cb = plt.colorbar()
print("imshow", tuple(float(v) for v in cb.ax.get_ylim()))
fig = plt.figure()
plt.scatter([1, 2], [1, 2], c=[2.0, 3.0])
plt.plot([1, 2])
cb = plt.colorbar()
print("plt.scatter", tuple(float(v) for v in cb.ax.get_ylim()))
fig, ax = plt.subplots()
sc = ax.scatter([1, 2, 3], [1, 2, 3], c=[5.0, 7.0, 9.0], cmap="plasma")
cb = fig.colorbar(sc, ax=ax)
print("scatter", tuple(float(v) for v in cb.ax.get_ylim()))
fig, ax = plt.subplots()
sc = ax.scatter([1, 2, 3], [1, 2, 3], c=[5.0, 7.0, 9.0], vmin=0, vmax=20)
cb = fig.colorbar(sc)
print("scatter vmin", tuple(float(v) for v in cb.ax.get_ylim()))
fig, ax = plt.subplots()
sm = cm.ScalarMappable(norm=Normalize(0, 10), cmap="viridis")
cb = fig.colorbar(sm, ax=ax)
print("sm", tuple(float(v) for v in cb.ax.get_ylim()), sm.get_clim())
fig, ax = plt.subplots()
cs = ax.contourf(np.array([[0.0, 1.0], [2.0, 3.0]]), levels=[0, 1, 2, 3])
cb = plt.colorbar(cs)
print("contourf", tuple(float(v) for v in cb.ax.get_ylim()))
fig, ax = plt.subplots()
ax.plot([1, 2])
try:
    plt.colorbar()
except RuntimeError as e:
    print(e)
`);
  const none = "No mappable was found to use for colorbar creation. First define a mappable such as an image (with imshow) or a contour set (with contourf).";
  assert.deepEqual(out.trim().split("\n"), [
    "ax.imshow is not current: " + none,
    "imshow (0.0, 4.0)",
    "plt.scatter (2.0, 3.0)",
    "scatter (5.0, 9.0)",
    "scatter vmin (0.0, 20.0)",
    "sm (0.0, 10.0) (0.0, 10.0)",
    "contourf (0.0, 3.0)",
    none,
  ]);
});

test("imshow takes a norm's vmin and vmax each, the data's range for the one it leaves None", () => {
  const out = run(`
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
import numpy as np
for kw in [{"vmax": 10}, {"vmin": -3}, {"vmin": -3, "vmax": 10}, {}]:
    fig, ax = plt.subplots()
    im = ax.imshow(np.array([[0.0, 1.0]]), norm=Normalize(**kw))
    print(kw, tuple(float(v) for v in im.get_clim()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "{'vmax': 10} (0.0, 10.0)",
    "{'vmin': -3} (-3.0, 1.0)",
    "{'vmin': -3, 'vmax': 10} (-3.0, 10.0)",
    "{} (0.0, 1.0)",
  ]);
});

test("clearing the axes of pyplot's current image clears it; another axes' cla does not", () => {
  const out = run(`
import matplotlib.pyplot as plt
import numpy as np
A = np.array([[0.0, 1.0]])
none = lambda: plt.gci() is None
plt.figure()
plt.imshow(A)
plt.cla()
print("plt.cla", none())
try:
    plt.colorbar()
except RuntimeError as e:
    print("colorbar:", e)
fig = plt.figure()
ax = fig.gca()
plt.imshow(A)
ax.clear()
print("ax.clear", none())
fig, (a, b) = plt.subplots(1, 2)
im = plt.imshow(A)
a.cla()
print("another axes' cla", plt.gci() is im)
b.cla()
print("its own axes' cla", none())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "plt.cla True",
    "colorbar: No mappable was found to use for colorbar creation. First define a mappable such as an image (with imshow) or a contour set (with contourf).",
    "ax.clear True",
    "another axes' cla True",
    "its own axes' cla True",
  ]);
});

test("a colorbar of a ScalarMappable with no limits is 0 to 1, as matplotlib's; set_array still scales it", () => {
  const out = run(`
import matplotlib.pyplot as plt
import matplotlib.cm as cm
from matplotlib.colors import Normalize
for name, sm in [("default", cm.ScalarMappable()), ("vmin only", cm.ScalarMappable(norm=Normalize(vmin=2))), ("set_array", cm.ScalarMappable())]:
    if name == "set_array":
        sm.set_array([2.0, 5.0])
    fig, ax = plt.subplots()
    cb = fig.colorbar(sm, ax=ax)
    print(name, tuple(float(v) for v in cb.ax.get_ylim()), tuple(float(v) for v in sm.get_clim()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "default (0.0, 1.0) (0.0, 1.0)",
    "vmin only (0.0, 1.0) (0.0, 1.0)",
    "set_array (2.0, 5.0) (2.0, 5.0)",
  ]);
});

test("errorbar returns matplotlib's ErrorbarContainer: (data line or None, caplines, barlinecols), fmt='none' too", () => {
  const out = run(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
c = ax.errorbar([1], [2], fmt="none")
print(type(c).__name__, len(c), c[0], len(c[1]), len(c[2]))
c = plt.errorbar([1, 2], [2, 3], yerr=[0.5, 0.5], fmt="none")
print(type(c).__name__, len(c), c[0], len(c[1]), len(c[2]))
c = ax.errorbar([1, 2], [2, 3], yerr=0.5, capsize=2)
print(type(c).__name__, len(c), c[0] is not None, len(c[1]), len(c[2]))
c = ax.errorbar([1, 2], [2, 3], xerr=0.1, yerr=0.5, capsize=2)
print(type(c).__name__, len(c), c[0] is not None, len(c[1]), len(c[2]), c.has_xerr, c.has_yerr)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "ErrorbarContainer 3 None 0 0",
    "ErrorbarContainer 3 None 0 1",
    "ErrorbarContainer 3 True 2 1",
    "ErrorbarContainer 3 True 4 2 True True",
  ]);
});

test("imshow sets a norm's missing limit from the data on the norm itself, so a second image keeps it", () => {
  const out = run(`
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
import numpy as np
for kw in [{"vmax": 10}, {"vmin": -3}]:
    n = Normalize(**kw)
    a = plt.imshow(np.array([[2.0, 3.0]]), norm=n)
    print(n.vmin, n.vmax, tuple(float(v) for v in a.get_clim()))
    b = plt.imshow(np.array([[0.0, 1.0]]), norm=n)
    print(n.vmin, n.vmax, tuple(float(v) for v in b.get_clim()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "2.0 10.0 (2.0, 10.0)",
    "2.0 10.0 (2.0, 10.0)",
    "-3.0 3.0 (-3.0, 3.0)",
    "-3.0 3.0 (-3.0, 3.0)",
  ]);
});

test("matplotlib.axes, matplotlib.figure and matplotlib.lines import Axes, Figure and Line2D, the classes pyplot's objects are (#4045)", () => {
  const out = run(`
import matplotlib.pyplot as plt
from matplotlib.axes import Axes
from matplotlib.figure import Figure
from matplotlib.lines import Line2D
import matplotlib.axes
fig, ax = plt.subplots()
line, = ax.plot([1, 2])
print(isinstance(ax, Axes), isinstance(fig, Figure), isinstance(line, Line2D), matplotlib.axes.Axes is Axes)
`);
  assert.equal(out.trim(), "True True True True");
});

test("Axes(fig, rect) made directly is placed at [left, bottom, width, height] (or a Bbox), as add_axes; errorbar's data line and caps are Line2D, and its legend handle the bars' LineCollection, as Matplotlib 3.11.1's (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg)
  const out = run(`
import matplotlib.pyplot as plt
from matplotlib.axes import Axes
from matplotlib.figure import Figure
from matplotlib.lines import Line2D
from matplotlib.transforms import Bbox
def pos(ax):
    b = ax.get_position(); return [round(float(v), 6) for v in (b.x0, b.y0, b.x1, b.y1)]
print("A1", pos(Axes(Figure(), [0.1, 0.2, 0.6, 0.3])))
print("A2", pos(Axes(Figure(), (0.25, 0.1, 0.5, 0.8))))
print("A3", pos(Axes(Figure(), Bbox.from_bounds(0.1, 0.2, 0.6, 0.3))))
fig = plt.figure(); print("A4", pos(fig.add_axes([0.1, 0.2, 0.6, 0.3])), pos(fig.add_subplot(2, 2, 3)))
plt.close("all")
line, caps, bars = plt.gca().errorbar([1, 2], [3, 4], yerr=0.2, capsize=4)
print("E1", isinstance(line, Line2D), [isinstance(c, Line2D) for c in caps], [isinstance(b, Line2D) for b in bars])
plt.close("all")
line, caps, bars = plt.gca().errorbar([1, 2], [3, 4], yerr=0.2, fmt="o", barsabove=True)
print("E2", isinstance(line, Line2D), len(caps))
plt.close("all")
ax = plt.gca(); ax.plot([1, 2], 'o', label='points'); ax.errorbar([1, 2], [3, 4], yerr=0.2, label='errors')
print("L1", [isinstance(h, Line2D) for h in ax.legend().legend_handles])
plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1, 2], [3, 4], yerr=0.2, label='errors'); l, = ax.plot([1, 2], label='l')
print("L2", [isinstance(h, Line2D) for h in ax.legend().legend_handles])
print("L3", [isinstance(h, Line2D) for h in ax.legend(handles=[eb[0], l]).legend_handles])
print("L4", [isinstance(h, Line2D) for h in ax.legend(handles=[eb, l]).legend_handles])
plt.close("all")
ax = plt.gca(); ax.errorbar([1, 2], [3, 4], label='noerr'); ax.errorbar([1, 2], [3, 4], yerr=0.1, fmt='none', label='nofmt')
print("L5", [isinstance(h, Line2D) for h in ax.legend().legend_handles])
plt.close("all")
ax = plt.gca(); ax.errorbar([1, 2], [3, 4], yerr=0.2, label='e')
print("L6", [isinstance(h, Line2D) for h in plt.gcf().legend().legend_handles])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "A1 [0.1, 0.2, 0.7, 0.5]",
    "A2 [0.25, 0.1, 0.75, 0.9]",
    "A3 [0.1, 0.2, 0.7, 0.5]",
    "A4 [0.1, 0.2, 0.7, 0.5] [0.125, 0.11, 0.477273, 0.46]",
    "E1 True [True, True] [False]",
    "E2 True 0",
    "L1 [True, False]",
    "L2 [True, False]",
    "L3 [True, True]",
    "L4 [False, True]",
    "L5 [True, False]",
    "L6 [False]",
  ]);
});

test("errorbar's data line: its styles as given (fmt, lw, alpha, marker, ls; the cycle's color an RGB tuple), label '_nolegend_', a legend entry of its own apart from the container's, whose handle is a LineCollection, as Matplotlib 3.11.1's (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg)
  const out = run(`
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
def st(l): return (l.get_color(), l.get_linestyle(), l.get_linewidth(), l.get_alpha(), l.get_marker(), l.get_markersize(), l.get_label())
l = plt.errorbar([1,2], [3,4], yerr=.2, fmt='r--', lw=3, alpha=.5)[0]; print("S1", st(l)); plt.close("all")
l = plt.errorbar([1,2], [3,4], yerr=.2, fmt='o')[0]; print("S2", st(l)); plt.close("all")
l = plt.errorbar([1,2], [3,4], yerr=.2)[0]; print("S3", st(l)); plt.close("all")
l = plt.errorbar([1,2], [3,4], yerr=.2, color='green', marker='s', ms=8, ls=':')[0]; print("S4", st(l)); plt.close("all")
l = plt.errorbar([1,2], [3,4], yerr=.2, fmt='g^-', linewidth=2, label='x')[0]; print("S5", st(l)); plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1,2], [3,4], yerr=.2, label='errors'); eb[0].set_label('data')
print("T1", [t.get_text() for t in ax.legend().get_texts()]); plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1,2], [3,4], yerr=.2)
print("T2", [isinstance(h, Line2D) for h in ax.legend([eb[0], eb], ['data', 'errors']).legend_handles]); plt.close("all")
ax = plt.gca(); ax.errorbar([1,2], [3,4], yerr=.2, label='errors')
print("T3", type(ax.legend().legend_handles[0]).__name__); plt.close("all")
ax = plt.gca(); ax.errorbar([1,2],[3,4],fmt='o',label='points')
print("T4", isinstance(ax.legend().legend_handles[0],Line2D)); plt.close("all")
ax = plt.gca(); l = ax.errorbar([1,2],[3,4],yerr=.2,fmt='o')[0]
check = lambda: isinstance(ax.legend(handles=[l],labels=['data']).legend_handles[0],Line2D)
print("T5", check()); l.get_marker(); print("T5b", check()); plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1,2],[3,4],yerr=.2,label='errors')
print("T6", [t.get_text() for t in ax.legend(handles=[eb]).get_texts()], [t.get_text() for t in ax.legend(handles=[eb[0]]).get_texts()]); plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1,2],[3,4],yerr=.2,label='errors'); ax.plot([1,2],label='p')
L = ax.legend(); print("T7", [t.get_text() for t in L.get_texts()], [type(h).__name__ for h in L.legend_handles]); plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1,2],[3,4],yerr=.2,fmt='none',label='nofmt')
L = ax.legend(); print("T8", [t.get_text() for t in L.get_texts()], [type(h).__name__ for h in L.legend_handles]); plt.close("all")
ax = plt.gca(); eb = ax.errorbar([1,2],[3,4],yerr=.2,label='_hidden')
print("T9", [t.get_text() for t in ax.legend().get_texts()]); plt.close("all")
fig = plt.figure(); ax = fig.gca(); eb = ax.errorbar([1,2],[3,4],yerr=.2,label='e'); eb[0].set_label('d')
L = fig.legend(); print("T10", [t.get_text() for t in L.get_texts()], [type(h).__name__ for h in L.legend_handles]); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "S1 ('r', '--', 3.0, 0.5, 'None', 6.0, '_nolegend_')",
    "S2 ((0.12156862745098039, 0.4666666666666667, 0.7058823529411765), 'None', 1.5, None, 'o', 6.0, '_nolegend_')",
    "S3 ((0.12156862745098039, 0.4666666666666667, 0.7058823529411765), '-', 1.5, None, 'None', 6.0, '_nolegend_')",
    "S4 ('green', ':', 1.5, None, 's', 8.0, '_nolegend_')",
    "S5 ('g', '-', 2.0, None, '^', 6.0, '_nolegend_')",
    "T1 ['data', 'errors']",
    "T2 [True, False]",
    "T3 LineCollection",
    "T4 True",
    "T5 True",
    "T5b True",
    "T6 ['errors'] ['_nolegend_']",
    "T7 ['p', 'errors'] ['Line2D', 'LineCollection']",
    "T8 ['nofmt'] ['LineCollection']",
    "T9 []",
    "T10 ['d', 'e'] ['Line2D', 'LineCollection']",
  ]);
});

test("a legend handle is its own copy of the line's style (set_color on either leaves the other), and errorbar with no line and no marker draws only the bars, as Matplotlib 3.11.1's (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg)
  const out = run(`
import io
import matplotlib.pyplot as plt
ax = plt.gca(); l = ax.errorbar([1,2],[3,4],yerr=.2,color='red')[0]; h = ax.legend([l],['data']).legend_handles[0]; h.set_color('blue')
print("C1", l.get_color(), h.get_color()); l.set_color('green'); print("C2", l.get_color(), h.get_color()); plt.close("all")
ax = plt.gca(); l, = ax.plot([1,2],[3,4],color='red',label='p'); h = ax.legend().legend_handles[0]; h.set_color('blue')
print("C3", l.get_color(), h.get_color()); l.set_color('green'); print("C4", l.get_color(), h.get_color()); plt.close("all")
ax = plt.gca(); l = ax.errorbar([1,2],[3,4],yerr=.2,fmt='o',label='e')[0]; h = ax.legend([l],['d']).legend_handles[0]; h.set_color('blue')
print("C5", l.get_color() == 'blue', h.get_color()); plt.close("all")
for kw in ({"ls": "none"}, {"linestyle": "None"}, {"fmt": "none"}, {"ls": "none", "marker": "s"}, {"fmt": "o"}, {}):
    plt.errorbar([1,2],[3,4],yerr=.2,color='#ed1234',ecolor='black', **kw); b=io.StringIO(); plt.savefig(b,format='svg')
    print("D", sorted(kw.items()), '#ed1234' in b.getvalue(), plt.gca().get_ylim()); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "C1 red blue",
    "C2 green blue",
    "C3 red blue",
    "C4 green blue",
    "C5 False blue",
    "D [('ls', 'none')] False (np.float64(2.73), np.float64(4.2700000000000005))",
    "D [('linestyle', 'None')] False (np.float64(2.73), np.float64(4.2700000000000005))",
    "D [('fmt', 'none')] False (np.float64(2.73), np.float64(4.2700000000000005))",
    "D [('ls', 'none'), ('marker', 's')] True (np.float64(2.73), np.float64(4.2700000000000005))",
    "D [('fmt', 'o')] True (np.float64(2.73), np.float64(4.2700000000000005))",
    "D [] True (np.float64(2.73), np.float64(4.2700000000000005))",
  ]);
});

test("an errorbar with no line and no marker keeps a legend swatch: its bars in their color (y, x or both; ecolor), from the Axes' entries, handles= and a figure legend, as Matplotlib 3.11.1's (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg)
  const out = run(`
import io
import matplotlib.pyplot as plt
def svg():
    b = io.StringIO(); plt.savefig(b, format='svg'); return b.getvalue()
colors = ['#ed1234', '#4398cb']
for case, kw in (("y", dict(yerr=.2)), ("x", dict(xerr=.2)), ("xy", dict(xerr=.2, yerr=.2)), ("ecolor", dict(yerr=.2, ecolor='#22aa55'))):
    for name, color, ys in zip(['A', 'B'], colors, [[3, 4], [4, 3]]):
        plt.errorbar([1, 2], ys, ls='none', color=color, label=name, **kw)
    before = svg(); plt.legend(); after = svg()
    print("L", case, [after.count(c) > before.count(c) for c in colors + ['#22aa55']]); plt.close("all")
eb = plt.errorbar([1, 2], [3, 4], yerr=.2, ls='none', color='#ed1234')
before = svg(); plt.legend(handles=[eb], labels=['e']); after = svg()
print("H", after.count('#ed1234') > before.count('#ed1234')); plt.close("all")
fig = plt.figure(); fig.gca().errorbar([1, 2], [3, 4], yerr=.2, ls='none', color='#ed1234', label='f')
before = svg(); fig.legend(); after = svg()
print("F", after.count('#ed1234') > before.count('#ed1234')); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "L y [True, True, False]",
    "L x [True, True, False]",
    "L xy [True, True, False]",
    "L ecolor [False, False, True]",
    "H True",
    "F True",
  ]);
});

test("errorbar takes a style keyword given as None as not given (fmt's marker and line kept), names line styles as Matplotlib does, and its legend handle reads and sets color, width and alpha as a LineCollection; plt.axes and add_axes placement, as Matplotlib 3.11.1's (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg; Matplotlib's 'redundantly defined' warning goes to stderr)
  const out = run(`
import io
import matplotlib.pyplot as plt
def svg():
    b = io.StringIO(); plt.savefig(b, format='svg'); return b.getvalue()
def st(l): return (l.get_linestyle(), l.get_marker(), round(float(l.get_linewidth()), 6))
for kw in (dict(fmt='o', marker=None), dict(fmt='s', marker=None), dict(fmt='o', ls=None), dict(fmt='o', linestyle=None, markersize=None), dict(ls='dashed'), dict(ls='dotted'), dict(ls='dashdot'), dict(ls='solid'),
           dict(lw=2.5), dict(linewidth=0.75, fmt='g:')):
    before = svg()
    l = plt.errorbar([1, 2], [3, 4], yerr=.2, color='#ed1234', ecolor='black', **kw)[0]
    print("N", sorted(kw.items()), st(l), svg().count('#ed1234') > before.count('#ed1234')); plt.close("all")
ax = plt.gca(); ax.errorbar([1, 2], [3, 4], yerr=.2, color='#ed1234', ecolor='#22aa55', elinewidth=2, label='e')
h = ax.legend().legend_handles[0]
print("H0", type(h).__name__, [round(float(v), 4) for v in h.get_color()[0]], [round(float(v), 6) for v in h.get_linewidth()], h.get_alpha())
h.set_color('red'); h.set_linewidth(3); h.set_alpha(.5)
print("H1", [round(float(v), 4) for v in h.get_color()[0]], [round(float(v), 6) for v in h.get_linewidth()], h.get_alpha()); plt.close("all")
ax = plt.gca(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e')
h = ax.legend().legend_handles[0]
print("H2", [round(float(v), 4) for v in h.get_color()[0]], [round(float(v), 6) for v in h.get_linewidth()], h.get_alpha()); plt.close("all")
ax = plt.gca(); ax.errorbar([1, 2], [3, 4], yerr=.2, ls='none', alpha=.4, label='e')
h = ax.legend().legend_handles[0]
print("H3", [round(float(v), 4) for v in h.get_color()[0]], [round(float(v), 6) for v in h.get_linewidth()], h.get_alpha()); plt.close("all")
def pos(a):
    b = a.get_position(); return [round(float(v), 6) for v in (b.x0, b.y0, b.x1, b.y1)]
print("P1", pos(plt.axes([0.1, 0.2, 0.6, 0.3]))); plt.close("all")
print("P2", pos(plt.axes())); plt.close("all")
fig = plt.figure(); a = fig.add_axes([0.2, 0.1, 0.5, 0.7]); b = fig.add_subplot(2, 1, 1)
print("P3", pos(a), pos(b), pos(a.twinx())); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "N [('fmt', 'o'), ('marker', None)] ('None', 'o', 1.5) True",
    "N [('fmt', 's'), ('marker', None)] ('None', 's', 1.5) True",
    "N [('fmt', 'o'), ('ls', None)] ('None', 'o', 1.5) True",
    "N [('fmt', 'o'), ('linestyle', None), ('markersize', None)] ('None', 'o', 1.5) True",
    "N [('ls', 'dashed')] ('--', 'None', 1.5) True",
    "N [('ls', 'dotted')] (':', 'None', 1.5) True",
    "N [('ls', 'dashdot')] ('-.', 'None', 1.5) True",
    "N [('ls', 'solid')] ('-', 'None', 1.5) True",
    "N [('lw', 2.5)] ('-', 'None', 2.5) True",
    "N [('fmt', 'g:'), ('linewidth', 0.75)] (':', 'None', 0.75) True",
    "H0 LineCollection [0.1333, 0.6667, 0.3333, 1.0] [2.0] None",
    "H1 [1.0, 0.0, 0.0, 0.5] [3.0] 0.5",
    "H2 [0.1216, 0.4667, 0.7059, 1.0] [1.5] None",
    "H3 [0.1216, 0.4667, 0.7059, 0.4] [1.5] 0.4",
    "P1 [0.1, 0.2, 0.7, 0.5]",
    "P2 [0.125, 0.11, 0.9, 0.88]",
    "P3 [0.2, 0.1, 0.7, 0.8] [0.125, 0.53, 0.9, 0.88] [0.2, 0.1, 0.7, 0.8]",
  ]);
});

test("an errorbar legend swatch with no line drawn: a vertical bar for y errors, a horizontal one for x errors, both for both, as Matplotlib's HandlerErrorbar draws them (#4045)", () => {
  // (the directions of Matplotlib 3.11.1's swatch: its HandlerErrorbar draws the y bars vertical and the x bars horizontal)
  const out = run(`
import io
import matplotlib.pyplot as plt
for kw in (dict(yerr=.2), dict(xerr=.2), dict(xerr=.2, yerr=.2)):
    plt.errorbar([1, 2], [3, 4], ls='none', color='#ed1234', label='e', **kw); plt.legend()
    b = io.StringIO(); plt.savefig(b, format='svg'); s = b.getvalue()
    leg = s[s.index('class="sb-legend"'):]
    paths = [p for p in leg.split('<path ')[1:] if '#ed1234' in p.split('/>')[0]]
    print(sorted(kw), sorted(('v' if 'v' in p.split('"')[1] else 'h') for p in paths)); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), ["['yerr'] ['v']", "['xerr'] ['h']", "['xerr', 'yerr'] ['h', 'v']"]);
});

test("an errorbar legend draws its bars under the data line's swatch, and its handle's set_color/set_linewidth/set_alpha change the drawn swatch (SVG); the handle's and the bars' width is elinewidth, else the errorbar's lw/linewidth, as Matplotlib 3.11.1's (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg)
  const out = run(`
import io
import matplotlib.pyplot as plt
def svg(fig):
    b = io.StringIO(); fig.savefig(b, format='svg'); return b.getvalue()
for kw in ({}, {"fmt": "none"}, {"ls": "none"}, {"fmt": "o"}, {"xerr": .2}):
    fig, ax = plt.subplots()
    ax.errorbar([1, 2], [3, 4], **({"yerr": .2} if "xerr" not in kw else {}), label='e', **kw)
    h = ax.legend().legend_handles[0]
    h.set_color('#cc1234'); h.set_linewidth(4); h.set_alpha(.5)
    print("S", sorted(kw), '#cc1234' in svg(fig)); plt.close("all")
for kw in ({"lw": 4}, {"linewidth": 3}, {"elinewidth": 2}, {"lw": 4, "elinewidth": 1}, {"lw": None}, {"fmt": "none", "lw": 2.5}):
    fig, ax = plt.subplots(); eb = ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', **kw)
    print("W", sorted(kw.items()), [round(float(v), 6) for v in ax.legend().legend_handles[0].get_linewidth()]); plt.close("all")
fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', ecolor='#22aa55')
before = svg(fig).count('#22aa55'); ax.legend(); print("C", svg(fig).count('#22aa55') > before); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "S [] True",
    "S ['fmt'] True",
    "S ['ls'] True",
    "S ['fmt'] True",
    "S ['xerr'] True",
    "W [('lw', 4)] [4.0]",
    "W [('linewidth', 3)] [3.0]",
    "W [('elinewidth', 2)] [2.0]",
    "W [('elinewidth', 1), ('lw', 4)] [1.0]",
    "W [('lw', None)] [1.5]",
    "W [('fmt', 'none'), ('lw', 2.5)] [2.5]",
    "C True",
  ]);
});

test("an errorbar legend handle keeps an RGBA color exactly: set_color((0, 0, 1, .5)), color= and ecolor= RGBA read back as Matplotlib 3.11.1's, and the setter aliases (#4045)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg)
  const out = run(`
import io
import matplotlib.pyplot as plt
def r(a): return [[round(float(v), 6) for v in row] for row in a]
for c in ((0, 0, 1, 0.5), (0.1, 0.2, 0.3, 0.5), "red", "#12345680", (0.5, 0.5, 0.5)):
    fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e')
    h = ax.legend().legend_handles[0]; h.set_color(c)
    print("R", c, r(h.get_color()), h.get_alpha()); plt.close("all")
for kw in (dict(color=(.1, .2, .3, .5)), dict(ecolor=(.1, .2, .3, .5)), dict(ecolor=(.1, .2, .3)), dict(color='g', ecolor=(1, 0, 0, .25))):
    fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', **kw)
    h = ax.legend().legend_handles[0]
    print("E", sorted(kw), r(h.get_color())); b = io.StringIO(); fig.savefig(b, format="svg"); plt.close("all")
fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e'); h = ax.legend().legend_handles[0]
h.set_colors('m'); h.set_lw(2.5); h.set_linewidths(3.5); h.set_ec('c')
print("A", r(h.get_colors()), r(h.get_edgecolor()), [float(v) for v in h.get_linewidths()]); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "R (0, 0, 1, 0.5) [[0.0, 0.0, 1.0, 0.5]] None",
    "R (0.1, 0.2, 0.3, 0.5) [[0.1, 0.2, 0.3, 0.5]] None",
    "R red [[1.0, 0.0, 0.0, 1.0]] None",
    "R #12345680 [[0.070588, 0.203922, 0.337255, 0.501961]] None",
    "R (0.5, 0.5, 0.5) [[0.5, 0.5, 0.5, 1.0]] None",
    "E ['color'] [[0.1, 0.2, 0.3, 0.5]]",
    "E ['ecolor'] [[0.1, 0.2, 0.3, 0.5]]",
    "E ['ecolor'] [[0.1, 0.2, 0.3, 1.0]]",
    "E ['color', 'ecolor'] [[1.0, 0.0, 0.0, 0.25]]",
    "A [[0.0, 0.75, 0.75, 1.0]] [[0.0, 0.75, 0.75, 1.0]] [3.5]",
  ]);
});

test("an errorbar's drawn SVG: the data line at lw points, the legend swatch's opacity from set_alpha or an RGBA color, and fmt='none' drawing the bar alone, as Matplotlib draws them (#4045)", () => {
  // (Matplotlib 3.11.1 draws the data line at lw=4 points, the handle's alpha on its swatch, an RGBA color's alpha too, and
  // for fmt='none' only the bar (no data line) in the legend; this pins Sagebrush's SVG doing the same)
  const out = run(`
import io, re
import matplotlib.pyplot as plt
def svg(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); return b.getvalue()
def legend(s): return s[s.index('class="sb-legend"'):]
fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, lw=4, color='#ed1234', ecolor='black')
s = svg(fig); body = s[:s.index('class="sb-legend"')] if 'sb-legend' in s else s
w = sorted(set(float(m) for m in re.findall(r'stroke="#ed1234"[^>]*stroke-width="([0-9.]+)"', body)))
print("lw", [round(v / (100 / 72), 1) for v in w]); plt.close("all")
fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', ecolor='#22aa55'); h = ax.legend().legend_handles[0]; h.set_alpha(.5)
leg = legend(svg(fig)); print("alpha", [p for p in re.findall(r'<path [^>]*#22aa55[^>]*>', leg) if 'stroke-opacity="0.5"' in p] != []); plt.close("all")
fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', fmt='none', ecolor='#22aa55'); ax.legend()
leg = legend(svg(fig)); paths = re.findall(r'<path d="M[0-9.]+ [0-9.]+([hv])', leg); print("none", sorted(paths)); plt.close("all")
fig, ax = plt.subplots(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', color=(.1, .2, .3, .5)); ax.legend()
leg = legend(svg(fig)); print("rgba", 'stroke-opacity="0.5"' in leg); plt.close("all")
`);
  assert.deepEqual(out.trim().split("\n"), ["lw [4.0]", "alpha True", "none ['v']", "rgba True"]);
});

test("an errorbar legend handle's width reads back in points exactly as given (default, elinewidth=, lw=/linewidth=, set_linewidth, rcParams) and 'none' as no colors, an empty (0, 4) array, as Matplotlib 3.11.1's (#15931, #15932)", () => {
  // (expected: CPython 3.14.10 + Matplotlib 3.11.1 + NumPy 2.5.1, Agg, the same program)
  const out = run(`
import matplotlib.pyplot as plt
def h(**kw):
    plt.close("all"); ax = plt.gca(); ax.errorbar([1, 2], [3, 4], yerr=.2, label='e', **kw)
    return ax.legend().legend_handles[0]
def c(a): return (a.shape, a.tolist())
print("W0", h().get_linewidth().tolist())
print("W1", h(elinewidth=2.5).get_linewidth().tolist())
print("W2", h(lw=3).get_linewidth().tolist())
print("W3", h(linewidth=0.7).get_linewidth().tolist())
print("W4", h(lw=4, elinewidth=1.1).get_linewidth().tolist())
print("W5", h(fmt='none', elinewidth=0.3).get_linewidth().tolist())
for w in (1.5, 3, 0.1, 2.2):
    x = h(); x.set_linewidth(w); print("S", w, x.get_linewidth().tolist(), x.get_linewidths().tolist())
x = h(elinewidth=2); x.set_lw(0.7); print("S lw", x.get_linewidth().tolist())
with plt.rc_context({"lines.linewidth": 2.75}):
    print("R", h().get_linewidth().tolist())
for setter in ("set_color", "set_edgecolor", "set_colors", "set_ec", "set_edgecolors"):
    for v in ("none", "None"):
        x = h(); getattr(x, setter)(v)
        print("N", setter, v, c(x.get_color()), c(x.get_edgecolor()), c(x.get_colors()))
x = h(); x.set_color('none'); x.set_alpha(.5); print("Na", c(x.get_color()), x.get_alpha())
print("Ne", c(h(ecolor='none').get_color()))
print("Nf", c(h(fmt='none', ecolor='none').get_color()))
x = h(); x.set_color('none'); x.set_color('r'); print("Nr", c(x.get_color()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "W0 [1.5]",
    "W1 [2.5]",
    "W2 [3]",
    "W3 [0.7]",
    "W4 [1.1]",
    "W5 [0.3]",
    "S 1.5 [1.5] [1.5]",
    "S 3 [3] [3]",
    "S 0.1 [0.1] [0.1]",
    "S 2.2 [2.2] [2.2]",
    "S lw [0.7]",
    "R [2.75]",
    "N set_color none ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_color None ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_edgecolor none ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_edgecolor None ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_colors none ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_colors None ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_ec none ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_ec None ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_edgecolors none ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "N set_edgecolors None ((0, 4), []) ((0, 4), []) ((0, 4), [])",
    "Na ((0, 4), []) 0.5",
    "Ne ((0, 4), [])",
    "Nf ((0, 4), [])",
    "Nr ((1, 4), [[1.0, 0.0, 0.0, 1.0]])",
  ]);
});
