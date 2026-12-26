# scipy.interpolate.pade and FloaterHormannInterpolator (engine/algo-rational-pade-fh) against SciPy 1.18.1.  The output is SciPy's
# own, but for the part after "ours", where the two part on purpose: the values there are those of the definitions, by exact arithmetic.
import sys
import warnings
import numpy as np
from scipy.interpolate import FloaterHormannInterpolator, pade

warnings.simplefilter("ignore", DeprecationWarning)


def text(v):
    v = np.asarray(v)
    digits = "%.6g" if v.dtype in (np.float32, np.complex64) else "%.9g"
    # (nine digits, six of single precision, and no sign on a zero)
    one = lambda t: digits % (float(t) + 0.0) if abs(t) > 1e-10 or t != t else "0"
    if v.dtype.kind == "c":
        return "[%s]" % " ".join(one(t.real) + "," + one(t.imag) for t in v.ravel())
    return "[%s]" % " ".join(one(t) for t in v.ravel())


def show(tag, *values):
    for v in values:
        print(tag, type(v).__name__, v.dtype, v.shape, text(v))


def error(tag, f):
    with warnings.catch_warnings(record=True) as told:
        warnings.simplefilter("always")
        try:
            f()
            print(tag, "no error", [(w.category.__name__, str(w.message)) for w in told])
        except Exception as e:
            print(tag, type(e).__name__, e)


def sort(z):
    return np.array(sorted(z.tolist(), key=lambda t: (round(t.real, 6), t.imag)))


# ---- pade: the coefficients' types, m and n, errors
exp = [1.0, 1.0, 1 / 2, 1 / 6, 1 / 24, 1 / 120]
for tag, a in [("exp", (exp, 2)), ("n", (exp, 2, 1)), ("m0", (exp, 0)), ("all", (exp, 5)), ("ints", ([1, 2, 3, 4, 5], 1)), ("tuple", (tuple(exp), np.int64(3))),
               ("float32", (np.array([1, 2, 0.5, 3], "f4"), 1)), ("complex", ([1j, 2, 3 - 1j, 4, 1 + 1j], 2)), ("complex64", (np.array([1j, 2, 3], "c8"), 1)),
               ("reversed", (np.array(exp)[::-1], 2)), ("one", ([7], 0))]:
    show("pade " + tag, *(p.c for p in pade(*a)))
p, q = pade(exp, 2)
print("pade", type(p).__name__, "%.15g" % (p(1) / q(1)))
error("deprecated", lambda: pade(exp, 2))
error("m too large", lambda: pade(exp, 6))
error("n < 0", lambda: pade(exp, 2, -1))
error("m + n", lambda: pade(exp, 4, 2))
error("m < 0", lambda: pade(exp, -1, 2))
error("m a float", lambda: pade(exp, 2.0))
error("singular", lambda: pade([1, 2, 4, 8, 16], 2))
error("nan", lambda: pade([1, np.nan, 1], 1))
error("bool", lambda: pade(np.array([True, True]), 1))
error("objects", lambda: pade(np.array([1, 2, 3], object), 1))
error("ill-conditioned", lambda: pade([1, 1, 1e-300, 1], 1))

# ---- the interpolant: values, shapes and types
x = np.linspace(-5, 5, 15)
r = FloaterHormannInterpolator(x, 1 / (1 + x * x))
show("runge", r.weights, r(0.3), r(x[:3]), r(np.array([[0.1, 4.9], [-3.3, 2.0]])), r([]), r([np.nan, 1]))
show("poles", sort(r.poles()), sort(r.roots()))
x = np.array([3.0, 0, 1, 2, 5, 7, 8])
y = np.arange(42.0).reshape(7, 2, 3) % 5
for d in (0, 1, 6):
    show("d %d" % d, FloaterHormannInterpolator(x, y[:, 0, 0], d=d)([0.5, 3, 9]))
