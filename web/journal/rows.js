// The journal's rows (plan-sync-slice2-client r4 §2.1, F1, F2, F8; r9 §3.1a as #208's design r4 amends it), in the
// history database's own transactions: T1's writes (the document's next j; a version's patch row at it; a save's intent
// at it), intents pruned, a dropped document's rows deleted, and the journal read.  Kind-neutral: each takes a history
// store's transaction (or database) and the document's id, a notebook's or a board's.  Its own module, without the
// merge, so the workspace (web/workspace/api.ts, which drops a deleted notebook's rows) carries only this.  Moved here
// from web/notebook/journal-rows.js, which re-exports it under the same names; web/journal/core.js is the store-level
// part, web/notebook/journal.js the notebooks' store, its saves and its recovery.
//
// A document's rows: its registry row (its handle h), its j row (jseq), and its saves' intents ("p" + j, each
// {srev, value, tag?}); each charged (F8): the registry and j rows to the metadata budget (at most 4 KiB a document, 4 MiB in
// all), the intents to the 32 MiB pending budget, in the same transaction as the row.  What doesn't fit is refused, said, and nothing of it written.
import { SYNC_NB, SYNC_KEY_BOUNDS, handleOf, registryKey, rowCharge, rowKey, seqKey } from "../notebook/sync-rows.js";

/** The namespace of a device's local journal (the account's namespaces are the sender's, 2c-2). */
export const JOURNAL_NS = "local";
/** F8's budgets for the journal's rows, in bytes as charged. */
export const JOURNAL_BUDGETS = { metaDoc: 4096, metaAll: 4 * 2 ** 20, pendingAll: 32 * 2 ** 20 };
const NO_ROOM_META = "too many documents are kept for sync on this device: not saved";
const NO_ROOM_PENDING = "this version is too large to keep for sync now: not saved";
// (the rows that aren't a document's: the handles' counter, and the budgets' counters)
const COUNTER = [SYNC_NB, "n"], META = [SYNC_NB, "b:m:" + JOURNAL_NS], PENDING = [SYNC_NB, "b:p:" + JOURNAL_NS];

const rq = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
// (a sync row as the history store keeps it: its key's parts, and its value under v)
/** @param {string[]} key a row's [nb, time] @param {unknown} v */
const rowOf = ([nb, time], v) => ({ nb, time, v });
const refusedWith = (why) => Object.assign(new Error(why), { refusal: why });

// (a budget's counter raised by `delta` within `limit`, in the caller's transaction; over it, refused)
async function charge(st, key, delta, limit, why) {
  if (!delta) return;
  const cur = (await rq(st.get(key)))?.v ?? { bytes: 0 };
  const bytes = cur.bytes + delta;
  if (delta > 0 && bytes > limit) throw refusedWith(why);
  st.put(rowOf(key, { bytes: Math.max(0, bytes) }));
}

// (the document's registry row, made if `make` and it has none: its handle h and the metadata charged to it)
async function registry(st, id, make) {
  const key = registryKey(JOURNAL_NS, id), cur = (await rq(st.get(key)))?.v;
  if (cur || !make) return cur ? { key, ...cur } : null;
  const n = (await rq(st.get(COUNTER)))?.v?.next ?? 0, h = handleOf(n);
  // (the counter charged as it is, recharged as it grows)
  await charge(st, META, rowCharge(COUNTER, { next: n + 1 }) - (n ? rowCharge(COUNTER, { next: n }) : 0), JOURNAL_BUDGETS.metaAll, NO_ROOM_META);
  st.put(rowOf(COUNTER, { next: n + 1 }));
  return { key, h, meta: 0, fresh: true };
}

// (the document's metadata rows, j (jseq), m (its sync start), s (its slot, 2c-2), k (its pull cursor, 2c-3) and w (what
// it goes as on the server, when not as itself: goesAs), those in
// `changes` rewritten, and its metadata recharged: the registry's and these rows', together within the document's 4 KiB
// and everything's 4 MiB)
const META_ROWS = ["j", "m", "s", "k", "w"];
async function setMeta(st, reg, changes) {
  let rows = 0;
  for (const L of META_ROWS) {
    const key = rowKey(reg.h, L), v = L in changes ? changes[L] : (await rq(st.get(key)))?.v;
    if (v !== undefined) rows += rowCharge(key, v);
  }
  // (the registry's own charge counted with a meta field as wide as the one it will hold)
  const total = rowCharge(reg.key, { h: reg.h, meta: rowCharge(reg.key, { h: reg.h, meta: 0 }) + rows }) + rows;
  if (total > JOURNAL_BUDGETS.metaDoc) throw refusedWith(NO_ROOM_META);
  await charge(st, META, total - reg.meta, JOURNAL_BUDGETS.metaAll, NO_ROOM_META);
  st.put(rowOf(reg.key, { h: reg.h, meta: total }));
  reg.meta = total;
  for (const L of META_ROWS) if (L in changes) st.put(rowOf(rowKey(reg.h, L), changes[L]));
}

