"""DecisionTreeRegressor, from scikit-learn 1.9.1's sklearn/tree/_classes.py (BaseDecisionTree and
DecisionTreeRegressor): dense X as float32, the "best" splitter, the squared_error, absolute_error and poisson
criteria, depth-first and best-first growth. Missing values (NaN) in X when fitting, monotonic_cst, cost-complexity
pruning (ccp_alpha > 0), the "random" splitter, sparse X and decision_path are not in Sagebrush's sklearn 0.x subset:
each raises NotImplementedError."""

import numbers
import warnings
from math import ceil
from numbers import Integral, Real

import numpy as np

from ..base import BaseEstimator, MultiOutputMixin, RegressorMixin, _fit_context
from ..utils._sk_param import Interval, RealNotInt, StrOptions
from ..utils.validation import (_assert_all_finite, _check_n_features, _check_sample_weight, check_is_fitted,
                                check_random_state, validate_data)
from . import _sk_criterion
from ._sk_splitter import BestSplitter
from ._sk_tree import BestFirstTreeBuilder, DepthFirstTreeBuilder, Tree

CRITERIA_REG = {
    "squared_error": _sk_criterion.MSE,
    "absolute_error": _sk_criterion.MAE,
    "poisson": _sk_criterion.Poisson,
}


def _sk_ssize(v):
    """a count passed to scikit-learn's Cython as a C ssize_t: Python's OverflowError past it"""
    if isinstance(v, int) and not -2 ** 63 <= v < 2 ** 63:
        raise OverflowError("Python int too large to convert to C ssize_t")


def _sk_plain(X, depth=0):
    """converting X is unobservable: an ndarray, a pandas object, or exact lists and tuples of plain numbers (no
    __array__ or __float__ of the caller's to call)"""
    if depth == 0 and isinstance(X, np.ndarray):
        # (an object array only of plain numbers: no __float__ of the caller's to call)
        return X.dtype != object or _sk_plain(X.ravel().tolist(), 1)
    if depth == 0 and type(X).__module__.startswith("pandas"):
        return True
    t = type(X)
    if t is list or t is tuple:
        if depth > 32:
            return False
        for v in X:
            if not _sk_plain(v, depth + 1):
                return False
        return True
    return depth > 0 and (t is float or t is int or t is bool or isinstance(X, np.generic))


def _sk_cast_overflow(X):
    """X's numbers past float32's range: NumPy's cast overflow, a RuntimeWarning (or FloatingPointError, or nothing,
    as np.errstate says), before the conversion to float32 that check_array then refuses"""
    try:
        a = np.asarray(X, dtype=np.float64)
    except (TypeError, ValueError):
        return
    if a.size == 0:
        return
    finite = a[np.isfinite(a)]
    # (the cast overflows where a value rounds past float32's largest, from 2**128 - 2**103 (the midpoint, rounding
    # to even, so up) on; one above the largest that rounds down to it does not)
    if finite.size and bool(np.any(np.abs(finite) >= 2.0 ** 128 - 2.0 ** 103)):
        mode = np.geterr().get("over", "warn")
        if mode == "raise":
            raise FloatingPointError("overflow encountered in cast")
        if mode in ("warn", "print", "log", "call"):
            warnings.warn("overflow encountered in cast", RuntimeWarning, stacklevel=4)


def _sk_refused(what):
    raise NotImplementedError("sklearn.tree.DecisionTreeRegressor%s is not in Sagebrush's sklearn 0.x subset" % what)


_SK_BASE_CONSTRAINTS = {
    "splitter": [StrOptions({"best", "random"})],
    "max_depth": [Interval(Integral, 1, None, closed="left"), None],
    "min_samples_split": [
        Interval(Integral, 2, None, closed="left"),
        Interval(RealNotInt, 0.0, 1.0, closed="right"),
    ],
    "min_samples_leaf": [
        Interval(Integral, 1, None, closed="left"),
        Interval(RealNotInt, 0.0, 1.0, closed="neither"),
    ],
    "min_weight_fraction_leaf": [Interval(Real, 0.0, 0.5, closed="both")],
    "max_features": [
        Interval(Integral, 1, None, closed="left"),
        Interval(RealNotInt, 0.0, 1.0, closed="right"),
        StrOptions({"sqrt", "log2"}),
        None,
    ],
    "random_state": ["random_state"],
    "max_leaf_nodes": [Interval(Integral, 2, None, closed="left"), None],
    "min_impurity_decrease": [Interval(Real, 0.0, None, closed="left")],
    "ccp_alpha": [Interval(Real, 0.0, None, closed="left")],
    "monotonic_cst": ["array-like", None],
}


