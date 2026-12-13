"""Decision trees (scikit-learn 1.9.1's sklearn.tree): DecisionTreeRegressor, with dense X and the "best" splitter.
Other names of sklearn.tree raise NotImplementedError: they are not in Sagebrush's sklearn 0.x subset."""

from .._sk_missing import missing as _sk_missing
from ._sk_classes import DecisionTreeRegressor


def __getattr__(name):
    return _sk_missing("sklearn.tree", name)
