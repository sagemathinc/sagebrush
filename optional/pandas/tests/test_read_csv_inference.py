# read_csv's type inference and option handling, as pandas' C parser (the B89 review): a padded missing field is
# the empty string when '' isn't a missing value, booleans in any case, numbers with ASCII whitespace around them,
# a forced bool cast from the inferred column, a large column inferred a block of rows at a time (object and a
# DtypeWarning when the blocks disagree), the index column inferred again under dtype='object', an implicit index
# from a table wider than its labels (index_col=False dropping the extra fields with a ParserWarning), usecols
# accepting rows with extra fields, negative index positions, the validation of header, names, usecols and dtype,
# an unnamed index column without a name, and an integer column axis.
import io
import warnings
import pandas as pd
from _cases import case


def read(text, **kw):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        f = pd.read_csv(io.StringIO(text), **kw)
    return f, [(x.category.__name__, str(x.message)) for x in w]


def res(text, **kw):
    f, ws = read(text, **kw)
    return ([(c, str(f[c].dtype), f[c].tolist()) for c in f.columns], type(f.columns).__name__, str(f.columns.dtype),
            type(f.index).__name__, f.index.tolist(), str(f.index.dtype), f.index.name, ws)


def col(text, **kw):
    f, ws = read(text, **kw)
    return (str(f["a"].dtype), f["a"].tolist(), ws)


# a padded missing field: '' unless '' is a missing value
for text in ("a,b\n1\n", "a,b\n1\n2,3\n", "a,b,c\n1\n", "a,b\n1,\n", "a,b\n,1\n", "a,b\nx\n"):
    for kw in ({}, {"keep_default_na": False}, {"keep_default_na": False, "na_values": ["x"]},
               {"keep_default_na": False, "na_values": [""]}, {"na_values": ["x"]}):
        case("pad %r %r" % (text, kw), lambda: res(text, **kw))
case("pad forced str", lambda: res("a,b\n1\n", keep_default_na=False, dtype="str"))
case("pad forced float", lambda: res("a,b\n1\n", keep_default_na=False, dtype={"b": "float64"}))
case("pad forced int", lambda: res("a,b\n1\n", dtype={"b": "int64"}))

# booleans: true and false in any case, nothing around them
for v in ("TrUe", "tRUE", "true", "TRUE", "True", "FaLsE", "fALSE", "FALSE", " True", "True ", "\tTrue", "True\v",
          "t", "yes", "TrUe\nFalse", "TrUe\nNA", "trUE\nx", "TRUE\n1"):
    case("bool %r" % v, lambda: col("a\n%s\n" % v))
    case("bool %r float64" % v, lambda: col("a\n%s\n" % v, dtype="float64"))
    case("bool %r object" % v, lambda: col("a\n%s\n" % v, dtype="object"))
    case("bool %r int64" % v, lambda: col("a\n%s\n" % v, dtype="int64"))
case("bool header", lambda: res("TrUe,b\n1,2\n", header=None))
case("bool index", lambda: res("a,b\nTrUe,1\nfalse,2\n", index_col=0))

# numbers: spaces, tabs, vertical tabs and form feeds around them (not inside, not around inf)
for ws in ("\v", "\f", "\t", " ", "\x1c", "\x85", "\xa0"):
    for v in ("1%s", "%s1", "1.5%s", "%s-1", "1e3%s", "-%s1", "1%s2", "%sinf", "inf%s", "%sTrue", "%s", "1%s\n2.5"):
        t = v % ws
        case("ws %r" % t, lambda: col("a,b\n%s,x\n" % t))
        case("ws %r int64" % t, lambda: col("a,b\n%s,x\n" % t, dtype={"a": "int64"}))
        case("ws %r float64" % t, lambda: col("a,b\n%s,x\n" % t, dtype={"a": "float64"}))
for v in ("inf", "-inf", "+inf", "Infinity", "-INFINITY", "INF", "1\vinf", " 1 \n 2 ", "\v1\v\n\f2\f"):
    case("num %r" % v, lambda: col("a\n%s\n" % v))

# a forced bool: booleans, else the inferred column cast, only 0 and 1 safe
for v in ("1\nTrue", "1", "0", "1\n0", "2", "-1", "1.0", "0.0", "0.5", "1e0", "-0", "01", " 1", "inf", "1\nNA", "1.0\nNA",
          "NA", "NA\nNA", "nan", "True\nNA", "NA\nTrue", "x\nNA", "NA\nx", "x", "True\nx", "True\n1", "True\nFalse",
          "TrUe\nfalse", "9223372036854775808", "18446744073709551615", "-9223372036854775809",
          "1\n9223372036854775808", "9223372036854775808\nNA", "1.5\n9223372036854775808"):
    case("forced bool %r" % v, lambda: res("a,b\n" + "".join(x + ",0\n" for x in v.split("\n")), dtype={"a": "bool"}))
case("forced bool keep_default_na", lambda: res("a\nNA\n", dtype="bool", keep_default_na=False))
case("forced bool empty", lambda: res("a\n", dtype="bool"))
case("forced bool padded", lambda: res("a,b\n1\n", dtype="bool"))
case("forced bool padded keep_default_na", lambda: res("a,b\nTrue\n", dtype="bool", keep_default_na=False))
case("forced bool na_values", lambda: res("a\nTrue\nFalse\n", dtype="bool", na_values=["False"]))
case("forced bool index", lambda: res("a,b\n1,2\n", dtype="bool", index_col=0))

