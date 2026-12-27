import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const path = __dirname + "/../../test/scipy_sparse_direct";
const want = readFileSync(path + ".out", "utf8");
const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

// SciPy's own answer on these 8 rows depends on the OpenBLAS kernel: the .out
// was made with SkylakeX kernels, and scipy_sparse_direct.haswell.out holds the
// same rows under OPENBLAS_CORETYPE=Haswell (float32 last digits; NaN with
// MatrixRankWarning for the exactly singular cancel0, where SkylakeX gives
// finite ±7.2e16). Either reference line is accepted for these rows only.
const kernel = new Map(readFileSync(path + ".haswell.out", "utf8").trim().split("\n")
  .map(s => [s.split(" ", 2).join(" "), s]));

test("LIL to CSC and sparse direct solves, SciPy 1.18.1 and NumPy 2.5.1", () => {
  const got = run(path + ".py").split("\n");
  const rows = want.split("\n");
  assert.equal(got.length, rows.length);
  assert.equal(kernel.size, 8);
  let alternates = 0;
  rows.forEach((s, i) => {
    const other = kernel.get(s.split(" ", 2).join(" "));
    if (other !== undefined) alternates++;
    if (other !== undefined && got[i] === other) return;
    assert.equal(got[i], s);
  });
  assert.equal(alternates, 8);
});

test("Sage mode accepts integer indices and a rational coefficient", () => {
  const got = run("--sage", "-c", `
import numpy as np
from scipy.sparse import lil_matrix
from scipy.sparse.linalg import factorized, spsolve
a = lil_matrix((3,3))
a[0,0], a[1,1], a[2,2] = 4, 3, 2
a[0,2], a[1,2] = -1, 1/2
c = a.tocsc()
b = np.array([1,2,3], dtype=float)
solve = factorized(c)
print(solve(b))
print(solve(b, "T"))
print(spsolve(c,b))
`);
  assert.equal(got, "[0.625      0.41666667 1.5       ]\n[0.25       0.66666667 1.45833333]\n[0.625      0.41666667 1.5       ]\n");
});

test("the rows catch identity ordering, a detached row view and lost explicit zeros", () => {
  const definitions = readFileSync(path + ".py", "utf8").split("rng = Random(3584)")[0];
  const got = run("-c", definitions + `
import scipy.sparse.linalg._ordering as symbolic
symbolic.colamd = lambda columns: list(range(len(columns)))
c = sp.diags(([-1]*3, [4]*4, [-1]*3), [-1, 0, 1], format="csc", dtype=float)
row("solve", "COLAMD4", lambda: factors(splu(c)))
view = sp.lil_array.getrowview
sp.lil_array.getrowview = lambda a, i: view(a, i).copy()
a = sp.lil_array([[2, 3], [4, 5]])
v, r = a.getrowview(1), a.getrow(1)
a[1, 1] = 0
row("index", "alias", lambda: (v.rows.tolist(), r.rows.tolist(), r.data.tolist()))
sort = sp.csc_matrix.sort_indices
sp.csc_matrix.sort_indices = lambda a: (sort(a), a.eliminate_zeros())
rng = Random(3584)
for _ in range(80 + 126 + 110):
    rng.randrange(2**30)
row("storage", "0", storage, rng.randrange(2**30), 0)
`);
  const lines = got.trim().split("\n");
  assert.equal(lines.length, 3);
  for (const line of lines) {
    const key = line.split(" ", 2).join(" ") + " ";
    const ref = want.split("\n").find(s => s.startsWith(key));
    assert.ok(ref);
    assert.match(line, / \(/);
    assert.notEqual(line, ref);
  }
});

test("unsupported ordering and incomplete factorization name the missing operation", () => {
  const got = run("-c", `
import scipy.sparse as s
from scipy.sparse.linalg import splu, spilu
# SciPy 1.18.1 prints [3 1 2 0], 6 and 10 respectively.
for f in (lambda: splu(s.csc_matrix([[4,1,0,1],[1,4,1,0],[0,1,4,1],[1,0,1,4]]), permc_spec="MMD_AT_PLUS_A").perm_c,
          lambda: spilu(s.csc_matrix([[4,1],[1,3]]), relax=1).nnz,
          lambda: splu(s.csc_matrix([[21,0,0,-3],[0,20,0,0],[0,0,20,0],[0,0,2,17]]), permc_spec="NATURAL").nnz):
    try:
        f()
    except NotImplementedError as e:
        print(e)
`);
  assert.match(got, /MMD_AT_PLUS_A general graph ordering/);
  assert.match(got, /spilu dropping between supernodes/);
  assert.match(got, /SuperLU nnz for interacting supernodes/);
});
