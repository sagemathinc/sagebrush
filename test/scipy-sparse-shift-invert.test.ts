import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// (the explicit inverse of A - sigma I was multiplied by: too inaccurate next to an eigenvalue, so eigsh of a graph's
// Laplacian with sigma=0 gave wrong eigenvalues, with no error)
test("eigsh and eigs with sigma at an eigenvalue: the true eigenvalues and vectors", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", __dirname + "/../../test/scipy_sparse_shift_invert.py"], { encoding: "utf8" });
  // (the counts: 2 for each matrix, dense and sparse, that isn't refused as exactly singular)
  assert.equal(got, `tiny cayley True
stiff True
[15. 16.]
[1. 2.] float32 float32
LM [1.202  1.0804 1.    ]
SM [1.4168 2.5752 3.1255]
LR [1.4168 1.202  1.0804]
SR [2.5752 3.1255 1.    ]
buckling True
wrong: 0 {'path': 6, 'eigsh': 32, 'eigs': 32, 'float32': 32, 'inside': 16, 'cayley': 16, 'twice': 2, 'twice eigs': 2, 'centered': 2, 'complex64': 2, 'chain32': 2, 'difference32': 18, 'difference': 6, 'difference eigs': 6}
`);
});
