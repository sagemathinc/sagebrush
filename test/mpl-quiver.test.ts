import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// matplotlib's quiver: a field of arrows. The scales, widths and axis limits below are what CPython with
// matplotlib 3.11 prints for the same programs; the arrows' geometry is checked on the primitive, with a known
// mapping from data to pixels.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("quiver's autoscaling, shaft widths and axis limits, as matplotlib's", () => {
  const out = py(`
import numpy as np
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
q = ax.quiver(1, 2, 3, 0, angles="xy", scale_units="xy", scale=1)
print("xy", q.N, q.scale, [round(float(v), 4) for v in ax.get_xlim()], [round(float(v), 4) for v in ax.get_ylim()])
for n in (3, 9, 30):
    x = np.linspace(0, 1, n)
    X, Y = np.meshgrid(x, x)
    fig, ax = plt.subplots()
    q = ax.quiver(X, Y, np.sin(3 * X), np.cos(2 * Y))
    print(n, q.N, round(float(q.scale), 6), round(float(q.width), 6), [round(float(v), 4) for v in ax.get_xlim()])
fig, ax = plt.subplots()
q = ax.quiver([1, 2, 3], [4, 5, 6])
print("uv only", q.N, round(float(q.scale), 6), [round(float(v), 4) for v in ax.get_xlim()])
x = np.linspace(-2, 2, 7)
X, Y = np.meshgrid(x, x)
q = plt.quiver(x, x, -Y, X, np.hypot(X, Y), cmap="viridis", pivot="mid")
print("grid from 1-d", q.N, round(q.scale, 6), round(q.width, 6))
`);
  assert.equal(out, [
    "xy 1 1 [0.945, 1.055] [1.89, 2.11]",
    "3 9 15.183799 0.0075 [-0.05, 1.05]",
    "9 81 16.012702 0.006667 [-0.05, 1.05]",
    "30 900 49.095674 0.0024 [-0.05, 1.05]",
    "uv only 3 97.298846 [-0.1, 2.1]",
    "grid from 1-d 49 31.829951 0.0075",
    "",
  ].join("\n"));
});

test("the arrows: tail at the point, length |(u, v)| / scale axes widths or (u, v) in data units, matplotlib's head", () => {
  const out = py(`
import re
from _graphics import Quiver, _Placed
P = _Placed(0, 0, 500, 300, 0, 5, 0, 3, False, False)   # (x 0..5 over 500 px, y 0..3 over 300 px)
def outline(q):
    return [[(round(float(a), 3), round(float(b), 3)) for a, b in zip(*[iter(re.findall(r"-?[0-9.]+", d))] * 2)]
            for d in re.findall(r'd="([^"]*)"', q.svg(P))]
# (angles and scale units "xy", scale 1: from (1, 2) to (4, 2), as the data says)
a, = outline(Quiver([1], [2], [3], [0], 1.0, 0.01, angles="xy", scale_units="xy"))
print("xy tail", a[0], a[-1], "tip", a[3])
# (angles "uv": (0, 1) points up the screen; 1 / scale = 0.1 axes widths = 50 px long; shaft 5 px; the head 15 px wide, 25 px long, meeting the shaft 22.5 px from the tip)
b, = outline(Quiver([2.5], [1.5], [0], [1], 10.0, 0.01))
print("uv", b)
# (shorter than its head: the whole arrow shrinks; shorter than a shaft width: a dot, six points)
c, = outline(Quiver([0], [0], [1], [0], 100.0, 0.01))
d, = outline(Quiver([0], [0], [0.05], [0], 100.0, 0.01))
print("short", c[3], len(c), "dot", len(d))
# (angles "xy" along a diagonal: from (1, 2) to (4, 3), its tip at the top edge)
e, = outline(Quiver([1], [2], [3], [1], 1.0, 0.01, angles="xy", scale_units="xy"))
print("xy diagonal tip", e[3])
# (pivot "mid": a 50 px arrow centred on its point, (2.5, 1.5) = (250, 150))
f, = outline(Quiver([2.5], [1.5], [1], [0], 10.0, 0.01, pivot="mid"))
print("mid tail", f[0], "tip", f[3])
`);
  assert.equal(out, [
    "xy tail (100.0, 97.5) (100.0, 102.5) tip (400.0, 100.0)",
    "uv [(247.5, 150.0), (247.5, 122.5), (242.5, 125.0), (250.0, 100.0), (257.5, 125.0), (252.5, 122.5), (252.5, 150.0)]",
    "short (5.0, 300.0) 7 dot 6",
    "xy diagonal tip (400.0, 0.0)",
    "mid tail (225.0, 147.5) tip (275.0, 150.0)",
    "",
  ].join("\n"));
});

