"""Cross-validation, from scikit-learn 1.9.1's sklearn/model_selection/_validation.py: cross_validate and
cross_val_score, fitting and scoring each split in turn (as n_jobs=None does; any n_jobs runs the same way, one split
after another). Metadata routing is not in Sagebrush's sklearn 0.x subset."""

import numbers
import time
import warnings
from collections import Counter
from contextlib import suppress
from numbers import Integral, Real
from traceback import format_exc

import numpy as np

from .._sk_config import get_config
from .._sk_tags import get_tags
from ..base import _sk_has, clone, is_classifier
from ..exceptions import FitFailedWarning
from ..metrics._sk_scorer import _MultimetricScorer, check_scoring, get_scorer_names
from ..utils._sk_indexing import _safe_indexing
from ..utils._sk_param import StrOptions, _SkHasMethods, validate_call
from ..utils.validation import _make_indexable, _num_samples, indexable
from ._sk_split import check_cv


def _sk_routing_refused():
    if get_config()["enable_metadata_routing"]:
        raise NotImplementedError("sklearn's metadata routing is not in Sagebrush's sklearn 0.x subset")


def _is_arraylike(x):
    """Returns whether the input is array-like."""
    return _sk_has(x, lambda v: v.__len__) or _sk_has(x, lambda v: v.shape) or _sk_has(x, lambda v: v.__array__)


def _check_method_params(X, params, indices=None):
    """Check and validate the parameters passed to a specific method like `fit` (sklearn/utils/validation.py)."""
    method_params_validated = {}
    for param_key, param_value in params.items():
        if not _is_arraylike(param_value) or _num_samples(param_value) != _num_samples(X):
            # Non-indexable pass-through (for now for backward-compatibility).
            method_params_validated[param_key] = param_value
        else:
            # Any other method_params should support indexing (e.g. for cross-validation).
            method_params_validated[param_key] = _make_indexable(param_value)
            method_params_validated[param_key] = _safe_indexing(method_params_validated[param_key], indices)
    return method_params_validated


def _safe_split(estimator, X, y, indices, train_indices=None):
    """Create subset of dataset and properly handle kernels (sklearn/utils/metaestimators.py)."""
    if get_tags(estimator).input_tags.pairwise:
        if not _sk_has(X, lambda v: v.shape):
            raise ValueError("Precomputed kernels or affinity matrices have to be passed as arrays or sparse matrices.")
        # X is a precomputed square kernel matrix
        if X.shape[0] != X.shape[1]:
            raise ValueError("X should be a square kernel matrix")
        # (X[np.ix_(rows, columns)])
        columns = indices if train_indices is None else train_indices
        X_subset = X[np.asarray(indices)[:, np.newaxis], np.asarray(columns)]
    else:
        X_subset = _safe_indexing(X, indices)
    if y is not None:
        y_subset = _safe_indexing(y, indices)
    else:
        y_subset = None
    return X_subset, y_subset


def _short_format_time(t):
    # (joblib.logger.short_format_time)
    if t > 60:
        return "%4.1fmin" % (t / 60.0)
    return " %5.1fs" % (t)


def _sk_scoring_constraints(multimetric):
    return [StrOptions(set(get_scorer_names())), callable] + ([list, tuple, dict] if multimetric else []) + [None]


