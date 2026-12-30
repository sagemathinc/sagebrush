# Rolling order statistics (engine/algo-windows-roll-order) by all who call them.  The expected output is what this program prints
# under CPython with pandas 3.1.2, SciPy 1.18.1 and NumPy 2.5.1; MATLAB's functions are there done by sorting each window.
import hashlib, sys, warnings
import numpy as np
from scipy import ndimage

try:
    from _packs import windows_roll_order as r
except ImportError:
    r = None
    import pandas as pd
warnings.simplefilter("ignore")
rng = np.random.default_rng(3)


def show(tag, a):
    a = np.asarray(a)
    b = np.where(np.isnan(a), np.nan, a + 0.0) if a.dtype.kind == "f" else a  # (one NaN, one zero)
    print(tag, a.dtype, a.shape, hashlib.sha256(b.tobytes()).hexdigest()[:12], [round(float(v), 6) for v in a.ravel()[-3:]])


def said(f):
    try:
        f()
    except Exception as e:
        print(type(e).__name__, "|", e)
    else:
        print("no error")


# ---- pandas' rolling and expanding
def rolling(x, stat, window, *a, times=None, **k):
    how = {n: k.pop(n) for n in ("q", "interpolation", "method", "ascending", "pct") if n in k}
    if r:
        return r.rolling(x, stat, window, *a, times=times, **k, **how)
    s = pd.Series(x)
    if times is not None:
        s.index, window = pd.DatetimeIndex(np.array(times).astype("datetime64[ns]")), pd.Timedelta(window, "ns")
    return getattr(s.rolling(window, *a, **k), stat)(**how).to_numpy()


x = rng.normal(size=3000)
x[rng.random(3000) < 0.1] = np.nan
x[::97] = np.inf
ties = rng.integers(0, 9, 3000)
for stat in ("min", "max", "median"):
    for w, k in ((1, {}), (50, {}), (50, dict(min_periods=5, center=True)), (7, dict(min_periods=1, closed="both", step=3)),
                 (8, dict(closed="neither", min_periods=0)), (4000, dict(min_periods=2, closed="left"))):
        show(f"{stat} {w} {k}", rolling(x, stat, w, **k))
for how in ("linear", "lower", "higher", "midpoint", "nearest"):
    # (whole numbers and quarters: pandas rounds these right)
    show("quantile " + how, rolling(ties, "quantile", 9, 1, q=0.25, interpolation=how))
for how in ("average", "min", "max"):
    show("rank " + how, rolling(ties, "rank", 200, method=how, ascending=how != "min", pct=how == "max"))
times = np.sort(rng.integers(0, 9000, 3000))
show("time", rolling(x, "median", 40, times=times))
show("time, falling", rolling(x, "max", 41, times=times[::-1], center=True, closed="neither"))
show("expanding", r.expanding(x, "median", 3) if r else pd.Series(x).expanding(3).median().to_numpy())
show("no rows", rolling(x[:0], "rank", 3))
for f in (lambda: rolling(x, "max", 2.5), lambda: rolling(x, "max", 2, min_periods=3), lambda: rolling(x, "max", 2, closed="x"),
          lambda: rolling(x, "quantile", 2, q=1.5), lambda: rolling(x, "rank", 2, method="first"), lambda: rolling(x, "max", 9, times=times % 7)):
    said(f)
# where pandas is wrong: the last row's rank among {3, 2}; the middle of two large numbers; the sum -0.255.. + q (1.02..)
print(r.rolling([1.0, 3, 2], "rank", 3, 1, center=True).tolist() if r else [2.0, 2.0, 1.0],
      r.rolling([1.7e308, 1.7e308], "median", 2).tolist()[1] if r else 1.7e308,
      r.rolling([-0.2550690257394217, 0.7652070772182652], "quantile", 2, q=0.25).tolist()[1] if r else 2.0**-55)

# ---- SciPy's rank filters over a long line of neighbors
line = rng.normal(size=6000)
show("median_filter", ndimage.median_filter(line, 301))
show("median_filter float32", ndimage.median_filter(line[::-1].astype(np.float32), 300, mode="constant", cval=2.0, origin=-7))
show("rank_filter int", ndimage.rank_filter((line * 100).astype(np.int64), -17, 251, mode="wrap"))
show("percentile_filter", ndimage.percentile_filter(line.reshape(1500, 4), 30, (401, 1), mode="nearest"))
show("percentile_filter, rows", ndimage.percentile_filter(line.reshape(4, 1500), 77.7, (1, 400), mode="mirror"))
line[5] = np.nan
show("median_filter, NaN", ndimage.median_filter(line, 101))


