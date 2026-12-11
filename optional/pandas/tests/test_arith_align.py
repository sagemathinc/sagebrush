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

# object values: pandas' object arithmetic, value by value, an object result (missing values masked out on a
# TypeError); signed and unsigned numpy numbers together are object, numpy numbers pandas makes uint64 promote
# as uint64 (with int64, float64)
for name, f in [("list-mixed-fill", lambda: S([1, 2]).add([np.int8(2), np.uint8(3)], fill_value=0)),
                ("list-mixed", lambda: S([1, 2]) + [np.int8(2), np.uint8(3)]),
                ("list-mixed-mul", lambda: S([1, 2]) * [np.int8(2), np.uint8(3)]),
                ("list-mixed-then", lambda: S([1, 2]).add([np.int8(2), np.uint8(3)], fill_value=0) + 1),
                ("frame-row-mixed", lambda: D({"a": [1], "b": [2]}).add([np.int8(2), np.uint8(3)])),
                ("frame-row-mixed-fill", lambda: D({"a": [1], "b": [2]}).add([np.int8(2), np.uint8(3)], fill_value=0)),
                ("frame-column-mixed", lambda: D({"a": [1, 2]}).add([np.int8(2), np.uint8(3)], axis=0)),
                ("index", lambda: S([1, 2]).add(I([1, 2], dtype="object"))),
                ("index-op", lambda: S([1, 2]) + I([1, 2], dtype="object")),
                ("index-float", lambda: S([1, 2]) + I([1.5, 2], dtype="object")),
                ("index-float-series", lambda: S([1.0, 2]) + I([1, 2], dtype="object")),
                ("index-broadcast", lambda: S([1, 2]) + I([1], dtype="object")),
                ("index-bool", lambda: S([1, 2]) + I([True, False], dtype="object")),
                ("index-radd", lambda: I([1, 2], dtype="object") + S([1, 2])),
                ("index-missing", lambda: S([1, 2]).add(I([1, None], dtype="object"))),
                ("index-sub", lambda: S([1, 2]) - I([1, 2], dtype="object")),
                ("index-rsub", lambda: S([1, 2]).rsub(I([1, 5], dtype="object"))),
                ("index-div", lambda: S([1, 2]) / I([2, 4], dtype="object")),
                ("index-floordiv", lambda: S([1, 2]) // I([2, 4], dtype="object")),
                ("index-mod", lambda: S([1, 2]) % I([2, 3], dtype="object")),
                ("index-pow", lambda: S([1, 2]) ** I([2, -1], dtype="object")),
                ("index-float-missing", lambda: S([1.5, np.nan]) + I([1, 2], dtype="object")),
                ("index-bool-series", lambda: S([True, False]) + I([1, 2], dtype="object")),
                ("frame-index-rows", lambda: D({"a": [1, 2]}).add(I([1, 2], dtype="object"), axis=0, fill_value=0)),
                ("frame-index-columns", lambda: D({"a": [1], "b": [2]}) + I([1, 2], dtype="object")),
                ("column-add", lambda: S([1, None], dtype=object) + 1),
                ("column-radd", lambda: 1 + S([1, None], dtype=object)),
                ("column-str", lambda: S(["a", "b"], dtype=object) + "x"),
                ("column-nan", lambda: S([1, np.nan], dtype=object) + 1),
                ("column-pow", lambda: S([1, None], dtype=object) ** 2),
                ("with-column", lambda: S([1, 2]) + S([1, None], dtype=object)),
                ("with-column-int8", lambda: S([1, None], dtype=object) + S([1, 2]).astype("int8")),
                ("with-column-float32", lambda: S([1, None], dtype=object) + S([1.5, 2.5], dtype="float32")),
                ("numpy-add", lambda: S([np.int8(2), np.uint8(3)]) + 1),
                ("numpy-add-numpy", lambda: S([np.int8(2), np.uint8(3)]) + np.uint8(1)),
                ("numpy-mul-float", lambda: S([np.int8(2), np.uint8(3)]) * 2.5),
                ("numpy-missing", lambda: S([np.int8(2), np.uint8(3), None]) + 1),
                ("numpy-missing-series", lambda: S([np.int8(2), np.uint8(3), None]) + S([1, 2, 3])),
                ("numpy-pow", lambda: S([np.int8(2), np.uint8(3)]) ** 2),
                ("uint64-list-fill", lambda: S([1, 2]).add([np.uint8(2), 3], fill_value=0)),
                ("uint64-list", lambda: S([1, 2]) + [np.uint8(2), 3]),
                ("uint64-list-float32", lambda: S([1, 2]).astype("float32") + [np.uint8(2), 3]),
                ("uint64-array", lambda: S([1, 2]).add(np.array([2, 3], dtype="uint64"))),
                ("uint64-list-floordiv", lambda: S([1.5, 2]).floordiv([np.uint8(0), 3])),
                ("uint64-list-mod-op", lambda: S([1, 2]) % [np.uint8(0), 3]),
                ("uint64-list-mod", lambda: S([1, 2]).mod([np.uint8(0), 3])),
                ("frame-uint64-column", lambda: D({"a": [1, 2]}).add([np.uint8(2), 3], axis=0)),
                ("frame-zerodim-uint64", lambda: D({"a": [1]}).add(np.array(1, dtype="uint64"))),
                ("frame-zerodim-uint64-op", lambda: D({"a": [1]}) + np.array(1, dtype="uint64")),
                ("series-zerodim-uint64", lambda: S([1]).add(np.array(1, dtype="uint64"))),
                ("frame-npscalar-uint64", lambda: D({"a": [1]}).add(np.uint64(1)))]:
    t("object-" + name, f)
for name, f in [("index-str", lambda: S([1, 2]) + I([1, "a"], dtype="object")),
                ("index-zero", lambda: S([1]) // I([0], dtype="object")),
                ("index-zero-div", lambda: S([1]) / I([0], dtype="object")),
                ("index-zero-float", lambda: S([1.0]) / I([0], dtype="object")),
                ("index-fill", lambda: S([1, 2]).add(I([1, 2], dtype="object"), fill_value=0)),
                ("frame-index-columns-bad", lambda: D({"a": [1, 2]}).add(I([1, 2], dtype="object"))),
                ("frame-row-str", lambda: D({"a": [1], "b": [2]}) + [1, "x"]),
                ("column-str-int", lambda: S([1, None, "a"], dtype=object) + S([5, 2, 3]))]:
    case("object-" + name, f)
for name, v in [("i32-u8-f32", [np.int32(16777217), np.uint8(2), np.float32(0.5)]), ("i8-u8-none", [np.int8(3), np.uint8(3), None]),
                ("u8-negint", [np.uint8(2), -3]), ("u8-negint-none", [np.uint8(3), -1, None]), ("u8-negfloat", [np.uint8(3), -1.5]),
                ("u8-nan", [np.uint8(3), np.nan]), ("u8-i8-nan", [np.uint8(3), np.int8(-1), np.nan]),
                ("i8-u8-float", [np.int8(3), np.uint8(3), 0.5]), ("i8-u8-f64", [np.int8(3), np.uint8(3), np.float64(0.5)]),
                ("i32-f32", [np.int32(16777217), np.float32(0.5)]), ("i64-f32", [np.int64(16777217), np.float32(0.5)]),
                ("u32-f32", [np.uint32(3), np.float32(0.5)]), ("i8-f32-none", [np.int8(3), np.float32(3), None])]:
    case("construct-" + name, lambda v=v: (str(S(v).dtype), S(v).tolist(), str(I(v).dtype)))

def _message(f):
    try:
        f()
    except Exception as e:
        return "%s: %s" % (type(e).__name__, str(e).rstrip())


# a str operand's lengths: pandas' str array checks them itself, so a one-label Index doesn't broadcast
for name, f in [("str-index", lambda: S(["a", "b"]).add(I(["x"]))), ("str-index-op", lambda: S(["a", "b"]) + I(["x"])),
                ("str-index-int", lambda: S(["a", "b"]) + I([1])), ("int-index-str", lambda: S([1, 2]) + I(["x"])),
                ("str-index-radd", lambda: I(["x"]) + S(["a", "b"])), ("str-radd-index", lambda: S(["a", "b"]).radd(I(["x"]))),
                ("str-index-mul", lambda: S(["a", "b"]) * I([2])), ("str-index-longer", lambda: S(["a"]) + I(["x", "y"])),
                ("str-index-object", lambda: S(["a", "b"]).add(I(["x"], dtype=object))),
                ("object-index-str", lambda: S(["a", "b"], dtype=object) + I(["x"])),
                ("str-empty-index", lambda: S([], dtype=str) + I(["x"])), ("int-mul-str-index", lambda: S([2, 3]) * I(["x"])),
                ("str-index-fill", lambda: S(["a", "b"]).add(I(["x"]), fill_value="z")),
                ("str-index-nan", lambda: S(["a", "b"]) + I([np.nan]))]:
    case("lengths-" + name, f)
# (numpy's broadcast message, its trailing space dropped, where neither length is 1)
for name, f in [("str-index-empty", lambda: S(["a", "b"]) + I([], dtype=str)),
                ("str-index-three", lambda: S(["a", "b", "c"]) + I(["x", "y"]))]:
    case("lengths-" + name, lambda f=f: _message(f))
t("lengths-str-index-same", lambda: S(["a"]) + I(["x"]))
t("lengths-str-index-two", lambda: S(["a", "b"]) + I(["x", "y"]))


def labels(name, f):
    # (a frame's columns, or a Series' or frame's row index: labels, dtype, name)
    case(name, f)
    case(name + ".columns", lambda: (f().columns.tolist(), str(f().columns.dtype), f().columns.name)
         if isinstance(f(), D) else None)
    case(name + ".index", lambda: (f().index.tolist(), str(f().index.dtype), f().index.name))


# a row Series in another order: the frame's columns' name, a dtype both share, pandas' sorted order (numbers
# before strings, missing labels last)
i8a, i8b = I(np.array([2, 1], dtype="int8")), I(np.array([1, 2], dtype="int8"))
for name, f in [("names", lambda: D([[1, 2]], columns=I(["b", "a"], name="cols")).add(S([3, 5], index=I(["a", "b"], name="series")))),
                ("names-op", lambda: D([[1, 2]], columns=I(["b", "a"], name="cols")) + S([3, 5], index=I(["a", "b"], name="series"))),
                ("names-same-order", lambda: D([[1, 2]], columns=I(["b", "a"], name="cols")).add(S([3, 5], index=I(["b", "a"], name="s")))),
                ("names-frame-none", lambda: D([[1, 2]], columns=I(["b", "a"])).add(S([3, 5], index=I(["a", "b"], name="series")))),
                ("names-both", lambda: D([[1, 2]], columns=I(["b", "a"], name="c")).add(S([3, 5], index=I(["a", "b"], name="c")))),
                ("names-fill", lambda: D([[1, 2]], columns=I([2, 1], name="x")).sub(S([3, 5], index=I([1, 2], name="x")), fill_value=0)),
                ("int8", lambda: D([[1, 2]], columns=i8a).add(S([3, 5], index=i8b))),
                ("int8-int64", lambda: D([[1, 2]], columns=i8a).add(S([3, 5], index=I([1, 2])))),
                ("int64-int8", lambda: D([[1, 2]], columns=I([2, 1])).add(S([3, 5], index=i8b))),
                ("float-int", lambda: D([[1, 2]], columns=I([2.0, 1.0])).add(S([3, 5], index=I([1, 2])))),
                ("mixed", lambda: D([[1, 2, 3]], columns=["b", 2, "a"]).add(S([3, 5, 7], index=[2, "a", "b"]))),
                ("mixed-other", lambda: D([[1, 2, 3]], columns=["b", 2, "a"]).add(S([3, 5, 7], index=["a", "b", 2]))),
                ("nan-last", lambda: D([[1, 2]], columns=[1.0, np.nan]).add(S([3, 5], index=[np.nan, 1.0]))),
                ("nan-first", lambda: D([[1, 2]], columns=[np.nan, 1.0]).add(S([3, 5], index=[1.0, np.nan]))),
                ("nan-three", lambda: D([[1, 2, 3]], columns=[3.0, np.nan, 1.0]).add(S([3, 5, 7], index=[np.nan, 1.0, 3.0]))),
                ("none", lambda: D([[1, 2]], columns=["b", None]).add(S([3, 5], index=[None, "b"]))),
                ("bool-float", lambda: D([[1, 2]], columns=[True, 1.5]).add(S([3, 5], index=[1.5, True])))]:
    labels("row-" + name, f)

# outer joins of row labels: missing labels last (a repeated one as merge repeats it), a dtype both share, the
# left name unless only the left side is empty
ei8 = lambda v: I(np.array(v, dtype="int8"))
for name, f in [("nan", lambda: D(index=[np.nan, np.nan, 0]).add(D(index=[np.nan, 1]))),
                ("int8-repeated", lambda: D(index=ei8([0, 0])).add(D(index=ei8([1])))),
                ("int8", lambda: D(index=ei8([0, 1])).add(D(index=ei8([2])))),
                ("nan-unique", lambda: D(index=[np.nan, 0]).add(D(index=[1, np.nan]))),
                ("str-none", lambda: D(index=["b", None, "a", "a"]).add(D(index=["a"]))),
                ("float32", lambda: D(index=I([0, 0], dtype="float32")).add(D(index=I([1], dtype="float32")))),
                ("int8-int64", lambda: D(index=ei8([0, 0])).add(D(index=I([1])))),
                ("nan-only", lambda: D(index=[np.nan, np.nan]).add(D(index=[np.nan]))),
                ("mixed", lambda: D(index=[1, "a", 1]).add(D(index=["a"]))),
                ("series-int8", lambda: S([1.0, 2.0], index=ei8([2, 1])) + S([1.0], index=ei8([3]))),
                ("frame-int8", lambda: D({"a": [1]}, index=ei8([2])) + D({"a": [1]}, index=ei8([3]))),
                ("series-mixed", lambda: S([1, 2], index=[2, "a"]) + S([1], index=["b"])),
                ("series-nan", lambda: S([1, 2], index=[np.nan, 1.0]) + S([1], index=[0.0])),
                ("empty-left", lambda: D(index=I([], name="left")).add(D(index=I([0, 0], name="right")))),
                ("empty-left-series", lambda: S([], dtype="float64", index=I([], name="l")) + S([1.0], index=I([0], name="r"))),
                ("empty-right-series", lambda: S([1.0], index=I([0], name="l")) + S([], dtype="float64", index=I([], name="r"))),
                ("empty-right", lambda: D(index=I([0, 0], name="left")).add(D(index=I([], name="right")))),
                ("empty-left-unique", lambda: D(index=I([], name="left")).add(D(index=I([0], name="right")))),
                ("empty-both", lambda: D(index=I([], name="left")).add(D(index=I([], name="right")))),
                ("empty-both-series", lambda: S([], dtype="float64", index=I([], name="l")) + S([], dtype="float64", index=I([], name="r"))),
                ("empty-left-int", lambda: S([], dtype="int64", index=I([], name="l")) + S([1], index=I([0], name="r")))]:
    labels("join-" + name, f)
case("join-empty-left-frame.index", lambda: (D({"a": []}, index=I([], name="l")) + D({"a": [1.0]}, index=I([0], name="r"))).index)
case("join-int8-column", lambda: D(index=ei8([0, 0])).add(S([1.0], index=ei8([1])), axis=0))

# a bool Series aligned onto labels it lacks is object of Python bools (numpy's astype(object)), so the object
# arithmetic runs Python's operators: False ** -1.0 is Python's ZeroDivisionError, True - True the int 0. Each
# case prints the dtype and every value with its type.


def elems(r):
    if isinstance(r, D):
        return [(str(k), elems(r[k])) for k in r.columns]
    return (str(r.dtype), [(repr(v), type(v).__name__) for v in [r.iloc[i] for i in range(len(r))]])


def e(name, f):
    case(name, lambda: elems(f()))


b3 = S([True, False, True])
e("bool-pow-aligned", lambda: b3.pow(S([-1.0, -1.0], index=[1, 5])))
e("bool-pow-aligned-int", lambda: b3.pow(S([-1, -1], index=[1, 5])))
e("bool-pow-aligned-fill", lambda: b3.pow(S([-1.0, -1.0], index=[1, 5]), fill_value=0))
e("bool-op-pow-aligned", lambda: b3 ** S([-1.0, -1.0], index=[1, 5]))
e("bool-sub-aligned", lambda: b3.sub(S([True, True], index=[0, 7])))
e("bool-op-sub-aligned", lambda: b3 - S([True, True], index=[0, 7]))
e("bool-sub-aligned-fill", lambda: b3.sub(S([True, True], index=[0, 7]), fill_value=False))
e("bool-add-aligned", lambda: b3.add(S([1.5, 2.5], index=[1, 5])))
e("bool-frame-sub-aligned", lambda: D({"a": [True, False], "b": [False, False]}).sub(D({"a": [True], "b": [True]}, index=[3])))
e("bool-frame-pow-aligned", lambda: D({"a": [True, False]}).pow(D({"a": [-1.0]}, index=[3])))
e("bool-series-index", lambda: S(b3, index=[0, 1, 5]))
e("bool-frame-from-dict", lambda: D({"a": b3, "c": S([1.0], index=[9])}))
e("bool-concat-axis1", lambda: pd.concat([b3, S([1], index=[7])], axis=1))
# (numpy bools pandas itself holds in an object column: numpy's operators, as pandas')
e("npbool-object-pow", lambda: S([np.True_, np.False_, None]).pow(-1.0))
e("npbool-object-sub", lambda: S([np.True_, np.False_, None]).sub(True))

# fill_value set as numpy sets it into the aligned column (pandas' fill_binop): False is 0.0 in a float column,
# without fillna's warning; a string float() can't read, and a complex, raise Python's float errors; a str
# column takes only a string or a missing value
f2, g2 = S([1.5, 2.5]), S([1.0, 4.0], index=[1, 2])
e("fill-false-float", lambda: f2.add(g2, fill_value=False))
e("fill-true-float-rsub", lambda: f2.rsub(g2, fill_value=True))
e("fill-npbool-float", lambda: f2.pow(g2, fill_value=np.True_))
e("fill-false-int", lambda: S([1, 2]).add(S([1.0], index=[1]), fill_value=False))
e("fill-false-float32", lambda: S(np.array([1.5, 2.5], dtype="float32")).add(S(np.array([1.0], dtype="float32"), index=[1]), fill_value=False))
e("fill-false-list", lambda: f2.add([np.nan, 1.0], fill_value=False))
e("fill-false-frame", lambda: D({"x": f2}).add(D({"x": g2}), fill_value=False))
e("fill-false-eq", lambda: S([1, 2]).eq(S([1.0], index=[1]), fill_value=False))
e("fill-numeric-str", lambda: f2.add(g2, fill_value="0.25"))
e("fill-str-float", lambda: f2.add(g2, fill_value="x"))
e("fill-complex-float", lambda: f2.add(g2, fill_value=1 + 2j))
e("fill-bool-str", lambda: S(["a", "b"]).add(S(["c"], index=[1]), fill_value=False))
e("fill-int8-str-eq", lambda: S(["a", "b"]).eq(S(["c"], index=[1]), fill_value=np.int8(3)))
e("fill-nan-str", lambda: S(["a", "b"]).add(S(["c"], index=[1]), fill_value=np.nan))
e("fill-bool-bool-int", lambda: b3.add(S([-1, 0], index=[1, 5]), fill_value=False))
e("fill-bool-int-bool", lambda: S([2, 0, -3]).rsub(S([True, False], index=[1, 5]), fill_value=False))

# a flex method with a Series or list-like is numpy's op on the arrays: an object TypeError raises; the operators,
# and a frame's methods without fill_value, mask the missing values out
o2 = S(["a", 1])
e("object-add-aligned", lambda: o2.add(S([2], index=[1])))
e("object-op-add-aligned", lambda: o2 + S([2], index=[1]))
e("object-add-list", lambda: o2.add([np.nan, 2]))
e("object-add-array", lambda: o2.add(np.array([np.nan, 2])))
e("object-frame-add-aligned", lambda: D({"x": ["a", 1]}).add(D({"x": [2]}, index=[1])))
e("object-frame-add-aligned-fill", lambda: D({"x": ["a", 1]}).add(D({"x": [2]}, index=[1]), fill_value=0))
e("object-frame-add-column", lambda: D({"x": ["a", 1]}).add(S([np.nan, 2]), axis=0))

# every named method of bool, int and float Series aligned onto missing labels, with and without fill_value
lefts = [("bool", [True, False, True]), ("int", [2, 0, -3]), ("float", [1.5, 0.0, -2.0])]
rights = [("bool", [True, False]), ("int", [-1, 0]), ("float", [-1.0, 0.5])]
ops = ["add", "sub", "mul", "truediv", "floordiv", "mod", "pow"]
for ln, lv in lefts:
    for rn, rv in rights:
        for op in ops + ["r" + o for o in ops]:
            for fv in (None, 0, False):
                if fv is False and "bool" not in (ln, rn):
                    continue
                kw = {} if fv is None else {"fill_value": fv}
                e("grid-%s-%s-%s-%r" % (ln, op, rn, fv), lambda: getattr(S(lv), op)(S(rv, index=[1, 5]), **kw))
                if ln == "bool" or rn == "bool":
                    e("grid-frame-%s-%s-%s-%r" % (ln, op, rn, fv), lambda: getattr(D({"x": lv}), op)(D({"x": rv}, index=[1, 5]), **kw))

# missing labels of object indexes in an outer join: every float NaN is one label, None and NaT others, all after
# the sorted labels in order of appearance
def joined(r):
    cols = [(type(v).__name__, v) for v in r.columns] if isinstance(r, D) else None
    vals = r.values.tolist() if not isinstance(r, D) or len(r.columns) else None
    return (r.shape, [(type(v).__name__, v) for v in r.index], cols, vals)


O = lambda labs: I(labs, dtype=object)
for name, f in [("none-nan", lambda: S([1, 2], index=O([None, "a"])) + S([1, 2], index=O([np.nan, "b"]))),
                ("nan-none", lambda: S([1, 2], index=O([np.nan, "a"])) + S([1, 2], index=O([None, "b"]))),
                ("none-none", lambda: S([1, 2], index=O([None, "a"])) + S([1, 2], index=O([None, "b"]))),
                ("nan-nan", lambda: S([1, 2], index=O([float("nan"), "a"])) + S([1, 2], index=O([np.nan, "b"]))),
                ("nat-nan", lambda: S([1, 2], index=O([pd.NaT, "a"])) + S([1, 2], index=O([np.nan, "b"]))),
                ("none-nan-three", lambda: S([1, 2, 3], index=O([None, "a", np.nan])) + S([1, 2], index=O([np.nan, "b"]))),
                ("none-nan-sorted", lambda: S([1, 2, 3], index=O(["z", None, "a"])) + S([1, 2], index=O(["c", np.nan]))),
                ("frame-nat-none", lambda: D(index=O([pd.NaT, "a"])) + D(index=O([None, "b"]))),
                ("frame-none-nat", lambda: D(index=O([None, "a"])) + D(index=O([pd.NaT, "b"]))),
                ("frame-values-nat-none", lambda: D({"v": [1, 2]}, index=O([pd.NaT, "a"])) + D({"v": [1, 2]}, index=O([None, "b"]))),
                ("float-nan-nan", lambda: S([1, 2], index=[np.nan, 1.0]) + S([1, 2], index=[2.0, np.nan]))]:
    case("missing-labels-" + name, lambda: joined(f()))

# object values with a missing one: pandas computes where the values aren't missing, NaN elsewhere; the reflected **
# with a scalar 1 leaves out every value (pandas' "1 ** np.nan is 1" mask), NaN throughout
ob = S([None, 2], dtype=object)
for name, f in [("rpow-1", lambda: ob.rpow(1)),
                ("op-rpow-1", lambda: 1 ** ob),
                ("rpow-1.0", lambda: ob.rpow(1.0)),
                ("rpow-true", lambda: ob.rpow(True)),
                ("rpow-2", lambda: ob.rpow(2)),
                ("rpow-np1", lambda: ob.rpow(np.int64(1))),
                ("pow-1", lambda: ob.pow(1)),
                ("pow-one-value", lambda: S([1, None, 2, True, 1.0], dtype=object) ** 2),
                ("pow-one-value-method", lambda: S([1, None, 3], dtype=object).pow(2)),
                ("rpow-one-value", lambda: S([1, None, 3], dtype=object).rpow(2)),
                ("pow-no-missing", lambda: S([1, 2], dtype=object) ** 2),
                ("rpow-1-no-missing", lambda: 1 ** S([1, 2], dtype=object)),
                ("rpow-1-series", lambda: ob.rpow(S([1, 1]))),
                ("op-rpow-1-series", lambda: S([1, 1]) ** ob),
                ("pow-1-list", lambda: S([1, None], dtype=object) ** [2, 2]),
                ("rpow-1-fill", lambda: ob.rpow(1, fill_value=0)),
                ("add-1", lambda: ob + 1),
                ("radd-1", lambda: 1 + ob),
                ("rsub-1", lambda: ob.rsub(1)),
                ("mul-1", lambda: ob * 1),
                ("rtruediv-1", lambda: 1 / ob),
                ("rfloordiv-1", lambda: ob.rfloordiv(1)),
                ("rmod-1", lambda: ob.rmod(1)),
                ("frame-rpow-1", lambda: D({"a": [None, 2]}, dtype=object).rpow(1)),
                ("frame-pow-2", lambda: D({"a": S([None, 1], dtype=object), "b": [1, 3]}) ** 2),
                ("frame-op-rpow-1", lambda: 1 ** D({"a": [None, 2]}, dtype=object))]:
    e("object-missing-" + name, f)

# a frame's object columns with a scalar: where the op fails in none of them, or the frame has one object column
# beside numeric ones (blocks of their own), each column is what pandas gives; where it fails in one of several
# object columns, pandas' retry over its object block depends on its layout, and that is refused (test_unsupported)
for name, f in [("rpow-1-fill", lambda: D({"a": [None, 2], "b": [1, 3]}, dtype=object).rpow(1, fill_value=0)),
                ("rpow-1-numeric", lambda: D({"a": S([None, 2], dtype=object), "b": [1, 3]}).rpow(1)),
                ("rpow-1-no-missing", lambda: D({"a": [1, 2], "b": [1, 3]}, dtype=object).rpow(1)),
                ("pow-0-numeric", lambda: D({"a": S([None, 2], dtype=object), "b": [np.nan, 3.0]}) ** 0),
                ("add-no-missing", lambda: D({"a": [1, 2], "b": ["x", "y"]}, dtype=object) * 2)]:
    e("object-block-" + name, f)


# each value's operator runs as often as in pandas: once where the op works; where it fails, numpy's pass stops at
# the failing value and pandas' retry runs again on every value that isn't missing
class Counted:
    def __init__(self):
        self.n = 0

    def hit(self, other):
        self.n += 1
        return self.n

    __add__ = __radd__ = __pow__ = __rpow__ = __mul__ = hit


def counted(name, make, op):
    def run():
        vals = make()
        r = op(vals)
        got = r.tolist() if isinstance(r, S) else {k: r[k].tolist() for k in r.columns}
        return (got, [v.n for v in vals if isinstance(v, Counted)])
    case("counted-" + name, run)


two = lambda: [Counted(), Counted()]
gap = lambda: [Counted(), None, Counted()]
counted("add", two, lambda v: S(v, dtype=object) + 1)
counted("radd", two, lambda v: 1 + S(v, dtype=object))
counted("pow", two, lambda v: S(v, dtype=object) ** 2)
counted("rpow", two, lambda v: 2 ** S(v, dtype=object))
counted("rpow-1", two, lambda v: S(v, dtype=object).rpow(1))
counted("add-failing", gap, lambda v: S(v, dtype=object) + 1)
counted("rpow-1-failing", gap, lambda v: 1 ** S(v, dtype=object))
counted("add-fill", gap, lambda v: S(v, dtype=object).add(1, fill_value=0))
counted("add-series", two, lambda v: S(v, dtype=object) + S([1, 1]))
counted("frame-add", two, lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object) + 1)
counted("frame-radd", two, lambda v: 1 + D({"a": [v[0]], "b": [v[1]]}, dtype=object))
counted("frame-pow", two, lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object) ** 2)
counted("frame-rpow", two, lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object).rpow(2))
counted("frame-add-failing", gap, lambda v: D({"a": S(v, dtype=object), "b": [1, 2, 3]}) + 1)
counted("frame-add-fill", lambda: [Counted(), None, Counted(), None],
        lambda v: D({"a": v[:2], "b": v[2:]}, dtype=object).add(1, fill_value=0))
