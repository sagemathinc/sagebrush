// The page for test-attachment-save.mjs: a notebook saved through the real journal store (IndexedDB), each edit changing
// only a Markdown cell's attachments, then released and loaded again by a new store.
import { W, N, H, createNotebook, WorkerKernel, browserLocation, fileTools } from "./all.js";

const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const svg = (fill) => btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="${fill}"/></svg>`);
const md = (att) => ({ id: "c", type: "markdown", code: "![x](attachment:x.svg) ![y](attachment:y.svg)", attachments: att });

window.run = async () => {
  // (the journal turns on only with a writer for each kind it holds)
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "attachment-save", mainName: "attachment-save-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const red = { "x.svg": { "image/svg+xml": svg("red") } };
  // (each: the attachments before, and after an edit that changes only them)
  const cases = [
    ["the bytes replaced in place", red, { "x.svg": { "image/svg+xml": svg("blue") } }],
    ["the MIME type changed", red, { "x.svg": { "image/png": svg("red") } }],
    ["a second attachment added, the first kept", red, { ...red, "y.svg": { "image/svg+xml": svg("green") } }],
    ["one of two removed, the other kept", { ...red, "y.svg": { "image/svg+xml": svg("green") } }, red],
    ["one replaced while the other stays", { ...red, "y.svg": { "image/svg+xml": svg("green") } }, { ...red, "y.svg": { "image/svg+xml": svg("blue") } }],
  ];
  const out = [];
  for (const [what, from, to] of cases) {
    const id = crypto.randomUUID();
    let st = new Kit.JournalStore(w.main, hdb, id, { name: "attachments", mode: "python", cells: [md(from)] }, H);
    await st.load();
    const before = await get(w.main, "notebooks", id);
    const answer = await st.save({ ...before, cells: [md(to)], baseRev: before.rev });
    const saved = await get(w.main, "notebooks", id);
    await st.release();
    st = new Kit.JournalStore(w.main, hdb, id, null, H);
    const reloaded = await st.load();
    await st.release();
    out.push({ what, answer: answer?.saved ?? answer, want: to, saved: saved.cells[0].attachments, reloaded: reloaded.cells[0].attachments });
  }
  // Establish the journal first, then seed the raw PNG directly while the editor is closed.
  const path = "/raw.ipynb", address = "browser:" + path;
  const doc = { name: "raw", mode: "python", cells: [
    { id: "intro", type: "markdown", code: "Intro" },
    { id: "methods", type: "markdown", code: "Methods" },
    { id: "raw", type: "raw", code: "See image.png", metadata: { tags: ["keep"] } },
  ] };
  const id = (await w.create(path, { content: doc })).ref;
  const store = () => new Kit.JournalStore(w.main, hdb, id, null, H);
  const seed = store();
  await seed.load();
  await seed.release();
  const blue = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC";
  doc.cells[2].attachments = { "image.png": { "image/png": blue } };
  await w.write(path, doc, { base: (await w.read(path)).rev });
  const kernel = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  kernel.start();
  const st = store();
  const nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
  await nb.attach(st);
  const stored = () => get(w.main, "notebooks", id);
  const before = await stored();
  const raw = { writer: st.writer, png: before.cells[2].attachments?.["image.png"]?.["image/png"] === blue, requests: 0 };
  const channel = new BroadcastChannel("sagebrush-nb-writer:" + id);
  channel.onmessage = ({ data }) => {
    if (data.t !== "write") return;
    raw.requests++;
    channel.postMessage({ t: "failed", req: data.req });
  };
  const location = browserLocation(w);
  const tools = fileTools({ locations: () => [location], author: () => ({ kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null }) });
  const read = await tools.call("read", { path: address });
  const view = read.text.split("\n").filter(l => /^\s+\d+\t/.test(l)).map(l => l.replace(/^\s+\d+\t/, "")).join("\n");
  const expected_revision = /\(revision (sha256:[0-9a-f]{16})\)/.exec(read.text)?.[1];
  const content = view.replace("Intro", "Heading").replace("Methods", "Analysis");
  for (const how of ["edit", "write"]) {
    const args = how === "edit" ? { old_string: view, new_string: content } : { content };
    const result = await tools.call(how, { path: address, expected_revision, ...args });
    raw[how] = { error: result.isError, text: result.text, unchanged: JSON.stringify(await stored()) === JSON.stringify(before) };
  }
  channel.close();
  nb.destroy();
  await st.release();
  // The same revision is still current. Without attributed history, closing
  // the editor makes the lossless direct store available again.
  if (!location.caps.history) {
    const retry = await tools.call("write", { path: address, expected_revision, content });
    const after = await stored();
    raw.retry = !retry.isError && after.cells[0].code === "Heading" && after.cells[1].code === "Analysis" &&
      after.cells[2].id === "raw" && after.cells[2].metadata?.tags?.[0] === "keep" && after.cells[2].attachments?.["image.png"]?.["image/png"] === blue;
    raw.reply = retry.text;
  }
  window.rawResults = raw;
  return out;
};
// A raw cell's attachments through the editor (#21909): the notebook opened in the editor on the journal store, a raw
// cell carrying a PNG written directly while the editor was closed. Each row keeps the PNG byte for byte: an editor
// save that doesn't touch the raw cell, a save of the raw cell's own text, the history's latest version, and a revert
// to an earlier version (history.docAt, then the editor's replace).
window.runRawEditor = async () => {
  const w = await W.Workspace.open({ name: "raw-editor", mainName: "raw-editor-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC";
  // (an earlier PNG, in an earlier version: a revert to that version must bring it back)
  const older = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const att = { "image.png": { "image/png": png } }, want = JSON.stringify(att);
  const attOlder = { "image.png": { "image/png": older } };
  const path = "/raw-editor.ipynb";
  const doc = { name: "raw-editor", mode: "python", cells: [
    { id: "intro", type: "markdown", code: "Intro" },
    { id: "raw", type: "raw", code: "See image.png" },
  ] };
  const id = (await w.create(path, { content: doc })).ref;
  const store = () => new Kit.JournalStore(w.main, hdb, id, null, H);
  const seed = store();
  await seed.load();
  await seed.release();
  doc.cells[1].attachments = att;
  await w.write(path, doc, { base: (await w.read(path)).rev });
  const stored = () => get(w.main, "notebooks", id);
  const kept = (rec) => JSON.stringify(rec?.cells?.find((c) => c.id === "raw")?.attachments ?? null) === want;
  // (a new store's load of what was saved: what a reload of the page shows)
  const reloaded = async () => { const st2 = store(); const d = await st2.load(); await st2.release(); return d; };
  const until = async (f, ms = 10000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const kernel = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  kernel.start();
  const st = store();
  const host = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(host, { kernel, reactive: false });
  await nb.attach(st);
  const type = (i, text) => { const ta = host.querySelectorAll(".ed textarea")[i]; ta.value = text; ta.dispatchEvent(new Event("input", { bubbles: true })); };
  const out = { start: kept(await stored()) };
  const row = async (what, edit, saved) => {
    edit();
    const rec = await until(async () => { const r = await stored(); return saved(r) ? r : null; });
    const again = rec ? await reloaded() : null;
    return { what, saved: !!rec, kept: kept(rec), reloaded: kept(again), raw: rec?.cells?.find((c) => c.id === "raw") ?? null };
  };
  // (1) the issue's case: a Markdown cell edited and saved, the raw cell untouched
  out.markdown = await row("an editor save that doesn't touch the raw cell", () => type(0, "Heading"),
    (r) => r?.cells?.[0]?.code === "Heading");
  // (2) the raw cell's own text edited and saved
  out.rawText = await row("an editor save of the raw cell's own text", () => type(1, "See image.png, below"),
    (r) => r?.cells?.[1]?.code === "See image.png, below");
  // (3) the history's versions: the latest has the PNG
  const vs = st.history.versions().filter((v) => v.time);
  const last = vs.length ? st.history.docAt(vs[vs.length - 1].time) : null;
  out.version = { versions: vs.length, kept: kept(last), raw: last?.cells?.find((c) => c.id === "raw") ?? null };
  // (4) a revert: the version after (1), before (2), put back through the editor
  const back = vs.map((v) => st.history.docAt(v.time)).find((d) => d.cells[0]?.code === "Heading" && d.cells[1]?.code === "See image.png");
  out.revert = back
    ? await row("a revert to an earlier version", () => nb.replace(back), (r) => r?.cells?.[1]?.code === "See image.png")
    : { what: "a revert to an earlier version", saved: false, found: false };
  out.revert.restored = out.revert.raw?.code === "See image.png";
  nb.destroy();
  await st.release();
  // (5) its own notebook, two versions written directly while no editor is open (the earlier PNG, then the later one),
  // then the editor reverted to the earlier: it takes the version's attachments (a raw cell's taken from what arrives,
  // as a Markdown cell's are), and its save keeps them
  const path5 = "/raw-editor-older.ipynb";
  const doc5 = { name: "raw-editor-older", mode: "python", cells: [{ id: "intro", type: "markdown", code: "Intro" }, { id: "raw", type: "raw", code: "See image.png" }] };
  const id5 = (await w.create(path5, { content: doc5 })).ref;
  const store5 = () => new Kit.JournalStore(w.main, hdb, id5, null, H);
  const s0 = store5(); await s0.load(); await s0.release();
  doc5.cells[1].attachments = attOlder;
  await w.write(path5, doc5, { base: (await w.read(path5)).rev });
  const s1 = store5(); await s1.load(); await s1.release();
  doc5.cells[1].attachments = att;
  await w.write(path5, doc5, { base: (await w.read(path5)).rev });
  const raw5 = async () => JSON.stringify((await get(w.main, "notebooks", id5))?.cells?.find((c) => c.id === "raw")?.attachments ?? null);
  const st5 = store5();
  const nb5 = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
  await nb5.attach(st5);
  const first = st5.history.versions().filter((v) => v.time).map((v) => st5.history.docAt(v.time))
    .find((d) => JSON.stringify(d.cells.find((c) => c.id === "raw")?.attachments ?? null) === JSON.stringify(attOlder));
  if (first) {
    // (a text change too, so the revert is a change the editor saves)
    nb5.replace({ ...first, cells: first.cells.map((c) => (c.id === "intro" ? { ...c, code: "Intro, reverted" } : c)) });
    const ok5 = await until(async () => (await raw5()) === JSON.stringify(attOlder) && (await get(w.main, "notebooks", id5))?.cells?.[0]?.code === "Intro, reverted");
    nb5.destroy();
    await st5.release();
    const s2 = store5(); const again = await s2.load(); await s2.release();
    out.older = { found: true, saved: !!ok5, reloaded: JSON.stringify(again?.cells?.find((c) => c.id === "raw")?.attachments ?? null) === JSON.stringify(attOlder), raw: await raw5() };
  } else { nb5.destroy(); await st5.release(); out.older = { found: false }; }
  return out;
};
window.ready = true;
