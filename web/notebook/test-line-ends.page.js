// The page for test-line-ends.mjs: {case: {want, got}}.
import { W, N, H, IP, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (r) => r.map((c) => [c.id, c.code]);

window.run = async () => {
  const out = {}, put = (name, want, got) => { out[name] = { want, got }; };
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "line-ends", mainName: "line-ends-main" });
  await w.activateJournal();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const file = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [
    { id: "code", cell_type: "code", metadata: {}, execution_count: 1, outputs: [{ output_type: "stream", name: "stdout", text: ["1\n"] }], source: ["x = 1\r\n", "x"] },
    { id: "md", cell_type: "markdown", metadata: {}, source: ["a\r\n", "\r\n", "b"] },
    { id: "raw", cell_type: "raw", metadata: {}, source: ["p\rq\r\n"] },
    { id: "cr", cell_type: "raw", metadata: {}, source: ["\r"] },
    { id: "plain", cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["y\n", "z"] },
  ] });
  const doc = IP.fromFile("a.ipynb", file);
  const given = [["code", "x = 1\r\nx"], ["md", "a\r\n\r\nb"], ["raw", "p\rq\r\n"], ["cr", "\r"], ["plain", "y\nz"]];
  const change = (o) => given.map(([id, t]) => [id, o[id] ?? t]);
  const st = new Kit.JournalStore(w.main, await W.openHistoryDb(), crypto.randomUUID(), { name: "a", mode: "python", cells: doc.cells }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  const cell = (id) => nb.cells().find((c) => c.id === id), now = () => text(nb.snapshot().cells);
  const type = (id, t) => { const c = cell(id); c.ta.value = t; c.ta.dispatchEvent(new Event("input")); };
  const saved = async () => { await nb.flush(); await nb.saved(); return text((await st.loadRecord()).cells); };
  put("opened: every cell's text as it was", given, now());
  put("...and in the download", JSON.parse(file).cells.map((c) => c.source.join("")), JSON.parse(IP.toIpynb({ ...nb.snapshot(), mode: "python" })).cells.map((c) => c.source.join("")));
  type("plain", "y\nz2");
  put("another cell edited: the saved notebook keeps the others' line ends", change({ plain: "y\nz2" }), await saved());
  await nb.run(cell("code"));
  put("a cell run: its text the same, saved", change({ plain: "y\nz2" }), await saved());
  put("...and not shown as edited", false, cell("code").el.classList.contains("edited"));
  type("md", "a\n\nbc");
  put("a cell edited: its line ends the page's, only its", change({ plain: "y\nz2", md: "a\n\nbc" }), now());
  type("md", "a\n\nb");
  put("the edit taken back: its text as it was", change({ plain: "y\nz2" }), now());
  await saved();
  // (another copy's changes)
  const remote = (o) => { const s = nb.snapshot(); return { ...s, cells: s.cells.map((c) => ({ ...c, code: o[c.id] ?? c.code })) }; };
  nb.applyRemote(remote({ raw: "p\rQ\r\n" }));
  put("another copy's change: its text exactly, the others as they were", change({ plain: "y\nz2", raw: "p\rQ\r\n" }), now());
  await saved();
  const gone = nb.snapshot();
  nb.applyRemote({ ...gone, cells: gone.cells.filter((c) => c.id !== "cr") });
  put("a cell deleted in another copy, not changed here: deleted here", change({ plain: "y\nz2", raw: "p\rQ\r\n" }).filter(([id]) => id !== "cr"), now());
  await saved();
  type("md", "a\n\nb here");
  nb.applyRemote(remote({ md: "there a\r\n\r\nb" }));
  put("changed in both: merged, nothing doubled or lost", "there a\n\nb here", now().find(([id]) => id === "md")[1]);
  await saved();
  await nb.applyEdits({ set: [{ id: "code", code: "x = 2\r\nx" }] }, { run: false });
  put("an agent's edit: its text exactly", "x = 2\r\nx", now()[0][1]);
  const last = now();
  put("saved", last, await saved());
  nb.destroy();
  await st.release();
  // (opened again from the store)
  const again = new Kit.JournalStore(w.main, await W.openHistoryDb(), st.id, null, H), root2 = document.body.appendChild(document.createElement("div"));
  const nb2 = createNotebook(root2, { reactive: false });
  await nb2.attach(again);
  put("opened again: the same", last, text(nb2.snapshot().cells));
  nb2.destroy();
  await again.release();
  return out;
};
window.ready = true;
