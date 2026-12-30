# Mini-batch and bisecting k-means (engine/algo-partition-kmeans-variants) against scikit-learn 1.9.1, which gets the same
# batches, replacements and start points.  Where there is no Sagebrush, this file runs it: its output
# under CPython 3.14 with NumPy 2.5.1 is partition_kmeans_variants.expected.
import numpy as np

try:
    from _packs import partition_kmeans_variants as kv
except ImportError:
    kv = None

z = 1
def unit(*shape):
    """numbers in [0, 1), the same everywhere"""
    global z
    out = np.empty(int(np.prod(shape)))
    for i in range(out.size):
        z = (z * 6364136223846793005 + 1442695040888963407) % 2**64
        out[i] = (z >> 33) / 2**31
    return out.reshape(shape)

def whole(m, *shape):
    return (unit(*shape) * m).astype(np.int64)

def text(*parts):
    return " ".join(str(p) if isinstance(p, (str, int)) or p is None else " ".join("%.8g" % (v + 0.0) for v in np.ravel(p)) for p in parts)


# ---- the reference
def steps(X, C, batches, picks, w, tol, patience, ratio):
    """MiniBatchKMeans.fit, whose random choices are the given ones"""
    from sklearn.cluster import MiniBatchKMeans
    class Given(np.random.RandomState):
        t = -1
        def choice(self, a, size=None, replace=True, p=None):
            if p is not None:
                self.t += 1
                return np.array(batches[self.t])
            return np.array(picks[self.t][:size])
    b, n = len(batches[0]), len(X)
    m = MiniBatchKMeans(len(C), init=C, n_init=1, batch_size=b, max_iter=1, tol=tol, max_no_improvement=patience,
                        reassignment_ratio=ratio, random_state=Given(0))
    assert n // b == len(batches)
    m.fit(X, sample_weight=w)
    return m.labels_, m.inertia_, m.cluster_centers_, m._counts, m.n_steps_, m._ewa_inertia

def partial(X, C, batches, w):
    from sklearn.cluster import MiniBatchKMeans
    m = MiniBatchKMeans(len(C), init=C, n_init=1, reassignment_ratio=0)
    for b in batches:
        m.partial_fit(X[b], sample_weight=w[b])
    return m.predict(X), m.cluster_centers_, m._counts

def splits(X, k, draws, w, strategy, trials, most, tol, Y):
    """BisectingKMeans, whose starts are the rows that the draws mean"""
    from sklearn.cluster import BisectingKMeans
    moved, draws = X - X.mean(axis=0), list(draws)
    at = {row.tobytes(): i for i, row in enumerate(moved)}
    def first(rows, u):
        sums = np.cumsum(w[rows])
        return rows[np.flatnonzero(sums > u * sums[-1])[0]]
    def start(S, n_clusters, random_state):
        rows = np.array(sorted(at[r.tobytes()] for r in np.ascontiguousarray(S)))
        a = first(rows, draws.pop(0))
        return moved[[a, first(rows[rows != a], draws.pop(0))]]
    m = BisectingKMeans(k, init=start, n_init=trials, max_iter=most, tol=tol, bisecting_strategy=strategy).fit(X, sample_weight=w)
    near = np.argmin(((Y[:, None] - m.cluster_centers_) ** 2).sum(axis=2), axis=1)
    return m.labels_, m.inertia_, m.cluster_centers_, m.predict(Y), near


