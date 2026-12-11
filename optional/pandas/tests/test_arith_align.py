# Arithmetic alignment (audit B1570): a (1, columns) array against axis='index', a frame's named methods with
# fill_value and a list-like, Series or frame (numpy's // and % by zero, no masks), narrow integers reordered by
# alignment, a 0-d array in a frame's named method (a strong numpy scalar), zero-column frames with repeated rows,
# the outer join's order of mixed and missing labels, a Series lined up with differently ordered columns, a frame's
# divmod (pandas' self - (self // other) * other), a bool divisor of % and an Index operand (its dtype; fill_value
# with a one-label Index). Each case prints the result and its dtypes.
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
