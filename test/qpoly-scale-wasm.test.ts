// qpoly_scale, qpoly_derivative, qpoly_add and qpoly_sub on the
// production engine module (wasm/sagebrush-engine.wasm): a Stop's wall-clock
// latency on the calibration's slowest shapes.  The engine asks the host
// every 2^20 work units; units differ in cost, so the latency is measured:
// the host's flag is set partway through a call (at a wall-clock time T),
// and the call must trap within the deadline after T, counted in the CPU
// time this thread ran after T where Linux reports it: a runner that
// deschedules the thread adds wall time the engine never ran (#14393: 275 ms
// of wall time after T on a loaded 4-vCPU VM). The clock
// (/proc/PID/task/PID/schedstat) is read before the call and at each of the
// engine's questions up to T: the CPU time after the last reading bounds the
// engine's work after T from above, by at most one stretch between two
// questions. (A sampler thread read it before; a busy runner that starved the
// sampler left its last reading long before T.)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// (a smoke deadline for a shared CI runner, where parallel test files contend
// for the CPUs: the engine's 2^20-unit poll cadence, a few ms of work, is
// pinned strictly by the native Stop tests)
const DEADLINE_MS = 200;
// (at 0.02 the engine still reads the request.)
// (a Stop at a fraction f of the calibration call is tested only when the
// call's rest after the flag, ms (1 - f), is at least twice the deadline: a
// call that ignored the flag would then run visibly past it. A fixed shape
// gets faster with the hardware, and these shapes keep a call
// short, so a fraction too late for this runner is skipped, never
// failed; the native Stop tests pin the poll cadence on any hardware)
const MIN_REST_MS = 2 * DEADLINE_MS;

// (this thread's CPU clock, in ns, where Linux reports it: the main thread's id is the process id)
const SCHEDSTAT = `/proc/${process.pid}/task/${process.pid}/schedstat`;
const HAS_CPU = existsSync(SCHEDSTAT);
const cpuNs = () => (HAS_CPU ? Number(readFileSync(SCHEDSTAT, "utf8").split(" ")[0]) : NaN);

let flag: () => number = () => 0;
const mod = new WebAssembly.Module(readFileSync(join(__dirname, "..", "..", "wasm", "sagebrush-engine.wasm")));

function instance() {
  return new WebAssembly.Instance(mod, { sagebrush: { interrupted: () => flag() } }).exports as any;
}

/** One call: the reply, and the moment the engine returned it, read before
 * the host decodes and frees the reply (host work no Stop can interrupt: a
 * several-MB reply's decoding can take tens of ms on a loaded host). */
