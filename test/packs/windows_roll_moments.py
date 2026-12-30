# Moving statistics (engine/algo-windows-roll-moments): pandas' windows on plain arrays (lib/_packs/windows_roll_moments.py)
# against pandas 3.1.2, and MATLAB's movsum, movmean, movvar and movstd (lib/_matlab_data.py) on data long enough for the
# kernel against exact fractions.  windows_roll_moments.expected is what CPython 3.14 writes with this file, with pandas and
# fractions in the kernel's place.
import random
import numpy as np

try:
    from _packs import windows_roll_moments as ours
except ImportError:
    ours = None
    import warnings
    import pandas as pd
    warnings.simplefilter("ignore")
nan, inf = float("nan"), float("inf")
r = random.Random(5)
STATS = ["count", "sum", "mean", "var", "std", "sem", "skew", "kurt"]


def text(v):
    # (pandas' own rounding errors are below the ninth digit here)
    return " ".join("%.9g" % (round(float(x), 9) + 0.0) for x in np.asarray(v).reshape(-1))


def with_ddof(stat, ddof):
    return {"ddof": ddof} if stat in ("var", "std", "sem", "cov", "corr") else {}


def rolling(x, stat, window, ddof=1, other=None, on=None, groups=None, bounds=None, **options):
    if ours:
        return ours.rolling(x, stat, window, other=other, on=on, groups=groups, bounds=bounds, **with_ddof(stat, ddof), **options)
    s = pd.DataFrame(x) if np.ndim(x) == 2 else pd.Series(x)
    if on is not None:
        s.index = pd.to_datetime(on)
        window = pd.Timedelta(window, "ns")
    if groups is not None:
        s = s.groupby(np.repeat(np.arange(len(groups)), groups))
    if bounds is not None:
        class Windows(pd.api.indexers.BaseIndexer):
            def get_window_bounds(self, num_values=0, min_periods=None, center=None, closed=None, step=None):
                return tuple(np.array(b, dtype=np.int64) for b in bounds)
        window = Windows()
    s = getattr(s.rolling(window, **options), stat)
    return (s(**with_ddof(stat, ddof)) if other is None else s(pd.Series(other), **with_ddof(stat, ddof))).to_numpy()


def expanding(x, stat, least, groups=None):
    if ours:
        return ours.expanding(x, stat, least, groups=groups)
    s = pd.Series(x)
    s = s if groups is None else s.groupby(np.repeat(np.arange(len(groups)), groups))
    return getattr(s.expanding(least), stat)().to_numpy()


def weighted(x, stat, **options):
    if ours:
        return ours.weighted(x, stat, np.exp(-0.5 * ((np.arange(5) - 2) / 1.5) ** 2), **options)
    return getattr(pd.Series(x).rolling(5, win_type="gaussian", **options), stat)(std=1.5).to_numpy()


# each statistic; the ends of the windows, a centre, a step, the least number of values
x = [1, 5, 2, 8, 3, 9, 4, 7, 7, 1]
gaps = [0.5, nan, 2.25, 4.0, nan, nan, 1.5, 6.0, 3.0, 2.0, 7.5]
for stat in STATS:
    print(stat, "|", text(rolling(x, stat, 5)), "|", text(rolling(gaps, stat, 6, min_periods=2)), "|", text(expanding(gaps, stat, 1)))
for closed in (None, "right", "left", "both", "neither"):
    for center in (False, True):
        for step in (None, 3):
            for window in (0, 3, 4, 20):
                print(closed, center, step, window, "|", text(rolling(gaps, "sum", window, min_periods=1 if window else 0, closed=closed, center=center, step=step)))
for ddof in (0, 1, 2):
    print("ddof", ddof, [text(rolling(gaps, stat, 6, ddof, min_periods=1)) for stat in ("var", "std", "sem")])
for stat in ("cov", "corr"):
    print(stat, text(rolling(gaps, stat, 5, min_periods=2, other=[3.0, 1, 4, 1, 5, 9, 2, 6, 5, nan, 5])))
# an infinity is a missing value
print("inf", text(rolling([1.0, 2, inf, 4, 6, 9, 5], "mean", 3, min_periods=1)))

