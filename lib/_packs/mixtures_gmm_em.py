"""What scikit-learn's GaussianMixture computes, over the kernels of engine/algo-mixtures-gmm-em.

The starts and their draws, the checks of given parameters with their messages, and the choice among several starts
follow scikit-learn 1.9.1's sklearn/mixture/_base.py and _gaussian_mixture.py (BSD 3-Clause, see NOTICE.md).  An
estimator checks its data and options (validate_data and the constraints of its parameters), calls `fit`, and keeps the
Mixture that it returns under scikit-learn's names; `probabilities` and the rest take such a Mixture, or anything with
its attributes.

It differs from scikit-learn on purpose:
- the variances of the kinds tied, diag and spherical, and the distances of diag and spherical, come from differences
  to the means and not from squares, so data far from 0 keep their digits;
- float32 data are computed in float64, and only the results are float32;
- a covariance that is singular up to rounding is refused, also where scikit-learn's Cholesky factorization passes by luck;
- a start from single rows ("random_from_data", "k-means++") has weights that sum to 1 (scikit-learn: to
  n_components / n_samples), so the first of the bounds is a log-likelihood too;
- with all three *_init and max_iter=0 there are covariances (scikit-learn: an AttributeError);
- points given as integers have the same density as floats (scikit-learn cuts the distances to integers);
- a point whose density is 0 even as a logarithm in every component is an error where a label or probability is asked for.
"""

import sys
import warnings
from time import time
from types import SimpleNamespace

import numpy as np
import _algos

KINDS = {"full": 0, "tied": 1, "diag": 2, "spherical": 3}

# Iterations of one call of the kernel: the list of their bounds has to have room before it starts.  The next call goes
# on to the bit where the last one ended.
_AT_ONCE = 10_000

_ILL_DEFINED = ("Fitting the mixture model failed because some components have ill-defined empirical covariance (for "
                "instance caused by singleton or collapsed samples). Try to decrease the number of components, increase "
                "reg_covar, or scale the input data.")
_FLOAT32 = " The numerical accuracy can also be improved by passing float64 data instead of float32."
_ERRORS = {-10: "the shapes of the points and of the mixture's parameters don't fit together",
           -11: "the points and the mixture's parameters must be finite",
           -12: "a number is out of range: points and means go up to 1e140 in size, variances from 1e-280",
           -13: "the mixture's weights must not be negative",
           -14: "the mixture's weights must sum to 1",
           -15: "the precisions must be symmetric",
           -16: _ILL_DEFINED,
           -17: _ILL_DEFINED,
           -18: "a point is too far from every component of the mixture: its density is 0 even as a logarithm",
           -19: "reg_covar must be from 0 to 1e140, tol finite and not negative",
           -20: "the problem is too large for the address space"}


class Mixture(SimpleNamespace):
    """weights_, means_, covariances_, precisions_cholesky_, precisions_, converged_, n_iter_, lower_bound_, lower_bounds_,
    and labels, those of the points it was fitted to."""


def _real(a):
    a = np.asarray(a)
    if a.dtype.kind == "c":
        raise ValueError("Complex data not supported\n{}\n".format(a))
    return a


def _doubles(a):
    return None if a is None else np.ascontiguousarray(_real(a), dtype=np.float64)


def _points(X):
    X = _real(X)
    if X.ndim != 2 or X.size == 0:
        raise ValueError(f"Expected a 2D array with at least one row and one column, got one of shape {X.shape}")
    return X if X.dtype == np.float32 else _doubles(X)


def _done(got):
    if type(got) is int:
        raise ValueError(_ERRORS.get(got, "the kernel refused the mixture"))
    return got


# ---- parameters given by the caller

def _given(a, shape, name):
    a = _real(a)
    if a.dtype != np.float32:
        a = a.astype(np.float64)
    if a.shape != shape:
        raise ValueError("The parameter '%s' should have the shape of %s, but got %s" % (name, shape, a.shape))
    return a


