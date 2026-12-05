# pandas.to_numeric, compared with pandas 3.1.0: scalars, lists, tuples, numpy arrays, Series and Index; how strings
# parse (whitespace, exponents, infinities, empty and invalid ones), None, NaN, bools and mixed ints and floats; the
# result's type and dtype; errors='raise' (pandas' message, with the position) and 'coerce'; each downcast; and
# DataFrame.apply(pd.to_numeric, errors='coerce') on frames read with read_csv and read_excel (index_col=0).
# Refused cases (ints outside int64, complex values, dtype_backend) are in test_unsupported.py.
import io
import math
import warnings
import numpy as np
import pandas as pd
from _cases import case, dtypes
from _xlsx import workbook


def typed(v):
    """The value and its type: an array's dtype, a Series' or Index's own repr."""
    if isinstance(v, np.ndarray):
        return (repr(v), str(v.dtype))
    if isinstance(v, (pd.Series, pd.DataFrame, pd.Index)):
        return v
    return (repr(v), type(v).__name__)


tn = pd.to_numeric

# scalars: a number comes back as it is; a string, None or bytes as a numpy scalar
scalars = ["1", " 1.5 ", "1e3", "1E5", "", "abc", None, True, False, 7, 2.5, np.nan, np.int64(3), np.float32(1.5),
           np.bool_(True), "nan", "NaN", "inf", "-inf", "+Infinity", "INF", "1,000", "0x10", "1_000", "+3", "-0", "-0.0",
           ".5", "5.", "1e400", "1e-400", "  ", "\t2\n", "1.0", "True", "None", "NA", "1 2", "0001", "-1", b"12", b"",
           "١", "\xa01", "- 1", "1e", "e5", ".", "+.5", " inf", "inf ", "1.5.2", 1j, 2 ** 70]
for x in scalars:
    case("scalar %r" % (x,), lambda: typed(tn(x)))
    case("scalar coerce %r" % (x,), lambda: typed(tn(x, errors="coerce")))
case("scalar NaT", lambda: typed(tn(pd.NaT)))
case("scalar NaT coerce", lambda: typed(tn(pd.NaT, errors="coerce")))

# lists, tuples and ranges give numpy arrays
lists = [
    ["1", "2", "3"], ["1", "2.5", "3"], [" 1.5 ", "2"], ["1", "", "3"], ["1", "abc", "3"], ["abc", "1"], ["1", None, "3"],
    ["1", np.nan, "3"], [True, False], [True, "1"], [True, 2], [True, None], [True, 2.5], [1, 2, 3], [1, 2.5], [1, None],
    [None], [None, None], [], ["", ""], ["", 1], ["nan", "1"], ["inf", "-1"], ["1", 2, 3.5], ["1e3", "2"], [b"1", b"2"],
    [np.int8(1), np.int16(2)], [np.float32(1.5), 1], ["1.5e-3", "-2E+2"], ["-0.0", "0"], ["0.1", "0.30000000000000004"],
    ["12345678901234567", "1.5"], [pd.NaT, 1], [[], 1], [{}, "2"], [np.nan, True, False], ["", True], [np.nan, "x"],
    ["9007199254740992", "-9007199254740992"], ["1.7976931348623157e308", "4.9e-324", "1e309"],
]
for v in lists:
    case("list %r" % (v,), lambda: typed(tn(v)))
    case("list coerce %r" % (v,), lambda: typed(tn(v, errors="coerce")))
case("tuple", lambda: typed(tn(("1", "2"))))
case("range", lambda: typed(tn(range(3))))
case("dict", lambda: typed(tn({"a": 1})))
case("set", lambda: typed(tn({1})))

# numpy arrays: a numeric one is returned as it is (the same object); a string array is parsed
a = np.array([1, 2, 3])
case("array same object", lambda: tn(a) is a)
case("array float", lambda: typed(tn(np.array([1.5, np.nan]))))
case("array bool", lambda: typed(tn(np.array([True, False]))))
case("array int8", lambda: typed(tn(np.array([1, 2], dtype=np.int8))))
case("array float32", lambda: typed(tn(np.array([1, 2], dtype=np.float32))))
case("array 0-d", lambda: typed(tn(np.array(5))))
case("array str", lambda: typed(tn(np.array(["1", "2.5"]))))
case("array str int", lambda: typed(tn(np.array(["10", "-2"]))))
case("array str invalid", lambda: typed(tn(np.array(["1", "abc"]))))
case("array str coerce", lambda: typed(tn(np.array(["1", "abc"]), errors="coerce")))
case("array 0-d str", lambda: typed(tn(np.array("5"))))
case("array 2-d", lambda: typed(tn(np.zeros((2, 2)))))

