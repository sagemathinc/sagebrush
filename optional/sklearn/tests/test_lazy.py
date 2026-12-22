# What `import sklearn` loads: neither pandas nor the bundled datasets' data
# (@sagebrush/sklearn-datasets) until a call needs them, as scikit-learn
# imports pandas only for DataFrames. (No _cases.case here: its printer
# imports pandas.)
import sys

import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.metrics import accuracy_score, confusion_matrix
from sklearn.model_selection import KFold, train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


def loaded():
    return ("pandas" in sys.modules, "sklearn_datasets" in sys.modules)


print("import", loaded())
X = [[0.0], [1.0], [2.0], [3.0], [4.0], [5.0]]
y = [0, 0, 1, 1, 0, 1]
Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=2, random_state=0)
model = make_pipeline(StandardScaler(), DummyClassifier()).fit(Xtr, ytr)
print("fit", accuracy_score(yte, model.predict(Xte)), confusion_matrix(y, y).tolist(), len(list(KFold(3).split(X))))
print("after fit", loaded())
from sklearn.datasets import load_iris
print("import datasets", loaded())
print("load_iris", load_iris().data.shape, loaded())
print("as_frame", type(load_iris(as_frame=True).frame).__name__, loaded())
