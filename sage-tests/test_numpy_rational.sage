# Sage's Rational in NumPy's arrays and operators. The answers in test_numpy_rational.out are printed by Sage 10.10.
# Each row prints the value, the dtype and the type of an element, or an error's class (TypeError for its subclasses).
# What we answer otherwise than Sage is not here but in test_numpy_rational.deviations.md.
import warnings, operator, fractions, decimal
import numpy as np
warnings.simplefilter("ignore")
I = int
h, q, z, big = 1/2, -7/3, QQ(4), QQ(2^100)
def el(x):
    while isinstance(x, (np.ndarray, list, tuple)):
        x = x.item(0) if isinstance(x, np.ndarray) and x.dtype != object else (x.flat[0] if isinstance(x, np.ndarray) else x[0]) if len(getattr(x, 'flat', x)) else None
    return type(x).__name__
def show(name, f):
    try:
        r = f()
        if isinstance(r, tuple): t = "(" + ", ".join("%s %s" % (np.asarray(x).tolist(), getattr(x, 'dtype', type(x).__name__)) for x in r) + ")"
        elif isinstance(r, np.ndarray): t = "%r | %s %s | %s" % (r.tolist(), r.dtype, r.shape, el(r))
        else: t = "%s | %s | %s" % (r, getattr(r, 'dtype', '-'), type(r).__name__)
    except Exception as e:
        t = "TypeError" if isinstance(e, TypeError) else type(e).__name__
    print(name, "->", t)
def rows(title, names, env={}):
    print("#", title)
    for n in names:
        show(n, lambda: eval(n, globals(), env))

rows("alone", ["np.array(h)", "np.array(q)", "np.array(z)", "np.array(big)", "np.asarray(h)", "np.array(h, copy=False)", "np.array(h, ndmin=I(2))",
  "np.array(QQ(-2**63))", "np.array(QQ(2**63))", "np.array(QQ(-2**63-1))", "np.array(QQ(2**62))",
  "np.array(QQ(10**400+1)/3)", "np.array(-QQ(10**400+1)/3)", "np.array(1/QQ(10**400))"])
rows("alone, a dtype asked for: cast as an array", ["np.array(%s, dtype=%s)" % (s, d) for s, ds in (
  ("h", ("float", "np.float32", "int", "np.int8", "np.uint8", "bool", "complex", "object", "'U'", "'U3'")), ("q", ("int", "np.uint8", "'U'")),
  ("z", ("float", "complex", "object", "'U'")), ("QQ(300)", ("np.int8", "np.uint8")), ("QQ(-1)", ("np.uint8",)),
  ("big", ("float", "int", "np.uint8", "object", "'U3'"))) for d in ds])
rows("nested", ["np.array([h])", "np.array([z])", "np.array([z, h])", "np.array([[h, I(1)], [z, I(2)]])", "np.array((h, 1.5))", "np.array([z, True])",
  "np.array([h, 1j])", "np.array([big])", "np.array([big, I(1)])", "np.array([big, h])", "np.array([QQ(2**63), I(1)])",
  "np.array([QQ(-2**63)])", "np.array([QQ(-2**63-1)])", "np.array([QQ(2**53+1), h])", "np.array([QQ(2**53+1), None])", "np.array([QQ(2**53+1)], dtype=float)",
  "np.array([z, np.int8(1)])", "np.array([h, np.float32(1)])", "np.array([z, np.array(I(3))])"])
rows("ragged, None, text, other numbers", ["np.array([h, [z]])", "np.array([[h, z], [z]])", "np.array([[h], z])", "np.array([h, None])", "np.array([None, z])",
  "np.array([h, 'ab'])", "np.array(['ab', z])", "np.array([big, 'ab'])", "np.array([h, 'ab', None])", "np.array([h, {}])",
  "np.array(fractions.Fraction(I(1), I(2)))", "np.array([fractions.Fraction(I(1), I(2)), h])", "np.array(decimal.Decimal('0.5'))", "np.array([decimal.Decimal('0.5'), z])"])
rows("nested, a dtype asked for: each by int(), float(), ...", ["np.array([%s], dtype=%s)" % (s, d) for s, ds in (
  ("h", ("float", "np.float32", "int", "np.int8", "np.uint8", "bool", "complex", "object", "'U3'")), ("q", ("int", "np.uint8")), ("z", ("object", "'U3'")),
  ("QQ(300)", ("np.int8",)), ("QQ(-1)", ("np.uint8",)), ("big", ("float", "int", "np.uint8", "complex", "object", "'U3'")), ("QQ(10**400)", ("float", "int"))) for d in ds]
  + ["np.array([h, z], dtype=object).astype(%s)" % d for d in ("float", "int", "bool", "'U3'")])
rows("full and others", ["np.full(I(2), %s%s)" % (s, d) for s in ("h", "z", "big") for d in ("", ", dtype=float", ", dtype=int", ", dtype=object")]
  + ["np.full(I(2), z, dtype='U3')", "np.full(I(2), QQ(300), dtype=np.uint8)", "np.where([True, False], h, z)", "np.append(np.array([I(1)]), h)", "np.arange(h, z)", "np.linspace(QQ(0), z, I(3))"])

