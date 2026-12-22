import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Where Sagebrush's scipy.linalg is right and SciPy 1.18.1 is not, so that scipy-tests/test_linalg_edges.py can't compare
// the two: expm against 80-digit arithmetic (mpmath 1.3.0, scaling and squaring of the Taylor series), and the
// Frobenius norm of a matrix whose squares overflow or underflow.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

// [name, matrix, its exponential, the relative error allowed in each entry, what SciPy gives]
const EXPM: [string, number[][], number[][], number, string][] = [
  ["nearly equal diagonal", [[1, 1e5], [0, 1 + 1e-9]], [[2.718281828459045, 271828.1829818186], [0, 2.718281831177327]], 1e-15,
    "271828.18189893: 9 digits"],
  ["nearly equal diagonal, lower", [[-2, 0, 0], [3e4, -2 + 1e-10, 0], [1, 5e6, 0.25]],
    [[0.1353352832366127, 0, 0], [4060.058497301384, 0.1353352832501462, 0], [25012910998.763695, 2552644.7410858846, 1.2840254166877414]], 1e-14,
    "digits lost to the same cancellation"],
  ["integers", [[1, 2], [3, 4]], [[51.968956198705, 74.73656456700321], [112.10484685050481, 164.07380304920983]], 3e-15, "5e-14 relative error"],
  ["decay", [[-1e3, 1e3], [1e3, -1e3]], [[0.5, 0.5], [0.5, 0.5]], 1e-13, "0.5000000000001"],
  ["badly balanced", [[0, 1e300], [1e-300, 0]], [[1.543080634815244, 1.1752011936438016e300], [1.1752011936438015e-300, 1.543080634815244]], 1e-15, "NaN"],
  ["large above the diagonal", [[-5, 1e300, 2], [0, -3, 1], [0, 0, -700]],
    [[0.006737946999085467, 2.1524560684389237e298, 3.0867813194577866e295], [0, 0.049787068367863944, 7.143051415762403e-5], [0, 0, 9.85967654375977e-305]], 1e-14, "NaN"],
];

test("expm where SciPy loses digits or gives NaN: each entry is right", () => {
  const got: number[][][] = JSON.parse(py(`
import json
from scipy.linalg import expm
print(json.dumps([expm(a).tolist() for a in json.loads('''${JSON.stringify(EXPM.map((c) => c[1]))}''')]))
`));
  EXPM.forEach(([name, , want, tol], c) => want.forEach((row, i) => row.forEach((x, j) => {
    const y = got[c][i][j];
    assert.ok(Math.abs(y - x) <= tol * Math.abs(x), `${name} [${i}, ${j}]: ${y}, not ${x}`);
  })));
});

test("expm of a matrix whose powers overflow decays to 0, and one too large is inf (SciPy: NaN)", () => {
  assert.equal(py(`
from scipy.linalg import expm
print(expm([[-1e100, 0], [1, -1e100]]).tolist())
print(expm([[-2e200, 1e200], [1e200, -2e200]]).tolist())
print(expm([[1, 1e308], [0, 1]]).tolist())
`), "[[0.0, 0.0], [0.0, 0.0]]\n[[0.0, 0.0], [0.0, 0.0]]\n[[2.718281828459045, inf], [0.0, 2.718281828459045]]\n");
});

test("expm of a triangular matrix, an exponential out of range: the entries that are in range (SciPy: NaN)", () => {
  const got = py(`
from scipy.linalg import expm
for a, i, j, x in (([[800, 1e-300], [0, 801]], 0, 1, 4.684679884833828e47), ([[715, 1e-10], [0, 712]], 0, 1, 1.050157026709317e300),
                   ([[-800, 1e300], [0, -800]], 0, 1, 3.6678745841776874e-48), ([[800, 0, 1], [0, 801, 0], [0, 0, 1]], 0, 1, 0),
                   ([[2000, 1], [0, 1]], 1, 0, 0), ([[800, 1], [0, 900]], 0, 1, float("inf"))):
    y = float(expm(a)[i, j])
    print(y == x or abs(y - x) <= 1e-13 * x, y)
print(any(expm([[-1.7e308, 1.7e308, 1.7e308], [0, -1.7e308, 1.7e308], [0, 0, -1.7e308]]).ravel().tolist()))
print(expm([[-1.7e308, 1.7e308], [0, -1.7e308]]).tolist())
`);
  assert.equal(got.match(/^True /gm)?.length, 6, got);
  assert.ok(got.endsWith("False\n[[0.0, 0.0], [0.0, 0.0]]\n"), got);
});

test("norm of a matrix whose squares overflow or underflow (SciPy: inf, 0)", () => {
  const got: number[] = JSON.parse(py(`
import json
from scipy.linalg import norm
print(json.dumps([float(norm([[3 * s, 0], [0, 4 * s]], o) / s) for s in (1e200, 1e-170, 1e-300) for o in (None, "fro")]))
`));
  assert.equal(got.length, 6);
  for (const r of got) assert.ok(Math.abs(r - 5) < 1e-14, String(r));
  assert.equal(py(`
import numpy as np
from scipy.linalg import norm
print([bool(abs(float(norm(np.array([[3 * s, 0], [0, 4 * s]], "f"))) / s - 5) < 1e-6) for s in (1e20, 1e30, 1e-22, 1e-30)])
`), "[True, True, True, True]\n");
});

test("eigenvalues of a diagonal matrix with very large and very small entries are its entries (SciPy: 1.2e-200)", () => {
  assert.equal(py(`
from scipy.linalg import eigvalsh
print(eigvalsh([[1e200, 0], [0, 1e-200]]).tolist())
`), "[1e-200, 1e+200]\n");
});

test("solve: a 1 x 1 matrix divides a stack of right-hand sides (SciPy: ValueError)", () => {
  assert.equal(py(`
from scipy.linalg import solve
print(solve([[2.0]], [[[1.0, 2.0]], [[3.0, 4.0]]]).tolist())
`), "[[[0.5, 1.0]], [[1.5, 2.0]]]\n");
});
