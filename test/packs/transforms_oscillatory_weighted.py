# scipy.integrate.quad(weight=...) over the kernels of engine/algo-transforms-oscillatory-weighted.
# transforms_oscillatory_weighted.expected was written with SciPy 1.18.1 for the part "as SciPy", and for the part "right,
# where SciPy isn't" with the integrals' closed forms (test/packs runs without either).
import math, warnings
import numpy as np
from scipy.integrate import quad
from scipy.special import j0, j1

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

print("an infinite range: QUADPACK's own procedure, as SciPy")


def ray(name, f, w, k, exact, digits=9, **kw):
    """The value as SciPy's, whether it is right (`exact`: closed forms and mpmath), and the warnings."""
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        r = quad(f, 0, inf, weight=k, wvar=w, **kw)
    print(name, k, w, "%.*g" % (digits, r[0]) if exact or abs(r[0]) > 1.5e-8 else "about 0", abs(r[0] - exact) <= 1.5e-8, [str(z.message).split("\n")[0] for z in seen])


# f is flat and then falls: a cycle says nothing about where
fermi, edge, butter = lambda m: lambda x: 1 / (1 + math.exp(min(x - m, 700))), lambda m: lambda x: math.exp(-max(x - m, 0) ** 2), lambda m: lambda x: 1 / (1 + (x / m) ** 16)
for name, f, rows in (
        ("Fermi", fermi, ((10, .5, "sin", 1.61274355624801), (10, .8, "cos", .5068915595294185), (30, .5, "cos", .8877332272258428), (30, .8, "sin", 1.032686385683744),
                          (30, 2, "cos", -.003576504461142625), (70, .5, "sin", 3.233665383395181), (70, 2, "sin", .502321051436286))),
        ("Gaussian edge", edge, ((10, .8, "sin", 2.126659448397614), (10, 3, "cos", .1081880129935906), (30, .5, "cos", .5121458172522857), (30, .8, "sin", .1885704779114244),
                                 (30, 2, "sin", .3643568023639573), (70, 2, "sin", .8120496642951803), (70, 3, "sin", .2931279295300696))),
        ("Butterworth", butter, ((10, .5, "sin", 1.487030649546397), (10, 2, "cos", .06505469459743943), (30, .5, "cos", .4541863786172953), (30, .8, "sin", 1.23119865674241),
                                 (70, .5, "sin", 2.029749450583197)))):
    for m, w, k, exact in rows:
        ray(f"{name} {m}", f(m), w, k, exact, 7)
# Bessel functions, slower and faster than the weight
for J, p, w, k, exact in ((j0, .6341, .46565, "sin", 0), (j0, .6341, .46565, "cos", (.6341 ** 2 - .46565 ** 2) ** -.5), (j0, .5, 2, "sin", 3.75 ** -.5), (j0, .5, 2, "cos", 0), (j0, 3, 1, "cos", 8 ** -.5),
                          (j1, .5, 2, "cos", -(2 * 3.75 ** -.5 - 1) / .5), (j1, 3, 1, "sin", 1 / 3 / 8 ** .5), (j1, 3, 1, "cos", 1 / 3)):
    # (faster than the weight, it ends with a warning, and the digits after the second are those of J's last bits)
    ray(f"{J.__name__} {p}", lambda x: J(p * x), w, k, exact, 2 if p > w > .5 else 6)
# an f that oscillates itself, a signal that ends, a chirp (wrong with a warning), narrow peaks
ray("cos 7.5", lambda x: math.cos(7.5 * x) / (1 + x), .5, "cos", .0164903152596896, 5)
ray("cos 4", lambda x: math.cos(4 * x) / (1 + x), 1, "cos", .0565588709185, 7)
ray("a signal that ends", lambda x: math.cos(7 * x) / (1 + x) if x < 80 else 0, 1, "cos", .01952816796130119, 8, limlst=10)
ray("sin x / x", lambda x: math.sin(.8633 * x) / x if x else .8633, .9943, "cos", 0, 3, epsabs=1e-5)
ray("e^-x cos", lambda x: math.exp(-.0893 * x) * math.cos(1.4698 * x), 2.0325, "sin", 1.0094142278, limlst=20)
for w, exact in ((6.5, .3416714452343761), (7, None), (8, None), (10, None)):
    ray("chirp", lambda x: math.exp(-x / 100) * math.cos(x * x / 100), w, "cos", exact or math.inf, 4)
ray("peak at 10", lambda x: math.exp(-((x - 10) / .05) ** 2), .157, "sin", .08862129916882433)
ray("peak at 20", lambda x: math.exp(-((x - 20) / .1) ** 2), .3, "cos", .1 * math.pi ** .5 * math.exp(-.0009 / 4) * math.cos(6))
# wrong without a warning, there and here (SPEC.md): an f that lives in a small part of a cycle
row("small omega", e, 0, inf, digits=4, weight="cos", wvar=1e-4)

print("right, where SciPy isn't")
SciPy = quad.__module__ != "scipy.integrate"  # (its own is scipy.integrate._quadpack_py)


def right(name, f, a, b, exact, tol, **kw):
    r = quad(f, a, b, **kw)
    print(name, format(exact, ".6g") if SciPy or abs(r[0] - exact) <= tol else r)


# (both of these: design/python-deviations.md)
right("omega 0 from 1", e, 1, inf, math.exp(-1), 1e-10, weight="cos", wvar=0)
right("complex, from 1 to 0", lambda x: x + 1j * x * x, 1, 0,
      complex(math.cos(2) / 2 - math.sin(2) / 4, 1 / 4 + math.cos(2) / 4 - math.sin(2) / 2), 1e-13, weight="sin", wvar=2, complex_func=True)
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
        return x * 1e6 % 1.

    # (the lists double: just over a power of 2 they have the most room to spare, and only a long one is more than what
    # every call gets)
    for w, v, b, limit in [("cos", 30, 1, 16400), ("cauchy", .3, 1, 2), ("cauchy", .3, 1, 70), ("alg", (.5, .2), 1, 260), ("alg-log", (300, 0), 1, 130),
                           ("cauchy", .3, 1, 130), ("sin", 1e15, 1, 260)]:
        for bound in (2, None):
            _skltree._test_bound(None if bound is None else bound << 20)
            calls[0] = 0
            try:
                i = quad(rough, 0, b, weight=w, wvar=v, limit=limit, epsabs=0, epsrel=1.2e-14, full_output=1)[2]
                full += i.get("last") == limit
            except MemoryError:
                late += calls[0] > 0
    _skltree._test_bound(None)
print("refused after the start:", late, "used all of the limit:", SciPy or full >= 6)
