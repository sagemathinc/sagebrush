# read_csv with dtype= float32 or a smaller integer dtype (int8, int16, int32, uint8, uint16, uint32): pandas parses
# such a column as float64 or int64, then casts it. float32 is rounded from the float64 (beyond its range infinite);
# an integer dtype keeps int64's refusals of missing values and text, and refuses a decimal or an out-of-range value,
# the message naming the dtype asked for, each column's in field order. A scalar dtype and one per label or position
# take it (an index column of such a dtype is refused: see test_unsupported).
import io

import numpy as np
import pandas as pd
from _cases import case


def show(r):
    if isinstance(r, pd.DataFrame):
        return ("DataFrame", r.values.tolist(), [str(d) for d in r.dtypes], r.index.tolist(), str(r.index.dtype))
    return r


def read(text, **kw):
    return pd.read_csv(io.StringIO(text), **kw)


for d in ("float32", "int8", "int16", "int32", "uint8", "uint16", "uint32"):
    case(d + " scalar", lambda: show(read("x,y\n1,2\n3,4\n", dtype=d)))
    case(d + " numpy type", lambda: show(read("x\n1\n", dtype=np.dtype(d).type)))
    case(d + " by label", lambda: show(read("x,y\n1,2\n", dtype={"x": d})))
    case(d + " by position", lambda: show(read("x,y\n1,2\n", dtype={1: d})))
    case(d + " missing text", lambda: show(read("x\n1\nNA\n", dtype=d)))
    case(d + " decimal", lambda: show(read("x\n1.5\n", dtype=d)))
    case(d + " text", lambda: show(read("x\nabc\n", dtype=d)))
    case(d + " no rows", lambda: show(read("x,y\n", dtype=d)))
case("int8 overflow", lambda: show(read("x\n300\n", dtype="int8")))
case("int8 at its bounds", lambda: show(read("x\n-128\n127\n", dtype="int8")))
case("int32 overflow", lambda: show(read("x\n3000000000\n", dtype="int32")))
case("uint8 negative", lambda: show(read("x\n-1\n", dtype="uint8")))
case("uint8 300", lambda: show(read("x\n300\n", dtype="uint8")))
case("uint32 at its bound", lambda: show(read("x\n4294967295\n", dtype="uint32")))
case("int32 beyond int64", lambda: show(read("x\n9999999999999999999\n", dtype="int32")))
case("float32 1e40", lambda: show(read("x\n1e40\n", dtype="float32")))
case("float32 0.1", lambda: read("x\n0.1\n", dtype="float32").iloc[0, 0])
case("float32 rounded through float64", lambda: read("x\n1.000000059604644775390625\n", dtype="float32").iloc[0, 0])
case("float32 2**24 + 1", lambda: read("x\n16777217\n", dtype="float32").iloc[0, 0])
case("float32 inf", lambda: show(read("x\ninf\n", dtype="float32")))
case("float32 -0", lambda: repr(read("x\n-0\n", dtype="float32").iloc[0, 0]))
case("mixed per column", lambda: show(read("x,y,z\n1,2.5,a\n", dtype={"x": "int8", "y": "float32"})))
case("float32 sum", lambda: read("x\n0.1\n0.2\n0.3\n", dtype="float32")["x"].sum())

# (a review's cases: each column cast as it is parsed, so its errors come in field order; the data's dtype in the
# message; integers beyond int64's exact range; a dropped field still cast; NumPy's overflow under the caller's
# errstate)
case("int8: out of range before a later column's NA", lambda: show(read("x,y\n300,NA\n", dtype="int8")))
case("int8: 300.0 is float64 data", lambda: show(read("x\n300.0\n", dtype="int8")))
case("int8: beyond 2**53", lambda: show(read("x\n9007199254740993\n", dtype="int8")))
case("int8: a dropped field out of range", lambda: show(read("x\n1,300\n", index_col=False, dtype="int8")))
def overflow_raises():
    with np.errstate(over="raise"):
        return show(read("x\n1e40\n", dtype="float32"))
case("float32: 1e40 under errstate(over='raise')", overflow_raises)
case("int16: many rows", lambda: read("x,y\n" + "".join("%d,2\n" % i for i in range(3000)), dtype="int16").sum().tolist())
