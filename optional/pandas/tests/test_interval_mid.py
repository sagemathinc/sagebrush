# Interval.mid and .length at the edges of float64's range: pandas computes
# mid as 0.5 * (left + right), so Python int ends whose sum is past float's
# range raise OverflowError, float ends overflow to inf, and NumPy int ends
# wrap as NumPy's scalar add does.
import numpy as np
import pandas as pd
from _cases import case


def fields(a, b):
    i = pd.Interval(a, b)
    return (i.mid, i.length)


case("int-big", lambda: pd.Interval(10**308, 10**308).mid)
case("int-big-negative", lambda: pd.Interval(-10**308, -10**308).mid)
case("int-big-opposite", lambda: fields(-10**308, 10**308))
case("int-past-float", lambda: pd.Interval(0, 10**309).mid)
case("int-past-float-length", lambda: pd.Interval(0, 10**309).length == 10**309)
case("int-float-mixed", lambda: fields(10**308, 1.7e308))
case("float-big", lambda: fields(1e308, 1e308))
case("float-big-negative", lambda: fields(-1e308, -1e308))
case("float-infinite", lambda: fields(-np.inf, np.inf))
case("int-small", lambda: fields(1, 2))
case("int-past-2**53", lambda: fields(2**53 + 1, 2**53 + 1))
case("int64-wraps", lambda: fields(np.int64(2**62), np.int64(2**62)))
case("int64-max", lambda: fields(np.int64(2**63 - 1), np.int64(2**63 - 1)))
case("int32-max", lambda: fields(np.int32(2**31 - 1), np.int32(2**31 - 1)))
case("int8", lambda: fields(np.int8(100), np.int8(100)))
case("float32-big", lambda: fields(np.float32(3e38), np.float32(3e38)))
