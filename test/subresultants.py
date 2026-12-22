"""Independent Sylvester minors for Sage-mode univariate subresultants."""
from sage_all import *
import random as rng
from fractions import Fraction


def determinant(a):
    # Bareiss elimination over Q, with row pivoting.
    sign = prev = 1
    for i in range(len(a) - 1):
        if not a[i][i]:
            for k in range(i + 1, len(a)):
                if a[k][i]:
                    a[i], a[k] = a[k], a[i]
                    sign = -sign
                    break
            else:
                return 0
        pivot = a[i][i]
        for k in range(i + 1, len(a)):
            for t in range(i + 1, len(a)):
                v = pivot * a[k][t] - a[k][i] * a[i][t]
                a[k][t] = v // prev if isinstance(v, int) and isinstance(prev, int) else v / prev
        prev = pivot
    return sign * a[-1][-1]


def minors(a, b):
    if len(a) < len(b):
        a, b = b, a
    m, n = len(a) - 1, len(b) - 1
    rows = []
    for j in range(n):
        mat = []
        for f, count in [(a, n - j), (b, m - j)]:
            for k in range(count):
                mat.append([0] * k + f[::-1] + [0] * (count - k - 1))
        rows.append([determinant([r[:len(mat) - 1] + [r[-1 - i]] for r in mat]) for i in range(j + 1)])
    return rows


def check(R, f, g, rows):
    expected = [(j, R(c)) for j, c in enumerate(rows) if R(c)]
    got = f.subresultants(g)
    assert all(h.parent() == R for h in got)
    if R.base_ring() in (GF(101), GF(998244353)) and got:
        assert got[0]._raw is not None
    assert got == [h for j, h in expected], (R, f, g, expected, got)
    if f.degree() != g.degree():
        assert g.subresultants(f) == got
    if f.degree() < g.degree():
        f, g = g, f
    if rows:
        assert R(rows[0]) == R(f.resultant(g)), (f, g)
    h = f.gcd(g)
    if got:
        assert h.degree() == expected[0][0]
        assert h * got[0].leading_coefficient() == got[0] * h.leading_coefficient()
    else:
        assert h.degree() == g.degree()


# Sage 10.10, dense benchmark inputs. Fold every signed numerator
# and denominator in row order, including the large middle rows.
def pinned(base, n):
    from operator import xor
    R = PolynomialRing(base, "x")
    state = 123456789
    mask = 2**64 - 1

    def coeff():
        nonlocal state
        state = xor(state, (state << 13) & mask)
        state = xor(state, state >> 7)
        state = xor(state, (state << 17) & mask)
        return state - 2**63 if base is ZZ else QQ(state % 2**31) / 6

    a, b = [R([coeff() for i in range(n + 1)]) for _ in range(2)]
    rows = a.subresultants(b)
    h = 0
    for r in rows:
        for c in r.list():
            num, den = (int(c), 1) if base is ZZ else (int(c.numerator()), int(c.denominator()))
            h = (h * 65537 + num * 257 + den) % 1000000007
    return len(rows), h


assert pinned(ZZ, 64) == (64, 529681702)
assert pinned(QQ, 64) == (64, 101287834)

random_source = rng.Random(20261222)
cases = [
    ([1, 0, 1], [0, 1]),
    ([1, 2, 0, 0, 0, 3], [2, 0, 0, 0, 5]),  # degrees 1,1 with a missing index
    ([3, 0, 2, 0, 0, -4], [1, 0, 1, 0, 0, -2]),
    ([0, 0, 0, 4, 0, 2], [0, 0, 1, 3]),  # common x^2
    ([3, 0, 2], [6, 0, 4]),
    ([1, 1, 0, 2], [1, 0, 0, 2]),  # equal degrees
    ([1, 2, 0, 0, 0, 0, 1], [0, 1, 0, 1]),
    ([3], [1, 2]),
    ([1, 0, 0, 0, 0, 0, 0, 0, 0, -3], [1, 0, 0, 0, 0, 0, 0, 0, 0, 4]),  # drop to a constant
    ([0, 2, 3, 1], [0, 4, 5, 1]),  # common x(x+1)
]
for m, n in [(2, 3), (4, 4), (6, 3), (7, 6), (10, 8), (10, 10)]:
    def poly(d):
        return [random_source.randint(-6, 6) for _ in range(d)] + [random_source.choice([-5, 1, 3])]
    cases.append((poly(m), poly(n)))

for a, b in cases:
    rows = minors(a, b)
    for base in [ZZ, QQ, GF(101), GF(998244353), GF(2**61 - 1)]:
        R = PolynomialRing(base, "x")
        check(R, R(a), R(b), rows)
    # An unlucky prime may kill individual rows or reduce their degrees.
    for p in [2, 3, 5]:
        if a[-1] % p and b[-1] % p:
            R = PolynomialRing(GF(p), "x")
            check(R, R(a), R(b), rows)

assert minors(*cases[1]) == [[3637], [400, 320], [0, 0, 0], [25, 20, 0, 0]]
R = PolynomialRing(QQ, "x")
for a, b in cases[1:5]:
    u, v = [Fraction(x, 2) for x in a], [Fraction(x, 3) for x in b]
    check(R, R(u), R(v), minors(u, v))

u = [Fraction(2, 3), Fraction(-5, 7), Fraction(3, 10), Fraction(1, 6)]
v = [Fraction(5, 14), Fraction(-7, 12), Fraction(3, 8)]
check(R, R(u), R(v), minors(u, v))

K = GF(9, "a")
t = K.gen()
R = PolynomialRing(K, "x")
# Compute extension-field determinants directly by the same elimination.
a, b = [t, t + 1, K(0), K(0), K(1)], [t + 1, K(0), K(0), t]
check(R, R(a), R(b), minors(a, b))
for base in [ZZ, QQ, GF(101), K]:
    R = PolynomialRing(base, "x")
    for f, g in [(R(0), R.gen()), (R.gen(), R(0)), (R(0), R(0))]:
        try:
            f.subresultants(g)
        except ZeroDivisionError as e:
            assert str(e) == "Pseudo-division by zero is not possible"
        else:
            raise AssertionError("zero input accepted")
    assert R.gen().subresultants(R(1)) == []
# Refuse the triangular output before computing or packing the sequence.
import _capacity
old_heap, old_share = _capacity.heap_figure, _capacity.poly_share
try:
    _capacity.heap_figure = _capacity.poly_share = lambda: 1024
    for base in [ZZ, QQ, GF(101), K]:
        x = PolynomialRing(base, "x").gen()
        try:
            (x**20 + 1).subresultants(x**19 + 1)
        except MemoryError as e:
            assert type(e).__name__ == "SagebrushMemoryError"
        else:
            raise AssertionError("subresultants exceeded the memory share")
finally:
    _capacity.heap_figure, _capacity.poly_share = old_heap, old_share
print("ok subresultants")
