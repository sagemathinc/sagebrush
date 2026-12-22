import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
const run = (env: Record<string, string>, pre: string[] = []) =>
  execFileSync(process.execPath, [...pre, CLI, "-c", PROGRAM], { env: { ...process.env, ...env }, encoding: "utf8" }).trim().split("\n");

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

// (the module of a pin made before nd_qr: its other exports work, that one is missing)
test("with a module that has no nd_qr the loops run, to the same bounds and signs", () => {
  const dir = mkdtempSync(join(tmpdir(), "nd-old-"));
  try {
    const pre = join(dir, "old.cjs");
    writeFileSync(pre, `
const Instance = WebAssembly.Instance;
let hidden = 0;
WebAssembly.Instance = function (mod, imports) {
  const real = new Instance(mod, imports);
  if (!("nd_qr" in real.exports)) return real;
  hidden++;
  const { nd_qr, ...exports } = real.exports;
  return { exports };
};
process.on("exit", () => console.log("hidden", hidden));
`);
    const out = run({}, ["-r", pre]);
    assert.equal(out[1], "ok");
    assert.match(out[2], /^hidden [1-9]/, "the module was never made");
    assert.notEqual(out[0], run({})[0], "the module's bits without the module");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("which calls run on the module, from which size, and that a Ctrl-C is taken just before and after it", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const nd = require("../src/runtime/nd");
  const Obj = require("../src/runtime/object");
  const { requestCtrlC, consumeCtrlC } = require("../src/runtime/interrupt");
  const s = notebookSession(() => {}, { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, code: "import numpy as np, _nplinalg as L\nrng = np.random.default_rng(3)\nM = lambda m, n: rng.standard_normal((m, n))" });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const g = (name: string) => Obj.callObj(Obj.getattr(main, "__getitem__"), [name]);
  const M = (m: number, n: number) => Obj.callObj(g("M"), [m, n]);
  const L = (f: string, ...args: any[]) => Obj.callObj(Obj.getattr(g("L"), f), args);
  const real = nd.ndQr;
  let ops: string[] = [], during = () => {};
  nd.ndQr = (...job: any[]) => {
    ops.push(job[0]);
    const r = real(...job);
    during();
    return r;
  };
  try {
    const used = (f: () => any) => {
      ops = [];
      f();
      return ops.join(" ");
    };
    // Q and R, and Q'B, from m n min(m, n) = 160^3
    for (const [m, n, on] of [[160, 160, true], [160, 159, false], [159, 160, false], [130, 130, false], [130, 243, true], [130, 242, false]] as [number, number, boolean][]) {
      const A = M(m, n), B = M(m, 2);
      assert.equal(used(() => L("qr", A, false)), on ? "q" : "", `qr ${m} x ${n}`);
      assert.equal(used(() => L("qr", A, true)), on ? "q" : "", `complete qr ${m} x ${n}`);
      assert.equal(used(() => L("qr_qtb", A, B, false)), on ? "qtc" : "", `qr_qtb ${m} x ${n}`);
    }
    // "raw" and "r" from 96^3
    for (const [m, n, on] of [[96, 96, true], [96, 95, false], [95, 96, false]] as [number, number, boolean][]) {
      const A = M(m, n);
      assert.equal(used(() => L("qr_raw", A)), on ? "r" : "", `raw ${m} x ${n}`);
      assert.equal(used(() => L("qr_raw", A, true)), on ? "r" : "", `r ${m} x ${n}`);
    }
    // lstsq from 96^3 where it starts with a QR (or LQ): one side at least 1.6 times the other
    for (const [m, n, want] of [[200, 100, "qtc"], [100, 200, "r qc"], [150, 100, ""], [153, 76, ""], [154, 76, "qtc"], [76, 154, "r qc"], [76, 153, ""]] as [number, number, string][]) {
      const A = M(m, n), B = M(m, 2);
      assert.equal(used(() => L("gelsd", A, B, 1e-15)), want, `lstsq ${m} x ${n}`);
    }
    // an Inf or NaN never reaches it (its memory isn't admitted for the loops that run then)
    const bad = M(170, 170);
    Obj.callObj(Obj.getattr(bad, "__setitem__"), [Obj.tuple([4, 5]), NaN]);
    for (const f of [() => L("qr", bad, false), () => L("qr_qtb", M(170, 170), bad, false), () => L("qr_raw", bad), () => L("qr_raw", bad, true), () => L("gelsd", M(170, 80), bad, 1e-15)]) assert.equal(used(f), "");

    const stopped = (e: any) => Obj.isinstance(e, Obj.T.KeyboardInterrupt);
    const A = M(170, 170), T = M(200, 100), W = M(100, 200), b = M(200, 2), c = M(100, 2);
    const jobs: [string, () => any, string][] = [
      ["qr", () => L("qr", A, false), "q"], ["qr_qtb", () => L("qr_qtb", A, A, false), "qtc"], ["raw", () => L("qr_raw", A), "r"],
      ["r", () => L("qr_raw", A, true), "r"], ["lstsq tall", () => L("gelsd", T, b, 1e-15), "qtc"], ["lstsq wide", () => L("gelsd", W, c, 1e-15), "r"],
    ];
    for (const [name, f, first] of jobs) {
      ops = [];
      requestCtrlC();
      assert.throws(f, stopped, `${name}: a Ctrl-C before the module`);
      assert.deepEqual(ops, [], `${name}: the module ran all the same`);
      during = () => requestCtrlC();
      assert.throws(f, stopped, `${name}: a Ctrl-C during the module's call`);
      assert.deepEqual(ops, [first], `${name}: taken at the call's end`);
      during = () => {};
      assert.equal(consumeCtrlC(), false, `${name}: the Ctrl-C was taken`);
    }
  } finally {
    nd.ndQr = real;
    consumeCtrlC();
  }
});