def cross_validate(estimator, X, y=None, *, groups=None, scoring=None, cv=None, n_jobs=None, verbose=0, params=None,
                   pre_dispatch="2*n_jobs", return_train_score=False, return_estimator=False, return_indices=False,
                   error_score=np.nan):
    """Evaluate metric(s) by cross-validation and also record fit/score times."""
    validate_call("cross_validate", {
        "estimator": [_SkHasMethods(["fit"], [lambda e: e.fit])],
        "X": ["array-like", "sparse matrix"],
        "y": ["array-like", None],
        "groups": ["array-like", None],
        "scoring": _sk_scoring_constraints(True),
        "cv": ["cv_object"],
        "n_jobs": [Integral, None],
        "verbose": ["verbose"],
        "params": [dict, None],
        "pre_dispatch": [Integral, str],
        "return_train_score": ["boolean"],
        "return_estimator": ["boolean"],
        "return_indices": ["boolean"],
        "error_score": [StrOptions({"raise"}), Real],
    }, dict(estimator=estimator, X=X, y=y, groups=groups, scoring=scoring, cv=cv, n_jobs=n_jobs, verbose=verbose,
            params=params, pre_dispatch=pre_dispatch, return_train_score=return_train_score,
            return_estimator=return_estimator, return_indices=return_indices, error_score=error_score))
    _sk_routing_refused()

    X, y = indexable(X, y)
    params = {} if params is None else params
    cv = check_cv(cv, y, classifier=is_classifier(estimator))

    scorers = check_scoring(estimator, scoring=scoring, raise_exc=(error_score == "raise"))

    indices = cv.split(X, y, groups=groups)
    if return_indices:
        # materialize the indices since we need to store them in the returned dict
        indices = list(indices)

    # We clone the estimator to make sure that all the folds are independent.
    results = [
        _fit_and_score(clone(estimator), X, y, scorer=scorers, train=train, test=test, verbose=verbose,
                       parameters=None, fit_params=params, score_params={},
                       return_train_score=return_train_score, return_times=True, return_estimator=return_estimator,
                       error_score=error_score)
        for train, test in indices
    ]

    _warn_or_raise_about_fit_failures(results, error_score)

    # For callable scoring, the return type is only know after calling. If the return type is a dictionary, the
    # error scores can now be inserted with the correct key.
    if callable(scoring):
        _insert_error_scores(results, error_score)

    results = _aggregate_score_dicts(results)

    ret = {}
    ret["fit_time"] = results["fit_time"]
    ret["score_time"] = results["score_time"]

    if return_estimator:
        ret["estimator"] = results["estimator"]

    if return_indices:
        ret["indices"] = {}
        ret["indices"]["train"], ret["indices"]["test"] = zip(*indices)

    test_scores_dict = _normalize_score_results(results["test_scores"])
    if return_train_score:
        train_scores_dict = _normalize_score_results(results["train_scores"])

    for name in test_scores_dict:
        ret["test_%s" % name] = test_scores_dict[name]
        if return_train_score:
            key = "train_%s" % name
            ret[key] = train_scores_dict[name]

    return ret


def _insert_error_scores(results, error_score):
    """Insert error in `results` by replacing them inplace with `error_score`."""
    successful_score = None
    failed_indices = []
    for i, result in enumerate(results):
        if result["fit_error"] is not None:
            failed_indices.append(i)
        elif successful_score is None:
            successful_score = result["test_scores"]

    if isinstance(successful_score, dict):
        formatted_error = {name: error_score for name in successful_score}
        for i in failed_indices:
            results[i]["test_scores"] = formatted_error.copy()
            if "train_scores" in results[i]:
                results[i]["train_scores"] = formatted_error.copy()


def _normalize_score_results(scores, scaler_score_key="score"):
    """Creates a scoring dictionary based on the type of `scores`"""
    if isinstance(scores[0], dict):
        # multimetric scoring
        return _aggregate_score_dicts(scores)
    # scaler
    return {scaler_score_key: scores}


def _warn_or_raise_about_fit_failures(results, error_score):
    fit_errors = [result["fit_error"] for result in results if result["fit_error"] is not None]
    if fit_errors:
        num_failed_fits = len(fit_errors)
        num_fits = len(results)
        fit_errors_counter = Counter(fit_errors)
        delimiter = "-" * 80 + "\n"
        fit_errors_summary = "\n".join(f"{delimiter}{n} fits failed with the following error:\n{error}"
                                       for error, n in fit_errors_counter.items())

        if num_failed_fits == num_fits:
            all_fits_failed_message = (
                f"\nAll the {num_fits} fits failed.\n"
                "It is very likely that your model is misconfigured.\n"
                "You can try to debug the error by setting error_score='raise'.\n\n"
                f"Below are more details about the failures:\n{fit_errors_summary}")
            raise ValueError(all_fits_failed_message)

        else:
            some_fits_failed_message = (
                f"\n{num_failed_fits} fits failed out of a total of {num_fits}.\n"
                "The score on these train-test partitions for these parameters"
                f" will be set to {error_score}.\n"
                "If these failures are not expected, you can try to debug them "
                "by setting error_score='raise'.\n\n"
                f"Below are more details about the failures:\n{fit_errors_summary}")
            warnings.warn(some_fits_failed_message, FitFailedWarning)


