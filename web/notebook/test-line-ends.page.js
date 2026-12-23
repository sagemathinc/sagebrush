// The page for test-line-ends.mjs: {case: {want, got}}.
import { W, N, H, IP, M, createNotebook, WorkerKernel } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f) => { for (let i = 0; i < 200; i++) { if (await f()) return true; await sleep(20); } return false; };
const J = JSON.stringify;
const text = (r) => r.map((c) => [c.id, c.code]);
// (the texts a download of `doc` has)
const file = (doc) => JSON.parse(IP.toIpynb({ mode: "python", ...doc })).cells.map((c) => [c.id, c.source.join("")]);
const lf = (rows) => rows.map(([id, t]) => [id, t.replace(/\r\n?/g, "\n")]);

window.run = async () => {
  const out = {}, put = (name, want, got) => { out[name] = { want, got }; };
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  const w = await W.Workspace.open({ name: "line-ends", mainName: "line-ends-main" });
  const ipynb = (ends) => J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [
    { id: "code", cell_type: "code", metadata: { tags: ["t"] }, execution_count: 1, outputs: [{ output_type: "stream", name: "stdout", text: ["1\n"] }], source: ["x = 1\r\n", "x"] },
    { id: "md", cell_type: "markdown", metadata: {}, source: ["a\r\n", "\r\n", "b"] },
    { id: "raw", cell_type: "raw", metadata: {}, source: ["p\rq\r\n"] },
    { id: "cr", cell_type: "raw", metadata: {}, source: ["\r"] },
    { id: "plain", cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["y\n", "z"] },
  ].map((c) => ({ ...c, source: ends(c.source) })) });
  const doc = IP.fromFile("a.ipynb", ipynb((s) => s)), plain = IP.fromFile("a.ipynb", ipynb((s) => s.map((l) => l.replace(/\r\n?/g, "\n"))));
  const given = [["code", "x = 1\r\nx"], ["md", "a\r\n\r\nb"], ["raw", "p\rq\r\n"], ["cr", "\r"], ["plain", "y\nz"]];
  const change = (o, gone = []) => given.filter(([id]) => !gone.includes(id)).map(([id, t]) => [id, o[id] ?? t]);
  put("read: each cell's text with \\n, as an editor has it", lf(given), text(doc.cells));
  put("...and in a download as it was", given, file(doc));
  put("the scripts exported: as from a file with \\n", [IP.toScript(plain), M.toMarimo(plain)], [IP.toScript(doc), M.toMarimo(doc)]);

  // the notebook in a page, and another copy of it (a tab, another window), both saving into the workspace's own store
  const host = document.body.appendChild(document.createElement("div"));
  const page = async (cells = doc.cells) => {
    const id = crypto.randomUUID(), st = new W.IdbStore(w.main, id, { name: "a", mode: "python", cells: structuredClone(cells) }), theirs = new W.IdbStore(w.main, id);
    // (the merge of a cell changed on both sides, as the journal's store has it)
    st.mergeText = H.mergeTextAt;
    const nb = createNotebook(host.appendChild(document.createElement("div")), { kernel: k, reactive: false });
    await nb.attach(st);
    const t = {
      nb, cell: (id) => nb.cells().find((c) => c.id === id),
      type: (id, s) => { const c = t.cell(id); c.ta.value = s; c.ta.dispatchEvent(new Event("input")); },
      stored: () => theirs.loadRecord(),
      saved: async () => { await sleep(0); await nb.flush(); await nb.saved(); return file(await theirs.loadRecord()); },
      // (a change made there: written over the stored record, which tells this page)
      there: async (f) => { const { rev, ...rec } = await theirs.loadRecord(), r = await theirs.save({ ...rec, cells: f(rec.cells), baseRev: rev }); if (!r?.rev) throw new Error(J(r)); await sleep(20); },
      close: () => { nb.destroy(); },
    };
    return t;
  };
  const set = (id, o) => (cells) => cells.map((c) => (c.id === id ? { ...c, ...o } : c));
  {
    const t = await page();
    put("opened: shown with \\n", lf(given), text(t.nb.snapshot().cells));
    t.type("plain", "y\nz2");
    put("another cell edited: the saved notebook's file has the others' line ends", change({ plain: "y\nz2" }), await t.saved());
    await t.nb.run(t.cell("code"));
    put("a cell run: its text the same, saved", change({ plain: "y\nz2" }), await t.saved());
    put("...and not shown as edited", false, t.cell("code").el.classList.contains("edited"));
    t.type("md", "a\n\nbc");
    put("a cell edited: its line ends the page's, only its", change({ plain: "y\nz2", md: "a\n\nbc" }), await t.saved());
    t.type("md", "a\n\nb");
    put("the edit taken back: its text as it was", change({ plain: "y\nz2" }), await t.saved());
    // (another copy's changes, each in the stored record before and after this page saves again)
    await t.there(set("raw", { code: "p\nQ\n" }));
    t.type("plain", "y\nz3");
    put("changed in another copy: its text, the others as they were", change({ plain: "y\nz3", raw: "p\nQ\n" }), await t.saved());
    const [other] = IP.fromFile("b.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "raw", cell_type: "raw", metadata: {}, source: ["P\rQ\r\n"] }] })).cells;
    await t.there(set("raw", other));
    t.type("plain", "y\nz4");
    put("...from a file with line ends of its own: those", change({ plain: "y\nz4", raw: "P\rQ\r\n" }), await t.saved());
    await t.there((cells) => cells.filter((c) => c.id !== "cr"));
    t.type("plain", "y\nz5");
    put("a cell deleted in another copy, not changed here: deleted", change({ plain: "y\nz5", raw: "P\rQ\r\n" }, ["cr"]), await t.saved());
    t.type("md", "a\n\nb here");
    await t.there(set("md", { code: "there a\n\nb" }));
    put("changed in both: merged, nothing doubled or lost, saved", change({ plain: "y\nz5", raw: "P\rQ\r\n", md: "there a\n\nb here" }, ["cr"]), await t.saved());
    put("...and shown", "there a\n\nb here", t.cell("md").ta.value);
    t.close();
  }
  {
    // (an agent's edit here with \r\n, and another copy's of the same line)
    const t = await page([{ id: "code", code: "a\nb", metadata: { sagebrush: { source: ["a\r\nb"] } } }]);
    put("(one cell)", [["code", "a\r\nb"]], await t.saved());
    await t.nb.applyEdits({ set: [{ id: "code", code: "A\r\nB" }] }, { run: false });
    await t.there(set("code", { code: "A\nb" }));
    put("an agent's edit and another copy's: merged, with \\n", [["code", "A\nB"]], await t.saved());
    t.close();
  }
  {
    // (typed in the Markdown block editor, and undone there: not a change, so the other copy's deletion stands)
    const t = await page(), c = t.cell("md");
    await t.saved();
    c.md.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    put("the block editor opens", true, await until(() => { if (!c.blocks) return false; if (!c.blocks.field) c.blocks.activate(1, 1); return !!c.blocks.field; }));
    const f = c.blocks.field;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
    document.execCommand("insertText", false, "z");
    put("...typed there", "az\n\nb", c.ta.value);
    document.execCommand("undo");
    put("...and undone: its text as it was", ["a\n\nb", given], [c.ta.value, file(t.nb.snapshot())]);
    await t.there((cells) => cells.filter((x) => x.id !== "md"));
    put("deleted in another copy: it stays deleted", change({}, ["md"]), await t.saved());
    t.close();
  }
  // the journal's store: saved, and opened again from it
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  await w.activateJournal();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const st = new Kit.JournalStore(w.main, await W.openHistoryDb(), crypto.randomUUID(), { name: "a", mode: "python", cells: doc.cells }, H);
  const nb = createNotebook(host.appendChild(document.createElement("div")), { kernel: k, reactive: false });
  await nb.attach(st);
  const p = nb.cells().find((c) => c.id === "plain");
  p.ta.value = "y\nz2";
  p.ta.dispatchEvent(new Event("input"));
  await nb.flush();
  await nb.saved();
  nb.destroy();
  await st.release();
  const again = new Kit.JournalStore(w.main, await W.openHistoryDb(), st.id, null, H);
  const nb2 = createNotebook(host.appendChild(document.createElement("div")), { reactive: false });
  await nb2.attach(again);
  put("with the journal, saved and opened again: every line end", change({ plain: "y\nz2" }), file(nb2.snapshot()));
  put("...its history's texts with \\n", [], again.history.versions().flatMap((_, i) => again.history.docAt(again.history.versions()[i].time)?.cells ?? []).filter((c) => /\r/.test(c.code)));
  nb2.destroy();
  await again.release();
  return out;
};
window.ready = true;