def check_weights(weights, k):
    weights = _given(weights, (k,), "weights")
    if np.any(weights < 0.0) or np.any(weights > 1.0):
        # (the two numbers in scikit-learn's order)
        raise ValueError("The parameter 'weights' should be in the range [0, 1], but got max value %.5f, min value %.5f"
                         % (np.min(weights), np.max(weights)))
    total = np.sum(weights)
    if not abs(1.0 - float(total)) <= (1e-6 if weights.dtype == np.float32 else 1e-8):
        raise ValueError("The parameter 'weights' should be normalized, but got sum(weights) = %.5f" % total)
    return weights


def check_means(means, k, d):
    return _given(means, (k, d), "means")


def check_precisions(precisions, kind, k, d):
    shape = {"full": (k, d, d), "tied": (d, d), "diag": (k, d), "spherical": (k,)}[kind]
    precisions = _given(precisions, shape, "%s precision" % kind)
    if kind in ("diag", "spherical"):
        if np.any(precisions <= 0.0):
            raise ValueError("'%s precision' should be positive" % kind)
        return precisions
    for p in precisions.reshape(-1, d, d):
        if not (np.all(np.isclose(p, p.T)) and np.all(np.linalg.eigvalsh(p) > 0.0)):
            raise ValueError("'%s precision' should be symmetric, positive-definite" % kind)
    return precisions


def _symmetric(precisions, kind):
    """the matrices' mean with their transposes: the check allows a difference of 1e-5, the kernel of 1e-8"""
    if precisions is None or kind in ("diag", "spherical"):
        return _doubles(precisions)
    p = _doubles(precisions)
    return np.ascontiguousarray((p + np.swapaxes(p, -1, -2)) / 2)


def _normal(weights):
    """weights as float32 sum to 1 only within 1e-6"""
    w = _doubles(weights)
    return w if w is None or abs(w.sum() - 1.0) <= 1e-9 else w / w.sum()


def _upper(factors, kind):
    """The factors P of the precisions P P^T as the kernel takes them, upper triangular.  Someone who sets
    precisions_cholesky_ may give another factor, np.linalg.cholesky(precision) for one, which is lower."""
    p = _doubles(factors)
    if kind in ("diag", "spherical") or not np.any(np.tril(p, -1)):
        return p
    a = p @ np.swapaxes(p, -1, -2)
    return np.ascontiguousarray(np.linalg.cholesky(a[..., ::-1, ::-1])[..., ::-1, ::-1])


# ---- starts

def _trials(k):
    return 2 + int(np.log(k))


def _seeds(X, k, random_state):
    from _sagebrush_lib import kmeans
    # (scikit-learn's draws: random_state.choice(n, p=...) takes one, each further centre one a trial)
    trials = _trials(k)
    return kmeans.seeds(X, k, random_state.uniform(size=1 + trials * (k - 1)), trials=trials)


def _clusters(X, k, random_state, warn):
    """the labels of KMeans(k, n_init=1, random_state=random_state).fit(X)"""
    from _sagebrush_lib import kmeans
    X = X - X.mean(axis=0)
    labels = kmeans.fit(X, X[_seeds(X, k, random_state)])[0]
    found = len(np.unique(labels))
    if found < k:
        warn("Number of distinct clusters ({}) found smaller than n_clusters ({}). Possibly due to duplicate points "
             "in X.".format(found, k))
    return labels


def _from_rows(X, rows, kind, reg):
    """The start where component j has row rows[j] alone: covariances, factors of the precisions."""
    k, d = len(rows), X.shape[1]
    if kind != "tied":
        # one point has no variance but reg_covar
        shape, one = ((k, d, d), np.eye(d)) if kind == "full" else ((k, d) if kind == "diag" else (k,), 1.0)
        if not reg > 0:
            raise ValueError(_ILL_DEFINED)
        cov, factor = (np.array(np.broadcast_to(v * one, shape)) for v in (reg, 1 / np.sqrt(reg)))
    else:
        # As in scikit-learn, whose tied covariance is X^T X less that of the means, the other rows count about 0.
        rest = np.delete(X, np.unique(rows), axis=0)
        cov = rest.T @ rest / k + reg * np.eye(d)
        try:
            factor = np.triu(np.linalg.inv(np.linalg.cholesky(cov)).T)
        except np.linalg.LinAlgError:
            raise ValueError(_ILL_DEFINED) from None
    return cov, np.ascontiguousarray(factor)


