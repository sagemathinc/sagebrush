import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { roundSignificant, formatFixed1Short, percentFormat } from "../src/runtime/format";
import { tuple } from "../src/runtime/object";

// A 3D figure's numbers made natively (src/runtime/plot3d.ts, the builtin module _sbplot3d): a scene's
// coordinates rounded to 5 significant digits and an SVG's to one decimal, the same values and text as
// lib/sage_plot3d.py's Python, float("%.5g" % v) and "%.1f" % v, made for every coordinate before.

const bits = (x: number) => {
  const d = new DataView(new ArrayBuffer(8));
  d.setFloat64(0, x);
  return d.getBigUint64(0);
};
const same = (a: number, b: number) => (a !== a && b !== b) || bits(a) === bits(b);
// (Python's text, from the runtime's exact `%`, which CPython's tests pin)
const g5 = (x: number) => Number(percentFormat("%.5g", tuple([x])).replace("inf", "Infinity"));
const f1 = (x: number) => {
  const s = percentFormat("%.1f", tuple([x])).replace(/\.0$/, "");
  return s === "-0" ? "0" : s;
};

test("roundSignificant(v, 5) is float('%.5g' % v), and formatFixed1Short is sage_plot3d's _f1: CPython's values, ties to even included", () => {
  // (CPython 3.14's float("%.5g" % v): the ties, at 6 digits ending in 5, go to the even digit)
  const pinned: [number, number][] = [
    [123465, 123460], [123475, 123480], [-123465, -123460], [99999.5, 100000], [1.00005, 1.0001], [0.000123465, 0.00012347],
    [5e-324, 5e-324], [-2.2250738585072014e-308, -2.2251e-308], [1.7976931348623157e308, Infinity], [-0, -0], [Infinity, Infinity],
    [-Infinity, -Infinity], [12346.5, 12346], [12347.5, 12348], [1e21 + 2 ** 20, 1e21], [3.14159265, 3.1416],
  ];
  for (const [x, want] of pinned) assert.ok(same(roundSignificant(x, 5), want), `${x}: ${roundSignificant(x, 5)}, not ${want}`);
  assert.ok(Number.isNaN(roundSignificant(NaN, 5)));
  const pinned1: [number, string][] = [
    [0.25, "0.2"], [0.75, "0.8"], [-0.25, "-0.2"], [1.25, "1.2"], [2.5, "2.5"], [0.05, "0.1"], [-0.04, "0"], [-0, "0"], [3, "3"],
    [-3.96, "-4"], [1e21, "1000000000000000000000"], [-1.5e22, "-15000000000000000000000"], [NaN, "nan"], [-Infinity, "-inf"],
  ];
  for (const [x, want] of pinned1) assert.equal(formatFixed1Short(x), want, String(x));
  // (a grid: any bit pattern, values near the ties and the ties themselves, against the exact `%`)
  let s = 0x2545f4914f6cdd1dn;
  const next = () => ((s ^= (s << 13n) & 0xffffffffffffffffn), (s ^= s >> 7n), (s ^= (s << 17n) & 0xffffffffffffffffn), s);
  const d = new DataView(new ArrayBuffer(8));
  const values: number[] = [];
  for (let i = 0; i < 20000; i++) {
    d.setBigUint64(0, next());
    values.push(d.getFloat64(0));
    const n = Number(next() % 900000n) + 100000, k = Number(next() % 40n) - 20;
    values.push(n * 2 ** k, -(n + 0.5) / 4, Number(`${n}5e${k}`), (n % 4000) / 8 - 250);
  }
  let checked = 0;
  for (const x of values) {
    if (x === 0) continue;
    assert.ok(same(roundSignificant(x, 5), g5(x)), `%.5g of ${x}: ${roundSignificant(x, 5)}, not ${g5(x)}`);
    assert.equal(formatFixed1Short(x), f1(x), `%.1f of ${x}`);
    checked++;
  }
  assert.ok(checked > 99000, String(checked));
});

