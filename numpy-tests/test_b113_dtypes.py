# B113's dtype edge cases, as NumPy 2.5 on x86-64 Linux: 32-bit integer products modulo 2**32 (multiply, square,
# out=, strided, dot, matmul, accumulate, at, einsum, convolve) and exact int64 dot products; narrow integer powers
# by repeated squaring in the dtype; complex64 scalars of float32 parts; complex64 arithmetic in float32 with a weak
# Python scalar cast first, division by Smith's method; maximum and minimum of signed zeros; string
# truth; astype's casting= and copy=False; exact int64 sums; float ufuncs of integer arrays and Python ints; empty
# bitwise reductions; shape checks; unique's complex NaNs and signed zeros; complex sign and isinf; single-character
# dtype codes.
# (Values printed by repr or float.hex, so signed zeros and last bits show; warnings as category and text.
# Left out, as NumPy's results there depend on its build and CPU dispatch: fmax/fmin of equal zeros (elementwise, and fmax.reduce's of a long array) and
# the length-dependent SIMD casts of NaN (the vector width), and complex multiply and square where fusing their
# products (NumPy's SIMD loop on FMA hardware) changes the result: only products the fused and unfused loops agree
# on are here, of exact values. test/numpy-b113-dispatch.test.ts pins Sagebrush's unfused results.)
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
show("c8 scalar multiply", lambda: np.complex64(1.5 + 2j) * np.complex64(-3 + 0.25j))
show("c8 divide subnormal", lambda: np.divide(A("c8", [1e-40 + 1e-40j]), A("c8", [1e-40 + 1e-40j])))
show("c8 divide", lambda: np.divide(A("c8", [0.1 + 0.7j, 3 - 1j, 1e30 + 1j]), A("c8", [0.3 - 0.2j, 1e-30 + 1e-30j, 7 + 1e30j])))
show("c8 reciprocal", lambda: np.reciprocal(A("c8", [0.1 + 0.7j, 3 - 1j])))

# (products of exact values, which fused and unfused loops agree on: integer parts below 2**11; pseudo-random, a
# linear congruential generator on both sides)
state = [12345]


def rnd():
    state[0] = (state[0] * 6364136223846793005 + 1442695040888963407) % 2 ** 64
    return (state[0] >> 11) / 2 ** 53 * 2 - 1


for d in ("c16", "c8"):
    xi = A(d, [complex(round(rnd() * 2000), round(rnd() * 2000)) for _ in range(64)])
    yi = A(d, [complex(round(rnd() * 2000), round(rnd() * 2000)) for _ in range(64)])
    show("%s multiply exact" % d, lambda: np.multiply(xi, yi))
    show("%s multiply exact strided" % d, lambda: np.multiply(xi[::3], yi[1::3]))
    show("%s square exact" % d, lambda: np.square(xi))
    show("%s multiply by 2" % d, lambda: np.multiply(xi, 2))
    xs = A(d, [complex(rnd(), rnd()) for _ in range(64)])
    ys = A(d, [complex(rnd() * 1e3, rnd() * 1e-3) for _ in range(64)])
    show("%s divide random" % d, lambda: np.divide(xs, ys))
    show("%s add random" % d, lambda: np.add(xs, ys))
    show("%s subtract random" % d, lambda: np.subtract(xs, ys))

# 5. maximum and minimum of signed zeros: the second operand
for fn in ("maximum", "minimum"):
    for d in ("f4", "f8"):
        for a, b in [(0.0, -0.0), (-0.0, 0.0)]:
            show("%s %s (%r, %r)" % (fn, d, a, b), lambda: getattr(np, fn)(A(d, [a] * 9), A(d, [b] * 9)))
            show("%s %s scalars (%r, %r)" % (fn, d, a, b), lambda: getattr(np, fn)(np.dtype(d).type(a), np.dtype(d).type(b)))
for fn in ("maximum", "minimum"):
    for d in ("f4", "f8"):
        for x in ([0.0, -0.0], [-0.0, 0.0], [-0.0, 0.0, -0.0, 0.0], [0.0, nan, -0.0], [nan, -0.0, 0.0]):
            show("%s.reduce %s %r" % (fn, d, x), lambda: getattr(np, fn).reduce(A(d, x)))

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

