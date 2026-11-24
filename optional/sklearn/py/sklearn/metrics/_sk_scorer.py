"""Scorers, from scikit-learn 1.9.1's sklearn/metrics/_scorer.py: make_scorer, get_scorer, get_scorer_names,
check_scoring and the multimetric scorer cross_validate and GridSearchCV use. Every scorer name scikit-learn has is
known; a scorer whose metric is not in Sagebrush's sklearn 0.x subset raises NotImplementedError when it scores.
Metadata routing (set_score_request) is not in the subset."""

import copy
import warnings
from collections import Counter
from functools import partial
import inspect
from traceback import format_exc

import numpy as np

from ..base import _sk_has, is_classifier, is_regressor
from ..utils._sk_param import BOOLEAN, InvalidParameterError, _SkHasMethods, validate
from ..utils.multiclass import type_of_target
from ._sk_classification import accuracy_score, f1_score, precision_score, recall_score
from ._sk_regression import mean_absolute_error, mean_squared_error, r2_score, root_mean_squared_error


def _sk_not_in_subset(name):
    # (a metric scikit-learn has and the subset doesn't: its scorer exists, named as there, and refuses to score)
    def metric(y_true, y_pred, **kwargs):
        raise NotImplementedError("sklearn.metrics.%s is not in Sagebrush's sklearn 0.x subset" % name)
    metric.__name__ = metric.__qualname__ = name
    metric.__module__ = "sklearn.metrics"
    return metric


# (each response method a scorer can call, read by name as getattr(estimator, name, None) reads it)
_READ_RESPONSE = {
    "predict": lambda e: e.predict,
    "predict_proba": lambda e: e.predict_proba,
    "predict_log_proba": lambda e: e.predict_log_proba,
    "decision_function": lambda e: e.decision_function,
}


def _sk_response(estimator, method):
    read = _READ_RESPONSE.get(method)
    if read is None:
        raise NotImplementedError(
            "a scorer's response_method %r is not in Sagebrush's sklearn 0.x subset (it takes %s)"
            % (method, ", ".join(sorted(_READ_RESPONSE))))
    try:
        return read(estimator)
    except AttributeError:
        return None


def _check_response_method(estimator, response_method):
    """The first of the response methods the estimator has (sklearn/utils/validation.py)."""
    list_methods = [response_method] if isinstance(response_method, str) else response_method
    prediction_method = None
    for method in list_methods:
        prediction_method = prediction_method or _sk_response(estimator, method)
    if prediction_method is None:
        raise AttributeError(
            f"{estimator.__class__.__name__} has none of the following attributes: {', '.join(list_methods)}.")
    return prediction_method


def _get_response_values(estimator, X, response_method, pos_label=None):
    """The response values a scorer scores, and the positive label (sklearn/utils/_response.py)."""
    prediction_method = _check_response_method(estimator, response_method)
    if is_classifier(estimator):
        classes = estimator.classes_
        target_type = type_of_target(classes)
        if target_type == "binary":
            if pos_label is not None and pos_label not in classes.tolist():
                raise ValueError(f"pos_label={pos_label} is not a valid label: It should be one of {classes}")
            elif pos_label is None:
                pos_label = classes[-1]
        y_pred = prediction_method(X)
        if prediction_method.__name__ in ("predict_proba", "predict_log_proba"):
            if target_type == "binary" and y_pred.shape[1] < 2:
                raise ValueError(f"Got predict_proba of shape {y_pred.shape}, but need classifier with two classes.")
            if target_type == "binary":
                y_pred = y_pred[:, np.flatnonzero(classes == pos_label)[0]]
        elif prediction_method.__name__ == "decision_function":
            if target_type == "binary" and pos_label == classes[0]:
                y_pred = -1 * y_pred
    else:
        y_pred, pos_label = prediction_method(X), None
    return y_pred, pos_label


def _sk_takes_sample_weight(func):
    # (whether a scoring function's signature has sample_weight)
    return "sample_weight" in inspect.signature(func).parameters