# Series keep their index and name; object and str columns are parsed, numeric ones keep their dtype
for v in [["1", "2", "3"], ["1", "2.5", None], [" 4 ", "", "x"], ["1e3", "-inf"], ["a", "b"], [], ["7", "8"]]:
    s = pd.Series(v, index=["r%d" % i for i in range(len(v))], name="col", dtype=object if not v else None)
    case("series %r" % (v,), lambda: typed(tn(s)))
    case("series coerce %r" % (v,), lambda: typed(tn(s, errors="coerce")))
so = pd.Series([1, "2", 3.5, None, True], name="mixed")
case("series object", lambda: typed(tn(so)))
case("series object dtype", lambda: str(tn(so).dtype))
si = pd.Series([3, 1, 2], index=[10, 20, 30])
case("series int", lambda: typed(tn(si)))
case("series int is a copy", lambda: tn(si) is si)
case("series float", lambda: typed(tn(pd.Series([1.5, np.nan]))))
case("series bool", lambda: typed(tn(pd.Series([True, False]))))
case("series float32", lambda: typed(tn(pd.Series([1.5, 2.0]).astype("float32"))))
case("series int8", lambda: typed(tn(pd.Series([1, -2]).astype("int8"))))
case("series datetime", lambda: typed(tn(pd.to_datetime(pd.Series(["2020-01-01", None, "1969-12-31 23:59:59"])))))
case("series category str", lambda: typed(tn(pd.Series(["1", "2", "1"], dtype="category"))))
case("series category float", lambda: typed(tn(pd.Series([1.5, None], dtype="category"))))
case("series category coerce", lambda: typed(tn(pd.Series(["a", "1"], dtype="category"), errors="coerce")))
case("series invalid position", lambda: typed(tn(pd.Series(["1", "2", "x y"], index=[5, 6, 7]))))
case("series empty str", lambda: typed(tn(pd.Series([], dtype="str"))))

# Index
case("index str", lambda: typed(tn(pd.Index(["1", "2"], name="q"))))
case("index coerce", lambda: typed(tn(pd.Index(["1", "x"]), errors="coerce")))
case("index float", lambda: typed(tn(pd.Index([1.5, 2.0]))))
case("index range", lambda: typed(tn(pd.RangeIndex(3))))
case("index bool", lambda: typed(tn(pd.Index([True, False]))))

# the arguments
case("errors ignore", lambda: typed(tn("a", errors="ignore")))
case("errors bad", lambda: typed(tn("a", errors="xx")))
case("downcast bad", lambda: typed(tn("1", downcast="xx")))
case("downcast bad first", lambda: typed(tn("1", errors="xx", downcast="yy")))
case("dtype_backend bad", lambda: typed(tn(["1"], dtype_backend="xx")))
case("frame", lambda: typed(tn(pd.DataFrame({"a": [1]}))))

