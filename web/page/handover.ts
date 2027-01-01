// Focus takeover: the tab of this browser a person is using takes its document's writer lock at once, and the tab that
// had it follows (read-only, still showing every change, saying nothing) until it is used again (web/journal/store.js:
// writerLock's enqueue and passOn, the store's yieldLock).  One channel per document, named as its lock is:
//   want {tab, at, q?}: this tab was used (`at`: when) and doesn't write the document: the writer hands it over, once
//     the want answers its question (`q`, below);
//   front {tab, at, q?}: the same of a tab only brought to the front, not used yet: not while a cell runs or waits at the
//     writer's, which says so (`busy`); a writer that doesn't know it says nothing, and keeps its turn;
//   busy {tab, to}: no, something runs here (the tab asks on for a moment, as that may only be planned, then follows);
//   writer {tab}: this tab writes it now (its want answered);
//   who-wants {q?}: a writer back from being frozen or hidden, or about to let go (`q`: its question's id): a used tab
//     still waiting asks again, with that id (a want sent while it was frozen may never have reached it; the lock is
//     let go only for a want that answers the writer's current question);
//   bye {tab}: this tab is gone, or shows another document now.
// A tab granted the lock while another was used more recently and wants it passes it on (passOn), once that want
// answers its own question as below (up to 500 ms, the lock held and no tab writing meanwhile), so the lock goes to the tab in use, not to whichever was first in the lock's
// queue.  What is typed into the tab in use before it
// writes changes nothing, goes to nothing of the page's and isn't kept: from the first moment the cells look as they are, not
// editable, and one line says so (`taking`, page/taking-over.ts), until they can be edited.  Then the newest text is shown,
// no cell has the focus, and the person clicks where they want to write: nothing of a cursor, a selection or a key from
// before is used, as the text may have changed under it.  There is one way in (`begins`) and one out (`ends`), however the
// tab comes to write: a click or a key in it, its coming to the front (only while no cell of the writer's runs or waits),
// an agent's edit, or the lock granted to it unasked.
// A click, or coming to the front, asks for the lock already, so it is mostly there before the first key.

import { docValue, ENVELOPE, showsRecord } from "../workspace/notebook-form";
import { authorOf, type Author } from "../workspace/author";
/** What the page gives: where its document is used, and how it saves, follows and takes over. */
export type HandoverPage = {
  /** Where the document's use is noticed (its cells). */
  view: HTMLElement;
  /** Everything typed here so far saved (the page's pending save made, and waited for); rejects if a save failed. */
  quiesce(): Promise<void>;
  /** Read-only now, at once (before the handover's first wait). */
  hold(): void;
  /** This tab follows another now: read-only, quiet, and told when it is granted the lock again. */
  follow(): void;
  /** Whether the cells can't be edited now. */
  readOnly(): boolean;
  /** Whether a cell runs here or waits to: another tab's only coming to the front doesn't take the document then. */
  busy(): boolean;
  /** `f` called each time that changes, in the very step that changes it; gives what ends that. */
  onReadOnly(f: () => void): () => void;
  /** The document is changing tabs: the page shows that its cells can't be edited for a moment, and that what is typed isn't
   * kept.  As it is over, `refused`: whether anything was, which may have been too quick to be seen. */
  taking(on: boolean, refused?: boolean): void;
  /** The document shown, and the document `doc` shown in its place as a change made here (saved, recorded): what a
   * whole write asked of this tab while it writes the document is made with (Workspace.write under sync's journal).
   * `takeBack`: a write that couldn't be saved undone: `was`, the document before it, shown again, but for what changed
   * here since `wrote`, the document as the write left it.
   * Without them, this tab answers no such write; a shown document of null (the page can't save it now) answers it
   * "lost", nothing changed. */
  shownDoc?(): any;
  replaceDoc?(doc: any): void;
  /** why the notebook can't be changed just now, by anyone; null: it can */
  heldWhy?(): string | null;
  takeBack?(was: any, wrote: any): void;
};

