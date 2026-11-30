# B74's elementwise special values, as NumPy 2.5.1 on Linux (glibc's complex functions): complex exp, sin, cos, sinh,
# cosh, tan and tanh at every pair of +-0, +-1, +-inf and nan parts (C99 Annex G), with NumPy's floating-point
# warnings; complex power at infinite and NaN parts (npy_cpow, glibc's cpow); complex prod from multiply's identity and
# cumprod; float_power's complex loop; absolute's dtype= loop; shifts by negative and oversized counts; integer
# reciprocal of 0; heaviside of NaN, its dtypes and scalars; integer scalars' bitwise operators.
# (Each complex part printed by repr, so nan, inf and signed zeros show; warnings as category and text. The
# elementwise complex multiply loop fuses on FMA hardware, which changes its flags where an operand has a NaN part:
# those products are left out, as are float16 loops, which Sagebrush doesn't have.)
import numpy as np, warnings

inf, nan = float("inf"), float("nan")


def fmt(r):
    if isinstance(r, np.ndarray):
        if r.dtype.kind == "c":
            return "%s %s %s" % (r.dtype.name, r.shape, [(repr(complex(v).real), repr(complex(v).imag)) for v in r.ravel()])
        return "%s %s %s" % (r.dtype.name, r.shape, r.tolist())
    if isinstance(r, (complex, np.complexfloating)):
        return "%s (%r, %r)" % (type(r).__name__, complex(r).real, complex(r).imag)
    return "%s %r" % (type(r).__name__, r)