// The figures' bytes, as master made them before the numbers were native (each output's CRC-32 and length: the
// runtime's zlib, where its hashlib's sha256 is Python's, slow): the display bundle, the saved page and SVG, and Jupyter's bundle, inline and as a page.
// (The saved pages: as when they came to state their page policy, and the viewer in them turned by touch on a phone.)
const FIGURES = `
import builtins, math, os, zlib
import sage_plot3d as p3
from sage_plot3d import line3d, point3d, sphere, text3d, plot3d
from _graphics import unshift_text
def h(s):
    # (its SVG's texts with the dominant-baseline their dy stands for, as the pinned master wrote them)
    s = unshift_text(s)
    return "%08x-%d" % (zlib.crc32(s.encode()), len(s))
t = [i / 9 for i in range(600)]
x = [3.25 * math.cos(v) for v in t]; y = [math.sin(2 * v) - 0.25 * v for v in t]; z = [v / 4 for v in t]
x[40] = float("nan"); y[41] = -0.0; z[42] = 5e-324; x[43] = 123465.0; y[44] = 0.25; z[44] = -1e-300
a = line3d(list(zip(x, y, z))[:350], color="blue") + line3d(list(zip(x, y, z))[350:], color="orange")
pts = [(1.25 * i, (i % 7) * 0.75, -0.125 * i) for i in range(60)]
pts[30] = (float("nan"), 0, 0)
b = (line3d(pts, color="red") + point3d([(0.25, -0.75, 1e-310), (12346.5, 0, 2)], size=5) + sphere((0, 0, 1), 0.5)
     + text3d("P", (1, 1, 1)) + plot3d(lambda u, v: u * v / 4, (-2, 2), (-1, 1), plot_points=12))
for name, f in (("lines", a), ("sage", b)):
    m = f._repr_mimebundle_()
    print(name, " ".join("%s=%s" % (k.split("/")[-1], h(m[k])) for k in sorted(m)))
    g = f._scene() if not hasattr(f, "_layout") else f
    g.save(name + ".html"); g.save(name + ".svg")
    print(name, "saved", h(open(name + ".html").read()), h(open(name + ".svg").read()))
    builtins.__sagebrush_jupyter__ = True
    for inline in (10 ** 7, 2000):
        p3.JUPYTER_INLINE = inline
        j = f._repr_mimebundle_()
        pages = sorted(os.listdir(".sagebrush")) if os.path.isdir(".sagebrush") else []
        print(name, "jupyter", " ".join("%s=%s" % (k.split("/")[-1], h(j[k])) for k in sorted(j)),
              [(p, h(open(os.path.join(".sagebrush", p)).read())) for p in pages])
    builtins.__sagebrush_jupyter__ = False
`;