# ---- the same calls of both
# (no batch is so short that of equally light centres only some are replaced: which ones, scikit-learn leaves open)
print("mini-batch, as fit")
for d, k, b, ratio, tol, patience in [(1, 3, 8, 0.0, 0.0, None), (2, 4, 9, 0.01, 0.0, 10), (3, 6, 10, 0.5, 0.0, None), (9, 5, 10, 1.0, 0.0, 2),
                                      (66, 3, 12, 0.2, 0.05, None), (4, 2, 20, 0.0, 0.0, 1), (5, 8, 16, 1.0, 0.0, None)]:
    n = 60
    X, w = unit(n, d) + 2 * whole(3, n, 1), 0.5 + unit(n)
    B, P = whole(n, n // b, b), [np.argsort(unit(b))[:min(k, b // 2)] for _ in range(n // b)]
    C = X[:k] + (5 if ratio == 1 else 0)
    if kv:
        r = kv.mini_batch(X, C, B, picks=P, weights=w, tol=tol, max_no_improvement=patience, reassignment_ratio=ratio, weighted_steps=False)
        r = r.labels, r.inertia, r.centers, r.counts, r.steps, r.smoothed
    else:
        r = steps(X, C, B, P, w, tol, patience, ratio)
    print(d, k, text(*r))

print("mini-batch, as partial_fit: weights of the rows, and a run that is gone on with")
for d, k in [(2, 3), (12, 4)]:
    X, w = unit(60, d) + whole(2, 60, 1), 0.5 + unit(60)
    B = [whole(60, m) for m in (20, 5, 1, 9, 30)]
    if kv:
        a = kv.mini_batch(X, X[:k], B[:2], weights=w, reassignment_ratio=0, max_no_improvement=None)
        r = kv.mini_batch(X, a.centers, B[2:], counts=a.counts, weights=w, reassignment_ratio=0, max_no_improvement=None)
        r = r.labels, r.centers, r.counts
    else:
        r = partial(X, X[:k], B, w)
    print(d, k, text(*r))

print("bisecting")
for d, k, strategy, trials, most, tol in [(1, 5, "biggest_inertia", 1, 300, 0.0), (3, 7, "largest_cluster", 1, 300, 0.0),
                                          (2, 6, "biggest_inertia", 3, 2, 0.0), (66, 4, "biggest_inertia", 2, 300, 0.01)]:
    X, w, Y = unit(50, d) + 2 * whole(3, 50, 1), 0.5 + unit(50), 8 * unit(12, d) - 1
    u = unit(2 * trials * (k - 1))
    if kv:
        r = kv.bisecting(X, k, u, weights=w, strategy=strategy, trials=trials, max_iter=most, tol=tol, absolute_tol=True)
        assert r.inertia == r.inertias.sum() or abs(r.inertia - r.inertias.sum()) < 1e-12 * r.inertia
        assert np.bincount(r.labels).tolist() == r.sizes.tolist() and r.predict(X)[0].tolist() == r.labels.tolist()
        r = r.labels, r.inertia, r.centers, *r.predict(Y)
    else:
        r = splits(X, k, u, w, strategy, trials, most, tol, Y)
    print(d, k, text(*r))

# (a row of more columns than the kernels once took)
n = 2**20 + 3
X = np.zeros((4, n))
X[[0, 1, 2, 3], [0, 0, n - 1, n - 1]] = 1, 3, 1, 5
X[:, 7] = 1
if kv:
    b = kv.bisecting(X, 2, [0.1, 0.9])
    r = b.labels, b.inertia, b.centers[:, [0, 7, n - 1]]
else:
    b = splits(X, 2, [0.1, 0.9], np.ones(4), "biggest_inertia", 1, 300, 0.0, X)
    r = b[0], b[1], b[2][:, [0, 7, n - 1]]
print("long rows", text(*r))

print("mini-batch, as partial_fit with replacements, one run and the same in parts")
def parts(X, C, B, P, w, ratio, cuts):
    """the run over the batches up to each of the cuts, and on from there"""
    if kv:
        more = {}
        for a, b in zip([0, *cuts], [*cuts, len(B)]):
            r = kv.mini_batch(X, C, B[a:b], picks=P[a:b], weights=w, reassignment_ratio=ratio, max_no_improvement=None, **more)
            C, more = r.centers, dict(counts=r.counts, since=r.since)
        return r.labels, r.centers, r.counts
    from sklearn.cluster import MiniBatchKMeans
    class Given(np.random.RandomState):
        def choice(self, a, size=None, replace=True, p=None):
            return np.array(P[self.t][:size])
    m = MiniBatchKMeans(len(C), init=C, n_init=1, reassignment_ratio=ratio, random_state=Given(0))
    for t, b in enumerate(B):
        Given.t = t
        m.partial_fit(X[b], sample_weight=w[b])
    return m.predict(X), m.cluster_centers_, m._counts
X = np.array([[0.0], [10], [2]])
for cuts in ([], [6], [1], [3, 7, 10]):
    print(cuts, text(*parts(X, X[:2], [[0, 1]] + [[2, 2]] * 10, [[0]] * 11, np.ones(3), .1, cuts)))
for d, k, b, ratio in [(1, 3, 8, .5), (2, 4, 9, .3), (5, 2, 6, .9)]:
    X, w = unit(40, d) + 2 * whole(3, 40, 1), 0.5 + unit(40)
    B, P = whole(40, 13, b), [np.argsort(unit(b))[:min(k, b // 2)] for _ in range(13)]
    for cuts in ([], [5], [2, 3, 9]):
        print(d, k, cuts, text(*parts(X, X[:k] + 5, B, P, w, ratio, cuts)))

# ---- our own rules: the text beside each is what must come (checked by hand)
print("rules")
def said(f):
    try:
        f()
    except (TypeError, ValueError) as e:
        return f"{type(e).__name__}: {e}"

X = np.arange(12.0).reshape(6, 2) ** 2
B, P, U = [[0, 1, 2, 3], [4, 5]], [[0, 1], [1]], [0.1, 0.9, 0.5, 0.5]
bad, X2 = X.copy(), np.zeros((12, 4))
bad[2, 1], X2[::2, ::2] = np.nan, X
held = X.copy()
held.flags.writeable = False
flat = lambda r: [np.asarray(v).tolist() for v in r if not isinstance(v, tuple)]
three = lambda X: flat(kv.mini_batch(X, X[:2], B, picks=P)) + flat(kv.bisecting(X, 3, U))
one = np.array([[3.0, 4.0]])
for want, f in [
    ("[True, True, True, True, True, True]", lambda: str([three(np.array(Y) if isinstance(Y, list) else Y) == three(X)
                                                          for Y in (X.tolist(), held, X2[::2, ::2], np.asfortranarray(X), X.astype(np.float32), X.astype(np.int64))])),
    ("[[0], 0.0, [[3.0, 4.0]], [0.0], [1], []]", lambda: str(flat(kv.bisecting(one, 1, [])))),
    ("('int32', <class 'float'>, <class 'int'>, None)", lambda: str((lambda r: (r.labels.dtype.name, type(r.inertia), type(r.steps), r.smoothed))(kv.mini_batch(X, X[:2], B[:1], picks=P[:1])))),
    ("[2, 2]", lambda: str(kv.bisecting([[0], [0], [1], [1]], 3, U).sizes.tolist())),
    ("[True, True, True]", lambda: str([kv.bisecting(X * t, 3, U).predict((X + 0.5) * t)[0].tolist() == kv.bisecting(X, 3, U).predict(X + 0.5)[0].tolist()
                                        for t in (1.0, 2.0**-400, 2.0**900)])),
    # (scikit-learn has the first with tol=1.6, a squared length)
    ("[[[0.5], [11.0]], [[0.0], [7.667]]]", lambda: str([kv.bisecting([[0], [1], [10], [12]], 2, [0.1, 0.1], tol=1.6, absolute_tol=a).centers.round(3).tolist()
                                                        for a in (True, False)])),
    ("[[3.0]]", lambda: str(kv.bisecting([[0], [4]], 1, [], weights=[1, 3]).centers.tolist())),
    ("[0, 1, 0, 1]", lambda: str(kv.mini_batch(1e8 + np.array([[0], [3], [1], [4]]) / 100, 1e8 + np.array([[0], [3]]) / 100, [range(4)], reassignment_ratio=0).labels.tolist())),
    ("ValueError: the points and the centres must be finite", lambda: kv.bisecting(bad, 2, U[:2])),
    ("ValueError: X must be real numbers, not complex128", lambda: kv.bisecting(X + 1j, 2, U[:2])),
    ("ValueError: X must be a 2-D array, one point a row", lambda: kv.bisecting(X[0], 1, [])),
    ("ValueError: there are fewer points than clusters", lambda: kv.bisecting(X[:0], 1, [])),
    ("ValueError: there are fewer points than clusters", lambda: kv.mini_batch(X[:1], X[:2], B, picks=P)),
    ("ValueError: a batch has a row that doesn't exist", lambda: kv.mini_batch(X, X[:2], [[0, -1]], picks=[[0]])),
    ("ValueError: a batch has a row that doesn't exist", lambda: kv.mini_batch(X, X[:2], [[0, 6]], picks=[[0]])),
    ("ValueError: a batch has a row that doesn't exist", lambda: kv.mini_batch(X, X[:2], [[0, 1 - 2**32]], picks=[[0]])),
    ("ValueError: a batch has no rows", lambda: kv.mini_batch(X, X[:2], [[]], picks=[[]])),
    ("ValueError: batches must be lists of whole numbers, one for each batch", lambda: kv.mini_batch(X, X[:2], [[0.5, 1]], picks=[[0]])),
    ("ValueError: picks must have min(k, half the batch's length) different positions for each batch", lambda: kv.mini_batch(X, X[:2], B, picks=[[0, 0], [1]])),
    ("ValueError: picks must be given unless reassignment_ratio is 0", lambda: kv.mini_batch(X, X[:2], B)),
    ("ValueError: counts need since, of the same earlier result, unless reassignment_ratio is 0", lambda: kv.mini_batch(X, X[:2], B, picks=P, counts=[1, 1])),
    ("ValueError: since goes with counts, those of the same earlier result", lambda: kv.mini_batch(X, X[:2], B, picks=P, since=6)),
    ("[6, 12, 0]", lambda: str([kv.mini_batch(X, X[:2], B[:t] * 3, picks=P[:t] * 3, counts=[1, 1], since=s).since for t, s in ((2, 8), (1, 0), (1, 8))])),
    ("ValueError: weights must have shape (6,), not (6, 1)", lambda: kv.bisecting(X, 1, [], weights=np.ones((6, 1)))),
    ("ValueError: a weight is negative or not finite", lambda: kv.bisecting(X, 2, U[:2], weights=[1, 1, 1, 1, 1, -1])),
    ("ValueError: all weights are zero", lambda: kv.bisecting(X, 2, U[:2], weights=np.zeros(6))),
    ("ValueError: there must be two draws in [0, 1) for each trial of each split", lambda: kv.bisecting(X, 2, [0.5, 1.0])),
    ("ValueError: there must be two draws in [0, 1) for each trial of each split", lambda: kv.bisecting(X, 2, [0.5])),
    ("TypeError: 'float' object cannot be interpreted as an integer", lambda: kv.bisecting(X, 2.0, U[:2])),
    ("ValueError: tol must be nonnegative and finite", lambda: kv.bisecting(X, 2, U[:2], tol=np.nan)),
    ("ValueError: X has 1 columns, but the points of the fit had 2", lambda: kv.bisecting(X, 2, U[:2]).predict(X[:, :1])),
]:
    if kv is None:
        print(want)
    elif want.partition(" ")[0] in ("ValueError:", "TypeError:"):
        print(said(f))
    else:
        print(f())
