"""NAME.arb.npy: values from Arb's balls through python-flint, used as a black box: three doubles (their unevaluated sum),
NaN where no precision up to 40,000 bits gives 100 correct bits. Polynomials are summed exactly, in integers."""
import sys
from fractions import Fraction
from multiprocessing import Pool
import numpy as np
from flint import arb, ctx


def split(v):
    # an exact fraction as three doubles; past the largest double, an infinity
    out = []
    for _ in range(3):
        try:
            h = float(v)
        except OverflowError:
            return [float("inf") if v > 0 else float("-inf"), 0.0, 0.0]
        out.append(h)
        v -= Fraction(h)
    return out


def polynomial(n, b, c, x):
    # Horner's rule on integers: p/q = 1 + r_k p/q
    p, q = 1, 1
    for k in range(n - 1, -1, -1):
        r = (k - n) * (b + k) * x / ((c + k) * (k + 1))
        p, q = q * r.denominator + r.numerator * p, q * r.denominator
    return Fraction(p, q)


def fraction(ball):
    man, exp = ball.mid().man_exp()
    return Fraction(int(man)) * Fraction(2) ** int(exp)


def row(r):
    a, b, c, x = map(float, r)
    f = [Fraction(t) for t in (a, b, c, x)]
    whole = lambda t: t <= 0 and t == int(t)
    for p, q in ((0, 1), (1, 0)):
        if whole(r[p]) and not (whole(c) and c >= r[p]):
            return split(polynomial(int(-r[p]), f[q], f[2], f[3]))
    if whole(c):
        return [float("nan")] * 3
    prec = 200
    while prec <= 40000:
        ctx.prec = prec
        y = arb(x).hypgeom_2f1(arb(a), arb(b), arb(c))
        if y.is_finite() and y.rel_accuracy_bits() >= 100:
            return split(fraction(y))
        prec *= 2
    return [float("nan")] * 3


if __name__ == "__main__":
    with Pool() as pool:
        for name in sys.argv[1:]:
            name, _, count = name.partition(":")
            rows = np.load(name + ".npy").T[:int(count) if count else None]
            ref = np.array(pool.map(row, rows, chunksize=4))
            np.save(name + ".arb.npy", ref)
            print(name, len(ref), "unresolved", int(np.isnan(ref[:, 0]).sum()), flush=True)
