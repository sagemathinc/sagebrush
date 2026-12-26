import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const path = __dirname + "/../../test/scipy_sparse_solve";
const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("sparse solves with equal pivots, NaN and triangular matrices, SciPy 1.18.1", () => {
  assert.deepEqual(run(path + ".py").split("\n"), readFileSync(path + ".out", "utf8").split("\n"));
});

test("factors that rounding would decide are refused, the solution is not", () => {
  const got = run("-c", `
import numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import splu
from random import Random
rng = Random(12)
tied = 0
for k in range(30):
    n = rng.choice([4, 6, 9, 14])
    a = np.array([[rng.randint(-3, 3) if rng.random() < .4 else 0 for _ in range(n)] for _ in range(n)], float)
    a += np.eye(n) * (k % 3)
    if np.linalg.matrix_rank(a) < n or np.linalg.cond(a) > 1e3:
        continue
    lu = splu(sp.csc_matrix(a))
    b = np.ones(n)
    assert np.allclose(a @ lu.solve(b), b)
    errors = []
    for name in ("L", "U", "perm_r", "nnz"):
        try:
            getattr(lu, name)
        except NotImplementedError as e:
            errors.append("tied off-diagonal pivots" in str(e))
    if any(errors):
        assert errors == [True] * 4
        tied += 1
print(tied > 0)
`);
  assert.equal(got, "True\n");
});

test("a triangular solve refuses the other triangle and survives a tiny pivot", () => {
  // SciPy 1.18.1 returns [0.5, -0.225, 0.] for the first and [nan, 2.] for the
  // second. Its manual promises LinAlgError for a matrix that is not
  // triangular. The second solution is [(1 - 0*2)/1e-310, 2.], which overflows,
  // and the third is exact. In the last, NaN is below a finite pivot: SciPy
  // calls the matrix singular because it multiplies the NaN by a stored zero.
  const got = run("-c", `
import numpy as np, scipy.sparse as sp, warnings
from scipy.sparse.linalg import spsolve, spsolve_triangular
warnings.simplefilter("ignore")
for make in (sp.csc_array, sp.csr_array):
    for lower in (True, False):
        try:
            print(spsolve_triangular(make([[2., 5, 7], [1, 3, 9], [4, 5, 8]]), [1, 2, 3], lower=lower))
        except np.linalg.LinAlgError as e:
            print(e)
    print(spsolve_triangular(make([[1e-310, 0], [0, 1]]), [1, 2], lower=False))
    print(spsolve_triangular(make([[2.**-1074, 0], [1, 1]]), [2.**-1073, 5]))
a, b = sp.csr_array([[2., 0], [1, 4]]), np.array([2., 9])
print(spsolve_triangular(a, b, overwrite_A=True, overwrite_b=True), a.data, b)
print(spsolve(sp.csc_array([[2., 0], [np.nan, 3]]), np.array([1., 2])))
b = np.array([2.**-1073, 5])
spsolve_triangular(sp.csc_array([[2.**-1074, 0], [1, 1]]), b)
print(b[0] == 2.**-1073, b[1])
for p in (1e-310+0j, 1e-310-2e-310j):
    for make in (sp.csc_array, sp.csr_array):
        x = spsolve_triangular(make([[p, 0], [1, 1]]), np.array([[p, 2*p], [3, 4]]))
        print(np.allclose(x, [[1, 2], [2, 2]], rtol=1e-12, atol=0))
`);
  const rows = ["A is not triangular: nonzero entry above the diagonal.",
    "A is not triangular: nonzero entry below the diagonal.", "[inf  2.]", "[2. 3.]"];
  assert.deepEqual(got.trim().split("\n"), [...rows, ...rows, "[1. 2.] [2. 1. 4.] [2. 9.]", "[0.5 nan]",
    "True 5.0", "True", "True", "True", "True"]);
});

test("equal pivots don't hide a singular matrix", () => {
  // Integer matrices with a row that is a combination of others, and graph
  // Laplacians. SciPy 1.18.1 returns numbers near 1e16 (1e7 in single
  // precision) for some of them, as its rounding falls. Numbers are allowed
  // only where rounding didn't choose a pivot: L exists.
  const got = run("-c", `
import numpy as np, scipy.sparse as sp, warnings
from random import Random
from scipy.sparse.linalg import splu, spsolve
warnings.simplefilter("ignore")
rng = Random(3)
bad = found = 0
for k in range(240):
    n = rng.choice([3, 4, 6, 9])
    if k % 2:
        a = np.array([[rng.randint(-3, 3) for _ in range(n)] for _ in range(n)])
        a[0] = a[-1] + a[-2]
    else:
        a = np.array([[-rng.randint(0, 2) if i != j else 0 for j in range(n)] for i in range(n)])
        a = np.tril(a) + np.tril(a).T
        a -= np.diag(a.sum(axis=0))
    a = a.astype((np.float32, float, np.complex64, complex)[k // 2 % 4])
    try:
        splu(sp.csc_matrix(a)).L
    except RuntimeError as e:
        assert str(e) == "Factor is exactly singular" or "singular at line" in str(e), e
        found += 1
        assert np.isnan(spsolve(sp.csc_matrix(a), np.ones(n, a.dtype))).all()
print(found)

# The rounding of one pivot is spread over later columns. (SciPy finds this
# singular or not as its BLAS rounds.)
a = np.array([[3, 4, 0, 0, 0, 0, 0, 0], [1, 0, 2, -4, 2, 2, 2, 2], [2, -2, 0, -14, 0, 0, 0, 0],
              [-2, 2, -1, 14, -1, -1, -1, -1], [0, 0, 0, 1, -16, 0, 0, 0], [0, 0, 0, 0, 1, -16, 0, 0],
              [0, 0, 0, 0, 0, 1, -16, 0], [0, 0, 0, 0, 0, 0, 1, -16]], np.float32)
print(np.isnan(spsolve(sp.csc_matrix(a), np.arange(1, 9, dtype=np.float32))).all())

# Without a tie a singular system that has a solution is solved. SciPy does so
# for m = 30; for m = 15 its last pivot happens to be 0.
m = 15
d = sp.diags_array([-np.ones(m-1), 2*np.ones(m), -np.ones(m-1)], offsets=[-1, 0, 1]).tolil()
d[0, 0] = d[m-1, m-1] = 1
A = (sp.kron(d, sp.eye_array(m)) + sp.kron(sp.eye_array(m), d)).tocsc()
b = np.arange(m*m) - (m*m-1)/2
print(np.abs(A @ spsolve(A, b) - b).max() < 1e-6)
`);
  const [found, spread, solved] = got.trim().split("\n");
  assert.ok(Number(found) > 200, found);
  assert.equal(spread, "True");
  assert.equal(solved, "True");
});
