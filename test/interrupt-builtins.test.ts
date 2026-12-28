import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import * as zlib from "node:zlib";

// Stop (the shared interrupt flag, INTR[0]) reaches a builtin that consumes
// a long iterable: math.fsum(range(10**12)) and math.prod(...) stop with a
// KeyboardInterrupt (ops.forEach polls it), as the notebook's Stop needs.
const DIST = __dirname + "/..";

// (ms null: the request is there before the program starts)
function interruptAfter(code: string, ms: number | null, wait = 2000, setup = ""): Promise<string> {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      // (lib on the path, as the CLI has it, for numpy)
      c.R.importModule("sys").path.push(c.libDir());
      try {
        const main = workerData.setup ? c.execModule(workerData.setup, "<setup>", "__main__") : null;
        parentPort.postMessage({ intr: c.R.INTR.buffer });
        if (workerData.preset) Atomics.store(c.R.INTR, 0, 1);
        if (main) c.R.loader.exec(workerData.code, main, "exec", "<test>");
        else c.execModule(workerData.code, "<test>", "__main__");
        parentPort.postMessage({ done: "finished" });
      } catch (e) {
        parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop() });
      }
    });
    `,
    { eval: true, workerData: { dist: DIST, code, setup, preset: ms === null } },
  );
  return interruptWorker(w, ms, wait);
}

function interruptWorker(w: Worker, ms: number | null, wait: number, startupMs = 30000): Promise<string> {
  return new Promise((resolve, reject) => {
    let stop: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    let ready = false;
    // HARD-343-1 under CI load: startup must not consume the Stop-recognition
    // window. Its own bounded failure is reported separately from an interrupt.
    const startup = setTimeout(() => finish("", new Error(`interrupt worker start-up exceeded ${startupMs} ms`)), startupMs);
    function finish(result: string, error?: Error) {
      if (ended) return;
      ended = true;
      clearTimeout(startup); clearTimeout(timer); clearTimeout(stop);
      w.terminate().then(() => error ? reject(error) : resolve(result), reject);
    }
    w.on("message", (m) => {
      if (m.intr) {
        ready = true;
        clearTimeout(startup);
        // The recognition window starts when Stop is actually published: a
        // parent stall past both deadlines must not fire them back to back.
        if (ms === null) timer = setTimeout(() => finish("not interrupted"), wait);
        else stop = setTimeout(() => {
          Atomics.store(new Int32Array(m.intr), 0, 1);
          timer = setTimeout(() => finish("not interrupted"), wait);
        }, ms);
      }
      if (m.done) finish(m.done, ready ? undefined : new Error(`interrupt worker completed before readiness: ${m.done}`));
    });
    w.on("error", (e) => finish("", e instanceof Error ? e : new Error(String(e))));
    w.on("exit", (code) => { if (!ended) finish("", new Error(`interrupt worker exited ${code} before reporting`)); });
  });
}

test("worker startup does not consume the Stop window (HARD-343-1)", async () => {
  const w = new Worker(`
    const { parentPort } = require("node:worker_threads");
    const intr = new Int32Array(new SharedArrayBuffer(8));
    Atomics.wait(intr, 0, 0, 100);
    parentPort.postMessage({ intr: intr.buffer });
    while (!Atomics.load(intr, 0)) Atomics.wait(intr, 0, 0, 5);
    parentPort.postMessage({ done: "KeyboardInterrupt" });
  `, { eval: true });
  assert.equal(await interruptWorker(w, 10, 100, 30000), "KeyboardInterrupt");
});
test("a never-ready worker has a distinct bounded failure (HARD-343-1)", async () => {
  const w = new Worker("setInterval(() => {}, 1000)", { eval: true });
  await assert.rejects(interruptWorker(w, 10, 100, 50), /worker start-up exceeded 50 ms/);
});
test("a ready worker that ignores Stop still fails its recognition bound (HARD-343-1)", async () => {
  const w = new Worker(`
    const { parentPort } = require("node:worker_threads");
    parentPort.postMessage({ intr: new SharedArrayBuffer(8) });
    for (;;) {}
  `, { eval: true });
  assert.equal(await interruptWorker(w, 10, 100), "not interrupted");
});
test("a stalled parent does not shorten the Stop recognition window (#4459)", async () => {
  // The worker answers 50 ms after it sees Stop; the parent's event loop is
  // blocked from 100 ms to 2,400 ms after readiness, past both the Stop
  // (300 ms) and the old readiness-armed recognition (2,300 ms) deadlines.
  const w = new Worker(`
    const { parentPort } = require("node:worker_threads");
    const intr = new Int32Array(new SharedArrayBuffer(8));
    parentPort.postMessage({ intr: intr.buffer });
    while (!Atomics.load(intr, 0)) Atomics.wait(intr, 0, 0, 5);
    Atomics.wait(intr, 0, 1, 50);
    parentPort.postMessage({ done: "KeyboardInterrupt" });
  `, { eval: true });
  w.on("message", (m) => {
    if (m.intr) setTimeout(() => { const end = Date.now() + 2300; while (Date.now() < end); }, 100);
  });
  assert.equal(await interruptWorker(w, 300, 2000), "KeyboardInterrupt");
});

test("Stop interrupts math.fsum and math.prod over a long range (HARD-2ED-1)", async () => {
  assert.equal(await interruptAfter("import math\nmath.fsum(range(10**12))", 300), "KeyboardInterrupt");
  assert.equal(await interruptAfter("import math\nmath.prod(range(1, 10**12))", 300), "KeyboardInterrupt");
});

test("an iterator stopped by Stop loses no item: every item taken was used (CORR-F45-2)", async () => {
  // (l += It() goes through ops.forEach, and It's __next__ has no loop of
  // its own to poll Stop; after the KeyboardInterrupt the list must hold
  // every item __next__ gave)
  const last = await interruptAfter(
    [
      "class It:",
      "    fetched = 0",
      "    def __iter__(self):",
      "        return self",
      "    def __next__(self):",
      "        It.fetched += 1",
      "        return It.fetched",
      "l = []",
      "try:",
      "    l += It()",
      "except KeyboardInterrupt:",
      "    raise ValueError('%d %d' % (len(l), It.fetched))",
    ].join("\n"),
    300,
  );
  const m = /^ValueError: (\d+) (\d+)$/.exec(last);
  assert.ok(m, last);
  assert.ok(Number(m![1]) > 1024, last);
  assert.equal(m![1], m![2]);
});

test("Stop interrupts a numpy ufunc over a large array, contiguous or strided (HARD-343-1)", async () => {
  // (huge arguments take the slow correctly rounded reduction: 10**7 of them
  // run for seconds without Stop polls; prepare imports/inputs before ready so
  // the recognition window measures the ufunc, not Python module compilation)
  const big = "import numpy as np\nx = np.full(10**7, 1e300)\n";
  assert.equal(await interruptAfter("np.sin(x)", 300, 2000, big), "KeyboardInterrupt");
  assert.equal(await interruptAfter("np.sin(x[::2])", 300, 2000, big), "KeyboardInterrupt");
  assert.equal(await interruptAfter("np.sin(x.reshape(1000, -1).T)", 300, 2000, big), "KeyboardInterrupt");
});

// HARD-343-1 from rebuilt-engine CI: stopping import/allocation can make the
// end-to-end row pass without reaching the contiguous kernel's scalar fallback.
// Signal from its first scalar call, then retain the 300 ms Stop and 2 s bound.
function sinCosFallback(cos: boolean, interrupt: boolean): Promise<string> {
  const w = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    const { wasmSinCos } = require(workerData.dist + "/src/runtime/kernels.js");
    const CR = require(workerData.dist + "/src/runtime/crmath.js");
    const f = workerData.cos ? CR.cos : CR.sin;
    const n = workerData.interrupt ? 10**7 : (1 << 16) + 17;
    const off = workerData.interrupt ? 0 : 3;
    const src = new Float64Array(n + off).fill(1e300);
    if (!workerData.interrupt) {
      // Cross a chunk boundary with fast/slow, signed-zero and non-finite
      // values, a nonzero input offset, and an untouched output tail.
      const edge = [0, -0, 0.1, -1, 1e300, Infinity, -Infinity, NaN];
      for (let i = 0; i < n; i++) src[off + i] = edge[i % edge.length];
    }
    const dst = new Float64Array(n + 2).fill(123);
    let entered = false;
    try {
      const used = wasmSinCos(workerData.cos, CR.SINCOS_TABLE, src, off, n, dst, (x) => {
        if (!entered) {
          entered = true;
          parentPort.postMessage({ intr: c.R.INTR.buffer });
        }
        return f(x);
      });
      const correct = dst.subarray(0, n).every((v, i) => Object.is(v, f(src[off + i])));
      parentPort.postMessage({ done: used && entered && correct && dst[n] === 123 && dst[n + 1] === 123 ? "finished" : "wrong result or fallback not entered" });
    } catch (e) {
      parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop() });
    }
  `, { eval: true, workerData: { dist: DIST, cos, interrupt } });
  return interruptWorker(w, interrupt ? 300 : null, 2000);
}