test("quiver's colors, labels and arguments", () => {
  const out = py(`
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
q = ax.quiver([0, 1], [0, 0], [1, 0], [0, 1], color="g", label="Vector Field")
ax.legend()
import os, tempfile
f = os.path.join(tempfile.mkdtemp(), "q.svg")
fig.savefig(f)
svg = open(f).read()
print("ok", q.N, round(q.scale, 6), "Vector Field" in svg, svg.count('fill="#008000"') >= 1)
# (numeric C through the colormap: viridis's two ends, one per arrow, in the drawing)
fig, ax = plt.subplots()
ax.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0, 1], cmap="viridis")
fig.savefig(f)
svg = open(f).read()
print("mapped", 'fill="#440154"' in svg, 'fill="#fde725"' in svg)
for bad in ((1,), (1, 2, 3, 4, 5, 6)):
    try:
        plt.quiver(*bad)
    except TypeError as e:
        print("TypeError", e)
try:
    plt.quiver([0, 1, 2], [0, 1], [1, 1], [1, 1])
except ValueError as e:
    print("ValueError", str(e)[:23])
try:
    plt.quiver(1, 1, units="inches")
except NotImplementedError as e:
    print("NotImplementedError", str(e)[:30])
`);
  assert.equal(out, [
    "ok 2 18.0 True True",
    "mapped True True",
    "TypeError quiver() takes from 2 to 5 positional arguments but 1 were given",
    "TypeError quiver() takes from 2 to 5 positional arguments but 6 were given",
    "ValueError X and Y must be the sam",
    "NotImplementedError quiver(units='inches'): Sagebr",
    "",
  ].join("\n"));
});

// Review round 1 (Codex, PR #1186): each case below was run with CPython and matplotlib 3.11.1; the expected
// lines are what it gives (its facecolors, its legend handle's color, its errors), in Sagebrush's SVG terms.
const setup = `
import re, os, tempfile
import numpy as np
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
f = os.path.join(tempfile.mkdtemp(), "q.svg")
def arrows():
    plt.gcf().savefig(f)
    svg = open(f).read()
    return [(c, o or "1", d.count("M")) for d, c, o in re.findall(r'<path d="(M[^"]*Z)" fill="([^"]*)"(?: fill-opacity="([^"]*)")?/>', svg)]
def swatch():
    plt.gca().legend(); plt.gcf().savefig(f)
    svg = open(f).read()
    return re.search(r'<rect x="[^"]*" y="[^"]*" width="27.78" height="9.72" fill="([^"]*)"', svg[svg.index("sb-legend"):]).group(1)
def err(fn):
    try:
        fn()
    except Exception as e:
        print(type(e).__name__, e)
nan, inf = float("nan"), float("inf")
`;

test("quiver's autoscaling skips arrows not drawn; degenerate and empty fields; the U and V it keeps (review 2, 3, 10)", () => {
  const out = py(setup + `
for args in (([1, inf, 1], [0, 0, 0]), ([0, 1, 2], [0, 0, 0], [1, nan, 1], [0, 0, 0]), ([0, 0], [0, 0]), ([], []), ([], [], []),
             ([0, 1, 2], [0, 0, 0], 1, 0)):
    plt.close("all"); plt.figure()
    q = plt.quiver(*args)
    a = arrows()
    print(q.N, round(float(q.scale), 6), q.U.tolist(), q.V.tolist(), sum(k for _, _, k in a),
          [round(float(v), 4) for v in plt.gca().get_xlim()], [round(float(v), 4) for v in plt.gca().get_ylim()])
`);
  assert.equal(out, [
    "3 18.0 [1.0, 1.0, 1.0] [0, 0, 0] 2 [-0.1, 2.1] [-0.055, 0.055]",
    "3 18.0 [1.0, 1.0, 1.0] [0, 0, 0] 2 [-0.1, 2.1] [-0.055, 0.055]",
    "2 0.0 [0, 0] [0, 0] 0 [-0.05, 1.05] [-0.055, 0.055]",
    "0 nan [] [] 0 [-0.055, 0.055] [-0.055, 0.055]",
    "0 nan [] [] 0 [-0.055, 0.055] [-0.055, 0.055]",
    "3 18.0 [1] [0] 3 [-0.1, 2.1] [-0.055, 0.055]",
    "",
  ].join("\n"));
});

