# The gap statistic and consensus clustering (engine/algo-choosek-choose-k).  No library has these, so under CPython this
# program is its own reference, from the papers' definitions with NumPy, SciPy and exact fractions: `python3
# choosek_choose_k.py` wrote choosek_choose_k.expected.
import math, warnings
from fractions import Fraction as F
import numpy as np
from scipy.cluster.hierarchy import linkage, fcluster

try:
    from _packs import choosek_choose_k as pack
except ImportError:
    pack = None


def show(tag, *values):
    text = lambda x: format(float(x) + 0.0, ".9g")
    print(tag, *(" ".join(map(text, v)) if np.ndim(v) else v if isinstance(v, str) else text(v) for v in values), sep=" | ")


# --- the gap statistic, from its definition
def dispersion(X, labels):
    return sum(((X[labels == l] - X[labels == l].mean(0)) ** 2).sum() for l in np.unique(labels))


def ward(X, k):
    return fcluster(linkage(np.array(X), "ward"), k, "maxclust")


def kmeans(X, k, n_init, rng):
    best = None
    for _ in range(n_init):
        row = list(range(len(X)))
        for t, u in enumerate(rng.random(k)):
            j = t + int(u * (len(X) - t))
            row[t], row[j] = row[j], row[t]
        C, old, labels = X[row[:k]], None, ()
        while old is None or (old != labels).any():
            old, labels = labels if len(labels) else None, ((X[:, None] - C) ** 2).sum(2).argmin(1)
            C = np.array([X[labels == c].mean(0) for c in range(k)])
        w = dispersion(X, labels)
        if best is None or w < best[0] * (1 - 1e-12):
            best = w, labels
    return best[1]


def gap(X, K, B, box="pca", cluster=None, n_init=10, rng=0):
    if pack:
        g = pack.gap(X, K, B, box=box, cluster=cluster, n_init=n_init, rng=rng)
        assert g.stop is None and g.gap.dtype == np.float64 and g.clusters_used.dtype == np.int64
        assert g.clusters_used.tolist() == list(range(1, K + 1)) and g.short_refs.tolist() == [0] * K
        return g.w, g.ln_w_ref.ravel(), g.gap, g.sd, g.s, g.mean_ref
    X, rng = np.asarray(X, float), np.random.default_rng(rng)
    labels = lambda Z, k: np.zeros(len(Z)) if k == 1 else cluster(Z, k) if cluster else kmeans(Z, k, n_init, rng)
    curve = lambda Z: np.array([dispersion(Z, labels(Z, k)) for k in range(1, K + 1)])
    w, L, mean, V = curve(X), [], X.mean(0), np.eye(X.shape[1])
    if box == "pca":
        V = np.linalg.svd(X - mean, full_matrices=False)[2]
        T = (X - mean) @ V.T
        V = V * np.sign(T[abs(T).argmax(0), range(len(V))])[:, None]
    T = (X - mean) @ V.T
    for _ in range(B):
        L.append(np.log(curve(mean + (T.min(0) + rng.random(X.shape)[:, :len(V)] * np.ptp(T, 0)) @ V)))
    L = np.array(L)
    return w, L.ravel(), L.mean(0) - np.log(w), L.std(0), L.std(0) * math.sqrt(1 + 1 / B), L.mean(0)


r = np.random.default_rng(1)
blobs = np.concatenate([r.normal(size=(15, 2)) + m for m in ([0, 0], [7, 0], [0, 7])])
frozen = blobs.copy()
frozen.flags.writeable = False
for tag, X in dict(array=blobs, frozen=frozen, list=blobs.tolist(), float32=blobs.astype(np.float32), whole=np.rint(blobs * 50).astype(int),
                   fortran=np.asfortranarray(blobs), backwards=blobs[::-1, ::-1], wide=r.normal(size=(9, 14)), offset=blobs + 1e6).items():
    for box in "uniform", "pca":
        for name, v in zip("w ln_w_ref gap sd s mean_ref".split(), gap(X, 4, 3, box, ward)):
            show(f"{tag} {box} {name}", v)
show("k-means", *gap(blobs, 5, 3, n_init=3, rng=5))
show("k-means, uniform", *gap(blobs, 3, 4, "uniform", n_init=1, rng=6))


# --- the rules
def choose(gap, s, rule):
    if pack:
        return pack.choose(gap, s, rule)
    K = len(gap)
    if rule == "tibshirani":
        return next(((k + 1, "ok") for k in range(K - 1) if gap[k] >= gap[k + 1] - s[k + 1]), (K, "none qualified"))
    top = gap.index(max(gap)) if rule.startswith("global") else next((k for k in range(K - 1) if gap[k] >= gap[k + 1]), K - 1)
    k = next(k for k in range(K) if gap[k] >= gap[top] - s[top]) if rule.endswith("se") else top
    return k + 1, "maximum at the end" if top == K - 1 else "ok"


