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
    put("the edit taken back: the file's text was forgotten with the edit, so \\n", change({ plain: "y\nz2", md: "a\n\nb" }), await t.saved());
    // (another copy's changes, each in the stored record before and after this page saves again)
    await t.there(set("raw", { code: "p\nQ\n" }));
    t.type("plain", "y\nz3");
    put("changed in another copy: its text, the others as they were", change({ plain: "y\nz3", md: "a\n\nb", raw: "p\nQ\n" }), await t.saved());
    const [other] = IP.fromFile("b.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "raw", cell_type: "raw", metadata: {}, source: ["P\rQ\r\n"] }] })).cells;
    await t.there(set("raw", other));
    t.type("plain", "y\nz4");
    put("...from a file with line ends of its own: those", change({ plain: "y\nz4", md: "a\n\nb", raw: "P\rQ\r\n" }), await t.saved());
    await t.there((cells) => cells.filter((c) => c.id !== "cr"));
    t.type("plain", "y\nz5");
    put("a cell deleted in another copy, not changed here: deleted", change({ plain: "y\nz5", md: "a\n\nb", raw: "P\rQ\r\n" }, ["cr"]), await t.saved());
    t.type("md", "a\n\nb here");
    await t.there(set("md", { code: "there a\n\nb" }));
    put("changed in both: merged, nothing doubled or lost, saved", change({ plain: "y\nz5", raw: "P\rQ\r\n", md: "there a\n\nb here" }, ["cr"]), await t.saved());
    put("...and shown", "there a\n\nb here", t.cell("md").ta.value);
    t.close();
  }
  {
    // (an agent's edit here with \r\n, and another copy's of the same line)
    const t = await page([{ id: "code", code: "a\nb", metadata: { sagebrush_source: ["a\r\nb"] } }]);
    put("(one cell)", [["code", "a\r\nb"]], await t.saved());
    await t.nb.applyEdits({ set: [{ id: "code", code: "A\r\nB" }] }, { run: false });
    await t.there(set("code", { code: "A\nb" }));
    put("an agent's edit and another copy's: merged, with \\n", [["code", "A\nB"]], await t.saved());
    t.close();
  }
  // a setting of the cell changed here, its text in another copy: both kept (the note of the line ends goes with the text,
  // which is no change of the metadata there); and the other way round
  for (const ends of ["\r\n", "\n"]) for (const on of [true, false]) {
    const own = on ? {} : { manual: true }, name = `${J(ends)}, "Run only by hand" ${on ? "set" : "cleared"}`;
    const cells = () => IP.fromFile("m.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [
      { id: "c", cell_type: "code", metadata: { tags: ["t"], ...(on ? {} : { sagebrush: own }) }, execution_count: null, outputs: [], source: [`x=1${ends}`, "x"] },
    ] })).cells;
    const want = on ? { tags: ["t"], sagebrush: { manual: true } } : { tags: ["t"] };
    const got = async (t) => { await t.saved(); return JSON.parse(IP.toIpynb({ mode: "python", ...(await t.stored()) })).cells.map((c) => [c.source.join(""), c.metadata]); };
    const drop = (md) => { const { sagebrush_source: _s, ...rest } = md; return rest; };
    {
      const t = await page(cells());
      await t.saved();
      t.nb.setManual(t.cell("c"), on);
      await t.there((cs) => cs.map((c) => ({ ...c, code: "x=2\nx", metadata: drop(c.metadata) })));
      put(`${name} here, the text changed in another copy: both`, [["x=2\nx", want]], await got(t));
      t.close();
    }
    {
      const t = await page(cells());
      await t.saved();
      t.type("c", "x=3\nx");
      await t.there((cs) => cs.map((c) => ({ ...c, metadata: { ...drop(c.metadata), ...(on ? { sagebrush: { manual: true } } : {}), ...(c.metadata.sagebrush_source ? { sagebrush_source: c.metadata.sagebrush_source } : {}) } })).map((c) => { if (!on) delete c.metadata.sagebrush; return c; }));
      put(`${name} in another copy, the text changed here: both`, [["x=3\nx", want]], await got(t));
      t.close();
    }
    {
      const t = await page(cells());
      await t.saved();
      t.nb.setManual(t.cell("c"), on);
      await t.there((cs) => cs.map((c) => ({ ...c, outputs: [{ output_type: "stream", name: "stdout", text: "1\n" }] })));
      put(`${name} here, new outputs in another copy: the text as its file has it`, [[`x=1${ends}x`, want]], await got(t));
      t.close();
    }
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
    put("...and undone: its text as it was, with \\n", ["a\n\nb", change({ md: "a\n\nb" })], [c.ta.value, file(t.nb.snapshot())]);
    await t.there((cells) => cells.filter((x) => x.id !== "md"));
    put("deleted in another copy: it stays deleted", change({}, ["md"]), await t.saved());
    t.close();
  }
  // a text replaced is nowhere in what is stored or shared, its file's own line ends or not
  const SECRET = "DRAFT ONLY", has = (v) => J(v).includes(SECRET);
  const secret = () => IP.fromFile("s.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [
    { id: "s", cell_type: "code", metadata: { tags: ["t"] }, execution_count: null, outputs: [], source: [`# ${SECRET}\r\n`, "x = 1"] },
    { id: "o", cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["y"] },
  ] })).cells;
  // (every row of a database, as text)
  const rows = async (db) => J(await Promise.all([...db.objectStoreNames].map((s) => new Promise((ok, no) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }))));
  {
    const t = await page(secret());
    t.type("o", "y1");
    await t.saved();
    put("(stored with the text it has)", true, has(await rows(w.main)));
    t.type("s", "x = 2");
    put("replaced: gone from the notebook at once, the cell's other metadata kept", [false, { tags: ["t"] }], [has(t.nb.snapshot()), t.nb.snapshot().cells[0].metadata]);
    await t.saved();
    put("...and from the stored record", false, has(await t.stored()));
    t.close();
    // (an older page's: the text changed, the note left; opened here, and arriving from there)
    const stale = [{ id: "s", type: "code", code: "x = 3", metadata: { tags: ["t"], sagebrush_source: [`# ${SECRET}\r\nx = 1`] } }, { id: "o", type: "code", code: "y" }];
    const raw = (rec) => new Promise((ok, no) => { const tx = w.main.transaction("notebooks", "readwrite"); tx.objectStore("notebooks").put(rec); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    const old = crypto.randomUUID(), theirs = new W.IdbStore(w.main, old);
    await theirs.save({ name: "a", mode: "python", cells: [{ id: "s", type: "code", code: "x = 3" }] });
    await raw({ ...(await theirs.loadRecord()), cells: stale });
    const nb = createNotebook(host.appendChild(document.createElement("div")), { kernel: k, reactive: false });
    await nb.attach(new W.IdbStore(w.main, old, null));
    put("an older page's record opened: not shown", false, has(nb.snapshot()));
    put("...and not left stored", true, await until(async () => !has(await theirs.loadRecord())));
    await nb.saved();
    const rec = await theirs.loadRecord(), next = { ...rec, rev: rec.rev + 1, cells: stale.map((c) => (c.id === "s" ? { ...c, code: "x = 4" } : c)) };
    await raw(next);
    nb.applyRemote(next);
    put("an older page's change arriving: taken, without it", ["x = 4", false], [nb.snapshot().cells[0].code, has(nb.snapshot())]);
    put("...nor left stored then", true, await until(async () => !has(await theirs.loadRecord())));
    await nb.saved();
    const same = await theirs.loadRecord();
    same.rev++;
    same.cells = same.cells.map((c) => (c.id === "s" ? { ...c, metadata: stale[0].metadata } : c));
    same.cells.push({ ...stale[0], id: "new" });
    await raw(same);
    nb.applyRemote(same);
    put("...nor when only the note arrives, the text the same, and a new cell with one", [false, true], [has(nb.snapshot()), await until(async () => !has(await theirs.loadRecord()))]);
    nb.destroy();
    // (written with it by anyone: a store's save, the workspace's)
    const by = new W.IdbStore(w.main, crypto.randomUUID());
    await by.save({ name: "a", mode: "python", cells: stale });
    put("a save given one: stored without it, the rest kept", [false, "x = 3", { tags: ["t"] }], [has(await by.loadRecord()), (await by.loadRecord()).cells[0].code, (await by.loadRecord()).cells[0].metadata]);
    await w.create("/s.ipynb", { content: { mode: "python", cells: stale } });
    await w.write("/s.ipynb", { mode: "python", cells: stale.map((c) => (c.id === "o" ? { ...c, code: "y2" } : c)) });
    put("the workspace's write given one: the same", [false, true], [has((await w.read("/s.ipynb")).content), J((await w.read("/s.ipynb")).content).includes("y2")]);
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
  {
    // (the workspace's write under the journal compares what it asked for with what is stored: so asked for without it)
    const cells = (y) => [{ id: "s", type: "code", code: "x = 3", metadata: { sagebrush_source: [`# ${SECRET}\r\nx = 1`] } }, { id: "o", type: "code", code: y }];
    await w.create("/j.ipynb", { content: { mode: "python", cells: cells("y") } });
    const r = await w.write("/j.ipynb", { mode: "python", cells: cells("y2") }).then((x) => typeof x.rev, String), c = J((await w.read("/j.ipynb")).content);
    put("...and with the journal: written, without it", ["number", false, true], [r, has(c), c.includes("y2")]);
  }
  // the whole of it: replaced, saved, the history cleared, another cell edited, shared with its history; and opened again
  {
    const hdb = await W.openHistoryDb(), id = crypto.randomUUID(), type = (nb, cell, s) => { const c = nb.cells().find((x) => x.id === cell); c.ta.value = s; c.ta.dispatchEvent(new Event("input")); };
    const open = async (doc) => {
      const st = new Kit.JournalStore(w.main, hdb, id, doc, H), nb = createNotebook(host.appendChild(document.createElement("div")), { kernel: k, reactive: false });
      await nb.attach(st);
      return { st, nb, save: async () => { await nb.flush(); await nb.saved(); }, bundle: async () => { const { cells, mode } = nb.snapshot(); return (await H.publishedBundle(st.history, { name: "a", mode, cells })).json; }, close: async () => { nb.destroy(); await st.release(); } };
    };
    const record = () => new W.IdbStore(w.main, id).loadRecord(), mine = async () => J(await record());
    const a = await open({ name: "a", mode: "python", cells: secret() });
    type(a.nb, "o", "y1");
    await a.save();
    put("(in the history while it is kept)", true, has(await a.bundle()));
    type(a.nb, "s", "x = 2");
    await a.save();
    await a.st.history.clear(a.nb.snapshot(), null);
    type(a.nb, "o", "y2");
    await a.save();
    const shared = await a.bundle();
    put("replaced, the history cleared, shared with it: nowhere in the bundle, the texts since in it", [false, true, true], [has(shared), shared.includes("x = 2"), shared.includes("y2")]);
    put("...nor stored", [false, false], [has(await mine()), has(await rows(hdb))]);
    await a.close();
    const b = await open(null);
    type(b.nb, "o", "y3");
    await b.save();
    put("...nor after closing and opening it again", [false, false, false], [has(await b.bundle()), has(await mine()), has(await rows(hdb))]);
    await b.close();
  }
  return out;
};
window.ready = true;