test("quiver's colors: C through the norm and cmap, missing values, RGBA and alpha, the color cycle (review 4, 5, 7, 8)", () => {
  const out = py(setup + `
cases = [(([1, 1], [0, 0], [7, 7]), {}), (([1, 1], [0, 0], 7), {}), (([0, 1, 2], [0, 0, 0], [1, 1, 1], [0, 0, 0], [0, nan, 1]), {}),
         (([1], [0]), dict(color=[])), (([1], [0]), dict(color="none")), (([1], [0]), dict(color=[1, 0, 0, .25])),
         (([1], [0]), dict(color=np.array([1, 0, 0, .25]))), (([1], [0]), dict(color=("red", .25))),
         (([1, 1], [0, 0]), dict(color="red", alpha=np.array([.25, .75]))), (([1, 1], [0, 0]), dict(alpha=[.25, .5, .75])),
         (([1, 1], [0, 0]), dict(color=["red", "none"], alpha=.5)), (([1, 1], [0, 0], [0, 1]), dict(alpha=[.2, .6])),
         (([1, 1], [0, 0], [0, 1]), dict(norm=Normalize(0, 2))), (([1, 1], [0, 0], [0, 1]), dict(norm="linear")),
         (([1], [0]), dict(color="C1")), (([1], [0]), dict(color=None)), (([1, 1], [0, 0]), dict(color=["red", "green", "blue"]))]
for args, kw in cases:
    plt.close("all"); plt.figure()
    plt.quiver(*args, **kw)
    print(arrows())
with plt.rc_context({"image.cmap": "plasma"}):
    plt.close("all"); plt.figure(); plt.quiver([1, 1], [0, 0], [0, 1]); print(arrows())
from matplotlib import cycler
with plt.rc_context({"axes.prop_cycle": cycler(color=["red", "orange"])}):
    plt.close("all"); plt.figure(); plt.quiver([1], [0], color="C1"); print(arrows())
n = Normalize(); plt.close("all"); plt.figure(); plt.quiver([1, 1], [0, 0], [3, 5], norm=n); print(arrows(), n.vmin, n.vmax)
err(lambda: plt.quiver([0, 1, 2], [0, 0, 0], [1, 1, 1], [0, 0, 0], [0, 1]))
err(lambda: plt.quiver([1], [0], alpha=1.5))
err(lambda: plt.quiver([1, 1], [0, 0], alpha=np.array([.25, 1.75])))
err(lambda: plt.quiver([1, 1], [0, 0], [0, 1], alpha=[.2, .6, .7]))
err(lambda: plt.quiver([1, 1], [0, 0], color=["red", "green"], alpha=[.2, .6, .7]))
err(lambda: plt.quiver([1, 1], [0, 0], color=[1, 0, 2]))
err(lambda: plt.quiver([1, 1], [0, 0], color="nope"))
err(lambda: plt.quiver([1, 1], [0, 0], ["r", "g"]))
err(lambda: plt.quiver([1, 1], [0, 0], [0, 1], norm=5))
err(lambda: plt.quiver([1, 1], [0, 0], [0, 1], norm="nope"))
err(lambda: plt.quiver([0, 1, 2], [0, 0, 0], [1, nan, 1], [0, 0, 0], 5))
`);
  assert.equal(out, [
    "[('#440154', '1', 2)]",
    "[('#440154', '1', 2)]",
    "[('#440154', '1', 1), ('#fde725', '1', 1)]",
    "[]",
    "[]",
    "[('#ff0000', '0.25', 1)]",
    "[('#ff0000', '0.25', 1)]",
    "[('#ff0000', '0.25', 1)]",
    "[('#ff0000', '0.25', 1), ('#ff0000', '0.75', 1)]",
    "[('#000000', '0.25', 1), ('#000000', '0.5', 1)]",
    "[('#ff0000', '0.5', 1), ('#000000', '0', 1)]",
    "[('#440154', '0.2', 1), ('#fde725', '0.6', 1)]",
    "[('#440154', '1', 1), ('#21918c', '1', 1)]",
    "[('#440154', '1', 1), ('#fde725', '1', 1)]",
    "[('#ff7f0e', '1', 1)]",
    "[('#1f77b4', '1', 1)]",
    "[('#ff0000', '1', 1), ('#008000', '1', 1)]",
    "[('#0d0887', '1', 1), ('#f0f921', '1', 1)]",
    "[('#ffa500', '1', 1)]",
    "[('#440154', '1', 1), ('#fde725', '1', 1)] 3 5",
    "ValueError Argument C has a size 2 which does not match 3, the number of arrow positions",
    "ValueError alpha (1.5) is outside 0-1 range",
    "ValueError alpha must be between 0 and 1, inclusive, but min is 0.25, max is 1.75",
    'ValueError Data array shape, (2,) is incompatible with alpha array shape, (3,). This can occur with the deprecated behavior of the "flat" shading option, in which a row and/or column of the data array is dropped.',
    "ValueError could not broadcast input array from shape (3,) into shape (2,)",
    "ValueError Invalid RGBA argument: 1",
    "ValueError 'nope' is not a valid color value.",
    "TypeError ufunc 'isfinite' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''",
    "TypeError 'norm' must be an instance of matplotlib.colors.Norm, str or None, not a int",
    "ValueError 'nope' is not a valid value for norm.",
    "MaskError Mask and data not compatible: data size is 1, mask size is 3.",
    "",
  ].join("\n"));
});

