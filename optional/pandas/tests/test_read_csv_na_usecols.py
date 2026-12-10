# read_csv's missing-value markers, usecols and skiprows, as pandas 3.1.0's C parser:
# - a marker adds its str, a bytes marker its UTF-8 text, and (for a number, or a text Python's float() reads) its
#   float's str: na_values=["1.50"] makes the text "1.5" missing in any column, ["1_0.5"] makes 10.5 missing in a float
#   column; a scalar marker or an array of them too;
# - an integer outside int64 followed only by negative floats' texts keeps the column's texts (pandas' uint64 parse
#   gives up at the sign), so no marker of a float matches there, and a forced int64 overflows;
# - usecols as a callable of the labels, a pandas Index or a numpy array (an empty float one refused); skiprows as a
#   callable of the record's number.
import io
import warnings

import numpy as np
import pandas as pd
from _cases import case


def rc(text, **kw):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        d = pd.read_csv(io.StringIO(text), **kw)
    return (d.shape, [(str(c), str(d[c].dtype), d[c].tolist()) for c in d.columns], d.index.tolist(),
            ["%s: %s" % (x.category.__name__, x.message) for x in w if x.category is not RuntimeWarning])


K = dict(keep_default_na=False)

# --- markers that are numbers ------------------------------------------------------------------------------------------
case("float-marker-str", lambda: rc("a\n1.5\n", na_values=["1.50"], dtype="str", **K))
case("float-marker-str-text", lambda: rc("a\n1.5\nx\n", na_values=["1.50"], dtype="str", **K))
case("float-marker-inferred-str", lambda: rc("a\n1.5\nx\n", na_values=["1.50"], **K))
case("float-marker-float", lambda: rc("a\n1.5\n2\n", na_values=["1.50"], **K))
case("float-marker-object", lambda: rc("a\n1.5\nx\n", na_values=["1.50"], dtype=object, **K))
case("float-marker-exponent-text", lambda: rc("a\n1.5e0\n", na_values=["1.5"], dtype="str", **K))
case("float-marker-space-text", lambda: rc("a\n 1.5\n", na_values=["1.5"], dtype="str", **K))
case("float-marker-integral", lambda: rc("a\n1\n", na_values=["1.0"], dtype="str", **K))
case("int-marker-float-text", lambda: rc("a\n1.0\nx\n", na_values=["1"], dtype="str", **K))
case("infinity-marker-text", lambda: rc("a\ninf\nx\n", na_values=["Infinity"], dtype="str", **K))
case("nan-marker-text", lambda: rc("a\nnan\nx\n", na_values=["NaN"], dtype="str", **K))
case("float-marker-dict-dtype", lambda: rc("a,b\n1.5,1.5\n", na_values=["1.50"], dtype={"a": "str"}, **K))
case("float-marker-default-na", lambda: rc("a\n1.5\nx\n", na_values=["1.50"], dtype="str"))
case("underscore-marker", lambda: rc("a\n10.5\n", na_values=["1_0.5"], **K))
case("underscore-marker-str", lambda: rc("a\n10.5\n", na_values=["1_0.5"], dtype=str, **K))
case("underscore-text", lambda: rc("a\n1_0.5\n10.5\n", na_values=["10.5"], **K))
case("space-marker", lambda: rc("a\n1.5\n", na_values=[" 1.5"], **K))
case("spaces-marker", lambda: rc("a\n2.5\n1\n", na_values=["  2.5  "], **K))
case("hex-marker", lambda: rc("a\n1.5\n", na_values=["0x1p0"], **K))
case("exponent-marker", lambda: rc("a\n1\n", na_values=["1e0"], **K))
case("exponent-marker-str", lambda: rc("a\n1\n", na_values=["1e0"], dtype=str, **K))
case("python-float-marker", lambda: rc("a\n1.5\n", na_values=[1.50], **K))
case("big-marker-text", lambda: rc("a\n1e16\nx\n", na_values=["10000000000000000"], **K))
case("exponent-marker-text", lambda: rc("a\n1e+16\nx\n", na_values=["1e16"], **K))
case("infinity-marker-float", lambda: rc("a\ninf\n1\n", na_values=["Infinity"], **K))
case("negative-infinity-marker", lambda: rc("a\n-inf\n1\n", na_values=["-inf"], **K))
case("float-marker-index", lambda: rc("a,b\n2.5,x\n1,y\n", na_values=["2.5"], index_col=0, **K))
case("float-marker-index-text", lambda: rc("a,b\n2.50,x\n1,y\n", na_values=["2.5"], index_col=0, **K))
case("float-marker-two-columns", lambda: rc("a,b\nx2.5,2.5\n", na_values=["2.50"], dtype=str, **K))
case("plain-marker-control", lambda: rc("a\n1.5\nzz\n", na_values=["zz"], **K))

