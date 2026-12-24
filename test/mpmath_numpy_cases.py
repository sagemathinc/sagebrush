# mpmath 1.3.0 (packages/pypi-mpmath) with NumPy's scalars and arrays, and the last bits of its contour derivatives:
# quad, diff, taylor and findroot, and matrix construction (the B1423 and B1424 audits). The .out is CPython
# 3.14.10's output with NumPy 2.5.1 and mpmath 1.3.0 (the committed package first on PYTHONPATH, its python
# backend). Deterministic: no timings or addresses are printed.
import operator
import warnings
from decimal import Decimal

import numpy as np
import mpmath
from mpmath import mp, fp, iv, mpf, mpc


def show(label, f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            r = f()
            out = "%s %r" % (type(r).__name__, r)
        except Exception as e:
            # (an empty message, iv.convert's NotImplementedError, without the ': ' and so no trailing space)
            out = "! %s: %s" % (type(e).__name__, e) if str(e) else "! %s" % type(e).__name__
    print(label, out, *("[%s: %s]" % (w.category.__name__, w.message) for w in ws))


def raw(x):
    if hasattr(x, "_mpc_"):
        return x._mpc_
    return x._mpf_ if hasattr(x, "_mpf_") else x


print("-- mpmath", mpmath.__version__, "numpy", np.__version__.split("+")[0])

print("-- contour derivatives and Taylor coefficients at working precisions past 200 bits: their raw values")
for dps in (15, 30, 37, 45, 60, 100, 115):
    mp.dps = dps
    show("diff exp quad dps %d" % dps, lambda: raw(mp.diff(mp.exp, 0, method="quad")))
    show("diff sin quad dps %d" % dps, lambda: raw(mp.diff(mp.sin, mpf(1) / 3, 2, method="quad")))
    show("taylor exp quad dps %d" % dps, lambda: [raw(c) for c in mp.taylor(mp.exp, 0, 3, method="quad")])
    show("expj dps %d" % dps, lambda: raw(mp.expj(mpf(2) / 7)))
    show("cos_sin dps %d" % dps, lambda: [raw(c) for c in mp.cos_sin(mpf(5) / 3)])
for prec in (300, 450, 500, 600, 640):
    mp.prec = prec
    show("cosh sinh prec %d" % prec, lambda: (raw(mp.cosh(mpf(3) / 7)), raw(mp.sinh(mpf(3) / 7))))
    show("expj prec %d" % prec, lambda: raw(mp.expj(mpf(1) / 9)))
mp.dps = 15

print("-- NumPy integer scalars: a matrix's entries and diff's point")
mp.dps = 30
show("det int8", lambda: mp.det(mp.matrix([[np.int8(-11)]])))
show("det uint16", lambda: mp.det(mp.matrix([[np.uint16(257)]])))
show("det int64 2x2", lambda: mp.det(mp.matrix([[np.int64(2**40), np.int32(-3)], [np.int16(-300), np.uint8(7)]])))
show("inverse int64", lambda: mp.inverse(mp.matrix([[np.int64(3), np.int64(1)], [np.int64(-7), np.int64(2**33)]])))
show("det int control", lambda: mp.det(mp.matrix([[-11]])))
mp.dps = 15
show("diff int64", lambda: mp.diff(lambda x: x, np.int64(-11), 0))
show("diff int64 1", lambda: mp.diff(lambda x: x * x, np.int64(-11), 1))
show("diff int8 2", lambda: mp.diff(lambda x: x ** 3, np.int8(5), 2))
show("diff uint64 big", lambda: mp.diff(lambda x: x, np.uint64(2**63 + 2**11), 0))


class I(int):
    pass


show("diff int subclass order", lambda: mp.diff(lambda x: x * x, 1, I(1)))
show("diff int subclass point", lambda: mp.diff(lambda x: x * x, I(-1234567), 1))
show("mpf int subclass", lambda: mpf(I(-12345678901234567890)))
show("from_man_exp int64", lambda: mpmath.libmp.from_man_exp(np.int64(-1536), 3))
show("from_man_exp int subclass", lambda: mpmath.libmp.from_man_exp(I(10**20), -2, 30))
show("iv diff int subclass order", lambda: iv.diff(lambda x: x * x, 1, I(1)))

print("-- NumPy scalars where mpmath takes them: convert, mpf(), arithmetic, iv")
for v in (np.int64(5), np.int8(-3), np.uint16(7), np.bool_(True), np.float32(1.5), np.complex64(1 + 2j),
          np.float64(2.5), np.complex128(1j)):
    n = type(v).__name__
    show(n + " mpf()", lambda: mpf(v))
    show(n + " mp.convert", lambda: mp.convert(v))
    show(n + " mp.mpmathify", lambda: mp.mpmathify(v))
    show(n + " mpf+v", lambda: mpf(1) + v)
    show(n + " v+mpf", lambda: v + mpf(1))
    show(n + " mpf*v", lambda: mpf(3) * v)
    show(n + " mpc+v", lambda: mpc(1, 1) + v)
    show(n + " mpf<v", lambda: mpf(1) < v)
    show(n + " iv.convert", lambda: iv.convert(v))
    show(n + " iv.mpf+v", lambda: iv.mpf(1) + v)
    show(n + " fp.convert", lambda: fp.convert(v))
    show(n + " float()", lambda: float(v))
    show(n + " int()", lambda: int(v))
    show(n + " mp.sqrt", lambda: mp.sqrt(v))
    show(n + " fp.sqrt", lambda: fp.sqrt(v))
# (the control for complex64 mpf<v above: a Python complex, which mpf's comparison takes as an mpc)
show("complex mpf<v control", lambda: mpf(1) < (1 + 2j))
# (np.str_, a str subclass in NumPy too, where mpmath's convert takes NumPy's types before strings)
for f in ("mpf", "mp.convert", "mp.mpmathify", "iv.convert", "fp.convert"):
    show("str_ " + f, lambda: eval(f)(np.str_("1.5")))
show("matrix bool", lambda: mp.det(mp.matrix([[np.bool(True)]])))
show("matrix bool_ mixed", lambda: mp.matrix([[1, np.False_]]))
show("findroot bool_", lambda: mp.findroot(lambda x: x - 1, np.bool_(1), solver="newton"))
show("findroot int64", lambda: mp.findroot(lambda x: x - 1, np.int64(2), solver="newton"))
show("iv.findroot float32", lambda: iv.findroot(lambda x: x, np.float32(0), solver="newton"))
show("iv.findroot float control", lambda: iv.findroot(lambda x: x, 0.0, solver="newton"))
show("fp.findroot array", lambda: fp.findroot(lambda x: x, np.array([0.]), solver="newton"))
show("fp.findroot 0-d array", lambda: fp.findroot(lambda x: x, np.array(0.), solver="newton"))
show("bool_ + Fraction", lambda: np.True_ + __import__("fractions").Fraction(1, 3))
show("int64 + Fraction", lambda: np.int64(2) + __import__("fractions").Fraction(1, 3))
show("float32 + Fraction", lambda: np.float32(1.5) + __import__("fractions").Fraction(1, 2))
show("int64 + object", lambda: np.int64(2) + object())
show("object + bool_", lambda: object() + np.True_)
show("int64 == None", lambda: np.int64(2) == None)  # noqa: E711
show("float32 < None", lambda: np.float32(2) < None)

print("-- NumPy complex scalars: float() and int(), their arithmetic in complex64")
for z in (np.complex64(1j), np.complex64(1.7 - 2j), np.complex128(-2.5 + 1j)):
    show(type(z).__name__ + " float", lambda: float(z))
    show(type(z).__name__ + " int", lambda: int(z))
    show(type(z).__name__ + " index", lambda: operator.index(z))
show("0.5/c64", lambda: 0.5 / np.complex64(3 + 2j))
show("c64/c64", lambda: np.complex64(1 + 1j) / np.complex64(3 + 2j))
show("c64/c64 small", lambda: np.complex64(1e-30 + 1j) / np.complex64(1e-20 + 2e-20j))
show("c64/c64 wide", lambda: np.complex64(3e38 + 1j) / np.complex64(1e-3 + 2e30j))
show("c64*c64", lambda: np.complex64(1.1 + 1.3j) * np.complex64(3.7 + 2.9j))
show("c64*py complex", lambda: np.complex64(1.1 + 1.3j) * (0.7 + 0.3j))
show("1-c64", lambda: 1 - np.complex64(0.11538461 - 0.07692307j))
show("c64**2", lambda: np.complex64(1.1 + 1.3j) ** 2)
show("c64**3", lambda: np.complex64(1.1 + 1.3j) ** 3)
show("c64**-2", lambda: np.complex64(1.1 + 1.3j) ** -2)
show("c64 int8", lambda: np.complex64(1.1 + 1.3j) / np.int8(3))
show("c128/c128 control", lambda: np.complex128(1 + 1j) / np.complex128(3 + 2j))
show("c64 array/scalar", lambda: (np.array([0.5, 1 + 1j, 1e-30 + 1j], np.complex64) / np.complex64(3 + 2j)).tolist())
show("c64 array/array", lambda: (np.array([0.5, 1 + 1j], np.complex64) / np.array([3 + 2j, 1e-20 + 2e-20j], np.complex64)).tolist())
for z in (np.complex64(0.11538461 - 0.07692307j), np.complex64(1 + 2j)):
    show("c64 parts", lambda: (float(z.real), float(z.imag)))

print("-- quad, taylor and findroot with complex64 points")
show("fp.quad c64 bound", lambda: fp.quad(lambda x: x, [0, np.complex64(1j)], method="gauss-legendre", maxdegree=1))
show("fp.quad c128 bound", lambda: fp.quad(lambda x: x, [0, np.complex128(1j)], method="gauss-legendre", maxdegree=1))
show("fp.quad complex control", lambda: fp.quad(lambda x: x, [0, 1j], method="gauss-legendre", maxdegree=1))
show("fp.taylor c64", lambda: fp.taylor(lambda x: x, np.complex64(1j), 0))
show("mp.taylor c64", lambda: mp.taylor(lambda x: x, np.complex64(1j), 1))
show("mp.quad c64 bound", lambda: mp.quad(lambda x: x, [0, np.complex64(1j)]))


def newton():
    r = fp.findroot(lambda x: x - .5, 1, solver="newton", df=lambda x: np.complex64(3 + 2j), maxsteps=1, verify=False)
    return type(r).__name__, float(r.real), float(r.imag)


show("fp.findroot c64 df", newton)

print("-- NumPy arrays converted to scalars: only a 0-d one")
for a in (np.array([0.5]), np.array([[3]]), np.array([1j]), np.array([]), np.array(0.5), np.array(3), np.array(2j)):
    show("float %r" % (a,), lambda: float(a))
    show("int %r" % (a,), lambda: int(a))
    show("complex %r" % (a,), lambda: complex(a))
    show("index %r" % (a,), lambda: operator.index(a))

print("-- the diagnostics")


class A:
    pass


def iop(op):
    a = A()
    if op == "+=":
        a += []
    elif op == "-=":
        a -= []
    elif op == "**=":
        a **= []
    elif op == "@=":
        a @= []
    elif op == "|=":
        a |= []
    return a


for op in ("+=", "-=", "**=", "@=", "|="):
    show("inplace " + op, lambda: iop(op))
show("diff list", lambda: mp.diff(lambda x: [x], 0))
show("fp.diff Decimal", lambda: fp.diff(lambda x: x, Decimal(0)))
show("Decimal + float", lambda: Decimal(1) + 0.5)
show("float + Decimal", lambda: 0.5 + Decimal(1))
show("Decimal attribute", lambda: Decimal(1).rows)
show("diff complex64 order", lambda: mp.diff(lambda x: x * x, 1, np.complex64(1 + 0.25j)))
show("index float64", lambda: operator.index(np.float64(1.5)))
show("index float32", lambda: operator.index(np.float32(1.5)))
show("range complex128", lambda: range(np.complex128(2)))
show("findroot solver iterator", lambda: mp.findroot(lambda x: x, 1, solver=lambda *a, **kw: iter(())))
show("iterators", lambda: [type(iter(x)).__name__ for x in ((), (1,), [], "", range(1))])
show("eig fp.matrix", lambda: mp.eig(fp.matrix([[0, 0], [0, 0]])))
show("complex() of a class", lambda: complex(A()))
show("complex() of a list", lambda: complex([]))
show("ndarray attribute type", lambda: type(np.zeros(1)).__name__)
