# scipy.special.hyp2f1.  The rows printed are SciPy 1.18.1's conventions (NaN,
# infinities, poles, x = 1, x > 1, dtypes, broadcasting): scipy_hyp2f1.out is
# this file's output under CPython with SciPy.  The numerical checks, against
# mpmath and identities, run on Sagebrush only: SciPy itself fails some.
import json
import math
import os
import warnings
import numpy as np
import scipy.special as sc

warnings.simplefilter("ignore")
inf, nan = math.inf, math.nan
f = sc.hyp2f1


def show(v):
    v = float(v)
    return "%.11g" % (0 if abs(v) < 1e-15 else v)  # (an exact zero can come out as a tiny difference)


# (a, b, c) by x, one row a triple.  Left out, where SciPy gives nan for a finite polynomial or a wrong sign from
# its recurrences: design/special.md has them.
X = [0.0, -0.0, 1.0, -1.0, 1.5, 3.0, inf, -inf, nan, 0.25, -0.25, 0.95, -4.0]
P = [0.0, -1.0, -2.0, 1.0, 0.5, 2.25, -0.5, inf, -inf, nan]
C = [0.0, -1.0, -3.0, 1.0, 2.5, -1.5, inf, -inf, nan]
zeros = {(-2.0, -1.0, -3.0, 1.5), (-2.0, -2.0, -3.0, 3.0), (1.0, -1.0, -1.0, -1.0)}
for a in P:
    for b in P:
        for c in C:
            row = [(a, b, c, x) for x in X]
            v = f(a, b, c, np.array(X))
            print(a, b, c, *["-" if r in zeros else show(y) for r, y in zip(row, v)])

# types, shapes and errors
F, one = np.float32, np.float64(1)
for args in [(1, 2, 3, 0.5), (True, 2, 3, 0.5), (F(1), F(2), F(3), F(0.5)), (1, 2, 3, F(0.5)), (one, F(2), 3, F(0.5)),
             (1, 2, np.int64(3), F(0.5)), (np.int16(1), 2, 3, 0.5), (np.array(1.0), 2, 3, 0.5)]:
    y = f(*args)
    print(type(y).__name__, "%.6g" % y)
for args in [([1, 2], 2, 3, 0.5), ([[1], [2]], 2, 3, [0.25, 0.5, 0.75]), (1, 2, 3, np.array([0.25, 0.5], dtype="f")),
             (np.empty((2, 0)), 1, 2, 0.5), (np.ones(2, dtype="f"), 2.0, 3, 0.1), (np.array([True, False]), 1.5, 2.5, 0.5)]:
    y = f(*args)
    print(type(y).__name__, y.dtype, y.shape, ["%.6g" % v for v in y.ravel()])
# (each small type alone, with weak Python numbers, and with float32)
for t in ("bool", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "float32", "float64"):
    one = np.array([1], dtype=t)
    print(t, *[f(*args).dtype for args in [(one, one, one, one), (one, 1, 2, 0), (one, 1, 2, 0.5), (one, 1, 2, F(0.5)), (one, one, one, F(0.5)),
                                           (one[0], one[0], 2, 0), (one[0], 1.0, 2, F(0.5)), (one, np.array([True]), 2, 0), (True, one, True, False)]])
for args in [(1, 2, 3), (1, 2, 3, "x"), (1j, 2, 3, 0.5), (1, 2, [1, 2], [1, 2, 3])]:
    try:
        f(*args)
    except Exception as e:
        print(type(e).__name__)

try:
    from _numpy import _hyp2f1_array
except ImportError:
    raise SystemExit

# ---------------------------------------------------------------- Sagebrush only


def refused(*args):
    try:
        f(*args)
    except NotImplementedError as e:
        assert "scipy.special.hyp2f1" in str(e), str(e)
        return True
    return False


