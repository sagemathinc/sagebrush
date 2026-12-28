import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// What must hold for svd and eigh, whatever the digits: orthogonal vectors and the matrix back. On master
// svd(ones((40, 40))) had |U'U - 1| = 1.05 and eigh(ones((58, 58))) 0.89: rotations and reflections made of numbers
// below 2^-1022, which have lost digits.
const run = (src: string, want: string) => {
  for (const env of [{}, { SAGEBRUSH_NO_WASM: "1" }]) {
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(r.stderr, "");
    assert.equal(r.stdout, want);
  }
};
const HEAD = `
import numpy as np, scipy.linalg as sl
rng = np.random.default_rng(7)
bad = []
def off(q):
    return np.abs(q.T @ q - np.eye(q.shape[1])).max()
def svd(name, a, tol=1e-13):
    size = np.abs(a).max() or 1.0
    for f in (np.linalg.svd, sl.svd):
        for full in (True, False):
            u, s, vt = f(a, full_matrices=full)
            k = len(s)
            back = np.abs((u[:, :k] * (s / size)) @ vt[:k] - a / size).max() / max(1.0, np.linalg.norm(a / size))
            if not (off(u) < tol and off(vt.T) < tol and back < tol and (s[1:] <= s[:-1]).all()):
                bad.append(("svd", name, full, off(u), off(vt.T), back))
def eigh(name, a, tol=1e-13):
    size = np.abs(a).max() or 1.0
    for f in (np.linalg.eigh, sl.eigh):
        w, v = f(a)
        back = np.abs((a / size) @ v - v * (w / size)).max() / max(1.0, np.linalg.norm(a / size))
        if not (off(v) < tol and back < tol and (w[1:] >= w[:-1]).all()):
            bad.append(("eigh", name, off(v), back))
`;

test("svd and eigh of ones((n, n)) have orthogonal vectors", () => {
  run(HEAD + `
for n in (2, 5, 40, 58, 100, 200):
    svd(n, np.ones((n, n)))
    eigh(n, np.ones((n, n)))
print(bad)
`, "[]\n");
});

test("svd has orthogonal vectors for ranks 0, 1, 2 and full, any shape, and rows of very different size", () => {
  run(HEAD + `
for m, n in ((5, 5), (40, 40), (70, 70), (100, 30), (30, 100), (40, 35), (35, 40)):
    rows = 10.0 ** np.linspace(0, -9, m)[:, None]
    for r in (0, 1, 2, min(m, n)):
        a = rng.normal(size=(m, r)) @ rng.normal(size=(r, n))
        for what, b in (("plain", a), ("integer", np.rint(2 * a)), ("rows", a * rows), ("shuffled rows", a * rng.permutation(rows)),
                        ("columns", (a.T * rng.permutation(10.0 ** np.linspace(0, -9, n))[:, None]).T), ("tiny", a * 1e-300)):
            svd((m, n, r, what), b)
svd("outer", np.outer([8e-4, .8, 7e-8, 4e-5, 2e-5], np.ones(5)))
svd("two by two", np.array([[1, 0], [3e-8, 0]]))
image = np.ones((60, 60)); image[20:40, 10:30] = 5
svd("image", image)
svd("equal columns", np.repeat(rng.normal(size=(100, 10)), 5, axis=1))
svd("subnormal", np.array([[1, 0, 0], [0, 3e-320, 1e-320], [0, 2e-320, 5e-321]]))
print(bad)
`, "[]\n");
});