// ---- 2c-2: what the sender reads (plan r4 §2.2, r9 §3.2, §3.3, §3.8; design-2c2 r1).  One slot per document per
// device, held by the writer's lock (#215); a document's synced history, started once, under its own history key
// (William's D6(a)); every local patch on it given, in its T1, an `l` row at its j (the outbox, in send order) and its
// client's next cseq, and charged to sync's local budget (the debt) until the server acknowledges it.

/** Sync's local budget (r9 §3.8): the local patches the server hasn't acknowledged, a document's and its namespace's (in
 * each history database: notebooks' and boards' apart). */
export const SYNC_DEBT = { docCount: 10000, docBytes: 16 * 2 ** 20, nsCount: 50000, nsBytes: 64 * 2 ** 20 };
const NO_ROOM_DEBT = "more unsent changes than this browser keeps for syncing: not kept as a version";
const DEBT = [SYNC_NB, "b:d:" + JOURNAL_NS];
// (the texts a refusal says, of the document's kind's noun: "notebook" unless the caller says otherwise)
const NOT_THIS_CLIENT = (noun) => `not this device's sync client for this ${noun}: reload this page`;
/** The history key of a document's synced history, its `n`th start. */
export const syncedKey = (id, n) => `${id}:s${n}`;
// (a patch id's client: patchflow's "<11 base-36 time digits>_<client>")
const clientOf = (time) => (typeof time === "string" && time[11] === "_" ? time.slice(12) : null);
const lseqs = (h, from = 0) => IDBKeyRange.bound(seqKey(h, "l", from), seqKey(h, "l", Number.MAX_SAFE_INTEGER));
// (the document's registry row, or null for an id no journal row can have)
async function registered(st, id) {
  try { return await registry(st, id, false); } catch (e) { if (e instanceof RangeError) return null; throw e; }
}
/** The document's sync start ({n, from_j, place?}), slot ({gen, client, cseq, last, fgen, claimed, debt, again?}) and
 * what it goes as (goesAs), read in `st`. */
export async function readSync(st, id) {
  const reg = await registered(st, id);
  if (!reg) return { start: null, slot: null, wire: null };
  return { start: (await rq(st.get(rowKey(reg.h, "m"))))?.v ?? null, slot: (await rq(st.get(rowKey(reg.h, "s"))))?.v ?? null, wire: (await rq(st.get(rowKey(reg.h, "w"))))?.v ?? null };
}

/** At most this many saves' intents wait per document (each pruned once a record holding it, or a later one, is
 * written: r4 §3.3). */
export const MAX_INTENTS = 16;
const NO_ROOM_INTENTS = (noun) => `too many saves of this ${noun} are waiting to be confirmed: not saved`;
const NO_ROOM_INTENTS_RE = /^too many saves of this [a-z]+ are waiting to be confirmed: not saved$/;
const intents = (h, upTo = Number.MAX_SAFE_INTEGER) => IDBKeyRange.bound([SYNC_NB + h, "p"], seqKey(h, "p", upTo));

/** T1 (design r4 §1), in the history's transaction `st`: the document's next j, and at it, with `row`, the version's
 * patch row, and with `intent` ({srev, value, tag?}: the record revision the save's T2 requires, or null, the codec's
 * text of its versioned records, and the save's own tag, if its T2 writes one), the save's intent row, charged to the pending budget, at most MAX_INTENTS waiting.
 * A version without an intent (the execution journal's, a TimeTravel clear's re-record, recovery's catch-up) decides
 * nothing.  Resolves {j}; refused (thrown, with `refusal`), nothing of it is written. */
/** @param {IDBObjectStore} st @param {string} id
 * @param {{ row?: { nb: string, time: string, env?: unknown }, intent?: { srev: unknown, value: unknown, tag?: string } | null, start?: { n: number, client: string }, local?: boolean, noun?: string }} [opts] */
