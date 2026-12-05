"""Preprocessing (scikit-learn 1.9.1's sklearn.preprocessing)."""

from .._sk_missing import missing as _sk_missing
from ._sk_data import MinMaxScaler, StandardScaler
from ._sk_encoders import OneHotEncoder
from ._sk_polynomial import PolynomialFeatures


def __getattr__(name):
    return _sk_missing("sklearn.preprocessing", name)