test("quiver paints each arrow over the ones before it; its legend swatch is the first color given (review 1, 6)", () => {
  const out = py(setup + `
plt.quiver([0, 0, 0], [0, 0, 0], [1, 1, 1], [0, 0, 0], color=["red", "blue", "red"]); print(arrows())
plt.close("all"); plt.figure(); plt.quiver([0, 0], [0, 0], [1, 1], [0, 0], alpha=.5); print(arrows())
plt.close("all"); plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0]); print(arrows())
for args, kw in ((([1, 1], [0, 0]), dict(color=["red", "green"])), (([1, 1], [0, 0], [0, 1]), dict(color="red")),
                 (([1, 1], [0, 0], [0, 1]), {}), (([1, 1], [0, 0]), dict(color="red", alpha=.5)),
                 (([1, 1], [0, 0]), dict(color="red", alpha=[.25, .75])), (([1, 1], [0, 0]), dict(color="none"))):
    plt.close("all"); plt.figure(); plt.quiver(*args, label="L", **kw); print(swatch())
`);
  assert.equal(out, [
    "[('#ff0000', '1', 1), ('#0000ff', '1', 1), ('#ff0000', '1', 1)]",
    "[('#000000', '0.5', 1), ('#000000', '0.5', 1)]",
    "[('#000000', '1', 2)]",
    "#ff0000",
    "#ff0000",
    "#000000",
    "rgba(255, 0, 0, 0.5)",
    "rgba(255, 0, 0, 0.25)",
    "none",
    "",
  ].join("\n"));
});

