# An Index or a Series compared with arrays of every dtype and of two dimensions, the keys index[key] takes, and ufuncs
# with an index: values, dtypes, shapes, names and the types of the errors, as pandas 3.1.0.
import numpy as np
import pandas as pd

O = object
i, d = pd.Index([1, 2]), pd.to_datetime(["2024-01-01", "2024-01-02"])
s, r = pd.Series([1, 2], name="v"), pd.RangeIndex(2)
named, empty = pd.Index([1, 2], name="n"), pd.DatetimeIndex([])
LEFT = {"i": i, "f": pd.Index([1.5, np.nan]), "f32": pd.Index([1.5, .1], dtype="float32"), "b": pd.Index([True, False]), "d": d,
        "st": pd.Index(["a", "b"]), "ob": pd.Index(["a", 1], dtype=O), "r": r, "s": s, "sf": pd.Series([1.5, np.nan], name="w"),
        "sd": pd.Series(d, name="d"), "ss": pd.Series(["a", "b"]), "so": pd.Series(["a", 1], dtype=O)}
RIGHT = """np.array(["x", "y"]) | np.array(["2024-01-01", "a"]) | np.array([1, "a"], dtype=O) | np.array([None, 2.5], dtype=O)
np.array([True, False]) | np.array([1.5, 1]) | np.array([.1, .1]) | np.array(["x", None], dtype=O) | np.array([pd.NaT, 2], dtype=O)
np.array([1, 3], dtype="uint64") | np.array([1, 3], dtype="int8") | np.array([1, 3], dtype="float32") | np.array([1, 3j])
np.array([[1], [2]]) | np.array([[1.5, 1], [2, 3]]) | np.array([[1, 2]]) | np.zeros((2, 1, 2)) | np.array([["x", "a"], ["b", "c"]])
np.array([["2024-01-01"], ["2024-01-02"]]) | np.array([[1], [2]], dtype=O) | np.array([[d[0], d[1]], [d[1], pd.NaT]], dtype=O)
np.array([d[0], d[1]], dtype=O) | np.array([1, 2, 3]) | np.array([], dtype=O) | [1, "a"] | [None, 3] | (1, 2)
pd.Index([None, 3], dtype=O) | pd.Index([1, "a"], dtype=O) | pd.Index([1, 2], name="v") | pd.Index(["a", "b"])
pd.Series([None, 3], dtype=O) | pd.Series([1, 2], name="v") | pd.Series([1, 2]) | pd.Series(["a", "b"])"""
KEYS = """[] | [True] | [True, False] | [True, False, True] | [np.bool_(True), False] | [True, None] | [None, True] | [False, None] | [True, np.nan]
[None, None] | [True, 0] | [1, None] | [1, "a"] | ["a", "b"] | [1, 0] | [-1] | [5] | [np.int64(1)] | [pd.NaT, True]
np.array([True, False]) | np.array([True]) | np.array([], dtype=bool) | np.array([], dtype=int) | np.array([1, 0], dtype="uint8")
np.array([True, False], dtype=O) | np.array([True, None], dtype=O) | np.array([None, None], dtype=O) | np.array([1, 0], dtype=O)
np.array(["a", "b"]) | np.array(["a", "b"], dtype=O) | np.array([], dtype=O) | np.array(0) | np.array(True)
pd.Series([True, False]) | pd.Series([True, False], index=[1, 0]) | pd.Series([], dtype=bool) | pd.Series([True, False], dtype=O)
pd.Series([True, None], dtype=O) | pd.Series([1, 0], dtype=O) | pd.Series([1, 0]) | pd.Series([], dtype=float) | pd.Series([True])
pd.Index([True, False]) | pd.Index([True, False], dtype=O) | pd.Index([], dtype=bool) | pd.Index([]) | pd.Index(["a", "b"])
True | False | np.bool_(True) | None | 1.0 | np.float64(1) | "a" | ... | 5 | -3 | np.int8(-1) | range(2)"""
CASES = """i < pd.Index([None, 3], dtype=O) | np.array([None, 3], dtype=O) > i | np.array([[1], [2]]) == i | np.array([[1], [2]]) < i
empty < np.array([], dtype=O) | empty < np.array([], dtype=str) | empty < [] | empty == np.array([]) | np.array([], dtype=O) > empty
pd.Series(empty) < np.array([], dtype=O) | pd.Series(empty) < np.array([], dtype=str) | pd.Series(empty) < np.array([])
pd.Series([np.int64(1)], dtype=O) == (1,) | pd.Series([np.int64(1)], dtype=O) == (1, 2) | pd.Series([np.float64(1.5)], dtype=O) < (2,)
pd.Series([np.int64(1), 2], dtype=O) != (1,) | pd.Index([np.int64(1), "a"], dtype=O) == (1, 2) | pd.Series([1], dtype=O) == (1,)
pd.Index([1]) == (1, 2) | pd.Index([1]) < range(3) | i == () | i == (1, "a") | i == (1, 2, 3) | pd.Series([1, 2], name="q") == s
np.add(i, s) | np.add(s, i) | np.add(named, s) | np.multiply(pd.Index([1, 2], name="v"), s) | np.subtract(i, s) | np.maximum(i, s)
np.logaddexp(i, s) | np.maximum(s, pd.Series([2, 1], name="z")) | np.add(i, s, out=np.zeros(2, int)) | np.less(i, s, out=np.zeros(2, bool))
np.add(pd.Index(["a", "b"]), pd.Series(["c", "d"])) | np.add(i, pd.DataFrame([[1, 2]])) | np.add(pd.DataFrame([[1, 2]]), i)
np.equal(i, pd.DataFrame([[1, 2]])) | np.equal(pd.DataFrame([[1, 2]]), i) | np.less(i, pd.DataFrame([[1, 3], [5, 0]]))
np.greater(i, pd.DataFrame([[1, 3], [5, 0]])) | np.equal(i, 1, out=np.zeros(2, bool)) | np.equal(i, 1, out=i) | np.add(s, i, out=i)
np.equal(i, s) | np.less(s, named) | np.equal(i, i) | np.less([1, 3], i) | np.greater(3, i) | np.equal(i, "a") | np.equal(i, None)
np.equal(i, np.array([[1], [2]])) | np.equal.outer(i, i) | np.add(i, 1) | np.add(1, named) | np.add(named, i) | np.add(named, named)
np.sin(named) | np.isnan(pd.Index([1., np.nan])) | np.negative(r) | np.add.reduce(i) | np.add.accumulate(named) | np.multiply.outer(i, i)
np.add(i, np.array([[1], [2]])) | np.logical_not(pd.Index([True, False])) | np.sin(i, out=np.zeros(2)) | np.sum(i) | np.where(i > 1, i, 0)
np.add(r, 1) | np.subtract(1, pd.RangeIndex(0, 8, 2, name="q")) | np.multiply(pd.RangeIndex(4), -2) | np.multiply(r, 0) | np.add(r, r)
np.absolute(pd.RangeIndex(-3, 0)) | np.absolute(pd.RangeIndex(-1, 2)) | np.positive(r) | np.add(r, 1.5) | np.add(r, True) | np.sqrt(r)"""


