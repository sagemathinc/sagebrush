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
# read backwards (a negative stride), NumPy's loop is not fused; every other layout is
digest("z[::-1] * w[::-1]", z[::-1] * w[::-1])
digest("z[::-2] * w", z[::-2] * w[:n // 2])
digest("z[::2] * w[::2]", z[::2] * w[::2])
digest("np.square(z[::-1])", np.square(z[::-1]))
digest("z.reshape(40, 50).T * w.reshape(40, 50).T", z.reshape(40, 50).T * w.reshape(40, 50).T)
# NumPy's iterator coalesces dimensions first: one dimension left with strides of both signs is unfused, several
# stay fused, and an axis read backwards by every operand (the output too) is flipped
Z, W = z.reshape(40, 50), w.reshape(40, 50)
digest("z * w[::-1]", z * w[::-1])
digest("np.square(z[::2])", np.square(z[::2]))
digest("Z[::-1] * W", Z[::-1] * W)
digest("Z[:, ::-1] * W", Z[:, ::-1] * W)
digest("Z[::-1, ::-1] * W[::-1, ::-1]", Z[::-1, ::-1] * W[::-1, ::-1])
digest("Z * z[49::-1] broadcast", Z * z[49::-1])
digest("np.square(Z[::-1])", np.square(Z[::-1]))
digest("Z[::-1] ** 2", Z[::-1] ** 2)
digest("Z[::-1] * Z[::-1]", Z[::-1] * Z[::-1])
x22 = np.full((2, 2), 0.1 + 0.1j, np.complex64)[::-1]
digest("reversed-row 2x2: square, ** 2, x * x", np.concatenate([np.square(x22).ravel(), (x22 ** 2).ravel(), (x22 * x22).ravel()]))
y = z.copy(); y **= 2
digest("y **= 2", y)
yr = z.copy()[::-1]; yr **= 2
digest("y[::-1] **= 2", yr)
# one or two outer rows: the inner loop's strides decide (reversed columns unfused); three or more: fused
for shape in [(2, 2), (2, 5), (2, 64), (3, 7), (1, 2, 7), (2, 2, 7)]:
    x = z[:int(np.prod(shape))].reshape(shape)[..., ::-1]
    digest("x * x, np.multiply, reversed columns %s" % (shape,), np.concatenate([(x * x).ravel(), np.multiply(x, x).ravel()]))
# (length-1 axes drop out first: a reversed column of a reversed column is the 1-D case)
digest("z[::-1, None] * w[::-1, None] and z[None, ::-1] * w[None]", np.concatenate([(z[::-1, None] * w[::-1, None]).ravel(), (z[None, ::-1] * w[None]).ravel()]))
x = np.full((2, 2), 0.1 + 0.1j, np.complex64)[:, ::-1]
digest("x * x of a reversed-column 2x2 of 0.1+0.1j", x * x)
# out=: forward inputs are fused whatever the output; reversed inputs into a forward output are not. (Inputs and
# an out= or in-place target all reversed, which NumPy flips and fuses, are not yet matched.)
for name, a, b, o in [("fwd, fwd -> rev", z, w, np.empty(n, np.complex64)[::-1]), ("rev, rev -> fwd2", z[::-1], w[::-1], np.empty(2 * n, np.complex64)[::2])]:
    digest("out= " + name, np.multiply(a, b, out=o))
y = z.copy()[::-2]; y **= 2
digest("y[::-2] **= 2", y)
# 0-d arrays are the fused loop; scalars by an operator are not, but an explicit ufunc call on scalars is
digest("0-d arrays", [np.array(z[i]) * np.array(w[i]) for i in range(200)])
digest("0-d ** 2 and np.square", [np.array(z[i]) ** 2 for i in range(100)] + [np.square(np.array(z[i])) for i in range(100)])
digest("np.multiply of scalars", [np.multiply(z[i], w[i]) for i in range(200)])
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
