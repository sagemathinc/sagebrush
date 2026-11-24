# GridSearchCV and ParameterGrid: every candidate's split scores, means, standard deviations and ranks (bit for
# bit), best_index_, best_params_, best_score_ and the refit estimator's predictions, for one metric and several,
# refit by name or callable or not at all, over a pipeline's parameters and a list of grids; and the errors. Times
# are left out (they vary); only their keys and shapes are shown. The param_<name> columns are shown as lists:
# scikit-learn's are masked arrays, Sagebrush's plain arrays (test_unsupported shows the type).
import re
import warnings

import numpy as np
from sklearn.datasets import load_iris, load_wine
from sklearn.dummy import DummyClassifier
from sklearn.model_selection import GridSearchCV, KFold, ParameterGrid, StratifiedKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from _cases import case, sorted_sets
from _knn import KNNClassifier, KNNRegressor


def caught(fn):
    def run():
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            value = fn()
        return value, sorted(set((x.category.__name__, re.split(r"Below are more details|Details: ", str(x.message))[0])
                                 for x in w))
    return run


def results(gs):
    out = {}
    for k in sorted(gs.cv_results_):
        v = gs.cv_results_[k]
        if k.endswith("_time"):
            out[k] = ("times", np.asarray(v).shape, np.asarray(v).dtype.name)
        elif k.startswith("param_"):
            out[k] = (len(v), [x if not isinstance(x, np.generic) else x.item() for x in list(v)])
        else:
            out[k] = v
    return out


def best(gs):
    out = {"best_index_": gs.best_index_, "best_params_": gs.best_params_, "n_splits_": gs.n_splits_,
           "multimetric_": gs.multimetric_}
    try:
        out["best_score_"] = gs.best_score_
    except AttributeError as e:
        out["best_score_"] = "AttributeError: " + str(e)
    try:
        out["best_estimator_"] = repr(gs.best_estimator_)
    except AttributeError as e:
        out["best_estimator_"] = "AttributeError: " + str(e)
    return out


X, y = load_iris(return_X_y=True)
Xw, yw = load_wine(return_X_y=True)
rng = np.random.RandomState(0)
Xr = rng.randn(40, 3)
yr = (Xr * np.array([1.5, -2.0, 0.5])).sum(axis=1) + 0.1 * rng.randn(40)  # (not @: np.dot's order isn't BLAS's)

# ParameterGrid
case("grid.iter", lambda: list(ParameterGrid({"k": [1, 3], "p": [1, 2]})))
case("grid.len", lambda: len(ParameterGrid([{"k": [1, 3, 5]}, {"p": [1, 2], "k": [2]}, {}])))
case("grid.list", lambda: list(ParameterGrid([{"k": [1, 3, 5]}, {"p": [1, 2], "k": [2]}, {}])))
case("grid.getitem", lambda: [ParameterGrid([{"k": [1, 3, 5], "p": [1, 2]}, {}])[i] for i in range(7)])
case("grid.getitem-out", lambda: ParameterGrid({"k": [1]})[1])
case("grid.array", lambda: list(ParameterGrid({"k": np.array([1, 2])})))
case("grid.err-str", lambda: ParameterGrid({"k": "abc"}))
case("grid.err-scalar", lambda: ParameterGrid({"k": 1}))
case("grid.err-empty", lambda: ParameterGrid({"k": []}))
case("grid.err-2d", lambda: ParameterGrid({"k": np.zeros((2, 2))}))
case("grid.err-type", lambda: ParameterGrid(1))
case("grid.err-not-dict", lambda: ParameterGrid([1]))

# one metric: the estimator's score
gs = GridSearchCV(KNNClassifier(), {"k": [1, 3, 5, 9], "p": [1, 2]}, cv=5).fit(Xw, yw)
case("knn.results", lambda: results(gs))
case("knn.best", lambda: best(gs))
case("knn.predict", lambda: gs.predict(Xw[::17]).tolist())
case("knn.predict_proba", lambda: gs.predict_proba(Xw[::40]))
case("knn.score", lambda: gs.score(Xw, yw))
case("knn.classes", lambda: gs.classes_)
case("knn.n_features_in", lambda: gs.n_features_in_)
case("knn.repr", lambda: repr(gs))
case("knn.scorer", lambda: repr(gs.scorer_))
case("knn.has", lambda: (hasattr(gs, "predict"), hasattr(gs, "transform"), hasattr(gs, "decision_function")))

# a scoring string, train scores, a regressor, a shuffled KFold
gs2 = GridSearchCV(KNNRegressor(), {"k": [1, 2, 4, 8]}, scoring="neg_mean_squared_error",
                   cv=KFold(4, shuffle=True, random_state=3), return_train_score=True).fit(Xr, yr)
case("reg.results", lambda: results(gs2))
case("reg.best", lambda: best(gs2))
case("reg.predict", lambda: gs2.predict(Xr[:5]))
case("reg.score", lambda: gs2.score(Xr, yr))

# ties in the mean score: rank "min", best_index_ the first
gs3 = GridSearchCV(DummyClassifier(random_state=0), {"strategy": ["most_frequent", "prior", "uniform"]}, cv=3).fit(X, y)
case("ties.results", lambda: results(gs3))
case("ties.best", lambda: best(gs3))