# ---- MATLAB's movmin, movmax and movmedian
def by_sorting(A, kb, kf, stat, omit, ends):
    n, v = len(A), {"fill": {"max": -np.inf, "min": np.inf, "median": np.nan}[stat]}.get(ends, ends)
    rows = []
    for i in range(n):
        if ends == "discard" and (i < kb or i + kf >= n):
            continue
        w = A[max(0, i - kb):i + kf + 1]
        out = kb + kf + 1 - len(w)
        if not isinstance(v, str):
            w = np.concatenate([w, np.full((min(out, 2 * n + 2), A.shape[1]), v)])
        if omit:
            w = np.where(np.isnan(w), np.nan, w)
            f = {"max": np.nanmax, "min": np.nanmin, "median": np.nanmedian}[stat]
        else:
            f = {"max": np.max, "min": np.min, "median": np.median}[stat]
        rows.append(f(w, axis=0))
    return np.array(rows)


if r:
    import _matlab_data as D
    moving = lambda A, kb, kf, stat, omit, ends: D._moving(A, kb, kf, stat, 0, omit, ends)
else:
    moving = by_sorting
A = np.round(rng.normal(size=(500, 2)) * 64)  # (whole numbers: the mean of two is exact)
A[rng.random(A.shape) < 0.05] = np.nan
A[200:460, 1] = np.nan
for stat in ("max", "min", "median"):
    for ends in ("shrink", "discard", "fill", 3.0):
        show(f"mov{stat} {ends}", np.stack([moving(A, kb, kf, stat, omit, ends) for kb, kf in ((120, 119), (0, 239)) for omit in (False, True)]))
show("movmedian, past the ends", moving(A, 1500, 700, "median", True, 3.0))

# windows longer than an int64 holds
for stat in ("max", "min", "median"):
    for ends in ("shrink", "discard", "fill", 3.0):
        for kb, kf in ((10**20, 10**20), (10**20, 0), (0, 2**63)):
            v = moving(A, kb, kf, stat, True, ends)
            show(f"mov{stat} {ends} {kb} {kf}", np.reshape(v, (-1, 2)) + 0.0)


# the sign of a minimum or maximum that is 0: that of the window's last zero, in long windows as in short ones.  (MathWorks'
# pages on movmin and movmax don't say which it is.)
def last_zero(A, kb, kf, stat, ends):
    got = by_sorting(A, kb, kf, stat, False, ends)
    for i, j in zip(*np.nonzero(got == 0)):
        w = [A[k, j] if 0 <= k < len(A) else ends for k in range(i - kb, i + kf + 1) if 0 <= k < len(A) or not isinstance(ends, str)]
        got[i, j] = [v for v in w if v == 0][-1]
    return got


Z = np.where(rng.random((600, 2)) < 0.02, rng.normal(size=(600, 2)), np.where(rng.random((600, 2)) < 0.5, 0.0, -0.0))
Z[:, 1] = np.abs(Z[:, 1]) * np.where(np.arange(600) % 2, 1, -1)
for stat in ("max", "min"):
    for ends in ("shrink", "fill", 0.0, -0.0, 5.0):
        for kb, kf in ((100, 99), (0, 180), (250, 3)):
            v = moving(Z, kb, kf, stat, False, ends) if r else last_zero(Z, kb, kf, stat, ends)
            print("zeros", stat, ends, kb, kf, int(np.sum(np.signbit(v) * (np.arange(1200).reshape(600, 2) + 1))), int(np.sum(v == 0)))

# ---- memory: a new instance gets what `need` says and no more, so a need that is too small ends the call halfway.  (One that
# has grown hides it: a tiny call gives up one that is much larger than itself.)
def halfway():
    many = 200000  # (with few rows the memory an instance keeps hides it too)
    up, one, late = np.arange(float(many)), np.arange(many), 0
    for f in (lambda: r.expanding(up, "min"), lambda: r.expanding(up, "median"), lambda: r.listed(up, "rank", one // 2, one),
              lambda: r.rolling(-up, "max", 9, times=one), lambda: r.rolling(np.stack([up] * 6, 1), "max", 4)):
        r.rolling(up[:2], "min", 1)
        try:
            f()
        except MemoryError:
            late += 1
    return late


print("ended halfway:", halfway() if r else 0)

# ---- the same without the kernels (no connection), and that they were used until here
if r:
    used = []
    real, r.moving = r.moving, lambda *a: used.append(1) or real(*a)
    ranks, r.ranks = r.ranks, lambda *a: used.append(1) or ranks(*a)
    table = np.stack([line, line[::-1]], 1)  # (with NaN, which has no place in SciPy's order: as without the kernel)
    new = moving(A, 120, 119, "median", True, 3.0), ndimage.median_filter(line[6:], 301), ndimage.median_filter(table, (301, 1))
    with_kernel = len(used)
    sys.modules["_packs"] = sys.modules["_algos"] = None
    old = moving(A, 120, 119, "median", True, 3.0), ndimage.median_filter(line[6:], 301), ndimage.median_filter(table, (301, 1))
    print(with_kernel, len(used) - with_kernel, all(np.array_equal(a, b, equal_nan=True) for a, b in zip(new, old)))
else:
    print(2, 0, True)