for g, s in [([1, 3, 2, 5, 4], [0, 1, 1, 2, 1]), ([1, 2, 3], [0, 0, 0]), ([1, 2, 3], [0, 0, 2.5]), ([2, 2], [0, 0]), ([1], [0]), ([3, 1, 4, 4], [1, 1, 1, 1])]:
    show(f"{g} {s}", *(x for rule in ("tibshirani", "globalmax", "firstmax", "globalse", "firstse") for x in choose(g, s, rule)))


# --- the consensus matrix, from its definition, in fractions
def consensus(k, runs, labels, n):
    if pack:
        q = pack.consensus(k, runs, labels=labels, n=n)
        assert np.array_equal(q.matrix, q.matrix.T, equal_nan=True) and q.exact and q.labels.dtype == np.int64
        upper = q.matrix[np.triu_indices(n, 1)]
        return (q.pac, q.defined, q.undefined, q.area, q.area_printed, q.values, q.counts, upper, q.labels, q.merges.ravel(), q.heights,
                q.undefined_merges, q.cluster_consensus, q.item_consensus.ravel())
    M = {}
    for i in range(n):
        for j in range(i + 1, n):
            both = [a == b for a, b in ((run[i], run[j]) for run in (dict(zip(x, l)) for x, l in zip(runs, labels)) if i in run and j in run)]
            if both:
                M[i, j] = M[j, i] = F(sum(both), len(both))
    v = sorted(M[p] for p in M if p[0] < p[1])
    values, N = sorted(set(v)), len(v)
    cdf = lambda c: F(sum(x <= c for x in v), N)
    held, merges, heights = {i: [i] for i in range(n)}, [], []
    while len(held) > k:
        def far(i, j):
            d = [1 - M[a, b] for a in held[i] for b in held[j] if (a, b) in M]
            return (0, sum(d) / len(d)) if d else (1, math.nan)
        i, j = min(((i, j) for i in held for j in held if i < j), key=lambda p: (far(*p)[0], far(*p)[1] if far(*p)[0] == 0 else 0, p))
        heights.append(far(i, j)[1])
        merges += [i, j]
        held[i] += held.pop(j)
    groups, mean = [held[i] for i in sorted(held)], lambda x: sum(x) / len(x) if x else math.nan
    return (cdf(F(9, 10)) - cdf(F(1, 10)), N, n * (n - 1) // 2 - N, 1 - sum(v) / N, sum((b - a) * cdf(b) for a, b in zip(values, values[1:])), values,
            [v.count(x) for x in values], [M.get((i, j), math.nan) for i in range(n) for j in range(i + 1, n)],
            [c for i in range(n) for c, g in enumerate(groups) if i in g], merges, heights, sum(math.isnan(h) for h in heights),
            [mean([M[a, b] for a in g for b in g if (a, b) in M]) for g in groups], [mean([M[i, b] for b in g if (i, b) in M]) for i in range(n) for g in groups])


NAMES = "pac defined undefined area area_printed values counts matrix labels merges heights undefined_merges cluster item".split()
for t in range(12):
    n, H, k = int(r.integers(4, 11)), int(r.integers(1, 25)), int(r.integers(1, 4))
    m = int(r.integers(max(k, 2), n + 1))
    runs = [r.permutation(n)[:m].tolist() for _ in range(H)]
    labels = [r.integers(0, k, m).tolist() for _ in range(H)]
    for name, v in zip(NAMES, consensus(k, runs, labels, n)):
        show(f"consensus {t} {name}", v)


# --- what the program can only say of the pack
def said(tag, f, error=None, words=""):
    if pack:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            try:
                got = f()
            except Exception as e:
                got = error is not None and isinstance(e, error) and words in str(e) or f"{type(e).__name__}: {e}"
            else:
                if error is not None:
                    got = any(c.category is error and words in str(c.message) for c in caught) or "nothing said"
        print(tag, "ok" if got is True or isinstance(got, np.bool_) and got else got)
    else:
        print(tag, "ok")


run = [[0, 1, 2, 3], [2, 3, 4, 5]]
heaps = np.repeat([[0.0, 0], [5, 1], [9, 9]], 4, 0)
said("curve stops at 3 heaps", lambda: (lambda g: g.stop == (3, None) and len(g.gap) == 2 and g.w[2] == 0)(pack.gap(heaps, 5, 3, rng=0)))
said("equal rows: no curve", lambda: (lambda g: g.stop == (1, None) and len(g.gap) == 0 and g.ln_w_ref.shape == (2, 0))(pack.gap(np.ones((4, 2)), 2, 2)))
said("one row", lambda: pack.gap([[1, 2]], 1, 2).stop == (1, None))
half = lambda X, k: np.arange(len(X)) % k
said("scaling by a power of two changes no bit, W beyond a double", lambda: (lambda a, b: a.w[0] == math.inf and (a.gap == b.gap).all() and (a.s == b.s).all())(
    pack.gap(blobs * 2.0**700, 3, 4, cluster=half, rng=1), pack.gap(blobs, 3, 4, cluster=half, rng=1)))
