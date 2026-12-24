// The page for test-entry-switch-browser.mjs: the real notebook over the real CoCalc store on the fake project, wired
// as the CoCalc entry wires it, with real timers. Returns what the project's files and the editor hold.
import { createNotebook, WorkerKernel, CocalcProjectStore, fakeSession, wireEntryWrites } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PATH = "hw/lab1.ipynb", PATH_B = "hw/lab2.ipynb";
const nbText = (src) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null }] });
// (an attach that a later attach overtakes while it loads shows nothing and rejects with navWon (#6278): true then, false
//  if it attached; any other error is thrown)
const overtaken = (p) => p.then(() => false, (e) => { if (e?.navWon) return true; throw e; });
const codeOf = (text) => { try { const c = JSON.parse(text).cells[0].source; return Array.isArray(c) ? c.join("") : c; } catch { return null; } };
const waitFor = async (f, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await sleep(50); } return false; };

// (another notebook B: a minimal store the notebook can show, saving nowhere)
const otherStore = () => ({ load: async () => ({ name: "b", mode: "python", cells: [{ id: "b1", type: "code", code: "b = 1" }] }), save: async () => "saved", subscribe: () => () => {} });

async function setup({ writes = false } = {}) {
  const project = fakeSession({ projectId: "6a1d2c3b-0000-4000-8000-000000000001", files: { [PATH]: nbText("x = 1"), [PATH_B]: nbText("b = 1") } });
  // (a write can be held on the wire: `t.hold()` holds the next writes until `t.release()`; each then goes to the fake,
  //  which compares against the disk as it is then)
  let held = null;
  // (and the next read or version check can be held (`t.holdVerb("read")`, released by `t.releaseVerb("read")`), or
  //  delayed by ms (`t.delayVerb("versions", 1100)`), once each)
  const verbHold = {}, verbDelay = {};
  // (a held call is made at once and its answer held back: what it answers is the disk as it was when it was made)
  const gated = (verb) => async (...a) => {
    const d = verbDelay[verb]; if (d) { if (--d.times <= 0) delete verbDelay[verb]; await sleep(d.ms); }
    const h = verbHold[verb];
    if (!h) return project.files[verb](...a);
    delete verbHold[verb];
    const answer = project.files[verb](...a).then((v) => ({ v }), (e) => ({ e }));
    await h.p;
    const { v, e } = await answer;
    if (e) throw e;
    return v;
  };
  const files = { ...project.files, read: gated("read"), versions: gated("versions"), writeIfUnchanged: async (...a) => { if (held) await held.p; return project.files.writeIfUnchanged(...a); } };
  const holdVerb = (verb) => { let r; verbHold[verb] = { p: new Promise((ok) => (r = ok)), r }; return () => r(); };
  const delayVerb = (verb, ms, times = 1) => { verbDelay[verb] = { ms, times }; };
  const hold = () => { let r; held = { p: new Promise((ok) => (r = ok)), r }; };
  const release = () => { held?.r(); held = null; };
  const store = new CocalcProjectStore({ files, session: project.session, path: PATH, writes });
  const root = document.body.appendChild(document.createElement("div"));
  const dialogRoot = document.body.appendChild(document.createElement("div"));
  const k = new WorkerKernel({ createWorker: () => ({ terminate() {}, postMessage() {} }) });
  const nb = createNotebook(root, { kernel: k, reactive: false });
  const off = wireEntryWrites({ store, notebook: nb, root: dialogRoot, doc: document });
  await nb.attach(store);
  const type = (text) => { const c = nb.cells()[0]; c.ta.value = text; c.ta.dispatchEvent(new Event("input")); };
  const editor = () => nb.cells()[0]?.ta?.value;
  const file = async (p = PATH) => codeOf(new TextDecoder().decode((await project.files.read(p)).bytes));
  const button = (label) => [...dialogRoot.querySelectorAll(".sb-disk-changed button")].find((b) => b.textContent.startsWith(label));
  const done = () => { release(); off(); store.close(); nb.destroy(); root.remove(); dialogRoot.remove(); };
  // (B: a second notebook of the same project, on its own CoCalc store: its file is checked too)
  const storeB = new CocalcProjectStore({ files: project.files, session: project.session, path: PATH_B });
  const offB = wireEntryWrites({ store: storeB, notebook: nb, root: dialogRoot, doc: document }); // (wired as the entry wires each store)
  return { project, store, storeB, nb, type, editor, file, button, done: () => { offB(); storeB.close(); done(); }, hold, release, holdVerb, delayVerb };
}