# 15. review follow-ups: exact integer sums with initial= and where=, unsigned sums of negative elements, a narrow
# dtype's sum past 2**53, einsum in the result dtype, an int64 matmul at 2**53 (one past it is refused: a double can't
# hold it), string
# casting rules, same_value beside a NaN, weak operands past float32's range, scalar constructors of 0-d arrays,
# nonzero of 0-d arrays, any/all with where=
show("sum initial exact", lambda: np.sum(A("i8", [2 ** 53, 1]), initial=-2 ** 53))
show("sum where exact", lambda: np.sum([2 ** 53, 1, 42, -2 ** 53], where=[True, True, False, True]))
show("sum axis initial", lambda: np.sum(A("i1", [[1, 2], [3, 4]]), axis=0, initial=5))
show("sum axis where initial", lambda: np.sum(A("u1", [[1, 2], [3, 4]]), axis=1, where=[[True, False], [True, True]], initial=7))
show("sum dtype i1 initial", lambda: np.sum(A("i2", [1, 2]), dtype="i1", initial=100))
show("sum float initial", lambda: np.sum(A("i8", [1, 2]), initial=1.5))
show("sum bool initial", lambda: np.sum(A("?", [True, True]), initial=3))
show("sum u8 of negative", lambda: A("i8", [-4096]).sum(dtype="u8"))
show("sum u4 of negative", lambda: A("i4", [-4096, 5]).sum(dtype="u4"))
show("sum i1 wraps", lambda: np.sum(A("i1", [100, 100]), dtype="i1"))
show("sum u4 past 2**53", lambda: np.sum(np.full(2 ** 21 + 2, 2 ** 32 - 1, "u4"), dtype="u4"))
show("einsum u4 past 2**53", lambda: np.einsum("i->", np.full(2 ** 21 + 2, 2 ** 32 - 1, dtype="u4")))
show("einsum mixed ints", lambda: np.einsum("i,i,i->", A("i1", [100]), A("i1", [100]), A("i4", [1])))
show("einsum i1 columns", lambda: np.einsum("ij->j", A("i1", [[100, 3], [100, 4]])))
show("mean i8 exact", lambda: np.mean(A("i8", [2 ** 53, 1, -2 ** 53])))
show("matmul i8 at 2**53", lambda: A("i8", [[3]]) @ A("i8", [[3002399751580330]]))
for s in ["A('U2', ['12']).astype('i8', casting='no')", "A('U3', ['123']).astype('U2', casting='safe')",
          "A('U3', ['123']).astype('U2', casting='same_kind')", "A('U2', ['12']).astype('U3', casting='safe')",
          "A('U2', ['ab']).astype('U2', casting='same_value')", "A('U1', ['5']).astype('i8', casting='same_value')",
          "A('i8', [5]).astype('U21', casting='same_value')", "A('i8', [5]).astype('U21', casting='safe')",
          "A('i8', [5]).astype('U3', casting='safe')", "A('i8', [5]).astype('U3', casting='same_kind')",
          "A('?', [True]).astype('U5', casting='safe')", "A('?', [True]).astype('U4', casting='safe')",
          "A('u1', [7]).astype('U3', casting='safe')", "A('f4', [7]).astype('U31', casting='safe')",
          "A('i8', [5]).astype('U', casting='safe')", "A('U1', ['1']).astype('?', casting='same_kind')",
          "A('U2', ['12']).astype('i8', casting='unsafe')"]:
    show(s, lambda: eval(s))
for v in [complex(0.1, nan), complex(nan, 0.5), complex(nan, nan), complex(0.5, nan)]:
    show("same_value c16 -> c8 %r" % v, lambda: A("c16", [v]).astype("c8", casting="same_value"))
