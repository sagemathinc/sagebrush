// The native addon's ABI and its session invariant (design N1 r3, "Tests (N1)": ABI, and the session invariant),
// against a built addon:  SAGEBRUSH_ADDON=/abs/path/sagebrush.node node --test engine/node/test/abi.test.mjs
// (scripts/native-ci.sh runs it; without SAGEBRUSH_ADDON every row is skipped, and CI never runs it so).
// The addon claims its process for one session, so each scenario runs in a fresh Node process; it is loaded here
// with process.dlopen directly: the runtime's checked loader is test/native-load.test.ts's.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const ADDON = process.env.SAGEBRUSH_ADDON ?? "";
const skip = !ADDON && "SAGEBRUSH_ADDON isn't set (a built engine/node addon)";

// (the prelude of every scenario: the addon, a good control buffer, init, and `code`, which ends with out(value))
const PRELUDE = `
const m = { exports: {} };
process.dlopen(m, process.env.SAGEBRUSH_ADDON);
const A = m.exports;
const words = () => { const w = new Uint32Array(new SharedArrayBuffer(16), 0, 4); w[0] = 1; w[1] = 0xffffffff; w[2] = 0xffffffff; return w; };
const err = (f) => { try { f(); return null; } catch (e) { return String(e.message); } };
const out = (v) => process.stdout.write(JSON.stringify(v));
`;

/** `code` run in a fresh process with the addon; what it gave to out(). */
function scenario(code) {
  const s = execFileSync(process.execPath, ["--input-type=module", "-e", PRELUDE + code], { env: { ...process.env }, encoding: "utf8", timeout: 60000 });
  return JSON.parse(s);
}

const PRIMES = JSON.stringify({ fn: "primes", start: 0, stop: 20 });

test("ABI: every export the runtime uses is there, and nothing is called without init", { skip }, () => {
  const r = scenario(`out({ names: Object.keys(A).sort(), before: err(() => A.engineCall(${JSON.stringify(PRIMES)})) });`);
  for (const n of ["init", "setRun", "engineCall", "symCall", "mpCall", "binCall", "lastError", "reserve", "grow", "release", "setMemoryShare", "setInstanceTotal", "setRetiredBytes"]) {
    assert.ok(r.names.includes(n), `export ${n}`);
  }
  assert.match(r.before, /^not_initialized:/, "a call before init is refused");
  // (the test hooks are never in an addon built for use: engine/node's test-hooks feature)
  assert.ok(!r.names.includes("testPanic"), "no test hook in this addon");
});

test("session: a wrong control buffer is refused, and a good init after it still claims", { skip }, () => {
  const r = scenario(`
    const bad = [];
    bad.push(err(() => A.init(words(), 2)));                                                  // another version
    bad.push(err(() => A.init(new Int32Array(new SharedArrayBuffer(16)), 1)));                 // not Uint32
    bad.push(err(() => A.init(new Uint32Array(new SharedArrayBuffer(12)), 1)));                // three words
    bad.push(err(() => { const w = words(); w[0] = 0; return A.init(w, 1); }));               // VERSION word wrong
    bad.push(err(() => { const w = words(); w[1] = 0; w[2] = 0xffffffff; return A.init(w, 1); })); // a Stop pending ahead of RUN
    const good = err(() => A.init(words(), 1));
    out({ bad, good, call: A.engineCall(${JSON.stringify(PRIMES)}) });`);
  assert.equal(r.bad.length, 5);
  for (const e of r.bad) assert.match(e, /^bad_control:/, e);
  assert.equal(r.good, null, "a good init after refused ones");
  assert.deepEqual(JSON.parse(r.call), { ok: [2, 3, 5, 7, 11, 13, 17, 19] });
});

test("session: one claim per process: a second init, another Worker's init or call, all refused", { skip }, () => {
  const r = scenario(`
    import { Worker } from "node:worker_threads";
    A.init(words(), 1);
    const again = err(() => A.init(words(), 1));
    const w = new Worker(PRELUDE_W, { eval: true, env: process.env });
    const fromWorker = await new Promise((res, rej) => { w.once("message", res); w.once("error", rej); });
    out({ again, fromWorker, mine: JSON.parse(A.engineCall(${JSON.stringify(PRIMES)})).ok.length });`.replace("PRELUDE_W", JSON.stringify(PRELUDE.replace("const out = (v) => process.stdout.write(JSON.stringify(v));", "") + `
    import("node:worker_threads").then(({ parentPort }) => parentPort.postMessage({ call: err(() => A.engineCall(${JSON.stringify(PRIMES)})), init: err(() => A.init(words(), 1)) }));`)));
  assert.match(r.again, /^already_claimed:/);
  assert.match(r.fromWorker.call, /^wrong_thread:/, "a call from a thread that didn't claim");
  assert.match(r.fromWorker.init, /^already_claimed:/, "another Worker's init");
  assert.equal(r.mine, 8, "the claiming thread's calls still work");
});

