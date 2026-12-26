# scipy.integrate.cubature (engine/algo-cubature-cubature) against SciPy 1.18.1, whose output under CPython is
# cubature_cubature.expected.  Where Sagebrush differs on purpose, and for simplices, which SciPy has not, the row compares with
# the exact value and CPython prints what must come out.
import math, sys
import numpy as np
from scipy.integrate import cubature

ours = sys.implementation.name == "pyjs"
inf = np.inf


def show(name, f, *args, digits=6, **kw):
    try:
        r = cubature(f, *args, **kw)
    except Exception as e:
        print(name, type(e).__name__, str(e).split(" : ")[0].strip())
        return
    e = np.asarray(r.estimate)
    near = [format(v, f".{digits}g") for v in e.ravel().tolist()]
    print(name, r.status, near, type(r.estimate).__name__, e.dtype, e.shape, type(r.error).__name__, np.asarray(r.error).dtype,
          type(r.status).__name__, type(r.subdivisions).__name__, r.atol, r.rtol)


def right(name, check):
    """A row where the two differ: `check()` is True here."""
    print(name, check() if ours else True)


s = lambda x: np.sum(x, axis=-1)
root = lambda x: np.sqrt(x[:, 0])

# values, types and shapes
show("scalar", lambda x: np.exp(s(x)), [0], [1])
show("lists of ints", lambda x: np.cos(s(x)), [0, 1], [2, 3])
show("vector", lambda x: x[:, :1] ** np.arange(4), [0], [1])
show("matrix", lambda x, k: np.cos(k[None] * s(x)[:, None, None]), [0, 0], [1, 1], args=(np.arange(6.0).reshape(2, 3),))
show("no components", lambda x: np.zeros((len(x), 0)), [0], [1])
show("integers from f", lambda x: np.full(len(x), 3), [0], [1])
show("bools", lambda x: x[:, 0] > -1, [False], [True])
show("float32 limits", lambda x: np.exp(s(x)), np.float32([0]), np.float32([1]), rtol=1e-3, digits=4)
show("float32 values", lambda x: np.exp(s(x)).astype(np.float32), [0], [1], rtol=1e-3, digits=4)
show("complex limits", lambda x: s(x), [0j], [1])
fixed = np.arange(4.0)
fixed.setflags(write=False)
show("read-only, strided", lambda x: s(x) ** 2, fixed[::2], fixed[1::2])
show("reversed", lambda x: np.exp(s(x)), [1, 0], [0, 2])
show("reversed twice", lambda x: np.exp(s(x)), [1, 2], [0, 0])
show("one limit for all", lambda x: s(x), [0, 0], [1])
show("no width", lambda x: s(x), [1, 0], [1, 2])
show("one infinity", lambda x: np.exp(-s(x) ** 2), [inf], [inf])

# rules, points, infinite sides
for rule in "gk15", "gk21", "gauss-kronrod", "genz-malik":
    show(rule, lambda x: 1 / (1 + 4 * s(x * x)), [0, 0], [1, 1], rule=rule, rtol=1e-6, digits=5)
show("7 variables", lambda x: np.cos(1 + s(x)), [0] * 7, [1] * 7, rule="genz-malik", rtol=1e-3, digits=3)
show("root", root, [0], [1])
show("a point", lambda x: np.sin(s(x)) / s(x), [-1], [1], points=[[0]])
show("points outside", lambda x: np.exp(s(x)), [-1], [1], points=[[7], [np.nan], [-1]])
show("points in the plane", lambda x: np.abs(s(x) - 1), [0, 0], [1, 1], points=[[.5, .5], np.array([.25, .75])], rtol=1e-3, digits=3)
show("normal density", lambda x: np.exp(-s(x * x) / 2), [-inf, -inf], [inf, inf], rtol=1e-6, digits=5)
show("half-infinite", lambda x: np.exp(-s(x)), [0, 1], [inf, inf], rtol=1e-6, digits=5)
# (a side (-inf, inf) is cut at 0: f isn't asked there)
show("0 on an infinite side", lambda x: np.exp(-s(x * x)) * np.sin(s(x)) / s(x), [-inf], [inf])

# options
for k in 0, 1, 3, 2.5:
    r = cubature(root, [0], [1], max_subdivisions=k)
    print("max_subdivisions", k, r.status, r.subdivisions, len(r.regions), round(float(r.estimate), 6))
