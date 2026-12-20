# NumPy 2.5.1, X86_V3 and single-threaded OpenBLAS Haswell. Compare every bit, including signed zero.
import sys
import numpy as np

sys.tracebacklimit = 0


def dot(label, x, y):
    try:
        z = np.dot(x, y)
        print(label, z.dtype, float(z).hex())
    except Exception as e:
        print(label, type(e).__name__, str(e))


for n in (1, 2, 3, 4, 15, 16, 17, 31, 32, 33, 63, 64, 65, 1000, 1001):
    rng = np.random.default_rng(3615 + n)
    a, b = rng.normal(size=3 * n), rng.normal(size=3 * n)
    for step in (1, 2, 3, -1, -2):
        x, y = a[::step][:n], b[::step][:n]
        dot((n, step), x, y)
        dot((n, step, "right"), a[:n], y)
        dot((n, step, "cast"), x.astype(np.float32), y)
        # Opposite large terms make the lane layout and position of the tail observable.
        v = np.ones(3 * n)[::step][:n]
        v[0], v[-1] = 1e16, -1e16
        dot((n, step, "cancel"), v, np.ones(n))
    dot((n, "cast stride"), a.astype(np.float32)[::3], b[:n])
    dot((n, "promote"), np.arange(2 * n, dtype=np.int32)[::2], b[:n].astype(np.float32))
    dot((n, "broadcast"), np.broadcast_to(np.array(1.25), (n,)), b[:n])


# The second 16-element block fuses the product with its lane's previous value.
a, b = np.zeros(32), np.ones(32)
a[0], a[16], b[16] = -1., 1. + 2. ** -27, 1. - 2. ** -27
dot("fma", a, b)
for dtype in (np.int64, np.float32, np.complex128):
    x = np.arange(33, dtype=dtype)
    print(dtype.__name__, np.dot(x, x))

# Exercise the exact fallback when an intermediate product would overflow, and at gradual underflow.
for label, c, u, v in [("overflow", -1e308, 1e308, 2.), ("tiny", 5e-324, 5e-324, 0.5)]:
    a[0], a[16], b[16] = c, u, v
    dot(label, a, b)
