import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes3D.plot / plot3D and Axes3D.scatter / scatter3D (test/mpl_3d_plot_scatter_cases.py), against what Matplotlib
// 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): the Line3D and Path3DCollection returned and their
// getters (get_data_3d, set_data_3d, set_3d_properties, _offsets3d, offsets, sizes, labels), the limits after them
// (zs as one value or keyword, zdir, non-finite points, scatter's 5% z margin, reset by cla), fmt strings and keywords,
// the depth-shaded scatter colors once drawn (alpha, depthshade=False, depthshade_minalpha, values through a colormap
// with vmin/vmax, a colorbar) and before (Matplotlib's initial order leaves out the last of several colors), the zorder
// the drawing gives the collections far to near (a line stays at 2, below them), legend labels, errors, and three
// classroom-style figures: a helix with two points, a Lorenz trajectory of 10^4 points drawn to SVG, and points over a
// surface; and from the first review, further lines of one plot call, set_data then set_3d_properties (an animation's
// update), the 2-D data once drawn, inputs copied, zorder and visible given, computed_zorder=False, a color per point, a
// 0-d value, c with color, alpha's range, get_alpha, and data of different lengths refused when drawn; and from the
// second, lists of colors (grey levels, names, hex strings) through color= and c=, and get_clip_on.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "plot basic (1, 'Line3D', [([0.0, 1.0, 2.0], 'int64'), ([0.0, 1.0, 4.0], 'int64'), ([1.0, 2.0, 3.0], 'float64')], [[-0.1458333333, 2.1458333333], [-0.2916666667, 4.2916666667], [0.9583333333, 3.0416666667]], (0.12156862745098039, 0.4666666666666667, 0.7058823529411765), '-', '_child0', 0.0, True)\nplot3D is plot ('Line3D', True)\nzs forms [([([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64'), ([5.0, 5.0], 'float64')], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [4.7395833333, 5.2604166667]]), ([([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64'), ([2.0, 2.0], 'float64')], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [1.8958333333, 2.1041666667]]), ([([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64'), ([0.0, 0.0], 'float64')], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [-0.0520833333, 0.0520833333]]), ([([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64'), ([0.0, 0.0], 'float64')], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [-0.0520833333, 0.0520833333]]), ([([0.5, 0.5, 0.5], 'float64'), ([1.5, 1.5, 1.5], 'float64'), ([0.0, 1.0, 2.0], 'float64')], [[0.4713541667, 0.5286458333], [1.4140625, 1.5859375], [-0.0416666667, 2.0416666667]])]\nzdir [('x', [([5.0, 5.0], 'float64'), ([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64')], [[4.7135416667, 5.2864583333], [-0.0729166667, 1.0729166667], [1.9791666667, 3.0208333333]]), ('y', [([0.0, 1.0], 'int64'), ([5.0, 5.0], 'float64'), ([2.0, 3.0], 'int64')], [[-0.0729166667, 1.0729166667], [4.7135416667, 5.2864583333], [1.9791666667, 3.0208333333]]), ('z', [([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64'), ([5.0, 5.0], 'float64')], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [4.7395833333, 5.2604166667]]), ('-x', [([5.0, 5.0], 'float64'), ([0.0, 1.0], 'int64'), ([2.0, 3.0], 'int64')], [[4.7135416667, 5.2864583333], [-0.0729166667, 1.0729166667], [1.9791666667, 3.0208333333]]), ('-y', [([2.0, 3.0], 'int64'), ([5.0, 5.0], 'float64'), ([0.0, 1.0], 'int64')], [[1.9270833333, 3.0729166667], [4.7135416667, 5.2864583333], [-0.0208333333, 1.0208333333]])]\nstyles [('r', '--', 'o', 1.5, 6.0, 'a'), ('g', ':', 'None', 3.0, 6.0, '_child1'), ((0.12156862745098039, 0.4666666666666667, 0.7058823529411765), '-', 'None', 1.5, 6.0, '_child2'), ((1.0, 0.4980392156862745, 0.054901960784313725), 'None', '^', 1.5, 4.0, '_child3')]\nset_data_3d ([[-0.0729166667, 1.0729166667], [-0.0729166667, 1.0729166667], [-0.0208333333, 1.0208333333]], [[5.0, 6.0, 7.0], [1.0, 2.0, 3.0], [0.0, 0.0, 9.0]], [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]], [[0.0, 1.0], [4.0, 4.0], [0.0, 1.0]], [[-0.0729166667, 1.0729166667], [-0.0729166667, 1.0729166667], [-0.0208333333, 1.0208333333]])\nset_data_3d scalar RuntimeError: x must be a sequence\nzs twice TypeError: plot() for multiple values for argument 'zs'\nplot twice [[-3.2916666667, 1.2916666667], [-0.7291666667, 10.7291666667], [-1.0416666667, 1.0416666667]]\nplot nan ([[-0.21875, 3.21875], [-0.21875, 3.21875], [0.9375, 4.0625]], [([0.0, nan, 2.0, 3.0], 'float64'), ([0.0, 1.0, inf, 3.0], 'float64'), ([1.0, 2.0, 3.0, 4.0], 'float64')])\nscatter basic (('Path3DCollection', [[0.0, 0.0], [1.0, 1.0], [2.0, 4.0]], [([0.0, 1.0, 2.0], 'float64'), ([0.0, 1.0, 4.0], 'float64'), ([3.0, 1.0, 2.0], 'int64')], [20.0], [[0.1215686275, 0.4666666667, 0.7058823529, 1.0]], True, 0.05, [[-0.1458333333, 2.1458333333], [-0.2916666667, 4.2916666667], [0.8541666667, 3.1458333333]], '_child0'), ([[0.1215686275, 0.4666666667, 0.7058823529, 0.6823181254], [0.1215686275, 0.4666666667, 0.7058823529, 0.7785357872], [0.1215686275, 0.4666666667, 0.7058823529, 1.0]], [[0.1215686275, 0.4666666667, 0.7058823529, 0.6823181254], [0.1215686275, 0.4666666667, 0.7058823529, 0.7785357872], [0.1215686275, 0.4666666667, 0.7058823529, 1.0]], [[-0.0736083884, 0.0251377321], [-0.012987013, -0.0449883328], [0.069812761, 0.0093531365]], [20.0]))\nscatter3D is scatter Path3DCollection\nscatter sizes and colors (([10.0, 20.0, 30.0, 40.0], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.5, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]]), [20.0, 10.0, 40.0, 30.0], [[0.0, 0.5, 0.0, 0.3767709545], [1.0, 0.0, 0.0, 0.6537005046], [0.0, 0.0, 0.0, 0.682060434], [0.0, 0.0, 1.0, 1.0]])\nscatter mapped ([[-2.1824418104, 1.4539479605], [-1.7195685693, 2.4040603503], [-1.8681397671, 1.0432458768]], [-1.6828697716, 0.8579758813], [-1.6828697716, -0.33488503, 0.1627530651, 0.5862223314], 30, [[0.267004, 0.004874, 0.329415, 0.31252575], [0.163625, 0.471133, 0.558148, 0.50906893], [0.935904, 0.89857, 0.108131, 0.52525912]], [11.791066, 19.439606, 11.600099, 20.80588113], [-1.6828697716, 0.8579758813])\nscatter vmin vmax ([2.0, 8.0], [[0.050383, 0.029803, 0.527975, 1.0], [0.798216, 0.280197, 0.469538, 1.0], [0.940015, 0.975158, 0.131326, 1.0]])\nscatter options [([('depthshade', False)], [[0.12156863, 0.46666667, 0.70588235, 1.0]]), ([('alpha', 0.5)], [[0.12156863, 0.46666667, 0.70588235, 0.09353617], [0.12156863, 0.46666667, 0.70588235, 0.20722785], [0.12156863, 0.46666667, 0.70588235, 0.25]]), ([('alpha', 0.5), ('depthshade', False)], [[0.12156863, 0.46666667, 0.70588235, 0.5]]), ([('color', 'red'), ('s', 40)], [[1.0, 0.0, 0.0, 0.3741447], [1.0, 0.0, 0.0, 0.8289114], [1.0, 0.0, 0.0, 1.0]]), ([('depthshade_minalpha', 0.6)], [[0.12156863, 0.46666667, 0.70588235, 0.6], [0.12156863, 0.46666667, 0.70588235, 0.8289114], [0.12156863, 0.46666667, 0.70588235, 1.0]]), ([('c', 'k'), ('marker', '^')], [[0.0, 0.0, 0.0, 0.3741447], [0.0, 0.0, 0.0, 0.8289114], [0.0, 0.0, 0.0, 1.0]])]\nscatter zdir [('x', [[4.0, 5.0], [0.0, 1.0], [2.0, 3.0]], [[0.0, 2.0], [1.0, 3.0]], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [3.9270833333, 5.0729166667]]), ('y', [[0.0, 1.0], [4.0, 5.0], [2.0, 3.0]], [[0.0, 2.0], [1.0, 3.0]], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [3.9270833333, 5.0729166667]]), ('z', [[0.0, 1.0], [2.0, 3.0], [4.0, 5.0]], [[0.0, 2.0], [1.0, 3.0]], [[-0.0729166667, 1.0729166667], [1.9270833333, 3.0729166667], [3.9270833333, 5.0729166667]]), ('scalar zs', [[0.0, 1.0, 2.0], [2.0, 3.0, 4.0], [7.0, 7.0, 7.0]], [[-0.1458333333, 2.1458333333], [1.8541666667, 4.1458333333], [6.5989583333, 7.4010416667]])]\nscatter nonfinite ([[0.0, 0.0], [3.0, 3.0]], [[0.0, 3.0], [0.0, 3.0], [0.0, 3.0]], [1.0, 4.0], [[-0.21875, 3.21875], [-0.21875, 3.21875], [-0.21875, 3.21875]])\nscatter then cla (0.05, 0.0, [[-0.0208333333, 1.0208333333], [-0.0208333333, 1.0208333333], [-0.0208333333, 1.0208333333]])\n_offsets3d set ([[0.02025935, -0.03780446], [-0.02702703, -0.02340609], [-0.07215045, -0.00966633]], [[-0.1458333333, 2.1458333333], [-0.1458333333, 2.1458333333], [-0.1458333333, 2.1458333333]])\nlegend ['surface', 'line', 'points']\nzorder ([1, 1, 1, 2, 2], [4.5, 3.5, 2.5, 2, 5.5], [[-1.1458333333, 1.1458333333], [-1.1458333333, 1.1458333333], [-1.3645833333, 4.3645833333]])\nlab helix ('Path3DCollection', ['Line3D'], [[-1.1874423167, 1.7582533613], [-1.1874494342, 1.758253845], [-0.7291666667, 10.7291666667]], [[1.0, 0.0, 0.0, 0.77930198], [1.0, 0.0, 0.0, 1.0]], [40.0], [[-0.01557048, -0.0287608], [0.06875856, -0.01694281]])\nlab lorenz ([[-20.9049004835, 23.200602951], [-27.6447368632, 31.8896451347], [-0.1830933528, 51.6097468892]], 0.5, 10001, [-8.97189888, -5.21669905, 31.78642338], True)\nlab surface and scatter ([[-2.2916666667, 2.2916666667], [-2.2916666667, 2.2916666667], [-0.0725567432, 1.0728922059]], 3.5, 2.5, 15, [[1.0, 0.0, 0.0, 0.36853601], [1.0, 0.0, 0.0, 0.48957882], [1.0, 0.0, 0.0, 0.4991345]], [0.36853601, 0.48957882, 0.4991345, 0.56168421, 0.5685335, 0.65113503, 0.72308486, 0.73809444, 0.74826287, 0.77688861, 0.83517326, 0.84753694, 0.88912997, 0.89305475, 1.0])\nfurther lines (2, [[0.0, 2.0, 1.0], [1.0, 0.0, 2.0], [1.0, 0.0, 2.0]])\nset_data then set_3d_properties ([[0.0, 1.0, 2.0], [0.0, 2.0, 1.0], [1.0, 0.0, 2.0]], [[0.0, 1.0, 2.0], [1.0, 0.0, 2.0], [0.0, 2.0, 1.0]])\n2-D data once drawn ([-0.07215, 0.024495, 0.047055], [-0.009666, -0.013789, 0.025237], 1)\ninputs copied (0.0, 0.0)\nzorder given ((10, 2.5), 7, 7)\nhidden ((False, False), [1, 2.5])\na color per point ([[0.0, 0.5, 0.0, 0.374145], [1.0, 0.0, 0.0, 0.828911], [0.0, 0.0, 1.0, 1.0]], [[0.0, 1.0, 0.0, 0.374145], [1.0, 0.0, 0.0, 0.828911], [0.0, 0.0, 1.0, 1.0]])\n0-d c [3.0]\nc and color ValueError: Supply a 'c' argument or a 'color' kwarg but not both; they differ but their functionalities overlap.\nalpha out of range ValueError: alpha (1.1) is outside 0-1 range\nget_alpha 0.5\nset_data_3d lengths z ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (3,) + inhomogeneous part.\nset_data_3d lengths y ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (3,) + inhomogeneous part.\ncolor lists [([('color', ['0.2', '0.5', '0.9'])], [[0.2, 0.2, 0.2, 1.0], [0.5, 0.5, 0.5, 1.0]], [[0.5, 0.5, 0.5, 0.374145], [0.2, 0.2, 0.2, 0.828911], [0.9, 0.9, 0.9, 1.0]]), ([('color', ['red', 'green', 'blue'])], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.501961, 0.0, 1.0]], [[0.0, 0.501961, 0.0, 0.374145], [1.0, 0.0, 0.0, 0.828911], [0.0, 0.0, 1.0, 1.0]]), ([('color', ['#ff0000', '#00ff0080', '#0000ff'])], [[1.0, 0.0, 0.0, 1.0], [0.0, 1.0, 0.0, 0.501961]], [[0.0, 1.0, 0.0, 0.187806], [1.0, 0.0, 0.0, 0.828911], [0.0, 0.0, 1.0, 1.0]]), ([('c', ['0.2', '0.5', '0.9'])], [[0.2, 0.2, 0.2, 1.0], [0.5, 0.5, 0.5, 1.0]], [[0.5, 0.5, 0.5, 0.374145], [0.2, 0.2, 0.2, 0.828911], [0.9, 0.9, 0.9, 1.0]]), ([('c', ['red', 'green', 'blue'])], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.501961, 0.0, 1.0]], [[0.0, 0.501961, 0.0, 0.374145], [1.0, 0.0, 0.0, 0.828911], [0.0, 0.0, 1.0, 1.0]]), ([('color', (0.2, 0.5, 0.9))], [[0.2, 0.5, 0.9, 1.0]], [[0.2, 0.5, 0.9, 0.374145], [0.2, 0.5, 0.9, 0.828911], [0.2, 0.5, 0.9, 1.0]]), ([('color', [0.2, 0.5, 0.9, 0.5])], [[0.2, 0.5, 0.9, 0.5]], [[0.2, 0.5, 0.9, 0.187072], [0.2, 0.5, 0.9, 0.414456], [0.2, 0.5, 0.9, 0.5]])]\nclip_on (False, False, False, True, True)\n";