def _cached_call(cache, estimator, response_method, *args, **kwargs):
    """Call estimator with method and args and kwargs."""
    if cache is not None and response_method in cache:
        return cache[response_method]
    result, _ = _get_response_values(estimator, *args, response_method=response_method, **kwargs)
    if cache is not None:
        cache[response_method] = result
    return result


def _get_func_repr_or_name(func):
    """Returns the name of the function or repr of a partial."""
    if isinstance(func, partial):
        return repr(func)
    return func.__name__


def _get_response_method_name(response_method):
    try:
        return response_method.__name__
    except AttributeError:
        return _get_response_method_name(response_method.func)


class _MultimetricScorer:
    """Callable for multimetric scoring used to avoid repeated calls to `predict_proba`, `predict`, and
    `decision_function`."""

    def __init__(self, *, scorers, raise_exc=True):
        self._sk_scorers = scorers
        self._raise_exc = raise_exc

    def __call__(self, estimator, *args, **kwargs):
        """Evaluate predicted target values."""
        scores = {}
        cache = {} if self._use_cache(estimator) else None
        cached_call = partial(_cached_call, cache)
        # (metadata routing is off: scorers all get the same arguments but sample_weight, which only those
        # whose metric takes it get)
        common_kwargs = {arg: value for arg, value in kwargs.items() if arg != "sample_weight"}
        sw = kwargs.get("sample_weight")
        for name, scorer in self._sk_scorers.items():
            params = {**common_kwargs,
                      **({"sample_weight": sw} if sw is not None and scorer._sk_accept_sample_weight() else {})}
            try:
                if isinstance(scorer, _BaseScorer):
                    score = scorer._sk_score(cached_call, estimator, *args, **params)
                else:
                    score = scorer(estimator, *args, **params)
                scores[name] = score
            except Exception as e:
                if self._raise_exc:
                    raise e
                else:
                    scores[name] = format_exc()
        return scores

    def __repr__(self):
        scorers = ", ".join([f'"{s}"' for s in self._sk_scorers])
        return f"MultiMetricScorer({scorers})"

    def _sk_accept_sample_weight(self):
        return any(scorer._sk_accept_sample_weight() for scorer in self._sk_scorers.values())

    def _use_cache(self, estimator):
        """Return True if using a cache is beneficial, thus when a response method will be called several time."""
        if len(self._sk_scorers) == 1:
            return False
        counter = Counter([_check_response_method(estimator, scorer._sk_response_method).__name__
                           for scorer in self._sk_scorers.values() if isinstance(scorer, _BaseScorer)])
        return any(val > 1 for val in counter.values())


class _BaseScorer:
    """Base scorer that is used as `scorer(estimator, X, y_true)`."""

    def __init__(self, score_func, sign, kwargs, response_method="predict"):
        self._score_func = score_func
        self._sign = sign
        self._kwargs = kwargs
        self._sk_response_method = response_method

    def _get_pos_label(self):
        if "pos_label" in self._kwargs:
            return self._kwargs["pos_label"]
        score_func_params = inspect.signature(self._score_func).parameters
        if "pos_label" in score_func_params:
            return score_func_params["pos_label"].default
        return None

    def _sk_accept_sample_weight(self):
        return "sample_weight" in inspect.signature(self._score_func).parameters

    def __repr__(self):
        sign_string = "" if self._sign > 0 else ", greater_is_better=False"
        response_method_string = f", response_method={self._sk_response_method!r}"
        kwargs_string = "".join([f", {k}={v}" for k, v in self._kwargs.items()])
        return (f"make_scorer({_get_func_repr_or_name(self._score_func)}{sign_string}"
                f"{response_method_string}{kwargs_string})")

    def __call__(self, estimator, X, y_true, *, sample_weight=None, **kwargs):
        """Evaluate predicted target values for X relative to y_true."""
        if kwargs:
            raise ValueError(
                f"Passing extra keyword arguments to {self.__class__.__name__}.None is only supported if"
                " enable_metadata_routing=True, which you can set using"
                " `sklearn.set_config`. See the User Guide"
                " <https://scikit-learn.org/stable/metadata_routing.html> for more"
                f" details. Extra parameters passed are: {set(kwargs)}")
        if sample_weight is not None:
            kwargs["sample_weight"] = sample_weight
        return self._sk_score(partial(_cached_call, None), estimator, X, y_true, **kwargs)

    def _warn_overlap(self, message, kwargs):
        _kwargs = set() if self._kwargs is None else set(self._kwargs.keys())
        overlap = _kwargs.intersection(kwargs.keys())
        if overlap:
            warnings.warn(f"{message} Overlapping parameters are: {overlap}", UserWarning)

    def set_score_request(self, **kwargs):
        """Metadata routing: not in Sagebrush's sklearn 0.x subset (scikit-learn raises unless it is enabled)."""
        raise RuntimeError(
            "This method is only available when metadata routing is enabled."
            " You can enable it using"
            " sklearn.set_config(enable_metadata_routing=True).")


