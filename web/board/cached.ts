// Open from IndexedDB first (~/notes/board-plan/board-in-cocalc.md): a
// store for a document kept elsewhere (CoCalc's, synced; here a remote
// with a delay in the tests) that keeps a copy in this browser, shows that
// copy at once, and then asks the remote whether it still has the same
// document (its hash):
//
//   the same              nothing changes (edits the copy holds, made
//                         offline, go to the remote)
//   another               the remote's replaces the copy; or, with edits
//                         here meanwhile, the two are merged by records
//                         (merge3: a change on one side is taken, on both
//                         sides ours, and the board says so)
//   unreachable           the copy stays, and edits are kept in it
//
// No copy yet: load() waits for the remote.  Edits go to the copy at once
// and to the remote once it has answered, in order.  A document from
// elsewhere reaches the board through subscribe().

import { canonical, cleanDoc, PAGE_KEYS, paged as promoteCanvas, getOwn, setOwn, type BoardDoc } from "./doc";
import { canon, fromRecords, toRecords } from "./history";
import type { BoardStore } from "./mount";
import { openDb } from "./idb-open";
import { alignParallelEdges } from "./parallel-edges";

/** A document kept elsewhere: CoCalc's syncdb (later); a fake one in the tests. */
export interface RemoteBoard {
  /** The SHA-256 (hex) of the canonical JSON of the document it has now; null: none yet.  Rejects: unreachable. */
  hash(): Promise<string | null>;
  /** The document it has now; null: none yet. */
  load(): Promise<BoardDoc | null>;
  /** Keep the document, only if the document it has now is `expected` (its
   * hash; null: it has none), checked and written as one step: true if
   * kept, false if not.  Always a precondition: null is "none", never "any"
   * (CORR-6B0-1). */
  save(doc: BoardDoc, expected: string | null): Promise<boolean>;
  /** save(doc, ifHash) is a compare-and-swap: required (a hash asked just
   * before a save is not one, CORR-DAF-2); cachedStore refuses a remote
   * without it. */
  cas: true;
  /** Its changes made elsewhere (another person, another tab): the document then. */
  subscribe?(f: (doc: BoardDoc) => void): () => void;
}

/** A copy kept in this browser: the canonical JSON shown, its hash, and the
 * remote version it is based on (its hash; while it holds edits the remote
 * has not seen, the version itself); `v`, how many times it was written
 * (the cache's: put() sets it). */
export interface CachedDoc { key: string; json: string; hash: string; remoteHash: string | null; base?: string; at: number; v?: number }
/** A copy's version as put() compares it: null, none; else how many times it was written. */
export const versionOf = (c: CachedDoc | null | undefined) => (c ? c.v ?? 0 : null);
export interface DocCache {
  get(key: string): Promise<CachedDoc | null>;
  /** Keep `c`, only if the copy kept now is version `expected` (null: none),
   * checked and written as one step (one transaction): its version is then
   * `expected + 1`.  False if another (a store of this tab's or another's)
   * wrote it since (CORR-67E-1). */
  put(c: CachedDoc, expected: number | null): Promise<boolean>;
}

/** The SHA-256 of a document's canonical JSON, in hex ("" where there is no crypto.subtle: never the same as a remote's). */
export async function docHash(d: BoardDoc): Promise<string> {
  if (!globalThis.crypto?.subtle) return "";
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(d))));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- the copies: IndexedDB --------------------------------------------------

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

// (after an open of the copies' database that failed, how long before one is tried again)
const DOC_OPEN_RETRY_MS = 30_000;

/** The caption's words when this browser's copy couldn't be opened, and the saved document is shown instead. */
export const COPY_UNAVAILABLE = "**This browser's copy of the board couldn't be opened**, so the saved board is shown: edits made here and not saved yet aren't in it. Edits now go to the saved board.";

/** Copies of documents in this browser's IndexedDB (database
 * sagebrush-board-docs-2), the least recently opened dropped beyond `max`.
 * (-2: copies whose pages have ids.  The first database's copies, from
 * development builds before pages had ids, are never read: one holding
 * edits the remote has not seen loses them, CORR-DAF-1.  The store has not
 * shipped with it.) */
export class IdbDocCache implements DocCache {
  private db: Promise<IDBDatabase> | null = null;
  private failedAt = -Infinity;
  /** @param openMs how long an open may take (idb-open.ts): one that doesn't answer fails */
  constructor(private name = "sagebrush-board-docs-2", private max = 200, private openMs = 3000) {}
  private open(): Promise<IDBDatabase> {
    // (bounded, web/board/idb-open.ts: an open can stay unanswered for good,
    // behind another page's upgrade, and the board would never open; one that
    // fails is no copy, as the store's callers take it.  After one that failed,
    // none tried for DOC_OPEN_RETRY_MS: each use fails at once.  Closed when
    // another page asks for a version change: opened again by the next use)
    if (!this.db && Date.now() - this.failedAt < DOC_OPEN_RETRY_MS) return Promise.reject(new Error(`${this.name}: not open (it did not open recently)`));
    if (!this.db) {
      const p: Promise<IDBDatabase> = openDb(this.name, 1, (db) => { db.createObjectStore("docs", { keyPath: "key" }).createIndex("at", "at"); }, () => { if (this.db === p) this.db = null; }, this.openMs);
      this.db = p;
      p.catch(() => { if (this.db === p) { this.db = null; this.failedAt = Date.now(); } });
    }
    return this.db;
  }
  async get(key: string): Promise<CachedDoc | null> {
    const db = await this.open(), st = db.transaction("docs", "readwrite").objectStore("docs");
    const c = (await req(st.get(key))) as CachedDoc | undefined;
    if (!c) return null;
    // (opened now: the last to be dropped; in the same transaction, so never over a newer copy)
    st.put({ ...c, at: Date.now() });
    return c;
  }
  async put(c: CachedDoc, expected: number | null): Promise<boolean> {
    const db = await this.open(), t = db.transaction("docs", "readwrite"), st = t.objectStore("docs");
    const done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
    if (versionOf((await req(st.get(c.key))) as CachedDoc | undefined) !== expected) { await done; return false; }
    st.put({ ...c, v: (expected ?? 0) + 1 });
    const n = await req(st.count());
    if (n > this.max) {
      // (the least recently opened beyond the limit)
      let extra = n - this.max;
      const cur = st.index("at").openCursor();
      cur.onsuccess = () => { const k = cur.result; if (k && extra-- > 0) { k.delete(); k.continue(); } };
    }
    await done;
    return true;
  }
}

