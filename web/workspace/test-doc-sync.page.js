// One device of web/workspace/test-doc-sync.mjs (sync 2c-3), in its own browser context (its own IndexedDB and Web
// Locks): a workspace with the journal active and DEV's docsync on, a notebook store per notebook, and doc-sync.ts's
// DocSync on a minimal account socket to the reference server (hello, welcome, then the document requests).  The
// harness drives two of these, as two devices of one account.
import { W, N, H, DS, P, NB, ST, E, DK, MO } from "./all.js";
// (case 14's owners send files and patches as they are, with no keys: what it tests is whose connection it is, and that
// client goes with the readable sync's code. A page never makes one: test-sync-owner-e2e.mjs)
W.SYNC_E2E_HOOK.client = (w, opts) => new W.SyncClient(w, { onIndex: W.confirmedIndex(w), ...opts });

const J = JSON.stringify;
const T = { asked: [], stores: new Map(), pending: new Map(), req: 0, log: [], warns: [] };
window.T = T;
// (this device's console warnings, as text: a remote change the store didn't merge says why there (store.js remoteArrived))
const warn = console.warn.bind(console);
console.warn = (...a) => { T.warns.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(" ")); warn(...a); };
const rawGet = (db, store, key) => new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const codesOf = (d) => J((d?.cells ?? []).map((c) => [c.id, c.code]));

/** The workspace, its journal active, docsync on. */
T.init = async (name) => {
  T.w = await W.Workspace.open({ name: `ds-${name}`, mainName: `dsmain-${name}` });
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  await T.w.activateJournal();
  T.hdb = await W.openHistoryDb();
  N.DOC_SYNC.on = true;
  T.kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  // (each pulled page that stored patches, and the document's Files entry stamped with its time, as the pages do)
  T.pages = [];
  T.ds = new DS.DocSync({ retryMs: 200, askMs: 5000, onPage: (p) => { T.pages.push(p); void T.w.touch(p.doc, p.at); } });
  return true;
};
/** Notebook `id` listed in this device's Files (as the page lists a notebook it opens); its entry's `updated`. */
T.list = async (id) => { await T.w.locked(() => T.w.adopt("/", "Synced " + id.slice(0, 4), ".ipynb", { kind: "notebook", ref: id, mode: "python" })); return T.updatedOf(id); };
T.updatedOf = async (id) => { const p = await T.w.pathOf("notebook", id); return p ? (await T.w.stat(p))?.updated ?? null : null; };
T.pagesOf = (id) => T.pages.filter((p) => p.doc === id);
T.touch = async (id, t) => { await T.w.touch(id, t); return T.updatedOf(id); };

/** End-to-end encryption on the wire for this device (doc-seal.ts, opt-in): its DocSync made again, before it connects,
 * with a fixture key provider over `gens` (each {cekId, keyEpoch, fill}: a content key of 32 bytes of `fill`), the
 * one at `current` sealing new patches; `find` answers only a generation it lists. */
T.useKeys = async (account, gens, current) => {
  const keys = new Map(), at = (cekId, keyEpoch) => `${cekId}\u0000${keyEpoch}`;
  for (const g of gens) keys.set(at(g.cekId, g.keyEpoch), await E.importCek(new Uint8Array(32).fill(g.fill)));
  const cur = gens[current];
  T.ds = new DS.DocSync({
    retryMs: 200, askMs: 5000, onPage: (p) => { T.pages.push(p); void T.w.touch(p.doc, p.at); },
    keys: {
      account,
      current: async () => ({ cekId: cur.cekId, keyEpoch: cur.keyEpoch, cek: keys.get(at(cur.cekId, cur.keyEpoch)) }),
      find: async (doc, cekId, keyEpoch) => keys.get(at(cekId, keyEpoch)) ?? null,
    },
  });
  return true;
};
/** End-to-end encryption with a page's own key provider (doc-keys.ts): this device's DocSync made again, before it
 * connects, over fixture epochs (epoch n's secret is 32 bytes of `fills[n]`; an epoch absent from `fills` is one this
 * device doesn't hold) at the chain this device last verified (T.setChain), and the harness's one declaration store,
 * shared by every device of the account as the sealed index is (the front's /test/decl). */