class _Scorer(_BaseScorer):
    def _sk_score(self, method_caller, estimator, X, y_true, **kwargs):
        """Evaluate the response method of `estimator` on `X` and `y_true`."""
        self._warn_overlap(
            message=("There is an overlap between set kwargs of this scorer instance and"
                     " passed metadata. Please pass them either as kwargs to `make_scorer`"
                     " or metadata, but not both."),
            kwargs=kwargs)
        pos_label = None if is_regressor(estimator) else self._get_pos_label()
        response_method = _check_response_method(estimator, self._sk_response_method)
        y_pred = method_caller(estimator, _get_response_method_name(response_method), X, pos_label=pos_label)
        scoring_kwargs = {**self._kwargs, **kwargs}
        return self._sign * self._score_func(y_true, y_pred, **scoring_kwargs)


def get_scorer(scoring):
    """Get a scorer from string."""
    if not (isinstance(scoring, str) or callable(scoring) or scoring is None):
        raise InvalidParameterError(
            "The 'scoring' parameter of get_scorer must be an instance of 'str', a callable or None. "
            f"Got {scoring!r} instead.")
    if isinstance(scoring, str):
        try:
            scorer = copy.deepcopy(_SCORERS[scoring])
        except KeyError:
            raise ValueError("%r is not a valid scoring value. Use sklearn.metrics.get_scorer_names() "
                             "to get valid options." % scoring)
    else:
        scorer = scoring
    return scorer


class _PassthroughScorer:
    # Passes scoring of estimator's `score` method back to estimator if scoring is `None`.

    def __init__(self, estimator):
        self._estimator = estimator

    def __call__(self, estimator, *args, **kwargs):
        """Method that wraps estimator.score"""
        return estimator.score(*args, **kwargs)

    def __repr__(self):
        return f"{type(self._estimator).__name__}.score"

    def _sk_accept_sample_weight(self):
        return "sample_weight" in inspect.signature(self._estimator.score).parameters


def _check_multimetric_scoring(estimator, scoring):
    """Check the scoring parameter in cases when multiple metrics are allowed."""
    err_msg_generic = (f"scoring is invalid (got {scoring!r}). Refer to the "
                       "scoring glossary for details: "
                       "https://scikit-learn.org/stable/glossary.html#term-scoring")
    if isinstance(scoring, (list, tuple, set)):
        err_msg = "The list/tuple elements must be unique strings of predefined scorers. "
        try:
            keys = set(scoring)
        except TypeError as e:
            raise ValueError(err_msg) from e
        if len(keys) != len(scoring):
            raise ValueError(f"{err_msg} Duplicate elements were found in the given list. {scoring!r}")
        elif len(keys) > 0:
            if not all(isinstance(k, str) for k in keys):
                if any(callable(k) for k in keys):
                    raise ValueError(f"{err_msg} One or more of the elements were callables. Use a dict of score "
                                     f"name mapped to the scorer callable. Got {scoring!r}")
                else:
                    raise ValueError(f"{err_msg} Non-string types were found in the given list. Got {scoring!r}")
            scorers = {scorer: check_scoring(estimator, scoring=scorer) for scorer in scoring}
        else:
            raise ValueError(f"{err_msg} Empty list was given. {scoring!r}")
    elif isinstance(scoring, dict):
        keys = set(scoring)
        if not all(isinstance(k, str) for k in keys):
            raise ValueError(f"Non-string types were found in the keys of the given dict. scoring={scoring!r}")
        if len(keys) == 0:
            raise ValueError(f"An empty dict was passed. {scoring!r}")
        scorers = {key: check_scoring(estimator, scoring=scorer) for key, scorer in scoring.items()}
    else:
        raise ValueError(err_msg_generic)
    return scorers


