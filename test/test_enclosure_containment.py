"""Independent rational containment checks. Run with Python 3 from the checkout."""

from fractions import Fraction as Q
from functools import lru_cache
from pathlib import Path
from random import Random
import sys

sys.path.append(str(Path(__file__).resolve().parents[1] / "lib"))
from _sage_real import RealIntervalField
from _sage_balls import ComplexIntervalField, RealBallField, ComplexBallField


@lru_cache(None)
def elementary(x):
    """Bracket sin, cos, exp and sinh by rational Taylor polynomials.

    For |x| <= 1 all four derivatives of any order are bounded by 3.
    The order-40 remainder is therefore at most 3 |x|^41 / 41!.
    """
    term = c = e = Q(1)
    s = h = Q(0)
    for k in range(1, 41):
        term *= x / k
        e += term
        if k % 2:
            h += term
            s += (-1)**(k // 2) * term
        else:
            c += (-1)**(k // 2) * term
    err = 3 * abs(term * x) / 41
    return s, c, e, h, err


def check(v, x, err=0):
    assert v._lo <= x - err <= x + err <= v._hi, (v._lo, x, err, v._hi)


def test_containment():
    f = RealIntervalField(53)
    for n in (-1, -2, -3, -4, -6):
        for interval, samples in ((f(-3, 2), [-3, -1, 1, 2]), (f(0, 2), [1, 2]),
                                  (f(-2, f(0)), [-2, -1])):
            for x in samples:
                check(interval**n, Q(x)**n)
    # A positive upper zero on a negative interval can reverse the
    # reciprocal endpoints. Never return an empty enclosure silently.
    for n in (-1, -3, -4):
        try:
            v = f(-2, 0)**n
        except ArithmeticError:
            continue
        check(v, Q(-1)**n)
    rng = Random(72983)

    def sample(field, low=-64, high=64):
        a, b = sorted((rng.randint(low, high), rng.randint(low, high)))
        return field(Q(a, 64), Q(b, 64)), Q(rng.randint(a, b), 64)

    for _ in range(5000):
        p = rng.choice((8, 24, 53, 83))
        f = RealIntervalField(p)
        a, x = sample(f)
        b, y = sample(f, 1)
        check(-a, -x)
        check(abs(a), abs(x))
        check(a + b, x + y)
        check(a - b, x - y)
        check(a * b, x * y)
        check(a / b, x / y)
        check(a**2, x**2)
        check(a**3, x**3)
        check(b**-3, y**-3)
        if x != y:
            check((a - b)**-2, (x - y)**-2)
        else:
            check(b**-2, y**-2)
        r = b.sqrt()
        assert 0 <= r._lo and r._lo**2 <= y <= r._hi**2
        s, c, e, h, err = elementary(x)
        check(a.sin(), s, err)
        check(a.cos(), c, err)
        check(a.exp(), e, err)
        check(a.sinh(), h, err)
        # cos(x) >= 1/2 on this domain.
        check(a.tan(), s/c, 8 * err)
        check(a.exp().log(), x)
        z = ComplexIntervalField(p)(a, b)
        square = z**2
        check(square.real(), x*x - y*y)
        check(square.imag(), 2*x*y)
        rbf = RealBallField(p)
        u, ball = rbf(a), rbf(b)
        check(abs(u), abs(x))
        check(u + ball, x + y)
        check(u - ball, x - y)
        check(u * ball, x * y)
        check(u / ball, x / y)
        check(u.exp(), e, err)
        # Only take the real root when the entire ball is nonnegative.
        if ball._lo >= 0:
            root = ball.sqrt()
            assert max(0, root._lo)**2 <= y <= root._hi**2
        modulus = abs(ComplexBallField(p)(a, b))
        assert max(0, modulus._lo)**2 <= x*x + y*y <= modulus._hi**2


if __name__ == "__main__":
    test_containment()
