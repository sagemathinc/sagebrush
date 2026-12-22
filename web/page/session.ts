// The notebook page's session functions, moved out of web/index.html as they were (no behaviour changed): starting a
// notebook's TimeTravel history, a read-only tab's takeover as the writer, and DEV's switch (reopening through the
// journal, the read-only it leaves, a session's recreation, the switch's ownership and its reload).  What they use of
// the page, and the page's state they set, is `p`: index.html gives its own variables through getters and setters, the
// tests (web/notebook/test-journal.page.js) a plain object.

/** The page, as these functions see it: its notebook, interpreters, journal helpers, TimeTravel, storage, and the
 * state they read and set (nbHistory, historyQueue, ttUnavailable, textHashFn, writerBarTimer, replaying, replayEnded,
 * docSwitch, docSyncNeedsReload). */
export type PageContext = Record<string, any>;

// While the history module or database loads, a later opener needs the
// committed saves leading up to its snapshot. Keep them in the saving tab
// only. A shared Web Lock advertises the live queue, so ordinary opens never
// wait for a peer and closing the saving tab removes the advertisement.
function pendingSaves(id: string) {
  const name = "sagebrush-history-loading:" + id;
  const owner = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const saves: any[] = [], incoming: any[] = [];
  let channel: BroadcastChannel | undefined, release: (() => void) | undefined;
  const stores = new Map<any, () => void>();
  function saved(doc: any, base: any, autosaveId: string) {
    if (!autosaveId) return;
    if (!channel && navigator.locks && typeof BroadcastChannel === "function") {
      channel = new BroadcastChannel(name);
      channel.onmessage = ({ data }) => {
        if (typeof data?.request === "string") channel?.postMessage({ reply: data.request, owner, saves });
      };
      const done = new Promise<void>(resolve => { release = resolve; });
      void navigator.locks.request(name + ":" + owner, { mode: "shared" }, () => done).catch(() => {});
    }
    const cells = doc.cells.map(({ id, code, type, attachments }: any) =>
      ({ id, code, type, ...(type === "markdown" ? { attachments } : {}) }));
    saves.push({ meta: { autosaveId }, base, doc: { mode: doc.mode, cells }, rev: doc.rev });
  }
  return {
    attach(store: any) {
      if (!store?.loadRecord || store.journaled) return;
      if (stores.has(store)) return;
      stores.set(store, store.subscribe((doc: any, base: any, autosaveId: string) => {
        if (base && autosaveId) incoming.push({ doc, base, rev: doc.rev, meta: { autosaveId } });
      }));
      store.pendingHistorySave = saved;
    },
    hasPending() { return saves.length || incoming.length; },
    ordered(previous: any[]) {
      return [...previous, ...incoming, ...saves].sort((a, b) => a.rev - b.rev);
    },
    close() {
      for (const [store, off] of stores) {
        off();
        if (store.pendingHistorySave === saved) delete store.pendingHistorySave;
      }
      channel?.close();
      release?.();
    },
    async previous(): Promise<any[]> {
      if (!navigator.locks || typeof BroadcastChannel !== "function") return [];
      const { held } = await navigator.locks.query();
      const peers = new Set(held?.flatMap(lock => lock.name?.startsWith(name + ":") ? [lock.name.slice(name.length + 1)] : []));
      peers.delete(owner);
      if (!peers.size) return [];
      const peer = new BroadcastChannel(name);
      const request = owner;
      try {
        return await new Promise<any[]>(resolve => {
          const replies: any[] = [];
          const timeout = setTimeout(() => resolve(replies), 1000);
          peer.onmessage = ({ data }) => {
            if (data?.reply !== request || !Array.isArray(data.saves) || !peers.delete(data.owner)) return;
            replies.push(...data.saves);
            if (peers.size) return;
            clearTimeout(timeout);
            resolve(replies);
          };
          peer.postMessage({ request });
        });
      } finally { peer.close(); }
    },
  };
}