_RESPONSE_METHODS = ("decision_function", "predict", "predict_proba")


def make_scorer(score_func, *, response_method="predict", greater_is_better=True, **kwargs):
    """Make a scorer from a performance metric or loss function."""
    if not callable(score_func):
        raise InvalidParameterError(
            f"The 'score_func' parameter of make_scorer must be a callable. Got {score_func!r} instead.")
    if not (isinstance(response_method, (list, tuple)) or response_method in _RESPONSE_METHODS):
        raise InvalidParameterError(
            "The 'response_method' parameter of make_scorer must be an instance of 'list', an instance of 'tuple' "
            "or a str among {%s}. Got %r instead." % (", ".join(repr(m) for m in _RESPONSE_METHODS), response_method))
    validate("make_scorer", "greater_is_better", greater_is_better, [BOOLEAN])
    sign = 1 if greater_is_better else -1
    return _Scorer(score_func, sign, kwargs, response_method)


def _scorer_of(name, **kw):
    return make_scorer(_sk_not_in_subset(name), **kw)


_DECISION = ("decision_function", "predict_proba")

_SCORERS = dict(
    explained_variance=_scorer_of("explained_variance_score"),
    r2=make_scorer(r2_score),
    neg_max_error=_scorer_of("max_error", greater_is_better=False),
    matthews_corrcoef=_scorer_of("matthews_corrcoef"),
    neg_median_absolute_error=_scorer_of("median_absolute_error", greater_is_better=False),
    neg_mean_absolute_error=make_scorer(mean_absolute_error, greater_is_better=False),
    neg_mean_absolute_percentage_error=_scorer_of("mean_absolute_percentage_error", greater_is_better=False),
    neg_mean_squared_error=make_scorer(mean_squared_error, greater_is_better=False),
    neg_mean_squared_log_error=_scorer_of("mean_squared_log_error", greater_is_better=False),
    neg_root_mean_squared_error=make_scorer(root_mean_squared_error, greater_is_better=False),
    neg_root_mean_squared_log_error=_scorer_of("root_mean_squared_log_error", greater_is_better=False),
    neg_mean_poisson_deviance=_scorer_of("mean_poisson_deviance", greater_is_better=False),
    neg_mean_gamma_deviance=_scorer_of("mean_gamma_deviance", greater_is_better=False),
    d2_absolute_error_score=_scorer_of("d2_absolute_error_score"),
    d2_log_loss_score=_scorer_of("d2_log_loss_score", response_method="predict_proba"),
    d2_brier_score=_scorer_of("d2_brier_score", response_method="predict_proba"),
    accuracy=make_scorer(accuracy_score),
    top_k_accuracy=_scorer_of("top_k_accuracy_score", greater_is_better=True, response_method=_DECISION),
    roc_auc=_scorer_of("roc_auc_score", greater_is_better=True, response_method=_DECISION),
    roc_auc_ovr=_scorer_of("roc_auc_score", response_method="predict_proba", multi_class="ovr"),
    roc_auc_ovo=_scorer_of("roc_auc_score", response_method="predict_proba", multi_class="ovo"),
    roc_auc_ovr_weighted=_scorer_of("roc_auc_score", response_method="predict_proba", multi_class="ovr",
                                    average="weighted"),
    roc_auc_ovo_weighted=_scorer_of("roc_auc_score", response_method="predict_proba", multi_class="ovo",
                                    average="weighted"),
    balanced_accuracy=_scorer_of("balanced_accuracy_score"),
    average_precision=_scorer_of("average_precision_score", response_method=_DECISION),
    neg_log_loss=_scorer_of("log_loss", greater_is_better=False, response_method="predict_proba"),
    neg_brier_score=_scorer_of("brier_score_loss", greater_is_better=False, response_method="predict_proba"),
    positive_likelihood_ratio=_scorer_of("positive_likelihood_ratio"),
    neg_negative_likelihood_ratio=_scorer_of("negative_likelihood_ratio", greater_is_better=False),
    adjusted_rand_score=_scorer_of("adjusted_rand_score"),
    rand_score=_scorer_of("rand_score"),
    homogeneity_score=_scorer_of("homogeneity_score"),
    completeness_score=_scorer_of("completeness_score"),
    v_measure_score=_scorer_of("v_measure_score"),
    mutual_info_score=_scorer_of("mutual_info_score"),
    adjusted_mutual_info_score=_scorer_of("adjusted_mutual_info_score"),
    normalized_mutual_info_score=_scorer_of("normalized_mutual_info_score"),
    fowlkes_mallows_score=_scorer_of("fowlkes_mallows_score"),
)