show("same_value f8 nan beside change", lambda: A("f8", [nan, 0.1]).astype("f4", casting="same_value"))
show("c8 add 2**1100", lambda: np.add(A("c8", [1 + 2j]), 2 ** 1100))
show("c8 add 1e40", lambda: np.add(A("c8", [1 + 2j]), 1e40))
show("c8 add complex 1e40", lambda: np.add(A("c8", [1 + 2j]), complex(1e40, 0)))
show("f4 add 1e40", lambda: np.add(A("f4", [1]), 1e40))
show("f4 add 2**1100", lambda: np.add(A("f4", [1]), 2 ** 1100))
show("f4 scalar add 1e40", lambda: np.float32(1) + 1e40)
show("f4 less 1e40", lambda: np.less(A("f4", [1]), 1e40))
show("complex64 of 0-d", lambda: np.complex64(np.array(0.1)))
show("complex64 of 0-d complex", lambda: np.complex64(np.array(1 + 2j)))
show("complex64 of 1-d", lambda: np.complex64(np.array([0.1])))
show("float32 of 0-d", lambda: np.float32(np.array(0.1)))
for s in ["np.array('abc').nonzero()", "np.nonzero(np.array(5))", "np.array(5).nonzero()", "np.where(np.array(5))",
          "np.argwhere(np.array(5))", "np.argwhere(np.array(0))", "np.argwhere(np.array('x'))", "np.flatnonzero(np.array(5))",
          "np.count_nonzero(np.array('abc'))", "np.any(np.array(['x', '']), where=[False, True])",
          "np.all(np.array(['x', '']), where=[True, False])", "np.any(np.array([['x', ''], ['', 'y']]), axis=1, where=[[False, True], [True, True]])",
          "np.any(np.array([[1, 0], [0, 0]]), axis=0, where=[True, False])",
          "np.all(np.array([[1, 0], [0, 0]]), axis=1, keepdims=True, where=[[True, False], [False, False]])",
          "np.any(np.array([1.0, nan]), where=np.array([False, True]))", "np.array([0, 1]).any(where=[True, False])",
          "np.array([0, 1]).all(where=[False, True])", "np.array(['', 'a']).any()", "np.array(['', 'a']).all()"]:
    show(s, lambda: eval(s))

# 16. second review: ufunc.at with a Python int cast to the array's dtype (wrapping), sum's initial with a float out,
# add.reduce exactly, unsized string casts, a conversion overflow raised before out is written, complex sign's
# overflow, empty bitwise reductions with initial, large negative dimensions, a scalar loop with an int past a double


def at(op, d, x, b):
    a = A(d, x)
    getattr(np, op).at(a, [0], b)
    return a


for args in [("multiply", "u1", [1], 256), ("multiply", "u1", [3], -1), ("add", "u1", [3], -1), ("add", "i4", [3], 1.5),
             ("add", "i4", [3], -0.6), ("add", "u1", [3], -0.6), ("add", "f4", [3], 1e40), ("multiply", "f4", [3], 0.1),
             ("multiply", "i4", [M], M), ("add", "u1", [3], 2 ** 70), ("add", "u1", [3], 2 ** 63), ("add", "i1", [3], np.int64(300))]:
    show("at %r" % (args,), lambda: at(*args))
show("sum initial float out f8", lambda: np.sum(A("i8", [1, 2]), out=np.empty((), "f8"), initial=1.5))
show("sum initial float out i4", lambda: np.sum(A("i8", [1, 2]), out=np.empty((), "i4"), initial=1.5))
show("add.reduce exact initial", lambda: np.add.reduce(A("i8", [2 ** 53, 1, -2 ** 53]), initial=0))
show("add.reduce u8 dtype", lambda: np.add.reduce(A("i8", [-1, 1]), dtype="u8"))
show("add.reduce u1", lambda: np.add.reduce(A("u1", [200, 100])))
show("add.reduce empty initial", lambda: np.add.reduce(A("u1", []), initial=3))
show("add.reduce where", lambda: np.add.reduce(A("i8", [2 ** 53, 1, -2 ** 53]), where=[True, True, True]))
show("add.reduce axis initial", lambda: np.add.reduce(A("i8", [[2 ** 53, 1], [-2 ** 53, 3]]), axis=0, initial=2))
show("add.reduce float initial", lambda: np.add.reduce(A("f8", [1.5, 2]), initial=1))
show("multiply.reduce empty initial", lambda: np.multiply.reduce(A("u1", []), initial=3))
for fn, d, init in [("bitwise_and", "u1", 3), ("bitwise_or", "?", True), ("bitwise_xor", "i2", -1)]:
    show("%s.reduce empty initial %s" % (fn, d), lambda: getattr(np, fn).reduce(A(d, []), initial=init))
