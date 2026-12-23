import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// numpy.linalg.eigh of matrices whose rows differ greatly in size, against 420-digit arithmetic (mpmath 1.3.0).  LAPACK,
// so NumPy, loses the small eigenvalues of several of these; the comparisons in numpy-tests can't have them.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

// [name, matrix, its eigenvalues]
const CASES: [string, number[][], number[]][] = [
  ["a large entry first", [[1e+20, 0, 0], [0, 2, 1], [0, 1, 3]], [1.381966011250105, 3.618033988749895, 1e+20]],
  ["a large entry last", [[2, 1, 0], [1, 3, 0], [0, 0, 1e+20]], [1.381966011250105, 3.618033988749895, 1e+20]],
  ["graded, down", [[4e+20, 1000000000000000.0, 20000000000.0, 100000.0], [1000000000000000.0, 30000000000.0, -100000.0, 2], [20000000000.0, -100000.0, 5, 1e-05], [100000.0, 2, 1e-05, 2e-10]], [-2.857142857083149e-12, 3.1818181817900095, 27500000000.646305, 4.000000000025e+20]],
  ["graded, up", [[2e-10, 1e-05, 2, 100000.0], [1e-05, 5, -100000.0, 20000000000.0], [2, -100000.0, 30000000000.0, 1000000000000000.0], [100000.0, 20000000000.0, 1000000000000000.0, 4e+20]], [-2.857142857083149e-12, 3.1818181817900095, 27500000000.646305, 4.000000000025e+20]],
  ["graded, mixed", [[5, 20000000000.0, 1e-05, -100000.0], [20000000000.0, 4e+20, 100000.0, 1000000000000000.0], [1e-05, 100000.0, 2e-10, 2], [-100000.0, 1000000000000000.0, 2, 30000000000.0]], [-2.857142857083149e-12, 3.1818181817900095, 27500000000.646305, 4.000000000025e+20]],
  ["large coupling", [[1e+200, 1e+190], [1e+190, 1]], [-1.0000000000000001e+180, 1e+200]],
  ["a tiny block", [[1e+200, 0, 0], [0, 2e-200, 1e-200], [0, 1e-200, 3e-200]], [1.381966011250105e-200, 3.618033988749895e-200, 1e+200]],
  ["the ends of the range", [[1e+308, 0, 0], [0, 0, 0.001], [0, 0.001, 0]], [-0.001, 0.001, 1e+308]],
  ["indefinite", [[-1000000000000.0, 100000.0, 0], [100000.0, 3, 1], [0, 1, -2]], [-1000000000000.01, -2.192225426248239, 3.202225426248209]],
  ["small beside a coupling of 1e10", [[1, 1, 1], [1, 3, 10000000000.0], [1, 10000000000.0, 1e+20]], [0.3819660113395479, 2.6180339886604522, 1e+20]],
  // (by hand: the small one is d - b^2 / a for [[a, b], [b, d]])
  ["a coupling across 350 decades", [[1e200, 1], [1, 1e-150]], [1e-150, 1e200]],
  ["a coupling across 600 decades", [[5e-300, 1], [1, 1e300]], [4e-300, 1e300]],
  ["near the largest number", [[1.5e308, 1e140, 0], [1e140, 1, 1], [0, 1, 3]], [0.5857864376269049, 3.414213562373095, 1.5e308]],
  ["indefinite, zeros on the diagonal", [[0, 1e9, 0], [1e9, 0, 1e24], [0, 1e24, 1e30]], [-9.99999999999e17, 1, 1.000000000001e30]],
  ["subnormal beside 1e308", [[0, 1e-320, 0], [1e-320, 0, 1e-320], [0, 1e-320, 1e308]], [-1e-320, 1e-320, 1e308]],
];