def get_scorer_names():
    """Get the names of all available scorers."""
    return sorted(_SCORERS.keys())


for _name, _metric in [("precision", precision_score), ("recall", recall_score), ("f1", f1_score),
                       ("jaccard", _sk_not_in_subset("jaccard_score"))]:
    _SCORERS[_name] = make_scorer(_metric, average="binary")
    for _average in ["macro", "micro", "samples", "weighted"]:
        _SCORERS["{0}_{1}".format(_name, _average)] = make_scorer(_metric, pos_label=None, average=_average)


def check_scoring(estimator=None, scoring=None, *, allow_none=False, raise_exc=True):
    """Determine scorer from user options."""
    if estimator is not None and not _SkHasMethods(["fit"], [lambda e: e.fit]).is_satisfied_by(estimator):
        raise InvalidParameterError(
            "The 'estimator' parameter of check_scoring must be an object implementing 'fit' or None. "
            f"Got {estimator!r} instead.")
    if isinstance(scoring, str) and scoring not in _SCORERS:
        raise InvalidParameterError(
            "The 'scoring' parameter of check_scoring must be a str among {%s}, a callable, an instance of "
            "'list', an instance of 'set', an instance of 'tuple', an instance of 'dict' or None. Got %r instead."
            % (", ".join(repr(n) for n in get_scorer_names()), scoring))
    if not (isinstance(scoring, (str, list, set, tuple, dict)) or callable(scoring) or scoring is None):
        raise InvalidParameterError(
            "The 'scoring' parameter of check_scoring must be a str among {%s}, a callable, an instance of "
            "'list', an instance of 'set', an instance of 'tuple', an instance of 'dict' or None. Got %r instead."
            % (", ".join(repr(n) for n in get_scorer_names()), scoring))
    validate("check_scoring", "allow_none", allow_none, [BOOLEAN])
    validate("check_scoring", "raise_exc", raise_exc, [BOOLEAN])
    if isinstance(scoring, str):
        return get_scorer(scoring)
    if callable(scoring):
        # Heuristic to ensure user has not passed a metric
        try:
            module = scoring.__module__
        except AttributeError:
            module = None
        if (isinstance(module, str) and module.startswith("sklearn.metrics.")
                and not module.startswith("sklearn.metrics._scorer")
                and not module.startswith("sklearn.metrics._sk_scorer")
                and not module.startswith("sklearn.metrics.tests.")):
            raise ValueError("scoring value %r looks like it is a metric function rather than a scorer. A scorer "
                             "should require an estimator as its first parameter. Please use `make_scorer` to "
                             "convert a metric to a scorer." % scoring)
        return get_scorer(scoring)
    if isinstance(scoring, (list, tuple, set, dict)):
        scorers = _check_multimetric_scoring(estimator, scoring=scoring)
        return _MultimetricScorer(scorers=scorers, raise_exc=raise_exc)
    if scoring is None:
        if _sk_has(estimator, lambda e: e.score):
            return _PassthroughScorer(estimator)
        elif allow_none:
            return None
        else:
            raise TypeError("If no scoring is specified, the estimator passed should have a 'score' method. "
                            "The estimator %r does not." % estimator)