# --- bytes markers -----------------------------------------------------------------------------------------------------
case("bytes-marker", lambda: rc("a\nNA\nzz\n", na_values=[b"zz"], **K))
case("bytes-marker-scalar", lambda: rc("a\nNA\nzz\n", na_values=b"zz", **K))
case("bytes-marker-repr-text", lambda: rc("a\nNA\nb'zz'\n", na_values=[b"zz"], **K))
case("bytes-number-marker", lambda: rc("a\n1\n2\n", na_values=[b"1"], **K))
case("bytes-marker-default-na", lambda: rc("a\nNA\nzz\n", na_values=[b"zz"]))
case("bytes-utf8-marker", lambda: rc("a\n\xe9\nzz\n", na_values=["\xe9".encode()], **K))
case("bytes-and-str-markers", lambda: rc("a\nNA\nzz\n", na_values=[b"zz", "NA"], **K))

# --- scalar and array markers ------------------------------------------------------------------------------------------
case("int-scalar-marker", lambda: rc("a\n1\n", na_values=1, **K))
case("array-marker", lambda: rc("a\n1\n", na_values=np.array([1]), **K))
case("float-scalar-marker", lambda: rc("a\n1.5\n2\n", na_values=1.5, **K))
case("numpy-int-marker", lambda: rc("a\n1\nx\n", na_values=np.int64(1), **K))
case("bool-scalar-marker", lambda: rc("a\nTrue\nx\n", na_values=True, **K))
case("str-array-marker", lambda: rc("a\n1\nx\n", na_values=np.array(["x"]), **K))

# --- integers outside int64 ---------------------------------------------------------------------------------------------
low, below, top = "-9223372036854775808", "-9223372036854775809", "9223372036854775808"
case("below-int64-negative-float-marker", lambda: rc("a\n%s\n-9223372036854775807.0\n" % below, na_values=[low], **K))
case("below-int64-negative-float", lambda: rc("a\n%s\n-9223372036854775807.0\n" % below, **K))
case("below-int64-negative-float-int64", lambda: rc("a\n%s\n-9223372036854775807.0\n" % below, na_values=[low], dtype="int64", **K))
case("above-int64-negative-float", lambda: rc("a\n%s\n-1.5\n" % top))
case("above-int64-negative-float-int64", lambda: rc("a\n%s\n-1.5\n" % top, dtype="int64"))
case("above-int64-negative-zero", lambda: rc("a\n%s\n-0.0\n" % top))
case("above-int64-negative-exponent", lambda: rc("a\n%s\n-1e3\n" % top))
case("above-int64-negative-then-positive", lambda: rc("a\n%s\n-1.5\n1.5\n" % top))
case("above-int64-positive-then-negative", lambda: rc("a\n%s\n1.5\n-1.5\n" % top))
case("above-int64-positive-float", lambda: rc("a\n%s\n1.5\n" % top))
case("above-int64-positive-float-marker", lambda: rc("a\n%s\n1.5\n" % top, na_values=[top], **K))
case("negative-float-first", lambda: rc("a\n-1.5\n%s\n" % top))
case("below-int64-negative-float-first", lambda: rc("a\n-1.0\n%s\n" % below))
case("below-int64-positive-float-marker", lambda: rc("a\n%s\n-9223372036854775808.0\n1.5\n" % below, na_values=[low], **K))
case("below-int64-float-column-marker", lambda: rc("a\n-9223372036854775808.0\n1.5\n", na_values=[low], **K))

