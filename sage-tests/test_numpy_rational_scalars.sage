# Sage's Rational beside one NumPy number, in np.full with a text dtype, stored into an empty selection and beside an
# object array. The answers in test_numpy_rational_scalars.out are printed by Sage 10.10.
# Each row prints the value and its type (an array: its dtype, shape and an element's type), or an error's class
# (TypeError for its subclasses).
# What we answer otherwise than Sage is not here but in test_numpy_rational_scalars.deviations.md.
import warnings, operator, fractions
import numpy as np
warnings.simplefilter("ignore")
I = int
h, q, z, o, w, b, big = 1/2, -7/3, QQ(4), QQ(0), QQ(2^53+1), QQ(2^63), QQ(2^70)
F = fractions.Fraction(I(1), I(2))
obj = np.array([I(1), I(5)], dtype=object)
obj0 = np.array(I(5), dtype=object)
def text(r):
    if isinstance(r, tuple): return "(" + ", ".join(text(x) for x in r) + ")"
    if isinstance(r, np.ndarray): return "%r %s %s%s" % (r.tolist(), r.dtype, r.shape, " " + type(r.flat[0]).__name__ if r.size else "")
    return "%s %s" % (r, type(r).__name__)
def show(name, f):
    try: t = text(f())
    except Exception as e: t = "TypeError" if isinstance(e, TypeError) else type(e).__name__
    print(name, "->", t)
def rows(title, names):
    print("#", title)
    for n in names: show(n, lambda: eval(n, globals()))

S = [("i8", np.int64(2)), ("i4", np.int32(3)), ("i1", np.int8(7)), ("u1", np.uint8(3)), ("u8", np.uint64(5)), ("f8", np.float64(1.5)),
     ("f4", np.float32(0.1)), ("c16", np.complex128(1+2j)), ("c8", np.complex64(2j)), ("b1", np.True_), ("i80", np.int64(0)), ("nan", np.float64("nan"))]
Q = [("h", h), ("q", q), ("z", z), ("o", o), ("w", w), ("big", big)]
ARITH = [("+", operator.add), ("-", operator.sub), ("*", operator.mul), ("/", operator.truediv), ("//", operator.floordiv)]
REST = [("%", operator.mod), ("divmod", divmod)]
CMP = [("==", operator.eq), ("!=", operator.ne), ("<", operator.lt), ("<=", operator.le), (">", operator.gt), (">=", operator.ge)]
print("# a NumPy number on the left: as an array of no dimensions")
for a, x in S:
    for c, s in Q:
        for n, f in ARITH + REST + CMP:
            # (w beside anything but a comparison, and % big: refused, or a type, in the deviations)
            if n in ("==", "!=", "<", "<=", ">", ">=") or (c != "w" and not (c == "big" and n == "%")):
                show("%s %s %s" % (a, n, c), lambda: f(x, s))
        if c in ("h", "z", "o") and a != "nan": show("%s ** %s" % (a, c), lambda: x ** s)
print("# a NumPy number on the right: the Rational's own operator, as before")
for a, x in S:
    if a == "b1": continue
    for c, s in Q:
        for n, f in ARITH: show("%s %s %s" % (c, n, a), lambda: f(s, x))
        if a != "f4": show("%s divmod %s" % (c, a), lambda: divmod(s, x))
        if a[0] in "iu":
            for n, f in CMP: show("%s %s %s" % (c, n, a), lambda: f(s, x))
rows("a NumPy bool on the right: % and divmod refused", ["%s %% np.True_" % c for c, s in Q] + ["divmod(%s, np.True_)" % c for c, s in Q])
rows("bits and shifts", ["%s %s %s" % (x, n, c) for x in ("np.int64(2)", "np.uint8(2)", "np.True_") for n in ("&", "|", "^", "<<", ">>") for c in ("h", "z")]
  + ["np.float64(2) & z", "np.complex128(2) | z"])
rows("numbers on both sides of 2^53", ["np.int64(1) + QQ(2**53-1)", "np.int64(-1) + QQ(2**53)", "np.int64(0) + QQ(2**53)", "np.int64(2) - QQ(2**53)", "np.float64(1) + QQ(2**53)",
  "np.int64(2) == w", "np.int64(2) < w", "np.int64(2) + b", "np.int64(2) * b", "np.float64(2) + b", "np.True_ + b", "np.int64(2) < b", "divmod(np.int64(2), b)"])
