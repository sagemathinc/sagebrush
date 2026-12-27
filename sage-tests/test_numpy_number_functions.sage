# NumPy's functions of Sage's numbers: ranges by a fraction, integers past int64, isclose beside an infinity, elements of
# finite fields and Decimals in ufuncs. The answers in test_numpy_number_functions.out are printed by Sage 10.10; what we
# answer otherwise is in test_numpy_number_functions.deviations.md.
import warnings
import numpy as np
from decimal import Decimal
from fractions import Fraction
warnings.simplefilter("ignore")
def show(name, f):
    try:
        r = f()
        if isinstance(r, tuple): t = "(" + ", ".join("%s %s" % (np.asarray(x).tolist(), getattr(x, "dtype", "-")) for x in r) + ")"
        else: t = "%s | %s" % (r.tolist() if isinstance(r, np.ndarray) else r, getattr(r, "dtype", "-"))
    except Exception as e:
        t = "TypeError" if isinstance(e, TypeError) else type(e).__name__
    print(name, "->", t)
inf = float("inf")
b, t = QQ(2^63), QQ(10^309)/3

print("# a range's length is that of the exact quotient")
show("arange(2/3, 1, 1/3)", lambda: np.arange(2/3, 1, 1/3))
show("arange(1/3, 2, 1/3)", lambda: np.arange(1/3, 2, 1/3))
show("arange(3/10, 9/10, 1/10)", lambda: np.arange(3/10, 9/10, 1/10))
show("arange(1/10, 4/10, 1/10)", lambda: np.arange(1/10, 4/10, 1/10))
show("arange(1, 13/10, 1/10)", lambda: np.arange(1, 13/10, 1/10))
show("arange(1, 0, -1/3)", lambda: np.arange(1, 0, -1/3))
show("r_[1/10:4/10:1/10]", lambda: np.r_[1/10:4/10:1/10])
show("arange(0, 3, 3/2, dtype=np.float32)", lambda: np.arange(0, 3, 3/2, dtype=np.float32))
show("arange(1/2, 9/2, dtype=int)", lambda: np.arange(1/2, 9/2, dtype=int))
show("arange(1/2, 3, dtype=object)", lambda: np.arange(1/2, 3, dtype=object))
show("arange(1, 2, QQ(0))", lambda: np.arange(1, 2, QQ(0)))
for a in (0, 1/3, 2, -7/6):
    for s in (1/3, 1/7, 1/10, 1/100, 3/2):
        show("lengths from %s by %s" % (a, s), lambda: [len(np.arange(a, a + n*s, s)) for n in range(40)] == list(range(40)))
show("arange(b, b + 1)", lambda: np.arange(b, b + 1))
show("arange(b, b + 1, 1/2)", lambda: np.arange(b, b + 1, 1/2))

print("# samples between integers past int64 are exact")
show("linspace(b, 2, 3)", lambda: np.linspace(b, 2, 3))
show("int(linspace(b, 2, 3)[1])", lambda: int(np.linspace(b, 2, 3)[1]))
show("linspace(b, b + 2, 3)", lambda: np.linspace(b, b + 2, 3))
show("linspace(-b - 1, -b + 1, 3)", lambda: np.linspace(-b - 1, -b + 1, 3))
show("linspace(QQ(10^20), 0, 5, endpoint=False)", lambda: np.linspace(QQ(10^20), 0, 5, endpoint=False))
show("linspace(b, [2, 4], 3)", lambda: np.linspace(b, [2, 4], 3))
show("linspace(1/3, 2/3, 4)", lambda: np.linspace(1/3, 2/3, 4))

