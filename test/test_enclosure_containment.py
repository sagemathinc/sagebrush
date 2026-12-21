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


@lru_cache(None)
def atan_bounds(x):
    """Alternating series on [-1/2, 1/2], reducing once by atan(1/2)."""
    if x < 0:
        a, b = atan_bounds(-x)
        return -b, -a
    if 2*x > 1:
        a, b = atan_bounds(Q(1, 2))
        c, d = atan_bounds((2*x - 1) / (2 + x))
        return a+c, b+d
    term, total = x, Q(0)
    for k in range(60):
        total += term / (2*k + 1)
        term *= -x*x
    return total, total + term/121


def check(v, x, err=0):
    assert v._lo <= x - err <= x + err <= v._hi, (v._lo, x, err, v._hi)


def check_ball(b):
    # Compare exact dyadics. Mixed-precision subtraction would first
    # round the midpoint to the radius field (at most 30 bits).
    lower, upper = b.lower(), b.upper()
    lo, hi = lower._q(), upper._q()
    assert lo == b._mid - b._rad and hi == b._mid + b._rad
    assert lower in b and upper in b and b in b
    assert b.contains_zero() == (lo <= 0 <= hi)
    for x in (-2, -1, 0, 1, 2):
        assert (x in b) == (lo <= x <= hi)


def test_ball_endpoints():
    for p in (8, 24, 53, 83):
        real, cbf = RealBallField(p), ComplexBallField(p)
        near = real(Q(1, 8), Q(1, 16))
        for b in (real(0, 1), real(-1, 2), real(-2, 1), real(0, 20), near):
            a = abs(b)
            assert a._mid == abs(b._mid) and a._rad == b._rad
            for v in (b, -b, a, -a, RealBallField(p+1)(a), b + near, b - near,
                      b * near, b / near, b**2, b**3, b.sin(), b.cos(), b.exp(),
                      b.sinh(), b.cosh(), b.tanh(), b.arctan(), a.sin(), a.exp()):
                check_ball(v)
            positive = b.exp()
            for v in (positive.sqrt(), positive.log(), 1/positive, positive**-2):
                check_ball(v)
            z = cbf(b, near)
            for v in (abs(cbf(b)), abs(cbf(0, b)), abs(z), z.arg()):
                check_ball(v)
            for w in (-z, z.conjugate(), z.exp(), z + z, z - z, z*z, z/z, z**2):
                check_ball(w.real())
                check_ball(w.imag())
                assert w.contains_zero() == (0 in w)
        for v in (near.sqrt(), near.log(), abs(cbf(real(2, 1), 1))):
            check_ball(v)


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
    # An upper bound alone cannot distinguish exp([-1,1]) from a
    # ball that extends across zero. Exercise both downstream domains.
    for p in (8, 24, 53, 83):
        real, complex_field = RealBallField(p), ComplexBallField(p)
        for r in (1, 2, 10, 20):
            wide = real(0, r)
            image = wide.exp()
            assert image._lo > 0 and (1/image)._lo > 0
            assert (image * 2)._lo > 0 and (image / 2)._lo > 0
            assert wide in abs(wide)
            check(image.log(), Q(0))
            assert image.sqrt()._lo > 0 and wide.cosh()._lo > 0
            assert (wide**2)._lo == 0
            assert abs(complex_field(wide, 1))._lo >= 0
        positive = real(2, 1)
        for v in (positive.exp().log(), positive.exp().sqrt(), positive**2,
                  positive**-2, abs(-positive), positive.sinh(), positive.tanh(),
                  positive.arctan(), complex_field(positive, 1).arg()):
            assert v._lo > 0
        z = complex_field(real(0, 1), real(1, Q(1, 2))).exp()
        assert z.real()._lo > 0 and z.imag()._lo > 0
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
        assert abs(u)._lo == abs(u._mid) - u._rad
        check(abs(u), abs(x))
        check(u + ball, x + y)
        check(u - ball, x - y)
        check(u * ball, x * y)
        check(u / ball, x / y)
        check(u**2, x**2)
        check(u**3, x**3)
        check(ball**-2, y**-2)
        image = u.exp()
        assert image._lo > 0
        check(image, e, err)
        check(image.log(), x)
        check(1/image, elementary(-x)[2], err)
        check(u.sin(), s, err)
        check(u.cos(), c, err)
        check(u.sinh(), h, err)
        ch = (e + elementary(-x)[2]) / 2
        check(u.cosh(), ch, err)
        check(u.tanh(), h/ch, 3*err)
        lo, hi = atan_bounds(x)
        angle = u.arctan()
        assert angle._lo <= lo <= hi <= angle._hi
        root = ball.sqrt()
        assert 0 <= root._lo and root._lo**2 <= y <= root._hi**2
        cbf = ComplexBallField(p)
        modulus = abs(cbf(a, b))
        assert 0 <= modulus._lo and modulus._lo**2 <= x*x + y*y <= modulus._hi**2
        z = cbf(a, b).exp()
        sy, cy, _, _, err_y = elementary(y)
        check(z.real(), e*cy, err + 3*err_y)
        check(z.imag(), e*sy, err + 3*err_y)


if __name__ == "__main__":
    test_ball_endpoints()
    test_containment()
