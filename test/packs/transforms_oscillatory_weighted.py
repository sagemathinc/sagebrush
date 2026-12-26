# scipy.integrate.quad(weight=...) over the kernels of engine/algo-transforms-oscillatory-weighted.
# transforms_oscillatory_weighted.expected was written with SciPy 1.18.1 for the part "as SciPy", and for the part "right,
# where SciPy isn't" with the integrals' closed forms (test/packs runs without either).
import math, warnings
import numpy as np
from scipy.integrate import quad

inf = math.inf


def row(name, f, a, b, digits=10, **kw):
    """The value to some digits, how many warnings, whether the estimate covers what the digits show."""
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        r = quad(f, a, b, **kw)
    info = r[2] if len(r) > 2 else {}
    print(name, "%.*g" % (digits, r[0]), type(r[0]).__name__, [str(w.message).split("\n")[0] for w in seen],
          *(info[k] for k in ("neval", "last", "lst") if k in info), *(m.split("\n")[0] for m in r[3:4]))
    return r


def e(x):
    return math.exp(-x)


print("as SciPy")
row("cos", e, 0, 1, weight="cos", wvar=50, full_output=1)
row("sin, turned", e, 2, -1, weight="sin", wvar=-7.5, full_output=1)
row("below 2 half lengths", e, 0, 1, weight="cos", wvar=np.float32(2), full_output=1)
row("kink", lambda x: abs(x - .3), 0, 1, weight="sin", wvar=41, full_output=1)
row("limit", lambda x: abs(x - .3), 0, 1, digits=6, weight="sin", wvar=41, epsabs=1e-13, limit=5)
row("Fourier", lambda x: 1 / (1 + x * x), 0, inf, digits=8, weight="sin", wvar=2, full_output=1)
row("Fourier, to -inf", math.exp, 1, -inf, digits=8, weight="sin", wvar=3, full_output=1)
row("Fourier, cycles", lambda x: 1 / (1 + x * x), 0, inf, digits=6, weight="sin", wvar=2, limlst=3, full_output=1)
row("alg", e, 0, 1, weight="alg", wvar=[-.5, .5], full_output=1)
for w in ("alg-loga", "alg-logb", "alg-log"):
    row(w, e, 0, 1, weight=w, wvar=np.array([.3, .2]))
row("cauchy", e, -1, 2, weight="cauchy", wvar=.3, full_output=1)
row("pole outside", e, 0, 1, weight="cauchy", wvar=3, full_output=1)
row("points", e, 0, 1, weight="cauchy", wvar=.3, points=[.1])
row("integers", lambda x: 1, 0, 3, weight="cos", wvar=4)
print("complex", "%.10f" % quad(lambda x: x + 1j * x * x, 1, 0, weight="sin", wvar=2, complex_func=True)[0].imag)
print("nested", "%.10f" % quad(lambda x: quad(lambda y: x * y, 0, 1, weight="cos", wvar=20)[0], 0, 1, weight="alg", wvar=(.5, .5))[0])
i = quad(lambda x: abs(x - .3), 0, 1, weight="sin", wvar=41, full_output=1)[2]
n = i["last"]
print(sorted(i), i["alist"].shape, i["iord"].dtype, i["nnlog"].dtype, i["chebmo"].shape, i["momcom"], i["nnlog"][:n].tolist(), i["iord"][:n].tolist())
print(i["alist"][:n].tolist(), "%.10g" % math.fsum(i["rlist"]), "%.12g" % i["chebmo"][0, 0])
t = np.zeros((25, 50))
print("moments", quad(e, 0, 1, weight="cos", wvar=20, wopts=(0, t), full_output=1)[2]["chebmo"] is t, "%.12f" % t[2, 0])
f = quad(lambda x: 1 / (1 + x * x), 0, inf, weight="sin", wvar=2, limlst=20, full_output=1)[2]
print(sorted(f), f["rslst"].shape, "%.10g" % f["rslst"][0], f["ierlst"].dtype)
for a, b, kw in [(0, 1, dict(weight="cauchy", wvar=1)), (0, inf, dict(weight="cos", wvar=1, epsabs=0)), (-inf, inf, dict(weight="cos", wvar=1)),
                 (0, 1, dict(weight="alg", wvar=(-2, 0))), (0, 1, dict(weight="alg", wvar=(1,))), (0, inf, dict(weight="alg", wvar=(1, 1))),
                 (0, 1, dict(weight="tan", wvar=1)), (0, 1, dict(weight="cos", wvar=1, limit=2.5)), (0, 1, dict(weight="cos", wvar="a"))]:
    try:
        print(quad(e, a, b, **kw))
    except Exception as x:
        print(type(x).__name__, x)
