# Complex powers of bases near the largest and smallest doubles and floats, complex64 products and integer powers by
# the ufunc, and the complex64 constructor's arguments, compared with CPython's NumPy 2.5.1 line for line
# (test/numpy-complex-power.test.ts). A general power is printed by class (NaN, +-inf, +-0, finite and its sign) of
# each part, not by its bits: Sagebrush's are the more accurate in the last bits (that test's mpmath rows). Left out:
# complex64 results that are subnormal floats (Sagebrush's are the correctly rounded ones, NumPy's at times an ulp
# of 2^-149 away, 0 where NumPy has 1.4e-45) and a negative real complex64 base to a half-integer power (the real
# part's sign, of a value whose exact real part is 0, follows float pi in NumPy, double pi here).
import math
import warnings
import numpy as np

warnings.simplefilter("ignore")


def cls(v):
    v = float(v)
    if v != v:
        return "n"
    if math.isinf(v):
        return "I" if v > 0 else "i"
    if v == 0:
        return "-0" if math.copysign(1, v) < 0 else "+0"
    return "f" if v > 0 else "g"


def c2(r):
    return cls(r.real) + cls(r.imag)


exps = [(1, 1), (-1.01, 0), (-2, 1e308), (0.5, 0), (-0.5, 0), (1.001, 0), (0.999, 0), (2.5, 0), (0, 1), (0, -1),
        (0.3, 0.2), (1e-3, 0.5), (1.5, -0.5), (-0.9999, 0), (1.0000001, 0), (1, 0.5), (-1, 1), (1.01, 0), (-0.99, 0.01),
        (0.25, 3), (-1.7, 2.2), (2.1, -1.3)]


def shapes(big, small):
    b = []
    for m in big:
        b += [(m, m), (m, 0.0), (-m, m), (m, 1.0), (1.0, m), (-m, -m / 3), (m * 0.6, m * 0.8), (0.0, -m), (m, -m * 1e-10)]
    for m in small:
        b += [(m, m), (m, 0.0), (-m, m), (m * 0.6, -m * 0.8), (0.0, m), (m, m * 1e-5)]
    return b


for T, B in (("complex128", shapes([1.7e308, 1.7976931348623157e308, 1e308, 8.98846567431158e307, 1e300],
                                   [2.2250738585072014e-308, 1e-308, 5e-324, 1e-320, 3e-310, 1e-300])),
             ("complex64", shapes([3.4e38, 3.4028234663852886e38, 1e38, 1.7e38], [1.1754943508222875e-38, 1e-36]))):
    C = getattr(np, T)
    for zr, zi in B:
        z = C(complex(zr, zi))
        row = []
        for wr, wi in exps:
            w = C(complex(wr, wi))
            row.append(c2(z ** w) + "/" + c2(np.power(np.array([z]), np.array([w]))[0]))
        print(T, repr(zr), repr(zi), " ".join(row))

# the three witnesses of the review (complex128: NaN, finite, subnormal), by class
z = np.complex128(1.7e308 + 1.7e308j)
for w in (-2 + 1e308j, 1 + 1j, -1.01):
    print("witness", w, c2(z ** np.complex128(w)), c2(np.power(np.array([z]), np.array([np.complex128(w)]))[0]))

# complex64 integer powers: the ufunc's loop as the scalar's
rng = np.random.default_rng(7)
n = 2000
a = (rng.standard_normal(n) * 10 ** rng.uniform(-30, 30, n) + 1j * rng.standard_normal(n) * 10 ** rng.uniform(-30, 30, n)).astype(np.complex64)
a[:20] = np.complex64(1e-40)
for k in (-3, -2, -1, 2, 3, 5, -7, 50):
    p = np.power(a, np.full(n, k, dtype=np.complex64))
    q = np.array([x ** np.complex64(k) for x in a])
    # (NaNs compared as NaNs: their sign bits are the hardware's)
    print("int power", k, all(repr(u) == repr(v) for u, v in zip(p, q)), repr(p[0]), repr(np.power(np.array([np.complex64(1e-40)]), np.array([np.complex64(k)]))[0]))

# complex64 products: the ufunc's fused loop, the operator's float scalar math
z = np.complex64(1e20 + 1e20j)
print("multiply", repr(z * z), repr(np.multiply(z, z)), repr(np.multiply(np.array([z]), np.array([z]))[0]))
for u, v in ((1e19 + 1e19j, 2 - 3j), (3e38 + 3e38j, 3e38 - 3e38j), (1.5e-30 + 2e-30j, 3e-20 - 1e-19j), (1 + 1e-8j, 1 - 1e-8j)):
    u, v = np.complex64(u), np.complex64(v)
    print("multiply", repr(u * v), repr(np.multiply(u, v)))
b = (rng.standard_normal(n) * 10 ** rng.uniform(-25, 25, n) + 1j * rng.standard_normal(n) * 10 ** rng.uniform(-25, 25, n)).astype(np.complex64)
m = np.multiply(a, b)
print("multiply bytes", int.from_bytes(m.tobytes(), "little") % (2 ** 61 - 1))

# the complex64 constructor
for expr in ["np.complex64(1, np.complex64(2j))", "np.complex64(1, np.complex64(2+3j))", "np.complex64(np.complex64(1+1j), 2)",
             "np.complex64(1, 2j)", "np.complex64(1j, 2)", "np.complex64(1, np.complex128(2j))", "np.complex64(None)", "np.complex64(None, 2)",
             "np.complex64(1, None)", "np.complex64(b'1')", "np.complex64(b'2j')", "np.complex64(b' 1 ')", "np.complex64(b'x')",
             "np.complex64([b'1', b'2j'])", "np.complex64((b'1', '3', 2))", "np.complex64([[b'1'], [b'-2.5j']])",
             "np.complex64(1, '2')", "np.complex64('1', 2)", "np.complex64(1, np.array(2j))", "np.complex64(np.array(1+1j), 2)",
             "np.complex64(1, np.array(2.0))", "np.complex64(1, np.float32(2))", "np.complex64(1, True)", "np.complex64()",
             "np.complex64(real=1, imag=2)", "np.complex64(1, imag=2)", "np.complex64(1, 2, 3)"]:
    with warnings.catch_warnings(record=True) as rec:
        warnings.simplefilter("always")
        try:
            r = repr(eval(expr))
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(expr, "->", r, [x.category.__name__ for x in rec])
