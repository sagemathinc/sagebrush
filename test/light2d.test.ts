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
s = (plot(math.sin, (-3, 3), color='#58f0c8', zorder=-5) + line([(0, 0), (1, 1)], color='#ff0000'))._svg(background='night')
first = re.search('<path d="[^"]*" fill="none" stroke="#58f0c8" stroke-width="1.5"', s).start()
out['under'] = max(m.start() for m in re.finditer('stroke-width="[^"]*" stroke-linejoin="round" stroke-linecap="round" stroke-opacity="0[.]0', s)) < first
big = Graphics()
for k in range(40): big += line([(i / 500, math.sin(i * (k + 1))) for i in range(500)], color='#58f0c8')
a, b = len(big._svg()), len(big._svg(background='night'))
out['big'] = [a, b]
out['many'] = [len(points([(i, i * i % 97) for i in range(3000)], size=40)._svg(background=c)) for c in (None, 'night')]`);
  assert.ok(o.under);
  assert.ok(o.big[1] < 3 * o.big[0] + 900000, String(o.big));
  assert.ok(o.many[1] < 1.2 * o.many[0], String(o.many));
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