for s in ["A('U4', ['abcd']).astype('U', casting='no')", "A('i8', [5]).astype('U', casting='no')",
          "A('i8', [5]).astype('U', casting='equiv')", "A('U2', ['ab']).astype('U', casting='same_value')"]:
    show(s, lambda: eval(s))


def over_raise(dt):
    out = A("c8", [7 + 8j])
    try:
        with np.errstate(over="raise"):
            if dt:
                np.add(A("c8", [1 + 2j]), 1e40, dtype="c8", out=out)
            else:
                np.add(A("c8", [1 + 2j]), 1e40, out=out)
    except FloatingPointError as e:
        return ("FloatingPointError", str(e), out)
    return out


show("c8 cast overflow raise dtype", lambda: over_raise(True))
show("c8 cast overflow raise", lambda: over_raise(False))
show("sign c8 overflow", lambda: np.sign(A("c8", [complex(3e38, 3e38), complex(3e38, 1)])))


def sign_raise():
    try:
        with np.errstate(over="raise"):
            return np.sign(A("c8", [complex(3e38, 3e38)]))
    except FloatingPointError as e:
        return "FloatingPointError " + str(e)


show("sign c8 overflow raise", sign_raise)
for s in ["np.zeros((-2 ** 53 - 1, 0))", "np.zeros((-2 ** 64, 0))", "np.zeros((-2 ** 63, 0))", "np.zeros((2 ** 64, 0))",
          "np.divide(np.float32(1), 2 ** 1100)", "np.add(np.float64(1), 2 ** 1100)", "np.float32(1) + 2 ** 1100",
          "np.less(np.float32(1), 2 ** 1100)", "np.add(np.complex64(1), 2 ** 1100)"]:
    show(s, lambda: eval(s))

# 17. third review: ufunc.at's operand as NumPy discovers it (a Python int int64, or uint64, not a's dtype), the loop in
# the promoted dtype, its integer products exact past 2**53, its floating-point errors named "at" and raised after a is
# written; exact sums into a narrower out and from a 0-d initial; a float out beside an integer dtype=; a conversion
# overflow in an array cast (raised before out is written) and in complex64(); empty bitwise reductions' TypeError and
# OverflowError; same_value's integer range; copy=False with an unsized string dtype; einsum's broadcast length 1


def at_err(op, d, x, b, mode="warn", ix=(0,)):
    a = A(d, x)
    try:
        with np.errstate(over=mode, invalid=mode):
            getattr(np, op).at(a, list(ix), *([] if b is None else [b]))
    except FloatingPointError as e:
        return ("FloatingPointError", str(e), a)
    return a


for args in [("divide", "u1", [2], -1), ("equal", "u1", [0], 256), ("less", "i1", [5], 300), ("subtract", "u1", [2], 3),
             ("multiply", "i4", [M], np.int64(2 ** 31 + 1)), ("multiply", "u4", [2], 2 ** 64 - 1),
             ("multiply", "i8", [3], 2 ** 40), ("add", "?", [True], 1), ("add", "u1", [2], 2 ** 64),
             ("add", "f4", [1], 1e40), ("multiply", "f4", [0], 1e40), ("multiply", "f4", [1e38], 10.0),
             ("add", "c8", [1], 1e40), ("add", "i8", [2], 2 ** 63), ("add", "f4", [1], 1e40, "raise"),
             ("multiply", "f4", [1e38], 10.0, "raise"), ("multiply", "f4", [0], 1e40, "raise"),
             ("add", "i2", [3, 5], A("i2", [1, 2, 3]), "warn", (0, 1, 0)), ("negative", "i2", [3, 5], None, "warn", (0, 0, 1))]:
    show("at3 %r" % (args,), lambda: at_err(*args))
