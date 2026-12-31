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
  assert.match(lines[1], /^Plot: "T"; line "s" through \d+ points, 1 point; x from 0 to 6\.283/);
  assert.equal(lines[2], "True");
  assert.equal(lines[3], "sin(x^2)/x (x + 1)^2 2*pi");
  const svg = readFileSync(join(dir, "a.svg"), "utf8");
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /role="img" aria-label="Plot: &quot;T&quot;/);
  assert.match(svg, /class="sb-panel" data-xr="0.0 6.28318/);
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
    "b 4",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 10.0, 'step': 2.0, 'value': 4.0, 'ints': True}}",
    "c 0.5",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 1.0, 'step': 0.01, 'value': 0.5, 'ints': False}}",
    "d 0.5",
    "{'x': {'kind': 'slider', 'min': 0.0, 'max': 1.0, 'step': 0.25, 'value': 0.5, 'ints': False}}",
    "e 5",
  ].join("\n") + "\n";
  assert.equal(cli("-c", prog("from ipywidgets import interact")), want);
  // (a stepped slider starts at the middle's step below, 4 for (0, 10, 2), in both, as ipywidgets 8.1.9's; Sage's
  // float slider's step is 0.1)
  const sage = want.replace("'step': 0.01", "'step': 0.1");
  assert.equal(cli("--sage", "-c", prog("")), sage);
});

