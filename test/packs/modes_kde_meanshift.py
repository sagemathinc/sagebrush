# Mean shift and kernel densities (engine/algo-modes-kde-meanshift) and scipy.stats.gaussian_kde, which uses their kernel.
# modes_kde_meanshift.expected is what python3 prints here with SciPy 1.18.1 and scikit-learn 1.9.1, except in the rows named
# "definition": there scikit-learn is wrong or can't, and the reference is the sum itself, in NumPy.
import math, sys, warnings
import numpy as np
from scipy.stats import gaussian_kde

warnings.simplefilter("ignore")
try:
    from _packs import modes_kde_meanshift as pack
except ImportError:
    pack = None
if pack:
    from _packs.modes_kde_meanshift import estimate_bandwidth, get_bin_seeds, mean_shift, fit_mean_shift as fit, sample
    score, direct = pack.score_samples, pack.score_samples
else:
    from sklearn.cluster import MeanShift, estimate_bandwidth, get_bin_seeds, mean_shift
    from sklearn.neighbors import KernelDensity

    def fit(X, **k):
        r = MeanShift(**k).fit(X)
        return r.cluster_centers_, r.labels_, r.n_iter_

    def score(X, Q, sample_weight=None, **k):
        return KernelDensity(**k).fit(X, sample_weight=sample_weight).score_samples(Q)

    def sample(X, n, seed, sample_weight=None, **k):
        return KernelDensity(**k).fit(X, sample_weight=sample_weight).sample(n, seed)

    def direct(X, Q, kernel, bandwidth):
        d = X.shape[1]
        t = np.array([[math.dist(x, q) / bandwidth for x in X] for q in Q])
        if kernel == "cosine":  # in the plane: 1 / (2 pi int r cos(pi r / 2) dr)
            assert d == 2
            log_c, e = -math.log(2 * math.pi * (2 / math.pi - 4 / math.pi**2)), np.log(np.where(t < 1, np.cos(np.pi * np.minimum(t, 1) / 2), 0))
        else:
            log_c, e = -d / 2 * math.log(2 * math.pi), -t * t / 2
        top = e.max(axis=1)
        return top + np.log(np.exp(e - top[:, None]).sum(axis=1)) + log_c - d * math.log(bandwidth) - math.log(len(X))


def show(tag, f):
    try:
        r = f()
    except Exception as e:
        # (the parameters' errors of scikit-learn are ValueErrors of a class of its own)
        print(tag, "ValueError" if isinstance(e, ValueError) else type(e).__name__, str(e).split("\n")[0] or "without a word")
        return
    for x in r if type(r) is tuple else (r,):
        a = np.asarray(x)
        v = a.ravel()
        print(tag, type(x).__name__, a.dtype, a.shape, *["%.9g" % (t + 0.0) for t in (v if len(v) < 13 else [*v[:6], v.sum()])])


r = np.random.RandomState(5)
blobs = r.normal(size=(300, 2)) + np.repeat([[0, 0], [7, 1], [3, 8]], [150, 100, 50], axis=0)
line = np.array([[1.0], [2], [4], [8], [9], [9.5], [30]])

# mean shift: from every point, from bins, from given seeds; points left out; rounds cut off; kinds of input
show("every point", lambda: fit(blobs, bandwidth=2.1))
show("bandwidth by itself", lambda: fit(blobs))
show("bins", lambda: fit(blobs, bandwidth=2.1, bin_seeding=True, min_bin_freq=3))
show("not all", lambda: fit(blobs, bandwidth=1.6, bin_seeding=True, min_bin_freq=9, cluster_all=False))
show("seeds", lambda: mean_shift(blobs, bandwidth=2.1, seeds=[[0, 0], [3, 7]]))
show("cut off", lambda: fit(line, bandwidth=2.2, max_iter=1))
show("list", lambda: mean_shift([[1, 1], [2, 1], [1, 0], [4, 7], [3, 5], [3, 6]], bandwidth=2))
show("float32", lambda: mean_shift(np.float32(line), bandwidth=1.7))
show("one point", lambda: fit([[3.5, 1]], bandwidth=1))
show("equal points", lambda: fit(np.ones((5, 2))))
show("784 columns", lambda: mean_shift(np.repeat([[0.0], [2], [5]], 5, axis=0) + np.zeros(784), bandwidth=9.0))
backwards = np.repeat(blobs, 2, axis=1)[::-1, ::2]
backwards.flags.writeable = False
show("strides", lambda: mean_shift(backwards, bandwidth=2.1))
show("estimate_bandwidth", lambda: (estimate_bandwidth(blobs), estimate_bandwidth(blobs, quantile=1), estimate_bandwidth(line, quantile=0.5),
                                    estimate_bandwidth(blobs, n_samples=40, random_state=3)))
show("get_bin_seeds", lambda: np.float64(get_bin_seeds(blobs, 2.0, 12)))
show("get_bin_seeds of few", lambda: get_bin_seeds(line, 0.5))

# densities: each kernel, weights, rules for the bandwidth, nothing within reach, more than 64 columns
Q = np.array([[0.2, 0.1], [6, 2], [3.5, 9], [40, 40]])
for kernel in ("gaussian", "tophat", "epanechnikov", "exponential", "linear"):
    show(kernel, lambda: score(blobs, Q, kernel=kernel, bandwidth=1.3))
    show(kernel + ", weights", lambda: score(blobs, Q, kernel=kernel, bandwidth="scott", sample_weight=1 + np.arange(300) % 4))
