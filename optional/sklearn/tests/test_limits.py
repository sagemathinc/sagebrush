# The opt-in budgets (sagebrush.limit, set by test_limits.limits.json): an
# allocation sized by a count beyond the input's own is refused with
# MemoryError before it is made; at the limit, it is made.
import warnings

import numpy as np
import sagebrush
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import StratifiedKFold
from sklearn.utils import resample, shuffle
from _cases import case

warnings.simplefilter("ignore")

case("limits", lambda: (sagebrush.limit("sklearn.matrix_cells"), sagebrush.limit("sklearn.resample_samples")))
# confusion_matrix: n_labels ** 2 cells
case("cm-10-labels", lambda: confusion_matrix(list(range(10)), list(range(10))).shape)
case("cm-11-labels", lambda: confusion_matrix(list(range(11)), list(range(11))))
case("cm-labels-given", lambda: confusion_matrix([0, 1], [0, 1], labels=list(range(11))))
# StratifiedKFold: n_splits x n_classes
y = [0] * 10 + list(range(1, 11))
X = np.zeros((len(y), 1))
case("skf-9x11", lambda: len(list(StratifiedKFold(n_splits=9).split(X, y))))
case("skf-10x11", lambda: list(StratifiedKFold(n_splits=10).split(X, y)))
# the Dummy estimators: n_samples x n_classes or n_outputs
clf = DummyClassifier(strategy="uniform", random_state=0).fit(np.zeros((10, 1)), list(range(10)))
case("dummy-proba-10x10", lambda: clf.predict_proba(np.zeros((10, 1))).shape)
case("dummy-proba-11x10", lambda: clf.predict_proba(np.zeros((11, 1))))
case("dummy-predict-101", lambda: clf.predict(np.zeros((101, 1))))
# (strategy="constant" with a longer constant set after fit: n_samples x its size)
cc = DummyClassifier(strategy="constant", constant=0).fit([[0], [1]], [0, 1]).set_params(constant=[0, 1])
case("dummy-constant-list-50x2", lambda: cc.predict(np.zeros((50, 1))).shape)
case("dummy-constant-list-51x2", lambda: cc.predict(np.zeros((51, 1))))
reg = DummyRegressor().fit(np.zeros((4, 1)), np.zeros((4, 2)))
case("dummy-reg-50x2", lambda: reg.predict(np.zeros((50, 1))).shape)
case("dummy-reg-51x2", lambda: reg.predict(np.zeros((51, 1))))
# resample: only the samples past the input's own are charged
case("resample-50", lambda: len(resample(list(range(10)), n_samples=50, random_state=0)))
case("resample-51", lambda: resample(list(range(10)), n_samples=51, random_state=0))
case("resample-input-sized", lambda: len(resample(list(range(200)), random_state=0)))
case("shuffle-input-sized", lambda: len(shuffle(list(range(200)), random_state=0)))
