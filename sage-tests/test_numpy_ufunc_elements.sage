# The steps after a ufunc whose answer holds Sage's exact numbers: np.sin(np.multiply(t, pi)) and the other functions of one
# argument, by the numbers' own methods; and real numbers and intervals having the functions NumPy asks them for. The
# answers in test_numpy_ufunc_elements.out are printed by Sage 10.10; what we answer otherwise is in
# test_numpy_ufunc_elements.deviations.md.
import warnings
import numpy as np
from decimal import Decimal
from fractions import Fraction
warnings.simplefilter("ignore")
def show(name, f):
    try:
        r = f()
        t = "%s %s" % ([str(x) for x in r.ravel()], r.dtype) if isinstance(r, np.ndarray) else str(r)
    except Exception as e:
        t = type(e).__name__
    print(name, "->", t)
def values(name, f):
    # (symbolic answers by their type and value: 2^(1/4) and sqrt(sqrt(2)) are the same number)
    def text(x):
        if not isinstance(x, type(pi)): return str(x)
        z = complex(x)
        return "~%.10f%s" % (z.real + 0.0r, "" if abs(z.imag) < 1e-12 else "%+.10fj" % z.imag)
    show(name, lambda: "%s %s" % ([text(x) for x in f().ravel()], f().dtype))
t = np.array([0.0r, 0.5r, 1.0r])
n = np.array([1, 2, 3])
b = 2^63
g = GF(5)(4)

print("# a function of one argument of an array that a ufunc made of an exact number")
F = "sin cos tan arcsin arccos arctan sinh cosh tanh arcsinh arccosh arctanh exp log sqrt square absolute negative conjugate sign".split()
for name, a in (("pi", pi), ("sqrt(2)", sqrt(2)), ("e", e), ("RealField(100)(2)", RealField(100)(2)), ("RIF(1, 2)", RIF(1, 2)), ("RIF(1/3)", RIF(1/3))):
    for step, r in (("add(n, %s)", np.add(n, a)), ("multiply(n, %s)", np.multiply(n, a)), ("true_divide(1, [%s, 2])", np.true_divide(1, [a, 2]))):
        for f in F:
            if not (f == "exp" and step[0] == "t" or f == "sqrt" and "RIF" in name or f in ("arccos", "arctanh") and step[0] != "t"):
                values("%s(%s)" % (f, step % name), lambda: getattr(np, f)(r))
show("sin(add(n, pi))", lambda: np.sin(np.add(n, pi)))
show("cosh(multiply(n, sqrt(2)))", lambda: np.cosh(np.multiply(n, sqrt(2))))
values("sin(multiply(t, pi))", lambda: np.sin(np.multiply(t, pi)))
values("tan(multiply(t, pi))", lambda: np.tan(np.multiply(t, pi)))
values("cos(sin(multiply(t, pi))) + 1", lambda: np.cos(np.sin(np.multiply(t, pi))) + 1)
values("arctan2(multiply(n, pi), n)", lambda: np.arctan2(np.multiply(n, pi), n))
show("sum of sin(multiply(n, sqrt(2)))", lambda: np.sin(np.multiply(n, sqrt(2))).sum())
show("arccos of complex doubles", lambda: [complex(z).real.__round__(int(12)) for z in np.arccos(np.array([CDF(1, 2), CDF(1/2)], dtype=object))])
show("log of a complex 0", lambda: np.log(np.array([CDF(0), CDF(1)], dtype=object)))
for f in ("exp2", "expm1", "log1p", "log2", "log10"):
    show("%s of 200 bits" % f, lambda: getattr(np, f)(np.multiply(n, RealField(200)(2))))
show("log10 of an interval", lambda: np.log10(np.multiply(n, RIF(1, 2))))
show("positive of complex doubles", lambda: np.positive(np.array([CDF(1, 2)], dtype=object)))
show("floor_divide of algebraic numbers", lambda: np.floor_divide(np.multiply(n, AA(2).sqrt()), 2))
show("floor_divide of sqrt(2) in QQbar", lambda: np.floor_divide(np.add(n, QQbar(2).sqrt()), 2))
for name, a in (("pi", pi), ("AA(2).sqrt()", AA(2).sqrt())):
    show("real(multiply(n, %s))" % name, lambda: np.real(np.multiply(n, a)))
    show("imag(multiply(n, %s))" % name, lambda: np.imag(np.multiply(n, a)))
show("real and imag of rationals", lambda: (np.array([1/2, b, 3], dtype=object).real.tolist(), np.array([1/2, b, 3], dtype=object).imag.tolist()))
for x in ("half", "seventh"):
    q = {"half": 1/2, "seventh": 1/7}[x]
    for f in ("sin", "arctan", "cosh"):
        show("%s([%s, 1])" % (f, x), lambda: getattr(np, f)([q, 1]).dtype)

