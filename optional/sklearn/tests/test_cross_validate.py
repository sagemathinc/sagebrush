# cross_validate and cross_val_score: every split's scores (bit for bit), for one and several metrics, train
# scores, returned estimators and indices, fit parameters, scoring strings and callables, failing fits and the
# errors. Times are left out (they vary); only their keys and shapes are shown.
import re
import warnings

import numpy as np
from sklearn.datasets import load_iris, load_wine
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.metrics import accuracy_score, check_scoring, get_scorer, get_scorer_names, make_scorer
from sklearn.model_selection import KFold, StratifiedKFold, cross_val_score, cross_validate
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from _cases import case, sorted_sets
from _knn import KNNClassifier, KNNRegressor


def caught(fn):
    def run():
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            value = fn()
        # (each warning's text up to its traceback, which names files)
        return value, sorted(set((x.category.__name__, re.split(r"Below are more details|Details: ", str(x.message))[0])
                                 for x in w))
    return run


def no_traceback(fn):
    """fn, with its error message cut before the failures' tracebacks (which name files)."""
    def run():
        try:
            return fn()
        except Exception as e:
            raise type(e)(re.split(r"Below are more details", str(e))[0]) from None
    return run


class FailsSome(KNNClassifier):
    # (a fit fails when its training rows begin with iris' first row: two of the three folds)
    def fit(self, X, y):
        if np.asarray(X)[0].tolist() == [5.1, 3.5, 1.4, 0.2]:
            raise ValueError("this fold's training rows begin with the first row")
        return super().fit(X, y)


def no_addresses(fn):
    """fn, with the addresses in its error message dropped."""
    def run():
        try:
            return fn()
        except Exception as e:
            raise type(e)(re.sub(r" at 0x[0-9a-f]+", "", str(e))) from None
    return run


def shown(res):
    # (a cross_validate result, its times as their keys and shapes)
    out = {}
    for k in sorted(res):
        v = res[k]
        if k.endswith("_time"):
            out[k] = ("times", np.asarray(v).shape, np.asarray(v).dtype.name)
        elif k == "estimator":
            out[k] = [repr(e) for e in v]
        elif k == "indices":
            out[k] = {s: [a.tolist() for a in v[s]] for s in ("train", "test")}
        else:
            out[k] = v
    return out


X, y = load_iris(return_X_y=True)
Xw, yw = load_wine(return_X_y=True)
rng = np.random.RandomState(0)
Xr = rng.randn(40, 3)
yr = (Xr * np.array([1.5, -2.0, 0.5])).sum(axis=1) + 0.1 * rng.randn(40)  # (not @: np.dot's order isn't BLAS's)

case("score.knn", lambda: cross_val_score(KNNClassifier(), X, y))
case("score.knn-cv3", lambda: cross_val_score(KNNClassifier(k=5), X, y, cv=3))
case("score.knn-kfold", lambda: cross_val_score(KNNClassifier(), X, y, cv=KFold(4, shuffle=True, random_state=1)))
case("score.wine-pipeline", lambda: cross_val_score(make_pipeline(StandardScaler(), KNNClassifier(k=7)), Xw, yw, cv=4))
case("score.wine-raw", lambda: cross_val_score(KNNClassifier(k=7), Xw, yw, cv=4))
case("score.dummy", lambda: cross_val_score(DummyClassifier(), X, y, cv=5))
case("score.regressor", lambda: cross_val_score(KNNRegressor(), Xr, yr, cv=4))
case("score.regressor-mse", lambda: cross_val_score(KNNRegressor(k=2), Xr, yr, cv=4, scoring="neg_mean_squared_error"))
for scoring in ("accuracy", "f1_macro", "precision_weighted", "recall_micro", "f1_weighted"):
    case("score.scoring-" + scoring, lambda: cross_val_score(KNNClassifier(k=9), Xw, yw, cv=3, scoring=scoring))
for scoring in ("r2", "neg_mean_absolute_error", "neg_root_mean_squared_error"):
    case("score.scoring-" + scoring, lambda: cross_val_score(KNNRegressor(), Xr, yr, cv=5, scoring=scoring))
case("score.binary-f1", lambda: cross_val_score(KNNClassifier(), X[50:], y[50:], cv=4, scoring="f1"))
case("score.binary-precision", lambda: cross_val_score(KNNClassifier(k=1), X[50:], y[50:], cv=4, scoring="precision"))
case("score.callable", lambda: cross_val_score(KNNClassifier(), X, y, cv=3, scoring=lambda est, X, y: est.k * 1.0))
case("score.make_scorer", lambda: cross_val_score(KNNClassifier(), X, y, cv=3,
                                                  scoring=make_scorer(accuracy_score, normalize=False)))
case("score.cv-list", lambda: cross_val_score(KNNClassifier(), X, y, cv=[(np.arange(0, 150, 2), np.arange(1, 150, 2))]))

