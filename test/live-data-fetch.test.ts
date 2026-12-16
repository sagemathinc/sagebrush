import test from "node:test";
import assert from "node:assert/strict";
import { isMainThread, Worker, workerData } from "node:worker_threads";

// src/live-data-node.ts's fetch, in its worker: started from this process's entry, as the CLI's workers are, which
// here is this file, so it dispatches the fetch as src/cli.ts does (live data's other checks: test/live-data.test.ts).
if (!isMainThread && workerData?.sagebrushLiveFetch) {
  require("../src/live-data-node").liveFetchWorker(workerData.sagebrushLiveFetch);
} else if (isMainThread) {
  const { fetchWith, hostLiveData } = require("../src/live-data-node") as typeof import("../src/live-data-node");

  // (an HTTP server in a thread of its own: the test's thread is blocked while the run waits, as Python's is)
  function server(): Promise<{ port: number; worker: Worker }> {
    const w = new Worker(`
      const http = require("node:http");
      const { parentPort } = require("node:worker_threads");
      const s = http.createServer((req, res) => {
        if (req.url === "/tips.csv") { res.writeHead(200, { "content-type": "text/csv" }); res.end("total_bill,tip\\n1,2\\n"); }
        else if (req.url === "/moved.csv") { res.writeHead(302, { location: "/tips.csv" }); res.end(); }
        else if (req.url === "/stall.csv") { res.writeHead(200); res.write("a"); }
        else { res.writeHead(404); res.end("404: Not Found"); }
      });
      s.listen(0, "127.0.0.1", () => parentPort.postMessage(s.address().port));`, { eval: true });
    return new Promise((ok) => w.once("message", (port) => ok({ port, worker: w })));
  }
  
    test("the command line's fetch runs in a worker of the process's own entry: a body, a 404, a redirect refused, a deadline, a Ctrl-C", async () => {
    const { port, worker } = await server();
    try {
      const at = (p: string) => `http://127.0.0.1:${port}${p}`;
      const got = fetchWith(at("/tips.csv"));
      assert.ok(got instanceof Uint8Array);
      assert.equal(new TextDecoder().decode(got as Uint8Array), "total_bill,tip\n1,2\n");
      assert.deepEqual(fetchWith(at("/nope.csv")), { error: "not_found" });
      assert.deepEqual(fetchWith(at("/moved.csv")), { error: "unavailable" });
      // (a body that never ends: past the deadline, a timeout, the run going on)
      const t0 = Date.now();
      assert.deepEqual(fetchWith(at("/stall.csv"), { deadlineMs: 1500 }), { error: "timeout" });
      assert.ok(Date.now() - t0 < 5000);
      // (a Ctrl-C while it waits, set from another thread as the CLI's front sets it: interrupted at once)
      const { INTR } = require("../src/runtime/interrupt") as { INTR: Int32Array };
      assert.ok(INTR.buffer instanceof SharedArrayBuffer, "the interrupt word is shared memory here");
      {
        const ctrl = new Worker(`const { workerData } = require("node:worker_threads"); setTimeout(() => Atomics.or(new Int32Array(workerData), 0, 1), 300);`, { eval: true, workerData: INTR.buffer });
        const t1 = Date.now();
        try {
          assert.equal(hostLiveData("seaborn.dataset", '{"name":"stalled_' + port + '"}', (u) => fetchWith(at("/stall.csv"))), '{"error":"interrupted"}');
          assert.ok(Date.now() - t1 < 5000, `${Date.now() - t1} ms`);
          assert.equal(Atomics.load(INTR, 0) & 1, 0, "the Ctrl-C consumed: it is the one KeyboardInterrupt");
        } finally {
          await ctrl.terminate();
        }
      }
    } finally {
      await worker.terminate();
    }
  });
}