// PR #4446 / HARD-343-1: chunk-boundary polls alone can satisfy the timed
// rows. Request Stop inside the real scalar callback and verify its separate
// 1024-call cadence through the public NumPy ufuncs, before a chunk completes.
test("sin and cos observe Stop within 1024 scalar callbacks (HARD-343-1)", async () => {
  const w = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    const kernels = require(workerData.dist + "/src/runtime/kernels.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.R.importModule("sys").path.push(c.libDir());
      const main = c.execModule("import numpy as np\\nx = np.full(65553, 1e300)", "<setup>", "__main__");
      const original = kernels.wasmSinCos;
      let calls = 0;
      kernels.wasmSinCos = (cos, tab, src, off, n, dst, slow) =>
        original(cos, tab, src, off, n, dst, (x) => {
          if (++calls === 1) Atomics.store(c.R.INTR, 0, 1);
          return slow(x);
        });
      parentPort.postMessage({ intr: c.R.INTR.buffer });
      const results = [];
      try {
        for (const name of ["sin", "cos"]) {
          calls = 0;
          Atomics.store(c.R.INTR, 0, 0);
          let result = "finished";
          try { c.R.loader.exec("np." + name + "(x)", main, "exec", "<test>"); }
          catch (e) { result = c.R.formatException(e).trim().split("\\n").pop(); }
          results.push({ name, result, calls });
        }
      } finally {
        kernels.wasmSinCos = original;
        Atomics.store(c.R.INTR, 0, 0);
      }
      parentPort.postMessage({ done: JSON.stringify(results) });
    });
  `, { eval: true, workerData: { dist: DIST } });
  assert.deepEqual(JSON.parse(await interruptWorker(w, null, 2000)), [
    { name: "sin", result: "KeyboardInterrupt", calls: 1024 },
    { name: "cos", result: "KeyboardInterrupt", calls: 1024 },
  ]);
});

// Observe the first poll on a fast-only input: a completed first chunk must
// not imply that the tail was already processed by one uninterruptible call.
test("contiguous sin and cos poll between bounded native chunks (HARD-343-1)", async () => {
  const w = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    const { wasmSinCos } = require(workerData.dist + "/src/runtime/kernels.js");
    const CR = require(workerData.dist + "/src/runtime/crmath.js");
    const ops = require(workerData.dist + "/src/runtime/ops.js");
    parentPort.postMessage({ intr: c.R.INTR.buffer });
    try {
      for (const cos of [false, true]) {
        const src = new Float64Array((1 << 16) + 17).fill(0.1);
        const dst = new Float64Array(src.length).fill(123);
        const f = cos ? CR.cos : CR.sin;
        let polls = 0;
        ops.pollInterrupt = () => {
          if (polls++ === 0 && (!Object.is(dst[0], f(0.1)) || dst[dst.length - 1] !== 123))
            throw new Error("first poll did not split the native work");
        };
        const used = wasmSinCos(cos, CR.SINCOS_TABLE, src, 0, src.length, dst, f);
        if (!used || polls < 2 || !dst.every((v) => Object.is(v, f(0.1))))
          throw new Error("native chunk coverage or result mismatch");
      }
      parentPort.postMessage({ done: "finished" });
    } catch (e) { parentPort.postMessage({ done: String(e) }); }
  `, { eval: true, workerData: { dist: DIST } });
  assert.equal(await interruptWorker(w, null, 2000), "finished");
});