class BaseDecisionTree(MultiOutputMixin, BaseEstimator):
    """Base class for decision trees."""

    _parameter_constraints: dict = _SK_BASE_CONSTRAINTS

    def __init__(self, *, criterion, splitter, max_depth, min_samples_split, min_samples_leaf,
                 min_weight_fraction_leaf, max_features, max_leaf_nodes, random_state, min_impurity_decrease,
                 class_weight=None, ccp_alpha=0.0, monotonic_cst=None):
        self.criterion = criterion
        self.splitter = splitter
        self.max_depth = max_depth
        self.min_samples_split = min_samples_split
        self.min_samples_leaf = min_samples_leaf
        self.min_weight_fraction_leaf = min_weight_fraction_leaf
        self.max_features = max_features
        self.max_leaf_nodes = max_leaf_nodes
        self.random_state = random_state
        self.min_impurity_decrease = min_impurity_decrease
        self.class_weight = class_weight
        self.ccp_alpha = ccp_alpha
        self.monotonic_cst = monotonic_cst

    def get_depth(self):
        """Return the depth of the decision tree."""
        check_is_fitted(self)
        return self.tree_.max_depth

    def get_n_leaves(self):
        """Return the number of leaves of the decision tree."""
        check_is_fitted(self)
        return self.tree_.n_leaves

    def _compute_missing_values_in_feature_mask(self, X, estimator_name=None):
        """Check that X is finite but for NaN; NaN, scikit-learn's missing values, is refused."""
        estimator_name = estimator_name or self.__class__.__name__
        if bool(np.any(np.isinf(X))):
            _assert_all_finite(X, allow_nan=True, estimator_name=estimator_name, input_name="X")
        if bool(np.any(np.isnan(X))):
            _sk_refused(" with missing values (NaN) in X")
        return None

    def _fit(self, X, y, sample_weight=None, check_input=True):
        random_state = check_random_state(self.random_state)

        if check_input:
            if _sk_plain(X):
                # (only where converting X twice can't be seen: an array provider is converted once, by check_array,
                # with the dtype it asks for)
                _sk_cast_overflow(X)
            check_X_params = dict(dtype=np.float32, accept_sparse="csc", ensure_all_finite=False)
            check_y_params = dict(ensure_2d=False, dtype=None)
            X, y = validate_data(self, X, y, validate_separately=(check_X_params, check_y_params))

            self._compute_missing_values_in_feature_mask(X)

            if self.criterion == "poisson":
                # (an object array of numbers checked as numbers, as NumPy compares and sums it)
                y = np.asarray(y)
                if y.dtype == object:
                    # (NumPy compares an object array with 0 element by element, in order: an element that can't be
                    # compared, text or None, raises its TypeError there)
                    for v in y.ravel().tolist():
                        v < 0
                    y = y.astype(np.float64)
                if np.any(y < 0):
                    raise ValueError(
                        "Some value(s) of y are negative which is not allowed for Poisson regression.")
                if np.sum(y) <= 0:
                    raise ValueError(
                        "Sum of y is not positive which is necessary for Poisson regression.")

        else:
            # (unchecked input: NaN still refused, missing values not being ported yet)
            if bool(np.any(np.isnan(np.asarray(X, dtype=np.float64)))):
                _sk_refused(" with missing values (NaN) in X")

        n_samples, self.n_features_in_ = X.shape

        y = np.atleast_1d(y)
        if y.ndim == 1:
            y = np.reshape(y, (-1, 1))

        self.n_outputs_ = y.shape[1]

        if y.dtype != np.float64 or not y.flags["C_CONTIGUOUS"]:
            y = np.ascontiguousarray(y, dtype=np.float64)

        max_depth = np.iinfo(np.int32).max if self.max_depth is None else self.max_depth

        if isinstance(self.min_samples_leaf, numbers.Integral):
            min_samples_leaf = self.min_samples_leaf
        else:
            min_samples_leaf = ceil(self.min_samples_leaf * n_samples)

        if isinstance(self.min_samples_split, numbers.Integral):
            min_samples_split = self.min_samples_split
        else:
            min_samples_split = ceil(self.min_samples_split * n_samples)
            min_samples_split = max(2, min_samples_split)

        min_samples_split = max(min_samples_split, 2 * min_samples_leaf)

        if isinstance(self.max_features, str):
            if self.max_features == "sqrt":
                max_features = max(1, int(np.sqrt(self.n_features_in_)))
            elif self.max_features == "log2":
                max_features = max(1, int(np.log2(self.n_features_in_)))
        elif self.max_features is None:
            max_features = self.n_features_in_
        elif isinstance(self.max_features, numbers.Integral):
            max_features = self.max_features
        else:
            if self.max_features > 0.0:
                max_features = max(1, int(self.max_features * self.n_features_in_))
            else:
                max_features = 0

        self.max_features_ = max_features

        max_leaf_nodes = -1 if self.max_leaf_nodes is None else self.max_leaf_nodes

        if len(y) != n_samples:
            raise ValueError("Number of labels=%d does not match number of samples=%d" % (len(y), n_samples))

        if sample_weight is not None:
            sample_weight = _check_sample_weight(sample_weight, X, dtype=np.float64)

        if sample_weight is None:
            min_weight_leaf = self.min_weight_fraction_leaf * n_samples
        else:
            min_weight_leaf = self.min_weight_fraction_leaf * np.sum(sample_weight)

        criterion = CRITERIA_REG[self.criterion](self.n_outputs_, n_samples)

        if self.monotonic_cst is not None:
            _sk_refused(" with monotonic_cst")
        if self.splitter == "random":
            _sk_refused(" with splitter='random'")
        if self.ccp_alpha != 0.0:
            _sk_refused(" with cost-complexity pruning (ccp_alpha > 0)")

        # (each count a C ssize_t in scikit-learn's Cython: one past it is Python's OverflowError, in its order)
        for v in (self.max_features_, min_samples_leaf):
            _sk_ssize(v)
        splitter = BestSplitter(criterion, self.max_features_, min_samples_leaf, float(min_weight_leaf), random_state)

        self.tree_ = Tree(self.n_features_in_, np.array([1] * self.n_outputs_, dtype=np.intp), self.n_outputs_)

        for v in (min_samples_split, max_depth) + ((max_leaf_nodes,) if max_leaf_nodes >= 0 else ()):
            _sk_ssize(v)
        if max_leaf_nodes < 0:
            builder = DepthFirstTreeBuilder(splitter, min_samples_split, min_samples_leaf, float(min_weight_leaf),
                                            max_depth, float(self.min_impurity_decrease))
        else:
            builder = BestFirstTreeBuilder(splitter, min_samples_split, min_samples_leaf, float(min_weight_leaf),
                                           max_depth, max_leaf_nodes, float(self.min_impurity_decrease))

        builder.build(self.tree_, np.asarray(X, dtype=np.float32), y.tolist(),
                      None if sample_weight is None else np.asarray(sample_weight, dtype=np.float64).tolist())

        return self

    def _validate_X_predict(self, X, check_input):
        """Validate the training data on predict (probabilities)."""
        if check_input:
            X = validate_data(self, X, dtype=np.float32, accept_sparse="csr", reset=False,
                              ensure_all_finite="allow-nan")
        else:
            _check_n_features(self, X, reset=False)
        return X

    def predict(self, X, check_input=True):
        """Predict regression value for X."""
        check_is_fitted(self)
        X = self._validate_X_predict(X, check_input)
        proba = self.tree_.predict(X)
        if self.n_outputs_ == 1:
            return proba[:, 0]
        return proba[:, :, 0]

    def apply(self, X, check_input=True):
        """Return the index of the leaf that each sample is predicted as."""
        check_is_fitted(self)
        X = self._validate_X_predict(X, check_input)
        return self.tree_.apply(X)

    def decision_path(self, X, check_input=True):
        """The decision path in the tree: a sparse matrix, not in Sagebrush's sklearn 0.x subset."""
        _sk_refused(".decision_path (a sparse matrix)")

    def cost_complexity_pruning_path(self, X, y, sample_weight=None):
        """The pruning path of Minimal Cost-Complexity Pruning: not in Sagebrush's sklearn 0.x subset."""
        _sk_refused(".cost_complexity_pruning_path")

    @property
    def feature_importances_(self):
        """The impurity-based feature importances."""
        check_is_fitted(self)
        return self.tree_.compute_feature_importances()

    def __sklearn_tags__(self):
        tags = super().__sklearn_tags__()
        tags.input_tags.sparse = True
        return tags