test("Axes3D.plot and Axes3D.scatter as Matplotlib's: artists, getters, limits, zdir, depth shading, draw order, legend", () => {
  assert.equal(run([TEST + "mpl_3d_plot_scatter_cases.py"]), expected);
});

test("a 3-D line and scatter are clipped to the Axes' box, as Matplotlib clips them (points and a line past the limits)", () => {
  // (Matplotlib's SVG of this figure shows only the middle point and the part of the line within the Axes' box)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", "import re\nimport matplotlib.pyplot as plt\nax = plt.figure().add_subplot(projection='3d')\nax.set_xlim(-1, 1); ax.set_ylim(-1, 1); ax.set_zlim(-1, 1); ax.view_init(90, -90)\nax.scatter([-2, 0, 2], [0] * 3, [0] * 3, c='red')\nax.plot([-3, 3], [0, 0], [0, 0])\nsvg = ax.figure._svg()\nprint(len(re.findall(r'<g clip-path=\"url\\(#sbclip\\d+\\)\">(<path d=\"M[^\"]*\" fill=\"none\" stroke=\"#1f77b4\"|<g><circle)', svg)))"], { encoding: "utf8" });
  assert.equal(out, "2\n");
});

test("clip_on=False (the keyword, or set_clip_on(False)) leaves a 3-D scatter or line unclipped, as Matplotlib draws them past the Axes' box; a default one beside them still clipped", () => {
  // (Matplotlib's SVG of this figure shows the red markers and the line outside the Axes' box; get_clip_on of each is
  // pinned against Matplotlib in the clip_on row of the cases file)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", "import matplotlib.pyplot as plt\nax = plt.figure().add_subplot(projection='3d')\nax.set_xlim(-1, 1); ax.set_ylim(-1, 1); ax.set_zlim(-1, 1); ax.view_init(90, -90)\nax.scatter([2], [0], [0], color='red', clip_on=False)\nb = ax.scatter([2], [0.5], [0], color='red'); b.set_clip_on(False)\nln = ax.plot([-3, 3], [0, 0], [0, 0], clip_on=False)[0]; ln.set_data_3d([-3, 3], [0.2, 0.2], [0, 0])\nax.scatter([0], [0], [0], color='green')\nsvg = ax.figure._svg()\nprint(svg.count('<clipPath'), svg.count('clip-path=\"url(#sbclip'), svg.count('fill=\"#ff0000\"'))"], { encoding: "utf8" });
  assert.equal(out, "2 2 2\n");
});