show("max_subdivisions None", root, [0], [1], max_subdivisions=None)
show("a loose atol", root, [0], [1], atol=1e-2, digits=3)
show("atol inf", root, [0], [1], atol=inf, digits=4)
show("a negative rtol", root, [0], [1], rtol=-1, max_subdivisions=5)
calls = []
print("workers", round(float(cubature(root, [0], [1], workers=lambda f, xs: calls.append(1) or map(f, xs)).estimate), 6), bool(calls))
r = cubature(lambda x: s(x), [0, 0], [1, 2])
g = r.regions[0]
print(type(r).__name__, type(g).__name__, len(r.regions), g.a.tolist(), g.b.tolist(), round(float(g.estimate), 12), type(r.regions).__name__)
r = cubature(lambda x: np.stack([np.sqrt(s(x)), s(x)], -1), [1, 0], [0, 1], rtol=1e-3, max_subdivisions=9)
print("regions", np.allclose(-sum(g.estimate for g in r.regions), r.estimate), np.isclose(sum(np.prod(g.b - g.a) for g in r.regions), 1))

# wrong arguments
for name, a, kw in [("0-D", (0, 1), {}), ("2-D", ([[0]], [[1]]), {}), ("empty", ([], []), {}), ("lengths", ([0, 0, 0], [1, 1]), {}),
                    ("rule", ([0], [1]), {"rule": "simpson"}), ("no rule", ([0], [1]), {"rule": None}), ("1-D", ([0], [1]), {"rule": "genz-malik"}),
                    ("text", (["a"], [1]), {}), ("points", ([0, 0], [1, 1]), {"points": [[1, 2, 3]]}), ("workers=0", ([0], [1]), {"workers": 0}),
                    ("rtol", ([0], [1]), {"rtol": None}), ("limit", ([0], [1]), {"max_subdivisions": "a"})]:
    show("wrong: " + name, root, *a, **kw)
show("f: a number", lambda x: 1.0, [0], [1])
show("f: a list", lambda x: [1.0] * len(x), [0], [1])
show("f: raises", lambda x: 1 / 0, [0], [1])
show("f: too few rows", lambda x: np.ones(5), [0], [1])


# where SciPy's answer is wrong
def nan(r):
    return math.isnan(r.estimate) and math.isnan(r.error) and r.status == "not_converged"


right("(-inf, 1]", lambda: abs(cubature(lambda x: np.exp(s(x)), [-inf], [1]).estimate - math.e) < 1e-8)
r = cubature(lambda x: np.exp(1j * s(x)), [0], [1]) if ours else None
right("complex", lambda: r.estimate.dtype == complex and r.error.dtype == float and abs(r.estimate - (math.sin(1) + 1j * (1 - math.cos(1)))) < 1e-14)
# (each number by its absolute value: the imaginary part of the second is rounding errors alone)
right("complex, two", lambda: cubature(lambda x: np.stack([np.exp(9j * s(x)), root(x) + 1e-18j * np.sin(1e9 * s(x))], -1), [0], [1], max_subdivisions=99).status == "converged")
right("infinite at a point", lambda: nan(cubature(lambda x: 1 / x[:, 0] ** 2, [-1], [1])))
right("NaN limit", lambda: nan(cubature(s, [np.nan], [1])))
r = cubature(lambda x: np.stack([root(x), s(x) * np.nan, np.exp(s(x))], -1), [0], [1]) if ours else None
right("one component NaN", lambda: r.status == "not_converged" and np.isnan(r.estimate).tolist() == [False, True, False]
      and abs(r.estimate[0] - 2 / 3) < 1e-8 and abs(r.estimate[2] - (math.e - 1)) < 1e-8 and r.subdivisions < 20)
r = cubature(lambda x: np.sin(s(x)), [-1], [1]) if ours else None
right("odd", lambda: (r.estimate, r.status, r.subdivisions) == (0.0, "converged", 0))
# (a component whose first NaN comes late is left out from the start: refining on without it takes ten times the calls)
asked = []
def late(x):
    asked.append(1)
    return np.stack([root(x), np.where(np.abs(x[:, 0] - .7) < 1e-3, np.nan, np.sin(1e9 * x[:, 0]))], -1)


right("a late NaN", lambda: np.isnan(cubature(late, [0], [1]).estimate).tolist() == [False, True] and len(asked) < 1000)


def refused(kind, f):
    try:
        f()
    except kind:
        return True
    return False


