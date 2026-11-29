# read_csv at its edges, as pandas': repeated header labels never taking a later label's name, usecols=[] with no
# rows, skiprows counting a quoted multi-line record once, an explicit dtype kept with no rows, nrows' admission (an
# integral float is its int, a bool is refused), a quoted empty record kept, a forced int64 or float64 dtype cast
# from the inferred column (with pandas' messages), numeric missing-value markers matching equal floats, and a
# boolean index column with missing labels made float64.
import io
import pandas as pd
from _cases import case


def read(text, **kw):
    return pd.read_csv(io.StringIO(text), **kw)


def shape_dtypes(f):
    return (f.shape, [str(d) for d in f.dtypes.tolist()], f.columns.tolist())


for head in ("a,a,a.1", "a,a,a", "a,a.1,a", "a,a,a.1,a.1", "b,a,a,a.1,a.2"):
    case("header %s" % head, lambda: read(head + "\n" + ",".join(str(i) for i in range(head.count(",") + 1)) + "\n").columns.tolist())
case("header usecols a.1", lambda: read("a,a,a.1\n10,20,30\n", usecols=["a.1"]))

case("usecols empty", lambda: read("a,b\n1,2\n3,4\n", usecols=[]).shape)

case("skiprows after quoted newline", lambda: read('a,b\n1,"x\ny"\n2,z\n', skiprows=[2]))
case("skiprows the quoted record", lambda: read('a,b\n1,"x\ny"\n2,z\n', skiprows=[1]))
case("skiprows later", lambda: read('a,b\n1,"x\ny"\n2,z\n3,w\n', skiprows=[3]))
case("skiprows crlf", lambda: read('a,b\r\n1,"x\r\ny"\r\n2,z\r\n', skiprows=[2]))

case("empty int64", lambda: shape_dtypes(read("a\n", dtype="int64")))
case("empty dict", lambda: shape_dtypes(read("a,b\n", dtype={"a": "float64", "b": "bool"})))
case("empty nrows 0", lambda: shape_dtypes(read("a\n1\n", nrows=0, dtype="int64")))
case("empty str", lambda: shape_dtypes(read("a\n", dtype="str")))
case("empty names", lambda: shape_dtypes(read("", names=["x"], dtype="int64")))
case("empty no dtype", lambda: shape_dtypes(read("a\n")))

for n in (True, False, 1.0, 2.0, 1.5, 0, 1, -1, float("inf")):
    case("nrows %r" % (n,), lambda: read("a\n1\n2\n", nrows=n)["a"].tolist())

case("quoted empty record", lambda: read('a\n""\n1\n', keep_default_na=False))
case("quoted empty record, default NA", lambda: read('a\n""\n1\n'))
case("blank line", lambda: read("a\n\n1\n"))
case("quoted empty header", lambda: read('""\n1\n'))

for text, dt in (("1_000", "float64"), ("1.0", "int64"), ("TRUE", "float64"), ("1_000", "int64"), (" 1", "int64"),
                 ("1e3", "int64"), ("True", "int64"), ("1.5", "int64"), ("true", "float64"), ("x", "int64"),
                 ("18446744073709551615", "float64"), ("18446744073709551615", "int64"), ("NA", "float64"),
                 ("NA", "int64"), ("1\nNA", "int64"), ("TRUE\nNA", "float64"), ("TRUE\nNA", "int64"),
                 ("1.5\nx", "float64"), ("1e400", "float64"), ("9223372036854775808", "int64"), ("1e19", "int64"),
                 ("1\n2.5", "int64"), ("-0", "float64"), ("-0\n1", "float64"), ("True\nFalse", "int64"),
                 ("-9223372036854775809", "int64"), ("-9223372036854775809", "float64"), ("TRUE\nx", "float64"),
                 ("1\nTRUE", "float64"), ("007", "float64"), ("1.0\n2", "int64")):
    case("dtype %s %r" % (dt, text), lambda: read("a\n%s\n" % text, dtype=dt)["a"].tolist())

case("na_values 0 and -0", lambda: read("a\n-0\n1.5\n", na_values=["0"])["a"].tolist())
case("na_values 0 and 0.0", lambda: read("a\n0.0\n1.5\n", na_values=["0"])["a"].tolist())
case("na_values 0, ints", lambda: read("a\n-0\n1\n", na_values=["0"])["a"].tolist())
case("na_values 1.5 and 1.50", lambda: read("a\n1.50\n2\n", na_values=["1.5"])["a"].tolist())
case("na_values 0, forced float64", lambda: read("a\n0\n1\n", na_values=["0"], dtype="float64")["a"].tolist())

case("bool index with missing", lambda: read("a,b\nTrue,x\n,y\n", index_col=0).index)
case("bool index", lambda: read("a,b\nTrue,x\nFalse,y\n", index_col=0).index)
case("int index with missing", lambda: read("a,b\n1,x\n,y\n", index_col=0).index)