/** The bounds of the whole writes a tab answers: requests kept (answered ones for WRITE_KEEP_MS), how long a `ready`
 * waits for its commit, and a document's cells and size. */
// (a tab only brought to the front: how long it asks for the document, and waits for one being let go)
const LOOK_MS = 2000, LET_GO_MS = 10_000;
const WRITE_MAX = 64, WRITE_KEEP_MS = 60_000, READY_MS = 5000, DOC_CELLS = 10_000, DOC_CHARS = 32 * 2 ** 20;
/** A document as a whole write gives it: {cells: [...]} of cells each {type?, code?, ...}, bounded. */
function docOk(d: any): boolean {
  if (!d || typeof d !== "object" || Array.isArray(d) || !Array.isArray(d.cells) || d.cells.length > DOC_CELLS) return false;
  if (!d.cells.every((c: any) => c && typeof c === "object" && !Array.isArray(c) && (c.code === undefined || typeof c.code === "string") && (c.type === undefined || c.type === "code" || c.type === "markdown" || c.type === "raw"))) return false;
  if (d.mode !== undefined && typeof d.mode !== "string") return false;
  try { return JSON.stringify(d).length <= DOC_CHARS; } catch { return false; }
}
// (two documents equal as whole documents: every field but the store's envelope, each cell whole)
const sameDoc = (a: any, b: any) => docValue(a) === docValue(b);
// (cells shown over a record with none: at most the one blank cell it's shown with, which showsRecord takes for no change
// whoever put it there, so which one it is is asked beside it)
const overNone = (shown: any, rec: any) => !rec.cells?.length && !!shown.cells?.length;
// (a record as a document: the store's own fields left out)
const plainDoc = (r: any) => { if (!r) return null; const { j: _j, hash: _h, unjournaled: _u, rev: _r, updated: _d, baseRev: _b, at: _a, from: _f, proof: _p, ...doc } = r; return doc; };