export async function t1Write(st, id, { row, intent, start, local = true, noun = "notebook" } = {}) {
  const reg = await registry(st, id, true);
  const j = ((await rq(st.get(rowKey(reg.h, "j"))))?.v?.j ?? 0) + 1;
  if (intent) {
    if ((await rq(st.count(intents(reg.h)))) >= MAX_INTENTS) throw refusedWith(NO_ROOM_INTENTS(noun));
    const key = seqKey(reg.h, "p", j), v = { srev: intent.srev ?? null, value: intent.value, ...(intent.tag ? { tag: intent.tag } : {}) };
    await charge(st, PENDING, rowCharge(key, v), JOURNAL_BUDGETS.pendingAll, NO_ROOM_PENDING);
    st.put(rowOf(key, v));
  }
  const changes = { j: { j } };
  // (2c-2: the start, with its root patch, in this one transaction: the start row, the slot, the root's l row; never
  // twice)
  let m = (await rq(st.get(rowKey(reg.h, "m"))))?.v ?? null;
  if (start) {
    if (m) throw refusedWith(`this ${noun}'s synced history has already started`);
    m = changes.m = { n: start.n, from_j: j };
    changes.s = { gen: 1, client: start.client, cseq: 1, last: null, fgen: 0, claimed: null, debt: { count: 0, bytes: 0 } };
  }
  if (row && m && local) {
    // (a started document's local patch: on its synced history only, from its slot's client)
    const slot = changes.s ?? (await rq(st.get(rowKey(reg.h, "s"))))?.v;
    if (row.nb !== syncedKey(id, m.n) || !slot || clientOf(row.time) !== slot.client) throw refusedWith(NOT_THIS_CLIENT(noun));
    const lkey = seqKey(reg.h, "l", j), lv = { time: row.time, gen: slot.gen, client: slot.client, cseq: slot.cseq, bytes: 0 };
    // (its debt: the patch row's charge and its l row's, measured with the bytes field as wide as it can be)
    lv.bytes = rowCharge([row.nb, row.time], { env: row.env, j }) + rowCharge(lkey, { ...lv, bytes: Number.MAX_SAFE_INTEGER });
    const debt = { count: slot.debt.count + 1, bytes: slot.debt.bytes + lv.bytes };
    const ns = (await rq(st.get(DEBT)))?.v ?? { count: 0, bytes: 0 };
    // (at both bounds, only this document's own ack can make room)
    if (debt.count > SYNC_DEBT.docCount || debt.bytes > SYNC_DEBT.docBytes) throw Object.assign(refusedWith(NO_ROOM_DEBT), { debt: "doc" });
    if (ns.count + 1 > SYNC_DEBT.nsCount || ns.bytes + lv.bytes > SYNC_DEBT.nsBytes) throw Object.assign(refusedWith(NO_ROOM_DEBT), { debt: "namespace" });
    st.put(rowOf(DEBT, { ...ns, count: ns.count + 1, bytes: ns.bytes + lv.bytes }));
    st.put(rowOf(lkey, lv));
    changes.s = { ...slot, cseq: slot.cseq + 1, last: row.time, debt };
  }
  await setMeta(st, reg, changes);
  if (row) st.put({ ...row, j });
  return { j };
}

/** A new client for the document's slot (after a final refusal, an epoch move, `unknown_client`: 2c-3, 2c-4): its
 * generation raised, its cseq from 1 (the server counts a client's patches 1, 2, 3, …), unclaimed.  The old client's l rows stay as they are, each with its own gen and
 * client, so delayed work for it can still find them, and never touches the new one's (the correctness review's pin 2). */
export async function rotate(st, id, client, { noun = "notebook" } = {}) {
  const reg = await registered(st, id), slot = reg && (await rq(st.get(rowKey(reg.h, "s"))))?.v;
  if (!slot) throw refusedWith(`this ${noun}'s synced history hasn't started`);
  const next = { ...slot, gen: slot.gen + 1, client, cseq: 1, last: null, fgen: 0, claimed: null, rotations: (slot.rotations ?? 0) + 1 };
  await setMeta(st, reg, { s: next });
  return next;
}

/** The local patches the server hasn't acknowledged, in send order (j), after j `after`: at most `max` of them, and as
 * many as fit `maxBytes` (one at least): [{j, time, gen, client, cseq, bytes, sent?}]. */
export function unsent(hdb, id, { after = 0, max = 500, maxBytes = 2 ** 20 } = {}) {
  return new Promise((ok, no) => {
    const tx = hdb.transaction("history", "readonly"), st = tx.objectStore("history"), out = [];
    const g = st.get(registryKey(JOURNAL_NS, id));
    g.onsuccess = () => {
      const h = g.result?.v?.h;
      if (!h) return;
      const r = st.getAll(lseqs(h, after + 1), max);
      r.onsuccess = () => {
        let bytes = 0;
        for (const x of r.result) {
          if (out.length && bytes + x.v.bytes > maxBytes) break;
          bytes += x.v.bytes;
          out.push({ j: Number(x.time.slice(1)), ...x.v });
        }
      };
    };
    tx.oncomplete = () => ok(out);
    tx.onerror = () => no(tx.error);
  });
}

