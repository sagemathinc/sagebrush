import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ndQr, ndTranspose, useNd } from "../src/runtime/nd";

// numpy.linalg.qr on engine/nd's blocked QR (src/runtime/nd.ts ndQr): from 160 x 160 the public call gives the
// module's bits; below it, and without WebAssembly, the older loops run, to the same signs and bounds. And _nplinalg's
// Q'B (MATLAB's [C, R] = qr(S, B)) goes the way qr goes: the same R, bit for bit. (The values against NumPy's:
// numpy-tests/test_linalg_qr.py.)
const CLI = join(__dirname, "..", "src", "cli.js");
const PROGRAM = `
import numpy as np, _nplinalg
def seeded(m, n):
    s, out = 5, []
    for _ in range(m * n):
        s = (s * 1103515245 + 12345) % 2**32
        out.append(s / 2**32 - 0.5)
    return np.array(out).reshape(m, n)
A = seeded(170, 170)
q, r = np.linalg.qr(A)
print(q.tobytes().hex()[:4000], r.tobytes().hex()[:4000])
for m, n in ((40, 40), (170, 170), (300, 130), (130, 300)):
    A = seeded(m, n)
    A[:, 3] = 0
    b = A[:, :4] + 1
    for complete in (False, True):
        q, r = np.linalg.qr(A, mode="complete" if complete else "reduced")
        c, r2 = _nplinalg.qr_qtb(A, b, complete)
        eps = 4 * max(m, n) * 2.0**-52
        assert np.array_equal(r, r2) and np.linalg.norm(c - q.T @ b) < eps * np.linalg.norm(b), (m, n)
        assert np.linalg.norm(q @ r - A) < eps * np.linalg.norm(A) and np.linalg.norm(q.T @ q - np.eye(q.shape[1])) < eps
        k = min(m, n)
        h, tau = np.linalg.qr(A, mode="raw")
        # (the signs are one rule on every path: dgeqrf's)
        assert np.allclose(np.triu(h.T)[:k], r[:k], rtol=0, atol=1e-11)
    A[2, 1] = np.nan
    q, r = np.linalg.qr(A)
    c, r2 = _nplinalg.qr_qtb(A, b, False)
    assert np.array_equal(np.isnan(r), np.isnan(r2)) and np.isfinite(r[0, 0]) and np.isnan(r[1, 1:]).all() and np.isnan(c[1:]).all(), "NaN"
print("ok")
`;
const run = (env: Record<string, string>) =>
  execFileSync(process.execPath, [CLI, "-c", PROGRAM], { env: { ...process.env, ...env }, encoding: "utf8" }).trim().split("\n");

test("numpy.linalg.qr gives engine/nd's bits from 160 x 160; Q'B agrees with qr on both sides of the crossover", () => {
  const [bits, ok] = run({});
  assert.equal(ok, "ok");
  const n = 170, A = new Float64Array(n * n);
  for (let i = 0, s = 5; i < A.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    A[i] = s / 4294967296 - 0.5;
  }
  assert.ok(useNd());
  const N = ndQr("q", n, n, n, (f, a) => ndTranspose(A, 0, n, n, f, a))!;
  const Q = new Float64Array(n * n), R = new Float64Array(n * n);
  ndTranspose(N.f64, N.c, n, n, Q, 0);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) R[i * n + j] = N.f64[N.a + j * n + i];
  const hex = (x: Float64Array) => Buffer.from(x.buffer).toString("hex").slice(0, 4000);
  assert.equal(bits, `${hex(Q)} ${hex(R)}`);
});

test("without WebAssembly the loops meet the same bounds and signs", () => {
  assert.equal(run({ SAGEBRUSH_NO_WASM: "1" })[1], "ok");
});
