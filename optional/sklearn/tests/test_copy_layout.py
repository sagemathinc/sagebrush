# The scalers' copies, memory order and precision: pandas input is read in
# Fortran order, as pandas 3.1 gives it, so the sums over samples add in
# NumPy's order for that layout; a copy keeps a Fortran-ordered array's order;
# copy=False changes a DataFrame whose columns share the kept dtype, as the
# view pandas gives scikit-learn does.
import numpy as np
import pandas as pd
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import MinMaxScaler, StandardScaler
from sklearn.utils.validation import check_array
from _cases import case


def hx(a):
    a = np.asarray(a)
    return (str(a.dtype), a.shape, [float(x).hex() for x in a.ravel().tolist()][:12])


def layout(a):
    return (str(a.dtype), bool(a.flags["C_CONTIGUOUS"]), bool(a.flags["F_CONTIGUOUS"]))


# a large column with one value nudged by a few ulps, beside a constant one: the mean and variance depend on the
# order the column's values are added in
big = [1e8] * 8
big[5] += 43 * 2.0 ** -26
for name, make in (("frame", lambda: pd.DataFrame({"a": big, "b": [0.0] * 8})),
                   ("frame-3", lambda: pd.DataFrame({"a": big, "b": [0.0] * 8, "c": big[::-1]})),
                   ("frame-float32", lambda: pd.DataFrame({"a": np.float32(big), "b": np.float32([1.5] * 8)})),
                   ("C array", lambda: np.ascontiguousarray(np.array([big, [0.0] * 8]).T)),
                   ("F array", lambda: np.asfortranarray(np.array([big, [0.0] * 8]).T))):
    case(f"precision {name} Y[0,0]", lambda make=make: make_pipeline(StandardScaler()).fit_transform(make())[0, 0])
    case(f"precision {name} stats", lambda make=make: (lambda s: (hx(s.mean_), hx(s.var_)))(StandardScaler().fit(make())))

# the layout check_array gives a DataFrame (one dtype, a cast, mixed dtypes, one column, one row) and an array
frames = (("float", lambda: pd.DataFrame({"a": [1.0, 2.0, 3.0], "b": [4.0, 5.0, 6.5]})),
          ("ndarray-built", lambda: pd.DataFrame(np.array([[1.0, 9.0], [2.0, 3.0], [4.0, 0.5]]))),
          ("int", lambda: pd.DataFrame({"a": [1, 2, 3], "b": [4, 5, 6]})),
          ("int+float", lambda: pd.DataFrame({"a": [1, 2, 3], "b": [4.0, 5.0, 6.5]})),
          ("bool+float", lambda: pd.DataFrame({"a": [True, False, True], "b": [4.0, 5.0, 6.5]})),
          ("float32", lambda: pd.DataFrame({"a": np.float32([1, 2, 3]), "b": np.float32([4, 5, 6])})),
          ("one column", lambda: pd.DataFrame({"a": [1.0, 3.0]})),
          ("one row", lambda: pd.DataFrame([[1.0, 3.0, 4.0]])),
          ("F int array", lambda: np.asfortranarray([[1, 2], [3, 4], [5, 6]])),
          ("F array", lambda: np.asfortranarray([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]])),
          ("F array view", lambda: np.asfortranarray(np.arange(16.0).reshape(4, 4))[:, ::2]))
for name, make in frames:
    for kw in ({}, {"copy": True}, {"dtype": np.float64}, {"copy": True, "dtype": np.float64}, {"order": "C"},
               {"dtype": [np.float64, np.float32], "force_writeable": True}):
        case(f"check_array {name} {sorted(kw)}", lambda make=make, kw=kw: layout(check_array(make(), **kw)))

# a scaler's copy keeps a Fortran-ordered array's order: the output's layout and its column-by-column values
F = np.asfortranarray([[1.0, 5.0], [3.0, 9.0]])
for est in (StandardScaler, MinMaxScaler):
    case(f"{est.__name__} F order", lambda est=est: (lambda Y: (layout(Y), Y.strides, Y.T.ravel().tolist()))(make_pipeline(est()).fit_transform(F)))
    case(f"{est.__name__} F order input kept", lambda est=est: (make_pipeline(est()).fit_transform(F), F.tolist())[1])
    case(f"{est.__name__} F int", lambda est=est: layout(est().fit_transform(np.asfortranarray([[1, 5], [3, 9], [4, 4]]))))
    case(f"{est.__name__} F frame", lambda est=est: layout(est().fit_transform(pd.DataFrame({"a": [1.0, 3.0, 4.0], "b": [5.0, 9.0, 4.0]}))))
case("StandardScaler inverse F", lambda: layout(StandardScaler().fit(F).inverse_transform(F)))
case("StandardScaler C order", lambda: layout(StandardScaler().fit_transform(np.array([[1.0, 5.0], [3.0, 9.0]]))))


# copy=False: the transform works in place, in a DataFrame whose columns share the dtype kept, as scikit-learn's
def reuse(est, make):
    X = make()
    p = make_pipeline(est)
    first = p.fit_transform(X).copy()
    after_first = X.to_numpy().tolist()
    second = p.transform(X)
    return (first.tolist(), after_first, second.tolist(), X.to_numpy().tolist())


for name, make in (("float", lambda: pd.DataFrame({"a": [1.0, 3.0]})),
                   ("float 2", lambda: pd.DataFrame({"a": [1.0, 3.0, 8.0], "b": [2.0, -1.0, 0.5]})),
                   ("float32", lambda: pd.DataFrame({"a": np.float32([1, 3, 8]), "b": np.float32([2, -1, 0.5])})),
                   ("int", lambda: pd.DataFrame({"a": [1, 3, 8], "b": [2, -1, 0]})),
                   ("int+float", lambda: pd.DataFrame({"a": [1, 3, 8], "b": [2.0, -1.0, 0.5]}))):
    for est in (lambda: StandardScaler(copy=False), lambda: MinMaxScaler(copy=False), lambda: StandardScaler()):
        case(f"reuse {name} {est()!r}", lambda est=est, make=make: reuse(est(), make))


def inverse_in_place(est):
    X = pd.DataFrame({"a": [0.0, 1.0], "b": [-1.0, 2.0]})
    est.fit(pd.DataFrame({"a": [1.0, 3.0], "b": [5.0, 9.0]}))
    out = est.inverse_transform(X)
    return (out.tolist(), X.to_numpy().tolist())


case("inverse copy=False StandardScaler", lambda: inverse_in_place(StandardScaler(copy=False)))
case("inverse copy=False MinMaxScaler", lambda: inverse_in_place(MinMaxScaler(copy=False)))
case("inverse copy=True StandardScaler", lambda: inverse_in_place(StandardScaler()))
fitted = StandardScaler().fit(pd.DataFrame({"a": [1.0, 3.0]}))
case("inverse copy argument", lambda: (lambda X: (fitted.inverse_transform(X, copy=False).tolist(), X.to_numpy().tolist()))(pd.DataFrame({"a": [1.0, -1.0]})))
case("transform copy argument", lambda: (lambda X: (fitted.transform(X, copy=False).tolist(), X.to_numpy().tolist()))(pd.DataFrame({"a": [1.0, 5.0]})))