right("one row for all points", lambda: refused(ValueError, lambda: cubature(lambda x: x[0], [0], [1])))
right("too large", lambda: refused(OverflowError, lambda: cubature(lambda x: np.full(len(x), 1e308), [0], [10])))
right("NaN tolerance", lambda: refused(ValueError, lambda: cubature(s, [0], [1], rtol=np.nan)))
right("31 variables and more", lambda: refused(MemoryError, lambda: cubature(s, [0] * 32, [1] * 32, rule="genz-malik")))
# (peaks and kinks in the plane that the pack's own guard of 2^18 takes for done)
def kink(c, w):
    def f(x):
        return np.exp(-np.sum(np.abs(x - c) / w, -1))
    q = cubature(f, [0, 0], [1, 1], rtol=1e-4)
    exact = math.prod((2 - math.exp(-t / w) - math.exp((t - 1) / w)) * w for t in c)
    return q.status == "converged" and abs(q.estimate - exact) < 1e-4 * exact


right("kinks in the plane", lambda: all(kink(c, w) for c, w in [([.66, .87], .18), ([.81, .37], .22), ([.3, .85], .22), ([.51, .73], .52)]))

# (the first block's values are used again after a late NaN)
buffer = np.empty((21, 2))
def same(x):
    buffer[:, 0] = x[:, 0] ** 2
    buffer[:, 1] = np.where(np.abs(x[:, 0] - .7) < 1e-3, np.nan, np.sin(1e9 * x[:, 0]))
    return buffer


right("an array that f fills again", lambda: abs(cubature(same, [0], [1]).estimate[0] - 1 / 3) < 1e-12)

# simplices
if ours:
    from _packs.cubature_cubature import simplices
triangle = [[0, 0], [1, 0], [0, 1]]
right("triangle", lambda: abs(simplices(lambda x: np.exp(s(x)), triangle).estimate - 1) < 1e-8)
right("two triangles", lambda: abs(simplices(lambda x: np.cos(3 * x[:, 0]) * x[:, 1], [[[0, 0], [1, 0], [1, 1]], [[1, 1], [0, 1], [0, 0]]]).estimate - math.sin(3) / 6) < 1e-9)
right("9 dimensions", lambda: abs(simplices(lambda x: x[:, 0] ** 3, np.vstack([np.zeros(9), np.eye(9)])).estimate * math.factorial(12) - 6) < 1e-12)
right("flat", lambda: simplices(s, [[0, 0], [1, 1], [3, 3]]).estimate == 0)


# memory: a call that starts is never refused halfway
def halfway():
    import _algos, _skltree
    from _packs import cubature_cubature as side
    r = np.random.RandomState(1)
    pool = r.uniform(size=2 ** 20) ** 9
    late = calls = grown = 0

    class Watched:
        def call(self, area, kernel, arrays, numbers, functions):
            nonlocal late, calls, grown
            asked = []
            try:
                got = _algos.call(area, kernel, arrays, numbers, (lambda x: asked.append(1) or functions[0](x),))
            except MemoryError:
                late += bool(asked)
                raise
            calls += len(asked) > 1
            grown += type(got) is int
            return got

    side._algos = Watched()
    try:
        for n, m, most, points, bound in [(1, 1, 300, 0, 64), (1, 300, 400, 0, 64), (1, 300, 60, 0, 2), (2, 1, 60, 20, 64), (2, 40, 30, 0, 64),
                                          (3, 7, 12, 3, 64), (1, 1, 50, 900, 8), (1, 3000, 12, 0, 16), (2, 2, 99, 0, 64), (4, 90, 3, 0, 64)]:
            _skltree._test_bound(bound * 2 ** 20)

            def f(x):
                k = r.randint(0, 999)
                return pool[k:k + len(x) * m].reshape(len(x), m)
            try:
                cubature(f, [0] * n, [1] * n, rule="genz-malik" if n > 1 else "gk15", max_subdivisions=most, rtol=1e-13,
                         points=list(r.uniform(size=(points, n))))
                simplices(f, r.uniform(size=(1 + points // 9, n + 1, n)), degree=5, max_subdivisions=most, rtol=1e-13)
            except MemoryError:
                pass
    finally:
        _skltree._test_bound(None)
        side._algos = _algos
    return late, calls > 10 and grown > 0


print("refused after the start, enough was tried:", halfway() if ours else (0, True))