# windows by time (equal times, falling times), of groups, and given ones that jump
times = [0, 1, 1, 4, 5, 9, 9, 10, 15, 16, 16]
for closed in ("right", "left", "both", "neither"):
    for center in (False, True):
        print("time", closed, center, "|", text(rolling(gaps, "mean", 4, on=np.array(times), closed=closed, center=center)), "|",
              text(rolling(gaps, "sum", 5, on=np.array([100 - t for t in times]), closed=closed, center=center)))
print("groups", text(rolling(gaps, "sum", 3, min_periods=1, groups=[4, 1, 6])), "|", text(rolling(gaps, "mean", 3, min_periods=1, groups=[4, 1, 6], center=True, closed="left")),
      "|", text(expanding(gaps, "var", 2, groups=[4, 1, 6])))
for closed in ("left", "both", "neither"):
    for center in (False, True):
        print("groups", closed, center, "|", text(rolling(gaps, "sum", 3, min_periods=1, groups=[4, 1, 6], closed=closed, center=center)))
print("given, no least number", text(rolling(gaps, "sum", None, bounds=([0, 6, 2, 1, 0, 5, 11, 4, 3, 1, 0], [4, 11, 2, 2, 11, 5, 11, 7, 8, 11, 2]))))
print("given", text(rolling(gaps, "std", None, min_periods=1, bounds=([0, 6, 2, 9, 0, 5, 11, 4, 3, 1, 0], [4, 11, 9, 3, 11, 5, 11, 7, 8, 11, 2]))))
for stat in ("sum", "mean", "var", "std"):
    # (from full windows of new data each: pandas' weighted variance keeps noise of what it had before)
    print("weighted", stat, text(weighted([3.0, 1, 4, 1, 5], stat)), "|", text(weighted(x, "mean", min_periods=2, center=True)))

# what can be the data: a table, float32, integers, a list, read-only, every other row; nothing, one row
table = np.array([[r.randrange(9) for _ in range(3)] for _ in range(8)], dtype=float)
fixed = np.array(gaps)
fixed.flags.writeable = False
print("table", text(rolling(table, "var", 3)))
print("kinds", text(rolling(np.array(x, dtype=np.float32), "mean", 3)), "|", text(rolling(np.array(x, dtype=np.int8), "sum", 2)), "|", text(rolling(fixed, "sum", 2)),
      "|", text(rolling(np.array(gaps)[::-2], "sum", 2)))
print("short", rolling(np.zeros(0), "mean", 3).shape, text(rolling([4.0], "sum", 1)), text(rolling([4.0], "var", 1)))

for args, options in [((-1,), {}), ((2.5,), {}), ((3,), {"min_periods": -1}), ((3,), {"min_periods": 4}), ((3,), {"min_periods": 1.5}), ((3,), {"center": 1}),
                      ((3,), {"closed": "up"}), ((3,), {"step": -1}), ((3,), {"step": 1.5}), ((3,), {"step": 0})]:
    try:
        rolling([1.0, 2.0], "sum", *args, **options)
        print("taken", args, options)
    except Exception as e:
        print(type(e).__name__, e)


# MATLAB's: NaN and infinity count, windows of more rows than a block of the kernel, and values that cancel, of which nothing
# may stay behind
def exact(A, before, after, stat, w, omit, ends):
    from fractions import Fraction
    from decimal import Decimal, getcontext
    getcontext().prec = 60
    L, columns, outside = len(A), [], 0.0 if isinstance(ends, str) else ends
    for col in A.T.tolist():
        col = [outside] * before + col + [outside] * after
        sums = [(0, 0, 0, 0)]
        for v in col:
            n, m, s, q = sums[-1]
            f = Fraction(0 if v != v else v)
            sums.append((n + (v == v), m + (v != v), s + f, q + f * f))
        out = []
        for i in range(L):
            a, b = i, i + before + after + 1
            if ends in ("shrink", "discard", "fill") and (a < before or b > before + L):
                if ends == "discard":
                    continue
                if ends == "fill" and not omit:
                    out.append(nan)
                    continue
                a, b = max(a, before), min(b, before + L)
            n, m, s, q = (v - u for u, v in zip(sums[a], sums[b]))
            if m and not omit or n == 0:
                out.append(nan if n or stat != "sum" or not omit else 0.0)
                continue
            v = {"sum": lambda: s, "mean": lambda: s / n}.get(stat, lambda: (q - s * s / n) / (n - 1 if w == 0 and n > 1 else n))()
            out.append(float((Decimal(v.numerator) / v.denominator).sqrt() if stat == "std" else v))
        columns.append(out)
    return np.array(columns).T


