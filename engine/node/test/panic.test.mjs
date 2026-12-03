// The native addon's panics (design N1 r3, "Panics (S3)"), against an addon built with the test-hooks feature:
//   SAGEBRUSH_TEST_HOOKS_ADDON=/abs/path/sagebrush.node node --test engine/node/test/panic.test.mjs
// (scripts/native-ci.sh builds that addon and runs it; without the variable every row is skipped.)  An unrelated
// panic is a fault: that call reports engine_fault and every later call in the process is refused, init included.
// The interrupt's own payload is never a fault: the call reports interrupted, and the next call works.  Each scenario
// runs in a fresh process (a fault lasts the process's life).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const ADDON = process.env.SAGEBRUSH_TEST_HOOKS_ADDON ?? "";
const skip = !ADDON && "SAGEBRUSH_TEST_HOOKS_ADDON isn't set (engine/node built with --features test-hooks)";

const PRELUDE = `
const m = { exports: {} };
process.dlopen(m, process.env.SAGEBRUSH_TEST_HOOKS_ADDON);
const A = m.exports;
const words = () => { const w = new Uint32Array(new SharedArrayBuffer(16), 0, 4); w[0] = 1; w[1] = 0xffffffff; w[2] = 0xffffffff; return w; };
const err = (f) => { try { f(); return null; } catch (e) { return String(e.message); } };
const PRIMES = JSON.stringify({ fn: "primes", start: 0, stop: 10 });
const out = (v) => process.stdout.write(JSON.stringify(v));
`;
const scenario = (code) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", PRELUDE + code], { env: { ...process.env }, encoding: "utf8", timeout: 60000 }));

test("panics: an unrelated panic is a fault, and every later call in the process is refused", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    const before = A.engineCall(PRIMES);
    const panic = err(() => A.testPanic("panic"));
    out({ before, panic, call: err(() => A.engineCall(PRIMES)), bin: err(() => A.binCall(new Uint8Array(4))), share: err(() => A.setMemoryShare(0.5)), again: err(() => A.testPanic("interrupt")) });`);
  assert.deepEqual(JSON.parse(r.before), { ok: [2, 3, 5, 7] });
  assert.match(r.panic, /^engine_fault: an injected panic/);
  for (const k of ["call", "bin", "share", "again"]) assert.match(r[k], /^engine_fault: the engine faulted earlier/, `${k}: ${r[k]}`);
});

test("panics: the interrupt's own payload is an interrupt, never a fault, and the next call works", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    const intr = err(() => A.testPanic("interrupt"));
    out({ intr, after: A.engineCall(PRIMES), twice: err(() => A.testPanic("interrupt")), still: A.engineCall(PRIMES) });`);
  assert.match(r.intr, /^interrupted:/);
  assert.deepEqual(JSON.parse(r.after), { ok: [2, 3, 5, 7] });
  assert.match(r.twice, /^interrupted:/);
  assert.deepEqual(JSON.parse(r.still), { ok: [2, 3, 5, 7] });
});

test("panics: a panic in init is a fault, and no init or call succeeds after it", { skip }, () => {
  const r = scenario(`out({ init: err(() => A.init(words(), 0xdead)), again: err(() => A.init(words(), 1)), call: err(() => A.engineCall(PRIMES)) });`);
  assert.match(r.init, /^engine_fault: an injected panic in init/);
  assert.match(r.again, /^engine_fault:/, "a good init after it is refused");
  assert.match(r.call, /^engine_fault:/);
});

test("panics: a panic in a setter is a fault like any other", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    out({ setter: err(() => A.setMemoryShare(-12345)), call: err(() => A.engineCall(PRIMES)) });`);
  assert.match(r.setter, /^engine_fault: an injected panic in a setter/);
  assert.match(r.call, /^engine_fault:/);
});
