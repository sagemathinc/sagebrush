import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
const file = __dirname + "/../../test/scipy_sparse_eigs.py";
const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("eigs of a real nonsymmetric matrix returns eigenpairs", () => {
  const lines = run(file, "sagebrush").trimEnd().split("\n");
  assert.equal(lines.length, 14);
  for (const line of lines.slice(0, 12)) assert.match(line, / ok$/);
  for (const line of lines.slice(12)) assert.match(line, / True True$/);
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
