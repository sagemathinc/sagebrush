// The notebook page's session functions, moved out of web/index.html as they were (no behaviour changed): starting a
// notebook's TimeTravel history, a read-only tab's takeover as the writer, and DEV's switch (reopening through the
// journal, the read-only it leaves, a session's recreation, the switch's ownership and its reload).  What they use of
// the page, and the page's state they set, is `p`: index.html gives its own variables through getters and setters, the
// tests (web/notebook/test-journal.page.js) a plain object.

import { withCellIds } from "../notebook/nbformat.js";

/** The page, as these functions see it: its notebook, interpreters, journal helpers, TimeTravel, storage, and the
 * state they read and set (nbHistory, historyQueue, ttUnavailable, textHashFn, writerBarTimer, replaying, replayEnded,
 * docSwitch, docSyncNeedsReload). */
export type PageContext = Record<string, any>;

export function pageSession(p: PageContext) {
  /** how long sync's switch may hold the notebook (ownNotebook) */
  const SWITCH_HOLD_MS = 10_000;
  /** why it can't be changed then */
  const SWITCHING = "Sync is being turned on: this notebook can be changed again in a moment.";
  // (a journal's store keeps its own history, T1 of its every save (notebook/journal.js): shown here, never recorded
  // from the page's changes, and let go, not closed, when another notebook opens: its saves still running finish first)
  let nbJournal: any = null, nbHistoryOff: any = null;
  // While an authored append waits, the history owns the queue of editor
  // changes based on its displayed result. Reuse that queue across visits.
  // A fresh snapshot can still be the old stored text until the saves land.
  const draining = new Map<string, any>();
  function leaveHistory(h: any) {
    if (!h || nbJournal) return;
    const id = h.store?.id;
    if (draining.get(id) === h) return;
    if (!h.pendingKeep || !p.agentHistoryIdle) return h.close();
    draining.set(id, h);
    void (async () => {
      try {
        do {
          await p.agentHistoryIdle(id);
          await h.store.appending;
        } while (h.pendingKeep);
      } finally {
        draining.delete(id);
        if (p.nbHistory !== h) h.close();
      }
    })();
  }
  function showHistory(id: string, h: any) {
    p.nbHistory = h;
    p.kernels.get(id)?.journal?.flushPending(id);
    const off = h.on(() => { if (!p.ttEl.hidden) p.ttRefresh(false); });
    nbHistoryOff = off;
    if (!p.ttEl.hidden) p.ttRefresh(true);
  }
  async function startHistory(id: string) {
    leaveHistory(p.nbHistory);
    const source = p.nb.store;
    nbJournal = p.journalPage.switchJournal(nbJournal, source);
    nbHistoryOff?.();
    nbHistoryOff = null;
    p.nbHistory = null;
    const queue: any[] = p.historyQueue = [];
    const shown = () => p.current.id === id && p.historyQueue === queue;
    const durable = !nbJournal && source?.db && "onHistoryCommit" in source;
    let dirty = false;
    if (durable) source.onHistoryCommit = async () => {
      dirty = true;
      if (p.current.id === id && p.nbHistory && !nbJournal) await p.nbHistory.drain(source.db);
    };
    // (a CoCalc notebook's history has an id of its own, its project's and account's, #22721)
    const historyId = source?.historyId ?? id;
    const existing = nbJournal?.history ?? draining.get(historyId);
    if (existing) {
      showHistory(id, existing);
      return;
    }
    const opening = durable ? null : p.nb.snapshot();
    const hdb = await p.historyDbReady;
    if (!hdb) {
      if (!shown()) return;
      p.ttUnavailable = "TimeTravel needs this browser's storage, which is not available here (a private window of some browsers?).";
      if (!p.ttEl.hidden) p.ttRefresh(true);
      return;
    }
    const store = new p.IdbPatchStore(hdb, historyId, { owner: () => source?.historyOwner?.() ?? null });
    let NotebookHistory: any;
    try { ({ NotebookHistory, textHash: p.textHashFn } = await p.loadHistory()); } catch (e) { return console.warn("history:", e); }
    if (!shown() && !dirty && !queue.length) return;
    await p.agentHistoryIdle?.(id);
    const h = new NotebookHistory(store);
    await h.init();
    const missed = (doc: any) => p.agentMissed?.(id, h.missedKey?.(doc)) ?? undefined;
    if (durable) {
      try {
        do {
          dirty = false;
          await h.drain(source.db, { reconcile: async (record: any) => {
            if (!shown() || !record) return;
            // A file write or an older editor can advance the record without
            // adding a queue entry. Reconcile under the same replay lock.
            // keepVersion compares the versioned content and claims the ID
            // atomically on append, even for a record from before the queue.
            const doc = { ...record, cells: withCellIds(id, record.cells ?? []) };
            const autosaveId = record.historyAutosaveId;
            await h.keepVersion(doc, autosaveId ? { autosaveId } : missed(doc));
          } });
        } while (dirty);
      } catch (e) { console.warn("history: queued for retry", e); }
    } else {
      h.record(opening, h.docOfHead(), missed(opening));
      for (const { doc, base, meta } of queue.splice(0)) h.record(doc, base, meta);
    }
    if (shown()) showHistory(id, h);
    else h.close();
  }
  // (a read-only tab that became the writer: reopened as it, quietly (focus takeover: the tab in use writes), the
  // reader's place kept, the scroll, and nothing of a cursor or a selection: the text may be newer (web/page/handover.ts))
  async function takeOver(store: any, id: string): Promise<void> {
    if (p.current.id !== id || p.nb.store !== store) return;
    p.handover?.takes?.(store);
    const at = p.anchorOf(p.nb);
    try { await p.open(store, id, "browser", p.navIntent?.()); } catch (e: any) {
      // (another notebook was opened meanwhile: it wins, and nothing failed. This store is let go as any left one is, by
      // the notebook shown next (startHistory) or index.html's notOpened: that one may have failed, and this be shown
      // again. Shown still, and not loaded as the writer yet: taken over now)
      if (e?.navWon) return p.nb.store === store && store.writer && !store.ready ? takeOver(store, id) : undefined;
      // (it couldn't be reopened as the writer here: the lock let go at once, so another tab (or this one, reloaded) can
      // take it, rather than held by a tab that never writes; and said (board's C))
      console.warn("notebook:", e);
      await store.release();
      p.handover?.failed?.();
      // (the page's own bar says it, with what can be done (index.html notOpened): kept)
      if (p.notOpened) return;
      p.writerBar.hidden = false;
      p.writerBar.textContent = p.journalPage.TAKEOVER_FAILED;
      p.writerBarHeight();
      return;
    }
    p.restoreAnchor(p.nb, at);
    p.handover?.taken(store);
  }
  // (DEV's switch, after the journal's activation: the notebook shown, if one was opened before it, opened again through
  // the journal, its synced history started (DOC_SYNC is on by then).  Whether it is: a failure lets go of the new store
  // and the old one (their writer locks: another tab, or this page reloaded, can take them), and leaves no store attached,
  // so nothing is editable with nowhere to save it (the correctness review's DEVSW-2))
  async function reopenJournaled() {
    // (one navigation lease over all of it, its cleanup (a detach, the writer locks let go) included: #447 r5c,
    // R5-NAV-2 (2))
    const end = await p.navLease();
    try {
    p.journalOn = true;
    for (;;) {
    // (a notebook being opened here, by a click: waited for, never overtaken, and the one it shows is what is reopened)
    while (p.opening) await p.opening;
    if (!p.current.id || p.current.kind !== "browser" || (p.nb.store?.journaled && p.nb.store.synced)) return true;
    // (one another tab writes: that tab starts its synced history, or this one as it takes over (takeOver, its load))
    if (p.nb.store?.journaled && p.nb.store.readOnly === "other") return true;
    if (p.nb.store) {
      // (the one shown goes on through the journal as it stands on the page: typed in all the while)
      const id = p.current.id, was = p.nb.store;
      let st: any = null;
      try {
        st = was.journaled ? was : await p.storeFor(id);
        if (!st.journaled) throw new Error("the notebook isn't open through the journal");
        if (p.nb.store !== was) { if (st !== was) void st.release().catch(() => {}); continue; }
        await p.nb.moveTo(st);
        p.showWriter(st, id);
        void startHistory(id);
        p.handover?.taken(st);
        return true;
      } catch (e: any) {
        if (e?.navWon) continue;
        if (p.trashTest.pause) await p.trashTest.pause("recovering");
        console.warn("sync: the notebook not taken over by the journal:", e);
        if (p.nb.store === st || p.nb.store === was) p.nb.detach();
        for (const x of new Set([st, was])) if (x?.journaled) try { await x.release(); } catch {}
        return false;
      }
    }
    const id = p.current.id, prev = p.nb.store;
    let st: any = null, overtaken: any;
    // (another notebook opened meanwhile wins: this open is refused if it hasn't left the page yet, and not waited for
    // once overtaken, as its read may never end)
    const gone = new Promise((_, no) => { overtaken = () => no(Object.assign(new Error("another notebook was opened here meanwhile"), { navWon: true })); });
    const intent = p.navIntent?.(overtaken);
    try {
      st = await p.storeFor(id);
      await Promise.race([p.open(st, id, "browser", intent), gone]);
      if (p.nb.store === st && st.journaled) return true;
      throw new Error("the notebook isn't open through the journal");
    } catch (e: any) {
      // (overtaken by a click's open: no failure of the journal's; this one's store let go (once its read ends), and the
      // notebook that one shows looked at again)
      if (e?.navWon) {
        if (st?.journaled && p.nb.store !== st) void st.release().catch(() => {});
        continue;
      }
      if (p.trashTest.pause) await p.trashTest.pause("recovering");
      console.warn("sync: the notebook not reopened through the journal:", e);
      if (p.nb.store && (p.nb.store === st || p.nb.store === prev)) p.nb.detach();
      for (const x of new Set([st, prev])) if (x?.journaled) try { await x.release(); } catch {}
      return false;
    }
    }
    } finally {
      end();
    }
  }
  // (what holds for the notebook shown, the switch's read-only set back from it: read-only with no store attached (nowhere
  // to save), one another tab writes, a quarantined workspace, or a session being recreated)
  function shownReadOnly() {
    return !p.nb.store || !!p.nb.store.viewOnly || !!p.ws?.quarantined || p.replaying || p.docSyncNeedsReload;
  }
  // (a session's recreation (TimeTravel's replay, the reactive recompute): `run` with the notebook owned and read-only,
  // after DEV's switch if it holds it (checked with no await before replaying is set), and never once the switch ended in
  // reload (the correctness review's DEVSW-2-R3: a recreation queued behind it doesn't run, and can't unlock the notebook); the read-only
  // then set back from what holds (shownReadOnly: no store, another tab, quarantine, reload).  Resolves run's result, or
  // null if it didn't run)
  async function recreating(run: () => Promise<any>) {
    while (p.docSwitch) await p.docSwitch;
    if (p.docSyncNeedsReload) {
      p.statusEl.textContent = p.DOC_SYNC_RELOAD;
      return null;
    }
    let endReplay: any;
    p.replayEnded = new Promise((r) => { endReplay = r; });
    p.replaying = true;
    p.nb.setReadOnly(true);
    try {
      return await run();
    } finally {
      p.replaying = false;
      endReplay();
      p.nb.setReadOnly(shownReadOnly());
      if (p.journal.session) p.journal.session.replay = false;
    }
  }
  // (the notebook owned by DEV's switch from its read-only to its last restore (the correctness review's DEVSW-2-R2): it waits for a
  // session's recreation to end, and a recreation asked meanwhile waits for the switch (before it sets `replaying`);
  // returns the release.  Held as a whole meanwhile, one opened then too: another tab may come to write it, and what was
  // changed here just then would be that one's or this one's; what was typed before is saved first (enableDocSync).  But not for good: a
  // switch that takes longer, another tab of this browser asleep with a lock it waits for, goes on without the hold, and
  // that is said; what is typed then is saved as before, or goes with the notebook (notebook.js moveTo))
  async function ownNotebook() {
    while (p.replaying || p.docSwitch) await (p.replaying ? p.replayEnded : p.docSwitch);
    let end: any, held = true;
    const letGo = () => { if (held) { held = false; p.nb.lockEdits(false, SWITCHING); } };
    p.nb.lockEdits(true, SWITCHING);
    p.docSwitch = new Promise((r) => { end = r; });
    const late = setTimeout(() => { letGo(); p.switchLate?.(); }, SWITCH_HOLD_MS);
    return () => { clearTimeout(late); p.docSwitch = null; letGo(); end(); };
  }
  // (the switch's `reload`: the journal's activation began and this page couldn't go on with it: the notebook and the
  // page's controls for it read-only, and said, until a reload)
  function docSyncReload() {
    p.docSyncNeedsReload = true;
    clearTimeout(p.writerBarTimer);
    p.nb.setReadOnly(true);
    p.writerBar.hidden = false;
    p.writerBar.textContent = p.DOC_SYNC_RELOAD;
    p.writerBarHeight();
    p.nbName.readOnly = true;
    p.modeEl.disabled = true;
    p.$("#ttrepro").disabled = true;
    p.$("#ttclear").disabled = true;
    p.$("#ttrevert").disabled = true;
  }
  return { startHistory, takeOver, reopenJournaled, shownReadOnly, recreating, ownNotebook, docSyncReload };
}
