import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";

// Stop (the shared interrupt flag, INTR[0]) reaches numpy's long-running calls, each of which runs inside one
// WebAssembly call or a long TypeScript loop: the matrix product (kernels/'s dgemm, engine/nd's threaded GEMM in
// row panels, the int64 loop), LU, QR, the eigenproblems, the SVD, lstsq, the FFT and its tables, sort, argsort,
// unique, np.vectorize's conversions and arange. Each is stopped soon after the request with a KeyboardInterrupt,
// and numpy works afterwards in the same session (the page's Stop otherwise restarts it, every variable gone,
// EN11d §5). The kernels poll the flag through their sb.poll import (kernels/src/lib.rs), the TypeScript loops
// through ops.pollInterrupt.
const DIST = __dirname + "/..";

// (setup runs first, its names handed to the program through sys; the request comes `ms` after the program starts,
// so never during setup; the result is the program's last exception line, a ValueError carrying what it saw)
// (ms null: the request is there before the program starts, after setup)
function interruptAfter(setup: string, code: string, ms: number | null): Promise<{ last: string; late: number }> {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.R.importModule("sys").path.push(c.libDir());
      c.execModule(workerData.setup + "\\nimport sys\\nsys._stop_test = dict(globals())", "<setup>", "__main__");
      if (workerData.preset) Atomics.or(c.R.INTR, 0, 1);
      parentPort.postMessage({ intr: c.R.INTR.buffer });
      try {
        c.execModule(workerData.code, "<test>", "__main__");
        parentPort.postMessage({ done: "finished" });
      } catch (e) {
        parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop() });
      }
    });
    `,
    { eval: true, workerData: { dist: DIST, setup, code, preset: ms === null } },
  );
  return new Promise((resolve, reject) => {
    let asked = 0, stop: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => (w.terminate(), resolve({ last: "no answer", late: Infinity })), (ms ?? 0) + 60000);
    w.on("message", (m) => {
      if (m.intr && ms !== null) stop = setTimeout(() => ((asked = Date.now()), Atomics.or(new Int32Array(m.intr), 0, 1)), ms);
      if (m.done) (clearTimeout(timer), clearTimeout(stop), w.terminate(), resolve({ last: m.done, late: asked ? Date.now() - asked : -1 }));
    });
    w.on("error", reject);
  });
}

// (the call, then a small one of the same kind, whose value shows numpy still works after the interrupt)
const run = (call: string, after: string) => `import sys
globals().update({k: v for k, v in sys._stop_test.items() if not k.startswith("__")})
try:
    ${call}
    r = "finished"
except KeyboardInterrupt:
    r = "KeyboardInterrupt"
raise ValueError(r + " " + repr(${after}))`;
const B = "np.arange(4.0).reshape(2, 2)";
const cases: [string, string, string, string, string][] = [
  ["matmul (engine/nd's GEMM, in panels)", "A = np.ones((3000, 3000))", "A @ A", `(${B} @ ${B}).tolist()`, "[[2.0, 3.0], [6.0, 11.0]]"],
  ["matmul (the kernels' dgemm)", "A = np.ones((4000, 255)); C = np.ones((255, 4000))", "A @ C", `(${B} @ ${B}).tolist()`, "[[2.0, 3.0], [6.0, 11.0]]"],
  ["matmul int64", "A = np.ones((1500, 1500), dtype=np.int64)", "A @ A", "(np.arange(4).reshape(2, 2) @ np.arange(4).reshape(2, 2)).tolist()", "[[2, 3], [6, 11]]"],
  ["svd", "A = np.random.default_rng(1).random((800, 800))", "np.linalg.svd(A)", `np.linalg.svd(${B}, compute_uv=False).round(6).tolist()`, "[3.702459, 0.540182]"],
  ["eig", "A = np.random.default_rng(1).random((700, 700))", "np.linalg.eig(A)", `sorted(np.linalg.eigvals(${B}).real.round(6).tolist())`, "[-0.561553, 3.561553]"],
  ["eigh", "A = np.random.default_rng(1).random((1000, 1000)); A = A + A.T", "np.linalg.eigh(A)", `np.linalg.eigvalsh(${B} + ${B}.T).round(6).tolist()`, "[-1.242641, 7.242641]"],
  ["qr", "A = np.random.default_rng(1).random((2000, 2000))", "np.linalg.qr(A)", `abs(np.linalg.qr(${B})[1]).round(6).tolist()`, "[[2.0, 3.0], [0.0, 1.0]]"],
  ["lstsq", "A = np.random.default_rng(1).random((5000, 1000)); y = np.ones(5000)", "np.linalg.lstsq(A, y, rcond=None)", `np.linalg.lstsq(${B}, np.ones(2), rcond=None)[0].round(6).tolist()`, "[-1.0, 1.0]"],
  ["inv (kernels' LU below 256, per matrix)", "A = np.random.default_rng(1).random((20000, 200, 200))", "np.linalg.inv(A)", `np.linalg.inv(${B} + np.eye(2)).round(6).tolist()`, "[[2.0, -0.5], [-1.0, 0.5]]"],
  ["fft (its tables, then the transform)", "x = np.ones(2**25)", "np.fft.fft(x)", "np.fft.fft(np.ones(4)).real.tolist()", "[4.0, 0.0, 0.0, 0.0]"],
  ["sort", "x = np.random.default_rng(1).random(5 * 10**7)", "np.sort(x)", "np.sort(np.array([3.0, 1.0, 2.0])).tolist()", "[1.0, 2.0, 3.0]"],
  ["argsort", "x = np.random.default_rng(1).random(4 * 10**7)", "np.argsort(x)", "np.argsort(np.array([3.0, 1.0, 2.0])).tolist()", "[1, 2, 0]"],
  ["unique", "x = np.random.default_rng(1).integers(0, 10**9, 4 * 10**7)", "np.unique(x)", "np.unique(np.array([3, 1, 3])).tolist()", "[1, 3]"],
  ["np.vectorize", "f = np.vectorize(lambda t: t + 1)", "f(np.arange(10**8))", "f(np.arange(3)).tolist()", "[1, 2, 3]"],
  ["arange int64", "", "np.arange(2**62, 2**62 + 10**8 * 1024, 1024)", "np.arange(3).tolist()", "[0, 1, 2]"],
];

for (const [name, setup, call, after, want] of cases) {
  test(`Stop interrupts numpy's ${name}, and numpy works after it (EN11d §5)`, async () => {
    const { last, late } = await interruptAfter("import numpy as np\n" + setup, run(call, after), 500);
    assert.equal(last, `ValueError: KeyboardInterrupt ${want}`);
    // (soon after the request: well under the page's 2 s, past which it restarts the session)
    assert.ok(late >= 0 && late < 1000, `${late} ms`);
  });
}

