# Filling the gaps of columns (engine/algo-frames-fill): ffill, bfill and interpolate against pandas 3.1.2, and MATLAB's
# fillmissing against its definition in exact arithmetic (`exact`, below).  Under CPython with pandas this program prints
# those references, which is how frames_fill.expected was made.
import random
from fractions import Fraction

import numpy as np

try:
    from _packs import frames_fill as fill
except ImportError:
    fill = None
    import pandas as pd

nan, inf = float("nan"), float("inf")
r = random.Random(3)


def show(tag, f, *args, **kw):
    try:
        a = np.asarray(f(*args, **kw))
    except Exception as e:
        return print(tag, type(e).__name__, str(e)[:60])
    text = ["nan" if x is None or x != x else "%.9g" % x if isinstance(x, float) else str(x) for x in a.reshape(-1).tolist()]
    print(tag, a.dtype, a.shape, *text)


def pandas(name):
    if fill:
        return getattr(fill, name)

    def call(a, method=None, index=None, by=None, **kw):
        a = pd.DataFrame(a) if np.ndim(a) == 2 else pd.Series(a, index=index)
        if method:
            return a.interpolate(method, **kw)
        return getattr(a if by is None else a.groupby(np.where(by < 0, nan, by)), name)(**kw)
    return call


ffill, bfill, interpolate = map(pandas, ("ffill", "bfill", "interpolate"))
x = np.array([nan, 1, nan, nan, nan, 4, nan, 2.5, nan, nan])
ro = np.repeat(x, 2)[::2]
ro.flags.writeable = False
for f in (ffill, bfill):
    for kw in ({}, {"limit": 1}, {"limit": 2, "limit_area": "inside"}, {"limit_area": "outside"}, {"limit": 0}, {"limit": 1.5}):
        show(kw, f, x, **kw)
    show("float32, two columns", f, x.astype(np.float32).reshape(5, 2))
    show("text", f, np.array([None, "a", None, "b", nan], dtype=object))
    show("integers", f, np.arange(3))
    show("none", f, np.zeros(0))
    show("one", f, [nan])
    show("read-only, strided", f, ro)
    by = np.array([0, 1, 0, -1, 1, 0, 10 ** 12, 1, 0, 10 ** 12])
    for limit in (None, 1, 0, -1, -2):
        show(f"groups, limit {limit}", f, x, by=by, limit=limit)
    show("groups of integers", f, np.arange(10), by=by)

# None and NaN where no value reaches (above, both print as nan, as pandas makes strings of its own of a column of text)
mixed = np.empty(6, dtype=object)
mixed[:] = [None, nan, 1, None, nan, None]
for f in (ffill, bfill):
    for a in (mixed, mixed[1:], mixed[:2], mixed.reshape(3, 2)):
        for kw in ({}, {"limit": 1}, {"limit_area": "inside"}, {"limit_area": "outside", "limit": 1}):
            print("objects", a.shape, kw, *map(repr, np.asarray(f(a, **kw)).reshape(-1)))
    print("objects, groups", *map(repr, f(mixed, by=np.array([0, 0, 0, 1, 1, 0]))))

index = {"even": np.arange(10), "uneven": np.cumsum([1, 2, .5, 3, 1, 1, 4, 1, 2, 1]), "unsorted": np.array([3., 9, 1, 0, 7, 5, 2, 8, 6, 4]),
         "days": np.arange(10) * 86400 * 10 ** 9 + 86400 * 10 ** 9 * 20000}
for method in ("linear", "index", "values", "slinear", "nearest", "zero"):
    for name, t in index.items():
        for kw in ({}, {"limit": 1, "limit_direction": "both"}, {"limit_direction": "backward", "limit_area": "inside"}):
            show(f"{method} {name} {kw}", interpolate, x, method, index=t, **kw)
show("float32", interpolate, x.astype(np.float32), "linear")
show("two columns", interpolate, x.reshape(5, 2), "linear", limit_direction="both")
show("repeated index", interpolate, np.array([0, nan, 5, 9]), "index", index=np.array([1, 2, 2, 2]))
show("repeated index", interpolate, np.array([0, nan, 5, 9]), "slinear", index=np.array([1, 2, 2, 2]))
show("NaN in the index", interpolate, np.array([0, nan, 5]), "index", index=np.array([1, nan, 2]))
show("NaN in the index, integers", interpolate, np.array([0, 3, 5]), "index", index=np.array([1, nan, 2]))
show("one known", interpolate, np.array([0, nan]), "slinear", index=np.array([1, 2]))
show("infinite", interpolate, np.array([inf, nan, 1, nan, -inf]), "linear")
show("limit", interpolate, x, "linear", limit=0)
show("direction", interpolate, x, "linear", limit_direction="up")


# ---- each interpolated value is the double nearest the exact one; and fillmissing

