import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";

// The resampling fast paths of #12121 (choice_take, the bool and integer sums, count_nonzero, searchsorted,
// shuffle_1d) keep the guards of the general paths they replace: a pending Stop is taken (KeyboardInterrupt, as
// base gives), a refused choice draws nothing, and choice's index buffer is admitted before it is made, never
// larger than what was admitted. (Their values are compared with NumPy in numpy-tests/test_choice_streq_fast.py.)

// A typed-buffer spy, installed before the runtime loads: the bytes of every new backing store (views not counted)
const counter = { bytes: 0 };
for (const name of ["Float64Array", "Float32Array", "Int8Array", "Int16Array", "Int32Array", "Uint8Array", "Uint16Array", "Uint32Array", "BigInt64Array", "BigUint64Array"]) {
  const Base = (globalThis as any)[name];
  const Counted = class extends Base {
    constructor(...args: any[]) {
      super(...args);
      const a = args[0];
      if (!(a instanceof ArrayBuffer) && !(typeof SharedArrayBuffer !== "undefined" && a instanceof SharedArrayBuffer)) counter.bytes += (this as any).byteLength;
    }
  };
  Object.defineProperty(Counted, "name", { value: name });
  (globalThis as any)[name] = Counted;
}

const DIST = __dirname + "/..";

// (code run in a worker with Stop already requested: its last line, KeyboardInterrupt if it was taken)
function withStopPending(setup: string, code: string): Promise<string> {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.R.importModule("sys").path.push(c.libDir());
      try {
        const main = c.execModule(workerData.setup, "<setup>", "__main__");
        Atomics.store(c.R.INTR, 0, 1);
        c.R.loader.exec(workerData.code, main, "exec", "<test>");
        parentPort.postMessage("finished");
      } catch (e) {
        parentPort.postMessage(c.R.formatException(e).trim().split("\\n").pop());
      }
    });
    `,
    { eval: true, workerData: { dist: DIST, code, setup } },
  );
  return new Promise((resolve, reject) => {
    w.on("message", (m) => w.terminate().then(() => resolve(m), reject));
    w.on("error", reject);
  });
}

test("a pending Stop is taken by the fast paths, as by the general ones (KeyboardInterrupt)", async () => {
  const setup = "import numpy as np\nrng = np.random.default_rng(3)\nrs = np.random.RandomState(3)\n"
    + "B = np.ones(2048, dtype=bool)\nI = np.arange(2048)\nF = np.arange(5, dtype=np.float32)\nS = np.array(['a', 'b'] * 50)\n";
  for (const code of ["np.sum(B)", "B.sum()", "np.sum(np.ones(2048, dtype=np.int8))", "np.count_nonzero(I)",
    "np.searchsorted(I, [1, 2])", "rng.choice(F, 4)", "rs.choice(F, 4)", "rng.choice(S, 3000)", "rs.shuffle(I)",
    "rng.shuffle(I)", "I[np.array([1, 2, 3])]"]) {
    assert.equal(await withStopPending(setup, code + "\nraise ValueError('finished')"), "KeyboardInterrupt", code);
  }
});

test("a refused choice draws nothing; its index buffer is admitted first and never outgrows its admission", async () => {
  const c = require("../src/compile");
  await (c.initParser && c.initParser());
  c.R.importModule("sys").path.push(c.libDir());
  const np = require("../src/runtime/numpy");
  const saved = { ...np.ARRAY_LIMITS };
  const main = c.execModule("import numpy as np\nP = np.arange(8, dtype=np.uint8)\nrs = np.random.RandomState(1)\ng = np.random.default_rng(1)\n", "<setup>", "__main__");
  const run = (code: string) => c.R.loader.exec(code, main, "exec", "<test>");
  try {
    // (65 dimensions: refused before any draw, the stream as it was; NumPy's next draws)
    run(`
for mk, draw, want in ((lambda: np.random.RandomState(3), lambda g: g.randint(1_000_000), 71530),
                       (lambda: np.random.default_rng(3), lambda g: int(g.integers(1_000_000)), 811504)):
    g = mk()
    try:
        g.choice(np.arange(8), (1,) * 65)
        raise AssertionError("not refused")
    except ValueError:
        pass
    assert draw(g) == want
`);
    // (an element cap of 8: 9 draws refused before the index buffer is made, nothing drawn)
    for (const who of ["rs", "g"]) {
      np.ARRAY_LIMITS.elements = 8;
      counter.bytes = 0;
      assert.throws(() => run(`${who}.choice(P, 9)`), (e: any) => /MemoryError/.test(c.R.formatException(e)), who);
      assert.equal(counter.bytes, 0, `${who}: allocated ${counter.bytes} bytes before refusing`);
      np.ARRAY_LIMITS.elements = saved.elements;
    }
    // (a 909-byte cap: 100 and then 101 draws each admitted (101 * 9 = 909 bytes) and each allocating at most that)
    np.ARRAY_LIMITS.bytes = 909;
    for (const who of ["rs", "g"]) {
      for (const n of [100, 101]) {
        counter.bytes = 0;
        run(`${who}.choice(P, ${n})`);
        assert.ok(counter.bytes <= 9 * n, `${who}.choice(P, ${n}) allocated ${counter.bytes} bytes, admitted ${9 * n}`);
      }
    }
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
});

test("Generator.choice reads a size's __index__ no more often than NumPy", async () => {
  const c = require("../src/compile");
  await (c.initParser && c.initParser());
  c.R.importModule("sys").path.push(c.libDir());
  c.execModule(`
import numpy as np
log = []
class Size:
    def __index__(self):
        log.append(1)
        return 0
for pool in (np.arange(3), np.array(["a", "b"]), np.array([1j, 2j])):
    log.clear()
    r = np.random.default_rng(3).choice(pool, size=(Size(),))
    assert r.shape == (0,) and len(log) <= 2, (pool.dtype, len(log))
`, "<test>", "__main__");
});
