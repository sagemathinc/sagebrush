# The scalers' copies, memory order and precision: pandas input is read in
# Fortran order, as pandas 3.1 gives it, so the sums over samples add in
# NumPy's order for that layout; a copy keeps a Fortran-ordered array's order;
# copy=False changes a DataFrame whose columns share the kept dtype, as the
# view pandas gives scikit-learn does.
import numpy as np
import pandas as pd
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import MinMaxScaler, StandardScaler
from sklearn.utils.validation import check_X_y, check_array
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


# check_array's memory order in any number of dimensions (allow_nd): a copy, a conversion or a writeable copy of a
# read-only array keeps the input's axis order by stride, as NumPy's order "K"; order="C"/"F" give that order; the
# layout, strides, writeability, whether the result is the input or shares its memory, and the values
def nd_root(a):
    while a.base is not None:
        a = a.base
    return a


def nd_layout(a, x):
    return (layout(a), a.shape, a.strides, bool(a.flags.writeable), a is x, nd_root(a) is nd_root(x), a.ravel().tolist()[:8])


def read_only(a):
    a.flags.writeable = False
    return a


def nd_inputs():
    for shp in ((5,), (2, 3, 4), (2, 3, 2, 2)):
        base = np.arange(float(np.prod(shp))).reshape(shp)
        wide = np.arange(float(np.prod(shp) * 2)).reshape(shp[:-1] + (shp[-1] * 2,))
        yield f"{len(shp)}-D C", lambda base=base: base.copy()
        yield f"{len(shp)}-D strided", lambda wide=wide: wide.copy()[..., ::2]
        if len(shp) > 1:
            yield f"{len(shp)}-D F", lambda base=base: np.asfortranarray(base)
            yield f"{len(shp)}-D F int", lambda base=base: np.asfortranarray(base.astype(np.int64))
            yield f"{len(shp)}-D F read-only", lambda base=base: read_only(np.asfortranarray(base))
            yield f"{len(shp)}-D F strided", lambda wide=wide: np.asfortranarray(wide)[..., ::2]
            yield f"{len(shp)}-D axes moved", lambda base=base: np.moveaxis(base.copy(), 0, -1)
            yield f"{len(shp)}-D reversed", lambda base=base: base.copy()[::-1]
    yield "3-D F one row", lambda: np.asfortranarray(np.arange(6.0).reshape(2, 1, 3))
    yield "3-D transposed, reversed", lambda: np.arange(24.0).reshape(2, 3, 4).transpose(2, 1, 0)[:, ::-1]
    yield "3-D broadcast", lambda: np.broadcast_to(np.arange(4.0), (2, 3, 4))


for name, make in nd_inputs():
    for kw in ({}, {"copy": True}, {"dtype": np.float32}, {"dtype": np.int32}, {"copy": True, "dtype": np.float32},
               {"order": "C"}, {"order": "F"}, {"order": "C", "copy": True}, {"order": "F", "copy": True},
               {"order": "F", "dtype": np.float32}, {"force_writeable": True}, {"force_writeable": True, "copy": True},
               {"dtype": [np.float64, np.float32], "force_writeable": True}):
        case(f"check_array nd {name} {sorted(kw)} {[str(np.dtype(v)) for k, v in sorted(kw.items()) if k == 'dtype' and not isinstance(v, list)]}",
             lambda make=make, kw=kw: (lambda x: nd_layout(check_array(x, allow_nd=True, ensure_2d=False, **kw), x))(make()))
for name, make in nd_inputs():
    if name.startswith("1-D"):
        continue
    for kw in ({}, {"copy": True}, {"dtype": np.float32}, {"order": "F", "copy": True}, {"force_writeable": True}):
        case(f"check_X_y nd {name} {sorted(kw)}",
             lambda make=make, kw=kw: (lambda x: nd_layout(check_X_y(x, np.arange(x.shape[0]), allow_nd=True, **kw)[0], x))(make()))


# a copy or a conversion in Fortran order is an array of its own (it owns its data, no base), with NumPy's strides,
# also on length-1 axes (an array with at most one axis longer than 1 is C- and Fortran-contiguous at once); an array
# with no elements is never copied (it shares no memory with the input), so copy=True returns it itself, read-only
# if it was
def own(a, x):
    return (str(a.dtype), a.shape, a.strides, bool(a.flags.owndata), a.base is None, a is x, bool(a.flags.writeable),
            a.ravel().tolist()[:6])