try:
    quad(lambda x: [][0], 0, 1, weight="cos", wvar=20)
except IndexError as x:
    print("IndexError", x)

print("right, where SciPy isn't")
SciPy = quad.__module__ != "scipy.integrate"  # (its own is scipy.integrate._quadpack_py)


def right(name, f, a, b, exact, tol, **kw):
    r = quad(f, a, b, **kw)
    print(name, "%.6g" % exact if SciPy or abs(r[0] - exact) <= tol else r)


right("omega 0 from 1", e, 1, inf, math.exp(-1), 1e-12, weight="cos", wvar=0)
right("small omega", e, 0, inf, 1 / (1 + 1e-8), 1e-8, weight="cos", wvar=1e-4)
right("few moments", e, 0, 1, (1 + math.exp(-1) * (50 * math.sin(50) - math.cos(50))) / 2501, 1e-12,
      weight="cos", wvar=50, maxp1=1, epsabs=1e-13)
right("singular system", math.exp, -1, 1, (lambda w: (math.e * (math.cos(w) + w * math.sin(w)) - math.exp(-1) * (math.cos(w) - w * math.sin(w))) / (1 + w * w))(20.826932956962388), 1e-13,
      weight="cos", wvar=20.826932956962388)
right("large phase", lambda x: x, 0, 1, math.sin(1e12) / 1e12 + (math.cos(1e12) - 1) / 1e24, 1e-24, weight="cos", wvar=1e12, epsabs=1e-26)
right("near pole", lambda x: 1., 0, 1, 20 * math.log(10), 1e-12, weight="cauchy", wvar=1e-20)
right("exponent 7000", lambda x: 1., 0, 1, 1 / 7001, 1e-9, weight="alg", wvar=(7000, 0))
right("exponent 1023", lambda x: 1., 0, 1, 1 / 1024 / 1025, 1e-9, weight="alg", wvar=(1023, 1))
right("NaN at one point", lambda x: math.nan if x == .5 else 1., 0, 1, math.sin(2) / 2, 1e-14, weight="cos", wvar=2)
try:
    print(SciPy and None.x, quad(e, 0, 1, weight="cos", wvar=1e19))
except (ValueError, AttributeError):
    print("ValueError: too large a phase")

# memory: a call that starts is never refused before its end (the heap may grow by what engine/algos-transforms/src/
# oscillatory_weighted.rs says it needs)
late = full = 0
if not SciPy:
    import _skltree
    warnings.simplefilter("ignore")
    calls = [0]

    def rough(x):
        calls[0] += 1
        return x * 1e6 % 1. if b == 1 else math.exp(-x) * (x * 1e6 % 1.)

    # (the lists double: just over a power of 2 they have the most room to spare, and only a long one is more than what
    # every call gets)
    for w, v, b, limit in [("cos", 30, 1, 16400), ("cauchy", .3, 1, 2), ("cauchy", .3, 1, 70), ("alg", (.5, .2), 1, 260), ("alg-log", (300, 0), 1, 130),
                           ("cauchy", .3, 1, 130), ("sin", 1e15, 1, 260), ("cos", .001, inf, 30), ("cos", 0, inf, 130)]:
        for bound in (2, None):
            _skltree._test_bound(None if bound is None else bound << 20)
            calls[0] = 0
            try:
                i = quad(rough, 0, b, weight=w, wvar=v, limit=limit, limlst=3, epsabs=1e-13 if b == inf else 0, epsrel=1.2e-14, full_output=1)[2]
                full += i.get("last") == limit
            except MemoryError:
                late += calls[0] > 0
    _skltree._test_bound(None)
print("refused after the start:", late, "used all of the limit:", SciPy or full >= 6)
