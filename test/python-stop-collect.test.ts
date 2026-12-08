import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Repeated Stops of Python code don't pile up the stopped runs' garbage
// (interrupt.ts takeCtrlC): a Ctrl-C taken at a Python loop's poll is
// followed by one major collection under Node, as an engine Stop's is, so 12
// back-to-back Stops, each run making its own tens of MB (the E3a pattern: a
// fresh GF(p) matrix of element objects per run, then the Stop in Python
// code), keep the process's RSS within a bound, and the gc handle used
// doesn't reach later contexts.  (Without the collection: 455 -> 645 MB over
// six E3a Stops on a spot VM, until V8's own next major collection.)
const DIST = __dirname + "/..";
const STOPS = 12;
const BOUND_MB = 64; // growth allowed over the RSS after the first Stop

// (each run: about 30 MB of small lists in a function's frame, garbage once
// the Stop has unwound it, then a Python loop until the Stop; a frame's, not
// a module global's: execModule into __main__ keeps each run's globals)
const ONE = [
  "def _run():",
  "    g = [[i, i] for i in range(400000)]",
  "    while True:",
  "        pass",
  "try:",
  "    _run()",
  "except KeyboardInterrupt:",
  "    pass",
].join("\n");

test("12 back-to-back Stops of Python code keep RSS bounded and gc out of later contexts", async () => {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      parentPort.postMessage({ intr: c.R.INTR.buffer });
      const rss = [];
      try {
        for (let i = 0; i < workerData.stops; i++) {
          parentPort.postMessage({ go: i });
          c.execModule(workerData.code, "<test>", "__main__");
          rss.push(Math.round(process.memoryUsage().rss / 1048576));
        }
        const vm = require("node:vm");
        parentPort.postMessage({ done: "ok", rss, gcHere: typeof globalThis.gc, gcFresh: vm.runInNewContext("typeof gc") });
      } catch (e) {
        parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop(), rss });
      }
    });
    `,
    { eval: true, workerData: { dist: DIST, code: ONE, stops: STOPS } },
  );
  const r: any = await new Promise((resolve, reject) => {
    let intr: Int32Array | null = null;
    const timer = setTimeout(() => (w.terminate(), resolve({ done: "timed out" })), 300000);
    w.on("message", (m) => {
      if (m.intr) intr = new Int32Array(m.intr);
      // (Stop 1 s into each run: the lists are made in well under that, then the loop)
      if (m.go !== undefined) setTimeout(() => Atomics.or(intr!, 0, 1), 1000);
      if (m.done) (clearTimeout(timer), w.terminate(), resolve(m));
    });
    w.on("error", reject);
  });
  assert.equal(r.done, "ok", JSON.stringify(r));
  assert.equal(r.rss.length, STOPS);
  console.log(`RSS after each Stop (MB): ${r.rss.join(", ")}`);
  const growth = Math.max(...r.rss.slice(1)) - r.rss[0];
  assert.ok(growth <= BOUND_MB, `RSS after each Stop (MB): ${r.rss.join(", ")}; growth ${growth} MB over ${BOUND_MB}`);
  assert.equal(r.gcHere, "undefined", "gc leaked into the worker's global");
  assert.equal(r.gcFresh, "undefined", "gc leaked into a later context");
});

// One Stop, one collection, also when the Ctrl-C passes through the engine's
// capacity refresh: a Ctrl-C taken by a time.sleep inside poly_share (the
// share pushed before a dispatch, past its 250 ms) is caught there and set
// again (rearmCtrlC), and taken again by the totals' Python code and by the
// call or the loop after it; only the first take collects.  (Before
// rearmCtrlC: three collections for this one Stop.)  Collections counted at
// gc.ts's fullGc, whose callers read it from the module at each call.
const REFRESH = (marker: string, out: string) => [
  "import json, time, _sbengine, _capacity as C",
  "def say(s):",
  `    with open(${JSON.stringify(out)}, 'a') as f: f.write(s + '\\n')`,
  "req = json.dumps({'fn': 'factor', 'f': ['-1', '0', '1']})",
  "_sbengine.call(req)",
  "real = C.poly_share",
  "def slow():",
  `    open(${JSON.stringify(marker)}, 'w').close()`,
  "    time.sleep(60)",
  "    return real()",
  "C.poly_share = slow",
  "time.sleep(0.26)",
  "try:",
  "    _sbengine.call(req)",
  "    for i in range(10 ** 6):",
  "        pass",
  "    say('first: not interrupted')",
  "except KeyboardInterrupt:",
  "    say('first: KeyboardInterrupt')",
  "C.poly_share = real",
  "time.sleep(0.26)",
  "_sbengine.call(req)",
  "for i in range(10 ** 6):",
  "    pass",
  "say('second: not interrupted')",
].join("\n");

test("a Stop through the capacity refresh (a time.sleep in poly_share) is delivered once and collects once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "stop-collect-"));
  const marker = join(dir, "sleeping"), outFile = join(dir, "out");
  try {
    const w = new Worker(
      `
      const { parentPort, workerData } = require("node:worker_threads");
      const c = require(workerData.dist + "/src/compile.js");
      const gc = require(workerData.dist + "/src/runtime/gc.js");
      const real = gc.fullGc;
      let n = 0;
      gc.fullGc = () => (n++, real());
      Promise.resolve(c.initParser && c.initParser()).then(() => {
        c.R.importModule("sys").path.push(c.libDir());
        parentPort.postMessage({ intr: c.R.INTR.buffer });
        try {
          c.execModule(workerData.code, "<test>", "__main__");
          parentPort.postMessage({ done: "ok", collections: n });
        } catch (e) {
          parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop(), collections: n });
        }
      });
      `,
      { eval: true, workerData: { dist: DIST, code: REFRESH(marker, outFile) } },
    );
    const r: any = await new Promise((resolve, reject) => {
      let intr: Int32Array | null = null;
      const timer = setTimeout(() => (w.terminate(), resolve({ done: "timed out" })), 120000);
      // (the Ctrl-C once poly_share is asleep: as a producer sets it, bit 0 and a notify)
      const poll = setInterval(() => {
        if (intr && existsSync(marker)) {
          clearInterval(poll);
          Atomics.or(intr, 0, 1);
          Atomics.notify(intr, 0);
        }
      }, 20);
      w.on("message", (m) => {
        if (m.intr) intr = new Int32Array(m.intr);
        if (m.done) (clearTimeout(timer), clearInterval(poll), resolve(m));
      });
      w.on("error", reject);
    });
    await w.terminate();
    const text = existsSync(outFile) ? readFileSync(outFile, "utf8") : "";
    assert.equal(r.done, "ok", JSON.stringify(r));
    assert.deepEqual(text.trim().split("\n"), ["first: KeyboardInterrupt", "second: not interrupted"]);
    assert.equal(r.collections, 1, `collections for one Stop: ${r.collections}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