test("quiver's positions as matplotlib's _parse_args; pivot, keyword and units checks (review 9, 12, 14)", () => {
  const out = py(setup + `
q = plt.quiver([[0, 1, 2]], [[0], [4]], np.ones((2, 3)), np.zeros((2, 3)))
print(q.N, q.X.tolist(), q.Y.tolist(), [round(float(v), 4) for v in plt.gca().get_ylim()])
for args, kw in (((0, [0, 1], [1, 1], [0, 0]), {}), ((1, [0, 1]), {}), (([0, 1, 2], [0, 1], [1, 1], [1, 1]), {}),
                 ((np.ones((1, 1, 2)), np.ones((1, 1, 2))), {}), ((1, 0), dict(pivot="left")), ((1, 0), dict(pivot=3)),
                 ((1, 0), dict(hedwidth=9)), ((1, 0), dict(vmin=0)), ((1, 0), dict(vmax=0)), ((1, 0), dict(units="foo")),
                 ((1, 0), dict(scale_units="foo", scale=1)), ((1, 0), dict(angles="foo")),
                 (([0, 1], [0, 0], [1, 1], [0, 0]), dict(angles=[0, 90, 45])), ((1, 0), dict(headwidth="a")),
                 ((1, 0), dict(scale="a")), ((1, 0), dict(edgecolor="red")), ((1, 0), dict(visible=False)),
                 ((1, 0), dict(norm="log")), ((["a"], [1], [1], [1]), {})):
    err(lambda: plt.quiver(*args, **kw))
plt.close("all"); plt.figure()
plt.quiver(1, 0, animated=True, data=None)
print(arrows())
`);
  assert.equal(out, [
    "6 [0, 1, 2, 0, 1, 2] [0, 0, 0, 4, 4, 4] [-0.2, 4.2]",
    "ValueError X and Y must be the same size, but X.size is 1 and Y.size is 2.",
    "ValueError Argument V has a size 2 which does not match 1, the number of arrow positions",
    "ValueError X and Y must be the same size, but X.size is 3 and Y.size is 2.",
    "ValueError too many values to unpack (expected 2, got 3)",
    "ValueError 'left' is not a valid value for pivot. Supported values are 'tail', 'middle', 'tip'",
    "AttributeError 'int' object has no attribute 'lower'",
    "AttributeError Quiver.set() got an unexpected keyword argument 'hedwidth'",
    "AttributeError Quiver.set() got an unexpected keyword argument 'vmin'",
    "AttributeError Quiver.set() got an unexpected keyword argument 'vmax'",
    "ValueError 'foo' is not a valid value for units.",
    "ValueError 'foo' is not a valid value for units.",
    "TypeError ufunc 'deg2rad' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''",
    "ValueError operands could not be broadcast together with shapes (2,8) (3,1) ",
    "ValueError could not convert string to float: 'a'",
    "TypeError can't multiply sequence by non-int of type 'numpy.float64'",
    "NotImplementedError quiver(edgecolor=...): the Quiver property 'edgecolor' is not supported by Sagebrush's matplotlib yet",
    "NotImplementedError quiver(visible=...): the Quiver property 'visible' is not supported by Sagebrush's matplotlib yet",
    "NotImplementedError quiver(norm='log'): only a linear norm (Normalize) is supported by Sagebrush's matplotlib yet",
    "NotImplementedError quiver: X of <U1 values (matplotlib's unit conversion: categories, dates) is not supported by Sagebrush's matplotlib",
    "[('#000000', '1', 1)]",
    "",
  ].join("\n"));
});

