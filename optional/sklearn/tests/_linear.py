# The linear-model tests' data and helpers (test_linear_model.py, against scikit-learn 1.9.1, and
# test_linear_model_pinned.py, Sagebrush's own bits): fits shown to the bit, and a check against the exact solution.
import warnings
from fractions import Fraction

import numpy as np

X = np.array([[1., 0.], [0., 1.], [1., 1.], [2., 1.]])
y = np.array([[1., 2.], [2., 0.], [3., 1.], [4., 4.]])
w = [1., 0., 2., 1.]

rs = np.random.RandomState(3)
Xr = rs.rand(30, 5) * 10 - 3
yr = Xr @ rs.rand(5, 3) + rs.rand(30, 3)
wr = rs.rand(30) * 2


def hx(a):
    a = np.asarray(a)
    return (str(a.dtype), a.shape, [float(x).hex() for x in a.ravel().tolist()][:12])


def caught(fn):
    """fn's result and the warnings it emitted (category and message, in order)."""
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        value = fn()
    return value, [(x.category.__name__, str(x.message)) for x in ws]


def linear(model, X, y, weights=None):
    def run():
        model.fit(X, y, sample_weight=weights)
        return {"coef_": hx(model.coef_), "intercept_": (type(model.intercept_).__name__, hx(model.intercept_)),
                "predict": hx(model.predict(X)), "rank_": repr(model.rank_), "singular_": hx(model.singular_)}
    return caught(run)


def ridge(model, X, y, weights=None):
    def run():
        model.fit(X, y, sample_weight=weights)
        return {"coef_": hx(model.coef_), "intercept_": (type(model.intercept_).__name__, hx(model.intercept_)),
                "predict": hx(model.predict(X)), "solver_": model.solver_, "n_iter_": model.n_iter_}
    return caught(run)


# The exact solution, in Fractions, of the weighted least-squares problem a fit solves (its inputs as the floats
# they are): minimize sum_i w_i (y_i - b - x_i c)^2 + alpha |c|^2, b = 0 without an intercept. With one, b is
# unpenalized: the weighted means are taken out, and b = mean(y) - mean(x) c.

def _solve(A, B):
    """A^-1 B by Gaussian elimination in Fractions (A n x n, nonsingular; B n x k)."""
    n = len(A)
    M = [list(A[i]) + list(B[i]) for i in range(n)]
    for k in range(n):
        p = next(i for i in range(k, n) if M[i][k] != 0)
        M[k], M[p] = M[p], M[k]
        for i in range(n):
            if i != k and M[i][k] != 0:
                f = M[i][k] / M[k][k]
                M[i] = [a - f * b for a, b in zip(M[i], M[k])]
    return [[v / M[i][i] for v in M[i][n:]] for i in range(n)]


def exact(X, y, weights=None, fit_intercept=True, alpha=0.0):
    """(coef as n_targets lists of n_features, intercepts, predictions as n_samples lists of n_targets, and the sum
    of the squared singular values of the centered, rescaled X: its squared Frobenius norm)."""
    F = lambda v: Fraction(float(v))
    Xf = [[F(v) for v in row] for row in np.asarray(X, dtype=np.float64).tolist()]
    Y = np.asarray(y, dtype=np.float64)
    Yf = [[F(v) for v in (row if isinstance(row, list) else [row])] for row in Y.tolist()]
    n, p, k = len(Xf), len(Xf[0]), len(Yf[0])
    W = [F(v) for v in weights] if weights is not None else [Fraction(1)] * n
    if fit_intercept:
        S = sum(W)
        mx = [sum(W[i] * Xf[i][j] for i in range(n)) / S for j in range(p)]
        my = [sum(W[i] * Yf[i][t] for i in range(n)) / S for t in range(k)]
    else:
        mx, my = [Fraction(0)] * p, [Fraction(0)] * k
    Xc = [[Xf[i][j] - mx[j] for j in range(p)] for i in range(n)]
    Yc = [[Yf[i][t] - my[t] for t in range(k)] for i in range(n)]
    G = [[sum(W[i] * Xc[i][a] * Xc[i][b] for i in range(n)) for b in range(p)] for a in range(p)]
    R = [[sum(W[i] * Xc[i][a] * Yc[i][t] for i in range(n)) for t in range(k)] for a in range(p)]
    alphas = [F(a) for a in np.ravel(alpha).tolist()]
    alphas = alphas * k if len(alphas) == 1 else alphas
    coef = []
    for t in range(k):
        A = [[G[a][b] + (alphas[t] if a == b else 0) for b in range(p)] for a in range(p)]
        coef.append([r[0] for r in _solve(A, [[R[a][t]] for a in range(p)])])
    icpt = [my[t] - sum(mx[j] * coef[t][j] for j in range(p)) for t in range(k)]
    pred = [[icpt[t] + sum(Xf[i][j] * coef[t][j] for j in range(p)) for t in range(k)] for i in range(n)]
    return coef, icpt, pred, sum(G[a][a] for a in range(p)), max(abs(v) for r in Yf for v in r)


def within(got, ref, rtol, scale=None):
    """max |got - ref| <= rtol * max(|ref|) (or rtol * scale), exactly (got an array, ref a nested list of
    Fractions)."""
    flat = lambda v: [x for r in v for x in flat(r)] if isinstance(v, (list, tuple)) else [v]
    g = [Fraction(float(v)) for v in np.ravel(got).tolist()]
    r = flat(ref)
    if len(g) != len(r):
        return "sizes %d, %d" % (len(g), len(r))
    if scale is None:
        scale = max(abs(v) for v in r)
    return max(abs(a - b) for a, b in zip(g, r)) <= Fraction(rtol) * scale


def close_fit(model, X, y, weights=None, fit_intercept=True, alpha=0.0, rtol=1e-12, extra=()):
    """The fitted model's dtypes, shapes, types and (extra) attributes exactly; coef_ and predict within rtol of the
    exact solution, normwise (against the largest exact value); intercept_ within rtol of the largest of it and the
    targets; LinearRegression's singular_, its squares' sum within rtol of the exact one."""
    def run():
        model.fit(X, y, sample_weight=weights)
        coef, icpt, pred, frob, ymax = exact(X, y, weights, fit_intercept, alpha)
        C = np.asarray(model.coef_)
        out = {"coef_": (str(C.dtype), C.shape, within(C, coef, rtol))}
        if fit_intercept:
            I = np.asarray(model.intercept_)
            out["intercept_"] = (type(model.intercept_).__name__, str(I.dtype), I.shape,
                                 within(I, icpt, rtol, max([ymax] + [abs(v) for v in icpt])))
        else:
            out["intercept_"] = repr(model.intercept_)
        P = model.predict(X)
        out["predict"] = (str(P.dtype), P.shape, within(P, pred, rtol))
        if hasattr(model, "singular_"):
            s = model.singular_
            sq = sum(Fraction(float(v)) ** 2 for v in s.tolist())
            out["singular_"] = (str(s.dtype), s.shape, bool(np.all(s[:-1] >= s[1:])),
                                abs(sq - frob) <= Fraction(rtol) * frob)
        for name in extra:
            out[name] = repr(getattr(model, name))
        return out
    return caught(run)