test("interact: an ipywidgets integer slider passes its exact default past 2^53 (#6169)", () => {
  // (as ipywidgets: an IntSlider's value is an exact int; the page's numbers are doubles, so its unchanged value, sent
  // back as the default's double, is the exact default too, while a moved one is the page's number rounded)
  const out = cli("-c", `from ipywidgets import interact, IntSlider, IntRangeSlider
import _interact
def last(k): return _interact._interacts[max(_interact._interacts)].controls[k]
@interact(n=IntSlider(value=2**53 + 1, min=0, max=2**54))
def f(n): print(repr(n))
c = last('n')
print(c.convert(float(2**53 + 1)), c.convert(9007199254740992), c.convert(1152921504606847000), c.convert(4.6))
@interact(n=IntRangeSlider(value=(2**53 + 1, 2**53 + 3), min=0, max=2**54))
def g(n): print(repr(n))
c = last('n')
print(c.convert([float(2**53 + 1), 9007199254741000]))
@interact(n=IntRangeSlider(value=(2**53 + 1, 2**53 + 3), min=0, max=2**54))
def g2(n): pass
print(last('n').convert([2.4, float(2**53 + 3)]))
@interact(n=2**53 + 1)
def h(n): print(repr(n))
@interact(n=-2**53 - 1)
def h2(n): print(repr(n))
@interact(n=(1, 2**54 + 2))
def k(n): print(repr(n))
def m(n=2**53 + 1): print(repr(n))
interact(m, n=(0, 2**54))
@interact(n=IntSlider(value=7, min=0, max=10))
def small(n): print(repr(n))
print(last('n').convert(3.0), last('n').convert(7))
@interact(x=(0.0, 1.0))
def fl(x=0.3): print(repr(x))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "9007199254740993",
    "9007199254740993 9007199254740993 1152921504606846976 5",
    "(9007199254740993, 9007199254740995)",
    "(9007199254740993, 9007199254741000)",
    "(2, 9007199254740995)",
    "9007199254740993",
    "-9007199254740993",
    "9007199254740993",
    "9007199254740993",
    "7",
    "3 7",
    "0.3",
  ]);
});

test("interact: an ipywidgets slider past 2^53 as the page draws and moves it, and its ends, steps and types as ipywidgets 8.1.9's (#6169)", () => {
  // (the page sends every control's value on each change: an untouched slider's is its default's double, or that on
  // the slider's steps, as the browser draws it (a range's other end always so); once moved, the page's number is the
  // value, even back where it started; N = 2^53)
  const out = cli("-c", `from ipywidgets import interact, IntSlider, IntRangeSlider, FloatRangeSlider
import _interact
from decimal import Decimal
N = 2**53
def f(**kw): print(*(repr(kw[k]) for k in sorted(kw)))
def edit(**values): _interact._interacts[max(_interact._interacts)].run(values)
interact(f, n=IntSlider(value=N + 1, min=0, max=2 * N, step=8))
edit(n=N + 8); edit(n=N)
interact(f, c=True, n=IntSlider(value=N + 3, min=0, max=2 * N, step=8))
edit(c=False, n=N + 8); edit(c=True, n=N + 8); edit(c=True, n=N + 16); edit(c=True, n=N + 8)
interact(f, n=IntRangeSlider(value=(N + 3, N + 11), min=0, max=2 * N, step=8))
edit(n=[N + 8, N + 24]); edit(n=[N + 8, N + 16])
interact(f, n=IntRangeSlider(value=(N - 2, N + 1), min=0, max=N))
interact(f, n=IntRangeSlider(value=(-5, 20), min=0, max=10))
interact(f, n=FloatRangeSlider(value=(N + 1, N + 3), min=0, max=2 * N, step=1))
interact(f, n=FloatRangeSlider())
interact(f, n=IntRangeSlider(value=(N + 1, N + 3), min=0, max=2 * N, step=1.5))
interact(f, n=IntRangeSlider(value=(Decimal(N + 1), Decimal(N + 3)), min=0, max=2 * N))
interact(f, n=(N, N + 2, 2))
interact(f, n=(0, 9, 2))
interact(f, n=(-5, 4, 3))
interact(f, n=IntRangeSlider(value=(5, 7), min=0, max=16, step=4))
edit(n=[4, 4]); edit(n=[4, 8])
interact(f, n=IntRangeSlider(value=("2", "4"), min=0, max=10))
interact(f, n=FloatRangeSlider(value=("2.5", "4.5"), min=0, max=10, step=0.5))
M = 2**56
interact(f, c=True, n=IntSlider(value=M - 31, min=0, max=2 * M, step=64))
edit(c=False, n=72057594037927870)
`);
  const N = 2n ** 53n, s = (k: bigint) => String(N + k);
  assert.deepEqual(out.trim().split("\n"), [
    s(1n), s(8n), s(0n),
    "True " + s(3n), "False " + s(3n), "True " + s(3n), "True " + s(16n), "True " + s(8n),
    `(${s(3n)}, ${s(11n)})`, `(${s(3n)}, ${s(24n)})`, `(${s(3n)}, ${s(16n)})`,
    `(${s(-2n)}, ${s(0n)})`,
    "(0, 10)",
    "(9007199254740992.0, 9007199254740996.0)",
    "(25.0, 75.0)",
    `(${s(1n)}, ${s(3n)})`,
    `(${s(1n)}, ${s(3n)})`,
    s(0n),
    "4",
    "-2",
    // (a range of step 4 drawn at (4, 8), its upper end moved down to 4: the page's (4, 4), never (5, 4))
    "(5, 7)", "(4, 4)", "(4, 8)",
    // (strings made numbers, as ipywidgets' CInt and CFloat)
    "(2, 4)", "(2.5, 4.5)",
    // (2^56 - 31: the page writes its double, 2^56 - 32, as 72057594037927900, and the browser puts that on a step of
    // 64 at 2^56 - 64, which JavaScript writes 72057594037927870: still the untouched slider's exact default)
    "True 72057594037927905", "False 72057594037927905",
  ]);
});

test("Sage expression animations draw all curves with the animation's domain and common limits", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbplot-"));
  try {
    const out = cli("--sage", "--figures", dir, "-c", `
a = animate([[x, x^k] for k in (2,3)], xmin=-2, xmax=3, ymin=-1, ymax=4, figsize=[5,3],
            plot_points=6, adaptive_recursion=0, randomize=False)
a.show()
a.save('${dir}/saved.svg')
`);
    assert.match(out, /^Animation with 2 frames\n/);
    for (const name of ["saved.svg", "figure-1.svg"]) {
      const svg = readFileSync(join(dir, name), "utf8");
      assert.match(svg, /width="500" height="300"/);
      assert.equal(svg.match(/class="sb-frame"/g)?.length, 2);
      assert.equal(svg.match(/data-xr="-2.0 3.0" data-yr="-1.0 4.0"/g)?.length, 2);
      assert.match(svg, /first frame: Plot: line through 6 points, line through 6 points/);
      assert.match(svg, /last frame: Plot: line through 6 points, line through 6 points/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
  assert.match(html, /<script type="application\/json" class="sb3d-scene">\{"version":1,/);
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
# above vmax refused when it is drawn, as matplotlib does; and pyplot's imshow (the shared lookup) likewise
print(cells(matrix_plot(matrix(ZZ, 2, 3))), cells(matrix_plot([[5, 5]], cmap='viridis')))
try:
    matrix_plot(M, vmin=5, vmax=1)._svg()
except ValueError as e:
    print(e)
# a list of colors (a ListedColormap in Sage): the cells have these colors
print(cells(matrix_plot([[0, 1]], cmap=['red', 'blue'])))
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
  assert.equal(lines[16], "[[(255, 0, 0, 255), (0, 0, 255, 255)]]");
  // (matplotlib's Normalize(2, 2): every value 0, Greys' first color)
  assert.equal(lines[17], "[[(255, 255, 255, 255), (255, 255, 255, 255)]]");
  assert.equal(lines[18], "[[(68, 1, 84, 255), (68, 1, 84, 255)], [(68, 1, 84, 255), (68, 1, 84, 255)]]");
  assert.equal(lines[19], "True True [0.0, 1.0, 2.0, 3.0] [0.0, 1.0, 2.0] False");
  assert.equal(lines[20], "False False [0.0, 1.0, 2.0, 3.0] [0.0, 1.0, 2.0] True");
});

// rewritten from public sources: matplotlib's colorbar documentation and Sage's manual page on graphics arrays and
// insets; the layout and the refusals are ours (design/sage-deviations/plotting.md)
test("matrix_plot colorbars: beside a picture, with an overlay, in an array, two of them; refusals in words", () => {
  const out = cli("--sage", "-c", `
from matplotlib.colors import BoundaryNorm, Normalize
V = [[0, 1, 2]]
def bars(g):
    panels, size = g._panels()
    return [(len(p.primitives[0].bar.fields), [t for _, t in p.marks]) for p, _ in panels[1:]], size
one, size = bars(matrix_plot(V, colorbar=True, cmap=['red', 'green', 'blue']))
two, size2 = bars(matrix_plot(V, colorbar=True) + matrix_plot(V, colorbar=True, norm=BoundaryNorm([0, 1, 2], int(2))))
print(one, len(two), size2[0] > size[0], size[1] >= 300)
g = matrix_plot(V, colorbar=True)
ends = lambda g: [(p.primitives[0].bar.scale.lo, p.primitives[0].bar.scale.hi) for p, _ in g._panels()[0][1:]]
print(bars(g) == bars(g + point((1, 0))), ends(g + point((40, 40))))
# every place lies on the figure, and no two of them overlap
def apart(g):
    boxes = [b for _, b in g._panels()[0]]
    inside = all(x >= 0 and y >= 0 and x + w <= 1 + 1e-9 and y + h <= 1 + 1e-9 for x, y, w, h in boxes)
    return inside and all(a[0] + a[2] <= b[0] + 1e-9 or b[0] + b[2] <= a[0] + 1e-9 or a[1] + a[3] <= b[1] + 1e-9 or b[1] + b[3] <= a[1] + 1e-9
                          for i, a in enumerate(boxes) for b in boxes[:i])
for o in ({}, {'colorbar_orientation': 'horizontal'}, {'colorbar_options': {'shrink': 0.5, 'extend': 'both', 'label': 'height'}}):
    h = matrix_plot(V, colorbar=True, **o)
    print(apart(h), apart(h + h), apart(h + matrix_plot(V, colorbar=True)))
s = graphics_array([g, g + point((0, 0)), plot(x)])._svg()
print(s.count('<image'), s.count('class="sb-panel"'))
s = matrix_plot(V, colorbar=True, colorbar_options={'extend': 'both', 'label': 'height', 'ticks': [0, 2]})._svg()
print('height' in s, '>1.00<' in s)
class Falling(Normalize):
    def __call__(self, v, clip=None):
        return 1 - Normalize.__call__(self, v, clip)
for o in ({'norm': 'symlog'}, {'norm': 'logit'}, {'norm': Falling(0, 2), 'colorbar': True}, {'colorbar': True, 'colorbar_options': {'aspect': 5}},
          {'colorbar': True, 'colorbar_options': {'foo': 5}}, {'norm': 'nonorm'}, {'cmap': 5}, {'cmap': 'nomap'}, {'cmap': ['nocolor']},
          {'norm': Normalize(0, 1), 'vmin': 0}, {'vmin': 2, 'vmax': 1, 'colorbar': True}):
    try:
        matrix_plot(V, **o)._svg()
        print("drawn", o)
    except Exception as e:
        print(type(e).__name__, str(e)[:60])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(3, ['0.00', '0.25', '0.50', '0.75', '1.00', '1.25', '1.50', '1.75', '2.00'])] 2 True True",
    "True [(0.0, 2.0)]",
    "True True True",
    "True True True",
    "True True True",
    "4 5",
    "True False",
    "NotImplementedError matrix_plot does not support norm='symlog': give 'linear', '",
    "NotImplementedError matrix_plot does not support norm='logit': give 'linear', 'l",
    "NotImplementedError a colorbar needs a norm that rises from 0 to 1 without a jum",
    "NotImplementedError colorbar_options=dict(aspect=...) is not supported",
    "TypeError Colorbar.__init__() got an unexpected keyword argument 'foo'",
    "ValueError Invalid norm str name; the following values are supported: l",
    "TypeError cmap must be the name of a colormap, a list of colors or a m",
    'RuntimeError Color map nomap not known (type "import matplotlib; list(mat',
    "ValueError unknown color 'nocolor'",
    "ValueError Passing a Normalize instance simultaneously with vmin/vmax i",
    "ValueError minvalue must be less than or equal to maxvalue",
  ]);
});

