import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("Sage plotting: composable Graphics, SVG with a description", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbplot-"));
  const out = cli("--sage", "-c", `
g = plot(sin(x^2), (x, 0, 2*pi), color='red', legend_label='s', title='T') + point((1, 0), size=30)
print(g)
g.save('${dir}/a.svg')
print(g.description())
print(len(plot(lambda t: 1/t, -1, 1)[0].xs) > 200)
print(sin(x^2)/x, (x + 1)^2, 2*pi)
`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "Graphics object consisting of 2 graphics primitives");
  assert.match(lines[1], /^Plot: "T"; line "s" through \d+ points, 1 point; x from -0\.1257 to 6\.409/);
  assert.equal(lines[2], "True");
  assert.equal(lines[3], "sin(x^2)/x (x + 1)^2 2*pi");
  const svg = readFileSync(join(dir, "a.svg"), "utf8");
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /role="img" aria-label="Plot: &quot;T&quot;/);
  assert.match(svg, /class="sb-panel" data-xr="-0\.1256637\d* 6\.40884/);
});

test("Sage show layout, axes and errors match Sage 10.10", () => {
  const out = cli("--sage", "-c", `
import json
import _graphics

def shown(f, *args, **options):
    seen = []
    display = _graphics.host_display

    def capture(obj):
        seen.append(obj._sagebrush_svg_())
        return True

    _graphics.host_display = capture
    try:
        f(*args, **options)
    except Exception as e:
        return [type(e).__name__, str(e)]
    finally:
        _graphics.host_display = display
    return seen

g = line([(0, 0), (1, 1)], color='red')
h = line([(2, 1), (3, 0)], color='blue')
panels = shown(show, g, h)
wrapped = shown(show, g, h, g, h, g)
g.set_axes_range(xmin=-4, ymax=5)
step = line([(0.125, 0), (0.375, 1)])
diag = line([(0, 0), (1, 1)])
print(json.dumps({
    'panels': panels,
    'wrapped': wrapped,
    'saved': shown(g.show, xmin=None, ymax=None, title='MARK'),
    'overridden': shown(g.show, xmin=-2, ymax=3, title='MARK'),
    'endpoint_ticks': shown(step.show, axes_pad=.5, ticks=(.5, None)),
    'valid_ticks': shown(step.show, axes_pad=.5, ticks=(.25, None), frame=True),
    'decimal_boundary': shown(line([(.1, 0), (.3, 1)]).show, axes_pad=0, ticks=(.1, None)),
    'precise_base': shown(line([(1, 1), (9, 2)]).show, axes_pad=0, scale=('semilogx', 2.000000000000004)),
    'short_log': shown(line([(1.1, 1), (3.5, 2)]).show, axes_pad=0, scale=('semilogx', 2)),
    'short_log_y': shown(line([(1, 2.2), (2, 3.5)]).show, axes_pad=0, scale=('semilogy', 2)),
    'short_log_ticks': shown(show, line([(2.2, 1), (3.5, 2)]), axes_pad=0, scale=('semilogx', 2), ticks=(.75, None)),
    'short_log_ticks_y': shown(show, line([(1, 2.2), (2, 3.5)]), axes_pad=0, scale=('semilogy', 2), ticks=(None, .75)),
    'reversed_log': shown(show, line([(1, 1), (5, 2)]), axes_pad=0, scale=('semilogx', 2), xmin=3.5, xmax=2.2),
    'reversed_log_y': shown(show, line([(1, 1), (2, 5)]), axes_pad=0, scale=('semilogy', 2), ymin=3.5, ymax=2.2),
    'reversed_log_ticks_x': shown(show, line([(1, 1), (5, 2)]), axes_pad=0, scale=('semilogx', 2), xmin=3.5, xmax=2.2, ticks=(.75, None)),
    'infinite_vertex': shown(line([(0, 0), (1, 1), (float('inf'), 2)]).show),
    'finite_override': shown(line([(0, 0), (1, 1), (float('inf'), 2)]).show, xmax=3),
    'nan_bound': shown(diag.show, xmin=float('nan')),
    'invalid_scale': shown(diag.show, scale=('invalid', 1)),
    'invalid_base': shown(diag.show, scale=('semilogx', 1)),
}))
`);
  const rows: Record<string, string[]> = JSON.parse(out);
  const panels = rows.panels[0].split('<g class="sb-panel"').slice(1);
  assert.equal(rows.panels.length, 1);
  const colors = (panel: string) => [...panel.matchAll(/stroke="([^"]+)"[^>]*stroke-linejoin="round"/g)].map((m) => m[1]);
  assert.deepEqual(panels.map(colors), [["red"], ["blue"], [], []]);
  assert.match(panels[0], /data-xr="-0\.02 1\.02"/);
  assert.match(panels[1], /data-xr="1\.98 3\.02"/);
  assert.equal(rows.wrapped.length, 1);
  assert.deepEqual(rows.wrapped[0].split('<g class="sb-panel"').slice(1).map(colors),
    [["red"], ["blue"], ["red"], ["blue"], ["red"], [], [], []]);
  assert.match(rows.saved[0], /data-xr="-4\.1 1\.1" data-yr="-0\.1 5\.1"/);
  assert.match(rows.saved[0], />MARK<\/text>/);
  assert.match(rows.overridden[0], /data-xr="-2\.06 1\.06" data-yr="-0\.06 3\.06"/);
  const tickError = ["ValueError", "Expand the range of the independent variable to allow two multiples of your tick locator (option `ticks`)."];
  assert.deepEqual(rows.endpoint_ticks, tickError);
  assert.deepEqual(rows.decimal_boundary, tickError);
  const numericLabels = (svg: string, anchor: string) =>
    [...svg.matchAll(/<text [^>]*text-anchor="(middle|end)"[^>]*>([\d.]+)<\/text>/g)]
      .filter((m) => m[1] === anchor).map((m) => Number(m[2]));
  assert.deepEqual(numericLabels(rows.valid_ticks[0], "middle"), [0, .25, .5]);
  const powers = (svg: string) => [...svg.matchAll(/>([\d.]+)<tspan font-size="70%" dy="-0\.55em">([\d−]+)<\/tspan>/g)]
    .map((m) => [m[1], m[2]]);
  assert.deepEqual(powers(rows.precise_base[0]), ["0", "1", "2", "3"].map((k) => ["2.000000000000004", k]));
  assert.match(rows.short_log[0], /data-xr="1\.0 3\.5"/);
  assert.deepEqual(powers(rows.short_log[0]), [["2", "0"], ["2", "1"]]);
  assert.match(rows.short_log_y[0], /data-yr="2\.0 4\.0"/);
  assert.deepEqual(powers(rows.short_log_y[0]), [["2", "1"], ["2", "2"]]);
  assert.match(rows.short_log_ticks[0], /data-xr="2\.0 4\.0"/);
  assert.deepEqual(numericLabels(rows.short_log_ticks[0], "middle"), [2.25, 3, 3.75]);
  assert.match(rows.short_log_ticks_y[0], /data-yr="2\.0 4\.0"/);
  assert.deepEqual(numericLabels(rows.short_log_ticks_y[0], "end"), [2.25, 3, 3.75]);
  assert.match(rows.reversed_log[0], /data-xr="4\.0 2\.0"/);
  assert.deepEqual(powers(rows.reversed_log[0]), [["2", "1"], ["2", "2"]]);
  assert.match(rows.reversed_log_y[0], /data-yr="4\.0 2\.0"/);
  assert.deepEqual(powers(rows.reversed_log_y[0]), [["2", "1"], ["2", "2"]]);
  assert.deepEqual(rows.reversed_log_ticks_x, tickError);
  const limitError = ["ValueError", "Axis limits cannot be NaN or Inf"];
  assert.deepEqual(rows.infinite_vertex, limitError);
  assert.match(rows.finite_override[0], /data-xr="-0\.06 3\.06"/);
  assert.deepEqual(rows.nan_bound, limitError);
  assert.deepEqual(rows.invalid_scale, ["ValueError", "The scale must be one of 'linear', 'loglog', 'semilogx' or 'semilogy' -- got 'invalid'"]);
  assert.deepEqual(rows.invalid_base, ["ValueError", "The base of the logarithm must be greater than 1"]);
});

