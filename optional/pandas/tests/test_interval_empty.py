# IntervalIndex.is_overlapping and is_non_overlapping_monotonic with empty
# intervals (left == right) and missing ones. Sagebrush's subset can't build
# such an index (qcut never makes one, and IntervalIndex's constructors are
# refused), so this test builds them with the internal constructor and its .out
# is Sagebrush's. Each case's `want` is pandas 3.1.0's answer for the same
# intervals (pd.IntervalIndex.from_tuples(..., closed=...), run in the oracle).
import numpy as np
from pandas._pd_interval import Interval, IntervalIndex
from _cases import case

nan = np.nan


def ix(pairs, closed):
    return IntervalIndex._pd_new([Interval(float(a), float(b), closed) if a == a else nan for a, b in pairs], closed)


def check(pairs, closed, want):
    i = ix(pairs, closed)
    got = (i.is_overlapping, i.is_non_overlapping_monotonic)
    return "ok" if got == want else "DIFF: got %r, pandas %r" % (got, want)


# (an empty interval overlaps nothing unless closed='both', where [1, 1] is the point 1)
for c in ("right", "left", "neither"):
    case("inside-" + c, lambda: check([(0, 2), (1, 1)], c, (False, False)))
    case("inside-reversed-" + c, lambda: check([(1, 1), (0, 2)], c, (False, False)))
    case("empty-between-" + c, lambda: check([(0, 2), (1, 1), (1.5, 3)], c, (True, False)))
    case("empty-twice-" + c, lambda: check([(1, 1), (1, 1)], c, (False, True)))
    case("empty-at-ends-" + c, lambda: check([(0, 2), (0, 0)], c, (False, True)))
    case("empties-inside-" + c, lambda: check([(0, 3), (1, 1), (2, 2)], c, (False, False)))
    case("empty-missing-" + c, lambda: check([(1, 1), (nan, nan), (0, 2)], c, (False, False)))
case("inside-both", lambda: check([(0, 2), (1, 1)], "both", (True, False)))
case("empty-twice-both", lambda: check([(1, 1), (1, 1)], "both", (True, False)))
case("empty-at-end-both", lambda: check([(0, 2), (2, 2)], "both", (True, False)))
case("points-apart-both", lambda: check([(2, 2), (1, 1)], "both", (False, True)))
