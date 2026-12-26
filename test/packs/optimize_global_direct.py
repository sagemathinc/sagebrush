# scipy.optimize.direct over the kernel of engine/algo-optimize-global-direct: the expected output is SciPy 1.18.1's.
# (Where the two choose other rectangles, only what both must give is printed.)
import numpy as np
from scipy.optimize import Bounds, direct

def said(name, f, *args, **options):
    try:
        r = f(*args, **options)
        print(name, r.status, r.success, r.nfev, r.nit, r.x.round(6).tolist(), float("%.6g" % r.fun), r.message)
    except Exception as e:
        print(name, type(e).__name__, e)

square = lambda x: float(np.sum((x - 0.3) ** 2))
one, two = [(0, 1)], [(-1, 2), (-1, 2)]

# one variable: the same points in both programs, to the last count
for biased in (True, False):
    for tol in (0.2, 0.11, 0.02, 1e-3):
        said(("biased", biased, tol), direct, square, one, len_tol=tol, vol_tol=0, locally_biased=biased)
    said(("volume", biased), direct, square, one, vol_tol=0.01, len_tol=0, locally_biased=biased)

# when it stops, and what is named if two limits are met at once
for options in (dict(maxiter=1), dict(maxiter=2), dict(maxiter=3), dict(maxfun=1), dict(maxfun=1, maxiter=2), dict(maxfun=1, len_tol=1),
                dict(maxfun=1, f_min=1), dict(f_min=1, len_tol=1), dict(f_min=1, vol_tol=1), dict(vol_tol=1, len_tol=1), dict(f_min=0.001),
                dict(maxfun=5, eps=-1), dict(maxfun=5, eps=np.nan)):
    said(sorted(options), direct, square, two, **options)
said("the original form cuts more at a time", direct, square, [(0, 1)] * 2, maxfun=14, locally_biased=False)
said("the locally biased one", direct, square, [(0, 1)] * 2, maxfun=14)
said("f_min 0", direct, square, one, f_min=0, f_min_rtol=1e-3)
said("f_min not met", direct, lambda x: 1.0002, one, f_min=1, maxfun=9)

# the minimum, from bounds of every kind
wide = np.array([[-1.0, 9, 2.0], [-1.0, 9, 2.0]], np.float32)
wide.flags.writeable = False
for bounds in (two, tuple(two), Bounds([-1, -1], [2, 2]), Bounds(-1, [2, 2]), Bounds(wide[:, 0], wide[:, 2])):
    r = direct(square, bounds, args=())
    print(r.success, r.status, r.x.dtype, abs(r.x - 0.3).max() < 3e-6, r.fun < 1e-10, r.nfev < 600)
r = direct(lambda x, a, b: 0.5 * float(np.sum(x**4 - a * x**2 + b * x)), Bounds([-4, -4], [4, 4]), args=(16, 5))
print(r.x.round(3).tolist(), round(r.fun, 6), [type(v).__name__ for v in r.values()], list(r))
r = direct(lambda x: float(np.sum(x**2)), [(-1, 2)] * 70, maxfun=300)  # (many variables)
print(r.status, r.x.tolist() == [0.5] * 70, r.fun, r.nfev)

# points where func fails
for value in (np.nan, np.inf, -np.inf):
    r = direct(lambda x: value, two, maxfun=40)
    print(value, r.x.tolist(), r.fun, r.status, r.success, r.nfev > 40)
r = direct(lambda x: np.nan if x[0] > 0.5 else square(x), two)
print(r.success, abs(r.x - 0.3).max() < 3e-6)
r = direct(lambda x: -np.inf if x[0] > 0.5 else square(x), two, maxfun=100)  # nothing is lower
print(r.x.tolist(), r.fun, r.status, r.success, r.nfev > 100)

# what func gives and gets; the callback, after every iteration but the first and the last
for value in (3, True, np.float32(2), [1.5], np.array([[2.5]]), None):
    said(("gives", repr(value)), direct, lambda x: value, one, maxfun=3)
seen, had = [], []
def spoils(x):
    seen.append((type(x).__name__, x.dtype.name, x.shape, x.flags.writeable))
    had.append(x)
    return square(x)
for options in (dict(maxiter=1), dict(maxiter=6), dict(maxfun=60), dict(len_tol=0.01), dict(f_min=0, f_min_rtol=0.01)):
    calls = []
    had.clear()
    r = direct(spoils, one, callback=calls.append, **options)
    print(sorted(options), len(calls), r.nit, len(had) == r.nfev, {type(c).__name__ for c in calls})
print(set(seen), len({id(x) for x in had}) == len(had))
def raises(x):
    raise KeyError("mine")
said("func raises", direct, raises, one)
said("callback raises", direct, square, one, callback=raises)

# a search inside a search, and one that outgrows the memory first set aside: nfev counts every call of func
inner = lambda x: direct(lambda y: float((y[0] - x[0]) ** 2), one, maxfun=20).fun + square(x)
said("inside", direct, inner, one, maxfun=30)
try:
    import _packs.optimize_global_direct as side
    side._FIRST = 1
except ImportError:  # (the reference)
    side = None
points, calls = [], []
r = direct(lambda x: points.append(x[0]) or abs(x[0] - 0.3), one, maxfun=3000, len_tol=0, vol_tol=0, callback=calls.append)
print(r.status, r.nfev > 3000, len(points) == r.nfev, len(calls) == r.nit - 2)
points.clear()
r = direct(lambda x: points.append(x[0]) or abs(x[0] - 0.3), one, maxfun=0, maxiter=60, len_tol=0, vol_tol=0)
print(r.status, r.nit, len(points) == r.nfev)

# wrong arguments
for bounds in ([(1, 0)], [(1, 1)], [(0, np.nan)], [(0, np.inf)], [(None, 1)], Bounds(), 5, None, np.array([[0, 1]]), [(1, "a")]):
    said(("bounds", str(bounds)), direct, square, bounds)
emptied = Bounds([0], [1])
emptied.lb = emptied.ub = []
said("no variable", direct, square, emptied)
for options in (dict(vol_tol=-1), dict(vol_tol=2), dict(len_tol=1.5), dict(f_min_rtol=-0.1), dict(maxfun=1.5), dict(maxfun=-1), dict(maxiter=2.0),
                dict(maxiter=None), dict(maxiter=-1), dict(locally_biased=1), dict(eps="a"), dict(eps=None), dict(f_min=None)):
    said(options, direct, square, one, **options)
said("args by position", direct, square, one, ())
