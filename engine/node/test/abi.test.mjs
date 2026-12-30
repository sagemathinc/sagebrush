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
const WALL = 60000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
function scenario(code) {
  const s = execFileSync(process.execPath, ["--input-type=module", "-e", PRELUDE + code], { env: { ...process.env }, encoding: "utf8", timeout: WALL });
  return JSON.parse(s);
}

/** The same for a scenario that limits its own memory: run again, five times in all at most, when V8 itself ended the
 * process, for want of room for its own heap (which says nothing about the engine).  Every other end throws. */
function limitedScenario(code) {
  for (let left = 4; ; left--) {
    try {
      return scenario(code);
    } catch (e) {
      if (!left || !/^FATAL ERROR: .*JavaScript heap out of memory/m.test(String(e.stderr))) throw e;
    }
  }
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

// Memory (design N1 r3, "Memory (H1)"), with injected totals, never a real huge allocation: the total source's answer
// is what the ledger admits against, its row is the native one (never a WebAssembly instance's), a refusal says why
// in figures and changes nothing, and a zero or nominal total keeps its status.  (The process's own live memory is
// counted with each need, so the exact boundary is the ledger's own tests'; here, a need far past the allowance.)
test("memory: admitted and refused against the injected total, the native row, and a refusal changes nothing", { skip }, () => {
  const r = scenario(`
    let total = [1 << 30, 0, false, []];
    A.init(words(), 1, () => JSON.stringify({ ok: total }));
    const small = JSON.parse(A.reserve("abi-test", 1 << 16));
    const big = JSON.parse(A.reserve("abi-test", 2 ** 40)).memory;
    const big2 = JSON.parse(A.reserve("abi-test", 2 ** 40)).memory;
    A.release(small.handle);
    const after = JSON.parse(A.reserve("abi-test", 2 ** 40)).memory;
    // (the ledger asks for its total at most every 100 ms, engine/ledger TOTAL_REFRESH: a change is looked for only
    //  after that; its staying in force within the window is timing, the ledger's own tests')
    const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    total = [0, 1, false, []];
    sleep(150);
    const zero = JSON.parse(A.reserve("abi-test", 1));
    total = [1 << 30, 2, false, []];
    sleep(150);
    const nominal = JSON.parse(A.reserve("abi-test", 2 ** 40)).memory;
    out({ small, big, big2, after, zero, nominal });`);
  assert.ok(r.small.handle !== undefined, JSON.stringify(r.small));
  assert.equal(r.big.row, "native", "the native row, never an instance's");
  assert.equal(r.big.total, 1 << 30, "the injected total");
  assert.equal(r.big.status, "observed");
  assert.ok(r.big.allowance > 0 && r.big.allowance <= 1 << 30, `allowance ${r.big.allowance}`);
  assert.equal(r.big.need, 2 ** 40);
  assert.ok(r.big.outstanding >= 1 << 16, "the held reservation is outstanding");
  assert.equal(r.big2.outstanding, r.big.outstanding, "a refusal reserves nothing");
  assert.equal(r.after.outstanding, r.big.outstanding - (1 << 16), "released by its handle, exactly");
  assert.ok(r.zero.memory, `a zero total admits nothing: ${JSON.stringify(r.zero)}`);
  assert.equal(r.zero.memory.status, "zero");
  assert.equal(r.nominal.status, "nominal");
});

test("ABI: a binary reply is a plain Uint8Array over its own ArrayBuffer; one that can't be allocated is a RangeError", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    const req = new Uint8Array(64).fill(0xff);
    const shape = (v) => ({ plain: Object.getPrototypeOf(v) === Uint8Array.prototype, whole: v.byteOffset === 0 && v.buffer.byteLength === v.length, some: v.length > 0 });
    const real = ArrayBuffer;
    const withBuffer = (f, g) => { globalThis.ArrayBuffer = f; try { return g(); } finally { globalThis.ArrayBuffer = real; } };
    const calls = { bin: () => A.binCall(req), mp: () => A.mpCall(req) };
    const got = {};
    for (const [k, call] of Object.entries(calls)) got[k] = {
      ...shape(call()),
      refused: withBuffer(function () { throw new RangeError("Array buffer allocation failed"); }, () => { try { call(); return null; } catch (e) { return [e instanceof RangeError, e.message]; } }),
      short: withBuffer(function (n) { return new real(n - 1); }, () => err(call)),
      after: shape(call()),
    };
    out(got);`);
  for (const k of ["bin", "mp"]) {
    const { refused, short, after, ...first } = r[k];
    assert.deepEqual(first, { plain: true, whole: true, some: true }, k);
    assert.deepEqual(refused, [true, "Array buffer allocation failed"], k);
    assert.match(short, /^bad_reply:/, k);
    assert.deepEqual(after, first, `${k}: the next call works`);
  }
});

test("ABI: a text request as a string or as its UTF-8 bytes is the same request; bytes that aren't UTF-8 are refused", { skip }, () => {
  const r = scenario(`
    A.init(words(), 1);
    const bytes = (s) => new TextEncoder().encode(s);
    const big = JSON.stringify({ fn: "zz_gcd", a: "6" + "0".repeat(100000), b: "4" + "0".repeat(100000) });
    const odd = JSON.stringify({ fn: "no such \u00e9\u{1f600}" });
    const inside = bytes("xx" + ${JSON.stringify(PRIMES)} + "yy");
    out({
      same: [${JSON.stringify(PRIMES)}, big, odd].map((q) => A.engineCall(q) === A.engineCall(bytes(q))),
      gcd: JSON.parse(A.engineCall(bytes(big))).ok.g.length,
      sym: ["", "is_zero\x1fs3:abc"].map((q) => { const f = (x) => { try { return A.symCall(x); } catch (e) { return e.message; } }; return f(q) === f(bytes(q)); }),
      view: A.engineCall(inside.subarray(2, inside.length - 2)),
      bad: [err(() => A.engineCall(new Uint8Array([0x7b, 0xff]))), err(() => A.symCall(new Uint8Array([0xff])))],
      other: [err(() => A.engineCall(5)), err(() => A.symCall({}))].map((e) => e !== null),
      after: A.engineCall(${JSON.stringify(PRIMES)}),
    });`);
  assert.deepEqual(r.same, [true, true, true]);
  assert.equal(r.gcd, 100001);
  assert.deepEqual(r.sym, [true, true]);
  assert.deepEqual(JSON.parse(r.view), { ok: [2, 3, 5, 7, 11, 13, 17, 19] }, "a view's own bytes");
  for (const e of r.bad) assert.match(e, /^bad_request: the request is not UTF-8/);
  assert.deepEqual(r.other, [true, true], "neither a string nor bytes");
  assert.deepEqual(JSON.parse(r.after), { ok: [2, 3, 5, 7, 11, 13, 17, 19] });
});

// (Linux: the process's address space is limited, by util-linux's prlimit, once the requests are made)
const noLimit = skip || (process.platform !== "linux" && "prlimit is Linux's");
// (the total is 64 GiB, as told: the ledger's own figures are not in question here)
const LIMITED = `
  import { execFileSync, spawn } from "node:child_process";
  import { mkdtempSync, openSync, readFileSync, readSync, rmSync, writeSync } from "node:fs";
  import { createHash } from "node:crypto";
  import { tmpdir } from "node:os";
  import { join } from "node:path";
  A.init(words(), 1, () => JSON.stringify({ ok: [64 * 2 ** 30, 0, false, []] }));
  // A shell sets and lifts the limit, so that under it this process does nothing but the call: V8, short of room for its
  // own heap, ends the process.  Asked for K KiB beside what the process has, it reads the size, sets the limit and
  // reads the size again: a thread may take an arena for its first allocation in between (64 MiB of address space),
  // which leaves no room at all, and then it does all of it again.
  const dir = mkdtempSync(join(tmpdir(), "abi-limit-"));
  execFileSync("mkfifo", [join(dir, "ask"), join(dir, "said")]);
  const ask = openSync(join(dir, "ask"), "r+"), said = openSync(join(dir, "said"), "r+"), byte = Buffer.alloc(1);
  spawn("sh", ["-c", \`
    size() { while read -r k v u; do [ "$k" = VmSize: ] && echo "$v"; done < /proc/$1/status; }
    while read -r more; do
      r=y
      if [ "$more" = off ]; then prlimit --pid $1 --as=unlimited:unlimited || r=n; else
        for try in 1 2 3 4 5 6 7 8 9 10 no; do
          [ $try = no ] && r=n && break
          had=$(size $1); prlimit --pid $1 --as=$(((had + more) * 1024)):unlimited || { r=n; break; }
          [ $(($(size $1) - had)) -lt 32768 ] && break
          prlimit --pid $1 --as=unlimited:unlimited
        done
      fi
      printf $r
    done\`, "sh", String(process.pid)], { stdio: [openSync(join(dir, "ask"), "r"), openSync(join(dir, "said"), "w"), "inherit"] }).unref();
  rmSync(dir, { recursive: true });
  const OFF = Buffer.from("off\\n");
  const tell = (line) => { writeSync(ask, line); readSync(said, byte, 0, 1, null); if (byte[0] !== 121) throw new Error("the limit could not be set"); };
  // what the call gives with room for "more" MiB beside what the process has
  const under = (more, call) => {
    const line = Buffer.from(Math.round(more * 1024) + "\\n");
    A.setRun(run++);
    let r, e = null;
    tell(line);
    try { r = call(); } catch (x) { e = x; }
    tell(OFF);
    return gave(r, e);
  };
  const PRIMES = ${JSON.stringify(PRIMES)};
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const mp = (op, ...args) => Buffer.concat([u32(op.length), Buffer.from(op), u32(args.length), ...args.flatMap((a) => [u32(a.length), Buffer.from(a)])]);
  const poly = (terms) => Buffer.from(A.mpCall(mp("new", "2", terms.join(";")))).subarray(10);
  const terms = (step) => Array.from({ length: 1000 }, (_, i) => step * i + ",0:" + (i % 7 + 1));
  const hex = (d) => d + "123456789abcdef0".repeat(2 ** 17);
  const size = () => Number(/VmSize:\\s+(\\d+)/.exec(readFileSync("/proc/self/status", "utf8"))[1]) / 1024;
  // (each makes its request, with all its memory, and gives the call)
  const MAKE = {
    // (tables that grow as they run; numbers large from the start; a dense product, whose loop leaves off on a Stop)
    expansion: () => () => A.symCall("expand\\x1fP{A4{n1/1;}{s1:x}{s1:y}{s1:z}}{n30/1;}"),
    // (no large allocation at all)
    "small expansion": () => () => A.symCall("expand\\x1fP{A2{s1:x}{s1:y}}{n512/1;}"),
    primes: () => () => A.engineCall(JSON.stringify({ fn: "primes", start: 0, stop: 100000 })),
    gcd: () => ((q) => () => A.engineCall(q))(new TextEncoder().encode(JSON.stringify({ fn: "zz_gcd", a: hex("6"), b: hex("5") }))),
    product: () => ((q) => () => Buffer.from(A.mpCall(q)).toString("latin1"))(mp("mul", poly(terms(1000)), poly(terms(1)))),
  };
  let run = 0;
  // what a call gave: its answer's length and digest, or its error
  const gave = (r, e) => e ? String(e.message) : r.length + " " + createHash("sha256").update(r).digest("hex");
  const once = (call) => { A.setRun(run++); try { return gave(call(), null); } catch (e) { return String(e.message); } };
`;
const EVERY = [2, 8, 24, 40, 56, 72, 88];
// (18 and 22: the expansion ends with little left, and JavaScript needs some of it for the reply)
// (the product's reply is made in one stretch, of 16 and 32 MB blocks: with less than that no spare helps, and the process ends)
for (const [what, limits] of [["expansion", [...EVERY, 18, 22]], ["small expansion", [1, 2, 8]], ["gcd", EVERY], ["product", [104, 110, 116, 122]]]) {
  test(`memory: ${what}: where the computer can't give the memory it ends as no_memory, never the process, never another answer; the next calls work`, { skip: noLimit }, () => {
    const r = limitedScenario(`${LIMITED}
      const call = MAKE[${JSON.stringify(what)}](), small = [];
      for (const more of ${JSON.stringify(limits)}) small.push(under(more, call));
      out({ small, large: once(call), after: A.engineCall(PRIMES) });`);
    assert.match(r.large, /^\d+ [0-9a-f]{64}$/, "with the memory, the same call works");
    assert.ok(r.small.some((e) => /^no_memory: the computer couldn't give the memory needed$/.test(e)), JSON.stringify(r.small));
    assert.ok(r.small.every((e) => e === r.large || /^no_memory:/.test(e)), JSON.stringify(r));
    assert.deepEqual(JSON.parse(r.after), { ok: [2, 3, 5, 7, 11, 13, 17, 19] });
  });
}

test("memory: a call that fits in what is left is not refused for want of a spare, and none but the small one is held between calls", { skip: noLimit }, () => {
  const r = limitedScenario(`${LIMITED}
    A.engineCall(PRIMES);
    const before = size(), call = MAKE.primes(), small = [];
    // (4 to 4.5: the least spare, 4 MiB, just fits, so the call has to have it back and go on without one)
    for (const more of [2, 4, 4.25, 4.5, 8, 12]) small.push(under(more, call));
    const whole = once(call);
    out({ small, whole, grown: size() - before });`);
  assert.match(r.whole, /^\d{5,} /);
  assert.deepEqual(r.small, Array(6).fill(r.whole));
  assert.ok(r.grown < 32, `the process grew by ${r.grown} MiB`);
});

test("memory: with as little left throughout, the calls after one that ended as no_memory end so too, never the process", { skip: noLimit }, () => {
  const r = limitedScenario(`${LIMITED}
    const power = (n) => () => A.symCall("expand\\x1fP{A4{n1/1;}{s1:x}{s1:y}{s1:z}}{n" + n + "/1;}");
    A.engineCall(PRIMES);
    // (one limit for all of them: what a call used up isn't given back by lifting it)
    const small = [1, 2, 3].map((more) => {
      const ends = [];
      under(more, () => { for (const n of [40, 30, 30, 40]) { try { ends.push("answer " + power(n)().length); } catch (e) { ends.push(e.message); } } return ""; });
      return ends;
    });
    out({ small, whole: [40, 30].map((n) => "answer " + power(n)().length), after: A.engineCall(PRIMES) });`);
  for (const ends of r.small) {
    assert.equal(ends.length, 4, JSON.stringify(ends));
    ends.forEach((e, i) => assert.ok(/^no_memory:/.test(e) || e === r.whole[i % 3 ? 1 : 0], JSON.stringify(ends)));
    assert.match(ends[0], /^no_memory:/, "the first is too large for what is left");
  }
  assert.deepEqual(JSON.parse(r.after), { ok: [2, 3, 5, 7, 11, 13, 17, 19] });
});

test("memory: primes in the highest window: the list or no_memory, never the process", { skip: noLimit }, () => {
  // (the primes it is sieved by take 5.9 and 22 MB)
  const got = [2, 8, 12, 24, 60].map((more) => limitedScenario(`${LIMITED}
    A.engineCall(PRIMES);
    const high = () => A.engineCall(JSON.stringify({ fn: "primes", start: 9007199245740992, stop: 9007199254740992 }));
    out([under(${more}, high), once(high), A.engineCall(PRIMES)]);`));
  for (const [small, whole, after] of got) {
    assert.match(whole, /^\d{7,} /);
    assert.ok(small === whole || /^no_memory:/.test(small), JSON.stringify(got));
    assert.deepEqual(JSON.parse(after), { ok: [2, 3, 5, 7, 11, 13, 17, 19] });
  }
  assert.match(got[0][0], /^no_memory:/);
  assert.equal(got[4][0], got[4][1], "with 60 MiB it fits");
});

test("memory: calls one after another under one limit, their replies kept: each is answered or ends as no_memory", { skip: noLimit }, () => {
  // (the limit before the session begins, for the last ones: it can't have its small spare then)
  // (2.5 to 5: the primes below 3000000 were one block of 6.9 MB, larger than what was left)
  const PLANS = [[1.25, [100000, 1000000]], [1.75, [100000, 1000000]], [2.25, [100000, 400000]], [2.5, [100000, 400000]], [4.25, [100000, 400000]],
    [40, ["zz_xgcd", 100000]], [40, ["zz_invmod", 100000]], [2.25, [100000], "cold"], [2.5, [100000], "cold"],
    ...[2.5, 3, 3.5, 4, 4.5, 5].map((more) => [more, [3000000]]), [6, [1000000, 3000000]]];
  const COUNT = { 100000: 9592, 400000: 33860, 1000000: 78498, 3000000: 216816 };
  const got = PLANS.map(([more, calls, cold]) => limitedScenario(`${cold ? LIMITED.replace("A.init(words()", "const begin = () => A.init(words()") : LIMITED}
    const last = (d) => d + "123456789abcdef0".repeat(2 ** 17).slice(1) + "1";
    const reqs = ${JSON.stringify(calls)}.map((c) => typeof c === "number" ? JSON.stringify({ fn: "primes", start: 0, stop: c })
      : new TextEncoder().encode(JSON.stringify({ fn: c, a: last("6"), [c === "zz_invmod" ? "m" : "b"]: last("5") })));
    ${cold ? "" : "A.engineCall(PRIMES);"}
    const kept = [];
    tell(Buffer.from(${more * 1024} + "\\n"));
    ${cold ? "begin();" : ""}
    for (const q of reqs) { A.setRun(run++); try { kept.push(A.engineCall(q)); } catch (e) { kept.push(e); } }
    tell(OFF);
    out(kept.map((r) => typeof r === "string" ? JSON.parse(r).ok.length : String(r.message)));`));
  const said = JSON.stringify(got);
  got.forEach((r, i) => r.forEach((e, k) => assert.ok(e === COUNT[PLANS[i][1][k]] || /^no_memory:/.test(e), said)));
  for (const i of [0, 1, 2, 3, 4, 7, 8]) assert.equal(got[i][0], COUNT[100000], `the first fits: ${said}`);
  for (const i of [2, 3, 4]) assert.equal(got[i][1], COUNT[400000], `and so does the second: ${said}`);
  for (const i of [11, 12, 13]) assert.equal(got[i][0], COUNT[3000000], `a reply that fits only with the session's spare given back: ${said}`);
  for (const i of [5, 6]) assert.equal(got[i][1], COUNT[100000], `the call after a gcd that didn't fit: ${said}`);
});
