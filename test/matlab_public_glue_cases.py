# The parts of lib/_matlab_colon.py, _matlab_interp.py and _matlab_pow2.py that work on whole numpy arrays give, bit for
# bit, what the functions for one number give, whose answers test/matlab_colon_cases.py and matlab_interp_cases.py
# check against exact arithmetic.  Run under the engine by test/matlab-public-sources.test.ts.
import math
import random

import numpy as np

import _matlab_colon as C
import _matlab_interp as I
import _matlab_pow2 as P

rnd = random.Random(20261227)
nan, inf = math.nan, math.inf


def same(a, b):
    a, b = np.asarray(a, dtype=np.float64), np.asarray(b, dtype=np.float64)
    return a.shape == b.shape and np.array_equal(np.isnan(a), np.isnan(b)) and \
        np.where(np.isnan(a), 0, a).tobytes() == np.where(np.isnan(b), 0, b).tobytes()


def number():
    k = rnd.random()
    if k < .5:
        return round(rnd.uniform(-9, 9), 2)
    if k < .8:
        return rnd.gauss(0, 1)
    if k < .86:
        return 0.0
    if k < .9:
        return rnd.choice([nan, inf, -inf])
    return rnd.choice([-1, 1]) * rnd.random() * 10.0 ** rnd.choice([-320, -300, -20, 20, 300, 308])


# a:d:b block by block, and by single elements
for _ in range(300):
    a = round(rnd.uniform(-5, 5), rnd.randint(0, 3))
    d = rnd.choice([.1, .01, 1 / 3, .7, 1e-3, math.pi / 100, -.3])
    p = C.plan(a, d, a + d * rnd.randint(0, 3000))
    whole = C.array(p)
    assert same(np.concatenate(list(C.blocks(p, rnd.randint(1, 100)))), whole)
    for k in (0, 1, p.n // 2, p.n - 1):
        if 0 <= k < p.n:
            assert C.element(p, k) == whole[k]
print("ok blocks")

# interp1's lines
for _ in range(1500):
    n = rnd.randint(2, 8)
    x = sorted({v for v in (number() for _ in range(n)) if v == v})
    if len(x) < 2:
        continue
    cols = [[number() for _ in x] for _ in range(rnd.randint(1, 3))]
    q = [number() for _ in range(12)] + x[:3]
    for outside in (None, "extrap", 7.5):
        want = I.linear(x, cols, q, outside)
        got = I.linear_values(np.array(x), np.array(cols).T, np.array(q), outside == "extrap",
                              7.5 if outside == 7.5 else nan)
        assert np.all((got == np.array(want).T) | (np.isnan(got) & np.isnan(np.array(want).T))), (x, cols, q, outside, want, got.T)
print("ok linear_values")

# ppval
for _ in range(1500):
    pieces, order, size = rnd.randint(1, 5), rnd.randint(1, 5), rnd.randint(1, 3)
    breaks = sorted(round(rnd.uniform(-5, 5), 1) for _ in range(pieces + 1))
    if breaks[0] == breaks[-1]:
        continue
    coefs = [[rnd.choice([0.0, number(), round(rnd.uniform(-3, 3), 1)]) for _ in range(order)] for _ in range(pieces * size)]
    if rnd.random() < .8:
        coefs = [[v if abs(v) < 1e3 else 2.0 for v in row] for row in coefs]
    q = [number() for _ in range(10)] + breaks[:3]
    want = I.ppval(breaks, coefs, order, size, q)
    got = I.ppval_values(np.array(breaks), np.array(coefs), size, np.array(q))
    w = np.array(want).T
    assert np.all((got == w) | (np.isnan(got) & np.isnan(w))), (breaks, coefs, q, want, got.T)
print("ok ppval_values")

# frexp's exponent and ldexp
v = [rnd.choice([-1, 1]) * rnd.random() * 2.0 ** rnd.randint(-1074, 1000) for _ in range(3000)] + \
    [2.0 ** k for k in range(-1074, 1024)] + [math.nextafter(2.0 ** k, 0) for k in range(-1070, 1024)] + [0.0]
v = np.array(v)
e = P.exponent(v)
assert [int(t) for t in e] == [math.frexp(float(t))[1] for t in v]
assert P.exponent(0.75) == 0 and P.exponent(0) == 0
k = np.array([rnd.randint(-2200, 2200) if rnd.random() < .3 else rnd.randint(-1100, 1100) for _ in v])


def ldexp(m, n):
    try:
        return math.ldexp(m, n)
    except OverflowError:
        return math.copysign(inf, m)


assert same(P.ldexp(v, k), [ldexp(float(a), int(b)) for a, b in zip(v, k)])
for n in (-2100, -2050, -1074, -1023, -5, 0, 7, 1023, 2000, 2097, 5000):
    assert same(P.ldexp(v, n), [ldexp(float(a), n) for a in v])
print("ok exponent and ldexp")
