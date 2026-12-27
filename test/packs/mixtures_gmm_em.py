# Gaussian mixtures (lib/_packs/mixtures_gmm_em.py over engine/algo-mixtures-gmm-em) against scikit-learn 1.9.1's
# GaussianMixture, whose output is mixtures_gmm_em.expected: run under a Python with scikit-learn, this program asks that.
# Where scikit-learn loses the digits, it is asked the same question in a form where it doesn't (the rows marked *).
import warnings
import numpy as np
try:
    from _packs import mixtures_gmm_em as g
except ImportError:
    from sklearn.mixture import GaussianMixture
    g = None

KINDS = ("full", "tied", "diag", "spherical")
STARTS = ("kmeans", "random", "random_from_data", "k-means++")
ILL = ("ValueError: Fitting the mixture model failed because some components have ill-defined empirical covariance (for instance "
       "caused by singleton or collapsed samples). Try to decrease the number of components, increase reg_covar, or scale the input data.")


class Ours:
    """scikit-learn's estimator as far as this program needs it"""

    def __init__(self, k=1, covariance_type="full", random_state=0, **options):
        self.k, self.kind, self.seed, self.options = k, covariance_type, random_state, options

    def fit_predict(self, X, earlier=None, **options):
        self.said = []
        self.m = g.fit(X, self.k, covariance_type=self.kind, random_state=np.random.RandomState(self.seed), earlier=earlier,
                       warn=self.said.append, **{**self.options, **options})
        return self.m.labels

    def again(self, X, **options):
        return self.fit_predict(X, self.m, **options)

    def __getattr__(self, name):
        if name.endswith("_"):
            return getattr(self.m, name)
        return lambda X: getattr(g, name)(X, self.m, self.kind)


class Theirs(GaussianMixture if g is None else object):
    def __init__(self, k=1, covariance_type="full", random_state=0, **options):
        super().__init__(k, covariance_type=covariance_type, random_state=random_state, **options)

    def fit_predict(self, X):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            labels = super().fit_predict(X)
        self.said = [str(x.message) for x in w]
        return labels

    def again(self, X, **options):
        GaussianMixture.set_params(self, warm_start=True, **options)
        return self.fit_predict(X)

    @classmethod
    def _get_param_names(cls):
        return GaussianMixture._get_param_names()


Mixture = Ours if g else Theirs


def say(a, digits=6):
    a = np.asarray(a)
    return a.dtype.name, a.shape, [float("%.*g" % (digits, x)) + 0.0 for x in np.round(a.astype(float), digits + 3).reshape(-1)[:7]]


def show(tag, m, X, labels, digits=6):
    print(tag, m.n_iter_, m.converged_, type(m.lower_bound_).__name__, "%.*g" % (digits, m.lower_bound_), len(m.lower_bounds_), m.said)
    for a in (m.weights_, m.means_, m.covariances_, m.precisions_cholesky_, m.precisions_):
        print("  ", *say(a, digits))
    print("  ", labels.dtype, "".join(map(str, labels[:40])), np.array_equal(labels, m.predict(X)))
    print("  ", *say(m.score_samples(X), digits), *say(m.predict_proba(X), digits), "%.*g %.*g %.*g" % (digits, m.score(X), digits, m.aic(X), digits, m.bic(X)))


def refused(tag, X, **options):
    try:
        m = Mixture(**options)
        m.fit_predict(X)
        print(tag, "no error", m.n_iter_)
    except ValueError as e:
        print(tag, "ValueError:", e)


r = np.random.RandomState(3)
X = (r.standard_normal((150, 3)) @ [[1, .3, 0], [0, 1, -.5], [0, 0, .7]]) + np.array([[0, 0, 0], [4, 1, -2], [-1, 5, 3.0]])[np.arange(150) % 3]
for kind in KINDS:
    for how in STARTS:
        m = Mixture(3, kind, init_params=how, tol=1e-7, n_init=2, max_iter=400)
        show(f"{kind} {how}", m, X, m.fit_predict(X))
    m = Mixture(2, kind, random_state=5, tol=1e-5, max_iter=300)
    show(f"{kind} float32", m, X.astype(np.float32), m.fit_predict(X.astype(np.float32)), 3)
    # a component more than there are groups: slower, so more happens on the way
    m = Mixture(4, kind, init_params="random", max_iter=5)
    m.fit_predict(X)
    show(f"{kind} stopped early", m, X, m.fit_predict(X))
    # (with an earlier bound the first iteration can be the last one)
    show(f"{kind} went on", m, X, m.again(X, max_iter=1000, tol=1e-6))
    show(f"{kind} went on again", m, X, m.again(X))

# given starts, whole and in part, as lists
W, M = [.2, .3, .5], [[0, 0, 0], [3, 1, -1], [0, 4, 2]]
P = {"full": [np.eye(3).tolist()] * 3, "tied": (np.eye(3) + .2).tolist(), "diag": [[1, 2, 1]] * 3, "spherical": [1, .5, 2]}
for kind in KINDS:
    for name, given in (("all", dict(weights_init=W, means_init=M, precisions_init=P[kind])), ("weights", dict(weights_init=W)),
                        ("means", dict(means_init=M)), ("precisions", dict(precisions_init=P[kind]))):
        m = Mixture(3, kind, max_iter=2, **given)
        show(f"{kind} {name} given", m, X, m.fit_predict(X.tolist()))
    m = Mixture(3, kind, max_iter=0)
    show(f"{kind} no iteration", m, X, m.fit_predict(X))

