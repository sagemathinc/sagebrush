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
