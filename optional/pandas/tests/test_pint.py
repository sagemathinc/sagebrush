# Pint's quantities in a Series and a DataFrame (packages/pypi-pint). A Quantity of an array given for a column is the array
# it makes of itself, with Pint's UnitStrippedWarning, as pandas 3.1 gives it. In arithmetic a Series keeps each value's unit
# (an object Series of Quantities); pandas 3.1 without the package pint-pandas strips it there, with that warning, so that
# metres + centimetres are added as bare numbers.
import warnings

import numpy as np
import pandas as pd
import pint

u = pint.UnitRegistry()
Q = u.Quantity
s = pd.Series([1.0, 2.0, 4.0], name="d")
q = Q(np.array([1.0, 2.0, 3.0]), "m")
df = pd.DataFrame({"d": [1.0, 2.0, 4.0], "t": [0.5, 1.0, 1.0]})


def case(text, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            print(text, "->", type(r).__name__)
            print(r)
        except Exception as e:
            print(text, "!", type(e).__name__ + ":", e)
    for x in w:
        print("  warns", x.category.__name__)


def set_item(frame, key, value):
    frame = frame.copy()
    frame[key] = value
    return frame


# a column of a Quantity's array
case("Series(q)", lambda: pd.Series(q))
case("Series(q.m)", lambda: pd.Series(q.magnitude))
case("Series(q, index)", lambda: pd.Series(q, index=["a", "b", "c"]))
case("DataFrame({'a': q})", lambda: pd.DataFrame({"a": q}))
case("df['f'] = q", lambda: set_item(df, "f", q))
case("df['f'] = q.to('cm').m", lambda: set_item(df, "f", q.to("cm").magnitude))
case("df.assign(f=q)", lambda: df.assign(f=q))
case("too short", lambda: set_item(df, "f", q[:2]))
case("two dimensions", lambda: pd.Series(Q(np.ones((2, 2)), "m")))
# values with their units
case("Series(list(q))", lambda: pd.Series(list(q)))
case("df['f'] = one", lambda: set_item(df, "f", Q(3.0, "m")))
print("== arith.array-with-units")
case("s * u.m", lambda: s * u.m)
case("u.m * s", lambda: u.m * s)
case("s * Q", lambda: s * Q(2.0, "m"))
case("Q / s", lambda: Q(2.0, "m") / s)
case("s * q", lambda: s * q)
case("q * s", lambda: q * s)
case("m + cm", lambda: (s * u.m) + (s * u.cm))
case("sum", lambda: (s * u.m).sum())
case("apply", lambda: (s * u.m).apply(lambda x: x.m_as("cm")))
case("columns", lambda: (df["d"] * u.m) / (df["t"] * u.s))
case("s + Q", lambda: s + Q(2.0, "m"))
case("s + q", lambda: s + q)
case("m + s", lambda: (s * u.m) + (s * u.s))
# from a column and back
case("speed", lambda: (Q(df["d"].to_numpy(), "m") / Q(df["t"].to_numpy(), "s")).to("km/hour").round(6))
case("Q(Series)", lambda: Q(s, "m"))
case("a value with a unit into a float column", lambda: s.copy().__setitem__(0, Q(3.0, "m")))
case("dtype", lambda: pd.Series([1.0, 2.0], dtype="pint[m]"))


# any class with an array of its own
class Tape:
    def __array__(self, dtype=None, copy=None):
        return np.array([1, 2, 3], dtype=dtype)

    def __iter__(self):
        return iter([1, 2, 3])


case("Series(Tape())", lambda: pd.Series(Tape()))
case("s * Tape()", lambda: s * Tape())
