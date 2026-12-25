# Arithmetic alignment (audit B1570): a (1, columns) array against axis='index', a frame's named methods with
# fill_value and a list-like, Series or frame (numpy's // and % by zero, no masks), narrow integers reordered by
# alignment, a 0-d array in a frame's named method (a strong numpy scalar), zero-column frames with repeated rows,
# the outer join's order of mixed and missing labels, a Series lined up with differently ordered columns, a frame's
# divmod (pandas' self - (self // other) * other), a bool divisor of % and an Index operand (its dtype; fill_value
# with a one-label Index), and round 1 of its review (see that section). Each case prints the result and its dtypes.
#
# Series and DataFrame arithmetic where the operands line up: fill_value with an operand that isn't a scalar (the
# bare numpy operator, so // and % by 0 stay integer), % by a bool divisor, a named method's 0-d array (a numpy
# scalar of its dtype), lists of numpy numbers (their own dtype), Index operands (their dtype, fill_value and
# name), a row Series in another column order, zero-column frames with repeated row labels, and 2-D arrays
# for each axis. Each case prints the result with its dtypes, or the exception.
import operator
import numpy as np
import pandas as pd
from _cases import case


def t(name, f):
    case(name, f)
    case(name + ".dtypes", lambda: [str(d) for d in f().dtypes] if isinstance(f(), pd.DataFrame) else str(f().dtype))


def err(f):
    # (an exception's message as a repr: numpy's broadcast message ends in a space)
    try:
        return f()
    except ValueError as e:
        return "ValueError", str(e)


def idx(name, f):
    case(name + ".index", lambda: f().index)


D, S, I = pd.DataFrame, pd.Series, pd.Index

# --- a (1, columns) array: a row for axis='columns', a column for the rows with axis='index' -------------------
sq = D({"a": [1, 2], "b": [3, 4]})
wide = D({"a": [1, 2], "b": [3, 4], "c": [5, 6]})
row = np.array([[10, 20]])
col = np.array([[10], [20]])
for fill in (None, 0):
    for ax in (0, 1, "index", "columns"):
        t("row-ax%s-fill%s" % (ax, fill), lambda ax=ax, fill=fill: sq.add(row, axis=ax, fill_value=fill))
        t("col-ax%s-fill%s" % (ax, fill), lambda ax=ax, fill=fill: sq.add(col, axis=ax, fill_value=fill))
        t("rsub-row-ax%s-fill%s" % (ax, fill), lambda ax=ax, fill=fill: sq.rsub(row, axis=ax, fill_value=fill))
    t("wide-row-ax0-fill%s" % fill, lambda fill=fill: wide.add(np.array([[10, 20, 30]]), axis=0, fill_value=fill))
    t("wide-row2-ax0-fill%s" % fill, lambda fill=fill: wide.add(np.array([[10, 20]]), axis=0, fill_value=fill))
t("row-op", lambda: sq + row)
t("row-i8-ax0", lambda: sq.astype("int8").add(np.array([[100, 1]], dtype="int8"), axis=0))
t("row-u8-ax0", lambda: sq.astype("uint8").sub(np.array([[2, 5]], dtype="uint8"), axis=0))
t("row-f-ax0", lambda: sq.mul(np.array([[0.5, 2.0]]), axis=0))
t("row-f32-ax0", lambda: sq.astype("float32").truediv(np.array([[2.0, 4.0]], dtype="float32"), axis="index"))
t("row-eq-ax0", lambda: sq.eq(np.array([[1, 4]]), axis=0))
t("row-eq-ax1", lambda: sq.eq(np.array([[1, 4]]), axis=1))
t("row-lt-ax0-wide", lambda: wide.lt(np.array([[2, 4, 6]]), axis=0))

