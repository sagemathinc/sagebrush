# numpy.quantile, percentile and median, and scipy.stats.iqr, of arrays large enough for the kernel that selects instead
# of sorting (engine/algo-records-quantiles), against NumPy 2.5.1 and SciPy 1.18.1, whose output is records_quantiles.expected.
import sys, warnings
import numpy as np
from scipy import stats
warnings.simplefilter("ignore")
METHODS = ["inverted_cdf", "averaged_inverted_cdf", "closest_observation", "interpolated_inverted_cdf", "hazen", "weibull",
           "linear", "median_unbiased", "normal_unbiased", "lower", "higher", "midpoint", "nearest"]
sagebrush = hasattr(np, "_large_rows")
chosen = []
if sagebrush:
    from _packs import records_quantiles as packed
    # (which calls the kernel answers: each row below says whether it must)
    rows = packed.rows
    def watched(a, places):
        got = rows(a, places)
        chosen.append(got is not None)
        return got
    packed.rows = watched
    real, np._SELECT_FROM = np._SELECT_FROM, 20_000  # (smaller data, for a quick test; the real size below)


def show(tag, f, kernel=None):
    del chosen[:]
    try:
        r = f()
        a = np.asarray(r)
        said = f"{type(r).__name__} {a.dtype} {a.shape} " + " ".join(float(v).hex() for v in a.reshape(-1)[:7])
    except Exception as e:
        said = f"{type(e).__name__}: {e}"
    if sagebrush and kernel is not None and chosen != ([kernel] if kernel is not Ellipsis else []):
        said += f" (the kernel: {chosen})"
    print(tag, said.strip())


r = np.random.RandomState(1)
n = 20_003
x = r.random_sample(n) * 8 - 4
kept = x.copy()
for m in METHODS:
    show(m, lambda: np.quantile(x, [0, 0.1, 1 / 3, 0.5, 0.9, 1], method=m), True)
# where the double 0.1 times n is a whole number for NumPy, which the pack's own positions deny
show("a whole n q", lambda: [np.quantile(x[:20_000], q, method=m) for q in (0.1, 0.7) for m in METHODS[:3]])
show("median", lambda: np.median(x), True)
show("median, an even number", lambda: np.median(x[1:]), True)
show("percentile, one", lambda: np.percentile(x, 2.5), True)
show("percentile, many", lambda: np.percentile(x, np.arange(101)), True)
show("iqr", lambda: stats.iqr(x), True)
for m in ("hazen", "inverted_cdf", "nearest", "round_outward"):
    show("iqr " + m, lambda: stats.iqr(x, rng=(5, 80), interpolation=m, scale="normal"), True)
if sagebrush:
    small, np._SELECT_FROM = np._SELECT_FROM, real
big = r.random_sample(200_000)
show("large enough", lambda: np.median(big), True)
show("too small", lambda: np.median(big[1:]), Ellipsis)
if sagebrush:
    np._SELECT_FROM = small
print("the data are as they were", bool((x == kept).all()))

# types and layouts
f = x.astype(np.float32)
show("float32", lambda: np.quantile(f, 0.3), True)
show("float32, q an array", lambda: np.quantile(f, np.array([0.3, 0.6])), True)
show("float32 median", lambda: np.median(f), True)
i = r.randint(-1000, 1000, n)
show("integers", lambda: np.median(i), Ellipsis)
show("large integers", lambda: np.quantile(np.arange(n) + 2 ** 52, 0.25, method="lower"), Ellipsis)
x.flags.writeable = False
show("read-only", lambda: np.median(x), True)
show("every second", lambda: np.quantile(np.repeat(x, 2)[::2], 0.3), True)
t = x[:20_000].reshape(10, 2000)
show("rows", lambda: np.quantile(t, [0.2, 0.7], axis=1), True)
show("columns", lambda: np.median(t.T, axis=0, keepdims=True), True)
show("two axes", lambda: np.median(x[:20_000].reshape(5, 2, 2000), axis=(0, 2)), True)
show("short rows", lambda: np.median(t, axis=0), Ellipsis)
show("rows iqr", lambda: stats.iqr(t, axis=1, interpolation="weibull"), True)

# ties, infinities, zeros, NaN
show("ties", lambda: np.quantile(np.floor(x), [0.3, 0.5, 0.875]), True)
show("infinities", lambda: np.quantile(np.where(x > 1, np.inf, np.where(x < -2, -np.inf, x)), [0.01, 0.5, 0.99], method="higher"), True)
show("zeros", lambda: np.median(np.maximum(x, 0)), True)
show("negative zeros", lambda: np.quantile(np.full(n, -0.0), 0.5, method="lower"), False)
bad = x.copy()
bad[777] = np.nan
show("NaN", lambda: np.quantile(bad, [0.1, 0.5]), False)
show("NaN in a row", lambda: np.median(bad[:20_000].reshape(10, 2000), axis=1), False)
show("NaN iqr", lambda: stats.iqr(bad))
show("NaN left out", lambda: stats.iqr(bad, nan_policy="omit"))
show("nanmedian", lambda: np.nanmedian(bad), True)

# wrong arguments
show("q too large", lambda: np.quantile(x, 1.5))
show("q NaN", lambda: np.quantile(x, [0.5, np.nan]))
show("percent", lambda: np.percentile(x, -1))
for m in ("inverted_cdf", "closest_observation"):
    # (n q - 1 in uint32 at q = 0)
    show("q uint32 " + m, lambda: np.quantile(x, np.array([0, 1], dtype=np.uint32), method=m))
    show("q uint32 1 " + m, lambda: np.quantile(x, np.array([1], dtype=np.uint32), method=m))
show("no q", lambda: np.quantile(x, []))
show("no axis", lambda: np.median(x, axis=3))

# a place that wasn't foreseen, also where only sorting settles it; many random rows against sorting
if sagebrush:
    s = rows(x, [5])
    assert s[..., 17] == np.sort(x)[17] and s[-1] == x.max() and s[np.array([5, 99])].tolist() == np.sort(x)[[5, 99]].tolist()
    z = np.where(np.arange(2000) % 2 == 0, -0.0, np.arange(2000.0) - 1000)
    z[1] = 0.0
    s = rows(z, [0])
    assert s is not None and np.signbit(s[..., 1000 - 499:1000 + 499]).tolist() == np.signbit(np.sort(z)[501:1499]).tolist()
    # so many places that sorting is sooner; and a place already known doesn't cost a walk over all the others
    big = r.normal(size=200_000)
    assert rows(big, range(1000)) is None and rows(big, range(400)) is not None
    s = rows(big, range(400))
    s._at = type("Counted", (dict,), {"__iter__": None, "keys": None})(s._at)
    assert s[..., 7] == np.sort(big)[7]
    for k in range(150):
        a = np.floor(r.normal(size=(r.randint(1, 5), r.randint(1, 400))) * 10 ** r.randint(0, 4)) + 0.5
        a = a.astype(np.float32) if k % 2 else a
        p = r.randint(0, a.shape[1], r.randint(1, 9))
        got = rows(a, p.tolist())[..., p]
        assert got.dtype == a.dtype and (got == np.sort(a, axis=-1)[..., p]).all(), k
# without the kernel, as in a page without a connection: sorted
sys.modules["_packs"] = sys.modules["_algos"] = None
show("no kernel", lambda: [np.median(x), np.quantile(x, 0.3), stats.iqr(x)], Ellipsis)
print("done")
