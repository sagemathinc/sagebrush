# FITPACK, SciPy 1.18.1. Include full_output metadata and all coefficients.
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
from scipy.interpolate import (splrep, splev, splint, splprep, sproot, insert,
                               splder, splantider, BSpline)


def show(name, tck):
    t, c, k = tck
    print(name, k, t.tolist(), np.asarray(c).tolist())


def trial(i, x, y):
    w = np.linspace(.75, 1.25, len(x))
    tck, fp, ier, msg = splrep(x, y, w=w, s=0, full_output=1)
    show('spline', tck)
    print('status', fp, ier, msg)
    q = [x[-1]+1, x[4], x[0]-.2, x[1]+.17]
    for ext in [0, 1, 3]:
        print('eval', ext, splev(q, tck, der=i % 4, ext=ext).tolist())
    print('int', splint(q[0], q[3], tck, full_output=1), splint(q[2], q[0], tck))
    print('zeros', sproot(tck, mest=20).tolist())
    show('insert', insert(q[3], tck, m=i % 2 + 1))
    show('der', splder(tck, i % 3 + 1))
    show('anti', splantider(tck, i % 2 + 1))
    b = BSpline(*tck)
    show('object', insert(x[3], b).tck)
    print(splev(q, b, der=1).tolist(), splint(x[2], x[6], b).tolist(), sproot(b).tolist())
    k = 1 + i % 5
    periodic = splrep(x, y, k=k, s=0, per=1)
    show('periodic', periodic)
    show('wrap', insert(x[0]+.1 if i % 2 else x[-1]-.1, periodic, per=1))
    curve, params = splprep([x.copy(), y.copy()], k=k, per=1, s=0)
    show('closed', curve)
    print(params.tolist())
    s = [0., .28, 100.][i % 3]
    tck, fp, ier, msg = splrep(x, y, k=k, w=w, s=s, full_output=1)
    show('fit', tck)
    print('status', fp, ier, msg)
    (tck, u), fp, ier, msg = splprep([x, y], k=k, w=w, u=x if i % 2 else None,
                                    s=s, full_output=1)
    show('curve', tck)
    print('param', u.tolist(), fp, ier, msg)
    print([v.tolist() for v in splev(u[1::2], tck)], splint(u[1], u[-2], tck))


rng = np.random.default_rng(4178)
for i in range(12):
    try:
        trial(i, np.cumsum(rng.uniform(.3, 1.1, 10)), rng.normal(size=10))
    except Exception as e:
        print(type(e).__name__, str(e))

x = np.arange(9.)
y = np.sin(x)
try:
    with warnings.catch_warnings(record=True) as messages:
        warnings.simplefilter('always')
        splrep(x, y, s=0., quiet=0)
        splprep([x, y], s=100., quiet=0)
        print([str(v.message) for v in messages])
    show('fixed', splrep(x, y, t=[2., 4., 6.]))
    tck = splrep(x, y)
    show('negative', splder(tck, -1))
    show('negative', splantider(tck, -1))
except Exception as e:
    print(type(e).__name__, str(e))

for f in [lambda: splrep(x, y, k=6), lambda: splprep([x, y], k=0),
          lambda: insert(-1., tck), lambda: splev(-1., tck, ext=2),
          lambda: splev(0., tck, der=4), lambda: splder(tck, 4),
          lambda: sproot(splrep(x, y, k=2))]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n

    def __repr__(self):
        return f"Index({self.n})"


def plain(v):
    if isinstance(v, np.ndarray):
        return v.dtype, v.shape, v.tolist()
    if isinstance(v, (list, tuple)):
        return type(v).__name__, [plain(u) for u in v]
    return v


def attempt(name, call):
    try:
        print(name, plain(call()))
    except Exception as exc:
        print(name, type(exc).__name__, exc)