// (the document's l rows of one client (its generation and id) with cseq at most `upTo`, each given to `f(row)`)
async function eachOf(st, h, gen, client, upTo, f) {
  for (const r of await rq(st.getAll(lseqs(h)))) if (r.v.gen === gen && r.v.client === client && r.v.cseq <= upTo) f(r);
}

/** The l rows of client (`gen`, `client`) up to cseq `upTo`, marked sent, in `st`, before the request `req` carries them
 * (CORR-SS2B-1): with the client's fence generation `fgen`, the epoch the batch names and the request, so an answer
 * is bound to exactly the rows it answers (the correctness review's A4 on 2c-3).  A row marked by an earlier request is marked again
 * (a resend).  Resolves how many. */
export async function markSent(st, id, { gen, client, upTo, fgen, epoch = null, req = null }) {
  const reg = await registered(st, id);
  if (!reg) return 0;
  let n = 0;
  await eachOf(st, reg.h, gen, client, upTo, (r) => { st.put(rowOf([r.nb, r.time], { ...r.v, sent: { fgen, epoch, req } })); n++; });
  return n;
}

// (the namespace's debt less `count` patches of `bytes`, and its `n` raised: who counts it reads it again)
async function releaseDebt(st, { count, bytes }) {
  const ns = (await rq(st.get(DEBT)))?.v ?? { count: 0, bytes: 0 };
  st.put(rowOf(DEBT, { ...ns, count: Math.max(0, ns.count - count), bytes: Math.max(0, ns.bytes - bytes) }));
}

/** The server's acknowledgement of client (`gen`, `client`) up to cseq `upTo`, in `st`: those l rows deleted and their
 * debt released, the document's and its namespace's.  Idempotent: rows gone stay gone.  (The patches themselves stay:
 * they are TimeTravel's versions.)  Resolves how many. */
export async function acked(st, id, { gen, client, upTo, epoch, req }) {
  const reg = await registered(st, id), slot = reg && (await rq(st.get(rowKey(reg.h, "s"))))?.v;
  if (!slot) return 0;
  // (it goes as another document now (goesAs): an answer of the one it was sent to before says nothing of there)
  if (await rq(st.get(rowKey(reg.h, "w")))) return 0;
  let n = 0, bytes = 0;
  // (with a request: only the rows that request carried, in its epoch (the correctness review's A4 on 2c-3); a later resend re-marks them)
  const mine = (r) => req === undefined || (r.v.sent?.req === req && r.v.sent?.epoch === epoch);
  await eachOf(st, reg.h, gen, client, upTo, (r) => { if (mine(r)) { st.delete([r.nb, r.time]); n++; bytes += r.v.bytes; } });
  if (!n) return 0;
  await releaseDebt(st, { count: n, bytes });
  await setMeta(st, reg, { s: { ...slot, debt: { count: Math.max(0, slot.debt.count - n), bytes: Math.max(0, slot.debt.bytes - bytes) } } });
  return n;
}

// ---- 2c-3: what the server answers, applied

/** A claim's answer (`doc_claim`, r9 §5.8), recorded in `st` only for the client it was sent for, its generation and
 * id: a delayed answer for an earlier client marks nothing.  Resolves whether it was recorded. */
export async function recordClaim(st, id, { gen, client, epoch, fgen }) {
  const reg = await registered(st, id), slot = reg && (await rq(st.get(rowKey(reg.h, "s"))))?.v;
  if (!slot || slot.gen !== gen || slot.client !== client) return false;
  await setMeta(st, reg, { s: { ...slot, claimed: { epoch, client }, fgen } });
  return true;
}

/** The document's pull cursor ({epoch, after, chain}), start, whether its client was ever claimed, and what it goes as
 * (goesAs), read in `st`. */
export async function readCursor(st, id) {
  const reg = await registered(st, id), row = async (L) => (await rq(st.get(rowKey(reg.h, L))))?.v ?? null;
  if (!reg) return { cursor: null, start: null, claimed: false, wire: null };
  return { cursor: await row("k"), start: await row("m"), claimed: !!(await row("s"))?.claimed, wire: await row("w") };
}

// (a patch envelope as one canonical text: its keys sorted, for comparing a stored patch with one received)
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