# (a complex x: test/packs/hypergeo_hyp2f1.py)
assert abs(f(1, 1, 2, 0.5j) - np.log(1 - 0.5j) / -0.5j) < 1e-15 and abs(f(1, 2, 3, np.array([0.5 + 0j]))[0] / f(1, 2, 3, 0.5) - 1) < 1e-15
assert f([3, -3], [-3, 3], -1.5, [[inf], [-inf]]).tolist() == [[-inf, -inf], [inf, inf]]  # (SciPy: nan)
assert refused(1e200, 2.5, 3.5, 0.5)
assert f(24.4, 26.3, -1500.3, [0.5, 0.9]).tolist() == [-1.2816622624381517e+125, -inf]  # (more work than src/runtime/hyp2f1.ts does; mpmath's)


def close(y, ref, scale, ulps, what):
    # ref and scale are Python floats: |y - ref| in units of ref's last place times the conditioning
    assert abs(y - ref) <= ulps * scale * math.ulp(ref), (what, y, ref, abs(y - ref) / math.ulp(ref) / scale)


# Arb's values: plain relative error at the exact inputs, however ill-conditioned; notes/hyp2f1
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "scipy_hyp2f1_refs.json")) as fh:
    refs = json.load(fh)
for family, rows in refs.items():
    cols = np.array([r[:4] for r in rows]).T
    got = f(*cols)
    for r, y in zip(rows, got.tolist()):
        assert abs(y - r[4]) <= 5e-14 * abs(r[4]), (family, r, y)
    # one kernel: scalars, 0-d, reversed and strided arrays give the same bits
    again = [float(f(*r[:4])) for r in rows]
    assert again == got.tolist() == f(*cols[:, ::-1])[::-1].tolist() == f(*np.repeat(cols, 2, axis=1)[:, ::2]).tolist(), family
    low = cols.astype("f")
    keep = np.abs(low[3]) != 1
    low = low[:, keep]
    y = f(*low)
    assert y.dtype == np.float32 and np.array_equal(y, f(*low.astype("d")).astype("f"), equal_nan=True), family

# elementary cases (DLMF 15.4)
t = np.array([-0.875, -0.5, -0.125, 0.0625, 0.375, 0.6875, 0.96875])
for x in t.tolist():
    for y, ref in [(f(1, 1, 2, x), -math.log1p(-x) / x), (f(0.5, 0.5, 1.5, x * x), math.asin(x) / x),
                   (f(0.5, 1, 1.5, -x * x), math.atan(x) / x), (f(0.5, 1, 1.5, x * x), math.atanh(x) / x),
                   (f(1.25, 3.5, 3.5, x), (1 - x) ** -1.25), (f(-3, 4, 1, (1 - x) / 2), (5 * x**3 - 3 * x) / 2),
                   (f(0.5, 0.5, 1, x * x) * math.pi / 2, float(sc.ellipk(x * x))),
                   (f(-0.5, 0.5, 1, x * x) * math.pi / 2, float(sc.ellipe(x * x)))]:
        close(float(y), ref, 1, 16, x)