test("eigh has orthogonal vectors for ranks 0, 1, 2 and full", () => {
  run(HEAD + `
for n in (5, 40, 58, 70, 100):
    for r in (0, 1, 2, n):
        g = rng.normal(size=(n, r))
        for what, b in (("plain", g @ g.T), ("indefinite", (g * np.where(np.arange(r) % 2, -1, 1)) @ g.T), ("integer", np.rint(g @ g.T)), ("tiny", (g @ g.T) * 1e-290)):
            eigh((n, r, what), b)
a = np.outer(np.arange(1, 49), np.arange(1, 49)) % 3
eigh("residues", (a + a.T).astype(float))
arrow = np.zeros((41, 41))
arrow[0, 1:] = arrow[1:, 0] = np.append(np.ones(39), 1e-7) * 1e-295
eigh("arrow", arrow)
if not np.abs(np.linalg.eigvalsh(arrow)[[0, -1]] / 1e-295 - 39 ** .5 * np.array([-1, 1])).max() < 1e-13:
    bad.append("eigvalsh arrow")
# (40 eigenvalues of 1e-200 beside one of -1e130, which scaling to 1 would lose)
b = np.diag([1e-48] + [1e-218] * 39, 1)
a = np.diag([-1e130] + [1e-200] * 40) + b + b.T
eigh("1e-200 beside 1e130", a)
if not (np.linalg.eigvalsh(a) == [-1e130] + [1e-200] * 40).all():
    bad.append("eigvalsh 1e-200 beside 1e130")
# (rows of very different size, too many for Jacobi's iteration: over 40, or over 200 if definite)
for n in (30, 44, 90, 220):
    for corner in (50.0, 0.5):
        a = np.diag(np.arange(1.0, n + 1)) + 1
        a[0, 1] = a[1, 0] = 1 + corner
        a[-1, :] *= 1e-7
        a[:, -1] *= 1e-7
        w = np.linalg.eigvalsh(a)
        for scale in (1.0, 1e-200, 1e-295, 1e200, 1e295):
            eigh((n, corner, scale), a * scale)
            if not np.abs(np.linalg.eigvalsh(a * scale) / scale - w).max() < 1e-13 * n * n:
                bad.append(("eigvalsh", n, corner, scale))
print(bad)
`, "[]\n");
});

// (a column that starts with a NaN was taken for a zero column: svd([[nan, 1], [nan, 1]]) had the values 1.41 and 0)
test("svd, pinv, matrix_rank, cond and the 2-norm of a matrix with a NaN raise LinAlgError", () => {
  run(HEAD + `
def raises(f, a):
    try:
        return repr(f(a))
    except np.linalg.LinAlgError as e:
        return str(e)
seen = set()
for m, n in ((1, 1), (2, 2), (3, 3), (5, 5), (40, 40), (9, 3), (3, 9)):
    for where in ((0, 0), (m - 1, n - 1), (m - 1, 0), (slice(None), 0), (0, slice(None)), (slice(None), slice(None))):
        a = rng.normal(size=(m, n))
        a[where] = np.nan
        for f in (np.linalg.svd, np.linalg.svdvals, np.linalg.pinv, np.linalg.matrix_rank, lambda a: np.linalg.norm(a, 2)):
            seen.add(raises(f, a))
print(seen)
# (hermitian=True: NumPy's come from eigh, [nan] for [[nan]], and a NaN above the diagonal is not read)
for a in (np.array([[np.nan]]), np.full((2, 1, 1), np.nan)):
    print(np.linalg.svd(a, hermitian=True)[1].tolist(), np.linalg.svd(a, compute_uv=False, hermitian=True).tolist(),
          np.linalg.pinv(a, hermitian=True).tolist(), raises(lambda a: np.linalg.matrix_rank(a, hermitian=True), a))
a = np.array([[np.nan, 0], [0, 3]]) # (a np.bool_ is as good as a bool)
print([raises(lambda a: f(a, hermitian=np.bool_(False)), a) for f in (np.linalg.svd, np.linalg.pinv, np.linalg.matrix_rank)])
print(np.linalg.svd(np.ones((3, 2)), full_matrices=np.bool_(False))[0].shape)
a = np.zeros((3, 3)); a[0, 2] = np.nan
print(np.linalg.svd(a, hermitian=True)[1], np.linalg.matrix_rank(a, hermitian=True))
# (a NaN on the diagonal: the values alone too, where NumPy 2.5.1's are the finite [0, 0]; they were [1, 0] here)
print(np.linalg.svd(np.array([[np.nan, 0], [0, 1.0]]), compute_uv=False, hermitian=True))
`, "{'SVD did not converge'}\n[nan] [nan] [[0.0]] the singular values are not finite, so the rank is not known\n[[nan], [nan]] [[nan], [nan]] [[[0.0]], [[0.0]]] the singular values are not finite, so the rank is not known\n['SVD did not converge', 'SVD did not converge', 'SVD did not converge']\n(3, 2)\n[0. 0. 0.] 0\n[nan nan]\n");
});

