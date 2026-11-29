import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The engine's tick (engine/interrupt: when a check asks the host) and its
// panic record (engine/web sb_panic_ptr), through the real WebAssembly engine.
// The tick asks the host every `period` checks; a host that writes its clock
// into the slot passed to `interrupted` makes the period follow the time
// between ticks (doubled under 0.5 ms, cut in proportion over 2 ms, between 1
// and 128), and a host that ignores the slot gets 1024, as before.  The
// engine's self-test call counts `steps` checks (fine: true) or coarse checks.
// A panic traps; its message is recorded first, and the host raises it as a
// SystemError, not "RuntimeError: unreachable".
const CLI = join(__dirname, "..", "src", "cli.js");
const BYTES = readFileSync(join(__dirname, "..", "..", "wasm", "sagebrush-engine.wasm"));
const MODULE = new WebAssembly.Module(BYTES);
const NO_CLOCK = 0xffffffff, MASK = (1 << 30) - 1;

// A host: `clock(n)`, the clock it writes at its n-th poll (microseconds, or null: none that time; `clock` null: it
// ignores the slot, as hosts before the tick did), `stopAt`, the poll that answers Stop.  It records each poll's
// argument.
type Clock = ((n: number) => number | null) | null;
function host(clock: Clock, stopAt = Infinity) {
  const args: number[] = [];
  let e: any = null;
  const imports = {
    sagebrush: {
      interrupted(slot?: number) {
        args.push(slot ?? -1);
        const t = clock === null ? null : clock(args.length);
        if (t !== null && slot) new Uint32Array(e.memory.buffer)[slot >>> 2] = t & MASK;
        return args.length >= stopAt ? 1 : 0;
      },
    },
  };
  e = new WebAssembly.Instance(MODULE, imports).exports;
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
    const now = t === null ? NO_CLOCK : t & MASK;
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
  ["a wrapping clock", (n) => MASK - 50 + n * 3, (p) => p < N / 128 + 8],
  // (a clock at some ticks only: without it, 1024; with it again, the period starts over at 1)
  ["a clock at some ticks", (n) => (n % 3 === 0 ? null : n * 10000), (p) => p > N / 1024 && p < N],
];

test("the tick follows the host's clock: the polls a loop makes, as the rule counts them", () => {
  for (const [what, clock, ok] of clocks) {
    const { e, args } = host(clock);
    assert.deepEqual(call(e, fine), { ok: { steps: N, calls: 1 } }, what);
    assert.equal(args.length, model(N, clock), `${what}: ${args.length} polls`);
    assert.ok(ok(args.length), `${what}: ${args.length} polls`);
    // (a tick passes the slot: a nonzero, aligned address)
    assert.ok(args.every((a) => a > 0 && a % 4 === 0), what);
  }
});

test("a coarse check asks the host every time, with no slot; a Stop at a tick traps with no panic record", () => {
  const { e, args } = host((n) => n * 10000);
  assert.deepEqual(call(e, { fn: "progress_selftest", depth: 1, steps: 300 }), { ok: { steps: 300, calls: 1 } });
  assert.equal(args.length, 300);
  assert.ok(args.every((a) => a === 0));
  // Stop at the 50th poll of a slow loop: its 50th check
  const s = host((n) => n * 10000, 50);
  assert.throws(() => call(s.e, fine), WebAssembly.RuntimeError);
  assert.equal(s.args.length, 50);
  assert.equal(s.e.sb_panic_len(), 0);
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
