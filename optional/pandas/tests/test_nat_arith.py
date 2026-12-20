# NaT's arithmetic and comparisons, compared with pandas 3.1 itself: NaT with NaT, Timestamps, datetimes,
# timedeltas and numbers (NaT, or nan for a ratio of durations), Python's TypeError for what NaT doesn't define,
# and numpy's diff of an object array of NaT.  Generic data.
import datetime as dt
import operator as op
import numpy as np
import pandas as pd
from _cases import case

N = pd.NaT
OTHERS = [("NaT", N), ("Timestamp", pd.Timestamp("2024-01-01")), ("datetime", dt.datetime(2024, 1, 1)),
          ("timedelta", dt.timedelta(days=1)), ("int", 1), ("float", 1.5), ("nan", float("nan")), ("bool", True),
          ("str", "x"), ("None", None), ("np.int64", np.int64(2))]


def outcome(f, a, b):
    # (the result, or only the exception's type: Python's own TypeError names a non-builtin type with its module
    # in CPython, by its name alone in Sagebrush)
    try:
        return f(a, b)
    except TypeError:
        return "TypeError"


OPS = [("+", op.add), ("-", op.sub), ("*", op.mul), ("/", op.truediv), ("//", op.floordiv), ("%", op.mod)]
for oname, f in OPS:
    for name, other in OTHERS:
        case("NaT %s %s" % (oname, name), lambda: [outcome(f, N, other), outcome(f, other, N)])
case("message NaT + str", lambda: N + "x")
case("message NaT * str", lambda: N * "x")
case("message NaT % int", lambda: N % 1)
for oname, f in [("==", op.eq), ("!=", op.ne), ("<", op.lt), ("<=", op.le), (">", op.gt), (">=", op.ge)]:
    case("NaT %s" % oname, lambda: [f(N, other) for name, other in OTHERS if name not in ("int", "float", "nan", "bool", "str", "None", "np.int64")]
         + [f(other, N) for name, other in OTHERS if name not in ("int", "float", "nan", "bool", "str", "None", "np.int64")])
    for name, other in [("int", 1), ("str", "x"), ("date", dt.date(2024, 1, 1))]:
        case("NaT %s %s" % (oname, name), lambda: f(N, other))
        case("%s %s NaT" % (name, oname), lambda: f(other, N))
case("NaT unary", lambda: [-N, +N, bool(N)])
case("NaT abs", lambda: abs(N))
case("NaT sum", lambda: sum([N, N], dt.timedelta(0)))
case("diff", lambda: np.diff(np.array([N, N], dtype=object)))
case("diff.times", lambda: [np.diff(np.array([N, pd.Timestamp("2024-01-01")], dtype=object)),
                            np.diff(np.array([pd.Timestamp("2024-01-02"), N], dtype=object))])
