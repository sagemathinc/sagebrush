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

print("# the logarithm of an interval to a base: the quotient of two logarithms, both rounded outward")
for x, r in ((4/3, "4/3"), (6/5, "6/5"), (3, "3"), (1/2, "1/2"), (7/11, "7/11"), (2, "2"), (10, "10")):
    for k in (-3, 1, 2, 5):
        for p in (5, 24, 53, 100):
            F = RealIntervalField(p); y = x^k
            show("%s in the logarithms of (%s)^%s to its base, %s bits" % (k, r, k, p), lambda: [k in F(min(1, y), max(1, y)).log(x), k in F(y).log(x), k in F(min(y, y*x), max(y, y*x)).log(x), k/2 in F(min(1, y), max(1, y)).log(x^2)])
def brackets(name, f): show(name, lambda: f().str(style="brackets"))
for name, f in (("RIF(1, 16/9).log(4/3)", lambda: RIF(1, 16/9).log(4/3)), ("RIF(1, 36/25).log(6/5)", lambda: RIF(1, 36/25).log(6/5)), ("RIF(9).log(3)", lambda: RIF(9).log(3)), ("RIF(8).log(2)", lambda: RIF(8).log(2)), ("RIF(100).log(RR(10))", lambda: RIF(100).log(RR(10))),
        ("RIF(8).log(1/2)", lambda: RIF(8).log(1/2)), ("RIF(2, 3).log(pi)", lambda: RIF(2, 3).log(pi)), ("RIF(2, 3).log(RIF(2, 3))", lambda: RIF(2, 3).log(RIF(2, 3))), ("RIF(0, 1).log(3)", lambda: RIF(0, 1).log(3)), ("RIF(0, 1).log(1/3)", lambda: RIF(0, 1).log(1/3)),
        ("RIF(1, infinity).log(1/3)", lambda: RIF(1, infinity).log(1/3)), ("RIF(1/2, 1).log()", lambda: RIF(1/2, 1).log()), ("RIF(1).log10()", lambda: RIF(1).log10()), ("RIF(-1, 2).log(3)", lambda: RIF(-1, 2).log(3))):
    brackets(name, f)
for m in "sin cos tan arcsin arctan sinh cosh exp2 log abs".split():
    brackets("NaN, " + m, lambda: getattr(RIF("NaN"), m)())

print("# // and % beside a float: a real number's floor and remainder are the float's, a complex number's // is the quotient")
K = QuadraticField(2); C.<z> = NumberField(polygen(QQ)^3 - 2, embedding=1.2); L = QuadraticField(-1)
E = {"AA(3)": AA(3), "AA(-7/2)": AA(-7/2), "AA(2).sqrt()": AA(2).sqrt(), "QQbar(3)": QQbar(3), "QQbar(-7/2)": QQbar(-7/2), "QQbar(I)": QQbar(I), "K(3)": K(3), "K(-7/2)": K(-7/2), "K.gen()": K.gen(), "z": z, "L(3)": L(3), "L.gen()": L.gen(), "CDF(3)": CDF(3), "RDF(7/2)": RDF(7/2), "RR(7/2)": RR(7/2), "R(7/2)": RealField(100)(7/2), "CyclotomicField(3)(3)": CyclotomicField(3)(3)}
def digits(x):
    # (to 12 digits, with the field or type; more would be the last place of a division, as is a part 1e12 times smaller)
    if isinstance(x, (list, tuple)): return [digits(v) for v in x]
    w = complex(x)
    if abs(w) < infinity: w = complex(*(0.0r if abs(p) < 1e-12*abs(w) else p for p in (w.real, w.imag)))
    return "%.12g%s %s" % (w.real + 0.0r, "%+.12gj" % w.imag if w.imag else "", x.parent() if hasattr(x, "parent") else "float")