print("# storing")
def store(dt, how, s):
    a = np.array(['a', 'b'] if dt == 'U3' else [I(1), I(2)], dtype=dt)
    if how == "item": a[I(0)] = s
    elif how == "slice": a[:] = s
    elif how == "mask": a[np.array([True, False])] = s
    elif how == "fancy": a[[I(1)]] = s
    elif how == "list": a[:] = [s, s]
    elif how == "flat": a.flat[I(0)] = s
    else: a.fill(s)
    return a
for dt in ("int64", "float64", "float32", "int8", "uint8", "bool", "complex128", "object", "U3"):
    for how, s in (("item", "QQ(300)"), ("slice", "QQ(300)"), ("slice", "big"), ("mask", "q"), ("list", "q"), ("flat", "q"), ("fill", "QQ(300)")):
        show("%s %s %s" % (dt, how, s), lambda: store(dt, how, eval(s)))

F = {"**": operator.pow, "^": operator.xor}
def op(o, x, y): return F[o](x, y) if o in F else eval("x %s y" % o, {"x": x, "y": y})
ia = {"i": np.array([I(1), I(2), I(3)]), "f": np.array([I(1)/I(2), I(3)/I(2)]), "f4": np.array([I(1)/I(2), I(3)/I(2)], dtype=np.float32), "i1": np.array([I(1), I(2)], dtype=np.int8),
  "u1": np.array([I(1), I(2)], dtype=np.uint8), "b": np.array([True, False]), "c": np.array(eval("[1j, 2.0]")), "z0": np.array(I(3))}
# (an int64 array with each kind of value; the other dtypes with a few operators)
pairs = [("i", o, s) for o, ss in (("+", "h z big"), ("-", "h big"), ("*", "h big"), ("/", "h z big"), ("//", "h z big"), ("%", "h z"), ("**", "h z"), ("&", "h z big"),
  ("|", "h z big"), ("^", "h z"), ("<<", "h z"), (">>", "h z"), ("==", "h z big"), ("!=", "h big"), ("<", "h big"), (">", "h big"), (">=", "z big")) for s in ss.split()]
pairs += [(n, o, s) for n in ia if n != "i" for o, s in (("+", "h"), ("+", "z"), ("/", "z"), ("**", "z"), ("&", "z"), ("<", "h"))]
print("# a op s")
for n, o, s in pairs: show("%s %s %s" % (n, o, s), lambda: op(o, ia[n], globals()[s]))
print("# s op a")
for n, o, s in pairs:
    if o not in ("%", "^") and (n == "i" or (o, s) in (("+", "h"), ("&", "z"))): show("%s %s %s" % (s, o, n), lambda: op(o, globals()[s], ia[n]))
print("# in place")
INP = {"+": operator.iadd, "-": operator.isub, "*": operator.imul, "/": operator.itruediv, "//": operator.ifloordiv, "%": operator.imod, "**": operator.ipow,
  "&": operator.iand, "|": operator.ior, "^": operator.ixor, "<<": operator.ilshift, ">>": operator.irshift}
for n, o, s in [("i", o, "z") for o in INP] + [(n, o, s) for n in ("i", "f", "f4", "i1", "u1") for o, s in (("+", "h"), ("*", "big"))] + [("f", "+", "z"), ("i1", "+", "z")]:
    show("%s %s= %s" % (n, o, s), lambda: INP[o](ia[n].copy(), globals()[s]))
rows("divmod", ["divmod(%s, h)" % n for n in ia] + ["divmod(i, z)", "divmod(i, big)", "divmod(big, i)", "divmod(h, c)"], ia)
rows("ufuncs", ["np.%s(%s)" % (f, x) for f in ("add", "less") for x in ("i, h", "h, i", "h, z", "z, z")]
  + ["np.%s(%s)" % (f, s) for f in ("sqrt", "negative", "floor", "isfinite") for s in ("q", "z")]
  + ["np.add(i, big)", "np.multiply(big, i)", "np.equal(i, big)", "np.less(big, i)", "np.clip(i, h, z)", "np.dot(i, z)", "np.dot(h, i)",
     "np.sum([h, z])", "np.isclose(f, h)", "np.isin(f, h)", "np.outer([h, z], [z])", "np.concatenate([[h], [z]])"], ia)
rows("a border operand", ["i + QQ(2**63)", "i - QQ(-2**63-1)", "f + QQ(2**63)", "f * (QQ(10**400+1)/3)", "i < QQ(2**63-1)", "i < QQ(2**63)", "i == QQ(2**53+1)", "np.array([2**53]) == QQ(2**53+1)"], ia)
# (whole numbers past int64, b, or that no double holds, w and m; fractions whose float is not their int() or truth)
V = {"b": QQ(2^63), "c": QQ(2^64), "w": QQ(2^53+1), "m": QQ(2^63-1), "n1": 1-1/10^20, "n2": -1+1/10^20, "t": 1/10^400, "i": np.arange(I(3)),
  "i1": np.arange(I(1), I(4)), "f": ia["f"], "C": [True, False]}
