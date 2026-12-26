import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
const file = __dirname + "/../../test/scipy_sparse_eigs.py";
const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("eigs of a real nonsymmetric matrix returns eigenpairs", () => {
  const lines = run(file, "sagebrush").trimEnd().split("\n");
  assert.equal(lines.length, 7);
  for (const line of lines.slice(0, 5)) assert.match(line, / ok$/);
  for (const line of lines.slice(5)) assert.match(line, / True True$/);
});

test("minimum_spanning_tree takes NaN weights last, as SciPy", () => {
  const got = run("-c", `
import numpy as np
from scipy.sparse import csr_array
from scipy.sparse.csgraph import minimum_spanning_tree
n = np.nan
for g in ([[0, n, 1.], [0, 0, 2.], [0, 0, 0]], [[0, n, 0], [0, 0, 2.], [0, 0, 0]]):
    print(minimum_spanning_tree(csr_array(g)).toarray().tolist())
`);
  assert.equal(got, "[[0.0, 0.0, 1.0], [0.0, 0.0, 2.0], [0.0, 0.0, 0.0]]\n[[0.0, nan, 0.0], [0.0, 0.0, 2.0], [0.0, 0.0, 0.0]]\n");
});

test("a Python complex is not stored in a real sparse array, and the entry is kept", () => {
  const got = run("-c", `
import numpy as np
import scipy.sparse as sp
for kind in ("csr_array", "csc_array", "lil_array", "dok_array", "csr_matrix"):
    for dtype in (float, np.int64):
        a = getattr(sp, kind)(np.array([[3, 0], [0, 1]], dtype=dtype))
        for key in ((0, 0), (0, 1), (slice(None), 0)):
            try:
                a[key] = 2j
                print("stored")
            except TypeError as e:
                print(str(e).split("(")[0], a.toarray().tolist() == [[3, 0], [0, 1]], a.nnz)
`).trimEnd().split("\n");
  assert.equal(got.length, 30);
  got.forEach((line, i) => assert.equal(line, (i % 6 < 3 ? "float" : "int") + " True 2"));
});
