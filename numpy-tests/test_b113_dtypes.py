# B113's dtype edge cases, as NumPy 2.5 on x86-64 Linux: 32-bit integer products modulo 2**32 (multiply, square,
# out=, strided, dot, matmul, accumulate, at, einsum, convolve) and exact int64 dot products; narrow integer powers
# by repeated squaring in the dtype; complex64 scalars of float32 parts; complex64 arithmetic in float32 with a weak
# Python scalar cast first; complex multiply and square as NumPy's fused (FMA) SIMD loop, division by Smith's method;
# maximum and minimum of signed zeros, fmax.reduce's; string truth; astype's casting= and copy=False; exact int64
# sums; float ufuncs of integer arrays and Python ints; empty bitwise reductions; shape checks; unique's complex NaNs
# and signed zeros; complex sign and isinf; single-character dtype codes.
# (Values printed by repr or float.hex, so signed zeros and last bits show; warnings as category and text.
# fmax/fmin of equal zeros elementwise and the length-dependent SIMD casts of NaN are left out: NumPy's results
# there depend on the CPU's vector width.)
import numpy as np, warnings

inf, nan = float("inf"), float("nan")
A = lambda d, x: np.array(x, dtype=d)


def fmt(r):
    if isinstance(r, tuple):
        return "(" + ", ".join(fmt(x) for x in r) + ")"
    if isinstance(r, np.ndarray):
        if r.dtype.kind == "c":
            return "%s %s %s" % (r.dtype.name, r.shape, [(float(v.real).hex(), float(v.imag).hex()) for v in r.ravel()])
        if r.dtype.kind == "f":
            return "%s %s %s" % (r.dtype.name, r.shape, [float(v).hex() for v in r.ravel()])
        return "%s %s %s" % (r.dtype.name, r.shape, r.tolist())
    if isinstance(r, (complex, np.complexfloating)):
        return "%s (%s, %s)" % (type(r).__name__, float(complex(r).real).hex(), float(complex(r).imag).hex())
    if isinstance(r, (float, np.floating)):
        return "%s %s" % (type(r).__name__, float(r).hex())
    return "%s %r" % (type(r).__name__, r)