# --- a frame's named method with fill_value and a frame, Series, list or array: numpy's // and % by zero ----------
# (one integer column per frame: pandas promotes a block of same-dtype columns together where one has a zero
# divisor, which these cases leave out)
one, zero = D({"a": [1]}), D({"a": [0]})
ints = D({"a": [1, -1, 0], "b": [7.0, 0.0, -7.0]})
zeros = D({"a": [0, 2, 0], "b": [0.0, 2.0, 0.0]})
flts = D({"a": [1.0, -1.0, 0.0], "b": [np.nan, 2.5, -0.0]})
fzeros = D({"a": [0.0, -0.0, 0.0], "b": [0.0, 0.0, np.nan]})
for n in ("floordiv", "mod", "truediv", "pow", "rfloordiv", "rmod", "rtruediv"):
    for fill in (None, 0, 1):
        t("frame-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(one, n)(zero, fill_value=fill))
        t("ints-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints, n)(zeros, fill_value=fill))
        t("flts-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(flts, n)(fzeros, fill_value=fill))
        t("i8-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints.astype({"a": "int8"}), n)(
            zeros.astype({"a": "int8"}), fill_value=fill))
        t("u8-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints.abs().astype({"a": "uint8"}), n)(
            zeros.astype({"a": "uint8"}), fill_value=fill))
        t("series-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints, n)(S([0, 2], index=["a", "b"]),
                                                                                  fill_value=fill))
        t("series-rows-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints, n)(S([0, 1, 0]), axis=0,
                                                                                       fill_value=fill))
        t("list-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints, n)([0, 2], fill_value=fill))
        t("array-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints, n)(np.array([0, 0, 1]), axis=0,
                                                                                 fill_value=fill))
        t("block-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints[["a"]], n)(np.array([[0], [2], [0]]),
                                                                                   fill_value=fill))
        t("scalar-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ints, n)(0, fill_value=fill))
t("frame-floordiv-fill-rows", lambda: D({"a": [1, 2]}, index=[0, 1]).floordiv(D({"a": [0, 0]}, index=[1, 2]),
                                                                              fill_value=0))
t("frame-mod-fill-nan", lambda: D({"a": [1.0, np.nan]}).mod(D({"a": [np.nan, 0.0]}), fill_value=0))

# --- narrow integers reordered by alignment keep their dtype (and wrap) ------------------------------------------
for d in ("int8", "uint8", "int16"):
    a = S([127, 0], index=["a", "b"]).astype(d)
    b = S([0, 1], index=["b", "a"]).astype(d)
    for fill in (None, 0):
        t("reorder-%s-fill%s" % (d, fill), lambda a=a, b=b, fill=fill: a.add(b, fill_value=fill))
        t("reorder-%s-rev-fill%s" % (d, fill), lambda a=a, b=b, fill=fill: b.add(a, fill_value=fill))
        t("reorder-%s-mul-fill%s" % (d, fill), lambda a=a, b=b, fill=fill: a.mul(b + 2, fill_value=fill))
        t("missing-%s-fill%s" % (d, fill),
          lambda a=a, fill=fill: a.add(S([1], index=["c"]).astype(a.dtype), fill_value=fill))
    t("reorder-%s-op" % d, lambda a=a, b=b: a + b)
    t("reorder-%s-rop" % d, lambda a=a, b=b: b - a)
    t("reorder-%s-frame" % d, lambda a=a, b=b: D({"x": a}).add(D({"x": b}), fill_value=0))
t("reorder-bool", lambda: S([True, False], index=["a", "b"]) + S([True, True], index=["b", "a"]))
t("reorder-str", lambda: S(["x", "y"], index=["a", "b"]) + S(["p", "q"], index=["b", "a"]))

# --- a 0-d array in a frame's named method is a strong numpy scalar (an operator's is weak) ------------------------
u8 = D({"a": [2, 250]}).astype("uint8")
for z in (np.array(1, dtype="int8"), np.array(1, dtype="uint8"), np.array(300, dtype="int16"),
          np.array(1.5, dtype="float32"), np.array(2.0), np.array(True)):
    tag = str(z.dtype)
    for fill in (None, 0):
        t("zerodim-%s-rsub-fill%s" % (tag, fill), lambda z=z, fill=fill: u8.rsub(z, fill_value=fill))
        t("zerodim-%s-add-fill%s" % (tag, fill), lambda z=z, fill=fill: u8.add(z, fill_value=fill))
        t("zerodim-%s-series-fill%s" % (tag, fill), lambda z=z, fill=fill: u8["a"].rsub(z, fill_value=fill))
    t("zerodim-%s-op" % tag, lambda z=z: u8 - z)
    t("zerodim-%s-scalar" % tag, lambda z=z: u8.rsub(z[()]))
t("zerodim-f32-frame", lambda: D({"a": [1.5]}).astype("float32").mul(np.array(3.0)))
t("zerodim-nan-fill", lambda: D({"a": [1.0, np.nan]}).add(np.array(np.nan), fill_value=0))
t("zerodim-zero-floordiv", lambda: D({"a": [1, 0]}).floordiv(np.array(0, dtype="int8")))

# --- frames with no columns: the rows' outer join keeps repeated labels; a Series on the rows with repeated rows ---
for li, ri in (([0, 0], [1]), ([1], [0, 0]), ([0, 0], [0]), ([0, 0], [0, 0]), ([1, 0], [0, 0]), ([2, 0, 0], [1])):
    for fill in (None, 0):
        case("empty-frame-%s-%s-fill%s" % (li, ri, fill), lambda li=li, ri=ri, fill=fill:
             D(index=li).add(D(index=ri), fill_value=fill).index)
        case("empty-series-%s-%s-fill%s" % (li, ri, fill), lambda li=li, ri=ri, fill=fill:
             D(index=li).add(S([1.0] * len(ri), index=ri), axis=0, fill_value=fill).index)
    case("empty-op-%s-%s" % (li, ri), lambda li=li, ri=ri: (D(index=li) + D(index=ri)).index)
case("rows-dup-series", lambda: D({"a": [1, 2]}, index=[0, 0]).add(S([1.0], index=[1]), axis=0))

# --- the outer join's order: numbers, then strings, then missing labels ------------------------------------------
for li, ri in ((["x", 1], [0]), ([0], ["x", 1]), ([np.nan], [0.0]), ([0.0], [np.nan]), ([np.nan, 2.0], [0.0, np.nan]),
               (["b", 1, "a"], [0, 2]), ([1, "x"], [0, "x"]), (["x"], [0]), ([2, 1], [1, 3]), (["b", "a"], ["a", "c"]),
               ([1.5, np.nan], [0.5, 1.5]), ([0, "b"], ["a", 1.5])):
    for fill in (None, 0):
        t("join-%s-%s-fill%s" % (li, ri, fill), lambda li=li, ri=ri, fill=fill:
          S(range(1, len(li) + 1), index=li).add(S([10] * len(ri), index=ri), fill_value=fill))
    idx("join-%s-%s" % (li, ri), lambda li=li, ri=ri: S(range(1, len(li) + 1), index=li) + S([10] * len(ri), index=ri))
    idx("join-frame-%s-%s" % (li, ri), lambda li=li, ri=ri:
        D({"a": range(1, len(li) + 1)}, index=li).add(D({"a": [10] * len(ri)}, index=ri), fill_value=0))
    idx("join-eq-%s-%s" % (li, ri), lambda li=li, ri=ri: S(range(1, len(li) + 1), index=li).eq(S([10] * len(ri),
                                                                                              index=ri)))
case("join-name-left", lambda: S([1.0], index=I([0], name="left")).add(S([2.0], index=I([1], name="right")),
                                                                       fill_value=0).index)
case("join-name-same", lambda: (S([1.0], index=I([0], name="k")) + S([2.0], index=I([1], name="k"))).index)

# --- a Series lined up with the columns in another order: the columns' outer join ---------------------------------
ba = D({"b": [1], "a": [2]})
sab = S([10, 20], index=["a", "b"])
for fill in (None, 0):
    for n in ("add", "sub", "rsub", "mul", "floordiv"):
        t("series-cols-%s-fill%s" % (n, fill), lambda n=n, fill=fill: getattr(ba, n)(sab, axis="columns",
                                                                                     fill_value=fill))
    t("series-cols-u8-fill%s" % fill, lambda fill=fill: ba.astype("uint8").add(sab.astype("uint8"), fill_value=fill))
t("series-cols-op", lambda: ba + sab)
t("series-cols-rop", lambda: sab - ba)
t("series-cols-same", lambda: ba + S([10, 20], index=["b", "a"]))
t("series-cols-mixed", lambda: D({"x": [1], 1: [2]}).add(S([10, 20], index=[1, "x"])))
t("series-cols-eq", lambda: ba.eq(sab))

# --- a frame's divmod: pandas' (self // other, self - (self // other) * other) ------------------------------------
fd = D({"a": [1.0, -1.0, 7.0], "b": [5, -5, 0]})
for o in (np.inf, -np.inf, 0, 0.0, 2, -2.5, np.nan):
    case("divmod-%r" % (o,), lambda o=o: divmod(fd, o))
    case("divmod-%r.dtypes" % (o,), lambda o=o: [[str(d) for d in r.dtypes] for r in divmod(fd, o)])
    case("rdivmod-%r" % (o,), lambda o=o: divmod(o, fd))
    case("divmod-series-%r" % (o,), lambda o=o: divmod(fd["a"], o))
case("divmod-witness", lambda: divmod(D({"a": [1.0]}), np.inf))
case("divmod-frame", lambda: divmod(fd, D({"a": [np.inf, 2.0, 0.0], "b": [0, 3, 0]})))
case("divmod-row", lambda: divmod(fd, S([np.inf, 2], index=["a", "b"])))
case("divmod-list", lambda: divmod(fd, [np.inf, 0]))
case("divmod-i8", lambda: divmod(D({"a": [100, -7]}).astype("int8"), 3))

# --- a bool divisor: % takes numpy's result (no NaN mask); // keeps pandas' mask --------------------------------
for o in (False, True, np.bool_(False)):
    t("mod-%r" % (o,), lambda o=o: S([2, 0, -3]) % o)
    t("floordiv-%r" % (o,), lambda o=o: S([2, 0, -3]) // o)
    t("rmod-%r" % (o,), lambda o=o: o % S([2, 0, -3]))
    t("mod-float-%r" % (o,), lambda o=o: S([2.5, 0.0]) % o)
    t("frame-mod-%r" % (o,), lambda o=o: D({"a": [2, 0], "b": [1.5, 2.0]}) % o)
    t("u8-mod-%r" % (o,), lambda o=o: S([2, 0]).astype("uint8") % o)
t("mod-bool-series", lambda: S([2, 3]) % S([False, True]))
t("rmod-bool-series", lambda: S([False, True]) % S([2, 0]))
t("rmod-int-bool", lambda: 3 % S([False, True]))
t("mod-bool-array", lambda: S([2, 3]) % np.array([False, True]))
t("mod-bool-list", lambda: S([2, 3]) % [False, True])
t("mod-bool-frame", lambda: D({"a": [2, 3]}) % D({"a": [False, True]}))
t("divmod-bool", lambda: divmod(S([2, 3]), False)[1])

# --- an Index operand: its own dtype (an array's, not a list's); fill_value with a one-label Index ---------------
for d in ("int8", "uint8", "int16", "float32", "float64", "bool"):
    ix = I([1, 0]).astype(d)
    t("index-%s-op" % d, lambda ix=ix: S([127, 3]).astype("int8") + ix)
    t("index-%s-rop" % d, lambda ix=ix: ix - S([127, 3]).astype("int8"))
    t("index-%s-method" % d, lambda ix=ix: S([127, 3]).astype("int8").add(ix))
    t("index-%s-frame-row" % d, lambda ix=ix: D({"a": [127], "b": [3]}).astype("int8").add(ix))
    t("index-%s-frame-col" % d, lambda ix=ix: D({"a": [127, 3]}).astype("int8").add(ix, axis=0))
    t("index-%s-frame-op" % d, lambda ix=ix: D({"a": [127], "b": [3]}).astype("int8") + ix)
t("index-witness", lambda: S([127]).astype("int8") + I([1]).astype("int8"))
t("index-floordiv-zero", lambda: S([1, 2]) // I([0, 1]))
case("index-length", lambda: err(lambda: S([1, 2]) + I([1, 2, 3])))
for fill in (None, 0, 5.5):
    t("index-nan-fill%s" % fill, lambda fill=fill: S([1.0]).add(I([np.nan]), fill_value=fill))
    t("index-nan-self-fill%s" % fill, lambda fill=fill: S([np.nan]).add(I([2.0]), fill_value=fill))
    t("index-nan-both-fill%s" % fill, lambda fill=fill: S([np.nan]).add(I([np.nan]), fill_value=fill))
    t("index-two-fill%s" % fill, lambda fill=fill: S([1.0, np.nan]).add(I([np.nan, 2.0]), fill_value=fill))
    t("index-two-clean-fill%s" % fill, lambda fill=fill: S([1.0, 2.0]).add(I([3.0, 4.0]), fill_value=fill))
    t("index-empty-fill%s" % fill, lambda fill=fill: S([], dtype="float64").add(I([], dtype="float64"),
                                                                                fill_value=fill))
    t("index-int-fill%s" % fill, lambda fill=fill: S([1, 2]).astype("int8").rsub(I([5]).astype("int8"),
                                                                                  fill_value=fill))
    t("index-frame-fill%s" % fill, lambda fill=fill: D({"a": [1.0, np.nan]}).add(I([np.nan, 2.0]), axis=0,
                                                                                 fill_value=fill))
    t("range-fill%s" % fill, lambda fill=fill: S([1.0, np.nan]).add(range(2), fill_value=fill))

# --- small neighbours: numpy's bool ops in the flex paths, one value broadcast, true division by a wide int, axis
# checks, a frame given to a Series' named method ------------------------------------------------------------------
t("bool-pow-fill", lambda: S([True]).pow(S([False]), fill_value=0))
t("bool-truediv-flex", lambda: S([True, False]).truediv(S([False, False])))
t("bool-floordiv-fill", lambda: S([True, False]).floordiv(S([True, False]), fill_value=0))
t("bool-mod-list", lambda: S([True]).mod([False]))
t("bool-sub-flex", lambda: S([True]).sub(S([False])))
t("bool-frame-truediv-fill", lambda: D({"a": [True]}).truediv(D({"a": [False]}), fill_value=0))
t("bool-truediv-op", lambda: S([True]) / S([True]))
t("broadcast-list", lambda: S([1, 2]) + [3])
t("broadcast-array", lambda: S([1, 2]) // np.array([0]))
t("broadcast-tuple", lambda: S([1, 2]) * (3,))
t("broadcast-empty", lambda: S([], dtype="int64") + [3])
t("broadcast-one-row", lambda: S([1]) + [1, 2, 3])
t("broadcast-named", lambda: S([1, 2]).add([3]))
for v in (256, -2, 1000, 2 ** 40):
    t("truediv-int8-%d" % v, lambda v=v: S([1, -3]).astype("int8").truediv(v, fill_value=0))
    t("rtruediv-uint8-%d" % v, lambda v=v: v / S([1, 4]).astype("uint8"))
t("add-int8-256", lambda: S([1]).astype("int8") + 256)
for ax in (None, 0, "index", "rows", 1, "columns", [], 0.0):
    case("series-axis-%r" % (ax,), lambda ax=ax: S([1]).add(1, axis=ax))
    case("frame-axis-%r" % (ax,), lambda ax=ax: D({"a": [1]}).add(1, axis=ax))
for m in ("add", "radd", "subtract", "rsub", "div", "rdiv", "multiply", "floordiv", "rpow", "mod"):
    case("series-frame-%s" % m, lambda m=m: getattr(S([1], index=["a"]), m)(D({"a": [2]})))
case("series-frame-axis", lambda: S([1]).add(D({"a": [2]}), axis=1))

# --- review round 1: a 0-d uint64 or complex array in a frame's named method; joins of repeated, mixed or missing
# labels (zero-column frames, Series, a frame's rows against a Series or a frame); a bool index joined with an int
# one; an empty left side's name; an object None label; fill_value False or '0' set into float arrays ---------------
for v in (2, 2 ** 63):
    for c in ([1.5, -2.0], [1, -3]):
        for m in ("add", "rsub", "mul", "truediv", "floordiv", "mod", "pow"):
            t("zerodim-uint64-%d-%s-%s" % (v, type(c[0]).__name__, m),
              lambda v=v, c=c, m=m: getattr(D({"a": c}), m)(np.array(v, dtype="uint64")))
t("zerodim-uint64-bool-truediv", lambda: D({"a": [True, False]}).truediv(np.array(2, dtype="uint64")))
for m in ("add", "sub", "mul", "truediv", "pow"):
    case("zerodim-complex-%s" % m, lambda m=m: getattr(D({"a": [1.5]}), m)(np.array(1j))["a"].tolist())
idx("zero-col-mixed-repeated", lambda: D(index=["b", "b", 0]) + D(index=["a", 1]))
idx("zero-col-nan-repeated", lambda: D(index=[np.nan, np.nan]) + D(index=[np.nan, 1.0]))
idx("zero-col-none-str", lambda: D(index=I([1], dtype=object)) + D(index=I(["x", None, "x"], dtype=object)))
idx("zero-col-none-int", lambda: D(index=I([2], dtype=object)) + D(index=I([None, None, 2], dtype=object)))
idx("zero-col-bool-int", lambda: D(index=[False, True]) + D(index=[0, 0, 1]))
idx("zero-col-bool-int-unique", lambda: D(index=[False, True]) + D(index=[0, 1, 2]))
idx("zero-col-int-bool", lambda: D(index=[0, 0, 1]) + D(index=[False, True]))
idx("zero-col-empty-unsorted", lambda: D(index=I([], dtype="int64")) + D(index=["b", 0, "a"]))
idx("zero-col-empty-repeated-mixed", lambda: D(index=I([], dtype=object)) + D(index=["b", 0, "b"]))
t("series-bool-int", lambda: S([1, 2], index=[False, True]) + S([10, 20, 30], index=[0, 1, 2]))
t("series-int-object", lambda: S([1, 2], index=[3, 4]) + S([10], index=I([0], dtype=object)))
t("series-repeated", lambda: S([1, 2], index=["a", "a"]) + S([10], index=["a"]))
t("series-repeated-fill", lambda: S([1, 2, 3], index=[1, 1, 2]).add(S([10, 20], index=[1, 1]), fill_value=0))
t("series-repeated-mixed", lambda: S([1.0, 2.0, 3.0], index=["x", 0, "x"]).sub(S([10], index=[0]), fill_value=1))
t("series-repeated-missing", lambda: S([1, 2], index=[np.nan, np.nan]) + S([10, 20], index=[1.0, np.nan]))
t("series-empty-repeated-sorted", lambda: S([], dtype="float64") + S([1, 2, 3], index=[0, 0, 1]))
case("series-empty-repeated-unsortable", lambda: S([], dtype="float64", index=I([], dtype=object))
     + S([1, 2, 3], index=["a", 0, 0]))
for fill in (None, 0):
    t("frame-repeated-rows-series-fill%s" % fill,
      lambda fill=fill: D({"a": [1, 2]}, index=[1, 1]).add(S([10], index=[1]), axis=0, fill_value=fill))
    case("frame-repeated-rows-str-fill%s" % fill,
         lambda fill=fill: D({"a": [1, 2]}, index=["x", "x"]).add(S([10], index=[1]), axis=0, fill_value=fill))
    case("frame-repeated-rows-other-fill%s" % fill,
         lambda fill=fill: D({"a": [1, 2]}, index=[1, 1]).add(S([10], index=[2]), axis=0, fill_value=fill))
    t("frame-series-repeated-fill%s" % fill,
      lambda fill=fill: D({"a": [1, 2]}, index=[1, 2]).add(S([10, 20], index=[1, 1]), axis=0, fill_value=fill))
    t("frame-frame-repeated-fill%s" % fill,
      lambda fill=fill: D({"a": [1, 2]}, index=[1, 1]).add(D({"a": [10]}, index=[1]), fill_value=fill))
t("frame-frame-bool-int", lambda: D({"a": [1, 2]}, index=[False, True]) + D({"a": [10, 20, 30]}, index=[0, 1, 2]))
t("frame-bool-int-series", lambda: D({"a": [1, 2]}, index=[False, True]).add(S([10, 20, 30], index=[0, 1, 2]),
                                                                              axis=0))
empty_left = S([], dtype="int64", index=I([], dtype="int64", name="left"))
case("empty-left-name", lambda: empty_left.add(S([1], index=I([2], name="right")), fill_value=0).index.name)
idx("empty-left-unsorted", lambda: empty_left.add(S([1, 2], index=I([3, 2], name="right")), fill_value=0))
idx("empty-right-name", lambda: S([1], index=I([2], name="left")).add(S([], dtype="int64", index=I([], dtype="int64",
                                                                                                  name="right"))))
t("object-none-label", lambda: S([1, 2], index=I([None, 1], dtype=object)).add(S([3], index=I([2], dtype=object)),
                                                                              fill_value=0))
idx("object-labels-kept", lambda: S([1], index=I(["a"], dtype=object)) + S([2], index=I(["b"], dtype=object)))
fa, fb = D({"a": [1.0, np.nan]}), D({"a": [np.nan, 1.0]})
for fill in (False, True, "0", "1.5", "x"):
    for m in ("add", "floordiv", "mod", "rpow"):
        t("fill-%r-frame-%s" % (fill, m), lambda fill=fill, m=m: getattr(fa, m)(fb, fill_value=fill))
        t("fill-%r-array-%s" % (fill, m),
          lambda fill=fill, m=m: getattr(fa, m)(np.array([[np.nan], [1.0]]), fill_value=fill))
        t("fill-%r-series-%s" % (fill, m),
          lambda fill=fill, m=m: getattr(fa["a"], m)(fb["a"], fill_value=fill))


# === audits B1840 + B1332: fill_value with list-likes, bool %, 0-d arrays, Index operands, row Series, duplicate
# labels and the outer join's labels (case names shared with the section above end in "-b1840")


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
t("mod-bool-series-b1840", lambda: S([1, 2]) % S([False, True]))
t("mod-bool-array-b1840", lambda: S([1]) % np.array([False]))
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
t("zerodim-nan-fill-b1840", lambda: D({"a": [1.0, np.nan]}).add(np.array(np.nan), fill_value=5))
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
t("index-floordiv-zero-b1840", lambda: S([1]) // I([0]))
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

# (issue #16650: indexes pandas' Index.equals finds equal, a None matching a float NaN there and a NaT only a NaT, are
# lined up by position with the left's labels; unequal ones are joined, each kind of missing label apart)
MISSING = {"none": None, "nan": np.nan, "nat": pd.NaT}
SHAPES = {"alone": lambda l, r: ([l], [r]), "shared": lambda l, r: ([l, "a"], [r, "a"]),
          "apart": lambda l, r: ([l, "a"], [r, "b"]), "twice": lambda l, r: ([l, l], [r, r])}
for ln, lm in MISSING.items():
    for rn, rm in MISSING.items():
        for sn, shape in SHAPES.items():
            left, right = shape(lm, rm)
            case("missing-grid-%s-%s-%s" % (ln, rn, sn), lambda left=left, right=right: joined(
                S([2.0] * len(left), index=O(left)) - S([60.0] * len(right), index=O(right))))
            case("missing-grid-frame-%s-%s-%s" % (ln, rn, sn), lambda left=left, right=right: joined(
                D({"v": [2.0] * len(left)}, index=O(left)) - D({"v": [60.0] * len(right)}, index=O(right))))
for name, a, b in [("none-nan", O([None]), O([np.nan])), ("nan-nan", O([np.nan]), O([float("nan")])),
                   ("none-nat", O([None]), O([pd.NaT])), ("nan-nat", O([np.nan]), O([pd.NaT])),
                   ("nat-nat", O([pd.NaT]), O([pd.NaT])), ("float-object", I([np.nan, 1.0]), O([None, 1])),
                   ("float-float", I([np.nan]), I([np.nan])), ("float32-none", O([np.float32("nan")]), O([None])),
                   ("decimal-none", O([__import__("decimal").Decimal("NaN")]), O([None]))]:
    case("index-equals-" + name, lambda a=a, b=b: (bool(a.equals(b)), bool(b.equals(a))))


def _rows(f):
    # (a result's values, or the error's name)
    try:
        r = f()
        return r.to_numpy().tolist() if isinstance(r, D) else r.tolist()
    except Exception as ex:
        return type(ex).__name__


# (labels that aren't equal to themselves: the same object always matches, a Decimal NaN any Decimal NaN, a complex
# NaN any complex NaN, None a complex NaN only from the left; an array or a signaling NaN only itself)
DEC = __import__("decimal").Decimal
for name, make in [("decimal-nan", lambda: DEC("NaN")), ("complex-nan", lambda: complex("nan")),
                   ("array", lambda: np.array([1, 2])), ("snan", lambda: DEC("sNaN"))]:
    v = make()
    same = O([v, v])
    case("self-labels-%s-equals" % name, lambda same=same: bool(same.equals(same)))
    case("self-labels-%s-sub" % name, lambda same=same: _rows(lambda: S([2, 7], index=same) - S([2, 7], index=same)))
for name, make in [("decimal-nan", lambda: DEC("NaN")), ("complex-nan", lambda: complex("nan"))]:
    a, b = O([make(), make()]), O([make(), make()])
    case("apart-labels-%s-equals" % name, lambda a=a, b=b: bool(a.equals(b)))
    case("apart-labels-%s-sub" % name, lambda a=a, b=b: _rows(lambda: S([2, 7], index=a) - S([1, 3], index=b)))
case("none-complex-nan-equals", lambda: (bool(O([None]).equals(O([complex("nan")]))),
                                         bool(O([complex("nan")]).equals(O([None])))))
case("none-complex-nan-sub", lambda: _rows(lambda: S([2], index=O([None])) - S([60], index=O([complex("nan")]))))
# (a concat that joins indexes pandas finds equal still refuses their repeated labels, inner or sorted)
cat_a = D({"x": [2, 7, 5]}, index=O([None, "a", "a"]))
cat_b = D({"y": [60, 3, 9]}, index=O([np.nan, "a", "a"]))
case("concat-equal-repeated-inner", lambda: _rows(lambda: pd.concat([cat_a, cat_b], axis=1, join="inner")))
case("concat-equal-repeated-sort", lambda: _rows(lambda: pd.concat([cat_a, cat_b], axis=1, sort=True)))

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
