# Expected divergences: what the package refuses on purpose, one case each.
# The oracle computes a value for these, so this test's .out is Sagebrush's;
# known.json names each case with its reason.
import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator
from sklearn.utils.validation import check_array, validate_data
from _cases import case


class Fits(BaseEstimator):
    def fit(self, X, y=None):
        validate_data(self, X)
        return self


case("text.frame", lambda: check_array(pd.DataFrame({"a": ["x", "y"]}), dtype=None))
case("text.frame-mixed", lambda: check_array(pd.DataFrame({"a": [1.0, 2.0], "s": ["x", "y"]})))
case("text.series", lambda: check_array(pd.Series(["x", "y"]), ensure_2d=False, dtype=None))
case("feature-names.dtype", lambda: Fits().fit(pd.DataFrame({"a": [1.0], "bc": [2.0]})).feature_names_in_.dtype)
# (names outside the subset: one class, one function, one submodule's name)
case("missing.svm", lambda: __import__("sklearn.svm", fromlist=["SVC"]).SVC)
case("missing.utils", lambda: __import__("sklearn.utils", fromlist=["compute_class_weight"]).compute_class_weight)
case("missing.unknown", lambda: __import__("sklearn.utils", fromlist=["no_such_name"]).no_such_name)
case("missing.fetch", lambda: __import__("sklearn.datasets", fromlist=["fetch_openml"]).fetch_openml)
case("missing.experimental", lambda: __import__("sklearn.experimental", fromlist=["enable_iterative_imputer"]).enable_iterative_imputer)

# (step 3b: what the dummy estimators, the scaler and pipelines refuse)
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import StandardScaler

case("dummy.stratified", lambda: DummyClassifier(strategy="stratified", random_state=0).fit([[0], [1]], [0, 1]).predict([[0]]))
case("scaler.set_output-pandas", lambda: StandardScaler().set_output(transform="pandas"))
case("scaler.names-out-dtype", lambda: StandardScaler().fit([[1.0, 2.0], [3.0, 5.0]]).get_feature_names_out().dtype)
case("pipeline.memory", lambda: Pipeline([("s", StandardScaler())], memory="cachedir").fit([[1.0], [2.0]]))


def routing():
    sklearn.set_config(enable_metadata_routing=True)
    try:
        return make_pipeline(StandardScaler()).fit([[1.0], [2.0]])
    finally:
        sklearn.set_config(enable_metadata_routing=False)


case("pipeline.routing", routing)

# integer sample weights whose cell passes 2**53: Sagebrush's int64 holds integers up to 2**53 exactly, and refuses
# past it, never a float64 round trip's wrong count
from sklearn.metrics import confusion_matrix
case("cm.int-weights-past-2**53", lambda: confusion_matrix([0, 0], [0, 0], sample_weight=np.array([2**53 - 1, 2], np.int64)))
case("cm.int-weights-running-sum-past-2**53", lambda: confusion_matrix([0, 0, 0], [0, 0, 0], sample_weight=np.array([2**53 - 1, 2, -2], np.int64)))

# (OneHotEncoder: SciPy sparse output, infrequent categories and inverse_transform)
from sklearn.preprocessing import OneHotEncoder
case("onehot.sparse-output", lambda: OneHotEncoder().fit([["a"], ["b"]]).transform([["a"]]))
case("onehot.infrequent", lambda: OneHotEncoder(min_frequency=2, sparse_output=False).fit([["a"], ["b"], ["b"]]))
case("onehot.inverse-transform", lambda: OneHotEncoder(sparse_output=False).fit([["a"], ["b"]]).inverse_transform([[1.0, 0.0]]))
case("onehot.structured-dtype", lambda: OneHotEncoder(sparse_output=False, dtype=np.dtype([("a", "f8")])).fit([["a"], ["b"]]).transform([["a"]]))
case("onehot.string-dtype", lambda: OneHotEncoder(sparse_output=False, dtype=str).fit([["a"], ["b"]]).transform([["a"]]))

# (copies and views of pandas input: a copy=False transform changes a DataFrame of one float dtype, as scikit-learn's,
# but the array it returns is the frame's values written back, not a view of the frame: a later write to it stays
# there. The repeated-label error is narwhals' DuplicateError by name and message, defined in sklearn.utils.validation)
def frame_alias():
    X = pd.DataFrame({"a": [1.0, 3.0]})
    Y = StandardScaler(copy=False).fit_transform(X)
    Y[0, 0] = 7.0
    return X["a"].tolist()


case("copy-false.frame-alias", frame_alias)


def duplicate_module():
    try:
        check_array(pd.DataFrame([[1.0, 2.0]], columns=["a", "a"]))
    except ValueError as e:
        return type(e).__module__


case("duplicate-columns.module", duplicate_module)


def transform_output_pandas():
    with sklearn.config_context(transform_output="pandas"):
        return StandardScaler().fit_transform([[1.0], [3.0]])


case("transform_output.pandas", transform_output_pandas)


# (DecisionTreeRegressor: what is outside the subset, and the tree classes not ported yet)
from sklearn.tree import DecisionTreeRegressor
Xt, yt = [[0.0, 1.0], [1.0, 0.0], [2.0, 1.0], [3.0, 0.0]], [1.0, 2.0, 3.0, 4.0]
case("tree.nan-in-X", lambda: DecisionTreeRegressor().fit([[0.0], [np.nan], [2.0]], [1.0, 2.0, 3.0]))
case("tree.splitter-random", lambda: DecisionTreeRegressor(splitter="random").fit(Xt, yt))
case("tree.monotonic_cst", lambda: DecisionTreeRegressor(monotonic_cst=[1, 0]).fit(Xt, yt))
case("tree.ccp_alpha", lambda: DecisionTreeRegressor(ccp_alpha=0.1).fit(Xt, yt))
case("tree.decision_path", lambda: DecisionTreeRegressor().fit(Xt, yt).decision_path(Xt))
case("tree.cost_complexity_pruning_path", lambda: DecisionTreeRegressor().cost_complexity_pruning_path(Xt, yt))
case("tree.classifier", lambda: __import__("sklearn.tree", fromlist=["DecisionTreeClassifier"]).DecisionTreeClassifier)
# (signed weights under absolute_error whose running total leaves no weighted median: scikit-learn reads past its arrays)
case("tree.absolute_error-signed-weights", lambda: DecisionTreeRegressor(criterion="absolute_error", random_state=0).fit(
    [[0.0], [1.0]], [1.0, 2.0], sample_weight=[1.0, -1.0]))
# (check_input=False with NaN in X: missing values are not in the ported subset yet)
case("tree.check_input-false-nan", lambda: DecisionTreeRegressor(random_state=0).fit(
    np.array([[0], [1], [2], [np.nan]], dtype=np.float32), [0.25, 4, 2, 0], check_input=False))
