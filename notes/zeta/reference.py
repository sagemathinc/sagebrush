"""High-precision real zeta, and the pinned rows of test/scipy_zeta_fast.py.

    node dist/src/cli.js test/scipy_zeta_fast.py | python reference.py > new.out

replaces the last column of the test's output by the reference and reports
on stderr how far Sagebrush was. Needs mpmath, and SciPy 1.18.1 for the
conventions at nan, infinities, poles and x < 1.
"""
import math
import sys
from mpmath import mp, mpf

inf, nan = math.inf, math.nan


def shifted(s, q):
    """zeta(s, q), q > 0, by Euler-Maclaurin from v >= 40 + s/2 with 40
    corrections (relative remainder below 2^-125). mp.zeta(s, q) can stop
    too soon when the value is tiny."""
    head, n = mpf(0), max(0, int(mp.ceil(40 + min(s, 2000)/2 - q)))
    for k in range(n):
        term = mp.power(q + k, -s)
        head += term
        if term * (1 + (q + k)/(s - 1)) < head * mp.eps:
            return head
    v = q + n
    t, f = v/(s - 1) + mpf(1)/2, s/v
    for j in range(1, 41):
        t += mp.bernoulli(2*j)/mp.factorial(2*j) * f
        f *= (s + 2*j - 1)*(s + 2*j)/v**2
    return head + mp.power(v, -s)*t


def exact(x, q=None):
    """The value at doubles x (> 1 with q) and q, not at a pole."""
    x = mpf(x)
    if q is None:
        if x > 1200:
            return mpf(1)
        if abs(x) < mpf(2)**-100:  # 1 - x would round to the pole
            return -mpf(1)/2 - x*mp.log(2*mp.pi)/2
        if x >= 0:
            return mp.zeta(x)
        r = mp.fmod(x, 4)  # exact, so the sine is right next to its zeros
        return 2*(2*mp.pi)**(x - 1)*mp.sin(mp.pi*r/2)*mp.gamma(1 - x)*mp.zeta(1 - x)
    if q > 0:
        return shifted(x, mpf(q))
    # Odd x can cancel to a tail near |q|^-x: raise the precision until the
    # sum keeps 40 digits.
    n = math.ceil(-q)
    start = mp.prec
    while True:
        terms = [(mpf(q) + k)**(-int(x)) for k in range(n)] + [shifted(x, mpf(q) + n)]
        y = mp.fsum(terms)
        if abs(y) > max(map(abs, terms)) * mpf(2)**(140 - mp.prec):
            mp.prec = start
            return y
        mp.prec *= 2


def nearest(y):
    """A double, once rounded: mpmath's float() truncates subnormals."""
    if abs(y) >= mpf(2)**1024 - mpf(2)**970:
        return math.copysign(inf, y)
    if abs(y) < mpf(2)**-1022:
        return math.ldexp(int(mp.nint(y*mpf(2)**1074)), -1074)
    return float(y)


def convention(x, q=None):
    if not math.isfinite(x) or q is None:
        return not math.isfinite(x) or x == 1 or (x < 0 and x % 2 == 0)
    return not math.isfinite(q) or x <= 1 or (q <= 0 and (q % 1 == 0 or x % 1 != 0))


def main():
    from scipy.special import zeta
    mp.prec = 200
    worst = {}
    for line in sys.stdin:
        *args, y = eval(line, {"inf": inf, "nan": nan})
        if convention(*args):
            ref = float(zeta(*args))
        elif len(args) == 2 and args[0] > 1100 and args[1] > 0:
            # One term is left, and its exponent can be past mpmath's reach.
            ref = nearest(mp.power(mpf(args[1]), -mpf(args[0]))) if args[0] < 1e30 else (
                inf if args[1] < 1 else float(args[1] == 1))
        else:
            ref = nearest(exact(*args))
        if not (ref == y or (ref != ref and y != y)):
            ulps = abs(y - ref)/math.ulp(ref) if math.isfinite(ref) and math.isfinite(y) else inf
            print(tuple(args), "Sagebrush", y, "reference", ref, "ulps", ulps, file=sys.stderr)
            side = "x < 0" if args[0] < 0 else "x > 0"
            worst[side] = max(worst.get(side, 0), ulps)
        print(tuple(args) + (ref,))
    print("worst", worst, file=sys.stderr)


if __name__ == "__main__":
    main()
