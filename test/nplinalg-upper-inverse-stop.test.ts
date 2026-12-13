import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";

// Stop ends _nplinalg.upper_inverse (Rill's chol2inv from 64 columns) while it runs, on engine/nd and in TypeScript:
// engine/nd computes the inverse in pieces of columns (src/runtime/nd.ts ndUpperInverse; each piece the last columns
// of a leading block, the same bits as one call) and Stop is checked after each; the TypeScript loops check it
// after each column. A 2500 x 2500 inverse takes seconds and about 155 pieces; Stop 300 ms in must end it with a
// KeyboardInterrupt short of the whole (fewer pieces, or fewer columns, than the inverse needs), and the session
// works after it. (What is asserted is where it stopped, by those counts, never how long it took.)
const DIST = __dirname + "/..";
const N = 2500;
const SETUP = [
  "import numpy as np, _nplinalg as L",
  `U = np.eye(${N})`,
  // (the module, where it runs, loaded before the timed run)
  "L.upper_inverse(np.eye(2) * 2)",
].join("\n");
// (each execModule a fresh module: the run imports again, from sys.modules, and leaves its results on sys)
const RUN = [
  "import sys, numpy as np, _nplinalg as L",
  `U = np.eye(${N})`,
  "c0, k0 = L._upper_inverse_calls(), L._upper_inverse_columns()",
  "try:",
  "    L.upper_inverse(U)",
  "    result = 'finished'",
  "except KeyboardInterrupt:",
  "    result = 'stopped'",
  "pieces, columns = L._upper_inverse_calls() - c0, L._upper_inverse_columns() - k0",
  "path = L._kernels()[0]",
  "# (the session works after the Stop)",
  "after = L.upper_inverse(np.eye(3) * 4).tolist()",
  "sys._r1_stop = (result, str(pieces), str(columns), path, str(after))",
].join("\n");

// (the pieces ndUpperInverse makes of an n x n inverse: its budget of 2^24 multiply-subtracts each)
function pieces(n: number): number {
  let count = 0;
  for (let c0 = 0; c0 < n; ) {
    let c1 = c0, ops = 0;
    while (c1 < n && (c1 === c0 || ops < 1 << 24)) ops += ((c1 + 1) * (c1 + 2)) / 2, c1++;
    count++, (c0 = c1);
  }
  return count;
}

for (const [label, noWasm] of [["engine/nd", false], ["TypeScript", true]] as const) {
  test(`Stop ends upper_inverse of ${N} columns short of the whole, on ${label}, and the session works after it`, { timeout: 300000 }, async () => {
    const w = new Worker(
      `
      const { parentPort, workerData } = require("node:worker_threads");
      if (workerData.noWasm) globalThis.__SAGEBRUSH_NO_WASM__ = true;
      const c = require(workerData.dist + "/src/compile.js");
      Promise.resolve(c.initParser && c.initParser()).then(() => {
        c.R.importModule("sys").path.push(c.libDir());
        parentPort.postMessage({ intr: c.R.INTR.buffer });
        try {
          c.execModule(workerData.setup, "<setup>", "__main__");
          parentPort.postMessage({ go: true });
          c.execModule(workerData.run, "<test>", "__main__");
          const Obj = require(workerData.dist + "/src/runtime/object");
          const F = require(workerData.dist + "/src/runtime/format");
          const t = Obj.getattr(c.R.importModule("sys"), "_r1_stop");
          const g = (i) => F.str(Obj.callObj(Obj.getattr(t, "__getitem__"), [i]));
          parentPort.postMessage({ done: "ok", result: g(0), pieces: Number(g(1)), columns: Number(g(2)), path: g(3), after: g(4) });
        } catch (e) {
          parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop() });
        }
      });
      `,
      { eval: true, workerData: { dist: DIST, setup: SETUP, run: RUN, noWasm } },
    );
    const r: any = await new Promise((resolve, reject) => {
      let intr: Int32Array | null = null;
      const timer = setTimeout(() => (w.terminate(), resolve({ done: "timed out" })), 240000);
      w.on("message", (m) => {
        if (m.intr) intr = new Int32Array(m.intr);
        if (m.go) setTimeout(() => Atomics.store(intr!, 0, 1), 300);
        if (m.done) (clearTimeout(timer), w.terminate(), resolve(m));
      });
      w.on("error", reject);
    });
    assert.equal(r.done, "ok", JSON.stringify(r));
    assert.equal(r.result, "stopped", JSON.stringify(r));
    if (noWasm) {
      assert.equal(r.path, "typescript");
      assert.equal(r.pieces, 0);
      assert.ok(r.columns >= 1 && r.columns < N, `stopped after ${r.columns} of ${N} columns`);
    } else {
      assert.equal(r.path, "engine/nd");
      assert.equal(r.columns, 0);
      assert.ok(r.pieces >= 1 && r.pieces < pieces(N), `stopped after ${r.pieces} of ${pieces(N)} pieces`);
    }
    assert.equal(r.after, "[[0.25, 0.0, 0.0], [0.0, 0.25, 0.0], [0.0, 0.0, 0.25]]");
  });
}