def show(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = fmt(f())
        except Exception as e:
            r = "!! %s %s" % (type(e).__name__, e)
    print(tag, "|", r, [(x.category.__name__, str(x.message)) for x in w])


M = 2147483647
U = 4294967295

# 1. 32-bit products wrap modulo 2**32
show("square i4", lambda: np.square(A("i4", [M, -M, 46341, -2147483648])))
show("square u4", lambda: np.square(A("u4", [U, 65536, 3000000000])))
show("multiply i4", lambda: np.multiply(A("i4", [M, M - 2, 123456789]), A("i4", [M, -M, 987654321])))
show("multiply u4", lambda: A("u4", [U, 3000000000]) * A("u4", [U, 3000000001]))
show("multiply i4 scalar", lambda: A("i4", [M, 3, -M]) * M)
show("multiply i4 numpy scalars", lambda: np.multiply(np.int32(M), np.int32(M)))
show("multiply i4 out", lambda: np.multiply(A("i4", [M]), A("i4", [M]), out=np.zeros(1, "i4")))
show("multiply i4 strided", lambda: A("i4", [M, 0, M - 1, 0, M - 2])[::2] * A("i4", [M, M, M]))
show("multiply i4 broadcast", lambda: np.multiply(A("i4", [[M], [M - 1]]), A("i4", [M, 5])))
show("multiply.outer i4", lambda: np.multiply.outer(A("i4", [M]), A("i4", [M, M - 5])))
show("multiply.reduce i4", lambda: np.multiply.reduce(A("i4", [M, M, 3]), dtype="i4"))
show("multiply.accumulate i4", lambda: np.multiply.accumulate(A("i4", [M, M, M]), dtype="i4"))
show("multiply.accumulate u4", lambda: np.multiply.accumulate(A("u4", [U, U, 7]), dtype="u4"))
show("prod u4", lambda: np.prod(A("u4", [U] * 3), dtype="u4"))


def at_mul():
    a = A("i4", [M, 5])
    np.multiply.at(a, [0, 0, 1], M)
    return a


show("multiply.at i4", at_mul)
show("dot i4", lambda: np.dot(A("i4", [[M, M], [1, 2]]), A("i4", [[M], [M]])))
show("dot i4 1-d", lambda: np.dot(A("i4", [M, M - 7, 99]), A("i4", [M, 3, -M])))
show("matmul i4", lambda: np.matmul(A("i4", [[M, 2, -3]] * 5), A("i4", [[M] * 7, [M - 1] * 7, [5] * 7])))
show("matmul u4", lambda: np.matmul(A("u4", [[U]]), A("u4", [[U]])))
show("matmul i4 40", lambda: (A("i4", [[M - i for i in range(40)]] * 40) @ A("i4", [[M] * 40] * 40))[0, :4])
show("dot u4 70", lambda: np.dot(A("u4", [U] * 70), A("u4", [U] * 70)))
show("dot i2 70", lambda: np.dot(A("i2", [32767] * 70), A("i2", [32767] * 70)))
show("inner i4", lambda: np.inner(A("i4", [M, M]), A("i4", [M, 3])))
show("einsum i4", lambda: np.einsum("i,i->", A("i4", [M, M]), A("i4", [M, 3])))
show("convolve i4", lambda: np.convolve(A("i4", [M, M]), A("i4", [M, 2])))
show("convolve u1", lambda: np.convolve(A("u1", [200, 100]), A("u1", [3, 255])))
show("dot i8 exact", lambda: np.dot(A("i8", [3037000499] * 2), A("i8", [3037000499] * 2)))
show("matmul i8 exact", lambda: A("i8", [[2 ** 40, 2 ** 40, -1]]) @ A("i8", [[2 ** 23], [-2 ** 23], [5]]))

# 2. integer powers by repeated squaring in the dtype
for d, x, e in [("u1", 3, 34), ("u1", 3, 255), ("u1", 7, 200), ("i1", -3, 5), ("i1", -3, 127), ("u2", 7, 1000),
                ("i2", 3, 20), ("i4", M, 3), ("u4", U, 5), ("i4", 3, 41), ("u1", 0, 0), ("i2", -1, 32767)]:
    show("power %s %d %d" % (d, x, e), lambda: np.power(A(d, [x]), e))
show("power i1 array", lambda: np.power(A("i1", [-3]), A("i1", [5, 7, 127])))
show("power u1 scalars", lambda: np.power(np.uint8(3), np.uint8(255)))
show("power u1 operator", lambda: np.uint8(3) ** 34)
show("power i2 operator", lambda: np.int16(-7) ** 33)
show("power i4 negative", lambda: np.power(A("i4", [2]), -1))

# 3. complex64 scalars hold float32 parts
for z in [0.1 + 0.1j, 1j, complex(-0.0, 1), complex(1, -0.0), complex(nan, -inf), complex(0.0, -0.0), 1e-7 + 1e16j,
          complex(0, nan), 1.5 + 2.5j, 2 ** 70]:
    show("complex64 %r" % z, lambda: (repr(np.complex64(z)), str(np.complex64(z)), np.complex64(z)))
show("complex64 real", lambda: (np.complex64(0.1 + 0.1j).real, type(np.complex64(0.1 + 0.1j).real).__name__))
show("complex64 imag", lambda: np.complex64(0.1 + 0.3j).imag)
show("complex128 real", lambda: (np.complex128(1 + 2j).real, np.complex128(1 + 2j).imag))
show("complex64 of float32", lambda: np.complex64(np.float32(0.1)))
show("complex64 two args", lambda: np.complex64(0.1, 0.2))
show("complex64 element", lambda: np.array([0.1 + 0.2j], np.complex64)[0])
show("complex64 times 2", lambda: np.complex64(0.1 + 0.1j) * 2)
show("complex64 plus 0.1", lambda: np.complex64(0.1 + 0.1j) + 0.1)
show("complex64 conjugate", lambda: np.complex64(0.1 + 0.1j).conjugate())
show("complex64 to complex", lambda: complex(np.complex64(0.1)))
show("complex64 equal", lambda: np.complex64(0.1 + 0.1j) == complex(0.1, 0.1))

# 4. complex64 arithmetic in float32, a weak Python scalar cast first
show("c8 add weak float", lambda: np.add(A("c8", [-0.1 + 0j, 0.3 + 0.7j]), 0.1))
show("c8 sub weak complex", lambda: np.subtract(A("c8", [0.3 + 0.7j]), 0.1 + 0.2j))
show("c8 mul weak int", lambda: A("c8", [0.1 + 0.3j]) * 3)
show("c8 div weak float", lambda: A("c8", [1 + 1j]) / 3.0)
show("c8 multiply overflow", lambda: np.multiply(A("c8", [1e20 + 1e20j]), A("c8", [1e20 + 1e20j])))
show("c8 scalar multiply overflow", lambda: np.complex64(1e20 + 1e20j) * np.complex64(1e20 + 1e20j))
show("c8 divide subnormal", lambda: np.divide(A("c8", [1e-40 + 1e-40j]), A("c8", [1e-40 + 1e-40j])))
show("c8 divide", lambda: np.divide(A("c8", [0.1 + 0.7j, 3 - 1j, 1e30 + 1j]), A("c8", [0.3 - 0.2j, 1e-30 + 1e-30j, 7 + 1e30j])))
show("c8 square", lambda: np.square(A("c8", [0.1 + 0.7j, 1e20 + 1e20j, 3e19 + 1e-20j])))
show("c8 reciprocal", lambda: np.reciprocal(A("c8", [0.1 + 0.7j, 3 - 1j])))
show("c16 multiply overflow", lambda: np.multiply(A("c16", [1e200 + 1e200j]), A("c16", [1e200 + 1e200j])))
show("c16 scalar multiply overflow", lambda: np.complex128(1e200 + 1e200j) * np.complex128(1e200 + 1e200j))
show("c16 square overflow", lambda: np.square(A("c16", [1e200 + 1e200j])))
# (the fused loop's flags with infinite and NaN parts)
for x, y in [(complex(inf, nan), 1j), (complex(inf, 1), complex(0, nan)), (complex(nan, 1), complex(inf, 0)),
             (complex(0, nan), complex(inf, 1)), (complex(inf, 0), 0j), (complex(inf, inf), complex(0, nan))]:
    for d in ("c16", "c8"):
        show("%s multiply (%r, %r)" % (d, x, y), lambda: np.multiply(A(d, [x]), A(d, [y])))
        show("%s square %r" % (d, x), lambda: np.square(A(d, [x])))

# (the fused loop's last bits: products of pseudo-random parts, a linear congruential generator on both sides)
state = [12345]


def rnd():
    state[0] = (state[0] * 6364136223846793005 + 1442695040888963407) % 2 ** 64
    return (state[0] >> 11) / 2 ** 53 * 2 - 1


for d in ("c16", "c8"):
    xs = A(d, [complex(rnd(), rnd()) for _ in range(64)])
    ys = A(d, [complex(rnd() * 1e3, rnd() * 1e-3) for _ in range(64)])
    show("%s multiply random" % d, lambda: np.multiply(xs, ys))
    show("%s square random" % d, lambda: np.square(xs))
    show("%s divide random" % d, lambda: np.divide(xs, ys))
    show("%s add random" % d, lambda: np.add(xs, ys))
    show("%s multiply random strided" % d, lambda: np.multiply(xs[::3], ys[1::3]))

# 5. maximum and minimum of signed zeros: the second operand; fmax.reduce and fmin.reduce: the first
for fn in ("maximum", "minimum"):
    for d in ("f4", "f8"):
        for a, b in [(0.0, -0.0), (-0.0, 0.0)]:
            show("%s %s (%r, %r)" % (fn, d, a, b), lambda: getattr(np, fn)(A(d, [a] * 9), A(d, [b] * 9)))
            show("%s %s scalars (%r, %r)" % (fn, d, a, b), lambda: getattr(np, fn)(np.dtype(d).type(a), np.dtype(d).type(b)))
for fn in ("maximum", "minimum", "fmax", "fmin"):
    for d in ("f4", "f8"):
        for x in ([0.0, -0.0], [-0.0, 0.0], [-0.0, 0.0, -0.0, 0.0], [0.0, nan, -0.0], [nan, -0.0, 0.0]):
            show("%s.reduce %s %r" % (fn, d, x), lambda: getattr(np, fn).reduce(A(d, x)))
show("fmax.reduce axis", lambda: np.fmax.reduce(A("f8", [[0.0, -0.0], [-0.0, 0.0]]), axis=0))

# 6. string truth: non-empty
show("count_nonzero U", lambda: np.count_nonzero(A("U2", ["", "a", " ", "0"])))
show("count_nonzero U axis", lambda: np.count_nonzero(A("U1", [["", "a"], ["b", ""]]), axis=1))
show("nonzero U", lambda: np.nonzero(A("U2", ["", "a", "", "bc"])))
show("flatnonzero U", lambda: np.flatnonzero(A("U1", [["", "a"], ["b", ""]])))
show("astype bool U", lambda: A("U2", ["", "a", " ", "0"]).astype(bool))
show("any U", lambda: (np.any(A("U1", [""])), np.any(A("U1", ["", "x"]))))
show("all U", lambda: (np.all(A("U1", ["a", ""])), np.all(A("U1", ["a"]))))

# 7. astype casting= and copy=False
for d in ("?", "i1", "i2", "i4", "i8", "u1", "u2", "u4", "f4", "f8", "c8", "c16"):
    show("astype same_value c16 -> %s" % d, lambda: np.array([3.5 + 1j]).astype(d, casting="same_value"))
for s in ["A('i2', [256]).astype('u1', casting='same_value')", "A('i2', [255]).astype('u1', casting='same_value')",
          "A('i2', [256]).astype('u1', casting='safe')", "A('i2', [256]).astype('u1', casting='same_kind')",
          "A('i2', [256]).astype('f4', casting='same_kind')", "A('f8', [1.5]).astype('i4', casting='same_kind')",
          "A('i2', [256]).astype('i2', casting='no')", "A('i2', [256]).astype('i4', casting='no')",
          "A('i2', [256]).astype('i4', casting='equiv')", "A('f8', [1.5]).astype('i4', casting='same_value')",
          "A('f8', [0.1]).astype('f4', casting='same_value')", "A('f8', [0.5]).astype('f4', casting='same_value')",
          "A('f8', [nan]).astype('f4', casting='same_value')", "A('f8', [nan]).astype('i4', casting='same_value')",
          "A('f8', [inf]).astype('f4', casting='same_value')", "A('f8', [1e300]).astype('f4', casting='same_value')",
          "A('c16', [2 + 0j]).astype('f8', casting='same_value')", "A('i8', [3]).astype('?', casting='same_value')",
          "A('?', [True]).astype('i1', casting='same_value')", "A('f8', [-0.0]).astype('i4', casting='same_value')",
          "A('i8', [300]).astype('u1', casting='same_value')", "A('u1', [3]).astype('i2', casting='safe')",
          "A('u2', [3]).astype('i2', casting='safe')", "A('u2', [3]).astype('i2', casting='same_kind')",
          "A('i2', [256]).astype('u1', casting='bogus')", "A('i8', [1]).astype('i1', casting=None)"]:
    show(s, lambda: eval(s))
for s in ["(lambda a: a.astype('i1', copy=False) is a)(A('i1', [1]))", "(lambda a: a.astype('i2', copy=False) is a)(A('i1', [1]))",
          "(lambda a: a.astype(np.int64, copy=False) is a)(A('i8', [1]))", "(lambda a: a.astype('i8') is a)(A('i8', [1]))",
          "(lambda a: a.astype('i8', copy=False) is a)(np.arange(4)[::2])",
          "(lambda a: a.astype('i8', copy=False, order='C') is a)(np.arange(4)[::2])",
          "(lambda a: a.astype('i8', copy=False, order='F') is a)(np.arange(4).reshape(2, 2))",
          "(lambda a: a.astype('i8', copy=None) is a)(A('i8', [1]))"]:
    show(s, lambda: eval(s))

# 8. int64 sums exactly, a partial sum past 2**53 included
show("sum i8 exact", lambda: np.sum(A("i8", [2 ** 53, 1, -2 ** 53])))
show("sum i8 axis", lambda: np.sum(A("i8", [[2 ** 53, 2 ** 53], [3, -1], [-2 ** 53, -2 ** 53]]), axis=0))
show("sum i8 keepdims", lambda: np.sum(A("i8", [[2 ** 53, 1, -2 ** 53]]), axis=1, keepdims=True))
show("sum i8 wrap", lambda: np.sum(A("i8", [2 ** 62, 2 ** 62, 2 ** 62, 2 ** 62, 7])))
show("sum i4 into i8", lambda: np.sum(A("i4", [M, M, -M])))

# 9. a float ufunc of an integer array and a Python int: the int converted to the loop's float type
for v in [-1, 2 ** 63, 2 ** 70, -2 ** 64, 300, 2 ** 1100]:
    show("true_divide u1 %d" % v, lambda: np.true_divide(A("u1", [1]), v))
show("true_divide i8 2**63", lambda: np.true_divide(A("i8", [1]), 2 ** 63))
show("true_divide 2**63 i8", lambda: np.true_divide(2 ** 63, A("i8", [1])))
show("true_divide bool -1", lambda: np.true_divide(A("?", [1]), -1))
show("divide i1 2**64", lambda: A("i1", [1]) / 2 ** 64)
show("divide u8 -1", lambda: np.true_divide(A("u8", [1]), -1))
show("divide uint8 scalar", lambda: np.divide(np.uint8(1), -1))
show("divide uint8 operator", lambda: np.uint8(1) / -1)
show("arctan2 i2 2**70", lambda: np.arctan2(A("i2", [1]), 2 ** 70))
show("add u1 -1 refused", lambda: np.add(A("u1", [1]), -1))

# 10. empty bitwise reductions: the identity in the dtype
for fn in ("bitwise_and", "bitwise_or", "bitwise_xor"):
    for d in ("?", "i1", "u2", "i8", "u1"):
        show("%s.reduce empty %s" % (fn, d), lambda: getattr(np, fn).reduce(A(d, [])))
show("bitwise_and.reduce empty axis", lambda: np.bitwise_and.reduce(np.zeros((0, 3), "i8"), axis=0))
show("bitwise_and.reduce empty f8", lambda: np.bitwise_and.reduce(A("f8", [])))
show("bitwise_or.reduce empty u1 dtype", lambda: np.bitwise_or.reduce(A("u1", []), dtype="i2"))

# 11. shapes: negative dimensions refused, dimensions past npy_intp refused
for s in ["np.zeros((-1, 0))", "np.empty((0, -2))", "np.ones(-1)", "np.zeros(2 ** 63)", "np.zeros((0, 2 ** 63))",
          "np.full((2, -1), 3)", "np.zeros((0, 3)).shape", "np.empty(0).shape"]:
    show(s, lambda: eval(s))

# 12. unique: complex NaNs one value, the first in the input; of 0.0 and -0.0 the first in the input
for d in ("c8", "c16"):
    for x in [[complex(nan, 1), complex(0, nan)], [complex(0, nan), complex(nan, 1)],
              [complex(nan, nan), complex(1, nan), complex(nan, 0)],
              [complex(1, nan), complex(nan, 0), complex(nan, nan), 2, complex(2, nan)], [complex(nan, 0), complex(nan, -1), 5]]:
        show("unique %s %r" % (d, x), lambda: (np.unique(A(d, x)), np.unique(A(d, x), equal_nan=False),
                                               np.unique(A(d, x), return_index=True), np.unique(A(d, x), return_counts=True)))
for d in ("f4", "f8", "c8", "c16"):
    for x in ([0.0, -0.0], [-0.0, 0.0], [1.0, -0.0, 0.0, 1.0], [3.0, 0.0, 1.0, -0.0]):
        show("unique zeros %s %r" % (d, x), lambda: (np.unique(A(d, x)), np.unique(A(d, x), return_index=True)))

# 13. complex sign (z / |z|) and isinf
vals = [complex(0.0, 0.0), complex(-0.0, 0.0), complex(0.0, -0.0), complex(-0.0, -0.0), complex(inf, 1), complex(-inf, -1),
        complex(inf, -0.0), complex(-inf, 0.0), complex(1, inf), complex(-1, -inf), complex(-0.0, inf), complex(inf, inf),
        complex(-inf, inf), complex(nan, 0), complex(0, nan), complex(inf, nan), complex(nan, inf), complex(1e308, 1e308),
        complex(-1e308, 1e-300), complex(5e-324, 5e-324), complex(3, 4), complex(1, 1), complex(0.1, 0.7),
        complex(1e-310, 3e-310), complex(-0.0, -2.0)]
show("sign c16", lambda: np.sign(A("c16", vals)))
show("sign c8", lambda: np.sign(A("c8", [v for v in vals if abs(v.real) < 1e38 and abs(v.imag) < 1e38 or v != v or abs(v) == inf])))
show("sign c8 scalar", lambda: np.sign(np.complex64(3 + 4j)))
show("sign c16 scalar", lambda: np.sign(np.complex128(0.1 + 0.7j)))
show("isinf c16", lambda: np.isinf(A("c16", vals)))
show("isinf c8 scalar", lambda: np.isinf(np.complex64(1j)))

# 14. single-character dtype codes
for c in ("b", "h", "i", "l", "B", "H", "I", "L", "f", "d", "F", "D", "?"):
    show("dtype %r" % c, lambda: (np.dtype(c).name, np.zeros(1, c).dtype.name))