show("sum out i4 exact", lambda: np.sum(A("i8", [2 ** 53, 1]), out=np.empty((), "i4")))
show("sum out u2 exact initial", lambda: np.sum(A("i8", [2 ** 53, 1]), out=np.empty((), "u2"), initial=2 ** 40 + 7))
show("sum out i4 axis", lambda: np.sum(A("i8", [[2 ** 53, 1], [3, 2 ** 52]]), axis=1, out=np.empty(2, "i4")))
show("add.reduce 0-d initial", lambda: np.add.reduce(A("i8", [2 ** 53, 1]), initial=np.array(-2 ** 53)))
show("sum int64 scalar initial", lambda: np.sum(A("i8", [2 ** 53, 1]), initial=np.int64(-2 ** 53)))
show("sum dtype i8 out f8 initial", lambda: np.sum(A("i8", [1, 2]), dtype="i8", out=np.empty((), "f8"), initial=1.5))
show("sum dtype f8 initial", lambda: np.sum(A("i8", [1, 2]), dtype="f8", initial=1.5))


def cast_raise(f):
    out = A("c8", [7 + 8j])
    try:
        with np.errstate(over="raise"):
            f(out)
    except FloatingPointError as e:
        return ("FloatingPointError", str(e), out)
    return out


show("c8 array cast overflow raise", lambda: cast_raise(lambda o: np.add(A("c8", [1 + 2j]), A("f8", [1e40]), dtype="c8", out=o)))
show("f4 array cast overflow raise", lambda: cast_raise(lambda o: np.add(A("f4", [1]), A("f8", [1e40]), dtype="f4")))
show("c8 array cast overflow", lambda: np.add(A("c8", [1 + 2j]), A("f8", [1e40, 1]), dtype="c8"))
show("f4 ufunc cast overflow", lambda: np.multiply(A("f8", [1e40, -1e300, inf, 1]), np.float32(1), dtype="f4"))
show("c8 ufunc cast overflow", lambda: np.add(A("c16", [complex(1, 1e40)]), 0, dtype="c8"))
show("complex64 overflow raise", lambda: cast_raise(lambda o: np.complex64(1e40)))
show("complex64 overflow imag raise", lambda: cast_raise(lambda o: np.complex64(1, -1e40)))
show("complex64 overflow", lambda: np.complex64(1e40))
for s in ["np.bitwise_and.reduce(A('i1', []), initial=128)", "np.bitwise_or.reduce(A('u1', []), initial=-1)",
          "np.bitwise_or.reduce(A('i1', []), initial=np.int64(300))", "np.bitwise_and.reduce(np.zeros((0, 2), 'i1'), initial=128)",
          "np.bitwise_and.reduce(A('f8', []), initial=3)", "np.bitwise_xor.reduce(A('f8', []), initial=3, dtype='i8')",
          "np.bitwise_and.reduce(A('i1', []), initial=128, dtype='i8')", "np.bitwise_or.reduce(A('u1', []), initial=1.5)",
          "np.bitwise_and.reduce(A('?', []), initial=2)", "np.add.reduce(A('i1', []), initial=128)",
          "A('i8', [-1]).astype('u8', casting='same_value')", "A('i1', [-1]).astype('u8', casting='same_value')",
          "A('i8', [2 ** 60]).astype('u8', casting='same_value')", "A('i8', [300]).astype('u1', casting='same_value')",
          "A('?', [True]).astype('u8', casting='same_value')",
          "np.einsum('ij,j->i', A('i4', [[1, 2], [3, 4]]), A('i4', [5]))", "np.einsum('ij,j->i', A('f8', [[1, 2], [3, 4]]), A('f8', [5]))",
          "np.einsum('i,i', A('i8', [1, 2]), A('i8', [5]))", "np.einsum('i,i->i', A('i8', [1]), A('i8', [5, 6]))"]:
    show(s, lambda: eval(s))