// ---- merging ----------------------------------------------------------------

/** What both sides changed: kept as ours. */
export interface Conflict { type: string; page: string; id: string; field: string; cycle?: true }

// (a record's key: its type, page and id, whatever they hold, CORR-3D2-3)
const recKey = (r: any) => JSON.stringify([r.type, r.page, r.id]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Records (a list) as fromRecords reads them. */
export const records = (rs: any[]) => {
  const match = (where: any) => (r: any) => Object.entries(where).every(([k, v]) => r[k] === v);
  return { get: (w: object) => rs.filter(match(w)), getOne: (w: object) => rs.find(match(w)), set: () => { throw new Error("read only"); }, delete: () => { throw new Error("read only"); }, isEqual: () => false } as any;
};

/**
 * Three documents merged by records (history.ts: the document, its pages,
 * items and edges, keyed): from `base`, a record or a field changed on one
 * side only takes that side's change, a record added or removed on one side
 * is added or removed; changed on both sides differently, ours is kept and
 * listed.  The pictures' sizes merge by name.
 */
export function merge3(base: BoardDoc, ours: BoardDoc, theirs: BoardDoc): { doc: BoardDoc; conflicts: Conflict[] } {
  // The canvas is the same page even if only one tab pressed Add page.
  // Give all three versions its record key before comparing their fields.
  if (!base.pages?.length && (ours.pages?.length || theirs.pages?.length)) {
    const copy = { ...base }, id = promoteCanvas(copy)[0].id;
    const hasCanvas = (d: BoardDoc) => !d.pages?.length || d.pages.some(p => p.id === id);
    const promote = (d: BoardDoc) => {
      if (d.pages?.length) return d;
      const c = { ...d };
      promoteCanvas(c)[0].id = id;
      return c;
    };
    if (hasCanvas(ours) && hasCanvas(theirs)) {
      base = copy;
      ours = promote(ours);
      theirs = promote(theirs);
    }
  }
  const baseRecs = toRecords(base);
  if (base.pages?.length) {
    ours = matchCanvas(base, baseRecs, ours);
    theirs = matchCanvas(base, baseRecs, theirs);
  }
  // New anonymous pages get temporary ids. Assign their prefixes in content order, so a tie between
  // two insertions has the same outcome in both tabs even before the store gives the pages ids.
  const anon = (d: BoardDoc) => d.pages?.some(p => p.id == null);
  const reverse = anon(ours) && (!anon(theirs) || canon(ours.pages) > canon(theirs.pages));
  const oRecs = aligned(baseRecs, toRecords(ours), reverse ? "t" : "o", theirs);
  const tRecs = aligned(baseRecs, toRecords(theirs), reverse ? "o" : "t", ours);
  // (pages that cannot be told apart: ours, and said so, CORR-EB9-2)
  if (!oRecs || !tRecs) return { doc: cleanDoc(ours), conflicts: [{ type: "page", page: "", id: "", field: "pages" }] };
  // A cut to another page changes the item's page, not its identity.
  // Only follow an existing id that names a single item in every version
  // where it occurs. Reused ids and independent additions stay page-local.
  const movable = new Set(baseRecs.filter(r => r.type === "item").map(r => r.id));
  for (const rs of [baseRecs, oRecs, tRecs]) {
    const seen = new Set<string>();
    for (const r of rs) if (r.type === "item") {
      if (seen.has(r.id)) movable.delete(r.id);
      seen.add(r.id);
    }
  }
  const key = (r: any) => r.type === "item" && movable.has(r.id) ? JSON.stringify(["item", null, r.id]) : recKey(r);
  const by = (rs: any[]) => new Map(rs.map((r) => [key(r), r]));
  const B = by(baseRecs), O = by(oRecs), T = by(tRecs), out: any[] = [], conflicts: Conflict[] = [];
  const moved = crossed(B, O, T);
  alignPageOrder(baseRecs, oRecs, tRecs);
  alignArrowInsertions(B, O);
  alignArrowInsertions(B, T);
  alignParallelEdges(B, O, T, canon);
  for (const k of new Set([...B.keys(), ...O.keys(), ...T.keys()])) {
    const b = B.get(k), o = O.get(k), t = T.get(k);
    let r: any;
    // Two distinct arrows can have the same number between their ends. Keep both, in content order
    // like the editing hub. The next toRecords numbers them anew in the resulting list.
    if (!b && o?.type === "edge" && t) {
      const left = canon(o), right = canon(t);
      if (left === right) out.push(o);
      else if (left < right) out.push(o, t);
      else out.push(t, o);
      continue;
    }
    // A deletion wins over an untouched page or item, even if inserting
    // or removing a neighbour changed its index. An actual move survives.
    if ((b?.type === "page" || b?.type === "item") && (!o || !t)) {
      r = o ?? t;
      if (!r || (!moved.has(r) && canon({ ...r, pos: b.pos }) === canon(b))) continue;
      conflicts.push({ type: r.type, page: r.page, id: r.id, field: "" });
    }
    else if (same(o, b)) r = t;
    else if (same(t, b) || same(o, t)) r = o;
    // (removed on one side, changed on the other: kept, changed)
    else if (!o || !t) { r = o ?? t; const x = o ?? t; conflicts.push({ type: x.type, page: x.page, id: x.id, field: "" }); }
    else {
      r = {};
      for (const f of new Set([...Object.keys(b ?? {}), ...Object.keys(o), ...Object.keys(t)])) {
        const fb = getOwn(b, f), fo = getOwn(o, f), ft = getOwn(t, f);
        let v: unknown;
        if (f === "images" && o.type === "doc") {
          // (by name: added on either side, removed on one, changed on both differently: ours, CORR-3D2-4)
          const out: Record<string, unknown> = {};
          for (const name of new Set([...Object.keys(fb ?? {}), ...Object.keys(fo ?? {}), ...Object.keys(ft ?? {})])) {
            const ib = getOwn(fb as Record<string, unknown> | undefined, name), io = getOwn(fo as Record<string, unknown> | undefined, name), it = getOwn(ft as Record<string, unknown> | undefined, name);
            let x: unknown;
            if (same(io, ib)) x = it;
            else if (same(it, ib) || same(io, it)) x = io;
            // (changed on both sides: ours, a removal too, CORR-891-4)
            else { x = io; conflicts.push({ type: "doc", page: "", id: "", field: "images." + name }); }
            if (x !== undefined) setOwn(out, name, x);
          }
          v = Object.keys(out).length ? out : undefined;
        }
        else if (same(fo, fb)) v = ft;
        else if (same(ft, fb) || same(fo, ft)) v = fo;
        else { v = fo; conflicts.push({ type: o.type, page: o.page, id: o.id, field: f }); }
        if (v !== undefined) setOwn(r, f, v);
      }
    }
    if (r) out.push(r);
  }
  // (a page removed on one side: its items, kept by the other, go to the first page; a group removed: its members to the top level)
  const header = out.find(r => r.type === "doc");
  // Pages inserted at the same position must come out in the same order in both tabs.
  const ordered = out.filter((r) => r.type === "page").sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || (a.page < b.page ? -1 : 1));
  // A tab deleting the next-to-last page put the remaining canvas back
  // on the document. Other tabs can still have added or edited pages.
  if (!header.paged && ordered.length) {
    const taken = new Set(out.flatMap(r => [r.page, r.id]));
    let n = 1;
    while (taken.has("page-" + n)) n++;
    const canvas: any = { type: "page", page: "page-" + n, id: "", title: "Page 1" };
    for (const k of PAGE_KEYS) if (header[k] !== undefined) { canvas[k] = header[k]; delete header[k]; }
    header.paged = true;
    ordered.unshift(canvas);
    out.push(canvas);
  }
  const pages = new Set(ordered.map(r => r.page)), paged = header.paged;
  ordered.forEach((r, i) => { r.pos = i; });
  const first = ordered[0]?.page ?? "";
  // Moving an orphan onto a group with the same id can join two trees
  // into a loop. Keep the removed page in that case, with its own items.
  if (paged && out.some(r => r.type === "item" && !pages.has(r.page))) {
    const owner = new Map<string, string>(), restore = new Set<string>();
    for (const r of out) if (r.type === "item" && (r.page === first || !pages.has(r.page))) {
      if (owner.has(r.id)) { restore.add(owner.get(r.id)!); restore.add(r.page); }
      owner.set(r.id, r.page);
    }
    for (const p of baseRecs) if (p.type === "page" && restore.has(p.page) && !pages.has(p.page)) {
      pages.add(p.page);
      out.push({ ...p, pos: pages.size - 1 });
      conflicts.push({ type: "page", page: p.page, id: "", field: "" });
    }
  }
  for (const r of out) {
    if ((r.type === "item" || r.type === "edge") && paged && !pages.has(r.page)) r.page = first;
  }
  const doc = fromRecords(records(out), repair => conflicts.push(repair)) as any;
  // (no edges where ours had none: the records always give a list)
  const bare = (m: any, o: any) => { if (m && Array.isArray(m.edges) && !m.edges.length && !o?.edges) delete m.edges; };
  bare(doc, ours);
  (doc.pages ?? []).forEach((p: any, i: number) => bare(p, ours.pages?.find((q) => q.id !== undefined && q.id === p.id) ?? (p.id === undefined ? ours.pages?.[i] : undefined)));
  return { doc: cleanDoc(doc), conflicts };
}