test("eigh and eigvalsh keep the small eigenvalues beside much larger rows", () => {
  const got: [number[], number[], number, number][] = JSON.parse(py(`
import json
import numpy as np
out = []
for a in json.loads('${JSON.stringify(CASES.map((c) => c[1]))}'):
    a = np.array(a, float)
    w, v = np.linalg.eigh(a)
    top = np.abs(a).max()
    out.append([w.tolist(), np.linalg.eigvalsh(a, "U").tolist(), np.abs(a / top @ v - v * (w / top)).max().item(),
                np.abs(v.T @ v - np.eye(len(a))).max().item()])
print(json.dumps(out))
`));
  CASES.forEach(([name, , want], c) => {
    const [w, only, residual, orthogonal] = got[c];
    want.forEach((x, i) => {
      assert.ok(Math.abs(w[i] - x) <= (name.startsWith("graded") ? 5e-14 : 2e-15) * Math.abs(x), `${name}: ${w[i]}, not ${x}`);
      assert.equal(only[i], w[i], name);
    });
    assert.ok(residual < 1e-15 && orthogonal < 2e-15, `${name}: residual ${residual}, orthogonality ${orthogonal}`);
  });
});

test("eigh of graded positive definite matrices: each eigenvalue to rounding, in every order of the rows", () => {
  // (D (I + u u') D for a diagonal D: the eigenvalues don't depend on the order, their product is the determinant)
  assert.equal(py(`
import numpy as np
r = np.random.default_rng(3)
for n in (2, 5, 12, 40, 100):
    d, u = 2.0 ** r.integers(-30, 30, n), r.normal(size=n)
    a = d[:, None] * (np.eye(n) + np.outer(u, u)) * d
    w, v = np.linalg.eigh(a)
    logdet = 2 * np.log(d).sum() + np.log(1 + u @ u)
    p = np.argsort(d)[::-1]
    w2 = np.linalg.eigvalsh(a[np.ix_(p, p)])
    print(n, abs(np.log(w).sum() - logdet) < 1e-11, np.abs(w2 / w - 1).max() < 1e-12, np.abs(v.T @ v - np.eye(n)).max() < 1e-13)
`), [2, 5, 12, 40, 100].map((n) => `${n} True True True\n`).join(""));
});

test("eigh of large uneven parts, and of rows that differ by exactly 2^20", () => {
  // (diagonally dominant: every eigenvalue of the first is at least 1, the smallest NumPy's 1.00100691523363)
  assert.equal(py(`
import numpy as np
def tri(n):
    return 3 * np.eye(n) + np.eye(n, k=1) + np.eye(n, k=-1)
for n in (101, 230):
    a = tri(n)
    a[-3, -3], a[-2, -2], a[-1, -1] = 2e17, 1e17, 1e17
    w = np.linalg.eigvalsh(a)
    # the small ones: those of the leading block, to about 1e-17
    small = 3 - 2 * np.cos(np.arange(1, n - 2) * np.pi / (n - 2))
    print(np.abs(w[:n - 3] / small - 1).max() < (1e-14 if n == 101 else 1e-12), w[n - 3:].tolist())
    a = tri(n) * 1e-100
    a[-1, -1] = 1e240
    w = np.linalg.eigvalsh(a)
    small = 3 - 2 * np.cos(np.arange(1, n) * np.pi / n)
    print(np.abs(w[:-1] / 1e-100 / small - 1).max() < 1e-13, w[-1])
a = np.array([[2**20, 0, 0, 0], [0, 1, .5, 0], [0, .5, 1, .5], [0, 0, .5, 1]]) * 2.**650
print(np.abs(np.linalg.eigvalsh(a) / 2.**650 / [1 - .5**.5, 1, 1 + .5**.5, 2**20] - 1).max() < 1e-15)
print(np.abs(np.linalg.eigvalsh(np.array([[2, 1], [1, 2]]) * 2.**-700) / 2.**-700 / [1, 3] - 1).max() < 1e-15)
`), "True [1e+17, 1e+17, 2e+17]\nTrue 1e+240\n".repeat(2) + "True\nTrue\n");
});