show("cosine", lambda: score(line, line + 0.3, kernel="cosine", bandwidth="silverman"))
show("cosine in the plane, definition", lambda: direct(blobs, Q[:3], kernel="cosine", bandwidth=1.3))
show("far out, definition", lambda: direct(blobs, 1e3 * Q, kernel="gaussian", bandwidth=0.3))
wide = np.cos(np.arange(6000.0)).reshape(20, 300)
show("300 columns, definition", lambda: direct(wide, wide[:3] + 0.25, kernel="gaussian", bandwidth=0.9))
for kernel in "gaussian", "tophat":
    show("sample " + kernel, lambda: sample(blobs, 4, 11, kernel=kernel, bandwidth=0.5, sample_weight=1 + np.arange(300) % 4))

# what is refused
for tag, f in {
    "empty": lambda: mean_shift(np.zeros((0, 2))), "1-D": lambda: mean_shift(np.arange(3.0)), "3-D": lambda: mean_shift(np.zeros((2, 2, 2))),
    "infinite": lambda: estimate_bandwidth([[np.inf]]), "NaN": lambda: estimate_bandwidth([[np.nan]]), "bandwidth 0": lambda: mean_shift(line, bandwidth=0),
    "far seeds": lambda: mean_shift(line, bandwidth=1.0, seeds=[[99.0]]), "max_iter": lambda: mean_shift(line, bandwidth=1.0, max_iter=2.5),
    "quantile": lambda: estimate_bandwidth(line, quantile=2), "columns": lambda: score(line, blobs), "weights": lambda: score(line, line, sample_weight=[1, 2]),
    "weight < 0": lambda: score(line, line, sample_weight=[-1, 1, 1, 1, 1, 1, 1]), "sample linear": lambda: sample(line, 2, 0, kernel="linear"),
}.items():
    show(tag, f)

# the bounds hold the sum, and leave-one-out finds the best bandwidth
if pack:
    ln_f, log_bounds, bounds, met = pack.density(blobs, Q, bandwidth=1.3, rtol=1e-3)
    loo = pack.leave_one_out(line, [0.5, 2, 5, 8, 20])
    inside = (bounds[:, 0] <= np.exp(ln_f)) & (np.exp(ln_f) <= bounds[:, 1]) & (log_bounds[:, 0] <= ln_f) & (ln_f <= log_bounds[:, 1])
    checks = inside.all(), met[:3].all(), loo[2], loo[3]
    modes, _, labels, _, cut = pack.gaussian_mean_shift(blobs, bandwidth=1.0)
    grown = len(modes), cut, np.bincount(labels).tolist()
    scores = loo[0]
else:
    scores = np.array([sum(direct(np.delete(line, i, 0), line[i:i + 1], "gaussian", h)[0] for i in range(7)) for h in (0.5, 2, 5, 8, 20)])
    checks, grown = (True, True, int(np.argmax(scores)), True), (3, 0, [150, 100, 50])
print("bounds", *checks)
print("a Gaussian window", *grown)
show("leave-one-out, definition", lambda: scores)

# scipy.stats.gaussian_kde: with the kernel, too small for it, and without it
asked = []
if pack:
    whitened = pack.whitened
    pack.whitened = lambda *a: asked.append(whitened(*a)) or asked[-1]
for tag, n, m in ("large", 2000, 40), ("small", 12, 5):
    for d in 1, 3:
        X = r.normal(size=(d, n)) * 3 + 1
        q = r.normal(size=(d, m)) * 5
        for w in None, r.randint(1, 9, size=n):
            k = gaussian_kde(X, weights=w)
            show(f"gaussian_kde {tag} {d}", lambda: (k(q), k.logpdf(q)))
            if tag == "large":
                kept = {name: sys.modules.get(name) for name in ("_packs", "_packs.modes_kde_meanshift")}
                with_kernel = k(q), k.logpdf(q)
                sys.modules.update(dict.fromkeys(kept))
                alone = k(q), k.logpdf(q)
                for name, module in kept.items():
                    if module is None:
                        del sys.modules[name]
                    else:
                        sys.modules[name] = module
                print("without the kernel", all(np.allclose(a, b, rtol=1e-11, atol=0) for a, b in zip(with_kernel, alone)))
# (SciPy's logpdf is NaN where the first weight is 0)
first = gaussian_kde(r.normal(size=2000), weights=np.arange(2000))
show("gaussian_kde, first weight 0", lambda: (first([0.5] * 3), first.logpdf([0.5] * 3)))
print("asked the kernel", (len(asked), all(a is not None for a in asked)) if pack else (18, False))
# (columns of 1e100 and 1e-100: their product is 1, but not on the way there)
for d in 1, 3:
    size = np.repeat([1e100, 1e-100], d)
    signs = np.array([(np.arange(2048) // 2**i % 2 * 2.0 - 1) * s for i, s in enumerate(size)])
    for columns in slice(None), slice(None, None, -1):
        k = gaussian_kde(signs[columns], bw_method=1.0)
        q = np.stack([size * 0.5, np.where(np.arange(2 * d) == 0, 13 * size, 0)], 1)[columns]
        show(f"gaussian_kde {2 * d}, 1e100 and 1e-100", lambda: (k(q), k.logpdf(q)))
show("gaussian_kde far", lambda: gaussian_kde(blobs.T).logpdf([[900.0], [-70]]))
