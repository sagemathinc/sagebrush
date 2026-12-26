// The page for test-notebook-adopt.mjs: the real notebook component over the real journal store, no kernel runs.
import { W, N, H, IP, createNotebook, WorkerKernel, fakeSession, CocalcProjectStore, MemoryPatchStore } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const doc = (code) => ({ name: "adopt", mode: "python", cells: [{ id: "c1", type: "code", code }] });

window.run = async () => {
  const k = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "adopt", mainName: "adopt-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const make = async (name, code) => {
    const st = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name, mode: "python", cells: [{ id: "c1", code }] }, H);
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { kernel: k, reactive: false });
    await nb.attach(st);
    let changes = 0, dirty = 0;
    nb.on("change", () => changes++);
    nb.on("dirty", () => dirty++);
    const type = async (text) => { const c = nb.cells()[0]; c.ta.value = text; c.ta.dispatchEvent(new Event("input")); };
    const done = async () => { nb.destroy(); await st.release(); root.remove(); };
    return { nb, st, type, counts: () => ({ changes, dirty }), done };
  };
  const conflicts = (nb) => nb.cells().filter((c) => (c.metadata?.tags ?? []).includes("conflict")).length;
  const out = {};
  // (the reference: Reload done as a revert keeps the old base, so a later change from elsewhere conflicts)
  {
    const t = await make("revert", "x = 1");
    await t.type("x = 2"); await sleep(20);
    t.nb.applyRemote(doc("x = 3"), false); await sleep(20);
    t.nb.applyRemote(doc("x = 4"), true); await sleep(50);
    out.revert = { conflicts: conflicts(t.nb), text: t.nb.cells().map((c) => c.ta.value).join("|") };
    await t.done();
  }
  // (adopt: the disk's document as the base; a later change from elsewhere merges cleanly, with nothing to save)
  {
    const t = await make("adopt", "x = 1");
    await t.type("x = 2"); await sleep(20);
    t.nb.adopt(doc("x = 3")); await sleep(20);
    const before = t.counts().changes;
    t.nb.applyRemote(doc("x = 4"), true); await sleep(700);
    out.adopt = { conflicts: conflicts(t.nb), text: t.nb.cells()[0].ta.value, changes: t.counts().changes - before, total: t.counts().changes };
    await t.done();
  }
  // (typed then undone before the 500 ms save: "dirty", but no "change")
  {
    const t = await make("undo", "x = 1");
    await t.type("x = 12"); await sleep(50); await t.type("x = 1"); await sleep(700);
    out.undo = t.counts();
    await t.type("x = 5"); await sleep(700);
    out.edit = { changes: t.counts().changes };
    await t.done();
  }
  // The entry's own wiring, with the project and kernel answers supplied here.
  {
    const path = "lab.ipynb", root = document.body.appendChild(document.createElement("div"));
    const st = new CocalcProjectStore({ ...fakeSession({ files: { [path]: IP.toIpynb(doc("")) } }), path, writes: true });
    k.ask = async () => ({ prefix: "pri", matches: ["print"] });
    k.execute = (code, opts, sink) => {
      sink.start();
      sink.out('  File "cell", line 2\n', true, { exception: { ename: "ValueError" } });
      sink.done(1, { error: true });
    };
    const nb = createNotebook(root, { kernel: k, reactive: false });
    await nb.attach(st);
    const h = await new H.NotebookHistory(new MemoryPatchStore()).init();
    st.attachHistory(Promise.resolve(h), root);
    await st.historyReady;
    const cell = nb.cells()[0], ta = cell.ta;
    ta.focus();
    ta.value = "pri";
    ta.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "pri" }));
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    await sleep(20);
    await nb.applyEdits({ set: [{ id: "c1", code: "print!" }], insert: [{ id: "c2", code: "abc" }] }, { run: false, agent: "test" });
    await nb.applyEdits({ remove: ["c2"] }, { run: false, agent: "test" });
    await nb.run(cell);
    await st.recorder.seal();
    const rec = h.patches().find((p) => p.meta?.input).meta.rec;
    out.input = { untrusted: rec.untrusted, edits: rec.ev.filter(([, type]) => !["focus", "blur", "cursor"].includes(type)).map((e) => e.slice(1)) };
    st.close(); nb.destroy(); root.remove();
  }
  // (#16224 #14045 #16227: a Markdown block split and joined, and a cell copied and pasted, while the history still opens)
  {
    const path = "keys.ipynb", root = document.body.appendChild(document.createElement("div"));
    const cells = [{ id: "m1", type: "markdown", code: "abcXY" }, { id: "c1", type: "code", code: "x = 1" }];
    const st = new CocalcProjectStore({ ...fakeSession({ files: { [path]: IP.toIpynb({ name: "keys", mode: "python", cells }) } }), path, writes: true });
    const nb = createNotebook(root, { kernel: k, reactive: false });
    await nb.attach(st);
    let open;
    st.attachHistory(new Promise((r) => { open = r; }), root);
    const [md, code] = nb.cells(), key = (el, key) => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    key(md.el, "Enter"); await sleep(20);
    md.blocks.focus("end");
    key(md.blocks.field, "Enter");
    const split = md.ta.value;
    key(md.blocks.field, "Backspace");
    out.keys = { split, joined: md.ta.value };
    key(code.el, "c"); key(code.el, "v");
    out.keys.cells = nb.cells().map((c) => c.ta.value);
    out.keys.pasted = nb.cells()[2].id;
    const h = await new H.NotebookHistory(new MemoryPatchStore()).init();
    out.keys.early = [!!st.recorder, !!st.inputJournal];
    open(h); await sleep(20);
    await st.recorder.seal();
    out.keys.edits = h.patches().filter((p) => p.meta?.input).flatMap((p) => p.meta.rec.ev)
      .filter(([, type]) => !["focus", "blur", "cursor", "hidden", "visible"].includes(type)).map((e) => e.slice(1));
    st.close(); nb.destroy(); root.remove();
  }
  // (a revert's replace: one "change", with the replaced document)
  {
    const t = await make("replace", "x = 1");
    let last = null;
    t.nb.on("change", (d) => { last = d; });
    t.nb.replace(doc("x = 0")); await sleep(100);
    out.replace = { changes: t.counts().changes, text: last?.cells?.[0]?.code };
    await t.done();
  }
  // (#12690: attaching another document says "attached" with that store, even with no cell active, so no "active" event)
  {
    const t = await make("attached-a", "x = 1");
    const st2 = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "attached-b", mode: "python", cells: [{ id: "c1", code: "y = 2" }] }, H);
    const seen = [], actives = [];
    // (the notebook already shows the new store when "attached" fires: what reads nb.store then (the entry's shown()) sees it)
    t.nb.on("attached", (s) => seen.push(s === st2 && t.nb.store === st2));
    t.nb.on("active", (id) => actives.push(id));
    await t.nb.attach(st2);
    out.attached = { seen, actives: actives.length, text: t.nb.cells()[0]?.ta?.value };
    await st2.release();
    await t.done();
  }
  return out;
};
window.ready = true;
