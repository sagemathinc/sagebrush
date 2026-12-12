// The page for test-blank-cells.mjs: cells, some blank, run through the real WorkerKernel (a stand-in worker that
// answers each run with start and done, and records the code it was sent) in the real notebook component over the real
// journal store.
import { W, N, H, createNotebook, WorkerKernel, analyzeCell, analysisToWire } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  const sent = [], counts = [];
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    sent.push(m.code);
    counts.push(m.count ?? null);
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "blank-cells", mainName: "blank-cells-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const codes = ["1+1", "  \n\t ", "", "print('COUNT')", "# only a comment"];
  // (the empty cell had output, from an earlier run: it's cleared)
  const cells = codes.map((code, i) => ({ id: `c${i}`, code, ...(i === 2 ? { n: 9, outputs: [{ output_type: "stream", name: "stdout", text: "OLD\n" }] } : {}) }));
  const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "blank", mode: "python", cells }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  for (const c of nb.cells()) { await nb.run(c); await sleep(10); }
  const shown = nb.cells().map((c) => c.n.textContent);
  const snap = nb.snapshot();
  const saved = snap.cells.map((c) => c.n);
  const blankOut = nb.cells()[2].out.textContent, blankSaved = JSON.stringify(snap.cells[2].outputs);
  await nb.runAll();
  await sleep(20);
  const allShown = nb.cells().map((c) => c.n.textContent);
  nb.destroy();
  await st.release();
  root.remove();
  // (the reactive notebook: a cell that defined x cleared to blank and run still goes to the kernel, which forgets x)
  const rsent = [];
  const w1 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    rsent.push({ code: m.code, forget: m.forget ?? [] });
    queueMicrotask(() => { w1.onmessage({ data: { id: m.id, start: true } }); w1.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k1 = new WorkerKernel({ createWorker: () => w1 });
  k1.start();
  const st1 = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "blank-reactive", mode: "python", cells: [{ id: "x", code: "x = 1" }, { id: "y", code: "y = x + 1" }] }, H);
  const root1 = document.body.appendChild(document.createElement("div"));
  const nb1 = createNotebook(root1, { kernel: k1, reactive: true, analyzer: { analyze: async (code, mode) => {
    try {
      const a = analyzeCell(code, "c", { mode });
      return analysisToWire(a);
    } catch (e) { return { error: { kind: "syntax", message: String(e?.message ?? e) } }; }
  } } });
  await nb1.attach(st1);
  await nb1.runAll();
  await sleep(50);
  const before = rsent.length;
  nb1.setInput(nb1.cells()[0], "");
  await nb1.run(nb1.cells()[0]);
  await sleep(50);
  const reactive = rsent.slice(before);
  nb1.destroy();
  await st1.release();
  k1.close();
  root1.remove();
  // (a cell deleted while it runs: its run still counts, so the run queued behind it shows the number it was sent
  // with, a syntax error's Cell In[N]; each run here held until released)
  const held = [], dcounts = [];
  const w2 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    dcounts.push(m.count ?? null);
    held.push(() => { w2.onmessage({ data: { id: m.id, start: true } }); w2.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k2 = new WorkerKernel({ createWorker: () => w2 });
  k2.start();
  const st2 = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "blank-deleted", mode: "python", cells: [{ id: "a", code: "a = 1" }, { id: "b", code: "x = (1 2)" }] }, H);
  const root2 = document.body.appendChild(document.createElement("div"));
  const nb2 = createNotebook(root2, { kernel: k2, reactive: false });
  await nb2.attach(st2);
  const [ca, cb] = nb2.cells();
  const ra = nb2.run(ca), rb = nb2.run(cb);
  for (let i = 0; i < 100 && held.length < 2; i++) await sleep(10);
  nb2.applyRemote({ ...nb2.snapshot(), cells: nb2.snapshot().cells.filter((c) => c.id !== "a") }, false);
  await sleep(10);
  held.shift()();
  await ra;
  held.shift()();
  await rb;
  const deleted = { counts: dcounts, ids: nb2.cells().map((c) => c.id), shown: nb2.cells().map((c) => c.n.textContent) };
  nb2.destroy();
  await st2.release();
  k2.close();
  root2.remove();
  w.close();
  hdb.close();
  return { shown, saved, sent: sent.slice(0, 3), counts, deleted, blankOut, blankSaved, allShown, reactive, rall: rsent, rn: nb1.reactiveOn, rout: nb1.cells().map((c) => c.out.textContent) };
};
window.ready = true;
