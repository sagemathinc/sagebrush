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

# complex64 multiply by layout: fused where no stride is negative, each operation rounded to float for a 1-d result
# with a reversed input (NumPy's, observed; other layouts with negative strides are left out: NumPy's choice there
# is not pinned down, and Sagebrush keeps the double formula rounded once)
for v in (1e19 + 1e19j, 1e20 + 1e20j):
    a = np.full(3, v, dtype=np.complex64)
    print("layout witness", repr(np.multiply(a, a[::-1])[0]), repr((a * a[::-1])[0]), repr(np.multiply(a[::-1], a)[1]), repr(np.multiply(a, a)[0]),
          repr(np.multiply(a[::-1], np.complex64(v))[0]), repr(np.multiply(a[:1][::-1], a[:1])[0]))


def nd(r):
    parts = np.concatenate([np.asarray(r).real.ravel(), np.asarray(r).imag.ravel()]).astype(np.float64)
    return int.from_bytes(np.where(np.isnan(parts), np.nan, parts).tobytes(), "little") % (2 ** 61 - 1)


for n in (1, 2, 3, 8, 17, 100):
    A = (rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n) + 1j * rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n)).astype(np.complex64)
    B = (rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n) + 1j * rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n)).astype(np.complex64)
    a, b, s = A[:n], B[:n], B[0]
    X, Y = A[:2 * n].reshape(2, n), B[:2 * n].reshape(2, n)
    print("layout", n, [nd(r) for r in (np.multiply(a, b), np.multiply(A[::2][:n], B[::3][:n]), np.multiply(a, s), np.multiply(s, a), np.multiply(a, complex(s)),
                                        np.multiply(a, b[:1]), np.multiply(a, b[::-1]), np.multiply(a[::-1], b), np.multiply(a[::-1], b[::-1]),
                                        np.multiply(A[::-3][:n], b), np.multiply(a[::-1], s), np.multiply(a[::-1], np.array(s)), X * Y, X.T * Y.T, X[:, ::2] * Y[:, ::2], X * b[:1])])

# the two-argument constructor: the first argument's complex conversion kept (__complex__ over __float__), and the
# signs of zeros, for each kind of argument
class CF:
    def __init__(self, v):
        self.v = v

    def __complex__(self):
        return complex(self.v)

    def __float__(self):
        return float(complex(self.v).real)


class OnlyComplex:
    def __complex__(self):
        return 3 + 4j


class Flt:
    def __init__(self, v):
        self.v = v

    def __float__(self):
        return self.v


class Idx:
    def __index__(self):
        return 7


class BadFloat:
    def __complex__(self):
        return 3 + 4j

    def __float__(self):
        raise ValueError("no float")


def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(label, re.sub(" at 0x[0-9a-f]+", "", r))


import cmath  # noqa: E402
import re  # noqa: E402

show("complex64(CF(3+4j), 2)", lambda: np.complex64(CF(3 + 4j), 2))
show("complex64(2, CF(3+4j))", lambda: np.complex64(2, CF(3 + 4j)))
show("phase complex64(np.array(-1.), -0.)", lambda: cmath.phase(np.complex64(np.array(-1.), -0.)))
show("phase complex64(-1., -0.)", lambda: cmath.phase(np.complex64(-1., -0.)))
show("complex64(OnlyComplex(), 2)", lambda: np.complex64(OnlyComplex(), 2))
show("complex64(BadFloat(), 2)", lambda: np.complex64(BadFloat(), 2))
show("complex64(2, BadFloat())", lambda: np.complex64(2, BadFloat()))
show("complex64(Idx(), Idx())", lambda: np.complex64(Idx(), Idx()))


def sg(x):
    x = float(x)
    return "-0" if x == 0 and math.copysign(1, x) < 0 else "+0" if x == 0 else "%g" % x


reals = []
for v in (0.0, -0.0, -1.0):
    reals += [v, np.float32(v), np.float64(v), np.array(v), np.array(v, np.float32), Flt(v), CF(complex(v, 0.0))]
reals += [0, False, Idx()]
for re_, im_ in ((0.0, -0.0), (-1.0, -0.0), (-0.0, 0.0)):
    reals += [np.complex64(complex(re_, im_)), np.array(complex(re_, im_)), np.array(complex(re_, im_), np.complex64), CF(complex(re_, im_))]
imags = []
for v in (0.0, -0.0):
    imags += [v, np.float32(v), np.float64(v), np.array(v), np.array(v, np.float32), Flt(v), np.complex64(complex(v, -0.0))]