for name, v in E.items():
    for o in ("2.0r", "-0.75r", "np.float64(2)", "2.0", "RDF(2)"):
        w = {"2.0r": 2.0r, "-0.75r": -0.75r, "np.float64(2)": np.float64(2), "2.0": 2.0, "RDF(2)": RDF(2)}[o]
        show("%s // %s" % (name, o), lambda: digits(v // w))
        if (o, name) != ("np.float64(2)", "CDF(3)"): show("%s // %s" % (o, name), lambda: digits(w // v))
        show("%s %% %s" % (name, o), lambda: digits(v % w))
        show("%s %% %s" % (o, name), lambda: digits(w % v))
        show("floor_divide(array(%s), %s)" % (name, o), lambda: digits(np.floor_divide(np.array([v, 1], dtype=object), w).tolist()))
        show("floor_divide([1, 2, 3] + %s, %s)" % (name, o), lambda: digits(np.floor_divide(np.add([1, 2, 3], v), w).tolist()))
        show("remainder([1, 2, 3] + %s, %s)" % (name, o), lambda: digits(np.remainder(np.add([1, 2, 3], v), w).tolist()))

print("# a high-precision real beside Python's and NumPy's complex numbers: a complex number, on both sides")
import operator
def digits_of(x):
    # (an array: its dtype and its entries)
    return "%s %s" % (x.dtype, digits(x.tolist())) if isinstance(x, np.ndarray) else digits(x)
c = complex(1, 2)
R = {"RealField(100)(2)": RealField(100)(2), "RealField(53, rnd='RNDU')(2)": RealField(53, rnd="RNDU")(2), "RealField(20)(2)": RealField(20)(2), "RR(2)": RR(2), "RDF(2)": RDF(2), "ComplexField(100)(2, 1)": ComplexField(100)(2, 1), "CC(2, 1)": CC(2, 1), "AA(2)": AA(2), "QQbar(2)": QQbar(2), "2/3": 2/3, "pi": pi}
Z = {"complex(1, 2)": c, "np.complex128": np.complex128(c), "np.complex64": np.complex64(c), "0-d": np.array(c), "fft": np.fft.fft([1.0r, 2.0r, 4.0r]), "[complex]": [c, 1.0r], "1.5r": 1.5r, "np.float32": np.float32(1.5), "np.int64": np.int64(3), "0-d real": np.array(1.5r)}
for name, v in R.items():
    for o, w in Z.items():
        for s, op, u in (("+", operator.add, np.add), ("-", operator.sub, np.subtract), ("*", operator.mul, np.multiply), ("/", operator.truediv, np.true_divide)):
            if o in ("complex(1, 2)", "1.5r", "np.int64") or name[:2] in ("Re", "AA", "QQ") and o == "np.complex128": show("%s %s %s and back" % (name, s, o), lambda: [digits_of(op(v, w)), digits_of(op(w, v))])
            if o not in ("np.complex64", "np.float32") or s != "/": show("%s of %s, %s and back" % (u.__name__, name, o), lambda: [digits_of(u(v, w)), digits_of(u(w, v))])

print("# functions of one such number as of an array of them")
P = {"complex(1, 2)*pi": np.multiply(c, pi), "complex(1, 2) + pi": np.add(c, pi), "[complex(1, 2)*pi]": np.multiply([c], pi), "complex(1, 2)*RealField(100)(2)": np.multiply(c, RealField(100)(2)), "complex(1, 2)*ComplexField(100)(2, 1)": np.multiply(c, ComplexField(100)(2, 1)), "1.5r*QQbar(I)": np.multiply(1.5r, QQbar(I)), "-1.5r*RealField(100)(2)": np.multiply(-1.5r, RealField(100)(2))}
for name, v in P.items():
    for f in (np.exp, np.sin, np.cos, np.sqrt, np.log, np.square, np.negative, np.conjugate): show("%s of %s" % (f.__name__, name), lambda: digits_of(f(v)))
for f in (np.arctan, np.sinh, np.tanh, np.log2, np.log1p, np.expm1, np.exp2, np.rint, np.arcsinh): show("%s of 1.5r + QQbar(2)" % f.__name__, lambda: digits_of(f(np.add(1.5r, QQbar(2)))))

print("# a coarse real number is a float64 to NumPy, a fine one an object")
for p in (20, 53, 54):
    for name, f in (("add", lambda x: np.add(x, [1, 2])), ("np.float32 * x", lambda x: np.float32(1.5) * x)):
        if (name[:2], p) != ("np", 53): show("%s, %s bits" % (name, p), lambda: (lambda r: "%s %s" % (r.dtype, digits(r.tolist())) if hasattr(r, "dtype") else digits(r))(f(RealField(p)(2))))

print("# powers with a float or a complex number on one side")
for name, v in {"K(4)": K(4), "K.gen()": K.gen(), "K(0)": K(0), "L.gen()": L.gen(), "AA(4)": AA(4), "QQbar(4)": QQbar(4), "QQbar(I)": QQbar(I), "z": z}.items():
    for o, w in {"0.5r": 0.5r, "0.0r": 0.0r, "2.0r": 2.0r, "np.float64(0.5)": np.float64(0.5), "RR(0.5)": RR(0.5), "RDF(0.5)": RDF(0.5), "complex(1, 2)": c, "np.complex128": np.complex128(c)}.items():
        show("%s ** %s" % (name, o), lambda: digits(v ** w))
        if "I" not in name and "L" not in name and (o, name) != ("RDF(0.5)", "QQbar(4)"): show("%s ** %s" % (o, name), lambda: digits(w ** v))
show("power(True, QQbar(2))", lambda: np.power(True, QQbar(2)))
show("RIF(2) ** True", lambda: RIF(2) ** True)

print("# infinity, end points and scalars")
for name, f in (("sum(infinity)", lambda: np.sum(infinity)), ("0.0r + infinity", lambda: np.add(0.0r, infinity)), ("polyval([1, 2], RIF(2))", lambda: np.polyval([1, 2], RIF(2))), ("linspace(0, I*pi, 3)", lambda: np.linspace(0, I*pi, 3)), ("positive(ComplexField(100)(1, 2))", lambda: np.positive(ComplexField(100)(1, 2))),
        ("isscalar", lambda: [np.isscalar(x) for x in (RealField(100)(2), ComplexField(100)(2), CDF(2), CC(2), RDF(2), AA(2), QQbar(2), pi, 2/3, infinity, RIF(2))]), ("ComplexField(100)(1, 2) // 2", lambda: digits(ComplexField(100)(1, 2) // 2))):
    show(name, f)
