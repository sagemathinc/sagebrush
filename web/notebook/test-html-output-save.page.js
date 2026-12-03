// The page for test-html-output-save.mjs: cells run through the real WorkerKernel (a stand-in worker that publishes an
// HTML display) in the real notebook component over the real journal store; then saved, exported and reloaded.
import { W, N, H, IP, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

window.run = async () => {
  // (each run shows the display its code names: {"html": i} -> HTML[i])
  const HTML = [
    { "text/html": "<b>KEEP</b>", "text/plain": "<IPython.core.display.HTML object>" },
    { "text/html": "<table><tr><th>α</th><th>β</th></tr><tr><td>Ω 1</td><td>✓ 2</td></tr></table>", "text/plain": "  α  β\n  Ω 1 ✓ 2" },
  ];
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const i = Number(/html(\d+)/.exec(m.code)?.[1] ?? 0);
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, display: HTML[i] } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "html-save", mainName: "html-save-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const id = crypto.randomUUID();
  let st = new Kit.JournalStore(w.main, hdb, id, { name: "html", mode: "python", cells: HTML.map((_, i) => ({ id: `c${i}`, code: `html${i}` })) }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  const shown = [];
  for (let i = 0; i < HTML.length; i++) { await nb.run(nb.cells()[i]); await sleep(20); shown.push(nb.cells()[i].out.textContent); }
  await nb.saved();
  const snap = nb.snapshot(), rec = await get(w.main, "notebooks", id);
  const exported = IP.fromFile("saved.ipynb", IP.toIpynb(snap));
  nb.destroy();
  await st.release();
  st = new Kit.JournalStore(w.main, hdb, id, null, H);
  const loaded = await st.load();
  await st.release();
  k.close();
  root.remove();
  w.close();
  hdb.close();
  const outs = (doc) => doc.cells.map((c) => c.outputs ?? []);
  return { html: HTML, shown, snapshot: outs(snap), saved: outs(rec), exported: outs(exported), reloaded: outs(loaded) };
};
window.ready = true;
