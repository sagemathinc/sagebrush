"""Exhaustive search over a grid of parameters, from scikit-learn 1.9.1's sklearn/model_selection/_search.py:
ParameterGrid and GridSearchCV, fitting each candidate on each split in turn (as n_jobs=None does).

One difference from scikit-learn: each param_<name> column of cv_results_ is a plain numpy array (of object dtype
for strings and other values a numeric array can't hold), where scikit-learn makes a numpy.ma.MaskedArray, which
Sagebrush's numpy doesn't have yet. The mask is needed only by a list of grids in which some candidate lacks a
parameter; that search is refused. Metadata routing and callbacks are not in Sagebrush's sklearn 0.x subset."""

import numbers
import operator
import time
import warnings
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from copy import deepcopy
from functools import partial, reduce
from itertools import product

import numpy as np

from .._sk_tags import get_tags
from ..base import BaseEstimator, MetaEstimatorMixin, _fit_context, clone, is_classifier
from ..exceptions import NotFittedError
from ..metrics._sk_scorer import _check_multimetric_scoring, _MultimetricScorer, check_scoring, get_scorer_names
from ..pipeline import _raise_for_params
from ..utils._sk_available_if import available_if
from ..utils._sk_param import StrOptions, _SkHasMethods
from ..utils.validation import check_is_fitted, indexable
from ._sk_split import check_cv
from ._sk_validation import (
    _aggregate_score_dicts,
    _check_method_params,
    _fit_and_score,
    _insert_error_scores,
    _normalize_score_results,
    _sk_routing_refused,
    _warn_or_raise_about_fit_failures,
)


class ParameterGrid:
    """Grid of parameters with a discrete number of values for each."""

    def __init__(self, param_grid):
        if not isinstance(param_grid, (Mapping, Iterable)):
            raise TypeError(
                f"Parameter grid should be a dict or a list, got: {param_grid!r} of"
                f" type {type(param_grid).__name__}")

        if isinstance(param_grid, Mapping):
            # wrap dictionary in a singleton list to support either dict or list of dicts
            param_grid = [param_grid]

        # check if all entries are dictionaries of lists
        for grid in param_grid:
            if not isinstance(grid, dict):
                raise TypeError(f"Parameter grid is not a dict ({grid!r})")
            for key, value in grid.items():
                if isinstance(value, np.ndarray) and value.ndim > 1:
                    raise ValueError(
                        f"Parameter array for {key!r} should be one-dimensional, got:"
                        f" {value!r} with shape {value.shape}")
                if isinstance(value, str) or not isinstance(value, (np.ndarray, Sequence)):
                    raise TypeError(
                        f"Parameter grid for parameter {key!r} needs to be a list or a"
                        f" numpy array, but got {value!r} (of type "
                        f"{type(value).__name__}) instead. Single values "
                        "need to be wrapped in a list with one element.")
                if len(value) == 0:
                    raise ValueError(
                        f"Parameter grid for parameter {key!r} need "
                        f"to be a non-empty sequence, got: {value!r}")

        self.param_grid = param_grid

    def __iter__(self):
        """Iterate over the points in the grid."""
        for p in self.param_grid:
            # Always sort the keys of a dictionary, for reproducibility
            items = sorted(p.items())
            if not items:
                yield {}
            else:
                keys, values = zip(*items)
                for v in product(*values):
                    params = dict(zip(keys, v))
                    yield params

    def __len__(self):
        """Number of points on the grid."""
        # Product function that can handle iterables (np.prod can't).
        product_ = partial(reduce, operator.mul)
        return sum(product_(len(v) for v in p.values()) if p else 1 for p in self.param_grid)

    def __getitem__(self, ind):
        """Get the parameters that would be ``ind``th in iteration."""
        # This is used to make discrete sampling without replacement memory efficient.
        for sub_grid in self.param_grid:
            if not sub_grid:
                if ind == 0:
                    return {}
                else:
                    ind -= 1
                    continue

            # Reverse so most frequent cycling parameter comes first
            keys, values_lists = zip(*sorted(sub_grid.items())[::-1])
            sizes = [len(v_list) for v_list in values_lists]
            total = np.prod(sizes)

            if ind >= total:
                # Try the next grid
                ind -= total
            else:
                out = {}
                for key, v_list, n in zip(keys, values_lists, sizes):
                    ind, offset = divmod(ind, n)
                    out[key] = v_list[offset]
                return out

        raise IndexError("ParameterGrid index out of range")