function call(e: any, request: string): { out: string; returned: number } {
  const req = new TextEncoder().encode(request);
  const p = e.sb_alloc(req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  const r = e.sb_call(p, req.length);
  const returned = performance.now();
  const out = new TextDecoder().decode(new Uint8Array(e.memory.buffer, r, e.sb_reply_len()));
  e.sb_free(p, req.length);
  return { out, returned };
}

const range = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join(",");
const hx = (n: number) => n.toString(16);

// (pairs whose denominators are a large P times pseudo-random 48-limb
// cofactors: each pair's gcds run Lehmer over the whole length)
const P = BigInt("0x" + "9e3779b97f4a7c15".repeat(64));
let seed = 0x2026n;
const rnd = (limbs: number) => {
  let v = 0n;
  for (let i = 0; i < limbs; i++) {
    seed = (seed * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
    v = (v << 64n) | seed;
  }
  return v | 1n;
};
const rpairs = (n: number, sign: string) => range(n, () => `${sign}${rnd(4).toString(16)}/${(P * rnd(48)).toString(16)}`);

// (shapes long enough that a Stop at a quarter or
// half of the call is tested, not outrun by the call's own end, of a few
// MB of request at most; the integral's and an evaluation's Stops are pinned
// by the native tests)
const shapes: [string, string, string, string][] = [
  ["product-heavy: the 1500th derivative of 6000 10,000-bit integers", "qpoly_derivative", range(6000, (i) => `${hx(i + 1)}${"a".repeat(2560)}`), "5dc"],
  ["gcd-heavy: 44,000 rationals by a 500/1600-bit rational", "qpoly_scale", range(44000, (i) => `${hx(i * 7 + 1)}${"d".repeat(150)}/${hx((i % 97) + 3)}${"b".repeat(100)}`), `-${"e7".repeat(62)}/${"9".repeat(400)}`],
  ["sum-heavy: 2500 pairs over denominators sharing a 4096-bit factor", "qpoly_add", rpairs(2500, ""), rpairs(2500, "-")],
  ["difference-heavy: 2500 pairs over denominators sharing a 4096-bit factor", "qpoly_sub", rpairs(2500, ""), rpairs(2500, "")],
];

for (const [name, fn, a, b] of shapes) {
  test(`${fn}: a Stop mid-run traps within ${DEADLINE_MS} ms (${name})`, async (t) => {
    const req = `{"fn":"${fn}","a":"${a}","b":"${b}"}`;
    flag = () => 0;
    // (the calibration's instance made before t0: ms is the engine's alone)
    const calibration = instance();
    const t0 = performance.now();
    const { out: full, returned } = call(calibration, req);
    const ms = returned - t0;
    if (full.includes("unknown fn")) return;
    assert.ok(full.startsWith('{"ok"'), full.slice(0, 200));
    const fracs = [0.02, 0.25, 0.5].filter((frac) => ms * (1 - frac) >= MIN_REST_MS);
    if (fracs.length === 0) {
      t.skip(`${name}: the call took ${ms.toFixed(1)} ms here, too short to leave ${MIN_REST_MS} ms after a Stop at a quarter of it (the native Stop tests pin the poll cadence)`);
      return;
    }
    for (const frac of fracs) {
      // (the instance made before T: its instantiation isn't the Stop's)
      const e = instance();
      const T = performance.now() + ms * frac;
      let before = cpuNs();
      flag = () => {
        const c = cpuNs();
        if (performance.now() >= T) return 1;
        before = c;
        return 0;
      };
      // (the engine's own end: its return, or the trap)
      let trapped = false;
      let after: number;
      let cpu: number;
      try {
        after = call(e, req).returned;
        cpu = cpuNs();
      } catch {
        cpu = cpuNs();
        after = performance.now();
        trapped = true;
      }
      flag = () => 0;
      // (the engine's work after T: the wall time after T, or the CPU time after the last question
      // before T, whichever is smaller; both bound it from above)
      const cpuMs = (cpu - before) / 1e6;
      const work = Number.isNaN(cpuMs) ? after - T : Math.min(after - T, cpuMs);
      const why = `${(after - T).toFixed(2)} ms of wall time after the flag, ${Number.isNaN(cpuMs) ? "no CPU reading" : `${cpuMs.toFixed(2)} ms of CPU`}`;
      // (a call that finished before T had nothing to stop)
      if (!trapped) {
        assert.ok(work <= DEADLINE_MS, `${name}: ran past the flag without trapping (${why})`);
        continue;
      }
      assert.ok(work <= DEADLINE_MS, `${name}: the Stop took too long (${why})`);
    }
  });
}

test("poly_compose: more than 2^32 work units is no refusal (x 2^524288 at 2^33554432)", () => {
  flag = () => 0;
  const e = instance();
  e.sb_set_memory_total(2 ** 32, 0, 0);
  const { out } = call(e, `{"fn":"poly_compose","a":"0,1${"0".repeat(131072)}","b":"1${"0".repeat(8388608)}"}`);
  if (out.includes("unknown fn")) return;
  // (2^34078720, compared apart so that a failure prints a few characters only)
  assert.equal(out.slice(0, 200), `{"ok":"1${"0".repeat(192)}`);
  assert.ok(out === `{"ok":"1${"0".repeat(8519680)}"}`);
});

// (the request is read three times before an op starts: for a series op's name, for a capped op's, for the bound on
// its parsed form; a host without a clock, as here, is asked in each of them)
test("a long request is read with a question at least every 64 KB, so a Stop is heard before the op starts", () => {
  const n = 8 << 20;
  let asked = 0;
  flag = () => (asked++, 0);
  assert.match(call(instance(), `{"x":"${"a".repeat(n)}","fn":"no such fn"}`).out, /unknown fn/);
  assert.ok(asked >= 3 * (n / 65536 - 1), `${asked} questions`);
  flag = () => 1;
  assert.throws(() => call(instance(), `{"x":"${"a".repeat(n)}","fn":"no such fn"}`));
  flag = () => 0;
});
