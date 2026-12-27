// The page for test-attachment-save.mjs: a notebook saved through the real journal store (IndexedDB), each edit changing
// only a Markdown cell's attachments, then released and loaded again by a new store.
import { W, N, H, createNotebook, WorkerKernel, browserLocation, fileTools, mountNotebook, docValue, fromFile, toIpynb, wholeNotebook } from "./all.js";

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
  // (6) a revert to a version with FEWER attachments: a raw cell saved with x, then with x and y, reverted to the
  // first version: only x stays (the editor's merge base holds the raw cell's attachments, so y, absent from the
  // version, isn't kept as a change of its own)
  const x = { "text/plain": "x" }, y = { "text/plain": "y" };
  const path6 = "/raw-editor-fewer.ipynb";
  const doc6 = { name: "raw-editor-fewer", mode: "python", cells: [{ id: "intro", type: "markdown", code: "Intro" }, { id: "raw", type: "raw", code: "two notes" }] };
  const id6 = (await w.create(path6, { content: doc6 })).ref;
  const store6 = () => new Kit.JournalStore(w.main, hdb, id6, null, H);
  const t0 = store6(); await t0.load(); await t0.release();
  doc6.cells[1].attachments = { x };
  await w.write(path6, doc6, { base: (await w.read(path6)).rev });
  const t1 = store6(); await t1.load(); await t1.release();
  doc6.cells[1].attachments = { x, y };
  await w.write(path6, doc6, { base: (await w.read(path6)).rev });
  const raw6 = async () => JSON.stringify((await get(w.main, "notebooks", id6))?.cells?.find((c) => c.id === "raw")?.attachments ?? null);
  const st6 = store6();
  const nb6 = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
  await nb6.attach(st6);
  const onlyX = st6.history.versions().filter((v) => v.time).map((v) => st6.history.docAt(v.time))
    .find((d) => JSON.stringify(d.cells.find((c) => c.id === "raw")?.attachments ?? null) === JSON.stringify({ x }));
  if (onlyX) {
    nb6.replace(onlyX);
    const ok6 = await until(async () => (await raw6()) === JSON.stringify({ x }));
    nb6.destroy();
    await st6.release();
    const s6 = store6(); const again6 = await s6.load(); await s6.release();
    out.fewer = { found: true, saved: !!ok6, reloaded: JSON.stringify(again6?.cells?.find((c) => c.id === "raw")?.attachments ?? null) === JSON.stringify({ x }), raw: await raw6() };
  } else { nb6.destroy(); await st6.release(); out.fewer = { found: false }; }
  // (7) a lagging editor: the editor shows x "old"; the journal's history moves on to x "new" (another writer's version,
  // recorded under the editor); then only the Markdown cell is edited and saved. The three-way merge keeps the newer
  // attachment (the base, the editor's, holds "old"; the editor didn't change it), as it does a Markdown cell's
  const path7 = "/raw-editor-lag.ipynb";
  const oldX = { x: { "text/plain": "old" } }, newX = { x: { "text/plain": "new" } };
  const doc7 = { name: "raw-editor-lag", mode: "python", cells: [{ id: "intro", type: "markdown", code: "Intro" }, { id: "raw", type: "raw", code: "a note" }] };
  const id7 = (await w.create(path7, { content: doc7 })).ref;
  const store7 = () => new Kit.JournalStore(w.main, hdb, id7, null, H);
  const u0 = store7(); await u0.load(); await u0.release();
  doc7.cells[1].attachments = oldX;
  await w.write(path7, doc7, { base: (await w.read(path7)).rev });
  const st7 = store7();
  const host7 = document.body.appendChild(document.createElement("div"));
  const nb7 = createNotebook(host7, { kernel, reactive: false });
  await nb7.attach(st7);
  st7.history.record({ ...doc7, cells: [doc7.cells[0], { ...doc7.cells[1], attachments: newX }] }, st7.history.docOfHead());
  await st7.patches.appending;
  const ta7 = host7.querySelectorAll(".ed textarea")[0];
  ta7.value = "Heading"; ta7.dispatchEvent(new Event("input", { bubbles: true }));
  const rec7 = await until(async () => { const r = await get(w.main, "notebooks", id7); return r?.cells?.[0]?.code === "Heading" ? r : null; });
  nb7.destroy();
  await st7.release();
  const s7 = store7(); const again7 = await s7.load(); await s7.release();
  const rawOf = (d) => JSON.stringify(d?.cells?.find((c) => c.id === "raw")?.attachments ?? null);
  out.lag = { saved: !!rec7, kept: rawOf(rec7) === JSON.stringify(newX), reloaded: rawOf(again7) === JSON.stringify(newX) && again7?.cells?.[0]?.code === "Heading", raw: rawOf(rec7) };
  return out;
};
// The notebook editor's clipboard and Shift+M keep a raw or Markdown cell's attachments (#21932, #21933): the real
// editor on the journal store, command-mode keys; each row checked in the stored record (the autosave) and a new
// store's load (a reload); then a TimeTravel step back over the merge.
window.runClipboard = async () => {
  const w = await W.Workspace.open({ name: "clipboard", mainName: "clipboard-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const A = { "a.png": { "image/png": "QUFB" } }, B = { "b.png": { "image/png": "QkJC" } };
  const P1 = { "image.png": { "image/png": "UDE=" } }, P2 = { "image.png": { "image/png": "UDI=" } };
  const path = "/clipboard.ipynb";
  const doc = { name: "clipboard", mode: "python", cells: [
    { id: "top", type: "markdown", code: "Top" },
    { id: "raw", type: "raw", code: "raw with a.png", attachments: A },
    { id: "md", type: "markdown", code: "![b](attachment:b.png)", attachments: B },
    { id: "m1", type: "raw", code: "first ![](attachment:image.png)", attachments: P1 },
    { id: "m2", type: "raw", code: "second ![](attachment:image.png)", attachments: P2 },
  ] };
  const id = (await w.create(path, { content: doc })).ref;
  const store = () => new Kit.JournalStore(w.main, hdb, id, null, H);
  const s0 = store(); await s0.load(); await s0.release();
  const stored = async () => (await get(w.main, "notebooks", id))?.cells ?? [];
  const reloaded = async () => { const st2 = store(); const d = await st2.load(); await st2.release(); return d.cells; };
  const until = async (f, ms = 10000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const kernel = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  kernel.start();
  let st = store();
  const host = document.body.appendChild(document.createElement("div"));
  let nb = createNotebook(host, { kernel, reactive: false });
  await nb.attach(st);
  const els = () => [...host.querySelectorAll(".cell")];
  const key = (i, k, shiftKey = false) => { const el = els()[i]; el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true })); };
  const J = JSON.stringify;
  const att = (cells, pred) => cells.filter(pred).map((c) => J(c.attachments ?? null));
  const out = {};
  // (1) copy the raw cell, paste it twice below: three raw cells holding a.png, each its own
  key(1, "c"); key(1, "v"); key(2, "v");
  const c1 = await until(async () => { const c = await stored(); return c.filter((x) => x.type === "raw" && x.code === "raw with a.png").length === 3 ? c : null; });
  const r1 = c1 ? await reloaded() : [];
  out.copyTwice = { saved: !!c1, kept: !!c1 && att(c1, (x) => x.code === "raw with a.png").every((a) => a === J(A)),
    reloaded: att(r1, (x) => x.code === "raw with a.png").length === 3 && att(r1, (x) => x.code === "raw with a.png").every((a) => a === J(A)),
    ids: c1 ? new Set(c1.filter((x) => x.code === "raw with a.png").map((x) => x.id)).size : 0 };
  // (2) cut the Markdown cell (index 4 now) and paste it above the first cell
  key(4, "x"); key(0, "v", true);
  const c2 = await until(async () => { const c = await stored(); return c[0]?.code === "![b](attachment:b.png)" ? c : null; });
  const r2 = c2 ? await reloaded() : [];
  out.cutPaste = { saved: !!c2, kept: !!c2 && J(c2[0].attachments ?? null) === J(B), reloaded: J(r2[0]?.attachments ?? null) === J(B) };
  // (3) cut it again, then Z: back where it was, its attachment with it
  const before3 = (await stored()).length;
  key(0, "x");
  await until(async () => (await stored()).length === before3 - 1);
  key(0, "z");
  const c3 = await until(async () => { const c = await stored(); return c.length === before3 && c.some((x) => x.code === "![b](attachment:b.png)") ? c : null; });
  out.undoCut = { saved: !!c3, kept: !!c3 && J(c3.find((x) => x.code === "![b](attachment:b.png)")?.attachments ?? null) === J(B) };
  // (4) Shift+M on m1 over m2 (raw cells): both images kept, the lower renamed image-2.png; a raw cell's text has no
  // references, so it is kept exactly as written
  const i1 = els().findIndex((e) => e.cell.ta.value.startsWith("first"));
  const preMerge = st.history.versions().filter((v) => v.time).length;
  key(i1, "m", true);
  const want = { "image.png": P1["image.png"], "image-2.png": P2["image.png"] };
  const c4 = await until(async () => { const c = await stored(); const m = c.find((x) => x.code.startsWith("first")); return m && m.code.includes("second") ? c : null; });
  const m4 = c4?.find((x) => x.code.startsWith("first"));
  const r4 = c4 ? await reloaded() : [];
  out.merge = { saved: !!c4, kept: J(m4?.attachments ?? null) === J(want), text: m4?.code ?? null,
    rawText: m4?.code === "first ![](attachment:image.png)\nsecond ![](attachment:image.png)",
    reloaded: J(r4.find((x) => x.code.startsWith("first"))?.attachments ?? null) === J(want) };
  // (5) TimeTravel, a step back over the merge: the version before it, put back, has both cells with their own images
  const vs = st.history.versions().filter((v) => v.time);
  const back = vs.map((v) => st.history.docAt(v.time)).reverse().find((d) => d.cells.some((c) => c.code.startsWith("second")));
  if (back) {
    nb.replace(back);
    const c5 = await until(async () => { const c = await stored(); return c.some((x) => x.code.startsWith("second")) ? c : null; });
    const r5 = c5 ? await reloaded() : [];
    const pick = (cells, start) => J(cells.find((x) => x.code.startsWith(start))?.attachments ?? null);
    out.stepBack = { found: true, versionsBefore: preMerge, saved: !!c5, kept: !!c5 && pick(c5, "first") === J(P1) && pick(c5, "second") === J(P2),
      reloaded: pick(r5, "first") === J(P1) && pick(r5, "second") === J(P2) };
  } else out.stepBack = { found: false };
  nb.destroy();
  await st.release();
  // (6) Shift+M on two Markdown cells whose attachments share names (image.png, and image(1).png, written escaped): only
  // the lower cell's real image references are renamed; code spans, a fenced block and prose keep their text; and each
  // shown image is the right one (its src the attachment's own bytes)
  // (real PNGs, 1 to 4 pixels wide: a picture is shown only when its size reads, and each is told apart by its bytes)
  const Q1 = { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC" };
  const Q2 = { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgYPgPRAAFAgH/wSuWnwAAAABJRU5ErkJggg==" };
  const Q3 = { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAIAAACUgoPjAAAADUlEQVR4nGNgYPgPQQAL/gL+kc2Z/gAAAABJRU5ErkJggg==" };
  const Q4 = { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAIAAAB2XpiaAAAADUlEQVR4nGNgYPgPRwAV9wP9eJEBOwAAAABJRU5ErkJggg==" };
  const lower = "lower ![two](attachment:image.png) and ![four](attachment:image\\(1\\).png)\n\n" +
    "code `attachment:image.png`, prose attachment:image.png\n\n```\n![x](attachment:image.png)\n```";
  const path6 = "/clipboard-md.ipynb";
  const doc6 = { name: "clipboard-md", mode: "python", cells: [
    { id: "u", type: "markdown", code: "upper ![one](attachment:image.png) ![three](attachment:image\\(1\\).png)", attachments: { "image.png": Q1, "image(1).png": Q3 } },
    { id: "l", type: "markdown", code: lower, attachments: { "image.png": Q2, "image(1).png": Q4 } },
  ] };
  const id6 = (await w.create(path6, { content: doc6 })).ref;
  const store6 = () => new Kit.JournalStore(w.main, hdb, id6, null, H);
  const t0 = store6(); await t0.load(); await t0.release();
  const st6 = store6();
  const host6 = document.body.appendChild(document.createElement("div"));
  const nb6 = createNotebook(host6, { kernel, reactive: false });
  await nb6.attach(st6);
  const el6 = [...host6.querySelectorAll(".cell")][0];
  el6.focus(); el6.dispatchEvent(new KeyboardEvent("keydown", { key: "m", shiftKey: true, bubbles: true }));
  const wantText = "upper ![one](attachment:image.png) ![three](attachment:image\\(1\\).png)\n\n" +
    "lower ![two](attachment:image-2.png) and ![four](attachment:image\\(1\\)-2.png)\n\n" +
    "code `attachment:image.png`, prose attachment:image.png\n\n```\n![x](attachment:image.png)\n```";
  const wantAtt = { "image.png": Q1, "image(1).png": Q3, "image-2.png": Q2, "image(1)-2.png": Q4 };
  const c6 = await until(async () => { const r = await get(w.main, "notebooks", id6); return r?.cells?.length === 1 ? r : null; });
  // (the merged cell as shown: its images' sources, in order)
  await until(async () => el6.cell.md.querySelectorAll("img").length >= 4, 5000);
  const shown = [...el6.cell.md.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "");
  const b64 = (q) => q["image/png"];
  nb6.destroy();
  await st6.release();
  const s6 = store6(); const again6 = await s6.load(); await s6.release();
  out.mdMerge = { saved: !!c6, text: c6?.cells?.[0]?.code === wantText, got: c6?.cells?.[0]?.code ?? null,
    attachments: J(c6?.cells?.[0]?.attachments ?? null) === J(wantAtt),
    shown: shown.length === 4 && [Q1, Q3, Q2, Q4].every((q, i) => shown[i].endsWith(b64(q))), srcs: shown.map((x) => x.slice(-40, -24)),
    reloaded: again6?.cells?.[0]?.code === wantText && J(again6?.cells?.[0]?.attachments ?? null) === J(wantAtt) };
  // Shift+M on a notebook of two cells, upper then lower: the record as stored (once merged, or once a refusal is
  // announced when `refused`), the merged cell's images' sources as shown (when it is a Markdown cell), the cells left
  // on the page, the announcement, and the record after a new store's load
  const mergeTwo = async (path, upper, lower, refused = false) => {
    const id = (await w.create(path, { content: { name: path.slice(1, -6), mode: "python", cells: [{ id: "u", ...upper }, { id: "l", ...lower }] } })).ref;
    const store = () => new Kit.JournalStore(w.main, hdb, id, null, H);
    const t = store(); await t.load(); await t.release();
    const st = store();
    const host = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(host, { kernel, reactive: false });
    await nb.attach(st);
    const el = [...host.querySelectorAll(".cell")][0];
    el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "m", shiftKey: true, bubbles: true }));
    const said = () => host.querySelector(".sbnb-sr")?.textContent ?? "";
    const rec = refused
      ? (await until(async () => said().startsWith("Not merged"), 5000), await get(w.main, "notebooks", id))
      : await until(async () => { const r = await get(w.main, "notebooks", id); return r?.cells?.length === 1 ? r : null; });
    if (!refused && upper.type === "markdown") await until(async () => el.cell.md.querySelectorAll("img").length > 0, 5000);
    const shown = [...el.cell.md.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "");
    const onPage = host.querySelectorAll(".cell").length, announced = said();
    nb.destroy();
    await st.release();
    const s2 = store(); const again = await s2.load(); await s2.release();
    return { cell: rec?.cells?.[0] ?? null, cells: rec?.cells ?? [], shown, onPage, announced, again: again?.cells?.[0] ?? null, againCells: again?.cells ?? [] };
  };
  // (both cells as they were: type, text and attachments)
  const unchanged = (cells, upper, lower) => cells.length === 2 && [upper, lower].every((c, i) => cells[i].type === c.type && cells[i].code === c.code && J(cells[i].attachments ?? null) === J(c.attachments));
  const shows = (shown, qs) => shown.length === qs.length && qs.every((q, i) => shown[i].endsWith(q["image/png"]));
  // (7) the same image twice, in two list items and in two table cells, and a table's code cell beside a real image:
  // each real reference renamed once, in its own place; the code cell untouched
  {
    const low = "- ![](attachment:image.png)\n- ![](attachment:image.png)\n\n" +
      "| a | b |\n|---|---|\n| ![](attachment:image.png) | ![](attachment:image.png) |\n\n" +
      "| code | image |\n|---|---|\n| `![](attachment:image.png)` | ![](attachment:image.png) |";
    const want = "upper ![](attachment:image.png)\n\n" + low.replaceAll("![](attachment:image.png)", "![](attachment:image-2.png)")
      .replace("`![](attachment:image-2.png)`", "`![](attachment:image.png)`");
    const att = { "image.png": Q1, "image-2.png": Q2 };
    const r = await mergeTwo("/clipboard-md-places.ipynb", { type: "markdown", code: "upper ![](attachment:image.png)", attachments: { "image.png": Q1 } },
      { type: "markdown", code: low, attachments: { "image.png": Q2 } });
    out.mdPlaces = { text: r.cell?.code === want, got: r.cell?.code ?? null, attachments: J(r.cell?.attachments ?? null) === J(att),
      shown: shows(r.shown, [Q1, Q2, Q2, Q2, Q2, Q2]), srcs: r.shown.map((x) => x.slice(-40, -24)),
      reloaded: r.again?.code === want && J(r.again?.attachments ?? null) === J(att) };
  }
  // (8) a Markdown cell and a raw cell whose attachments share a name, in either order: Shift+M refused, nothing changed
  // (the merged cell would show the raw text's reference as the other cell's image, and a raw text is never rewritten)
  for (const [key, upper, lower, path] of [
    ["mdOverRaw", { type: "markdown", code: "upper ![](attachment:image.png)", attachments: { "image.png": Q1 } },
      { type: "raw", code: "raw ![](attachment:image.png) `attachment:image.png`", attachments: { "image.png": Q2 } }, "/clipboard-md-raw.ipynb"],
    ["rawOverMd", { type: "raw", code: "raw ![](attachment:image.png)", attachments: { "image.png": Q1 } },
      { type: "markdown", code: "lower ![](attachment:image.png)", attachments: { "image.png": Q2 } }, "/clipboard-raw-md.ipynb"],
  ]) {
    const r = await mergeTwo(path, upper, lower, true);
    out[key] = { announced: r.announced, refused: r.announced.startsWith("Not merged") && r.onPage === 2, kept: unchanged(r.cells, upper, lower),
      reloaded: unchanged(r.againCells, upper, lower), got: r.cells.map((c) => [c.type, c.code]) };
  }
  // (9) a Markdown cell over a raw cell whose attachments don't clash: merged, the raw text kept exactly, both kept
  {
    const raw = "raw ![](attachment:other.png) `attachment:other.png`";
    const want = "upper ![](attachment:image.png)\n\n" + raw;
    const att = { "image.png": Q1, "other.png": Q2 };
    const r = await mergeTwo("/clipboard-md-raw-ok.ipynb", { type: "markdown", code: "upper ![](attachment:image.png)", attachments: { "image.png": Q1 } },
      { type: "raw", code: raw, attachments: { "other.png": Q2 } });
    out.mixedOk = { text: r.cell?.code === want, got: r.cell?.code ?? null, attachments: J(r.cell?.attachments ?? null) === J(att),
      reloaded: r.again?.code === want && J(r.again?.attachments ?? null) === J(att) };
  }
  return out;
};
// Attachments merged by name with what arrives before the autosave, the exact numbers of a version's attachments, and
// attachments whose names are only in another order.
window.runArriving = async () => {
  const J = JSON.stringify, out = {}, T = (t) => ({ "text/plain": t });
  const kernel = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  kernel.start();
  // (an editor on a store of the page's own: `arrive` is what another editor saved)
  const open = async (cells) => {
    let doc = { name: "merge", mode: "python", cells, rev: 1 }, tell = null, rev = 1;
    const saves = [];
    const host = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(host, { kernel, reactive: false });
    await nb.attach({ load: async () => doc, save: async (d) => { saves.push(d); return { saved: true, rev: ++rev }; }, subscribe: (f) => { tell = f; return () => {}; }, mergeText: H.mergeTextAt });
    const key = (i, k, shiftKey) => { const el = host.querySelectorAll(".cell")[i]; el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true })); };
    return { nb, key, saves, arrive: (list) => tell({ ...doc, cells: list, rev: ++rev }), shown: () => nb.snapshot().cells.map((c) => [c.code, c.attachments ?? null, c.metadata?.tags ?? []]) };
  };
  const two = () => [{ id: "one", type: "raw", code: "a" }, { id: "two", type: "raw", code: "b", attachments: { y: T("y") } }];
  {
    const e = await open(two());
    e.key(0, "m", true);
    const merged = e.shown();
    e.arrive([{ ...two()[0], attachments: { x: T("x") } }, two()[1]]);
    const shown = e.shown();
    await e.nb.saved();
    const c = e.saves.at(-1)?.cells ?? [];
    out.both = { merged, shown, saved: c.map((c) => [c.code, c.attachments ?? null]) };
    e.nb.destroy();
  }
  // (each: the base's attachments, this side's, the other's, and what each is shown and saved as)
  out.names = {};
  const [o, m, t] = ["old", "mine", "theirs"].map(T);
  for (const [what, base, mine, theirs, want] of [
    ["replaced here, another added there", { x: o }, { x: m }, { x: o, y: t }, [{ x: m, y: t }]],
    ["taken out here, another added there", { x: o, y: o }, { x: o }, { x: o, y: o, z: t }, [{ x: o, z: t }]],
    ["taken out there, another added here", { x: o, y: o }, { x: o, y: o, z: m }, { x: o }, [{ x: o, z: m }]],
    ["replaced here, taken out there", { x: o }, { x: m }, null, [{ x: m }]],
    ["replaced on both sides", { x: o }, { x: m }, { x: t }, [{ x: t }, { x: m }]],
    ["the same on both sides, in another order", { x: o }, { x: m, y: m }, { y: m, x: m }, [{ y: m, x: m }]],
  ]) {
    const cell = (a) => ({ id: "one", type: "raw", code: "a", ...(a ? { attachments: a } : {}) });
    const e = await open([cell(base)]);
    e.nb.replace({ mode: "python", cells: [cell(mine)] });
    e.arrive([cell(theirs)]);
    const shown = e.shown().map((c) => c[1]);
    await e.nb.saved();
    out.names[what] = { ok: J(shown) === J(want), shown, saves: e.saves.length, saved: e.saves.length ? e.saves.at(-1).cells.map((c) => c.attachments ?? null) : null };
    e.nb.destroy();
  }
  // (a cell taken out on one side, its attachments alone changed on the other: it stays)
  for (const [what, mine, theirs, want] of [
    ["changed here, the cell deleted there", { x: m }, "gone", { x: m }],
    ["changed there, the cell deleted here", "gone", { x: t }, { x: t }],
    ["unchanged, the cell deleted there", { x: o }, "gone", "gone"],
    ["unchanged, the cell deleted here", "gone", { x: o }, "gone"],
  ]) {
    const list = (a) => [{ id: "other", type: "raw", code: "o" }, ...(a === "gone" ? [] : [{ id: "one", type: "raw", code: "a", attachments: a }])];
    const e = await open(list({ x: o }));
    e.nb.replace({ mode: "python", cells: list(mine) });
    e.arrive(list(theirs));
    const shown = e.shown().slice(1).map((c) => c[1]);
    await e.nb.saved();
    out.names[what] = { ok: J(shown) === J(want === "gone" ? [] : [want]), shown, saves: e.saves.length };
    e.nb.destroy();
  }
  // Numbers JSON doesn't keep, in what arrives: each side's cells as a file has them, and what is saved and shown then
  // (each cell's attachments, by name)
  const inFile = (cells) => fromFile("n.ipynb", `{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[{"cell_type":"raw","id":"other","metadata":{},"source":"o"}${cells}]}`);
  const num = (a, md = "{}", id = "one") => `,{"cell_type":"raw","id":"${id}","metadata":${md},"source":"a","attachments":{${Object.entries(a).map(([k, n]) => `"${k}":{"application/json":${n}}`).join()}}}`;
  const nums = (d) => toIpynb(d).split('"cell_type"').slice(2).map((c) => [...c.matchAll(/"([^"]+)": \{\s*"application\/json": ([^\s}]+)/g)].map((m) => `${m[1]}=${m[2]}`).join());
  const B2 = "9007199254740992", B3 = "9007199254740993", B4 = "9007199254740994", B5 = "9007199254740995";
  out.exact = {};
  for (const [what, base, mine, theirs, want] of [
    ["one added on each side", `,{"cell_type":"raw","id":"one","metadata":{},"source":"a"}`, num({ a: B3 }), num({ b: B5 }), [`b=${B5},a=${B3}`]],
    ["replaced on both sides by numbers of one double", num({ x: 1 }), num({ x: B3 }), num({ x: B2 }), [`x=${B2}`, `x=${B3}`]],
    ["the same, the other way", num({ x: 1 }), num({ x: B2 }), num({ x: B3 }), [`x=${B3}`, `x=${B2}`]],
    ["changed here to one of the same double, the cell deleted there", num({ x: B2 }), num({ x: B3 }), "", [`x=${B3}`]],
    ["changed there to one of the same double, the cell deleted here", num({ x: B2 }), "", num({ x: B3 }), [`x=${B3}`]],
    ["changed here, the note taken out there", num({ x: B3 }), num({ x: B3, y: B5 }), num({ x: B2 }), [`x=${B2},y=${B5}`]],
    ["changed here, the cell's metadata there", num({ x: B2 }), num({ x: B3 }), num({ x: B2 }, '{"tags":["t"]}'), [`x=${B3}`], ["t"]],
    ["changed there, the cell's metadata here", num({ x: B2 }), num({ x: B2 }, '{"tags":["t"]}'), num({ x: B3 }), [`x=${B3}`], ["t"]],
  ]) {
    const e = await open(inFile(base).cells);
    e.nb.replace(inFile(mine));
    e.arrive(inFile(theirs).cells);
    const shown = nums(e.nb.snapshot()), tags = e.nb.snapshot().cells[1]?.metadata?.tags;
    await e.nb.saved();
    out.exact[what] = { ok: J(shown.map((s) => s.split(",").sort())) === J(want.map((s) => s.split(",").sort())) && (!e.saves.length || J(nums({ mode: "python", cells: e.saves.at(-1).cells })) === J(shown)) && (want.length > 1 || J(tags) === J(what.includes("metadata") ? ["t"] : undefined)), shown, tags, saves: e.saves.length };
    // (what is settled now stays so: the same document told again is no change to save)
    const settled = e.saves.length, now = e.nb.snapshot().cells;
    e.arrive(now); await e.nb.saved();
    if (e.saves.length !== settled) { out.exact[what].ok = false; out.exact[what].again = e.saves.length; }
    e.nb.destroy();
  }
  // The journal's versions: a number JSON doesn't keep, in a cell cut and brought back by a version.
  const w = await W.Workspace.open({ name: "versions", mainName: "versions-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const journaled = async (path, content, how = H) => opened((await w.create(path, { content })).ref, how);
  const opened = async (id, how = H) => {
    const store = (h = H) => new Kit.JournalStore(w.main, hdb, id, null, h);
    const st = store(how), nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: false });
    await nb.attach(st);
    return { nb, st, next: () => opened(id), at: (f) => st.history.versions().filter((v) => v.time).map((v) => st.history.docAt(v.time)).find(f), done: async () => { nb.destroy(); await st.release(); }, again: async () => { const s = store(), d = await s.load(); await s.release(); return d; } };
  };
  {
    const BIG = "9007199254740993";
    const text = `{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[{"cell_type":"raw","id":"big","metadata":{"tags":["t"]},"source":"n","attachments":{"x":{"application/json":{"n":${BIG}}}}},{"cell_type":"raw","id":"other","metadata":{},"source":"o"}]}`;
    const e = await journaled("/big.ipynb", fromFile("big.ipynb", text));
    const before = toIpynb(e.nb.snapshot()).includes(BIG);
    e.nb.replace({ mode: "python", cells: [{ id: "other", type: "raw", code: "o" }] });
    await e.nb.saved();
    const v = e.at((d) => d.cells.length === 2);
    const version = !!v && toIpynb(v).includes(BIG);
    e.nb.replace(v);
    await e.nb.saved();
    const back = toIpynb(e.nb.snapshot()).includes(BIG);
    await e.done();
    const again = await e.again();
    // (and a revert that changes only the other cell keeps what this one's metadata has besides)
    const f = await journaled("/big2.ipynb", fromFile("big2.ipynb", text));
    const first = f.st.history.docAt(f.st.history.versions().filter((v) => v.time)[0].time);
    f.nb.replace({ ...first, cells: first.cells.map((c) => (c.id === "other" ? { ...c, code: "p" } : c)) });
    await f.nb.saved();
    await f.done();
    const kept = (await f.again()).cells[0];
    out.big = { before, version, back, reloaded: toIpynb(again).includes(BIG) && !again.cells.some((c) => "numbers" in c), tags: J(kept.metadata?.tags) === '["t"]' && toIpynb({ mode: "python", cells: [kept] }).includes(BIG) };
  }
  // (a version put back has the numbers it had, whatever the cell has now; `keep`: the metadata now, kept)
  out.back = {};
  const MANY = `[${Array(60).fill(B3)}]`;
  for (const [what, first, then] of [["2^53 after 2^53 + 1", num({ x: B2 }), num({ x: B3 })], ["2^53 + 1 after 2^53", num({ x: B3 }), num({ x: B2 })], ["null after 1e400", num({ x: "null" }), num({ x: "1e400" })],
    ["sixty in a cell with sixty more in its metadata", num({ x: MANY }), num({ x: 1 }, `{"m":${MANY}}`)]]) {
    const e = await journaled(`/back-${Object.keys(out.back).length}.ipynb`, inFile(first));
    e.nb.replace(inFile(then)); await e.nb.saved();
    const vs = e.st.history.versions().filter((v) => v.time), want = toIpynb(inFile(first)), exact = (t) => t.split(B3).length - 1;
    const old = vs.map((v) => e.st.history.docAt(v.time)).find((d) => nums(d).join() === nums(inFile(first)).join());
    if (old) e.nb.replace(old);
    await e.nb.saved();
    const shown = toIpynb(e.nb.snapshot()), got = nums(e.nb.snapshot()).join();
    await e.done();
    const again = toIpynb(await e.again()), many = what.startsWith("sixty");
    out.back[what] = { ok: !!old && shown === again && got === nums(inFile(first)).join() && exact(again) === (many ? 120 : exact(want)), found: !!old, exact: exact(again), got: got.slice(0, 60) };
  }
  // (an editor that shows an older number, the history past it, saves another cell: the newer number stays)
  {
    const e = await journaled("/lag-number.ipynb", inFile(num({ x: B3 })));
    const w2 = inFile(num({ x: B5 }));
    e.st.history.record(w2, {}, { save: true });
    await e.st.history.flush?.();
    const c = e.nb.cells()[0]; c.ta.value = "other"; c.ta.dispatchEvent(new Event("input"));
    await e.nb.saved();
    await e.done();
    const d = await e.again();
    out.lag = { got: nums(d), other: d.cells[0].code };
  }
  // (…puts back an older one meanwhile, or merges the cell with one that has a hundred more: each number is one of those written)
  const I8 = "123456789012345678", I9 = "123456789012345679", I0 = "123456789012345680", FAR = "223456789012345678", all = (d) => [...toIpynb(d).matchAll(/\d{16,}|NaN/g)].map((m) => m[0]);
  {
    const e = await journaled("/lag-back.ipynb", inFile(num({ x: I9 })));
    e.nb.replace(inFile(num({ x: I8 }))); await e.nb.saved();
    const first = e.at((d) => all(d).join() === I9);
    e.st.history.record(inFile(num({ x: FAR })), e.st.history.docOfHead()); await e.st.patches.appending;
    e.nb.replace(first); await e.nb.saved();
    const shown = all(e.nb.snapshot()), past = !!e.at((d) => all(d).join() === FAR); await e.done();
    out.lagBack = { found: !!first, past, shown, got: all(await e.again()) };
  }
  out.lagMerge = [];
  for (const n of [99, 100, 150]) {
    const LIST = Array.from({ length: n }, (_, i) => `${BigInt(FAR) + 100n * BigInt(i)}`);
    const upper = num({ id: I8 }), lower = num({ list: `[${LIST.join()}]` }, "{}", "two");
    const e = await journaled(`/lag-merge-${n}.ipynb`, inFile(upper + lower));
    e.st.history.record(inFile(num({ id: I0 }) + lower), e.st.history.docOfHead()); await e.st.patches.appending;
    const el = e.nb.cells()[1].el;
    el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "m", shiftKey: true, bubbles: true }));
    for (let i = 0; i < 100 && e.nb.cells().length > 2; i++) await new Promise((r) => setTimeout(r, 20)); e.nb.flush(); await e.nb.saved(); await e.done();
    const d = await e.again(), got = all(d);
    out.lagMerge.push({ n, cells: d.cells.length, id: got[0], list: J(got.slice(1)) === J(LIST) });
  }
  // (a version from before versions said anything of such numbers, put back: what it didn't change is as it was)
  out.older = {};
  for (const [what, x] of [["an integer", I8], ["NaN", "NaN"]]) {
    const e = await journaled(`/older-${what.length}.ipynb`, inFile(num({ x })));
    const c = e.nb.cells()[0]; c.ta.value = "changed"; c.ta.dispatchEvent(new Event("input")); await e.nb.saved();
    const v = H.recordsOf(e.at((d) => d.cells[0].code === "o")), said = v.some((r) => r.numbers), old = H.docOfRecords(v.map(({ numbers: _, ...r }) => r));
    e.nb.replace(old); await e.nb.saved();
    const shown = all(e.nb.snapshot()); await e.done();
    const d = await e.again();
    out.older[what] = { said, code: d.cells[0].code, shown, got: all(d), want: [x] };
  }
  // (a notebook whose versions are all from before that (`early`: its history as it was kept then), edited now: a number they
  //  say nothing of isn't changed by it)
  const less = (rs) => rs.map(({ numbers: _, ...r }) => r), bare = (d) => (!d.cells ? d : { ...d, cells: d.cells.map((c) => (c.attachments ? { ...c, numbers: null } : c)) });
  const early = { ...H, toRecords: (d) => H.toRecords(bare(d)), recordsOf: (d) => H.recordsOf(bare(d)), exactRecords3: (...x) => less(H.exactRecords3(...x.map(less))),
    NotebookHistory: class extends H.NotebookHistory { record(d, b, m) { return super.record(bare(d), b && bare(b), m); } mergedWith(d, b) { return super.mergedWith(bare(d), b && bare(b)); } keepVersion(d, m) { return super.keepVersion(bare(d), m); } } };
  out.upgraded = {};
  for (const type of ["raw", "markdown"]) for (const what of ["joined with the next cell", "its first version put back", "an attachment put back"]) {
    const own = (l) => l.replaceAll('"cell_type":"raw"', `"cell_type":"${type}"`), id1 = num({ orders: I8 }), both = num({ orders: I8, report: "null" });
    const join = what.startsWith("joined"), took = what.startsWith("its first");
    const e = await journaled(`/upgraded-${Object.keys(out.upgraded).length}.ipynb`, inFile(own(join ? id1 + num({ report: "null" }, "{}", "two") : took ? `,{"cell_type":"raw","id":"one","metadata":{},"source":"a"}` : both)), early);
    if (took) e.nb.replace(inFile(own(both))); else if (!join) e.nb.replace(inFile(own(id1)));
    const c = e.nb.cells()[0]; c.ta.value = "changed"; c.ta.dispatchEvent(new Event("input")); await e.nb.saved(); await e.done();
    const f = await e.next(), said = [], silent = f.st.history.versions().filter((v) => v.time).every((v) => !H.recordsOf(f.st.history.docAt(v.time)).some((r) => r.numbers));
    if (join) {
      const el = f.nb.cells()[1].el;
      el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "m", shiftKey: true, bubbles: true }));
      for (let i = 0; i < 100 && f.nb.cells().length > 2; i++) await new Promise((r) => setTimeout(r, 20));
      f.nb.flush();
    } else f.nb.replace(f.at((d) => d.cells[0].code === "o"));
    await f.nb.saved().catch((x) => said.push(String(x?.message ?? x)));
    const has = (d) => [d.cells.length, Object.keys(d.cells[1].attachments ?? {}).sort().join(), all(d).join()], shown = has(f.nb.snapshot()); await f.done();
    out.upgraded[`${type}: ${what}`] = { silent, said, shown, got: has(await f.again()), want: [2, took ? "" : "orders,report", took ? "" : I8] };
  }
  {
    const cell = (a) => ({ mode: "python", cells: [{ id: "one", type: "raw", code: "a", ...(a ? { attachments: a } : {}) }] });
    const e = await journaled("/order.ipynb", cell({ x: T("x"), y: T("y") })), said = [];
    for (const a of [null, { y: T("y"), x: T("x") }]) { e.nb.replace(cell(a)); await e.nb.saved(); }
    e.nb.replace(cell({ x: T("x"), y: T("y") }));
    await e.nb.saved().catch((x) => said.push(String(x?.message ?? x)));
    const has = Object.keys(e.nb.snapshot().cells[0].attachments ?? {}).sort();
    await e.done();
    out.order = { said, has, reloaded: Object.keys((await e.again()).cells[0].attachments ?? {}).sort() };
  }
  return out;
};
const quiet = (said) => ({ saved() {}, bar: (b) => b && (said.push(b.text), (said.actions = b.actions)), agentName: () => "", running() {}, notice: (t) => said.push(t) });
// Shift+M shows what the two cells showed, or is refused with both as they were: each case's two cells, drawn, merged
// and exported (their images by the attachment's own bytes; `files`: images kept as this notebook's workspace files).
window.runMerges = async () => {
  const img = (w) => { const u = new Uint8Array(64); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, w, 0, 0, 0, 1]); return u; };
  const b64 = (u) => btoa(String.fromCharCode(...u)), png = (w) => ({ "image/png": b64(img(w)) });
  const folder = "/Attachments/nb-merges", files = new Map([1, 2, 3].map((n) => [`${folder}/${n}.png`, img(n === 3 ? 1 : n)])), file = (n) => ({ "sagebrush/file": `${folder}/${n}.png` });
  const kernel = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  kernel.start();
  const until = async (f, ms = 8000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };
  const A = png(1), B = png(2), a = (x) => ({ a: x }), out = {};
  const one = async (what, upper, lower, o = {}) => {
    const cell = (c, id) => ({ id, type: c.type ?? "markdown", code: c.code, ...(c.att ? { attachments: c.att } : {}) });
    const doc = { name: "merges", mode: "python", cells: [cell(upper, "u"), cell(lower, "l")], ...(o.myst ? { metadata: { sagebrush: { myst: {} } } } : {}) };
    const said = [], host = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(host, { kernel, reactive: false, images: { read: async (p) => files.get(p) ?? null, save: async () => ({ refused: "other" }), say: (t) => said.push(t), folder: () => folder } });
    nb.load(structuredClone(doc));
    const els = () => [...host.querySelectorAll(".cell")];
    // (each image by its width: a workspace file's address is a blob's)
    const shown = async () => { await until(() => [...host.querySelectorAll(".mdout img")].every((i) => i.complete)); return Promise.all([...host.querySelectorAll(".mdout img")].map(async (i) => new Uint8Array(await (await fetch(i.src)).arrayBuffer())[19])); };
    if (o.myst) await until(() => host.querySelector("figure, aside"));
    if (o.wait) await until(() => host.querySelectorAll(".mdout img").length === o.wait);
    const key = (i, k) => { els()[i].focus(); els()[i].dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey: true, bubbles: true })); };
    const before = await shown();
    if (o.first) await o.first(nb, els);
    key(0, "m");
    if (o.wait) await until(() => host.querySelectorAll(".mdout img").length === o.wait);
    const after = await shown(), snap = nb.snapshot(), n = els().length;
    await nb.imagesReady();
    const r = nb.embedImages(snap);
    out[what] = { merged: n === 1, said, before, after, text: snap.cells[0].code, names: Object.keys(snap.cells[0].attachments ?? {}), asWas: JSON.stringify(snap.cells) === JSON.stringify(doc.cells),
      missing: r.missing, exported: JSON.parse(toIpynb(r.doc)).cells[0].attachments ?? null, codes: host.querySelectorAll(".mdout pre").length };
    nb.destroy(); host.remove();
  };
  const see = "![](attachment:a)", ref = "![i]\n\n[i]: attachment:a";
  await one("definition", { code: see, att: a(A) }, { code: "[i]: attachment:a\n\n![i]", att: a(A) });
  await one("indented", { code: "text", att: a(A) }, { code: `    ${see}`, att: a(A) });
  await one("openFence", { code: "```\nx", att: a(A) }, { code: see, att: a(A) });
  await one("indentedAfterList", { code: "- x" }, { code: `    ${see}`, att: a(A) });
  await one("openTag", { code: "<details>\n\nx" }, { code: "y" });
  await one("rawRule", { code: `${see}\n\ntext`, att: a(A) }, { type: "raw", code: "---" });
  await one("rawInFence", { code: "~~~\nx" }, { type: "raw", code: "y" });
  await one("rawLabel", { code: "[i]" }, { type: "raw", code: "[i]: /x" });
  await one("sameLabel", { code: ref + "\n", att: a(A) }, { code: ref, att: a(B) });
  await one("sameLabelSameImage", { code: ref + "\n", att: a(A) }, { code: ref, att: a(A) });
  await one("ownLabels", { code: ref, att: a(A) }, { code: "![j]\n\n[j]: attachment:a", att: a(B) });
  await one("list", { code: "- x" }, { code: `- ${see}`, att: a(A) });
  await one("looseList", { code: "- x\n- y" }, { code: "- z\n\n- w" });
  await one("numbered", { code: "1. x" }, { code: "1. y" });
  await one("splitAgain", { code: see, att: a(A) }, { code: see });
  for (const [k, code] of [["figure", "```{figure} attachment:a\n```"], ["colonFigure", ":::{figure} attachment:a\ncaption\n:::"], ["note", `\`\`\`{note}\n${see}\n\`\`\``]]) await one(k, { code: see, att: a(A) }, { code, att: a(B) }, { myst: true });
  await one("figureCode", { code: see, att: a(A) }, { code: "```{figure} attachment:a\n```\n\n`attachment:a`", att: a(B) }, { myst: true });
  // (the same image in both: as an import keeps them, a Markdown cell's in a file and a raw cell's in the notebook)
  await one("fileOverRaw", { code: see, att: a(file(1)) }, { type: "raw", code: "r", att: a(A) }, { wait: 1 });
  await one("rawOverFile", { type: "raw", code: "r", att: a(A) }, { code: see, att: a(file(1)) }, { first: (nb, els) => until(() => els()[1]?.querySelector("img")) });
  await one("twoFiles", { code: see, att: a(file(1)) }, { code: see, att: a(file(3)) }, { wait: 2 });
  await one("otherFiles", { code: see, att: a(file(1)) }, { code: see, att: a(file(2)) }, { wait: 2 });
  const lines = A["image/png"].replace(/.{20}/g, "$&\n");
  await one("keyOrder", { code: see, att: a({ ...A, "text/plain": "p" }) }, { type: "raw", code: "r", att: a({ "text/plain": ["p"], ...A }) });
  await one("lines", { code: see, att: a(A) }, { type: "raw", code: "r", att: a({ "image/png": lines }) });
  await one("lineList", { type: "raw", code: "r", att: a({ "image/png": lines.split(/(?<=\n)/) }) }, { code: see, att: a(A) });
  await one("otherJson", { code: see, att: a({ "application/json": ["x", "y"] }) }, { type: "raw", code: "r", att: a({ "application/json": "xy" }) });
  // (a Markdown cell's file image taken by a raw cell: exported with its bytes)
  await one("rawTakesFile", { type: "raw", code: "r" }, { code: see, att: a(file(2)) });
  await one("rawSpace", { type: "raw", code: "x", att: { x: A } }, { type: "raw", code: " ", att: { y: B } });
  await one("rawEmpty", { type: "raw", code: "x" }, { type: "raw", code: "" });
  // (two pictures in one attachment: the first listed is shown)
  const gif = { "image/gif": "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" }, webp = { "image/webp": "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==" };
  const two = async (what, a1, a2) => {
    const host = document.body.appendChild(document.createElement("div")), nb = createNotebook(host, { kernel, reactive: false });
    nb.load({ name: "two", mode: "python", cells: [{ id: "u", type: "markdown", code: see, attachments: a(a1) }, { id: "l", type: "markdown", code: see, attachments: a(a2) }] });
    const types = () => [...host.querySelectorAll(".mdout img")].map((i) => /image\/\w+/.exec(i.src)?.[0]), before = types(), el = host.querySelector(".cell");
    el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "m", shiftKey: true, bubbles: true }));
    out[what] = { before, after: types(), names: Object.keys(nb.snapshot().cells[0].attachments), cells: host.querySelectorAll(".cell").length };
    nb.destroy(); host.remove();
  };
  await two("otherShown", { ...gif, ...webp }, { ...webp, ...gif });
  await two("sameShown", { ...gif, "text/plain": "x", ...webp }, { "text/plain": "x", ...gif, ...webp });
  // (files no text refers to, so not read yet: read for the merge)
  const unread = async (what, upper, lower, meanwhile) => {
    const said = [], host = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(host, { kernel, reactive: false, images: { read: async (p) => { await new Promise((r) => setTimeout(r, 100)); return files.get(p) ?? null; }, save: async () => ({ refused: "other" }), say: (t) => said.push(t), folder: () => folder } });
    nb.load({ name: "unread", mode: "python", cells: [{ id: "u", ...upper }, { id: "l", ...lower }, { id: "z", code: "z" }] });
    const el = host.querySelector(".cell");
    el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "m", shiftKey: true, bubbles: true }));
    await meanwhile?.(host);
    await until(() => host.querySelectorAll(".cell").length === 2 || said.length, 1000);
    const c = nb.snapshot().cells;
    out[what] = { said, cells: c.map((c) => c.code), names: Object.keys(c[0].attachments ?? {}), at: [...host.querySelectorAll(".cell")].findIndex((x) => x === document.activeElement) };
    nb.destroy(); host.remove();
  };
  const mdc = (code, x) => ({ type: "markdown", code, attachments: a(x) }), rawc = (code, x) => ({ type: "raw", code, attachments: a(x) });
  await unread("unreadFiles", mdc("one", file(1)), mdc("two", file(3)));
  await unread("unreadOther", mdc("one", file(1)), mdc("two", file(2)));
  await unread("unreadGone", mdc("one", file(1)), mdc("two", file(9)));
  await unread("unreadRaw", mdc("one", file(1)), rawc("two", A));
  await unread("unreadMoved", mdc("one", file(1)), mdc("two", file(3)), (host) => { const el = host.querySelectorAll(".cell")[1]; el?.focus(); el?.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true })); });
  await unread("unreadLeft", mdc("one", file(1)), mdc("two", file(3)), (host) => host.querySelectorAll(".cell")[2]?.focus());
  // (a notebook made whole to leave, with a figure drawn for it: a raw cell's file image in it as a Markdown cell's is)
  {
    const fig = { data: { "application/vnd.plotly.v1+json": { data: [] } } }, drawn = { data: { ...fig.data, "image/png": "UE5H" } };
    const doc = (o) => ({ mode: "python", cells: [{ id: "r", type: "raw", code: "r", attachments: a(file(1)) }, { id: "m", type: "markdown", code: see, attachments: a(file(2)) }, { id: "f", code: "f", outputs: [o] }] });
    const r = await wholeNotebook({ doc: doc(fig), folder, read: async (p) => files.get(p) ?? null, comp: { cells: () => [], snapshot: () => doc(drawn) } });
    out.whole = { atts: r.doc.cells.slice(0, 2).map((c) => c.attachments?.a), png: r.doc.cells[2].outputs[0].data["image/png"], but: r.but };
  }
  return { ...out, A, B };
};
// (a notebook made in `w` at `path`, mounted in the pane, changed (its saves refused unless `refuse` is false: a page's
// tests hook), and closed: what was said, its files and copy, and its record)
const closeOnce = (w, extras) => async (path, change, content, refuse = true) => {
  const id = (await w.create(path, content ? { content } : {})).ref, said = [];
  const pane = mountNotebook(w, path, document.body.appendChild(document.createElement("div")), quiet(said), Promise.resolve(null), extras);
  pane.sayings = () => said;
  await pane.ready;
  const shown = pane.el.querySelectorAll(".cell").length;
  if (change && refuse) globalThis.__sbTestStoreSave = () => "not saved: refused by the test";
  if (change) await change(pane);
  const writer = !!globalThis.__sbTestPaneJournal?.()?.writer;
  const closed = await pane.release();
  delete globalThis.__sbTestStoreSave;
  const files = (await w.list("/")).map((e) => e.path).filter((p) => p.startsWith(path.replace(".ipynb", ""))).sort();
  const other = files.find((p) => p !== path), copy = other ? (await w.read(other)).content : null, rec = await get(w.main, "notebooks", id);
  return { shown, writer, closed: closed.ok, files, said, copy: copy && copy.cells.map((c) => [c.type ?? "code", c.code]), cells: rec.cells.length,
    codes: rec.cells.map((c) => c.code), marked: "historyAutosaveId" in rec, copyMarked: !!copy && "historyAutosaveId" in copy };
};
// Notebooks saved without sync's journal (called before anything here turns it on: the origin's history keeps that):
// a change the autosave stored, then closed (#22281); and one after a stored one, refused, still kept as a copy.
window.runCloseOff = async () => {
  const w = await W.Workspace.open({ name: "raw-close-off", mainName: "raw-close-off-main" });
  const made = closeOnce(w);
  const type = async (pane, text) => {
    const ta = pane.el.querySelector(".cell textarea");
    ta.value = text;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    // (longer than the autosave's delay)
    await new Promise((r) => setTimeout(r, 1200));
  };
  return {
    saved: await made("/off-saved.ipynb", (pane) => type(pane, "x = 2"), null, false),
    refused: await made("/off-refused.ipynb", async (pane) => {
      await type(pane, "x = 3");
      globalThis.__sbTestStoreSave = () => "not saved: refused by the test";
      await type(pane, "x = 4");
    }, null, false),
    // (typed again while the first save waits, then closed: that first save made, the second refused)
    overlapped: await closeOnce(w, { reactive: true })("/off-overlapped.ipynb", async (pane) => {
      let free, saves = 0;
      const held = new Promise((ok) => navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => { ok(); return new Promise((r) => (free = r)); }));
      await held;
      globalThis.__sbTestStoreSave = () => (saves++ ? "not saved: refused by the test" : null);
      await type(pane, "x = 1");
      const ta = pane.el.querySelector(".cell textarea");
      ta.value = "x = 2";
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      setTimeout(free, 300);
    }, { mode: "python", cells: [{ id: "a", code: "x = 0" }] }, false),
  };
};
// A notebook with a raw cell's PNG opened in the artifact pane and closed unchanged, three times (#21920): the pane
// (web/agents/notebook-artifact.ts) keeps a copy beside it when what it shows isn't what the store has, so an editor
// that shows less than the record leaves a copy, without the PNG, at every close. `written`: the PNG put there by a
// direct write over a notebook that has a history; `fresh`: a notebook made with it, its first journal open the pane's.
window.runClose = async () => {
  const w = await W.Workspace.open({ name: "raw-close", mainName: "raw-close-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const att = { "image.png": { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC" } };
  const raw = (d) => JSON.stringify(d?.cells?.find((c) => c.id === "raw")?.attachments ?? null);
  const store = (id) => new Kit.JournalStore(w.main, hdb, id, null, H);
  const out = {};
  for (const kind of ["written", "fresh"]) {
    const path = `/raw-close-${kind}.ipynb`;
    const plain = { name: `raw-close-${kind}`, mode: "python", cells: [{ id: "intro", type: "markdown", code: "Intro" }, { id: "raw", type: "raw", code: "See image.png" }] };
    const doc = { ...plain, cells: [plain.cells[0], { ...plain.cells[1], attachments: att }] };
    const id = (await w.create(path, { content: kind === "fresh" ? doc : plain })).ref;
    if (kind === "written") {
      const s = store(id); await s.load(); await s.release();
      await w.write(path, doc, { base: (await w.read(path)).rev });
    }
    const said = [], cycles = [];
    for (let i = 0; i < 3; i++) {
      const before = await get(w.main, "notebooks", id);
      const pane = mountNotebook(w, path, document.body.appendChild(document.createElement("div")), quiet(said), Promise.resolve(null));
      await pane.ready;
      const shown = !!pane.el.querySelector(".cell");
      // (longer than the autosave's delay: a save the editor asks for on its own has been made)
      await new Promise((r) => setTimeout(r, 1200));
      const js = globalThis.__sbTestPaneJournal(), writer = !!js.writer && !js.readOnly;
      const closed = await pane.release();
      // (the pane doesn't wait for its writer lock to be given back: free before the next opens, so that one may save)
      await js.release();
      await navigator.locks.request(N.writerLockName(id), () => {});
      const after = await get(w.main, "notebooks", id);
      cycles.push({ shown, writer, closed: closed.ok, kept: raw(after) === JSON.stringify(att), same: docValue(after) === docValue(before) });
    }
    const files = (await w.list("/")).map((e) => e.path).filter((p) => p.startsWith(`/raw-close-${kind}`));
    const s = store(id), again = await s.load(); await s.release();
    out[kind] = { files, said, cycles, reloaded: raw(again) === JSON.stringify(att) };
  }
  // A notebook just made, no cells yet (the pane shows a blank one), closed untouched (#21857); then the same with that
  // cell changed, the store refusing the save (a page's tests hook): its own content is still kept as a copy.
  const made = closeOnce(w);
  out.untouched = await made("/made-untouched.ipynb");
  out.typed = await made("/made-typed.ipynb", (pane) => {
    const ta = pane.el.querySelector(".cell textarea");
    ta.value = "x = 1";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // (the blank cell made Markdown, still without text: a change all the same)
  out.retyped = await made("/made-retyped.ipynb", (pane) => {
    const sel = pane.el.querySelector('.cell [data-a="type"]');
    sel.value = "markdown";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  // (Windows line endings, which the editor's text boxes don't keep)
  const crlf = { mode: "python", cells: [{ id: "a", type: "markdown", code: "One\r\nTwo" }, { id: "b", code: "x = 1\r\ny = 2" }] };
  out.crlf = await made("/made-crlf.ipynb", null, crlf);
  out.crlfTyped = await made("/made-crlf-typed.ipynb", (pane) => {
    const ta = [...pane.el.querySelectorAll(".cell textarea")].at(-1);
    ta.value += "\nz = 3";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }, crlf);
  // (a raw cell's kept as they are, beside a code cell's; and a count written otherwise than it is shown)
  out.crlfRaw = await made("/made-crlf-raw.ipynb", null, { mode: "python", cells: [{ id: "a", type: "raw", code: "One\r\nTwo" }, { id: "b", code: "x = 1\r\ny = 2" }] });
  out.counts = await made("/made-counts.ipynb", null, { mode: "python", cells: [{ id: "a", code: "1", n: "01" }, { id: "b", code: "2", n: -3 }, { id: "c", code: "3", n: "90071992547409931" }] });
  // (the file moved, its content kept by Save as a copy…, then closed)
  out.copiedOnce = await made("/made-copied.ipynb", async (pane) => {
    const ta = pane.el.querySelector(".cell textarea");
    ta.value = "x = 1";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    await w.remove("/made-copied.ipynb");
    for (let i = 0; i < 100 && !pane.sayings().actions; i++) await new Promise((r) => setTimeout(r, 50));
    pane.sayings().actions[0].run();
    for (let i = 0; i < 100 && !(await w.list("/")).some((e) => e.path.startsWith("/made-copied (copy)")); i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 200));
  });
  // (…closed while that copy is still being made)
  out.copiedClosing = await made("/made-closing.ipynb", async (pane) => {
    const ta = pane.el.querySelector(".cell textarea");
    ta.value = "x = 1";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    await w.remove("/made-closing.ipynb");
    for (let i = 0; i < 100 && !pane.sayings().actions; i++) await new Promise((r) => setTimeout(r, 50));
    void w.locked(() => new Promise((r) => setTimeout(r, 700)));
    pane.sayings().actions[0].run();
  });
  // (every cell deleted: the editor shows one blank cell, as for a notebook with none, but the record has its cells)
  out.emptied = await made("/made-emptied.ipynb", (pane) => {
    for (let n = pane.el.querySelectorAll(".cell").length; n > 0; n--) pane.el.querySelector('.cell [data-a="del"]').click();
  }, { mode: "python", cells: [{ id: "a", code: "x = 1" }, { id: "b", code: "y = 2" }] });
  return out;
};
window.ready = true;
