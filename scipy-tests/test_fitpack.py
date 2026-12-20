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