T.useDocKeys = async (account, fills) => {
  T.chain = { head: "h1", currentEpoch: 1 };
  const held = new Map();
  const epochs = {
    account,
    chain: async () => ({ ...T.chain }),
    epochKeys: async (n) => {
      // (T.unread: the next so many reads get no answer, as with the network gone)
      if (T.unread > 0) { T.unread--; if (T.unread % 2) throw new TypeError("Failed to fetch"); return null; }
      if (!(String(n) in fills)) return null;
      if (!held.has(n)) held.set(n, await E.deriveEpochKeys(new Uint8Array(32).fill(fills[n]), account, n));
      return held.get(n);
    },
  };
  const b64 = (u) => btoa(String.fromCharCode(...u)), unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const ask = async (q) => {
    const r = await (await fetch("/test/decl", { method: "POST", headers: { "content-type": "application/json" }, body: J(q) })).json();
    return r ? { ...r, wrappedCek: unb64(r.wrappedCek) } : null;
  };
  const declarations = {
    current: (doc, head) => ask({ op: "current", doc, head }),
    exact: (doc, cekId, keyEpoch) => ask({ op: "exact", doc, cekId, keyEpoch }),
    declare: (d) => ask({ op: "declare", d: { ...d, wrappedCek: b64(d.wrappedCek) } }),
  };
  T.ds = new DS.DocSync({
    retryMs: 200, askMs: 5000, onPage: (p) => { T.pages.push(p); void T.w.touch(p.doc, p.at); },
    keys: DK.docKeys({ epochs, declarations }),
  });
  return true;
};
T.unreadNext = (n) => { T.unread = n; return true; };
T.unreadLeft = () => T.unread ?? 0;
/** The chain this device last verified moved: its head, and the account's current epoch at it. */
T.setChain = (head, currentEpoch) => { T.chain = { head, currentEpoch }; return true; };
/** The account socket (the front adds this device's session), hello, welcome, then DocSync connected on it. */
T.connect = async (dev, account, device = `device-${dev}-0000`) => {
  const owner = await P.accountHash(account);
  const ws = new WebSocket(`ws://${location.host}/api/sync/v1/account?dev=${dev}`);
  T.ws = ws;
  const welcome = new Promise((ok, no) => {
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      T.log.push(m.t === "error" ? `error:${m.code}` : m.t);
      if (m.t === "welcome") return ok(m);
      if (m.t === "changed") return T.ds.changed(m);
      if (Number.isSafeInteger(m.req) && T.pending.has(m.req)) { const f = T.pending.get(m.req); T.pending.delete(m.req); f(m); }
    };
    ws.onerror = () => no(new Error("socket error"));
    ws.onclose = () => { for (const [, f] of T.pending) f({ t: "error", code: "busy" }); T.pending.clear(); T.ds.disconnected(); };
  });
  await new Promise((ok) => { ws.onopen = ok; });
  ws.send(J({ t: "hello", v: 3, device, name: dev, index_after: 0 }));
  await Promise.race([welcome, new Promise((_, no) => setTimeout(() => no(new Error("no welcome: " + J(T.log))), 10_000))]);
  await T.ds.connected({
    owner,
    reserve: () => ++T.req,
    ask: (req, msg) => new Promise((answer) => { T.asked.push([msg.doc, msg.t]); T.pending.set(req, answer); ws.send(J({ ...msg, req })); }),
  });
  return true;
};
/** A message of the harness's own on this device's account socket (case C's clear), and its answer. */
T.raw = (m) => new Promise((answer) => { const req = ++T.req; T.pending.set(req, answer); T.ws.send(J({ ...m, req })); });
T.disconnect = async () => { T.ws?.close(); await new Promise((r) => setTimeout(r, 50)); return true; };

/** A notebook's store, loaded (a new notebook made from `cells`, or the one this device has). */
T.open = async (id, cells) => {
  const doc = cells ? { name: "t", mode: "python", cells: cells.map(([cid, code]) => ({ id: cid, code })) } : null;
  const st = new T.kit.JournalStore(T.w.main, T.hdb, id, doc, H);
  const d = await st.load();
  T.stores.set(id, st);
  return { row: st.recovered?.row, codes: codesOf(d) };
};
/** A save of `cells` (the record's revision as its base), then its patches sent. */
T.edit = async (id, cells) => {
  const st = T.stores.get(id), rec = await rawGet(T.w.main, "notebooks", id);
  const out = await st.save({ name: rec.name, mode: rec.mode, id, cells: cells.map(([cid, code]) => ({ id: cid, code })), baseRev: rec.rev });
  T.ds.kick(id);
  return typeof out === "string" ? out : !!out?.saved;
};
T.kick = (id, startHere = false) => { T.ds.kick(id, startHere); return true; };
/** Settled: DocSync's flights done, and the writer's merge after a remote page (its 50 ms debounce and save). */
T.idle = async () => {
  for (let i = 0; i < 5; i++) { await T.ds.idle(); await new Promise((r) => setTimeout(r, 150)); }
  return true;
};
/** This device's console warnings from the `from`th on. */
T.warnsFrom = (from) => T.warns.slice(from);
T.hiddenCount = () => T.hidden.length;
T.warnCount = () => T.warns.length;
/** This device's DocSync's next history transaction (a pulled page's) held before it runs (`txHeld`), until `txOn`. */
T.holdTx = () => {
  const ds = T.ds, orig = ds.tx.bind(ds);
  let there;
  T.txGate = { there: new Promise((r) => { there = r; }) };
  const on = new Promise((r) => { T.txGate.on = r; });
  ds.tx = async (...a) => { ds.tx = orig; there(); await on; return orig(...a); };
  return true;
};
T.txHeld = async (ms = 10_000) => !!(await Promise.race([T.txGate.there.then(() => true), new Promise((r) => setTimeout(r, ms))]));
T.txOn = () => { T.txGate.on(); return true; };
/** This browser made My files' copy, as the person says so while this sync is on here; whether notebook `id` is held (or, as
 *  it is with my-files-bind.ts TAKE_OVER on, the account's). */