rng = np.random.default_rng(20261222)
n = 400
a, b, c = rng.uniform(-6, 6, (3, n))
x = np.concatenate([rng.uniform(-0.95, 0.95, n // 2), -(10.0 ** rng.uniform(0, 3, n // 2))])
# an integer difference in one element of four: the logarithmic cases
a[::4] = np.round(a[::4] * 64) / 64
b[::4] = a[::4] + rng.integers(-4, 5, n // 4)


def same(lhs, terms, what, tol=3e-12):
    # lhs = the sum of the terms, relative to their size
    size = np.abs(lhs) + sum(np.abs(t) for t in terms)
    err = np.abs(lhs - sum(terms)) / size
    assert np.all(err <= tol), (what, float(err.max()), int(err.argmax()))


y = f(a, b, c, x)
same(y, [(1 - x) ** (c - a - b) * f(c - a, c - b, c, x)], "Euler", 1e-11)
same(y, [(1 - x) ** -a * f(a, c - b, c, x / (x - 1))], "Pfaff", 1e-11)
# Gauss's contiguous relations, DLMF 15.5.11, 15.5.12 and 15.5.18
same((c - a) * f(a - 1, b, c, x), [-(2 * a - c + (b - a) * x) * y, -a * (x - 1) * f(a + 1, b, c, x)], "15.5.11")
same((b - a) * y, [-a * f(a + 1, b, c, x), b * f(a, b + 1, c, x)], "15.5.12")
same(c * (c - 1) * (x - 1) * f(a, b, c - 1, x), [-c * (c - 1 - (2 * c - a - b - 1) * x) * y, -(c - a) * (c - b) * x * f(a, b, c + 1, x)], "15.5.18")
# F' = a b / c F(a+1, b+1; c+1; x) (15.5.1), twice, in the differential equation (15.10.1)
d1 = a * b / c * f(a + 1, b + 1, c + 1, x)
d2 = a * (a + 1) * b * (b + 1) / (c * (c + 1)) * f(a + 2, b + 2, c + 2, x)
same(x * (1 - x) * d2, [-(c - (a + b + 1) * x) * d1, a * b * y], "15.10.1")
# and against a difference quotient
h = 2.0**-12 * np.minimum(np.abs(1 - x), np.abs(x))
quotient = (8 * (f(a, b, c, x + h) - f(a, b, c, x - h)) - (f(a, b, c, x + 2 * h) - f(a, b, c, x - 2 * h))) / (12 * h)
assert np.all(np.abs(d1 - quotient) <= 1e-9 * (np.abs(d1) + np.abs(y) / h * 2.0**-12)), "15.5.1"
# Gauss's sum (15.4.20)
for p, q, r in [(0.5, 0.25, 1.5), (-1.5, 2.25, 3.0), (-2.5, -0.75, -0.25), (30.5, 2.5, 40.25)]:
    s = r - p - q
    ref = math.gamma(r) * math.gamma(s) / (math.gamma(r - p) * math.gamma(r - q))
    close(float(f(p, q, r, 1)), ref, 1, 60, (p, q, r))
    assert abs(float(f(p, q, r, 1 - 2.0**-53)) - ref) <= 1e-6 * abs(ref)

# continuity: neighbouring doubles on every boundary of the region map, |f(x+) - f(x)| within the slope and rounding
p, q, r = rng.uniform(-4, 4, (3, 200))
for edge in [-0.5, -0.3, 0.5, 0.75, 0.9, -1.0, -3.0, -9.0]:
    lo, hi = np.nextafter(edge, -9e9), np.nextafter(edge, 9e9)
    v = f(p, q, r, edge)
    slope = np.abs(p * q / r * f(p + 1, q + 1, r + 1, edge)) * 2 * np.spacing(abs(edge))
    cond = 1 + np.abs(p) + np.abs(q) + np.abs(r)
    for w in (f(p, q, r, lo), f(p, q, r, hi)):
        rough = np.abs(f(np.nextafter(p, 9), q, r, edge) - v) + np.abs(f(p, np.nextafter(q, 9), r, edge) - v) + np.abs(f(p, q, np.nextafter(r, 9), edge) - v)
        assert np.all(np.abs(w - v) <= 40 * cond * np.spacing(np.abs(v)) + slope + 8 * rough), edge
# and in the parameters, across the integers c - a - b (and a - b past x = -1)
for x0 in (0.8, 0.97, -7.0):
    for m in (-2, 0, 3):
        base = 1.25 if x0 > 0 else 0.4
        g = lambda e: f(0.75, 0.5, 1.25 + m + e, x0) if x0 > 0 else f(0.75, 0.75 + m + e, 1.6, x0)
        v = float(g(0.0))
        for e in (1e-15, -1e-13, 1e-10, -1e-7, 1e-6, 2e-6):
            w, u = float(g(e)), float(g(-e))
            assert abs(w + u - 2 * v) <= 1e-13 * abs(v) + 400 * e * e * abs(v), (x0, m, e)
