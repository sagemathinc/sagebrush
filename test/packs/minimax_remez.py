# Best uniform approximation (_packs.minimax_remez over engine/algo-minimax-remez).  No library has this function: the
# expected numbers are closed forms (x^(n+1): 2^-n; |x| of degree 2: 1/8; T_n: 1), numbers of the pack's own program run
# natively, which two independent methods checked.
import math
from fractions import Fraction
import numpy as np
import _skltree
from _packs.minimax_remez import minimax


def show(tag, r, exact=None):
    held = "" if exact is None else f" {r.lower * (1 - 1e-13) <= exact <= r.upper * (1 + 1e-13)}"
    print(f"{tag}: {r.status} {r.error:.8e} {r.lower <= r.error <= r.upper}{held} {len(r.reference)} {r.defect} {r.pole_free}")


def refused(tag, f):
    try:
        f()
    except Exception as e:
        print(f"{tag}: {type(e).__name__}: {e}")
    else:
        print(f"{tag}: not refused")


# memory (first, while nothing else holds any): with a bound just large enough, a call is refused before the first call of
# f or not at all
bound, calls = 4e6, 0
def noise(x):
    global calls
    calls += 1
    return hash(x) * 2654435761 >> 9 & 1  # (0 or 1: every second sample of the error is an extremum)
while True:
    _skltree._test_bound(int(bound))
    try:
        minimax(noise, 3, breakpoints=np.linspace(-1, 1, 201), f_rel_err=0.5, tol=0.5, max_iter=1)
        print("memory: run", calls > 0, bound < 2e7)
        break
    except MemoryError:
        if calls:
            print("memory: refused halfway")
            break
        bound *= 1.02
    finally:
        _skltree._test_bound(None)

# polynomials, rational functions, weight, break points
show("exp 5", minimax(math.exp, 5))
for n in (0, 1, 3, 8, 12):
    show(f"x^{n + 1}", minimax(lambda x: x ** (n + 1), n), 2.0 ** -n)
show("|x| 2", minimax(abs, 2, breakpoints=[0]), 0.125)
show("|x| (4,4)", minimax(abs, (4, 4), breakpoints=np.array([0], np.int64)))
show("sqrt (5,5)", minimax(math.sqrt, (5, 5), (0, 1)))
show("exp (2,1), shifted", minimax(np.exp, (2, 1), (1, 3)))
show("exp, relative error", minimax(math.exp, 4, weight=lambda x: math.exp(-x)))
show("1/x, weight x", minimax(lambda x: 1 / x, 0, (1, 2), weight=lambda x: x), 1 / 3)

# more digits than a float's: f as two floats
def power(x):
    y = Fraction(x) ** 21
    h = float(y)
    return h, float(y - Fraction(h))
show("x^21 as pairs", minimax(power, 20, f_rel_err=1e-30), 2.0 ** -20)
show("exp 12, as floats", minimax(math.exp, 12))

# no size of our own is the largest: above degree 500, above 40 for a rational function, more than 10,000 break points
show("T_502", minimax(lambda x: math.cos(502 * math.acos(x)), 501, f_rel_err=0.01, tol=0.1), 1.0)
r = minimax(lambda x: 0, (41, 1))
print("0, type (41,1):", r.status, r.degree, r.upper, r(0.5))
show("|x|, 10,001 break points", minimax(abs, 2, breakpoints=[0.0] * 10_001), 0.125)

# the result: values for every kind of input, coefficients, a proof
r, q = minimax(math.exp, 5), minimax(math.exp, (2, 2))
print(r, q, r.success, r.interval, r.nit > 0, r.nfev > 0, q.coef)
print(np.round(r.coef, 8), np.round(r.reference, 4), np.round(r.errors / r.error, 6))
x = np.linspace(-1, 1, 12).reshape(3, 4)
x.flags.writeable = False
for p in (r, q):
    each = np.array([[p(float(z)) for z in row] for row in x])
    print(type(p(1)).__name__, np.abs(each - np.exp(x)).max() <= p.upper, (p(x) == each).all(), (p(x.T) == each.T).all(),
          (p(x[::-1, ::2]) == each[::-1, ::2]).all(), (p(x.tolist()) == each).all(), p(x.astype(np.float32)).dtype, p([]).shape, p(math.nan))
p = minimax(math.exp, 1)
top = p.prove_upper(lambda a, b: math.exp(b) + 2)
print("proved", p.error <= top <= 1.11 * p.upper, minimax(abs, 1).prove_upper(lambda a, b: math.nan))
print("one step:", minimax(math.exp, 5, max_iter=1).status, minimax(math.exp, 5, max_iter=1).success)

# refusals, and exceptions of the caller's
refused("nan", lambda: minimax(lambda x: math.nan, 2))
refused("raises", lambda: minimax(lambda x: 1 / x, 2))
refused("weight", lambda: minimax(math.exp, 2, weight=lambda x: x))
refused("slope raises", lambda: r.prove_upper(lambda a, b: 1 / 0))
refused("degree", lambda: minimax(math.exp, -1))
refused("degree 2.5", lambda: minimax(math.exp, 2.5))
refused("interval", lambda: minimax(math.exp, 2, (1, 1)))
refused("few floats", lambda: minimax(math.exp, 20, (1, 1 + 1e-15)))
refused("break point", lambda: minimax(math.exp, 2, breakpoints=[1.5]))
refused("tol", lambda: minimax(math.exp, 2, tol=0))
refused("max_iter", lambda: minimax(math.exp, 2, max_iter=0))
refused("complex", lambda: r(1j))

# a function that calls a kernel itself
print("nested", minimax(lambda x: r(x) if abs(x) == 1 else math.exp(x), 3, f_rel_err=0.01).status)