test("quiver's outlines at the edges: pivot in any case, length caps, zero and negative scales, numeric angles, log axes (review 11, 12, 13)", () => {
  const out = py(`
import re, math
from _graphics import Quiver, _Placed
P = _Placed(0, 0, 500, 300, 0, 5, 0, 3, False, False)   # (x 0..5 over 500 px, y 0..3 over 300 px)
def outline(q, P=P):
    return [[(round(float(a), 3), round(float(b), 3)) for a, b in zip(*[iter(re.findall(r"-?[0-9.]+", d))] * 2)]
            for d in re.findall(r'd="([^"]*)"', q.svg(P))]
# (pivot 'TIP', as matplotlib lowers it: the tip at the point (250, 150))
import matplotlib.pyplot as plt
q = plt.quiver([2.5], [1.5], [1], [0], scale=10, width=.01, pivot="TIP")
a, = outline(q._prim)
print("tip", a[3], a[0])
# (matplotlib caps a length at 2**16 shaft widths: scale .001, width .001 is 65.536 axes widths, 32768 px; scale 0 too)
print("cap", outline(Quiver([0], [0], [1], [0], 0.001, 0.001))[0][3], outline(Quiver([0], [0], [1], [0], 0, 0.01))[0][3])
# (width 0: every point at the tail; scale -1 in xy units or not: a dot, its six points)
print("width 0", set(outline(Quiver([1], [1], [1], [0], 18.0, 0))[0]))
print("negative", len(outline(Quiver([1], [1], [1], [0], -1.0, 0.01, angles="xy", scale_units="xy"))[0]),
      len(outline(Quiver([1], [1], [1], [0], -1.0, 0.01))[0]))
# (all arrows zero with autoscaling: scale 0, lengths NaN, nothing drawn)
print("zero", outline(Quiver([1], [1], [0], [0], 0.0, 0.01)))
# (numeric angles, degrees counterclockwise: 90 points up the screen)
b, = outline(Quiver([2.5], [1.5], [1], [0], 10.0, 0.01, angles=None, thetas=[math.pi / 2]))
print("90 degrees", b[3])
# (a log x axis, 1 to 100 over 500 px, y 0 to 10 over 300: angles and scale units "xy" go from (1, 1) to (10, 4) in
# pixels, half that length with scale 2; (2, 1) + (-3, 1) goes 1000 decades left, as matplotlib clips, and is drawn)
L = _Placed(0, 0, 500, 300, 1, 100, 0, 10, True, False)
c, = outline(Quiver([1], [1], [9], [3], 2.0, 0.01, angles="xy", scale_units="xy"), L)
d, = outline(Quiver([2], [1], [-3], [1], 2.0, 0.01, angles="xy", scale_units="xy"), L)
print("log", c[3], d[3][0] < -1e5)
try:
    outline(Quiver([2], [1], [1], [1], 2.0, 0.01, angles="xy"), L)
except NotImplementedError as e:
    print("NotImplementedError", str(e)[:60])
# (angles "xy" with every datum at the origin: matplotlib's eps is 0, the arrow points along +x)
plt.close("all"); plt.figure()
q = plt.quiver(0, 0, 1, 1, angles="xy")
e, = outline(q._prim, _Placed(0, 0, 500, 300, -0.055, 0.055, -0.055, 0.055, False, False))
print("origin", e[0], e[3])
`);
  assert.equal(out, [
    "tip (250.0, 150.0) (200.0, 147.5)",
    "cap (32768.0, 300.0) (327680.0, 300.0)",
    "width 0 {(100.0, 200.0)}",
    "negative 6 6",
    "zero []",
    "90 degrees (250.0, 100.0)",
    "log (125.0, 225.0) True",
    "NotImplementedError quiver with angles='xy' or scale_units='xy' (not both) on a ",
    "origin (250.0, 148.12) (277.78, 150.0)",
    "",
  ].join("\n"));
});

const cm = `
from matplotlib.colors import ListedColormap
cm = ListedColormap([(1, 0, 0, .25), (0, 1, 0, .75)])
`;

test("quiver: each arrow its colormap's alpha, an explicit alpha replacing it (review round 2: 1)", () => {
  // (matplotlib 3.11.1's pixels: (255, 143, 143) where the two .25 arrows overlap, (255, 127, 127) in the .5 one)
  const out = py(setup + cm + `
plt.figure(); plt.quiver([0, 0], [0, 0], [1, 1], [0, 0], [0, 0], cmap=cm, scale=2, width=.025); print(arrows())
plt.close("all"); plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0, 1], cmap=cm, alpha=.5, scale=2, width=.025); print(arrows())
`);
  assert.equal(out, "[('#ff0000', '0.25', 1), ('#ff0000', '0.25', 1)]\n[('#ff0000', '0.5', 1), ('#00ff00', '0.5', 1)]\n");
});

test("quiver maps C through the norm as it is when drawn (review round 2: 2)", () => {
  // (matplotlib 3.11.1: the second arrow #fde725)
  const out = py(setup + `
n = Normalize(0, 2); plt.figure(); plt.quiver([1, 1], [0, 0], [0, 1], norm=n); n.vmax = 1; print(arrows())
`);
  assert.equal(out, "[('#440154', '1', 1), ('#fde725', '1', 1)]\n");
});

