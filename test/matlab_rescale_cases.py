"""Tests of lib/_matlab_null_rational.py and lib/_matlab_rescale.py."""

import math
import random
import warnings
from fractions import Fraction as F

import numpy as np

from _matlab_null_rational import null_rational
from _matlab_pow2 import ldexp
from _matlab_rescale import rescale, zscore

warnings.simplefilter("error")
rnd = random.Random(20261227)
rng = np.random.default_rng(20261227)
U = F(1, 2**53)
BIG = np.finfo(float).max


def refuses(f, *args, **kw):
    try:
        f(*args, **kw)
    except ValueError:
        return
    raise AssertionError(f"accepted: {args} {kw}")


def same(a, b):
    a, b = np.asarray(a), np.asarray(b)
    assert a.shape == b.shape and np.array_equal(a, b, equal_nan=True), (a, b)


def shown(a, b):
    """Equal to the four printed decimals."""
    a, b = np.asarray(a), np.asarray(b)
    assert a.shape == b.shape and np.all(np.abs(a - b) <= 0.500001e-4), (a, b)


def oracle_null(rows, n):
    """Special solutions by Fraction row reduction (independent of the module)."""
    rows = [list(r) for r in rows]
    piv = {}
    for c in range(n):
        r = len(piv)
        k = next((i for i in range(r, len(rows)) if rows[i][c] != 0), None)
        if k is None:
            continue
        rows[r], rows[k] = rows[k], rows[r]
        p = rows[r][c]
        rows[r] = [v / p for v in rows[r]]
        for i in range(len(rows)):
            if i != r:
                f = rows[i][c]
                rows[i] = [v - f * t for v, t in zip(rows[i], rows[r])]
        piv[c] = r
    return [[F(int(i == c)) if i not in piv else -rows[piv[i]][c]
             for i in range(n)] for c in range(n) if c not in piv]