rows("exact text", ["np.array(w, dtype='U')", "np.array(w, dtype='U3')", "np.array(m, dtype='U19')", "np.array(-m, dtype='U19')", "np.array(-m, dtype='U25')", "np.array([w], dtype='U')"], V)
rows("copy=False", ["np.array(%s, dtype=%s, copy=False)" % (x, d) for x, ds in (("w", ("float", "np.int8", "bool", "object", "'U3'")), ("m", ("object",)),
  ("b", ("None", "int", "float", "object", "'U3'")), ("h", ("float", "int", "object")), ("z", ("int", "float", "object"))) for d in ds], V)
print("# storing them")
def put(dt, how, v):
    a = np.zeros((), dtype=dt) if how == "..." else np.zeros(I(2), dtype=dt)
    if how == "...": a[...] = v
    elif how == ":": a[:] = v
    elif how == "item": a[I(1)] = v
    elif how == "[0,1]": a[[I(0), I(1)]] = v
    elif how == "list": a[:] = [v, I(1)]
    elif how == "tuple": a[:] = (v, v)
    elif how == "fancy list": a[[I(0), I(1)]] = [v, I(1)]
    elif how == "mask list": a[np.array([True, True])] = [v, I(1)]
    elif how == "mixed": a[:] = [v, 1.5r]
    elif how == "flat": a.flat[I(0)] = v
    elif how == "flat list": a.flat[:] = [v, I(1)]
    elif how == "array": a = np.array([[v], [I(1)]], dtype=dt)
    else: a.fill(v)
    return a
for dt, vs, hows in (("uint8", "n1 n2", ("...", ":", "item", "[0,1]", "list", "tuple", "fancy list", "mask list", "mixed", "flat", "flat list", "array", "fill")),
  ("int8", "n2", (":", "list", "fancy list", "fill")), ("int64", "n1", (":", "list", "fancy list", "mixed", "flat list", "fill")), ("uint64", "n2", ("list", "fill")),
  ("bool", "t", ("...", ":", "item", "[0,1]", "list", "tuple", "fancy list", "mask list", "mixed", "flat", "flat list", "array", "fill")),
  ("float64", "t w m", ("list", "fancy list", "flat list")), ("complex128", "w", ("list",)),
  ("object", "w b", ("...", ":", "item", "list", "flat", "fill")), ("U3", "w m", ("...", ":", "item", "[0,1]", "list"))):
    for how in hows:
        for v in vs.split(): show("%s %s %s" % (dt, how, v), lambda: put(dt, how, V[v]))
rows("one element, no dimensions", ["(lambda a: (a.__setitem__(Ellipsis, h), a.item())[I(1)])(np.empty((), dtype=object))"], dict(V, I=I))
rows("ufuncs of one past int64", ["np.%s(b)" % f for f in ("negative", "absolute", "reciprocal", "floor", "ceil", "logical_not",
  "sin", "exp", "log2", "rint", "cbrt", "arctan", "deg2rad", "isfinite", "isnan", "signbit", "spacing")] + ["np.sqrt(c)", "[type(e).__name__ for e in np.sqrt([h, QQ(2**80)])]", "np.negative([b, h])", "np.logical_not([b])"], V)
rows("two operands past int64", ["np.%s(%s)" % (f, x) for f in ("logical_and", "logical_or") for x in ("b, z", "z, b", "h, b", "b, i1", "i1, b", "i1, [b]")]
  + ["np.%s(b, z)" % f for f in ("maximum", "fmin", "power", "logical_xor", "fmod", "arctan2", "hypot", "copysign", "logaddexp", "bitwise_and", "less")], V)
rows("a list with one as an operand", ["i + [b]", "[b] + i", "i - (b,)", "i * [b, h, z]", "i / [b]", "i // [b]", "[b] / i", "f + [b]", "i & [b]", "i == [b]", "i < [b, h, z]", "[b] >= f",
  "i + [h]", "divmod(i, [b])", "divmod([b], i)", "divmod(i, [h])", "operator.iadd(i.copy(), [b])", "np.add(i, [b])", "np.multiply(i, [b])", "np.add([b], z)",
  "np.maximum(i1, [b, h, z])", "np.less(i1, [b])"], V)
rows("where", ["np.where(C, %s)" % x for x in ("b, h", "h, b", "b, None", "b, z", "w, b", "b, [b, z]", "b, [h, z]", "[b, z], h", "w, None", "None, m", "h, None", "b, 'a'", "w, 'a'", "'a', h", "w, [b, z]", "[h, QQ(2**80)], z", "[h, QQ(2**80)], [None, h]")], V)
print("# plain Fraction and Decimal")
fr, de = fractions.Fraction(I(1), I(2)), decimal.Decimal('0.5')
for n in ("i", "f"):
    for o in ("+", "<"):
        for s, v in (("fr", fr), ("de", de)):
            show("%s %s %s" % (n, o, s), lambda: op(o, ia[n], v)); show("%s %s %s" % (s, o, n), lambda: op(o, v, ia[n]))
