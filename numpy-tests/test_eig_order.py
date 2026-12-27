# eig, eigvals and roots give the eigenvalues of real matrices in NumPy's order (LAPACK's dgeev), and the same ones, bit
# for bit, from eig as from eigvals. Orders at 8 and below, where rounding doesn't decide them.
import numpy as np


def text(w):
    """The size of the largest, and all relative to it (so rounding residues print as 0)"""
    m = float(np.abs(w).max()) if len(w) else 0.0
    q = np.round(w / m, 7) + 0.0 if m else w + 0.0
    return "%.6g:" % m, " ".join("%g%+gj" % (z.real + 0.0, z.imag + 0.0) for z in q.astype(complex))


def show(name, a, vectors=True):
    a = np.array(a, dtype=float)
    u = np.linalg.eigvals(a)
    w, v = np.linalg.eig(a)
    print(name, u.dtype, *text(u), u.tobytes() == w.tobytes())
    if vectors:
        m = np.abs(a).max()
        m = m if m else 1.0
        r = np.abs((a / m) @ v - v * (w / m)).max()
        print("  residual", bool(r < 1e-13), "length", bool(np.abs(np.linalg.norm(v, axis=0) - 1).max() < 1e-14),
              "largest component real", all(abs(c[np.argmax(np.abs(c))].imag) < 1e-7 for c in v.T))


rs = np.random.RandomState(17642)
for n in (1, 2, 3, 4, 5, 6, 8):
    for k in range(6):
        a = rs.standard_normal((n, n))
        if k == 1:
            a = rs.randint(-5, 6, (n, n))
        elif k == 2:
            a = rs.random_sample((n, n))
        elif k == 3:  # a companion matrix
            a = np.diag(np.ones(n - 1), -1)
            a[0] = rs.randint(1, 10, n)
        elif k == 4:  # rows and columns that isolate eigenvalues
            a = np.where(rs.random_sample((n, n)) < 0.4, a, 0.0)
        elif k == 5:  # tiny, or huge
            a = a * (1e-300 if n % 2 else 1e250)
        show("%d %d" % (n, k), a)

# 2 x 2 blocks, by themselves and in a larger matrix
t = 2.0 ** -52
for a in ([[1, 2], [3, 4]], [[4, 1], [2, 3]], [[0, 1], [-1, 0]], [[0, 1], [1, 0]], [[1, t], [t, 1]], [[1, -t], [-t, 1]],
          [[1, 1e200], [1e-200, 1]], [[1e200, 1e200], [1e200, -1e200]], [[1e-200, 2e-200], [3e-200, 4e-200]],
          [[2, 0, 0], [0, 0, 1], [0, -1, 0]], [[0, 1, 0], [-1, 0, 0], [0, 0, 2]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
          np.diag([3, 1, 2, 5]), np.zeros((3, 3)), np.eye(4), np.ones((2, 2)), np.ones((5, 5))):
    show(repr(np.shape(a)), a)

# every 2 x 2 matrix of these entries: the values' bits, signed zeros too
lines = []
for i in range(5 ** 4):
    a = np.array([(-2.0, -1.0, 0.0, 1.0, 2.0)[i // 5 ** k % 5] for k in range(4)]).reshape(2, 2)
    lines.append(" ".join("%r%+rj" % (float(z.real), float(z.imag)) for z in np.linalg.eigvals(a)))
for i in range(0, len(lines), 5):
    print(" | ".join(lines[i:i + 5]))

for p in ([1, 0, -1], [1, 0, 1], [1, -6, 11, -6], [1, -10, 35, -50, 24], [1, 0, 0, 0, 1], [2, -3, 1], [1, 2, 3, 4, 5],
          [1, 0, 0, 0, 0, 0, 0, -1]):
    print("roots", p, *text(np.roots(p)))
# one eigenvalue at a time, to its own size: rounding to the largest hides the order of the small ones (the second
# polynomial's root is -2154.43; NumPy's eigenvalue is -2172.01)
for p, i, nd in (([1.0, -1e14] + [0.0] * 7 + [1e12], 1, 6), ([1.0, -1e20] + [0.0] * 5 + [1e40], 1, -2), ([1.0, 1e9, 1.0, -1e-3], 1, 12)):
    print("roots", p[:2], i, np.roots(p)[i].round(nd), len(np.roots(p)))


def each(name, a):
    a = np.array(a, dtype=float)
    u, w = np.linalg.eigvals(a), np.linalg.eig(a)[0]
    # (a part of rounding residue beside the other prints as 0)
    parts = [tuple([x if abs(x) > 1e-9 * abs(z) else 0.0 for x in (z.real, z.imag)]) for z in u.astype(complex)]
    print(name, " ".join("%.6g%+.6gj" % z for z in parts), u.tobytes() == w.tobytes())


# the QR algorithm for small matrices gives up here, and LAPACK's other one goes on
each("retry", [[0, 0, 1e100, 0], [0, 0, 0, 1], [1e160, -1e100, 0, 0], [1, 0, 1e50, 0]])
each("retry", [[0, -3, -4, -1], [3, 0, -1, 4], [4, 1, 0, -3], [1, -4, 3, 0]])
r = [0, 1, 1, -1, 1, 0]
each("circulant", [r[-i:] + r[:-i] for i in range(6)])
# (signed zeros decide the order of the last two, and the signs of the zeros)
each("signed zeros", np.array([[0, 0, -1, 0], [0, 0, 0, -1], [-1, 0, 0, 0], [0, -1, 0, 0]]) * 1.0)
each("signed zeros", np.eye(4)[[2, 3, 0, 1]] * np.array([[1.0], [-1.0], [-1.0], [1.0]]))
# circulant, permutation, companion and sparse matrices of small integers, up to 5 x 5 (a singular one's zero is a
# rounding residue, and its place differs from BLAS to BLAS)
rs = np.random.RandomState(9)
for n in (3, 4, 5):
    for k in range(16):
        c = rs.randint(-1, 2, n).tolist()
        if np.abs(np.fft.fft(c)).min() > 1e-9:
            each("c", [c[-i:] + c[:-i] for i in range(n)])
        each("p", np.eye(n)[rs.permutation(n)] * rs.choice([1.0, -1.0], n))
        q = np.diag(np.ones(n - 1), -1)
        q[0] = [float("%de%d" % (rs.randint(-2, 3), e)) for e in rs.randint(0, 13, n)]
        each("q", q)
        q = np.where(rs.random_sample((n, n)) < 0.4, rs.randint(-3, 4, (n, n)), 0)
        if abs(np.linalg.det(q)) > 0.5:
            each("s", q)
print(np.signbit(np.roots([1, 0, 1]).real).tolist())
f = np.linalg.eigvals(np.array([[[1, 2], [3, 4]], [[4, 1], [2, 3]]], dtype=np.float32))
print(f.dtype, f.shape, *text(f.ravel()))
print(np.linalg.eigvals(np.zeros((0, 0))).shape, np.linalg.eigvals(np.zeros((0, 3, 3))).shape)