# downcast: the smallest dtype that holds the values (an integer within 1e-8 of each float, a float32 within 5e-4)
for d in ["integer", "signed", "unsigned", "float"]:
    for v in [[1, 2], [-1, 2], [300, 1], [-40000, 1], [2 ** 31, 1], [2 ** 40, 1], [1.0, 2.0], [1.5, 2.0], [1.000000001],
              [1.00000001], [0.999999999], [1.0, np.nan], [np.inf], [1e10], [3.4e39], [0.1, 0.2], [1.00001], [16777217],
              [True, False], [], ["1", "2"], ["1.5", "x"], [127.0, -128.0], [255.0], [-0.0], [1e-9], [-1e-9], [128.5],
              [123456789.0], [1000.0001], [16777216.5], [-1, np.nan], [1e300], [65535, 0], [65536, -1]]:
        case("downcast %s %r" % (d, v), lambda: typed(tn(v, downcast=d, errors="coerce")))
    case("downcast %s scalar str" % d, lambda: typed(tn("1", downcast=d)))
    case("downcast %s scalar number" % d, lambda: typed(tn(1, downcast=d)))
    case("downcast %s series" % d, lambda: typed(tn(pd.Series(["1", "2"], index=["a", "b"], name="z"), downcast=d)))
    case("downcast %s series float32" % d, lambda: typed(tn(pd.Series([1.0, 2.0]).astype("float32"), downcast=d)))
    case("downcast %s series int8" % d, lambda: typed(tn(pd.Series([1, 2]).astype("int8"), downcast=d)))
    case("downcast %s series uint16" % d, lambda: typed(tn(pd.Series([1, 300]).astype("uint16"), downcast=d)))
    case("downcast %s array uint8" % d, lambda: typed(tn(np.array([1, 2], dtype=np.uint8), downcast=d)))
    case("downcast %s array uint32" % d, lambda: typed(tn(np.array([1, 2 ** 31], dtype=np.uint32), downcast=d)))
    # (unsigned gives a datetime column uint64, and float an Index float32: test_unsupported.py)
    if d != "unsigned":
        case("downcast %s datetime" % d, lambda: typed(tn(pd.to_datetime(pd.Series(["2020-01-01"])), downcast=d)))
    if d != "float":
        case("downcast %s index" % d, lambda: typed(tn(pd.Index([1.5, 2.0]), downcast=d)))

# DataFrame.apply(pd.to_numeric, ...) column by column: the keyword arguments go to the function, and the frame keeps
# its index (with its name), its columns' labels and their name
csv = "id,count,score,ratio,flag,note\nr1,1,x,1.5,,a\nr2,2,3,,True,\nr3,3,4.5,2,False,7\n"
df = pd.read_csv(io.StringIO(csv), index_col=0)
case("csv frame", lambda: (dtypes(df), df))
case("csv apply coerce", lambda: (dtypes(df.apply(tn, errors="coerce")), df.apply(tn, errors="coerce")))
case("csv apply coerce index", lambda: df.apply(tn, errors="coerce").index)
case("csv apply coerce columns", lambda: df.apply(tn, errors="coerce").columns)
case("csv apply raise", lambda: df.apply(tn))
case("csv apply downcast", lambda: (dtypes(df.apply(tn, errors="coerce", downcast="float")),
                                    df.apply(tn, errors="coerce", downcast="float")))
case("csv apply args", lambda: dtypes(df.apply(tn, args=("coerce",))))
case("csv apply then mean", lambda: df.apply(tn, errors="coerce").mean())
case("csv untouched", lambda: dtypes(df))
spaced = "k,a,b\n1, 2 ,3.5\n2,-,1e2\n3, ,7\n"
case("csv spaced", lambda: (dtypes(pd.read_csv(io.StringIO(spaced), index_col=0).apply(tn, errors="coerce")),
                            pd.read_csv(io.StringIO(spaced), index_col=0).apply(tn, errors="coerce")))
dup = pd.DataFrame([["1", "2"], ["x", "4"]], columns=["a", "a"])
case("apply repeated labels", lambda: (dtypes(dup.apply(tn, errors="coerce")), dup.apply(tn, errors="coerce")))
named = pd.DataFrame({"a": ["1", "2"], "b": ["3.5", None]})
named.columns.name = "cols"
case("apply columns name", lambda: named.apply(tn))
case("apply empty", lambda: dtypes(pd.DataFrame({"a": ["1"]}).iloc[:0].apply(tn, errors="coerce")))
sheet = [["name", "w", "h", "c"], ["p", 1.5, "2", "n/a"], ["q", "", 3, 4], ["r", 2, "x", True]]
xl = pd.read_excel(io.BytesIO(workbook([("S", sheet)])), index_col=0)
case("excel frame", lambda: (dtypes(xl), xl))
case("excel apply coerce", lambda: (dtypes(xl.apply(tn, errors="coerce")), xl.apply(tn, errors="coerce")))
case("excel apply coerce index", lambda: xl.apply(tn, errors="coerce").index)

# an integer past 2**53 within int64: a scalar is np.int64 (np.uint64 with downcast='unsigned'), and downcast='float'
# gives float32 or float64 (an int64 array of one is refused: test_unsupported.py)
big = "9007199254740993"
for d in [None, "integer", "signed", "unsigned", "float"]:
    case("big scalar %s" % d, lambda: typed(tn(big, downcast=d)))
    case("big scalar negative %s" % d, lambda: typed(tn("-" + big, downcast=d)))
