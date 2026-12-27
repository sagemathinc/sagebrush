# a Decimal or a Fraction, alone or in a list, is an object to a ufunc's arithmetic, to an array's operator beside a list
# and to np.where: its own operators, never its nearest double
import numpy as np
from decimal import Decimal
from fractions import Fraction
D, F = Decimal("9007199254740993"), Fraction(1, 3)
class Both:
    def __float__(self): return 3.0
    def __add__(self, other): return "add"
    __radd__ = __add__
def show(name, f):
    try:
        r = f()
        print(name, repr(r.tolist()) if isinstance(r, np.ndarray) else repr(r), getattr(r, "dtype", type(r).__name__))
    except Exception as e:
        print(name, "TypeError" if isinstance(e, TypeError) else type(e).__name__)
ONES = {"int": 2, "ints": [1, 2], "array": np.array([1, 2]), "bools": [True, False], "floats": np.array([1.5, 2.5]), "f8": np.float64(1.5), "i8": np.int64(2),
        "D": D, "Ds": [D, 1], "F": F, "Fs": [[F], [2]], "both": Both()}
for op in ("add", "subtract", "multiply", "true_divide", "maximum", "minimum", "fmax", "fmin", "logical_and", "logical_or"):
    f = getattr(np, op)
    for m, x in ONES.items():
        for n, y in ONES.items():
            if (op == "add" or "both" not in (m, n)) and any(k in ("D", "Ds", "F", "Fs", "both") for k in (m, n)):
                show("%s(%s, %s)" % (op, m, n), lambda: f(x, y))
for op in ("negative", "absolute", "floor", "ceil", "logical_not"):
    for n in ("D", "F", "Ds", "Fs"):
        show("%s(%s)" % (op, n), lambda: getattr(np, op)(ONES[n]))
a = np.array([1, 2])
for n in ("Ds", "Fs"):
    y = ONES[n]
    for name, f in (("+", lambda: a + y), ("r+", lambda: y + a), ("-", lambda: a - y), ("r*", lambda: y * a), ("/", lambda: a / y)):
        show("array %s %s" % (name, n), f)
show("where", lambda: np.where([True, False], D, 1))
show("where list", lambda: np.where([True, False], [1, 2], [F, D]))