def text(x):
    if isinstance(x, pd.DataFrame):
        return "DataFrame %s %s" % (x.values.tolist(), list(x.columns))
    if isinstance(x, pd.Series):
        return "Series %s %s name=%s %s" % (x.tolist(), x.dtype, x.name, x.index.tolist())
    if isinstance(x, pd.Index):
        return "%s %s %s name=%s" % (type(x).__name__, x.tolist(), x.dtype, x.name)
    if isinstance(x, np.ndarray):
        return "%s %s %s" % (x.shape, x.dtype, x.tolist())
    return "%s %s" % (type(x).__name__, x)


def show(source):
    try:
        return text(eval(source))
    except (TypeError, ValueError, IndexError) as e:
        return next(c.__name__ for c in (TypeError, ValueError, IndexError) if isinstance(e, c))


def split(block):
    return [x.strip() for line in block.split("\n") for x in line.split(" | ")]


for name, x in LEFT.items():
    print("== " + name)
    for right in split(RIGHT):
        if name in ("st", "ss") and "[[" in right or "zeros" in right and name in ("st", "ss", "d", "sd"):
            continue  # (pandas refuses strings with a 2-D array)
        if name[0] == "s" and right in ('(1, "a")', "(1, 2)"):
            continue  # (a Series warns of a tuple)
        # (the order of complex numbers is NumPy's: numpy-tests has it)
        ops = ("==", "!=") if "3j" in right else ("==", "!=", "<", ">=")
        print(right, "->", " | ".join(show("LEFT[%r] %s %s" % (name, op, right)) for op in ops))
print("== keys")
for name in ("i", "d", "st", "ob", "r"):
    for key in split(KEYS):
        print("%s[%s] -> %s" % (name, key, show("LEFT[%r][%s]" % (name, key))))
print("== cases")
for source in split(CASES):
    print(source, "->", show(source))
print("== messages")
for source in ("i[np.array([], dtype=bool)]", "i[[True]]", "d[[True]]", "i[np.array([1.])]", "d[[1.]]", "i[[1.]]", "i[True]", "i[1.0]", "i[5]",
               "i[np.array([True, None], dtype=O)]", "d[[1, None]]", "np.equal(i, 1, out=i)", "i == np.array([1])", "s == np.array([1])",
               "s == np.array([[1], [2]])", "i < np.array(['a', 'b'])", "d < np.array([1, 2])", "i < np.array([1, None], dtype=O)",
               "pd.Index(['a', 1], dtype=O) == np.array([[1], [2]])", "d == np.array([['a'], ['b']], dtype=O)"):
    try:
        eval(source)
    except Exception as e:
        print(source, "->", type(e).__name__, e)
