// The page for test-error-result-save.mjs: three cells run through the real WorkerKernel, a stand-in worker sending
// what src/notebook-session.ts sends for them (a print and an error's traceback marked with ename and evalue; a value's
// text marked result; a display() and a rich value marked result), in the real notebook component over the real journal
// store; then saved, exported, reloaded, reopened and saved again from the page. The same runs with the marks left
// out, for what is shown and the output hash; and the old hash (outOld), with the messages cut as they were before
// the marks: a print, two values in a row (exec of a loop compiled 'single') and a print, one message then.
import { W, N, H, IP, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const TB = 'Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\nValueError: bad\n';
const MESSAGES = [
  [{ stream: "stdout", text: "p\n" }, { stream: "stderr", text: TB, exception: { ename: "ValueError", evalue: "bad" }, mark: 1 }],
  [{ stream: "stdout", text: "2\n", result: true, mark: 2 }],
  [{ display: { "text/plain": "shown", "text/html": "<i>shown</i>" } }, { display: { "text/plain": "PLAIN", "text/html": "<b>value</b>" }, metadata: { "text/html": { isolated: true } }, result: true }],
  [{ stream: "stdout", text: "p\n" }, { stream: "stdout", text: "1\n", result: true, mark: 3, joins: true }, { stream: "stdout", text: "2\n", result: true, mark: 4, joins: true }, { stream: "stdout", text: "q\n", joins: true }],
  // (print('p', flush=True); 1+1: the run's own flush, a cut that stays)
  [{ stream: "stdout", text: "p\n" }, { stream: "stdout", text: "2\n", result: true, mark: 5 }],
];
// (unmarked, as the session cut them before: a value's text went on in the message it was written in)
const PLAIN = { 3: [{ stream: "stdout", text: "p\n1\n2\nq\n" }] };

async function session(w, hdb, Kit, marked) {
  const strip = (m) => { const { exception, result, mark, joins, ...rest } = m; return rest; };
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const i = Number(/cell(\d+)/.exec(m.code)?.[1] ?? 0);
    queueMicrotask(() => {
      w0.onmessage({ data: { id: m.id, start: true } });
      for (const x of marked ? MESSAGES[i] : PLAIN[i] ?? MESSAGES[i].map(strip)) w0.onmessage({ data: { id: m.id, ...x } });
      w0.onmessage({ data: { id: m.id, done: true, ms: 1, ...(i === 0 ? { error: true } : {}) } });
    });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  const hashes = [], old = [];
  k.on("run", (rec) => { hashes.push(rec.out); old.push(rec.outOld); });
  k.start();
  const id = crypto.randomUUID();
  const st = new Kit.JournalStore(w.main, hdb, id, { name: "errres", mode: "python", cells: MESSAGES.map((_, i) => ({ id: `c${i}`, code: `cell${i}` })) }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  for (const c of nb.cells()) { await nb.run(c); await sleep(10); }
  const shown = nb.cells().map((c) => c.out.innerHTML);
  return { k, st, nb, root, id, shown, hashes, old };
}

window.run = async () => {
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "error-result", mainName: "error-result-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const plain = await session(w, hdb, Kit, false);
  plain.nb.destroy(); await plain.st.release(); plain.k.close(); plain.root.remove();
  const s = await session(w, hdb, Kit, true);
  await s.nb.saved();
  const snap = s.nb.snapshot(), rec = await get(w.main, "notebooks", s.id);
  const exported = IP.fromFile("saved.ipynb", IP.toIpynb(snap));
  s.nb.destroy();
  await s.st.release();
  s.root.remove();
  let st = new Kit.JournalStore(w.main, hdb, s.id, null, H);
  const loaded = await st.load();
  // (opened again in a notebook: as loaded; then saved from what the page shows, not as loaded)
  const root = document.body.appendChild(document.createElement("div"));
  const nb2 = createNotebook(root, { kernel: s.k, reactive: false });
  await nb2.attach(st);
  const reopened = nb2.snapshot();
  for (const c of nb2.cells()) c.out.sbLoaded = null;
  const rebuilt = nb2.snapshot();
  // (a notebook saved by Jupyter, its error's traceback coloured: opened, and saved again from what the page shows,
  //  the traceback as loaded, its colour codes kept)
  const ANSI = { output_type: "error", ename: "ValueError", evalue: "bad", traceback: ["\x1b[31m---------\x1b[0m", "\x1b[31mValueError\x1b[0m: bad"] };
  const cst = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "ansi", mode: "python", cells: [{ id: "a0", code: "raise ValueError('bad')", outputs: [ANSI] }] }, H);
  const croot = document.body.appendChild(document.createElement("div"));
  const nb3 = createNotebook(croot, { kernel: s.k, reactive: false });
  await nb3.attach(cst);
  for (const c of nb3.cells()) c.out.sbLoaded = null;
  const coloured = { want: ANSI, got: nb3.snapshot().cells[0]?.outputs ?? [], shown: nb3.cells()[0]?.out.textContent };
  nb3.destroy(); await cst.release(); croot.remove();
  nb2.destroy();
  await st.release();
  root.remove();
  s.k.close();
  w.close();
  hdb.close();
  const outs = (doc) => doc.cells.map((c) => c.outputs ?? []);
  return { shown: s.shown, shownPlain: plain.shown, hashes: s.hashes, plainHashes: plain.hashes, old: s.old, plainOld: plain.old, coloured, snapshot: outs(snap), saved: outs(rec), exported: outs(exported), reloaded: outs(loaded), reopened: outs(reopened), rebuilt: outs(rebuilt) };
};
window.ready = true;
