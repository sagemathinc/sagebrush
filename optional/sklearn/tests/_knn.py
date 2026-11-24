# A small k-nearest-neighbours classifier and regressor in plain numpy, for the cross-validation and search tests:
# estimators whose parameters change their scores, run the same way by Sagebrush and the oracle.
import numpy as np
from sklearn.base import BaseEstimator, ClassifierMixin, RegressorMixin


def _neighbours(train, X, k, p):
    # (each row's k nearest training rows by the L1 or L2 distance, ties to the earlier row: a stable sort)
    d = np.abs(X[:, np.newaxis, :] - train[np.newaxis, :, :])
    d = (d ** p).sum(axis=2)
    return np.argsort(d, axis=1, kind="stable")[:, :k]


class KNNClassifier(ClassifierMixin, BaseEstimator):
    def __init__(self, k=3, p=2):
        self.k = k
        self.p = p

    def fit(self, X, y):
        if self.k < 1:
            raise ValueError("k must be at least 1, got %r" % (self.k,))
        self.X_ = np.asarray(X, dtype=float)
        self.classes_, self.y_ = np.unique(np.asarray(y), return_inverse=True)
        return self

    def predict_proba(self, X):
        nb = _neighbours(self.X_, np.asarray(X, dtype=float), self.k, self.p)
        votes = self.y_[nb]
        return np.stack([(votes == c).sum(axis=1) for c in range(len(self.classes_))], axis=1) / self.k

    def predict(self, X):
        return self.classes_[np.argmax(self.predict_proba(X), axis=1)]


class KNNRegressor(RegressorMixin, BaseEstimator):
    def __init__(self, k=3, p=2):
        self.k = k
        self.p = p

    def fit(self, X, y):
        self.X_ = np.asarray(X, dtype=float)
        self.y_ = np.asarray(y, dtype=float)
        return self

    def predict(self, X):
        nb = _neighbours(self.X_, np.asarray(X, dtype=float), self.k, self.p)
        return self.y_[nb].sum(axis=1) / self.k