export function writerHandover(page: HandoverPage) {
  const tab = Math.random().toString(36).slice(2);
  let store: any = null, ch: BroadcastChannel | null = null, lastUse = 0, wanting = false, handing = false, composing = false;
  // (while this tab wants it: asked again every second until a tab says it writes (a writer still loading, or one that
  // missed the message, answers then).  Always with when this tab was really last used: the last tab used wins, so a
  // want another tab's use overtook never takes the lock from the tab being typed in; it waits until this tab is used
  // again (a later `at`) or the writer lets go)
  // (`looked`: only brought to the front so far, at `inFront`, not used)
  let reask: ReturnType<typeof setInterval> | null = null, lastPost = 0, looked = false, inFront = 0;
  const want = (q?: string) => { lastPost = Date.now(); post({ t: looked ? "front" : "want", tab, at: lastUse, ...(q ? { q } : {}) }); };
  // (`byAgent`: an agent's edit asks for it, beside the person or alone: that one stays when the person leaves)
  let byAgent = false;
  const startWanting = () => {
    if (wanting) return;
    wanting = true;
    begins();
    want();
    // (still wanting while its own takeover reloads; asked again only while it follows)
    // (the person gone to another window before it came: no longer asked for, and followed as before)
    reask ??= setInterval(() => {
      if (!wanting) return stopWanting();
      if (!byAgent && follows() && !document.hasFocus()) { post({ t: "bye", tab }); stopWanting(); return ends(); }
      if (follows()) want();
    }, 1000);
  };
  // (`backAt`: when this tab itself last came to the front: a tab only looked at before that is no longer the one looked at)
  let backAt = 0;
  const stopWanting = () => { wanting = byAgent = looked = false; if (reask) clearInterval(reask); reask = null; clearInterval(looking); };
  // (only looked at: shown as changing tabs at once, so that no key before it does goes unsaid, and no more once the writer
  // says it's busy, or says nothing for a moment; asked on till LOOK_MS, then followed)
  let looking: ReturnType<typeof setInterval> | undefined, heardAt = 0;
  const look = () => {
    looked = true;
    lastUse = inFront = Date.now(); heardAt = 0;
    startWanting();
    clearInterval(looking);
    looking = setInterval(() => {
      if (!looked || !wanting) return clearInterval(looking);
      if (!document.hasFocus()) return left();
      if (!follows()) return;
      const now = Date.now();
      // (a writer that lets go may take a while to save first: waited for)
      if (heardAt ? now - heardAt > LET_GO_MS : now - inFront > LOOK_MS) { post({ t: "bye", tab }); stopWanting(); return ends(); }
      if (!heardAt && now - inFront > 250) ends();
      want();
    }, 100);
  };
  // (other tabs' wants not yet answered: tab -> when it was used (`at`) and when its want was last heard; and those this
  // tab already passed the lock on for)
  // (`q`: the question the want answered, if it answered one)
  const wants = new Map<string, { at: number; heard: number; q: string | null; front: boolean }>(), passed = new Set<string>();
  // (each want heard, told to whoever waits for the answer to a question: asked again before letting go, below)
  const onWant = new Set<() => void>();
  // (a want used later than this tab's own last use: only that one takes the lock from this tab; and only while it is
  // still being asked (heard in the last 2.5 s: one is asked again every second): a tab that died with a want left
  // can't hold the lock away for ever)
  const later = (w: { at: number; front: boolean }) => w.at > lastUse && !(w.front && (page.busy() || w.at < backAt));
  const fresh = (w: { heard: number }) => Date.now() - w.heard < 2500;
  const standing = () => [...wants.values()].some((w) => later(w) && fresh(w));
  const post = (m: object) => { try { ch?.postMessage(m); } catch {} };
  const writes = () => !!store?.writer && !!store.ready;
  const follows = () => !!store?.journaled && store.readOnly === "other";

  // (the store shown, from showWriter: a new channel for a new document)
  function bind(st: any): void {
    // (the same store shown again (showWriter after a load): a want heard while it was still loading answered now)
    if (st === store) { if (on && writes()) ready(); return void handOver(); }
    if (store) store.passOn = null;
    // (leaving this document: asks its writer to drop this tab's want, as for a tab gone; a writer paused or frozen
    // meanwhile may not hear it, and its question below is what keeps the lock then)
    post({ t: "bye", tab });
    ch?.close();
    ch = null; store = st; stopWanting(); ends(); wants.clear(); passed.clear();
    if (!st?.journaled || typeof BroadcastChannel !== "function") return;
    hearReadOnly();
    ch = new BroadcastChannel(st.kind.lockPrefix + st.id);
    ch.onmessage = (ev) => heard(ev.data);
    // (granted the lock while another tab wants it: that want asked again first, as before letting go (the lock held
    // meanwhile), and passed on only for a want that answers by id, and for once)
    st.passOn = async () => {
      if (confirming || !standing()) return false;
      confirming = true;
      let q: string | null = null;
      try { q = await confirmed(); } finally { confirming = false; }
      if (!q || store !== st) return false;
      for (const [t, w] of wants) if (w.q === q && later(w) && fresh(w) && !passed.has(t + w.at)) { passed.add(t + w.at); return true; }
      return false;
    };
  }
  function heard(m: any) {
    if (m && (m.t === "write" || m.t === "commit")) return void onWrite(m);
    if (!m || typeof m.tab !== "string" && m.t !== "who-wants") return;
    // (a want that answers no question keeps the answer its tab gave before: the same tab, still wanting (each tab's
    //  messages come in order, so it is newer than that answer), typed in again while this one saved; a tab that moved
    //  on said bye, which forgets it)
    if ((m.t === "want" || m.t === "front") && typeof m.at === "number") { wants.set(m.tab, { at: m.at, heard: Date.now(), q: typeof m.q === "string" ? m.q : wants.get(m.tab)?.q ?? null, front: m.t === "front" }); if (m.t === "front" && writes() && page.busy()) post({ t: "busy", tab, to: m.tab }); for (const f of [...onWant]) f(); void handOver(); }
    else if (m.t === "writer" || m.t === "bye") wants.delete(m.tab);
    else if (m.t === "who-wants" && wanting) { if (looked && typeof m.q === "string") { heardAt ||= Date.now(); begins(); } want(typeof m.q === "string" ? m.q : undefined); }
    else if (m.t === "busy" && m.to === tab && looked && follows()) { heardAt = 0; ends(); }
  }
  // (a want asked again before the lock is let go for it: who-wants posted with a new question id, and a want that
  // answers it (the same id) within 500 ms, from a tab used later than this one.  A tab still waiting answers at once; a
  // tab that moved on (another document shown) or is gone doesn't, and a want sent before the question (one queued
  // while this writer was paused or frozen, delivered late) carries no answer to it: for wants answered by id, a tab
  // that moved on never gets the lock.  Resolves the question's id once a want answers it, else null; either way the
  // wants that didn't answer it are dropped, so none of them is a candidate any more)
  let confirming = false;
  // (a want answering question q: still here (no bye since), from a tab used later than this one, and fresh)
  const answers = (q: string) => [...wants.values()].some((w) => w.q === q && later(w) && fresh(w));
  const confirmed = () => new Promise<string | null>((done) => {
    const q = Array.from(crypto.getRandomValues(new Uint32Array(2)), (x) => x.toString(16).padStart(8, "0")).join("");
    const finish = (ok: boolean) => {
      clearTimeout(timer); onWant.delete(check);
      for (const [t, w] of wants) if (w.q !== q) wants.delete(t);
      done(ok ? q : null);
    };
    const check = () => { if (answers(q)) finish(true); };
    const timer = setTimeout(() => finish(answers(q)), 500);
    onWant.add(check);
    post({ t: "who-wants", q });
  });
  // (another tab wants it: the want asked again, everything typed here saved, then the lock let go, still only for a
  // want answering that question: its tab gone meanwhile (a bye while this one saved), the lock is kept; a want heard
  // while this tab is still taking over is answered once it has (taken))
  async function handOver() {
    const st = store;
    if (!st || !writes() || handing || confirming || !standing()) return;
    confirming = true;
    let q: string | null = null;
    try { q = await confirmed(); } finally { confirming = false; }
    if (!q || store !== st || !writes() || handing) return;
    const asked = q;
    if (!answers(asked)) return;
    handing = true; usedHanding = false;
    page.hold();
    begins(false);
    let done = false;
    try {
      // (asked again just before letting go, with nothing in between: a want still answering this question, or the lock
      // is kept (this tab used meanwhile, later than it, or its tab gone))
      done = await st.yieldLock(async () => {
        // (an unfinished composition (IME) ended first, so its text is in the cell: leaving the field commits it)
        if (composing) (document.activeElement as HTMLElement | null)?.blur?.();
        await page.quiesce();
      }, () => answers(asked));
    } finally {
      handing = false;
    }
    if (store !== st) return;
    page.follow();
    // (used here while it was letting go: if it kept the lock, typing goes on; else asked for as any use)
    if (!done) return ready();
    if (usedHanding) return startWanting();
    stopWanting();
    ends();
  }
  // (a person's use of this tab: only real input (isTrusted) while this window has the focus; a page's own focus, a
  // tab opened in the background isn't a use; one brought to the front is, below)
  function used(ev: Event) {
    if (!ev.isTrusted || !document.hasFocus()) return;
    const was = looked;
    lastUse = Date.now();
    looked = false;
    if (handing) usedHanding = true;
    // (used again while it still wants it: asked again now with the new time, at most every quarter second)
    else if (follows()) { if (!wanting) startWanting(); else if (was || Date.now() - lastPost > 250) { begins(); want(); } }
  }
  // (the document changing tabs, `on`: shown, and no key reaches the page's cells meanwhile)
  let usedHanding = false, refused = false, on = false, takes = true, settling: ReturnType<typeof setTimeout> | null = null;
  // (`over`: this tab takes the document over, or else lets it go: if it keeps it after all, its cursor stays as it is)
  function begins(over = true) {
    takes = over;
    if (settling) clearTimeout(settling);
    settling = null;
    if (!on) { refused = false; page.taking((on = true)); }
  }
  function ends() {
    if (settling) clearTimeout(settling);
    settling = null;
    if (on) page.taking((on = false), refused);
  }
  // (this tab writes: ended once its cells can be edited; taken over, no cell has the focus.  Not for ever: cells read-only for
  // another reason say that themselves)
  function ready() {
    if (!on || settling) return;
    if (page.readOnly()) settling = setTimeout(editable, 10_000);
    else editable();
  }
  function editable() {
    const at = document.activeElement as HTMLElement | null;
    if (takes && at && page.view.contains(at)) at.blur();
    ends();
  }
  // (in the step that makes the cells editable, so that they never are while they're shown as not; asked for with the first
  // document, as the page may make this before its notebook)
  let offReadOnly: (() => void) | null = null;
  const hearReadOnly = () => { offReadOnly ??= page.onReadOnly(() => { if (on && !page.readOnly()) editable(); }); };
  // (a key, a paste, a cut or a drop meanwhile: none for the page, and nothing of it done by the browser (`beforeinput`: any
  // edit, whatever keys make it); its shortcuts that edit nothing (a reload, a copy) stay its own)
  function stop(ev: Event) {
    if (!on || !ev.isTrusted) return;
    ev.stopImmediatePropagation();
    const k = ev as KeyboardEvent;
    if (ev.type !== "keydown" || !((k.ctrlKey || k.metaKey) && /^[^sxvyz]$/i.test(k.key)) && !/^F\d+$/.test(k.key)) { ev.preventDefault(); if (!/^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(k.key)) refused = true; }
  }
  // (every listener this handover adds, kept so dispose removes them all: a page may make one per document it shows
  // and let it go, the agents chat's panes)
  const listening: [EventTarget, string, EventListener, boolean][] = [];
  const listen = (target: EventTarget, type: string, f: (ev: any) => void, capture = false) => { target.addEventListener(type, f, capture); listening.push([target, type, f, capture]); };
  listen(page.view, "pointerdown", (ev) => { used(ev); }, true);
  for (const t of ["keydown", "paste", "cut"]) listen(page.view, t, (ev) => { used(ev); stop(ev); }, true);
  for (const t of ["beforeinput", "drop"]) listen(page.view, t, stop, true);
  listen(page.view, "compositionstart", () => { composing = true; });
  listen(page.view, "compositionend", () => { composing = false; });
  // (back from being frozen, or shown again: a want sent meanwhile may not have arrived)
  const again = () => { if (writes()) post({ t: "who-wants" }); };
  listen(document, "resume", again);
  // (this tab brought to the front: as a use of it, once it has the focus, so the lock is there before the first key; but the
  // writer keeps its turn while it runs a cell.  A tab opened in front has none: it only follows until
  // it is used)
  let front = false;
  const fronted = (ev: Event) => { if (!front || !ev.isTrusted || !document.hasFocus()) return; front = false; backAt = Date.now(); if (!follows()) return; if (wanting && !looked) { lastUse = Date.now(); want(); } else look(); };
  listen(document, "visibilitychange", (ev) => { front = document.visibilityState === "visible"; if (front) { again(); fronted(ev); } else left(); });
  listen(globalThis, "focus", fronted);
  // (left again before it was used: no longer asked for; once the lock is granted, it takes over all the same)
  const left = () => { if (looked && follows() && !document.hasFocus()) { post({ t: "bye", tab }); stopWanting(); ends(); } };
  listen(globalThis, "blur", left);
  listen(globalThis, "pagehide", () => post({ t: "bye", tab }));

  // A whole write of the document asked by a page of this browser (Workspace.write under sync's journal, design r3),
  // made here while this tab writes it: one at a time, in two phases.  `write {req, ref, doc, base}`: what was typed
  // here saved first, then the base checked against the record, and `ready` (nothing changed yet); `commit {req, ref}`
  // (sent by the asking page once it checked the path and the grant again): the document shown and saved, and `wrote`.
  // Every message is untrusted input, checked whole (its exact shape, sizes, this document); this tab's own checks as
  // the writer (the lock held, loaded, no hand-over begun) made after every wait and right before the change; each
  // request answered by one outcome, kept a while (bounded) and given again to a request asked again.  The asking page
  // trusts no answer for an ok: it reads the record.
  type Asked = { at: number; state: "preparing" | "ready" | "committing" | "done"; base: number | null; doc: any; rec?: any; blank?: string; readyAt?: number; outcome?: any; author?: Author };
  const asked = new Map<string, Asked>();
  let writing: Promise<unknown> = Promise.resolve();
  const prune = () => {
    const now = Date.now();
    for (const [k, w] of asked) if (w.state === "done" && now - w.at > WRITE_KEEP_MS) asked.delete(k);
    for (const [k, w] of asked) { if (asked.size <= WRITE_MAX) break; if (w.state === "done") asked.delete(k); }
  };
  const reqOk = (r: unknown) => typeof r === "string" && r.length > 0 && r.length <= 64;
  const shape = (m: any, keys: string) => !!m && typeof m === "object" && !Array.isArray(m) && Object.keys(m).sort().join(",") === keys;
  const holds = (st: any) => !!st && store === st && writes() && !st.yielding && !st.released && !handing;

  // (tests: the holder held at `stage`, loopback pages only, test-notebook-write-journal.mjs)
  const pause = async (stage: string, req: string) => {
    const f = (globalThis as any).__sbTestWritePause;
    if (typeof f === "function" && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) await f(stage, req);
  };
  function onWrite(m: any) {
    const st = store;
    if (!st || !page.shownDoc || !page.replaceDoc || !page.takeBack) return;
    prune();
    if (m.t === "write") {
      // (an agent's write carries its author (S6): this tab's TimeTravel keeps the version before it and its result with
      // it; an author that isn't one, ignored as any malformed ask is, so nothing is written)
      const author = "author" in (m ?? {}) ? authorOf(m.author) : undefined;
      if (author === null || !shape(m, author ? "author,base,doc,ref,req,t" : "base,doc,ref,req,t") || !reqOk(m.req) || m.ref !== st.id || !(m.base === null || (Number.isSafeInteger(m.base) && m.base >= 0)) || !docOk(m.doc)) return;
      const had = asked.get(m.req);
      if (had) {
        if (had.state === "done") post(had.outcome);
        else if (had.state === "ready") post({ t: "ready", req: m.req });
        return;
      }
      // (only the writer answers: a tab that follows leaves it to the one that writes)
      if (!holds(st) || asked.size >= WRITE_MAX) return;
      const w: Asked = { at: Date.now(), state: "preparing", base: m.base, doc: m.doc, ...(author ? { author } : {}) };
      asked.set(m.req, w);
      writing = writing.then(() => prepare(m.req, w, st), () => prepare(m.req, w, st));
    } else {
      if (!shape(m, "ref,req,t") || !reqOk(m.req) || m.ref !== st.id) return;
      const w = asked.get(m.req);
      if (!w) return;
      if (w.state === "done") return void post(w.outcome);
      if (w.state !== "ready" || Date.now() - (w.readyAt ?? 0) > READY_MS) return;
      w.state = "committing";
      writing = writing.then(() => commit(m.req, w, st), () => commit(m.req, w, st));
    }
  }
  function end(req: string, w: Asked, outcome: any) {
    w.state = "done"; w.outcome = outcome; w.doc = null; w.rec = null; w.at = Date.now();
    post(outcome);
    // ("lost": this tab no longer writes the document and did nothing: not kept, so the request asked again goes to the
    // tab that writes it now, never answered "lost" again from here)
    if (outcome.t === "lost") asked.delete(req);
  }
  async function prepare(req: string, w: Asked, st: any) {
    if (!holds(st)) return end(req, w, { t: "lost", req });
    try {
      await page.quiesce();
    } catch (e) {
      return end(req, w, { t: "failed", req, why: `what was typed there couldn't be saved first (${String((e as Error)?.message ?? e).slice(0, 200)})` });
    }
    // (what is shown once all is saved: a blank cell shown over a record with none is that record's only while it's this
    // very one. Another put in its place since is the person's)
    const saved = holds(st) ? docValue(page.shownDoc!()) : "";
    await pause("prepare", req);
    if (!holds(st)) return end(req, w, { t: "lost", req });
    const rec = await st.loadRecord().catch(() => null);
    if (!holds(st)) return end(req, w, { t: "lost", req });
    if (!rec) return end(req, w, { t: "failed", req, why: "its record couldn't be read" });
    // (typed here since that save, or a base that isn't the record's revision: a conflict, with what is there now)
    const shown = page.shownDoc!();
    if (shown == null) return end(req, w, { t: "lost", req });
    // (a cell shown over a record with none: that very blank one, or a conflict)
    const none = overNone(shown, rec), blank = none && showsRecord(rec, shown) && docValue(shown) === saved ? saved : undefined;
    if (!(none ? blank : showsRecord(rec, shown)) || (w.base !== null && rec.rev !== w.base)) return end(req, w, { t: "conflict", req, current: plainDoc(rec) });
    // (an agent's write: only while this notebook's TimeTravel is recording, its latest version the notebook as it is
    // now (every save is one under the journal), so the state before the change is kept; else refused, nothing written)
    if (w.author && !(await st.recordingHolds?.(rec).catch(() => false))) return end(req, w, { t: "failed", req, why: "TimeTravel isn't recording this notebook now (paused, or still catching up), so an agent's change to it couldn't be kept in its history" });
    if (w.author && st.history?.fitsCommit && !st.history.fitsCommit({ ...w.doc, mode: w.doc.mode ?? rec.mode }, rec, { author: w.author, step: "after" })) return end(req, w, { t: "failed", req, why: "this change with its author is too large for TimeTravel to keep and sync as one version" });
    if (!holds(st)) return end(req, w, { t: "lost", req });
    w.rec = rec; w.blank = blank; w.state = "ready"; w.readyAt = Date.now();
    post({ t: "ready", req });
    // (a commit that never comes: let go after READY_MS, nothing changed)
    setTimeout(() => { if (w.state === "ready") end(req, w, { t: "lost", req }); }, READY_MS + 100);
  }
  // (the record an agent's write was made over, shown again in place of the write, what was typed here since kept; not
  // over another document shown meanwhile)
  function revert(w: Asked, wrote: any, st: any) {
    if (store !== st) return;
    try { page.takeBack!(w.rec, wrote); } catch (e) { console.warn("handover: a write not saved, nor taken back:", e); }
  }
  async function commit(req: string, w: Asked, st: any) {
    await pause("commit", req);
    // (shown with its one blank cell: that cell looks the same once another write, or the person, has saved it, so the
    // record is read again, and is to be at the revision it got ready on)
    const now = w.blank ? await st.loadRecord().catch(() => null) : w.rec;
    // (right before the change, with no wait in between: still this tab's to write, and nothing typed since `ready`)
    if (!holds(st)) return end(req, w, { t: "lost", req });
    const held = page.heldWhy?.();
    if (held) return end(req, w, { t: "failed", req, why: held });
    // (the whole document shown still the record it got ready on: an output, a count, metadata changed since is a change)
    const shown = page.shownDoc!();
    if (shown == null) return end(req, w, { t: "lost", req });
    if (!now) return end(req, w, { t: "failed", req, why: "its record couldn't be read" });
    if (now.rev !== w.rec.rev || !(w.blank ? docValue(shown) === w.blank : !overNone(shown, w.rec) && showsRecord(w.rec, shown))) return end(req, w, { t: "conflict", req, current: plainDoc(now) });
    // (a whole write: the notebook-level fields it doesn't name go, as a write with no holder leaves the record)
    const gone = Object.fromEntries(Object.keys(shown).filter((k) => k !== "cells" && k !== "mode" && !ENVELOPE.includes(k) && !(k in w.doc)).map((k) => [k, undefined]));
    const next = { ...gone, ...w.doc, mode: w.doc.mode ?? w.rec.mode, rev: w.rec.rev };
    // (an agent's write: its save's version marked with its author, the one save of exactly this document (S6))
    const mark = w.author ? st.authorNext?.(next, { author: w.author, step: "after" }) ?? null : null;
    // (and what a cell of it doesn't name: said as none, since a replacement keeps what it says nothing about, #15454.
    // To the page only: the save is of `next`)
    page.replaceDoc!({ ...next, cells: w.doc.cells.map((c: any) => ({ ...c, ms: c.ms ?? null, metadata: c.metadata ?? null })) });
    const wrote = page.shownDoc!();
    // (the replacement's save, asked for by the notebook once its own loading step is done (two microtasks), then
    // waited for: a hand-over that begins meanwhile waits for it too (its quiesce))
    await Promise.resolve();
    await Promise.resolve();
    try {
      await page.quiesce();
    } catch (e) {
      // (an agent's write not saved: its document taken off the page, the record's shown again, so no later save
      // (the person's, a metadata-only one) stores it unattributed)
      if (w.author) revert(w, wrote, st);
      return end(req, w, { t: "failed", req, why: `the change couldn't be saved there (${String((e as Error)?.message ?? e).slice(0, 200)})` });
    }
    const rec = await st.loadRecord().catch(() => null);
    // (a write of what is there already saves nothing, and one that changes nothing a version holds has none due)
    const same = sameDoc(wrote, w.rec), unversioned = same || (!!st.history?.versionKey && st.history.versionKey(next) === st.history.versionKey(w.rec));
    if (w.author && !mark?.time && !same && (!rec || rec.rev === w.rec.rev)) {
      revert(w, wrote, st);
      return end(req, w, { t: "failed", req, why: "the change couldn't be saved there with its version kept in TimeTravel" });
    }
    await pause("wrote", req);
    // (its version not kept with the author: said, the write stands)
    const late = w.author && !mark?.time && !unversioned ? { late: "TimeTravel didn't keep this change as a version of its own: it is kept with the notebook's next version" } : {};
    end(req, w, { t: "wrote", req, rev: rec?.rev ?? null, ...late });
  }

  return {
    bind,
    /** This tab was granted the lock and takes the document over now, asked for or not. */
    takes(st: any) { if (st === store) begins(); },
    /** This tab writes the document now (the takeover's reload done): said to the other tabs, and a want heard meanwhile
     * answered. */
    taken(st: any) {
      if (st !== store) return;
      stopWanting();
      post({ t: "writer", tab });
      ready();
      void handOver();
    },
    /** Let go for good (the document's view closed for good): its channel, timers and every listener removed; the
     * other tabs told this one is gone. */
    dispose() {
      post({ t: "bye", tab });
      bind(null);
      offReadOnly?.();
      offReadOnly = null;
      for (const [target, type, f, capture] of listening.splice(0)) target.removeEventListener(type, f, capture);
    },
    /** A use of this tab that isn't a key or a click here: an agent's edit, made for the person, in the agents chat's
     * pane.  As a use now: a tab that follows asks for the lock, as when typed in. */
    use() {
      lastUse = Date.now();
      if (!follows()) return;
      byAgent = true;
      looked = false;
      if (!wanting) startWanting();
      else { begins(); want(); }
    },
    /** This tab's takeover failed (it couldn't be opened as the writer): it asks no more, until it is used again. */
    failed(): void { stopWanting(); ends(); },
  };
}