# na_values as pandas matches them: a column of integers (and missing values) by text alone, where '-0' is 0.0 and a
# float marker contributes its integer's text (and int()'s: [1.5] makes '1' missing); a column with a float's text by
# value too, where '-0' is -0.0
def zeros(v):
    return ["-0.0" if x == 0 and str(x).startswith("-") else x for x in v]


for text in ("0\n-0\n1", "-0\n0", "0\n-0", "NA\n-0\n1", "1\nNA\n-0", "0\n-0\n0.0\n-0.0\n0e5\n1", "-0\n0.5",
             "-0\nNA\n0.5", "-0\n1\n0.5"):
    for nv in ([0], ["0"], [0.0], ["-0"], [1], [True], [1.5], ["1e0"]):
        case("na_values %r on %r" % (nv, text), lambda: zeros(read("a\n%s\n" % text, na_values=nv)["a"].tolist()))
case("na_values padded text", lambda: read("a\n 0\n1\n", na_values=[0])["a"].tolist())
case("forced float64, -0 before NA", lambda: zeros(read("a\n0\n-0\nNA\n", dtype="float64")["a"].tolist()))
case("forced float64, -0 before a float", lambda: zeros(read("a\n-0\n1\n0.5\n", dtype="float64")["a"].tolist()))
case("forced int64 past uint64", lambda: read("a\n18446744073709551616\n", dtype="int64"))

# pandas 3.1's mangle_dupe_names: the named columns before the unnamed, so a generated 'Unnamed: i' never takes an
# existing label; and a dict dtype's entry for a label is its renamed copies' too
for head in (",Unnamed: 0", ",Unnamed: 0,Unnamed: 0", "Unnamed: 1,", "a,,a,Unnamed: 1", ",,Unnamed: 1,Unnamed: 0.1",
             "a,a,a.1,a.2,a", "x.1,x,x,x.1", "Unnamed: 0,", ",a,Unnamed: 0.1,Unnamed: 0"):
    case("header %s" % head, lambda: read(head + "\n" + ",".join(str(i) for i in range(head.count(",") + 1)) + "\n").columns.tolist())
case("usecols beside an unnamed column", lambda: read(",Unnamed: 0\n1,2\n", usecols=["Unnamed: 0"]))
for d in ({"a": "float64"}, {"a.1": "float64"}, {"a": "float64", "a.2": "str"}):
    case("dtype %r on a,a,a.1" % (d,), lambda: shape_dtypes(read("a,a,a.1\n1,2,3\n", dtype=d)))
case("dtype for an unnamed column", lambda: shape_dtypes(read(",x\n1,2\n", dtype={"Unnamed: 0": "float64"})))

# int64's endpoints from a float's text
for text in ("-9223372036854775808.0", "-9.223372036854776e18", "-9223372036854775808\n1.0", "9.223372036854776e18",
             "-9223372036854777856.0"):
    case("dtype int64 %r" % text, lambda: read("a\n%s\n" % text, dtype="int64")["a"].tolist())

# a boolean's float isn't matched by a numeric marker; a forced int64 of integers and missing values refuses the
# missing ones, of a float's text refuses a value matched by a marker; an integer outside int64 after missing values
for text in ("true", "False", "TRUE\nfalse", "-0.0", "-0.0\n1", "0\n0.5", "1e0\n2", "1.5\nNA", "1\nNA"):
    for nv in (None, [0], [1], ["1.0"]):
        for dt in ("float64", "int64"):
            case("forced %s %r na_values %r" % (dt, text, nv),
                 lambda: zeros(read("a\n%s\n" % text, dtype=dt, **({} if nv is None else {"na_values": nv}))["a"].tolist()))
for text in ("1\nNA\n18446744073709551615", "1\nNA\n-9223372036854775809", "NA\n1\n18446744073709551615",
             "1\nNA\n18446744073709551615\n1.5", "1\n2\nNA\n9223372036854775808\nx", "1.0\nNA\n18446744073709551615"):
    for dt in ("float64", "int64"):
        case("wide %r %s" % (text, dt), lambda: read("a\n%s\n" % text, dtype=dt)["a"].tolist())
# (with no dtype: pandas' str or object column, refused here, test_unsupported.py; a float's text first makes floats)
case("wide after a float", lambda: read("a\n1.0\nNA\n18446744073709551615\n")["a"].tolist())

# a dict dtype carried to a renamed column only when rows are read: pandas' frame of no rows doesn't carry it
for text, kw in (("a,a\n", {}), ("a,a\n1,2\n", {"nrows": 0}), ("a,a,a.1\n", {}), (",Unnamed: 0\n", {}), ("a,a\n1,2\n", {})):
    for d in ({"a": "float64"}, {"a": "str"}, {"Unnamed: 0": "float64"}):
        case("dtype %r on %r %r" % (d, text, kw), lambda: shape_dtypes(read(text, dtype=d, **kw)))
