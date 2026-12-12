# complex64 arithmetic as NumPy's single-precision loops: division (Smith's, by the reciprocal scale), the
# product, integer powers (npy_cpowf's unrolled 3 and binary powering, Smith's division for a negative one) and
# the reciprocal loop, each step rounded to float32, not computed in float64 and rounded once; the parts of
# np.complex64(z) rounded to float32; and repr and str in float32's shortest digits (np.complex64(21) / 7 is
# 3.0000002+0j). The bytes of each result, compared with CPython's NumPy (test/numpy-complex64-ops.test.ts).
# Not here: z ** 2 and the array product z * w (NumPy's square and complex64 multiply loops fuse multiply-adds on
# hardware that has them; the scalar product, here, does not).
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
# the scalars, one at a time
digest("scalar z / w", [z[i] / w[i] for i in range(200)])
digest("scalar z / 7.0", [z[i] / 7.0 for i in range(200)])
digest("scalar z * w", [z[i] * w[i] for i in range(200)])
print(repr(np.complex64(21) / 7), str(np.complex64(21) / 7), repr(np.complex64(3) / np.complex64(7)))
# construction rounds each part to float32; repr and str in float32's shortest digits
for v in [1.1 + 2.2j, 3, 0, -0.0, 2j, -2j, complex(-0.0, 1), 1e20 + 1e-20j, 1e-5 + 3.5j, -1.5 - 2.5j, 0.1 + 0.2j,
          complex(float("inf"), 1), complex(1, float("-inf")), complex(float("nan"), float("nan"))]:
    c = np.complex64(v)
    print(repr(c), str(c), float(c.real).hex(), float(c.imag).hex())
print([repr(x) for x in (z[:3] / w[:3])])