def _start(X, k, kind, reg, how, given, random_state, warn):
    """The kernel's start: responsibilities, weights, means, precisions, factors (None where they don't count), and the
    covariances if the factors are given."""
    weights, means, precisions = given
    n = len(X)
    if all(g is not None for g in given):
        return [None, weights, means, precisions, None, None]
    if how in ("kmeans", "random"):
        if how == "kmeans":
            resp = np.zeros((n, k))
            resp[np.arange(n), _clusters(X, k, random_state, warn)] = 1
        else:
            resp = np.asarray(random_state.uniform(size=(n, k)), dtype=X.dtype).astype(np.float64)
            resp /= np.sum(resp, axis=1)[:, np.newaxis]
        return [_doubles(resp), weights, means, precisions, None, None]
    if how == "random_from_data":
        rows = random_state.choice(n, size=k, replace=False)
    else:
        rows = _seeds(X, k, random_state)
    points = _doubles(X)
    weights, means = np.full(k, 1 / k) if weights is None else weights, _doubles(points[rows]) if means is None else means
    if precisions is not None:
        # (the rows' own variances aren't asked for: without reg_covar they are 0)
        return [None, weights, means, precisions, None, None]
    cov, factors = _from_rows(points, rows, kind, reg)
    return [None, weights, means, None, factors, cov]


# ---- the fit

def _run(X, k, kind, reg, tol, max_iter, start, last, watch):
    """EM from a start.  Gives weights, means, covariances, factors, the bounds, labels, whether it converged."""
    *start, cov = start
    if max_iter == 0 and start[4] is not None:
        # (nothing to do but to say the start again)
        got = SimpleNamespace(weights_=start[1], means_=start[2], precisions_cholesky_=start[4])
        return start[1], start[2], cov, start[4], [], probabilities(X, got, kind)[2], False
    bounds, every = [], watch[0] if watch else sys.maxsize
    while True:
        # (to the next iteration that is printed)
        steps = min(_AT_ONCE, max_iter - len(bounds), every - len(bounds) % every)
        # arrays: the points, responsibilities, weights, means, precisions, factors; numbers: the rows of FIT in
        # engine/algos-mixtures/src/gmm_em.rs
        weights, means, cov, factors, new, labels, (_, converged) = _done(_algos.call(
            "mixtures", "gmm", (X, *start), (*X.shape, k, KINDS[kind], reg, tol, steps, last)))
        bounds += new.tolist()
        if len(new) and len(bounds) % every == 0:
            watch[1](len(bounds), bounds[-1] - ([last] + bounds)[-2 if len(new) > 1 else 0])
        last = bounds[-1] if bounds else last
        if converged or len(bounds) >= max_iter:
            return weights, means, cov, factors, bounds, labels, bool(converged)
        start = None, weights, means, None, factors


class _Said:
    """What verbose=1 and 2 print; the time runs."""

    def __init__(self, verbose, start):
        self.verbose, self.begun = verbose, time()
        self.last = self.begun
        print("Initialization %d" % start)

    def iterations(self, count, change):
        if self.verbose == 1:
            print("  Iteration %d" % count)
            return
        now = time()
        print("  Iteration %d\t time lapse %.5fs\t ll change %.5f" % (count, now - self.last, change))
        self.last = now

    def end(self, bound, converged):
        how = "converged" if converged else "did not converge"
        if self.verbose == 1:
            print(f"Initialization {how}.")
        else:
            print(f"Initialization {how}. time lapse {time() - self.begun:.5f}s\t lower bound {bound:.5f}.")