imags += [0, False]
for k, r in enumerate(reals):
    row = []
    for i in imags:
        z = np.complex64(r, i)
        row.append(sg(z.real) + sg(z.imag))
    print("signs", k, type(r).__name__, " ".join(row))

# complex64 multiply into a reversed or strided out= (and in place), 1-d: with no stride positive among the inputs
# and out, NumPy's loop reads them all forward (fused); a reversed out with forward inputs is fused, a length-1 one
# not; a 0-d object array in the constructor converts its element
o3a = np.array([2915571597312 - 1892666572800j, -3651000074240 - 1508666638336j, 597285732352 - 718666661888j], dtype=np.complex64)
o3b = np.array([-1836363677696 + 2556153823232j, -210818170880 + 173692305408j, -786545442816 - 271230779392j], dtype=np.complex64)
o = np.empty(3, np.complex64)
np.multiply(o3a[::-1], o3b[::-1], out=o[::-1])
print("reversed out 3", [repr(complex(v)) for v in o], [repr(complex(v)) for v in np.multiply(o3a[::-1], o3b[::-1])[::-1]])
x = np.full(3, complex(2 ** 64, 2 ** 62), dtype=np.complex64)
print("reversed out overflow", repr(np.multiply(x[::-1], x[::-1], out=np.empty_like(x)[::-1])[0]))
y = x.copy()
yv = y[::-1]
yv *= x[::-1]
print("reversed in place", repr(y[0]))
for n in (1, 2, 3, 5, 8, 33):
    A = (rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n) + 1j * rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n)).astype(np.complex64)
    B = (rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n) + 1j * rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n)).astype(np.complex64)
    row = []
    for p, q in ((A[:n], B[:n]), (A[::-1][:n], B[:n]), (A[::-1][:n], B[::-1][:n]), (A[::-2][:n], B[::-1][:n]), (A[::-1][:n], np.array(B[0]))):
        for k in ("f", "r", "s2", "s-2"):
            O = np.empty(2 * n, np.complex64)
            ov = {"f": O[:n], "r": O[::-1][:n], "s2": O[::2][:n], "s-2": O[::-2][:n]}[k]
            np.multiply(p, q, out=ov)
            row.append(nd(ov))
    print("out layout", n, row)
show("complex64(object 0-d complex64(3+4j), 2)", lambda: np.complex64(np.array(np.complex64(3 + 4j), dtype=object), 2))
for e in (0.0, -0.0, -1.0, np.complex64(complex(0.0, -0.0)), np.complex64(complex(-1.0, -0.0)), CF(complex(-0.0, -0.0)), 3 + 4j, np.complex128(3 + 4j), "1"):
    row = []
    for i in (0.0, -0.0, np.float32(-0.0), 2.0):
        for args in ((np.array(e, dtype=object), i), (i, np.array(e, dtype=object))):
            try:
                z = np.complex64(*args)
                row.append(sg(z.real) + sg(z.imag))
            except Exception as err:
                row.append(type(err).__name__)
    print("object signs", type(e).__name__, " ".join(row))

# complex64 multiply with a where= mask, 1-d: the mask's stride counts with the operands' (a list mask is forward, so
# reversed inputs into a reversed out= are not flipped), and a masked length-1 product is rounded per operation
wa = np.full(3, 1e19 + 1e19j, dtype=np.complex64)
wo = np.zeros_like(wa)
np.multiply(wa[::-1], wa[::-1], out=wo[::-1], where=[True, False, True])
print("where witness", repr(wo[0]), repr(float(wo[0].real)), repr(wo))
for n in (1, 2, 3, 6, 16):
    A = (rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n) + 1j * rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n)).astype(np.complex64)
    B = (rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n) + 1j * rng.standard_normal(3 * n) * 10 ** rng.uniform(-20, 20, 3 * n)).astype(np.complex64)
    row = []
    for p, q in ((A[:n], B[:n]), (A[::-1][:n], B[::-1][:n]), (A[::-1][:n], B[:n]), (A[::-1][:n], np.array(B[0]))):
        for m in (np.arange(n) % 2 == 0, (np.arange(2 * n) % 2 == 0)[::-1][:n], np.True_):
            for k in ("none", "f", "r"):
                O = np.zeros(2 * n, np.complex64)
                if k == "none":
                    r = np.multiply(p, q, where=m)
                    r = np.where(np.broadcast_to(m, (n,)), r, 0)
                else:
                    r = {"f": O[:n], "r": O[::-1][:n]}[k]
                    np.multiply(p, q, out=r, where=m)
                row.append(nd(r))
    print("where layout", n, row)