print("# the same functions of intervals")
for f in F[:14]:
    for v in ((1, 2), (-1, 1), (3, 4), (0, 0), (-1/2, 3/4), (6, 7), (-3, 5), (1, 1), (0,)):
        if v != (1, 1) or f not in ("log", "arccosh"): show("RIF%s.%s()" % (v, f), lambda: getattr(RIF(*v), f)().str(style="brackets"))
show("sin of all numbers", lambda: RIF(-infinity, infinity).sin())
show("arctan below 0", lambda: RIF(-infinity, 0).arctan().str(style="brackets"))
show("abs(RIF(-3, 1))", lambda: abs(RIF(-3, 1)).endpoints())
show("RIF(8).log(2)", lambda: RIF(8).log(2))

print("# where: a list beside objects is the array NumPy makes of it")
show("where(True, uint8, Fraction)", lambda: np.where(True, [np.uint8(255)], Fraction(int(1), int(2)))[0] + 1)
show("where([True, False], [1.5, 2], Fractions)", lambda: np.where([True, False], [1.5r, 2r], [Fraction(int(1), int(2)), 3r]))
show("where([False, True], [1.5, 2], Decimal)", lambda: [type(x).__name__ for x in np.where([False, True], [int(1), 2.5r], Decimal("1"))])
show("where(..., [1, 2], [g, 3])", lambda: np.where([False, True], [1, 2], [g, 3]))

print("# clip with one bound a Fraction or a Decimal")
one, two = int(1), int(2)
show("clip(n, Fraction, 2)", lambda: np.clip(n, Fraction(int(3), two), two))
show("clip(n, 1, Decimal)", lambda: np.clip(n, one, Decimal("2.5")))
show("clip([1, 2, 3], Decimal, 2)", lambda: np.clip([one, two, int(3)], Decimal("1.5"), two))

print("# linspace of Sage integers past int64, with a dtype")
for y in ("b + 2", "1", "b - 1", "-b"):
    for d in ("float", "np.float32", "np.uint64", "int")[:2 if y == "b - 1" else 4]:
        show("linspace(b, %s, 3, dtype=%s)" % (y, d), lambda: np.linspace(b, {"b + 2": b + 2, "1": 1, "b - 1": b - 1, "-b": -b}[y], 3, dtype={"float": float, "np.float32": np.float32, "np.uint64": np.uint64, "int": int}[d]))
show("linspace(QQ(b), 1/2, 3, dtype=np.uint64)", lambda: np.linspace(QQ(b), 1/2, 3, dtype=np.uint64))
show("a sample of linspace(2^70, 2^70 + 2, 3)", lambda: np.linspace(2^70, 2^70 + 2, 3)[1] - 2^70)
show("true_divide([g, 1], 3)", lambda: (np.true_divide([g, 1], 3)[1] + 10^16) - 10^16)

print("# an exponent mod n is the integer it stands for; a number NumPy converts has no such power")
for x in ("g", "[pi, 1]", "2", "[2, 3]", "1/2", "b", "[b, 2]", "QQ(b)", "[QQ(b), 2]"):
    X = {"QQ(b)": QQ(b), "[QQ(b), 2]": [QQ(b), 2], "g": g, "[pi, 1]": [pi, 1], "2": 2, "[2, 3]": [2, 3], "1/2": 1/2, "b": b, "[b, 2]": [b, 2]}[x]
    show("power(%s, g)" % x, lambda: np.power(X, g))
    show("power(%s, [Mod(3, 7), 1])" % x, lambda: np.power(X, [Mod(3, 7), 1]))
    show("power(%s, array)" % x, lambda: np.power(X, np.array([g, g])))
    show("power(%s, a part of an array)" % x, lambda: np.power(X, np.array([g, 2, 3])[1:]))

print("# a reciprocal of 0 under errstate")
def under(state, f):
    with np.errstate(divide=state): return f()
show("raise", lambda: under("raise", lambda: np.reciprocal([QQ(0)])))
show("raise, dtype=int", lambda: under("raise", lambda: np.reciprocal([QQ(1), QQ(0)], dtype=int)))

print("# somebody's own class with an attribute parent")
class Amount(Decimal): parent = None
class Broken(Decimal):
    def parent(self): raise RuntimeError
for C in (Amount, Broken):
    show("negative([%s])" % C.__name__, lambda: np.negative([C("3")]))
    show("add([%s], 1)" % C.__name__, lambda: np.add([C("3"), one], one))
    show("positive(%s)" % C.__name__, lambda: np.multiply(C("3"), [one, two]))