// Inserting before a parallel arrow changes its number. Where all the old arrows are still
// present in order, keep their keys and give the new arrows the remaining keys. Preserve pos.
function alignArrowInsertions(base: Map<string, any>, side: Map<string, any>) {
  const lists = new Map<string, string[]>();
  for (const [k, r] of side) if (r.type === "edge") {
    const pair = JSON.stringify([r.page, r.from, r.to]);
    if (!lists.has(pair)) lists.set(pair, []);
    lists.get(pair)!.push(k);
  }
  const content = ({ id, pos, ...fields }: any) => canon(fields);
  for (const keys of lists.values()) {
    if (!base.has(keys[0]) || base.has(keys[keys.length - 1])) continue;
    const old = keys.filter(k => base.has(k)).map(k => content(base.get(k)));
    const kept = [], added = [];
    for (const k of keys) {
      const r = side.get(k);
      if (content(r) === old[kept.length]) kept.push(r);
      else added.push(r);
    }
    if (kept.length !== old.length) continue;
    kept.concat(added).forEach((r, i) => side.set(keys[i], { ...r, id: side.get(keys[i]).id }));
  }
}

// Older editors flattened the last page into the canvas. Recover its
// identity only on a unique match, using the same test as an anonymous page.
function matchCanvas(base: BoardDoc, baseRecs: any[], side: BoardDoc): BoardDoc {
  if (side.pages?.length) return side;
  const copy = { ...side }, page = promoteCanvas(copy)[0];
  delete page.id;
  delete page.title;
  const matched = aligned(baseRecs, toRecords(copy), "canvas")?.find(r => r.type === "page");
  const old = matched && base.pages!.find(p => p.id === matched.page);
  if (!old) return side;
  const { id, title, template, uses } = old;
  return { ...copy, pages: [{ id, title, template, uses, ...page }] };
}

