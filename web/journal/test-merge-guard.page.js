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
  // (two cells with one id: refused as such, before the merge, nothing written; the store saves the next document)
  {
    const id = crypto.randomUUID();
    const st = new Kit.JournalStore(w.main, hdb, id, { name: "dup", mode: "python", cells: [{ id: "a", code: "x = 1" }] }, H);
    await st.load();
    const before = await get(w.main, "notebooks", id);
    const answer = await st.save({ ...before, cells: [{ id: "a", code: "one" }, { id: "a", code: "two" }], baseRev: before.rev });
    // (and a cell with no id beside two that have theirs)
    const noId = await st.save({ ...before, cells: [{ id: "a", code: "x = 1" }, { id: "b", type: "markdown", code: "# h" }, { code: "y" }], baseRev: before.rev });
    const after = await get(w.main, "notebooks", id);
    const again = await st.save({ ...before, cells: [{ id: "a", code: "one" }, { id: "b", code: "two" }], baseRev: before.rev });
    const saved = await get(w.main, "notebooks", id);
    await st.release();
    out.push({ dup: true, answer, noId, unchanged: after.rev === before.rev && cells(after) === cells(before), saved: cells(saved), again: again?.saved ?? again });
  }
  // (generated documents saved one after another, each from the last, through the history's own merge: every one saved
  // exactly as given (no false refusal), and in every save the merge and its commit in one synchronous step (a microtask
  // queued at the merge hasn't run by the commit: no await between them, where another device's patch could land))
  {
    let seed = 0x5eed;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return seed % n; };
    const text = () => ["", "x", "x = 1", "print('é')", "# t\n\nline", "a".repeat(rnd(40))][rnd(6)];
    const att = () => Object.fromEntries(Array.from({ length: rnd(3) }, (_, i) => [`f${i}.${["png", "svg"][rnd(2)]}`, Object.fromEntries([["image/png", "image/svg+xml", "text/plain"][rnd(3)]].map((m) => [m, btoa(text() + rnd(9))]))]));
    let ids = ["c0", "c1", "c2"];
    const docOf = () => {
      // (cells added, removed and reordered; types and attachments changed)
      if (rnd(3) === 0) ids.push("c" + (3 + rnd(1000)));
      if (rnd(4) === 0 && ids.length > 1) ids.splice(rnd(ids.length), 1);
      if (rnd(3) === 0) ids = ids.slice().sort(() => rnd(3) - 1);
      ids = [...new Set(ids)];
      return { mode: "python", cells: ids.map((id) => { const t = ["code", "markdown", "raw"][rnd(3)]; return t === "code" ? { id, code: text() } : { id, type: t, code: text(), ...(t === "markdown" && rnd(2) ? { attachments: att() } : {}) }; }) };
    };
    const id = crypto.randomUUID();
    const st = new Kit.JournalStore(w.main, hdb, id, { name: "fuzz", mode: "python", cells: [] }, H);
    await st.load();
    const merge = st.history.mergedWith.bind(st.history), commit = st.history.commit.bind(st.history);
    let tick = null, split = 0;
    st.history.mergedWith = (...a) => { const t = { ran: false }; tick = t; queueMicrotask(() => { t.ran = true; }); return merge(...a); };
    st.history.commit = (...a) => { if (tick?.ran) split++; tick = null; return commit(...a); };
    const bad = [];
    let saves = 0;
    for (let i = 0; i < 60; i++) {
      const rec = await get(w.main, "notebooks", id);
      const doc = docOf();
      const answer = await st.save({ ...rec, ...doc, baseRev: rec.rev });
      saves++;
      const now = await get(w.main, "notebooks", id);
      if (typeof answer === "string" || JSON.stringify(N.versionedOf(now)) !== JSON.stringify(N.versionedOf(doc))) bad.push({ i, answer: answer?.saved ?? answer, doc: N.versionedOf(doc), now: N.versionedOf(now) });
    }
    await st.release();
    out.push({ fuzz: true, saves, bad: bad.slice(0, 3), nbad: bad.length, split });
  }
  return out;
};
window.ready = true;
