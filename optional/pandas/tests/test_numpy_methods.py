# NumPy functions on a Series or DataFrame: np.sum, prod, max, min, mean, std, var, any, all, argmax, argmin, cumsum,
# cumprod and round hand it to its own method (NumPy's _wrapreduction and _wrapfunc), so missing values are skipped
# as pandas skips them and a cumulative or rounded result keeps the index. The keywords NumPy passes on are pandas'
# NumPy compatibility: each taken at its default, a ValueError away from it, a TypeError for one pandas doesn't know.
# The new methods (prod, std, var, cumsum, cumprod, argmax, argmin, round) and any/all over both axes of a frame too.
import numpy as np
import pandas as pd
from _cases import case


def show(r):
    if isinstance(r, pd.Series):
        return ("Series", r.index.tolist(), r.tolist(), str(r.dtype), r.name)
    if isinstance(r, pd.DataFrame):
        return ("DataFrame", r.index.tolist(), r.columns.tolist(), [r[c].tolist() for c in r.columns], [str(d) for d in r.dtypes])
    if isinstance(r, np.ndarray):
        return ("ndarray", r.tolist(), str(r.dtype))
    return (type(r).__name__, r)


s = pd.Series([1.0, np.nan, 3.0], index=["a", "b", "c"], name="v")
frame = pd.DataFrame({"a": [1, 2, 4], "b": [1.5, np.nan, 2.5]}, index=[10, 20, 30])

# (a coverage audit's rows: NumPy's rules on the values were pandas' wrong answers)
case("np.sum skips NaN", lambda: show(np.sum(pd.Series([1.0, np.nan]))))
case("np.argmax skips NaN", lambda: show(np.argmax(pd.Series([1.0, np.nan]))))
case("np.any skips NaN", lambda: show(np.any(pd.Series([np.nan]))))
case("np.cumsum is a Series", lambda: show(np.cumsum(pd.Series([np.nan, 1.0]))))
case("np.cumsum of a frame", lambda: show(np.cumsum(pd.DataFrame([[1, 2]]))))
case("np.sum keepdims refused", lambda: show(np.sum(pd.Series([1]), keepdims=True)))
case("np.mean skips NaN", lambda: show(np.mean(pd.Series([1.0, np.nan]))))
case("np.max skips NaN", lambda: show(np.max(pd.Series([1.0, np.nan]))))
case("np.sum of a frame", lambda: show(np.sum(pd.DataFrame({"a": [1.0, np.nan]}))))
case("np.round is a Series", lambda: show(np.round(pd.Series([1.26]), 1)))
# (each function on a Series with a missing value)
case("sum", lambda: show(np.sum(s)))
case("prod", lambda: show(np.prod(s)))
case("max", lambda: show(np.max(s)))
case("min", lambda: show(np.min(s)))
case("mean", lambda: show(np.mean(s)))
case("std", lambda: show(np.std(s)))
case("std ddof=1", lambda: show(np.std(s, ddof=1)))
case("var", lambda: show(np.var(s)))
case("var correction=1", lambda: show(np.var(s, correction=1)))
case("var ddof=1 correction=1", lambda: show(np.var(s, ddof=1, correction=1)))
case("var correction=None", lambda: show(np.var(s, correction=None)))
case("std correction=0", lambda: show(np.std(s, correction=0)))
case("any", lambda: show(np.any(s)))
case("all", lambda: show(np.all(s)))
case("argmax", lambda: show(np.argmax(s)))
case("argmin", lambda: show(np.argmin(s)))
case("cumsum", lambda: show(np.cumsum(s)))
case("cumprod", lambda: show(np.cumprod(s)))
case("round", lambda: show(np.round(pd.Series([0.5, 1.5, 2.675], name="r"), 2)))
case("around", lambda: show(np.around(pd.Series([0.5, 1.5]))))
# (the keywords NumPy passes on: at their defaults; pandas' ValueError away from them; its TypeError for others)
case("sum dtype=None out=None", lambda: show(np.sum(s, dtype=None, out=None)))
case("sum keepdims=False", lambda: show(np.sum(s, keepdims=False)))
case("sum axis=0", lambda: show(np.sum(s, axis=0)))
case("sum dtype=float", lambda: show(np.sum(s, dtype=float)))
case("sum initial=0", lambda: show(np.sum(s, initial=0)))
case("sum where=True", lambda: show(np.sum(s, where=True)))
case("prod keepdims=True", lambda: show(np.prod(s, keepdims=True)))
case("max keepdims=True", lambda: show(np.max(s, keepdims=True)))
case("max initial=0", lambda: show(np.max(s, initial=0)))
case("mean dtype=float", lambda: show(np.mean(s, dtype=float)))
case("mean where=True", lambda: show(np.mean(s, where=True)))
case("std keepdims=True", lambda: show(np.std(s, keepdims=True)))
case("std mean=2", lambda: show(np.std(s, mean=2.0)))
case("any keepdims=True", lambda: show(np.any(s, keepdims=True)))
case("any where=True", lambda: show(np.any(s, where=True)))
case("cumsum dtype=float", lambda: show(np.cumsum(s, dtype=float)))
case("argmax keepdims=True (the array's)", lambda: show(np.argmax(s, keepdims=True)))
case("argmax keepdims=False (the array's)", lambda: show(np.argmax(s, keepdims=False)))
# (a frame: each column's, or over both axes for axis=None, NumPy's default)
case("frame sum", lambda: show(np.sum(frame)))
case("frame sum axis=0", lambda: show(np.sum(frame, axis=0)))
case("frame prod", lambda: show(np.prod(frame)))
case("frame mean", lambda: show(np.mean(frame)))
case("frame std", lambda: show(np.std(frame)))
case("frame var axis=0", lambda: show(np.var(frame, axis=0)))
case("frame max", lambda: show(np.max(frame)))
case("frame any", lambda: show(np.any(frame)))
case("frame all", lambda: show(np.all(frame)))
case("frame cumsum", lambda: show(np.cumsum(frame)))
case("frame cumprod", lambda: show(np.cumprod(frame)))
case("frame round", lambda: show(np.round(pd.DataFrame({"a": [1.25, 2.5], "b": [1, 2]}), 1)))
case("frame argmax (the array's)", lambda: show(np.argmax(frame)))