// An old page or item moved within its list if it crossed an old sibling.
// Records arrive in list order. Scan both ways to find both ends of every
// crossing, even if an insertion also put one back at its old index.
function crossed(base: Map<string, any>, ...sides: Map<string, any>[]) {
  const moved = new Set<object>();
  for (const side of sides) {
    const lists = new Map<string, { record: object; pos: number }[]>();
    for (const [k, r] of side) {
      if (r.type !== "page" && r.type !== "item") continue;
      const was = base.get(k);
      if (!was || was.page !== r.page || was.parent !== r.parent) continue;
      const list = r.type === "page" ? "" : JSON.stringify([r.page, r.parent]);
      if (!lists.has(list)) lists.set(list, []);
      lists.get(list)!.push({ record: r, pos: was.pos });
    }
    for (const list of lists.values()) {
      let hi = -1, lo = Infinity;
      for (const { record, pos } of list) {
        if (pos < hi) moved.add(record);
        hi = Math.max(hi, pos);
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const { record, pos } = list[i];
        if (pos > lo) moved.add(record);
        lo = Math.min(lo, pos);
      }
    }
  }
  return moved;
}

function alignPageOrder(base: any[], ours: any[], theirs: any[]) {
  const ids = (rs: any[]): string[] => rs.filter(r => r.type === "page").map(r => r.page);
  const old = ids(base);
  let a = ids(ours), b = ids(theirs);
  // Where shared pages agree, merge insertions between them. Include
  // holes left by deletions until the page records have been compared.
  const left = new Set(a), right = new Set(b);
  const x = a.filter(id => right.has(id)), y = b.filter(id => left.has(id));
  if (!same(x, y)) {
    // One tab reordered the shared pages. Follow it, keeping the other
    // tab's insertions beside their predecessors. If both reordered them
    // differently, leave the competing positions to the field merge.
    const common = old.filter(id => left.has(id) && right.has(id));
    const follow = (side: string[], shared: Set<string>, order: string[]) => {
      const before: string[] = [], runs = new Map<string, string[]>();
      let run = before;
      for (const id of side) {
        if (shared.has(id)) { run = []; runs.set(id, run); }
        run.push(id);
      }
      return before.concat(order.flatMap(id => runs.get(id)!));
    };
    if (same(x, common)) a = follow(a, right, y);
    else if (same(y, common)) b = follow(b, left, x);
    else return;
  }
  const pos = new Map<string, number>();
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) { pos.set(a[i++], pos.size); j++; }
    else if (j === b.length || left.has(b[j]) || (!right.has(a[i]) && a[i] < b[j])) pos.set(a[i++], pos.size);
    else pos.set(b[j++], pos.size);
  }
  for (const rs of [base, ours, theirs]) for (const r of rs) if (r.type === "page" && pos.has(r.page)) r.pos = pos.get(r.page);
}