a4 = A("U4", ["a"])
show("astype U copy=False is a", lambda: a4.astype("U", copy=False) is a4)
show("astype U copy=False safe is a", lambda: a4.astype("U", copy=False, casting="safe") is a4)
show("astype U copy=True is a", lambda: a4.astype("U") is a4)
show("astype i8 U copy=False", lambda: A("i8", [1, 2]).astype("U", copy=False))


# (the fourth review's cases: initial with a float out, a sum into a narrower out by add.reduce, a NumPy-integer or
# 0-d initial wrapped to the dtype, ufunc.at's Python int in a float loop and its one warning, an operand cast past
# NumPy's buffer of 8192 elements, complex64 of a float64 array, empty bitwise reductions' float initial and narrower
# out, a negative dimension before one past 2**53, astype's order in either case or None)
def fill_out(d, v, f):
    o = np.full((), v, d)
    r = f(o)
    return (r, o)


show("sum initial out f4", lambda: fill_out("f4", 7, lambda o: np.sum(A("i8", [1, 2]), dtype="i8", initial=3, out=o)))
show("add.reduce out i4 exact", lambda: fill_out("i4", 7, lambda o: np.add.reduce(A("i8", [2 ** 53, 1]), out=o)))
show("add.reduce out u2 initial", lambda: fill_out("u2", 7, lambda o: np.add.reduce(A("i8", [2 ** 53, 1]), out=o, initial=5)))
for s in ["np.add.reduce(A('u1', [1, 2]), dtype='u1', initial=np.int64(-1))",
          "np.add.reduce(A('u1', [1, 2]), dtype='u1', initial=np.array(-1))",
          "np.add.reduce(A('u1', [1, 2]), dtype='u1', initial=-1)", "np.sum(A('u1', [1, 2]), dtype='u1', initial=np.int64(300))",
          "np.sum(A('u1', [1, 2]), dtype='u1', initial=np.float64(-1.0))", "np.sum(A('i1', [1, 2]), dtype='i1', initial=np.int16(-200))",
          "np.sum(A('u1', [1, 2]), dtype='u1', initial=300)",
          "np.bitwise_and.reduce(A('i1', []), initial=128.1)", "np.bitwise_and.reduce(A('i1', []), initial=127.9)",
          "np.bitwise_and.reduce(A('i1', []), initial=-128.5)", "np.bitwise_and.reduce(A('i1', []), initial=np.float64(-129.0))",
          "np.bitwise_or.reduce(A('u1', []), initial=nan)",
          "np.zeros((2 ** 53 + 1, -1))", "np.empty((-1, 2 ** 53 + 1))", "np.ones([2 ** 53 + 1, 0, -2])"]:
    show(s, lambda: eval(s))
for op, d, init in [("bitwise_and", "u4", None), ("bitwise_and", "u4", 2 ** 40 + 5), ("bitwise_or", "i2", 2 ** 63 - 1),
                    ("bitwise_xor", "u1", None)]:
    show("empty %s u8 out %s %r" % (op, d, init), lambda: fill_out(d, 7, lambda o: getattr(np, op).reduce(
        A("u8", []), out=o, **({} if init is None else {"initial": init}))))
show("bitwise_and.reduce u8 out u4", lambda: fill_out("u4", 7, lambda o: np.bitwise_and.reduce(A("i8", [-1, -1]), out=o)))
for d, b in [("i4", 2 ** 64 - 1), ("i4", 2 ** 63), ("f4", 2 ** 64 - 1), ("i8", 2 ** 64 - 1)]:
    show("multiply.at %s %r" % (d, b), lambda: at_err("multiply", d, [2], b))
show("multiply f4 weak where", lambda: np.multiply(A("f4", [1, 2]), 1e40, where=[False, True], out=np.zeros(2, "f4")))
show("multiply.at f4 1e38 twice", lambda: at_err("multiply", "f4", [1e38, 1e38], 10.0, "warn", (0, 1)))
show("add.at f4 1e40 twice raise", lambda: at_err("add", "f4", [1, 1], 1e40, "raise", (0, 1)))