# several metrics, refit by name, by callable, or not at all
multi = {"acc": "accuracy", "f1": "f1_macro"}
gs4 = GridSearchCV(KNNClassifier(), {"k": [1, 5, 15]}, scoring=multi, refit="f1", cv=4).fit(X, y)
case("multi.results", lambda: results(gs4))
case("multi.best", lambda: best(gs4))
case("multi.score", lambda: gs4.score(X, y))
case("multi.scorer", lambda: sorted(gs4.scorer_))
gs5 = GridSearchCV(KNNClassifier(), {"k": [1, 5, 15]}, scoring=["accuracy", "recall_macro"],
                   refit=lambda r: int(np.argmin(r["mean_test_accuracy"])), cv=4).fit(X, y)
case("multi.callable-refit", lambda: best(gs5))
gs6 = GridSearchCV(KNNClassifier(), {"k": [1, 5]}, scoring=multi, refit=False, cv=3).fit(X, y)
case("multi.no-refit", lambda: sorted(k for k in vars(gs6) if k.endswith("_") and not k.startswith("_")))
case("multi.no-refit-predict", lambda: gs6.predict(X))
case("multi.no-refit-has", lambda: hasattr(gs6, "predict"))
case("multi.refit-missing", lambda: GridSearchCV(KNNClassifier(), {"k": [1]}, scoring=multi, cv=3).fit(X, y))
case("multi.refit-unknown", lambda: GridSearchCV(KNNClassifier(), {"k": [1]}, scoring=multi, refit="r2", cv=3).fit(X, y))

# a pipeline's parameters, strings and estimators as values (object columns)
pipe = Pipeline([("scale", StandardScaler()), ("knn", KNNClassifier())])
gs7 = GridSearchCV(pipe, {"scale": [StandardScaler(), "passthrough"], "knn__k": [3, 7], "knn__p": [1, 2]},
                   cv=StratifiedKFold(3, shuffle=True, random_state=0)).fit(Xw, yw)
case("pipe.results", lambda: results(gs7))
case("pipe.best", lambda: best(gs7))
gs8 = GridSearchCV(DummyClassifier(), {"strategy": ["constant"], "constant": [0, 1, 2]}, cv=3).fit(X, y)
case("strings.results", lambda: results(gs8))
case("strings.dtype", lambda: (gs8.cv_results_["param_strategy"].dtype, gs8.cv_results_["param_constant"].dtype))

# a list of grids whose dicts have the same keys
gs9 = GridSearchCV(KNNClassifier(), [{"k": [1, 3], "p": [1]}, {"k": [5], "p": [2]}], cv=3).fit(X, y)
case("list.results", lambda: results(gs9))
case("list.best", lambda: best(gs9))

# sample weights: split per fold for the fits, and passed to the scorers that take them
w = np.linspace(0.5, 2.0, 150)
gsw = GridSearchCV(DummyClassifier(), {"strategy": ["most_frequent", "prior"]}, scoring=["accuracy", "f1_macro"],
                   refit="accuracy", cv=3).fit(X, y, sample_weight=w)
case("weights.multi", lambda: results(gsw))
case("weights.single", caught(lambda: results(GridSearchCV(DummyClassifier(), {"strategy": ["most_frequent"]},
                                                           cv=3).fit(X, y, sample_weight=w))))

# failing fits; a callable scorer; refit=False with one metric
fails = GridSearchCV(KNNClassifier(), {"k": [0, 3]}, cv=3, error_score=-1)
case("fail.some", caught(lambda: results(fails.fit(X, y))))
case("fail.raise", lambda: GridSearchCV(KNNClassifier(), {"k": [0, 3]}, cv=3, error_score="raise").fit(X, y))
gs10 = GridSearchCV(KNNClassifier(), {"k": [1, 4]}, cv=3, scoring=lambda est, X, y: -float(est.k)).fit(X, y)
case("callable.best", lambda: best(gs10))
gs11 = GridSearchCV(KNNClassifier(), {"k": [1, 4]}, cv=3, refit=False).fit(X, y)
case("no-refit.best", lambda: best(gs11))
case("no-refit.score", lambda: gs11.score(X, y))

# the parameter checks
case("err.cv", lambda: GridSearchCV(KNNClassifier(), {"k": [1]}, cv=1).fit(X, y))
case("err.scoring", sorted_sets(lambda: GridSearchCV(KNNClassifier(), {"k": [1]}, scoring="nope").fit(X, y)))
case("err.param-grid", lambda: GridSearchCV(KNNClassifier(), "k").fit(X, y))
case("err.bad-param", lambda: GridSearchCV(KNNClassifier(), {"q": [1]}, cv=3).fit(X, y))
case("err.unfitted", lambda: GridSearchCV(KNNClassifier(), {"k": [1]}).predict(X))
case("err.unfitted-features", lambda: GridSearchCV(KNNClassifier(), {"k": [1]}).n_features_in_)
case("get_params", lambda: sorted(GridSearchCV(KNNClassifier(), {"k": [1]}).get_params()))
