"""Shared exact rows for test_quad.py and the integration snapshots."""
import math
import warnings
import numpy as np
from scipy import special
from scipy.integrate import quad


class IndexOnly:
    def __index__(self):
        return 1


def one(x):
    return 1.


def row(label, f=one, b=1, **kw):
    try:
        with warnings.catch_warnings(record=True) as seen:
            warnings.simplefilter("always")
            r = quad(f, 0, b, **kw)
        print(label, r[:2], type(r[0]).__name__, type(r[1]).__name__)
        if len(r) > 2:
            print(r[2]["neval"], r[2]["last"], r[3:])
        for w in seen:
            print(w.category.__name__, repr(str(w.message)))
    except Exception as e:
        print(label, type(e).__name__, str(e))


def run():
    try:
        t = np.zeros((25, 50))
        kw = dict(weight="cos", wvar=32)
        r = quad(one, 0, 1, wopts=(0, t), full_output=1, **kw)
        info = r[2]
        print("moments", r[:2], info["momcom"], info["chebmo"] is t, t.dtype, float(t[0, 0]))
        print("original reuse", quad(one, 0, 1, wopts=(info["momcom"], t), **kw))
        u = np.zeros_like(t)
        quad(one, 0, 1, wopts=(0, u), **kw)
        print("no full_output", np.array_equal(u, t))
        for u in (np.zeros(t.shape, dtype=np.float32), np.zeros((50, 25)).T):
            info = quad(one, 0, 1, wopts=(0, u), full_output=1, **kw)[2]
            print("converted", info["chebmo"] is u, float(u[0, 0]), np.array_equal(info["chebmo"], t))
    except Exception as e:
        print(type(e).__name__, str(e))
    try:
        print("half order", float(special.jv(2.5, 3.9)))
    except Exception as e:
        print(type(e).__name__, str(e))
    row("Bessel integral", lambda x: special.jv(2.5, x), b=21)
    row("near pole", weight="cauchy", wvar=1e-20)
    row("NaN centre", lambda x: math.nan if x == .5 else 1., weight="cos", wvar=2, full_output=1)
    row("NaN throughout", lambda x: math.nan, weight="cos", wvar=2)
    row("overflow", weight="alg", wvar=(1023, 1))
    row("range", weight="alg", wvar=range(2))
    row("index", weight="cos", wvar=IndexOnly())
    row("float maxp1", weight="cos", wvar=10, maxp1=1.5)
    row("empty wopts", weight="cos", wvar=10, wopts=())
    row("float momcom", weight="cos", wvar=10, wopts=(1.5, np.zeros((25, 50))))
    row("flat moments", weight="cos", wvar=10, wopts=(0, [1., 2.]))
    row("extra option", weight="cos", wvar=10, wopts=(0, np.zeros((25, 50)), None))
