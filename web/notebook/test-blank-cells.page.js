// The page for test-blank-cells.mjs: cells, some blank, run through the real WorkerKernel (a stand-in worker that
// answers each run with start and done, and records the code it was sent) in the real notebook component over the real
// journal store.
import { W, N, H, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  const sent = [];
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    sent.push(m.code);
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
  w.close();
  hdb.close();
  return { shown, saved, sent: sent.slice(0, 3), blankOut, blankSaved, allShown };
};
window.ready = true;
