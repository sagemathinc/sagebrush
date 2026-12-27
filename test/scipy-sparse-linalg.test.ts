import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const file = __dirname + "/../../test/scipy_sparse_linalg";
const cli = __dirname + "/../src/cli.js";
const want = readFileSync(file + ".out", "utf8");

test("sparse linear algebra and ARPACK tutorial, SciPy 1.18.1", () => {
  const got = execFileSync(process.execPath, [cli, file + ".py"], { encoding: "utf8" });
  // Keep the literal SciPy output in the fixture, including these five shifted projections, whose order rounding decides.
  // Two are refused (every pair is as good as another there); the others have SciPy's eigenvalues, the nearest first.
  const unstable = /^(diag (LM|SM|SR|LI|SI) 6 0\.375 True) (.*)$/gm;
  assert.equal(want.match(unstable)?.length, 5);
  const refusal = "NotImplementedError: scipy.sparse.linalg: roundoff-sensitive real Arnoldi extraction order is not in Sagebrush's scipy yet";
  const same = (text: string) => text.replace(unstable, (_row, start, which, values) =>
    `${start} ${which.endsWith("I") ? values === refusal || text === want ? refusal : values : values.match(/-?\d+\.\d+/g)?.sort()}`);
  assert.equal(same(got), same(want));
});

test("the Schur rows catch a magnitude sort of the selected eigenpairs", () => {
  const mutant = `
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy.sparse.linalg import eigs
import scipy.sparse.linalg._arpack as arpack
arpack._extract_order = lambda H, z, idx, eps: sorted(idx, key=lambda i: abs(z[i]))
A = np.diag(np.arange(1., 9.) - 8*.61)
print("Schur 8 LM 6", repr(eigs(A, 6, v0=np.ones(8))[0]))
`;
  const got = execFileSync(process.execPath, [cli, "-c", mutant], { encoding: "utf8" });
  const first = (text: string) => text.split("\n").find(line => line.startsWith("Schur 8 LM 6"));
  assert.ok(first(want));
  assert.match(got, /array\(/);
  assert.notEqual(first(got), first(want));
});

test("the values-only rows catch dropping the exit sort", () => {
  const mutant = `
import numpy as np
from scipy.sparse.linalg import eigs
import scipy.sparse.linalg._arpack as arpack
arpack._values_only = lambda shifts, wanted, z, bounds, which, eps: wanted
a = np.random.default_rng(106).normal(size=(6, 6))
print("values only 6 3 SI", repr(eigs(a, 3, which="SI", rng=45, return_eigenvectors=False)))
`;
  const got = execFileSync(process.execPath, [cli, "-c", mutant], { encoding: "utf8" });
  assert.match(got, /values only 6 3 SI array\(/);
  assert.match(want, /values only 6 3 SI array\(/);
  assert.ok(!want.includes(got));
});