said("k-means that ends early", lambda: pack.gap(blobs, 5, 3, n_init=1, max_iter=1, rng=0), RuntimeWarning, "did not converge in 1 iterations")
said("bootstrap", lambda: pack.consensus(2, [[0, 0, 1, 20, 20], [1, 1, 20, 21]], X=blobs, rng=0).pac == 0)
said("more than 65535 runs", lambda: (lambda q: q.exact and q.heights[0] == 1 / 65538 and q.values.tolist() == [0, 1 / 65538, 65537 / 65538])(
    pack.consensus(2, np.tile([0, 1, 2], (65538, 1)), labels=np.array([[0, 0, 1]] * 65537 + [[0, 1, 1]]), n=3)))
said("more than 5000 rows", lambda: (lambda q: q.defined == 5100 * 5099 // 2 and q.counts.tolist() == [2550**2, 2550 * 2549])(
    pack.consensus(2, [np.arange(5100)], labels=[np.arange(5100) % 2], n=5100, clusters=False)))
said("calibrate", lambda: (lambda c: c.suggested == 3 and c.pac[1] == 0 and c.null_pac.shape == (3, 3)
     and c.at_most_observed.tolist() == [int((a <= b).sum()) for a, b in zip(c.null_pac, c.pac)])(pack.calibrate(blobs, [2, 3, 4], [r.permutation(45)[:36] for _ in range(20)], 3, rng=0)))
said("delta", lambda: np.array_equal(pack.delta([0.5, 0.75, 0.6]), [0.5, 0.5, (0.6 - 0.75) / 0.75])
     and np.array_equal(pack.delta([0.5, 0.75, 0.6], printed=True), [0.5, (0.6 - 0.75) / 0.75, math.nan], equal_nan=True))
for tag, f, error, words in [
        ("no rows", lambda: pack.gap(np.zeros((0, 2)), 1, 1), ValueError, "no rows"),
        ("NaN", lambda: pack.gap([[1, math.nan]], 1, 1), ValueError, "finite"),
        ("complex", lambda: pack.gap(blobs * 1j, 1, 1), TypeError, "real"),
        ("a row", lambda: pack.gap([1, 2], 1, 1), ValueError, "2-D"),
        ("too large a number", lambda: pack.gap([[1e300], [0]], 1, 1), ValueError, "2**900"),
        ("k_max", lambda: pack.gap(blobs, 46, 1), ValueError, "at most 45"),
        ("k_max 2.0", lambda: pack.gap(blobs, 2.0, 1), TypeError, "integer"),
        ("n_refs", lambda: pack.gap(blobs, 2, 0), ValueError, "n_refs"),
        ("too many labels", lambda: pack.gap(blobs, 2, 1, cluster=lambda X, k: range(len(X))), ValueError, "45 different labels for k = 2"),
        ("too few labels", lambda: pack.gap(blobs, 2, 1, cluster=lambda X, k: [0]), ValueError, "a label for each"),
        ("the clusterer's own error", lambda: pack.gap(blobs, 2, 1, cluster=lambda X, k: 1 / 0), ZeroDivisionError, ""),
        ("a row number", lambda: pack.consensus(1, [[0, 6]], labels=[[0, 0]], n=6), IndexError, "0 to 5"),
        ("a small resample", lambda: pack.consensus(5, run, X=blobs), ValueError, "fewer than k = 5"),
        ("two labels for a row", lambda: pack.consensus(2, [[0, 0, 1]], labels=[[0, 1, 1]], n=3), ValueError, "two labels"),
        ("no pair", lambda: pack.consensus(1, [[0], [1]], labels=[[0], [0]], n=2), ValueError, "ever in the same"),
        ("thresholds", lambda: pack.consensus(2, run, X=blobs, ambiguous=(0.9, 0.1)), ValueError, "low < high"),
        ("a rule", lambda: pack.choose([1], [0], "best"), ValueError, "one of")]:
    said(tag, f, error, words)


def small(bound):
    import _skltree
    _skltree._test_bound(bound)
    try:
        pack.gap(np.zeros((40000, 5)), 2, 1, cluster=never)
    finally:
        _skltree._test_bound(None)


def never(X, k):
    raise AssertionError("called")


said("refused before the clusterer is called", lambda: small(6 * 2**20), MemoryError, "The gap statistic needs")


def tight():
    """A call under the least bound that admits it: it runs to its end."""
    import _algos, _skltree
    X, low, high = np.random.default_rng(0).normal(size=(40000, 5)), 1, 2**28
    numbers = (*X.shape, 2, 1, 1, 1, 300, True)
    try:
        while high - low > 2**15:
            _skltree._test_bound((low + high) // 2)
            try:
                _algos.room("choosek", "choose-k-gap", (X.size,), numbers)
                high = (low + high) // 2
            except MemoryError:
                low = (low + high) // 2
        _skltree._test_bound(high)
        return len(pack.gap(X, 2, 1, cluster=half).gap) == 2
    finally:
        _skltree._test_bound(None)


said("what a call was admitted for is enough", tight)