show("three axes", FloaterHormannInterpolator(x, y)([0.5, 6]), FloaterHormannInterpolator(x, y.transpose(1, 2, 0), axis=2, d=2)([[0.5], [6]]), FloaterHormannInterpolator(x, y)(4))
show("ints", FloaterHormannInterpolator([0, 1, 2, 4, 8], [1, 0, 3, 2, 2])([3, 5]))
show("float32", FloaterHormannInterpolator(np.arange(5, dtype="f4"), np.array([1, 0, 2, 0, 1], "f4"), d=1)(np.array([0.5, 2.5], "f4")))
show("complex values", FloaterHormannInterpolator(x, x + 1j * x ** 2)([0.5, 6]), FloaterHormannInterpolator(x, y[:, 0, 0])(np.array([1 + 1j, 3])), FloaterHormannInterpolator(x, x + 1j * x ** 2, d=1)(2 - 1j))
show("left out", FloaterHormannInterpolator([0, 1, 1, 2, 3, 4, 5], [1, 2, 9, np.nan, 3, np.inf, 0], d=2)([0.5, 2, 4]))
s = np.linspace(0, 9, 28)[::3]
s.flags.writeable = False
show("strided", FloaterHormannInterpolator(s, s ** 2)(s[::-2] + 0.25))
show("residues", FloaterHormannInterpolator(np.arange(4.0), [1, 3, 2, 5], d=0).residues().sum())
F = FloaterHormannInterpolator
error("no nodes", lambda: F([], []))
error("d = n", lambda: F([1, 2, 3], [1, 2, 3]))
error("d a float", lambda: F(x, x, d=2.0))
error("lengths", lambda: F(x, x[:-1]))
error("two axes", lambda: F(np.ones((5, 5)), np.ones(5)))
error("no axis", lambda: F(x, 3.0))
error("nan", lambda: F([0, 1, np.nan, 3], [1, 2, 3, 4], d=1))
error("bool", lambda: F([False, True], [1, 2], d=0))
error("d by position", lambda: F(x, x, 3))
error("residues", lambda: F(x, y).residues())
error("roots", lambda: F(x, y).roots())

if "scipy" in sys.argv:
    raise SystemExit
print("ours")
# far outside the nodes a polynomial of degree d still comes back
x = np.arange(40.0)
show("far", F(x, 3 - 2 * x)([-1e4, 1e6]), F(x, x ** 3)([1000.0]))
# at infinity: the limit for d = 0 and an odd number of nodes, else none
show("infinity", F([0, 1, 2], [1.0, 5, 3], d=0)([np.inf, -np.inf]), F([0, 1, 2], [1.0, 5, 3], d=1)([np.inf]))
# complex nodes: three points and d = 2 are the polynomial
show("complex nodes", F([0, 1, 1j], [0, 1, 1j], d=2)([0.3 + 0.2j, 2]))
# as many poles as there are, none from rounding: 36 of 40 nodes, and the 39th zero of these data, which only their last bits make (at
# 2e12), is left out; with d = 12 of 20 nodes 6, and of a parabola 2 zeros besides
r, t = F(np.linspace(-5, 5, 40), 1 / (1 + np.linspace(-5, 5, 40) ** 2)), np.arange(20.0) - 10
print("counts", len(r.poles()), len(r.roots()))
r = F(t, t ** 2 - 20, d=12)
print("counts", len(r.poles()), len(r.roots()), "%.6f" % max(z.real for z in r.roots() if abs(z.imag) < 1e-9))
t = np.exp(2j * np.pi * np.arange(9) / 9)
r = F(t, 1 / (t - 1.5), d=8)
print("complex nodes", len(r.poles()), len(r.roots()), abs(r(r.roots())).max() < 1e-10)
# unsigned integers don't wrap around
show("uint8", F(np.array([0, 1, 2, 4, 200], "u1"), np.array([1, 0, 3, 2, 2], "u1"), d=1)([0.3]), pade(np.array([1, 4, 9, 16], "u1"), 1)[0].c)
# nothing left to interpolate
error("too few left", lambda: F([0, 1, 1, 2], [1, 2, 2, np.nan], d=2))
# the robust approximant, which has no public name yet: 1/(1 - z) and (1 + z)/(1 + z^2) from more coefficients than they need, and exp
from _packs.rational_pade_fh import padeapprox

for tag, c, m, n in [("geometric", [1] * 21, 10, 10), ("rational", [1, 1, -1, -1] * 5, 9, 9), ("complex", [1j ** k for k in range(9)], 4, 4), ("exp", exp, 3, 2)]:
    a, b, how = padeapprox(c, m, n)
    show(tag + " " + how, a, b)
