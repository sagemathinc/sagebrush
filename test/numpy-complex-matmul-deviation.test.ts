import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A documented deviation (NUMPY.md, linalg): a complex contraction keeps a finite real part that cancels between the
// real and imaginary products on every shape. NumPy's result depends on the shape and on OpenBLAS's kernel: its zgemv
// sums each term's complex product (1x2 @ 2x2 keeps the 1: numpy-tests/test_matmul_audit_b2084.py, byte-identical),
// but its zgemm and zdotu at some shapes sum ar*br and ai*bi in separate accumulators and lose it. Sagebrush sums each
// term's four-multiply product in k order everywhere: the exact result, whatever the shape (audit B2084).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("complex matmul keeps the real part at 2**53 on shapes where NumPy's zgemm loses it (a documented deviation)", () => {
  const out = py(`
import numpy as np
s = 2 ** 53
a = np.zeros((2, 4), complex); a[:, 0] = complex(s, s); a[:, 1] = 1
b = np.zeros((4, 2), complex); b[0, :] = 1 + 1j; b[1, :] = 1
print((a @ b).tolist())
print(np.dot(a, b).real.tolist(), (a[0] @ b[:, 0]).real)
# (every order of the terms, and a product large enough for the real GEMM paths: the 1 kept each time)
import itertools
print(sorted({str((a[:, list(q)] @ b[list(q)]).real.tolist()) for q in itertools.permutations(range(4))}))
for dt, u in ((complex, s), (np.complex64, 2 ** 24)):
    A = np.zeros((300, 300), dt); A[:, 0] = complex(u, u); A[:, 1] = 1
    B = np.zeros((300, 300), dt); B[0, :] = 1 + 1j; B[1, :] = 1
    print(np.unique((A @ B).real).tolist(), np.unique((A[:, ::-1] @ B[::-1]).real).tolist())
`);
  // NumPy 2.5.1 (OpenBLAS 0.3.33, OPENBLAS_CORETYPE=Haswell) prints, zgemm and zdotu losing the 1:
  //   [[1.8014398509481984e+16j, 1.8014398509481984e+16j], [1.8014398509481984e+16j, 1.8014398509481984e+16j]]
  //   [[0.0, 0.0], [0.0, 0.0]] 0.0
  //   ['[[0.0, 0.0], [0.0, 0.0]]']            (every order of the terms)
  //   [0.0, 1.0] [0.0]                         (300 x 300 complex128: some outputs keep the 1; reversed, none)
  //   [0.0, 1.0] [0.0]                         (300 x 300 complex64, at 2**24)
  assert.equal(out, "[[(1+1.8014398509481984e+16j), (1+1.8014398509481984e+16j)], [(1+1.8014398509481984e+16j), (1+1.8014398509481984e+16j)]]\n"
    + "[[1.0, 1.0], [1.0, 1.0]] 1.0\n"
    + "['[[1.0, 1.0], [1.0, 1.0]]']\n"
    + "[1.0] [1.0]\n[1.0] [1.0]\n");
});