T.myFiles = async (account, id) => {
  const hash = await P.accountHash(account), meta = async (mode, f) => { const tx = T.w.ws.transaction("meta", mode), r = f(tx.objectStore("meta")); await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); return r.result; };
  await meta("readwrite", (s) => s.put({ ns: `${hash}:1:x`, gen: 1 }, "sync:current"));
  const was = await MO.otherSync(T.w, hash);
  const said = await MO.sayInstead(T.w, hash, was, () => false);
  const b = await MO.bindHere(T.w, { account: hash, vid: "v" }, was, () => false, () => true, new Set());
  const lease = await meta("readonly", (s) => s.get("sync:current")), fid = (await T.w.stat(await T.w.pathOf("notebook", id)))?.fid;
  return { said, bound: Array.isArray(b?.held), held: Array.isArray(b?.held) && b.held.some((x) => J(x).includes(id) || (fid && J(x).includes(fid))), off: lease?.off === true, why: lease?.why ?? null };
};
T.record = async (id) => { const r = await rawGet(T.w.main, "notebooks", id); return r ? { codes: codesOf(r), mark: r.unjournaled ?? null, j: r.j, hashOk: r.hash === (await N.docHash(r)), proof: r.proof ?? null, from: Array.isArray(r.from) ? r.from.length : 0, at: Array.isArray(r.at) ? r.at.length : 0, legacy: !!r.legacy } : null; };
/** DEV's notebook sync turned off or on in this page (a notebook made and saved before sync was on, as a device has) */
T.docSync = (on) => { N.DOC_SYNC.on = !!on; return N.DOC_SYNC.on; };
T.journal = async (id) => { const js = await N.readJournal(T.hdb, id); return { start: js.start, slot: js.slot, lrows: js.lrows, cursor: js.cursor, J: js.J }; };
/** What this device asked the server about notebook `id` since the last look: the requests' kinds, in order. */
T.askedOf = (id) => T.asked.splice(0).filter(([doc]) => doc === id).map(([, t]) => t);
T.events = () => T.ds.events.splice(0);
T.stopped = () => Object.fromEntries(T.ds.stopped);
/** (case C) This device's pull cursor for `id` dropped from its history (its synced history kept), and the notebook
 * no longer stopped here: as a device whose cursor was lost. */