/** One page of the server's batches applied, in `st` (one history transaction): only if the cursor is still `expect`
 * (a compare and swap: two pages checked against the same cursor can't both be applied, the correctness review's A2), each patch of
 * `rows` ([{time, env}], in the server's order) appended to the synced history with the next j and no l row and no
 * debt (it's the server's); one already stored is skipped only if it is exactly that patch (the correctness review's A4), and a different
 * one under the same id refuses the page; then the cursor is `next`.  A document not started here yet is started with
 * `start` ({client}), no root of its own: the server's patches are its history.  `place`: where the page is from, noted
 * in the start.  `wire`: the document the page is of, for one that goes as another (goesAs), null for one that doesn't: refused if that changed, and
 * a patch of the page still waiting here to be sent isn't any more (the server has it, whoever sent it); and what this
 * device still lacks of the document refused before (`need`: goesAs) is counted again.  Resolves {j,
 * applied, fresh: the patches stored now, own: whether a debt was released, ask: whether that document is to be asked
 * again for what else it had}; refused (thrown, with `refusal`, and `moved`
 * if another tab went on meanwhile), nothing of it is written. */
export async function applyPage(st, id, { expect, next, rows, start, place, wire, noun = "notebook" }) {
  const reg = await registry(st, id, true);
  const changes = {};
  let m = (await rq(st.get(rowKey(reg.h, "m"))))?.v ?? null;
  if (!m) {
    if (!start) throw refusedWith(`this ${noun}'s synced history hasn't started here`);
    m = changes.m = { n: 1, from_j: null };
    changes.s = { gen: 1, client: start.client, cseq: 1, last: null, fgen: 0, claimed: null, debt: { count: 0, bytes: 0 } };
  }
  const w = (await rq(st.get(rowKey(reg.h, "w"))))?.v ?? null;
  if (wire !== undefined && (wire === null ? w : w?.doc !== wire || w.place !== place)) throw Object.assign(refusedWith("this notebook goes as another document now: this page is not applied"), { moved: true });
  if (place !== undefined && m.place !== place) { m = changes.m = { ...m, place }; await noted(st); }
  const cur = (await rq(st.get(rowKey(reg.h, "k"))))?.v ?? null;
  if (canon(cur) !== canon(expect ?? null)) throw Object.assign(refusedWith("the pull cursor moved: this page is not applied"), { moved: true });
  const key = syncedKey(id, m.n);
  let j = (await rq(st.get(rowKey(reg.h, "j"))))?.v?.j ?? 0;
  const fresh = [], here = [];
  for (const r of rows) {
    const had = await rq(st.get([key, r.time]));
    if (had) {
      if (canon(had.env) !== canon(r.env)) throw refusedWith(`another patch is stored under a received patch's id: this ${noun} stops syncing`);
      if (wire) here.push(had);
      continue;
    }
    j++;
    fresh.push(r);
    st.put({ nb: key, time: r.time, env: r.env, j });
  }
  if (fresh.length) changes.j = { j };
  changes.k = next;
  const own = here.length ? await arrived(st, reg, here, changes) : 0;
  if (w?.need && fresh.length) {
    const need = await lacking(st, id, m, w.need);
    if (canon(need) !== canon(w.need)) {
      changes.w = needing(w, need, w.more);
      await noted(st);
    }
  }
  await setMeta(st, reg, changes);
  return { j, applied: fresh.length, fresh, own: own > 0, ask: !!changes.w?.ask };
}

// ---- a document that goes as another one (doc-sync.ts: an account's readable documents are refused for good once it is
// end-to-end encrypted, so each goes again, whole, as a new document of the server's)

// (what the counts read with the debt row are of has changed, though its count and bytes may not have)
async function noted(st) {
  const ns = (await rq(st.get(DEBT)))?.v ?? { count: 0, bytes: 0 };
  st.put(rowOf(DEBT, { ...ns, n: (ns.n ?? 0) + 1 }));
}
// (the patches `rows` ([{j, time}]) no longer wait to be sent: their l rows deleted, and what they counted released into
// `changes`' slot.  Resolves how many were this document's debt)
async function arrived(st, reg, rows, changes) {
  let own = 0, bytes = 0, again = 0;
  for (const { j, time } of rows) {
    if (!Number.isSafeInteger(j)) continue;
    const key = seqKey(reg.h, "l", j), l = (await rq(st.get(key)))?.v;
    if (!l || l.time !== time) continue;
    st.delete(key);
    if (l.again) again++;
    else { own++; bytes += l.bytes; }
  }
  if (!own && !again) return 0;
  const slot = changes.s ?? (await rq(st.get(rowKey(reg.h, "s"))))?.v;
  if (slot) changes.s = { ...slot, debt: { count: Math.max(0, slot.debt.count - own), bytes: Math.max(0, slot.debt.bytes - bytes) }, again: Math.max(0, (slot.again ?? 0) - again) };
  if (own) await releaseDebt(st, { count: own, bytes });
  if (again) await noted(st);
  return own;
}

