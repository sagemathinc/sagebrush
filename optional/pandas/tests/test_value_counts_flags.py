# Series.value_counts' flags and an object column's buckets, as pandas 3.1's value_counts_internal reads them:
# normalize's, dropna's and sort's truth (an Index's, a Series' or an array's ambiguous one raising even when no value
# is missing), ascending as Series.sort_values checks it (a list-like of exactly one flag); and the values of an
# object column counted as pandas' hashtable counts them, so a float and an equal np.float32 (NumPy 2's comparison)
# share a bucket only where one's probe passes the other.
from decimal import Decimal

import numpy as np
import pandas as pd
from _cases import case


def pairs(r):
    return [(repr(k), type(k).__name__, v) for k, v in zip(r.index.tolist(), r.tolist())], r.name, r.index.name


s = pd.Series([2, 2, 1], name="n")
case("asc-list-false", lambda: pairs(s.value_counts(ascending=[False])))
case("asc-list-true", lambda: pairs(s.value_counts(ascending=[True])))
case("asc-tuple-false", lambda: pairs(s.value_counts(ascending=(False,))))
case("asc-array-true", lambda: pairs(s.value_counts(ascending=np.array([True]))))
case("asc-index-true", lambda: pairs(s.value_counts(ascending=pd.Index([True]))))
case("asc-dict", lambda: pairs(s.value_counts(ascending={0: True})))
case("asc-empty", lambda: s.value_counts(ascending=[]))
case("asc-two", lambda: s.value_counts(ascending=[True, False]))
case("asc-array-two", lambda: s.value_counts(ascending=np.array([True, False])))
case("asc-empty-unsorted", lambda: pairs(s.value_counts(ascending=[], sort=False)))
case("asc-list-str", lambda: s.value_counts(ascending=["x"]))
case("asc-str", lambda: s.value_counts(ascending="x"))
case("asc-none", lambda: s.value_counts(ascending=None))
case("asc-float", lambda: s.value_counts(ascending=1.0))
case("asc-np-int", lambda: s.value_counts(ascending=np.int64(1)))
case("asc-0d", lambda: s.value_counts(ascending=np.array(True)))
case("asc-int-2", lambda: pairs(s.value_counts(ascending=2)))
case("asc-np-bool", lambda: pairs(s.value_counts(ascending=np.bool_(True))))
case("asc-list-empty-list", lambda: pairs(s.value_counts(ascending=[[]])))
case("asc-set", lambda: s.value_counts(ascending={True}))
case("asc-str-sorted-off", lambda: pairs(s.value_counts(ascending="x", sort=False)))

A = np.array([False, True])
for nm, t in [("int", pd.Series([1])), ("float", pd.Series([1.0, np.nan])), ("str", pd.Series(["a"])),
              ("object", pd.Series([1, "a"], dtype=object)), ("bool", pd.Series([True]))]:
    case(nm + ".dropna-array", lambda t=t: t.value_counts(dropna=A))
    case(nm + ".dropna-index", lambda t=t: t.value_counts(dropna=pd.Index([False])))
    case(nm + ".normalize-index", lambda t=t: t.value_counts(normalize=pd.Index([False])))
    case(nm + ".sort-index", lambda t=t: t.value_counts(sort=pd.Index([False])))
    case(nm + ".sort-series", lambda t=t: t.value_counts(sort=pd.Series([False])))
    case(nm + ".sort-array-asc-bad", lambda t=t: t.value_counts(sort=A, ascending="x"))
    case(nm + ".normalize-str", lambda t=t: t.value_counts(normalize="x"))
    case(nm + ".normalize-none", lambda t=t: t.value_counts(normalize=None))
    case(nm + ".dropna-none", lambda t=t: t.value_counts(dropna=None))
case("range-index-normalize", lambda: pd.Series([1]).value_counts(normalize=pd.RangeIndex(1)))

f32 = np.float32
case("f32-normalize", lambda: pairs(pd.Series([0.01, f32(0.01)], dtype=object).value_counts(normalize=True)))
case("f32-first", lambda: pairs(pd.Series([f32(0.01), 0.01], dtype=object).value_counts()))
case("f32-apart", lambda: pairs(pd.Series([0.1, f32(0.1)], dtype=object).value_counts()))
case("f32-half", lambda: pairs(pd.Series([0.5, f32(0.5), 0.5], dtype=object).value_counts()))
case("f32-with-str", lambda: pairs(pd.Series([0.01, f32(0.01), "a", 0.01], dtype=object).value_counts()))
case("f32-ints", lambda: pairs(pd.Series([1, 1.0, True, f32(1), np.int64(1)], dtype=object).value_counts()))
case("f32-missing", lambda: pairs(pd.Series([0.01, None, f32(0.01), np.nan], dtype=object).value_counts()))
case("f32-many", lambda: pairs(pd.Series([x * 0.1 for x in range(30)] + [f32(x * 0.1) for x in range(30)],
                                         dtype=object).value_counts(sort=False)))