T.dropCursor = async (id) => {
  const c = (await N.readJournal(T.hdb, id)).cursor;
  if (!c) return false;
  const want = J(c);
  const keys = await new Promise((ok, no) => {
    const out = [], r = T.hdb.transaction("history").objectStore("history").openCursor();
    r.onsuccess = () => { const k = r.result; if (!k) return ok(out); if (k.value && J(k.value.v) === want) out.push(k.primaryKey); k.continue(); };
    r.onerror = () => no(r.error);
  });
  if (keys.length !== 1) return false;
  await new Promise((ok, no) => { const tx = T.hdb.transaction("history", "readwrite"); tx.objectStore("history").delete(keys[0]); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  T.ds.stopped.delete(id);
  return !(await N.readJournal(T.hdb, id)).cursor;
};
T.close = async (id) => { await T.stores.get(id)?.release(); T.stores.delete(id); return true; };

// ---- sync's local budget (journal-rows.js SYNC_DEBT), lowered for a case and restored
T.setDebt = (k, v) => { T.debtKeep ??= { ...N.SYNC_DEBT }; N.SYNC_DEBT[k] = v; return true; };
T.resetDebt = () => { if (T.debtKeep) Object.assign(N.SYNC_DEBT, T.debtKeep); return true; };

// ---- a DocSync of its own over a deferred link (no server): each request of the notebook `only` waits until the test
// answers it (fakeAnswer); any other notebook's is answered `busy` at once.  Lets a case answer a pull, drop the
// connection while a request waits, or kick during a flight, deterministically
T.fakeStart = async (account, only) => {
  const owner = await P.accountHash(account);
  T.fake = { q: [], sent: [], only, owner, ds: new DS.DocSync({ retryMs: 60_000, askMs: 60_000 }) };
  T.fake.link = {
    owner,
    reserve: () => ++T.req,
    ask: (req, msg) => new Promise((answer) => {
      if (msg.doc !== T.fake.only) return answer({ t: "error", req, code: "busy", detail: { message: "not this case's" } });
      T.fake.sent.push(msg.t);
      T.fake.q.push({ req, msg, answer });
    }),
  };
  return true;
};
T.fakeConnect = () => { void T.fake.ds.connected(T.fake.link); return true; };
T.fakeKick = () => { T.fake.ds.kick(T.fake.only); return true; };
/** From here on a hold of `ms` ends only by fakeHoldsEnd, however long the test takes: its timer isn't started. */
T.fakeHolds = (ms) => {
  const real = globalThis.setTimeout;
  T.fake.timers = [];
  T.fake.holdsBack = () => { globalThis.setTimeout = real; };
  globalThis.setTimeout = (f, after, ...more) => (after === ms ? (T.fake.timers.push(f), 0) : real(f, after, ...more));
  return true;
};
/** Every such timer runs out now; then a moment for what follows. How many there were. */
T.fakeHoldsEnd = async () => {
  T.fake.holdsBack();
  for (const f of T.fake.timers) f();
  await new Promise((r) => setTimeout(r, 300));
  return T.fake.timers.length;
};
/** Whether the notebook is held, waited for up to `ms`. */
T.fakeHeld = async (ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (T.fakeState().held) return true;
  return false;
};
/** The next waiting request of type `t` (its message), or null after `ms`. */
T.fakeWait = async (t, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
    const p = T.fake.q.find((x) => x.msg.t === t);
    if (p) return p.msg;
  }
  return null;
};
/** The waiting request of type `t` answered with `frame` (its req added); then a moment for what follows it. */
T.fakeAnswer = async (t, frame, settle = 150) => {
  const i = T.fake.q.findIndex((x) => x.msg.t === t);
  if (i < 0) return false;
  const [p] = T.fake.q.splice(i, 1);
  p.answer({ ...frame, req: p.req });
  await new Promise((r) => setTimeout(r, settle));
  return true;
};
/** The waiting request of type `t` answered with `frame`, and the connection dropped in the same moment (before
 * the flight goes on): what the flight asks next must wait for a new connection. */
T.fakeAnswerDrop = async (t, frame) => {
  const i = T.fake.q.findIndex((x) => x.msg.t === t);
  if (i < 0) return false;
  const [p] = T.fake.q.splice(i, 1);
  p.answer({ ...frame, req: p.req });
  for (const x of T.fake.q.splice(0)) x.answer({ t: "error", req: x.req, code: "busy", detail: { message: "the connection ended" } });
  T.fake.ds.disconnected();
  await new Promise((r) => setTimeout(r, 300));
  return true;
};
/** The connection dropped as SyncClient drops it: its waiting requests answered `busy`, then DocSync told. */
T.fakeDisconnect = async () => {
  for (const p of T.fake.q.splice(0)) p.answer({ t: "error", req: p.req, code: "busy", detail: { message: "the connection ended" } });
  T.fake.ds.disconnected();
  await new Promise((r) => setTimeout(r, 150));
  return true;
};
/** The fake DocSync's next history transaction (markSent, recordClaim, applyPage...) held before it runs, until
 * fakeReleaseTx: then run, or failed as a storage refusal would fail it. */
T.fakeGateTx = () => {
  const ds = T.fake.ds, orig = ds.tx.bind(ds);
  T.fake.gated = false;
  T.fake.gate = new Promise((r) => { T.fake.release = r; });
  ds.tx = async (...a) => {
    if (T.fake.gate) {
      const g = T.fake.gate;
      T.fake.gate = null;
      T.fake.gated = true;
      if (await g) throw new Error("the history refused the write (the test's)");
    }
    return orig(...a);
  };
  return true;
};
T.fakeWaitGated = async (ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (T.fake.gated) return true;
  return false;
};
T.fakeReleaseTx = async (fail) => { T.fake.release(!!fail); await new Promise((r) => setTimeout(r, 300)); return true; };
T.fakeState = () => ({ sent: T.fake.sent.slice(), waiting: T.fake.q.map((x) => x.msg.t), stopped: T.fake.ds.stopped.get(T.fake.only)?.code ?? null, held: !!T.fake.ds.held?.has?.(T.fake.only) });

// ---- the notebook page itself (notebook.js createNotebook) on a notebook's store, as index.html attaches it
T.mount = async (id) => {
  const div = document.body.appendChild(document.createElement("div"));
  T.nbDiv = div;
  T.nb = NB.createNotebook(div, {});
  const st = new T.kit.JournalStore(T.w.main, T.hdb, id, null, H);
  await T.nb.attach(st);
  T.stores.set(id, st);
  return codesOf(T.nb.snapshot());
};
T.shown = () => codesOf(T.nb.snapshot());
// ---- P2c (plan-p2c r0): the mounted notebook's editor as a person sees it.  Its cells' texts from their textareas,
// any copy tagged conflict, the notices it said (its "saved" and "conflict" events, from mountWatch on), and the
// focused cell's selection
T.mountWatch = () => {
  T.said = [];
  for (const e of ["saved", "conflict"]) T.nb.on(e, (x) => T.said.push([e, typeof x === "string" ? x : J(x)]));
  return true;
};
const cellsOf = (root) => [...root.querySelectorAll(".sbnb .cells > *")].map((el) => el.cell).filter(Boolean);
T.editor = () => {
  const cs = cellsOf(T.nbDiv);
  const f = cs.find((c) => document.activeElement === c.ta);
  return {
    texts: cs.map((c) => [c.id, c.ta.value]),
    copies: cs.filter((c) => (c.metadata?.tags ?? []).includes("conflict")).length,
    said: (T.said ?? []).slice(),
    sel: f ? { id: f.id, start: f.ta.selectionStart, end: f.ta.selectionEnd, dir: f.ta.selectionDirection } : null,
  };
};
/** A cell typed into but not yet saved: its text set, focused, the selection [start, end] in it, and no input event
 * (the keystroke's save comes 500 ms later: this is the moment before it). */
T.typeUnsaved = (cid, text, start, end = start, dir = "none") => {
  const c = cellsOf(T.nbDiv).find((x) => x.id === cid);
  if (!c) return false;
  c.ta.value = text;
  c.ta.focus();
  c.ta.setSelectionRange(start, end, dir);
  return true;
};
/** Whether every journal store open here has the editor's merge (the store's mergeText, history.js mergeTextAt): the
 * conflict-copy fallback (notebook.js applyRemote, a store without it) is then never taken while a notebook syncs. */
T.everyJournalStoreMerges = () => {
  const out = [...T.stores.values()].map((s) => [s.id, !!s.journaled, typeof s.mergeText === "function" && s.mergeText === H.mergeTextAt]);
  return { all: out.length > 0 && out.every(([, j, m]) => j && m), stores: out };
};
/** While `on`, the notebook's merges with the history (the real store's mergeRemote) run with one version missing
 * from its live history: the version its record's j names (its journal still records it), hidden from the graph's
 * patches for that merge only, as a version recorded here but not held yet (BASE-1).  Each such merge's hidden time is
 * kept in T.hidden. */
T.hidden = [];
T.hideVersion = (id, on) => {
  const st = T.stores.get(id);
  if (!on) { delete st.mergeRemote; return true; }
  const merge = Object.getPrototypeOf(st).mergeRemote;
  st.mergeRemote = async function (mine) {
    const [rec, js] = [await rawGet(T.w.main, "notebooks", id), await N.readJournal(T.hdb, id)];
    let hidden = null, best = -1;
    for (const [t, j] of js.jOf) if (j <= (rec?.j ?? 0) && j > best) { best = j; hidden = t; }
    const ps = this.history.session?.graph?.patches, has = ps?.has;
    if (!hidden || !has) throw new Error(`hideVersion: nothing to hide (${hidden}, ${!!has})`);
    ps.has = function (t) { return t === hidden ? false : has.call(this, t); };
    T.hidden.push(hidden);
    try { return await merge.call(this, mine); } finally { ps.has = has; }
  };
  return true;
};
// ---- a lagging device (William's reverted edit, Nov 13): another device's patch in this device's history, the
// page not yet showing it (the store's merge after its arrival held open), and a save made meanwhile with nothing typed
/** The mounted notebook's store's merges after another device's patches, held until T.releaseRemote(). */
T.holdRemote = (id) => {
  const st = T.stores.get(id);
  st.remoteHold = new Promise((r) => { T.releaseRemote = () => { st.remoteHold = undefined; r(); return true; }; });
  return true;
};
/** What isn't typing: a cell's output changed (as a run's would), a cell's output cleared, or the notebook's own
 * fields (not versioned) changed; the editor tells its store as for any change. */
T.untyped = (how, cid) => {
  const cell = cellsOf(T.nbDiv).find((c) => c.id === cid);
  if (how === "output") { const pre = document.createElement("pre"); pre.textContent = "ran " + Date.now(); cell.out.append(pre); }
  else if (how === "clear") cell.out.replaceChildren();
  else T.nb.setMeta({ touched: Date.now() });
  T.nb.flush();
  return true;
};
/** The same, then the save it caused finished (the notebook's own saved(): every queued save written), for a case
 * that reads what that save kept, rather than racing it with a fixed wait. */
T.untypedSaved = async (how, cid) => { T.untyped(how, cid); await T.nb.saved(); return true; };
/** A stale save (made from a revision the record has passed, from that record's value): its T1 kept and sent like any
 * other, its T2 refused (a conflict): an orphan version, never the document. */
T.editStale = async (id, cells) => {
  const st = T.stores.get(id), rec = await rawGet(T.w.main, "notebooks", id);
  const out = await st.save({ name: rec.name, mode: rec.mode, id, cells: cells.map(([cid, code]) => ({ id: cid, code })), baseRev: rec.rev - 1 }, { base: rec });
  T.ds.kick(id);
  return out?.conflict ? "conflict" : typeof out === "string" ? out : "saved";
};
/** A save of the notebook's mode (a field that isn't text), its cells as they are, then its patches sent. */
T.editMode = async (id, mode) => {
  const st = T.stores.get(id), rec = await rawGet(T.w.main, "notebooks", id);
  const out = await st.save({ name: rec.name, mode, id, cells: rec.cells.map((c) => ({ id: c.id, code: c.code })), baseRev: rec.rev });
  T.ds.kick(id);
  return typeof out === "string" ? out : !!out?.saved;
};
/** A notebook's mode: its record's, and its history head's kernel. */
T.modes = async (id) => { const r = await rawGet(T.w.main, "notebooks", id), s = T.stores.get(id)?.history?.session; return { record: r?.mode ?? null, head: s ? s.value().getOne({ type: "settings" })?.kernel ?? null : null }; };
/** Holds for 12e: a save held after its document and base are taken (`save`), or the page's merge held after the
 * store's merge and before it is shown (`gap`); released by T.release(). */
T.hold = (id, what) => {
  const st = T.stores.get(id);
  const key = what === "save" ? "saveHold" : what === "t2" ? "t2Hold" : "gapHold";
  st[key] = new Promise((r) => { T.release = () => { st[key] = undefined; r(); return true; }; });
  return true;
};
/** The store's saves started, counted (each call of its save, the page's or any). */
T.countSaves = (id) => {
  const st = T.stores.get(id), real = st.save.bind(st);
  T.saves = 0;
  st.save = (...a) => { T.saves++; return real(...a); };
  return true;
};
T.savesStarted = () => T.saves;
/** Each client's patches in a notebook's history, by count. */
T.byClient = async (id) => {
  const js = await N.readJournal(T.hdb, id), out = {};
  for (const [t] of js.jOf) out[t.slice(12)] = (out[t.slice(12)] ?? 0) + 1;
  return { out, mine: js.slot?.client ?? null };
};
/** The history's head value of a notebook (its cells' [id, input], sorted). */
T.head = (id) => { const s = T.stores.get(id)?.history?.session; return s ? J(s.value().get({ type: "cell" }).map((r) => [r.id, r.input]).sort()) : null; };

// ---- the editor alone (notebook.js createNotebook) on a memory store with the journal store's merge (`merge`) or without
// one (a page's local store before the journal, the embed's): what applyRemote does with an incoming document
T.edFake = async (merge, cells) => {
  T.edDiv?.remove();
  const store = new ST.MemoryStore({ name: "f", mode: "python", cells: cells.map(([id, code]) => ({ id, code })) });
  Object.defineProperty(store, "mergeText", { get: () => (merge ? H.mergeTextAt : undefined) });
  T.edDiv = document.body.appendChild(document.createElement("div"));
  T.edNb = NB.createNotebook(T.edDiv, {});
  T.edStore = store;
  T.edSaid = [];
  T.edNb.on("conflict", (x) => T.edSaid.push(J(x)));
  await T.edNb.attach(store);
  return true;
};
/** The fake editor's cells, as T.editor says them, its own root only. */
T.edState = () => {
  const cs = cellsOf(T.edDiv), f = cs.find((c) => document.activeElement === c.ta);
  return { texts: cs.map((c) => [c.id, c.ta.value]), copies: cs.filter((c) => (c.metadata?.tags ?? []).includes("conflict")).length, said: T.edSaid.slice(), sel: f ? { id: f.id, start: f.ta.selectionStart, end: f.ta.selectionEnd, dir: f.ta.selectionDirection } : null };
};
T.edType = (cid, text, start, end = start, dir = "none") => {
  const c = cellsOf(T.edDiv).find((x) => x.id === cid);
  if (!c) return false;
  c.ta.value = text; c.ta.focus(); c.ta.setSelectionRange(start, end, dir);
  return true;
};
/** A cell deleted in the fake editor (as its delete does), not yet saved. */
T.edDelete = (cid) => { const c = cellsOf(T.edDiv).find((x) => x.id === cid); if (!c) return false; c.el.remove(); return true; };
/** A document from elsewhere pushed to the fake editor: its cells, with outputs where given. */
T.edPush = (cells) => {
  T.edStore.push({ ...structuredClone(T.edStore.doc), cells: cells.map(([id, code, outputs]) => ({ id, code, ...(outputs ? { outputs } : {}) })) });
  return true;
};
/** The page asked to go away the moment after typing (a simulated beforeunload, as a reload or a closed tab sends it):
 * whether the page asked to stay (the browser's leave prompt); the person then declines, and the page stays. */
T.leaveAsked = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};
/** A cell of the mounted notebook focused and its text selected, for the person's own typing (CDP Input.insertText,
 * a trusted input: what the notebook's leave prompt waits for). */
