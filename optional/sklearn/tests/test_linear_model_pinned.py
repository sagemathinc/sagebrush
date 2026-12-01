# Sagebrush's own bits for test_linear_model.py's "~" fits, whose values differ from scikit-learn 1.9.1's in their
# last bits (known.json's tolerances): pinned, so a change to them shows here. (This .out is Sagebrush's.)
import numpy as np
from sklearn.linear_model import LinearRegression, Ridge
from _cases import case
from _linear import X, Xr, hx, linear, ridge, wr, y, yr

case("lr-no-intercept", lambda: linear(LinearRegression(fit_intercept=False), X, y[:, 0]))
case("lr-float32", lambda: linear(LinearRegression(), X.astype(np.float32), y[:, 0]))
case("lr-random-weighted", lambda: linear(LinearRegression(), Xr, yr, wr))
case("lr-random-predict-new", lambda: hx(LinearRegression().fit(Xr, yr).predict(Xr[:4] + 0.5)))
case("lr-duplicate-column", lambda: linear(LinearRegression(), np.array([[1., 1.], [2., 2.], [3., 3.], [5., 5.]]),
                                           np.array([1., 3., 2., 7.])))
case("ridge-float32", lambda: ridge(Ridge(), X.astype(np.float32), y[:, 0]))
case("ridge-random-weighted", lambda: ridge(Ridge(alpha=1.5), Xr, yr, wr))
case("ridge-random-alphas", lambda: ridge(Ridge(alpha=[0.1, 1., 10.]), Xr, yr))
case("ridge-random-dual", lambda: ridge(Ridge(alpha=0.7), Xr[:4], yr[:4]))
