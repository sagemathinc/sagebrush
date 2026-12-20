# A DataFrame from a NumPy array of a smaller integer dtype (int8, int16, int32, uint8, uint16, uint32), as a Series
# of one already is: its dtype kept per column, with columns=, index= and dtype=, and the frame's reductions,
# arithmetic, columns and export as pandas 3.1 gives them. (An unsigned sum is uint64 in pandas, outside the subset.)
import numpy as np
import pandas as pd
from _cases import case


def show(r):
    if isinstance(r, pd.DataFrame):
        return ("DataFrame", r.values.tolist(), [str(d) for d in r.dtypes], r.columns.tolist(), r.index.tolist())
    if isinstance(r, pd.Series):
        return ("Series", r.tolist(), str(r.dtype), r.index.tolist())
    if isinstance(r, np.ndarray):
        return ("ndarray", r.tolist(), str(r.dtype))
    return r


for d in ("int8", "int16", "int32", "uint8", "uint16", "uint32"):
    a = np.array([[1, 2], [3, 4]], d)
    case(d + " 2-d", lambda: show(pd.DataFrame(a)))
    case(d + " 1-d", lambda: show(pd.DataFrame(np.array([5, 6], d))))
    case(d + " columns and index", lambda: show(pd.DataFrame(a, columns=["x", "y"], index=[10, 20])))
    case(d + " dtype=float64", lambda: show(pd.DataFrame(a, dtype="float64")))
    case(d + " dtype=int64", lambda: show(pd.DataFrame(a, dtype="int64")))
    if not d.startswith("uint"):
        case(d + " sum", lambda: show(pd.DataFrame(a).sum()))
    case(d + " to_numpy", lambda: show(pd.DataFrame(a).to_numpy()))
    case(d + " plus 1", lambda: show(pd.DataFrame(a) + 1))
    case(d + " a column", lambda: show(pd.DataFrame(a)[0]))
    case(d + " max", lambda: show(pd.DataFrame(a).max()))
case("int32 no rows", lambda: show(pd.DataFrame(np.empty((0, 2), "int32"))))

# (a review's case: a frame cast from a 2-D array is one pandas block whose rows are contiguous, so its column sums
# and means add each column's values one after another, not pairwise: a cancellation shows it)
cancel = np.array([[2 ** 30, 0], [0, 0], [-2 ** 30, 0], [4, 0]] + [[0, 0]] * 4, "int32")
for dt in ("float32", "float64"):
    case("cast to %s: sum" % dt, lambda: show(pd.DataFrame(cancel, dtype=dt).sum()))
    case("cast to %s: mean" % dt, lambda: show(pd.DataFrame(cancel, dtype=dt).mean()))
    case("cast to %s: sum skipna=False" % dt, lambda: show(pd.DataFrame(cancel, dtype=dt).sum(skipna=False)))
    case("cast to %s: head, copy, selection" % dt, lambda: [show(g.sum()) for g in (pd.DataFrame(cancel, dtype=dt).head(8), pd.DataFrame(cancel, dtype=dt).copy(), pd.DataFrame(cancel, dtype=dt)[[0, 1]])])
    case("cast to %s: one column" % dt, lambda: show(pd.DataFrame(cancel, dtype=dt)[0].sum()))
withnan = np.array([[2 ** 30, np.nan], [0, 0], [-2 ** 30, 0], [4, 0]] + [[0, 0]] * 4)
case("cast with a missing value (pairwise)", lambda: show(pd.DataFrame(withnan, dtype="float32").sum()))
case("no cast (pairwise)", lambda: show(pd.DataFrame(cancel.astype("float32")).sum()))
case("transposed, one column (pairwise)", lambda: show(pd.DataFrame(np.array([[2 ** 30, 0, -2 ** 30, 4, 0, 0, 0, 0]], "float32")).T.sum()))
case("transposed, two columns", lambda: show(pd.DataFrame(np.array([[2 ** 30, 0, -2 ** 30, 4, 0, 0, 0, 0], [1] * 8], "float32")).T.sum()))