T.focus = (cid) => {
  const cell = cellsOf(T.nbDiv).find((c) => c?.id === cid);
  if (!cell) return false;
  cell.ta.focus();
  cell.ta.select();
  return true;
};
/** Typing in a cell of the mounted notebook: its text set, and the editor told (as a keystroke tells it). */
T.type = (cid, text) => {
  // (the notebook mounted last: earlier cases' notebooks stay on the page, with the same cell ids)
  const cell = cellsOf(T.nbDiv).find((c) => c?.id === cid);
  if (!cell) return false;
  cell.ta.value = text;
  cell.ta.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
};

// ---- one device, two pages: a board page holding the account connection, carrying notebooks with
// the switch's followDocSync, and the notebook page turning the switch on with enableDocSync, its saves told to the
// board's DocSync on the workspace's channel
/** The workspace, its journal not yet active (the notebook page's switch activates it). */
T.openWs = async (name) => {
  T.w = await W.Workspace.open({ name: `ds-${name}`, mainName: `dsmain-${name}` });
  T.hdb = await W.openHistoryDb();
  T.kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  return await T.w.journalActive();
};
/** The board page's side: followDocSync, its DocSync the one T.connect then connects. */
T.follow = async () => {
  T.followed = 0;
  T.unfollow = await W.followDocSync({
    makeDocs: () => new DS.DocSync({ retryMs: 200, askMs: 5000 }),
    makeChannel: () => new BroadcastChannel(W.docSyncChannel(T.w.ws.name)),
    journalActive: () => T.w.journalActive(),
    setDocs: (d) => { T.ds = d; T.followed++; },
    warn: (...a) => T.log.push("warn: " + a.map(String).join(" ")),
  });
  return T.followed;
};
T.followedCount = () => T.followed ?? 0;
/** The notebook page's side: enableDocSync with this page's pieces, its notebook `id` (made from `cells`) the one shown,
 * reopened through the journal; what it returned, and the read-only it set. */