// A side's pages without ids (a document from elsewhere: the store gives
// pages ids at open, CORR-DB8-1), keyed as the base's they are: records key
// such a page by its place, which a page put in front of it changes
// (CORR-891-2).  Each is matched to the base page (one this side does not
// have by its id) it shares most with: its items, its title, and each of
// its other fields (intro, slide, background, tour, template) with the same
// value.  Only a match that is the one best both ways is taken: the base
// page is this page's unique best, and this page the base page's unique best
// among this side's (CORR-DAF-3).  Otherwise (a tie, a page whose best
// prefers another, or a page matching none while a base page is left) which
// page it is cannot be told: null (the caller keeps ours, and says so,
// CORR-DB8-3).  Never a guess, by place or otherwise.
function aligned(baseRecs: any[], recs: any[], side: string, other?: BoardDoc): any[] | null {
  const pagesOf = (rs: any[]) => rs.filter((r) => r.type === "page").sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  const sp = pagesOf(recs).filter((r) => r.anon === true);
  if (!sp.length) return recs;
  const own = new Set(pagesOf(recs).filter((r) => r.anon !== true).map((r) => r.page));
  const bp = pagesOf(baseRecs).filter((r) => !own.has(r.page));
  const itemsOf = (rs: any[], pid: string) => new Set(rs.filter((r) => r.type === "item" && r.page === pid).map((r) => r.id));
  const bItems = bp.map((p) => itemsOf(baseRecs, p.page)), sItems = sp.map((p) => itemsOf(recs, p.page));
  const fields = (r: any) => Object.entries(r).filter(([k]) => !["type", "page", "id", "pos", "anon", "title"].includes(k));
  const score = (j: number, i: number) => {
    const p = sp[j], q = bp[i];
    let n = 0;
    for (const id of sItems[j]) if (bItems[i].has(id)) n++;
    if (p.title && p.title === q.title) n += 0.5;
    for (const [k, v] of fields(p)) if (k in q && same(v, q[k])) n += 0.25;
    return n;
  };
  const S = sp.map((_, j) => bp.map((_, i) => score(j, i)));
  // (the one best of a row of scores, -1 for a tie; none above 0: undefined)
  const unique = (v: number[]) => { const best = Math.max(0, ...v); if (best === 0) return undefined; const at = v.flatMap((x, k) => (x === best ? [k] : [])); return at.length === 1 ? at[0] : -1; };
  const to = new Map<number, number>(), chosen = new Map<number, number>();
  for (let j = 0; j < sp.length; j++) {
    const i = unique(S[j]);
    if (i === undefined) continue;
    // (a tie for its best: which it is cannot be told)
    if (i < 0) return null;
    // (its best base page's best is another page, or a tie: not mutual)
    if (unique(S.map((row) => row[i])) !== j) return null;
    chosen.set(i, j);
    to.set(j, i);
  }
  // (a page matching none while a base page is left: it may be that one)
  if (sp.some((_, j) => !to.has(j)) && bp.some((_, i) => !chosen.has(i))) return null;
  // (keys: the base page's; a new page's, none any page has)
  const used = new Set([...baseRecs, ...recs].filter((r) => r.type === "page").map((r) => r.page));
  for (const p of other?.pages ?? []) if (p.id != null) used.add(p.id);
  const key = new Map<string, string>();
  sp.forEach((p, j) => {
    const i = to.get(j);
    if (i !== undefined) key.set(p.page, bp[i].page);
    else { let k = `#${side}${j}`; while (used.has(k)) k += "#"; used.add(k); key.set(p.page, k); }
  });
  return recs.map((r) => (key.has(r.page) ? { ...r, page: key.get(r.page) } : r));
}

/** A document from elsewhere whose pages lack ids, after the store gave its
 * pages ids: each such page given the id of the page of `base` it is
 * (aligned(), strictly), a new one an id of its own; `theirs` itself if
 * every page has an id; null if which page is which cannot be told. */
export function adopted(base: BoardDoc, theirs: BoardDoc): BoardDoc | null {
  if (!theirs.pages?.some((p) => p.id == null)) return theirs;
  const baseRecs = toRecords(base), recs = aligned(baseRecs, toRecords(theirs), "t");
  if (!recs) return null;
  const known = new Set(baseRecs.filter((r) => r.type === "page").map((r) => r.page));
  const taken = new Set(recs.filter((r) => r.type === "page").map((r) => r.page));
  const fresh = new Map<string, string>();
  for (const r of recs) if (r.type === "page" && r.anon === true && !known.has(r.page)) {
    let k; do k = "p" + Math.random().toString(36).slice(2, 10); while (taken.has(k));
    taken.add(k);
    fresh.set(r.page, k);
  }
  const out = recs.map((r) => {
    const page = fresh.get(r.page) ?? r.page;
    if (r.type === "page" && r.anon === true) { const { anon: _a, ...x } = r; return { ...x, page, anon: false }; }
    return page === r.page ? r : { ...r, page };
  });
  return identified(cleanDoc(fromRecords(records(out))));
}

/** The caption's words for a merge with conflicts. */
export const mergedNotice = (n: number) => `**This board was changed elsewhere while you edited it.** The changes are merged; where both changed the same thing (${n}), yours is kept.`;

function conflictNotice(conflicts: Conflict[] = []) {
  if (!conflicts.length) return undefined;
  const other = conflicts.filter(c => !c.cycle).length;
  if (other === conflicts.length) return mergedNotice(other);
  const notice = other ? mergedNotice(other) : "**This board was changed elsewhere while you edited it.** The changes are merged.";
  return notice + " To keep every item visible, one group in each loop was moved to the top level.";
}

// ---- the store --------------------------------------------------------------

/** `d` with an id for each page without one (the file keeps them: a page's
 * identity in a merge, CORR-EB9-2); `d` itself if every page has one. */
export function identified(d: BoardDoc): BoardDoc {
  if (!d.pages?.some((p) => p.id == null)) return d;
  const taken = new Set(d.pages.map((p) => p.id).filter((x) => x != null) as string[]);
  const fresh = () => { let k; do k = "p" + Math.random().toString(36).slice(2, 10); while (taken.has(k)); taken.add(k); return k; };
  return { ...d, pages: d.pages.map((p) => (p.id == null ? { ...p, id: fresh() } : p)) };
}

/** How the store's first load ended, once the remote has answered (or not). */
export type Synced = "fresh" | "same" | "pushed" | "replaced" | "merged" | "offline" | "busy";