def cross_val_score(estimator, X, y=None, *, groups=None, scoring=None, cv=None, n_jobs=None, verbose=0, params=None,
                    pre_dispatch="2*n_jobs", error_score=np.nan):
    """Evaluate a score by cross-validation."""
    validate_call("cross_val_score", {
        "estimator": [_SkHasMethods(["fit"], [lambda e: e.fit])],
        "X": ["array-like", "sparse matrix"],
        "y": ["array-like", None],
        "groups": ["array-like", None],
        "scoring": _sk_scoring_constraints(False),
        "cv": ["cv_object"],
        "n_jobs": [Integral, None],
        "verbose": ["verbose"],
        "params": [dict, None],
        "pre_dispatch": [Integral, str, None],
        "error_score": [StrOptions({"raise"}), Real],
    }, dict(estimator=estimator, X=X, y=y, groups=groups, scoring=scoring, cv=cv, n_jobs=n_jobs, verbose=verbose,
            params=params, pre_dispatch=pre_dispatch, error_score=error_score))
    # To ensure multimetric format is not supported
    scorer = check_scoring(estimator, scoring=scoring)

    cv_results = cross_validate(estimator=estimator, X=X, y=y, groups=groups, scoring={"score": scorer}, cv=cv,
                                n_jobs=n_jobs, verbose=verbose, params=params, pre_dispatch=pre_dispatch,
                                error_score=error_score)
    return cv_results["test_score"]


def _fit_and_score(estimator, X, y, *, scorer, train, test, verbose, parameters, fit_params, score_params,
                   return_train_score=False, return_parameters=False, return_n_test_samples=False,
                   return_times=False, return_estimator=False, split_progress=None, candidate_progress=None,
                   error_score=np.nan):
    """Fit estimator and compute scores for a given dataset split."""
    train, test = np.asarray(train), np.asarray(test)

    if not isinstance(error_score, numbers.Number) and error_score != "raise":
        raise ValueError(
            "error_score must be the string 'raise' or a numeric value. "
            "(Hint: if using 'raise', please make sure that it has been "
            "spelled correctly.)")

    progress_msg = ""
    if verbose > 2:
        if split_progress is not None:
            progress_msg = f" {split_progress[0] + 1}/{split_progress[1]}"
        if candidate_progress and verbose > 9:
            progress_msg += f"; {candidate_progress[0] + 1}/{candidate_progress[1]}"

    if verbose > 1:
        if parameters is None:
            params_msg = ""
        else:
            sorted_keys = sorted(parameters)  # Ensure deterministic o/p
            params_msg = ", ".join(f"{k}={parameters[k]}" for k in sorted_keys)
    if verbose > 9:
        start_msg = f"[CV{progress_msg}] START {params_msg}"
        print(f"{start_msg}{(80 - len(start_msg)) * '.'}")

    # Adjust length of sample weights
    fit_params = fit_params if fit_params is not None else {}
    fit_params = _check_method_params(X, params=fit_params, indices=train)
    score_params = score_params if score_params is not None else {}
    score_params_train = _check_method_params(X, params=score_params, indices=train)
    score_params_test = _check_method_params(X, params=score_params, indices=test)

    if parameters is not None:
        # here we clone the parameters, since sometimes the parameters themselves might be estimators, e.g. when
        # we search over different estimators in a pipeline.
        estimator = estimator.set_params(**clone(parameters, safe=False))

    start_time = time.time()

    X_train, y_train = _safe_split(estimator, X, y, train)
    X_test, y_test = _safe_split(estimator, X, y, test, train)

    result = {}
    try:
        if y_train is None:
            estimator.fit(X_train, **fit_params)
        else:
            estimator.fit(X_train, y_train, **fit_params)

    except Exception:
        # Note fit time as time until error
        fit_time = time.time() - start_time
        score_time = 0.0
        if error_score == "raise":
            raise
        elif isinstance(error_score, numbers.Number):
            if isinstance(scorer, _MultimetricScorer):
                test_scores = {name: error_score for name in scorer._sk_scorers}
                if return_train_score:
                    train_scores = test_scores.copy()
            else:
                test_scores = error_score
                if return_train_score:
                    train_scores = error_score
        result["fit_error"] = format_exc()
    else:
        result["fit_error"] = None

        fit_time = time.time() - start_time
        test_scores = _score(estimator, X_test, y_test, scorer, score_params_test, error_score)
        score_time = time.time() - start_time - fit_time
        if return_train_score:
            train_scores = _score(estimator, X_train, y_train, scorer, score_params_train, error_score)

    if verbose > 1:
        total_time = score_time + fit_time
        end_msg = f"[CV{progress_msg}] END "
        result_msg = params_msg + (";" if params_msg else "")
        if verbose > 2:
            if isinstance(test_scores, dict):
                for scorer_name in sorted(test_scores):
                    result_msg += f" {scorer_name}: ("
                    if return_train_score:
                        scorer_scores = train_scores[scorer_name]
                        result_msg += f"train={scorer_scores:.3f}, "
                    result_msg += f"test={test_scores[scorer_name]:.3f})"
            else:
                result_msg += ", score="
                if return_train_score:
                    result_msg += f"(train={train_scores:.3f}, test={test_scores:.3f})"
                else:
                    result_msg += f"{test_scores:.3f}"
        result_msg += f" total time={_short_format_time(total_time)}"

        # Right align the result_msg
        end_msg += "." * (80 - len(end_msg) - len(result_msg))
        end_msg += result_msg
        print(end_msg)

    result["test_scores"] = test_scores
    if return_train_score:
        result["train_scores"] = train_scores
    if return_n_test_samples:
        result["n_test_samples"] = _num_samples(X_test)
    if return_times:
        result["fit_time"] = fit_time
        result["score_time"] = score_time
    if return_parameters:
        result["parameters"] = parameters
    if return_estimator:
        result["estimator"] = estimator

    return result