# --- an index made missing by a numeric marker, cast to int64 ---------------------------------------------------------
case("index-marker-int64", lambda: rc("a\n-0\n", na_values="0", index_col=0, dtype={"a": "int64"}))
case("index-marker-int64-two", lambda: rc("a,b\n-0,1\n", na_values="0", index_col=0, dtype={"a": "int64"}))
case("index-text-na-int64", lambda: rc("a,b\nNA,1\n", index_col=0, dtype={"a": "int64"}))
case("index-text-marker-int64", lambda: rc("a,b\n0,1\n", index_col=0, na_values=["0"], dtype={"a": "int64"}))
case("index-marker-float-int64", lambda: rc("a,b\n-0,1\n2.5,2\n", index_col=0, na_values=["0"], dtype={"a": "int64"}))

# --- callable usecols ---------------------------------------------------------------------------------------------------
case("usecols-callable-mangled", lambda: rc("a,a\n1,2\n", usecols=lambda c: c == "a.1"))
case("usecols-callable-two", lambda: rc("a,b,c\n1,2,3\n", usecols=lambda c: c in ("c", "a")))
case("usecols-callable-none", lambda: rc("a,b\n1,2\n", usecols=lambda c: False))
case("usecols-callable-index-col", lambda: rc("a,b\n1,2\n", usecols=lambda c: c == "b", index_col=0))
case("usecols-callable-builtin", lambda: rc("a,b\n1,2\n", usecols=str.isupper))
case("usecols-callable-nrows", lambda: rc("a,b\n1,2\n3,4\n", usecols=lambda c: c == "b", nrows=1))
case("usecols-callable-names", lambda: rc("1,2\n3,4\n", names=["x", "y"], usecols=lambda c: c == "y"))
case("usecols-callable-names-no-header", lambda: rc("1,2\n3,4\n", header=None, names=["x", "y"], usecols=lambda c: c == "y"))
case("usecols-callable-dtype", lambda: rc("a,b\n1,2\n", usecols=lambda c: c == "b", dtype={"b": "float64"}))
case("usecols-callable-raises", lambda: rc("a,b\n1,2\n", usecols=lambda c: 1 / 0))

# --- callable skiprows --------------------------------------------------------------------------------------------------
case("skiprows-callable-only-row", lambda: rc("a\n1\n", skiprows=lambda i: i == 1))
case("skiprows-callable-odd", lambda: rc("a\n1\n2\n3\n", skiprows=lambda i: i % 2 == 1))
case("skiprows-callable-header", lambda: rc("x\na\n1\n", skiprows=lambda i: i == 0))
case("skiprows-callable-blank", lambda: rc("a\n1\n\n2\n", skiprows=lambda i: i == 2))
case("skiprows-callable-no-header", lambda: rc("a\n1\n2\n", skiprows=lambda i: i > 0, header=None))
case("skiprows-callable-quoted", lambda: rc("a\n\"1\n2\"\n3\n", skiprows=lambda i: i == 2))
case("skiprows-callable-nrows", lambda: rc("a\n1\n2\n", skiprows=lambda i: i == 1, nrows=1))
case("skiprows-callable-raises", lambda: rc("a\n1\n2\n", skiprows=lambda i: 1 / 0))
case("skiprows-callable-truthy", lambda: rc("a\n1\n2\n", skiprows=lambda i: [i] if i == 1 else []))
case("skiprows-callable-long", lambda: rc("a\n" + "".join("%d\n" % i for i in range(5000)), skiprows=lambda i: i % 1000 != 1)[1])

# --- usecols as an Index or an array --------------------------------------------------------------------------------------
case("usecols-empty-int-index", lambda: rc("a\n", usecols=pd.Index([], dtype="int64")))
case("usecols-label-index", lambda: rc("a,b\n1,2\n", usecols=pd.Index(["b"])))
case("usecols-position-index", lambda: rc("a,b\n1,2\n", usecols=pd.Index([1])))
case("usecols-empty-float-index", lambda: rc("a\n", usecols=pd.Index([], dtype="float64")))
case("usecols-empty-object-index", lambda: rc("a\n", usecols=pd.Index([], dtype="object")))
case("usecols-empty-float-array", lambda: rc("a\n", usecols=np.array([])))
case("usecols-int-array", lambda: rc("a,b\n1,2\n", usecols=np.array([1])))
case("usecols-str-array", lambda: rc("a,b\n1,2\n", usecols=np.array(["b"])))
case("usecols-empty-int-array", lambda: rc("a\n", usecols=np.array([], dtype=int)))
case("usecols-float-array", lambda: rc("a\n", usecols=np.array([1.0])))
case("usecols-empty-list-control", lambda: rc("a\n1\n", usecols=[]))