# (the methods themselves: dtypes, NaN rules, pandas' errors)
data = {"int64": pd.Series([3, 1, 2], index=[10, 20, 30], name="n"), "int8": pd.Series([100, 100, 2], dtype="int8"),
        "uint8": pd.Series([250, 3], dtype="uint8"), "float64": pd.Series([1.5, np.nan, 2.5]),
        "float32": pd.Series([1.5, np.nan, 2.25], dtype="float32"), "bool": pd.Series([True, False, True]),
        "all-nan": pd.Series([np.nan, np.nan]), "empty": pd.Series([], dtype=float), "one": pd.Series([4.0]),
        "str": pd.Series(["a", "c", "b"]), "wide": pd.Series([2 ** 40, 2 ** 40]),
        "halves": pd.Series([-0.5, 0.5, 1.5, 2.675])}
for k, v in data.items():
    case("%s prod" % k, lambda: show(v.prod()))
    case("%s prod skipna=False" % k, lambda: show(v.prod(skipna=False)))
    case("%s prod min_count=1" % k, lambda: show(v.prod(min_count=1)))
    case("%s prod min_count=3" % k, lambda: show(v.prod(min_count=3)))
    for m in ("std", "var"):
        case("%s %s" % (k, m), lambda: show(getattr(v, m)()))
        case("%s %s ddof=0" % (k, m), lambda: show(getattr(v, m)(ddof=0)))
        case("%s %s ddof=2" % (k, m), lambda: show(getattr(v, m)(ddof=2)))
        case("%s %s skipna=False" % (k, m), lambda: show(getattr(v, m)(skipna=False)))
    if k != "uint8":
        for m in ("cumsum", "cumprod"):
            if k != "str" or m == "cumprod":
                case("%s %s" % (k, m), lambda: show(getattr(v, m)()))
                case("%s %s skipna=False" % (k, m), lambda: show(getattr(v, m)(skipna=False)))
    for m in ("argmax", "argmin"):
        case("%s %s" % (k, m), lambda: show(getattr(v, m)()))
        case("%s %s skipna=False" % (k, m), lambda: show(getattr(v, m)(skipna=False)))
    case("%s round" % k, lambda: show(v.round()))
    case("%s round 1" % k, lambda: show(v.round(1)))
    case("%s round -1" % k, lambda: show(v.round(-1)))
case("argmax tie", lambda: show(pd.Series([2, 5, 5]).argmax()))
case("product", lambda: show(pd.Series([2, 3]).product()))

frames = {"numbers": frame, "mixed": pd.DataFrame({"a": [1, 2], "s": ["x", "y"]}),
          "int32": pd.DataFrame({"a": np.array([1, 2], dtype="int32")}), "bool": pd.DataFrame({"a": [True, True]}),
          "float32": pd.DataFrame({"a": np.array([1.25, 2.5], dtype="float32")}),
          "no rows": pd.DataFrame({"a": []}, dtype=float)}
for k, d in frames.items():
    for m in ("prod", "std", "var"):
        case("frame %s %s" % (k, m), lambda: show(getattr(d, m)()))
        case("frame %s %s numeric_only" % (k, m), lambda: show(getattr(d, m)(numeric_only=True)))
        if k != "mixed":
            case("frame %s %s axis=None" % (k, m), lambda: show(getattr(d, m)(axis=None)))
    if k != "mixed":
        case("frame %s cumsum" % k, lambda: show(d.cumsum()))
    case("frame %s cumprod" % k, lambda: show(d.cumprod()))
    case("frame %s round" % k, lambda: show(d.round()))
    case("frame %s round 1" % k, lambda: show(d.round(1)))