test("rendering is deterministic", () => {
  const prog = "import matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [3, 1, 2], 'o-')\nprint(plt.gcf()._repr_svg_())";
  assert.equal(cli("-c", prog), cli("-c", prog));
});

test("matplotlib.pyplot subset", () => {
  const out = cli("-c", `
import matplotlib.pyplot as plt
fig, axs = plt.subplots(1, 2, figsize=(8, 3))
axs[0].bar(['a', 'b'], [3, 5])
axs[1].hist([1, 2, 2, 3, 3, 3], bins=3)
axs[1].set_yscale('log')
print(fig)
print(fig.description())
l, = plt.plot([0, 1], [0, 1], 'r--', label='diag')
print(l.get_label(), type(l).__name__)
`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "<Figure size 800x300 with 2 Axes>");
  assert.match(lines[1], /^Figure with 2 plots: 2 bars; .* \| 3 bars; .*log scale$/);
  assert.equal(lines[2], "diag Line2D");
});

test("show() on the command line writes an SVG file (kept with --figures DIR)", () => {
  const keep = mkdtempSync(join(tmpdir(), "sb-show-"));
  try {
    const out = cli("--figures", keep, "-c", "import matplotlib.pyplot as plt\nplt.plot([1, 4, 9])\nplt.show()");
    const m = /Saved (\S+\.svg) \(Plot: line through 3 points/.exec(out);
    assert.ok(m, out);
    assert.match(readFileSync(m![1], "utf8"), /<svg /);
  } finally {
    rmSync(keep, { recursive: true, force: true });
  }
});

test("interact runs once with its defaults without a notebook", () => {
  const out = cli("--sage", "-c", "@interact\ndef f(n=slider(1, 9, 1, 4), c=['a', 'b'], ok=True, r=(0, 10)):\n    print(n, c, ok, r)");
  assert.equal(out, "4 a True 5\n");
  const out2 = cli("-c", "from ipywidgets import interact\n@interact(k=(0.0, 1.0))\ndef g(k=0.3, n=5):\n    print(k, n)");
  assert.equal(out2, "0.3 5\n");
});

test("interact: a tuple given as a control, and also as the parameter's default, is a slider from its middle", () => {
  // (min, max) and (min, max, step); a tuple of ints is an int slider, as ipywidgets' IntSlider; one of floats a float slider
  const prog = (imp: string) => `${imp}
import _interact
def show(f, **kw):
    interact(f, **kw)
    print({k: _interact._interacts[max(_interact._interacts)].controls[k].spec() for k in kw})
def a(x=(0, 10)): print('a', x)
def b(x=(0, 10, 2)): print('b', x)
def c(x=(0.0, 1.0)): print('c', x)
def d(x=(0.0, 1.0, 0.25)): print('d', x)
show(a, x=(0, 10))
show(b, x=(0, 10, 2))
show(c, x=(0.0, 1.0))
show(d, x=(0.0, 1.0, 0.25))
@interact(x=(1, 9))
def e(x=(1, 9)): print('e', x)
`;
  const want = [
    "a 5",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 10.0, 'step': 1.0, 'value': 5.0, 'ints': True}}",
    "b 5",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 10.0, 'step': 2.0, 'value': 5.0, 'ints': True}}",
    "c 0.5",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 1.0, 'step': 0.01, 'value': 0.5, 'ints': False}}",
    "d 0.5",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 1.0, 'step': 0.25, 'value': 0.5, 'ints': False}}",
    "e 5",
  ].join("\n") + "\n";
  assert.equal(cli("-c", prog("from ipywidgets import interact")), want);
  assert.equal(cli("--sage", "-c", prog("")), want);
});

