// Stop, keyed to run ids (design N1 r3, "Stop is keyed to run ids"), against an addon built with the test-hooks
// feature, whose testSpin(ms) is a call that runs the engine's own Stop check until it is stopped or ms pass:
//   SAGEBRUSH_TEST_HOOKS_ADDON=/abs/path/sagebrush.node node --test engine/node/test/stop.test.mjs
// The control words are [VERSION, STOP_UPTO, RUN, reserved]: the host stores STOP_UPTO (a Stop of every run up to
// it), the session's thread sets RUN before a run's first call, and a check stops the call iff STOP_UPTO is RUN or
// after it (32-bit serial numbers).  The call in flight is the test's own (testSpin), never a sleep.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const ADDON = process.env.SAGEBRUSH_TEST_HOOKS_ADDON ?? "";
const skip = !ADDON && "SAGEBRUSH_TEST_HOOKS_ADDON isn't set (engine/node built with --features test-hooks)";

const PRELUDE = `
const m = { exports: {} };
process.dlopen(m, process.env.SAGEBRUSH_TEST_HOOKS_ADDON);
const A = m.exports;
const err = (f) => { try { return f(); } catch (e) { return String(e.message).split(":")[0]; } };
const out = (v) => process.stdout.write(JSON.stringify(v));
// (the words as the runtime starts them: nothing stopped, no run yet)
const W = new Uint32Array(new SharedArrayBuffer(16), 0, 4);
W[0] = 1; W[1] = 0xffffffff; W[2] = 0xffffffff;
const spin = (ms = 300) => err(() => A.testSpin(ms));
`;
const scenario = (code) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", PRELUDE + code], { env: { ...process.env }, encoding: "utf8", timeout: 60000 }));

test("Stop: one stored before its run starts applies to that run; the next run is untouched", { skip }, () => {
  const r = scenario(`
    A.init(W, 1);
    Atomics.store(W, 1, 1);          // Stop up to run 1, before run 1 is set
    A.setRun(1);
    const first = spin();
    A.setRun(2);
    out({ first, second: spin(50) });`);
  assert.equal(r.first, "interrupted");
  assert.equal(r.second, "ran");
});

test("Stop: an idle Stop for an earlier run never touches a later one; two runs in a row", { skip }, () => {
  const r = scenario(`
    A.init(W, 1);
    A.setRun(1);
    const a = spin(30);              // run 1 ends on its own
    Atomics.store(W, 1, 1);          // a late Stop of run 1: idle
    A.setRun(2);
    const b = spin(30);              // run 2 runs
    Atomics.store(W, 1, 2);
    const c = spin();                // run 2 stopped now
    A.setRun(3);
    out({ a, b, c, d: spin(30) });`);
  assert.deepEqual(r, { a: "ran", b: "ran", c: "interrupted", d: "ran" });
});

test("Stop: run ids wrap at 2^32, and a run id that isn't after the current one is refused", { skip }, () => {
  const r = scenario(`
    W[1] = 0xfffffffd; W[2] = 0xfffffffd;
    A.init(W, 1);
    A.setRun(0xfffffffe);
    const near = spin(30);
    const back = err(() => A.setRun(0xfffffffd));
    const same = err(() => A.setRun(0xfffffffe));
    A.setRun(0);                      // after 0xfffffffe, across the wrap
    const wrapped = spin(30);
    Atomics.store(W, 1, 0);           // Stop up to run 0
    const stopped = spin();
    A.setRun(1);
    out({ near, back, same, wrapped, stopped, next: spin(30) });`);
  assert.deepEqual(r, { near: "ran", back: "bad_run", same: "bad_run", wrapped: "ran", stopped: "interrupted", next: "ran" });
});

test("Stop: one stored by another thread mid-call ends that call as interrupted, and the next call works", { skip }, () => {
  const r = scenario(`
    import { Worker } from "node:worker_threads";
    A.init(W, 1);
    A.setRun(5);
    // (another thread, as the host's: started and ready before the call, it waits 100 ms on its own clock, so the
    //  call is in flight, then stores the Stop of run 5)
    const w = new Worker("import('node:worker_threads').then(({ workerData, parentPort }) => { parentPort.postMessage('ready'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); Atomics.store(workerData, 1, 5); });", { eval: true, workerData: W });
    await new Promise((res) => w.once("message", res));
    const t = Date.now();
    const mid = spin(20000);
    const took = Date.now() - t;
    await w.terminate();
    A.setRun(6);
    out({ mid, quick: took < 10000, next: spin(30), call: JSON.parse(A.engineCall(JSON.stringify({ fn: "primes", start: 0, stop: 10 }))).ok.length });`);
  assert.equal(r.mid, "interrupted");
  assert.ok(r.quick, "stopped long before its own end");
  assert.equal(r.next, "ran");
  assert.equal(r.call, 4);
});