window.run = async () => {
  const out = { queued: {} };
  // (queued edits: x = 2 written; x = 3 then x = 4 asked for within the 5 s spacing; A -> B; the file changed outside;
  //  back to A before the pending write is sent; then the question, and the choice)
  for (const choice of ["copy", "overwrite"]) {
    const t = await setup();
    t.type("x = 2");
    await waitFor(async () => (await t.file()) === "x = 2");
    t.type("x = 3"); await sleep(700);
    t.type("x = 4"); await sleep(700);
    await t.nb.attach(otherStore());
    t.project.touch(PATH, nbText("x = 333"));
    await t.nb.attach(t.store);
    const asked = await waitFor(() => !!t.button("Overwrite"), 12000);
    const res = { asked, editor: t.editor() };
    if (choice === "copy") {
      t.button("Save as copy").click();
      await waitFor(async () => (await t.project.files.list("hw")).some((x) => x.name.includes("my copy")));
      const name = (await t.project.files.list("hw")).find((x) => x.name.includes("my copy"))?.name;
      res.copy = name ? await t.file(`hw/${name}`) : null;
    } else {
      t.button("Overwrite").click();
      await waitFor(async () => (await t.file()) !== "x = 333", 8000);
    }
    res.file = await t.file();
    out.queued[choice] = res;
    t.done();
  }
  // (a Reload's discarded edits: a conflict resolved with Reload, then x = 3330 typed and undone to x = 333, A -> B -> A
  //  at once, then " + 1" appended: the file must become x = 333 + 1)
  {
    const t = await setup();
    t.type("x = 2");
    await waitFor(async () => (await t.file()) === "x = 2");
    t.project.touch(PATH, nbText("x = 333"));
    t.type("x = 5");
    await waitFor(() => !!t.button("Reload"), 12000);
    t.button("Reload").click();
    await waitFor(() => t.editor() === "x = 333");
    t.type("x = 3330"); await sleep(30); t.type("x = 333");
    await t.nb.attach(otherStore());
    await t.nb.attach(t.store);
    t.type(t.editor() + " + 1");
    await waitFor(async () => (await t.file()) === "x = 333 + 1" || (await t.file())?.includes("x = 2"), 15000);
    out.reload = { file: await t.file(), editor: t.editor() };
    t.done();
  }
  // (two queued edits: x = 2 written; x = 3, x = 4 and x = 5 typed 700 ms apart; A -> B; once x = 3 lands, the file
  //  changed outside or left alone; back to A: x = 5 is shown and saved, with or without a question)
  out.twoQueued = {};
  for (const choice of ["unchanged", "copy", "overwrite"]) {
    const t = await setup();
    t.type("x = 2");
    await waitFor(async () => (await t.file()) === "x = 2");
    t.type("x = 3"); await sleep(700);
    t.type("x = 4"); await sleep(700);
    t.type("x = 5"); await sleep(700);
    await t.nb.attach(otherStore());
    const landed = await waitFor(async () => (await t.file()) === "x = 3", 12000);
    if (choice === "unchanged") {
      await t.nb.attach(t.store);
      const back = t.editor();
      const clean = await waitFor(() => t.store.state === "clean" && !t.store.ownUnsaved());
      out.twoQueued.unchanged = { landed, back, clean, editor: t.editor(), file: await t.file() };
      t.done();
      continue;
    }
    t.project.touch(PATH, nbText("x = 333"));
    await t.nb.attach(t.store);
    const asked = await waitFor(() => !!t.button("Overwrite"), 15000);
    const res = { landed, asked, editor: t.editor() };
    if (choice === "copy") {
      t.button("Save as copy").click();
      await waitFor(async () => (await t.project.files.list("hw")).some((x) => x.name.includes("my copy")));
      const name = (await t.project.files.list("hw")).find((x) => x.name.includes("my copy"))?.name;
      res.copy = name ? await t.file(`hw/${name}`) : null;
    } else {
      t.button("Overwrite").click();
      await waitFor(async () => (await t.file()) !== "x = 333", 8000);
    }
    await sleep(6000); // (any save still chained behind has its turn: nothing older comes after)
    res.file = await t.file();
    out.twoQueued[choice] = res;
    t.done();
  }
  // (Reload while a write is on the wire: x = 2's write held; the file changed outside to x = 333; the check asks;
  //  Reload; A -> B -> A before the write answers; " + 1" appended: the file becomes x = 333 + 1)
  {
    const t = await setup();
    t.hold();
    t.type("x = 2");
    await waitFor(() => t.store.inflight !== null);
    t.project.touch(PATH, nbText("x = 333"));
    await t.store.check();
    await waitFor(() => !!t.button("Reload"), 12000);
    t.button("Reload").click();
    await waitFor(() => t.editor() === "x = 333");
    await t.nb.attach(otherStore());
    await t.nb.attach(t.store);
    const back = t.editor();
    t.release();
    t.type(t.editor() + " + 1");
    await waitFor(async () => (await t.file()) === "x = 333 + 1" || (await t.file())?.includes("x = 2"), 15000);
    out.reloadInflight = { back, file: await t.file(), editor: t.editor() };
    t.done();
  }
  // (asked about x = 3 with x = 2 unsaved; A -> B; the file deleted, or changed again to x = 4; back to A: the question
  //  is about the disk as it is now (deleted: no Reload, no Overwrite, the edit kept; changed: Reload shows x = 4))
  out.staleAsk = {};
  for (const kind of ["deleted", "changed"]) {
    const t = await setup();
    t.project.touch(PATH, nbText("x = 3"));
    t.type("x = 2");
    await waitFor(() => !!t.button("Reload"), 12000);
    await t.nb.attach(otherStore());
    if (kind === "deleted") t.project.disk.delete(PATH); else t.project.touch(PATH, nbText("x = 4"));
    await t.nb.attach(t.store);
    await waitFor(() => !!t.button("Reload"), 5000);
    const res = { editor: t.editor(), reloadDisabled: t.button("Reload")?.disabled, overwriteDisabled: t.button("Overwrite")?.disabled };
    if (kind === "changed") {
      t.button("Reload").click();
      await waitFor(() => t.editor() === "x = 4", 3000);
      res.afterReload = t.editor();
      res.file = await t.file();
    } else {
      res.unsaved = t.store.ownUnsaved();
    }
    out.staleAsk[kind] = res;
    t.done();
  }
  // ---- round 5 (each an invariant: I1 one order per store across showings; I2 no Reload/Overwrite on a version not read
  //  since the file was shown again; I3 a late attach never replaces the editor shown; and no file ever gets the
  //  placeholder's text)
  // (I1: queued edits across two visits: x = 2 saved; x = 3, x = 4 typed; A, B, A; x = 5 typed; B; x = 3 lands; the file
  //  changed outside to x = 333; back to A: x = 5 shown, and written by either choice)
  out.twoVisits = {};
  for (const choice of ["copy", "overwrite"]) {
    const t = await setup();
    t.type("x = 2");
    await waitFor(async () => (await t.file()) === "x = 2");
    t.type("x = 3"); await sleep(700);
    t.type("x = 4"); await sleep(700);
    await t.nb.attach(otherStore());
    await t.nb.attach(t.store);
    t.type("x = 5"); await sleep(700);
    await t.nb.attach(otherStore());
    const landed = await waitFor(async () => (await t.file()) === "x = 3", 12000);
    t.project.touch(PATH, nbText("x = 333"));
    await t.nb.attach(t.store);
    const asked = await waitFor(() => !!t.button("Overwrite") && !t.button("Overwrite").disabled, 15000);
    const res = { landed, asked, editor: t.editor() };
    if (choice === "copy") {
      t.button("Save as copy").click();
      await waitFor(async () => (await t.project.files.list("hw")).some((x) => x.name.includes("my copy")));
      const name = (await t.project.files.list("hw")).find((x) => x.name.includes("my copy"))?.name;
      res.copy = name ? await t.file(`hw/${name}`) : null;
    } else {
      t.button("Overwrite").click();
      await waitFor(async () => (await t.file()) !== "x = 333", 8000);
    }
    await sleep(6000);
    res.file = await t.file();
    out.twoVisits[choice] = res;
    t.done();
  }
  // (I3: A asked; B shown; A changed outside; back to A with its recheck delayed 1.1 s; B again after 240 ms; b = 2 typed
  //  550 ms later: B stays shown, and its file gets b = 2)
  {
    const t = await setup();
    t.project.touch(PATH, nbText("x = 3"));
    t.type("x = 2");
    await waitFor(() => !!t.button("Reload"), 12000);
    await t.nb.attach(t.storeB);
    t.project.touch(PATH, nbText("x = 4"));
    t.delayVerb("versions", 1100);
    const lateA = overtaken(t.nb.attach(t.store));
    await sleep(240);
    await t.nb.attach(t.storeB);
    await sleep(550);
    const before = t.editor();
    const lateOvertaken = await lateA;
    t.type("b = 2");
    await waitFor(async () => (await t.file(PATH_B)) === "b = 2", 12000);
    out.lateAttach = { overtaken: lateOvertaken, before, editor: t.editor(), shownB: t.nb.store === t.storeB, fileB: await t.file(PATH_B) };
    t.done();
  }
  // (I2: A asked (x = 2 here, x = 3 on disk); B; A deleted or changed to x = 4; the recheck on return fails (OFFLINE):
  //  Reload and Overwrite off; the next check that succeeds decides)
  out.failedRecheck = {};
  for (const kind of ["deleted", "changed"]) {
    const t = await setup();
    t.project.touch(PATH, nbText("x = 3"));
    t.type("x = 2");
    await waitFor(() => !!t.button("Reload"), 12000);
    await t.nb.attach(otherStore());
    if (kind === "deleted") t.project.disk.delete(PATH); else t.project.touch(PATH, nbText("x = 4"));
    t.project.fail("OFFLINE", { verbs: ["versions"] });
    await t.nb.attach(t.store);
    await waitFor(() => !!t.button("Reload"), 5000);
    const res = { editor: t.editor(), reloadOff: t.button("Reload")?.disabled, overwriteOff: t.button("Overwrite")?.disabled };
    t.button("Reload")?.click(); await sleep(100);
    res.afterClick = t.editor();
    await t.store.check();
    await sleep(100);
    res.after = { reloadOff: t.button("Reload")?.disabled, overwriteOff: t.button("Overwrite")?.disabled };
    if (kind === "changed") { t.button("Reload").click(); await waitFor(() => t.editor() === "x = 4", 3000); res.reloaded = t.editor(); }
    else res.unsaved = t.store.ownUnsaved();
    out.failedRecheck[kind] = res;
    t.done();
  }
  // (no placeholder ever written: x = 10 typed and undone to x = 1 at once; outside x = 3; checked (asks); B; the next
  //  read and check fail; back to A: the editor isn't the placeholder, and whatever is clicked, the file never gets it)
  {
    const t = await setup();
    t.type("x = 10"); await sleep(30); t.type("x = 1");
    t.project.touch(PATH, nbText("x = 3"));
    await t.store.check();
    await waitFor(() => !!t.button("Reload"), 12000);
    await t.nb.attach(otherStore());
    t.project.fail("OFFLINE", { verbs: ["read", "versions"], times: 2 });
    await t.nb.attach(t.store);
    await sleep(200);
    const res = { editor: t.editor(), overwriteOff: t.button("Overwrite")?.disabled ?? true };
    t.button("Overwrite")?.click();
    await sleep(6000);
    const text = new TextDecoder().decode(t.project.disk.get(PATH)?.bytes ?? new Uint8Array()); // (the disk itself: no call to fail)
    res.placeholder = /Can't open|cocalc-refused/.test(text) || /Can't open/.test(String(t.editor()));
    res.file = codeOf(text);
    out.noPlaceholder = res;
    t.done();
  }
  // (I2: a check out from before the return can't decide: A asked; B; A changed to x = 4, a poll's read held; A changed
  //  again (x = 5) or deleted; back to A, then the held read let go: the question is about x = 5, or the deletion)
  out.heldPoll = {};
  for (const kind of ["changed", "deleted"]) {
    const t = await setup();
    t.project.touch(PATH, nbText("x = 3"));
    t.type("x = 2");
    await waitFor(() => !!t.button("Reload"), 12000);
    await t.nb.attach(otherStore());
    t.project.touch(PATH, nbText("x = 4"));
    const letGo = t.holdVerb("read");
    const poll = t.store.check();
    await sleep(100);
    if (kind === "deleted") t.project.disk.delete(PATH); else t.project.touch(PATH, nbText("x = 5"));
    const back = t.nb.attach(t.store);
    await sleep(100);
    letGo();
    await poll; await back;
    await sleep(100);
    const res = { editor: t.editor(), reloadOff: t.button("Reload")?.disabled, overwriteOff: t.button("Overwrite")?.disabled };
    if (kind === "changed") { t.button("Reload")?.click(); await waitFor(() => t.editor() === "x = 5", 3000); res.reloaded = t.editor(); }
    else res.unsaved = t.store.ownUnsaved();
    out.heldPoll[kind] = res;
    t.done();
  }
  // ---- round 6 (named regressions)
  // (R6-1: no placeholder is ever written: x = 10 typed and undone; B; A changed outside to x = 3; the reopen's reads fail;
  //  a visibility check runs at once; then Overwrite, and Save as copy: the file keeps x = 3, no copy has the placeholder)
  {
    const t = await setup();
    t.type("x = 10"); await sleep(30); t.type("x = 1");
    await t.nb.attach(otherStore());
    t.project.touch(PATH, nbText("x = 3"));
    t.project.fail("OFFLINE", { verbs: ["read", "versions"], times: 2 });
    await t.nb.attach(t.store);
    await t.store.check();
    await sleep(200);
    const res = { editor: t.editor(), overwriteOn: !!t.button("Overwrite") && !t.button("Overwrite").disabled };
    t.button("Overwrite")?.click(); await sleep(300);
    t.button("Save as copy")?.click(); await sleep(300);
    const texts = [...t.project.disk.entries()].map(([path, f]) => [path, new TextDecoder().decode(f.bytes)]);
    res.placeholderInFile = texts.some(([, x]) => /Can't open|cocalc-refused/.test(x));
    res.file = codeOf(new TextDecoder().decode(t.project.disk.get(PATH)?.bytes ?? new Uint8Array()));
    out.r6placeholder = res;
    t.done();
  }
  // (R6-2: an edit to the shown document while the next one loads: B shown; A asked for, its version check delayed
  //  500 ms; b = 2 typed into B meanwhile (B is still shown and editable): B's file gets it, and A is shown after)
  {
    const t = await setup();
    await t.nb.attach(t.storeB);
    t.delayVerb("versions", 500);
    const toA = t.nb.attach(t.store);
    await sleep(50);
    const shownWhileLoading = t.editor();
    t.type("b = 2");
    await toA;
    await waitFor(async () => (await t.file(PATH_B)) === "b = 2", 12000);
    out.r6typeDuringLoad = { shownWhileLoading, editor: t.editor(), fileB: await t.file(PATH_B), shownA: t.nb.store === t.store };
    t.done();
  }
  // (R6-3: overlapping rechecks: A asked (x = 2 here, x = 3 on disk); B; A changed to x = 4 and a poll's read held; A
  //  changed to x = 5; A, B, A; the poll let go; the first recheck's read held; A changed to x = 6, or deleted; that
  //  read let go last: the question is about x = 6, or the deletion, never x = 5)
  out.r6overlap = {};
  for (const kind of ["changed", "deleted"]) {
    const t = await setup();
    t.project.touch(PATH, nbText("x = 3"));
    t.type("x = 2");
    await waitFor(() => !!t.button("Reload"), 12000);
    await t.nb.attach(otherStore());
    t.project.touch(PATH, nbText("x = 4"));
    const letPoll = t.holdVerb("read");
    const poll = t.store.check();
    await sleep(50);
    t.project.touch(PATH, nbText("x = 5"));
    const a1 = overtaken(t.nb.attach(t.store)); // (overtaken or not, by how soon its read comes back: either is fine)
    await sleep(20);
    await t.nb.attach(otherStore());
    const letRecheck = t.holdVerb("read");
    const a2 = t.nb.attach(t.store);
    letPoll(); await poll;
    await sleep(100);
    if (kind === "deleted") t.project.disk.delete(PATH); else t.project.touch(PATH, nbText("x = 6"));
    letRecheck();
    await a1; await a2;
    await sleep(200);
    // (then Reload, at once: no other check in between, as the witness has it)
    t.button("Reload")?.click();
    await waitFor(() => t.editor() === "x = 6" || t.editor() === "x = 5", 3000);
    await sleep(300);
    const res = { editor: t.editor(), reloadOff: t.button("Reload")?.disabled, overwriteOff: t.button("Overwrite")?.disabled, unsaved: t.store.ownUnsaved() };
    out.r6overlap[kind] = res;
    t.done();
  }
  // (typed in place of the "Can't open" note while the file comes back changed: inside the autosave's delay when the
  //  reopen's read answers ("typed"), over an edit saved before ("again"), or with a check's read out, then checked twice
  //  ("poll"); then Overwrite. What is typed stays shown, nothing is written before the choice, and only that after it)
  out.note = {};
  for (const how of ["typed", "again", "poll"]) {
    const t = await setup({ writes: true });
    const was = t.project.disk.get(PATH).bytes;
    t.project.disk.delete(PATH);
    await t.nb.attach(t.store);
    const note = /Can't open/.test(String(t.editor()));
    if (how === "again") { t.type("y = 1"); await sleep(700); }
    t.project.touch(PATH, was); t.project.touch(PATH, nbText("outside"));
    const go = t.holdVerb("read"), p = how === "poll" ? t.store.check() : t.nb.attach(t.store);
    await sleep(100);
    t.type("y = 2"); if (how === "poll") await sleep(700);
    go(); await p; if (how === "poll") await t.store.check();
    await sleep(700);
    const res = { note, cells: t.nb.cells().map((c) => c.ta.value), before: await t.file(), asked: !!t.button("Overwrite") && !t.button("Overwrite").disabled };
    t.button("Overwrite")?.click();
    await waitFor(async () => (await t.file()) !== "outside", 8000); await sleep(300);
    const cells = JSON.parse(new TextDecoder().decode(t.project.disk.get(PATH).bytes)).cells;
    out.note[how] = { ...res, file: cells.map((c) => [c.source].flat().join("")), sameIds: cells.map((c) => c.id).join() === t.nb.cells().map((c) => c.id).join(), left: !!t.button("Overwrite"), unsaved: t.store.unsynced() };
    t.done();
  }
  // (the file reopened while shown, typed meanwhile, its save landed before the old read answers; and the file gone and
  //  back with the same text, nothing typed)
  {
    const t = await setup({ writes: true });
    const go = t.holdVerb("read"), p = t.nb.attach(t.store);
    await sleep(100); t.type("x = 2");
    const landed = await waitFor(async () => (await t.file()) === "x = 2", 8000);
    go(); await p; await sleep(300);
    const kept = t.editor(), f = t.project.disk.get(PATH).bytes;
    t.project.disk.delete(PATH); await t.nb.attach(t.store);
    const note = /Can't open/.test(String(t.editor()));
    t.project.touch(PATH, f); await t.store.check(); await t.store.check(); await sleep(100);
    out.reopened = { landed, kept, note, back: t.nb.cells().map((c) => c.ta.value), state: t.store.state };
    t.done();
  }
  return out;
};

// (after Overwrite the cell in the editor and the one in the file are one cell: a later edit from outside replaces its text,
//  the next edit here is saved, and so is the cell emptied. Typed over the "Can't open" note and asked by a check ("poll")
//  or by a reopen ("reopen", "asked twice": Cancel, then Overwrite), or a plain edit ("plain"); "emptied": no edit from
//  outside, and no other here, before the cell is emptied. All at once, each with its own project)
window.runAfter = async () => Object.fromEntries(await Promise.all(["poll", "reopen", "asked twice", "emptied", "plain"].map(async (how) => {
  const t = await setup({ writes: true });
  const cellsOf = (text) => JSON.parse(text).cells.map((c) => ({ id: c.id, code: [c.source].flat().join("") }));
  const disk = () => new TextDecoder().decode(t.project.disk.get(PATH).bytes);
  const look = () => ({ editor: t.nb.cells().map((c) => ({ id: c.id, code: c.ta.value })), file: cellsOf(disk()), state: t.store.state, unsaved: t.store.unsynced(), asked: !!t.button("Overwrite") });
  const settled = async (code) => { await waitFor(() => cellsOf(disk()).some((c) => c.code === code) && !t.store.unsynced(), 12000); await sleep(700); return look(); };
  const was = t.project.disk.get(PATH).bytes;
  if (how === "plain") { t.type("my text"); t.project.touch(PATH, nbText("outside")); await t.store.check(); }
  else {
    t.project.disk.delete(PATH);
    await t.nb.attach(t.store);
    t.type("my text"); await sleep(700);
    t.project.touch(PATH, was); t.project.touch(PATH, nbText("outside"));
    if (how === "poll" || how === "emptied") await t.store.check(); else await t.nb.attach(t.store);
    if (how === "asked twice") { t.button("Cancel").click(); await sleep(100); }
  }
  await waitFor(() => !!t.button("Overwrite") && !t.button("Overwrite").disabled);
  await sleep(700); // (the autosave answered with the question: nothing is saved but by Overwrite)
  t.button("Overwrite").click();
  const res = { overwritten: await settled("my text") };
  if (how !== "emptied") {
    const next = JSON.parse(disk());
    next.cells[0].source = "next version";
    t.project.touch(PATH, JSON.stringify(next));
    await t.store.check(); await sleep(700); // (past the autosave's delay: what the editor made of it would be saved)
    res.outside = await settled("next version");
    t.type("mine"); res.typed = await settled("mine");
  }
  t.type(""); res.emptied = await settled("");
  t.done();
  return [how, res];
})));
window.ready = true;