test("a 3D figure's display bundle, saved page and SVG, and Jupyter's bundle and page are master's, byte for byte", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-numbers-"));
  try {
    const env = { ...process.env };
    delete env.COCALC_PROJECT_ID; // (Jupyter's link to a page: the relative one)
    const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", FIGURES], { encoding: "utf8", cwd: dir, env });
    assert.equal(out, EXPECTED);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a display draws the SVG once (the bundle's and the HTML's), and Jupyter's bundle of a big scene whose page is written none", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-numbers-"));
  try {
    const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", `
import builtins, sage_plot3d as p3
drawn = []
draw = p3._render_svg
p3._render_svg = lambda g: drawn.append(1) or draw(g)
f = p3.line3d([(i, i * i % 7, 0.5 * i) for i in range(50)])
m = f._repr_mimebundle_()
print(len(drawn), m["image/svg+xml"] in m["text/html"])
builtins.__sagebrush_jupyter__ = True
p3.JUPYTER_INLINE = 100
for _ in range(2):
    del drawn[:]
    j = f._repr_mimebundle_()
    print(len(drawn), sorted(j))
`], { encoding: "utf8", cwd: dir });
    // (the page written: drawn once, for the page; then the page is there, and nothing is drawn)
    assert.equal(out, "1 True\n1 ['text/html', 'text/plain']\n0 ['text/html', 'text/plain']\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const EXPECTED = [
  "lines vnd.sagebrush.scene3d+json=628976cb-27148 svg+xml=3b16183f-59268 html=e4de684d-184506 plain=5a77a68d-17",
  "lines saved 1399d90f-185311 3b16183f-59268",
  "lines jupyter svg+xml=3b16183f-59268 html=3bff5ee8-184506 plain=5a77a68d-17 []",
  "lines jupyter html=a0c2f4a1-239 plain=5a77a68d-17 [('plot3d-v2-628976cb-6a0c-44136fa355b3678a.html', '5147acf9-185318')]",
  "sage vnd.sagebrush.scene3d+json=b3a1691f-40113 svg+xml=0a7cd29b-73364 html=6b278c19-211567 plain=5a77a68d-17",
  "sage saved 1a0082a0-212372 0a7cd29b-73364",
  "sage jupyter svg+xml=0a7cd29b-73364 html=ecb4aba8-211567 plain=5a77a68d-17 [('plot3d-v2-628976cb-6a0c-44136fa355b3678a.html', '5147acf9-185318')]",
  "sage jupyter html=eb62b19d-239 plain=5a77a68d-17 [('plot3d-v2-628976cb-6a0c-44136fa355b3678a.html', '5147acf9-185318'), ('plot3d-v2-b3a1691f-9cb1-a3ca54a9aff4e1a6.html', '32d0a301-212379')]",
  "",
].join("\n");

test("what stays the Python's: a subclass's _html, a point sequence of its own, tuples and lists mixed, NaN bits, _f1 of a tuple", () => {
  // (each as master gives it: a subclass's _html() is the bundle's HTML; a list subclass's iteration and slicing
  // are its segments' (A, C, B here, not the stored A, B, C); a tuple point then a list point raise as a + b does; a NaN
  // rounds to float("nan")'s bits; "%.1f" % (0.25,) takes the tuple as its arguments)
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", `
import struct
import sage_plot3d as p3
class Branded(p3.Graphics3d):
    def _html(self, *a, **k):
        return "<!-- branded -->" + super()._html(*a, **k)
print(Branded(p3.line3d([(0, 0, 0), (1, 2, 3)])._primitives)._repr_mimebundle_()["text/html"][:16])
class Inst(p3.Graphics3d):
    def __init__(self, prims):
        super().__init__(prims)
        self._html = lambda: "<p>instance</p>"
class Desc:
    def __get__(self, obj, cls=None):
        if obj is None:
            raise AttributeError("instance HTML only")
        return lambda: "<p>descriptor</p>"
class D(p3.Graphics3d):
    _html = Desc()
prims = p3.line3d([(0, 0, 0), (1, 1, 1)])._primitives
print(Inst(prims)._repr_mimebundle_()["text/html"], D(prims)._repr_mimebundle_()["text/html"])
source = p3.line3d([(0, 0, 0), (7, 8, 9)], title="Source figure")
class Preview(p3.Graphics3d):
    _html = source._html
print("Source figure" in Preview(prims, title="Destination figure")._repr_mimebundle_()["text/html"])
class Captioned:
    def __init__(self, render):
        self.render = render
    def __getattr__(self, name):
        return getattr(self.render, name)
    def __call__(self):
        return "<p>notes</p>" + self.render()
c = p3.line3d([(0, 0, 0), (1, 1, 1)])
c._html = Captioned(c._html)
print(c._repr_mimebundle_()["text/html"][:12])
A, B, C = (0, 0, 0), (1, 1, 1), (2, 0, 1)
class Odd(list):
    def __iter__(self):
        return iter([A, C, B])
    def __getitem__(self, k):
        return [A, C, B][k]
print([o["pos"] for o in p3.Graphics3d([p3.Lines(Odd([A, B, C]))])._scene()["objects"]])
try:
    p3.Graphics3d([p3.Lines([(0, 0, 0), [1, 1, 1]])])._scene()
except TypeError as e:
    print("TypeError", e)
x = struct.unpack(">d", bytes.fromhex("fff8000000000042"))[0]
print(struct.pack(">d", p3._significant([x], 5, p3._r)[0]).hex(), p3._f1((0.25,)))
`], { encoding: "utf8" });
  assert.equal(out, [
    "<!-- branded -->",
    "<p>instance</p> <p>descriptor</p>",
    "True",
    "<p>notes</p>",
    "[[0, 0, 0, 2.0, 0, 1.0, 2.0, 0, 1.0, 1.0, 1.0, 1.0]]",
    "TypeError can only concatenate tuple (not \"list\") to tuple",
    "7ff8000000000000 0.2",
    "",
  ].join("\n"));
});
