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
  // A file writer may break text into lines and streams into messages. Arrays in JSON
  // and the lines of a traceback are values in their own right.
  const key = (...outputs) => nb.resultKey({ outputs });
  const marks = {};
  for (const mime of ["text/plain", "text/html", "text/latex", "image/svg+xml"]) {
    const value = (text) => ({ output_type: "execute_result", data: { [mime]: text }, metadata: {} });
    marks[mime] = key(value("a\nb")) === key(value(["a\n", "b"])) && key(value("a\nb")) !== key(value(["a", "b"]));
  }
  for (const mime of ["application/json", "application/vnd.test+json"]) {
    const value = (items) => ({ output_type: "display_data", data: { [mime]: items, "text/plain": "same" }, metadata: {} });
    const original = key(value(["a", "b"]));
    const written = { output_type: "display_data", data: { "text/plain": ["same"], [mime]: ["a", "b"] } };
    marks[mime] = original === key(written) && original !== key(value(["ab"])) && original !== key(value("ab"));
  }
  const stream = (text, name = "stdout") => ({ output_type: "stream", name, text });
  marks.stream = key(stream("ab")) === key(stream("a"), { ...stream(["b"]), metadata: {} }) && key(stream("ab")) !== key(stream("a"), stream("b", "stderr"));
  const error = { output_type: "error", ename: "ValueError", evalue: "bad", traceback: ["a", "b"] };
  marks.error = key(error) === key({ ...error, metadata: {}, id: "new", transient: { display_id: "d" } }) &&
    key(error) !== key({ ...error, traceback: ["ab"] }) && key(error) !== key({ ...error, evalue: "worse" });
  const picture = { output_type: "execute_result", data: { "image/png": "abc" }, execution_count: 1, metadata: {} };
  marks.metadata = key(picture) === key({ ...picture, execution_count: 4, metadata: undefined }) &&
    key(picture) !== key({ ...picture, data: { "image/png": "def" } }) &&
    key(picture) !== key({ ...picture, metadata: { "image/png": { width: 42 } } });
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
  return { html: HTML, marks, shown, snapshot: outs(snap), saved: outs(rec), exported: outs(exported), reloaded: outs(loaded) };
};
// (3D scenes, Codex review of the above: a scene saved as its JSON object still reaches the viewer on reload, and one
//  over 8 MB is still left out, measured as the text it came as; the viewer a stand-in counting its mounts)
window.runScenes = async () => {
  const SVG = "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><rect width='10' height='10'/></svg>";
  const SCENE = "application/vnd.sagebrush.scene3d+json";
  const scenes = [0, 8000001].map((n) => ({ "image/svg+xml": SVG, [SCENE]: JSON.stringify({ objects: [], padding: "x".repeat(n) }), "text/plain": "a scene" }));
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const i = Number(/scene(\d+)/.exec(m.code)?.[1] ?? 0);
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, display: scenes[i], metadata: {} } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  const w = await W.Workspace.open({ name: "rich-scenes", mainName: "rich-scenes-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const id = crypto.randomUUID();
  let st = new Kit.JournalStore(w.main, hdb, id, { name: "scenes", mode: "python", cells: scenes.map((_, i) => ({ id: `s${i}`, code: `scene${i}` })) }, H);
  let root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  for (const c of nb.cells()) { await nb.run(c); await sleep(20); }
  for (let end = Date.now() + 3000; Date.now() < end && (window.sceneMounts ?? 0) < 2;) await sleep(20);
  const ranMounts = window.sceneMounts ?? 0;
  await nb.saved();
  const snap = nb.snapshot(), rec = await get(w.main, "notebooks", id);
  const exported = IP.fromFile("saved.ipynb", IP.toIpynb(snap));
  nb.destroy();
  await st.release();
  root.remove();
  // (opened again: the saved scene shown in the viewer; then a run of another cell, so the outputs are saved from the
  //  page again, not as loaded)
  st = new Kit.JournalStore(w.main, hdb, id, null, H);
  root = document.body.appendChild(document.createElement("div"));
  const nb2 = createNotebook(root, { kernel: k, reactive: false });
  await nb2.attach(st);
  for (let end = Date.now() + 3000; Date.now() < end && (window.sceneMounts ?? 0) < ranMounts + 1;) await sleep(20);
  await sleep(200);
  const reloadMounts = (window.sceneMounts ?? 0) - ranMounts;
  const reopened = nb2.snapshot();
  nb2.cells()[0].out.sbLoaded = null;
  const rebuilt = nb2.snapshot();
  nb2.destroy();
  await st.release();
  root.remove();
  k.close();
  w.close();
  hdb.close();
  const outs = (doc) => doc.cells.map((c) => c.outputs ?? []);
  return { scenes, ranMounts, reloadMounts, snapshot: outs(snap), saved: outs(rec), exported: outs(exported), reopened: outs(reopened), rebuilt: outs(rebuilt) };
};
window.ready = true;
