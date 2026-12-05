# pandas.to_numeric, compared with pandas 3.1.0: scalars, lists, tuples, numpy arrays, Series and Index; how strings
# parse (whitespace, exponents, infinities, empty and invalid ones), None, NaN, bools and mixed ints and floats; the
# result's type and dtype; errors='raise' (pandas' message, with the position) and 'coerce'; each downcast; and
# DataFrame.apply(pd.to_numeric, errors='coerce') on frames read with read_csv and read_excel (index_col=0).
# Refused cases (ints outside int64, complex values, dtype_backend) are in test_unsupported.py.
import io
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
