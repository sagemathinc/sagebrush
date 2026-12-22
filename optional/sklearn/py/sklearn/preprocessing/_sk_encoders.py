"""OneHotEncoder for dense output, adapted from scikit-learn 1.9.1."""

from math import isnan
from numbers import Integral, Real
import warnings

import numpy as np

from .. import _sk_limits
from ..base import BaseEstimator, TransformerMixin, _fit_context
from ..utils._sk_param import Interval, RealNotInt, StrOptions
from ..utils.validation import (
    _check_feature_names_in, _sk_dataframe, _sk_has, check_array, check_is_fitted, validate_data,
)


_NAN = object()


def _category_key(value):
    return _NAN if isinstance(value, Real) and not isinstance(value, Integral) and isnan(value) else value


def _unique_categories(column):
    if column.dtype.kind != "O":
        return np.unique(column)
    values = column.tolist()
    try:
        keys = {_category_key(value) for value in values}
        ordered = sorted(keys - {None, _NAN})
    except TypeError:
        types = sorted({type(value).__qualname__ for value in values})
        raise TypeError("Encoders require their input argument must be uniformly strings or numbers. "
                        f"Got {types}") from None
    if None in keys:
        ordered.append(None)
    if _NAN in keys:
        ordered.append(np.nan)
    return np.asarray(ordered, dtype=object)


def _unknown_repr(column, mapping):
    if column.dtype.kind in "OUSTb":
        unknown = {_category_key(value) for value in column if _category_key(value) not in mapping}
        missing = [value for value in (None, _NAN) if value in unknown]
        return repr(list(unknown - {None, _NAN}) + [np.nan if value is _NAN else value for value in missing])
    # Iterating the NumPy array retains scalar types in the error.
    return repr([value for value in np.unique(column) if _category_key(value) not in mapping])


