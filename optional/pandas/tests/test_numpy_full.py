# np.full and np.full_like filled with a pandas object: every value as pandas gives it to NumPy, a missing one still missing
import numpy as np
import pandas as pd
from _cases import case

CAT = pd.Categorical
OBJECTS = {
    "text": pd.Series(["a", "b"]),
    "text missing": pd.Series(["a", None]),
    "index": pd.Index(["a", "b"]),
    "category": pd.Series(CAT(["u", "v"])),
    "category missing": pd.Series(CAT(["u", None])),
    "category ints": pd.Series(CAT([1, 2])),
    "objects": pd.Series([1, "x"]),
    "bools missing": pd.Series([True, None]),
    "floats": pd.Series([1.5, None]),
    "frame ints bools": pd.DataFrame({"a": [1, 2], "b": [True, False]}),
    "frame text": pd.DataFrame({"a": ["x", None], "b": [1.5, 2]}),
    "frame category": pd.DataFrame({"c": pd.Series(CAT(["u", None])), "d": [1, 2]}),
    "frame dates": pd.DataFrame({"c": pd.to_datetime(["2020-01-01", None]), "d": [1, 2]}),
    "frame bools": pd.DataFrame({"a": [True, False], "b": [True, True]}),
    "frame repeated": pd.DataFrame([[1, "x"], [2, "y"]], columns=["a", "a"]),
    "frame one row": pd.DataFrame({"a": [1], "b": [True]}),
}


def told(a):
    return a.dtype, a.shape, a.tolist()


for name, x in OBJECTS.items():
    for dtype in (object, "U5", bool):
        case(f"{name} full {dtype}", lambda: told(np.full(x.shape, x, dtype)))
    case(f"{name} full wider", lambda: told(np.full((3,) + x.shape, x, object)))
    case(f"{name} full_like", lambda: told(np.full_like(np.empty(x.shape, object), x)))
for name in ("category ints", "floats", "frame ints bools", "frame bools"):
    x = OBJECTS[name]
    for dtype in (float, "f4", complex):
        case(f"{name} full {dtype}", lambda: told(np.full(x.shape, x, dtype)))
case("missing stays missing", lambda: [pd.isna(np.full(2, OBJECTS[n], object)[1]) for n in ("text missing", "category missing")])
OBJECTS["dates category"] = pd.Series(CAT(pd.to_datetime(["2020-01-01", None])))
OBJECTS["frame int category"] = pd.DataFrame({"c": CAT([1, 2]), "d": [1, 2]})
for name, x in OBJECTS.items():
    case(f"{name} into nothing", lambda: [told(np.full((0,) + x.shape, x, d)) for d in (object, int, "U3")])
case("category ints missing", lambda: [told(np.full(2, pd.Series(CAT([1, None])), d)) for d in (object, "U4", float)])
case("category floats missing", lambda: [told(np.full(2, pd.Series(CAT([1.5, None])), d)) for d in (object, "U4", float)])
case("no rows", lambda: [told(np.full((0, 2), pd.DataFrame({"a": ["x"], "b": [1]}).iloc[:0], d)) for d in (object, int, "U3")])
case("lists are no text", lambda: np.full((2, 2), pd.Series([[1, 2], [3, 4]]), "U12"))


class Table:
    def __array__(self, dtype=None, copy=None):
        raise NotImplementedError("its own")

    def to_numpy(self):
        return np.array([7, 8])


case("another class's own refusal", lambda: np.full(2, Table(), float))
df = pd.DataFrame({"x": [1.5, 2.5, 3.5]})
case("vectorize over an index", lambda: [told(np.vectorize(lambda i: i * 10)(i)) for i in (df.index, df[df.x > 2].index)])
case("vectorize over an index and a column", lambda: told(np.vectorize(lambda i, x: i + x, otypes=[float])(df.index, df.x)))
for name in ("category ints missing", "category floats missing", "dates category", "category missing"):
    s = {"category ints missing": pd.Series(CAT([2, None])), "category floats missing": pd.Series(CAT([2.5, None]))}.get(name)
    s = OBJECTS[name] if s is None else s
    case(f"{name} in a list", lambda: [str(np.array([s], object).tolist()), np.vectorize(lambda x: type(x).__name__, otypes="O")([s]).tolist()])
