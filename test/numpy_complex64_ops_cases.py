# complex64 arithmetic as NumPy's single-precision loops: division (Smith's, by the reciprocal scale), the
# product, integer powers (npy_cpowf's unrolled 3 and binary powering, Smith's division for a negative one) and
# the reciprocal loop, each step rounded to float32, not computed in float64 and rounded once; the parts of
# np.complex64(z) rounded to float32; and repr and str in float32's shortest digits (np.complex64(21) / 7 is
# 3.0000002+0j). The bytes of each result, compared with CPython's NumPy (test/numpy-complex64-ops.test.ts).
# The array product z * w, z ** 2 and np.square are NumPy's multiply loop on its reference build (x86-64 v3, the
# oracle's): re = fma(ar, br, -round(ai bi)), im = fma(ar, bi, round(ai br)), each rounded once; the scalar
# product, and the products inside z ** 3 and higher powers, are rounded at each step.
import hashlib
import numpy as np

rng = np.random.default_rng(64)
n = 2000
z = ((rng.standard_normal(n) * 10.0 ** rng.uniform(-3, 3, n)) + 1j * (rng.standard_normal(n) * 10.0 ** rng.uniform(-3, 3, n))).astype(np.complex64)
w = ((rng.standard_normal(n) * 10.0 ** rng.uniform(-3, 3, n)) + 1j * (rng.standard_normal(n) * 10.0 ** rng.uniform(-3, 3, n))).astype(np.complex64)
real = (rng.standard_normal(n) * 10.0 ** rng.uniform(-3, 3, n)).astype(np.float32)


def digest(name, r):
    r = np.asarray(r, dtype=np.complex64)
    print(name, r.real.astype(np.float32).tobytes().hex()[:96], r.imag.astype(np.float32).tobytes().hex()[:96],
          hashlib.sha256(r.real.astype(np.float32).tobytes() + r.imag.astype(np.float32).tobytes()).hexdigest()[:16])


