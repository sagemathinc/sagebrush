# numpy.linalg.qr in every mode, and lstsq's QR step, as LAPACK has them (dgeqrf, dorgqr, dormqr): the signs
# (R's diagonal is -sign(alpha) times a norm; a column already zero below the diagonal is left as it is), the shapes,
# the reflectors and tau, an Inf's and a NaN's spread, matrices near both ends of the range, stacks. The sizes are on
# both sides of engine/nd's crossover (m n min(m, n) near 96^3) and of its blocks (32 columns).
import warnings

import numpy as np

L = np.linalg
rng = np.random.default_rng(20)


def digits(x, d=9):
    # (a sample of a large array's values, a zero's sign dropped)
    x = np.asarray(x)
    if x.size > 40:
        x = x[tuple(slice(None, None, max(1, s // 5)) for s in x.shape)]
    return (np.round(x, d) + 0.0).tolist()


def factors(tag, A):
    A = np.asarray(A, dtype=float)
    m, n = A.shape
    k = min(m, n)
    nrm = np.abs(A).max(initial=0) or 1.0
    B = A / nrm
    eps = np.finfo(float).eps * max(m, n, 1)
    for mode in ("reduced", "complete"):
        q, r = L.qr(A, mode=mode)
        print(tag, mode, q.shape, r.shape, "orthogonal", bool(L.norm(q.T @ q - np.eye(q.shape[1])) < 4 * eps),
              "reproduces", bool(L.norm(q @ (r / nrm) - B) <= 4 * eps * L.norm(B)), "triangular", not np.tril(r, -1).any())
        print("  ", digits(q), digits(r / nrm))
    r = L.qr(A, mode="r")
    h, tau = L.qr(A, mode="raw")
    print(tag, "r", r.shape, digits(r / nrm), not np.tril(r, -1).any())
    print(tag, "raw", h.shape, tau.shape, digits(tau), digits(np.tril(h.T, -1)), bool(np.array_equal(np.triu(h.T)[:k], r)))


for n in (1, 2, 3, 31, 32, 33, 65, 95, 96, 97, 128, 161):
    factors("square %d" % n, rng.standard_normal((n, n)))
for m, n in ((200, 5), (300, 64), (400, 65), (1000, 40), (5, 200), (64, 300), (65, 400), (40, 1000)):
    factors("%dx%d" % (m, n), rng.standard_normal((m, n)))

# H = I where the column is already zero below the diagonal
for n in (3, 100):
    factors("identity %d" % n, np.eye(n))
    factors("minus identity %d" % n, -np.eye(n))
    factors("upper %d" % n, np.triu(rng.standard_normal((n, n))))
    factors("zero %d" % n, np.zeros((n, n)))
    A = rng.standard_normal((n + 20, n))
    A[:, 1::3] = 0
    factors("zero columns %d" % n, A)
    A = rng.standard_normal((n, n))
    A[0, 0] = 0
    factors("alpha 0 %d" % n, A)
    A[0, 0] = -0.0
    factors("alpha -0 %d" % n, A)

# the ends of the range; large and small columns in one matrix (each against its own scale)
for n in (4, 100):
    A = rng.standard_normal((n, n))
    for s in (1e300, 1e-300, 1e-310):
        q, r = L.qr(A * s)
        print("scale %g n %d" % (s, n), digits(q), digits(r / s, 6))
    d = np.where(np.arange(n) % 2, 1e-300, 1e300)
    q, r = L.qr(A * d)
    print("columns 1e300 and 1e-300", n, digits(q), digits(r / d))

# an Inf or a NaN: where it spreads
for n in (4, 100):
    for bad in (np.nan, np.inf):
        for i, j in ((0, 0), (1, 2), (3, 3), (0, 3)):
            A = rng.standard_normal((n, n))
            A[i, j] = bad
            with np.errstate(all="ignore"):
                q, r = L.qr(A)
                h, tau = L.qr(A, mode="raw")
                r1 = L.qr(A, mode="r")
            print(bad, n, (i, j), [int(np.isfinite(x).sum()) for x in (q, r, h, tau, r1)])

# stacks, dtypes, a non-contiguous input left as it was, sizes of 0
S = rng.standard_normal((2, 3, 110, 100))
for mode in ("reduced", "complete", "r", "raw"):
    out = L.qr(S, mode=mode)
    one = L.qr(S[1, 2], mode=mode)
    out, one = (out, one) if mode != "r" else ((out,), (one,))
    print("stack", mode, [x.shape for x in out], [bool(np.array_equal(x[1, 2], y)) for x, y in zip(out, one)])
for t in (np.float32, np.int64, bool):
    q, r = L.qr((S[0, 0] * 9).astype(t))
    print(np.dtype(t).name, q.dtype, r.dtype, L.qr((S[0, 0] * 9).astype(t), mode="r").dtype)
A = S[0, 0]
keep = A.copy()
print("strided", bool(np.allclose(L.qr(A.T[::-1, ::2])[1], L.qr(A.T[::-1, ::2].copy())[1], rtol=0, atol=0)), bool((A == keep).all()))
for shape in ((0, 0), (0, 200), (200, 0), (2, 0, 3), (0, 3, 3)):
    for mode in ("reduced", "complete", "r", "raw"):
        out = L.qr(np.zeros(shape), mode=mode)
        print("empty", shape, mode, [x.shape for x in (out if mode != "r" else (out,))])
for bad in (lambda: L.qr(np.zeros(3)), lambda: L.qr(np.eye(3), mode="x")):
    try:
        bad()
    except Exception as e:
        print(type(e).__name__, e)

# lstsq: a QR first when one side is at least 1.6 times the other
for m, n in ((200, 100), (100, 200), (400, 64), (64, 400), (161, 100), (150, 100)):
    A, b = rng.standard_normal((m, n)), rng.standard_normal((m, 3))
    for scale in (1.0, 1e300):
        x, res, rank, s = L.lstsq(A * scale, b * scale, rcond=None)
        print("lstsq", m, n, scale, x.shape, digits(x), digits(res / scale / scale), rank, digits(s / scale))
    A[:, 1::2] = A[:, ::2]
    x, res, rank, s = L.lstsq(A, b[:, 0], rcond=None)
    # (repeated columns: the last digits are rounding noise, a build's own)
    print("lstsq deficient", m, n, digits(x, 6), res.shape, rank)