test("ABI: malformed JSON and binary requests are answered or refused in words, and the next call works", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    const answer = (f) => { try { const v = f(); return { ok: typeof v === "string" ? v.slice(0, 200) : v.length }; } catch (e) { return { err: String(e.message).slice(0, 200) }; } };
    const json = ["", "{", "[]", "null", JSON.stringify({ fn: "no_such_fn" }), JSON.stringify({ fn: "primes", start: "x" })].map((q) => answer(() => A.engineCall(q)));
    const sym = ["", "{"].map((q) => answer(() => A.symCall(q)));
    const bin = [new Uint8Array(0), Uint8Array.of(1, 2, 3), new Uint8Array(64).fill(0xff)].map((q) => answer(() => A.binCall(q)));
    const mp = [new Uint8Array(0), new Uint8Array(64).fill(0xff)].map((q) => answer(() => A.mpCall(q)));
    out({ json, sym, bin, mp, after: A.engineCall(${JSON.stringify(PRIMES)}), lastError: typeof A.lastError() });`);
  for (const a of [...r.json, ...r.sym, ...r.bin, ...r.mp]) {
    assert.ok(a.ok !== undefined || a.err !== undefined, JSON.stringify(a));
    if (a.err !== undefined) assert.doesNotMatch(a.err, /^engine_fault:/, `no fault: ${a.err}`);
  }
  for (const a of r.json) if (a.ok !== undefined) assert.match(a.ok, /"error"/, `a malformed JSON request's answer is an error: ${a.ok}`);
  assert.deepEqual(JSON.parse(r.after), { ok: [2, 3, 5, 7, 11, 13, 17, 19] }, "the next call works");
  assert.equal(r.lastError, "string");
});

test("ABI: a typed array's byteOffset and length are honoured, and results are fresh buffers, never aliased", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    // (an SBW1 frame for a real op, its three arguments empty: admitted as a frame, then refused on its payload; the
    //  same bytes and 4 more are refused as trailing bytes, so the answers differ only if the length is honoured)
    const le = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
    const op = [..."nmod_poly_mul"].map((c) => c.charCodeAt(0));
    const req = Uint8Array.from([0x53, 0x42, 0x57, 0x31, ...le(op.length), ...op, ...le(3), ...le(0), ...le(0), ...le(0)]);
    const big = new Uint8Array(req.length + 32).fill(0xee); big.set(req, 11);
    const view = big.subarray(11, 11 + req.length);
    const same = (f) => { try { return Buffer.from(f()).toString("hex"); } catch (e) { return "err:" + String(e.message).split(":")[0]; } };
    const plain = same(() => A.binCall(req)), offset = same(() => A.binCall(view));
    const longer = same(() => A.binCall(big.subarray(11, 11 + req.length + 4)));
    let alias = null;
    try {
      const a = A.binCall(req), b = A.binCall(req);
      const before = Buffer.from(b).toString("hex");
      if (a.length) a[0] ^= 0xff;
      alias = { distinct: a.buffer !== b.buffer, unchanged: Buffer.from(b).toString("hex") === before, len: a.length };
    } catch (e) { alias = { err: String(e.message) }; }
    out({ plain, offset, longer, alias });`);
  assert.equal(r.offset, r.plain, "a subarray at a nonzero byteOffset reads as the same bytes");
  assert.notEqual(r.longer, r.plain, "four more bytes are read as part of the request");
  // (the request's answer is an in-band error record, a buffer like any other)
  assert.equal(r.alias.err, undefined, JSON.stringify(r.alias));
  assert.ok(r.alias.len > 0, "a non-empty answer");
  assert.ok(r.alias.distinct, "two calls' results are distinct buffers");
  assert.ok(r.alias.unchanged, "changing one result changes no other");
  assert.doesNotMatch(r.plain, /^err:/);
});

test("ABI: the memory calls: reserve, grow and release by handle, and the setters (retired bytes a no-op)", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1, () => JSON.stringify({ ok: [64 * 2 ** 30, 0, false, []] }));
    const res = JSON.parse(A.reserve("abi-test", 1 << 20));
    const grown = res.handle !== undefined ? JSON.parse(A.grow(res.handle, 2 << 20)) : null;
    const released = res.handle !== undefined ? A.release(res.handle) : null;
    const again = res.handle !== undefined ? A.release(res.handle) : null;
    out({ res, grown, released, again, share: err(() => A.setMemoryShare(0.5)), inst: A.setInstanceTotal(1 << 30, 0), retired: A.setRetiredBytes(1 << 20, 0) });`);
  // (the total source gives 64 GiB: a 1 MiB reservation is admitted)
  assert.ok(r.res.handle !== undefined, `reserved: ${JSON.stringify(r.res)}`);
  assert.ok(r.grown && r.grown.error === undefined, `grown: ${JSON.stringify(r.grown)}`);
  assert.equal(r.released, true, "released by its handle");
  assert.equal(r.again, false, "a released handle isn't released twice");
  assert.equal(r.share, null);
  assert.equal(typeof r.inst, "number");
  assert.equal(typeof r.retired, "number", "the retired-bytes setter answers (a no-op natively)");
});