def _check_refit(search_cv, attr):
    if not search_cv.refit:
        raise AttributeError(
            f"This {type(search_cv).__name__} instance was initialized with "
            f"`refit=False`. {attr} is available only after refitting on the best "
            "parameters. You can refit an estimator manually using the "
            "`best_params_` attribute")


def _search_estimator_has(attr, read):
    """Check if we can delegate a method to the underlying estimator (read reads that method, the attribute
    named attr)."""

    def check(self):
        _check_refit(self, attr)
        try:
            best = self.best_estimator_
        except AttributeError:
            # raise an AttributeError if `attr` does not exist
            read(self.estimator)
            return True
        # raise an AttributeError if `attr` does not exist
        read(best)
        return True

    return check


def _sk_masked_refused(name):
    raise NotImplementedError(
        "sklearn.model_selection.%s over a list of grids in which some candidate lacks a parameter is not in "
        "Sagebrush's sklearn 0.x subset: its cv_results_ masks that parameter with numpy.ma, which Sagebrush's "
        "numpy doesn't have yet" % name)


def _yield_array_for_each_param(candidate_params):
    """Yield an array for each param (scikit-learn's _yield_masked_array_for_each_param, without the mask: every
    candidate has every parameter, as the search checked before fitting)."""
    n_candidates = len(candidate_params)
    param_results = defaultdict(dict)

    for cand_idx, params in enumerate(candidate_params):
        for name, value in params.items():
            param_results["param_%s" % name][cand_idx] = value

    for key, param_result in param_results.items():
        param_list = list(param_result.values())
        try:
            arr = np.array(param_list)
        except ValueError:
            # This can happen when param_list contains lists of different lengths, for example:
            # param_list=[[1], [2, 3]]
            arr_dtype = np.dtype(object)
        else:
            # There are two cases when we don't use the automatically inferred dtype when creating the array and
            # we use object instead:
            # - string dtype
            # - when array.ndim > 1, that means that param_list was something like a list of same-size sequences,
            #   which gets turned into a multi-dimensional array but we want a 1d array
            arr_dtype = arr.dtype if arr.dtype.kind != "U" and arr.ndim == 1 else object

        arr = np.empty(n_candidates, dtype=arr_dtype)
        for index, value in param_result.items():
            arr[index] = value
        yield (key, arr)


def _sk_rank_min(a):
    # (scipy.stats.rankdata(a, method="min") for an array without NaN: 1 plus the number of smaller values)
    s = np.sort(a)
    return np.searchsorted(s, a, side="left") + 1


_SK_SEARCH_CONSTRAINTS = {
    "estimator": [_SkHasMethods(["fit"], [lambda e: e.fit])],
    "scoring": [StrOptions(set(get_scorer_names())), callable, list, tuple, dict, None],
    "n_jobs": [numbers.Integral, None],
    "refit": ["boolean", str, callable],
    "cv": ["cv_object"],
    "verbose": ["verbose"],
    "pre_dispatch": [numbers.Integral, str],
    "error_score": [StrOptions({"raise"}), numbers.Real],
    "return_train_score": ["boolean"],
}


