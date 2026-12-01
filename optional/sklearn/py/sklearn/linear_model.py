"""Dense linear regression and ridge regression as in scikit-learn 1.9.1."""

import numbers as _numbers
import warnings as _warnings

import numpy as _np
from scipy import linalg as _linalg

from . import _sk_limits
from ._sk_missing import missing as _sk_missing
from .base import BaseEstimator, MultiOutputMixin, RegressorMixin, _fit_context
from .utils._sk_param import Interval, StrOptions
from .utils.validation import _check_sample_weight, check_is_fitted, validate_data

__all__ = ["LinearRegression", "Ridge"]


def __getattr__(name):
    return _sk_missing("sklearn.linear_model", name)


def _preprocess(X, y, fit_intercept, copy_X, weight):
    if X.dtype not in (_np.float64, _np.float32):
        X = X.astype(_np.float64)
    elif copy_X:
        X = X.copy()
    y = y.astype(X.dtype, copy=True)
    if fit_intercept:
        if weight is not None and _np.sum(weight) == 0:
            raise ZeroDivisionError("Weights sum to zero, can't be normalized")
        X_offset = _np.asarray(_np.average(X, axis=0, weights=weight), dtype=X.dtype)
        y_offset = _np.asarray(_np.average(y, axis=0, weights=weight), dtype=X.dtype)
        X[...] = X - X_offset
        y[...] = y - y_offset
    else:
        X_offset = y_offset = None
    return X, y, X_offset, y_offset


def _rescale(X, y, weight, inplace=False):
    if weight is None:
        return X, y
    root = _np.sqrt(weight)
    scale_y = root if y.ndim == 1 else root[:, None]
    if inplace:
        X[...] = X * root[:, None]
        y[...] = y * scale_y
        return X, y
    return X * root[:, None], y * scale_y


class _LinearModel(MultiOutputMixin, RegressorMixin, BaseEstimator):
    def _set_intercept(self, X_offset, y_offset):
        if self.fit_intercept:
            self.coef_ = self.coef_.astype(X_offset.dtype, copy=False)
            self.intercept_ = _np.asarray(y_offset - X_offset @ self.coef_.T)[()]
        else:
            self.intercept_ = 0.0

    def predict(self, X):
        """Predict using the fitted linear model."""
        check_is_fitted(self)
        X = validate_data(self, X, reset=False)
        # (n_samples x n_targets predictions: past X's own size when there are more targets than features)
        _sk_limits.budget(_sk_limits.MATRIX_CELLS, (X.shape[0], _n_targets(self.coef_)),
                          "%s predictions" % type(self).__name__)
        return X @ self.coef_.T + self.intercept_


def _n_targets(coef):
    return 1 if coef.ndim == 1 else coef.shape[0]


def _budget_coef(name, X, y):
    # (the n_features x n_targets coefficients: past both X's and y's sizes when n_targets > n_samples < n_features)
    _sk_limits.budget(_sk_limits.MATRIX_CELLS, (X.shape[1], 1 if y.ndim == 1 else y.shape[1]),
                      "%s coefficients" % name)


class LinearRegression(_LinearModel):
    """Ordinary least squares for dense input."""

    _parameter_constraints = {
        "fit_intercept": ["boolean"],
        "copy_X": ["boolean"],
        "tol": [Interval(_numbers.Real, 0, None, closed="left")],
        "n_jobs": [None, _numbers.Integral],
        "positive": ["boolean"],
    }

    def __init__(self, *, fit_intercept=True, copy_X=True, tol=1e-6, n_jobs=None, positive=False):
        self.fit_intercept = fit_intercept
        self.copy_X = copy_X
        self.tol = tol
        self.n_jobs = n_jobs
        self.positive = positive

    @_fit_context(prefer_skip_nested_validation=True)
    def fit(self, X, y, sample_weight=None):
        """Fit the least-squares model, optionally with non-negative sample weights."""
        if self.positive:
            raise NotImplementedError("sklearn.linear_model.LinearRegression(positive=True) (non-negative least squares) "
                                      "is not in Sagebrush's sklearn 0.x subset")
        X, y = validate_data(self, X, y, y_numeric=True, multi_output=True, force_writeable=True)
        if sample_weight is not None:
            sample_weight = _check_sample_weight(sample_weight, X, dtype=X.dtype, ensure_non_negative=True)
        _budget_coef("LinearRegression", X, y)
        X, y, X_offset, y_offset = _preprocess(X, y, self.fit_intercept, self.copy_X, sample_weight)
        # (in place, as scikit-learn 1.9.1's _preprocess_data: with copy_X=False the caller's float X is centered and
        # rescaled)
        X, y = _rescale(X, y, sample_weight, inplace=True)
        coef, _, self.rank_, self.singular_ = _linalg.lstsq(X, y, cond=self.tol)
        self.coef_ = coef.T
        self._set_intercept(X_offset, y_offset)
        return self


