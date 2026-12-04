# LinearRegression and Ridge (dense; solver "auto" or "cholesky"), as scikit-learn 1.9.1: coefficients,
# intercepts, predictions, rank and singular values to the bit where Sagebrush's are scikit-learn's, with weights,
# several targets, float32, the dual and singular cases, warnings and errors. The "~" cases are the fits whose
# values differ from scikit-learn's in their last bits (LAPACK's GELSD and OpenBLAS's products round in their own
# order; known.json's tolerances): everything but those values compares exactly, and the values are held to the
# exact solution (_linear.exact, in Fractions) within relative 1e-12 (float64) or 1e-5 (float32), normwise.
# test_linear_model_pinned.py pins Sagebrush's own bits for them.
from fractions import Fraction

import numpy as np
from sklearn.linear_model import LinearRegression, Ridge
from _cases import case
from _linear import X, Xr, caught, close_fit, hx, linear, ridge, w, within, wr, y, yr

case("lr-weighted-multioutput", lambda: linear(LinearRegression(), X, y, w))
case("lr-rank-cutoff", lambda: linear(LinearRegression(fit_intercept=False, tol=1e-3), np.diag([1., 1e-4]),
                                      np.array([1., 2.])))
case("lr-int-input", lambda: linear(LinearRegression(), X.astype(np.int64), y[:, 0].astype(np.int64)))
case("lr-negative-weight", lambda: linear(LinearRegression(), X, y[:, 0], [-1., 1., 1., 1.]))
case("lr-before-fit", lambda: LinearRegression().predict(X))
case("lr-bad-tol", lambda: LinearRegression(tol=-1.).fit(X, y))


def copy_X(model, weights):
    data, target = X.copy(), y.copy()
    model.fit(data, target, sample_weight=weights)
    return hx(data), bool(np.array_equal(target, y))


case("lr-copy-false", lambda: copy_X(LinearRegression(copy_X=False), None))
case("lr-copy-false-weighted", lambda: copy_X(LinearRegression(copy_X=False), w))
case("lr-copy-true-weighted", lambda: copy_X(LinearRegression(), w))

case("~lr-no-intercept", lambda: close_fit(LinearRegression(fit_intercept=False), X, y[:, 0], fit_intercept=False,
                                           extra=["rank_"]))
case("~lr-float32", lambda: close_fit(LinearRegression(), X.astype(np.float32), y[:, 0], rtol=1e-5, extra=["rank_"]))
case("~lr-random-weighted", lambda: close_fit(LinearRegression(), Xr, yr, wr, extra=["rank_"]))


def predict_new():
    m = LinearRegression().fit(Xr, yr)
    from _linear import exact
    coef, icpt, _, _, _ = exact(Xr, yr)
    Z = Xr[:4] + 0.5
    ref = [[icpt[t] + sum(Fraction(float(v)) * c for v, c in zip(row, coef[t])) for t in range(3)]
           for row in Z.tolist()]
    P = m.predict(Z)
    return str(P.dtype), P.shape, within(P, ref, 1e-12)


case("~lr-random-predict-new", predict_new)


def duplicate_column():
    # (rank 1: the minimum-norm solution splits the one feature's slope between the two equal columns)
    Xd = np.array([[1., 1.], [2., 2.], [3., 3.], [5., 5.]])
    yd = np.array([1., 3., 2., 7.])
    m = LinearRegression().fit(Xd, yd)
    from _linear import exact
    coef, icpt, pred, _, _ = exact(Xd[:, :1], yd)
    half = [[c / 2 for c in coef[0]] * 2]
    return (hx(m.coef_), hx(m.intercept_), repr(m.rank_), within(m.coef_, half, 1e-12),
            within(m.predict(Xd), pred, 1e-12), within(m.intercept_, icpt, 1e-12, 7))


case("~lr-duplicate-column", duplicate_column)

case("ridge-auto", lambda: ridge(Ridge(), X, y[:, 0]))
case("ridge-alpha-array", lambda: ridge(Ridge(alpha=np.array([0.5, 2.]), solver="cholesky"), X, y, w))
case("ridge-one-alpha-list", lambda: ridge(Ridge(alpha=[0.5]), X, y))
case("ridge-dual", lambda: ridge(Ridge(alpha=[0.5, 2.], fit_intercept=False), np.array([[1., 2., 0.], [0., 1., 3.]]),
                                 y[:2]))
# (a 2 x 2 Gram matrix with exact entries: the Cholesky solve's bits, OpenBLAS's trsm multiplying by the diagonal's
# reciprocals)
Xg = np.array([[0., 1.], [1., 0.], [2., 1.], [3., 0.]])
yg = np.array([1., 2., 5., 6.])
case("ridge-gram-alpha-1", lambda: ridge(Ridge(alpha=1.0, fit_intercept=False, solver="cholesky"), Xg, yg))
case("ridge-gram-alpha-2", lambda: ridge(Ridge(alpha=2.0, fit_intercept=False, solver="cholesky"), Xg, yg))
case("ridge-gram-intercept", lambda: ridge(Ridge(alpha=1.0, solver="cholesky"), Xg, yg))
case("ridge-single-column-target", lambda: ridge(Ridge(), X, y[:, :1]))
case("ridge-singular-primal", lambda: ridge(Ridge(alpha=0, fit_intercept=False),
                                            np.array([[1., 0.], [2., 0.], [3., 0.]]), np.array([1., 2., 3.])))
case("ridge-singular-dual", lambda: ridge(Ridge(alpha=0, fit_intercept=False), np.ones((2, 3)), np.array([1., 2.])))
case("~ridge-float32", lambda: close_fit(Ridge(), X.astype(np.float32), y[:, 0], alpha=1.0, rtol=1e-5,
                                         extra=["solver_", "n_iter_"]))
case("~ridge-random-weighted", lambda: close_fit(Ridge(alpha=1.5), Xr, yr, wr, alpha=1.5, extra=["solver_"]))
case("~ridge-random-alphas", lambda: close_fit(Ridge(alpha=[0.1, 1., 10.]), Xr, yr, alpha=[0.1, 1., 10.],
                                               extra=["solver_"]))
case("~ridge-random-dual", lambda: close_fit(Ridge(alpha=0.7), Xr[:4], yr[:4], alpha=0.7, extra=["solver_"]))
case("ridge-bad-alpha-size", lambda: Ridge(alpha=[0.5, 1., 2.]).fit(X, y))
case("ridge-negative-alpha", lambda: Ridge(alpha=-1).fit(X, y))
case("ridge-lbfgs-not-positive", lambda: Ridge(solver="lbfgs").fit(X, y))
case("ridge-positive-svd", lambda: Ridge(solver="svd", positive=True).fit(X, y))
