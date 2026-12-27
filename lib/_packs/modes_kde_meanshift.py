"""Mean shift clustering and kernel density estimates, over the kernels of engine/algo-modes-kde-meanshift.

What scikit-learn 1.9.1's sklearn.cluster (mean_shift, estimate_bandwidth, get_bin_seeds, the fit of MeanShift) and
sklearn.neighbors.KernelDensity compute, for a front end to call: `mean_shift`, `estimate_bandwidth` and `get_bin_seeds` have
scikit-learn's arguments, defaults and results; `fit_mean_shift`, `score_samples` and `sample` are what the two estimators
do with their parameters.  `whitened` is the sum of scipy.stats.gaussian_kde.  `density`, `leave_one_out` and `gaussian_mean_shift` have no counterpart there.

Where the results differ from scikit-learn's on purpose (engine/algo-modes-kde-meanshift/SPEC.md, section 5):
- the cosine kernel integrates to 1 in an even number of dimensions too;
- a density is -inf where no point is within reach, and right far out in a Gaussian's tail;
- the seeds of get_bin_seeds are doubles, not rounded to single precision;
- whether a point is within the bandwidth is decided exactly, and means are rounded once, also for float32 data;
- when paths from different windows end in the same place, the largest window counts.
"""

import math
import warnings
from numbers import Integral, Real
from operator import index

import numpy as np
import _algos

KERNELS = ("gaussian", "tophat", "epanechnikov", "exponential", "linear", "cosine")
_AREA = "modes"
# what a bandwidth of 0 stands for: windows that hold equal points only
_LEAST = 2.0**-990
_WEIGHT = ("the weights must be finite and nonnegative, and the positive ones within a factor of 2**899 of each other")
_ERRORS = {-10: "there are no points",
           -11: "the shapes of the arrays don't fit together",
           -12: "the points must be finite",
           -13: "a coordinate is above 2**990, or the bandwidth not between 2**-990 and 2**990",
           -14: "the bandwidth must be positive",
           -15: _WEIGHT,
           -16: "too few points have a positive weight",
           -17: "atol, rtol and tol must be nonnegative",
           -18: "a parameter is outside its range",
           -19: "no point is within reach of any seed",
           -20: "this kernel can't be sampled"}


def _call(*args):
    r = _algos.call(_AREA, *args)
    if type(r) is int:
        raise ValueError(_ERRORS[r])
    return r


def _points(X, name="", by=""):
    """A 2-D array of finite numbers, or scikit-learn's refusal (`by` an estimator)."""
    X = np.asarray(X)
    if X.dtype.kind == "c":
        raise ValueError(f"Complex data not supported\n{X}\n")
    if X.dtype.kind not in "biuf":
        X = X.astype(np.float64)
    if X.ndim != 2:
        got = f"scalar array instead:\narray={X}" if X.ndim == 0 else f"1D array instead:\narray={X}" if X.ndim == 1 else None
        if got is None:
            raise ValueError(f"Found array with dim {X.ndim}, while dim <= 2 is required{by}.")
        raise ValueError(f"Expected 2D array, got {got}.\nReshape your data either using array.reshape(-1, 1) if your data "
                         "has a single feature or array.reshape(1, -1) if it contains a single sample.")
    for size, what in zip(X.shape, ("sample", "feature")):
        if size == 0:
            raise ValueError(f"Found array with 0 {what}(s) (shape={X.shape}) while a minimum of 1 is required{by}.")
    if X.dtype.kind == "f" and not np.isfinite(X).all():
        raise ValueError(f"Input {name}contains NaN." if np.isnan(X).any()
                         else f"Input {name}contains infinity or a value too large for {X.dtype!r}.")
    return X


