"""Univariate xgcd over ZZ, QQ and GF(p) against independent pure-Python
algorithms: the Sylvester system solved by elimination over Q, and Euclid."""
from sage_all import *
import random as rng
import _sage_ff as FF
import _sage_poly as SP
from fractions import Fraction

checked = 0


def solve(rows, rhs):
    """v with v * rows = rhs over Q, and det(rows) (square, invertible)."""
    n = len(rows)
    a = [[Fraction(rows[j][i]) for j in range(n)] + [Fraction(rhs[i])] for i in range(n)]
    det = Fraction(1)
    for i in range(n):
        k = next((k for k in range(i, n) if a[k][i]), None)
        if k is None:
            return None, 0
        if k != i:
            a[i], a[k] = a[k], a[i]
            det = -det
        det *= a[i][i]
        a[i] = [x / a[i][i] for x in a[i]]
        for k in range(n):
            if k != i and a[k][i]:
                c = a[k][i]
                a[k] = [x - c * y for x, y in zip(a[k], a[i])]
    return [r[-1] for r in a], det


def sylvester(f, g):
    """(r, s, t) by the definition, or None when Res(f, g) = 0."""
    m, n = len(f) - 1, len(g) - 1
    rows = [[0] * i + f[::-1] + [0] * (n - 1 - i) for i in range(n)]
    rows += [[0] * i + g[::-1] + [0] * (m - 1 - i) for i in range(m)]
    v, det = solve(rows, [0] * (m + n - 1) + [1])
    if not det:
        return None
    v = [x * det for x in v]
    return det, v[:n][::-1], v[n:][::-1]


def trim(v):
    v = list(v)
    while v and not v[-1]:
        v.pop()
    return v


def euclid(a, b):
    """The extended Euclidean algorithm over Q on coefficient lists."""
    def step(u, q, v):
        w = u + [Fraction(0)] * (len(q) + len(v) - 1 - len(u)) if v else u[:]
        for i, c in enumerate(q):
            for j, d in enumerate(v):
                w[i + j] -= c * d
        return trim(w)
    r0, r1 = [Fraction(x) for x in a], [Fraction(x) for x in b]
    s0, s1, t0, t1 = [Fraction(1)], [], [], [Fraction(1)]
    while r1:
        q, r = [Fraction(0)] * max(len(r0) - len(r1) + 1, 0), r0[:]
        for i in reversed(range(len(q))):
            q[i] = r[i + len(r1) - 1] / r1[-1]
            for j, d in enumerate(r1):
                r[i + j] -= q[i] * d
        r0, r1 = r1, trim(r)
        s0, s1 = s1, step(s0, q, s1)
        t0, t1 = t1, step(t0, q, t1)
    return tuple([c / r0[-1] for c in v] for v in (r0, s0, t0))


def coeffs(n, bits):
    v = [rng.randrange(-2**bits, 2**bits + 1) for _ in range(n + 1)]
    v[n] = v[n] or 1
    return v


rng.seed(20261222)
Z, Q = PolynomialRing(ZZ, "x"), PolynomialRing(QQ, "x")

def times(a, b):
    r = [0] * (len(a) + len(b) - 1) if a and b else []
    for i, c in enumerate(a):
        for j, d in enumerate(b):
            r[i + j] += c * d
    return r


def identity(r, s, f, t, g):
    """r = s f + t g, on coefficient lists."""
    u, v = times(s, f), times(t, g)
    n = max(len(u), len(v))
    return trim([x + y for x, y in zip(u + [0] * (n - len(u)), v + [0] * (n - len(v)))]) == r


