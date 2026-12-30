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
# (a list beside objects is the array NumPy makes of it, a uint8 an int)
show("where uint8", lambda: np.where([True, False], [np.uint8(255), 1], F).tolist()[0] + 1)
for m, x in (("[1.5, 2]", [1.5, 2]), ("[1, 2.5]", [1, 2.5]), ("[True, 2]", [True, 2]), ("[1, 1+2j]", [1, 1+2j]), ("(1, 2)", (1, 2)), ("['a', 'b']", ["a", "b"]), ("[None, 1]", [None, 1]), ("[[1], [2]]", [[1], [2]])):
    show("where(%s, F)" % m, lambda: np.where([True, False], x, F))
    show("where(D, %s)" % m, lambda: np.where([True, False], [D, 1], x))
# (one bound a Fraction or a Decimal, the other a number)
for m, x in (("ints", [1, 2, 3]), ("array", np.array([1, 2, 3])), ("floats", [1.5, 2.0, 3.0]), ("a number", 2)):
    for n, lo, hi in (("F, 2", Fraction(3, 2), 2), ("1, D", 1, Decimal("2.5")), ("F, None", Fraction(3, 2), None), ("None, D", None, Decimal("1.5")), ("[F], 2", [Fraction(3, 2)], 2), ("F, 2.5", Fraction(3, 2), 2.5)):
        show("clip(%s, %s)" % (m, n), lambda: np.clip(x, lo, hi))
# (a class with an attribute parent of its own)
class Amount(Decimal): parent = None
class Broken(Decimal):
    def parent(self): raise RuntimeError
for C in (Amount, Broken):
    for op, x in (("negative", (C(3),)), ("add", ([C(3), 1], 1)), ("multiply", (C(3), [1, 2])), ("power", (C(3), 2)), ("power", ([2, D], C(1)))):
        show("%s of %s" % (op, C.__name__), lambda: getattr(np, op)(*x))
# (the real and imaginary parts of objects)
class Part:
    real, imag = "re", "im"
    def __repr__(self): return "Part"
a = np.array([1 + 2j, 3, 2.5, F, D, "x", None, Part()], dtype=object)
show("real", lambda: a.real)
show("imag", lambda: a.imag)
show("np.real, np.imag", lambda: (np.real(a[:2]).tolist(), np.imag(a[:2]).tolist()))
show("not to be written to", lambda: (a.real.flags.writeable, a.imag.flags.writeable))
show("without dimensions", lambda: (np.array(2j, dtype=object).imag, np.array(F, dtype=object).real))
def put(name):
    b = np.array([1, 2], dtype=object)
    setattr(b, name, 5)
for k in ("real", "imag"): show("set " + k, lambda: put(k))