def _doubles(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _weights(w, n):
    if w is None:
        return None
    w = np.asarray(w, dtype=np.float64)
    if w.ndim == 0:
        w = np.full(n, w)
    if w.shape != (n,):
        raise ValueError(f"sample_weight.shape == {w.shape}, expected {(n,)}!")
    if np.isnan(w).any():
        raise ValueError("Input sample_weight contains NaN.")
    if (w < 0).any():
        raise ValueError("Negative values in data passed to `sample_weight`.")
    return _doubles(w)


def _bandwidth(h, d, n):
    if isinstance(h, str):
        if h == "scott":
            return n ** (-1 / (d + 4))
        if h == "silverman":
            return (n * (d + 2) / 4) ** (-1 / (d + 4))
        raise ValueError(f"bandwidth must be a positive number, 'scott' or 'silverman', not {h!r}")
    if isinstance(h, (bool, np.bool_)) or not isinstance(h, Real):
        raise TypeError(f"bandwidth must be a number, not {type(h).__name__}")
    return float(h)


def _kernel(kernel):
    if kernel not in KERNELS:
        raise ValueError(f"kernel must be one of {', '.join(map(repr, KERNELS))}, not {kernel!r}")
    return KERNELS.index(kernel)


def _generator(random_state):
    if random_state is None or random_state is np.random:
        return np.random.mtrand._rand
    if isinstance(random_state, Integral):
        return np.random.RandomState(random_state)
    if isinstance(random_state, np.random.RandomState):
        return random_state
    raise ValueError(f"{random_state!r} cannot be used to seed a numpy.random.RandomState instance")


# ------------------------------------------------------------------ sklearn.cluster

def estimate_bandwidth(X, *, quantile=0.3, n_samples=None, random_state=0, n_jobs=None):
    """The mean distance to the k-th nearest point, itself included, k = quantile * n: a bandwidth for mean shift.

    n_samples: only that many points, drawn with random_state.  n_jobs is taken and not used."""
    X = _points(X)
    if not isinstance(quantile, Real) or not 0 <= quantile <= 1:
        raise ValueError("The 'quantile' parameter of estimate_bandwidth must be a float in the range [0.0, 1.0]. "
                         f"Got {quantile!r} instead.")
    rng = _generator(random_state)
    if n_samples is not None:
        if not isinstance(n_samples, Integral) or n_samples < 1:
            raise ValueError("The 'n_samples' parameter of estimate_bandwidth must be an int in the range [1, inf) or "
                             f"None. Got {n_samples!r} instead.")
        X = X[rng.permutation(X.shape[0])[:n_samples]]
    (h,), = _call("bandwidth", (_doubles(X),), (X.shape[1], float(quantile)))
    return np.float64(h)


def get_bin_seeds(X, bin_size, min_bin_freq=1):
    """The centres of the bins of width bin_size, a grid through 0, that hold at least min_bin_freq points; X itself, with a
    warning, if there are as many as points."""
    if bin_size == 0:
        return X
    A = _points(X)
    # (a grid of negative width is the same grid)
    seeds, = _call("bin_seeds", (_doubles(A),), (A.shape[1], abs(float(bin_size)), max(1, math.ceil(min_bin_freq))))
    if len(seeds) == len(A):
        warnings.warn("Binning data failed with provided bin_size=%f, using data points as seeds." % bin_size, stacklevel=2)
        return X
    return seeds


def _shift_seeds(seeds, X):
    if seeds is None:
        return None
    seeds = _points(seeds)
    if seeds.shape[1] != X.shape[1]:
        raise ValueError(f"seeds has {seeds.shape[1]} features, but X has {X.shape[1]}")
    return _doubles(seeds)


def fit_mean_shift(X, *, bandwidth=None, seeds=None, bin_seeding=False, min_bin_freq=1, cluster_all=True, max_iter=300,
                   by="MeanShift"):
    """The fit of sklearn.cluster.MeanShift: (cluster_centers_, labels_, n_iter_).  by: whose parameters a refusal speaks of."""
    X = _points(X, "X ", " by MeanShift")
    d = X.shape[1]
    if bandwidth is None:
        h = estimate_bandwidth(X)
    else:
        if not isinstance(bandwidth, Real) or not 0 < bandwidth < math.inf:
            raise ValueError(f"The 'bandwidth' parameter of {by} must be a float in the range (0.0, inf) or None. "
                             f"Got {bandwidth!r} instead.")
        h = bandwidth
    for name, x, least in ("min_bin_freq", min_bin_freq, 1), ("max_iter", max_iter, 0):
        if not isinstance(x, Integral) or x < least:
            raise ValueError(f"The '{name}' parameter of {by} must be an int in the range [{least}, inf). Got {x!r} instead.")
    if seeds is None and bin_seeding:
        seeds = get_bin_seeds(X, h, min_bin_freq)
        if seeds is X:
            seeds = None
    if seeds is not None and len(seeds) == 0:
        raise ValueError(_unreached(h))
    seeds = _shift_seeds(seeds, X)
    got = _algos.call(_AREA, "mean_shift", (_doubles(X), seeds),
                      (d, float(h) or _LEAST, min(index(max_iter), 2**32 - 1), bool(cluster_all)))
    if got == -19:
        raise ValueError(_unreached(h))
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    modes, _, labels, (rounds, _) = got
    return modes.astype(X.dtype if X.dtype.kind == "f" else np.float64), labels.astype(np.int64), int(rounds)


def _unreached(h):
    return ("No point was within bandwidth=%f of any seed. Try a different seeding strategy"
            "                              or increase the bandwidth." % h)


def mean_shift(X, *, bandwidth=None, seeds=None, bin_seeding=False, min_bin_freq=1, cluster_all=True, max_iter=300,
               n_jobs=None):
    """Mean shift clustering with a flat window: the modes, by decreasing size of their window, and each point's label (-1 for
    one that is farther than the bandwidth from every mode, if not cluster_all).  n_jobs is taken and not used."""
    return fit_mean_shift(X, bandwidth=bandwidth, seeds=seeds, bin_seeding=bin_seeding, min_bin_freq=min_bin_freq,
                          cluster_all=cluster_all, max_iter=max_iter, by="mean_shift")[:2]


def gaussian_mean_shift(X, *, bandwidth, seeds=None, cluster_all=True, tol=1e-6, max_iter=1000):
    """Mean shift with a Gaussian window, which climbs the density `density(X, ..., kernel="gaussian")`.

    Returns (modes, the density's logarithm there, labels, the most moves of a path, how many paths max_iter cut off)."""
    X = _points(X)
    modes, ln_f, _, labels, (moves, cut) = _call(
        "mean_shift_gauss", (_doubles(X), _shift_seeds(seeds, X)),
        (X.shape[1], _bandwidth(bandwidth, *X.shape[::-1]), float(tol), min(index(max_iter), 2**32 - 1), bool(cluster_all)))
    return modes, ln_f, labels.astype(np.int64), int(moves), int(cut)


# ------------------------------------------------------------------ sklearn.neighbors.KernelDensity

def _density(data, points, kernel, bandwidth, atol, rtol, sample_weight):
    data = _points(data, "X ", " by KernelDensity")
    n, d = data.shape
    points = np.asarray(points)
    # (an estimate may be asked nowhere)
    points = _points(points, "X ", " by KernelDensity") if points.ndim != 2 or len(points) else points
    if points.shape[1] != d:
        raise ValueError(f"X has {points.shape[1]} features, but KernelDensity is expecting {d} features as input.")
    return _call("kde", (_doubles(data), _weights(sample_weight, n), _doubles(points)),
                 (d, _kernel(kernel), _bandwidth(bandwidth, d, n), float(atol), float(rtol)))


def score_samples(data, points, *, kernel="gaussian", bandwidth=1.0, atol=0, rtol=0, sample_weight=None):
    """The logarithm of the density at each row of points: KernelDensity(...).fit(data).score_samples(points)."""
    return _density(data, points, kernel, bandwidth, atol, rtol, sample_weight)[0]


def density(data, points, *, kernel="gaussian", bandwidth=1.0, atol=0, rtol=0, sample_weight=None):
    """The density with proven bounds: (its logarithm, bounds of that, bounds of the density, whether atol + rtol * density is
    certainly met); the bounds have two columns, rounding errors included."""
    ln_f, log_bounds, bounds, met = _density(data, points, kernel, bandwidth, atol, rtol, sample_weight)
    return ln_f, log_bounds, bounds, met.astype(bool)


def sample(data, n_samples=1, random_state=None, *, kernel="gaussian", bandwidth=1.0, sample_weight=None):
    """KernelDensity(...).fit(data).sample(n_samples, random_state), with its draws; "gaussian" and "tophat" only."""
    data = _points(data)
    n, d = data.shape
    which = _kernel(kernel)
    if which > 1:
        raise NotImplementedError
    n_samples, rng = index(n_samples), _generator(random_state)
    u = rng.uniform(0, 1, size=n_samples)
    z = rng.normal(size=(n_samples, d))
    got, = _call("kde_sample", (_doubles(data), _weights(sample_weight, n), _doubles(u), _doubles(z)),
                 (d, which, _bandwidth(bandwidth, d, n)))
    return got


def leave_one_out(data, bandwidths, *, kernel="gaussian", sample_weight=None):
    """For each bandwidth the sum over the points of the logarithm of the density of the others: (scores, their bounds in two
    columns, the place of the best or None, whether the bounds prove that it is the only best one)."""
    data = _points(data)
    n, d = data.shape
    grid = _doubles(np.atleast_1d(np.asarray(bandwidths, dtype=np.float64)))
    if grid.ndim != 1:
        raise ValueError("the bandwidths must be a list of numbers")
    scores, bounds, (best, proven) = _call("kde_loo", (_doubles(data), _weights(sample_weight, n), grid), (d, _kernel(kernel)))
    return scores, bounds, None if best < 0 else int(best), bool(proven)


# ------------------------------------------------------------------ scipy.stats.gaussian_kde

def whitened(data, points, weights, scale, log):
    """The density of gaussian_kde, or its logarithm, at `points`: these and the data are given in the coordinates in which the
    covariance is the identity, a column each, and scale is the diagonal of its Cholesky factor.  None where the kernel isn't for it."""
    # (a first weight of 0 makes SciPy's logpdf NaN: left to the caller's own loop)
    if not (scale > 0).all() or weights[0] == 0 or data.dtype != np.float64 or points.dtype != np.float64:
        return None
    got = _algos.call(_AREA, "kde", (_doubles(data.T), _doubles(weights), _doubles(points.T)), (len(data), 0, 1.0, 0.0, 0.0))
    if type(got) is int:
        return None
    ln_f, _, bounds, _ = got
    if (ln_f < -1e300).any():
        return None
    # (the kernel divides by the sum of the weights, gaussian_kde takes them as they are)
    total = np.sum(weights)
    ln_f = ln_f - np.log(scale).sum() + np.log(total)
    if log:
        return ln_f
    # the middle of the bounds is right to a few units in the last place, the exponential of a logarithm to |ln f| of them
    lo, hi = bounds.T
    whole = (lo > 1e-290) & (hi < 1e290)
    f = np.where(whole, lo + (hi - lo) / 2, 0.0) * total
    # (scale's powers of 2 apart: 1e100 three times and 1e-100 three times would pass the range on the way)
    left = 0
    for s in scale.tolist():
        part, power = math.frexp(s)
        f, left = f / part, left - power
    while left:
        step = max(min(left, 1000), -1000)
        f, left = f * 2.0**step, left - step
    return np.where(whole, f, np.exp(ln_f))
