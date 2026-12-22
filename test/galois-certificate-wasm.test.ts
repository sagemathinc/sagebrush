import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// engine/galois's certificates through the real WebAssembly ABI (sb_alloc,
// sb_call, sb_free): galois_group with proof=true builds the certificate of
// a Galois group and runs the independent checker inside the engine, so a
// clock, a thread or anything else wasm32-unknown-unknown lacks would trap
// here; the default's budget counts meter units, no clock either.  M23 (Huang, Jackson, Lee, Poonen, Pries, Zhang, arXiv:2608.08538,
// Example 1.1): the step A23 > M23 of index 1.3e15, by the 253 heptads.
const ENGINE = join(__dirname, "..", "..", "wasm", "sagebrush-engine.wasm");

function instance() {
  const bytes = readFileSync(ENGINE);
  return new WebAssembly.Instance(new WebAssembly.Module(bytes), { sagebrush: { interrupted: () => 0 } }).exports as any;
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

const M23 =
  "-3150159884154,19169943578802,-46185312415788,53599151839311,-28142323927002,1949980486716,3961650395556,-1023887308293,-194398310718,35123826654,3700476348,10550424369,290615166,-1333395744,-42732528,67672923,1545462,-1808490,18400,26151,-1150,-184,0,1";

// (skipped only when there is no engine build at all; an engine that answers
// with an error, or without a certificate, fails)
test("galois_group in wasm: proof=true certifies M23 and a small group", { skip: existsSync(ENGINE) ? false : "no engine build (wasm/sagebrush-engine.wasm)" }, () => {
  const e = instance();
  const small = JSON.parse(call(e, '{"fn":"galois_group","f":"-2,0,0,0,0,0,0,0,1","proof":true}'));
  assert.ok(small.ok, `the proof request failed: ${JSON.stringify(small).slice(0, 300)}`);
  assert.ok("certificate" in small.ok && typeof small.ok.certificate === "string", `no certificate in the reply: ${JSON.stringify(small.ok).slice(0, 300)}`);
  assert.equal(small.ok.proven, true);
  assert.match(small.ok.certificate, /^8T\d+: /);
  // (and by default: a small certificate is within the budget)
  assert.equal(JSON.parse(call(e, '{"fn":"galois_group","f":"-2,0,0,0,0,0,0,0,1"}')).ok.proven, true);
  const t0 = performance.now();
  const r = JSON.parse(call(e, `{"fn":"galois_group","f":"${M23}","proof":true}`));
  const ms = performance.now() - t0;
  assert.ok(r.ok, JSON.stringify(r).slice(0, 300));
  assert.equal(`${r.ok.n}T${r.ok.k}`, "23T5");
  assert.equal(r.ok.proven, true);
  assert.match(r.ok.certificate, /orbit of 253 7-sets/);
  console.log(`galois_group M23 proof=true in wasm: ${ms.toFixed(0)} ms`);
  // the default skips it: over its budget (4 times the descent's work, in
  // meter units, the same here as natively); proof=false leaves it unproven
  const d = JSON.parse(call(e, `{"fn":"galois_group","f":"${M23}"}`));
  assert.equal(`${d.ok.n}T${d.ok.k}`, "23T5");
  assert.equal(d.ok.proven, false);
  assert.equal(d.ok.certificate, null);
  const skipped = d.ok.log.find((l: string) => l.startsWith("certificate skipped: over the WhenCheap budget"));
  assert.ok(skipped, d.ok.log.join("\n"));
  console.log(`galois_group M23 by default in wasm: ${skipped}`);
  const n = JSON.parse(call(e, `{"fn":"galois_group","f":"${M23}","proof":false}`));
  assert.equal(n.ok.proven, false);
  assert.equal(n.ok.certificate, null);
});
