# Numerical differentiation (engine/algo-approx-taylor-diff) through lib/_packs/approx_taylor_diff.py.  The expected output is made by
# running this file under CPython, where the first part asks SciPy 1.18.1's scipy.differentiate and the second prints the
# exact values.  (Numbers are rounded to what the tolerances promise.)
import math, warnings
from fractions import Fraction
import numpy as np

try:
    from _packs import approx_taylor_diff as t
    derivative, jacobian, hessian = t.derivative, t.jacobian, t.hessian
except ImportError:
    t = None
    from scipy.differentiate import derivative, jacobian, hessian


def show(tag, r, digits=8):
    v = np.asarray(r.ddf if "ddf" in r else r.df)
    print(tag, list(r), type(r).__name__, v.dtype, v.shape, r.success.dtype, r.status.dtype)
    print("   ", [f"{float(x):.{digits}g}" for x in v.reshape(-1)], np.asarray(r.status).reshape(-1).tolist(),
          np.asarray(r.nfev).reshape(-1).tolist())


def refused(tag, f):
    try:
        f()
    except Exception as e:
        print(tag, type(e).__name__, e)
    else:
        print(tag, "no error")


# as SciPy: shapes, types, options, the points asked for
show("scalar", derivative(np.exp, 1))
show("list", derivative(np.sin, [1, 2, 3]))
show("single", derivative(np.exp, np.array([1, 2], "f")), 3)
show("empty", derivative(np.exp, []))
show("sides", derivative(np.sqrt, [1e-3, 1.0, 2.0], step_direction=[1, 0, -1], initial_step=[0.1, 0.5, 0.3]))
show("order, factor", derivative(np.tanh, [[0.3], [1.0]], order=5, step_factor=3, tolerances={"rtol": 1e-6}))
show("args", derivative(lambda x, a, *, b: a * np.sin(b * x), [1.0, 2.0], args=([[1.0], [2.0]],), kwargs={"b": 3.0}))
show("outputs", derivative(lambda x: np.stack([x, np.sin(3 * x), x ** 2]), [1.5, 2.5], preserve_shape=True))
show("not finite", derivative(np.log, [np.nan, np.inf, 0.1, 5.0]))
show("maxiter", derivative(np.exp, 1.0, maxiter=1))
frozen = np.arange(1.0, 9.0)[::2]
frozen.flags.writeable = False
show("strided, read-only", derivative(lambda x: 1 / x, frozen))
seen = []


def callback(r):
    seen.append((int(r.nit), int(r.status)))
    if len(seen) == 2:
        raise StopIteration


show("callback", derivative(np.exp, 1.0, callback=callback))
print(seen)
shapes = []
derivative(lambda x: (shapes.append(x.shape), np.exp(np.where(x > 20, 30 * x, x)))[1], [1.0, 30.0])
print(shapes)
rosen = lambda x: sum(100 * (x[1:] - x[:-1] ** 2) ** 2 + (1 - x[:-1]) ** 2)
show("jacobian", jacobian(rosen, [0.5, 0.7, 1.2]))
show("jacobian at 2 points", jacobian(lambda x: [x[0] * np.sin(x[1]), x[1] ** 2 + x[0]], [[1.0, 2.0], [0.3, 0.4]]))
show("hessian", hessian(rosen, [0.5, 0.7]), 6)
with warnings.catch_warnings(record=True) as said:
    warnings.simplefilter("always")
    hessian(rosen, [0.5, 0.7], tolerances={"rtol": 1e-15})
print([(w.category.__name__, str(w.message)) for w in said if "rtol" in str(w.message)])
for tag, f in {
    "f": lambda: derivative(1, 1.0), "maxiter": lambda: derivative(np.exp, 1.0, maxiter=1.5),
    "order": lambda: derivative(np.exp, 1.0, order=0), "tolerance": lambda: derivative(np.exp, 1.0, tolerances={"rtol": -1}),
    "factor": lambda: derivative(np.exp, 1.0, step_factor="2"), "equal steps": lambda: derivative(np.exp, 1.0, step_factor=1),
    "preserve_shape": lambda: derivative(np.exp, 1.0, preserve_shape=2), "callback": lambda: derivative(np.exp, 1.0, callback=1),
    "shape": lambda: derivative(lambda x: np.ones(3), 1.0), "complex": lambda: derivative(lambda x: 1j * x, 1.0),
    "raises": lambda: derivative(lambda x: 1 / 0, 1.0), "0-D": lambda: jacobian(rosen, 1.0),
}.items():
    refused(tag, f)


