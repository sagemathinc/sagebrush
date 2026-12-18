import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The engine's tick (engine/interrupt: when a check asks the host) and its
// panic record (engine/web sb_panic_ptr), through the real WebAssembly engine.
// The tick asks the host every `period` checks; a host that writes its clock,
// during `interrupted` (whose type is unchanged, () -> i32), into the slot the
// engine exports (sb_clock_slot) makes the period follow the time between
// ticks (doubled under 0.5 ms, cut in proportion over 2 ms, between 1 and 128),
// and a host that never reads the export gets 1024, as before.  The
// engine's self-test call counts `steps` checks (fine: true) or coarse checks.
// A panic traps; its message is recorded first, and the host raises it as a
// SystemError, not "RuntimeError: unreachable".
const CLI = join(__dirname, "..", "src", "cli.js");
const BYTES = readFileSync(join(__dirname, "..", "..", "wasm", "sagebrush-engine.wasm"));
const MODULE = new WebAssembly.Module(BYTES);
const NO_CLOCK = 0xffffffff, MASK = (1 << 30) - 1;

// A host: `clock(n)`, the clock it writes at its n-th poll (microseconds, or null: none that time; `clock` null: it
// never reads the slot, as hosts before the tick), `stopAt`, the poll that answers Stop.  It records the number of
// arguments of each poll.
type Clock = ((n: number) => number | null) | null;
function host(clock: Clock, stopAt = Infinity) {
  const args: number[] = [];
  let e: any = null, slot = 0;
  const imports = {
    sagebrush: {
      interrupted(...a: unknown[]) {
        args.push(a.length);
        const t = clock === null ? null : clock(args.length);
        if (t !== null) new Uint32Array(e.memory.buffer)[slot >>> 2] = t >>> 0;
        return args.length >= stopAt ? 1 : 0;
      },
    },
  };
  e = new WebAssembly.Instance(MODULE, imports).exports;
  slot = e.sb_clock_slot() >>> 0;
  assert.ok(slot > 0 && slot % 4 === 0, `the clock slot ${slot}`);
  return { e, args };
}

function call(e: any, request: object): any {
  const req = new TextEncoder().encode(JSON.stringify(request));
  const p = e.sb_alloc(req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  const r = e.sb_call(p, req.length);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(e.memory.buffer, r, e.sb_reply_len())));
}

// The polls the rule above makes in `n` checks, with the clock `clock` (null: none).
function model(n: number, clock: Clock): number {
  let left = 1, period = 1, last = NO_CLOCK, polls = 0;
  for (let k = 0; k < n; k++) {
    if (left-- > 1) continue;
    polls++;
    const t = clock === null ? null : clock(polls);
    // (a word that is no 30-bit reading is no clock)
    const now = t === null || t >>> 0 > MASK ? NO_CLOCK : t;
    if (now === NO_CLOCK) period = 1024;
    else if (last !== NO_CLOCK) {
      const dt = (now - last) & MASK;
      period = dt < 500 ? Math.min(period * 2, 128) : dt > 2000 ? Math.max(1, Math.floor((period * 1000) / dt)) : Math.min(period, 128);
    } else period = 1;
    last = now;
    left = period;
  }
  return polls;
}

const N = 20000;
const fine = { fn: "progress_selftest", depth: 1, steps: N, fine: true };
const clocks: [string, Clock, (polls: number) => boolean][] = [
  // (a host without a clock: every 1024th check, the first included)
  ["no clock", null, (p) => p === 1 + Math.floor((N - 1) / 1024)],
  // (checks far under a millisecond apart: doubled to 128)
  ["a fast loop", () => 7, (p) => p < N / 128 + 8 && p > N / 128],
  // (checks 10 ms apart: a poll at every one, the first period after the first poll)
  ["a slow loop", (n) => n * 10000, (p) => p === N],
  // (fast, then slow: within 128 slow checks the period is 12, then 1)
  ["fast, then slow", (n) => (n <= 40 ? 0 : (n - 40) * 10000), (p) => p > N - 128 - 12 - 40 * 128],
  // (a clock of 1 ms resolution, ticks under a millisecond apart: 0 or 1000 between two)
  ["a coarse clock", (n) => Math.floor(n / 3) * 1000, (p) => p < N / 64],
  // (the clock wraps at 2^30 microseconds, about 18 minutes: still differences)
  ["a wrapping clock", (n) => (MASK - 50 + n * 3) & MASK, (p) => p < N / 128 + 8],
  // (words that are no 30-bit reading: no clock, every 1024th check)
  ["an out-of-range word", () => 0xfffffffe, (p) => p === 1 + Math.floor((N - 1) / 1024)],
  ["a word just past 2^30", (n) => MASK + 1 + n, (p) => p === 1 + Math.floor((N - 1) / 1024)],
  // (a clock at some ticks only: without it, 1024; with it again, the period starts over at 1)
  ["a clock at some ticks", (n) => (n % 3 === 0 ? null : n * 10000), (p) => p > N / 1024 && p < N],
];

test("the tick follows the host's clock: the polls a loop makes, as the rule counts them", () => {
  for (const [what, clock, ok] of clocks) {
    const { e, args } = host(clock);
    assert.deepEqual(call(e, fine), { ok: { steps: N, calls: 1 } }, what);
    assert.equal(args.length, model(N, clock), `${what}: ${args.length} polls`);
    assert.ok(ok(args.length), `${what}: ${args.length} polls`);
    // (the import's type is unchanged: no argument)
    assert.ok(args.every((a) => a === 0), what);
  }
});

