# k-medoids (lib/_packs/medoids_kmedoids.py over engine/algo-medoids-kmedoids).  medoids_kmedoids.expected is from a program
# of its own under CPython: the methods from their definitions with exact fractions, and the optimum by enumeration.  The
# rows from "refused" on are what is promised in words.
import random
import numpy as np
from _packs import medoids_kmedoids as K


def show(tag, c):
    # (n_iter where it counts rounds: "exact" counts nodes and "fasterpam" passes, which are measures of work)
    it = "-" if c.status == "optimal" or " fasterpam" in tag else c.n_iter
    print(tag, c.medoids.tolist(), "".join(map(str, c.labels[:40].tolist())), repr(c.cost), c.status, c.n_swaps, it, c.sample, c.medoids.dtype, c.labels.dtype)


r = random.Random(5)
# first, in a new module: sums of 4352 bits, which the memory asked for must allow for
x = [r.random() for _ in range(769)]
x[0], x[-1] = 1e300, 1e-300
show("wide line", K.line(np.array(x), 1))

METHODS = ("fasterpam", "fastpam1", "alternate", "exact")
for case in range(24):
    n, k = r.randrange(6, 12), r.randrange(1, 4)
    metric = ("euclidean", "sqeuclidean", "cityblock", "chebyshev", "precomputed", "integers")[case % 6]
    if metric == "integers":  # not symmetric, with many ties
        X, metric = np.array([[0 if i == j else r.randrange(1, 6) for j in range(n)] for i in range(n)]), "precomputed"
        w = [None, np.array([r.randrange(4) for _ in range(n)])][case // 6 % 2]
    elif metric == "precomputed":
        X, w = np.array([[0 if i == j else r.random() for j in range(n)] for i in range(n)]), None
    else:
        X, w = np.array([[round(r.uniform(-9, 9), 1) for _ in range(3)] for _ in range(n)]), [None, [r.random() for _ in range(n)]][case // 6 % 2]
    given = r.sample(range(n), k)
    for method in METHODS:
        show(f"{case} {method}", K.fit(X, k, metric=metric, method=method, weights=w))
        if method != "exact":
            show(f"{case} {method} from {given}", K.fit(X, metric=metric, method=method, weights=w, init=given))
            show(f"{case} {method} from {given} once", K.fit(X, metric=metric, method=method, weights=w, init=given, max_iter=1))
    show(f"{case} evaluate", K.fit(X, metric=metric, method="evaluate", weights=w, init=given))
    show(f"{case} clara", K.fit(X, k, metric=metric, method="clara", weights=w, samples=[r.sample(range(n), r.randrange(k, n)) for _ in range(4)]))
    gaps, mean = K.gap(X, given, metric=metric, weights=w)
    print(f"{case} gap", [f"{g:.12f}" for g in gaps], f"{mean:.12f}", type(mean).__name__)
    if metric != "precomputed":
        c = K.line(X[:, 0] + X[:, 1] / 1024, k, weights=w)  # (of several optima any one)
        print(f"{case} line", len(set(c.medoids.tolist())), repr(c.cost), c.status)

# the input in other forms
X = np.array([[r.randrange(50) / 4 for _ in range(4)] for _ in range(10)])
fixed = X.copy()
fixed.flags.writeable = False
for tag, form in (("list", X.tolist()), ("float32", X.astype(np.float32)), ("Fortran", np.asfortranarray(X)), ("strided", np.repeat(X, 2, axis=1)[:, ::2]), ("read-only", fixed)):
    show(tag + " fasterpam", K.fit(form, 3))
# a cost of whole numbers is one, however large
show("large fasterpam", K.fit(np.array([[0, 2**53 - 1, 7], [2**53 - 1, 0, 2**53 - 3], [2**52, 2**53 - 5, 0]]), 1, metric="precomputed", weights=[3, 5, 2**40 + 1]))
show("large line", K.line(np.array([-2**53 + 1, 5, 2**53 - 1, 2**53 - 3]), 1, weights=np.array([2**50 + 1, 1, 3, 2**51])))
# sizes that were refused once: exact above 1000 points, a line above a million
show("exact 1001", K.fit(np.zeros((1001, 1001), int), 1, metric="precomputed", method="exact"))
show("line 1000001", K.line(np.arange(1000001), 1))


def refused(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(tag, "refused:", type(e).__name__, str(e)[:110])


X, D = np.arange(12.0).reshape(6, 2), np.ones((3, 3)) - np.eye(3)
refused("no points", lambda: K.fit(np.zeros((0, 2)), 1))
refused("k = 0", lambda: K.fit(X, 0))
refused("k > n", lambda: K.fit(X, 7))
refused("k = 2.0", lambda: K.fit(X, 2.0))
refused("NaN", lambda: K.fit([[1.0], [np.nan]], 1))
refused("complex", lambda: K.fit(X * 1j, 1))
refused("metric", lambda: K.fit(X, 2, metric="cosine"))
refused("diagonal", lambda: K.fit(D + 1, 1, metric="precomputed"))
refused("negative", lambda: K.fit(-D, 1, metric="precomputed"))
refused("index -1", lambda: K.fit(X, init=[-1, 2]))
refused("index 6", lambda: K.gap(X, [6]))
refused("index 2**32 + 1", lambda: K.fit(X, init=[2**32 + 1]))
refused("twice", lambda: K.fit(X, init=[1, 1]))
refused("weights", lambda: K.fit(X, 1, weights=[1, 2]))
refused("samples", lambda: K.fit(X, 2, method="clara", samples=[[1]]))
refused("nodes", lambda: K.fit(X, 2, method="exact", max_iter=1))
refused("overflow", lambda: K.fit([[1e308], [-1e308]], 1))
refused("2**53 + 1", lambda: K.line([2**53 + 1, 0], 1))

# a whole number that is no double isn't rounded: two points would be one
refused("2**63 + 1", lambda: K.line([0, 2**63 + 1, 2**63 + 2], 2))
refused("2**53 + 1 and 0.5", lambda: K.fit([[0.5], [2**53 + 1]], 1))
refused("weight 2**53 + 1", lambda: K.line([0, 1], 1, weights=[0.5, 2**53 + 1]))
print("types", K.line([0, np.uint64(5), 7], 1).cost, K.line([0, 5.0, 7], 1).cost)