def fit(X, n_components=1, *, covariance_type="full", tol=1e-3, reg_covar=1e-6, max_iter=100, n_init=1, init_params="kmeans",
        weights_init=None, means_init=None, precisions_init=None, random_state=None, earlier=None, verbose=0,
        verbose_interval=10, warn=warnings.warn):
    """The Mixture that GaussianMixture(...).fit(X) finds.

    random_state is a RandomState (None: NumPy's own); `earlier`, with warm_start, the Mixture to go on from; `warn` is called
    with the text of each ConvergenceWarning."""
    X = _points(X)
    (n, d), k, kind = X.shape, n_components, covariance_type
    if n < k:
        raise ValueError(f"Expected n_samples >= n_components but got n_components = {k}, n_samples = {n}")
    weights = None if weights_init is None else check_weights(weights_init, k)
    means = None if means_init is None else check_means(means_init, k, d)
    precisions = None if precisions_init is None else check_precisions(precisions_init, kind, k, d)
    given = _normal(weights), _doubles(means), _symmetric(precisions, kind)
    if random_state is None:
        random_state = np.random.mtrand._rand
    points, tol, reg = _doubles(X), float(tol), float(reg_covar)
    try:
        best, most = None, -np.inf
        for turn in range(1 if earlier is not None else n_init):
            said = _Said(verbose, turn) if verbose else None
            if earlier is None:
                start, last = _start(X, k, kind, reg, init_params, given, random_state, warn), -np.inf
            else:
                start = [None, _normal(earlier.weights_), _doubles(earlier.means_), None,
                         _upper(earlier.precisions_cholesky_, kind), earlier.covariances_]
                last = float(earlier.lower_bound_)
            got = _run(points, k, kind, reg, tol, max_iter, start, last, (verbose_interval, said.iterations) if said else None)
            bound = got[4][-1] if got[4] else -np.inf
            if said and max_iter:
                said.end(bound, got[6])
            if bound > most or most == -np.inf:
                best, most = got, bound
    except ValueError as e:
        if X.dtype == np.float32 and str(e) == _ILL_DEFINED:
            raise ValueError(_ILL_DEFINED + _FLOAT32) from None
        raise
    *parameters, bounds, labels, converged = best
    if not converged and max_iter > 0:
        warn("Best performing initialization did not converge. Try different init parameters, or increase max_iter, tol, "
             "or check for degenerate data.")
    w, m, c, p = (np.asarray(a).astype(X.dtype) for a in parameters)
    r = Mixture(weights_=w, means_=m, covariances_=c, precisions_cholesky_=p,
                precisions_=p**2 if kind in ("diag", "spherical") else p @ np.swapaxes(p, -1, -2),
                converged_=converged, n_iter_=len(bounds), lower_bound_=X.dtype.type(most) if bounds else -np.inf,
                lower_bounds_=[X.dtype.type(b) for b in bounds], labels=labels.astype(np.int64))
    if X.dtype == np.float32:
        # (of the rounded parameters, which is what predict will say)
        r.labels = predict(X, r, kind)
    return r


# ---- what a mixture says of points

def _ask(X, mixture, kind, everything):
    X = _points(X)
    means, factors = mixture.means_, mixture.precisions_cholesky_
    k, d = np.shape(means)
    if X.shape[1] != d:
        raise ValueError(f"X has {X.shape[1]} features, but the mixture has {d}")
    kept = np.result_type(X.dtype, np.asarray(means).dtype, np.asarray(factors).dtype)
    # arrays: the points, weights, means, factors of the precisions; numbers: points, columns, components, kind, whether
    # responsibilities and labels are wanted
    got = _done(_algos.call("mixtures", "gmm_score",
                            (_doubles(X), _doubles(mixture.weights_), _doubles(means), _upper(factors, kind)),
                            (len(X), d, k, KINDS[kind], everything)))
    return [a.astype(kept, copy=False) for a in got[:2]] + [a.astype(np.int64) for a in got[2:]]


def probabilities(X, mixture, kind):
    """ln p of each point, the posterior probability of each component, the label"""
    return _ask(X, mixture, kind, True)


def score_samples(X, mixture, kind):
    return _ask(X, mixture, kind, False)[0]


def score(X, mixture, kind):
    return float(np.mean(score_samples(X, mixture, kind)))


def predict_proba(X, mixture, kind):
    return probabilities(X, mixture, kind)[1]


def predict(X, mixture, kind):
    return probabilities(X, mixture, kind)[2]


def n_parameters(kind, k, d):
    """the free parameters: weights, means, covariances"""
    return k - 1 + k * d + {"full": k * d * (d + 1) // 2, "tied": d * (d + 1) // 2, "diag": k * d, "spherical": k}[kind]


def aic(X, mixture, kind):
    return -2 * score(X, mixture, kind) * len(X) + 2 * n_parameters(kind, *np.shape(mixture.means_))


def bic(X, mixture, kind):
    return -2 * score(X, mixture, kind) * len(X) + n_parameters(kind, *np.shape(mixture.means_)) * float(np.log(len(X)))