/** How many of the clients whose patches a device lacks are kept (goesAs): the metadata's 4 KiB hold them. */
export const NEED_KEPT = 32;
// (of `clients` ([[client, n]]: the first n patches of each), those of which this device holds fewer: a client's patches
// come in order, so as many as were taken of it are all of them)
async function lacking(st, id, m, clients) {
  const held = new Map(), key = m && syncedKey(id, m.n);
  if (key) for (const [, time] of await rq(st.getAllKeys(IDBKeyRange.bound([key, ""], [key, "\uffff"])))) {
    const c = clientOf(time);
    held.set(c, (held.get(c) ?? 0) + 1);
  }
  return clients.filter(([c, n]) => (held.get(c) ?? 0) < n);
}
// (`w` with what is lacked, `need`; with `more`, there may be other clients: asked for once these are here)
function needing(w, need, more) {
  const { need: _n, more: _m, ask: _a, ...rest } = w, kept = need.slice(0, NEED_KEPT);
  more = more || need.length > NEED_KEPT;
  return { ...rest, ...(kept.length ? { need: kept, ...(more ? { more: 1 } : {}) } : more ? { ask: 1 } : {}) };
}
/** From now on the document goes to the server at `place` (an account's generation) as its document `doc`, its patches
 * carried by the patches of a client of its own there, `client` (`w`: {place, doc, client, last}; doc-sync.ts).  With
 * `whole`, all of it goes again: the pull cursor forgotten, and an l row made, at its own j, for every patch of its synced
 * history that has none (`again`: no debt, it is stored already; counted in the slot).  Nothing else of the document
 * changes: its id, its history, its record and its slot's client are what they were, so open tabs go on.  Idempotent:
 * already so, nothing is written; or, with `past`, a cursor the server's document doesn't reach, unless it is still there.
 *
 * `refused`: this one follows a document refused for good.  What only another device has of that one can't be had here until
 * that device sends it: `taken` ({clients: [[client, n]], more}), what the server had taken of each client, says of which this
 * device holds less, `need`, until it comes (applyPage).  Not said, it is to be asked (`ask`: tookOf).
 * Resolves how many patches go again. */
export async function goesAs(st, id, { place, doc, client, whole = true, refused = false, taken = undefined, past = undefined }) {
  const reg = await registry(st, id, true), row = async (L) => (await rq(st.get(rowKey(reg.h, L))))?.v ?? null;
  const w = await row("w"), k = past ? await row("k") : null, m = await row("m"), slot = await row("s");
  if (past ? canon(k) !== canon(past) : w && w.place === place && w.doc === doc) return 0;
  const changes = {};
  let n = 0;
  if (whole) {
    changes.k = null;
    if (m && slot) {
      const waiting = new Map((await rq(st.getAll(lseqs(reg.h)))).map((r) => [Number(r.time.slice(1)), r.v.time])), key = syncedKey(id, m.n);
      for (const r of await rq(st.getAll(IDBKeyRange.bound([key, ""], [key, "\uffff"])))) {
        const had = waiting.get(r.j);
        if (!Number.isSafeInteger(r.j) || (had !== undefined && had !== r.time)) throw refusedWith("a version of this notebook has no place of its own in its history: it isn't sent again");
        if (had !== undefined) continue;
        waiting.set(r.j, r.time);
        st.put(rowOf(seqKey(reg.h, "l", r.j), { time: r.time, gen: 0, client: clientOf(r.time), cseq: 0, bytes: rowCharge([r.nb, r.time], { env: r.env, j: r.j }), again: 1 }));
        n++;
      }
      changes.m = { ...m, place };
      changes.s = { ...slot, again: (slot.again ?? 0) + n };
    }
  }
  const now = { place, doc, client, last: null };
  changes.w = refused ? (taken ? needing(now, await lacking(st, id, m, taken.clients), taken.more) : { ...now, ask: 1 })
    : w ? { ...now, ...(w.need ? { need: w.need } : {}), ...(w.more ? { more: 1 } : {}), ...(w.ask && w.place === place ? { ask: 1 } : {}) } : now;
  await setMeta(st, reg, changes);
  await noted(st);
  return n;
}
/** What the server had taken of the document that was refused, `taken`, is known now: what this device lacks of it (goesAs). */
export async function tookOf(st, id, { place, taken }) {
  const reg = await registered(st, id), row = async (L) => (await rq(st.get(rowKey(reg.h, L))))?.v ?? null, w = reg && (await row("w"));
  if (!w || w.place !== place || !w.ask) return;
  await setMeta(st, reg, { w: needing(w, await lacking(st, id, await row("m"), taken.clients), taken.more) });
  await noted(st);
}
/** The document's start noted as known to the server at `place` (its pull answered there). */
export async function notePlace(st, id, place) {
  const reg = await registered(st, id), m = reg && (await rq(st.get(rowKey(reg.h, "m"))))?.v;
  if (!m || m.place === place) return;
  await setMeta(st, reg, { m: { ...m, place } });
  await noted(st);
}
/** In what the document goes as (`w`, only while it is still `place` and `client`): the last carrying patch's id, before it
 * is sent (`last`: ids only rise, across reloads and clock changes), or another client (`next`), its ids afresh.
 * Resolves whether it was written. */