for v in [[big], [big, "1"], ["9223372036854775807"], ["-9223372036854775808", "2"], [2 ** 62 + 1], ["123456789012345678"],
          [big, "x"]]:
    case("big list float %r" % (v,), lambda: typed(tn(v, downcast="float", errors="coerce")))
case("big list float64", lambda: typed(tn([big, 1.5])))
case("big series float", lambda: typed(tn(pd.Series([big, "1"], index=["a", "b"], name="z"), downcast="float")))

# an Index of a smaller dtype keeps it, and a downcast Index takes the smaller dtype
case("index int8", lambda: typed(tn(pd.Index([1, 2]).astype("int8"))))
case("index float32", lambda: typed(tn(pd.Index([1.0, 2.5]).astype("float32"))))
case("index uint16 signed", lambda: typed(tn(pd.Index([1, 300]).astype("uint16"), downcast="signed")))
case("index int8 integer", lambda: typed(tn(pd.Index([1, 2]).astype("int8"), downcast="integer")))
for d in ["integer", "signed", "unsigned", "float"]:
    case("index int %s" % d, lambda: typed(tn(pd.Index([1, 2], name="n"), downcast=d)))
    case("index float %s" % d, lambda: typed(tn(pd.Index([1.5, 2.0]), downcast=d)))
    case("index str %s" % d, lambda: typed(tn(pd.Index(["1", "70000"], name="s"), downcast=d)))
    case("index bool empty %s" % d, lambda: typed(tn(pd.Index([], dtype=bool), downcast=d)))
    case("series bool empty %s" % d, lambda: typed(tn(pd.Series([], dtype=bool), downcast=d)))

# a float goes to an integer dtype only when every value is >= its min and < its max + 1 before truncation
for v in [[-128.000000009], [-127.999999991], [-32768.000000009], [-2147483648.000000009], [127.000000009],
          [127.999999999], [255.000000009], [-0.000000009], [32767.5], [-129.0, 1.000000009], [2.0 ** 60], [-2.0 ** 63]]:
    for d in ["integer", "signed", "unsigned"]:
        case("downcast bound %s %r" % (d, v), lambda: typed(tn(v, downcast=d)))
case("downcast bound series", lambda: typed(tn(pd.Series([-128.000000009, 1.0]), downcast="integer")))

# numpy arrays: an empty bool array goes to int8 or uint8; a complex one to float32 or float64 when within the
# tolerance of its real part (an empty one to any candidate), else it stays complex
for arr in [np.array([], dtype=bool), np.array([True, False]), np.array([1 + 0j]), np.array([1 + 1j]), np.array([1.5 + 0j, 2]),
            np.array([], dtype=complex), np.array([1 + 1e-9j]), np.array([1 + 1e-6j]), np.array([1e300 + 0j]),
            np.array([np.inf + 0j, np.nan + 0j]), np.array([np.nan + 1j]), np.array([np.inf + 1j]),
            np.array([1 + 0j], dtype=np.complex64), np.array([0.1 + 0j], dtype=np.complex64)]:
    for d in ["integer", "signed", "unsigned", "float"]:
        case("array downcast %s %r %s" % (d, arr.tolist(), arr.dtype), lambda: typed(tn(arr, downcast=d)))

# an integer string of more than 4300 digits: CPython's ValueError with the position, or NaN with errors='coerce'
long_int = "0" * 4500 + "1"
for v in [long_int, "-" + "0" * 4300 + "1", " " + "0" * 4300 + " ", "0" * 4500 + "1.5", "0" * 4500 + "1e2", long_int.encode()]:
    case("long int %d" % len(v), lambda: typed(tn(v)))
    case("long int coerce %d" % len(v), lambda: typed(tn(v, errors="coerce")))
case("long int list", lambda: typed(tn(["1", long_int])))
case("long int list coerce", lambda: typed(tn(["1", long_int], errors="coerce")))
case("long int list coerce integer", lambda: typed(tn(["1", long_int], errors="coerce", downcast="integer")))
case("long int series", lambda: typed(tn(pd.Series(["1", long_int], dtype=object))))