class DecisionTreeRegressor(RegressorMixin, BaseDecisionTree):
    """A decision tree regressor."""

    _parameter_constraints: dict = {
        **_SK_BASE_CONSTRAINTS,
        "criterion": [StrOptions({"squared_error", "absolute_error", "poisson"})],
    }

    def __init__(self, *, criterion="squared_error", splitter="best", max_depth=None, min_samples_split=2,
                 min_samples_leaf=1, min_weight_fraction_leaf=0.0, max_features=None, random_state=None,
                 max_leaf_nodes=None, min_impurity_decrease=0.0, ccp_alpha=0.0, monotonic_cst=None):
        if isinstance(criterion, str) and criterion == "friedman_mse":
            criterion = "squared_error"
            warnings.warn(
                'Value `"friedman_mse"` for `criterion` is deprecated and will be '
                'removed in 1.11. It maps to `"squared_error"` as both '
                'were always equivalent. Use `criterion="squared_error"` '
                "to remove this warning.",
                FutureWarning,
            )
        super().__init__(
            criterion=criterion,
            splitter=splitter,
            max_depth=max_depth,
            min_samples_split=min_samples_split,
            min_samples_leaf=min_samples_leaf,
            min_weight_fraction_leaf=min_weight_fraction_leaf,
            max_features=max_features,
            max_leaf_nodes=max_leaf_nodes,
            random_state=random_state,
            min_impurity_decrease=min_impurity_decrease,
            ccp_alpha=ccp_alpha,
            monotonic_cst=monotonic_cst,
        )

    @_fit_context(prefer_skip_nested_validation=True)
    def fit(self, X, y, sample_weight=None, check_input=True):
        """Build a decision tree regressor from the training set (X, y)."""
        self._fit(X, y, sample_weight=sample_weight, check_input=check_input)
        return self

    def __sklearn_tags__(self):
        tags = super().__sklearn_tags__()
        tags.input_tags.allow_nan = True
        return tags
