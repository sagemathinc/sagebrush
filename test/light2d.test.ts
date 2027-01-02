import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The light of 2D plots on a dark ground (lib/_sage_light.py): under every curve and word, never in the description, the
// curve itself where it was, the same picture each time, and nothing of it in a plot that doesn't ask.
const cli = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 26 });
const run = (body: string) => JSON.parse(cli(`import json, math, re
import xml.etree.ElementTree as E
from sage_plot import *
g = plot(math.sin, (-3, 3), color='#58f0c8', thickness=2, legend_label='sine') + point([(0, 0), (1, 1)], size=60, color='#ffe3a6')
out = {}
${body}
print(json.dumps(out))`));

test("a dark ground gives curves and points a light, and moves nothing", () => {
  const o = run(`
plain, night = g._svg(), g._svg(background='night')
E.fromstring(night)
out['d'] = [re.search('<path d="([^"]*)" fill="none" stroke="#58f0c8" stroke-width="3" [^>]*?/>', s)[1] for s in (plain, night)]
out['words'] = [re.search('<title>(.*?)</title>', s)[1] for s in (plain, night)]
still = lambda s: re.sub(r'(id="|url[(]#)[^")]*', r'\\1', s)  # (the clips' numbers count on)
out['same'] = still(night) == still(g._svg(background='night')) and still(plain) == still(g._svg())
lights = [m.start() for m in re.finditer('stroke="#58f0c8" stroke-width="[^"]*"[^>]*stroke-opacity', night)]
line = night.index(out['d'][1] + '" fill="none" stroke="#58f0c8" stroke-width="3"')
out['under'] = [len(lights), max(lights) < line]
out['ground'] = 'fill="#070813"' in night and 'color="#f6f4ff"' in night
out['plain'] = 'opacity="0.0' not in plain and '070813' not in plain
out['size'] = len(night)`);
  assert.equal(o.d[0], o.d[1]);
  assert.equal(o.words[0], o.words[1]);
  assert.ok(o.same && o.under[1] && o.ground && o.plain, JSON.stringify(o));
  assert.ok(o.under[0] >= 10 && o.size < 60000, JSON.stringify(o));
});

test("glow= says how much, on any ground; a light ground has none unless asked; wrong values are refused in words", () => {
  const o = run(`
count = lambda s: len(re.findall('stroke-opacity="0[.]0', s))
f = lambda **k: plot(math.sin, (-3, 3), color='red', **k)
out['n'] = [count(f()._svg()), count(f(glow=1)._svg()), count(f()._svg(background='white')), count(f(glow=0)._svg(background='night')), count(f()._svg(background='night'))]
out['ink'] = 'color="#1d1c24"' in f()._svg(background='#faf8f3')
for k, c in (('glow', lambda: f(glow=3)._svg()), ('ground', lambda: f()._svg(background='no such colour'))):
    try: c(); out[k] = None
    except ValueError as e: out[k] = str(e)`);
  assert.ok(o.n[0] === 0 && o.n[1] > 5 && o.n[2] === 0 && o.n[3] === 0 && o.n[4] > 5, JSON.stringify(o));
  assert.ok(o.ink);
  assert.match(o.glow, /between 0 and 2/);
  assert.match(o.ground, /no such colour/);
});

