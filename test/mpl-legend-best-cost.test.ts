import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// loc 'best' on a large plot (lib/_graphics.py Graphics._best_legend_loc): its lines' and points' vertices and
// segments mapped and counted as numpy arrays, in the scalar loop's operations and order, from _BEST_VECTOR points.
// The cost is checked by counting calls, never by the clock: P.map per point is what made 'best' cost seconds.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("'best' on a 20,000-point line maps its points as arrays, a bounded number of P.map calls", () => {
  const out = py(`
import re
import _graphics
from _graphics import Panel, Line, Points, _Placed
calls = [0]
orig = _Placed.map
def counted(self, *a, **k):
    calls[0] += 1
    return orig(self, *a, **k)
_Placed.map = counted
P = _Placed(100, 50, 400, 300, 0, 2000, -1, 1, False, False)
n = 20001
xs = [i / 10 for i in range(n)]
ys = [((i * 7919) % 2001) / 1000 - 1 for i in range(n)]
p = Panel([Line(xs, ys, label="a"), Points(xs[::10], ys[::10], label="b")], legend=True, legend_loc="best")
svg = p._legend_svg(P)
print(calls[0] < 50, 'class="sb-legend"' in svg)
`);
  assert.equal(out, "True True\n");
});

test("'best' as arrays picks the box the scalar loop picks: lines, points, gaps, log axes, reference lines, bars", () => {
  const out = py(`
import re, random
import _graphics
from _graphics import Panel, Line, Points, AxLine, Rects, _Placed
def placed(seed, vec):
    _graphics._BEST_VECTOR = 0 if vec else 10**12
    r = random.Random(seed)
    xlog, ylog = r.random() < 0.25, r.random() < 0.25
    P = _Placed(100, 50, 400, 300, 0.01 if xlog else -5, 5, 0.01 if ylog else -5, 5, xlog, ylog)
    prims = []
    for k in range(r.randint(1, 3)):
        m = r.choice([2, 40, 300])
        xs = [r.uniform(-5, 5) if r.random() > 0.05 else None for _ in range(m)]
        ys = [r.uniform(-5, 5) if r.random() > 0.05 else None for _ in range(m)]
        prims.append((Points if r.random() < 0.3 else Line)(xs, ys, label="s%d" % k))
    if r.random() < 0.3:
        prims.append(AxLine(r.uniform(0.1, 4), r.random() < 0.5))
    if r.random() < 0.3:
        prims.append(Rects([(r.uniform(-5, 4), r.uniform(-5, 4), 1.0, r.uniform(0.5, 3))], label="bar"))
    svg = Panel(prims, legend=True, legend_loc="best")._legend_svg(P)
    return re.search(r'class="sb-legend"><rect x="([^"]+)" y="([^"]+)"', svg).groups()
same = [placed(s, True) == placed(s, False) for s in range(60)]
# (segments crossing a box's side within a hair of its line, both ways, and ends exactly on it: the side test's
# shortcut keeps every segment the scalar test could count)
def edge(vec):
    _graphics._BEST_VECTOR = 0 if vec else 10**12
    P = _Placed(100, 50, 400, 300, 0, 1, 0, 1, False, False)
    out = []
    for e in (0.0, 1e-12, -1e-12, 1e-9, 1e-6, 0.01):
        xs = [i / 400 for i in range(401)]
        ys = [0.9 + e + (0.05 if i % 2 else -0.05) for i in range(401)]
        svg = Panel([Line(xs, ys, label="a"), Line(xs, [0.1 + e] * 401, label="b")], legend=True, legend_loc="best")._legend_svg(P)
        out.append(re.search(r'class="sb-legend"><rect x="([^"]+)" y="([^"]+)"', svg).groups())
    return out
same.append(edge(True) == edge(False))
print(all(same), len({placed(s, True) for s in range(60)}) > 5)
`);
  assert.equal(out, "True True\n");
});

// (Codex round 1 on #8077: a line whose x and y lists differ in length pairs them as zip() does, as the scalar loop;
// coordinates whose products overflow give inf and nan as Python's floats, never a warning or a FloatingPointError;
// many short lines are converted once)
test("'best' as arrays: unequal x and y lengths, overflowing coordinates, many short lines, as the scalar loop", () => {
  const out = py(`
import re, warnings
import numpy as np
import matplotlib.pyplot as plt
import _graphics
def loc(fig):
    return re.search(r'class="sb-legend"><rect x="([^"]+)" y="([^"]+)"', fig._repr_svg_()).groups()
def both(make):
    r = []
    for big in (0, 10**12):
        _graphics._BEST_VECTOR = big
        fig = make()
        r.append(loc(fig))
        plt.close(fig)
    return r[0] == r[1], r[0]
def unequal():
    fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    line, = ax.plot([], [], label="a")
    line.set_data([.45] + ([-.5, 1.5] * 494)[:987], [.96])
    ax.scatter([.04, .5, .96] * 4, [.04] * 6 + [.5] * 6)
    ax.legend(loc="best")
    return fig
def overflow():
    fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    pts = [(.4, .4)] * 998 + [(1e160, -1e160), (-1e160, 1e160)]
    ax.plot([p[0] for p in pts], [p[1] for p in pts], label="a")
    ax.legend(loc="best")
    return fig
def short():
    fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.hlines([.1 + i / 20000 for i in range(2000)], .1, .2, label="a")
    ax.legend(loc="best")
    return fig
print(both(unequal))
with np.errstate(over="raise", invalid="raise"), warnings.catch_warnings():
    warnings.simplefilter("error")
    print(both(overflow))
print(both(short)[0])
`);
  assert.equal(out, "(True, ('566.88', '20'))\n(True, ('566.88', '20'))\nTrue\n");
});