case("validate.knn", lambda: shown(cross_validate(KNNClassifier(), X, y, cv=3)))
case("validate.train", lambda: shown(cross_validate(KNNClassifier(k=1), X, y, cv=3, return_train_score=True)))
case("validate.multi", lambda: shown(cross_validate(KNNClassifier(), Xw, yw, cv=3,
                                                    scoring=["accuracy", "f1_macro", "recall_macro"],
                                                    return_train_score=True)))
case("validate.dict", lambda: shown(cross_validate(KNNRegressor(), Xr, yr, cv=4,
                                                   scoring={"r2": "r2", "mse": "neg_mean_squared_error"})))
case("validate.estimator", lambda: shown(cross_validate(KNNClassifier(k=4), X, y, cv=2, return_estimator=True)))
case("validate.indices", lambda: shown(cross_validate(DummyClassifier(), X[:12], y[:12] % 2, cv=3,
                                                      return_indices=True)))
case("validate.params", lambda: shown(cross_validate(DummyRegressor(), Xr, yr, cv=4,
                                                     params={"sample_weight": np.arange(40.0)})))
case("validate.groups-ignored", caught(lambda: shown(cross_validate(DummyClassifier(), X, y, cv=KFold(3),
                                                                    groups=np.arange(150) % 3))))
case("validate.callable-dict", lambda: shown(cross_validate(
    KNNClassifier(), X, y, cv=3, scoring=lambda est, X, y: {"a": float(est.k), "b": 2.0})))

# failing fits: error_score as a number warns, "raise" raises, all failing raises
case("fail.some", caught(lambda: shown(cross_validate(FailsSome(), X, y, cv=3, error_score=-1.0,
                                                     return_train_score=True))))
case("fail.some-nan", caught(lambda: cross_val_score(FailsSome(), X, y, cv=3)))
case("fail.some-multi", caught(lambda: shown(cross_validate(FailsSome(), X, y, cv=3, scoring=["accuracy", "f1_macro"]))))
case("fail.some-multi-score", caught(lambda: shown(cross_validate(FailsSome(), X, y, cv=3, error_score=-1.0,
                                                                  scoring=["accuracy", "f1_macro"]))))
case("fail.raise", lambda: cross_validate(KNNClassifier(k=0), X, y, cv=3, error_score="raise"))
case("fail.all", no_traceback(lambda: cross_val_score(KNNClassifier(k=0), X, y, cv=2, error_score=np.nan)))

# the parameter checks and scoring errors
case("err.scoring", sorted_sets(lambda: cross_val_score(KNNClassifier(), X, y, scoring="no_such_metric")))
case("err.scoring-list", sorted_sets(lambda: cross_val_score(KNNClassifier(), X, y, scoring=["accuracy"])))
case("err.multi-dup", lambda: cross_validate(KNNClassifier(), X, y, scoring=["accuracy", "accuracy"]))
case("err.multi-empty", lambda: cross_validate(KNNClassifier(), X, y, scoring=[]))
case("err.multi-callable", no_addresses(lambda: cross_validate(KNNClassifier(), X, y, scoring=[accuracy_score])))
case("err.metric-as-scorer", no_addresses(lambda: cross_val_score(KNNClassifier(), X, y, scoring=accuracy_score)))
case("err.cv", lambda: cross_val_score(KNNClassifier(), X, y, cv=1))
case("err.estimator", no_addresses(lambda: cross_val_score(object(), X, y)))
case("err.error_score", lambda: cross_val_score(KNNClassifier(), X, y, error_score="nan"))
case("err.verbose", lambda: cross_val_score(KNNClassifier(), X, y, verbose=-1))
case("err.no-score", lambda: cross_val_score(StandardScaler(), X, y))

# scorers
case("scorer.names", lambda: get_scorer_names())
case("scorer.repr", lambda: [repr(get_scorer(n)) for n in ("accuracy", "neg_mean_squared_error", "f1_macro",
                                                          "precision", "roc_auc", "neg_log_loss")])
case("scorer.call", lambda: get_scorer("accuracy")(KNNClassifier().fit(X, y), X, y))
case("scorer.call-weight", lambda: get_scorer("r2")(KNNRegressor().fit(Xr, yr), Xr, yr, sample_weight=np.arange(40.0)))
case("scorer.unknown", lambda: get_scorer("no_such_metric"))
case("scorer.make", lambda: repr(make_scorer(accuracy_score, greater_is_better=False, normalize=False)))
case("scorer.make-response", lambda: repr(make_scorer(accuracy_score, response_method=("decision_function",
                                                                                      "predict_proba"))))
case("scorer.make-bad", sorted_sets(lambda: make_scorer(accuracy_score, response_method="predict_log")))
case("scorer.check-none", lambda: repr(check_scoring(KNNClassifier())))
case("scorer.check-multi", lambda: repr(check_scoring(KNNClassifier(), ["accuracy", "f1_macro"])))
case("scorer.check-allow-none", lambda: check_scoring(StandardScaler(), allow_none=True))
case("scorer.no-response", lambda: get_scorer("accuracy")(StandardScaler().fit(X), X, y))