def own_inputs():
    for shp in ((1, 1, 1), (1, 1), (2, 3), (2, 3, 4), (1, 1, 4), (2, 1, 1), (1, 3, 1), (5, 1), (1, 5), (3, 1, 1)):
        base = np.arange(float(np.prod(shp))).reshape(shp)
        yield f"{shp} C", lambda base=base: base.copy()
        yield f"{shp} F", lambda base=base: np.asfortranarray(base)
        yield f"{shp} read-only", lambda base=base: read_only(base.copy())
    yield "(4, 3)[::2, 1:2]", lambda: np.arange(12.0).reshape(4, 3)[::2, 1:2]
    yield "(4, 3)[1:2, ::2]", lambda: np.arange(12.0).reshape(4, 3)[1:2, ::2]
    yield "(4, 6)[::2, 1:2]", lambda: np.arange(24.0).reshape(4, 6)[::2, 1:2]


for name, make in own_inputs():
    for kw in ({"order": "F", "copy": True}, {"order": "F"}, {"order": "F", "dtype": np.float32},
               {"order": "F", "dtype": np.int32}, {"copy": True}, {"dtype": np.float32}, {"order": "C", "copy": True},
               {"force_writeable": True}, {"force_writeable": True, "order": "F"}):
        case(f"own {name} {sorted(kw)} {[str(np.dtype(v)) for k, v in sorted(kw.items()) if k == 'dtype']}",
             lambda make=make, kw=kw: (lambda x: own(check_array(x, allow_nd=True, **kw), x))(make()))
for name, lst in (("column", [[1.0], [2.0]]), ("row", [[1.0, 2.0]]), ("3-D column", [[[1.0]], [[2.0]]]),
                  ("int row", [[1, 2]]), ("int column", [[1], [2], [3]])):
    for kw in ({"order": "F"}, {"order": "F", "dtype": np.float32}, {"order": "F", "copy": True}, {}, {"order": "C"}):
        case(f"own list {name} {sorted(kw)} {[str(np.dtype(v)) for k, v in sorted(kw.items()) if k == 'dtype']}",
             lambda lst=lst, kw=kw: own(check_array(lst, allow_nd=True, **kw), None))
case("own check_X_y (3, 1, 1) F", lambda: (lambda x: own(check_X_y(x, [1, 2, 3], allow_nd=True, order="F", copy=True)[0], x))(np.asfortranarray(np.ones((3, 1, 1)))))
for shp in ((2, 0, 4), (0, 3), (2, 0)):
    for kw in ({"order": "F", "copy": True}, {"copy": True}, {"order": "C", "copy": True}, {"force_writeable": True},
               {"order": "F"}):
        case(f"own empty read-only {shp} {sorted(kw)}",
             lambda shp=shp, kw=kw: (lambda x: own(check_array(x, allow_nd=True, ensure_min_samples=0, ensure_min_features=0, **kw), x))(read_only(np.empty(shp))))


# object and str arrays (dtype=None): Fortran and order-keeping copies have NumPy's strides and values, and leave the
# input alone (ownership aside: a copy of such an array is a view here)
def text_copy(a, x):
    before = x.tolist()
    if a.flags.writeable and a.size:
        a[(0,) * a.ndim] = a[(0,) * a.ndim] * 2
    return (str(a.dtype), a.shape, a.strides, bool(a.flags["C_CONTIGUOUS"]), bool(a.flags["F_CONTIGUOUS"]), a is x,
            bool(a.flags.writeable), a.tolist(), x.tolist() == before)


for name, make in (("object (2, 1)", lambda: np.array([[1], [2]], dtype=object)),
                   ("str (2, 1)", lambda: np.array([["a"], ["b"]])),
                   ("object (1, 2)", lambda: np.array([[1, 2]], dtype=object)),
                   ("str (1, 2)", lambda: np.array([["a", "b"]])),
                   ("object (2, 2)", lambda: np.array([[1, 2], [3, 4]], dtype=object)),
                   ("str (2, 2)", lambda: np.array([["a", "bb"], ["c", "d"]])),
                   ("object (2, 2).T", lambda: np.array([[1, 2], [3, 4]], dtype=object).T),
                   ("str (2, 2).T", lambda: np.array([["a", "bb"], ["c", "d"]]).T),
                   ("str (1, 2, 1)", lambda: np.array([[["a"], ["b"]]])),
                   ("object (2, 3)[:, ::2]", lambda: np.array([[1, 2, 3], [4, 5, 6]], dtype=object)[:, ::2])):
    for kw in ({"order": "F", "copy": True}, {"order": "F"}, {"copy": True}, {"order": "C", "copy": True},
               {"force_writeable": True}):
        def run(make=make, kw=kw):
            x = make()
            if "force_writeable" in kw:
                x.flags.writeable = False
            return text_copy(check_array(x, dtype=None, allow_nd=True, **kw), x)
        case(f"text copy {name} {sorted(kw)}", run)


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
