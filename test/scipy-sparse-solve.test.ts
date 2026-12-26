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
`);
  const rows = ["A is not triangular: nonzero entry above the diagonal.",
    "A is not triangular: nonzero entry below the diagonal.", "[inf  2.]", "[2. 3.]"];
  assert.deepEqual(got.trim().split("\n"), [...rows, ...rows, "[1. 2.] [2. 1. 4.] [2. 9.]", "[0.5 nan]"]);
});