def buffered(n, mode):
    x = np.ones(n, "f8")
    x[-1] = 1e40
    out = np.full(n, 7 + 8j, "c8")
    try:
        with np.errstate(over=mode):
            np.add(np.full(n, 1 + 2j, "c8"), x, dtype="c8", out=out)
    except FloatingPointError as e:
        return ("FloatingPointError", str(e), out[0], out[-1])
    return (out[0], out[-1])


for n in (3, 8192, 8193):
    for mode in ("raise", "warn"):
        show("c8 cast %d %s" % (n, mode), lambda: buffered(n, mode))
show("c8 cast 8193 no out", lambda: np.add(np.full(8193, 1 + 2j, "c8"), np.full(8193, 1e40), dtype="c8")[-1])
show("complex64 f8 array overflow raise", lambda: cast_raise(lambda o: np.complex64(A("f8", 1e40))))
show("complex64 f8 array overflow", lambda: np.complex64(A("f8", 1e40)))
show("complex64 f8 1-d array overflow", lambda: np.complex64(A("f8", [1e40, 1])))
show("complex64 c16 array overflow", lambda: np.complex64(A("c16", [complex(1, -1e40)])))
show("complex64 f8 array", lambda: np.complex64(A("f8", [0.1])))
a5 = A("i4", [1, 2])
for order in ["k", None, "a", "c", "K"]:
    show("astype no %r copy=False is a" % (order,), lambda: a5.astype("i4", casting="no", order=order, copy=False) is a5)
show("astype f copy=False is a", lambda: a5.astype("i4", casting="no", order="f", copy=False) is a5)
show("multiply f4 empty weak", lambda: np.multiply(np.zeros(0, "f4"), 1e40))
show("add c8 empty weak", lambda: np.add(np.zeros((2, 0), "c8"), 1e40j))


# 19. fifth review: an operand cast first when it is small (8192 elements of its own or fewer) even where it is
# broadcast past NumPy's buffer, an empty bitwise reduction's mask checked, a NumPy scalar initial into an unsigned loop
# cast as C casts it, one cast warning under an all-false mask, complex64 of a complex64 array the array itself
def bcast(mode, b, where=True, n=8193):
    out = np.full(n, 7 + 8j, "c8")
    try:
        with np.errstate(over=mode):
            np.add(np.full(n, 1 + 2j, "c8"), b, dtype="c8", out=out, where=where)
    except FloatingPointError as e:
        return ("FloatingPointError", str(e), out[0], out[-1])
    return (out[0], out[-1])


for mode in ("raise", "warn"):
    show("c8 cast broadcast (1,) %s" % mode, lambda: bcast(mode, A("f8", [1e40])))
    show("c8 cast broadcast 0-d %s" % mode, lambda: bcast(mode, A("f8", 1e40)))
    show("c8 cast 8193 masked %s" % mode, lambda: bcast(mode, np.full(8193, 1e40), np.ones(8193, bool)))
    show("c8 cast small masked %s" % mode, lambda: bcast(mode, A("f8", [1e40, 1, 1]), [True, False, True], 3))
    show("c8 cast (1,) all-false %s" % mode, lambda: bcast(mode, 1e40, [False], 1))
    show("c8 cast weak masked %s" % mode, lambda: bcast(mode, 1e40, [True, False], 2))
def bad_where(o):
    try:
        np.bitwise_and.reduce(A("i1", []), where=[True, False], out=o)
    except ValueError:  # (NumPy's text names out's shape too: backlog)
        return "ValueError"


show("bitwise_and.reduce empty bad where out", lambda: fill_out("i4", 7, bad_where))
show("bitwise_or.reduce empty where out", lambda: fill_out("i4", 7, lambda o: np.bitwise_or.reduce(
    A("i1", []), where=[], out=o)))
for d in ("u1", "u2", "u4", "i1", "i8"):
    for init in ("np.float64(-1.1)", "np.float64(300.0)", "np.float32(-1.5)", "np.int64(-1)", "np.int16(-300)",
                 "np.float64(1e30)", "np.float64(nan)", "-1.1", "-1", "2 ** 63", "2 ** 64 - 1", "2 ** 70", "True"):
        s = "np.bitwise_and.reduce(A(%r, []), initial=%s)" % (d, init)
        show(s, lambda: eval(s))