test("quiver's legend swatch: its colors when legend() is called, the first mapped one after a draw (review round 2: 3)", () => {
  // (matplotlib 3.11.1: #440154ff, #ff0000ff, #21918cff, #44015480, #ff000040, #ff000080, #00000000)
  const out = py(setup + cm + `
plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0, 1], color="red", label="L"); arrows(); print(swatch())
plt.close("all"); plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0, 1], color="red", label="L"); plt.legend(); arrows()
plt.gcf().savefig(f); print(re.search(r'width="27.78" height="9.72" fill="([^"]*)"', open(f).read()).group(1))
n = Normalize(0, 2); plt.close("all"); plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [1, 0], norm=n, label="L"); arrows()
n.vmax = 1; print(swatch())
for kw in (dict(alpha=.5), dict(cmap=cm), dict(cmap=cm, alpha=.5)):
    plt.close("all"); plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0, 1], label="L", **kw); arrows(); print(swatch())
plt.close("all"); plt.figure(); plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [nan, 1], label="L"); arrows(); print(swatch())
`);
  assert.equal(out, [
    "#440154",
    "#ff0000",
    "#21918c",
    "rgba(68, 1, 84, 0.5)",
    "rgba(255, 0, 0, 0.25)",
    "rgba(255, 0, 0, 0.5)",
    "none",
    "",
  ].join("\n"));
});

test("quiver copies U and V; X is kept as given (review round 2: 4)", () => {
  // (matplotlib 3.11.1: [1, 2] [0, 0] [5.0, 2.0], the arrows the original ones)
  const out = py(setup + `
u, x = np.array([1, 2]), np.array([0., 2]); plt.figure(); q = plt.quiver(x, [0, 0], u, [0, 0])
u[0] = 9; x[0] = 5; print(q.U.tolist(), q.V.tolist(), q.X.tolist(), arrows())
`);
  assert.equal(out, "[1, 2] [0, 0] [5.0, 2.0] [('#000000', '1', 2)]\n");
});

test("quiver: each legend its own swatch; alpha keeps a bad value transparent; hex colors as to_hex rounds (review round 3)", () => {
  // (matplotlib 3.11.1: the swatches #ff0000 then #440154; the second arrow (C normalized to NaN) white at
  // (1.45, 0); to_hex's #4c0000 and #00b200)
  const out = py(setup + `
from matplotlib.colors import ListedColormap
def legs():
    plt.gcf().savefig(f); return re.findall(r'width="27.78" height="9.72" fill="([^"]*)"', open(f).read())
fig, (a1, a2) = plt.subplots(1, 2); q = a1.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0, 1], color="red")
a1.legend([q], ["first"]); print(legs()); a2.legend([q], ["second"]); print(legs())
plt.close("all"); plt.figure()
plt.quiver([0, 1], [0, 0], [1, 1], [0, 0], [0., 1e308], norm=Normalize(-1e308, 1e308), cmap=ListedColormap([(1, 0, 0, 0), (0, 1, 0, .75)]),
           alpha=.5, scale=2, width=.025); print(arrows())
plt.close("all"); plt.figure(); plt.quiver([1, 1], [0, 0], [0., 1.], cmap=ListedColormap([(.3, 0, 0), (0, .7, 0)])); print(arrows())
`);
  assert.equal(out, [
    "['#ff0000']",
    "['#ff0000', '#440154']",
    "[('#ff0000', '0.5', 1), ('#000000', '0', 1)]",
    "[('#4c0000', '1', 1), ('#00b200', '1', 1)]",
    "",
  ].join("\n"));
});

test("quiver: half-byte colors in SVG as to_hex rounds them, in a PNG as Agg does (review round 4)", () => {
  // (matplotlib 3.11.1: #4c0000 and #00b200 in the SVG; (77, 0, 0) and (0, 179, 0) in the PNG)
  const out = py(setup + `
from matplotlib.colors import ListedColormap
tup = [(.3, 0, 0), (0, .7, 0)]
def png():
    p = f[:-3] + "png"; plt.gcf().savefig(p)
    return [k for k in [(77, 0, 0), (76, 0, 0), (0, 179, 0), (0, 178, 0)]
            if (np.round(plt.imread(p)[..., :3] * 255) == k).all(axis=-1).sum() > 100]
plt.figure(); plt.quiver([0, 0], [0, 1], [1, 1], [0, 0], [0., 1.], cmap=ListedColormap(tup), scale=2, width=.025); print(arrows(), png())
plt.close("all"); plt.figure(); plt.quiver([0, 0], [0, 1], [1, 1], [0, 0], color=tup, scale=2, width=.025); print(arrows(), png())
`);
  const line = "[('#4c0000', '1', 1), ('#00b200', '1', 1)] [(77, 0, 0), (0, 179, 0)]";
  assert.equal(out, line + "\n" + line + "\n");
});