def show(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = fmt(f())
        except Exception as e:
            r = "!! %s %s" % (type(e).__name__, e)
    print(tag, "|", r, [(x.category.__name__, str(x.message)) for x in w])


parts = [0.0, -0.0, 1.0, -1.0, inf, -inf, nan]
grid = [complex(a, b) for a in parts for b in parts]

# complex functions: each value alone (a NumPy scalar), then all in one array
for fn in ("exp", "sin", "cos", "sinh", "cosh", "tan", "tanh"):
    f = getattr(np, fn)
    for z in grid:
        show("%s (%r, %r)" % (fn, z.real, z.imag), lambda: f(np.complex128(z)))
    show("%s array" % fn, lambda: f(np.array(grid)))
# (complex64: special values only; NumPy's single-precision functions round finite values otherwise)
grid32 = [complex(a, b) for a in (0.0, -0.0, inf, -inf, nan) for b in (0.0, -0.0, inf, -inf, nan)]
for fn in ("exp", "sin", "cos"):
    show("%s complex64 array" % fn, lambda: getattr(np, fn)(np.array(grid32, np.complex64)))
# (large arguments: glibc's scaling by e^709 and its overflow)
show("exp large", lambda: np.exp(np.array([1000 + 1j, 710 + 0j, 1500 + 2j, 2200 + 0.5j, -1000 + 1j, 709.5 + 1j])))
show("sin large", lambda: np.sin(np.array([1 + 1000j, 0.5 + 720j, 710j, 1 + 709.5j])))
show("cos large", lambda: np.cos(np.array([1 + 1000j, 0.5 + 720j, 710j, 1 + 709.5j])))
show("sinh large", lambda: np.sinh(np.array([1000 + 1j, 720 + 0.5j, 710 + 0j, -800 + 2j])))
show("cosh large", lambda: np.cosh(np.array([1000 + 1j, 720 + 0.5j, 710 + 0j, -800 + 2j])))
show("tanh large", lambda: np.tanh(np.array([400 + 1j, 800 + 0.5j, -360 + 2j])))
show("tan large", lambda: np.tan(np.array([1 + 400j, 0.5 + 800j, 2 - 360j])))
show("exp complex64 overflow", lambda: np.exp(np.array([100 + 1j, 88 + 0j], np.complex64)))
# (the error modes)
with np.errstate(invalid="ignore"):
    show("errstate invalid=ignore exp", lambda: np.exp(np.complex128(complex(inf, -inf))))
with np.errstate(invalid="raise"):
    show("errstate invalid=raise exp", lambda: np.exp(np.complex128(complex(inf, -inf))))
with np.errstate(over="raise"):
    show("errstate over=raise exp", lambda: np.exp(np.array([1000 + 1j])))
with np.errstate(over="ignore"):
    show("errstate over=ignore exp", lambda: np.exp(np.array([1000 + 1j])))
show("after the errstates", lambda: np.sin(np.complex128(complex(inf, -inf))))

# complex power: npy_cpow's zero and integer cases, glibc's cpow (cexp(b clog(a))) for the others
bparts = [0.0, -0.0, 1.0, -1.0, 2.0, inf, -inf, nan]
for z in [complex(a, b) for a in bparts for b in bparts]:
    for e in [complex(a, b) for a in (0.0, 1.0, -1.0, 2.0, 3.0, 0.5, inf, -inf, nan) for b in (0.0, -0.0, 1.0, inf, -inf, nan)]:
        show("power (%r, %r) (%r, %r)" % (z.real, z.imag, e.real, e.imag), lambda: np.power(np.complex128(z), np.complex128(e)))
show("power 2+1j 1+infj", lambda: np.power(np.complex128(2 + 1j), np.complex128(complex(1, inf))))
show("power array", lambda: np.array([2 + 1j, 0.5 + 0.1j, 1 + 0j]) ** np.array([complex(inf, 0), complex(-inf, 0), complex(nan, 0)]))
show("power finite", lambda: np.power(np.array([1 + 1j, 1.5 + 0.2j, 0.7 + 0.7j, -1 + 1j, 3 - 4j]), np.array([1j, 2 + 1j, 0.5, -1j, 0.25 + 0.5j])))
show("power huge exponent", lambda: np.power(np.array([2 + 1j, 0.5 + 0.1j, 1 + 0j]), 1e300 + 0j))

# complex prod: from multiply's identity 1 + 0j, so (1 + 0j) (inf + 0j) is inf + nan j; cumprod from the first
special = [complex(inf, 0), complex(0, inf), complex(inf, inf), complex(-inf, 0), complex(nan, 0), complex(1, nan),
           complex(inf, nan), 0j, complex(-0.0, -0.0), 2 + 3j, complex(-inf, -inf), complex(0, -inf)]
for v in special:
    show("prod (%r, %r)" % (v.real, v.imag), lambda: np.prod(np.array([v])))
    show("prod list (%r, %r)" % (v.real, v.imag), lambda: np.prod([v]))
    show("multiply.reduce (%r, %r)" % (v.real, v.imag), lambda: np.multiply.reduce(np.array([v])))
    show("prod complex64 (%r, %r)" % (v.real, v.imag), lambda: np.prod(np.array([v], np.complex64)))
    show("cumprod (%r, %r)" % (v.real, v.imag), lambda: np.cumprod(np.array([v])))
    for u in special[:4]:
        show("prod (%r, %r) (%r, %r)" % (v.real, v.imag, u.real, u.imag), lambda: np.prod(np.array([v, u])))
        if v == v and u == u:
            show("cumprod (%r, %r) (%r, %r)" % (v.real, v.imag, u.real, u.imag), lambda: np.cumprod(np.array([v, u])))
M = np.array([[complex(inf, 0), 1], [2, complex(0, inf)]])
show("prod axis 0", lambda: np.prod(M, axis=0))
show("prod axis 1", lambda: np.prod(M, axis=1))
show("cumprod axis 1", lambda: np.cumprod(M, axis=1))
show("cumprod axis 0", lambda: np.cumprod(M, axis=0))
show("prod initial", lambda: np.prod(np.array([complex(inf, 0)]), initial=2))
show("prod where", lambda: np.prod(np.array([complex(inf, 0), 2]), where=[True, False]))
show("prod empty", lambda: np.prod(np.array([], complex)))
show("prod long", lambda: np.prod(np.array([complex(inf, 0)] * 20)))
show("nanprod", lambda: np.nanprod(np.array([complex(inf, 0)])))
show("prod finite", lambda: np.prod(np.array([1 + 2j, 3 - 1j, 0.5 + 0.25j, -2 + 1j])))
with np.errstate(all="ignore"):
    show("prod errstate ignore", lambda: np.prod([complex(inf, 0)]))
show("scalar multiply", lambda: np.complex128(complex(inf, 0)) * np.complex128(1))
show("scalar multiply 1j", lambda: np.complex128(complex(inf, 0)) * 1j)
show("multiply", lambda: np.array([complex(inf, 0)]) * (1 + 0j))
for z in grid:
    for d in (0j, 1 + 0j, 2j, complex(inf, 0), complex(nan, 0)):
        show("divide (%r, %r) (%r, %r)" % (z.real, z.imag, d.real, d.imag), lambda: np.divide(np.array([z]), np.array([d])))
    show("reciprocal (%r, %r)" % (z.real, z.imag), lambda: np.reciprocal(np.array([z])))

# float_power: NumPy's loops are float64 and complex128
show("float_power complex array", lambda: np.float_power(np.array([1 + 2j]), 2))
show("float_power complex", lambda: np.float_power(1 + 2j, 2))
show("float_power complex64", lambda: np.float_power(np.complex64(1 + 2j), 2))
show("float_power complex exponent", lambda: np.float_power(2, 1j))
show("float_power int8", lambda: np.float_power(np.array([2], np.int8), np.array([3], np.int8)))
show("float_power float32", lambda: np.float_power(np.float32(2), 3))
show("float_power complex 0.5", lambda: np.float_power(np.array([1 + 2j]), np.array([0.5])))
show("float_power ints", lambda: np.float_power(2, 3))
show("float_power list", lambda: np.float_power([2, 3], -1))
show("float_power complex 3", lambda: np.float_power(np.array([1 + 2j]), 3))
show("float_power bool", lambda: np.float_power(True, 2))

# absolute: dtype= names the output of its complex loops (complex64 to float32, complex128 to float64)
for x, d, cast in ((np.complex64(1 + 2j), "float32", "unsafe"), (np.complex64(1 + 2j), "float64", "unsafe"),
                   (np.complex128(1 + 2j), "float32", "unsafe"), (np.complex128(1 + 2j), "float64", "same_kind"),
                   (np.array([3 + 4j], np.complex64), "float32", "same_kind"), (np.array([3 + 4j]), "float32", "same_kind"),
                   (np.array([3 + 4j]), "complex128", "same_kind"), (np.array([3 + 4j], np.complex64), "float64", "same_kind"),
                   (np.array([3 + 4j], np.complex64), "complex64", "same_kind"), (np.array([3 + 4j], np.complex64), "float64", "unsafe"),
                   (np.array([-3.0]), "float32", "same_kind"), (np.array([-3.0]), "float32", "unsafe"), (3 + 4j, "float32", "same_kind"),
                   (np.array([3 + 4j]), "int64", "unsafe"), (np.array([3 + 4j]), "float32", "unsafe")):
    show("absolute %r dtype=%s casting=%s" % (x, d, cast), lambda: np.absolute(x, dtype=d, casting=cast))
show("absolute out float32", lambda: np.absolute(np.array([3 + 4j]), out=np.zeros(1, np.float32), casting="unsafe"))

# shifts: a count not below the bit width as an unsigned number (a negative one too) shifts everything out
for t in ("int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64"):
    T = np.dtype(t).type
    bits = np.dtype(t).itemsize * 8
    xs = [0, 1, 3, -7, -1, 100] if t[0] == "i" else [0, 1, 3, 100, 255]
    ss = [0, 1, 2, bits - 1, bits, bits + 1, 63, 64, 65, 100] + ([-1, -2, -64] if t[0] == "i" else [])
    for f in ("left_shift", "right_shift"):
        F = getattr(np, f)
        for x in xs:
            print(f, t, x, "scalars", [repr(F(T(x), T(s))) for s in ss])
            print(f, t, x, "arrays", F(np.array([x] * len(ss), dtype=t), np.array(ss, dtype=t)).tolist())
            print(f, t, x, "operator", [repr(T(x) << T(s) if f == "left_shift" else T(x) >> T(s)) for s in ss])
show("left_shift int8 -7 -1", lambda: np.left_shift(np.int8(-7), -1))
show("left_shift python", lambda: np.left_shift(1, 64))
show("right_shift python", lambda: np.right_shift(-1, 64))
show("right_shift negative count", lambda: np.right_shift(5, -1))
show("array << 9", lambda: np.array([1], np.int8) << 9)
show("array >> 9", lambda: np.array([-100], np.int8) >> 9)
show("uint8 << int8", lambda: np.left_shift(np.array([1], np.uint8), np.array([9], np.int8)))
show("int8 >> uint8", lambda: np.right_shift(np.array([-128], np.int8), np.array([200], np.uint8)))
show("int64 << uint64", lambda: np.left_shift(np.int64(5), np.uint64(2)))

# integer scalars' bitwise operators: the ufunc in their dtype
for tag, f in (("int8 &", lambda: np.int8(-100) & np.int8(2)), ("int8 |", lambda: np.int8(-100) | np.int8(3)),
               ("int8 ^", lambda: np.int8(-100) ^ 5), ("int8 << 2", lambda: np.int8(-100) << 2),
               ("uint8 << uint8", lambda: np.uint8(3) << np.uint8(7)), ("3 << uint8", lambda: 3 << np.uint8(7)),
               ("int16 << int16", lambda: np.int16(3) << np.int16(17)), ("~int8", lambda: ~np.int8(5)),
               ("~uint8", lambda: ~np.uint8(5)), ("5 & int16", lambda: 5 & np.int16(3)),
               ("int8 & int16 array", lambda: np.int8(3) & np.array([1, 2], np.int16)), ("int32 ^ True", lambda: np.int32(7) ^ True),
               ("uint8 | int8", lambda: np.uint8(200) | np.int8(1)), ("int8 & 1.5", lambda: np.int8(1) & 1.5),
               ("int8 & 300", lambda: np.int8(3) & 300), ("int64 & int64 past 2**53", lambda: np.int64(2**60 + 1) & np.int64(3)),
               ("int64 | int past 2**53", lambda: np.int64(2**60 + 1) | 6), ("uint64 ^", lambda: np.uint64(2**64 - 1) ^ np.uint64(1)),
               ("uint64 >>", lambda: np.uint64(2**64 - 1) >> np.uint64(60)), ("int64 >> 62", lambda: np.int64(-2**63) >> 62),
               ("int64 << 63", lambda: np.int64(1) << 63), ("~int64 past 2**53", lambda: ~np.int64(2**60 + 1)),
               ("~uint64 past 2**53", lambda: ~np.uint64(2**63 + 5)), ("uint64 << 3", lambda: np.uint64(2**63 + 5) << 3),
               ("int64 >> 70", lambda: np.int64(-2**62 - 3) >> 70), ("bitwise_and float", lambda: np.bitwise_and(np.int8(1), 1.5))):
    show(tag, f)

# integer reciprocal: 1.0 / x converted to the type, 1 / 0's warnings (divide by zero, then invalid for the cast)
for t in ("int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64"):
    T = np.dtype(t).type
    for v in (0, 1, -1, 2, -2, 3, 127):
        if t[0] == "u" and v < 0:
            continue
        show("reciprocal %s %d" % (t, v), lambda: np.reciprocal(T(v)))
    show("reciprocal %s array" % t, lambda: np.reciprocal(np.array([0, 1, 2, 0], dtype=t)))
show("reciprocal bool array", lambda: np.reciprocal(np.array([True, False])))
show("reciprocal python 0", lambda: np.reciprocal(0))
with np.errstate(divide="ignore"):
    show("reciprocal divide=ignore", lambda: np.reciprocal(np.int32(0)))
with np.errstate(invalid="ignore"):
    show("reciprocal invalid=ignore", lambda: np.reciprocal(np.int32(0)))
with np.errstate(all="raise"):
    show("reciprocal all=raise", lambda: np.reciprocal(np.int32(0)))
with np.errstate(invalid="raise"):
    show("reciprocal invalid=raise", lambda: np.reciprocal(np.int32(0)))

# heaviside: NaN for NaN, 0 below zero, x2 at zero, 1 above; a ufunc (float32 and float64 loops here)
for x in (nan, -inf, -1.0, -0.0, 0.0, 1.0, inf):
    for y in (nan, 0.5, 2.0, -0.0, inf):
        show("heaviside %r %r" % (x, y), lambda: np.heaviside(x, y))
show("heaviside array", lambda: np.heaviside(np.array([nan, -1, 0, 2]), 0.5))
show("heaviside int64", lambda: np.heaviside(np.array([-1, 0, 2]), 1))
show("heaviside int64 arrays", lambda: np.heaviside(np.array([-1, 0, 2]), np.array([3, 4, 5])))
show("heaviside int16", lambda: np.heaviside(np.array([-1, 0, 2], np.int16), np.int16(7)))
show("heaviside float32", lambda: np.heaviside(np.array([nan, -1, 0, 2], np.float32), np.float32(0.5)))
show("heaviside float32 python float", lambda: np.heaviside(np.array([nan, -1, 0, 2], np.float32), 0.5))
show("heaviside float32 float64", lambda: np.heaviside(np.array([0], np.float32), np.float64(0.5)))
show("heaviside python ints", lambda: np.heaviside(0, 3))
show("heaviside complex", lambda: np.heaviside(1j, 3))
show("heaviside list", lambda: np.heaviside([-1, 0, nan], [2, 2, 2]))
show("heaviside float64 scalar", lambda: np.heaviside(np.float64(nan), 2.0))
show("heaviside out", lambda: np.heaviside(np.array([0.0, 1.0]), 0.5, out=np.zeros(2)))
show("heaviside dtype", lambda: np.heaviside(np.array([0.0, 1.0]), 0.5, dtype=np.float32))
show("heaviside where", lambda: np.heaviside(np.array([0.0, 1.0, -1.0]), 0.5, where=np.array([True, False, True]), out=np.full(3, 9.0)))
show("heaviside type", lambda: (np.heaviside.__name__, type(np.heaviside).__name__, np.heaviside.nin))

# (review of the first round) an explicit initial=None: no identity, the product from the first element
a1 = np.array([complex(inf, 0)])
show("prod initial=None", lambda: np.prod(a1, initial=None))
show("multiply.reduce initial=None", lambda: np.multiply.reduce(a1, initial=None))
show("prod initial=None two", lambda: np.prod(np.array([complex(inf, 0), 2]), initial=None))
show("prod initial=None axis 0", lambda: np.prod(np.array([[complex(inf, 0), 2], [1j, 3]]), axis=0, initial=None))
# (a lane where= leaves out raises nothing, under 'raise' too)
with np.errstate(all="raise"):
    show("where reciprocal int32 0", lambda: np.reciprocal(np.array([0], np.int32), out=np.array([42], np.int32), where=[False]))
    show("where exp", lambda: np.exp(np.array([complex(inf, inf), 1]), out=np.zeros(2, complex), where=[False, True]))
    show("where multiply", lambda: np.multiply(np.array([complex(inf, 0), 2]), 1 + 0j, out=np.zeros(2, complex), where=[False, True]))
    show("where reciprocal scalar", lambda: np.reciprocal(np.int32(0), out=np.array(5, np.int32), where=False))
# (complex64 power and prod in single precision)
x64 = np.complex64(2e19 + 2e19j)
show("complex64 power 2", lambda: np.power(x64, 2))
show("complex64 power 3", lambda: np.power(np.array([x64]), 3))
show("complex64 power -2", lambda: np.power(np.array([np.complex64(1e-30 + 1e-30j)]), -2))
show("complex64 power 7", lambda: np.power(np.complex64(1.1 + 0.3j), 7))
show("complex64 prod", lambda: np.prod(np.array([x64, x64])))
show("complex64 prod finite", lambda: np.prod(np.array([1.1 + 0.3j, 0.7 - 0.2j, 3 + 1j], np.complex64)))
# (a Python int out of an int64 or uint64 scalar's range)
show("uint64 past 2**53 << -1", lambda: np.uint64(2**53 + 1) << -1)
show("uint64 past 2**53 & -1", lambda: np.uint64(2**53 + 1) & -1)
show("int64 past 2**53 | 2**64", lambda: np.int64(2**60) | 2**64)
# (out= written before the FloatingPointError)
for tag, f in (("multiply", lambda o: np.multiply(a1, 1, out=o)), ("exp", lambda o: np.exp(np.array([complex(inf, -inf)]), o))):
    o = np.array([42 + 0j])
    with np.errstate(invalid="raise"):
        try:
            f(o)
            print("out then raise", tag, "| no error")
        except FloatingPointError as e:
            print("out then raise", tag, "|", e, repr(float(o[0].real)), repr(float(o[0].imag)))
# (float_power is a ufunc)
show("float_power where out", lambda: np.float_power([1 + 2j, 1 + 2j], 2, where=[True, False], out=np.array([9 + 0j, 9 + 0j])))
show("float_power warning name", lambda: np.float_power(np.array([0j]), -1 + 0j))
show("float_power dtype float32", lambda: np.float_power(np.array([2.0]), 2, dtype=np.float32))
show("float_power type", lambda: (np.float_power.__name__, type(np.float_power).__name__, np.float_power.nin))
# (the elementwise complex multiply's warnings, each pair alone, where no part is NaN: with one, NumPy's loop warns as
# its CPU dispatch fuses it or not (NUMPY.md); and NumPy's scalar math's, which is unfused, for every pair)
for z in grid:
    for w in grid:
        if z == z and w == w:
            show("multiply (%r, %r) (%r, %r)" % (z.real, z.imag, w.real, w.imag), lambda: np.multiply(np.complex128(z), np.complex128(w)))
        show("scalar * (%r, %r) (%r, %r)" % (z.real, z.imag, w.real, w.imag), lambda: np.complex128(z) * np.complex128(w))
# (review of the third round) int64 with uint64: no bitwise loop, whatever the values; past 2**53 too
show("int64 past 2**53 & uint64", lambda: np.int64(2**60 + 1) & np.uint64(1))
show("uint64 past 2**53 << int64", lambda: np.uint64(2**60 + 1) << np.int64(1))
show("uint64 past 2**63 & int8", lambda: np.uint64(2**63 + 1) & np.int8(1))
show("int8 & uint64 past 2**53", lambda: np.int8(3) & np.uint64(2**60))
show("int64 past 2**53 & float", lambda: np.int64(2**60 + 1) & 1.0)
show("int64 past 2**53 ufunc", lambda: np.bitwise_and(np.int64(2**60 + 1), np.int64(3)))
show("int64 past 2**53 ops", lambda: (np.int64(2**60 + 1) ^ np.int32(1), np.uint64(2**64 - 1) >> np.uint8(70), np.int64(-2**62 - 3) >> 64,
                                      7 << np.int64(2**60), ~np.uint64(2**63 + 5), np.invert(np.int64(-2**63))))
# (complex64's power, multiply and divide in single precision: an intermediate past float32's range)
show("complex64 power intermediate overflow", lambda: np.power(np.complex64(16), np.complex64(complex(0, 3e38))))
show("complex64 power array", lambda: np.power(np.array([16, 2 + 1j], np.complex64), np.array([3e38j, 0.5 + 0.25j], np.complex64)))
show("complex64 scalar multiply overflow", lambda: x64 * x64)
a38 = np.array([2e38 + 2e38j, 3 - 4j], dtype=np.complex64)
show("complex64 divide overflow", lambda: np.divide(a38, a38[::-1]))
show("complex64 divide itself", lambda: np.divide(a38, a38))
show("complex64 scalar divide", lambda: a38[0] / a38[0])
show("complex64 divide python complex", lambda: np.divide(np.array([1 + 1j], np.complex64), 0.1 + 0.3j))
# (a complex product's out= written before np.errstate's FloatingPointError: prod, reduce, cumprod, accumulate)
for tag, shape, f in (("prod", (), lambda o: np.prod(a1, out=o)), ("multiply.reduce", (), lambda o: np.multiply.reduce(a1, out=o)),
                      ("cumprod", (2,), lambda o: np.cumprod(np.array([complex(inf, 0), 1]), out=o)),
                      ("multiply.accumulate", (2,), lambda o: np.multiply.accumulate(np.array([complex(inf, 0), 1]), out=o))):
    o = np.full(shape, 42 + 0j)
    with np.errstate(invalid="raise"):
        try:
            f(o)
            print("out then raise", tag, "| no error")
        except FloatingPointError as e:
            print("out then raise", tag, "|", e, [(repr(complex(v).real), repr(complex(v).imag)) for v in o.ravel()])
# (a one-element reduction in the loop's dtype)
i16 = np.array([2], dtype=np.int16)
show("float_power.reduce one", lambda: np.float_power.reduce(i16))
show("heaviside.reduce one", lambda: np.heaviside.reduce(i16))
show("true_divide.reduce one", lambda: np.true_divide.reduce(i16))
show("arctan2.reduce one", lambda: np.arctan2.reduce(np.array([[1], [2]], np.int16), axis=1))
show("float_power.reduce complex64 one", lambda: np.float_power.reduce(np.array([1 + 1j], np.complex64)))
show("float_power.accumulate", lambda: np.float_power.accumulate(np.array([2, 3], np.int16)))
show("logical_xor.reduce one", lambda: np.logical_xor.reduce(np.array([3], np.int16)))
# (out= a tuple of one)
show("float_power out=(None,)", lambda: np.float_power(1 + 2j, 2, out=(None,)))
show("power out=(None,)", lambda: np.power(1 + 2j, 2, out=(None,)))
show("add out=(array,)", lambda: np.add(np.array([1.0]), 2, out=(np.zeros(1),)))
# (review of the fifth round) float_power's loop is pow's for every exponent: no sqrt for 0.5
show("float_power half", lambda: (np.float_power(-inf, 0.5), np.float_power(-0.0, 0.5), np.float_power(np.array([-inf, -0.0, 4.0], np.float32), 0.5)))
show("float_power exponents", lambda: np.float_power(np.array([-inf, -0.0, 0.0, 3.0]), np.array([0.5])))
# (complex64 exp, sin and cos past 88: glibc's float functions' scaling, which can overflow where double's rounding
# would stay finite)
show("complex64 exp overflow", lambda: np.exp(np.complex64(88.72622680664062 + 0.08226699382066727j)))
show("complex64 exp overflow array", lambda: np.exp(np.array([88.72622680664062 + 0.08226699382066727j, 88.7 + 3j, 177.4 + 1j, 89 - 2j], np.complex64)))
show("complex64 sin cos overflow", lambda: (np.sin(np.array([0.08226699382066727 + 88.72622680664062j, 1 - 177.4j], np.complex64)),
                                            np.cos(np.array([0.08226699382066727 - 88.72622680664062j, -2 + 89j], np.complex64))))
# (wide integer scalars' bitwise operators, whatever their values; a shift by a count past 2**53)
show("uint64 invert", lambda: (~np.uint64(0), np.invert(np.uint64(7)), ~np.int64(5)))
show("uint64 shifts", lambda: (np.uint64(1) << 2**53 + 1, np.int64(-5) >> 2**53 + 1, np.uint64(1) << np.uint64(63), np.int64(1) << 63))
show("uint64 & -1", lambda: np.uint64(5) & -1)
show("int8 & big", lambda: np.int8(5) & 2**53 + 1)
show("array shift past 2**53", lambda: (np.left_shift(np.array([1], np.uint64), 2**53 + 1), np.right_shift(np.array([-4], np.int64), 2**53 + 1)))
# (the generic reductions take where= and initial (in the loop's dtype), and resolve their loop as NumPy's)
r2 = np.array([2.0, 3.0])
m2 = np.array([[2.0, 3.0], [5.0, 7.0]])
# (not power's or arctan2's float64 reductions: their AVX-512 loops drop elements, NUMPY.md)
for u in (np.float_power, np.heaviside, np.subtract, np.true_divide):
    n = u.__name__
    show(n + ".reduce where initial", lambda: u.reduce(r2, initial=4.0, where=[False, True]))
    show(n + ".reduce where no initial", lambda: u.reduce(r2, where=[False, True]))
    show(n + ".reduce where 2d", lambda: (u.reduce(m2, axis=0, where=[[False, True], [True, True]], initial=4.0),
                                          u.reduce(m2, axis=1, where=[[False, True], [True, True]], initial=4.0, keepdims=True)))
    show(n + ".reduce where broadcast", lambda: u.reduce(m2, axis=0, where=[False, True], initial=4.0))
    show(n + ".reduce where none", lambda: u.reduce(r2, where=[False, False], initial=4.0))
    show(n + ".reduce initial int", lambda: u.reduce(np.array([2, 3]), initial=2.5))
    show(n + ".reduce out int16", lambda: [u.reduce(np.arange(2, 2 + k).astype(np.int16), out=np.array(0, np.int16)) for k in (1, 2, 3)])
show("float_power.reduce dtype float32", lambda: np.float_power.reduce([2.0], dtype=np.float32))
show("float_power.reduce out float32", lambda: np.float_power.reduce(np.array([2.0, 3.0], np.float32), out=np.array(0, np.float32)))
show("logical_or.reduce out bool", lambda: np.logical_or.reduce(np.array([1, 0]), out=np.array(False)))
# (an out of the wrong shape refused before computing: out untouched, no floating-point error)
for tag, f, shape in (("cumprod", lambda o: np.cumprod([complex(inf, 0), 1, 1], out=o), (2,)),
                      ("prod", lambda o: np.prod([complex(inf, 0)], out=o), (2,)),
                      ("prod axis", lambda o: np.prod(np.array([[complex(inf, 0)], [1]]), axis=0, out=o), (2,))):
    o = np.full(shape, 42 + 0j)
    with np.errstate(invalid="raise"):
        show("wrong out " + tag, lambda: f(o))
    print("wrong out untouched", tag, "|", o.tolist())
# (warnings as errors: out written first, as NumPy's)
for tag, f in (("multiply", lambda o: np.multiply([complex(inf, 0)], 1, out=o)),
               ("multiply.reduce", lambda o: np.multiply.reduce(np.array([[complex(inf, 0)], [1]]), axis=0, out=o))):
    o = np.array([42 + 0j])
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            f(o)
            print("warning error", tag, "| none")
        except RuntimeWarning as e:
            print("warning error", tag, "|", e, [(repr(complex(v).real), repr(complex(v).imag)) for v in o])
# (a reduction's warnings named "reduce" (an accumulation's "accumulate"), once each, initial= or not)
z3 = np.array([complex(inf, 0)] * 3)
show("multiply.reduce initial warning", lambda: np.multiply.reduce([complex(inf, 0)], initial=1 + 0j))
show("multiply.reduce initial 3", lambda: np.multiply.reduce(z3, initial=1 + 0j))
show("multiply.reduce initial where", lambda: np.multiply.reduce(z3, initial=1 + 0j, where=[True, False, True]))
show("subtract.reduce warning", lambda: np.subtract.reduce(z3))
show("subtract.accumulate warning", lambda: np.subtract.accumulate(z3))
show("power.reduce warning", lambda: np.power.reduce(np.array([0j, -1 + 0j, 2 + 0j])))
show("float_power.reduce warning", lambda: np.float_power.reduce(np.array([0j, -1 + 0j, 2 + 0j])))
show("divide.reduce initial warnings", lambda: np.divide.reduce(np.array([0j, 0j]), initial=1 + 0j))
# (complex64 with a Python complex past float32's range: the conversion's overflow, before the loop)
show("complex64 * big complex", lambda: (np.multiply(np.complex64(2), 1e40j), np.complex64(2) * 1e40j))
show("complex64 array + big complex", lambda: np.add(np.array([2], np.complex64), 1e40 + 0j))
o9 = np.array(42 + 0j, np.complex64)
with np.errstate(over="raise", invalid="ignore"):
    show("complex64 power cast raise", lambda: np.power(np.complex64(2), 1e40j, out=o9))
print("complex64 power cast raise out |", repr(complex(o9).real), repr(complex(o9).imag))
# (ufunc.at: every element written, then the floating-point error, named "at")
a_at = np.array([800 + 0j, 1 + 0j])
with np.errstate(over="raise"):
    show("exp.at raise", lambda: np.exp.at(a_at, [0, 1]))
print("exp.at raise a |", [(repr(complex(v).real), repr(complex(v).imag)) for v in a_at])
show("exp.at warn", lambda: np.exp.at(np.array([800 + 0j, 1 + 0j]), [0, 1]))
# (shift counts past 2**53, either sign, from a Python int: everything shifted out; out of the dtype's range refused)
show("left_shift 1 wide", lambda: np.left_shift(1, 2**53 + 1))
show("right_shift -4 wide negative", lambda: np.right_shift(np.array([-4], np.int64), -(2**53 + 1)))
show("right_shift uint64 wide negative", lambda: np.right_shift(np.array([4], np.uint64), -(2**53 + 2)))
show("left_shift int64 wide negative dtype", lambda: np.left_shift(np.array([4], np.int64), -(2**53 + 1), dtype=np.int64))
show("right_shift int8 wide dtype int64", lambda: np.right_shift(np.array([4], np.int8), 2**53 + 1, dtype=np.int64))
o_sh = np.ones(2, np.uint64)
show("left_shift uint64 wide dtype out", lambda: np.left_shift(np.array([1, 2], np.uint64), 2**53 + 1, dtype=np.uint64, out=o_sh))
print("left_shift uint64 wide dtype out o |", o_sh.tolist())
# (float_power's and heaviside's reductions: no identity, so a mask needs initial; the mask checked; the loop's dtype for
# an empty operand and a 0-d one)
i16 = np.array([2, 3], np.int16)
for n in ("float_power", "heaviside"):
    u = getattr(np, n)
    show(n + ".reduce where all True", lambda: u.reduce(i16, where=[True, True]))
    show(n + ".reduce where int32", lambda: u.reduce(i16, initial=2, where=np.array([0, 1], np.int32)))
    show(n + ".reduce empty initial", lambda: u.reduce(np.array([], np.int16), initial=2))
    show(n + ".reduce 0-d", lambda: u.reduce(np.array(2, np.int16)))
    show(n + ".reduce 0-d keepdims", lambda: u.reduce(np.array(2, np.int16), keepdims=True))
show("float_power.reduce empty str", lambda: np.float_power.reduce(np.array([], "U1"), initial=2))
show("subtract.reduce empty int16 initial", lambda: np.subtract.reduce(np.array([], np.int16), initial=2))
show("subtract.reduce where all True", lambda: np.subtract.reduce(np.array([1, 2]), where=[True, True]))
show("bitwise_or.reduce where all True", lambda: np.bitwise_or.reduce(np.array([1, 2]), where=[True, True]))
# (a reduction's flags kept together and given in NumPy's order: overflow before an earlier row's invalid)
r6 = np.array([[0j, 1e200 + 0j], [-1 + 0j, 1 + 0j], [1 + 0j, 2 + 0j]])
with np.errstate(over="raise", invalid="raise"):
    show("float_power.reduce over before invalid", lambda: np.float_power.reduce(r6))
show("float_power.reduce warnings order", lambda: np.float_power.reduce(r6))
# (an operand converted to a complex64 or float32 loop past its range: 'overflow encountered in cast', before the loop)
with np.errstate(over="raise", invalid="ignore"):
    show("complex64 power dtype cast raise", lambda: np.power(np.complex64(2), 1e40j, dtype=np.complex64))
    o7 = np.array(42 + 0j, np.complex64)
    show("complex64 power where False cast raise", lambda: np.power(np.complex64(2), 1e40j, where=False, out=o7))
    print("complex64 power where False out |", repr(complex(o7).real), repr(complex(o7).imag))
    show("heaviside float32 cast raise", lambda: np.heaviside(np.array([0., 1.]), np.array([1e40, 2.]), dtype=np.float32))
show("multiply float32 dtype cast", lambda: np.multiply(np.array([1e40, 1.]), 1, dtype=np.float32))
o7b = np.zeros(2, np.complex64)
show("complex64 power where cast once", lambda: np.power(np.array([2, 2], np.complex64), 1e40j, where=[False, True], out=o7b))
o7c = np.zeros(2, np.complex64)
show("complex64 power masked lane not cast", lambda: np.power(np.complex64(2), np.array([1e40j, 1]), where=[False, True], out=o7c))
# (complex128 narrowed to complex64 in prod and cumprod: the conversion's overflow)
b8 = np.array([1e40 + 0j], np.complex128)
show("prod complex64 narrowing", lambda: np.prod(b8, dtype=np.complex64))
show("prod complex64 narrowing 2", lambda: np.prod(np.array([1e40 + 0j, 1]), dtype=np.complex64))
show("cumprod complex64 narrowing", lambda: np.cumprod(b8, dtype=np.complex64))
show("cumsum complex64 narrowing", lambda: np.cumsum(b8, dtype=np.complex64))
# (float_power's keywords and loop signatures, as NumPy's)
for sig in ("dd->d", ("d", "d", "d"), "DD->D", (None, None, "d"), "ff->f", "ii->d"):
    show("float_power signature %r" % (sig,), lambda: np.float_power(2, 3, signature=sig))
for k, v in (("dummy", True), ("order", "K"), ("subok", True), ("axes", None), ("keepdims", False)):
    show("float_power keyword " + k, lambda: np.float_power(2, 3, **{k: v}))
# (complex power: glibc's cpow, whose clog takes glibc's hypot (one ulp above the exact |z| here))
show("complex power glibc hypot", lambda: np.power(np.complex128(4.547604047326198 + 4.152298160880996j),
                                                   np.complex128(3.8817965056543926 + 1.9657790419364387j)))
# (a wide shifted value with dtype= is not clamped like a wide count: NumPy's value, or Sagebrush's refusal of int64
# values past 2**53, as on master)
try:
    r_sh = int(np.right_shift(2**53 + 1, 1, dtype=np.int64))
except NotImplementedError:
    r_sh = None
print("right_shift wide value dtype |", r_sh in (2**52, None))
# (a 0-d operand's reduction: axis 0, -1 or () is no axis; a float or bool axis refused; out checked against the 0-d
# result before anything is written)
d0 = np.array(2, np.int16)
for n in ("subtract", "float_power", "heaviside"):
    u = getattr(np, n)
    for ax in (0, -1, (), 1, 0.0, True):
        show("%s.reduce 0-d axis %r" % (n, ax), lambda: u.reduce(d0, axis=ax))
    o0 = np.full(2, 99.)
    show(n + ".reduce 0-d out wrong ndim", lambda: u.reduce(d0, out=o0))
    print(n + ".reduce 0-d out wrong ndim o |", o0.tolist())
    o0 = np.full((), 99.)
    show(n + ".reduce 0-d out", lambda: u.reduce(d0, out=o0))
    print(n + ".reduce 0-d out o |", o0.tolist())
# (absolute of complex128 into float32 by unsafe casting: the real part converted, the imaginary part dropped)
with np.errstate(over="raise"):
    show("absolute float32 unsafe big imag", lambda: np.absolute(np.array([3 + 1e40j]), dtype=np.float32, casting="unsafe"))
# (float_power's signature as NumPy parses it; sig= its other name)
for sig in ("dd->dd", "d", "dd", "", "float64", ("d", "d"), ["d", "d", "d"], None, (None, None, None)):
    show("float_power signature %r" % (sig,), lambda: np.float_power(2, 3, signature=sig))
show("float_power sig", lambda: np.float_power(2, 3, sig="dd->d"))
show("float_power sig and signature", lambda: np.float_power(2, 3, sig="dd->d", signature="dd->d"))
show("float_power signature and dtype", lambda: np.float_power(2, 3, signature="dd->d", dtype=np.float64))
# (a masked call's array operand converted to float32 in its loop, every lane: out written, then the overflow named for
# the ufunc; a scalar converted before, out untouched)
for mode in ("raise", "warn"):
    with np.errstate(over=mode):
        for n in ("heaviside", "add", "power"):
            for wm in ([False, True], [True, True], [False, False]):
                o6 = np.array([42., 43.], np.float32)
                show("%s masked float32 %s %r" % (n, mode, wm),
                     lambda: getattr(np, n)([0., 1.], np.array([1e40, 1.]), dtype=np.float32, where=wm, out=o6))
                print("%s masked float32 %s %r o |" % (n, mode, wm), o6.tolist())
# (cumprod and cumsum narrowing into out: the conversion's overflow before out is written)
for mode in ("raise", "warn"):
    with np.errstate(over=mode):
        for n in ("cumprod", "cumsum"):
            o8 = np.array([42 + 0j], np.complex64)
            show("%s complex64 out %s" % (n, mode), lambda: getattr(np, n)(b8, dtype=np.complex64, out=o8))
            print("%s complex64 out %s o |" % (n, mode), [(repr(v.real), repr(v.imag)) for v in o8.tolist()])
# (review r0950: a masked absolute's loop clears the cast's overflow once a lane is computed; the shapes checked before
# a masked cast; an accumulation's axis, then its loop, then out's size, before the cast; float_power's signature with
# an explicit dtype=None or an array entry refused)
with np.errstate(over="raise"):
    for n in ("absolute", "negative", "maximum", "fmin", "sign"):
        for wm in ([True], [False]):
            o9 = np.array([99.], np.float32)
            show("%s masked float32 clears %r" % (n, wm), lambda: getattr(np, n)(
                *[np.array([1e40 + 3j if n == "absolute" else 1e40])] * getattr(np, n).nin, dtype=np.float32,
                casting="unsafe", where=wm, out=o9))
            print("%s masked float32 clears %r o |" % (n, wm), o9.tolist())
    show("add masked float32 shapes", lambda: np.add([0., 1., 2.], [1e40, 1.], dtype=np.float32, where=[False], out=None))
    show("absolute masked 0-d float32 out shape", lambda: np.absolute(np.array(1e40), dtype=np.float32,
                                                                       where=[False, False], out=np.array([42.], np.float32)))
    for ax in (1, -2, 1.0, True, None):
        o9 = np.array([42 + 0j], np.complex64)
        show("cumprod complex64 axis %r" % (ax,), lambda: np.multiply.accumulate(np.array([1e40 + 0j]), axis=ax,
                                                                                 dtype=np.complex64, out=o9))
        print("cumprod complex64 axis %r o |" % (ax,), [(repr(v.real), repr(v.imag)) for v in o9.tolist()])
    show("cumprod axis before out size", lambda: np.cumprod(np.array([[1.]]), axis=2, out=np.zeros(3)))
    show("accumulate axis None 2-d", lambda: np.add.accumulate(np.array([[1., 2.]]), axis=None, out=np.zeros((1, 2))))
    o9 = np.array([42.], np.float32)
    show("float_power.accumulate float32", lambda: np.float_power.accumulate(np.array([1e40]), dtype=np.float32, out=o9))
    show("float_power.accumulate float32 out size", lambda: np.float_power.accumulate(np.array([1e40]), dtype=np.float32,
                                                                                       out=np.zeros(2, np.float32)))
    print("float_power.accumulate float32 o |", o9.tolist())
for kw in ({"sig": "dd->d", "dtype": None}, {"signature": None, "dtype": None},
           {"signature": (np.array(0.), None, None)}, {"signature": (None, np.array([0.]), None)},
           {"signature": (np.float64(0), None, None)}):
    show("float_power %r" % (kw,), lambda: np.float_power(2, 3, **kw))
# (KNOWN: whether NumPy's float32 tanh loop clears a masked call's cast overflow depends on its SIMD dispatch (it does
# with AVX2, not on the baseline); Sagebrush keeps the overflow, as the baseline loop does)
import sys

with np.errstate(over="raise"):
    try:
        np.tanh(np.array([1e40]), dtype=np.float32, where=[True], out=np.zeros(1, np.float32))
        r9 = "no error"
    except FloatingPointError:
        r9 = "overflow"
print("tanh masked float32 KNOWN |", r9 == "overflow" if sys.implementation.name == "pyjs" else r9 in ("overflow", "no error"))