T.enable = async (id, cells) => {
  T.ro = [];
  T.shownStore = null;
  const out = await W.enableDocSync({
    loadHistory: async () => H,
    makeDocs: () => new DS.DocSync({ retryMs: 200, askMs: 5000 }),
    makeChannel: () => new BroadcastChannel(W.docSyncChannel(T.w.ws.name)),
    register: W.registerJournalWriter,
    own: async () => () => {},
    setReadOnly: (ro) => T.ro.push(ro),
    readOnlyNow: () => !T.shownStore || !!T.shownStore.viewOnly,
    flush() {},
    saved: async () => {},
    activate: () => T.w.activateJournal(),
    begun: () => T.w.journalBegun(),
    reopen: async () => { await T.open(id, cells); T.shownStore = T.stores.get(id); return !!T.shownStore.journaled; },
    setDocs: (d) => { T.ds = d; },
    needReload: () => { T.reload = true; },
    warn: (...a) => T.log.push("warn: " + a.map(String).join(" ")),
  });
  return { out, ro: T.ro, on: H.DOC_SYNC.on, saved: typeof H.DOC_SYNC.saved, synced: !!T.shownStore?.synced, writer: !!T.shownStore?.writer };
};
/** A save as the page makes it: no kick of its own (the switch's DOC_SYNC.saved tells the connection's DocSync). */
T.editOnly = async (id, cells) => {
  const st = T.stores.get(id), rec = await rawGet(T.w.main, "notebooks", id);
  const out = await st.save({ name: rec.name, mode: rec.mode, id, cells: cells.map(([cid, code]) => ({ id: cid, code })), baseRev: rec.rev });
  return typeof out === "string" ? out : !!out?.saved;
};
T.warnings = () => T.log.filter((x) => typeof x === "string" && x.startsWith("warn: "));

