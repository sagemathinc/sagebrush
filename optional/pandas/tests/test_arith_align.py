# Series and DataFrame arithmetic where the operands line up: fill_value with an operand that isn't a scalar (the
# bare numpy operator, so // and % by 0 stay integer), % by a bool divisor, a named method's 0-d array (a numpy
# scalar of its dtype), lists of numpy numbers (their own dtype), Index operands (their dtype, fill_value and
# name), a row Series in another column order, zero-column frames with repeated row labels, and 2-D arrays
# for each axis. Each case prints the result with its dtypes, or the exception.
import numpy as np
import pandas as pd
from _cases import case

D, S, I = pd.DataFrame, pd.Series, pd.Index


def t(name, f):
    case(name, f)
    case(name + ".dtypes", lambda: [str(d) for d in f().dtypes] if isinstance(f(), D) else str(f().dtype))


def rows(name, f):
    # (a zero-column frame: its shape and row labels)
    case(name, lambda: (f().shape, f().index.tolist(), f().index.name))


# filled // and % by 0: numpy's own with a frame, a list, a row or column Series, a 2-D array; masked with a scalar
one, zero = D({"a": [1, -1, 0]}), D({"a": [0, 0, 0]})
t("fill-floordiv-frame", lambda: one.floordiv(zero, fill_value=0))
t("fill-mod-frame", lambda: one.mod(zero, fill_value=0))
t("fill-floordiv-list", lambda: D({"a": [1], "b": [2]}).floordiv([0, 0], fill_value=0))
t("fill-mod-list", lambda: D({"a": [1]}).mod([0], fill_value=0))
t("fill-floordiv-row", lambda: D({"a": [1]}).floordiv(S([0], index=["a"]), fill_value=0))
t("fill-floordiv-column", lambda: one.floordiv(S([0, 0, 0]), axis=0, fill_value=0))
t("fill-floordiv-2d", lambda: D({"a": [1]}).floordiv(np.array([[0]]), fill_value=0))
t("fill-floordiv-float", lambda: D({"a": [1.0, -1.0, 0.0]}).floordiv(D({"a": [0.0, 0.0, 0.0]}), fill_value=0))
t("fill-floordiv-realigned", lambda: D({"a": [1, 2]}).floordiv(D({"a": [0]}), fill_value=0))
t("fill-floordiv-missing", lambda: D({"a": [1.0, np.nan]}).floordiv(D({"a": [np.nan, 0.0]}), fill_value=0))
t("nofill-floordiv-frame", lambda: one.floordiv(zero))
t("nofill-mod-list", lambda: D({"a": [1]}).mod([0]))
t("op-floordiv-frame", lambda: one // zero)
t("fill-floordiv-scalar", lambda: one.floordiv(0, fill_value=0))
t("fill-mod-scalar", lambda: one.mod(0, fill_value=0))
t("series-fill-floordiv", lambda: S([1, -1]).floordiv(S([0, 0]), fill_value=0))

# % by a bool divisor: no NaN for False (pandas masks only an integer divisor's zeros)
t("mod-false", lambda: S([1, 2]).mod(False))
t("mod-true", lambda: S([1, 2]).mod(True))
t("op-mod-false", lambda: S([1]) % False)
t("mod-bool-series", lambda: S([1, 2]) % S([False, True]))
t("mod-bool-array", lambda: S([1]) % np.array([False]))
t("rmod-bool-column", lambda: S([False, True]).rmod(1))
t("mod-false-float", lambda: S([1.5]).mod(False))
t("mod-zero", lambda: S([1]).mod(0))
t("floordiv-false", lambda: S([1]).floordiv(False))
t("bool-mod-false", lambda: S([True]).mod(False))
t("frame-mod-false", lambda: D({"a": [3]}).mod(False))

# a named method's 0-d array: a numpy scalar of its dtype; an operator's, or a numpy number: a weak scalar
fb = D({"a": [False, True]})
t("zerodim-sub-fill", lambda: fb.sub(np.array(255, dtype="uint8"), fill_value=0))
t("zerodim-sub", lambda: fb.sub(np.array(255, dtype="uint8")))
t("zerodim-sub-op", lambda: fb - np.array(255, dtype="uint8"))
t("npscalar-sub", lambda: fb.sub(np.uint8(255)))
t("zerodim-int8-int16", lambda: D({"a": [1]}).astype("int8").add(np.array(1, dtype="int16"), fill_value=0))
t("zerodim-int64-float32", lambda: D({"a": [1]}).add(np.array(1.5, dtype="float32")))
t("zerodim-float32-float64", lambda: D({"a": [1.0]}, dtype="float32").add(np.array(1, dtype="float64")))
t("zerodim-floordiv-zero", lambda: D({"a": [1]}).floordiv(np.array(0, dtype="int8")))
t("zerodim-mod-false", lambda: D({"a": [1]}).mod(np.array(False)))
t("zerodim-nan-fill", lambda: D({"a": [1.0, np.nan]}).add(np.array(np.nan), fill_value=5))
t("series-zerodim", lambda: S([False]).sub(np.array(255, dtype="uint8"), fill_value=0))

# lists of numpy numbers keep their dtype
i8 = S([127]).astype("int8")
t("list-int8-fill", lambda: i8.add([np.int8(1)], fill_value=0))
t("list-int8", lambda: i8 + [np.int8(1)])
t("list-int", lambda: i8 + [1])
t("list-int8-int16", lambda: S([1, 2]).astype("int8") + [np.int8(1), np.int16(1)])
t("list-int8-pyint", lambda: S([1, 2]).astype("int8") + [np.int8(1), 1])
t("list-uint8", lambda: S([1]).astype("int8") + [np.uint8(1)])
t("list-float32", lambda: S([1.0], dtype="float32") + [np.float32(0.1)])
t("frame-row-int8", lambda: D({"a": [127]}).astype("int8") + [np.int8(1)])
t("frame-column-int8", lambda: D({"a": [127]}).astype("int8").add([np.int8(1)], axis=0))
for name, v in [("i8", [np.int8(1)]), ("i8-i16", [np.int8(1), np.int16(2)]), ("i8-int", [np.int8(1), 1]),
                ("u8", [np.uint8(1)]), ("u8-u16", [np.uint8(1), np.uint16(2)]), ("i32-i64", [np.int32(1), np.int64(1)]),
                ("f32", [np.float32(0.5)]), ("f32-float", [np.float32(0.5), 1.0]), ("i8-f32", [np.int8(1), np.float32(1)]),
                ("i8-nan", [np.int8(1), np.nan]), ("i8-none", [np.int8(1), None]), ("i8-f32nan", [np.int8(1), np.float32("nan")]),
                ("f32-f64", [np.float32(1), np.float64(1)]), ("i8-f64", [np.int8(1), 2.5])]:
    case("construct-" + name, lambda v=v: (str(S(v).dtype), S(v).tolist(), str(I(v).dtype)))
case("construct-u8-i8", lambda: str(S([np.uint8(1), np.int8(1)]).dtype))

# Index operands: their own dtype, fill_value as a scalar test, the name only when it's the Series'
t("index-pow-fill", lambda: S([2.0]).pow(I([np.nan]), fill_value=0))
t("index-float32-fill", lambda: S([0.1], dtype="float32").add(I([0.2], dtype="float32"), fill_value=0))
t("index-float32", lambda: S([0.1], dtype="float32") + I([0.2], dtype="float32"))
t("index-fill-present", lambda: S([np.nan]).add(I([1.0]), fill_value=5))
t("index-fill-broadcast", lambda: S([1.0, np.nan]).add(I([5.0]), fill_value=0))
case("index-fill-two", lambda: S([1, 2]).add(I([5, 6]), fill_value=0))
case("index-fill-empty", lambda: S([1, 2]).add(I([], dtype="float64"), fill_value=0))
case("index-rsub-fill-two", lambda: S([1, 2]).rsub(I([5, 6]), fill_value=0))
case("index-longer", lambda: S([1]) + I([1, 2]))
t("index-broadcast", lambda: S([1, 2]) + I([5]))
case("index-mismatch", lambda: S([1, 2]) + I([1, 2, 3]))
t("index-same-name", lambda: S([1, 2], name="x") + I([5, 6], name="x"))
t("index-other-name", lambda: S([1, 2], name="x") + I([5, 6], name="y"))
t("index-floordiv-zero", lambda: S([1]) // I([0]))
t("index-floordiv-nan-fill", lambda: S([1]).floordiv(I([np.nan]), fill_value=0))
t("index-mod-false", lambda: S([1]) % I([False]))
t("index-str", lambda: S(["a"]) + I(["b"]))
t("index-radd", lambda: I([5, 6]) + S([1, 2]))
t("frame-index-float32-fill", lambda: D({"a": [0.1]}, dtype="float32").add(I([0.2], dtype="float32"), fill_value=0))
t("frame-index-float32-rows", lambda: D({"a": [0.1]}, dtype="float32").add(I([0.2], dtype="float32"), axis=0))
t("frame-index-pow-fill", lambda: D({"a": [2.0]}).pow(I([np.nan]), fill_value=0))

# a row Series in another column order: both line up on the sorted labels
ba = D({"b": [1], "a": [2]})
t("row-reordered-fill", lambda: ba.add(S([3, 5], index=["a", "b"]), fill_value=0))
t("row-reordered", lambda: ba + S([3, 5], index=["a", "b"]))
t("row-same-order", lambda: ba + S([3, 5], index=["b", "a"]))
t("row-reordered-three", lambda: D({"b": [1], "c": [2], "a": [0]}).sub(S([3, 5, 7], index=["c", "a", "b"])))
t("row-reordered-dtypes", lambda: D({"b": [1], "a": [2.5]}).add(S([3, 5], index=["a", "b"])))
t("row-reordered-ints", lambda: D({2: [1], 1: [2]}).mul(S([3, 5], index=[1, 2])))
t("frame-reordered", lambda: ba.add(D({"a": [3], "b": [5]})))

# zero-column frames: the rows are the outer join, repeated labels as merge repeats them
for a, b in [([0, 0], [0]), ([0], [0, 0]), ([0, 0], [1]), ([1, 0], [0]), ([0, 0], [0, 0]), ([0, 0, 1], [0, 0, 2]),
             ([2, 0, 0], [1, 0]), ([0, 1, 0], [0]), (["b", "a", "a"], ["a"]), ([0, 0], []), ([1, 0, 0], []),
             ([1, 0, 0], [1, 0, 0]), ([0, 0], [0.5])]:
    rows("empty-frame %s %s" % (a, b), lambda a=a, b=b: D(index=a).add(D(index=b), fill_value=0))
    rows("empty-column %s %s" % (a, b), lambda a=a, b=b: D(index=a).add(S(range(len(b)), index=b, dtype="float64"),
                                                                       axis=0))
rows("empty-frame-op", lambda: D(index=[0, 0]) - D(index=[0]))
rows("empty-frame-names", lambda: D(index=I([0, 0], name="x")).add(D(index=I([1], name="y"))))
rows("empty-frame-left-unnamed", lambda: D(index=I([0], name=None)).add(D(index=I([1], name="y"))))
case("series-index-name", lambda: (S([1], index=I([0], name="x")) + S([1], index=I([1], name="y"))).index.name)
case("frame-index-name", lambda: D({"c": [1]}, index=I([0], name="x")).add(D({"c": [1]}, index=I([1]))).index.name)

# 2-D arrays: (rows, 1) across the columns, (1, columns) a row, or on axis=0 a column that needs one value per row
two = D({"a": [1, 2], "b": [3, 4]})
case("block-1x1-rows", lambda: D({"a": [1, 2]}).add(np.array([[1]]), axis=0))
t("block-1x1-columns", lambda: D({"a": [1, 2]}).add(np.array([[1]])))
t("block-1x1-op", lambda: D({"a": [1, 2]}) + np.array([[1]]))
t("block-1x1-one-row", lambda: D({"a": [1]}).add(np.array([[1]]), axis=0))
case("block-1x1-wide", lambda: two.add(np.array([[1]])))
t("block-row-rows", lambda: two.add(np.array([[1, 2]]), axis=0))
t("block-row-columns", lambda: two.add(np.array([[1, 2]]), axis=1))
t("block-column-rows", lambda: two.add(np.array([[1], [2]]), axis=0))
t("block-column-columns", lambda: two.add(np.array([[1], [2]]), axis=1))
t("block-one-row-rows", lambda: D({"a": [1], "b": [3]}).add(np.array([[1]]), axis=0))
case("block-row-short", lambda: D({"a": [1, 2]}).add(np.array([[1, 2]]), axis=0))
t("block-row-fill", lambda: D({"a": [1.0, np.nan], "b": [np.nan, 4.0]}).add(np.array([[np.nan, 2.0]]), axis=0,
                                                                            fill_value=0))
