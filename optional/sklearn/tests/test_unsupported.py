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

# (the linear models: dense LinearRegression and Ridge's direct Cholesky solver only)
from sklearn.linear_model import LinearRegression, Ridge
case("linear.positive", lambda: LinearRegression(positive=True).fit([[1.0], [2.0]], [1.0, 2.0]))
case("ridge.positive", lambda: Ridge(positive=True).fit([[1.0], [2.0]], [1.0, 2.0]))
case("ridge.solver", lambda: Ridge(solver="svd").fit([[1.0], [2.0]], [1.0, 2.0]))
case("missing.linear-model", lambda: __import__("sklearn.linear_model", fromlist=["Lasso"]).Lasso)

# (KMeans: Lloyd's algorithm only, and no relocation whose result rests on np.argpartition's order)
from sklearn.cluster import KMeans
case("kmeans.elkan", lambda: KMeans(2, algorithm="elkan").fit([[0.], [1.]]))
case("kmeans.relocation-order", lambda: KMeans(3, init=np.zeros((3, 1)), n_init=1).fit([[0.], [1.], [2.], [15.], [24.]]))
case("kmeans.relocation-tie", lambda: KMeans(2, init=np.zeros((2, 1)), n_init=1).fit([[-4.], [0.], [4.]]))