test("a 3-D scatter drawn again from another view: its points where that view puts them, and each point's edge color, width and alpha its own, shaded and in the drawing order, as Matplotlib's", () => {
  // (redrawn: the markers of a figure first drawn from another view are those of a new figure. rows: each marker's fill
  // alpha, stroke color, stroke alpha and width in the drawing order, what Matplotlib 3.11.1's SVG of the same figure has
  // (a mapped scatter's faces' colors and alphas). edges: get_edgecolor once drawn, as Matplotlib's. A point of a negative size isn't
  // drawn; one negative size with one face color for all the points is a ValueError)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", String.raw`import re
import numpy as np
import matplotlib.pyplot as plt
import matplotlib.colors as mc
def css(v):
    m = re.match(r"rgba\((.*)\)", v)
    r = [float(t) for t in m.group(1).split(",")] if m else [round(255 * c) for c in mc.to_rgba(v)[:3]] + [1.0]
    return tuple(int(c) for c in r[:3]) + (round(r[3], 2),)
def markers(redraw, **kw):
    ax = plt.figure().add_subplot(projection="3d")
    art = ax.scatter([0, 1, 2, 3], [0, 2, 1, 3], [1, 0, 2, 1], **kw)
    if redraw:
        ax.figure._svg()
    ax.view_init(10, 215)
    return art, [dict(re.findall(r'([\w-]+)="([^"]*)"', c)) for c in re.findall(r"<circle [^>]*>", ax.figure._svg())]
kws = dict(plain={}, sizes=dict(s=[10, 20, 30, 40]), edges=dict(edgecolors=["r", "g", "b", "k"], linewidths=[1, 2, 3, 4]),
           mapped=dict(c=[1, 2, 3, 4], alpha=np.array([.2, .4, .6, .8])))
for name, kw in kws.items():
    print(name, "redrawn", len(markers(True, **kw)[1]), markers(True, **kw)[1] == markers(False, **kw)[1])
print("rows", [(css(d["fill"])[3], css(d["stroke"]), float(d["stroke-width"])) for d in markers(True, **kws["edges"])[1]])
print("mapped", [css(d["fill"]) for d in markers(True, **kws["mapped"])[1]])
for kw in (dict(edgecolor="k"), dict(ec="r"), dict(facecolors="r", color="g")):
    print("edges", list(kw), np.round(markers(False, **kw)[0].get_edgecolor(), 2).tolist())
print("negative sizes", len(markers(False, s=[10, -1, 20, 30])[1]), len(markers(False, s=-1)[1]))
try:
    markers(False, s=-1, depthshade=False)
except ValueError:
    print("one negative size, one color: ValueError")
`], { encoding: "utf8" });
  assert.equal(out, [
    "plain redrawn 4 True",
    "sizes redrawn 4 True",
    "edges redrawn 4 True",
    "mapped redrawn 4 True",
    "rows [(0.3, (0, 0, 0, 0.3), 4.0), (0.53, (0, 128, 0, 0.53), 2.0), (0.56, (0, 0, 255, 0.56), 3.0), (1.0, (255, 0, 0, 1.0), 1.0)]",
    "mapped [(253, 231, 37, 0.19), (49, 104, 142, 0.09), (53, 183, 121, 0.2), (68, 1, 84, 0.04)]",
    "edges ['edgecolor'] [[0.0, 0.0, 0.0, 0.3], [0.0, 0.0, 0.0, 0.53], [0.0, 0.0, 0.0, 0.56], [0.0, 0.0, 0.0, 1.0]]",
    "edges ['ec'] [[1.0, 0.0, 0.0, 0.3], [1.0, 0.0, 0.0, 0.53], [1.0, 0.0, 0.0, 0.56], [1.0, 0.0, 0.0, 1.0]]",
    "edges ['facecolors', 'color'] [[0.0, 0.5, 0.0, 0.3], [0.0, 0.5, 0.0, 0.53], [0.0, 0.5, 0.0, 0.56], [0.0, 0.5, 0.0, 1.0]]",
    "negative sizes 3 0",
    "one negative size, one color: ValueError",
  ].join("\n") + "\n");
});