show("bitwise_xor.reduce empty u1 out i4 float64 initial", lambda: fill_out("i4", 7, lambda o: np.bitwise_xor.reduce(
    A("u1", []), initial=np.float64(-1.1), out=o)))
c5 = A("c8", [1 + 2j])
show("complex64 of c8 array is it", lambda: np.complex64(c5) is c5)
show("complex64 of c8 0-d array", lambda: np.complex64(A("c8", 1 + 2j)))


# 20. sixth review: an empty bitwise reduction's NumPy-scalar initial into uint64 (wrapped as through int64), and the
# operand casts NumPy makes first: 0-d ones, and 1-d ones of 8192 elements or fewer up to the first one cast that is
# past 1-d or past its buffer (it and those after it cast in the loop, named by the ufunc); each its own cast warning
show("bitwise_and.reduce empty u8 loop u1 out float64 initial", lambda: fill_out("u1", 7, lambda o: np.bitwise_and.reduce(
    A("u1", []), dtype="u8", initial=np.float64(-1.1), out=o)))
show("bitwise_and.reduce (0, 2) u8 loop empty out", lambda: np.bitwise_and.reduce(
    np.empty((0, 2), "u1"), axis=1, dtype="u8", out=np.empty(0, "u1"), initial=np.float64(-1.1)))


def cast_first(mode, a, b, shape, dt="c8"):
    out = np.full(shape, 7, dt)
    try:
        with np.errstate(over=mode):
            np.add(a, b, dtype=dt, out=out)
    except FloatingPointError as e:
        return ("FloatingPointError", str(e), out.ravel()[0], out.ravel()[-1])
    return (out.ravel()[0], out.ravel()[-1])


for mode in ("raise", "warn"):
    show("cast column (2,1) into (2,8193) %s" % mode, lambda: cast_first(
        mode, np.full((2, 8193), 1 + 2j, "c8"), A("f8", [[1e40], [1.0]]), (2, 8193)))
    show("cast 0-d then 8193 %s" % mode, lambda: cast_first(mode, A("f8", 1e40), np.full(8193, 1e40), 8193))
    show("cast (2,3) same shape %s" % mode, lambda: cast_first(mode, np.full((2, 3), 1e40), A("c8", 1), (2, 3)))
    show("cast (3,) then (2,3) %s" % mode, lambda: cast_first(mode, np.full(3, 1e40), np.full((2, 3), 1e40), (2, 3)))
    show("cast (1,3) then (3,) %s" % mode, lambda: cast_first(mode, np.full((1, 3), 1e40), np.full(3, 1e40), (1, 3)))
    show("cast i4 (2,3) then f8 (3,) f4 %s" % mode, lambda: cast_first(
        mode, np.ones((2, 3), "i4"), np.full(3, 1e40), (2, 3), "f4"))
    show("cast (3,) and (3,) %s" % mode, lambda: cast_first(mode, np.full(3, 1e40), np.full(3, 1e40), 3))


# 21. seventh review: a uint64 seed past 2**63 into an empty bitwise reduction (no int64 detour); unmasked, a loop that
# clears the flags drops its in-loop cast overflow, out's shape is checked before the loop's casts, and an empty loop
# casts nothing in it
for seed in (np.float64(2 ** 63 + 2048), np.uint64(2 ** 63 + 2048)):
    show("bitwise_and.reduce empty u8 loop u4 out seed %r" % (seed,), lambda: fill_out("u4", 7, lambda o: np.bitwise_and.reduce(
        A("u1", []), dtype="u8", initial=seed, out=o)))
show("maximum f4 0-d and (1,1) warn", lambda: np.maximum(A("f8", 1e40), A("f8", [[1e40]]), dtype="f4", out=np.zeros((1, 1), "f4")))
for mode in ("raise", "warn"):
    show("add c8 (1,1) out (1,) %s" % mode, lambda: cast_first(mode, A("f8", [[1e40]]), A("c8", [1]), 1))
show("add c8 empty out warn", lambda: np.add(A("f8", 1e40), A("f8", [[1e40]]), dtype="c8", out=np.empty((0, 1), "c8")))
