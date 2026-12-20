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
print(a, a[0], (a * a), a + animate([point((0, 0))] * len(a)))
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
  assert.deepEqual([...out[1].matchAll(/cy="([\d.]+)"/g)].map(m => +m[1]), [470, 317.33, 164.67, 12]);
  assert.match(out[5], /d="M12 470L317 241L622 12"/);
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

test("Sage show draws log and flipped coordinates, array titles, formatted ticks and adjacent panels", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbplot-"));
  try {
    const out = cli("--sage", "--figures", dir, "-c", `
D = line([(1,1),(2,2),(4,4)])
L = line([(1,1),(4,4)])
show(D, scale=("semilogx",2))
show(D, flip_x=True)
show(graphics_array([L]), title="ABC")
show(L, tick_formatter=lambda z,pos:"ABC")
show(L,L)
L.show(xmin=0)
print("range", L.xmin())
L.show(axes_labels=["X","Y"])
print("labels", L.axes_labels())
L.show(figsize=5/2, ticks=1)
show(D, tick_formatter=[None, lambda z,pos:"<y>"])
show(L,L,L,L,L)
show(L,L,nrows=2)
`);
    const svg = (i: number) => readFileSync(join(dir, "figure-" + i + ".svg"), "utf8");
    const xs = (i: number) => /<path d="M([\d.]+) [\d.]+L([\d.]+) [\d.]+L([\d.]+) [\d.]+" fill="none" stroke="blue"/
      .exec(svg(i))!.slice(1).map(Number);
    const [a, b, c] = xs(1);
    assert.ok(a < b && Math.abs((b - a) / (c - a) - 0.5) < 0.001);
    const [u, v, w] = xs(2);
    assert.ok(u > v && v > w);
    assert.match(svg(3), />ABC<\/text>/);
    assert.ok((svg(4).match(/>ABC<\/text>/g) ?? []).length > 1);
    assert.deepEqual(out.match(/^Graphics Array of size .*$/gm), [
      "Graphics Array of size 1 x 1", "Graphics Array of size 1 x 4",
      "Graphics Array of size 2 x 4", "Graphics Array of size 2 x 4",
    ]);
    for (const [i, rows] of [[5, 1], [10, 2], [11, 2]]) {
      const boxes = [...svg(i).matchAll(/class="sb-panel"[^>]*data-box="([^"]+)"/g)].map(m => m[1].split(" ").map(Number));
      assert.equal(boxes.length, rows * 4);
      // Label margins can differ between filled and empty panels.
      boxes.forEach(([x, y], j) => {
        if (j % 4) assert.ok(x > boxes[j - 1][0] + boxes[j - 1][2]);
        if (j >= 4) assert.ok(y > boxes[j - 4][1] + boxes[j - 4][3]);
      });
    }
    assert.match(out, /^range 0\.0$/m);
    assert.match(out, /^labels \('X', 'Y'\)$/m);
    assert.match(svg(7), /data-xr="0.0 4.0"/);
    assert.match(svg(8), /width="250" height="187.5"/);
    assert.match(svg(9), />&lt;y&gt;<\/text>/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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

test("Sage plotting audit checks the filled area, equation stroke, vertex colors and spatial coordinates", () => {
  const out = cli("--sage", "-c", `
y = var('y')
print(plot([x,x^2], (0,1), fill={0:[1]}, color=["red"], plot_points=3, randomize=False, adaptive_recursion=0)._svg())
print(region_plot(x==y,(x,0,1),(y,0,1),bordercol="red",plot_points=7)._svg())
print(Graph([(0,1),(1,2)]).plot(partition=[[0,2],[1]])._svg())
print(Polyhedron(vertices=[[0,0],[1,0],[0,1]]).plot(wireframe=False)._svg())
for g in [circle((0,0,2),1), disk((0,0,2),1,(0,pi)), arrow((0,0,1),(1,2,3))]:
    print([round(float(q[2]),6) for q in g.bounding_box()])
print(animate([x,x^2])._repr_svg_().count('class="sb-frame"'))
`);
  const [fill, eq, graph, face, ...rest] = out.trim().split("\n");
  const [area, first, second] = [...fill.matchAll(/<path d="(M[^"]+)" (?:fill="red"|fill="none" stroke="(?:red|#3ccc00)")/g)]
    .map(m => m[1].slice(1).replace(/Z$/, "").split("L"));
  assert.deepEqual(area, [...second].reverse().concat(first));
  assert.match(eq, /<path d="M[^"]+L[^"]+" fill="none" stroke="red"/);
  assert.equal(graph.match(/fill="#ff0000"/g)?.length, 2);
  assert.equal(graph.match(/fill="#00ffff"/g)?.length, 1);
  assert.match(face, /Z" fill="green"/);
  assert.doesNotMatch(face, /<circle|stroke="blue"/);
  assert.deepEqual(rest, ["[2.0, 2.0]", "[2.0, 2.0]", "[0.98, 3.051382]", "2"]);
});

test("Sage refuses unsupported plotting options by name and admits padded grids against the heap", () => {
  const out = cli("--sage", "-c", `
L = line([(1,1),(4,4)])
for name, f in [
    ("axes_pad", lambda: L.show(axes_pad=1)),
    ("tick_formatter", lambda: L._svg(tick_formatter="latex")),
    ("path", lambda: arrow(path=[(0,0),(1,1)])),
    ("wireframe", lambda: Polyhedron(vertices=[[0,0],[1,0],[0,1]]).plot(wireframe="red"))]:
    try:
        f()
    except NotImplementedError as e:
        print(name, name in str(e))
try:
    graphics_array([L], nrows=10^12)
except MemoryError as e:
    print(type(e).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), ["axes_pad True", "tick_formatter True", "path True", "wireframe True", "SagebrushMemoryError"]);
});

test("Sage tuple palettes reach inline SVG and arrow width reaches the 3D scene", () => {
  const out = cli("--sage", "-c", `
for draw in (plot, polar_plot):
    g = draw([x,x^2], (0,1), color=("red","blue"), plot_points=5, adaptive_recursion=0)
    s = g._repr_svg_()
    print(s.count('stroke="red"'), s.count('stroke="blue"'))
scene = arrow((0,0,0),(1,0,0),width=5)._scene()
print(max(scene["objects"][-1]["pos"][1::3]))
`);
  assert.deepEqual(out.trim().split("\n"), ["1 1", "1 1", "0.3"]);
});

test("Sage animation collection checks the frame budget during iteration and before addition", () => {
  const out = cli("--sage", "-c", `
import _capacity
P = point((0,0))
_capacity.heap_figure = lambda: 4 * 1024 * 2
for f in [lambda: animate(iter([P,P,P])).graphics_array(1),
          lambda: animate([P,P,P]) + animate([P,P,P])]:
    try:
        f()
    except MemoryError as e:
        print(type(e).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), ["SagebrushMemoryError", "SagebrushMemoryError"]);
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

test("Sage filled implicit plots keep the interior independent of the border", () => {
  const [blue, green] = cli("--sage", "-c", `
y = var("y")
for opts in [dict(color="red", cmap="gray"), dict(cmap=["red"], fillcolor="green", linewidth=2)]:
    g = implicit_plot(x-y, (x,1,0), (y,0,1), fill=True, plot_points=7, **opts)
    print(g._svg(axes=False).replace(chr(10), ""))
`).trim().split("\n");
  assert.match(blue, /fill="blue".*fill="none" stroke="red"/);
  assert.match(green, /fill="green".*fill="none" stroke="red" stroke-width="3"/);
});
