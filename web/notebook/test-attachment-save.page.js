// The page for test-attachment-save.mjs: a notebook saved through the real journal store (IndexedDB), each edit changing
// only a Markdown cell's attachments, then released and loaded again by a new store.
import { W, N, H } from "./all.js";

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
  // (a raw cell's attachments, kept as a Markdown cell's are (audit B1438): saved and reloaded, and kept across an edit
  //  of the raw cell's text alone, the sync path)
  const raw = (code, att) => ({ id: "r", type: "raw", code, attachments: att });
  const bin = { "a.bin": { "application/octet-stream": "AAECAwQFBgc=" } };
  for (const [what, from, to] of [
    ["a raw cell's attachments, an attachment added", raw("data", bin), raw("data", { ...bin, "b.bin": { "application/octet-stream": "CAkK" } })],
    ["a raw cell's text edited, its attachments kept", raw("data", bin), raw("data, edited", bin)],
  ]) {
    const id = crypto.randomUUID();
    let st = new Kit.JournalStore(w.main, hdb, id, { name: "attachments", mode: "python", cells: [from] }, H);
    await st.load();
    const before = await get(w.main, "notebooks", id);
    const answer = await st.save({ ...before, cells: [to], baseRev: before.rev });
    const saved = await get(w.main, "notebooks", id);
    await st.release();
    st = new Kit.JournalStore(w.main, hdb, id, null, H);
    const reloaded = await st.load();
    await st.release();
    out.push({ what, answer: answer?.saved ?? answer, want: to.attachments, saved: saved.cells[0].attachments, reloaded: reloaded.cells[0].attachments,
               text: [saved.cells[0].code, reloaded.cells[0].code, to.code] });
  }
  return out;
};
window.ready = true;