def check_null():
    same(null_rational(np.ones((3, 3))), [[-1., -1], [1, 0], [0, 1]])
    magic4 = np.array([[16., 2, 3, 13], [5, 11, 10, 8], [9, 7, 6, 12],
                       [4, 14, 15, 1]])
    same(null_rational(magic4), [[-1.], [-3], [3], [1]])
    m = np.array([[1., 1, 5], [2, 1, 8], [1, 2, 7], [-1, 1, -1]])
    same(null_rational(m), [[-3.], [-2], [1]])
    same(null_rational(np.array([[3., 1]])), [[-1 / 3], [1]])
    for dt in (np.float64, np.float32, np.complex128, np.complex64):
        assert null_rational(np.ones((2, 3), dt)).dtype == dt
        same(null_rational(np.zeros((0, 3), dt)), np.eye(3))
        same(null_rational(np.zeros((3, 0), dt)), np.zeros((0, 0)))
        same(null_rational(np.eye(3, dtype=dt)), np.zeros((3, 0)))
        same(null_rational(np.zeros((2, 3), dt)), np.eye(3))

    for _ in range(300):
        m, n = rnd.randint(1, 6), rnd.randint(1, 7)
        k = rnd.randint(0, min(m, n))
        a = (rng.integers(-5, 6, (m, k)) @ rng.integers(-5, 6, (k, n)))
        want = oracle_null([[F(int(v)) for v in r] for r in a], n)
        want = np.array([[float(v) for v in r] for r in want]).reshape(-1, n).T
        got = null_rational(a.astype(float))
        same(got, want)
        assert not np.signbit(got[got == 0]).any()
        same(null_rational(a.astype(np.float32)), want.astype(np.float32))

    # Gaussian integers: rebuild A*Z = 0 with the exact quotients.
    for _ in range(100):
        m, n = rnd.randint(1, 4), rnd.randint(2, 5)
        k = rnd.randint(1, min(m, n))
        g = lambda s: rng.integers(-3, 4, s) + 1j * rng.integers(-3, 4, s)
        a = g((m, k)) @ g((k, n))
        z = null_rational(a)
        assert z.shape == (n, n - np.linalg.matrix_rank(np.block([[a.real, -a.imag], [a.imag, a.real]])) // 2)
        assert np.abs(a @ z).max(initial=0) <= 1e-13 * (1 + np.abs(a).max()) * (
            1 + np.abs(z).max(initial=0))
    same(null_rational(np.array([[1j, 1]])), [[1j], [1]])

    # Floating elimination, against the exact solution of the stored matrix.
    for _ in range(200):
        m = rnd.randint(1, 6)
        n = m + rnd.randint(1, 3)
        a = rng.standard_normal((m, n))
        want = oracle_null([[F(float(v)) for v in r] for r in a], n)
        z = null_rational(a)
        assert z.shape == (n, n - m)
        want = np.array([[float(v) for v in r] for r in want]).T
        cond = np.linalg.cond(a[:, :m])
        assert np.abs(z - want).max() <= 1e-14 * cond * (1 + np.abs(want).max())
        # Powers of two change nothing, even at the ends of the range.
        same(null_rational(ldexp(a, 1000)), z)
        same(null_rational(ldexp(a, -900)), z)
    a = np.array([[.1, .2], [.3, .6]])
    assert null_rational(a).shape == (2, 1)      # rank 1 up to rounding
    b = np.array([[1., 0], [0, 1e-3]])
    assert null_rational(b, 1e-2).shape == (2, 1)
    assert null_rational(b, 1e-3).shape == (2, 0)  # not below tol
    refuses(null_rational, np.array([[np.nan, 1]]))
    refuses(null_rational, np.array([[np.inf, 1]]))
    refuses(null_rational, np.ones((2, 2)), -1)
    refuses(null_rational, np.ones((2, 2)), np.nan)
    refuses(null_rational, np.array([[1e-300, 1e300]]), 0)


def square_root(q):
    """Square root of a positive Fraction to at least 50 digits."""
    e = (q.denominator.bit_length() - q.numerator.bit_length()) // 2 + 200
    s = q * F(4)**e
    return F(math.isqrt(s.numerator // s.denominator)) / F(2)**e


def exact_z(v, w):
    """Exact mean, and z and sigma from 60-digit square roots."""
    q = [F(float(t)) for t in v]
    n = len(q)
    mean = sum(q) / n
    var = sum((t - mean)**2 for t in q) / (n if w else n - 1)
    s = 10**120 * var
    # scale so that the integer square root always has enough digits
    e = 0
    while s < 10**60:
        s *= 10**4
        e += 2
    root = F(math.isqrt(s.numerator // s.denominator), 10**(60 + e))
    return mean, root, [(t - mean) / root for t in q]


def check_zscore():
    x = np.arange(1., 25).reshape((3, 4, 2), order="F")
    shown(zscore(x, 0, "all")[0][0, :, 0], [-1.6263, -1.2021, -.7778, -.3536])
    shown(zscore(x, 0, 1)[0][0, :, 0], [-1.1619, -.3873, .3873, 1.1619])
    z, mu, sd = zscore(x, 0, (1, 2))
    shown(z[0, :, 0], [-1.4289, -1.0206, -.6124, -.2041])
    shown(z[2, :, 1], [.2041, .6124, 1.0206, 1.4289])
    same(mu, np.array([11.5, 12.5, 13.5]).reshape(3, 1, 1))
    assert sd.shape == (3, 1, 1)

    for trial in range(300):
        n = rnd.randint(2, 30)
        base = rnd.choice([0, 1, 1e8, -1e15])
        scale = 10.0**rnd.choice([0, 0, -3, 5])
        v = base + scale * rng.standard_normal(n)
        if v.min() == v.max():
            continue
        if trial % 3 == 0:
            v = ldexp(v / np.abs(v).max(), rnd.choice([1023, -900]))
        for w in (0, 1):
            mean, sigma, ze = exact_z(v, w)
            for arr, ax in ((v[:, None], 0), (v[None, :], 1)):
                z, mu, sd = zscore(arr, w, ax)
                assert mu.shape == sd.shape == (1, 1)
                assert abs(F(float(mu[0, 0])) - mean) <= 3 * U * max(
                    abs(F(float(t))) for t in v)
                assert abs(F(float(sd[0, 0])) - sigma) <= 8 * U * sigma
                for g, t in zip(z.ravel(), ze):
                    assert abs(F(float(g)) - t) <= 16 * U * (1 + abs(t))

    # Constant data, also where a computed mean would be off by rounding.
    for c in (0.1, 1e308, 5e-324, 0.0, -3.7):
        for n in (1, 3, 7):
            for w in (0, 1):
                z, mu, sd = zscore(np.full((n, 2), c), w, 0)
                same(z, np.zeros((n, 2)))
                same(mu, np.full((1, 2), c))
                same(sd, np.zeros((1, 2)))
    # The deviation itself exceeds the range; the scores do not.
    z, mu, sd = zscore(np.array([[BIG, -BIG]]), 0, 1)
    assert np.isinf(sd[0, 0]) and mu[0, 0] == 0
    assert abs(z - np.array([[1, -1]]) / math.sqrt(2)).max() < 1e-15

    z, mu, sd = zscore(np.array([[1., 2], [np.nan, 4]]), 0, 0)
    assert np.isnan(z[:, 0]).all() and np.isnan(mu[0, 0]) and np.isnan(sd[0, 0])
    same(mu[:, 1:], [[3.]])
    c = np.array([[1 + 1j], [3 - 2j], [-2j]])
    z, mu, sd = zscore(c, 1, 0)
    assert abs(mu[0, 0] - c.mean()) < 1e-15 and not np.iscomplexobj(sd)
    assert abs(z - (c - c.mean()) / c.std()).max() < 1e-15
    for dt, rt in ((np.float32, np.float32), (np.complex64, np.float32)):
        z, mu, sd = zscore(np.array([[1, 2, 4]], dt))
        assert z.dtype == mu.dtype == dt and sd.dtype == rt
        assert z.shape == (1, 3)                  # first dimension not 1
    z, mu, sd = zscore(np.zeros((3, 0)), 0, 0)
    assert z.shape == (3, 0) and mu.shape == sd.shape == (1, 0)
    # Empty input: Z as x, mean and std of the reduced size.
    for shape, ax, red in (((0, 3), 0, (1, 3)), ((0, 0), None, (1, 0)),
                           ((0, 3), 1, (0, 1)), ((3, 0), 1, (3, 1)),
                           ((0, 3), "all", (1, 1))):
        for dt in (np.float64, np.float32, np.complex128):
            z, mu, sd = zscore(np.zeros(shape, dt), 0, ax)
            assert z.shape == shape and mu.shape == sd.shape == red
            assert np.isnan(mu).all() and np.isnan(sd).all()
            assert z.dtype == mu.dtype == dt
    # Infinite elements spoil their own sample only.
    inf, nan = np.inf, np.nan
    x = np.array([[1., inf, -inf, inf, nan, inf], [2, 5, 1, -inf, inf, inf],
                  [4, 6, 2, 0, 1, inf]])
    z, mu, sd = zscore(x, 0, 0)
    alone = zscore(x[:, :1], 0, 0)
    same(z[:, :1], alone[0])
    same(mu, [[alone[1][0, 0], inf, -inf, nan, nan, inf]])
    same(sd, [[alone[2][0, 0]] + [nan] * 5])
    assert np.isnan(z[:, 1:]).all()
    for x, want in (([1, complex(3, inf)], complex(2, inf)),
                    ([complex(inf, 1), complex(-inf, 2)], complex(nan, 1.5)),
                    ([complex(-inf, 7), complex(1, 7)], complex(-inf, 7)),
                    ([complex(nan, 1), complex(1, inf)], complex(nan, nan))):
        z, mu, sd = zscore(np.array([x]), 0, 1)
        same([mu[0, 0].real, mu[0, 0].imag], [want.real, want.imag])
        assert np.isnan(z.real).all() and np.isnan(z.imag).all()
        assert np.isnan(sd).all()
    z, mu, sd = zscore(np.array([[1 + 1j, 1], [2, complex(0, inf)]]), 0, 0)
    assert np.isfinite(z[:, 0]).all() and np.isnan(z[:, 1]).all()
    refuses(zscore, np.ones((3, 1)), [1, 2, 3], 0)
    refuses(zscore, np.ones((3, 1)), 2, 0)
    refuses(zscore, np.ones((3, 1)), 0, 2)


def mixed(n, single):
    """Random data of mixed sizes and signs, often with a cancelling sum."""
    span = rnd.choice([0, 3, 40, 120] if single else [0, 3, 60, 300, 1000])
    v = [rnd.uniform(-1, 1) * 2.0**rnd.randint(-span, span) for _ in range(n)]
    if rnd.random() < .6:
        for i in range(0, n - 1, 2):
            v[i + 1] = -v[i]
        if rnd.random() < .5:
            v[-1] = rnd.uniform(-1, 1) * 2.0**-span
    if rnd.random() < .2:
        v = [v[0]] * n
    rnd.shuffle(v)
    return v


def close(got, want, single, noise=F(0)):
    """Relative accuracy, down to the subnormal range of the class."""
    got = float(got)
    if single:
        big, tiny, rel = F(2)**128, F(2)**-149, F(1, 2**24)
    else:
        big, tiny, rel = F(2)**1024, F(2)**-1074, F(0)
    if abs(want) >= big * (1 - F(1, 2**20)):
        return math.isinf(got) or abs(F(got) - want) <= F(1, 10**6) * abs(want)
    return abs(F(got) - want) <= (rel + 16 * U) * abs(want) + 2 * tiny + noise


def check_zscore_mixed():
    i = np.array([[1., 2, 3]])
    for x, s in ((i + 1e200j, 1), (1e-200 * i + 1j, 1e-200),
                 (1e-160 * i + 1j, 1e-160)):
        for y, ax in ((x, 1), (x.T, 0)):
            z, mu, sd = zscore(y, 0, ax)
            assert np.abs(z.ravel() - [-1, 0, 1]).max() < 1e-15
            assert abs(sd[0, 0] / s - 1) < 1e-15
    same(zscore(np.array([[1e140, -1e140, 1e-200]]))[1],
         [[3.3333333333333335e-201]])
    same(zscore(np.array([[1e30, -1e30, 1e-30]], np.float32))[1],
         np.array([[3.3333333e-31]], np.float32))
    z = zscore(np.array([[3e38, -3e38, 1]], np.float32))[0]
    assert abs(float(z[0, 2]) - 2.2222e-39) < 1e-43

    for trial in range(400):
        single, cplx = trial % 2 == 1, trial % 4 >= 2
        n = rnd.randint(2, 12)
        rows = rnd.choice([1, 3, 12])      # 12: the vectorised path
        w = rnd.randint(0, 1)
        x = np.empty((rows, n), [np.float64, np.float32, np.complex128,
                                 np.complex64][trial % 4])
        for r in range(rows):
            if cplx:
                x[r].real, x[r].imag = mixed(n, single), mixed(n, single)
            else:
                x[r] = mixed(n, single)
        z, mu, sd = zscore(x, w, 1)
        zt, mut, sdt = zscore(np.asfortranarray(x.T), w, 0)
        same(zt.T, z), same(mut.T, mu), same(sdt.T, sd)
        for r in range(rows):
            pairs = [(np.real, x[r].real)]
            if cplx:
                pairs.append((np.imag, x[r].imag))
            q = [[F(float(t)) for t in p] for _, p in pairs]
            means = [sum(p) / n for p in q]
            var = sum(sum((t - m)**2 for t in p) for p, m in zip(q, means))
            var /= n if w else n - 1
            if var == 0:
                assert (z[r] == 0).all() and sd[r, 0] == 0
                continue
            root = square_root(var)
            assert close(sd[r, 0], root, single)
            for (part, _), p, m in zip(pairs, q, means):
                assert close(part(mu[r, 0]), m, single), (x[r], w)
                # Second-order rest of the mean, relative to the largest entry.
                noise = 64 * U * U * max(map(abs, p)) / root
                for g, t in zip(part(z[r]), p):
                    assert close(g, (t - m) / root, single, noise), (x[r], w)


def check_rescale():
    a = np.arange(1., 6)[None]
    same(rescale(a), [[0, .25, .5, .75, 1]])
    same(rescale(a, -1, 1), [[-1, -.5, 0, .5, 1]])
    b = np.array([[.4, -4], [.5, -5], [.9, 9], [.2, 1]])
    lo, hi = b.min(0, keepdims=True), b.max(0, keepdims=True)
    shown(rescale(b, inputmin=lo, inputmax=hi),
          [[.2857, .0714], [.4286, 0], [1, 1], [0, .4286]])
    shown(rescale(b, np.array([[0., -1]]), 1, lo, hi),
          [[.2857, -.8571], [.4286, -1], [1, 1], [0, -.1429]])
    same(rescale(np.array([[-30., 1, 2, 3, 4, 5, 70]]), 0, 1, 1, 5),
         [[0, 0, .25, .5, .75, 1, 1]])

    def number():
        kind = rnd.randrange(5)
        if kind == 0:
            return rnd.uniform(-1, 1)
        if kind == 1:
            return rnd.choice([BIG, -BIG, 5e-324, -5e-324, 0.0, 1.0, .1])
        if kind == 2:
            return 1 + rnd.randint(-9, 9) * 2.0**-52
        if kind == 3:
            return float(rnd.randint(-10, 10))
        return rnd.uniform(-1, 1) * 2.0**rnd.randint(-1000, 1023)

    tiny = F(5e-324)
    for _ in range(3000):
        v = [number() for _ in range(rnd.randint(2, 8))]
        l, u = sorted((number(), number()))
        if l == u or min(v) == max(v):
            continue
        p, q = min(v), max(v)
        if rnd.random() < .3:
            p, q = sorted((number(), number()))
            if p == q:
                continue
        got = rescale(np.array([v]), l, u, p, q)[0]
        assert got.min() >= l and got.max() <= u
        for x, g in zip(v, got):
            x = min(max(x, p), q)
            if x == p:
                assert g == l
            if x == q:
                assert g == u
            e = F(l) + (F(x) - F(p)) / (F(q) - F(p)) * (F(u) - F(l))
            err = abs(F(float(g)) - e)
            near = min(e - F(l), F(u) - e)
            assert err <= 6 * U * near + 2 * U * abs(e) + 2 * tiny, (v, l, u)

    # Tiny elements under a map that sends 0 to 0: relative accuracy.
    same(rescale(np.array([[-1., 1e-20, 1]]), -1, 1), [[-1, 1e-20, 1]])
    same(rescale(np.array([[-1., 0, -0.0, 1]]), -1, 1), [[-1, 0, 0, 1]])
    for _ in range(1000):
        i, j = rnd.randint(1, 9999), rnd.randint(1, 9999)
        e, g = rnd.randint(-900, 1000), rnd.randint(-900, 1000)
        m = 2 * rnd.randint(1, 2**37) + 1
        p, q = -math.ldexp(i * m, e - 53), math.ldexp(j * m, e - 53)
        l, u = -math.ldexp(i, g), math.ldexp(j, g)
        v = [p] + [rnd.uniform(-1, 1) * min(-p, q) * 2.0**-rnd.randint(0, 90)
                   for _ in range(5)] + [q]
        for x, r in zip(v[1:-1], rescale(np.array([v]), l, u)[0, 1:-1]):
            e_ = F(x) * F(u) / F(q)
            # Not tiny: up to 20 bits may have cancelled.
            rel = 4 if abs(x) < 2.0**-20 * min(-p, q) else 2**24
            assert abs(F(float(r)) - e_) <= rel * U * abs(e_) + tiny
    # Single: the ends are l and u rounded to single.
    for _ in range(300):
        l, u = sorted((rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        v = rng.standard_normal((1, 6)).astype(np.float32)
        r = rescale(v, l, u)
        assert r.dtype == np.float32
        assert r.min() == np.float32(l) and r.max() == np.float32(u)

    same(rescale(np.full((2, 2), 7.)), np.zeros((2, 2)))
    same(rescale(np.full((2, 2), 7.), 3, 4), np.full((2, 2), 3.))
    same(rescale(np.full((1, 2), 7.), 3, np.inf), [[np.nan, np.nan]])
    same(rescale(np.array([[1., 9]]), 3, 4, 5, 5), [[3, 3]])
    same(rescale(np.array([[1., np.nan, 3]])), [[0, np.nan, 1]])
    same(rescale(np.array([[np.nan, np.nan]])), [[np.nan, np.nan]])
    assert rescale(np.zeros((0, 3))).shape == (0, 3)
    c = np.array([[1., 2, 3], [4, 6, 8]])
    same(rescale(c, 0, 1, c.min(1, keepdims=True), c.max(1, keepdims=True)),
         [[0, .5, 1], [0, .5, 1]])
    inf, nan = np.inf, np.nan
    every = np.full((1, 5), nan)
    same(rescale(np.array([[1., inf, nan]])), every[:, :3])
    # Clipped to a finite given bound; NaN only where the bound is infinite.
    v = np.array([[1., -inf, 3, inf, nan]])
    same(rescale(v, 2, 4, 0, 2), [[3, 2, 4, 4, nan]])
    same(rescale(v, 2, 4, 0), every)
    same(rescale(v, 2, 4, None, 2), every)
    same(rescale(v[:, :3], 2, 4, 1), [[2, 2, 4]])
    same(rescale(-v[:, :3], 2, 4, None, -1), [[4, 4, 2]])
    c = np.array([[1., 1], [inf, 2], [3, 3]])
    same(rescale(c, 0, 1, c.min(0, keepdims=True), c.max(0, keepdims=True)),
         [[nan, 0], [nan, .5], [nan, 1]])
    same(rescale(c, 0, 1, 1, np.array([[3, 3]])), [[0, 0], [1, .5], [1, 1]])
    same(rescale(a, 0, 1, -inf), every)
    same(rescale(a, 0, 1, 0, inf), every)
    for k in range(4):
        args = [0., 1., 1., 5.]
        args[k] = nan
        same(rescale(a, *args), every)
    same(rescale(a, np.array([[0, nan, 0, 0, 0]])), [[0, nan, .5, .75, 1]])
    same(rescale(a, .1, .1), np.full((1, 5), .1))
    same(rescale(np.array([[1., nan, 3]]), 2, 2), [[2, nan, 2]])
    f = np.array([[0, 1, 2]], np.float32)
    r = rescale(f, 0, 1e39)
    assert r.dtype == np.float32
    same(r, [[0, inf, inf]])
    same(rescale(f, 0, 4e38), np.array([[0, 2e38, inf]], np.float32))
    refuses(rescale, a, 2, 1)
    refuses(rescale, a, inf, inf)
    refuses(rescale, a, -inf, 0)
    refuses(rescale, a, 0, np.inf)
    refuses(rescale, a, 0, 1, 5, 1)
    refuses(rescale, a, 0, 1, np.zeros((2, 1)))
    refuses(rescale, a + 1j)


for test in (check_null, check_zscore, check_zscore_mixed, check_rescale):
    test()
    print(test.__name__, "ok")