test("animations: Sage animate and matplotlib FuncAnimation give animated SVG", () => {
  const out = cli("--sage", "-c", `
a = animate([plot(sin(x + k), (x, 0, 2*pi)) for k in srange(0, 2*pi, 0.5)])
print(a, a[0], (a * a), a + point((0, 0)))
s = a._repr_svg_()
print(s.count('class="sb-frame"'), 'data-delay="200"' in s, '@keyframes' in s)
print(a.description()[:40])
`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "Animation with 13 frames Graphics object consisting of 1 graphics primitive Animation with 26 frames Animation with 13 frames");
  assert.equal(lines[1], "13 True True");
  assert.equal(lines[2], "Animation of 13 frames, 0.2 s each; firs");
  const mpl = cli("-c", `
import math
import matplotlib.pyplot as plt
from matplotlib.animation import FuncAnimation
fig, ax = plt.subplots()
line, = ax.plot([], [])
def update(k):
    line.set_data([0, 1, 2], [0, k, 2 * k])
ani = FuncAnimation(fig, update, frames=4, interval=50)
s = ani._repr_svg_()
print(s.count('class="sb-frame"'), 'data-delay="50"' in s)
`);
  assert.equal(mpl, "4 True\n");
});

test("3D graphics: SVG and a scene for the WebGL viewer; .html saves the viewer", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbplot3d-"));
  const out = cli("--sage", "-c", `
y, z = var('y z')
g = plot3d(sin(x*y), (x, -3, 3), (y, -3, 3)) + point3d((0, 0, 1), color='red')
print(g, len(g))
print(g.description())
b = g._repr_mimebundle_()
print(sorted(b))
import json
s = json.loads(b['application/vnd.sagebrush.scene3d+json'])
print(s['objects'][0]['type'], len(s['objects'][0]['idx']) // 3, s['lo'], s['hi'])
h = implicit_plot3d(x^2 + y^2 + z^2 == 1, (x, -1.2, 1.2), (y, -1.2, 1.2), (z, -1.2, 1.2), plot_points=12)
print(h.description())
g.save('${dir}/a.svg'); g.save('${dir}/a.html')
print(g._svg() == g._svg())
`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "Graphics3d Object 2");
  assert.equal(lines[1], "3D plot: surface z = sin(x*y) of 1600 polygons, 1 point; x from -3 to 3; y from -3 to 3; z from -1 to 1");
  assert.equal(lines[2], "['application/vnd.sagebrush.scene3d+json', 'image/svg+xml', 'text/html', 'text/plain']");
  assert.match(lines[3], /^mesh 3200 \[-3\.0, -3\.0, -0\.99\d*\] \[3\.0, 3\.0, 1\.0\]$/);
  assert.match(lines[4], /^3D plot: implicit surface of \d+ polygons; x from -1 to 1/);
  assert.equal(lines[5], "True");
  assert.match(readFileSync(join(dir, "a.svg"), "utf8"), /^<svg [^>]*aria-label="3D plot: surface z = sin\(x\*y\)/);
  const html = readFileSync(join(dir, "a.html"), "utf8");
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /SagebrushViewer3d\.mount\(document\.getElementById\("sb3d-/);
});

test("3D: Platonic solids, translate, rotate and scale", () => {
  const out = cli("--sage", "-c", `
g = icosahedron(color='orange', opacity=0.5).translate((0, 0, 1)) + tetrahedron()
print(g.description())
print([len(s()[0].faces) for s in (tetrahedron, cube, octahedron, dodecahedron, icosahedron)])
print(sorted(set(len(f) for f in dodecahedron()[0].faces)), [round(v, 6) for v in cube(size=2).bounding_box()[1]])
print([round(v, 6) for v in cube().rotateZ(pi/4).scale(1, 1, 3).translate(1, 0, 0).bounding_box()[1]])
import json
s = json.loads(g._repr_mimebundle_()['application/vnd.sagebrush.scene3d+json'])
print([(o['color'], o['opacity'], o.get('flat'), len(o['idx']) // 3) for o in s['objects']])
`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "3D plot: icosahedron of 20 polygons, tetrahedron of 4 polygons; x from -0.8507 to 0.9428; y from -0.8507 to 0.8507; z from -0.3333 to 1.851");
  assert.equal(lines[1], "[4, 6, 8, 12, 20]");
  assert.equal(lines[2], "[5] [1.0, 1.0, 1.0]");
  assert.equal(lines[3], "[1.707107, 0.707107, 1.5]");
  assert.equal(lines[4], "[('#ffa500', 0.5, True, 20), ('#0000ff', 1.0, True, 4)]");
});

test("LaTeX of polynomials and factorizations", () => {
  const out = cli("--sage", "-c", `
R.<x> = QQ[]
print(latex(x^20 - 1/2*x + 3))
print(latex((x^4 - 1).factor()))
print(latex(ModularSymbols(11, 2).hecke_operator(2).charpoly().factor()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "x^{20} - \\frac{1}{2} x + 3",
    // (Sage's: a factor of several terms in plain parentheses)
    "(x - 1) \\cdot (x + 1) \\cdot (x^{2} + 1)",
    "(x - 3) \\cdot (x + 2)^{2}",
  ]);
});

test("matrix_plot: Sage's primitive, options and box, and each cell's color as Sage's matplotlib draws it", () => {
  const out = cli("--sage", "-c", `
import base64, zlib
def cells(g):
    # (the picture's pixels, decoded from its PNG: one pixel a cell, a row a matrix row)
    png = base64.b64decode(g[0]._inner.href.split(",")[1])
    w, h = int.from_bytes(png[16:20], "big"), int.from_bytes(png[20:24], "big")
    i, data = 8, b""
    while i < len(png):
        n, t = int.from_bytes(png[i:i + 4], "big"), png[i + 4:i + 8]
        if t == b"IDAT":
            data += png[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(data)
    return [[tuple(raw[r * (4 * w + 1) + 1 + 4 * c:r * (4 * w + 1) + 5 + 4 * c]) for c in range(w)] for r in range(h)]
M = matrix([[1, 3, 5, 1], [2, 4, 5, 6], [1, 3, 5, 7]])
g = matrix_plot(M)
print(repr(g)); print(repr(g[0])); print(sorted(g[0].options().items())); print(g.get_minmax_data())
print(cells(g))
print(cells(matrix_plot(M, cmap='jet', vmin=0, vmax=10)))
print(cells(matrix_plot([[1, 3, 5, 1], [2, 4, 5, 6], [1, 3, 5, 7]], cmap='viridis')))
print(matrix_plot([[1, 2], [3, 4]]).get_minmax_data(), matrix_plot(M, xrange=(0, 4), yrange=(0, 3)).get_minmax_data())
g = matrix_plot(matrix(ZZ, 0, 0)); print(repr(g[0]), g.get_minmax_data())
for bad in ([1, 2, 3], matrix(CC, 2, 2, [1, I, 2, 3])):
    try:
        matrix_plot(bad)
    except TypeError as e:
        print(e)
s = matrix_plot(M)._svg()
print(s.count('preserveAspectRatio="none"'), '>0<' in s, '>3<' in s, '>2<' in s)
s = matrix_plot(M, cmap='jet', colorbar=True)._svg()
print(s.count('preserveAspectRatio="none"'), '>7<' in s)
print(matrix_plot(M) + point((1, 1), color='red'))
# the orientation: flip_y (the default) inverts the y axis, row 0 at the top, the picture as stored; flip_y=False,
# row 0 at the bottom, the picture drawn flipped; and integer ticks
# constant data (vmin = vmax): the colormap's first color, as matplotlib's Normalize (all white in Greys); vmin
# above vmax refused, as matplotlib does; and pyplot's imshow (the shared lookup) likewise
print(cells(matrix_plot(matrix(ZZ, 2, 3))), cells(matrix_plot([[5, 5]], cmap='viridis')))
try:
    matrix_plot(M, vmin=5, vmax=1)
except ValueError as e:
    print(e)
# a list of colors (a ListedColormap in Sage) is refused, not drawn with another map
try:
    matrix_plot([[0, 1]], cmap=['red', 'blue'])
except NotImplementedError as e:
    print(e)
# explicit equal vmin and vmax: constant too, the first color
print(cells(matrix_plot([[1, 3]], vmin=2, vmax=2)))
import matplotlib.pyplot as plt
class _I:
    pass
im = _I(); im._inner = plt.imshow([[2.0, 2.0], [2.0, 2.0]])._prim
print(cells([im]))
for fy in (True, False):
    P = matrix_plot(M, flip_y=fy)._panel()[0].options
    print(fy, bool(P.get('yinvert')), P.get('xticks'), P.get('yticks'), 'transform="matrix(' in matrix_plot(M, flip_y=fy)._svg())
`);
  const lines = out.trim().split("\n");
  // (Sage 10.9's matrix_plot of the same input, observed; the colors are its matplotlib's cmap(norm(v), bytes=True))
  assert.deepEqual(lines.slice(0, 4), [
    "Graphics object consisting of 1 graphics primitive",
    "MatrixPlot defined by a 3 x 4 data grid",
    "[('cmap', 'Greys'), ('colorbar', False), ('colorbar_options', {'orientation': 'vertical', 'format': None}), ('flip_y', True), ('marker', '.'), ('norm', None), ('subdivision_options', {'boundaries': None, 'style': None}), ('subdivisions', False), ('vmax', None), ('vmin', None)]",
    "{'xmin': -0.5, 'xmax': 3.5, 'ymin': -0.5, 'ymax': 2.5}",
  ]);
  assert.equal(lines[4], "[[(255, 255, 255, 255), (198, 198, 198, 255), (104, 104, 104, 255), (255, 255, 255, 255)], [(232, 232, 232, 255), (149, 149, 149, 255), (104, 104, 104, 255), (51, 51, 51, 255)], [(255, 255, 255, 255), (198, 198, 198, 255), (104, 104, 104, 255), (0, 0, 0, 255)]]");
  assert.equal(lines[5], "[[(0, 0, 241, 255), (0, 176, 255, 255), (124, 255, 121, 255), (0, 0, 241, 255)], [(0, 76, 255, 255), (41, 255, 205, 255), (124, 255, 121, 255), (205, 255, 41, 255)], [(0, 0, 241, 255), (0, 176, 255, 255), (124, 255, 121, 255), (255, 196, 0, 255)]]");
  assert.equal(lines[6], "[[(68, 1, 84, 255), (48, 103, 141, 255), (53, 183, 120, 255), (68, 1, 84, 255)], [(68, 57, 130, 255), (32, 144, 140, 255), (53, 183, 120, 255), (144, 214, 67, 255)], [(68, 1, 84, 255), (48, 103, 141, 255), (53, 183, 120, 255), (253, 231, 36, 255)]]");
  assert.equal(lines[7], "{'xmin': -0.5, 'xmax': 1.5, 'ymin': -0.5, 'ymax': 1.5} {'xmin': 0.0, 'xmax': 4.0, 'ymin': 0.0, 'ymax': 3.0}");
  assert.equal(lines[8], "MatrixPlot defined by a 0 x 0 data grid {'xmin': -1.5, 'xmax': 0.5, 'ymin': -1.5, 'ymax': 0.5}");
  assert.equal(lines[9], "mat must be a Matrix or a two dimensional array");
  assert.equal(lines[10], "unable to convert 1.00000000000000*I to float; use abs() or real_part() as desired");
  // the picture in a frame with integer tick labels (axes=False keeps the frame's ticks), and with colorbar=True a second picture, the bar
  assert.equal(lines[11], "1 True True True");
  assert.equal(lines[12], "2 True");
  assert.equal(lines[13], "Graphics object consisting of 2 graphics primitives");
  assert.equal(lines[14], "[[(255, 255, 255, 255), (255, 255, 255, 255), (255, 255, 255, 255)], [(255, 255, 255, 255), (255, 255, 255, 255), (255, 255, 255, 255)]] [[(68, 1, 84, 255), (68, 1, 84, 255)]]");
  assert.equal(lines[15], "minvalue must be less than or equal to maxvalue");
  assert.equal(lines[16], "matrix_plot's cmap as a list of colors is not implemented in Sagebrush: use a colormap's name");
  // (matplotlib's Normalize(2, 2): every value 0, Greys' first color)
  assert.equal(lines[17], "[[(255, 255, 255, 255), (255, 255, 255, 255)]]");
  assert.equal(lines[18], "[[(68, 1, 84, 255), (68, 1, 84, 255)], [(68, 1, 84, 255), (68, 1, 84, 255)]]");
  assert.equal(lines[19], "True True [0.0, 1.0, 2.0, 3.0] [0.0, 1.0, 2.0] False");
  assert.equal(lines[20], "False False [0.0, 1.0, 2.0, 3.0] [0.0, 1.0, 2.0] True");
});

test("a framed plot with axes=False keeps its tick labels, as Sage draws it", () => {
  const out = cli("--sage", "-c", "s = plot(x, (x, 0, 1), frame=True, axes=False)._svg(); print(s.count('<text') > 4, '>0.4<' in s or '>0.5<' in s)");
  assert.equal(out.trim(), "True True");
});

test("contour, density, implicit, region, vector and slope field plots", () => {
  const out = cli("--sage", "-c", `
y = var('y')
for g in [contour_plot(x^2 - y^2, (x, -2, 2), (y, -2, 2)), density_plot(sin(x*y), (x, -3, 3), (y, -3, 3)),
          implicit_plot(x^2 + y^2 == 1, (x, -2, 2), (y, -2, 2)), region_plot(x^2 + y^2 < 1, (x, -2, 2), (y, -2, 2)),
          plot_vector_field((-y, x), (x, -2, 2), (y, -2, 2)), plot_slope_field(x - y, (x, -3, 3), (y, -3, 3))]:
    print(g.description())
`);
  const lines = out.trim().split("\n");
  // (the ranges padded by Sage's axes_pad, 0.02 of each span each way, as Sage 10.10 shows them)
  assert.match(lines[0], /^Plot: contour plot of x\^2 - y\^2 with 7 levels, .*; x from -2\.08 to 2\.08, y from -2\.08 to 2\.08$/);
  assert.match(lines[1], /^Plot: density plot of sin\(x\*y\), from -0\.99\d+ to 0\.99\d+; x from -3\.12 to 3\.12, y from -3\.12 to 3\.12$/);
  assert.match(lines[2], /^Plot: line through \d+ points; x from -2\.08 to 2\.08, y from -2\.08 to 2\.08$/);
  assert.match(lines[3], /^Plot: region where x\^2 \+ y\^2 < 1; x from -2\.08 to 2\.08, y from -2\.08 to 2\.08$/);
  assert.match(lines[4], /^Plot: vector field \(-y, x\) at 400 points; x from -2\.08 to 2\.08, y from -2\.08 to 2\.08$/);
  assert.match(lines[5], /^Plot: slope field of y' = x - y at 400 points; x from -3\.12 to 3\.12, y from -3\.12 to 3\.12$/);
});

test("an SVG's numbers are printf's two decimals, from integers in Sagebrush's Python (their text the same, tie by tie)", () => {
  const out = cli("-c", `
import random, _graphics as g
random.seed(5)
vals = [k / 1000 for k in range(-30000, 30000)] + [k / 200 + d for k in range(-4000, 4000) for d in (0.0, 1e-9, -1e-9)]
vals += [random.uniform(-1e5, 1e5) for _ in range(20000)] + [random.uniform(-1, 1) for _ in range(20000)]
vals += [0.0, -0.0, 0.005, -0.005, 0.015, 2.675, 1.005, 99999.995, -99999.995, 1e-12, -1e-12, 1e14, -1e14, 1e300, -1e300]
bad = [v for v in vals if g._fmt_int(v) != g._fmt_printf(v)]
print(g._fmt is g._fmt_int, len(vals) > 100000, bad[:3])
`);
  assert.equal(out.trim(), "True True []");
});

test("many points: the pixel marker ',' is one path of whole pixels, and the other markers are _marker's text", () => {
  const out = cli("-c", `
import random, re, _graphics as g
import matplotlib.pyplot as plt
random.seed(2)
xs = [random.random() for _ in range(2000)]
ys = [random.random() for _ in range(2000)]
fig, ax = plt.subplots()
ax.plot(xs, ys, ",k")
s = fig._svg(background=False)
plt.close(fig)
print(s.count('<path transform="scale(1)" fill="#000000" d="M'), s.count("h1v1h-1z"), s.count('width="1" height="1"'))
P = g._Placed(10, 20, 600, 400, 0.0, 1.0, 0.0, 1.0, False, False)
for m in ("o", ".", "s"):
    fast = g._markers(P, xs, ys, m, 3.5, "#1f77b4", 0.5, None, "#000000")
    each = "".join(g._marker(m, *P.map(x, y), 3.5, "#1f77b4", "#000000") for x, y in zip(xs, ys))
    print(m, fast == '<g fill-opacity="0.501961" stroke-opacity="0.501961">' + each + "</g>")
`);
  // (one path, a pixel for each of the 2000 points, and no rect of a pixel; alpha 0.5 as matplotlib's renderer
  // draws it, the byte 128, so 128/255)
  assert.deepEqual(out.trim().split("\n"), ["1 2000 0", "o True", ". True", "s True"]);
});

test("many points: the fast path maps as map() does on log axes and clamps points far outside the limits", () => {
  const out = cli("-c", `
import math, random, _graphics as g
random.seed(3)
lin = [random.uniform(-1e7, 1e7) for _ in range(200)] + [1e7, -1e7, 0.5, 1e12, -1e12]
pos = [10 ** random.uniform(-3, 6) for _ in range(200)] + [1e-9, 1e9, 2.5, 1e300, 0.0, -1.0]
cases = [((0.0, 1.0, 0.0, 1.0, False, False), lin, lin[::-1]),
         ((1.0, 100.0, 0.0, 1.0, True, False), pos, lin[:len(pos)]),
         ((0.0, 1.0, 1e-2, 1e4, False, True), lin[:len(pos)], pos),
         ((1.0, 10.0, 1.0, 10.0, True, True), pos, pos[::-1])]
u = g.pixel_size(1.0)
for lims, xs, ys in cases:
    P = g._Placed(10, 20, 600, 400, *lims)
    each = [P.map(x, y) for x, y in zip(xs, ys)]
    fast = g._markers(P, xs, ys, "o", 3.5, "#1f77b4", None)
    circles = "".join(g._marker("o", p[0], p[1], 3.5, "#1f77b4") for p in each if p is not None)
    pixels = "".join("M%d %dh1v1h-1z" % (math.floor(p[0] + 1e-6), math.floor(p[1] + 1e-6)) for p in each if p is not None)
    print(P.map_all(xs, ys) == each, fast == "<g>" + circles + "</g>",
          ('d="%s"' % pixels) in g._markers(P, xs, ys, ",", 1.0, "#000000", None),
          max(abs(c) for p in each if p is not None for c in p) == 1e5)
g.pixel_size(u)
`);
  // (each: the fast mapping is map()'s, the circles and the pixels are the per-point ones, and some point clamped)
  assert.deepEqual(out.trim().split("\n"), Array(4).fill("True True True True"));
});
