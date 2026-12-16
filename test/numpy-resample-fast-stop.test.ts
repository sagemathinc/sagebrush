import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";

// The resampling fast paths (#4191) stay interruptible: with Stop requested before the program runs, a gather of
// 2048 indices and a median of a 1024-element array raise KeyboardInterrupt, as the general paths' loops do.
const DIST = __dirname + "/..";

function withStopPending(code: string): Promise<string> {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.R.importModule("sys").path.push(c.libDir());
      try {
        c.execModule("import numpy as np", "<setup>", "__setup__");
        Atomics.store(c.R.INTR, 0, 1);
        c.execModule(workerData.code, "<test>", "__main__");
        parentPort.postMessage("finished");
      } catch (e) {
        parentPort.postMessage(c.R.formatException(e).trim().split("\\n").pop());
      }
    });`,
    { eval: true, workerData: { dist: DIST, code } },
  );
  return new Promise((resolve, reject) => {
    w.once("message", (m) => (w.terminate(), resolve(String(m))));
    w.once("error", reject);
  });
}

test("a pending Stop interrupts the 1-D gather and the small median, whatever their size", async () => {
  assert.equal(await withStopPending("import numpy as np\nnp.arange(5.)[np.zeros(2048, dtype=np.int32)]"), "KeyboardInterrupt");
  assert.equal(await withStopPending("import numpy as np\nnp.median(np.arange(1024.))"), "KeyboardInterrupt");
  assert.equal(await withStopPending("import numpy as np\nnp.median(np.arange(1., 1024.))"), "KeyboardInterrupt");
  assert.equal(await withStopPending("import numpy as np\nnp.median(np.arange(40.))"), "KeyboardInterrupt");
  assert.equal(await withStopPending("import numpy as np\nnp.arange(5.)[np.zeros(4, dtype=np.int64)]"), "KeyboardInterrupt");
});