def zz_kind(f, g):
    """Check Z(f).xgcd(Z(g)) against its rule; the rule's name."""
    from math import gcd as igcd, lcm
    F, G = Z(f), Z(g)
    got = F.xgcd(G)
    ints = lambda u: [int(c) for c in u.list()]
    if not f or not g:
        # the other argument itself, with integer cofactors
        r, s, t = got
        assert r.parent() is Z and s.parent() is ZZ and t.parent() is ZZ, (f, g)
        assert (ints(r), s, t) == ((g, 0, 1) if not f else (f, 1, 0)), (f, g, got)
        assert r == s * F + t * G
        return "zero"
    if len(f) == len(g) == 1:
        r, s, t = got
        assert all(u.parent() is ZZ for u in got), (f, g)
        assert r == igcd(f[0], g[0]) and r == s * f[0] + t * g[0], (f, g, got)
        assert got == ZZ(f[0]).xgcd(ZZ(g[0]))
        return "constants"
    assert all(u.parent() is Z for u in got), (f, g)
    r, s, t = [ints(u) for u in got]
    assert identity(r, s, f, t, g), (f, g, got)
    m, n = len(f) - 1, len(g) - 1
    h, u, v = euclid(f, g)
    if len(h) == 1:
        # the longer one's rows first in the Sylvester matrix
        det, su, tu = sylvester(f, g) if m and n else (Fraction((f[0]**n if n else g[0]**m)), None, None)
        sign = -1 if m < n and m * n % 2 else 1
        assert r == [sign * det], (f, g, got)
        if su is not None:
            assert (s, t) == (trim([sign * c for c in su]), trim([sign * c for c in tu])), (f, g)
        assert len(s) <= n and len(t) <= m
        # Hadamard's bounds, squared
        F2, G2 = sum(c * c for c in f), sum(c * c for c in g)
        assert r[0]**2 <= F2**n * G2**m
        assert all(c * c <= F2**(n - 1) * G2**m for c in s) and all(c * c <= F2**n * G2**(m - 1) for c in t)
        return "coprime -" if sign < 0 else "coprime +"
    # the least multiple of the monic triple that is integral
    D = lcm(*[c.denominator for w in (h, u, v) for c in w])
    assert [r, s, t] == [[D * c for c in w] for w in (h, u, v)], (f, g, got)
    assert len(s) <= max(len(g) - len(h), 1) and len(t) <= max(len(f) - len(h), 1)
    assert r[-1] == D and igcd(*(r + s + t)) == 1
    return "common factor"


# ZZ: every rule, on random pairs of degrees 0 to 7, some with a planted factor
kinds = {}
for i in range(1500):
    bits = [1, 2, 5, 40][i % 4]
    f, g = coeffs(rng.randrange(8), bits), coeffs(rng.randrange(8), bits)
    if i % 3 == 0:
        h = coeffs(rng.randrange(1, 4), 2)
        f, g = times(f[:5 - i % 2] if any(f[:5 - i % 2]) else f, h), times(g, h)
        f = trim(f)
    if i % 50 == 1:
        f = []
    if i % 50 == 2:
        g = []
    if i % 25 == 3:
        f, g = f[-1:], g[-1:]
    k = zz_kind(f, g)
    kinds[k] = kinds.get(k, 0) + 1
    checked += 1