test("each call starts the tick over: a slow call after many fast ones asks at every check, not after a long period", () => {
  // (the period persists in the instance; a call that inherited 128 from fast calls would first ask the host
  // only after 128 of its own slow checks: a Stop that long late)
  let slow = false;
  const { e, args } = host((n) => (slow ? n * 10000 : 7));
  for (let k = 0; k < 20; k++) assert.deepEqual(call(e, fine), { ok: { steps: N, calls: 1 } });
  slow = true;
  const before = args.length;
  assert.deepEqual(call(e, { fn: "progress_selftest", depth: 1, steps: 300, fine: true }), { ok: { steps: 300, calls: 1 } });
  assert.equal(args.length - before, model(300, (n) => n * 10000));
});

test("without a clock the count runs on across calls: a run of short calls (one check each) still asks the host", () => {
  // (each call's only check is the request scan's; a Stop requested before the second call is seen)
  const { e, args } = host(null, 1);
  let calls = 0;
  for (; calls < 2049; calls++) {
    try {
      call(e, { fn: "progress_selftest", depth: 1, steps: 0, fine: true });
    } catch {
      break;
    }
  }
  assert.ok(args.length >= 1 && calls < 2049, `${args.length} polls, ${calls} calls before the Stop`);
});

test("a coarse check asks the host every time; a Stop at a tick traps with no panic record", () => {
  const { e, args } = host((n) => n * 10000);
  assert.deepEqual(call(e, { fn: "progress_selftest", depth: 1, steps: 300 }), { ok: { steps: 300, calls: 1 } });
  assert.equal(args.length, 300);
  // Stop at the 50th poll of a slow loop: its 50th check
  const s = host((n) => n * 10000, 50);
  assert.throws(() => call(s.e, fine), WebAssembly.RuntimeError);
  assert.equal(s.args.length, 50);
  assert.equal(s.e.sb_panic_len(), 0);
});

test("a typed wasm callback of the import's type, () -> i32, still links: the engine asks it every 1024 checks", () => {
  // (a module exporting f: () -> i32, which counts its calls in a global and answers 0)
  const bytes = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7f, // type 0: () -> i32
    0x03, 0x02, 0x01, 0x00, // func 0: type 0
    0x06, 0x06, 0x01, 0x7f, 0x01, 0x41, 0x00, 0x0b, // global 0: mut i32 = 0
    0x07, 0x09, 0x02, 0x01, 0x66, 0x00, 0x00, 0x01, 0x6e, 0x03, 0x00, // exports f (func 0), n (global 0)
    0x0a, 0x0d, 0x01, 0x0b, 0x00, 0x23, 0x00, 0x41, 0x01, 0x6a, 0x24, 0x00, 0x41, 0x00, 0x0b, // n += 1; 0
  ]);
  const cb = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as any;
  const e = new WebAssembly.Instance(MODULE, { sagebrush: { interrupted: cb.f } }).exports as any;
  assert.deepEqual(call(e, fine), { ok: { steps: N, calls: 1 } });
  assert.equal(cb.n.value, model(N, null));
});

test("a panic is recorded before it traps: its message and place", () => {
  const { e } = host(null);
  assert.equal(e.sb_panic_len(), 0);
  assert.throws(() => call(e, { fn: "progress_selftest", steps: 2, panic: true }), WebAssembly.RuntimeError);
  const text = new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.sb_panic_ptr(), e.sb_panic_len()));
  assert.match(text, /^panicked at web\/src\/lib\.rs:\d+:\d+:\nprogress_selftest: the requested panic$/);
});

test("through the host: a panic is a SystemError naming it, the session goes on; a Stop is still KeyboardInterrupt", () => {
  const { engineCall, EnginePanic, retireTest } = require("../src/runtime/engine");
  const panics = () => assert.throws(() => engineCall(JSON.stringify({ fn: "progress_selftest", steps: 2, panic: true })), (err: any) => err instanceof EnginePanic && /^progress_selftest: the requested panic \(at web\/src\/lib\.rs:\d+:\d+\)$/.test(err.message));
  panics();
  // (the host's own clock: a fine loop runs on the next instance, whose memory the clock's view holds until it is
  // retired)
  const writes = retireTest.state().clockWrites;
  assert.deepEqual(JSON.parse(engineCall(JSON.stringify(fine))), { ok: { steps: N, calls: 1 } });
  assert.equal(retireTest.state().roots.clock, true);
  // (at least one write per 128 checks: N checks well under a millisecond apart)
  const w = retireTest.state().clockWrites - writes;
  assert.ok(w >= N / 128 && w <= N, `${w} clock writes`);
  panics();
  assert.deepEqual(retireTest.state().roots, { E: false, frames: false, clock: false, shareTo: false });
  const code = [
    "import json, _sbengine",
    "try:",
    "    _sbengine.call(json.dumps({'fn': 'progress_selftest', 'steps': 2, 'panic': True}))",
    "except SystemError as e:",
    "    print(type(e).__name__, str(e).split(' (at ')[0])",
    "print(json.loads(_sbengine.call(json.dumps({'fn': 'progress_selftest', 'steps': 2})))['ok'])",
    "print(1 + 1)",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "SystemError internal error in the Sagebrush engine (a bug; please report it): progress_selftest: the requested panic\n{'calls': 1, 'steps': 2}\n2\n");
});