export async function carrier(st, id, { place, client, last = undefined, next = undefined }) {
  const reg = await registered(st, id), w = reg && (await rq(st.get(rowKey(reg.h, "w"))))?.v;
  if (!w || w.place !== place || w.client !== client) return false;
  await setMeta(st, reg, { w: next ? { ...w, client: next, last: null } : { ...w, last } });
  return true;
}
/** The patches `rows` ([{j, time}]) are on the server, carried to `place` as `doc` by `client`: resolves whether a debt was
 * released.  A late answer, the document going elsewhere by now (another tab's doing), says nothing of there: nothing is
 * written. */
export async function carried(st, id, rows, { place, doc, client }) {
  const reg = await registered(st, id), w = reg && (await rq(st.get(rowKey(reg.h, "w"))))?.v;
  if (!w || w.place !== place || w.doc !== doc || w.client !== client) return false;
  const changes = {}, own = await arrived(st, reg, rows, changes);
  if (changes.s) await setMeta(st, reg, changes);
  return own > 0;
}

/** A T1 refused for room (2c-1d-iii §1: the intents' bound, the pending or the metadata budget, or the history
 * database's quota), after which the save's record is still written, marked: true.  Any other refusal (not the
 * writer, the fence, the workspace) is the save's own: not saved. */
export const roomRefused = (r) => !!r && (r.quota === true || r.refused === NO_ROOM_META || r.refused === NO_ROOM_PENDING || (typeof r.refused === "string" && NO_ROOM_INTENTS_RE.test(r.refused)) || r.refused === NO_ROOM_DEBT);
/** What an intent of the codec's text `value` is charged, at most (its key as wide as a key can be). */
export const intentCharge = (value) => rowCharge([SYNC_NB + "z".repeat(SYNC_KEY_BOUNDS.handle), "p" + "9".repeat(16)], { srev: Number.MAX_SAFE_INTEGER, value });

/** The document's intents at or below j `upTo` deleted, in `st`, and their charges released (design r4 §3.3: only
 * after a record write holding j `upTo` has committed).  Resolves how many. */
export async function pruneIntents(st, id, upTo) {
  let reg;
  try { reg = await registry(st, id, false); } catch (e) { if (e instanceof RangeError) return 0; throw e; }
  if (!reg) return 0;
  const rows = await rq(st.getAll(intents(reg.h, upTo)));
  let freed = 0;
  for (const r of rows) { freed += rowCharge([r.nb, r.time], r.v); st.delete([r.nb, r.time]); }
  await charge(st, PENDING, -freed, Infinity, "");
  return rows.length;
}

/** A dropped document's journal rows deleted, in the drop's transaction, and their charges released.
 * A truthy result asks the caller to notify writers once that transaction commits. */
export async function dropRows(st, id) {
  // (an id no journal row can have: none to drop)
  let reg;
  try { reg = await registry(st, id, false); } catch (e) { if (e instanceof RangeError) return; throw e; }
  if (!reg) return;
  await pruneIntents(st, id, Number.MAX_SAFE_INTEGER);
  // (a started document's synced history with it, and its debt released (2c-2))
  const m = (await rq(st.get(rowKey(reg.h, "m"))))?.v, slot = (await rq(st.get(rowKey(reg.h, "s"))))?.v;
  if (m) {
    st.delete(IDBKeyRange.bound([syncedKey(id, m.n), ""], [syncedKey(id, m.n), "\uffff"]));
    st.delete(IDBKeyRange.bound([id, ""], [id, "\uffff"]));
  }
  if (slot?.debt?.count) await releaseDebt(st, slot.debt);
  else if (m) await noted(st);
  await charge(st, META, -reg.meta, Infinity, "");
  st.delete(IDBKeyRange.bound([SYNC_NB + reg.h, ""], [SYNC_NB + reg.h, "\uffff"]));
  st.delete(reg.key);
  return !!slot?.debt?.count;
}

/** The document's journal as the history database has it: {J, intents: [{j, srev, value, tag?}] in increasing j, jOf:
 * Map(patch time → j) (of its synced history once started), start, slot, lrows (2c-2), cursor (2c-3)}. */