rows("the plain bool, int and float", ["True + h", "h + True", "I(2) + h", "h + I(2)", "h // True"])
rows("fractions.Fraction as before", ["np.int64(2) + F", "np.int64(2) * F", "np.int64(2) - F", "np.int64(2) // F", "np.float64(1.5) + F", "np.float64(1.5) * F"])

rows("np.full, a text dtype: the text of NumPy's array", ["np.full(I(2), %s, dtype=%r)" % (c, d) for d in ("U", "U1", "U3", "U25") for c in ("h", "q", "z", "o", "w", "b", "big", "1/QQ(3)")]
  + ["np.full(I(0), %s, dtype='U3')" % c for c in ("h", "w", "b", "big")] + ["np.full((), %s, dtype='U3')" % c for c in ("h", "z", "b")]
  + ["np.full((I(1), I(2)), h, dtype='U3', order='F')", "np.full_like(np.arange(I(2)), h, dtype='U3')", "np.full_like(np.arange(I(2)), b, dtype='U3')",
     "np.full_like(np.array(['ab', 'c']), h)", "np.full_like(np.array(['ab', 'c']), q)", "np.full_like(np.array(['ab', 'c']), b)", "np.full_like(np.array(['abcd', 'c']), h)",
     "np.full(I(2), h)", "np.full(I(2), z)", "np.full(I(2), h, dtype=int)", "np.full(I(2), h, dtype=object)",
     "np.full(I(2), F, dtype='U3')"])

print("# stored into an empty selection")
SEL = [("0:0", slice(I(0), I(0))), ("2:1", slice(I(2), I(1))), ("[]", []), ("mask", np.array([False, False]))]
for d in ("U1", "int8", "uint8", "int64", "uint64", "float32", "float64", "bool", "complex128", "object"):
    for c, s in Q + [("b", b)]:
        for n, k in SEL:
            def f():
                a = np.ones(I(2), dtype=d)
                a[k] = s
                return a
            show("%s [%s] = %s" % (d, n, c), f)
        def f():
            a = np.ones((I(2), I(2)), dtype=d)
            a[I(1), I(1):I(1)] = s
            return a
        show("%s [1, 1:1] = %s" % (d, c), f)
def empty(d, s, how):
    a = np.ones(I(0), dtype=d)
    if how == "fill": a.fill(s)
    elif how == "flat": a.flat = s
    else: a[...] = s
    return a
rows("into an array with no elements", ["empty(%r, %s, %r)" % (d, c, m) for d in ("int64", "float64") for c in ("h", "w", "b") for m in ("fill", "flat", "...")])
def store(k, s):
    a = np.array([I(7), I(8)])
    a[k] = s
    return a
rows("into something: as before", ["store(slice(I(0), I(1)), h)", "store(slice(I(0), I(1)), z)", "store(slice(I(0), I(1)), b)", "store([I(0)], h)", "store([I(0)], b)", "store(I(5), h)", "store([I(5)], h)"])

def inplace(a, f, s):
    r = f(a, s)
    return (r, r is a)
rows("an object array and a Rational", ["obj %s %s" % (n, c) for n in ("+", "-", "*", "/", "//", "%", "**") for c in ("h", "q", "z", "o", "w", "b") if not (n in ("/", "//", "%") and c == "o") and not (n == "**" and c in ("w", "b")) and not (n == "%" and c == "b")]
  + ["%s %s obj" % (c, n) for n in ("+", "-", "*", "/", "//", "**") for c in ("h", "q", "z", "o", "w", "b")]
  + ["obj + big", "big + obj", "obj == z", "obj < z", "obj0 + h", "h + obj0", "obj0 * z", "z - obj0", "obj0 + b", "obj & z", "z | obj", "obj << z", "obj & h", "divmod(obj, h)", "divmod(obj, b)", "divmod(h, obj)",
     "np.array([None]) + h", "np.array([], dtype=object) + h", "np.array([[h, z]], dtype=object) + z", "np.array([[h, z]], dtype=object) * h",
     "np.add(obj, h)", "np.multiply(z, obj)", "np.divide(obj, b)", "np.subtract(obj0, h)", "np.maximum(obj, z)",
     "inplace(obj.copy(), operator.iadd, h)", "inplace(obj.copy(), operator.imul, z)", "inplace(obj.copy(), operator.isub, b)", "inplace(obj0.copy(), operator.iadd, h)"])