// (where this raises, NumPy 2.5.1 says 0, the rank of a zero matrix: numpy#4280)
test("matrix_rank of a matrix with an Inf raises LinAlgError", () => {
  run(HEAD + `
R, inf, nan = np.linalg.matrix_rank, np.inf, np.nan
seen = {}
for a in ([[inf, 0], [0, 1]], [[1, inf], [0, 1]], [[inf, 1, 2], [0, 1, 3], [4, 5, 6]], [[1, inf, 2], [0, 1, 3]], [[inf]], [[inf, 1, 2]],
          [[[1, 0], [0, 1]], [[inf, 0], [0, 1]]]):
    for t in "f4", "f8", "c8", "c16":
        for kw in ({}, {"rtol": 0.1}, {"tol": 0.1}):
            try:
                r = R(np.array(a, t), **kw)
            except np.linalg.LinAlgError as e:
                r = str(e)
            seen.setdefault(str(r), set()).add((str(np.shape(a)), *kw))
for k in sorted(seen):
    print(k, sorted(seen[k]) if len(k) < 9 else "")
for a in ([[inf, 0], [0, 1]], [[nan, 0], [0, 1]]):
    try:
        print(R(np.array(a), hermitian=True))
    except np.linalg.LinAlgError as e:
        print(e)
# (one row, and a cutoff that isn't relative to the Inf; an Inf that hermitian=True doesn't read)
print(R([[inf, 1, 2]], tol=0.1), R(np.array([[3, inf], [0, 2]]), hermitian=True))
`, "1 [('(1, 1)', 'tol'), ('(1, 3)', 'tol')]\nthe singular values are not finite, so the rank is not known \nthe singular values are not finite, so the rank is not known\nthe singular values are not finite, so the rank is not known\n1 2\n");
});

// (the exact values by mpmath, 60 digits; NumPy 2.5.1 has 0 for the smallest of the first, 1.4684e-12 and 1.4686e-12 for the
// other two's)
test("small singular values of a matrix with rows and columns of very different size (B4388), and a NaN with hermitian=True (B6090)", () => {
  run(HEAD + `
M = np.array([[2., 1, 1], [1, 3, 1], [1, 1, 4]])
D = np.diag([1e-12, 1, 1e12])
want = [4242640687119.2851, 2.7284509239574833, 1.4685763234883122e-12]
for a in (D @ M, (D @ M).T, np.vstack([np.zeros((4, 3)), D @ M])):
    u, s, vh = np.linalg.svd(a, full_matrices=False)
    print(bool(np.all(abs(np.linalg.svdvals(a) - want) < 1e-14 * np.array(want))), bool(abs(u.T @ u - np.eye(3)).max() < 1e-14),
          bool(abs((u * s) @ vh - a).max() < 1e-14 * s[0]), bool(abs(np.linalg.cond(a) / 2.888948037131e24 - 1) < 1e-9))
a = np.array([[1, 0, 1e-5], [0, 1e-50, 0], [0, 0, 1e-5], [0, 0, 0], [0, 0, 0]])
print("%.9g" % np.linalg.cond(a), np.linalg.matrix_rank(a, tol=0), np.linalg.matrix_rank(a.T, tol=0))
for b in ([[np.nan, 0], [0, 0]], [[0, 0, 0], [np.nan, 0, 0], [0, 0, 1]]):
    print(np.linalg.svd(np.array(b), hermitian=True)[1], np.linalg.svd(np.array(b), compute_uv=False, hermitian=True))
`, "True True True True\nTrue True True True\nTrue True True True\n1e+50 3 3\n[nan nan] [nan nan]\n[nan nan nan] [nan nan nan]\n");
});