test("quiver: translucent colors in a PNG as Agg blends them; a save inside another keeps its own rounding (review rounds 5, 6)", () => {
  // (matplotlib 3.11.1: alpha .5 over white (165, 127, 127) and (127, 216, 127); an SVG saved, or a PNG saved or
  // failing, from a colormap called while another figure is drawn for a PNG: #4c0000 and #00b200, and the outer
  // PNG still (77, 0, 0) and (0, 179, 0); RGB (50, 101, 152) / 255, axes off, alpha 5 / 255 on a transparent PNG
  // (50, 101, 152, 5), alpha 100.5 / 255 - 1e-8 over white (174, 194, 214): a translucent color within one unit)
  const out = py(setup + `
from matplotlib.colors import ListedColormap
tup = [(.3, 0, 0), (0, .7, 0)]
def png(fig, keys):
    p = f[:-3] + "png"; fig.savefig(p)
    return [k for k in keys if (np.round(plt.imread(p)[..., :3] * 255) == k).all(axis=-1).sum() > 100]
half = [(165, 127, 127), (166, 127, 127), (127, 216, 127), (127, 217, 127)]
plt.figure(); plt.quiver([0, 0], [0, 1], [1, 1], [0, 0], [0., 1.], cmap=ListedColormap(tup), scale=2, width=.025, alpha=.5)
print(png(plt.gcf(), half))
plt.figure(); plt.quiver([0, 0], [0, 1], [1, 1], [0, 0], color=tup, scale=2, width=.025, alpha=.5); print(png(plt.gcf(), half))
opaque = [(77, 0, 0), (76, 0, 0), (0, 179, 0), (0, 178, 0)]
g = plt.figure(); plt.quiver([0, 0], [0, 1], [1, 1], [0, 0], color=tup, scale=2, width=.025)
class Bad(ListedColormap):
    def __call__(self, *a, **k):
        raise ValueError("bad")
h = plt.figure(); plt.quiver([0], [0], [1], [0], [0.], cmap=Bad(tup))
def inner_svg():
    global hook; hook = None
    g.savefig(f); svg = open(f).read()
    print(sorted(set(re.findall(r'<path d="M[^"]*Z" fill="(#[0-9a-f]{6})"', svg))))
def inner_png():
    global hook; hook = None
    png(g, [])
    try:
        png(h, [])
    except ValueError as e:
        print("caught", e)
for hook in (inner_svg, inner_png):
    class Spy(ListedColormap):
        def __call__(self, *a, **k):
            hook() if hook else None
            return super().__call__(*a, **k)
    F = plt.figure(); plt.quiver([0, 0], [0, 1], [1, 1], [0, 0], [0., 1.], cmap=Spy(tup), scale=2, width=.025)
    print(png(F, opaque))
c = (50 / 255, 101 / 255, 152 / 255)
for alpha, bg, want in ((5 / 255, "none", (50, 101, 152, 5)), (100.5 / 255 - 1e-8, "white", (174, 194, 214, 255))):
    for how in ("cmap", "color"):
        plt.close("all"); plt.figure(); plt.axis("off")
        kw = dict(cmap=ListedColormap([c])) if how == "cmap" else dict(color=[c])
        plt.quiver([0], [0], [1], [0], *([[0.]] if how == "cmap" else []), scale=2, width=.1, alpha=alpha, **kw)
        p = f[:-3] + "png"; plt.gcf().savefig(p, facecolor=bg)
        img = np.round(plt.imread(p) * 255).astype(int)
        print(how, bg, int((np.abs(img - want).max(axis=-1) <= 1).sum() > 100))
`);
  assert.equal(out, [
    "[(165, 127, 127), (127, 216, 127)]",
    "[(165, 127, 127), (127, 216, 127)]",
    "['#00b200', '#4c0000']",
    "[(77, 0, 0), (0, 179, 0)]",
    "caught bad",
    "[(77, 0, 0), (0, 179, 0)]",
    "cmap none 1",
    "color none 1",
    "cmap white 1",
    "color white 1",
    "",
  ].join("\n"));
});