test("the light stays under the rest when a zorder is given, and a big picture stays small", () => {
  const o = run(`
s = (line([(0, 0), (1, 1)], color='#ff0000') + point([(0, 0)], color='#58f0c8', size=60, zorder=-5))._svg(background='night')
own = re.search('<circle [^>]*fill="#58f0c8"/>', s)
first = own.start()
out['sorted'] = first < s.index('stroke="#ff0000" stroke-width="1.5"')
out['under'] = max(m.start() for m in re.finditer('(?:stroke="#ff0000"[^>]*stroke|fill="#58f0c8" fill)-opacity', s)) < first
big = Graphics()
for k in range(40): big += line([(i / 500, math.sin(i * (k + 1))) for i in range(500)], color='#58f0c8')
a, b = len(big._svg()), len(big._svg(background='night'))
out['big'] = [a, b]
out['many'] = [len(points([(i, i * i % 97) for i in range(3000)], size=40)._svg(background=c)) for c in (None, 'night')]
out['marked'] = [len(line([(i, i * i % 97) for i in range(3000)], marker='o')._svg(background=c)) for c in (None, 'night')]`);
  assert.ok(o.under && o.sorted);
  assert.ok(o.marked[1] < 2 * o.marked[0] + 900000, String(o.marked));
  assert.ok(o.big[1] < 3 * o.big[0] + 900000, String(o.big));
  assert.ok(o.many[1] < 1.2 * o.many[0], String(o.many));
});

test("the light of a dense curve is made in one pass over its points, and stays beside the curve", () => {
  const o = run(`
import types, _sage_light as L
n = 6000
q = [(400 * i / n, 200 + 150 * math.sin((40 * i / n) ** 2)) for i in range(n)]
steps = [0]
def hypot(*a):
    steps[0] += 1
    return math.hypot(*a)
L.math = types.SimpleNamespace(**{k: getattr(math, k) for k in dir(math) if k[0] != '_'})
L.math.hypot = hypot
d = L._coarse('M' + 'L'.join('%r %r' % p for p in q))
L.math = math
k = [tuple(map(float, p.split())) for p in d[1:].split('L')]
def off(p, a, b):
    u, v = b[0] - a[0], b[1] - a[1]
    t = min(1, max(0, ((p[0] - a[0]) * u + (p[1] - a[1]) * v) / (u * u + v * v)))
    return math.hypot(p[0] - a[0] - t * u, p[1] - a[1] - t * v)
out['steps'], out['kept'] = steps[0] / n, len(k)
out['off'] = max(min(off(p, a, b) for a, b in zip(k, k[1:])) for p in q[::7])
out['few'] = [L._coarse(d) for d in ('M1 2', 'M1 2L1 2', 'M0 0L1 1L2 2L3 3M5 5L9 5L5 5L9 5')]`);
  assert.ok(o.steps < 3 && o.kept < 1000 && o.off < 0.5, JSON.stringify(o));
  assert.deepEqual(o.few, ["M1 2", "M1 2L1 2", "M0 0L3 3M5 5L9 5L5 5L9 5"]);
});

test("a PNG and a PDF have the ground and the light too", () => {
  const o = run(`
import os, tempfile
d = tempfile.mkdtemp()
g.save(os.path.join(d, 'a.png'), background='night'); g.save(os.path.join(d, 'a.pdf'), background='night')
import matplotlib.pyplot as plt
im = plt.imread(os.path.join(d, 'a.png'))
flat = [tuple(round(float(v) * 255) for v in im[y][x][:3]) for y in range(0, len(im), 4) for x in range(0, len(im[0]), 4)]
out['corner'] = flat[0]
out['shades'] = len(set(flat))
pdf = open(os.path.join(d, 'a.pdf'), 'rb').read().decode('latin-1')
out['pdf'] = pdf[:5]
out['black'] = len(re.findall('(?m)^(?:0 0 0|1 1 1) rg$', pdf))
out['inks'] = sorted(set(re.findall('(?m)^[0-9. ]+ rg$', pdf)))[:6]`);
  assert.deepEqual(o.corner, [7, 8, 19]);
  assert.ok(o.shades > 40, String(o.shades));
  assert.equal(o.pdf, "%PDF-");
  // (words, axes and the legend's ground: neither black on night nor on white; the pearl's gleam is white, two points of three)
  assert.equal(o.black, 6, JSON.stringify(o));
});