case("f32-only", lambda: pairs(pd.Series([f32(0.1), f32(0.1), f32(0.2)], dtype=object).value_counts()))
case("tuples", lambda: pairs(pd.Series([(1, 0.01), (1, f32(0.01)), (1, 0.01)], dtype=object).value_counts()))
case("np-ints", lambda: pairs(pd.Series([np.int64(3), 3, np.int32(3), 3.0], dtype=object).value_counts()))
# (the table's growth puts 2.3 on np.float32(2.3)'s probe only after kh_get missed it: pandas resets that bucket,
# keeps both keys, and fails building its result)
case("f32-growth-error", lambda: pd.Series([0.6, 0.8, 2.3, f32(2.3)], dtype=object).value_counts())
case("f32-growth-dropped", lambda: pairs(pd.Series([0.6, 0.8, 2.3, None, f32(2.3)], dtype=object).value_counts()))
# (with dropna=False the missing values are keys of pandas' table too: None and NaN two buckets, and their puts grow
# the table, so here 2.3 and np.float32(2.3) meet in one bucket, or, None put earlier, stay apart)
gm = pd.Series([0.6, 0.8, 2.3, None, f32(2.3)], dtype=object)
case("missing-key-growth", lambda: pairs(gm.value_counts(sort=False, dropna=False)))
case("missing-key-growth-sorted", lambda: pairs(gm.value_counts(dropna=False, normalize=True)))
case("missing-key-early", lambda: pairs(pd.Series([0.6, None, 0.8, 2.3, f32(2.3)], dtype=object).value_counts(
    dropna=False)))
case("missing-key-many", lambda: pairs(pd.Series([None] * 25 + [0.6, 0.8, 2.3, f32(2.3)], dtype=object).value_counts(
    dropna=False)))
case("missing-key-error", lambda: pd.Series([0.6, 0.8, 2.3, f32(2.3), None], dtype=object).value_counts(dropna=False))
case("none-nan-apart", lambda: pairs(pd.Series([np.nan, None, np.nan, None, 1], dtype=object).value_counts(
    dropna=False)))
case("none-nan-nat", lambda: pairs(pd.Series([None, np.nan, pd.NaT, None], dtype=object).value_counts(dropna=False)))
case("str-none-nan", lambda: pairs(pd.Series(["a", None, "a", np.nan, "b"], dtype=object).value_counts(dropna=False)))
# (pandas' checknull: a Decimal NaN and a complex NaN are missing values)
case("decimal-nan-dropped", lambda: pairs(pd.Series([Decimal("2"), Decimal("NaN"), Decimal("1")],
                                                    dtype=object).value_counts()))
case("complex-nan-dropped", lambda: pairs(pd.Series([complex("nan"), 1 + 0j], dtype=object).value_counts()))
case("complex-nan-kept", lambda: pairs(pd.Series([complex("nan"), 1 + 0j, complex("nan")], dtype=object).value_counts(
    dropna=False)))
# (with dropna=False pandas never calls checknull, so a signaling Decimal NaN is counted without signaling; only its
# table's comparisons of two distinct ones signal, their error cleared. With dropna=True checknull signals.)


def flagged(vals, dropna, trap):
    from decimal import InvalidOperation, localcontext
    with localcontext() as ctx:
        ctx.traps[InvalidOperation] = trap
        ctx.clear_flags()
        try:
            r = pairs(pd.Series(vals, dtype=object).value_counts(dropna=dropna))
        except InvalidOperation:
            r = "InvalidOperation"
        return r, ctx.flags[InvalidOperation]


for nm, vals in [("snan", [Decimal("sNaN")]), ("snan-1", [Decimal("sNaN"), Decimal(1)]),
                 ("1-snan", [Decimal(1), Decimal("sNaN")]), ("snan-float-none", [Decimal("sNaN"), 1.0, None]),
                 ("2-snan-2", [Decimal(2), Decimal("sNaN"), Decimal(2)]),
                 ("snan-snan", [Decimal("sNaN"), Decimal("sNaN")])]:
    for dropna in (False, True):
        for trap in (False, True):
            case("decimal-%s.dropna-%s.trap-%s" % (nm, dropna, trap), lambda v=vals, d=dropna, t=trap: flagged(v, d, t))
# (sort's truth is read before pandas builds the counts' Series, ascending's after)
case("sort-index-before-error", lambda: gm.value_counts(sort=pd.Index([False])))
case("sort-index-before-error-dropna", lambda: gm.value_counts(sort=pd.Index([False]), dropna=False))
case("ascending-after-error", lambda: gm.value_counts(ascending=pd.Index([False])))
case("ascending-two-after-error", lambda: gm.value_counts(ascending=[True, False]))
