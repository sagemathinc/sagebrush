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
//   8. A stream's text the same however its messages are cut; different event sequences never alike (Codex: the old
//      format had no boundaries between events); a clear between two texts keeps them apart.
//   9. A display's metadata counts: the same PNG shown at two sizes, two hashes.
//  10. Each part of the encoding keeps a pair apart: escaped text, the stream in a run's key, the target, a run's end.
//  11. An empty chunk is nothing written; metadata {} is none.
//  12. A widget's redraws: each control's last one in a run counts (5 and 7 apart), not how many came before.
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
  // (or, with `sends`, those messages)
  let shown = null, last = null, sends = null;
  const w = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    queueMicrotask(() => {
      w.onmessage({ data: { id: m.id, start: true } });
      for (const x of sends ?? [{ display: shown }]) w.onmessage({ data: { id: m.id, ...x } });
      w.onmessage({ data: { id: m.id, done: true, ms: 1 } });
    });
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
  // 8. a stream's text the same however its messages cut it; but no two different sequences alike (stdout "a" then
  //    stderr "b" hashed as stdout "astderr:b" in the old format)
  const as = async (msgs) => { sends = msgs; const r = await run(null); sends = null; return r; };
  const cut = await as([{ stream: "stdout", text: "a" }, { stream: "stdout", text: "b" }]), whole = await as([{ stream: "stdout", text: "ab" }]);
  check(cut.out === whole.out, "8. stdout written as 'a' then 'b', or as 'ab': the same out", [cut.out, whole.out]);
  const mixed = await as([{ stream: "stdout", text: "a" }, { stream: "stderr", text: "b" }]), one2 = await as([{ stream: "stdout", text: "astderr:b" }]);
  check(mixed.out !== one2.out && mixed.outOld === one2.outOld, "8. stdout 'a' then stderr 'b' against stdout 'astderr:b': different out (the old format, alike)", [mixed.out, one2.out]);
  const split = await as([{ stream: "stdout", text: "a" }, { clear: true }, { stream: "stdout", text: "b" }]);
  check(split.out !== whole.out, "8. text cut by a clear_output() is not one run of text", [split.out, whole.out]);
  // 9. a picture's metadata (the size it is shown at) counts
  const png = { "image/png": "iVBORw0KGgo=", "text/plain": "pic" };
  const small = await as([{ display: png, metadata: { "image/png": { width: 100, height: 100 } } }]), big = await as([{ display: png, metadata: { "image/png": { width: 200, height: 200 } } }]);
  check(small.out !== big.out, "9. the same PNG at 100x100 and at 200x200: different out", [small.out, big.out]);
  // 10. each part of the encoding keeps two different outputs apart (a pair for each: escaped text, a stream's run ended
  //     when the stream changes, its target in its key, its end marked)
  const pairs = [
    ["text that reads like an event (escaped)", [{ stream: "stdout", text: "x" }, { clear: true }], [{ stream: "stdout", text: "x\0\u0001clear\u0002" }]],
    ["stdout 'a' then stderr 'b', against stdout 'ab'", [{ stream: "stdout", text: "a" }, { stream: "stderr", text: "b" }], [{ stream: "stdout", text: "ab" }]],
    ["stdout 'x' to an interact's area, against to the cell", [{ stream: "stdout", text: "x", target: 1 }], [{ stream: "stdout", text: "x" }]],
    ["stdout then stderr, against one stdout reading like their boundary", [{ stream: "stdout", text: "x" }, { stream: "stderr", text: "y" }], [{ stream: "stdout", text: "x\u0001stream:stderr\u0002y" }]],
  ];
  for (const [what, p, q] of pairs) {
    const [hp, hq] = [await as(p), await as(q)];
    check(hp.out !== hq.out, `10. ${what}: different out`, [hp.out, hq.out]);
  }
  // 11. what timing or a sender's habit alone changes doesn't count: an empty chunk, empty metadata
  check((await as([{ stream: "stdout", text: "" }])).out === (await as([])).out, "11. an empty stdout chunk: as nothing written");
  // (and not drawn either: the sink isn't given it, an empty <pre> being visible)
  const drawn = [];
  const outSink = { ...sink, out: (t, e) => drawn.push([t, e]) };
  sends = [{ stream: "stdout", text: "" }, { stream: "stderr", text: "" }, { stream: "stdout", text: "x" }];
  await new Promise((done) => k.execute("same code", { mode: "python" }, { ...outSink, done }));
  sends = null;
  check(J(drawn) === J([["x", false]]), "11. empty stdout and stderr chunks: not given to the sink", drawn);
  check((await as([{ display: png, metadata: {} }])).out === (await as([{ display: png }])).out, "11. a display with metadata {}: as one with none");
  // 12. widgets' redraws (lib/ipywidgets update): a run whose progress bar ends at 5 and one ending at 7 hash apart; a
  //     run with no redraw apart from both; the redraws' count and order (coalescing's timing) don't count, only each
  //     control's last
  const bar = (v) => ({ update: { id: 3, controls: { _w0: { kind: "progress", value: v, min: 0, max: 10 } } } });
  const at5 = (await as([bar(5)])).out, at7 = (await as([bar(7)])).out, none = (await as([])).out;
  const via = (await as([bar(1), bar(3), bar(5)])).out;
  check(at5 !== at7 && at5 !== none && at7 !== none, "12. runs ending on different widget states hash apart, and apart from a run with none", [at5, at7, none]);
  check(via === at5, "12. only each control's last redraw counts, not how many came before it", [via, at5]);
  k.close();
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
