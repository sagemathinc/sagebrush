import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// (the explicit inverse of A - sigma I was multiplied by: too inaccurate next to an eigenvalue, so eigsh of a graph's
// Laplacian with sigma=0 gave wrong eigenvalues, with no error)
test("eigsh and eigs with sigma at an eigenvalue: the true eigenvalues and vectors", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", __dirname + "/../../test/scipy_sparse_shift_invert.py"], { encoding: "utf8" });
  assert.equal(got, "wrong: 0 of enough: True\n");
});