# The arguments _fitpackmodule.c accepts, its errors, and FITPACK's ier > 9.
nan, inf = float('nan'), float('inf')
x = np.array([0., 1, 2.5, 3, 4.5, 6, 7])
y = np.array([1., -1, 2, .5, 3, 0, 1])
t = np.array([0, 0, 0, 0, 1, 2.5, 3, 4, 4, 4, 4])
c = np.array([1., -2, 3, .5, -1, 2, 1.5])
sites = np.array([-1, -0., .5, 1, 4, 5, nan])
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter('always')
    for k in (3, 3.0, Index(3), np.int64(3), None, 2.5):
        attempt(f'k={k!r}', lambda: splev([1., 2], (t, c, k)))
        attempt(f'k={k!r}', lambda: splint(0, 2, (t, c, k)))
        attempt(f'k={k!r}', lambda: insert(1.5, (t, c, k)))
        attempt(f'k={k!r}', lambda: splrep(x, y, k=k))
        attempt(f'k={k!r}', lambda: splprep([x, y], k=k, s=0))
    for der in range(4):
        for ext in (0, 1, 3):
            attempt(f'der={der} ext={ext}', lambda: splev(sites, (t, c, 3), der, ext))
    for ext in (1.0, True, Index(1), 4, None):
        attempt(f'ext={ext!r}', lambda: splev(1., (t, c, 3), ext=ext))
    for v in (np.array([1, 2.5], dtype=object), None, np.array(['1']), [], 2, range(2)):
        attempt('x', lambda: splev(v, (t, c, 3)))
    for coefficients in (c[:5], c.astype('f'), [c, -c], range(1, 8), c + 1j, np.append(c[:-1], nan), -np.zeros(7)):
        attempt('c', lambda: splev([1., 2], (t, coefficients, 3)))
        attempt('c', lambda: splint(0, 2, (t, coefficients, 3)))
        attempt('c', lambda: sproot((t, coefficients, 3)))
        attempt('c', lambda: insert(1.5, (t, coefficients, 3)))
    for a, b in ((nan, 1), (2, 0), (1, 1), (5, 9), (Index(0), 2), (None, 1), ('a', 1), (np.array(0), np.array(2))):
        attempt(f'{a!r} to {b!r}', lambda: splint(a, b, (t, c, 3), 1))
    for v in (nan, 0, 4, 2.5, 5, Index(2), '1', None):
        for m in (1, 3):
            attempt(f'insert {v!r} {m}', lambda: insert(v, (t, c, 3), m))
    attempt('m', lambda: insert(1.5, (t, c, 3), 0))
    attempt('m', lambda: insert(1.5, (t, c, 3), 1.0))
    # Zeros: mest, NaN and a flat spline.  (Not where SciPy loses a zero or gives one twice: test/packs/interpolate_scipy_splines.py)
    for v in ([1, -1, 1, -1, 1, -1, 1], [0]*7, [1, nan, 1, -1, 2, 1, 1], [-1, 0, -0., 0, 0, 0, -1]):
        for mest in (10, 2, 0, -1) if v[0] >= 0 else (10, 0, -1):
            attempt(f'mest={mest}', lambda: sproot((t, v, 3), mest))
    # A descending knot vector is searched point by point.
    attempt('descending', lambda: splev([1., 3, .5], (t[::-1], c, 3)))
    # Knots: Schoenberg-Whitney, order, number.
    for knots in ([2.6, 4], [], [8.], [3, 3], [4, 3.], [.1, .2, .3], [1, 2, 2.7, 3.5, 4, 5, 6], [nan], range(2, 4)):
        attempt('knots', lambda: splrep(x, y, t=knots))
        attempt('knots', lambda: splprep([x, y], u=x, task=-1, t=np.r_[[0]*4, knots, [7]*4]))
    # Weights and data that are not finite, or overflow the residual.
    for w in (np.zeros(7), [1, 0, 1, 1, 1, 0, 1], [nan]*7, -np.ones(7), [1, 2], np.full(7, 1e200), range(1, 8)):
        attempt('w', lambda: splprep([x, y], w, s=0))
        if np.any(w):
            attempt('w', lambda: splrep(x, y, w, s=1.))
    attempt('nan', lambda: splrep(x, [1, nan, 2, 0, 3, 0, 1], s=1.))
    attempt('huge', lambda: splrep(x, y*1e300, s=1.5, full_output=1))
    for s in (nan, inf, -1, '1', Index(2)):
        attempt(f's={s!r}', lambda: splrep(x, y, s=s))
        attempt(f's={s!r}', lambda: splprep([x, y], s=s))
    for nest in (5, 9, 10, 11, -1, 9.0, Index(11)):
        attempt(f'nest={nest!r}', lambda: splprep([x, y], s=.1, nest=nest, full_output=1))
    for ends in ((-1, 8), (1, 7), (nan, None), ('a', None), (Index(0), 7)):
        attempt(f'ends {ends}', lambda: splrep(x, y, xb=ends[0], xe=ends[1]))
        attempt(f'ends {ends}', lambda: splprep([x, y], u=x, ub=ends[0], ue=ends[1], s=0))
    attempt('per', lambda: splrep(x, y, [1, 0, 1, 1, 1, 1, 1], s=0, per=1))
    # A closed curve is closed in the caller's array, of any dtype.
    curve = np.array([[0, 1, 2, 3, 1], [0, 2, 1, -1, 5]])
    attempt('closed', lambda: splprep(curve, s=0, per=1, quiet=0))
    print(curve.tolist())
print([(w.category.__name__, str(w.message)) for w in caught])

def seen(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e).strip())


# Two samples of a periodic function are one value: a constant
for k in (1, 2, 3):
    for y in ([2, 3], [2.5, -1]):
        seen("two periodic k=%d" % k, lambda: [getattr(v, 'tolist', lambda: v)() for v in splrep([0, 1], y, k=k, per=1, s=0)])
seen("two periodic, all", lambda: [splrep([0, 1], [2, 3], k=1, per=1, s=0, full_output=1)[i] for i in (1, 2)])
tck, u = splprep([[2, 3], [5, 7]], u=[0, 1], k=1, per=1, s=0)
print(tck[0].tolist(), [c.tolist() for c in tck[1]], tck[2], u.tolist())
print(splev([0, .3, 1, 1.7], splrep([0, 1], [2, 3], k=1, per=1, s=0)).tolist())

# The parameters that splprep returns are its own
x = np.arange(6.)
for u in (np.arange(12.)[::2], np.arange(6.)[::-1][::-1], np.arange(6)):
    _, v = splprep([x, x*x], u=u, s=0)
    v[0] = 41
    print(u[0], v.strides, v.dtype)