export function readJournal(hdb, id) {
  return new Promise((ok, no) => {
    const tx = hdb.transaction("history", "readonly"), st = tx.objectStore("history"), out = { J: 0, intents: [], jOf: new Map(), start: null, slot: null, lrows: 0, cursor: null, wire: null };
    const rowsOf = (key) => { const rows = st.getAll(IDBKeyRange.bound([key, ""], [key, "\uffff"])); rows.onsuccess = () => { for (const r of rows.result) if (Number.isSafeInteger(r.j)) out.jOf.set(r.time, r.j); }; };
    const g = st.get(registryKey(JOURNAL_NS, id));
    g.onsuccess = () => {
      const h = g.result?.v?.h;
      if (!h) return rowsOf(id);
      const j = st.get(rowKey(h, "j")), p = st.getAll(intents(h)), m = st.get(rowKey(h, "m")), s = st.get(rowKey(h, "s")), l = st.count(lseqs(h));
      j.onsuccess = () => { out.J = j.result?.v?.j ?? 0; };
      p.onsuccess = () => { out.intents = p.result.map((r) => ({ j: Number(r.time.slice(1)), srev: r.v.srev, value: r.v.value, ...(r.v.tag ? { tag: r.v.tag } : {}) })); };
      m.onsuccess = () => { out.start = m.result?.v ?? null; rowsOf(out.start ? syncedKey(id, out.start.n) : id); };
      s.onsuccess = () => { out.slot = s.result?.v ?? null; };
      const k = st.get(rowKey(h, "k"));
      k.onsuccess = () => { out.cursor = k.result?.v ?? null; };
      const w = st.get(rowKey(h, "w"));
      w.onsuccess = () => { out.wire = w.result?.v ?? null; };
      l.onsuccess = () => { out.lrows = l.result; };
    };
    tx.oncomplete = () => ok(out);
    tx.onerror = () => no(tx.error);
  });
}

/** The namespace's debt row ({count, bytes} of the local patches the server hasn't acknowledged, every document's), a
 * cheap read that changes whenever any document's debt does (a T1's charge, an acknowledgement, a dropped document). */
export function readDebt(hdb) {
  return new Promise((ok, no) => {
    const r = hdb.transaction("history", "readonly").objectStore("history").get(DEBT);
    r.onsuccess = () => ok(r.result?.v ?? { count: 0, bytes: 0 });
    r.onerror = () => no(r.error);
  });
}

/** The documents with local patches the server hasn't acknowledged (their slot's debt above 0, which a new client's
 * slot carries over: rotate), read in one transaction: the registry, then each registered document's slot, with the
 * debt row they were read with.  Those going again as another document (goesAs) are among them while any of their patches
 * waits, and, with `place`, each started one the server at `place` hasn't answered for yet: whether it has them isn't
 * known; `behind` are those with patches only another device has (goesAs), and `unsure` those that may have.  More than
 * `max` registered: `over`, and no ids (the caller says less). */
export function unackedDocs(hdb, { max = 5000, place = undefined } = {}) {
  return new Promise((ok, no) => {
    const tx = hdb.transaction("history", "readonly"), st = tx.objectStore("history");
    const out = { ids: [], behind: [], unsure: [], debt: { count: 0, bytes: 0 }, over: false };
    const d = st.get(DEBT);
    d.onsuccess = () => { out.debt = d.result?.v ?? { count: 0, bytes: 0 }; };
    const pre = "d:" + JOURNAL_NS + ":";
    const regs = st.getAll(IDBKeyRange.bound([SYNC_NB, pre], [SYNC_NB, pre + "￿"]), max + 1);
    regs.onsuccess = () => {
      if (regs.result.length > max) { out.over = true; return; }
      for (const r of regs.result) {
        const h = r?.v?.h;
        if (typeof h !== "string") continue;
        const s = st.get(rowKey(h, "s")), id = r.time.slice(pre.length);
        if (place !== undefined) {
          const w = st.get(rowKey(h, "w"));
          w.onsuccess = () => { const v = w.result?.v; if (v?.need) out.behind.push(id); else if (v?.ask) out.unsure.push(id); };
        }
        s.onsuccess = () => {
          const v = s.result?.v;
          if ((v?.debt?.count ?? 0) > 0 || (v?.again ?? 0) > 0) { out.ids.push(id); return; }
          if (place === undefined || !v) return;
          const m = st.get(rowKey(h, "m"));
          m.onsuccess = () => { if (m.result?.v && m.result.v.place !== place) out.ids.push(id); };
        };
      }
    };
    tx.oncomplete = () => ok(out);
    tx.onerror = () => no(tx.error);
  });
}