# a large column, a block of rows at a time: the blocks' dtypes joined (a 1024-label header makes the blocks 512
# rows; usecols keeps the rows short)
W, B = 1024, 512
H = ",".join("c%d" % i for i in range(W)) + "\n"


def blocks(text, column="c0", **kw):
    f, ws = read(text, **kw)
    v = f[column]
    return (str(v.dtype), [(type(x).__name__, x) for x in (v.iloc[0], v.iloc[B - 1], v.iloc[B], v.iloc[-1])], ws)


for a, b in (("1", "1.5"), ("1", "True"), ("True", "NA"), ("x", "1"), ("x", "NA"), ("NA", "x"), ("1", "NA"),
             ("True\nNA", "True"), ("1\nNA", "x"), ("x", "x"), ("TRUE", "false"), ("-0\n1.5", "1")):
    case("blocks %r %r" % (a, b), lambda: blocks(H + (a + "\n") * (B // (a.count("\n") + 1)) + (b + "\n") * 3, usecols=["c0"]))
T = H + "1\n" * B + "x\n"
case("blocks forced str", lambda: blocks(T, usecols=["c0"], dtype="str"))
case("blocks forced object", lambda: blocks(T, usecols=["c0"], dtype="object"))
case("blocks index", lambda: (lambda f, ws: (str(f.index.dtype), f.index[0], f.index[-1], ws, f.columns))(*read(T, usecols=["c0"], index_col=0)))
case("blocks nrows", lambda: str(read(T, usecols=["c0"], nrows=B)[0]["c0"].dtype))
case("blocks blank lines", lambda: blocks(H + "1\n\n" * B + "x\n", usecols=["c0"]))
T2 = H + "1,2\n" * B + "x,y\n"
case("blocks second column", lambda: blocks(T2, "c1", usecols=["c1"]))
case("blocks two columns", lambda: blocks(T2, "c1", usecols=["c1", "c0"]))
case("blocks one column", lambda: blocks("a\n" + "1\n" * 524288 + "007x\n", "a"))

# the index column under a scalar dtype='object': pandas infers it again (three spellings of a boolean)
for vals in (["1"], ["x"], ["1.5"], ["True"], ["TrUe"], ["true", "FALSE"], ["NA"], ["007"], [" 1"], ["\v1"],
             ["1e5"], ["inf"], [" inf"], ["1_0"], ["-0"], ["1", "1.5"], ["1", "x"], ["1", "NA"], ["True", "NA"],
             ["True", "1"], ["1", "2"], ["", "1"], ["0x10"], ["+1"]):
    t = "a,b\n" + "".join('"%s",%d\n' % (v, i) for i, v in enumerate(vals))
    case("object index %r" % vals, lambda: res(t, dtype="object", index_col=0))
    case("object index %r na_values" % vals, lambda: res(t, dtype="object", index_col=0, na_values=["1"]))
    case("object index %r keep_default_na" % vals, lambda: res(t, dtype="object", index_col=0, keep_default_na=False))
for kw in ({"dtype": "str"}, {"dtype": "float64"}, {"dtype": "int64"}, {"dtype": {"a": "object"}}, {"dtype": {"a": "str"}},
           {"dtype": {"b": "object"}}, {"dtype": "object", "index_col": "b"}, {"dtype": "object", "usecols": ["a", "b"]},
           {"dtype": {0: "object"}}, {"dtype": {1: "str"}}):
    kw = dict(kw)
    kw.setdefault("index_col", 0)
    case("index dtype %r" % kw, lambda: res("a,b\n1,2\n", **kw))
case("object index alone", lambda: res("a\n1\n", dtype="object", index_col=0))
case("object index no rows", lambda: res("a,b\n", dtype="object", index_col=0))
case("object implicit index", lambda: res("a\n1,2\n", dtype="object"))

# a dict dtype keyed by position: a column's label first, then its position
for text, kw in (("a,b\n1,2\n", {"dtype": {1: "str"}}), ("a,b\n1,2\n", {"dtype": {1: "str"}, "usecols": ["b"]}),
                 ("a,b\n1,2\n", {"dtype": {0: "str"}, "usecols": ["b"]}), ("a\n1,2\n", {"dtype": {0: "str"}}),
                 ("a\n1,2\n", {"dtype": {1: "str"}}), ("1,2\n", {"header": None, "names": ["x", "y"], "dtype": {1: "str"}}),
                 ("1,2\n", {"header": None, "names": [5, 6], "dtype": {1: "str"}}), ("1,2\n", {"header": None, "dtype": {1: "str"}}),
                 ("a,a\n1,2\n", {"dtype": {1: "str"}}), ("a,b\n1,2\n", {"dtype": {1: "str", "b": "float64"}}),
                 ("a,b\n1,2\n", {"dtype": {"b": "float64", 1: "str"}}), ("a,b\n1,2\n", {"dtype": {5: "str"}}),
                 ("a,b\n1,2\n", {"dtype": {-1: "str"}}), ("a,b\n1,2\n", {"dtype": {1: "str"}, "index_col": 1}),
                 ("a,b\n1,2\n", {"dtype": {"b": "str"}, "index_col": 1})):
    case("dtype position %r %r" % (text, kw), lambda: res(text, **kw))

# an implicit index: one more field than the labels
for text, kw in (("a\n1,2\n", {}), ("a\n1,2\n", {"index_col": 0}), ("a\n1,2\n", {"index_col": 1}),
                 ("a\n1,2\n", {"index_col": False}), ("a\n1,2\n3,4\n", {}), ("a\n1,2\n3\n", {}),
                 ("a\n1,2\n3\n", {"index_col": False}), ("a\n1,2\n3,4,5\n", {}), ("a\n1,2\n3,4,5\n", {"index_col": False}),
                 ("a\n1,2,3\n", {"index_col": False}), ("a\n1,\n", {}), ("a\n1,\n", {"index_col": False}),
                 ("a\n1,\n2,\n", {"index_col": False, "keep_default_na": False}), ("a\n1,\n2,3\n", {"index_col": False}),
                 ("a,b\n1\n", {"header": 0, "names": ["x"]}), ("a,b\n1,2\n", {"header": 0, "names": ["x"]}),
                 ("a,b\n1,2\n", {"header": 0, "names": ["x"], "index_col": False}),
                 ("a,b\n1,2\n", {"header": 0, "names": ["x"], "index_col": 0}), ("a,b\n1,2\n", {"names": ["x"]}),
                 ("1,2\n", {"header": None, "names": ["x"]}), ("1,2\n3,4\n", {"header": None, "names": ["x"], "index_col": False}),
                 ("a\n1,2\n", {"usecols": ["a"]}), ("a\n1,2\n", {"usecols": [0]}), ("a\n1,2\n", {"dtype": {"a": "str"}}),
                 ("a\n1,2\n", {"dtype": "str"}), ("a\nx,2\n2,3\n", {}), ("a\n1,2\n", {"nrows": 1}), ("a\n,2\n", {}),
                 ("a\n1,2\n", {"names": ["p"], "header": 0}), ("a\n1,2\n3,4\n5,6\n", {}), ("a,b\n1,2,3\n4,5,6\n", {}),
                 ("a\n1,2\n", {"dtype": "bool"}), ("a\n1,2\n", {"nrows": 0}), ("a\n1,2\n", {"skiprows": [1]}),
                 ("a\n1,2\n", {"index_col": 0, "nrows": 0}), ("a\n1,2\n", {"index_col": False, "nrows": 0}),
                 ("a\n,2\n", {"dtype": "object"}), ("a\nx,2\n,3\n", {"dtype": "object"}), ("a\n,2\n", {"dtype": "str"}), ("a,b\n1,2,3\n", {}), ("1,2,3\n", {"names": ["x", "y"]})):
    case("implicit %r %r" % (text, kw), lambda: res(text, **kw))

# usecols: rows with extra fields accepted; positions past the fields refused as pandas does
for text, kw in (("a\n1\n2,3\n", {"usecols": ["a"]}), ("a\n1\n2,3,4,5\n", {"usecols": ["a"]}), ("a\n1\n2,3\n", {"usecols": [0]}),
                 ("a,b\n1\n2,3,4\n", {"usecols": ["b"]}), ("a\n1,2\n2,3,4\n", {"usecols": ["a"]}), ("a\n1\n", {"usecols": [1]}),
                 ("a\n1\n", {"usecols": [0, 1, 5]}), ("1\n", {"header": None, "usecols": [0, 1]}), ("a\n1\n", {"usecols": [2, 1]}),
                 ("1\n2,3\n", {"header": None, "usecols": [0]}), ("a,b\n1\n", {"names": ["x", "y", "z"], "usecols": [0]}),
                 ("a,b\n1,2\n", {"names": ["x"], "usecols": [0]}), ("a,b\n1,2\n", {"names": ["x"], "header": 0, "usecols": [0]}),
                 ("a,b\n1,2\n", {"names": ["x"], "header": 0, "usecols": ["x"]}),
                 ("a,b,c\n1,2,3\n", {"names": ["x", "y"], "header": 0, "usecols": ["x"]}),
                 ("a,b,c\n1,2,3\n", {"names": ["x", "y"], "header": 0, "usecols": [0, 1]}), ("a,b\n1,2\n", {"usecols": {"a"}}),
                 ("a,b\n1,2\n", {"usecols": ("b",)}), ("a,b\n1,2\n", {"usecols": []}), ("a,b\n1,2\n", {"usecols": ["c"]}),
                 ("a,b\n1,2\n", {"usecols": [0], "index_col": 0}), ("a,b\n1,2\n", {"usecols": ["b", "b"]})):
    case("usecols %r %r" % (text, kw), lambda: res(text, **kw))

# index_col: negative positions, and an unnamed index column
for text, kw in (("a\n1\n", {"index_col": -1}), ("a,b\n1,2\n", {"index_col": -1}), ("a,b\n1,2\n", {"index_col": -2}),
                 ("a,b\n1,2\n", {"index_col": -3}), ("a,b\n1,2\n", {"index_col": 2}), ("a,b\n1,2\n", {"index_col": -1, "usecols": ["b"]}),
                 ("a,b,c\n1,2,3\n", {"index_col": -1, "usecols": ["a", "c"]}), ("a,b,c\n1,2,3\n", {"index_col": 1, "usecols": ["a", "c"]}),
                 ("a,b,c\n1,2,3\n", {"index_col": 2, "usecols": ["a", "c"]}), ("a,b,c\n1,2,3\n", {"index_col": "b", "usecols": ["a", "c"]}),
                 ("1,2\n", {"header": None, "index_col": -1}), (",a\n1,2\n", {"index_col": 0}), ("x,a\n1,2\n", {"index_col": 0}),
                 (",\n1,2\n", {"index_col": 0}), (",a\n1,2\n", {"index_col": "Unnamed: 0"}), (",a\n1,2\n", {}), (",a\n1,2\n", {"index_col": 1}),
                 ("a,\n1,2\n", {"index_col": 1}), (",a,\n1,2,3\n", {"index_col": 0}), (",a,\n1,2,3\n", {"index_col": 2}),
                 (",,a\n1,2,3\n", {"index_col": 1}), (",a\n1,2\n", {"index_col": 0, "names": ["", "a"], "header": 0}),
                 (",a\n", {"index_col": 0}), (",a\n1,2\n3,4\n", {"index_col": -2})):
    case("index_col %r %r" % (text, kw), lambda: res(text, **kw))

# the column axis: integers without a header, an empty object Index when no column is left
for text, kw in (("1\n", {"header": None}), ("1,2\n", {"header": None}), ("1\n", {"header": None, "index_col": 0}),
                 ("1,2\n", {"header": None, "index_col": 0}), ("1,2\n", {"header": None, "index_col": 1}), ("a\n1\n", {"index_col": 0}),
                 ("a,b\n1,2\n", {"index_col": 0, "usecols": ["a"]}), ("1,2\n", {"header": None, "usecols": [1]}),
                 ("1,2,3\n", {"header": None, "usecols": [0, 2]}), ("a\n", {"index_col": 0}), ("a\n1\n", {"usecols": []}),
                 ("", {"names": ["x"], "index_col": 0}), ("1\n", {"header": None, "usecols": []}), ("1,2\n", {"header": None, "names": [5, 6]}),
                 ("1\n", {"header": None, "index_col": False}), ("1\n", {"header": None, "nrows": 0})):
    case("columns %r %r" % (text, kw), lambda: res(text, **kw))

# header, names, usecols and dtype validation
for kw in ({"header": -1}, {"header": True}, {"header": False}, {"header": "x"}, {"header": 1.0}, {"header": -1, "names": ["x"]},
           {"names": "a"}, {"names": "aa"}, {"names": {"a"}}, {"names": {"a": 1}}, {"names": ("x",)}, {"names": 5},
           {"names": ["x", "x"]}, {"names": b"a"}, {"names": [1]}, {"names": range(1)},
           {"usecols": "a"}, {"usecols": 5}, {"usecols": ["a", 0]}, {"usecols": [True]}, {"usecols": [0.0]}, {"usecols": [None]},
           {"dtype": {"b": "bad"}}, {"dtype": {"a": "bad"}}, {"dtype": "bad"}, {"dtype": {"b": "int8"}}, {"dtype": {"b": "category"}},
           {"dtype": {"b": "datetime64[ns]"}}, {"dtype": {"b": "Int64"}}, {"dtype": {"b": "string"}}, {"dtype": {"b": int}},
           {"dtype": {"b": 5}}, {"dtype": {"b": 1.5}}, {"dtype": {"b": None}}, {"dtype": {"b": "bad"}, "usecols": ["a"]},
           {"dtype": {0: "str"}}, {"dtype": {1: "str"}}, {"dtype": {"b": "boolean"}}, {"dtype": {"b": "i4"}}, {"dtype": {"b": "U"}}):
    case("validate %r" % (kw,), lambda: res("a\n1\n", **kw))

# a review's findings and their neighbourhood: short reads, an index of mixed blocks, a dict dtype on the index
# (positions among the columns kept), numeric missing-value markers in the index, header-only reads, extra fields
# parsed before index_col=False drops them, integers outside int64 among floats, and a cast past 2**53


class Short(object):
    """A text stream whose read() returns at most cap characters."""

    def __init__(self, text, cap):
        self.f = io.StringIO(text)
        self.cap = cap

    def read(self, n=-1):
        return self.f.read(self.cap if n is None or n < 0 else min(n, self.cap))


def tail(src, **kw):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        f = pd.read_csv(src, **kw)
    return ([(c, str(f[c].dtype), [x[-12:] if isinstance(x, str) else x for x in f[c].tolist()[-3:]]) for c in f.columns],
            f.shape, f.index.tolist()[-3:], str(f.index.dtype), [x.category.__name__ for x in w])


for text, cap in (('"x\ny"\n﻿\n', 1), ("a\n﻿\n", 1), ("﻿a\n﻿1\n", 1), ('"﻿x"\n1\n', 1), ("a\n" + "x" * 69994 + "\n   tail\n", 70000),
                  ("a\n" + "x" * 69994 + "\n \t tail\n", 69999), ("a\n" + "x" * 69994 + "\n   tail\n", 69998), ("a\n" + "x" * 69994 + "\n   \n1\n", 70000)):
    case("short reads %r %d" % (text[-12:], cap), lambda: tail(Short(text, cap), dtype="str"))
case("index blocks", lambda: tail(io.StringIO(H + "2\n" * B + "True\n"), usecols=["c0"], index_col=0))
case("index blocks str", lambda: tail(io.StringIO(H + "2\n" * B + "x\n"), usecols=["c0"], index_col=0))
case("index blocks float", lambda: tail(io.StringIO(H + "2\n" * B + "NA\n"), usecols=["c0"], index_col=0))
T3 = "a,b\n001,2.50\n"
for kw in ({0: "object"}, {0: "str"}, {0: "float64"}, {-2: "str"}, {-1: "str"}, {1: "str"}, {1: "object"}, {-1: "float64"},
           {-1: "int64"}, {-1: "bool"}, {"b": "float64", -1: "str"}, {"a": "float64", 0: "str"}):
    for ic in (0, -1, 1):
        case("index dict dtype %r %r" % (kw, ic), lambda: res(T3, dtype=kw, index_col=ic))
case("index dict dtype label", lambda: res(T3, dtype={0: "str"}, index_col="a"))
case("index dict dtype usecols", lambda: res(T3, dtype={0: "str"}, index_col=0, usecols=["b"]))
case("index dict dtype usecols order", lambda: res(T3, dtype={0: "str"}, index_col=0, usecols=["b", "a"]))
case("index dict dtype usecols past", lambda: res(T3, dtype={1: "str"}, index_col=0, usecols=["b"]))
case("index dict dtype missing", lambda: res("a,b\nNA,1\n2,3\n", dtype={-2: "str"}, index_col=-2))
case("index dict dtype header None", lambda: res(T3, dtype={0: "str"}, index_col=0, header=None))
case("index dtype -1", lambda: res("a,b\n9,001\n", index_col=-1, dtype={-1: "str"}))
for text, kw in (("a,b\nTrue,1\nFalse,2\n", {"na_values": [1]}), ("a,b\n001,1\n2,2\n", {"na_values": [1]}), ("a,b\n001,1\n2.5,2\n", {"na_values": [1]}),
                 ("a,b\n001,1\nNA,2\n", {"na_values": [1]}), ("a,b\nTrue,2\n,3\nFalse,4\n", {"na_values": [1]}), ("a,b\nTrue,2\n,3\nFalse,4\n", {"na_values": [0]}),
                 ("a,b\n001,1\n2,2\n", {"na_values": ["1"]}), ("a,b\n1.0,1\n2,2\n", {"na_values": [1]}), ("a,b\nTrue,2\n,3\n", {}),
                 ("a,b\n-0,2\n1.5,3\n", {"na_values": [0]}), ("a,b\n001,1\nNA,2\n", {"na_values": [1], "dtype": "object"}),
                 ("a\n001,1\n", {"na_values": [1]})):
    kw = dict(kw)
    if not text.startswith("a\n"):
        kw["index_col"] = 0
    case("index na %r %r" % (text, kw), lambda: res(text, **kw))
for text, kw in (("a\n1,2,3\n", {"nrows": 0}), ("a\n1,2,3\n", {"nrows": 0, "index_col": False}), ("a\n1,2\n", {"nrows": 0, "index_col": False}),
                 ("a\n1,2,3\n", {"nrows": 0, "index_col": 0}), ("", {"names": ["x", "y"], "usecols": ["x"]}), ("1\n", {"names": ["x", "y"], "usecols": ["x"]}),
                 ("1\n", {"names": ["x", "y"], "usecols": ["x"], "nrows": 0}), ("a\n1,x\n", {"index_col": False, "dtype": "float64"}),
                 ("a\n1,x\n", {"index_col": False}), ("a\n1,x,2\n", {"index_col": False, "dtype": "int64"}), ("a\n1,\n", {"index_col": False, "dtype": "float64"}),
                 ("a,b\n1,2\n", {"usecols": [], "index_col": 0}), ("a,b\n1,2\n", {"usecols": [], "index_col": "b"}), ("a,b\n1,2\n", {"usecols": [], "index_col": 1})):
    case("empty and extra %r %r" % (text, kw), lambda: res(text, **kw))
for text in ("1\n9223372036854775808\n1.5", "1\nNA\n9223372036854775808\n1.5", "1.5\n9223372036854775808", "NA\n9223372036854775808\n1.5",
             "9223372036854775808\n1.5", "-9223372036854775809\n1.5", "9223372036854775808\nNA\n1.5", "9223372036854775808\n1e3",
             "1\n9223372036854775808\n1.5\nNA", " 9223372036854775808\n1.5", "1\nNA\n9223372036854775808\n1.5\n-0",
             "1\nNA\n18446744073709551615\n1.5", "18446744073709551615\n1.5", "9223372036854775808\n1.5\nx"):
    case("wide and float %r" % text, lambda: col("a\n%s\n" % text))
    case("wide and float %r float64" % text, lambda: col("a\n%s\n" % text, dtype="float64"))
for text in ("9223372036854775808\n18446744073709551616", "18446744073709551616\n9223372036854775808", "9223372036854775808\n-9223372036854775809",
             "-9223372036854775809\n9223372036854775808", "9223372036854775808\n9223372036854775809", "1\nNA\n-9223372036854775809"):
    case("wide int64 %r" % text, lambda: col("a\n%s\n" % text, dtype="int64"))
for text in ("9007199254740993", "9007199254740993\nNA", "9007199254740993\n1.5", "-9007199254740993", "9223372036854775807", "-0\n9007199254740993"):
    case("past 2**53 float64 %r" % text, lambda: col("a\n%s\n" % text, dtype="float64"))

# a second review's findings: a BOM after a lone \r at a read's end, an index cast out of int64's range, a dict
# dtype's position entry casting a str index, an integer beyond uint64 before a float's text, a numeric marker on a
# boolean index, the dtype of dropped fields, usecols=[] with an index, quoted line ends around numbers, and an
# empty input with header=0 and names
for text, kw in (("a,b\r﻿,1,2\n", {"skiprows": [1]}), ("a,b\r﻿,1,2\n", {}), ("a,b\n﻿,1,2\n", {}), ("a,b\r﻿1,2\n", {}),
                 ("a,b\r\n﻿1,2\n", {}), ('"a\r",b\r﻿1,2\n', {})):
    case("bom after cr %r %r" % (text, kw), lambda: tail(Short(text, 1), dtype="str", **kw))
for text, kw in (("a,b\n1e20,2\n", {"dtype": {-2: "int64"}}), ("a,b\n-1e20,2\n", {"dtype": {-2: "int64"}}), ("a,b\n1e18,2\n", {"dtype": {-2: "int64"}}),
                 ("a,b\n001,2\n", {"dtype": {"a": "str", 0: "int64"}}), ("a,b\nx,2\n", {"dtype": {"a": "str", 0: "int64"}}),
                 ("a,b\n001,2\n", {"dtype": {"a": "str", 0: "float64"}}), ("a,b\n001,2\n", {"dtype": {"a": "str", 0: "bool"}}),
                 ("a,b\nTrue,2\n", {"dtype": {"a": "str", 0: "bool"}}), ("a,b\n1.5,2\n", {"dtype": {"a": "str", 0: "int64"}}),
                 ("a,b\nNA,2\n", {"dtype": {"a": "str", 0: "float64"}}), ("a,b\nTrue,2\nFalse,3\n", {"na_values": [0]}),
                 ("a,b\nTrue,2\nFalse,3\n", {"na_values": [1]}), ("a,b\nTrue,2\nNA,3\nFalse,4\n", {"na_values": [0]})):
    case("index second %r %r" % (text, kw), lambda: res(text, index_col=0, **kw))
for text in ("NA\n18446744073709551616\n1.5", "18446744073709551616\n1.5", "1.5\n18446744073709551616", "1.5\nNA\n18446744073709551616",
             "9223372036854775808\n18446744073709551616\n1.5", "9223372036854775808\n1.5\n18446744073709551616"):
    # (one beyond uint64 before a float's text is pandas' str of the texts, missing values' too: refused here)
    if text.startswith("1.5") or text.endswith("18446744073709551616"):
        case("beyond uint64 %r" % text, lambda: col("a\n%s\n" % text))
    case("beyond uint64 %r int64" % text, lambda: col("a\n%s\n" % text, dtype="int64"))
for text, kw in (("a\n1,x\n", {"dtype": {1: "float64"}}), ("a\n1,9223372036854775808\n", {}), ("a\n1,x\n", {"dtype": {"a": "float64"}}),
                 ("a\n1,x\n", {"dtype": {0: "float64", 1: "int64"}}), ("a\n1,x\n", {"dtype": {1: "object"}})):
    case("dropped fields %r %r" % (text, kw), lambda: res(text, index_col=False, **kw))
for text, kw in ((",b\n1,2\n", {}), ("a,b\n1,2\n", {"nrows": 0, "dtype": {"a": "str"}}), ("a,b\n1,2\n", {"dtype": {"a": "str"}}),
                 ("a,b\n1,2\n", {"dtype": "float64"}), ("a,b\n1,2\n", {"dtype": {0: "int64"}}), ("a,b\n1,2\n", {"index_col": "b"})):
    kw = dict(kw)
    kw.setdefault("index_col", 0)
    case("usecols none index %r %r" % (text, kw), lambda: res(text, usecols=[], **kw))
for v in ('"1\r"', '"1\n"', '"\r1"', '"1\r\n"', '"1.5\r"', '"1 \r"', '"True\r"', '"1\r2"', '"\n-1\n"', '"inf\r"'):
    case("quoted line ends %r" % v, lambda: col("a\n%s\n" % v))
    case("quoted line ends %r int64" % v, lambda: col("a\n%s\n" % v, dtype="int64"))
for kw in ({"header": 0, "names": ["a", "b"], "usecols": ["a"]}, {"header": 0, "names": ["a", "b"]}, {"header": 0},
           {"header": 1, "names": ["a"]}, {"header": 0, "names": ["a"], "index_col": 0}):
    case("empty input %r" % (kw,), lambda: res("", **kw))

# a third review's findings: a skipped first line ended by a lone \r, an object index cast to a non-string dtype
# (inferred again first), the empty index's dtype from a dict's position entry, usecols with a wider first row and
# nrows=0, a dict dtype on an implicit index, and '-0' in an index inferred again
for text, kw in (("a,b\r﻿\r\n1,2\n", {"skiprows": [0]}), ("a,b\r﻿\n1,2\n", {"skiprows": [0]}), ("a,b\r﻿x\r\n1,2\n", {"skiprows": [0]}),
                 ("a,b\r﻿\r\n1,2\n", {}), ("a,b\r\n﻿x,y\n1,2\n", {}), ("a,b\r\r﻿x,y\n1,2\n", {}), ("a,b\r﻿x,y\n1,2\n", {"skiprows": 1})):
    case("skipped cr bom %r %r" % (text, kw), lambda: tail(Short(text, 1), dtype="str", **kw))
for v, d in (("000", "bool"), ("1_0", "int64"), ("000", "int64"), ("1.5", "int64"), ("x", "float64"), ("000", "float64"), ("", "bool"),
             ("1.0", "int64"), ("10", "int64"), ("True", "bool"), ("False", "bool"), ("0", "bool"), (" 1", "int64"), ("1e3", "int64"),
             ("1e3", "float64"), ("x", "bool"), ("1_0", "float64")):
    for lab in ("object", "str"):
        case("index cast %r %s %s" % (v, d, lab), lambda: res('a,b\n"%s",1\n2,2\n' % v, index_col=0, dtype={"a": lab, -2: d}))
for kw in ({"a": "int64", 0: "object"}, {0: "object"}, {"a": "int64", 0: "str"}, {"a": "object"}):
    case("usecols none index dtype %r" % (kw,), lambda: res("a,b\n1,2\n", usecols=[], index_col=0, dtype=kw))
case("nrows 0 usecols wide", lambda: res("a,b\n2,3,4\n", nrows=0, usecols=["a"]))
case("nrows 0 usecols wide position", lambda: res("a,b\n2,3,4\n", nrows=0, usecols=[0]))
for ic, kw in ((1, {-1: "str"}), (0, {"a": "object", -1: "str"}), (None, {"a": "object"}), (None, {0: "str"}), (1, {0: "str"}), (0, {-1: "str"})):
    case("implicit dict dtype %r %r" % (ic, kw), lambda: res("a\n1,false\n", index_col=ic, dtype=kw))
for text in ("a,b\n-0,1\nNA,2\n", "a,b\n-0,1\n", "a,b\n-0,1\n1.5,2\n", "a,b\n -0,1\nNA,2\n"):
    case("object index -0 %r" % text, lambda: res(text, index_col=0, dtype="object"))
case("index -0 %r", lambda: res("a,b\n-0,1\nNA,2\n", index_col=0))

# a fourth review's findings: a blank or blanks-only first line ended by a lone \r counts at once (a BOM starting the
# next read is kept), nrows=0 with usecols and a wider first row ignoring index_col, the empty frame's dtypes by
# label (a dict's integer keys positions among the columns kept, the index's looked up by its name), an object index
# cast to int64 failing at int() first, and a dropped field's DtypeWarning and its missing values after conversion
for text in ("\r﻿\n1,2\n", "\r﻿a\n1\n", "  \r﻿a\n1\n", "\t\r﻿a\n1\n", " \t \r\r﻿a\n1\n",
             ' "b\r﻿x"\r﻿a\n1\n', "b,\r﻿a\n1\n", "﻿\r﻿a\n1\n"):
    for cap in (1, 2):
        case("blank cr bom %r %d" % (text, cap), lambda: tail(Short(text, cap), dtype="str"))
case("blank cr bom sep tab", lambda: tail(Short("\t\r﻿a\n1\n", 1), dtype="str", sep="\t"))
for uc in (["a"], ["b"], [1], [], ["b", "a"]):
    for ic in (None, 0, 1, "a", "b", -1, False):
        case("nrows 0 usecols wide %r %r" % (uc, ic), lambda: res("a,b\n1,2,3\n", nrows=0, usecols=uc, index_col=ic))
case("nrows 0 usecols wide unknown index", lambda: res("a,b\n1,2,3\n", nrows=0, usecols=["a"], index_col="zz"))
case("nrows 0 usecols wide dtype", lambda: res("a,b\n1,2,3\n", nrows=0, usecols=["a"], index_col=0, dtype={-1: "float64"}))
for text, kw in (("a,b\n1,2\n", dict(index_col=0, dtype={"a": "int64", 0: "str"})), ("a,b\n1,2\n", dict(index_col=0, dtype={-2: "str"})),
                 ("a,b\n1,2\n", dict(index_col=0, dtype={-1: "str"})), ("a,b\n1,2\n", dict(dtype={-1: "int64"})),
                 ("a,b\n1,2\n", dict(dtype={"a": "float64", 0: "int64"})), ("a,b\n1,2\n", dict(dtype={0: "int64", "a": "float64"})),
                 ("a,b,c\n1,2,3\n", dict(usecols=["a", "c"], index_col=0, dtype={1: "str"})),
                 ("a,b,c\n1,2,3\n", dict(usecols=["a", "c"], dtype={-1: "str"})),
                 (",b\n1,2\n", dict(index_col=0, dtype={0: "bool"})), (",b\n1,2\n", dict(index_col=0, dtype={"Unnamed: 0": "bool"})),
                 (",b\n1,2\n", dict(index_col=0, dtype="int64")), (",b\n1,2\n", dict(usecols=[], index_col=0, dtype={-2: "bool"})),
                 ("a,a\n1,2\n", dict(index_col=0, dtype={1: "int64"})), ("a,b\n1,2\n", dict(index_col="b", dtype={1: "str"})),
                 ("a,b\n1,2\n", dict(dtype={1: "object"})), ("a,b\n1,2\n", dict(index_col=0, dtype={0: "object", 1: "bool"}))):
    case("empty dtype %r %r" % (text, kw), lambda: res(text, nrows=0, **kw))
case("empty dtype no rows", lambda: res("a,b\n", index_col=0, dtype={1: "int64", 0: "str"}))
for kw in ({"c": "object", 2: "float64"}, {"c": "object", -1: "float64", 2: "int64"}, {"c": "int64", 2: "float64"},
           {"c": "str", 2: "float64"}, {2: "object", -1: "float64"}, {2: "object", "c": "float64"}, {"c": object, 2: "float64"}):
    case("empty dtype object label %r" % (kw,), lambda: res("a,b,c\n", dtype=kw))
case("empty dtype object label index", lambda: res("a,b,c\n", index_col=2, dtype={"c": "object", 2: "float64"}))
case("empty dtype object label wide", lambda: res("a,b,c\n1,2,3,4\n", nrows=0, dtype={"c": "object", 2: "str"}))
case("empty dtype usecols none", lambda: res("a,b,c\n", usecols=[], dtype={1: "str", "a": "bool"}))
case("unnamed usecols none dtype", lambda: res(",b\n1,2\n", usecols=[], index_col=0, dtype={0: "bool"}))
for text in ("a,b\n001,1\nFalse,2\n", "a,b\nFalse,1\n001,2\n", "a,b\n1_0,1\n2,2\n", "a,b\n1_0,1\n,2\n", "a,b\n,1\nx,2\n",
             "a,b\nx,1\nNA,2\n", "a,b\n1.5,1\nx,2\n", "a,b\n1,1\nTrue,2\n"):
    case("object index int64 %r" % text, lambda: res(text, index_col=0, dtype={"a": "object", -2: "int64"}))
for last in ("2", "", "True"):
    for end in ("x", "3", ""):
        case("dropped field blocks %r %r" % (last, end),
             lambda: tail(io.StringIO(H + "1" + "," * W + last + "\n" + "1\n" * (B - 1) + "1" + "," * W + end + "\n"), index_col=False))
case("dropped fields blocks", lambda: tail(io.StringIO(H + "1" + "," * W + "2,5\n" + "1\n" * (B - 1) + "1" + "," * W + "x,y\n"), index_col=False))
case("dropped field and column blocks", lambda: tail(io.StringIO(H + "1" + "," * (W - 1) + "z,2\n" + "1\n" * (B - 1) + "1" + "," * W + "x\n"), index_col=False))
for text, kw in (("a\n1,00.0\n", dict(na_values=[0], dtype="float64")), ("a\n1,00.0\n", dict(na_values=[0])),
                 ("a\n1,00.0\n2,1.5\n", dict(na_values=[0])), ("a\n1,-0\n", dict(na_values=[0])), ("a\n1,0\n", dict(na_values=[0.0])),
                 ("a\n1,\n", dict(keep_default_na=False)), ("a\n1,\n2,\n", dict(keep_default_na=False, dtype="object")),
                 ("a\n1,\n2,True\n", dict(na_values=["True"])), ("a\n1,x\n", dict(na_values=["x"])), ("a\n1,1.0\n", dict(na_values=["1"])),
                 ("a\n1,1\n", dict(na_values=["1.0"])), ("a\n1,1\n", dict(na_values=[1.0], dtype="float64")), ("a\n1,x\n", {})):
    case("dropped field missing %r %r" % (text, kw), lambda: res(text, index_col=False, **kw))
for first, last in (("True", "x"), ("x", "True"), ("True", "x\nNA"), ("True", "False"), ("True", "1")):
    case("blocks bool na %r %r" % (first, last), lambda: tail(io.StringIO(H + first + "\n" + "NA\n" * (B - 1) + last + "\n"), usecols=["c0"]))
for first, rest, last in (("99999999999999999999", "", "3"), ("99999999999999999999", "", "x"), ("-99999999999999999999", "", "3"),
                          ("10000000000000000000", "", "3"), ("10000000000000000000", "5", "3"), ("10000000000000000000", "5", "x")):
    case("dropped field wide int blocks %r %r %r" % (first, rest, last),
         lambda: tail(io.StringIO(H + "1" + "," * W + first + "\n" + ("1" + "," * W + rest + "\n" if rest else "1\n") * (B - 1) + "1" + "," * W + last + "\n"), index_col=False))
# a quoted blank among numbers is text (a chunk's numbers are matched field by field); a boolean index read as object
# and cast by a later positional entry is never a numeric marker's missing value; a dropped field's wide integer warns
# when its last block is all missing
for text in ('a\n1\n2\n" "\n', 'a\n1.5\n2\n" "\n', 'a\n1\n"\t"\n2\n', 'a\n" "\n1\n', 'a\n1\n" "\nNA\n'):
    case("quoted blank %r" % text, lambda: res(text))
for text, kw in (("a,b\nFalse,2\nTrue,3\n", {"dtype": {"a": "object", -2: "int64"}, "na_values": [0]}),
                 ("a,b\nFalse,2\n,3\n", {"dtype": {"a": "object", -2: "float64"}, "na_values": [0]}),
                 ("a,b\nFalse,2\nTRUE,3\n", {"dtype": {"a": "object", -2: "bool"}, "na_values": [0]}),
                 ("a,b\nFalse,2\nTrue,3\n", {"dtype": "object", "na_values": [0]}),
                 ("a,b\n00,2\n1,3\n", {"dtype": "object", "na_values": [0]}),
                 ("a,b\nFalse,2\nTrue,3\n", {"dtype": {-2: "int64"}, "na_values": [0]})):
    case("object bool index na %r %r" % (text, kw), lambda: res(text, index_col=0, **kw))
for first in ("9223372036854775808", "-9223372036854775809", "99999999999999999999999"):
    case("dropped field wide int blocks empty last %r" % first,
         lambda: tail(io.StringIO(H + "1" + "," * W + first + "\n" + "1\n" * (B - 1) + "1" + "," * W + "\n"), index_col=False))