class BaseSearchCV(MetaEstimatorMixin, BaseEstimator):
    """Abstract base class for hyper parameter search with cross-validation."""

    _parameter_constraints: dict = dict(_SK_SEARCH_CONSTRAINTS)

    def __init__(self, estimator, *, scoring=None, n_jobs=None, refit=True, cv=None, verbose=0,
                 pre_dispatch="2*n_jobs", error_score=np.nan, return_train_score=True):
        self.scoring = scoring
        self.estimator = estimator
        self.n_jobs = n_jobs
        self.refit = refit
        self.cv = cv
        self.verbose = verbose
        self.pre_dispatch = pre_dispatch
        self.error_score = error_score
        self.return_train_score = return_train_score

    def __sklearn_tags__(self):
        tags = super().__sklearn_tags__()
        sub_estimator_tags = get_tags(self.estimator)
        tags.estimator_type = sub_estimator_tags.estimator_type
        tags.classifier_tags = deepcopy(sub_estimator_tags.classifier_tags)
        tags.regressor_tags = deepcopy(sub_estimator_tags.regressor_tags)
        # allows cross-validation to see 'precomputed' metrics
        tags.input_tags.pairwise = sub_estimator_tags.input_tags.pairwise
        tags.input_tags.sparse = sub_estimator_tags.input_tags.sparse
        tags.array_api_support = sub_estimator_tags.array_api_support
        return tags

    def score(self, X, y=None, **params):
        """Return the score on the given data, if the estimator has been refit."""
        _check_refit(self, "score")
        check_is_fitted(self)

        _raise_for_params(params, self, "score")
        score_params = dict()

        if self.scorer_ is None:
            raise ValueError("No score function explicitly defined, "
                             "and the estimator doesn't provide one %s" % self.best_estimator_)
        if isinstance(self.scorer_, dict):
            if self.multimetric_:
                scorer = self.scorer_[self.refit]
            else:
                scorer = self.scorer_
            return scorer(self.best_estimator_, X, y, **score_params)

        # callable
        score = self.scorer_(self.best_estimator_, X, y, **score_params)
        if self.multimetric_:
            score = score[self.refit]
        return score

    @available_if(_search_estimator_has("score_samples", lambda e: e.score_samples))
    def score_samples(self, X):
        """Call score_samples on the estimator with the best found parameters."""
        check_is_fitted(self)
        return self.best_estimator_.score_samples(X)

    @available_if(_search_estimator_has("predict", lambda e: e.predict))
    def predict(self, X):
        """Call predict on the estimator with the best found parameters."""
        check_is_fitted(self)
        return self.best_estimator_.predict(X)

    @available_if(_search_estimator_has("predict_proba", lambda e: e.predict_proba))
    def predict_proba(self, X):
        """Call predict_proba on the estimator with the best found parameters."""
        check_is_fitted(self)
        return self.best_estimator_.predict_proba(X)

    @available_if(_search_estimator_has("predict_log_proba", lambda e: e.predict_log_proba))
    def predict_log_proba(self, X):
        """Call predict_log_proba on the estimator with the best found parameters."""
        check_is_fitted(self)
        return self.best_estimator_.predict_log_proba(X)

    @available_if(_search_estimator_has("decision_function", lambda e: e.decision_function))
    def decision_function(self, X):
        """Call decision_function on the estimator with the best found parameters."""
        check_is_fitted(self)
        return self.best_estimator_.decision_function(X)

    @available_if(_search_estimator_has("transform", lambda e: e.transform))
    def transform(self, X):
        """Call transform on the estimator with the best found parameters."""
        check_is_fitted(self)
        return self.best_estimator_.transform(X)

    @available_if(_search_estimator_has("inverse_transform", lambda e: e.inverse_transform))
    def inverse_transform(self, X):
        """Call inverse_transform on the estimator with the best found params."""
        check_is_fitted(self)
        return self.best_estimator_.inverse_transform(X)

    @property
    def n_features_in_(self):
        """Number of features seen during :term:`fit`."""
        # For consistency with other estimators we raise an AttributeError so that hasattr() fails if the search
        # estimator isn't fitted.
        try:
            check_is_fitted(self)
        except NotFittedError as nfe:
            raise AttributeError(
                "{} object has no n_features_in_ attribute.".format(self.__class__.__name__)) from nfe

        return self.best_estimator_.n_features_in_

    @property
    def classes_(self):
        """Class labels."""
        _search_estimator_has("classes_", lambda e: e.classes_)(self)
        return self.best_estimator_.classes_

    def _run_search(self, evaluate_candidates):
        """Repeatedly calls `evaluate_candidates` to conduct a search."""
        raise NotImplementedError("_run_search not implemented.")

    def _check_refit_for_multimetric(self, scores):
        """Check `refit` is compatible with `scores` is valid"""
        multimetric_refit_msg = (
            "For multi-metric scoring, the parameter refit must be set to a "
            "scorer key or a callable to refit an estimator with the best "
            "parameter setting on the whole data and make the best_* "
            "attributes available for that metric. If this is not needed, "
            f"refit should be set to False explicitly. {self.refit!r} was "
            "passed.")

        valid_refit_dict = isinstance(self.refit, str) and self.refit in scores

        if self.refit is not False and not valid_refit_dict and not callable(self.refit):
            raise ValueError(multimetric_refit_msg)

    @staticmethod
    def _select_best_index(refit, refit_metric, results):
        """Select index of the best combination of hyperparemeters."""
        if callable(refit):
            # If callable, refit is expected to return the index of the best parameter set.
            best_index = refit(results)
            if not isinstance(best_index, numbers.Integral):
                raise TypeError("best_index_ returned is not an integer")
            if best_index < 0 or best_index >= len(results["params"]):
                raise IndexError("best_index_ index out of range")
        else:
            best_index = results[f"rank_test_{refit_metric}"].argmin()
        return best_index

    def _get_scorers(self):
        """Get the scorer(s) to be used."""
        refit_metric = "score"

        if callable(self.scoring):
            scorers = self.scoring
        elif self.scoring is None or isinstance(self.scoring, str):
            scorers = check_scoring(self.estimator, self.scoring)
        else:
            scorers = _check_multimetric_scoring(self.estimator, self.scoring)
            self._check_refit_for_multimetric(scorers)
            refit_metric = self.refit
            scorers = _MultimetricScorer(scorers=scorers, raise_exc=(self.error_score == "raise"))

        return scorers, refit_metric

    def _check_scorers_accept_sample_weight(self):
        scorers, _ = self._get_scorers()
        # In the multimetric case, warn the user for each scorer separately
        if isinstance(scorers, _MultimetricScorer):
            for name, scorer in scorers._sk_scorers.items():
                if not scorer._sk_accept_sample_weight():
                    warnings.warn(
                        f"The scoring {name}={scorer} does not support sample_weight, "
                        "which may lead to statistically incorrect results when "
                        f"fitting {self} with sample_weight. ")
            return scorers._sk_accept_sample_weight()
        # In most cases, scorers is a Scorer object, but it's a function when user passes scoring=function
        try:
            accept = scorers._sk_accept_sample_weight()
        except AttributeError:
            from ..metrics._sk_scorer import _sk_takes_sample_weight
            accept = _sk_takes_sample_weight(scorers)
        if not accept:
            warnings.warn(
                f"The scoring {scorers} does not support sample_weight, "
                "which may lead to statistically incorrect results when "
                f"fitting {self} with sample_weight. ")
        return accept

    def _sk_routed_params_for_fit(self, params):
        """The fit, split and score parameters (scikit-learn's _get_routed_params_for_fit with routing off)."""
        params = params.copy()
        groups = params.pop("groups", None)
        # sample_weight is forwarded to the scorer if it's set and the scorer accepts it (for _MultimetricScorer,
        # if any scorer accepts it).
        score_kwargs = {}
        if params.get("sample_weight") is not None and self._check_scorers_accept_sample_weight():
            score_kwargs["sample_weight"] = params["sample_weight"]
        return params, {"groups": groups}, score_kwargs

    def _sk_check_candidates(self, candidate_params):
        # (every candidate must have every parameter: see the module's docstring)
        keys = None
        for params in candidate_params:
            if keys is None:
                keys = set(params)
            elif set(params) != keys:
                _sk_masked_refused(type(self).__name__)

    @_fit_context(
        # *SearchCV.estimator is not validated yet
        prefer_skip_nested_validation=False
    )
    def fit(self, X, y=None, **params):
        """Run fit with all sets of parameters."""
        _sk_routing_refused()
        scorers, refit_metric = self._get_scorers()

        X, y = indexable(X, y)
        params = _check_method_params(X, params=params)
        fit_params, split_params, score_params = self._sk_routed_params_for_fit(params)

        self._checked_cv_orig = check_cv(self.cv, y, classifier=is_classifier(self.estimator))
        self.n_splits_ = self._checked_cv_orig.get_n_splits(X, y, **split_params)

        base_estimator = clone(self.estimator)

        fit_and_score_kwargs = dict(
            scorer=scorers,
            fit_params=fit_params,
            score_params=score_params,
            return_train_score=self.return_train_score,
            return_n_test_samples=True,
            return_times=True,
            return_parameters=False,
            error_score=self.error_score,
            verbose=self.verbose,
        )
        results = {}
        all_candidate_params = []
        all_out = []
        all_more_results = defaultdict(list)

        def evaluate_candidates(candidate_params, cv=None, more_results=None):
            nonlocal results
            cv = cv or self._checked_cv_orig
            candidate_params = list(candidate_params)
            self._sk_check_candidates(all_candidate_params + candidate_params)
            n_candidates = len(candidate_params)
            n_splits = self.n_splits_

            cv_splits = list(cv.split(X, y, **split_params))
            if len(cv_splits) != n_splits:
                raise ValueError(
                    f"cv.split and cv.get_n_splits return inconsistent results. "
                    f"Expected {n_splits} splits, got {len(cv_splits)}")

            if self.verbose > 0:
                print("Fitting {0} folds for each of {1} candidates,"
                      " totalling {2} fits".format(n_splits, n_candidates, n_candidates * n_splits))

            out = [
                _fit_and_score(
                    clone(base_estimator), X, y, train=train, test=test, parameters=parameters,
                    split_progress=(split_idx, n_splits), candidate_progress=(cand_idx, n_candidates),
                    **fit_and_score_kwargs)
                for (cand_idx, parameters), (split_idx, (train, test))
                in product(enumerate(candidate_params), enumerate(cv_splits))
            ]

            if len(out) < 1:
                raise ValueError("No fits were performed. Was the CV iterator empty? Were there no candidates?")

            _warn_or_raise_about_fit_failures(out, self.error_score)

            # For callable self.scoring, the return type is only know after calling. If the return type is a
            # dictionary, the error scores can now be inserted with the correct key. The type checking of out will
            # be done in `_insert_error_scores`.
            if callable(self.scoring):
                _insert_error_scores(out, self.error_score)

            all_candidate_params.extend(candidate_params)
            all_out.extend(out)

            if more_results is not None:
                for key, value in more_results.items():
                    all_more_results[key].extend(value)

            results = self._format_results(all_candidate_params, n_splits, all_out, all_more_results)

            return results

        self._run_search(evaluate_candidates)

        # multimetric is determined here because in the case of a callable self.scoring the return type is only
        # known after calling
        first_test_score = all_out[0]["test_scores"]
        self.multimetric_ = isinstance(first_test_score, dict)

        # check refit_metric now for a callable scorer that is multimetric
        if callable(self.scoring) and self.multimetric_:
            self._check_refit_for_multimetric(first_test_score)
            refit_metric = self.refit

        # For multi-metric evaluation, store the best_index_, best_params_ and best_score_ iff refit is one of the
        # scorer names. In single metric evaluation, refit_metric is "score"
        if self.refit or not self.multimetric_:
            self.best_index_ = self._select_best_index(self.refit, refit_metric, results)
            if not callable(self.refit):
                # With a non-custom callable, we can select the best score based on the best index
                self.best_score_ = results[f"mean_test_{refit_metric}"][self.best_index_]
            self.best_params_ = results["params"][self.best_index_]

        if self.refit:
            # here we clone the estimator as well as the parameters, since sometimes the parameters themselves
            # might be estimators, e.g. when we search over different estimators in a pipeline.
            self.best_estimator_ = clone(base_estimator).set_params(**clone(self.best_params_, safe=False))

            refit_start_time = time.time()
            if y is not None:
                self.best_estimator_.fit(X, y, **fit_params)
            else:
                self.best_estimator_.fit(X, **fit_params)
            refit_end_time = time.time()
            self.refit_time_ = refit_end_time - refit_start_time

            try:
                self.feature_names_in_ = self.best_estimator_.feature_names_in_
            except AttributeError:
                pass

        # Store the only scorer not as a dict for single metric evaluation
        if isinstance(scorers, _MultimetricScorer):
            self.scorer_ = scorers._sk_scorers
        else:
            self.scorer_ = scorers

        self.cv_results_ = results

        return self

    def _format_results(self, candidate_params, n_splits, out, more_results=None):
        n_candidates = len(candidate_params)
        out = _aggregate_score_dicts(out)

        results = dict(more_results or {})
        for key, val in results.items():
            # each value is a list (as per evaluate_candidate's convention); we convert it to an array for
            # consistency with the other keys
            results[key] = np.asarray(val)

        def _store(key_name, array, weights=None, splits=False, rank=False):
            """A small helper to store the scores/times to the cv_results_"""
            # When iterated first by splits, then by parameters, we want `array` to have `n_candidates` rows and
            # `n_splits` cols.
            array = np.array(array, dtype=np.float64).reshape(n_candidates, n_splits)
            if splits:
                for split_idx in range(n_splits):
                    # Uses closure to alter the results
                    results["split%d_%s" % (split_idx, key_name)] = array[:, split_idx]

            array_means = np.average(array, axis=1, weights=weights)
            results["mean_%s" % key_name] = array_means

            if key_name.startswith(("train_", "test_")) and np.any(~np.isfinite(array_means)):
                warnings.warn(
                    f"One or more of the {key_name.split('_')[0]} scores are non-finite: {array_means}",
                    category=UserWarning)

            # Weighted std is not directly available in numpy
            array_stds = np.sqrt(np.average((array - array_means[:, np.newaxis]) ** 2, axis=1, weights=weights))
            results["std_%s" % key_name] = array_stds

            if rank:
                # When the fit/scoring fails `array_means` contains NaNs, we will exclude them from the ranking
                # process and consider them as tied with the worst performers.
                if np.isnan(array_means).all():
                    # All fit/scoring routines failed.
                    rank_result = np.ones_like(array_means, dtype=np.int32)
                else:
                    min_array_means = np.nanmin(array_means) - 1
                    array_means = np.where(np.isnan(array_means), min_array_means, array_means)
                    rank_result = _sk_rank_min(-array_means).astype(np.int32, copy=False)
                results["rank_%s" % key_name] = rank_result

        _store("fit_time", out["fit_time"])
        _store("score_time", out["score_time"])
        # Store a list of param dicts at the key 'params'
        for param, arr in _yield_array_for_each_param(candidate_params):
            results[param] = arr
        results["params"] = candidate_params

        test_scores_dict = _normalize_score_results(out["test_scores"])
        if self.return_train_score:
            train_scores_dict = _normalize_score_results(out["train_scores"])

        for scorer_name in test_scores_dict:
            # Computed the (weighted) mean and std for test scores alone
            _store("test_%s" % scorer_name, test_scores_dict[scorer_name], splits=True, rank=True, weights=None)
            if self.return_train_score:
                _store("train_%s" % scorer_name, train_scores_dict[scorer_name], splits=True)

        return results


class GridSearchCV(BaseSearchCV):
    """Exhaustive search over specified parameter values for an estimator."""

    _parameter_constraints: dict = {
        **_SK_SEARCH_CONSTRAINTS,
        "param_grid": [dict, list],
    }

    def __init__(self, estimator, param_grid, *, scoring=None, n_jobs=None, refit=True, cv=None, verbose=0,
                 pre_dispatch="2*n_jobs", error_score=np.nan, return_train_score=False):
        super().__init__(estimator=estimator, scoring=scoring, n_jobs=n_jobs, refit=refit, cv=cv, verbose=verbose,
                         pre_dispatch=pre_dispatch, error_score=error_score, return_train_score=return_train_score)
        self.param_grid = param_grid

    def _run_search(self, evaluate_candidates):
        """Search all candidates in param_grid"""
        candidate_params = ParameterGrid(self.param_grid)
        self._sk_check_candidates(candidate_params)
        evaluate_candidates(candidate_params)
