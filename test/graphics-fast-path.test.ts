// lib/_graphics.py's fast paths for many points (#4220): a line's box without the loop over pairs, and its path's
// text (and plain circle markers') by numpy, each the same as the plain loops, byte for byte.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const run = (prog: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", prog], { encoding: "utf8" });

test("figures of many points: the SVG as before the fast paths (length and SHA-256 pinned)", () => {
  // (pinned from the renderer before them; only arithmetic data, no libm, so the same on every platform)
  const out = run(`
import hashlib
import matplotlib.pyplot as plt
import numpy as np
from _graphics import unshift_text
def h(fig):
    # (its texts' dy as the dominant-baseline it stands for, as the pinned renderer wrote it)
    s = unshift_text(fig._sagebrush_svg_())
    print(len(s), hashlib.sha256(s.encode()).hexdigest()[:16])
    plt.close("all")
i = np.arange(3000)
fig, ax = plt.subplots(figsize=(8, 4))
for k in range(3):
    ax.plot(i * 0.01, ((i * (7919 + k)) % 1000) / 37.0 - 13.5 + k, label="s%d" % k)
ax.set_title("t"); ax.legend(); h(fig)
y = (i % 97) * 0.125; y = y.astype(float); y[100:140] = np.nan; y[500] = np.inf
fig = plt.figure(); plt.plot(i, y, "o-", markersize=2); plt.xlim(0, 2000); h(fig)
fig = plt.figure(); plt.scatter((i % 113) * 1.5, (i % 71) * -2.25, s=4); plt.scatter([np.nan, 1.0], [2.0, np.inf]); h(fig)
fig = plt.figure(); plt.plot(list(range(200)), [k * k - 2**53 for k in range(200)]); plt.plot([True, False] * 40); h(fig)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "125492 ad7d9a24b63d35a1",
    "209563 441f68bd214e0004",
    "171432 28c3b66581f78bf7",
    "6169 1f175ea128147f25",
  ]);
});

test("_bbox and _mapped_text against the plain loops on a grid (NaN, infinities, None, ints, bools, subclasses, near half)", () => {
  const out = run(`
import random, math, enum, _graphics as g
R = random.Random(99)
class IE(enum.IntEnum):
    A = 1
class F(float):
    pass
def old_bbox(xs, ys):
    fx = [x for x, y in zip(xs, ys) if x is not None and y is not None]
    fy = [y for x, y in zip(xs, ys) if x is not None and y is not None]
    return (min(fx), max(fx), min(fy), max(fy)) if fx else None
def old_text(P, xs, ys):
    pts = P.map_all(xs, ys)
    return [None if p is None else g._fmt(p[0]) for p in pts], [None if p is None else g._fmt(p[1]) for p in pts]
def outcome(f, *a):
    try:
        return repr(f(*a))
    except Exception as e:
        return type(e).__name__
def val(kind):
    if kind == "mixed":
        return R.choice([None, math.nan, math.inf, -math.inf, 0.0, -0.0, 1, True, IE.A, F(2.5), 2**53 + 1, 2**70,
                         R.uniform(-1e6, 1e6), R.randint(0, 800) * 0.125, R.uniform(-1e300, 1e300)])
    if kind == "half":
        return R.randint(-800, 800) * 0.125 + R.choice([0.0, 1e-9, -1e-9, 0.005])
    if kind == "none":
        return None if R.random() < 0.1 else R.uniform(-1e3, 1e3)
    if kind == "inf":
        return R.choice([math.inf, -math.inf]) if R.random() < 0.05 else R.uniform(-1, 1)
    return R.uniform(-10, 10)
cases = text = box = fast = 0
for k in range(800):
    kind = R.choice(["mixed", "half", "none", "inf", "plain"])
    n = R.choice([0, 1, 63, 511, 512, 600])
    xs = [val(kind) for _ in range(n)]
    ys = [val(R.choice([kind, "plain"])) for _ in range(n + (R.random() < 0.05))]
    if R.random() < 0.5:
        xs, ys = [g._finite(v) for v in xs], [g._finite(v) for v in ys]
    lo, span = R.choice([0.0, -5.0, 1e-12, -1e300, 3, 0.125]), R.choice([1.0, 1e-9, 1e300, 0.0, math.inf, 1e-320, 800.0])
    ylo, yspan = R.choice([-1.0, 0.0, -1e200]), R.choice([2.0, 1e-7, 1e250, 400.0])
    P = g._Placed(R.choice([80.5, 64.03, 10]), R.choice([30.25, 34.0]), R.choice([600.3, 1e-9]), 380.7, lo, lo + span, ylo, ylo + yspan, False, False)
    cases += 1
    fast += n >= g._NP_POINTS and g._mapped_text_np(xs, ys, P.left, P.w, P._x0, P._x1 - P._x0, P.top + P.h, P.h, P._y0, P._y1 - P._y0) is not None
    text += outcome(old_text, P, xs, ys) != outcome(g._mapped_text, P, xs, ys)
    box += outcome(old_bbox, xs, ys) != outcome(g._bbox, xs, ys)
print(cases, text, box, fast > 30)
`);
  assert.equal(out.trim(), "800 0 0 True");
});