def _ridge_cholesky(X, y, alpha):
    n_samples, n_features = X.shape
    size = min(n_samples, n_features)
    dual = n_features > n_samples
    # (the Gram matrix, min(n_samples, n_features) ** 2: X'X or, wider than tall, XX'), charged before it is formed
    _sk_limits.budget(_sk_limits.MATRIX_CELLS, (size, size), "Ridge's Gram matrix")
    if dual:
        gram, rhs = X @ X.T, y
    else:
        gram, rhs = X.T @ X, X.T @ y
    diag = _np.arange(size)
    if _np.all(alpha == alpha[0]):
        gram[diag, diag] += alpha[0]
        try:
            solution = _linalg.solve(gram, rhs, assume_a="pos")
        except _linalg.LinAlgError:
            if not dual:
                raise
            _warnings.warn("Singular matrix in solving dual problem. Using least-squares solution instead.")
            solution = _linalg.lstsq(gram, rhs)[0]
    else:
        solution = _np.empty(rhs.shape, dtype=X.dtype)
        for i, penalty in enumerate(alpha):
            gram[diag, diag] += penalty
            solution[:, i] = _linalg.solve(gram, rhs[:, i], assume_a="pos")
            gram[diag, diag] -= penalty
    return X.T @ solution if dual else solution


def _ridge_svd(X, y, alpha):
    u, s, vt = _np.linalg.svd(X, full_matrices=False)
    keep = s > 1e-15
    s = s[keep][:, None]
    return vt[keep].T @ ((s / (s ** 2 + alpha)) * (u[:, keep].T @ y))


class Ridge(_LinearModel):
    """Dense least squares with L2 regularization and a direct Cholesky solver."""

    _parameter_constraints = {
        "alpha": [Interval(_numbers.Real, 0, None, closed="left"), "array-like"],
        "fit_intercept": ["boolean"],
        "copy_X": ["boolean"],
        "max_iter": [Interval(_numbers.Integral, 1, None, closed="left"), None],
        "tol": [Interval(_numbers.Real, 0, None, closed="left")],
        "solver": [StrOptions({"auto", "svd", "cholesky", "lsqr", "sparse_cg", "sag", "saga", "lbfgs"})],
        "positive": ["boolean"],
        "random_state": ["random_state"],
    }

    def __init__(self, alpha=1.0, *, fit_intercept=True, copy_X=True, max_iter=None, tol=1e-4,
                 solver="auto", positive=False, random_state=None):
        self.alpha = alpha
        self.fit_intercept = fit_intercept
        self.copy_X = copy_X
        self.max_iter = max_iter
        self.tol = tol
        self.solver = solver
        self.positive = positive
        self.random_state = random_state

    @_fit_context(prefer_skip_nested_validation=True)
    def fit(self, X, y, sample_weight=None):
        """Fit the ridge model with a shared penalty or one penalty per target."""
        X, y = validate_data(self, X, y, dtype=[_np.float64, _np.float32], y_numeric=True,
                             multi_output=True, force_writeable=True)
        if self.solver == "lbfgs" and not self.positive:
            raise ValueError("'lbfgs' solver can be used only when positive=True. Please use another solver.")
        if self.positive and self.solver not in ("auto", "lbfgs"):
            raise ValueError(f"solver='{self.solver}' does not support positive fitting. Please"
                             " set the solver to 'auto' or 'lbfgs', or set `positive=False`")
        if self.positive:
            raise NotImplementedError("sklearn.linear_model.Ridge(positive=True) is not in Sagebrush's sklearn 0.x subset")
        if self.solver not in ("auto", "cholesky"):
            raise NotImplementedError("sklearn.linear_model.Ridge(solver=%r) is not in Sagebrush's sklearn 0.x subset: "
                                      "use solver='auto' or 'cholesky'" % self.solver)
        if sample_weight is not None:
            sample_weight = _check_sample_weight(sample_weight, X, dtype=X.dtype)
        _budget_coef("Ridge", X, y)
        X, y, X_offset, y_offset = _preprocess(X, y, self.fit_intercept, self.copy_X, sample_weight)
        X, y = _rescale(X, y, sample_weight)
        if y.ndim == 1:
            y = y[:, None]
        n_targets = y.shape[1]
        alpha = _np.asarray(self.alpha, dtype=X.dtype).ravel()
        if alpha.size not in (1, n_targets):
            raise ValueError(f"Number of targets and number of penalties do not correspond: {alpha.size} != {n_targets}")
        solver = "cholesky"
        try:
            coef = _ridge_cholesky(X, y, alpha)
        except _linalg.LinAlgError:
            solver = "svd"
            coef = _ridge_svd(X, y, alpha)
        self.coef_ = coef[:, 0] if n_targets == 1 else coef.T
        self.n_iter_ = None
        self.solver_ = solver
        self._set_intercept(X_offset, y_offset)
        return self