print("# isclose: nothing finite is close to an infinity, and no difference of integers wraps")
for x, y in (("[0]", "t"), ("[1, 2]", "[1, inf]"), ("0", "inf"), ("[inf]", "[inf]"), ("[inf]", "[-inf]"), ("[1/3]", "-t"),
             ("[QQ(-2^63)]", "QQ(0)"), ("np.array([-2^63])", "0"), ("[QQ(-2^63)]", "[QQ(-2^63)]"), ("1/3", "0.3333333333333333r"), ("[1, 2]", "[1, 2 + 1/10^9]"),
             ("np.array([250], dtype=np.uint8)", "np.array([5], dtype=np.uint8)"), ("[True, False]", "[False, False]")):
    e = {"inf": inf, "t": t, "np": np, "infinity": infinity, "QQ": QQ}
    x1, y1 = [eval({"[QQ(-2^63)]": "[QQ(-2**63)]", "np.array([-2^63])": "np.array([-2**63])", "[1/3]": "[QQ(1)/3]", "1/3": "QQ(1)/3", "0.3333333333333333r": "0.3333333333333333",
                    "[1, 2 + 1/10^9]": "[1, 2 + QQ(1)/10**9]"}.get(v, v), e) for v in (x, y)]
    show("isclose(%s, %s)" % (x, y), lambda: np.isclose(x1, y1))
show("allclose([1, 2], [1, inf])", lambda: np.allclose([1, 2], [1, inf]))
show("isclose of uint8, atol=2", lambda: np.isclose(np.array([1], dtype=np.uint8), np.array([2], dtype=np.uint8), atol=2))

print("# an element of a finite field, a Decimal or sqrt(2) in a ufunc: its own arithmetic")
g, m, w = GF(5)(4), Mod(3, 4), GF(4, "w").gen()
d, f = Decimal("9007199254740993"), Fraction(int(1), int(3))
E = {"g": g, "m": m, "w": w, "d": d, "f": f, "s": sqrt(2), "np": np, "one": QQ(1), "half": 1/2, "t": ZZ["t"].gen(), "p": Zp(5)(3), "x": SR.var("x"), "third": RealField(100)(1/3)}
for r in ("np.add([one], GF(2)(1))", "np.add([1, 2], g)", "np.add(np.array([1, 2]), g)", "np.add(3, g)", "np.add(g, g)", "np.add([1, 2], [g, g])", "np.array([1, 2]) + [g, g]",
          "[g, g] * np.array([1, 2])", "np.multiply([1, 2], g)", "np.subtract(g, [1, 2])", "np.divide([1, 2], g)", "np.power(g, 2)", "np.maximum([1, 2], g)", "np.add([1, 2], m)",
          "np.add([1, 2], w)", "np.add([1, 2], t)", "np.add([1, 2], p)", "np.add([1, 2], s)", "np.add([1, 2], x)", "np.multiply([1, 2], third)", "np.add([1, 2], d)",
          "np.add([one, one], d)", "np.add(half, d)", "np.add([1.5, 2.5], d)", "np.multiply([1, 2], f)", "np.array([1, 2]) + [d, d]", "np.logical_and([1, 0], g)",
          "np.negative(g)", "np.negative([g, 1])", "np.negative(d)", "np.reciprocal([g])", "np.floor(f)", "np.log(g)", "np.exp(g)", "np.isfinite(g)",
          "np.where([True, False], g, 1)", "np.where([False], one, d)", "np.where([True, False], [1, 2], [g, 3])"):
    E["GF"] = GF
    show(r, lambda: eval(r, E))

print("# the neighbour and the spacing of a fraction's double, and whole Rationals as sizes")
show("spacing(1/2)", lambda: np.spacing(1/2))
show("spacing([1/2, QQ(3)])", lambda: np.spacing([1/2, QQ(3)]))
show("nextafter(1/2, 1)", lambda: np.nextafter(1/2, 1))
show("nextafter([1/2, 1], 0)", lambda: np.nextafter([1/2, 1], 0))
show("nextafter(0, 1/3)", lambda: np.nextafter(0, 1/3))
show("nextafter(np.float32(1), 1/2)", lambda: np.nextafter(np.float32(1), 1/2))
show("spacing(b)", lambda: np.spacing(b))
show("eye(4/2, 3)", lambda: np.eye(4/2, 3))
show("eye(3, k=QQ(1))", lambda: np.eye(3, k=QQ(1)))
show("eye(3/2)", lambda: np.eye(3/2))

print("# reciprocals of integers")
show("reciprocal([QQ(1), QQ(2), QQ(-1)])", lambda: np.reciprocal([QQ(1), QQ(2), QQ(-1)]))
show("reciprocal([1.0r, 0.0r])", lambda: np.reciprocal([1.0r, 0.0r]))
show("reciprocal where it exists", lambda: np.reciprocal(np.array([0, 1]), where=[False, True], out=np.array([7, 7])))