test("a colorbar's small ticks, its offset text and a matrix picture's column numbers are drawn and have their room", () => {
  // (the plain panel of _graphics draws none of the small ticks, and leaves the numbers above no room: these are sage_plot_fields' own)
  const out = cli("--sage", "-c", `
import re, sys
V = [[1, 2, 5], [10, 40, 90]]
def tag(t):
    return float(re.search(r' x="([^"]+)"', t)[1]), float(re.search(r' y="([^"]+)"', t)[1])
for way, small in (('vertical', 'h2.3'), ('horizontal', 'v2.3')):
    s = matrix_plot(V, norm='log', colorbar=True, colorbar_orientation=way)._svg()
    marks = re.findall(r'M([0-9.]+) ([0-9.]+)' + small, s)
    print(way, len(marks), len({m[1 if way == 'vertical' else 0] for m in marks}), len({m[0 if way == 'vertical' else 1] for m in marks}))
    # their labels, where there is less than a decade
    s = matrix_plot([[2, 3, 7]], norm='log', colorbar=True, colorbar_orientation=way)._svg()
    print(re.findall(r'>([0-9])×10<', s))
    # the offset text on the figure, above an upright bar or below a lying one
    s = matrix_plot([[1000000, 1000001, 1000002]], colorbar=True, colorbar_orientation=way)._svg()
    t = re.findall(r'<text[^>]*>[^<]*1e6[^<]*</text>', s)
    w, h = [float(v) for v in re.search(r'viewBox="0 0 ([0-9.]+) ([0-9.]+)"', s).groups()]
    left, top, wide, high = [float(v) for v in re.findall(r'data-box="([^"]+)"', s)[1].split()]
    print(len(t), all(0 < tag(u)[0] <= w and 0 < tag(u)[1] <= h for u in t),
          [tag(u)[1] < top if way == 'vertical' else tag(u)[1] > top + high for u in t])
for size in (6, 10, 20):
    s = matrix_plot(V, fontsize=size, title='TT')._svg()
    top = float(re.search(r'data-box="[0-9.]+ ([0-9.]+)', s)[1])
    texts = {re.sub('<[^>]*>', '', t): tag(t)[1] for t in re.findall(r'<text.*?</text>', s)}
    em = size * 100 / 72
    # number 2 names a column only: above the plot area and on the figure, the title above the numbers
    print(size, em * 0.9 < texts['2'] < top, texts['TT'] < texts['2'] - 0.9 * em, texts['TT'] > 0)
print([m for m in sys.modules if m.split('.')[0] == 'matplotlib'])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "vertical 16 16 1", // 2, ..., 9, 20, ..., 90
    "['2', '3', '4', '6']",
    "1 True [True]",
    "horizontal 16 16 1",
    "['2', '3', '4', '6']",
    "1 True [True]",
    "6 True True True",
    "10 True True True",
    "20 True True True",
    "[]",
  ]);
});

test("poles are found beside a sample as well as between two; a jump, a steep line and a corner are none", () => {
  const out = cli("--sage", "-c", `
import math
wrong = []
for i in (9, 25):
    for k in (0, 1, -1, 2, -30, 3000, 10**7):
        c = -4 + 8*i/39.0
        c += k*math.ulp(c)
        for g, pieces in ((lambda t: 1/(t-c), 2), (lambda t: 1/(t-c)^2, 2), (lambda t: 1.0 if t > c else -1.0, 1), (lambda t: 1e6*(t-c), 1), (lambda t: abs(t-c), 1)):
            n = len(plot(g, (-4, 4), detect_poles=True, randomize=False, plot_points=40))
            if n != pieces:
                wrong.append((i, k, pieces, n))
print(wrong)
# each branch stays on its side of the pole: no step from one side to the other, no sample at the pole itself
for f, lo, hi in ((tan(x), 0, pi), (1/cos(x), 0, pi), (cot(x), -pi/2, pi/2), (1/x, -1, 1), (lambda t: 1/(t-1), -4, 4), (lambda t: 1/(t-1)^2, -4, 4), (sec(x), 0, 2*pi)):
    G = plot(f, (lo, hi), detect_poles=True, randomize=False)
    print([("-" if p.ydata[0] < 0 else "+") + ("-" if p.ydata[-1] < 0 else "+") for p in G], all(abs(y) < 1e6 for p in G for y in p.ydata),
          max(sum(1 for u, v in zip(p.ydata, p.ydata[1:]) if u*v < 0 and abs(u - v) > 10) for p in G))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[]",
    "['++', '--'] True 0",
    "['++', '--'] True 0",
    "['--', '++'] True 0",
    "['--', '++'] True 0",
    "['--', '++'] True 0",
    "['++', '++'] True 0",
    "['++', '--', '++'] True 0",
  ]);
});

test("a colorbar of a norm that clips has only the ticks inside its scale, not those outside at its ends", () => {
  const out = cli("--sage", "-c", `
import re
import numpy as np
from matplotlib.colors import Normalize, LogNorm
class Own:
    vmin = vmax = None
    def autoscale_None(self, A):
        self.vmin, self.vmax = float(A.min()), float(A.max())
    def __call__(self, A):
        if self.vmin is None:
            self.autoscale_None(A)
        return np.clip((A - self.vmin)/(self.vmax - self.vmin), 0, 1)
def bar(rows, norm, **o):
    svg = matrix_plot(rows, norm=norm, colorbar=True, ticks=[[], []], **o)._svg()
    print([re.sub("<[^>]*>|\\u200b", "", t) for t in re.findall(r"<text[^>]*>(.*?)</text>", svg)])
for c in (False, True):
    bar([[12, 30, 48]], Normalize(clip=c))
    bar([[2, 10, 50]], LogNorm(clip=c))
    bar([[12, 30, 48]], Normalize(clip=c), colorbar_options={"ticks": [0, 12, 20, 48, 60]})
bar([[12, 30, 48]], Own())
`);
  // (the ticks between the limits of the bar's axis are those of Sage 10.10's figure; which small ones have a label is
  // matplotlib 3.11's rule, the same without clip)
  const three = ["['15', '20', '25', '30', '35', '40', '45']", "['101', '2×100', '3×100', '4×100', '6×100', '2×101', '3×101', '4×101']", "['12', '20', '48']"];
  assert.deepEqual(out.trim().split("\n"), [...three, ...three, three[0]]);
});