// (each was right before the small values were looked for, and has to stay so: a review of #25829; exact values by 430 digits)
test("matrices whose small singular values the usual decomposition has right", () => {
  run(HEAD + `
def show(a, tol=0):
    print(["%.7g" % s for s in np.linalg.svdvals(a)[1:]], np.linalg.matrix_rank(a, tol=tol), "%.7g" % np.linalg.cond(a))
show(np.array([[1., 1], [63, 63]]))
t = 1e-30
show(np.array([[1., 3, 0], [1, 3, t], [0, t, 0]]), 1e-20)
show(np.array([[1e100, 2e100], [0, 1e-250]]))
a = np.array([[1, 1e-20, 0, 0], [0, 1e-20, 0, 0], [0, 0, 1e-7, 1e-7], [0, 0, 1, 2]])
show(a)
p = np.linalg.pinv(a, rcond=0)
print(p[0, 1], abs((a @ p)[0, 1]) < 1e-12, abs(p[2:, 2:] / [[2e7, -1], [-1e7, 1]] - 1).max() < 1e-7)
print(np.linalg.pinv(np.diag([np.nan, 0]), hermitian=True).tolist())
t = 1e-14
print(abs(np.linalg.pinv(np.array([[0, t, 0], [0, t, 1], [0, 0, 1], [1, 0, 1]]))[1, 3]) < 1e-9)
# (what the bidiagonal form loses is looked for in 50 columns at most)
for n in (50, 51):
    a = np.eye(n) * 1e142
    a[0, 2], a[1, 1], a[2, 1] = 1e142, 1, 5e141
    e = np.eye(n)
    e[0, 0], e[0, 1] = 1e-20, 1
    # (of the last the bidiagonal form keeps it)
    print(n, *(abs(np.linalg.svdvals(x)[-1] / s - 1) < 1e-9 for x, s in ((a, (2 / 3) ** .5), (np.vstack([a, a[:40] * 0]), (2 / 3) ** .5), (e, 5e-41 ** .5))))
`, "['0'] 1 inf\n['7.071068e-31', '3.162278e-31'] 1 1.414214e+31\n['4.472136e-251'] 2 inf\n['1', '4.472136e-08', '1e-20'] 4 2.236068e+20\n-1.0 True True\n[[0.0, 0.0], [0.0, 0.0]]\nTrue\n50 True True True\n51 False False True\n");
});

// (the least singular value of each by 420 digits)
test("small singular values of matrices of more than 50 columns, with their vectors", () => {
  run(HEAD + `
def show(a, least):
    u, s, vh = np.linalg.svd(a, full_matrices=False)
    one = np.eye(len(s))
    print(all(abs(x[-1] / least - 1) < 1e-12 for x in (s, np.linalg.svdvals(a))), abs((u * s) @ vh - a).max() < 1e-13 * s[0],
          abs(u.T @ u - one).max() < 1e-13, abs(vh @ vh.T - one).max() < 1e-13, bool(np.all(s[:-1] >= s[1:])))
for n in (51, 64, 101):
    a = np.eye(n)
    a[0, 0], a[0, 1] = 1e-20, 1
    show(a, 5e-41 ** .5)
    show(np.vstack([a, a[:9] * 0]), 5e-41 ** .5)
    show(np.vstack([a, a[:9] * 0]).T, 5e-41 ** .5)
    show(a[::-1, ::-1], 5e-41 ** .5)
    show(np.diag(10. ** -np.arange(n)), 10. ** (1 - n))
a = np.ones((60, 60))
print(np.linalg.matrix_rank(a), np.linalg.matrix_rank(np.zeros((60, 60))), np.linalg.svdvals(np.zeros((60, 60))).any(), abs(np.linalg.pinv(a) - 1 / 3600).max() < 1e-15)
# (an entry above the diagonal that the inverse needs, 23 rounding errors in size; one near the least float64; a zero's sign)
d = np.ones(51)
d[25:] = 1e-12
a = np.diag(d) + np.diag(d[:-1] / 4, 1)
a[24, 25] = 5e-15
p = np.linalg.pinv(a)
print(abs(p[24, 25] + 0.005) < 1e-12, abs(a @ p - np.eye(51)).max() < 1e-13)
a = 1e-100 * np.eye(51)
a[0, 0] = a[1, 1] = 0
a[0, 1] = 1e-304
print(np.linalg.svdvals(a)[-2:].tolist(), np.linalg.matrix_rank(a, tol=0))
a = np.zeros((51, 51))
a[0, :2] = [1, -.75]
print(np.signbit(np.linalg.svd(a)[0][2, 0]))
`, "True True True True True\n".repeat(15) + "1 0 False True\nTrue True\n[1e-304, 0.0] 50\nFalse\n");
});