# a string with a lone surrogate: pandas' TypeError, or NaN with errors='coerce'
for v in ["\udcff", "1\udcff", " inf\ud800", ["1", "\udcff"], ["x", "\udcff"], ["\udcff", "x"]]:
    case("surrogate %r" % (v,), lambda: typed(tn(v)))
    case("surrogate coerce %r" % (v,), lambda: typed(tn(v, errors="coerce")))
case("surrogate series", lambda: typed(tn(pd.Series(["1", "\udcff"], dtype=object))))
case("surrogate array", lambda: typed(tn(np.array(["1", "\udcff"]))))


class _Empty:
    def __len__(self):
        return 0


# a value with a length of 0 is missing; a list of only empty sequences is 2-D to numpy, of sequences of different
# lengths 1-D
_e, _mv = _Empty(), memoryview(b"")
for v in [[range(0), 1], [bytearray(), 1], [_mv, 1], [pd.Series([], dtype=float), 1], [np.array([]), 1],
          [pd.Index([]), 1], [pd.DataFrame(), 1], [_e, 1], [range(5, 5), "2"], [range(2), 1], [bytearray(b"1"), 1],
          [range(0)], [bytearray()], [[], []], [(), range(0), bytearray(), np.array([])], [[], {}], ([], 1),
          ["", range(0), "x"], ["x", range(0)], [range(0), range(1)], [range(1), range(0)], [(), range(2)],
          [bytearray(), bytearray(b"1")]]:
    label = repr(v).replace(repr(_e), "_Empty()").replace(repr(_mv), "memoryview(b'')")
    case("empty %s" % label, lambda: typed(tn(v)))
    case("empty coerce %s" % label, lambda: typed(tn(v, errors="coerce")))
case("empty series", lambda: typed(tn(pd.Series([range(0), "1"], dtype=object))))

# DataFrame.apply with a func returning Series: the frame's labels kept only when the result's index is the frame's
# (the same name, dtype and labels), else the results aligned as before
fi = pd.DataFrame({"a": [1.5, 2.5], "b": [3, 4]}, index=pd.Index([1, 2], name="input"))
fb = pd.DataFrame({"a": [1.5, 2.5]}, index=pd.Index([1, 0], name="input"))
fo = pd.DataFrame({"a": [1.5, 2.5]}, index=pd.Index([np.array([1, 2]), np.array([3, 4])], dtype=object))
fn = pd.DataFrame({"a": ["1", "2"]}, index=pd.Index([np.nan, 1.0], name="f"))
ft = pd.DataFrame({"a": ["1", "2"]}, index=pd.to_datetime(["2020-01-01", "2020-01-02"]))


def frame(f):
    r = f()
    return (r, r.index, r.columns, dtypes(r))


case("apply index renamed", lambda: frame(lambda: fi.apply(lambda s: pd.Series(s.tolist(), index=s.index.copy(name="returned")))))
case("apply index float", lambda: frame(lambda: fi.apply(lambda s: pd.Series(s.tolist(), index=s.index.astype("float64")))))
case("apply index bool", lambda: frame(lambda: fb.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([True, False], name="input")))))
case("apply index equal", lambda: frame(lambda: fi.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([1, 2], name="input")))))
case("apply index unnamed", lambda: frame(lambda: fi.apply(lambda s: pd.Series(s.tolist(), index=[1, 2]))))
case("apply array labels other", lambda: frame(lambda: fo.apply(lambda s: pd.Series(s.tolist(), index=[10, 20]))))
case("apply array labels same", lambda: frame(lambda: fo.apply(lambda s: s * 2)))
case("apply nan labels", lambda: frame(lambda: fn.apply(tn)))
case("apply datetime labels", lambda: frame(lambda: ft.apply(tn)))


# a float label's or name's sign: -0.0 isn't the frame's 0.0, so the func's index is kept
fz = pd.DataFrame({"a": [1.5, 2.5]}, index=pd.Index([0.0, 1.0], name=0.0))
fm = pd.DataFrame({"a": [1.5, 2.5]}, index=pd.Index([-0.0, 1.0], name=-0.0))


def signs(r):
    return (frame(lambda: r), [math.copysign(1.0, x) for x in r.index], math.copysign(1.0, r.index.name))