# precisions given: a start from single rows, which have no variance themselves, is none the worse without reg_covar
Y = X[:, :2]
for kind in KINDS:
    p = np.array(P[kind], dtype=float)
    p = p[..., :2] if kind == "diag" else p[..., :2, :2] if kind != "spherical" else p
    for how in STARTS[2:]:
        m = Mixture(3, kind, init_params=how, precisions_init=p, reg_covar=0, tol=0, max_iter=3)
        show(f"{kind} {how}, precisions, no reg_covar", m, Y, m.fit_predict(Y))
        m = Mixture(2, kind, init_params=how, precisions_init={"full": [[[1.]], [[1.]]], "tied": [[1.]], "diag": [[1.], [1.]], "spherical": [1., 1.]}[kind], reg_covar=0)
        print(m.fit_predict([[0.], [1.], [9.], [10.]]).tolist(), *say(m.means_), *say(m.covariances_))

# more iterations than one call of the kernel makes, and no limit on how many are allowed
m = Mixture(2, "diag", tol=0.0, max_iter=10_050)
m.fit_predict(X[:12, :2])
print("long", m.n_iter_, len(m.lower_bounds_), "%.8g" % m.lower_bound_)
refused("allowed", X, k=2, max_iter=10**12)
m = Mixture(3, "tied", init_params="random", verbose=1, verbose_interval=3, n_init=2, tol=1e-9, max_iter=200)
# (it stops at every third iteration to say so, and goes on where it was)
show("verbose", m, X, m.fit_predict(X))

# someone's own model: the factor of the precisions may be the lower one
m = Mixture(3)
m.fit_predict(X)
low = np.linalg.cholesky(m.precisions_)
setattr(m.m if g else m, "precisions_cholesky_", low)
print("lower factor", *say(m.score_samples(X)), *say(m.predict_proba(X)))
setattr(m.m if g else m, "weights_", 2 * m.weights_)
print("weights with sum 2", *say(m.score_samples(X)), *say(m.predict_proba(X)))

# what is refused, in the same words
for kind in KINDS:
    refused("precisions' shape", X, k=3, covariance_type=kind, precisions_init=np.ones((5, 5)))
    refused("precisions < 0", X, k=3, covariance_type=kind, precisions_init=-np.asarray(P[kind], dtype=float))
refused("not symmetric", X, covariance_type="tied", precisions_init=np.eye(3) + np.triu(np.ones((3, 3)), 1))
refused("shape", X, k=3, weights_init=[.5, .5])
refused("range", X, k=3, weights_init=[1.5, -.5, 0])
refused("sum", X, k=3, weights_init=[.5, .5, .5])
refused("means", X, k=3, means_init=M[:2])
refused("few points", X[:2], k=3)
refused("collapsed", np.repeat(X[:2], 5, axis=0), k=2, reg_covar=0)
refused("collapsed float32", np.repeat(X[:2], 5, axis=0).astype(np.float32), k=2, reg_covar=0)
m = Mixture(3)
print("equal points", m.fit_predict(np.repeat(X[:2], 5, axis=0)).tolist(), m.said)

# * Far from 0: scikit-learn is asked about the same points near 0 (the shift is exact, the points are multiples of 2^-20).
Z, far = np.round(X * 2**20) / 2**20, 2.0**27
for kind in KINDS:
    m = Mixture(3, kind)
    labels = m.fit_predict(Z + far if g else Z)
    print("far*", kind, m.n_iter_, "%.6g" % m.lower_bound_, *say(m.means_ - (far if g else 0)), *say(m.covariances_, 5), "".join(map(str, labels[:40])))
# * Integers as points: scikit-learn cuts their distances to integers for the kinds full and tied.
m = Mixture(3)
m.fit_predict(X)
whole = np.round(X[:9]).astype(int)
print("integers*", *say(m.score_samples(whole if g else whole.astype(float))))
# starts that scikit-learn's checks let pass and the kernel's own wouldn't: float32 weights, a precision symmetric within 1e-5
for given in (dict(weights_init=np.array([.3, .3, .4], np.float32)), dict(precisions_init=[np.eye(3) + .2 + np.triu(np.full((3, 3), 1e-6), 1)] * 3)):
    m = Mixture(3, tol=1e-8, max_iter=300, **given)
    m.fit_predict(X)
    print("nearly", *given, *say(m.weights_), *say(m.covariances_, 5))
refused("complex", X[:2] * 1j)
refused("complex means", [[0.], [1.], [9.], [10.]], k=2, means_init=np.array([[1 + 1j], [10.]]))
# * A start from single rows has weights with the sum 1; scikit-learn's have k / n, which moves the first bound.
for how in STARTS[2:]:
    for kind in KINDS:
        m = Mixture(3, kind, init_params=how)
        m.fit_predict(X)
        print("first bound*", how, kind, "%.6g" % (m.lower_bounds_[0] + (0 if g else np.log(150 / 3))))
# * The covariances of a start given whole, which scikit-learn doesn't have without an iteration.
for kind in KINDS:
    p = np.array(P[kind], dtype=float)
    if g:
        m = Mixture(3, kind, max_iter=0, weights_init=W, means_init=M, precisions_init=p)
        m.fit_predict(X)
    print("covariances*", kind, *say(m.covariances_ if g else 1 / p if kind in KINDS[2:] else np.linalg.inv(p)))
# * Equal points have the variance 0, not what rounding leaves.
if g:
    refused("variance 0*", np.full((9, 2), 1.1), covariance_type="diag", reg_covar=0)
else:
    print("variance 0*", ILL)
