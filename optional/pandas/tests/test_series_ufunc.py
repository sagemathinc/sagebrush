# NumPy ufuncs on a Series (pandas' __array_ufunc__): a ufunc with an operator is that operator, aligned on the index as
# Series arithmetic (reflected where the Series is the second operand, a comparison mirrored); any other ufunc the
# ufunc of the values, two Series aligned first (the union, NaN where one has no label), a Series on the index with
# the Series' name; the methods (reduce, accumulate, outer) the ufunc of the values.
import numpy as np
import pandas as pd
from _cases import case


def show(r):
    if isinstance(r, tuple):
        return tuple(show(v) for v in r)
    if isinstance(r, pd.Series):
        return ("Series", r.index.tolist(), r.tolist(), str(r.dtype), r.name)
    if isinstance(r, np.ndarray):
        return ("ndarray", r.tolist(), str(r.dtype))
    return (type(r).__name__, r)


ser = pd.Series([1, 2, 3, 4])
named = pd.Series([1.0, 4.0, 9.0], index=["a", "b", "c"], name="v")
left = pd.Series([1.0, 2.0, 3.0], index=["a", "b", "c"], name="x")
right = pd.Series([10.0, 20.0, 30.0], index=["b", "c", "d"], name="x")
other = pd.Series([10.0, 20.0, 30.0], index=["b", "c", "d"], name="y")

# (the NumPy user guide's interoperability page)
case("exp", lambda: show(np.exp(ser)))
case("sin", lambda: show(np.sin(ser)))
case("add-array", lambda: show(np.add(ser, np.array([5, 6, 7, 8]))))
# (operators: the Series' own, reflected, a comparison mirrored)
case("add-array-first", lambda: show(np.add(np.array([5, 6, 7, 8]), ser)))
case("subtract-array-first", lambda: show(np.subtract(np.array([5, 6, 7, 8]), ser)))
case("less-array-first", lambda: show(np.less(np.array([2, 2, 2, 2]), ser)))
case("multiply-scalar", lambda: show(np.multiply(ser, 2)))
case("power-scalar-first", lambda: show(np.power(2, ser)))
case("add-aligned", lambda: show(np.add(left, right)))
case("add-aligned-names", lambda: show(np.add(left, other)))
case("greater-equal-same", lambda: show(np.greater_equal(left, left)))
# (other ufuncs: the values, a Series on the index with the name)
case("sqrt-named", lambda: show(np.sqrt(named)))
case("negative", lambda: show(np.negative(ser)))
case("isnan", lambda: show(np.isnan(pd.Series([1.0, np.nan]))))
case("maximum-aligned", lambda: show(np.maximum(left, right)))
case("arctan2-aligned", lambda: show(np.arctan2(left, other)))
case("hypot-array", lambda: show(np.hypot(named, np.array([3.0, 4.0, 5.0]))))
case("negative-dtype", lambda: show(np.negative(ser, dtype="float32")))
# (methods: reductions of the values)
case("add-reduce", lambda: show(np.add.reduce(ser)))
case("maximum-reduce", lambda: show(np.maximum.reduce(named)))
# (an ndarray out= is filled, and the result a Series on the index; an operator ufunc with out= too)
fill = lambda: np.zeros(3)
case("exp-out-array", lambda: (lambda o: (show(np.exp(named, out=o)), o.tolist()))(fill()))
case("add-out-array", lambda: (lambda o: (show(np.add(named, 1, out=o)), o.tolist()))(fill()))
case("exp-out-tuple", lambda: (lambda o: (show(np.exp(named, out=(o,))), o.tolist()))(fill()))