case("apply signed zero both", lambda: signs(fz.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([-0.0, 1.0], name=-0.0)))))
case("apply signed zero label", lambda: signs(fz.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([-0.0, 1.0], name=0.0)))))
case("apply signed zero name", lambda: signs(fz.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([0.0, 1.0], name=-0.0)))))
case("apply signed zero positive", lambda: signs(fm.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([0.0, 1.0], name=0.0)))))
case("apply signed zero same", lambda: signs(fm.apply(tn)))


# repeated column labels: every column kept, whether or not each result's index is the frame's
fd = pd.DataFrame([[1, 2], [3, 4]], index=[0.0, 1.0], columns=["a", "a"])
fd3 = pd.DataFrame([[1, 2, 5], [3, 4, 6]], columns=pd.Index(["a", "b", "a"], name="c"))


def zero_by_column(s):
    return pd.Series(s.tolist(), index=[-0.0 if s.iloc[0] == 2 else 0.0, 1.0])


case("apply repeated labels signed zero", lambda: (frame(lambda: fd.apply(zero_by_column)),
                                                    [math.copysign(1.0, x) for x in fd.apply(zero_by_column).index]))
case("apply repeated labels same", lambda: frame(lambda: fd.apply(lambda s: s * 2)))
case("apply repeated labels to_numeric", lambda: frame(lambda: fd.apply(tn)))
case("apply repeated labels other", lambda: frame(lambda: fd.apply(lambda s: pd.Series(s.tolist(), index=[5, 6]))))
case("apply repeated labels one other", lambda: frame(lambda: fd.apply(lambda s: pd.Series(s.tolist(), index=[0.0, 2.0] if s.iloc[0] == 2 else [0.0, 1.0]))))
case("apply repeated labels one renamed", lambda: frame(lambda: fd.apply(lambda s: pd.Series(s.tolist(), index=pd.Index([0.0, 1.0], name="r" if s.iloc[0] == 2 else None)))))
case("apply repeated labels three other", lambda: frame(lambda: fd3.apply(lambda s: pd.Series(s.tolist(), index=[9, 8]))))
case("apply repeated labels three same", lambda: frame(lambda: fd3.apply(lambda s: s - 1)))


# a func that changes the frame: the result's labels are the frame's before the first call; with axis=0 each column
# is read from the frame as it is then (one the func removed is pandas' IndexError), with axis=1 the rows are the
# frame's before the first call
# (the labels shown by value: the names a row gets, and the index of the frame built from a column read before and
# one read after a row was dropped, differ from pandas' in type alone, as they do for an unchanged frame)
def changing(change, result, axis=0):
    df = pd.DataFrame([[1, 2], [3, 4]], columns=["a", "b"])
    seen = []

    def f(s):
        seen.append(str(s.name))
        if len(seen) == 1:
            change(df)
        return result(s)
    try:
        r = df.apply(f, axis=axis)
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    extra = None
    if isinstance(r, pd.DataFrame):
        try:
            r["extra"]
            extra = "extra found"
        except KeyError:
            extra = "KeyError"
        r = (r, r.index.tolist(), r.columns, dtypes(r))
    return (r, extra, seen, df.columns, df.index)


def add_column(df):
    df["extra"] = [5, 6]


def delete_column(df):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        df.drop(columns="b", inplace=True)


def rename_columns(df):
    df.columns = ["x", "y"]


def replace_column(df):
    df["b"] = [10, 20]


def set_cell(df):
    df.iloc[1, 0] = 100


def rename_index(df):
    df.index = [7, 8]


def delete_row(df):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        df.drop(index=1, inplace=True)


def other(s):
    return pd.Series(s.tolist(), index=[9, 8])


def total(s):
    return s.sum()


for name, change in [("add column", add_column), ("delete column", delete_column), ("rename columns", rename_columns),
                     ("replace column", replace_column), ("set cell", set_cell), ("rename index", rename_index),
                     ("delete row", delete_row)]:
    case("apply changing frame %s other" % name, lambda: changing(change, other))
    case("apply changing frame %s same" % name, lambda: changing(change, lambda s: s * 1))
    case("apply changing frame %s sum" % name, lambda: changing(change, total))
    case("apply changing frame %s axis=1" % name, lambda: changing(change, total, axis=1))
