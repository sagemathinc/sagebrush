// qpoly_divrem on the production engine module (wasm/sagebrush-engine.wasm):
// a Stop's wall-clock latency on the calibration's slowest shapes.  The
// engine asks the host every 2^20 work units; units differ in cost, so the
// latency is measured: the host's flag is set partway through a call (at a
// wall-clock time T), and the call must trap within the deadline after T.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// (a smoke deadline for a shared CI runner, where parallel test files contend
// for the CPUs: the engine's 2^20-unit poll cadence, a few ms of work, is
// pinned strictly by the native Stop tests)
const DEADLINE_MS = 200;
// (a Stop at a fraction f of the calibration call is tested only when the
// call's rest after the flag, ms (1 - f), is at least twice the deadline: a
// call that ignored the flag would then run visibly past it. A fixed shape
// gets faster with the hardware, and these shapes are already at the
// engine's caps, so a fraction too late for this runner is skipped, never
// failed; the native Stop tests pin the poll cadence on any hardware)
const MIN_REST_MS = 2 * DEADLINE_MS;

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

const tok = (n: number, d: number) => (n < 0 ? "-" : "") + (d === 1 ? Math.abs(n).toString(16) : Math.abs(n).toString(16) + "/" + d.toString(16));
const range = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join(",");

// (the calibration's longest shape, cancel-heavy, and a longer update-heavy:
// each call long enough, long enough, that a Stop at a quarter or
// half of it is tested, not outrun by the call's own end)
const shapes: [string, string, string][] = [
  // (dense 1100 / non-monic 550: about 20% more work than the calibration's
  // 1000 / 500, which took 706 and 769 ms on CI runners; 1150 / 575 and up
  // pass the engine's work cap for one division and are refused)
  ["cancel-heavy: dense 1100 / non-monic 550", range(1101, (i) => tok(3 * i + 1, (i % 12) + 1)), range(551, (i) => tok(3 * i + 6, (i % 12) + 1))],
  ["update-heavy: 3400 / non-monic 1700", range(3401, (i) => tok(((i * 7919) % 201) - 100, 1)), range(1701, (i) => (i === 1700 ? "3" : tok(((i * 104729) % 19) - 9, 1)))],
];

for (const [name, a, b] of shapes) {
  test(`qpoly_divrem: a Stop mid-run traps within ${DEADLINE_MS} ms (${name})`, (t) => {
    const req = `{"fn":"qpoly_divrem","a":"${a}","b":"${b}"}`;
    flag = () => 0;
    // (the calibration's instance made before t0: ms is the engine's alone)
    const calibration = instance();
    const t0 = performance.now();
    const { out: full, returned } = call(calibration, req);
    const ms = returned - t0;
    if (full.includes("unknown fn")) return;
    assert.ok(full.startsWith('{"ok"'), full.slice(0, 200));
    const fracs = [0.25, 0.5].filter((frac) => ms * (1 - frac) >= MIN_REST_MS);
    if (fracs.length === 0) {
      t.skip(`${name}: the call took ${ms.toFixed(1)} ms here, too short to leave ${MIN_REST_MS} ms after a Stop at a quarter of it (the native Stop tests pin the poll cadence)`);
      return;
    }
    for (const frac of fracs) {
      // (the instance made before T: its instantiation isn't the Stop's)
      const e = instance();
      const T = performance.now() + ms * frac;
      flag = () => (performance.now() >= T ? 1 : 0);
      // (the engine's own end: its return, or the trap)
      let trapped = false;
      let after: number;
      try {
        after = call(e, req).returned;
      } catch {
        after = performance.now();
        trapped = true;
      }
      flag = () => 0;
      // (a call that finished before T had nothing to stop)
      if (!trapped) {
        assert.ok(after < T + DEADLINE_MS, `${name}: ran past the flag without trapping`);
        continue;
      }
      assert.ok(after - T <= DEADLINE_MS, `${name}: the Stop took ${(after - T).toFixed(2)} ms after the flag`);
    }
  });
}
