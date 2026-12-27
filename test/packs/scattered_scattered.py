# scipy.interpolate's scattered data (engine/algo-scattered-scattered) against SciPy 1.18.1, whose output is
# scattered_scattered.expected.  Values are printed to 8 digits: SciPy's own last digits are rounding.
import warnings

import numpy as np
from scipy import interpolate as si
from scipy.interpolate import CloughTocher2DInterpolator, LinearNDInterpolator, NearestNDInterpolator, griddata

nan, inf = np.nan, np.inf


def words(x):
    if isinstance(x, complex):
        return f"{words(x.real)}{'' if words(x.imag)[0] == '-' else '+'}{words(x.imag)}j"
    return "nan" if x != x else f"{x + 0.0:.8g}"


def show(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            x = f()
            print(tag, type(x).__name__, x.dtype, x.shape, *[words(v) for v in x.ravel().tolist()][:12])
        except Exception as e:
            print(tag, type(e).__name__, "(in words of its own)" if type(e).__name__ == "QhullError" else e)
    for i in w:
        print("  ", i.category.__name__, i.message)


r = np.random.default_rng(5)
P, P3 = r.random((60, 2)), r.random((60, 3))
v = np.sin(5 * P[:, 0]) * P[:, 1]
Q, Q3 = r.random((9, 2)) * 1.2 - .1, r.random((9, 3))
kinds = {"linear": LinearNDInterpolator, "cubic": CloughTocher2DInterpolator, "nearest": NearestNDInterpolator}

# the three interpolants, for every kind of input
for k, make in kinds.items():
    few = () if k == "nearest" else (-1,)
    exact = {"tol": 1e-12} if k == "cubic" else {}  # (or SciPy's gradients are right to 6 digits only)
    f = make(P, v, *few)
    show(k, lambda: f(Q))
    show(k + " two arguments", lambda: f(Q[:, 0], Q[:, 1]))
    show(k + " broadcast", lambda: f(Q[:2, :1], Q[:3, 1]))
    show(k + " one query", lambda: f(.4, .6))
    show(k + " no query", lambda: f(np.zeros((0, 2))))
    show(k + " a stack", lambda: f(Q[:6].reshape(2, 3, 2)))
    show(k + " lists", lambda: make(P.tolist(), v.tolist())(Q.tolist()))
    show(k + " tuple", lambda: make((P[:, 0], P[:, 1]), v)((Q[:, 0], Q[:, 1])))
    show(k + " columns", lambda: make(P, np.c_[v, 2 * v, v * v])(Q[:3]))
    show(k + " no columns", lambda: make(P, np.ones((60, 0)))(Q))
    show(k + " complex", lambda: make(P, v + 1j * v[::-1], *(() if k == "nearest" else (2 + 3j,)))(Q))
    show(k + " integers", lambda: make((P * 1000).astype(int), (v * 100).astype(int), **exact)((Q * 1000).astype(int)))
    show(k + " float32", lambda: make(P.astype("f4"), v.astype("f4"))(Q.astype("f4")))
    p, y, q = np.asfortranarray(P)[::-1], np.repeat(v, 2)[::-2], np.repeat(Q, 3, 0)[::3]
    p.flags.writeable = y.flags.writeable = q.flags.writeable = False
    show(k + " read-only strides", lambda: make(p, y)(q))
    show(k + " far and thin", lambda: make(P * [1e-7, 1e5] + [3, 0], v, rescale=True)(Q * [1e-7, 1e5] + [3, 0]))
    show(k + " points", lambda: abs(make(P, v)(P) - v) < 1e-12)

    # what is refused, in SciPy's words
    line = np.c_[np.arange(5.), np.arange(5.)]
    spoiled = P.copy()
    spoiled[7, 1] = nan
    for tag, a in {"none": (P[:0], v[:0]), "one": (P[:1], v[:1]), "a line": (line, v[:5]), "lengths": (P, v[:9]),
                   "one dimension": (P[:, :1], v), "NaN": (spoiled, v), "three dimensions": (P[None], v)}.items():
        if k != "nearest" or tag not in ("none", "one", "a line"):
            show(f"{k} refuses {tag}", lambda: make(*a)(Q))
    show(k + " refuses a query of three", lambda: f(.5, .5, .5))
    if k != "nearest":
        show(k + " tolerance", lambda: f(Q, simplex_tolerance=0))
        show(k + " queries that are no numbers", lambda: f([[nan, .5], [.5, .5], [inf, .5], [-inf, nan]]))

# at the hull: a query beside it by rounding counts as inside, one beside it by more doesn't
square = np.array([[0, 0], [1, 0], [0, 1], [.3, 1.2]])
f = LinearNDInterpolator(square, [1., 2., 3., 4.], -9.)
show("hull", lambda: f([[.5, 0], [.5, -1e-15], [.5, -1e-12], [0, .5], [-1e-15, .5], [-1e-12, .5]]))
show("hull, wider", lambda: f([[.5, -1e-12], [.5, -1e-9]], simplex_tolerance=1e3))

# a gradient that isn't there yet
show("cubic unfinished", lambda: CloughTocher2DInterpolator(P, v, tol=1e-12, maxiter=1)(Q[:0]))
show("cubic in space", lambda: CloughTocher2DInterpolator(P3, v))

# in space, and beyond
show("linear in space", lambda: LinearNDInterpolator(P3, v, -2.)(Q3))
show("nearest in space", lambda: NearestNDInterpolator(P3, v)(Q3))
show("nearest in 5 dimensions", lambda: NearestNDInterpolator(np.c_[P, P3], v)(np.c_[Q, Q3]))
f = NearestNDInterpolator(P, v)
for options in ({"p": 1}, {"distance_upper_bound": .05}, {"workers": -1}, {"workers": 0}, {"foo": 1}):
    show(f"nearest {options}", lambda: f(Q, **options))
show("nearest, a box", lambda: NearestNDInterpolator(P, v, tree_options={"boxsize": 1.})(abs(Q)))
show("nearest NaN", lambda: f(nan, .5))

# griddata
x, y = r.random(12), r.random(12)
for m in kinds:
    show("griddata " + m, lambda: griddata(P, v, Q, m, 7.))
    show("griddata rescaled " + m, lambda: griddata(P * [1, 1e6], v, tuple((Q * [1, 1e6]).T), m, rescale=True))
    show("griddata in space " + m, lambda: griddata(P3, v, Q3, m))
    show("griddata on a line " + m, lambda: griddata(x, y, [-.1, .2, .5, .7, 1.2], m, 7.))
    show("griddata on a line, columns " + m, lambda: griddata(x[:, None], np.c_[y, 1j * y], np.array([[.3], [.6]]), m))
for m in kinds:
    # in single: the cubic is computed, and given, in double
    for tag, a in {"large": [0, 3.2e38, 3.2e38, 0], "near 1e8": [1e8, 1e8 + 8, 1e8 + 8, 1e8], "complex": [1, 2 + 1j, 3, 1j]}.items():
        if tag == "large" and m == "linear":
            continue  # (SciPy warns of an overflow on the way)
        a = np.array(a, "F" if tag == "complex" else "f")
        show(f"griddata on a line, float32 {tag} {m}", lambda: griddata(np.arange(4, dtype="f"), a, np.array([1.5, 9], "f"), m))
        show(f"griddata on a line, float32 {tag} {m}, filled", lambda: griddata(np.arange(4, dtype="f"), a, np.array([1.25, 9], "f"), m, 2.))
    show("griddata on a line, integers " + m, lambda: griddata(np.arange(5), np.array([3, 1, 4, 1, 5]), np.array([1, 3]), m))
    show("griddata on a line, NaN " + m, lambda: griddata(np.arange(5.), np.array([3, 1, nan, 1, 5]), [.5, 3.5], m))
show("griddata natural", lambda: griddata(P, v, Q, "natural"))
show("griddata tolerance", lambda: griddata(P, v, Q, simplex_tolerance=-1))

# a larger one
P, Q = r.random((5000, 2)), r.random((5000, 2)) * .9 + .05
v = np.cos(3 * P[:, 0] + P[:, 1])
for k, make in kinds.items():
    z = make(P, v)(Q)
    print(k, z.shape, f"{z.sum():.9g} {z.min():.8g} {z.max():.8g}")