case("frame prod min_count=3", lambda: show(frame.prod(min_count=3)))
case("frame std ddof=0", lambda: show(frame.std(ddof=0)))

# (any and all over both axes of a frame: one np.bool_)
case("frame any axis=None", lambda: show(pd.DataFrame({"a": [0, 0], "b": [np.nan, 0]}).any(axis=None)))
case("frame all axis=None", lambda: show(pd.DataFrame({"a": [1, 1], "b": [np.nan, 2]}).all(axis=None)))
case("frame any axis=None skipna=False", lambda: show(pd.DataFrame({"a": [0, 0], "b": [np.nan, 0]}).any(axis=None, skipna=False)))
case("empty frame any axis=None", lambda: show(pd.DataFrame().any(axis=None)))
case("empty frame all axis=None", lambda: show(pd.DataFrame().all(axis=None)))
case("frame any bool_only axis=None", lambda: show(pd.DataFrame({"a": [0, 1], "b": [False, False]}).any(axis=None, bool_only=True)))

# (a review's cases)
sn = pd.Series([np.nan, 1.0, 2.0])
case("review prod over both axes, row by row", lambda: show(np.prod(pd.DataFrame({"a": [1e200, 1e200], "b": [1e-200, 1e-200]}))))
case("review prod over both axes, reversed", lambda: show(np.prod(pd.DataFrame({"b": [1e-200, 1e-200], "a": [1e200, 1e200]}))))
case("review var over both axes, row by row", lambda: show(np.var(pd.DataFrame({"a": [1e200, -1e200], "b": [3.0, 4.0]}))))
case("review ptp keeps NaN", lambda: show(np.ptp(sn)))
case("review round int 1.5", lambda: show(np.round(pd.Series([1, 2]), 1.5)))
case("review round float 1.5", lambda: show(pd.Series([1.5, 2.0]).round(1.5)))
case("review round int True", lambda: show(pd.Series([1, 2]).round(True)))
case("review round float True", lambda: show(pd.Series([1.25]).round(True)))
case("review round str 1.5", lambda: show(pd.Series(["a"]).round(1.5)))
case("review frame round True", lambda: show(pd.DataFrame({"a": [1.25]}).round(True)))
case("review frame round 1.5", lambda: show(pd.DataFrame({"a": [1.25]}).round(1.5)))
case("review np.round frame True (the array's)", lambda: show(np.round(pd.DataFrame({"a": [1.25]}), True)))
case("review frame round np.int64", lambda: show(pd.DataFrame({"a": [1.25]}).round(np.int64(1))))
case("review argmax NaN then -inf", lambda: show(np.argmax(pd.Series([np.nan, -np.inf]))))
case("review argmin NaN then inf", lambda: show(np.argmin(pd.Series([np.nan, np.inf]))))
case("review argmax -inf, NaN, -inf", lambda: show(pd.Series([-np.inf, np.nan, -np.inf]).argmax()))
case("review var ddof=-1 all NaN", lambda: show(np.var(pd.Series([np.nan]), ddof=-1)))
case("review std ddof=-1 all NaN", lambda: show(np.std(pd.Series([np.nan]), ddof=-1)))
case("review var ddof=-1 all NaN float32", lambda: show(np.var(pd.Series([np.nan], dtype="float32"), ddof=-1)))
mixed = pd.DataFrame({"a": np.array([2, 3], dtype="uint8"), "b": [3, 4]})
narrow = pd.DataFrame({"a": np.array([2, 3], dtype="int8"), "b": [3, 4]})
unsigned = pd.DataFrame({"a": np.array([2, 3], dtype="uint8"), "b": np.array([3, 4], dtype="uint16")})
for m in ("prod", "sum", "min", "max", "mean", "std"):
    case("review uint8+int64 frame %s" % m, lambda: show(getattr(np, m)(mixed, axis=0)))
    case("review int8+int64 frame %s" % m, lambda: show(getattr(np, m)(narrow, axis=0)))
for m in ("min", "max"):
    case("review uint8+uint16 frame %s" % m, lambda: show(getattr(np, m)(unsigned, axis=0)))
for m in ("prod", "std", "var", "cumsum", "cumprod", "argmax", "argmin"):
    for v in (None, 1, "x"):
        case("review %s skipna=%r" % (m, v), lambda: show(getattr(sn, m)(skipna=v)))
for m in ("sum", "prod", "mean", "std", "var", "min", "max"):
    case("review %s keepdims=array(False)" % m, lambda: show(getattr(np, m)(pd.Series([1.0, np.nan, 3.0]), keepdims=np.array(False))))
case("review argmin out (pandas names argmax)", lambda: show(np.argmin(sn, out=np.array(0))))
case("review argmin unknown keyword", lambda: show(sn.argmin(foo=1)))
case("review frame prod skipna=None", lambda: show(frame.prod(skipna=None)))
case("review frame cumsum skipna=None", lambda: show(frame.cumsum(skipna=None)))