for (const cos of [false, true]) test(`Stop reaches the running ${cos ? "cos" : "sin"} scalar fallback (HARD-343-1)`, async () => {
  assert.equal(await sinCosFallback(cos, true), "KeyboardInterrupt");
});
test("sin and cos scalar fallbacks finish correctly without Stop (HARD-343-1)", async () => {
  for (const cos of [false, true]) assert.equal(await sinCosFallback(cos, false), "finished");
});

// The PNG module (src/runtime/raster.ts) runs its WebAssembly without a look
// at the flag, and nothing after it may poll before the program goes on: a
// Stop during a render must raise KeyboardInterrupt at the render's return,
// not at some later loop (matlab's interrupt pilot 4, E13g).
test("Stop during a PNG render raises KeyboardInterrupt from the render (E13g)", async () => {
  const polys = Array.from({ length: 80 }, (_, j) => `<polygon points="0,0 1000,${100 * (j % 10)} 1000,1000 ${143 * (j % 7)},1000" fill="blue" fill-opacity="0.02"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000">${polys}</svg>`;
  const render = `import _sbraster\npng, missing = _sbraster.render(${JSON.stringify(svg)}, 1.0, 0, 0, "", 100.0, [])\nraise ValueError("the render returned")`;
  // (mid-render, in time)
  assert.equal(await interruptAfter(render, 300, 30000), "KeyboardInterrupt");
  // (a request already there when it starts: nothing polls before it, so
  // only the render's own return can raise)
  const tiny = `import _sbraster\n_sbraster.render('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>', 1.0, 0, 0, "", 100.0, [])\nraise ValueError("the render returned")`;
  assert.equal(await interruptAfter(tiny, null), "KeyboardInterrupt");
  // (decode too: a 1 x 1 gray PNG, made here)
  const chunk = (type: string, data: Buffer) => {
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
    chunk("IDAT", zlib.deflateSync(Buffer.from([0, 128]))),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("hex");
  const decode = `import _sbraster\nw, h, ch, raw = _sbraster.decode(bytes.fromhex("${png}"))\nraise ValueError("the decode returned %d %d %d" % (w, h, ch))`;
  assert.equal(await interruptAfter(decode, 30000, 0), "ValueError: the decode returned 1 1 1");
  assert.equal(await interruptAfter(decode, null), "KeyboardInterrupt");
});

// (a power of a long polynomial is made of such products: Ctrl-C at the prompt waited for the whole of the last one)
test("a product of long integers of Sage mode's polynomials is stopped between its parts", { timeout: 60000 }, async () => {
  const setup = "from _sage_poly import _long_product\na = (1 << (1 << 26)) - 1\nb = a - 2\n";
  assert.match(await interruptAfter("_long_product(a, a)", null, 20000, setup), /^KeyboardInterrupt/);
  assert.match(await interruptAfter("_long_product(a, b)", null, 20000, setup), /^KeyboardInterrupt/);
});