/**
 * A BoardStore for `remote`, its copy in `cache` under `key` (see
 * board-in-cocalc.md: the key names one document, scoped to its site,
 * account and project, or an immutable document id).  `synced`: how the
 * first load ended, once the remote has answered.
 *
 * One queue of steps, each finished before the next starts: an edit, the
 * remote's answer to a question, a change made elsewhere.  No step waits on
 * the remote or the screen: what the remote is asked (its hash, its
 * document, a save) is answered by a step of its own, in the order the
 * answers come, so an edit reaches the copy at once, whatever the remote.
 * One save is on its way at a time: whatever the copy holds that the remote
 * has not seen goes next, the copy as it is then, saved only over the
 * remote version the copy is based on (compare-and-swap); a change made
 * elsewhere while a save is on its way refuses it, and is merged with the
 * copy, which goes next (CORR-C06-1).  The documents given the board are given
 * one at a time, each once the one before is shown (CORR-C06-3).
 *
 * Pages have ids (CORR-DB8): the copy is always a document whose pages
 * have them.  With no copy, the store opens by migrating: the remote's
 * document, its pages given ids, saved over it only if the remote still has
 * that document (compare-and-swap); changed meanwhile, from the new one.
 * Only then does anything else begin.  Still changing after ten tries, the
 * newest is opened with ids given here, not saved; `synced` says "busy", and
 * the ids go to the remote with the next save (an edit, a change from
 * elsewhere merged, or the next open), by compare-and-swap like every save
 * (CORR-DAF-4).
 * A document from elsewhere that comes later with pages without ids has
 * them given the ids of the pages they are (adopted()); where which page is
 * which cannot be told, ours is kept, and said.
 */