class OneHotEncoder(TransformerMixin, BaseEstimator):
    """Encode categorical features as one indicator column per retained category."""

    _parameter_constraints = {
        "categories": [StrOptions({"auto"}), list],
        "drop": [StrOptions({"first", "if_binary"}), "array-like", None],
        "dtype": "no_validation",
        "handle_unknown": [StrOptions({"error", "ignore", "infrequent_if_exist", "warn"})],
        "max_categories": [Interval(Integral, 1, None, closed="left"), None],
        "min_frequency": [Interval(Integral, 1, None, closed="left"),
                          Interval(RealNotInt, 0, 1, closed="neither"), None],
        "sparse_output": ["boolean"],
        "feature_name_combiner": [StrOptions({"concat"}), callable],
    }

    def __init__(self, *, categories="auto", drop=None, sparse_output=True, dtype=np.float64,
                 handle_unknown="error", min_frequency=None, max_categories=None, feature_name_combiner="concat"):
        self.categories = categories
        self.drop = drop
        self.sparse_output = sparse_output
        self.dtype = dtype
        self.handle_unknown = handle_unknown
        self.min_frequency = min_frequency
        self.max_categories = max_categories
        self.feature_name_combiner = feature_name_combiner

    def _check_X(self, X):
        if _sk_dataframe(X):
            n_samples, n_features = X.shape
            # DataFrames keep each column's dtype, including text columns.
            columns = []
            for i in range(n_features):
                values = X.iloc[:, i].to_numpy()
                if values.dtype.kind in "UT":
                    values = np.asarray(values.tolist(), dtype=object)
                columns.append(check_array(values, ensure_2d=False, dtype=None, ensure_all_finite="allow-nan"))
            return columns, n_samples

        array = check_array(X, dtype=None, ensure_all_finite="allow-nan")
        if not _sk_has(X, lambda a: a.dtype) and array.dtype.kind in "UT":
            array = check_array(X, dtype=object, ensure_all_finite="allow-nan")
        return [array[:, i] for i in range(array.shape[1])], array.shape[0]

    def _explicit_categories(self, column, i):
        dtype = object if column.dtype.kind in "UT" else column.dtype
        cats = np.array(self.categories[i], dtype=dtype)
        if cats.dtype.kind == "O" and isinstance(cats[0], bytes) and column.dtype.kind != "S":
            raise ValueError(f"In column {i}, the predefined categories have type 'bytes' "
                             f"which is incompatible with values of type '{type(column[0]).__name__}'.")
        if any(_category_key(value) is _NAN for value in cats[:-1]):
            raise ValueError("Nan should be the last element in user provided categories, "
                             f"see categories {cats} in column #{i}")
        if cats.size != len(_unique_categories(cats)):
            raise ValueError(f"In column {i}, the predefined categories contain duplicate elements.")
        if column.dtype.kind not in "OUST":
            ordered = np.sort(cats)
            stop = -1 if _category_key(ordered[-1]) is _NAN else None
            if np.any(ordered[:stop] != cats[:stop]):
                raise ValueError("Unsorted categories are not supported for numerical categories")
        return cats

    def _drop_indices(self, categories, mappings):
        if self.drop is None:
            return None
        if isinstance(self.drop, str):
            if self.drop == "first":
                return np.zeros(len(categories), dtype=object)
            return np.asarray([0 if len(cats) == 2 else None for cats in categories], dtype=object)

        drop = np.asarray(self.drop, dtype=object)
        if len(drop) != len(categories):
            raise ValueError("`drop` should have length equal to the number of features "
                             f"({len(categories)}), got {len(drop)}")
        indices = []
        missing = []
        for i, (value, mapping) in enumerate(zip(drop, mappings)):
            index = mapping.get(_category_key(value))
            if index is None:
                missing.append(f"Category: {i}, Feature: {value}")
            else:
                indices.append(np.int64(index) if _category_key(value) is not _NAN else index)
        if missing:
            raise ValueError("The following categories were supposed to be dropped, but were not found in the "
                             "training data.\n" + "\n".join(missing))
        return np.asarray(indices, dtype=object)

    @_fit_context(prefer_skip_nested_validation=True)
    def fit(self, X, y=None):
        if self.min_frequency is not None or self.max_categories is not None:
            raise NotImplementedError("sklearn.preprocessing.OneHotEncoder(min_frequency=..., max_categories=...) (infrequent "
                                      "categories) is not in Sagebrush's sklearn 0.x subset")
        validate_data(self, X, reset=True, skip_check_array=True)
        columns, _ = self._check_X(X)
        n_features = len(columns)
        if self.categories != "auto" and len(self.categories) != n_features:
            raise ValueError("Shape mismatch: if categories is an array, it has to be of shape (n_features,).")

        categories = []
        mappings = []
        for i, column in enumerate(columns):
            cats = _unique_categories(column) if self.categories == "auto" else self._explicit_categories(column, i)
            mapping = {_category_key(value): index for index, value in enumerate(cats.tolist())}
            if self.categories != "auto" and self.handle_unknown == "error":
                if any(_category_key(value) not in mapping for value in column.tolist()):
                    raise ValueError(f"Found unknown categories {_unknown_repr(column, mapping)} in column {i} during fit")
            categories.append(cats)
            mappings.append(mapping)

        self.drop_idx_ = self._drop_indices(categories, mappings)
        self.categories_ = categories
        self.n_features_in_ = n_features
        self._n_features_outs = [
            len(cats) - int(self.drop_idx_ is not None and self.drop_idx_[i] is not None)
            for i, cats in enumerate(categories)
        ]
        return self

    def transform(self, X):
        check_is_fitted(self, "categories_")
        if self.sparse_output:
            raise NotImplementedError("sklearn.preprocessing.OneHotEncoder(sparse_output=True) (a SciPy sparse matrix) is not "
                                      "in Sagebrush's sklearn 0.x subset: set sparse_output=False")
        columns, n_samples = self._check_X(X)
        validate_data(self, X, reset=False, skip_check_array=True)
        n_outputs = sum(self._n_features_outs)
        # A shaped, structured or non-numeric dtype would carry hidden elements or bytes per output cell, past the budget
        # (a shaped (subarray) or structured dtype's kind is 'V'; fields also catches a numeric base with named fields)
        dtype = np.dtype(self.dtype)
        if dtype.kind not in "biufc" or dtype.fields is not None:
            raise NotImplementedError(f"sklearn.preprocessing.OneHotEncoder(dtype={dtype!r}) is not in Sagebrush's sklearn "
                                      "0.x subset: use a numeric dtype such as np.float64")
        _sk_limits.budget(_sk_limits.MATRIX_CELLS, (n_samples, n_outputs), "OneHotEncoder output")
        output = np.zeros((n_samples, n_outputs), dtype=dtype)

        offset = 0
        columns_with_unknown = []
        for i, (column, cats) in enumerate(zip(columns, self.categories_)):
            mapping = {_category_key(value): index for index, value in enumerate(cats.tolist())}
            drop = None if self.drop_idx_ is None else self.drop_idx_[i]
            has_unknown = False
            for sample, value in enumerate(column.tolist()):
                index = mapping.get(_category_key(value))
                if index is None:
                    has_unknown = True
                elif index != drop:
                    j = index - int(drop is not None and index > drop)
                    output[sample, offset + j] = 1
            if has_unknown:
                if self.handle_unknown == "error":
                    diff = _unknown_repr(column, mapping)
                    raise ValueError(f"Found unknown categories {diff} in column {i} during transform")
                if column.dtype.kind == "b":
                    # (scikit-learn sets each unknown value of a bool column to categories_[i][0], so to its truth
                    # value, then looks every value up among the categories: a truth value that is not one of them
                    # is refused, B1851)
                    filler = bool(cats[0])
                    for value in column.tolist():
                        value = value if _category_key(value) in mapping else filler
                        if _category_key(value) not in mapping:
                            raise ValueError(f"y contains previously unseen labels: {KeyError(np.bool_(value))}")
                columns_with_unknown.append(i)
            offset += self._n_features_outs[i]

        if columns_with_unknown and (self.drop is not None or self.handle_unknown == "warn"):
            destination = ("the infrequent category." if self.handle_unknown in {"infrequent_if_exist", "warn"}
                           else "all zeros")
            warnings.warn(f"Found unknown categories in columns {columns_with_unknown} during transform. "
                          f"These unknown categories will be encoded as {destination}", UserWarning)
        return output

    def get_feature_names_out(self, input_features=None):
        check_is_fitted(self, "categories_")
        input_features = _check_feature_names_in(self, input_features)
        if self.feature_name_combiner == "concat":
            combine = lambda feature, category: feature + "_" + str(category)
        else:
            combine = self.feature_name_combiner
            example = combine("feature", "category")
            if not isinstance(example, str):
                raise TypeError("When `feature_name_combiner` is a callable, it should return a Python string. "
                                f"Got {type(example)} instead.")

        names = []
        for i, cats in enumerate(self.categories_):
            drop = None if self.drop_idx_ is None else self.drop_idx_[i]
            for index, category in enumerate(cats):
                if index != drop:
                    names.append(combine(input_features[i], category))
        return np.asarray(names, dtype=object)

    def inverse_transform(self, X):
        raise NotImplementedError("sklearn.preprocessing.OneHotEncoder.inverse_transform is not in Sagebrush's sklearn 0.x subset")

    def __sklearn_tags__(self):
        tags = super().__sklearn_tags__()
        tags.input_tags.categorical = True
        tags.input_tags.allow_nan = True
        return tags