def _score(estimator, X_test, y_test, scorer, score_params, error_score="raise"):
    """Compute the score(s) of an estimator on a given test set."""
    score_params = {} if score_params is None else score_params

    try:
        if y_test is None:
            scores = scorer(estimator, X_test, **score_params)
        else:
            scores = scorer(estimator, X_test, y_test, **score_params)
    except Exception:
        if isinstance(scorer, _MultimetricScorer):
            # If `_MultimetricScorer` raises exception, the `error_score` parameter is equal to "raise".
            raise
        else:
            if error_score == "raise":
                raise
            else:
                scores = error_score
                warnings.warn(
                    ("Scoring failed. The score on this train-test partition for "
                     f"these parameters will be set to {error_score}. Details: \n"
                     f"{format_exc()}"),
                    UserWarning)

    # Check non-raised error messages in `_MultimetricScorer`
    if isinstance(scorer, _MultimetricScorer):
        exception_messages = [(name, str_e) for name, str_e in scores.items() if isinstance(str_e, str)]
        if exception_messages:
            # error_score != "raise"
            for name, str_e in exception_messages:
                scores[name] = error_score
                warnings.warn(
                    ("Scoring failed. The score on this train-test partition for "
                     f"these parameters will be set to {error_score}. Details: \n"
                     f"{str_e}"),
                    UserWarning)

    error_msg = "scoring must return a number, got %s (%s) instead. (scorer=%s)"
    if isinstance(scores, dict):
        for name, score in scores.items():
            if _sk_has(score, lambda v: v.item):
                with suppress(ValueError):
                    # e.g. unwrap memmapped scalars
                    score = score.item()
            if not isinstance(score, numbers.Number):
                raise ValueError(error_msg % (score, type(score), name))
            scores[name] = score
    else:  # scalar
        if _sk_has(scores, lambda v: v.item):
            with suppress(ValueError):
                # e.g. unwrap memmapped scalars
                scores = scores.item()
        if not isinstance(scores, numbers.Number):
            raise ValueError(error_msg % (scores, type(scores), scorer))
    return scores


def _aggregate_score_dicts(scores):
    """Aggregate the list of dict to dict of np ndarray"""
    return {
        key: (np.asarray([score[key] for score in scores])
              if isinstance(scores[0][key], numbers.Number)
              else [score[key] for score in scores])
        for key in scores[0]
    }