test("what is invisible has no light, and what is half clear has half of it", () => {
  const o = run(`
night = lambda g: g._svg(background='night')
axes = lambda s: (len(re.findall('<circle', s)), len(re.findall('stroke-linecap="round"[^>]*stroke-opacity', s)), s.count('#ffffff'))
L, D = [(0, 0), (1, 1)], (0, 0)
out['line'] = axes(night(line(L, color='#58f0c8', alpha=0)))
out['point'] = axes(night(point(D, size=60, alpha=0)))
out['marks'] = axes(night(line(L, color='#58f0c8', alpha=0, marker='o')))
s = night(line(L, color='#58f0c8', thickness=0, marker='o', markersize=60))
out['thin'] = axes(s)
f = lambda g: [float(v) for v in re.findall('(?:fill="#58f0c8" fill|stroke="#58f0c8"[^>]*stroke)-opacity="([0-9.e-]+)"/>', night(g))]
for k, g in (('halfline', lambda **a: line(L, color='#58f0c8', **a)), ('halfpoint', lambda **a: point(D, size=60, color='#58f0c8', **a)), ('halfmarks', lambda **a: line(L, color='#58f0c8', marker='o', thickness=0, **a))):
    # (the curve's own opacity is the last of its strokes)
    whole, half = f(g()), f(g(alpha=.5))
    out[k] = [len(whole), max(abs(a / 2 - b) for a, b in zip(whole, half))]`);
  // (an invisible one leaves only its own shape, clear as it is: no ring, no wide stroke, no white)
  assert.deepEqual([o.line[0], o.line[2]], [0, 0], JSON.stringify(o));
  assert.ok(o.line[1] <= 1 && o.point[0] <= 1 && o.point[2] === 0 && o.marks[0] <= 2 && o.marks[2] === 0, JSON.stringify(o));
  assert.ok(o.thin[1] === 0 && o.thin[0] > 20, JSON.stringify(o));
  for (const k of ["halfline", "halfpoint", "halfmarks"]) assert.ok(o[k][0] >= 10 && o[k][1] < 0.002, k + JSON.stringify(o));
});

test("grids, insets and animations have the ground too: each picture its own, or the one asked for", () => {
  const o = run(`
N = lambda **k: plot(math.sin, (-3, 3), color='#58f0c8', **k)
rects = lambda s: re.findall('<rect x="[^"]*" y="[^"]*" width="([^"]*)" height="[^"]*" fill="(#070813|#ffffff|white)"/>', s)
rings = lambda s: len(re.findall('stroke="#58f0c8"[^>]*stroke-opacity', s))
one = rings(N()._svg(background='night'))
def look(p):
    s = p._svg(); E.fromstring(s)
    return [rects(s), rings(s) / one, s.count('="currentColor"') > 1]
out['plain'] = look(graphics_array([N(), N()]))
out['both'] = look(graphics_array([N(), N()])._with(background='night'))
out['mixed'] = look(graphics_array([N(background='night'), N()]))
out['inset'] = look(N(background='night').inset(N()))
out['frames'] = look(animate([N(), N()], background='night'))
out['own'] = look(animate([N(background='night'), N()]))
out['glow'] = look(graphics_array([N(glow=1), N()]))`);
  const [none, night] = [[], (w: string) => [w, "#070813"]];
  assert.deepEqual(o.plain, [none, 0, true]);
  // (one ground for all, and no word left in the page's ink but the root's)
  assert.equal(o.both[0].length, 1); assert.deepEqual(o.both.slice(1), [2, false]);
  assert.equal(o.mixed[0].length, 1); assert.deepEqual(o.mixed.slice(1), [1, true]);
  assert.ok(Number(o.mixed[0][0][0]) * 2 === Number(o.both[0][0][0]), JSON.stringify(o));
  assert.deepEqual(o.inset[0][0], night("640")); assert.deepEqual(o.inset.slice(1), [2, false]);
  assert.equal(o.frames[0].length, 2); assert.deepEqual(o.frames.slice(1), [2, false]);
  assert.equal(o.own[0].length, 1); assert.deepEqual(o.own.slice(1), [1, true]);
  assert.equal(o.glow[1], 1);
});
