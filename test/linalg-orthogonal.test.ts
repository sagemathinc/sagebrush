import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// What must hold for svd, eigh and lstsq, whatever the digits: orthogonal vectors and the matrix back. On master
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

// A complex matrix is solved as a real one of twice the size, whose zero singular values come out as up to
// sqrt(max(m, n)) eps: above SciPy's cutoff eps, with solutions of size 1e14.
test("scipy.linalg.lstsq finds the rank of a complex matrix", () => {
  run(HEAD + `
def c(*shape):
    return rng.normal(size=shape) + 1j * rng.normal(size=shape)
for m, n in ((4, 4), (20, 20), (40, 40), (60, 60), (60, 20), (20, 60)):
    for r in (0, 1, 2, min(m, n)):
        a, x0 = c(m, r) @ c(r, n), c(n)
        x, _, rank, s = sl.lstsq(a, a @ x0)
        if rank != r or not np.abs(a @ x - a @ x0).max() < 1e-11 or not np.linalg.norm(x) <= np.linalg.norm(x0) * (1 + 1e-9):
            bad.append((m, n, r, rank, np.abs(x).max()))
x, _, rank, s = sl.lstsq(np.tile([1., 2, 3, 4], (4, 1)) * (1 + 1j), np.arange(4))
print(bad, rank, np.abs(x - np.array([1, 2, 3, 4]) * (.025 - .025j)).max() < 1e-15)
# (a cutoff that is given is kept as it is)
a = np.diag([1, 1e-15]) * (1 + 0j)
print(sl.lstsq(a, [1, 0])[2], sl.lstsq(a, [1, 0], cond=1e-16)[2], sl.lstsq(a.real, [1, 0])[2])
`, "[] 1 True\n2 2 2\n");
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
`, "{'SVD did not converge'}\n");
});
