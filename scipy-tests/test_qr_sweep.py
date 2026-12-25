# Seeded sweep of scipy.linalg.qr / rq: one line per case (label, dtype, shape, CRC of every output byte).
# Run under CPython + SciPy 1.18.1 and under Sagebrush; the two outputs must be identical. A real matrix without
# pivoting runs numpy.linalg.qr's compiled routine, which rounds in another order: those factors are compared within a
# tolerance (every entry counts in two sums), or, where dependent columns leave rounding errors as pivots, multiplied.
import sys
import zlib
import numpy as np
from _check import check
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


def near(name, a, mode):
    out = la.qr(a, mode=mode, check_finite=False)
    parts = [*out[0], out[1]] if mode == "raw" else list(out)
    print(name, *("%s%s" % (x.dtype.str, x.shape) for x in parts))
    single, k = a.dtype == np.float32, min(a.shape)
    s = np.linalg.svd(a[:, :k].astype("f8"), compute_uv=False)
    if s[-1] > 1e-3 * s[0]:
        tol = 5e-3 if single else 1e-10
        for x in parts:
            x = x.astype("f8")
            check(name, np.concatenate([x.sum(axis=0), x.sum(axis=1)]) if x.ndim > 1 else x, tol, tol)
    a, r = a.astype("f8"), parts[-1].astype("f8")
    tol = 1e-4 if single else 1e-11
    ok = [np.abs(np.tril(r, -1)).max() == 0, np.abs(r.T @ r - a.T @ a).max() <= tol * s[0] ** 2]
    if mode in ("full", "economic"):
        q = parts[0].astype("f8")
        ok += [np.abs(q @ r - a).max() <= tol * s[0], np.abs(q.T @ q - np.eye(q.shape[1])).max() <= tol]
    print(name, [bool(x) for x in ok])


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
    if a.dtype.kind == "f" and not piv:
        near("%d qr %s" % (i, mode), a, mode)
    else:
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
