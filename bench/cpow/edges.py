"""Complex powers whose factors |z| ** re(w) and exp(-im(w) arg z), or their product, leave the normal doubles, with the
exact results by mpmath (90 digits): python3 bench/cpow/edges.py [N] [seed] > FILE.
test/complex_pow_edges.txt is the output for N = 40, seed 1; test/complex-pow-edges.test.ts reads it.

N rows of each kind: kind, the four doubles of z and w (hexadecimal), the two parts of z ** w (the nearest doubles, inf past the
largest). Kinds: over1, under1, over2, under2 (that factor past the range, the result ordinary), top (the magnitude in 1
to sqrt(2) times the largest double, both parts finite), sub (a magnitude below 2^-1022), real (im(w) = 0, the result
near either end), near1 (|z| within 2^-30 of 1, re(w) huge, the
rounded |z|'s power past the range), small, large (z subnormal, |z| past the largest double),
inf and zero (a part too large; both parts too small)."""
import random
import sys
from mpmath import mp, mpf, mpc, log, exp, ldexp, pi, sqrt

N = int(sys.argv[1]) if len(sys.argv) > 1 else 40
R = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 1)
MAX, MIN = sys.float_info.max, sys.float_info.min
LO, HI = float(log(mpf(MIN))), float(log(mpf(MAX)))


def power(z, w):
    mp.dps = 90
    return exp(mpc(w) * log(mpc(z)))


def base(a=-3.0, b=3.0):
    """a number of size e^a to e^b, any argument"""
    t = R.uniform(-3.1, 3.1)
    p = exp(mpc(R.uniform(a, b), t))
    return complex(float(p.real), float(p.imag))


def solve(z, x, first):
    """w with re(w) log|z| = first and the magnitude's logarithm x"""
    l = log(mpc(z))
    return complex(float(first / l.real), float((first - x) / l.imag))


def draw(kind):
    z = base()
    sign = 1 if R.random() < 0.5 else -1
    if kind in ("over1", "under1", "over2", "under2"):
        first = R.uniform(720, 5000) * (1 if kind in ("over1", "under2") else -1)
        return z, solve(z, R.uniform(-600, 600), first)
    if kind == "top":
        return z, solve(z, HI + R.uniform(0, 0.3465), R.uniform(-1500, 1500))
    if kind == "sub":
        return z, solve(z, LO - R.uniform(0, 36), R.uniform(-1500, 1500))
    if kind == "real":
        x = R.choice([HI + R.uniform(0, 0.3465), LO - R.uniform(0, 36)])
        return z, complex(float(x / log(abs(mpc(z)))), 0.0)
    if kind == "near1":
        # (its argument small, or re(w) arg z would have no correct digit)
        d = sign * 2.0 ** -R.uniform(30, 52)
        z = complex(1 + d, R.uniform(0.1, 1) * 2.0 ** -R.uniform(26, 45))
        x = R.choice([HI + R.uniform(0, 0.3465), LO - R.uniform(0, 30)])
        w = float(x / log(abs(mpc(z))))
        # (only where the rounded length's power is past the range: elsewhere cpow uses it, wrong by up to e^(w 2^-53))
        l = w * log(mpf(float(abs(mpc(z)))))
        return (z, complex(w, 0.0)) if l > HI + 1e-6 or l < LO - 1e-6 else None
    if kind == "small":
        z = complex(R.uniform(-1, 1) * MIN, R.uniform(-1, 1) * MIN)
        return z, solve(z, R.uniform(-600, 600), R.uniform(720, 3000) * sign)
    if kind == "large":
        z = complex(R.uniform(0.75, 1) * MAX * sign, R.uniform(0.75, 1) * MAX)
        return z, solve(z, R.uniform(-600, 600), R.uniform(-3000, 3000))
    if kind == "inf":
        return z, solve(z, HI + R.uniform(0.36, 800), R.uniform(-1500, 1500))
    return z, solve(z, LO - R.uniform(37.5, 800), R.uniform(-1500, 1500))


print("# bench/cpow/edges.py", N, sys.argv[2] if len(sys.argv) > 2 else 1)
for kind in "over1 under1 over2 under2 top sub real near1 small large inf zero".split():
    n = 0
    while n < N:
        row = draw(kind)
        if row is None:
            continue
        z, w = row
        if w.imag == 0 and w.real == int(w.real) and abs(w.real) <= 100:
            continue  # (repeated multiplication's)
        p = power(z, w)
        parts = [float(p.real), float(p.imag)]
        if (kind == "inf") != (float("inf") in map(abs, parts)):
            continue
        n += 1
        print(kind, *(v.hex() for v in (z.real, z.imag, w.real, w.imag, *parts)))