def exact(y, method, t=None, ends="extrap", maxgap=None, miss=None):
    """the definition, one entry at a time; an entry of a gap that is left alone keeps what it was, NaN or a number that
    MissingLocations names"""
    n, out, tf = len(y), list(y), []
    t = [Fraction(v) for v in (range(1, n + 1) if t is None else t)]
    miss = [v != v for v in y] if miss is None else miss
    known = [i for i in range(n) if not miss[i]]
    for i in range(n):
        lo, hi = max((k for k in known if k < i), default=None), min((k for k in known if k > i), default=None)
        v, end, left = nan, lo is None or hi is None, False
        if miss[i] and not known and not isinstance(ends, str):
            v = ends
        elif miss[i] and known:
            a, b = (lo, hi) if not end else (known[0], known[1]) if lo is None and len(known) > 1 else tuple(known[-2:]) if len(known) > 1 else (None, None)
            how = method if not end or ends == "extrap" else ends
            far = 0 if maxgap is None else t[hi] - t[lo] if not end else 0 if (hi or n - 1 - (lo or 0)) == 1 else t[hi] - t[0] if lo is None else t[-1] - t[lo]
            if maxgap is not None and far > maxgap or how == "none":
                left = True
            elif not isinstance(how, str):
                v = how
            elif how == "previous":
                v = nan if lo is None else y[lo]
            elif how == "next":
                v = nan if hi is None else y[hi]
            elif how == "nearest":
                v = y[hi if lo is None or hi is not None and t[hi] - t[i] <= t[i] - t[lo] else lo]
            elif how == "linear" and a is not None:
                v = float(Fraction(y[a]) + (Fraction(y[b]) - Fraction(y[a])) * (t[i] - t[a]) / (t[b] - t[a]))
        if miss[i] and not left:
            out[i] = v
        tf.append(miss[i] and v == v)
    return out, tf


if fill:
    import _matlab as M
    import _matlab_data as D
    D._FILL_KERNEL = 0  # (small data too)

    def fillmissing(y, method, t=None, ends="extrap", maxgap=None, miss=None):
        args = [M._box(np.array(y).reshape(-1, 1)), M.Char(method)]
        for name, v in (("SamplePoints", t), ("EndValues", ends), ("MaxGap", maxgap), ("MissingLocations", miss)):
            if v is not None:
                args += [M.Char(name), M.Char(v) if isinstance(v, str) else M._box(np.array(v).reshape(-1, 1)) if isinstance(v, list) else v]
        F, TF = D.fillmissing_(2, *args)
        return M._arr(F).reshape(-1).tolist(), M._arr(TF).reshape(-1).tolist()
else:
    fillmissing = exact


def line(tag, got):
    print(tag, " ".join(v.hex() if v == v else "nan" for v in map(float, got[0])), "".join(str(int(v)) for v in got[1]))


for method in ("linear", "previous", "next", "nearest"):
    for k in range(24):
        n = r.choice([1, 2, 6, 6, 9])
        y = [nan if r.random() < .5 else r.gauss(0, 1) for _ in range(n)]
        kw = {}
        if k % 2:
            kw["ends"] = r.choice(["previous", "next", "nearest", "none", 7.0])
        if k % 3 == 0:
            kw["maxgap"] = r.choice([1.0, 2.0, 3.0])
        if k % 4 > 1:
            kw["t"] = [float(v) for v in sorted(r.sample(range(-20, 20), n))]
        if k % 8 == 7:
            kw["miss"] = [r.random() < .5 for _ in range(n)]
            y = [r.gauss(0, 1) for _ in range(n)]
        line(f"{method} {k}", fillmissing(y, method, **kw))
# MaxGap at sample points that aren't whole numbers
for k in range(24):
    n, step = r.choice([2, 6, 12]), r.choice([0.5, 0.1, 1 / 3])
    y = [nan if r.random() < .5 else r.gauss(0, 1) for _ in range(n)]
    t = [float(v) * step for v in sorted(r.sample(range(40), n))]
    line(f"linear, MaxGap {k}", fillmissing(y, "linear", t=t, maxgap=r.choice([3.4, 7.6]) * step, ends=r.choice(["extrap", "nearest", "none", 7.0])))
line("far apart", fillmissing([-1.7e308, nan, 1.7e308], "linear"))
line("near zero", fillmissing([0.1, nan, nan, -0.2000000000000001], "linear"))
line("tie", fillmissing([1.0, nan, 3.0], "nearest"))
if fill:
    import sys
    # what the kernel leaves to the older code: tenths are evenly spaced for a person; infinite neighbours; both parts
    line("tenths", fillmissing([1.0, nan, 3.0], "nearest", t=[0.1, 0.5, 0.9]))
    z = D.fillmissing_(1, M._box(np.array([[1 + 1j], [nan], [3 + 5j]])), M.Char("linear"))
    print("complex", M._arr(z).reshape(-1).tolist())
    # and without the packs, as in a board without a connection, the older code answers alone
    sys.modules["_packs.frames_fill"] = None
    line("without", fillmissing([nan, 1.0, nan, 3.0], "linear"))
else:
    line("tenths", ([1.0, 3.0, 3.0], [0, 1, 0]))
    print("complex", [1 + 1j, 2 + 3j, 3 + 5j])
    line("without", ([0.0, 1.0, 2.0, 3.0], [1, 0, 1, 0]))