export function pageSession(p: PageContext) {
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
    const unsubscribe = !nbJournal && p.nb.store?.subscribe?.((doc: any, base: any, autosaveId: string) => {
      if (base) h.queueSaved(doc, base, autosaveId);
    });
    nbHistoryOff = () => { off(); if (unsubscribe) unsubscribe(); };
    if (!p.ttEl.hidden) p.ttRefresh(true);
  }
  // A switch can also overtake a cold start. Keep one loader and one
  // ordered queue per notebook, even if its editor has since been detached.
  const loading = new Map<string, { queue: any[]; saves: ReturnType<typeof pendingSaves>; ready: Promise<void> }>();
  async function startHistory(id: string) {
    // (the journal's store let go only if the page now shows another: the same store reattached (a takeover's reload)
    // keeps its lock and its history (the correctness review's CORR-215-1); notebook/journal.js switchJournal)
    leaveHistory(p.nbHistory);
    nbJournal = p.journalPage.switchJournal(nbJournal, p.nb.store);
    nbHistoryOff?.();
    nbHistoryOff = null;
    p.nbHistory = null;
    const existing = nbJournal?.history ?? draining.get(id);
    if (existing) {
      p.historyQueue = [];
      showHistory(id, existing);
      return;
    }
    // (the notebook as it opened: the history caught up to the store's document, from the history's own head, the one
    // version made from the head (this browser's local history, which no other device writes); every later one from
    // the page's base (index.html's "change"))
    let entry = loading.get(id);
    if (!entry) {
      const queue = [{ doc: p.nb.snapshot(), base: "head" }];
      const saves = pendingSaves(id);
      const ready = openHistory(id, queue, saves).finally(() => {
        if (loading.get(id)?.queue === queue) loading.delete(id);
        saves.close();
      });
      entry = { queue, ready, saves };
      loading.set(id, entry);
    } else if (entry.queue.length === 1) {
      entry.queue[0].doc = p.nb.snapshot();
    }
    entry.saves.attach(p.nb.store);
    p.historyQueue = entry.queue;
    return entry.ready;
  }
  async function openHistory(id: string, queue: any[], saves: ReturnType<typeof pendingSaves>) {
    // History broadcasts may arrive before our database is ready.
    const observed = { advanced: false, ids: new Set<string>() };
    const off = p.IdbPatchStore && new p.IdbPatchStore(null, id).subscribe((env: any) => {
      observed.advanced = true;
      if (env.meta?.autosaveId) observed.ids.add(env.meta.autosaveId);
    });
    try { await loadHistory(id, queue, observed, saves); }
    finally { off?.(); }
  }
  async function loadHistory(id: string, queue: any[], observed: { advanced: boolean; ids: Set<string> }, saves: ReturnType<typeof pendingSaves>) {
    const shown = () => p.current.id === id && p.historyQueue === queue;
    const needed = () => shown() || queue.length > 1;
    const hdb = await p.historyDbReady;
    if (!hdb) {
      if (!shown()) return;
      p.ttUnavailable = "TimeTravel needs this browser's storage, which is not available here (a private window of some browsers?).";
      if (!p.ttEl.hidden) p.ttRefresh(true);
      return;
    }
    const store = new p.IdbPatchStore(hdb, id);
    const before = await store.latestVersionTime();
    let NotebookHistory: any;
    try { ({ NotebookHistory, textHash: p.textHashFn } = await p.loadHistory()); } catch (e) { return console.warn("history:", e); }
    if (!needed()) return;
    // (one history of a notebook per tab: an agent's write's own, opened while the page didn't show it, closed first)
    await p.agentHistoryIdle?.(id);
    if (!needed()) return;
    const previous = await saves.previous().catch(() => []);
    // Two loaders can finish together with the same handed-off ids.
    // Serialize reading and appending that batch until it is visible to
    // the next loader. The editor remains usable while appends drain.
    const replay = async () => {
      const h = new NotebookHistory(store);
      await h.init();
      if (!needed()) return h.close();
      const [opening, ...local] = queue.splice(0);
      const ordered = saves.ordered(previous);
      // A fresh notebook starts at the first save's base, even if we opened
      // on a later save. Never replay an old opening over a newer head.
      if (!h.head() || (!ordered.length && !observed.advanced && h.head() === before)) {
        const doc = ordered[0]?.base ?? opening.doc;
        h.record(doc, h.docOfHead(), p.agentMissed?.(id, h.missedKey?.(doc)) ?? undefined);
      }
      // Store revisions order the handoff across tabs. Still-unwritten
      // local flushes follow in page order, with their original bases.
      h.recordBatch([...ordered, ...local], observed.ids);
      // A return while the appends drain needs a new queue.
      loading.delete(id);
      if (shown()) showHistory(id, h);
      else h.close();
    };
    if (!navigator.locks || (!previous.length && !saves.hasPending())) return replay();
    await navigator.locks.request("sagebrush-history-replay:" + id, async () => {
      await replay();
      await store.appending;
    });
  }
  // (a read-only tab that became the writer: reopened as it, quietly (focus takeover: the tab in use writes), the
  // reader's place kept: the scroll, the cell that had the focus and where in it (board's 2); then what was typed
  // meanwhile typed again there (web/page/handover.ts))
  async function takeOver(store: any, id: string) {
    if (p.current.id !== id || p.nb.store !== store) return;
    const ta = document.activeElement as HTMLTextAreaElement | null;
    const at = p.anchorOf(p.nb), focused = (ta?.closest?.("#cells .cell") as any)?.cell?.id ?? null;
    const sel = focused && ta?.tagName === "TEXTAREA" ? [ta.selectionStart, ta.selectionEnd] : null;
    try { await p.open(store, id); } catch (e) {
      // (it couldn't be reopened as the writer here: the lock let go at once, so another tab (or this one, reloaded) can
      // take it, rather than held by a tab that never writes; and said (board's C))
      console.warn("notebook:", e);
      await store.release();
      // (and the input kept for this takeover, which can't be applied now: said with it, never dropped without a word)
      const lost = p.handover?.failed?.() ?? 0;
      p.writerBar.hidden = false;
      p.writerBar.textContent = p.journalPage.TAKEOVER_FAILED + (lost && p.inputNotApplied ? " " + p.inputNotApplied(lost) : "");
      p.writerBarHeight();
      return;
    }
    p.restoreAnchor(p.nb, at);
    if (focused) {
      const back = ([...document.querySelectorAll("#cells .cell")].find((el: any) => el.cell?.id === focused) as any)?.cell?.ta as HTMLTextAreaElement | undefined;
      back?.focus({ preventScroll: true });
      if (back && sel) try { back.setSelectionRange(sel[0], sel[1]); } catch {}
    }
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
    if (!p.current.id || p.current.kind !== "browser" || (p.nb.store?.journaled && p.nb.store.synced)) return true;
    const id = p.current.id, prev = p.nb.store;
    let st: any = null;
    try {
      st = await p.storeFor(id);
      await p.open(st, id);
      if (p.nb.store === st && st.journaled) return true;
      throw new Error("the notebook isn't open through the journal");
    } catch (e) {
      if (p.trashTest.pause) await p.trashTest.pause("recovering");
      console.warn("sync: the notebook not reopened through the journal:", e);
      if (p.nb.store && (p.nb.store === st || p.nb.store === prev)) p.nb.detach();
      for (const x of new Set([st, prev])) if (x?.journaled) try { await x.release(); } catch {}
      return false;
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
  // returns the release)
  async function ownNotebook() {
    while (p.replaying || p.docSwitch) await (p.replaying ? p.replayEnded : p.docSwitch);
    let end: any;
    p.docSwitch = new Promise((r) => { end = r; });
    return () => { p.docSwitch = null; end(); };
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