// ---- the real owners (case 14): this page's SyncOwner and its SyncClient, on the namespace's
// sender lock (shared by the pages of this browser context), against the reference server through the front (its
// session for this device; /api/share/me answered by the front).  A board page carries notebooks with
// followDocSync; the notebook page turns the switch on with enableDocSync; each page's DocSync is the one its owner's
// client connects, and T.connected counts its connections
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const counted = (d) => { const c = d.connected.bind(d); d.connected = (l) => { T.connected++; return c(l); }; return d; };
/** The workspace `name` and this page's owner, started; `activate`: the journal turned on first (an earlier load of the
 * notebook page). */
T.ownerOpen = async (name, activate) => {
  T.w = await W.Workspace.open({ name: `ds-${name}`, mainName: `dsmain-${name}` });
  T.hdb = await W.openHistoryDb();
  T.kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  if (activate) {
    W.registerJournalWriter("notebooks");
    W.registerJournalWriter("boards");
    await T.w.activateJournal();
  }
  T.connected = 0;
  T.owner = W.SyncOwner.of(T.w, { origin: location.origin });
  T.owner.start();
  return await T.w.journalActive();
};
T.ownerState = () => ({ holder: T.owner.isHolder(), state: T.owner.view().s.state, running: !!T.owner.client, connected: T.connected });
/** (case 14 under cloud) A tracing fetch for this page: each call is numbered "<page>.<n>" (unique: the
 * page's label and this page's own count) and sends it as x-test-call (the harness's front reads it and never passes
 * it on), and its stages go to T.trace: "fetch-rejected <name>" or "fetched <status>"; the body's byte receipt (length
 * and sha256), read from a clone before anything else reads the body; and its json() staged as text() then
 * JSON.parse ("body-read-failed <name>", "json-parse-failed", "parsed"), giving the same value and throwing the same
 * error as the Response's own.  The product code is unchanged: the Sync panel takes it through its opts.fetch. */