export function cachedStore(remote: RemoteBoard, key: string, cache: DocCache = new IdbDocCache(),
  retry: { first: number; max: number; tries: number } = { first: 250, max: 8000, tries: 8 }): BoardStore & { synced: Promise<Synced>; busy(): boolean } {
  if (remote.cas !== true) throw new Error("cachedStore: the remote's save must be a compare-and-swap (cas: true)");
  let entry: CachedDoc | null = null;
  // (the remote has answered: edits go to it too)
  let online = false;
  let queue: Promise<unknown> = Promise.resolve();
  const step = <T>(f: () => Promise<T>) => { const p = queue.then(f); queue = p.catch((e) => console.warn("board: the store:", e)); return p; };
  // (closed: its last listener gone; what the remote or a timer answers
  // after that is dropped, never written over a newer store's copy,
  // CORR-67E-1; an edit made before is still kept)
  let closed = false;
  const later = <A extends unknown[]>(f: (...a: A) => Promise<void>) => (...a: A) => { step(async () => { if (!closed) await f(...a); }); };
  let resolveSynced!: (s: Synced) => void;
  const synced = new Promise<Synced>((ok) => (resolveSynced = ok));

  // What the board shows (its edits are made from it): what it loaded, each
  // edit it made (when made), and each document given it, once it says it is
  // shown.  The copy may be ahead of what an edit was made from (documents
  // given and not yet shown, CORR-891-3): the edit is merged with it.
  const listeners = new Set<(d: BoardDoc, notice?: string) => unknown>();
  let view: BoardDoc | null = null;
  const unsent: [BoardDoc, string | undefined][] = [];
  let showing: Promise<unknown> = Promise.resolve();
  function present(d: BoardDoc, notice?: string) {
    if (!listeners.size) { unsent.push([d, notice]); return; }
    const to = [...listeners];
    showing = showing.then(() => Promise.all(to.map((f) => f(d, notice)))).then(() => { view = d; }, (e) => console.warn("board: shown:", e));
  }

  // The copy written, only over the version this store read or wrote last
  // (`ver`): written, true; another store wrote it since (this tab's or
  // another's), false, and that copy is this store's now (CORR-67E-1).
  let ver: number | null = null;
  async function write(next: CachedDoc): Promise<boolean> {
    let ok: boolean;
    try { ok = await cache.put(next, ver); } catch (e) { console.warn("board: the copy:", e); entry = next; return true; }
    if (ok) { entry = { ...next, v: (ver ?? 0) + 1 }; ver = entry.v!; return true; }
    entry = await cache.get(key).catch(() => null);
    ver = versionOf(entry);
    return false;
  }
  // (a newer copy taken: shown, if it is not what the board shows, and pushed)
  function adopt() {
    if (entry && (!view || canonical(view) !== entry.json)) present(parse(entry.json));
    push();
  }
  // the copy as it is now, based on the remote version `remoteHash` (`base` while they differ)
  async function keep(d: BoardDoc, remoteHash: string | null, base?: string): Promise<boolean> {
    const json = canonical(d), hash = await docHash(d);
    return write({ key, json, hash, remoteHash, ...(hash !== remoteHash && base !== undefined ? { base } : {}), at: Date.now() });
  }
  const parse = (json: string) => cleanDoc(JSON.parse(json));
  const dirty = () => !!entry && entry.hash !== entry.remoteHash;
  // the remote version the copy is based on, as a document: kept while
  // they differ; the copy itself, if they do not; none (the remote had no
  // document: an empty board), so a document made here and one made
  // elsewhere meanwhile are merged, not one taken over the other
  const baseOf = (e: CachedDoc) => (e.base !== undefined ? parse(e.base) : e.remoteHash === null ? cleanDoc({}) : parse(e.json));
  // (the remote has `d` now: the copy is based on it)
  async function sent(d: BoardDoc, h: string): Promise<boolean> {
    if (!entry) return true;
    return write(entry.hash === h ? (({ base: _b, v: _v, ...e }) => ({ ...e, remoteHash: h }))(entry) : { ...entry, remoteHash: h, base: canonical(d) });
  }

  // The copy, if it holds what the remote has not seen, to the remote: one
  // save on its way at a time, the next once it is done (from a step); only
  // over the remote version the copy is based on (compare-and-swap: a copy
  // whose ids the remote has not seen, CORR-DAF-4, never written over a
  // change made elsewhere).  Refused: after a wait (doubling, with jitter),
  // the remote's newer document (a change heard meanwhile, or asked for)
  // merged, then pushed; refused `tries` times running, no more: the copy
  // kept, busy, and each edit or change from elsewhere one more try
  // (PERF-6B0-2).
  // While the remote is being asked (`asking`), no save starts: edits are
  // kept in the copy meanwhile, and the latest goes once it has answered;
  // a refusal then is not counted (PERF-67E-2).
  let saving = false, refused = 0, waiting: ReturnType<typeof setTimeout> | null = null, stalled = false, busy = false, asking = 0;
  function push() {
    // (an edit not yet in the copy: the copy is not what to send)
    if (closed || !online || saving || waiting || stalled || asking || pending || !dirty()) return;
    saving = true;
    const d = parse(entry!.json), expected = entry!.remoteHash;
    remote.save(d, expected).then(
      async (ok) => {
        if (ok === false) {
          later(async () => {
            saving = false;
            if (asking) return;
            if (++refused >= retry.tries) { stalled = true; busy = true; resolveSynced("busy"); return; }
            const ms = Math.min(retry.max, retry.first * 2 ** (refused - 1)) * (0.75 + Math.random() / 2);
            waiting = setTimeout(later(async () => {
              waiting = null;
              // (a change heard meanwhile, merged: pushed; else the remote asked)
              if (entry!.remoteHash !== expected) push();
              else ask();
            }), ms);
          })();
          return;
        }
        const h = await docHash(d);
        later(async () => {
          saving = false;
          // (a newer copy, another store's, taken instead: it is what goes next)
          if (!(await sent(d, h))) { adopt(); return; }
          refused = 0; busy = false;
          push();
        })();
      },
      (e) => later(async () => { saving = false; console.warn("board: the remote:", e); })(),
    );
  }
  // (an edit, or a change from elsewhere: once stopped, one more try; true
  // if stopped: the remote's document, then, may be newer than any heard)
  const kick = () => { if (!stalled) return false; stalled = false; refused = retry.tries - 1; return true; };

  // the remote's document `theirs` (from a step)
  async function arrived(theirs: BoardDoc, theirHash: string): Promise<Synced> {
    let s: Synced;
    // (pages without ids, from elsewhere: given those of the pages they are;
    // which is which cannot be told: ours kept, and said, the remote given ours)
    const t = entry && !(theirHash === entry.remoteHash || theirHash === entry.hash) ? adopted(baseOf(entry), theirs) : theirs;
    if (!t) {
      if (!(await write({ ...entry!, remoteHash: theirHash, base: canonical(theirs) }))) { adopt(); return "same"; }
      present(parse(entry!.json), mergedNotice(1));
      push();
      return "merged";
    }
    theirs = t;
    // (what the copy is based on, or shows, already: our own save, come back)
    if (entry && (theirHash === entry.remoteHash || theirHash === entry.hash)) {
      if (theirHash === entry.hash && dirty() && !(await sent(theirs, theirHash))) { adopt(); return "same"; }
      s = "same";
    } else if (!entry || !dirty()) {
      if (!(await keep(theirs, theirHash, canonical(theirs)))) { adopt(); return "same"; }
      present(theirs);
      s = "replaced";
    } else {
      // (edits here the remote has not seen, or a save of them on its way: merged)
      const m = merge3(baseOf(entry), parse(entry.json), theirs), doc = identified(m.doc), conflicts = m.conflicts;
      if (!(await keep(doc, theirHash, canonical(theirs)))) { adopt(); return "same"; }
      present(doc, conflictNotice(conflicts));
      s = "merged";
    }
    // (an edit not yet in the copy: merged into it now, and shown)
    if (pending) await writePending();
    push();
    return s;
  }

  // An edit not yet in the copy (CORR-1EC-1): the latest document, and what
  // the board showed when the first edit not yet in it was made.  Written
  // as any edit is (merged into the copy as it is now), tried ten times at a
  // time; refused each time (another store keeps writing the copy), it is
  // kept here, the store busy and not pushing, and tried again: after a
  // wait, with the next edit, and when the store is closed.
  let pending: { from: BoardDoc | null; doc: BoardDoc } | null = null, pendingTimer: ReturnType<typeof setTimeout> | null = null, pendingWaits = 0;
  async function writePending(): Promise<boolean> {
    for (let tries = 0; tries < 10 && pending; tries++) {
      const { from, doc: d } = pending;
      const merged = from && entry && entry.json !== canonical(from) ? merge3(from, d, parse(entry.json)) : null;
      const doc = identified(merged?.doc ?? d);
      const base = dirty() ? entry!.base ?? (entry!.remoteHash === null ? undefined : entry!.json) : entry?.json;
      if (await keep(doc, entry?.remoteHash ?? null, base)) {
        // (a later edit made meanwhile: it is written next, and shown; else this one, merged, shown)
        if (pending?.doc === d) { pending = null; if (doc !== d) present(doc, conflictNotice(merged?.conflicts)); }
        pendingWaits = 0;
        return !pending || writePending();
      }
    }
    if (!pending) return true;
    // (still refused: tried again after a wait, doubling, eight times; then with the next edit, or on closing)
    if (!pendingTimer && pendingWaits < 8) pendingTimer = setTimeout(() => { pendingTimer = null; step(async () => { if (pending && (await writePending()) && !closed) push(); }); }, 50 * 2 ** pendingWaits++);
    return false;
  }

  // The remote asked whether it has the copy's version: its answers, each a
  // step.  An answer to a question asked before a change made elsewhere
  // came is older than that change: not taken (it, a step of its own, is
  // the remote's newer document, CORR-EB9-1).
  let heard = 0, lastHeard: Synced = "same";
  function ask() {
    const asked = heard;
    asking++;
    // (answered, however: saves may start again)
    let open = true;
    const answered = () => { if (open) { open = false; asking--; } };
    const stale = () => {
      if (heard === asked) return false;
      answered();
      online = true;
      push();
      resolveSynced(lastHeard);
      return true;
    };
    remote.hash().then(later(async (h: string | null) => {
      if (stale()) return;
      online = true;
      if (h !== null && h === entry!.remoteHash) { answered(); const was = dirty(); push(); resolveSynced(was ? "pushed" : "same"); return; }
      const loading = heard;
      remote.load().then(later(async (t: BoardDoc | null) => {
        if (heard !== loading) { stale(); return; }
        answered();
        // (the remote has none: the copy is its first)
        if (!t) { entry = { ...entry!, remoteHash: null }; push(); resolveSynced("pushed"); return; }
        resolveSynced(await arrived(cleanDoc(t), h ?? (await docHash(t))));
      }), later(async () => { if (!stale()) { answered(); online = false; resolveSynced("offline"); } }));
    }), later(async () => { if (!stale()) { answered(); resolveSynced("offline"); } }));
  }

  // a change made elsewhere: a step (and, as it comes, newer than any answer
  // asked for before it); before the store is open (migrating), none: the
  // migration's save is over the remote's document as it is, and the store,
  // once open, asks again
  let opened = false;
  function changed(d: BoardDoc) {
    heard++;
    if (!opened) return;
    const doc = cleanDoc(d);
    later(async () => { kick(); lastHeard = await arrived(doc, await docHash(doc)); })();
  }

  // The remote's document, its pages given ids, saved over it only if it
  // still has that document (compare-and-swap); changed meanwhile, from the
  // new one (CORR-DB8-1, -2).  Ten refused: the newest, its ids given here
  // only (`busy`, CORR-DAF-4), `hash` the remote's version it is, `at` the
  // changes heard when it was asked for
  async function migrate(): Promise<{ doc: BoardDoc; hash: string; busy?: true; at?: number } | null> {
    for (let tries = 0; ; tries++) {
      const at = heard, r = await remote.load();
      if (!r) return null;
      const R = cleanDoc(r), h = await docHash(R), I = identified(R);
      if (I === R) return { doc: R, hash: h };
      if (tries >= 10) return { doc: I, hash: h, busy: true, at };
      if ((await remote.save(I, h)) === false) continue;
      return { doc: I, hash: await docHash(I) };
    }
  }
  let offRemote: (() => void) | undefined;

  return {
    synced,
    /** Whether the copy holds what the remote has not taken, and it is not
     * trying now: busy (opened busy, or its saves refused `tries` times). */
    busy: () => busy || !!pending,
    async load() {
      // (a copy that couldn't be read, as one whose database never opens: the remote's, and said so)
      let unread = false;
      const c = await step(async () => cache.get(key).catch((e) => { unread = true; console.warn("board: the copy:", e); return null; })), copy = c && parse(c.json);
      const said = () => (unread ? { notice: COPY_UNAVAILABLE } : {});
      await step(async () => { ver = versionOf(c); });
      // (a copy whose pages have ids: shown at once, the remote asked meanwhile)
      if (c && copy && identified(copy) === copy) {
        await step(async () => { entry = c; view = copy; opened = true; });
        ask();
        return { doc: view! };
      }
      // (none, or one from before pages had ids: the remote's, migrated, then open)
      let got: Awaited<ReturnType<typeof migrate>>;
      try { got = await migrate(); } catch (e) { resolveSynced("offline"); throw e; }
      return step(async () => {
        online = true;
        opened = true;
        if (!got) { resolveSynced("fresh"); return null; }
        // (busy: the copy holds the ids the remote has not seen, based on its
        // version given them; they go with the next save, by compare-and-swap)
        if (got.busy) {
          // (another store wrote a copy meanwhile: that one)
          view = (await keep(got.doc, got.hash, canonical(got.doc))) ? got.doc : entry ? parse(entry.json) : got.doc;
          busy = true;
          resolveSynced("busy");
          // (a change heard since it was asked for: as any)
          if (heard !== got.at) ask();
          return { doc: view, ...said() };
        }
        view = (await keep(got.doc, got.hash)) ? got.doc : entry ? parse(entry.json) : got.doc;
        resolveSynced("fresh");
        // (a change since: as any)
        ask();
        return { doc: view, ...said() };
      });
    },
    save(d) {
      // (made from what the board showed when it was made)
      const from = view;
      view = d;
      // (an edit not yet in the copy before this one: this one, made from it, holds it too)
      pending = { from: pending ? pending.from : from, doc: d };
      step(async () => {
        // (a newer copy written by another store meanwhile: the edit merged
        // into that one, as into one shown later, and written again; still
        // refused, kept: never dropped, CORR-1EC-1)
        if (!pending || !(await writePending()) || closed) return;
        // (stopped: the remote asked first, its newer document merged, then pushed)
        if (kick()) ask();
        else push();
      });
    },
    subscribe(f) {
      listeners.add(f);
      for (const [d, n] of unsent.splice(0)) present(d, n);
      offRemote ??= remote.subscribe?.(changed);
      // (none left: no more listening, nor a retry waiting)
      return () => {
        listeners.delete(f);
        if (listeners.size) return;
        closed = true; offRemote?.(); offRemote = undefined;
        if (waiting) { clearTimeout(waiting); waiting = null; }
        // (an edit not yet in the copy: tried once more; still refused, said)
        if (pending) step(async () => { if (pending && !(await writePending())) console.error("board: an edit could not be kept in this browser's copy: another store kept writing it"); });
      };
    },
  };
}