counted("frame-add-series", two, lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object) + S([1, 1], index=["a", "b"]))
counted("frame-add-frame", two, lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object) + D({"a": [1], "b": [1]}))


# the same with another operand: pandas works block by block here too; with one object column (numeric ones are
# blocks of their own) a failing op is pandas' retry over that column, its operator counts pinned
one_obj = lambda v: D({"a": S(v, dtype=object), "b": [1, 2, 3]})
counted("frame-one-object-frame", gap, lambda v: one_obj(v) + D({"a": [1, 1, 1], "b": [1, 1, 1]}))
counted("frame-one-object-rframe", gap, lambda v: D({"a": [1, 1, 1], "b": [1, 1, 1]}) + one_obj(v))
counted("frame-one-object-frame-misaligned", gap, lambda v: one_obj(v) + D({"a": [1, 1], "b": [1, 1]}, index=[1, 2]))
counted("frame-one-object-row", gap, lambda v: one_obj(v) + S([1, 1], index=["a", "b"]))
counted("frame-one-object-column", gap, lambda v: one_obj(v).add(S([1, 1, 1]), axis=0))
counted("frame-one-object-list", gap, lambda v: one_obj(v) + [1, 1])
counted("frame-one-object-2d", gap, lambda v: one_obj(v) + np.ones((3, 2), dtype=int))
counted("frame-add-frame-fill", lambda: [Counted(), None],
        lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object).add(D({"a": [1], "b": [1]}), fill_value=0))
counted("frame-add-frame-objects", two, lambda v: D({"a": [v[0]], "b": [v[1]]}, dtype=object) + D({"a": [1], "b": [2]}, dtype=object))
