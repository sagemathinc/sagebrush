"""The dense PolynomialFeatures transformer, from scikit-learn 1.9.1."""

from collections.abc import Iterable
from itertools import combinations, combinations_with_replacement, groupby
from math import comb
from numbers import Integral

import numpy as np

from .. import _sk_limits
from ..base import BaseEstimator, TransformerMixin, _fit_context
from ..utils._sk_param import Interval, StrOptions
from ..utils.validation import _check_feature_names_in, check_is_fitted, validate_data


class PolynomialFeatures(TransformerMixin, BaseEstimator):
    """Generate polynomial and interaction features in degree and lexicographic order."""

    _parameter_constraints = {
        "degree": [Interval(Integral, 0, None, closed="left"), "array-like"],
        "interaction_only": ["boolean"],
        "include_bias": ["boolean"],
        "order": [StrOptions({"C", "F"})],
    }

    def __init__(self, degree=2, *, interaction_only=False, include_bias=True, order="C"):
        self.degree = degree
        self.interaction_only = interaction_only
        self.include_bias = include_bias
        self.order = order

    def _combinations(self):
        if self.include_bias:
            yield ()
        choose = combinations if self.interaction_only else combinations_with_replacement
        for degree in range(max(1, self._min_degree), self._degree_limit + 1):
            yield from choose(range(self.n_features_in_), degree)

    def _num_combinations(self, min_degree):
        n = self.n_features_in_
        d = self._degree_limit
        if self.interaction_only:
            count = sum(comb(n, i) for i in range(max(1, min_degree), d + 1))
        else:
            count = comb(n + d, d) - 1
            if min_degree > 0:
                count -= comb(n + min_degree - 1, min_degree - 1) - 1
        return count + int(self.include_bias)

    @property
    def powers_(self):
        check_is_fitted(self, "n_output_features_")
        n = self.n_features_in_
        if self.n_output_features_ == 0:
            raise ValueError("need at least one array to concatenate")
        _sk_limits.budget(_sk_limits.MATRIX_CELLS, (self.n_output_features_, n), "PolynomialFeatures.powers_")
        powers = np.zeros((self.n_output_features_, n), dtype=np.int64)
        for row, term in enumerate(self._combinations()):
            for index, repeats in groupby(term):
                powers[row, index] = sum(1 for _ in repeats)
        return powers

    def get_feature_names_out(self, input_features=None):
        check_is_fitted(self, "n_output_features_")
        if self.n_output_features_ == 0:
            raise ValueError("need at least one array to concatenate")
        input_features = _check_feature_names_in(self, input_features)
        _sk_limits.budget(_sk_limits.MATRIX_CELLS, self.n_output_features_, "PolynomialFeatures feature names")
        names = []
        for term in self._combinations():
            parts = []
            for index, repeats in groupby(term):
                exp = sum(1 for _ in repeats)
                name = input_features[index]
                parts.append(name if exp == 1 else f"{name}^{exp}")
            names.append(" ".join(parts) if parts else "1")
        return np.asarray(names, dtype=object)

    @_fit_context(prefer_skip_nested_validation=True)
    def fit(self, X, y=None):
        _, n_features = validate_data(self, X).shape
        if isinstance(self.degree, Integral):
            min_degree, max_degree = 0, self.degree
            if max_degree == 0 and not self.include_bias:
                raise ValueError("Setting degree to zero and include_bias to False would result in an empty output array.")
        elif isinstance(self.degree, Iterable) and len(self.degree) == 2:
            min_degree, max_degree = self.degree
            if not (isinstance(min_degree, Integral) and isinstance(max_degree, Integral)
                    and 0 <= min_degree <= max_degree):
                raise ValueError("degree=(min_degree, max_degree) must be non-negative integers that fulfil "
                                 f"min_degree <= max_degree, got {self.degree}.")
            if max_degree == 0 and not self.include_bias:
                raise ValueError("Setting both min_degree and max_degree to zero and include_bias to False would result "
                                 "in an empty output array.")
        else:
            raise ValueError("degree must be a non-negative int or tuple (min_degree, max_degree), got "
                             f"{self.degree}.")

        self._min_degree = int(min_degree)
        self._max_degree = int(max_degree)
        self._degree_limit = min(self._max_degree, n_features) if self.interaction_only else self._max_degree
        n_output_features = self._num_combinations(self._min_degree)
        if n_output_features > np.iinfo(np.int64).max:
            raise ValueError(
                "The output that would result from the current configuration would"
                f" have {n_output_features} features which is too large to be"
                " indexed by int64. Please change some or all of the"
                f" following:\n- The number of features in the input, currently {n_features=}"
                f"\n- The range of degrees to calculate, currently [{min_degree}, {max_degree}]"
                f"\n- Whether to include only interaction terms, currently {self.interaction_only}"
                f"\n- Whether to include a bias term, currently {self.include_bias}."
            )
        self._n_out_full = self._num_combinations(0)
        self.n_output_features_ = n_output_features
        return self

    def _empty_output(self, rows, columns, dtype):
        if self.order == "F":
            return np.empty((columns, rows), dtype=dtype).T
        return np.empty((rows, columns), dtype=dtype)

    def transform(self, X):
        check_is_fitted(self, "n_output_features_")
        X = validate_data(self, X, order="F", dtype=[np.float64, np.float32], reset=False)
        n_samples, n_features = X.shape
        _sk_limits.budget(_sk_limits.MATRIX_CELLS, (n_samples, self._n_out_full), "PolynomialFeatures output")
        XP = self._empty_output(n_samples, self._n_out_full, X.dtype)
        # Compute the full expansion by reusing degree d-1 trailing products,
        # then discard degrees below the requested minimum.
        current_col = int(self.include_bias)
        if self.include_bias:
            XP[:, 0] = 1
        if self._degree_limit == 0:
            return XP

        XP[:, current_col:current_col + n_features] = X
        index = list(range(current_col, current_col + n_features + 1))
        current_col += n_features
        for _ in range(2, self._degree_limit + 1):
            new_index = []
            end = index[-1]
            for i in range(len(index) - 1):
                start = index[i + int(self.interaction_only)]
                new_index.append(current_col)
                next_col = current_col + end - start
                if next_col <= current_col:
                    break
                XP[:, current_col:next_col] = XP[:, start:end] * X[:, i:i + 1]
                current_col = next_col
            new_index.append(current_col)
            index = new_index

        if self._min_degree > 1:
            start = self._n_out_full - self.n_output_features_ + int(self.include_bias)
            result = self._empty_output(n_samples, self.n_output_features_, X.dtype)
            if self.include_bias:
                result[:, 0] = 1
            result[:, int(self.include_bias):] = XP[:, start:]
            XP = result
        return XP

    def __sklearn_tags__(self):
        tags = super().__sklearn_tags__()
        tags.input_tags.sparse = True
        tags.array_api_support = True
        return tags