T.trace = [];
let traceN = 0;
T.traceFetch = (page) => async (input, init = {}) => {
  const call = `${page}.${++traceN}`;
  const headers = new Headers(init.headers ?? undefined);
  headers.set("x-test-call", call);
  let r;
  try { r = await fetch(input, { ...init, headers }); }
  catch (e) { T.trace.push({ call, kind: "fetch-rejected", detail: e?.name }); throw e; }
  T.trace.push({ call, kind: "fetched", detail: r.status });
  r.clone().arrayBuffer().then(async (b) => {
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
    T.trace.push({ call, bytes: b.byteLength, sha });
  }, () => {});
  const read = (f) => async () => { try { return await f(); } catch (e) { T.trace.push({ call, kind: "body-read-failed", detail: e?.name }); throw e; } };
  const text = read(r.text.bind(r)), bytes = read(r.arrayBuffer.bind(r));
  r.text = text;
  r.arrayBuffer = bytes;
  r.json = async () => {
    const t = await text();
    let v;
    try { v = JSON.parse(t); } catch (e) { T.trace.push({ call, kind: "json-parse-failed" }); throw e; }
    T.trace.push({ call, kind: "parsed" });
    return v;
  };
  return r;
};
/** The relay control's page side: n traced GETs of `path`, each read as JSON; the calls' ids. */
T.relayProbe = async (path, n) => {
  const f = T.traceFetch(T.pageLabel ?? "R"), calls = [];
  for (let i = 0; i < n; i++) {
    const before = traceN;
    try { await (await f(path, { credentials: "same-origin" })).json(); } catch {}
    calls.push(`${T.pageLabel ?? "R"}.${before + 1}`);
  }
  return calls;
};
/** The traced calls so far: stages and byte receipts. */
T.traceDump = () => T.trace;
/** Sync turned on in this browser, as a person does it: the Sync panel's button; then this page's owner the holder. */
T.turnOn = async () => {
  // (each phase recorded as it completes, with its time, for the harness's diagnostics (T.turnInfo); what the
  // panel says is kept in T.log as "say: ...", which T.warnings doesn't count)
  const t = Date.now(), done = (what) => T.turnPhases.push(`${what} (${Date.now() - t} ms)`);
  T.turnPhases = [];
  const el = (T.turnEl = document.body.appendChild(document.createElement("div")));
  T.section = W.syncSection(T.w, el, { say: (m) => T.log.push("say: panel " + String(m).slice(0, 200)), fail: (e) => T.log.push("warn: panel " + e), usage: () => T.w.usage(), confirm: () => true, prompt: () => "delete" }, { fetch: T.traceFetch(T.pageLabel ?? "D1") });
  done("panel made");
  const button = () => [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent));
  for (let i = 0; i < 200 && !button(); i++) await pause(50);
  if (!button()) return { error: "no Turn on sync: " + el.textContent.slice(0, 200) };
  done("its Turn on sync button shown");
  button().click();
  done("clicked");
  for (let i = 0; i < 400 && !(T.owner.isHolder() && T.owner.view().s.state === "synced"); i++) await pause(50);
  done(T.owner.isHolder() && T.owner.view().s.state === "synced" ? "the holder, synced" : "the wait for the holder, synced, ended without it");
  return T.ownerState();
};
/** The turn-on so far (the harness's diagnostics): its completed phases, the panel's text, what it said or warned. */
T.turnInfo = () => ({
  phases: T.turnPhases ?? null,
  panel: T.turnEl ? T.turnEl.textContent.replace(/\s+/g, " ").slice(0, 300) : null,
  said: T.log.filter((x) => typeof x === "string" && /^(say|warn): /.test(x)).slice(-10),
});
/** The board page's side: followDocSync, its DocSync handed to this page's owner. */
T.boardFollow = async () => {
  T.unfollow = await W.followDocSync({
    makeDocs: () => counted(new DS.DocSync({ retryMs: 200, askMs: 5000 })),
    makeChannel: () => new BroadcastChannel(W.docSyncChannel(T.w.ws.name)),
    journalActive: () => T.w.journalActive(),
    setDocs: (d) => { T.ds = d; T.owner.setDocs(d); },
    warn: (...a) => T.log.push("warn: " + a.map(String).join(" ")),
  });
  return true;
};
T.clientRunning = (ms) => T.owner.clientRunning(ms);
/** A notebook page's `on` on the workspace's channel, as another notebook page that turned the switch on posts it. */
T.postOn = () => { const ch = new BroadcastChannel(W.docSyncChannel(T.w.ws.name)); ch.postMessage({ on: true }); ch.close(); return true; };
/** The notebook page's side: enableDocSync with this page's pieces and its owner, notebook `id` (made from `cells`)
 * the one shown. */
T.nbEnable = async (id, cells) => {
  T.ro = [];
  T.shownStore = null;
  const out = await W.enableDocSync({
    loadHistory: async () => H,
    makeDocs: () => counted(new DS.DocSync({ retryMs: 200, askMs: 5000 })),
    makeChannel: () => new BroadcastChannel(W.docSyncChannel(T.w.ws.name)),
    register: W.registerJournalWriter,
    own: async () => () => {},
    setReadOnly: (ro) => T.ro.push(ro),
    readOnlyNow: () => !T.shownStore || !!T.shownStore.viewOnly,
    flush() {},
    saved: async () => {},
    activate: () => T.w.activateJournal(),
    begun: () => T.w.journalBegun(),
    reopen: async () => { await T.open(id, cells); T.shownStore = T.stores.get(id); return !!T.shownStore.journaled; },
    setDocs: (d) => { T.ds = d; T.owner.setDocs(d); },
    needReload: () => { T.reload = true; },
    warn: (...a) => T.log.push("warn: " + a.map(String).join(" ")),
  });
  return { out, ro: T.ro, on: H.DOC_SYNC.on, synced: !!T.shownStore?.synced, writer: !!T.shownStore?.writer };
};
/** This page closing, as pagehide does it: its owner suspended for good (its client and lock let go), its listeners gone. */
T.closeOwner = () => {
  T.unfollow?.();
  T.section?.dispose();
  T.owner.destroy();
  return true;
};
window.ready = true;