def fingerprint(v):
    """of every bit of v"""
    halves = np.frombuffer(np.where(np.isnan(v), 12345.0, v + 0.0).tobytes(), dtype=np.uint32).astype(np.int64)
    return int(np.sum((halves % 65521 + halves // 65536) * (np.arange(halves.size) % 9973 + 1)))


if ours:
    from _matlab_data import _moving
else:
    _moving = exact
level = [r.choice([1e8, -1e8, 0.1, 3.0, 0.7, 0.25]) if k % 500 < 6 else 8 * r.random() - 4 for k in range(6000)]
A = np.array(level).reshape(3000, 2)
B = A.copy()
B[::211] = nan
for name, data in (("whole", A), ("gaps", B), ("falling", A[::-1])):
    for stat, w in (("sum", 0), ("mean", 0), ("var", 0), ("var", 1), ("std", 0)):
        for before, after, omit, ends in ((50, 49, False, "shrink"), (149, 0, True, "shrink"), (0, 5000, True, "fill"), (60, 60, False, "fill"),
                                          (30, 90, True, "discard"), (70, 10, False, 2.5)):
            v = _moving(data, before, after, stat, w, omit, ends)
            print(name, stat, w, before, after, omit, ends, v.shape, fingerprint(v), repr(float(v[1000, 1])))


# terms that cancel: the window's own answer, whatever stands in the rest of the column
for last in (0.0, 1e300, -1.7e308):
    C = np.zeros((1000, 1))
    C[:3, 0], C[-1, 0] = [1e60, -1e60, 1.0], last
    for stat in ("sum", "mean"):
        v = _moving(C, 250, 249, stat, 0, False, "shrink")
        print("cancelling", last, stat, [float("%.15g" % t) for t in v[[0, 1, 250, 251, 252, 253, 700], 0]])
C = np.array([r.choice([1e60, -1e60, 1.0, 0.25, 1e25, -1e25, 3.0]) for _ in range(4000)]).reshape(2000, 2)
for stat in ("sum", "mean"):
    for before, after, ends in ((100, 99, "shrink"), (3, 300, "fill"), (150, 0, 1e60)):
        print("cancelling, all along", stat, before, after, ends, fingerprint(_moving(C, before, after, stat, 0, False, ends)))


# memory: what a call says it needs is enough, so that none is refused after its start
def refused_halfway():
    if not ours:
        return 0
    import _algos, _skltree
    n, count, call = 60000, 0, _algos.call

    class Watched:
        @staticmethod
        def call(area, kernel, arrays, numbers):
            nonlocal count
            sizes = [0 if a is None else a.size for a in arrays]
            _algos.room(area, kernel, sizes, numbers)  # (a MemoryError here is a refusal before the start)
            try:
                return call(area, kernel, arrays, numbers)
            except MemoryError:
                count += 1
                raise
    data = np.arange(n) % 1000 / 7
    data[::9] = nan
    ours._algos = Watched
    try:
        for stat in ("sum", "var", "kurt", "cov"):
            for window in (10, n // 3, n):
                for bound in (3, 6, 12, 24, 60):
                    # (a refused call gives back the memory the ones before it had)
                    for limit, size in ((1, n), (bound, n)):
                        _skltree._test_bound(limit << 20)
                        try:
                            ours.rolling(data[:size], stat, window, 1, other=data[:size][::-1] if stat == "cov" else None)
                        except MemoryError:
                            pass
    finally:
        _skltree._test_bound(None)
        ours._algos = _algos
    return count


print("refused halfway", refused_halfway())
