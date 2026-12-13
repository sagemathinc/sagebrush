// The page for test-typeset-keeps-outputs.mjs: saved notebooks opened in the real notebook component over the real
// journal store (IndexedDB), with the real math module (KaTeX). After the math is typeset, with no edit and no run, the
// outputs are what was saved, in the snapshot, the saved record, the .ipynb export and a reload.
import { W, N, H, IP, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

window.run = async () => {
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "typeset-keeps", mainName: "typeset-keeps-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const cases = [
    ["LaTeX", { "text/latex": "$$x^2$$", "text/plain": "x^2", "application/vnd.sagebrush.typeset": "1", "application/json": { keep: "PAYLOAD" } }, true],
    ["Markdown math", { "text/markdown": "$x^2$", "text/plain": "x^2", "application/json": { keep: "PAYLOAD" } }, true],
    ["plain Markdown (control)", { "text/markdown": "ordinary prose", "text/plain": "prose", "application/json": { keep: "PAYLOAD" } }, false],
  ];
  const out = [];
  for (const [what, data, math] of cases) {
    const original = [{ output_type: "execute_result", execution_count: 7, data, metadata: { custom: "KEEP" } }];
    const id = crypto.randomUUID();
    const st = new Kit.JournalStore(w.main, hdb, id, { name: "math", mode: "python", cells: [{ id: "a", code: "2+2", n: 7, outputs: original }] }, H);
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { reactive: false });
    await nb.attach(st);
    // (typeset: KaTeX's own elements in place, then the autosave's half second and more)
    for (let end = Date.now() + 5000; math && Date.now() < end && !root.querySelector(".katex");) await sleep(20);
    const typeset = !!root.querySelector(".katex");
    await sleep(900);
    await nb.saved();
    const snap = nb.snapshot(), rec = await get(w.main, "notebooks", id);
    const exported = IP.fromFile("saved.ipynb", IP.toIpynb(snap)).cells[0].outputs;
    nb.destroy();
    await st.release();
    const fresh = new Kit.JournalStore(w.main, hdb, id, null, H);
    const reloaded = (await fresh.load()).cells[0].outputs;
    await fresh.release();
    root.remove();
    out.push({ what, math, typeset, original, snapshot: snap.cells[0].outputs, saved: rec.cells[0].outputs, exported, reloaded });
  }
  // (the in-place write the guard must still see: text added to a loaded stream's <pre>, as appendText adds it)
  {
    const original = [{ output_type: "stream", name: "stdout", text: "loaded\n" }];
    const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "stream", mode: "python", cells: [{ id: "s", code: "print(1)", outputs: original }] }, H);
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { reactive: false });
    await nb.attach(st);
    root.querySelector(".out pre")?.append("written later\n");
    const snap = nb.snapshot();
    nb.destroy();
    await st.release();
    root.remove();
    out.push({ what: "a loaded stream written to in place", stream: true, original, snapshot: snap.cells[0].outputs });
  }
  // (a loaded picture, then the cell run again, a stand-in worker drawing another: one output before and after, and no
  //  text, so only the guard's element check sees the change)
  {
    const pic = (t) => ({ "image/svg+xml": `<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><text>${t}</text></svg>`, "text/plain": t });
    const original = [{ output_type: "display_data", data: pic("OLD"), metadata: {} }];
    const w0 = { terminate() {}, postMessage(m) {
      if (m.code === undefined) return;
      queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, display: pic("NEW") } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
    } };
    const k = new WorkerKernel({ createWorker: () => w0 });
    k.start();
    const id = crypto.randomUUID();
    const st = new Kit.JournalStore(w.main, hdb, id, { name: "rerun", mode: "python", cells: [{ id: "p", code: "draw()", n: 1, outputs: original }] }, H);
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { kernel: k, reactive: false });
    await nb.attach(st);
    await nb.run(nb.cells()[0]);
    await sleep(20);
    await nb.saved();
    const snap = nb.snapshot(), rec = await get(w.main, "notebooks", id);
    nb.destroy();
    await st.release();
    const fresh = new Kit.JournalStore(w.main, hdb, id, null, H);
    const reloaded = (await fresh.load()).cells[0].outputs;
    await fresh.release();
    k.close();
    root.remove();
    out.push({ what: "a loaded picture redrawn by a run", rerun: true, snapshot: snap.cells[0].outputs, saved: rec.cells[0].outputs, reloaded });
  }
  w.close();
  hdb.close();
  return out;
};
window.ready = true;