// A Stop inside a kernel that overwrites the relaxed module's cached table (numpy.random's fills write their log
// table where exp's was) forgets that table before raising, so exp after it reloads its own: np.exp is right after an
// interrupted g.random (the request already there when the fill starts; its first poll, at 2^16 outputs, takes it)
test("Stop inside numpy.random's fill leaves exp's cached table reloaded, its values right after (EN11d §5)", async () => {
  const setup = "import numpy as np\nx = np.arange(64.0) / 64\nwant = np.exp(x).tolist()\ng = np.random.default_rng(3)";
  // (no loop before the fill, so no poll takes the request first: the names restored by one dict update)
  const code = `import sys
globals().update(sys._stop_test)
try:
    g.random(131072)
    r = "finished"
except KeyboardInterrupt:
    r = "KeyboardInterrupt"
raise ValueError(r + " " + repr(np.exp(x).tolist() == want) + " " + repr(np.exp(x)[:4].tolist()))`;
  const { last } = await interruptAfter(setup, code, null);
  assert.match(last, /^ValueError: KeyboardInterrupt True \[1\.0, 1\.01574/);
});

// (arange's int64 fast path takes no step for a single value: arange(0, 1, 10**400) is [0], as before)
test("np.arange with one value and a step past int64 is that value (int64 and uint64)", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [DIST + "/src/cli.js", "-c",
    "import numpy as np\nprint([np.arange(0, 1, s, dtype=d).tolist() for s in (10**400, -10**400, 10**30) for d in (np.int64, np.uint64)])"], { encoding: "utf8" });
  assert.equal(out, "[[0], [0], [], [], [0], [0]]\n");
});

// engine/nd's single-call LU and Cholesky (inv, solve, det, slogdet and cholesky at their engine/nd sizes) poll through
// the module's own sb.poll import; a module pinned before it has no such import, and this waits for the one that does
const ndPolls = (() => {
  try {
    const bytes = require("node:fs").readFileSync(DIST + "/../wasm/sagebrush-nd.wasm");
    return WebAssembly.Module.imports(new WebAssembly.Module(bytes)).some((i) => i.module === "sb" && i.name === "poll");
  } catch {
    return false;
  }
})();
const ndCases: [string, string, string, string, string][] = [
  ["inv", "A = np.random.default_rng(1).random((3000, 3000))", "np.linalg.inv(A)", `np.linalg.inv(${B} + np.eye(2)).round(6).tolist()`, "[[2.0, -0.5], [-1.0, 0.5]]"],
  ["solve", "A = np.random.default_rng(1).random((3000, 3000)); y = np.ones(3000)", "np.linalg.solve(A, y)", `np.linalg.solve(${B} + np.eye(2), np.ones(2)).round(6).tolist()`, "[1.5, -0.5]"],
  ["det", "A = np.random.default_rng(1).random((3000, 3000))", "np.linalg.det(A)", `round(float(np.linalg.det(${B} + np.eye(2))), 6)`, "2.0"],
  ["cholesky", "A = np.random.default_rng(1).random((3000, 3000)); A = A @ A.T + 3000 * np.eye(3000)", "np.linalg.cholesky(A)", "np.linalg.cholesky(np.array([[4.0, 2.0], [2.0, 5.0]])).tolist()", "[[2.0, 0.0], [1.0, 2.0]]"],
];
for (const [name, setup, call, after, want] of ndCases) {
  test(`Stop interrupts np.linalg.${name} at 3000 (engine/nd's poll), and numpy works after it (EN11d §5)`, { skip: ndPolls ? false : "the pinned engine/nd module has no sb.poll import yet" }, async () => {
    const { last, late } = await interruptAfter("import numpy as np\n" + setup, run(call, after), 500);
    assert.equal(last, `ValueError: KeyboardInterrupt ${want}`);
    assert.ok(late >= 0 && late < 1000, `${late} ms`);
  });
}
