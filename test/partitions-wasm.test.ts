import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// partitions_p (p(n) by the Hardy-Ramanujan-Rademacher formula, certified)
// through the real WebAssembly ABI: the values (p(10^4) exactly, p(10^6) by
// the SHA-256 of FLINT's, python-flint 0.9.0 as a black box), the timings,
// and Stop: the host is asked during a run, and a Stop at the middle of one
// traps (a fresh instance then computes the same value).

function instance(interrupted: () => number = () => 0) {
  const bytes = readFileSync(join(__dirname, "..", "..", "wasm", "sagebrush-engine.wasm"));
  return new WebAssembly.Instance(new WebAssembly.Module(bytes), { sagebrush: { interrupted } }).exports as any;
}

function call(e: any, request: string): string {
  const req = new TextEncoder().encode(request);
  const p = e.sb_alloc(req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  const r = e.sb_call(p, req.length);
  const out = new TextDecoder().decode(new Uint8Array(e.memory.buffer, r, e.sb_reply_len()));
  e.sb_free(p, req.length);
  return out;
}

function p(e: any, n: number): bigint {
  const r = call(e, `{"fn":"partitions_p","n":${n}}`);
  assert.ok(r.startsWith('{"ok":"'), r.slice(0, 200));
  return BigInt("0x" + JSON.parse(r).ok);
}

test("partitions_p in wasm: p(10^4) exactly, p(10^6) as FLINT's, the timings", (t) => {
  const e = instance();
  if (call(e, '{"fn":"partitions_p","n":10000}').includes("unknown fn")) return t.skip("an engine without partitions_p");
  assert.equal(
    p(e, 10000).toString(),
    "36167251325636293988820471890953695495016030339315650422081868605887952568754066420592310556052906916435144",
  );
  const s = p(e, 1000000).toString();
  assert.equal(s.length, 1108);
  assert.equal(createHash("sha256").update(s).digest("hex"), "0221606b29163a15371e08e5df2ded103e5fad0379234ef8394b7ca8dcd7bc83");
  for (const n of [1e6, 1e7, 1e8, 1e9]) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      p(e, n);
      best = Math.min(best, performance.now() - t0);
    }
    console.log(`partitions_p wasm n=${n}: ${best.toFixed(2)} ms`);
  }
});

test("partitions_p in wasm asks the host during a run, and a Stop mid-run traps", (t) => {
  const req = '{"fn":"partitions_p","n":100000000}';
  let asked = 0;
  const e = instance(() => (asked++, 0));
  const full = call(e, req);
  if (full.includes("unknown fn")) return t.skip("an engine without partitions_p");
  assert.ok(full.startsWith('{"ok":"'), full.slice(0, 200));
  assert.ok(asked >= 4, `asked only ${asked} times`);
  let k = 0;
  const half = asked >> 1;
  const e2 = instance(() => (k++ >= half ? 1 : 0));
  assert.throws(() => call(e2, req), WebAssembly.RuntimeError);
  assert.equal(call(instance(), req), full);
});