assert set(kinds) == {"zero", "constants", "coprime +", "coprime -", "common factor"} and min(kinds.values()) >= 25, kinds
# uneven, longer and larger ones
for m, n, bits in [(1, 1, 3), (1, 6, 70), (6, 1, 2), (1, 25, 9), (5, 3, 200), (3, 9, 40), (11, 10, 64), (14, 14, 5), (3, 25, 12)]:
    for k in [0, 0, 1, 4]:
        h = coeffs(k, bits // 2 + 1)
        zz_kind(times(coeffs(m, bits), h), times(coeffs(n, bits // 2 + 1), h))
        checked += 1
# constants, contents, divisors, equal and opposite arguments, zeros
x3 = [[-6], [4], [1], [-1], [2**70], [], [0, 6], [0, 4], [0, -1], [-2, 0, 2], [-4, 4], [-1, -1, -1], [2, 1, -1, -2, -1, 1], [3, 0, -3], [5, 1]]
for f in x3:
    for g in x3:
        zz_kind(f, g)
        checked += 1
# Sage 10.10's values
for f, g, want in [
    ([-3, 1], [-3, 3, 1, -3], ([66], [-21, -8, -3], [-1])),
    ([0, 6], [0, 4], ([0, 4], [], [1])),
    ([-2, 0, 2], [-4, 4], ([-4, 4], [], [1])),
    ([-1, -1, -1], [2, 1, -1, -2, -1, 1], ([1, 1, 1], [-1], [])),
]:
    assert Z(f).xgcd(Z(g)) == tuple([Z(c) for c in want]), (f, g)
assert Z(4).xgcd(Z(6)) == (2, -1, 1)
# a common factor beside large cofactors: the identity modulo a prime
f, g, h = [Z(coeffs(d, 60)) for d in (60, 55, 7)]
r, s, t = (f * h).xgcd(g * h)
assert r.degree() == 7 and s.degree() < 55 and t.degree() < 60 and r == s * (f * h) + t * (g * h)
assert gcd([r.content(), s.content(), t.content()]) == 1

# QQ: Euclid's cofactors, common factors, constants and zeros included
def rational(n, bits):
    return [Fraction(c, rng.randrange(1, 30)) for c in coeffs(n, bits)]


for m, n, k in [(0, 0, 0), (0, 4, 0), (4, 0, 0), (0, 0, 3), (0, 3, 2), (3, 0, 2), (5, 6, 0), (6, 5, 2), (12, 9, 1), (2, 17, 3), (9, 9, 6)]:
    for bits in [2, 50]:
        h = Q(rational(k, bits))
        f, g = Q(rational(m, bits)) * h, Q(rational(n, bits)) * h
        want = euclid([Fraction(c) for c in f.list()], [Fraction(c) for c in g.list()])
        got = f.xgcd(g)
        assert all(u.parent() is Q for u in got)
        assert tuple([Fraction(c) for c in u.list()] for u in got) == want, (f, g)
        # integral coefficients are ints and the others Rationals, reduced
        assert all(type(c) is int or (type(c) is type(QQ(1) / 2) and c.denominator() > 1) for u in got for c in u._c)
        checked += 1
f = Q([Fraction(1, 2), 3])
assert f.xgcd(Q(0)) == (f.monic(), Q(Fraction(1, 3)), Q(0)) and Q(0).xgcd(f) == (f.monic(), Q(0), Q(Fraction(1, 3)))
assert Q(0).xgcd(Q(0)) == (Q(0), Q(0), Q(0))
assert Z([1, 0, 1]).xgcd(Q([0, 1])) == (Q(1), Q(1), Q([0, -1]))

# GF(p): the engine against the Python loop it replaces
engine_op, prime = FF._engine_bin_op, FF._engine_prime
for p in [2, 3, 101, 65537, 998244353, 2**61 - 1, 9223372036854775783]:
    R = PolynomialRing(GF(p), "x")
    for m, n, k in [(0, 0, 0), (0, 5, 0), (5, 0, 0), (0, 3, 4), (4, 0, 4), (12, 13, 0), (30, 7, 3), (7, 30, 3), (25, 25, 0), (0, 0, 6)]:
        mk = lambda d: R([rng.randrange(p) for _ in range(d)] + [rng.randrange(1, p)])
        h = mk(k)
        f, g = mk(m) * h, mk(n) * h
        for a, b in [(f, g), (f, R(0)), (R(0), g), (R(0), R(0))]:
            got = a.xgcd(b)
            FF._engine_bin_op = lambda *args: None
            try:
                want = a.xgcd(b)
            finally:
                FF._engine_bin_op = engine_op
            assert got == want and all(u.parent() is R for u in got), (p, a, b, got, want)
            assert [str(u) for u in got] == [str(u) for u in want]
            checked += 1
        assert f.xgcd(g)[0]._raw is not None

# a zero argument: the other one unchanged below 2^64, monic above (as Sage)
for p, monic in [(2, False), (7, False), (9223372036854775783, False), (9223372036854775837, False), (2**64 - 59, False), (2**64 + 13, True)]:
    R = PolynomialRing(GF(p), "x")
    f = R([1, p - 1])
    want = f.monic() if monic else f
    u = R([want.leading_coefficient() / f.leading_coefficient()])
    assert f.xgcd(R(0)) == (want, u, R(0)) and R(0).xgcd(f) == (want, R(0), u)
    assert f.gcd(R(0)) == R(0).gcd(f) == want
    assert R(0).xgcd(R(0)) == ((R(0), R(1), R(0)) if monic else (R(0), R(0), R(1)))
    checked += 5

# the half-gcd through the built engine, with no Python remainder
def no_quo_rem(self, other):
    raise AssertionError("Python division in a prime-field xgcd")


saved = FF.Polynomial_ff.quo_rem
FF.Polynomial_ff.quo_rem = no_quo_rem
try:
    for p in [998244353, 2**61 - 1, 9223372036854775783]:
        R = PolynomialRing(GF(p), "x")
        for m, n in [(1024, 1023), (1025, 1024), (5000, 4999), (1100, 6000)]:
            f = R([31*i*i + 5*i + 23 for i in range(m)] + [p - 1])
            g = R([i**3 + 17 for i in range(n)] + [3])
            d, s, t = f.xgcd(g)
            assert d == f.gcd(g) == s * f + t * g
            assert s.degree() < n - d.degree() and t.degree() < m - d.degree()
            checked += 1
finally:
    FF.Polynomial_ff.quo_rem = saved

# Refuse packing before the first conversion to a word array.
import _capacity
saved_figure, saved_words = _capacity.heap_figure, FF._words
try:
    _capacity.heap_figure = lambda: 1024
    FF._words = None
    try:
        f.xgcd(g)
        raise AssertionError("packing was not refused")
    except MemoryError as exc:
        assert type(exc).__name__ == "SagebrushMemoryError"
finally:
    _capacity.heap_figure, FF._words = saved_figure, saved_words
# cofactors that cannot fit: the engine's reservation refuses, not a crash
try:
    Z([2**100000 + 1] + [0] * 99999 + [1]).xgcd(Z([3**60000] + [0] * 9999 + [1]))
    raise AssertionError("cofactors of about 10^14 bits were not refused")
except MemoryError:
    checked += 1
print("ok xgcd", checked)