# where SciPy has no answer or a wrong one, and what it doesn't have: against exact values
def exact(tag, ours, right, digits=7):
    got = right if t is None else ours()
    print(tag, [f"{float(x):.{digits}g}" for x in np.asarray(got, dtype=float).reshape(-1)])


def good(r):
    """a success, whose error is within its estimate where the test can tell"""
    assert np.all(r.success), r
    return r.df if "df" in r else r.value


one = lambda f, *a, **k: good(derivative(f, *a, **k))
# (SciPy: 1.2, a success)
exact("order 24", lambda: one(np.exp, 1.0, order=24), math.e)
exact("order 100 isn't a success", lambda: derivative(np.exp, 1.0, order=100).success, False)
exact("a constant", lambda: one(lambda x: 0 * x + 3, [1.0, 2.0]), [0, 0])
exact("a constant, steps to one side", lambda: one(lambda x: 0 * x + 7.3, 1.0, step_direction=1), 0)
exact("constant over short steps only", lambda: derivative(lambda x: 1e6 + np.sin(x), np.float32(0.7)).success, False)
exact("steps rounded away", lambda: [(r := derivative(lambda x: x * x, 1e17)).status, r.df], [-5, math.nan])

for n in (1, 2, 4, 6):
    exact(f"derivative {n} of exp(x/2)", lambda: good(t.nth_derivative(lambda x: math.exp(x / 2), 1.0, n)), math.exp(0.5) / 2 ** n, 4)
exact("next to a bound", lambda: good(t.nth_derivative(math.sqrt, 0.25, 2, bounds=(0, None))), -2, 6)
exact("a corner", lambda: t.nth_derivative(abs, 0.0).success, False)
exact("jacobian_matrix", lambda: good(t.jacobian_matrix(lambda x: [x[0] * x[1], math.sin(x[1])], [2.0, 3.0])),
      [[3, 2], [0, math.cos(3)]])
exact("5000 outputs", lambda: good(t.jacobian_matrix(lambda x: np.arange(5000) * x[0] ** 2, [0.5])).sum(), 5000 * 4999 / 2)
exact("hessian_matrix", lambda: np.round(good(t.hessian_matrix(lambda x: x[0] ** 2 * x[1] + math.exp(x[0]), [1.0, 2.0])), 8),
      [[4 + math.e, 2], [2, 0]], 6)
exact("complex_step", lambda: good(t.complex_step(lambda z: z ** 3 / (1 + z), 2.0, check=True)), 28 / 9, 14)
exact("not analytic", lambda: t.complex_step(abs, 1.5, check=True).success, False)


def lagrange(x):
    """the first derivative at 0 of the polynomials that are 1 at one point and 0 at the others"""
    x = [Fraction(v) for v in x]
    out = []
    for j, a in enumerate(x):
        rest = x[:j] + x[j + 1:]
        out.append(sum(math.prod(-c for c in rest[:i] + rest[i + 1:]) for i in range(len(rest)))
                   / math.prod(a - c for c in rest))
    return out


points = [-1.5, 0.25, 0.375, 2.0, 7.0, 11.0]
exact("difference_weights", lambda: t.difference_weights(0.0, points)[0][1], lagrange(points), 16)
exact("within their bounds", lambda: all(abs(Fraction(float(w)) - r) <= Fraction(float(b)) for w, b, r in zip(
    *(a[1] for a in t.difference_weights(0.0, points)), lagrange(points))), True)
exact("repeated points", lambda: t.difference_weights(1.0, [0.0, 0.0, 0.0, 2.0], 0, repeated=True)[0], [0.875, 0.75, 0.25, 0.125], 16)
exact("4101 points", lambda: t.difference_weights(0.0, np.arange(-2050.0, 2051.0))[0][1, [2049, 2050, 2051]],
      [-2050 / 2051, 0, 2050 / 2051], 14)
if t is None:
    print("refused ValueError two points are equal: give repeated=True if they stand for derivatives there")
else:
    refused("refused", lambda: t.difference_weights(0.0, [1.0, 1.0]))
