# Seeded bit-exact sweep of scipy.linalg.qr / rq: one line per case (label, dtype, shape, CRC of every output byte).
# Run under CPython + SciPy 1.18.1 and under Sagebrush; the two outputs must be identical.
import sys
import zlib
import numpy as np
from scipy import linalg as la

sys.tracebacklimit = 0
N = int(sys.argv[1]) if len(sys.argv) > 1 else 2400
rng = np.random.default_rng(20261220)


def bits(x):
    if isinstance(x, tuple):
        return "|".join(bits(y) for y in x)
    x = np.asarray(x)
    data = x.tobytes()
    return "%s%s:%08x" % (x.dtype.str, x.shape, zlib.crc32(data))


MODES = [("full", False), ("economic", False), ("r", False), ("raw", False),
         ("full", True), ("economic", True), ("r", True), ("raw", True)]
for i in range(N):
    m = int(rng.integers(1, 81))
    n = int(rng.integers(1, 81))
    a = rng.standard_normal((m, n))
    if i % 5 == 1:
        a = a + 1j * rng.standard_normal((m, n))
    if i % 7 == 2:
        a[rng.random(a.shape) < 0.5] = 0
    if i % 11 == 3:
        a[:, 1:] = a[:, :1] * rng.standard_normal(n - 1) if n > 1 else a
    if i % 13 == 4:
        a = a.astype(np.complex64 if a.dtype.kind == "c" else np.float32)
    mode, piv = MODES[i % len(MODES)]
    try:
        out = bits(la.qr(a, mode=mode, pivoting=piv, check_finite=False))
    except Exception as e:
        out = type(e).__name__ + ": " + str(e)
    print(i, "qr", mode, piv, out)
    if i % 3 == 0:
        rmode = ("full", "economic", "r")[i % 9 // 3]
        try:
            out = bits(la.rq(a, mode=rmode))
        except Exception as e:
            out = type(e).__name__ + ": " + str(e)
        print(i, "rq", rmode, out)