test("graphics_array: memory is asked for by its rows as well as its cells; multi_graphics places and draws insets", () => {
  const out = cli("--sage", "-c", `
import _capacity
g = point((0, 0))
real = _capacity.heap_figure
def ask(**o):
    try:
        return repr(graphics_array([g], **o))
    except MemoryError as e:
        return type(e).__name__
_capacity.heap_figure = lambda: 4 * 4 * 256
print(ask(nrows=50), ask(ncols=50), ask(nrows=2, ncols=50), ask(nrows=2, ncols=2))
_capacity.heap_figure = real
print(ask(nrows=10**15), ask(ncols=10**15))
import re
def panels(p):
    return [[float(v) for v in b.split()] for b in re.findall(r'data-box="([^"]*)"', p._svg())]
red = circle((0, 0), 1, color='red')
m = multi_graphics([plot(x, (x, 0, 1)), (red, (0.2, 0.55, 0.3, 0.3))])
a, b = panels(m)
print(a, b)
s = m._svg()
print(s.count('fill="white"'), multi_graphics([plot(x), (circle((0, 0), 1, transparent=True), (0.2, 0.5, 0.3, 0.3))])._svg().count('fill="white"'))
k = panels(graphics_array([plot(x), plot(x^2)]).inset(red))
print(len(k), k[2][0] > k[1][0])
print(len(panels(graphics_array([g, g, g], ncols=2))), len(panels(graphics_array([matrix_plot([[0, 1]], colorbar=True), g]))))
for f in (lambda: graphics_array([g, 1]), lambda: graphics_array([g, g]).__setitem__(slice(0, 1), [1]), lambda: graphics_array([g]).__setitem__(0, 1), lambda: multi_graphics([g]).append(1), lambda: graphics_array([g]).save('a.png', foo=1)):
    try:
        f()
    except TypeError as e:
        print(e)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "SagebrushMemoryError SagebrushMemoryError SagebrushMemoryError Graphics Array of size 2 x 2",
    "SagebrushMemoryError SagebrushMemoryError",
    // (0.125, 0.11, 0.775, 0.77) and (0.2, 0.55, 0.3, 0.3) of a canvas of 640 by 480, the circle's box square in the middle of its own
    "[80.0, 57.6, 496.0, 369.6] [152.0, 72.0, 144.0, 144.0]",
    "1 0",
    "3 True",
    "3 3",
    "every element of array must be a Graphics object",
    "every element of array must be a Graphics object",
    "every element of array must be a Graphics object",
    "a Graphics object is expected, not 1",
    "Graphics.matplotlib() got an unexpected keyword argument 'foo'",
  ]);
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
  assert.match(lines[0], /^Plot: contour plot of x\^2 - y\^2 with 7 levels, .*; x from -2 to 2, y from -2 to 2$/);
  assert.match(lines[1], /^Plot: density plot of sin\(x\*y\), from -0\.99\d+ to 0\.99\d+; x from -3 to 3, y from -3 to 3$/);
  assert.match(lines[2], /^Plot: line through \d+ points; x from -2 to 2, y from -2 to 2$/);
  assert.match(lines[3], /^Plot: region where x\^2 \+ y\^2 < 1; x from -2 to 2, y from -2 to 2$/);
  assert.match(lines[4], /^Plot: vector field \(-y, x\) at 400 points; x from -2 to 2, y from -2 to 2$/);
  assert.match(lines[5], /^Plot: slope field of y' = x - y at 400 points; x from -3 to 3, y from -3 to 3$/);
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

test("Sage extras: a rotated ellipse, an open elliptical sector and a disk outline", () => {
  const [ellipse, arc, disk] = cli("--sage", "-c", `
for g in [ellipse((0,0),2,1,angle=pi/2,fill=True,facecolor='red',edgecolor='green'),
          arc((0,0),2,1,sector=(0,pi/4),color='red',xmin=0,xmax=2,ymin=0,ymax=2),
          disk((0,1),2,(0,pi/2),fill=False,thickness=2)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.match(ellipse, /data-xr="-1.0 1.0" data-yr="-2.0 2.0"/);
  assert.match(ellipse, /Z" fill="red" stroke="green"/);
  // The 45-degree ray intersects x^2/4 + y^2 = 1 at x = y = 2/sqrt(5).
  const [, left, top, width, height] = /data-box="(\S+) (\S+) (\S+) ([^"]+)"/.exec(arc)!.map(Number);
  const [, x, y] = /L([\d.]+) ([\d.]+)" fill="none" stroke="red"/.exec(arc)!.map(Number);
  assert.ok(Math.abs(x - left - width / Math.sqrt(5)) < 0.01);
  assert.ok(Math.abs(y - top - height * (1 - 1 / Math.sqrt(5))) < 0.01);
  assert.match(disk, /M239.5 231L458.5 231L.*239.5 12Z" fill="none" stroke="blue" stroke-width="3"/);
});

test("Sage extras: histogram bins, bar widths, scatter markers and horizontal steps", () => {
  const [bins, edges, bars, scatter, step, gaps] = cli("--sage", "-c", `
data = [1,1,2,3,5,8]
v = [(0,1),(1,3),(2,2)]
for g in [histogram(data,bins=4), histogram(data,bins=[1,2,4,8]), bar_chart([1,3,2]),
          scatter_plot([(1,4),(2,3),(4,7)]), plot_step_function(v), plot_step_function(v,vertical_lines=False)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  const sizes = (svg: string) => [...svg.matchAll(/<rect [^>]*width="([\d.]+)" height="([\d.]+)" fill=/g)]
    .map(m => [+m[1], +m[2]]);
  assert.deepEqual(sizes(bins), [[152.5, 458], [152.5, 152.67], [152.5, 152.67], [152.5, 152.67]]);
  assert.deepEqual(sizes(edges), [[87.14, 458], [174.29, 458], [348.57, 458]]);
  assert.deepEqual(sizes(bars).map(r => r[1]), [146.79, 440.38, 293.59, 0]);
  assert.equal(scatter.match(/<circle [^>]*r="4.91" fill="#fec7b8" stroke="black"/g)?.length, 3);
  assert.match(step, /d="M12 470L317 470L317 12L622 12L622 241"/);
  assert.deepEqual(gaps.match(/d="M[^"]+"/g), ['d="M12 470L317 470"', 'd="M317 12L622 12"']);
});

test("Sage extras: logarithmic axes and spacing", () => {
  const out = cli("--sage", "-c", `
K = dict(randomize=False,plot_points=3,adaptive_recursion=0)
pts = [(1,1),(10,10),(100,100)]
for g in [list_plot_semilogx(pts),list_plot_semilogy([2,4,8,16],base=2),list_plot_loglog(pts),
          plot_semilogx(x,(x,1,100),**K),plot_semilogy(2^x,(x,0,4),**K),plot_loglog(x^3,(x,1,100),**K)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.deepEqual(out.map(s => [s.includes('data-xlog="1"'), s.includes('data-ylog="1"')]),
    [[true, false], [false, true], [true, true], [true, false], [false, true], [true, true]]);
  assert.match(out[1], /data-yr="1\.0 24\.0"/);
  assert.deepEqual([...out[1].matchAll(/cy="([\d.]+)"/g)].map(m => +m[1]), [370.11, 270.22, 170.32, 70.43]);
  assert.match(out[5], /d="M25\.37 466\.56L317\.64 240\.84L609\.9 15\.11"/);
  const ticks = cli("--sage", "-c", "print(list_plot_semilogy([1,3,9,27],base=3)._svg())");
  assert.deepEqual([...ticks.matchAll(/>3<tspan [^>]*>(\d+)<\/tspan>/g)].map(m => +m[1]), [0, 1, 2, 3]);
  assert.match(cli("--sage", "-c", `
try: histogram([1,2], bins=10^12)
except MemoryError as e: print(type(e).__name__)
`), /SagebrushMemoryError/);
});

test("Sage extras: marker edges, axes fractions, outlines, fill and contour layers", () => {
  const [point, text, polygon, fill, curves, region] = cli("--sage", "-c", `
y = var("y")
for g in [point((1,1),markeredgecolor="red",marker="s"),
          text("hi",(0.25,0.75),axis_coords=True,xmin=0,xmax=100,ymin=0,ymax=100),
          polygon([(0,0),(1,0),(1,1)],fill=False,edgecolor='red'),
          parametric_plot((x,x^2),(x,0,1),fill=True,plot_points=3,adaptive_recursion=0,randomize=False),
          implicit_plot(x*y,(x,-2,2),(y,-2,2),contours=[-1,0,1],plot_points=(17,13),color="red"),
          region_plot(x>y,(x,-2,2),(y,-2,2),bordercol="red",plot_points=7)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.match(point, /<rect [^>]*fill="blue" stroke="red"/);
  assert.match(text, /<text x="164.5" y="126.5"/);
  assert.match(polygon, /Z" fill="none" stroke="blue"/);
  assert.match(fill, /Z" fill="#808080" fill-opacity="0.5".*stroke="blue"/);
  assert.equal(curves.match(/stroke="red"/g)?.length, 3);
  assert.match(region, /fill="blue".*stroke="red"/);
});

test("Sage integer contours preserve the zero set and zero widths suppress strokes", () => {
  const [curves, edges, region, line] = cli("--sage", "-c", `
y = var("y")
X, Y = (x,-2,2), (y,-2,2)
for g in [implicit_plot(x,X,Y,contours=2,plot_points=9),
          implicit_plot(x,X,Y,contours=3,plot_points=9),
          region_plot(x>y,X,Y,plot_points=9,borderwidth=0),
          implicit_plot(x-y,X,Y,plot_points=9,linewidth=0)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  const [, left, , width] = /data-box="(\S+) (\S+) (\S+) /.exec(curves)!.map(Number);
  const xs = (svg: string) => [...svg.matchAll(/<path d="M([\d.]+) [^"]+" fill="none" stroke="blue"/g)]
    .map(m => Math.round((4 * (+m[1] - left) / width - 2) * 100) / 100);
  assert.deepEqual(xs(curves), [-1.5, 0, 1.5]);
  assert.deepEqual(xs(edges), [-2, -1, 0, 1]);
  assert.match(region, /fill="blue"/);
  assert.doesNotMatch(region, /stroke="black"/);
  assert.doesNotMatch(line, /stroke="blue"/);
});

test("Sage sector paths distinguish equal angles, a negative radius and clipped endpoints", () => {
  const [arc, disk, signed, clipped] = cli("--sage", "-c", `
for g in [arc((0,0),2,1,sector=(0,0)),disk((0,0),1,(0,0)),
          disk((0,0),-2,(0,pi)),arc((0,0),2,1,sector=(0,pi/4))]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  const points = (svg: string) => [...svg.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(m => [+m[1], +m[2]]);
  assert.deepEqual(points(arc), [[622, 167.25], [622, 167.25]]);
  assert.deepEqual(points(disk), [[239.5, 231], [458.5, 231], [458.5, 231]]);
  assert.ok(points(signed).some(([, y]) => y > 231));
  assert.ok(points(signed).every(([, y]) => y >= 231));
  assert.match(clipped, /data-xr="1\.41421\d* 2.0" data-yr="0.0 0\.70710\d*"/);
  assert.match(clipped, /clip-path=/);
  assert.ok(points(clipped).at(-1)![0] < 0);
});

test("Sage histogram geometry and named refusals", () => {
  const [cum, narrow, bottom, horizontal, log, aligned, ...errors] = cli("--sage", "-c", `
for opts in [dict(cumulative=True),dict(rwidth=0.5),dict(bottom=1),dict(orientation='horizontal'),
             dict(log=True),dict(range=(0,5),align="left")]:
    print(histogram([1,2,3],bins=2,**opts)._svg(axes=False).replace(chr(10), ""))
for options in [dict(bins='auto'),dict(histtype='step'),dict(stacked=True),dict(hatch='/')]:
    try: histogram([[1,2],[3,4]],**options)
    except NotImplementedError as e: print(e)
`).trim().split("\n");
  assert.match(cum, /data-yr="0 2".*clip-path=.*y="-217" width="305" height="687"/);
  assert.match(narrow, /x="88.25" y="241" width="152.5"/);
  assert.match(bottom, /y="12" width="305" height="229"/);
  assert.match(horizontal, /width="610" height="229"/);
  assert.match(log, /data-ylog="1"/);
  assert.doesNotMatch(log, /height="0" fill=/);
  assert.match(aligned, /data-xr="0.0 5.0".*x="-140.5" y="12" width="305"/);
  assert.deepEqual(errors.map(s => s.split("=").shift()!.split(" ").pop()), ["bins", "histtype", "stacked", "hatch"]);
});

test("Sage log axes omit nonpositive points and label narrow ranges in each base", () => {
  const [narrow, paired, ellipse, ...empty] = cli("--sage", "-c", `
pts = [(5,5),(6,6),(7,7)]
K = dict(randomize=False,plot_points=3,adaptive_recursion=0)
for g in [list_plot_loglog(pts,base=2),list_plot_loglog(pts,base=[2,3]),ellipse((3,4),2,1,scale=("semilogy",2))]:
    print(g._svg().replace(chr(10), ""))
for g in [plot_semilogy(-x,(x,1,2),**K),plot_loglog(-x,(x,1,2),**K),list_plot_semilogy([-2,-1])]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.match(narrow, /data-xr="4.0 8.0" data-yr="4.0 8.0"/);
  assert.deepEqual([...narrow.matchAll(/>2<tspan [^>]*>(\d+)<\/tspan>/g)].map(m => +m[1]), [2, 3, 2, 3]);
  assert.match(paired, /data-xr="4.0 8.0" data-yr="3.0 9.0"/);
  assert.match(ellipse, /data-ylog="1".*>2<tspan/);
  for (const svg of empty) {
    assert.match(svg, /data-ylog="1"/);
    assert.doesNotMatch(svg, /<circle|<path/);
  }
});

test("Sage per-point sizes and colors, implicit colormaps and zero hue", () => {
  const [scatter, contour, ellipse, arc, bars, step] = cli("--sage", "-c", `
y = var("y")
for g in [scatter_plot([(1,2),(2,3)],facecolor=["red","blue"],markersize=[10,20]),
          implicit_plot(x-y,(x,-2,2),(y,-2,2),cmap=["red"],plot_points=9),
          ellipse((0,0),2,1,fill=True,hue=0),arc((0,0),2,1,hue=0,thickness=2),
          bar_chart([1,2],hue=0),plot_step_function([(1,2),(2,1),(3,3)],hue=0,thickness=2)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.match(scatter, /r="2.2" fill="red".*r="3.11" fill="blue"/);
  assert.match(contour, /stroke="red"/);
  for (const svg of [ellipse, bars]) assert.match(svg, /fill="#ff0000"/);
  for (const svg of [arc, step]) assert.match(svg, /stroke="#ff0000" stroke-width="3"/);
});

test("Sage tangent curves, implicit color precedence and discrete contour shades", () => {
  const [ten, twenty, positive, empty, named, listed, levels, gray] = cli("--sage", "-c", `
y = var("y")
X, Y = (x,-2,2), (y,-2,2)
for g in [implicit_plot(-x^2,X,Y,plot_points=10), implicit_plot(-x^2,X,Y,plot_points=20),
          implicit_plot(x^2,X,Y,plot_points=10), implicit_plot(-x^2-1,X,Y,plot_points=10),
          implicit_plot(x,X,Y,plot_points=9,color='red',cmap='gray'),
          implicit_plot(x,X,Y,plot_points=9,color='red',cmap=['blue']),
          contour_plot(x,X,Y,plot_points=9,contours=2,fill=False),
          contour_plot(x,X,Y,plot_points=9,contours=2,fill=False,cmap="gray")]:
    print(g._svg(axes=False,frame=False).replace(chr(10), ""))
`).trim().split("\n");
  for (const [svg, root] of [[ten, 0.330128], [twenty, 0.229264], [positive, 0.330128]] as const) {
    const [, left, top, w, h] = /data-box="(\S+) (\S+) (\S+) ([^"]+)"/.exec(svg)!.map(Number);
    const path = /<path d="([^"]+)" fill="none" stroke="blue"/.exec(svg);
    assert.ok(path, "missing tangent contour");
    const lines = path[1].split("M").slice(1);
    assert.equal(lines.length, 2);
    const xs = lines.map(line => {
      const points = line.split("L").map(pt => pt.split(" ").map(Number));
      const ys = points.map(p => p[1]);
      assert.ok(Math.abs(Math.min(...ys) - top) < 0.02 && Math.abs(Math.max(...ys) - top - h) < 0.02);
      return 4 * (points[0][0] - left) / w - 2;
    }).sort((a, b) => a - b);
    assert.ok(Math.abs(xs[0] + root) < 0.001 && Math.abs(xs[1] - root) < 0.001);
  }
  const strokes = (s: string) => [...s.matchAll(/<path [^>]*stroke="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(strokes(empty), []);
  for (const svg of [named, listed]) assert.deepEqual(strokes(svg), ["red"]);
  assert.deepEqual(strokes(levels), ["#000000", "#808080", "#808080"]);
  assert.deepEqual(strokes(gray), ["#404040", "#808080", "#c0c0c0"]);
});

test("Sage shallow implicit fields fill the sampled rectangle", () => {
  const [quadratic, quartic, positive, boundary, steeper, invalid] = cli("--sage", "-c", `
y = var("y")
X, Y = (x,-1,1), (y,-2,2)
for g in [implicit_plot(-x^2/10,X,Y,plot_points=10),
          implicit_plot(-x^4,(x,-0.2,0.2),(y,-1,1)),
          implicit_plot(x^2/10,X,Y,plot_points=(11,10),color="red"),
          implicit_plot(x^2/9,X,Y,plot_points=10),
          implicit_plot(x^2/8,X,Y,plot_points=10)]:
    print(g._svg(axes=False,frame=False).replace(chr(10), ""))
g = implicit_plot(x,(x,-2,2),Y,color=None,cmap=["red"],plot_points=9)
try: print(g._svg())
except TypeError as e: print(type(e).__name__)
`).trim().split("\n");
  for (const [svg, color] of [[quadratic, "blue"], [quartic, "blue"], [positive, "red"], [boundary, "blue"]]) {
    const [, left, top, w, h] = /data-box="(\S+) (\S+) (\S+) ([^"]+)"/.exec(svg)!.map(Number);
    const path = /<path d="M([^"]+)Z" fill="([^"]+)"/.exec(svg);
    assert.ok(path, "missing filled contour");
    assert.equal(path[2], color);
    const corners = path[1].split("L").map(p => p.split(" ").map(Number));
    assert.equal(corners.length, 4);
    for (const x of [left, left + w]) for (const y of [top, top + h]) {
      assert.ok(corners.some(([a, b]) => Math.abs(a - x) < 0.02 && Math.abs(b - y) < 0.02));
    }
  }
  assert.match(steeper, /<path d="M[^M"]+M[^M"]+" fill="none" stroke="blue"/);
  assert.equal(invalid, "TypeError");
});

test("Sage logarithmic tick labels and positive histogram baselines", () => {
  const [density, joined, narrow, baseline] = cli("--sage", "-c", `
for g in [histogram([1,2,3],bins=2,density=True,log=True),
          list_plot_semilogy([0,2,3,4],plotjoined=True), list_plot_semilogy([0,5,5.2,5.4]),
          histogram([1,2,3],bins=2,log=True,bottom=1)]:
    print(g._svg().replace(chr(10), ""))
`).trim().split("\n");
  const labels = (s: string) => [...s.matchAll(/<text [^>]*text-anchor="end"[^>]*>([^<]+)/g)].map(m => m[1]);
  assert.deepEqual(labels(density), ["0.35", "0.40", "0.45", "0.50", "0.55", "0.60", "0.65"]);
  assert.deepEqual(labels(joined), ["2×10", "3×10", "4×10"]);
  assert.equal(joined.match(/×10<tspan [^>]*>0<\/tspan>/g)?.length, 3);
  assert.deepEqual(labels(narrow), ["5×10", "5.1×10", "5.2×10", "5.3×10", "5.4×10", "5.5×10"]);
  assert.match(baseline, /data-yr="1\.0 2\.04"/);
  assert.deepEqual(labels(baseline), ["1.0", "1.2", "1.4", "1.6", "1.8", "2.0"]);
});

test("Sage histogram transparency and group outlines", () => {
  const [rgba, grouped] = cli("--sage", "-c", `
for g in [histogram([1,1,2],bins=2,color=[(1,0,0,0.5)]),
          histogram([[1,2],[3,4]],bins=2,color=("red","blue"),edgecolor=["green","black"])]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  const paints = (s: string) => [...s.matchAll(/<rect [^>]*fill="([^"]+)" stroke="([^"]+)"/g)].map(m => m.slice(1));
  assert.deepEqual(paints(rgba), [["rgba(255, 0, 0, 0.5)", "black"], ["rgba(255, 0, 0, 0.5)", "black"]]);
  assert.deepEqual(paints(grouped), [["red", "green"], ["red", "green"], ["blue", "black"], ["blue", "black"]]);
});

test("Sage scatter inherited edges and default faces", () => {
  const [green, mixed, squares] = cli("--sage", "-c", `
pts = [(1,1),(2,2)]
for g in [scatter_plot(pts,facecolor="green",edgecolor="face"),
          scatter_plot(pts,facecolor=["red","blue"],edgecolor="face"),
          scatter_plot(pts,marker="s",facecolor=None)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.equal(green.match(/<circle [^>]*fill="green" stroke="green"/g)?.length, 2);
  assert.match(mixed, /fill="red" stroke="red".*fill="blue" stroke="blue"/);
  assert.equal(squares.match(/<rect [^>]*fill="#1f77b4" stroke="black"/g)?.length, 2);
});

test("Sage log powers, nonpositive endpoints and clipped joins", () => {
  const [decimal, binary, lower, upper, joined, across, points] = cli("--sage", "-c", `
for g in [list_plot_semilogy([2,4,8,16]), list_plot_semilogy([5,6,7],base=2,ymin=5,ymax=7),
          list_plot_semilogy([1,2,3],ymin=0), list_plot_semilogx([(1,1),(3,2)],xmax=-1),
          list_plot_semilogy([1,-1,2],plotjoined=True,axes=False),
          list_plot_semilogx([(1,1),(0,2),(2,3)],plotjoined=True,axes=False),
          list_plot_semilogy([1,-1,2],axes=False)]:
    print(g._svg().replace(chr(10), ""))
`).trim().split("\n");
  const labels = (svg: string) => [...svg.matchAll(/>(\d+)<tspan [^>]*>(\d+)<\/tspan>/g)].map(m => m.slice(1));
  assert.deepEqual(labels(decimal), [["10", "0"], ["10", "1"]]);
  assert.deepEqual(labels(binary), [["2", "2"], ["2", "3"]]);
  assert.match(lower, /data-yr="0\.9465508\d* 3\.06"/);
  assert.match(upper, /data-xr="1\.04 3\.1694019\d*"/);
  for (const [svg, axis, edge] of [[joined, 1, 470], [across, 0, 12]] as const) {
    const d = /<path d="([^"]+)" fill="none"/.exec(svg)![1];
    assert.equal(d.replace(/[^ML]/g, ""), "MLML");
    const coords = d.split(/[ML]/).slice(1).map(p => p.split(" ").map(Number));
    assert.equal(coords[1][axis], edge);
    assert.equal(coords[2][axis], edge);
    assert.ok(Math.abs(coords[1][1 - axis] - coords[2][1 - axis]) > 400);
  }
  assert.equal(points.match(/<circle /g)?.length, 2);
});

test("Sage log histogram limits, dataset paints and bar chart viewport", () => {
  const [equal, cum, grouped, single, rgb, bars, constant] = cli("--sage", "-c", `
for g in [histogram([1,1,2,2],bins=2,log=True), histogram([1,2,3],bins=2,cumulative=True,log=True),
          histogram([[1,2],[3,4]],bins=2,color=("red","blue")), histogram([1,2],bins=2,color=["red"]),
          histogram([1,2],bins=2,color=(1,0,0)), bar_chart([2,4]), bar_chart([2,2])]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.match(equal, /data-yr="0\.8912509\d* 2\.04"/);
  assert.match(cum, /data-yr="0\.9465508\d* 2\.04"/);
  const heights = [...equal.matchAll(/<rect [^>]*height="([\d.]+)" fill=/g)].map(m => +m[1]);
  assert.equal(heights.length, 2);
  assert.ok(heights.every(h => h > 445 && h < 458));
  const fills = (s: string) => [...s.matchAll(/<rect [^>]*fill="([^"]+)"/g)].map(m => m[1]);
  assert.match(grouped, /data-xr="0 4.0"/);
  assert.deepEqual(fills(grouped), ["red", "red", "blue", "blue"]);
  assert.deepEqual(fills(single), ["red", "red"]);
  assert.deepEqual(fills(rgb), ["#ff0000", "#ff0000"]);
  assert.match(bars, /data-xr="-0\.04 2\.04" data-yr="1\.96 4\.04".*clip-path=/);
  assert.match(constant, /data-yr="0\.96 3\.04"/);
  const ys = [...bars.matchAll(/<rect [^>]*y="([\d.]+)" [^>]*fill=/g)].map(m => +m[1]);
  assert.deepEqual(ys, [461.19, 20.81]);
});

test("Sage scatter outlines and ellipse stroke width", () => {
  const [pentagon, hexagon, plus, ellipse] = cli("--sage", "-c", `
for m in ("p", "h", "P"):
    g = scatter_plot([(1,1),(2,2)],marker=m,facecolor=["red","blue"],markersize=[10,20])
    print(g._svg(axes=False).replace(chr(10), ""))
print(ellipse((0,0),2,1,thickness=2)._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  for (const [svg, sides] of [[pentagon, 5], [hexagon, 6], [plus, 12]] as const) {
    const shapes = [...svg.matchAll(/<path d="M([^"]+)Z" fill="([^"]+)"/g)];
    assert.deepEqual(shapes.map(m => m[2]), ["red", "blue"]);
    for (const shape of shapes) assert.equal(shape[1].split("L").length, sides);
  }
  assert.match(ellipse, /stroke="blue" stroke-width="3"/);
});

test("Sage renders reversed contours, complex phase images and styled polar curves", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbplot-"));
  try {
    cli("--sage", "-c", `
z = var('z')
g = contour_plot(x+z,(x,1,0),(z,0,1),plot_points=(3,5),contours=[1],fill=False)
g.save('${dir}/contour.svg')
complex_plot(arg(z),(-1,1),(-1,1),plot_points=3).save('${dir}/phase.svg')
p = polar_plot([1,2],(x,0,pi),color=(1,0,0),legend_label="curve",linestyle=['-','--'])
p.save('${dir}/polar.svg')
a = polar_plot([1,2],(x,0,pi),legend_label='automatic',color='automatic',linestyle='automatic')
a.save('${dir}/automatic.svg', axes=False)
`);
    const contour = readFileSync(join(dir, "contour.svg"), "utf8");
    assert.match(contour, /data-xr="0.0 1.0" data-yr="0.0 1.0"/);
    assert.match(contour, /<path d="M[^"]+L[^"]+" fill="none" stroke="#[0-9a-f]{6}"/);
    const phase = readFileSync(join(dir, "phase.svg"), "utf8");
    assert.match(phase, /<image href="data:image\/png;base64,iVBOR/);
    const polar = readFileSync(join(dir, "polar.svg"), "utf8");
    assert.equal(polar.match(/<path [^>]*fill="none" stroke="#ff0000"/g)?.length, 2);
    assert.match(polar, /fill="none" stroke="#ff0000"[^>]*stroke-dasharray=/);
    assert.equal(polar.match(/>curve<\/text>/g)?.length, 2);
    const automatic = readFileSync(join(dir, "automatic.svg"), "utf8");
    assert.doesNotMatch(automatic, />automatic<\/text>/);
    assert.match(automatic, />1<\/text>/);
    assert.match(automatic, />2<\/text>/);
    assert.match(automatic, /fill="none" stroke="#0000cc"/);
    assert.match(automatic, /fill="none" stroke="#3ccc00"[^>]*stroke-dasharray=/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Sage stroke scaling applies once to both the primitive and its legend", () => {
  const svgs = cli("--sage", "-c", `
opts = dict(color="red", thickness=2, legend_label="curve")
for g in [polar_plot(1,(x,0,pi),**opts), ellipse((0,0),2,1,**opts), disk((0,0),1,(0,pi),**opts)]:
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.equal(svgs.length, 3);
  for (const svg of svgs) assert.equal(svg.match(/stroke="red" stroke-width="3"/g)?.length, 2);
});

test("Sage flip_x: the larger x on the left, together with the other options of a picture", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbflip-"));
  try {
    const lines = cli("--sage", "-c", `
G = line([(0, 0), (10, 5)])
def ends(g, **o):
    return [round(float(v), 6) for v in g._panel(**o)[0].ranges(600, 400)[:4]]
print(ends(G))
print(ends(G, flip_x=True))
print(ends(G, flip_y=True))
print(ends(G, flip_x=True, flip_y=True))
print(ends(G, flip_x=False))
print(ends(G, flip_x=True, xmin=-2, xmax=12))
print(ends(G, flip_x=True, aspect_ratio=1))
for scale in ("semilogx", "loglog"):
    H = line([(2, 3), (700, 40)])
    a, b = ends(H, scale=(scale, 2)), ends(H, scale=(scale, 2), flip_x=True)
    print(b == [a[1], a[0], a[2], a[3]], a[0] < a[1])
G.save('${dir}/a.svg', flip_x=True)
G.save('${dir}/b.svg')
print(ends(G))
H = line([(-3, -2), (10, 5)])
H.save('${dir}/c.svg', flip_x=True)
H.save('${dir}/d.svg')
`).trim().split("\n");
    assert.deepEqual(lines, [
      "[0.0, 10.0, 0.0, 5.0]", "[10.0, 0.0, 0.0, 5.0]", "[0.0, 10.0, 5.0, 0.0]", "[10.0, 0.0, 5.0, 0.0]", "[0.0, 10.0, 0.0, 5.0]",
      "[12.0, -2.0, 0.0, 5.0]", "[10.0, 0.0, 0.0, 5.0]", "True True", "True True", "[0.0, 10.0, 0.0, 5.0]",
    ]);
    // the saved files: the line runs from the lower right to the upper left, and from the lower left without the option
    const run = (name: string) => {
      const m = /<path d="M(-?[\d.]+)[ ,](-?[\d.]+)[ ]?L(-?[\d.]+)[ ,](-?[\d.]+)" fill="none"/.exec(readFileSync(join(dir, name), "utf8"));
      assert.ok(m, name);
      const [x0, y0, x1, y1] = m.slice(1).map(Number);
      return [Math.sign(x1 - x0), Math.sign(y1 - y0)];
    };
    assert.deepEqual(run("a.svg"), [-1, -1]);
    assert.deepEqual(run("b.svg"), [1, -1]);
    // the axes: with 0 inside the picture the y axis stands at x = 0, flipped or not; with 0 at the end it is on the left
    const upright = (name: string) => {
      const svg = readFileSync(join(dir, name), "utf8");
      const [left, , width] = /data-box="([^"]+)"/.exec(svg)![1].split(" ").map(Number);
      return (Number(/<path d="M[\d.]+ [\d.]+H[\d.]+M([\d.]+) /.exec(svg)![1]) - left) / width;
    };
    assert.ok(Math.abs(upright("c.svg") - 10 / 13) < 1e-3, String(upright("c.svg")));
    assert.ok(Math.abs(upright("d.svg") - 3 / 13) < 1e-3, String(upright("d.svg")));
    assert.equal(upright("a.svg"), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Sage show(G, H): the pictures side by side in one figure; other values stay on one line", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbshow-"));
  try {
    const text = cli("--sage", "--figures", dir, "-c", `
G = line([(0, 0), (10, 5)])
show(G, circle((0, 0), 1))
show(G, G, G, flip_x=True, figsize=(9, 3))
show(1, 2/3)
show(G)
try:
    show(G, G, no_such_option=1)
except TypeError as e:
    print(e)
`);
    // (the command line names each figure it saves: two rows of pictures, then one picture)
    assert.deepEqual(text.match(/^Graphics .*$/gm), ["Graphics Array of size 1 x 2", "Graphics Array of size 1 x 3",
      "Graphics object consisting of 1 graphics primitive"]);
    assert.match(text, /^1 2\/3$/m);
    assert.match(text, /no_such_option/);
    const files = [...text.matchAll(/^Saved (\S+\.svg)/gm)].map((m) => readFileSync(m[1], "utf8"));
    assert.equal(files.length, 3);
    const xr = (svg: string) => [...svg.matchAll(/class="sb-panel"[^>]*data-xr="([^"]+)"/g)].map((m) => m[1].split(" ").map(Number));
    assert.deepEqual(files.map((f) => xr(f).length), [2, 3, 1]);
    assert.deepEqual(xr(files[0])[0], [0, 10]);
    assert.ok(xr(files[1]).every(([a, b]) => a === 10 && b === 0));
    assert.match(files[1], /^<svg [^>]*width="900" height="300"/);
    // each picture keeps to its own half of the width, the round one (as high as it is wide) in the middle of the height
    const [p, q] = [...files[0].matchAll(/data-box="([^"]+)"/g)].map((m) => m[1].split(" ").map(Number));
    assert.ok(p[0] + p[2] < 320 && q[0] > 320, `${p} | ${q}`);
    assert.ok(Math.abs(p[1] + p[3] / 2 - q[1] - q[3] / 2) < 1 && Math.abs(q[2] - q[3]) < 1, `${p} | ${q}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Sage flip_y: with 0 inside the picture the x axis stays at y = 0, with 0 at the end or outside at the bottom", () => {
  const lines = cli("--sage", "-c", `
import re
def across(g, **o):
    """the x axis's height over the bottom of the picture, and the y axis's place from its left, as parts of the picture"""
    svg = g._svg(**o)
    left, top, w, h = [float(v) for v in re.search('data-box="([^"]+)"', svg).group(1).split()]
    y, x = re.search('<path d="M[0-9.]+ ([0-9.]+)H[0-9.]+M([0-9.]+) ', svg).groups()
    return round((top + h - float(y))/h, 3), round((float(x) - left)/w, 3)
G = line([(-4, -2), (12, 6)])
print(across(G), across(G, flip_y=True), across(G, flip_x=True), across(G, flip_x=True, flip_y=True))
print(across(G, flip_y=True, ymin=-10, ymax=10), across(line([(0, 0), (10, 5)]), flip_y=True), across(line([(1, 1), (10, 5)]), flip_y=True))
# (the label 0 of each axis is left out where the axes cross)
print([len(re.findall('>0</text>', G._svg(flip_x=fx, flip_y=fy))) for fx in (False, True) for fy in (False, True)])
`).trim().split("\n");
  assert.deepEqual(lines, [
    "(0.25, 0.25) (0.75, 0.25) (0.25, 0.75) (0.75, 0.75)",
    "(0.5, 0.25) (0.0, 0.0) (0.0, 0.0)",
    "[0, 0, 0, 0]",
  ]);
});
