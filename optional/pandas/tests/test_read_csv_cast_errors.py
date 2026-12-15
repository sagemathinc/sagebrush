# read_csv's forced integer casts, a missing index_col label with no rows, and
# usecols by label with an implicit index column, as pandas 3.1.0: the error's
# class, module and message, and the warnings raised before it.
import io
import warnings
import pandas as pd


def run(label, text, **kw):
    print("== " + label)
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            df = pd.read_csv(io.StringIO(text), **kw)
            print(repr(df))
            print("index:", repr(df.index))
            print("dtypes:", [str(d) for d in df.dtypes])
        except Exception as e:
            print("!! %s.%s: %s" % (type(e).__module__, type(e).__name__, e))
        for w in ws:
            print("warning: %s: %s" % (w.category.__name__, w.message))


# a forced int64 over floats: numpy's cast warning first when a value is missing,
# infinite or outside int64; none for a fraction alone
run("int64-negative-zero-marker", "x\n-0.0\n", dtype="int64", na_values=[0])
run("int64-negative-zero-marker-per-column", "x\n-0.0\n", dtype={"x": "int64"}, na_values=[0])
run("int64-fraction-then-marker", "x\n0.5\n-0.0\n", dtype="int64", na_values=[0])
run("int64-inf", "x\ninf\n", dtype="int64")
run("int64-minus-inf-after-float", "x\n1.0\n-inf\n", dtype={"x": "int64"})
run("int64-fraction-then-nan", "x\n1.5\nnan\n", dtype="int64")
run("int64-float-then-nan", "x\n2.0\nnan\n", dtype="int64")
run("int64-too-big", "x\n1e300\n", dtype="int64")
run("int64-past-int64", "x\n9.3e18\n", dtype="int64")
run("int64-below-int64", "x\n-9.3e18\n", dtype="int64")
run("int64-fraction-only", "x\n1.5\n", dtype="int64")
run("int64-in-range", "x\n9.2e18\n", dtype="int64")
run("int64-integer-text-nan", "x\nnan\n", dtype="int64")
run("int64-integer-marker", "x\n0.0\n", dtype="int64", na_values=[0])
run("int64-index-by-label-inf", "a,b\ninf,true\n", index_col="a", dtype={"a": "int64"})

# an infinite label cast to int64 by an index position: pandas' IntCastingNaNError
for labels in (["inf"], ["-inf"], ["inf", "0"], ["inf", "0.0"], ["inf", "1.5"]):
    text = "a,b\n" + "".join(v + ",true\n" for v in labels)
    run("index-int64-%s" % "-".join(labels), text, index_col=0, dtype={-2: "int64"})
    run("index-int64-%s-object-column" % "-".join(labels), text, index_col=0, dtype={"a": "object", -2: "int64"})

# a missing index_col label: pandas' TypeError with no rows, its ValueError with rows
run("index-col-missing-header-only", "a,b\n", index_col="c")
run("index-col-missing-nrows-0", "a,b\n1,2\n", index_col="c", nrows=0)
run("index-col-missing-skiprows", "a,b\n1,2\n", index_col="c", skiprows=[1])
run("index-col-missing-usecols", "a,b\n", index_col="c", usecols=["a"])
run("index-col-missing-usecols-empty", "a,b\n", index_col="c", usecols=[])
run("index-col-missing-dtype", "a,b\n", index_col="c", dtype="int64")
run("index-col-missing-unnamed", "a,\n", index_col="c")
run("index-col-missing-rows", "a,b\n1,2\n", index_col="c")

# usecols by label with an implicit index column (rows one field wider than the
# header): the first field is the index, each label its field after it
T = "a,b\n2,3,4\n5,6,7\n"
run("usecols-implicit-a", T, usecols=["a"])
run("usecols-implicit-b", T, usecols=["b"])
run("usecols-implicit-a-index-col-0", T, usecols=["a"], index_col=0)
run("usecols-implicit-dtype-str", T, usecols=["a"], dtype=str)
run("usecols-implicit-dtype-label", T, usecols=["a"], dtype={"a": "float64"})
run("usecols-implicit-dtype-position", T, usecols=["a"], dtype={0: "str"})
run("usecols-implicit-short-row", "a,b\n2,3,4\n5,6\n", usecols=["b"])
run("usecols-implicit-long-row", "a,b\n2,3,4\n5,6,7,8\n", usecols=["b"])
run("usecols-implicit-two-of-three", "a,b,c\n2,3,4,5\n", usecols=["a", "c"])
run("usecols-implicit-three-rows", "a,b,c\n2,3,4,5\n5,6,7,8\n9,1,1,1\n", usecols=["a", "c"])
run("usecols-implicit-strings", "a,b\nx,y,z\n", usecols=["b"])
run("usecols-implicit-float-index", "a,b,c\n1.5,3,4,5\n", usecols=["a"])
run("usecols-implicit-nrows-1", T, usecols=["a"], nrows=1)
run("usecols-implicit-missing-label", T, usecols=["c"])
