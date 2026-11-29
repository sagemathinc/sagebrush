// ci: web-runner order=405 runner=bun
// TimeTravel replay's output check (worker-kernel.js's output hash, replay-page.js's compare), through the real
// WorkerKernel (a stand-in worker) and the real replay journal:
//   1. A display recorded as {"application/json": {"answer": 1}} and replayed as {"answer": 2}: the run diverges
//      (before the fix, nested keys were dropped from the hash, so the two hashed alike: Codex's reproduction).
//   2. Replayed with the same output: no divergence.
//   3. A run recorded before the format was named (no outv; its out the old format's hash): replayed with the same
//      output, no divergence (the migration window: compared on outOld).
//   4. Two displays that differ only in nested data: different out, equal outOld (the old format could not tell them).
//   5. The same display with its keys in another order: the same out.
//   6. The journal's own record of a run (its outv kept), replayed: the same output no divergence, another a divergence.
//   7. Two displays differing only in a Date (hashed as its toJSON): different out.
//   bun web/notebook/test-output-hash.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const J = JSON.stringify;
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 300))); };
const dir = mkdtempSync(join(tmpdir(), "sb-outhash-"));
try {
  await Bun.build({ entrypoints: [join(here, "..", "replay-page.js")], outdir: dir, naming: "replay.mjs", target: "bun" });
  const { WorkerKernel, OUT_HASH_VERSION } = await import("./worker-kernel.js");
  const { createJournal } = await import(join(dir, "replay.mjs"));
  globalThis.document ??= { createElement: () => ({}) };
  // (a stand-in worker: every run shows one display, `shown`)
  let shown = null, last = null;
  const w = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    queueMicrotask(() => { w.onmessage({ data: { id: m.id, start: true } }); w.onmessage({ data: { id: m.id, display: shown } }); w.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w });
  k.on("run", (r) => (last = r));
  k.start();
  const sink = { start() {}, display() {}, out() {}, interact() {}, clear() {} };
  const run = async (display) => { shown = display; await new Promise((done) => k.execute("same code", { mode: "python" }, { ...sink, done })); return last; };
  const nb = { cells: () => [], output: { sink: () => sink }, setExecCount() {}, flush() {} };
  // (the journal's own records, as it writes them to the notebook's history)
  const journaled = [];
  const history = { journal: (recs) => journaled.push(...recs), head: () => null };
  const j = createJournal({ kernel: k, nb, history: () => history, notebookId: () => "nb", textHash: () => (t) => `h:${t}`, blobs: async () => null, reproducible: () => false, local: true });
  j.workerName(); // (the session of this interpreter, as the kernel asks for it when it starts its worker)
  // (a recorded run, as the journal keeps it (out and outv), replayed with `display` shown)
  const replay = async (recorded, display) => { shown = display; return (await j.replay({ events: [{ code: "same code", run: { ...recorded, n: 1 } }] })).diverged; };
  const one = { "application/json": { answer: 1 } }, two = { "application/json": { answer: 2 } };
  const r1 = await run(one);
  const stored = { kind: r1.kind, t: r1.t, ms: r1.ms, out: r1.out, outv: r1.outv };
  check(r1.outv === OUT_HASH_VERSION && typeof r1.outOld === "string", "a run records its output hash's format (outv) and, for the window, the old format's hash", { outv: r1.outv, outOld: r1.outOld });
  const d1 = await replay(stored, two);
  check(d1.length === 1 && /output differs/.test(d1[0].reason), "1. recorded {answer: 1}, replayed {answer: 2}: the run diverges", d1);
  check((await replay(stored, one)).length === 0, "2. replayed with the same output: no divergence");
  const legacy = { kind: r1.kind, t: r1.t, ms: r1.ms, out: r1.outOld };
  check((await replay(legacy, one)).length === 0, "3. a run recorded before the format was named (no outv), replayed with the same output: no divergence");
  const r2 = await run(two);
  check(r1.out !== r2.out && r1.outOld === r2.outOld, "4. two displays differing only in nested data: different out, equal outOld", { out: [r1.out, r2.out], outOld: [r1.outOld, r2.outOld] });
  const a = await run({ "text/plain": "x", "application/json": { b: 1, a: [1, { d: 2, c: 3 }] } });
  const b = await run({ "application/json": { a: [1, { c: 3, d: 2 }], b: 1 }, "text/plain": "x" });
  check(a.out === b.out, "5. the same display, its keys in another order: the same out", [a.out, b.out]);
  // 6. the journal's own record of a run (not one made here), replayed: the same output, no divergence; another
  //    nested value, a divergence (a record that lost its outv would be compared on outOld, and diverge falsely)
  const at = journaled.length;
  await run(one);
  const own = journaled.slice(at).find((r) => r.type === "run");
  check(own?.outv === OUT_HASH_VERSION, "6. the journal's own record of a run keeps its hash's format (outv)", own);
  const ownRun = own && { kind: own.kind, t: own.t, ms: own.ms, out: own.out, ...(own.outv ? { outv: own.outv } : {}) };
  check(own && (await replay(ownRun, one)).length === 0, "6. …replayed with the same nested output: no divergence");
  check(own && (await replay(ownRun, two)).length === 1, "6. …replayed with another nested value: the run diverges");
  // 7. a value with toJSON (a Date, which a structured clone keeps) hashed as its JSON: two dates, two hashes
  const t1 = await run({ "application/json": { when: new Date(0) } }), t2 = await run({ "application/json": { when: new Date(86400000) } });
  check(t1.out !== t2.out, "7. displays differing only in a Date: different out", [t1.out, t2.out]);
  k.close();
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
