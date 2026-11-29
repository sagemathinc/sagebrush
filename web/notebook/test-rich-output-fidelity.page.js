// The page for test-rich-output-fidelity.mjs: cells run through the real WorkerKernel (a stand-in worker that publishes
// one rich display per cell, with its metadata) in the real notebook component over the real journal store; then saved,
// exported and reloaded.
import { W, N, H, IP, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

window.run = async () => {
  // (each run shows the display its code names: {"html": i} -> SHOWN[i], with its metadata)
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const extra = { "application/vnd.test+json": JSON.stringify({ keep: [1, null, true] }) };
  const HTML = [
    [{ "image/svg+xml": "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><rect width='10' height='10'/></svg>", "text/plain": "a picture", ...extra }, { custom: "KEEP" }],
    [{ "image/png": PNG, "text/plain": "a dot", ...extra }, { "image/png": { width: 4, height: 4 }, custom: "KEEP" }],
    [{ "text/markdown": "**bold**", "text/plain": "bold", ...extra }, { custom: "KEEP" }],
    [{ "text/latex": "$$x^2$$", "text/plain": "x^2", "application/vnd.sagebrush.typeset": "1", ...extra }, { custom: "KEEP" }],
    [{ "text/html": "<b>KEEP</b>", "text/plain": "html", ...extra }, { custom: "KEEP" }],
    [{ "application/json": JSON.stringify({ a: [1, null] }), "text/plain": "{'a': [1, None]}" }, { custom: "KEEP" }],
  ];
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const i = Number(/html(\d+)/.exec(m.code)?.[1] ?? 0);
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, display: HTML[i][0], metadata: HTML[i][1] } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "rich-save", mainName: "rich-save-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const id = crypto.randomUUID();
  let st = new Kit.JournalStore(w.main, hdb, id, { name: "rich", mode: "python", cells: HTML.map((_, i) => ({ id: `c${i}`, code: `html${i}` })) }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  const shown = [];
  for (let i = 0; i < HTML.length; i++) { await nb.run(nb.cells()[i]); await sleep(20); shown.push(nb.cells()[i].out.innerHTML); }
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
