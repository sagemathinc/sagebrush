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
  // (a host's output: marked in its cell's metadata (sagebrush.hostOutputs, which only the page writes), never in the
  //  output's own metadata, which is saved exactly as it came; loaded with this browser's interpreter)
  const hostDoc = (metadata, cellMeta) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "", ...(cellMeta ? { metadata: cellMeta } : {}), outputs: [{ output_type: "display_data", data: { "text/html": '<b id="hostmark">h</b>', "text/plain": "h" }, metadata }] }] });
  const root2 = document.body.appendChild(document.createElement("div"));
  const nb2 = createNotebook(root2, { kernel: k, reactive: false });
  const look = () => { nb2.cells()[0].out.sbLoaded = null; const c = nb2.snapshot().cells[0]; return { inline: root2.querySelectorAll(".html-out").length, hosts: root2.querySelectorAll("sb-host-output").length, mark: !!document.getElementById("hostmark"), md: c.outputs[0].metadata, cellMd: c.metadata ?? null }; };
  const at = async (metadata, cellMeta) => { nb2.load(hostDoc(metadata, cellMeta)); await sleep(50); return look(); };
  // (an unmarked cell whose output carries a "sagebrush.host" key of its own: drawn as on master, its metadata as it came)
  const plainFalse = await at({ "sagebrush.host": false, tags: ["review"] });
  // (a cell a remote kernel ran: isolated, whatever its outputs' own metadata says)
  const marked = await at({ sagebrush: "run-42", "sagebrush.host": "batch-a", tags: ["review"] }, { sagebrush: { hostOutputs: true }, tags: ["c"] });
  // (only exactly true marks a cell)
  const notTrue = await at({}, { sagebrush: { hostOutputs: "yes" } });
  nb2.destroy?.();
  root2.remove();
  k.close();
  root.remove();
  w.close();
  hdb.close();
  const outs = (doc) => doc.cells.map((c) => c.outputs ?? []);
  return { html: HTML, shown, snapshot: outs(snap), saved: outs(rec), exported: outs(exported), reloaded: outs(loaded), plainFalse, marked, notTrue };
};
window.ready = true;
