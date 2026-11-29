// The page for test-merge-guard.mjs: a notebook saved through the real journal store (IndexedDB) whose history's merge
// is made to keep another value than the one saved, as a record compare that misses a change would.
import { W, N, H } from "./all.js";

const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const cells = (doc) => JSON.stringify((doc?.cells ?? []).map((c) => [c.id, c.code]));

window.run = async () => {
  // (the journal turns on only with a writer for each kind it holds)
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "merge-guard", mainName: "merge-guard-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  // (each: how the merge goes wrong, given the history and the document saved)
  const cases = [
    ["the edit dropped (the head kept as it was)", (h) => h.committed()],
    ["a cell the save didn't have added", (h, doc) => h.committed().set({ type: "cell", id: "z", pos: 9, input: "not typed", cell_type: "code" })],
  ];
  const out = [];
  for (const [what, wrong] of cases) {
    const id = crypto.randomUUID();
    const st = new Kit.JournalStore(w.main, hdb, id, { name: "guard", mode: "python", cells: [{ id: "a", code: "x = 1" }] }, H);
    await st.load();
    const before = await get(w.main, "notebooks", id);
    const heads = JSON.stringify(st.history.heads());
    const right = st.history.mergedWith;
    st.history.mergedWith = (doc) => wrong(st.history, doc);
    const answer = await st.save({ ...before, cells: [{ id: "a", code: "x = 2" }], baseRev: before.rev });
    const after = await get(w.main, "notebooks", id);
    const headsAfter = JSON.stringify(st.history.heads());
    // (then the same save with the history's own merge: the store is as it was, and it saves)
    st.history.mergedWith = right;
    const again = await st.save({ ...before, cells: [{ id: "a", code: "x = 2" }], baseRev: before.rev });
    const saved = await get(w.main, "notebooks", id);
    await st.release();
    out.push({ what, answer, unchanged: after.rev === before.rev && cells(after) === cells(before), headsKept: headsAfter === heads, again: again?.saved ?? again, saved: cells(saved) });
  }
  return out;
};
window.ready = true;
