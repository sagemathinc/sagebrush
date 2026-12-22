# Positional array-like keys are cast to integer positions on retrieval.
import numpy as np
import pandas as pd
from _cases import case

s = pd.Series([7])
case("iloc-float-list", lambda: s.iloc[[0.0]].tolist())
case("iloc-fractional-list", lambda: s.iloc[[0.5, -1.9]].tolist())
case("iloc-float-array", lambda: s.iloc[np.array([0.0])].tolist())
case("iloc-float-list-out-of-bounds", lambda: s.iloc[[1.1]].tolist())
case("iloc-float-scalar", lambda: s.iloc[0.0])
case("iloc-float-column-list", lambda: pd.DataFrame({"a": [7], "b": [9]}).iloc[:, [1.8]].columns.tolist())
case("iloc-float-column-list-out-of-bounds", lambda: pd.DataFrame({"a": [7], "b": [9]}).iloc[:, [-2.8]].columns.tolist())

df = pd.DataFrame({"a": [7], "b": [9]})
case("iloc-float-row", lambda: df.iloc[[-1.9]].to_numpy().tolist())
case("iloc-float-tuple-row-out-of-bounds", lambda: df.iloc[[-1.9], :].to_numpy().tolist())
case("iloc-float-list-write", lambda: s.iloc.__setitem__([0.5], 100))


def assigned(obj, key, value):
    obj.iloc[key] = value
    return obj.tolist() if isinstance(obj, pd.Series) else obj.to_numpy().tolist()


def warned(fn):
    import warnings
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = repr(fn())
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    return [r] + ["%s: %s" % (x.category.__name__, x.message) for x in w]


# (the review's rows)
case("iloc-bool-index-write", lambda: assigned(pd.Series([7, 9]), pd.Index([True, False]), 100))
case("iloc-bool-index-read", lambda: pd.Series([7, 9]).iloc[pd.Index([True, False])].tolist())
case("iloc-object-bool-array-write", lambda: assigned(pd.Series([7, 9]), np.array([True, False], dtype=object), 100))
case("iloc-object-float-array-tuple-read", lambda: pd.DataFrame({"a": [7, 9]}).iloc[np.array([0.0], dtype=object), :].to_numpy().tolist())
case("iloc-empty-float-array-write", lambda: assigned(pd.Series([7, 9]), np.array([], dtype=float), 100))
case("iloc-float-array-write", lambda: assigned(pd.Series([7, 9]), np.array([1.9, -2.8]), 100))
case("iloc-float-list-write-2", lambda: assigned(pd.Series([7, 9]), [1.9, -2.8], 100))
case("iloc-nan-read", lambda: warned(lambda: pd.Series([7, 9]).iloc[[float("nan")]]))
case("iloc-inf-read", lambda: warned(lambda: pd.Series([7, 9]).iloc[[float("inf")]]))
case("iloc-int-list-write", lambda: assigned(pd.Series([7, 9]), [1], 100))

# (alone an object array is cast; in a tuple the bounds are checked before the cast, so without its warning)
case("iloc-object-float-array-read", lambda: pd.Series([7, 9]).iloc[np.array([0.0], dtype=object)].tolist())
case("iloc-inf-tuple-read", lambda: warned(lambda: pd.DataFrame({"a": [7, 9]}).iloc[[3.5, float("inf")], :]))
case("iloc-nan-tuple-read", lambda: warned(lambda: pd.DataFrame({"a": [7, 9]}).iloc[[5.0, float("nan")], :]))
case("iloc-huge-read", lambda: warned(lambda: pd.Series([7, 9]).iloc[[1e300]]))
case("iloc-float-index-series-read", lambda: pd.DataFrame({"a": [7, 9], "b": [1, 2]}).iloc[pd.Index([1.5]), pd.Series([0.5])].to_numpy().tolist())
# (a write names numpy's refusal of a sequence for an Index or a Series, of an array for an array)
case("iloc-float-index-write", lambda: assigned(pd.Series([7, 9]), pd.Index([0.0]), 100))
case("iloc-float-series-write", lambda: assigned(pd.Series([7, 9]), pd.Series([0.0]), 100))
case("iloc-empty-float-index-write", lambda: assigned(pd.Series([7, 9]), pd.Index([], dtype=float), 100))
case("iloc-object-index-write", lambda: assigned(pd.Series([7, 9]), pd.Index([0], dtype=object), 100))
case("iloc-float-row-write", lambda: assigned(pd.DataFrame({"a": [7, 9], "b": [1, 2]}), ([0.0], slice(None)), 100))
case("iloc-float-column-write", lambda: assigned(pd.DataFrame({"a": [7, 9], "b": [1.5, 2.5]}), (slice(None), [0.0]), 100))
case("iloc-string-list-write", lambda: assigned(pd.Series([7, 9]), ["a"], 100))
# (a bool Index is a mask in [] and .loc too)
mask = pd.Index([True, False])
case("bool-index-getitem", lambda: pd.Series([7, 9])[mask].tolist())
case("bool-index-loc", lambda: pd.Series([7, 9]).loc[mask].tolist())
case("bool-index-frame", lambda: pd.DataFrame({"a": [7, 9], "b": [1, 2]})[mask].to_numpy().tolist())
case("bool-index-frame-loc-columns", lambda: pd.DataFrame({"a": [7, 9], "b": [1, 2]}).loc[:, mask].to_numpy().tolist())
case("bool-index-frame-iloc-columns-write", lambda: assigned(pd.DataFrame({"a": [7, 9], "b": [1, 2]}), (slice(None), mask), 100))
case("bool-index-wrong-length", lambda: pd.Series([7, 9, 11]).loc[mask])
