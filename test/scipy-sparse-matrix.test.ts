import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const rows = __dirname + "/../../test/scipy_sparse_matrix";
const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args],
  { encoding: "utf8" }).trimEnd().split("\n");

test("sum, mean, todense and A + dense of the sparse matrices give numpy's own matrix, as in SciPy 1.18.1", () => {
  const got = run(rows + ".py");
  const want = readFileSync(rows + ".out", "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => assert.equal(got[i], line));
});

test("scipy.sparse alone doesn't load numpy's matrix class", () => {
  assert.deepEqual(run("-c", `
import sys
import scipy.sparse as sp
a = sp.csr_matrix([[1, 2]])
print("numpy._matrix" in sys.modules, a.sum(), (a @ a.T).toarray().tolist(), "numpy._matrix" in sys.modules)
print(a.sum(axis=0), "numpy._matrix" in sys.modules)
`), ["False 3 [[5]] False", "[[1 2]] True"]);
});