digest("z / w", z / w)
digest("z / real", z / real)
digest("z ** 3", z ** 3)
digest("z ** -3", z ** -3)
digest("z ** 5", z ** 5)
digest("reciprocal", np.reciprocal(z))
digest("z * w", z * w)
digest("z * z", z * z)
digest("z ** 2", z ** 2)
digest("np.square", np.square(z))
# These reversed vectors use separate products. The forward views here use FMA.
digest("z[::-1] * w[::-1]", z[::-1] * w[::-1])
digest("z[::-2] * w", z[::-2] * w[:n // 2])
digest("z[::2] * w[::2]", z[::2] * w[::2])
digest("np.square(z[::-1])", np.square(z[::-1]))
digest("z.reshape(40, 50).T * w.reshape(40, 50).T", z.reshape(40, 50).T * w.reshape(40, 50).T)
digest("z ** 2.0", z ** 2.0)
digest("z ** (2+0j)", z ** (2 + 0j))
digest("np.power(z, twos)", np.power(z, np.full(n, 2, np.complex64)))
digest("np.power(z, 2)", np.power(z, 2))
digest("np.power(z, 2.0)", np.power(z, 2.0))
digest("z ** exponents with 2", z ** np.tile(np.array([2, 3, 2, 1], np.complex64), n // 4))
digest("np.power(0.1+0.1j, 2)", np.power(np.array([0.1 + 0.1j] * 8, np.complex64), 2))
digest("np.square((1.2+3.4j)[::-1])", np.square(np.array([1.2 + 3.4j] * 8, np.complex64)[::-1]))
# a product whose real part float32 products would cancel to 0 (4097^2 is not a float32), and one past float32's
# range in a product but not in the result
digest("fused", np.array([4097 + 4096j, 2.0 ** 64 + 2.0 ** 63 * 1j, 3e19 + 1e19j], np.complex64) * np.array([4097 + 4098j, 2.0 ** 64 + 2.0 ** 63 * 1j, 1e19 - 3e19j], np.complex64))
print([repr(x) for x in np.array([4097 + 4096j], np.complex64) * np.array([4097 + 4098j], np.complex64)])
# the scalars, one at a time
digest("scalar z / w", [z[i] / w[i] for i in range(200)])
digest("scalar z / 7.0", [z[i] / 7.0 for i in range(200)])
digest("scalar z * w", [z[i] * w[i] for i in range(200)])
digest("scalar z * z", [z[i] * z[i] for i in range(200)])
digest("scalar z ** 2", [z[i] ** 2 for i in range(200)])
digest("np.square of a scalar", [np.square(z[i]) for i in range(200)])
print(repr(np.complex64(21) / 7), str(np.complex64(21) / 7), repr(np.complex64(3) / np.complex64(7)))
# construction rounds each part to float32; repr and str in float32's shortest digits
for v in [1.1 + 2.2j, 3, 0, -0.0, 2j, -2j, complex(-0.0, 1), 1e20 + 1e-20j, 1e-5 + 3.5j, -1.5 - 2.5j, 0.1 + 0.2j,
          complex(float("inf"), 1), complex(1, float("-inf")), complex(float("nan"), float("nan"))]:
    c = np.complex64(v)
    print(repr(c), str(c), float(c.real).hex(), float(c.imag).hex())
print([repr(x) for x in (z[:3] / w[:3])])


# Equal components cancel with separate products, while fma retains
# the rounding error. The preceding rows have warmed the scalar square cache.
import sys
sys.tracebacklimit = 0


def cases():
    s = np.complex64(4097+4097j)
    yield "square-cached", np.square(s)
    yield "square-keyword", np.square(s, where=True)
    yield "square-out-none", np.square(s, out=None)
    yield "square-positional-none", np.square(s, None)
    yield "square-dtype-none", np.square(s, dtype=None)
    yield "square-casting", np.square(s, casting="same_kind")
    yield "scalar-operator", s*s
    yield "scalar-power", s**2
    yield "scalar-ufunc", np.multiply(s, s)
    yield "scalar-out", np.square(s, out=np.array(s))
    a = np.array(s)
    yield "0d-product", a*a
    yield "0d-square", np.square(a)
    yield "0d-power", a**2
    yield "ellipsis-square", np.square(a[...])
    yield "ellipsis-product", a[...]*a[...]
    yield "ellipsis-power", a[...]**2
    yield "0d-where", np.square(a, where=np.array(True), out=a.copy())
    c = a + 0
    yield "computed-product", c*c
    yield "computed-power", c**2
    yield "computed-temporaries", (a + 0)*(a + 0)
    for name, b in [("scalar", s), ("array", a)]:
        y = np.array(s)
        y *= b
        yield "0d-imul-" + name, y
    y = np.array(s)
    y **= 2
    yield "0d-ipower", y
    yield "0d-alias", np.square(a, out=a)
    yield "broadcast-strided-out", np.square(np.array(s), out=np.zeros(6, np.complex64)[::2])

    x = np.full((2, 2), s, np.complex64)[:, ::-1]
    yield "reversed-product", x*x
    yield "reversed-square", np.square(x)
    for step in (-1, -2):
        y = np.full(8, s, np.complex64)
        y[::step] **= 2
        yield "reversed-ipower-%d" % step, y

    rng = np.random.default_rng(64)
    z, w = [(rng.standard_normal(24) + 1j*rng.standard_normal(24)).astype(np.complex64) for _ in range(2)]
    yield "forward", z*w
    yield "right-reversed", z*w[::-1]
    yield "left-reversed", z[::-1]*w
    yield "strided-square", np.square(z[::2])
    yield "reversed-column", z[::-1, None]*w[::-1, None]
    yield "reversed-row", z[None, ::-1]*w[None]
    yield "reversed-singleton", np.square(z[:1][::-1])
    # A single element can have a huge stride without a huge allocation.
    # AVX2 checks the stride in floats, two per complex element.
    for step in (2**27 - 1, 2**27):
        v = np.array([s], np.complex64)[::step]
        yield "load-square-%d" % step, np.square(v)
        yield "load-product-%d" % step, v*v
    yield "singleton-broadcast", z[:1, None]*w[:1]
    yield "power-ufunc", np.power(z, 2)
    yield "power-operator", z**2
    for n in (2, 3):
        x = np.full((n, 2), 0.1+0.1j, np.complex64)[:, ::-1]
        yield "reversed-product-%d" % n, x*x
        yield "reversed-square-%d" % n, np.square(x)
        yield "reversed-power-%d" % n, x**2
        yield "mixed-product-%d" % n, x*x.copy()
    x = z.reshape(3, 8)[::-1, ::-1]
    yield "transpose-square", np.square(x.T)
    yield "transpose-product", x.T*x.T
    yield "broadcast-product", x*w[:8]
    yield "broadcast-left", w[:8]*x
    yield "broadcast-out", np.square(w[:8], out=np.empty_like(x))
    yield "mixed-3d", z.reshape(2, 3, 4).T[:, ::-1, :]*w.reshape(4, 3, 2)[:, :1, :]
    for n in (4096, 4097):
        x = np.full((2, n), s, np.complex64)[:, ::-1]
        yield "buffer-%d" % n, np.square(x)

    for step in (1, -1, 2, -2):
        dst = np.zeros_like(z)[::step]
        yield "forward-out-%d" % step, np.multiply(z[:dst.size], w[:dst.size], out=dst)
        yield "reverse-out-%d" % step, np.multiply(z[::-1][:dst.size], w[::-1][:dst.size], out=dst)
        yield "square-out-%d" % step, np.square(z[::abs(step)], out=dst)
        y = z.copy()
        y[::step] **= 2
        yield "ipower-%d" % step, y
        y = z.copy()
        y[::step] *= w[::step]
        yield "imul-%d" % step, y
    y = z.copy()
    yield "reversed-square-alias", np.square(y[::-1], out=y[::-1])
    yield "shifted-out", np.square(y[:-2:2], out=y[2::2])
    yield "interleaved-out", np.square(y[::2], out=y[1::2])
    yield "same-out", np.multiply(y[::-1], w[::-1], out=y[::-1])


try:
    for name, result in cases():
        data = np.asarray(result).tobytes()
        print(name, data[:8].hex(), hashlib.sha256(data).hexdigest())
except Exception as e:
    print(type(e).__name__, str(e))
    sys.exit(1)


# Cast cache probe (also run in a fresh process by the test harness).
def cast_cache(n):
    import sys
    sys.tracebacklimit = 0
    import numpy as np
    try:
        s = np.complex64(4097+4097j)
        np.square(np.ones(n, np.complex128), dtype=np.complex64)
        print("cast-cache", n, float(np.square(s).real), float(np.square(s).real))
    except Exception as e:
        print(type(e).__name__, str(e))


def dispatch_cases():
    D = np.complex64
    s = D(4097+4097j)

    def f(n):
        return np.full(n, s, D)

    a = np.array(s)
    a[...] **= 2
    yield "ellipsis-ipower", a
    a = np.array(s)
    a[...] *= s
    yield "ellipsis-imul", a

    x = f(2)[::-1]
    yield "list-square", np.square(x, out=f(2)[::-1], where=[True, True])
    yield "list-multiply", np.multiply(x, x, out=f(2)[::-1], where=[True, True])
    y = f(4)
    yield "interleaved-reverse", np.multiply(y[::-2], s, out=y[-2::-2])
    y = f(4)
    yield "shift-left", np.square(y[1:], out=y[:-1])
    y = f(4)
    yield "shift-right", np.square(y[:-1], out=y[1:])

    x = (np.array(s) + 0).copy()
    yield "computed-copy-multiply", x*x
    yield "computed-copy-power", x**2
    x = np.multiply(np.array(s), 1, where=np.array(True), out=None)
    yield "computed-mask", x*x
    x = np.asarray(np.array(s) + 0)
    yield "computed-asarray-multiply", x*x
    yield "computed-asarray-power", x**2
    x = np.array(s) + 0
    x *= np.array(s)
    yield "computed-imul", x

    x = f((2, 2))[::-1]
    yield "order-F", np.multiply(x, x, order="F")
    x = (f((2, 2)).T * 1)[::-1]
    yield "scaled-transpose", x*x
    # Distinct elements pin the data order as well as the loop choice.
    a = (np.arange(6).reshape(2, 3) + s).astype(D).T
    for name, t in [("scaled", a*2), ("copy", np.copy(a)), ("conj", np.conj(a)),
                    ("astype", a.astype(D)), ("ones", np.ones_like(a)), ("full", np.full_like(a, a))]:
        print(name, t.strides)
        yield "layout-" + name, t
    yield "singleton-order", np.square(f((1, 1)), order="C")

    def v(a):
        return a[::-1, ::-1].T

    yield "cast-transpose", np.multiply(v(np.full((2, 2), s, np.complex128)), v(f((2, 2))), dtype=D)
    for n in (8192, 8193, 65536, 65537):
        a = np.full(n, s, np.complex128)[::-1]
        yield "cast-out-%d" % n, np.multiply(a, f(n)[::-1], dtype=D, out=f(n)[::-1])


try:
    for name, result in dispatch_cases():
        data = np.asarray(result).tobytes()
        print(name, data[:8].hex(), hashlib.sha256(data).hexdigest())
except Exception as e:
    print(type(e).__name__, str(e))
    sys.exit(1)

try:
    print("sentinel", np.add(1, 2, dtype=np._NoValue))
except Exception as e:
    print("sentinel", type(e).__name__)


def round2_rows():
    D = np.complex64
    s = D(4097+4097j)

    def f(n):
        return np.full(n, s, D)

    # A masked call into an overlapping, shifted out= goes through the
    # iterator, which copies the output: the fused loop, as unmasked
    # calls don't take (shift-left above).
    a = np.array([1, 1.2+1.5j, 0, 2j], D)
    np.square(a[1:], out=a[:-1], where=a[1:] != 0)
    print("masked-shift-square", repr(float(a[0].real)), a.tobytes().hex())
    a = np.array([1, 1.2+1.5j, 0, 2j], D)
    np.multiply(a[1:], a[1:], out=a[:-1], where=a[1:] != 0)
    print("masked-shift-multiply", repr(float(a[0].real)), a.tobytes().hex())
    # Interleaved slices share no element, so nothing is copied, and the
    # masked loop calls the kernel once per run of selected lanes.
    for mask in ([1, 0, 1, 0, 1, 0], [1, 1, 0, 1, 1, 0], [0, 1, 1, 1, 0, 0], [1, 1, 1, 1, 1, 1]):
        w = np.array(mask, bool)
        a = f(12)
        np.square(a[0::2], out=a[1::2], where=w)
        b = f(12)
        np.multiply(b[0::2], b[0::2], out=b[1::2], where=w)
        print("masked-interleaved", mask, a.real.tolist(), b.real.tolist())

    # The requested order lays out every complex64 ufunc's result.
    a = (np.arange(6).reshape(2, 3) + s).astype(D).T
    for name, g in [("add", lambda o: np.add(a, 2, order=o)), ("subtract", lambda o: np.subtract(a, 1j, order=o)),
                    ("divide", lambda o: np.divide(a, 2, order=o)), ("negative", lambda o: np.negative(a, order=o)),
                    ("multiply", lambda o: np.multiply(a, 2, order=o)),
                    ("square", lambda o: np.square(a, order=o))]:
        for o in ("C", "F", "K"):
            b = g(o)
            b.ravel()[0] = 99
            print("order", name, o, b.strides, b.flags.c_contiguous, b.flags.f_contiguous, repr(b[0, 0]),
                  b.ravel(order="K").tobytes().hex())
    # A broadcast scalar imposes no axis order. Neither masking nor a
    # cast in several blocks can discard the iterator's output strides.
    for order in ("A", "F", "K"):
        for result in (np.multiply(a, s, order=order), np.square(a, order=order, out=None, where=np.array(True)),
                       np.copy(a, order=order), a.astype(D, order=order)):
            print("ordered", order, result.strides, result.tobytes().hex())
    wide = np.arange(65538).reshape(2, 32769).astype(np.complex128).T
    for result in (np.square(wide, dtype=D), np.multiply(wide, wide, dtype=D, order="F")):
        print("cast-blocks", result.strides, hashlib.sha256(result.tobytes()).hexdigest())

    # The K-order product of a transposed array can still be reduced.
    a = np.arange(6, dtype=D).reshape(2, 3).T
    print("prod-transposed-product", repr(np.prod(a*2)))
    # Only a C-order traversal of p underflows on the first two factors.
    p = np.array([[1e-30, 1e30], [1e-30, 1e30]], D).T * 2
    print("prod-memory-order", repr(np.prod(p)), repr(np.prod(p.copy())))

    # Views of a computed 0-D result keep its scalar origin.
    for name, g in [("view", lambda x: x.view()), ("reshape", lambda x: x.reshape(())), ("T", lambda x: x.T),
                    ("squeeze", np.squeeze)]:
        x = g(np.array(s) + 0)
        print("computed-" + name, (x*x).tobytes()[:8].hex(), (x**2).tobytes()[:8].hex(),
              np.asarray(np.square(x)).tobytes()[:8].hex())


try:
    round2_rows()
except Exception as e:
    print(type(e).__name__, str(e))
    sys.exit(1)
