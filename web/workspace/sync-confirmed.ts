// The confirmed index (design/sync-client.md C3, D5, D10): the shared reducer applied to the server's log in its
// `seq` order, kept in `syncIndex` a page at a time, never whole in memory.  Each page is one readwrite
// transaction on syncIndex and meta: the read sets loaded through the transaction (sync-overlay.ts), the page's ops
// reduced on overlays, then its changed rows and the cursor written, all or none.
//
// - Rows: `{ns, id, key, parentKey, ...entry}` for an entry (`ns` is the index generation's prefix,
//   `<ns>#<gen>`); `{ns, id, gone: true, lastPath}` for an identity forgotten for good (no key: it holds no path).
//   The indexes byKey [ns, key] and byParent [ns, parentKey] (workspace DB v6) answer a key and a folder's listing.
// - Two cursors (D5): `apply_after` is the durable cursor, `sync:<ns>:cursor`; only ops past it are reduced, as one
//   contiguous suffix, in the transaction that writes it.  Ops at or below it (a lowered request, to find this
//   device's echoes) are for echo matching only: never reduced, never moving it.
import { noteNoCopy } from "./sync-nocopy";
import type { Workspace } from "./api";
import { inTx, req, hex } from "./db";
import { MAX_DEPTH, MAX_PATH, TRASH, parentOf, within } from "./paths";
import { OVERLAY, runPage, rowsOf, Halt, type Hidden, type Overlay, type Store } from "./sync-overlay";
import { D11, RW, entriesOf, type EntriesView, type Mapping } from "./sync-rewrite";
import { VIEW_STORES, applyView, unplacedKeys, type JournalRecord, type ListedWhy } from "./sync-view";
import { trashedHere } from "./sync-adopt";
import { underLease, capNow, changedOff, notOver, pendingOf, putPending, sendsText, stateOf } from "./sync-pins";
import { ledgerPage } from "./sync-refs";
import { docKeyPage, type DocKeyVerdict } from "./sync-dockeys";
import type { Entry, Op, SyncRenamed } from "./api";
import { lastOf, setLast, unreadBy, type Outcome, type SyncEntry, type SyncOp } from "./sync-reduce";

const keyOf = (p: string) => p.normalize("NFC");
const META = "meta";
/** The prefix of a namespace's index generation: the active one is `sync:<ns>:indexGen` (0 before any rebuild). */
export const genPrefix = (ns: string, gen: number) => `${ns}#${gen}`;
export const cursorKey = (ns: string) => `sync:${ns}:cursor`;
export const genKey = (ns: string) => `sync:${ns}:indexGen`;

type Row = SyncEntry & { ns: string; key: string; parentKey: string } | { ns: string; id: string; gone: true; lastPath: string; by?: number; over?: string; unread?: true; own?: true; since?: string[]; unsure?: true };
const entryOf = (r: Row): SyncEntry | undefined => {
  if ("gone" in r) return undefined;
  const { ns: _ns, key: _k, parentKey: _p, ...e } = r;
  return e as SyncEntry;
};

// ---- large confirmed moves (design/sync-client.md D11 r2–r4, r8 N2)
//
// An op that relocates a folder of more than D11.chunk descendants (or two: a rename or restore whose folder is in a
// large folder in Trash brings that back first) is applied in chunks.  The page is cut before it; first in its page,
// its record is made (`sync:<gen>:rewrite`, the generation's one) and its preflight's pages read each hidden folder's
// subtree for its longest relative path and depth; then it runs alone, those subtrees hidden (sync-overlay.ts), its
// bounds checked from the preflight, and is published in its page's transaction: its rows (the tops, anything it wrote
// beneath them), the record's mappings, the cursor.  Then the rows under each source are rewritten a page at a time to
// their projection (path, key, parentKey, the op's `updated` and `seq`), the source ranges shrinking, and the record
// dropped by the page that finds them empty.  Nothing else is applied to the generation meanwhile (its pages wait):
// the sender is its only writer.

/** A generation's large-move record. */
export type CRecord = {
  rid: string;
  gen: string;
  op: { seq: number; t: number; op?: string; device?: string; view?: number };
  published: boolean;
  /** the folders the op may relocate (hidden), as they were */
  cands: Hidden[];
  /** the preflight's position (which folder, the last key read) and its findings per folder */
  pre: { ci: number; after?: string; done?: boolean; max: Record<string, { len: number; depth: number; path: string }> };
  /** published: the relocations made (at most 2), each owning the rows under its source by longest prefix */
  maps?: Mapping[];
  /** (N6) a forget: its one folder's rows read as gone while published, each made gone with its ledger row */
  forget?: boolean;
  fails: number;
  stuck?: string;
  at: number;
};
export const crecordKey = (gen: string) => `sync:${gen}:rewrite`;
/** The view's replay pending for `ns` (sync-replay.ts): no later page is applied before it has ended. */
export const markerKey = (ns: string) => `sync:${ns}:replay`;
/** (N6) a forget's ledger in syncIndex: one row per identity it made gone, deeper first, until its view replays it */
export const ledgerNs = (gen: string) => `${gen}~forget`;
export const againNs = (gen: string) => `${gen}~forget~again`;
/** What this device's own restore, too late, was to bring back (a rebuild's: goneSince): a row for each such identity, by the
 * deletion that took it and the path it had then. */
export const backNs = (gen: string) => `${gen}~back`;
export const backId = (by: number | undefined, path: string) => `${by ?? ""}:${keyOf(path)}`;
export const ledgerId = (path: string, id: string) => `${String(99 - (path === "/" ? 0 : path.split("/").length - 1)).padStart(2, "0")}:${id}`;
const depthOf = (p: string) => (p === "/" ? 0 : p.split("/").length - 1);
/** The mapping owning a row at `path` (its longest source prefix). */
const ownerOf = (maps: Mapping[], path: string): Mapping | undefined => {
  let best: Mapping | undefined;
  for (const m of maps) if (path.startsWith(m.from + "/") && (!best || m.from.length > best.from.length)) best = m;
  return best;
};
/** A row under a source, as its logical record (r3 §4's confirmed projection). */
function projectRow<T extends SyncEntry>(rec: CRecord, e: T, m: Mapping): T {
  const path = m.to + e.path.slice(m.from.length);
  return { ...e, path, updated: rec.op.t, seq: rec.op.seq };
}

/** A Store (sync-overlay.ts) over one generation of syncIndex, reading through transaction `tx`.  While a large move
 * is published there, every read is through its projection (D11 r2 §4, r7 §1 in direct mode). */
export function idbStore(tx: IDBTransaction, prefix: string, stats?: { reads: number; rows: number }): Store {
  const st = tx.objectStore("syncIndex");
  let recP: Promise<CRecord | undefined> | undefined;
  const rec = () => (recP ??= tx.objectStoreNames.contains(META) ? (req(tx.objectStore(META).get(crecordKey(prefix))) as Promise<CRecord | undefined>).then((r) => (r?.published ? r : undefined)) : Promise.resolve(undefined));
  const forgotten = (r: CRecord | undefined, path: string) => !!r?.forget && path.startsWith(r.maps![0].from + "/");
  const logical = (r: CRecord | undefined, e: SyncEntry): SyncEntry => {
    if (!r || r.forget) return e;
    const m = ownerOf(r.maps!, e.path);
    return m ? projectRow(r, e, m) : e;
  };
  const listing = async (folderKey: string) => {
    const rows = (await req(st.index("byParent").getAll(IDBKeyRange.only([prefix, folderKey])))) as Row[];
    if (stats) stats.rows += rows.length;
    const out: SyncEntry[] = [];
    for (const r of rows) {
      const e = entryOf(r);
      if (e) out.push(e);
    }
    return out;
  };
  return {
    async byId(id) {
      if (stats) stats.reads++;
      const r = (await req(st.get([prefix, id]))) as Row | undefined;
      const e = r ? entryOf(r) : undefined;
      const x = await rec();
      if (e && forgotten(x, e.path)) return undefined;
      return e ? logical(x, e) : undefined;
    },
    async gone(id) {
      if (stats) stats.reads++;
      const r = (await req(st.get([prefix, id]))) as Row | undefined;
      if (r && !("gone" in r) && forgotten(await rec(), r.path)) return r.path;
      return r && "gone" in r ? r.lastPath : undefined;
    },
    async goneBy(id) {
      const r = (await req(st.get([prefix, id]))) as Row | undefined;
      return r && "gone" in r ? r.by : undefined;
    },
    async goneUnread(id) {
      const r = (await req(st.get([prefix, id]))) as Row | undefined;
      return r && "gone" in r && r.unread ? r.over : undefined;
    },
    async folder(folderKey) {
      // (a listing is at most the workspace's 10,000 per folder: one request; the batch is the listing the partial
      // index holds next anyway (D10 r3's batch in hand))
      if (stats) stats.reads++;
      const r = await rec();
      if (!r) return listing(folderKey);
      if (r.forget) {
        const fk = keyOf(r.maps![0].from);
        return folderKey === fk || folderKey.startsWith(fk + "/") ? [] : listing(folderKey);
      }
      // (a large move published: the physical listing, without rows that have moved on from it (old aliases), and,
      // under a destination, the source's listing translated, rows owned by another mapping left out)
      const out = new Map<string, SyncEntry>();
      for (const e of await listing(folderKey)) if (!ownerOf(r.maps!, e.path)) out.set(e.id, e);
      let own: Mapping | undefined;
      for (const m of r.maps!) {
        const tk = keyOf(m.to);
        if ((folderKey === tk || folderKey.startsWith(tk + "/")) && (!own || tk.length > keyOf(own.to).length)) own = m;
      }
      if (own) {
        if (stats) stats.reads++;
        const src = keyOf(own.from) + folderKey.slice(keyOf(own.to).length);
        for (const e of await listing(src)) if (ownerOf(r.maps!, e.path) === own) out.set(e.id, projectRow(r, e, own));
      }
      return [...out.values()];
    },
    async childCount(folderKey) {
      if (stats) stats.reads++;
      return (await req(st.index("byParent").count(IDBKeyRange.only([prefix, folderKey])))) as number;
    },
    async keys(keys) {
      // (one round: the requests made at once, awaited together)
      if (stats) stats.reads += keys.length;
      const r = await rec();
      const ix = st.index("byKey");
      const rows = (await Promise.all(keys.map((k) => req(ix.get([prefix, k]))))) as (Row | undefined)[];
      return rows.map((x) => { const e = x ? entryOf(x) : undefined; return e ? logical(r, e) : undefined; });
    },
    async count(folderKey) {
      if (stats) stats.reads++;
      return (await req(st.index("byKey").count(IDBKeyRange.bound([prefix, folderKey + "/"], [prefix, folderKey + "0"], false, true)))) as number;
    },
  };
}

/** The preflight of `gen`'s unpublished record: a page of a hidden folder's subtree a transaction, its longest path and
 * depth relative to the folder kept, with the position.  Returns once done.  (`ns`'s sync's, as the page it is for: `underLease`) */
export async function preflightConfirmed(w: Workspace, gen: string, ns: string) {
  for (;;) {
    const done = await inTx(w.ws, ["syncIndex", META], "readwrite", async (tx) => {
      const meta = tx.objectStore(META), rec = (await req(meta.get(crecordKey(gen)))) as CRecord | undefined;
      if (!rec || rec.published || rec.pre.done) return true;
      await underLease(meta, ns);
      const pre = { ...rec.pre, max: { ...rec.pre.max } };
      const h = rec.cands[pre.ci];
      if (!h) {
        meta.put({ ...rec, pre: { ...pre, done: true } } satisfies CRecord, crecordKey(gen));
        return true;
      }
      const lo = pre.after === undefined ? [gen, h.fromKey + "/"] : [gen, pre.after];
      const rows = (await req(tx.objectStore("syncIndex").index("byKey").getAll(IDBKeyRange.bound(lo, [gen, h.fromKey + "0"], pre.after !== undefined, true), D11.page))) as (SyncEntry & { key: string })[];
      const mx = pre.max[h.id] ?? { len: 0, depth: 0, path: h.fromPath };
      const d0 = depthOf(h.fromPath);
      for (const e of rows) {
        const len = e.path.length - h.fromPath.length, dep = depthOf(e.path) - d0;
        if (len > mx.len) { mx.len = len; mx.path = e.path; }
        if (dep > mx.depth) mx.depth = dep;
      }
      pre.max[h.id] = mx;
      if (rows.length < D11.page) { pre.ci++; delete pre.after; }
      else pre.after = rows[rows.length - 1].key;
      meta.put({ ...rec, pre } satisfies CRecord, crecordKey(gen));
      return false;
    }, { durability: "relaxed" });
    if (done) return;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

/** The hidden reduction's bounds (r2 §3, r8 N2): each hidden folder the op relocated, its subtree's longest path and
 * depth at its new place, from the preflight, as the reducer's relocate checks them in order; and the relocations made,
 * the record's mappings.  A failure skips the op whole. */
function boundsCheck(rec: CRecord, found: { maps: Mapping[] }) {
  return (ov: Overlay, outcome: { changed: string[] }): string | undefined => {
    const changed = new Set(outcome.changed), maps: Mapping[] = [];
    for (const h of rec.cands) {
      if (!changed.has(h.id)) continue;
      const cur = ov.curPath(h);
      if (cur === h.fromPath) continue;
      const mx = rec.pre.max[h.id];
      if (mx && (cur.length + mx.len > MAX_PATH || depthOf(cur) + mx.depth > MAX_DEPTH)) return `${mx.path.slice(0, 80)}… would be past the workspace's bounds`;
      maps.push({ i: maps.length, from: h.fromPath, to: cur, top: h.id });
    }
    found.maps = maps;
    return undefined;
  };
}

/** `gen`'s published record rewritten (r2 §2): a page of rows under its outermost sources a transaction, each put at
 * its projection, the record dropped once they are empty; a failure retried from D11.backoffMin, doubling to
 * D11.backoffMax; D11.fails in a row, stuck (a Halt: sync is halted, the person told; a reload tries again). */
export async function drainConfirmed(w: Workspace, gen: string): Promise<"none" | "done"> {
  let did = false;
  for (;;) {
    let r: "none" | "more" | "done" | "stuck";
    try {
      r = await inTx(w.ws, ["syncIndex", META], "readwrite", async (tx) => {
        const meta = tx.objectStore(META), rec = (await req(meta.get(crecordKey(gen)))) as CRecord | undefined;
        if (!rec || !rec.published) return "none";
        if (rec.stuck) return "stuck";
        const st = tx.objectStore("syncIndex"), breathe = breather(tx);
        const maps = rec.maps!;
        for (const m of maps.filter((m) => !maps.some((o) => o !== m && m.from.startsWith(o.from + "/")))) {
          const fk = keyOf(m.from);
          const rows = (await req(st.index("byKey").getAll(IDBKeyRange.bound([gen, fk + "/"], [gen, fk + "0"], false, true), D11.page))) as (SyncEntry & { ns: string; key: string; parentKey: string })[];
          if (!rows.length) continue;
          CONFIRMED_CUT?.(rec);
          if (rec.forget) {
            // (N6: each row made gone, with its ledger row, in this transaction)
            for (const row of rows) {
              // (in place as it was deleted, by whom isn't known here: a rebuild's view keeps it (goneStep))
              st.put({ ns: gen, id: row.id, gone: true, lastPath: row.path, by: rec.op.seq, ...(within(maps[0].from, TRASH) ? {} : { unsure: true as const }), ...(unreadBy(row, rec.op) ? { over: row.sha256 ?? "", unread: true as const } : {}), ...(rec.op.device === w.device ? { own: true as const } : {}) });
              st.put({ ns: ledgerNs(gen), id: ledgerId(row.path, row.id) });
              await breathe();
            }
            if (rec.fails) meta.put({ ...rec, fails: 0 } satisfies CRecord, crecordKey(gen));
            return "more";
          }
          // (as the reducer has it for those of a smaller one: each folder's own row is there already)
          const { op, seq, device } = rec.op, tops = new Map<string, SyncEntry | undefined>();
          if (device !== undefined) for (const m of maps) tops.set(m.top, (await req(st.get([gen, m.top]))) as SyncEntry | undefined);
          for (const row of rows) {
            const { ns: _n, key: _k, parentKey: _p, ...e } = row;
            const o = ownerOf(maps, e.path)!;
            const n = projectRow(rec, e as SyncEntry, o);
            if (device !== undefined) setLast(n, lastOf(n, tops.get(o.top), { op, seq, device }));
            st.put({ ...n, ns: gen, key: keyOf(n.path), parentKey: keyOf(parentOf(n.path)) });
            await breathe();
          }
          if (rec.fails) meta.put({ ...rec, fails: 0 } satisfies CRecord, crecordKey(gen));
          return "more";
        }
        meta.delete(crecordKey(gen));
        return "done";
      }, { durability: "relaxed" });
      if (r === "done") { const l = LARGE_LOG.findLast((x) => x.gen === gen && !x.drained); if (l) l.drained = Date.now(); }
    } catch (e) {
      const rec = await inTx(w.ws, META, "readwrite", async (tx) => {
        const meta = tx.objectStore(META), x = (await req(meta.get(crecordKey(gen)))) as CRecord | undefined;
        if (!x) return undefined;
        const n: CRecord = { ...x, fails: x.fails + 1 };
        if (n.fails >= D11.fails) n.stuck = `a large move couldn't be applied here: ${String((e as Error)?.message ?? e).slice(0, 200)} (reload to try again, or Delete my synced data)`;
        meta.put(n, crecordKey(gen));
        return n;
      });
      if (!rec) throw e;
      if (rec.stuck) throw new Halt(rec.stuck);
      await new Promise((ok) => setTimeout(ok, Math.min(D11.backoffMax, D11.backoffMin * 2 ** (rec.fails - 1))));
      continue;
    }
    if (r === "stuck") {
      // (stuck at an earlier run: a reload tries once more)
      const again = await inTx(w.ws, META, "readwrite", async (tx) => {
        const meta = tx.objectStore(META), x = (await req(meta.get(crecordKey(gen)))) as CRecord | undefined;
        if (!x?.stuck || stuckTried.has(x.rid)) return x?.stuck;
        stuckTried.add(x.rid);
        const n = { ...x, fails: D11.fails - 1 };
        delete n.stuck;
        meta.put(n, crecordKey(gen));
        return undefined;
      });
      if (again) throw new Halt(again);
      continue;
    }
    if (r === "none") return did ? "done" : "none";
    if (r === "done") return "done";
    did = true;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}
/** (tests) what each large op did: its candidates, its skip reason, its mappings (the last 50) */
export const LARGE_LOG: { seq: number; gen: string; cands: string[]; skipped?: string; maps: [string, string][]; published: number; drained?: number; preflight?: number }[] = [];
/** (records stuck at an earlier run, tried once more by this page) */
const stuckTried = new Set<string>();
/** (tests) called inside each confirmed rewrite page's transaction, after its reads; throwing there aborts it */
export let CONFIRMED_CUT: ((rec: CRecord) => void) | null = null;
export const setConfirmedCut = (f: ((rec: CRecord) => void) | null) => { CONFIRMED_CUT = f; };

/** Every BREATHE writes in a transaction, one cheap read awaited: the task ends there (the transaction stays alive),
 * so a page of many writes (a 100,000-entry move) is many short tasks, not one long one (D10 r2's long tasks). */
export const BREATHE = 200;
export const breather = (tx: IDBTransaction) => {
  let n = 0;
  const meta = tx.objectStore(META);
  return async () => {
    if (++n % BREATHE === 0) await req(meta.get("sync:breathe"));
  };
};

/** A page's rows written to one generation (in the page's transaction). */
async function writeRows(tx: IDBTransaction, prefix: string, put: SyncEntry[], gone: [string, string][], drop: string[], by: number, over?: ReadonlyMap<string, string>, unread?: ReadonlyMap<string, string>, own = false) {
  const st = tx.objectStore("syncIndex"), breathe = breather(tx);
  for (const e of put) { st.put({ ...e, ns: prefix, key: keyOf(e.path), parentKey: keyOf(parentOf(e.path)) }); await breathe(); }
  // (`by`: the deletion.  Two things can have had one path in Trash, one after the other; never as one page of deletions
  // took them)
  for (const [id, lastPath] of gone) { st.put({ ns: prefix, id, gone: true, lastPath, by, ...(over?.has(id) ? { over: over.get(id)! } : {}), ...(unread?.has(id) ? { over: unread.get(id)!, unread: true as const } : {}), ...(own ? { own: true as const } : {}) }); await breathe(); }
  for (const id of drop) { st.delete([prefix, id]); await breathe(); }
}

export type Applied = { applied: number; cursor: number; pages: number; changed: string[]; halted?: string };
/** A page's large move, told to `onPage`: its record's mappings (none: the op was skipped). */
export type LargeApplied = { rec: CRecord; maps: Mapping[]; replay: string[]; forget?: boolean; /** the op it is of */ op?: SyncOp };

/**
 * The ops of an `index` page (in seq order) applied to the confirmed index of `ns` (its active generation, or
 * `prefix`), past the durable cursor `cursorAt` (default the namespace's own).  Each page of reduction is one
 * transaction: its rows and the cursor, together.  `onPage` runs inside each transaction, after its rows are
 * written (C3: the view's affected identities recomputed in the same transaction), with the page's large move if it
 * published one.  `locked`: each page's transaction held in it (the workspace's lock, when the view writes entries);
 * a large move's preflight and rewrite pages are not (they write syncIndex only).
 */
export async function applyOps(
  w: Workspace,
  ns: string,
  ops: SyncOp[],
  opts: { after?: number; /** the lease's generation, where it is at hand (`underLease`) */ lease?: number; over?: true; still?: (meta: IDBObjectStore) => Promise<boolean>; prefix?: string; cursorAt?: string; stores?: string[]; end?: (at: number) => number; onPage?: (tx: IDBTransaction, changed: string[], prefix: string, large?: LargeApplied, taken?: SyncOp[], outcomes?: Outcome[]) => Promise<void>; locked?: <T>(f: () => Promise<T>) => Promise<T>; afterLarge?: (gen: string) => Promise<void> } = {},
): Promise<Applied> {
  const stores = [...new Set(["syncIndex", META, ...(opts.stores ?? [])])];
  let at = 0, pages = 0, carry = 0, cursor = 0;
  const changedAll: string[] = [];
  const held = opts.locked ?? (<T>(f: () => Promise<T>) => f());
  for (;;) {
    // (D11: this generation's large move, published by an earlier page or a run before a reload, rewritten first: no
    // page is applied over a half-moved generation; then whatever follows it (the view's replay))
    const gen = opts.prefix ?? genPrefix(ns, ((await inTx(w.ws, META, "readonly", (tx) => req(tx.objectStore(META).get(genKey(ns))))) as number | undefined) ?? 0);
    if ((await drainConfirmed(w, gen)) === "done") await opts.afterLarge?.(gen);
    const step = await held(() => inTx(w.ws, stores, "readwrite", async (tx) => {
      const meta = tx.objectStore(META);
      const prefix = opts.prefix ?? genPrefix(ns, ((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0);
      const ck = opts.cursorAt ?? cursorKey(ns);
      cursor = ((await req(meta.get(ck))) as number | undefined) ?? 0;
      // (what these ops go on from isn't here: a rebuild has put its own index, which ends earlier, in the place of the one
      // they were read for.  Nothing is written: the cursor would pass over what comes between for good)
      if (cursor < (at ? ops[at - 1].seq : opts.after ?? 0) || (opts.still && !(await opts.still(meta)))) throw new Error("this page of the log is for another index");
      // (D5: only the suffix past the durable cursor is reduced; anything at or below it is an echo's only)
      while (at < ops.length && ops[at].seq <= cursor) at++;
      const rec = (await req(meta.get(crecordKey(prefix)))) as CRecord | undefined;
      if (rec?.published) return "drain" as const;
      // (and its view's replay ended: known from its marker, for another connection's chain may have done the rewrite)
      if (opts.afterLarge && ((await req(meta.get(markerKey(ns)))) as { gen: string } | undefined)?.gen === prefix) return "replay" as const;
      if (at >= ops.length) return "end" as const;
      // (asked here, not as the call begins: a move published before is finished whatever the lease says, then this)
      await underLease(meta, ns, opts.lease);
      const found = { maps: [] as Mapping[] };
      const ready = rec && rec.pre.done && rec.op.seq === ops[at].seq ? { seq: rec.op.seq, hidden: rec.cands, check: boundsCheck(rec, found) } : undefined;
      const page = await runPage(idbStore(tx, prefix), ops.slice(at, Math.min(at + 1000, opts.end?.(at) ?? ops.length)), carry, { chunk: D11.chunk, ready });
      if (page.large && !page.large.ran && page.taken === 0) {
        // (a large op first in its page: its record made, unless this op's is there, and its preflight next)
        if (!rec || rec.op.seq !== ops[at].seq) {
          const op = ops[at];
          meta.put({ rid: hex(8), gen: prefix, op: { seq: op.seq, t: op.t, op: op.op, device: op.device, ...(op.view !== undefined ? { view: op.view } : {}) }, published: false, cands: page.large.cands.map((c) => ({ id: c.id, fromPath: c.path, fromKey: keyOf(c.path) })), pre: { ci: 0, max: {} }, fails: 0, at: Date.now() } satisfies CRecord, crecordKey(prefix));
        }
        return "preflight" as const;
      }
      const { put, gone, drop } = rowsOf(page.base, page.changed);
      const taken = page.taken;
      // (what a deletion took though its device hadn't read of it, by the text it had: kept and made again, keepOvertaken)
      const unread = new Map(gone.length ? page.outcomes.flatMap((o) => o.unread ?? []) : []);
      await writeRows(tx, prefix, put, gone, drop, ops[at + taken - 1].seq, opts.over && gone.length ? await overOf(idbStore(tx, prefix), w.device, ops.slice(at, at + taken), gone) : undefined, unread, !!opts.over && !emptied(ops[at], w.device));
      cursor = ops[at + taken - 1].seq;
      meta.put(cursor, ck);
      let large: LargeApplied | undefined;
      if (page.large?.ran) {
        LARGE_LOG.push({ seq: ops[at].seq, gen: prefix, cands: page.large.cands.map((c) => c.path), skipped: page.outcomes[0]?.skipped, maps: found.maps.map((m) => [m.from, m.to]), published: Date.now() });
        if (LARGE_LOG.length > 50) LARGE_LOG.shift();
      }
      if (page.large?.ran && ops[at].op === "forget" && !page.outcomes[0]?.skipped) {
        // (N6: a large forget published: the top's gone row (written above), its ledger row, the record; its
        // descendants made gone by the rewrite pages, each with its ledger row)
        const h = rec!.cands.find((c) => c.id === (ops[at].fid ?? ops[at].ref))!;
        tx.objectStore("syncIndex").put({ ns: ledgerNs(prefix), id: ledgerId(h.fromPath, h.id) });
        const pub: CRecord = { ...rec!, published: true, forget: true, maps: [{ i: 0, from: h.fromPath, to: h.fromPath, top: h.id }] };
        meta.put(pub, crecordKey(prefix));
        if (!within(h.fromPath, TRASH)) tx.objectStore("syncIndex").put({ ns: prefix, id: h.id, gone: true, lastPath: h.fromPath, by: ops[at].seq, unsure: true });
        large = { rec: pub, maps: pub.maps!, replay: [h.id], forget: true, op: ops[at] };
      } else if (page.large?.ran) {
        // (published: its mappings, in this transaction with its rows and the cursor; skipped: its record dropped)
        if (found.maps.length && !page.outcomes[0]?.skipped) {
          const pub: CRecord = { ...rec!, published: true, maps: found.maps };
          meta.put(pub, crecordKey(prefix));
          // (the identities the replay recomputes: everything this page wrote at or under a new place)
          const under = (p: string) => found.maps.some((m) => p === m.to || p.startsWith(m.to + "/"));
          large = { rec: pub, maps: found.maps, replay: put.filter((e) => under(e.path)).map((e) => e.id), op: ops[at] };
        } else {
          meta.delete(crecordKey(prefix));
          large = { rec: rec!, maps: [], replay: [] };
        }
      }
      const changed = [...page.changed];
      if (opts.onPage) await opts.onPage(tx, changed, prefix, large, ops.slice(at, at + taken), page.outcomes);
      for (const id of changed) changedAll.push(id);
      at += taken;
      carry = page.carry;
      pages++;
      // (a large move last in the read: its rewrite and its replay, then the end)
      return at >= ops.length && !large ? ("end" as const) : ("more" as const);
    }));
    if (step === "replay") {
      await opts.afterLarge!(gen);
      continue;
    }
    if (step === "preflight") {
      await preflightConfirmed(w, gen, ns);
      continue;
    }
    if (step === "end") return { applied: at, cursor, pages, changed: changedAll };
  }
}

/**
 * An `index` page from the server applied as C3 says, holding the workspace's lock: each page of reduction, its
 * rows, the cursor and the view's difference on the entries, in one transaction; then the changes told, and the
 * contents of entries forgotten dropped (after their transaction, as emptying Trash does).
 */
export async function applyConfirmed(w: Workspace, ns: string, ops: SyncOp[], hooks: { after?: number; onLarge?: (tx: IDBTransaction, large: LargeApplied) => Promise<void>; afterLarge?: (gen: string) => Promise<void>; sealed?: ReadonlyMap<number, unknown>; docKeys?: ReadonlyMap<number, DocKeyVerdict> } = {}): Promise<Applied & { listed: [string, ListedWhy][] }> {
  const cap = await capNow();
  return (async () => {
    const told: Op[] = [], gone: Entry[] = [], listed: [string, ListedWhy][] = [], renamed: SyncRenamed[] = [];
    // (a page's results kept once it has committed: when the next page begins, or applyOps returns; a page that
    // aborts throws out of applyOps, and its results go with it)
    let last: Awaited<ReturnType<typeof applyView>> | null = null;
    const keep = () => {
      if (!last) return;
      told.push(...last.ops);
      gone.push(...last.gone);
      listed.push(...last.listed);
      renamed.push(...last.renamed);
      last = null;
    };
    // (this device's own adopts and creates, by identity, with the path each asked for: the view says which the
    // reducer put at another name, P0 #1 (b1))
    const ownPlaced = new Map<string, string>();
    for (const o of ops) if (o.device === w.device && (o.op === "adopt" || o.op === "create" || o.op === "mkdir")) {
      const id = o.kind === "file" || o.kind === "folder" ? o.fid : o.ref;
      if (typeof id === "string") ownPlaced.set(id, o.path);
    }
    // (this device's own ops in a page: each one's identity recomputed too (its record was decided when its echo
    // came, before the view runs).  A write that lost to another device's is a conflict copy, and the page deciding
    // it changes only the copy; the other's write, come down while this one was undecided, left this device's own
    // bytes under the name: recomputed now, it takes the confirmed state, the other's bytes queued for their fetch,
    // as on every device.  So with any other op: a rename the other device made too changes nothing in the index, and
    // the other's write, held back while this device's rename was undecided, would never be shown (#22836))
    // (but one the server doesn't have any more is recomputed for a write only: a file a rebuild kept here though
    // another device deleted it for good stays, whatever its echo is, a rename's or Trash's; the write made a copy)
    // (and one noted to go once nothing of this device's is still to go for it, #22856: `goes`)
    const own = async (taken: SyncOp[] = [], store: { byId(id: string): Promise<SyncEntry | undefined> }, going: (id: string, there: boolean) => Promise<boolean>) => {
      const wrote = new Set<string>(), other = new Set<string>();
      for (const o of taken) {
        const id = o.device === w.device ? (o.fid ?? o.ref) : undefined;
        if (typeof id === "string") (o.op === "write" ? wrote : other).add(id);
      }
      const there = await Promise.all([...other].map(async (id) => (wrote.has(id) || (await going(id, (await store.byId(id)) !== undefined)) ? id : undefined)));
      return [...wrote, ...there.filter((id): id is string => id !== undefined)];
    };
    // (this device's last op on each identity, and the last by which any device makes it: one deleted for good by an earlier
    // page, that a later op may bring back, is left as it is until that page, for its records are decided already, and
    // nothing else would hold its contents here: a notebook's may be nowhere else)
    const later = laterOps(ops, w.device), waits = new Set<string>();
    let r: Applied;
    try {
      r = await applyOps(w, ns, ops, {
        after: hooks.after,
        stores: VIEW_STORES,
        // (each page holding the workspace's lock: an ordinary change's hold, refused while quarantined or after a
        // reset elsewhere, the durability witness brought up to its commit; never across a large move's own pages)
        locked: (f) => w.locked(f),
        end: (at) => emptiedEnd(ops, at, w.device),
        onPage: async (tx, changed, prefix, large, taken, outcomes) => {
          keep();
          await notOver(tx, ns);
          if (hooks.sealed) await sealedPage(tx, prefix, taken ?? [], outcomes ?? [], { sealed: hooks.sealed, docKeys: hooks.docKeys, stateAt: sealedPullKey(ns) });
          // (a large move's view: its tops and everything under their new places are the replay's (D11 r4 §3), the
          // rest of the page's view applied as usual)
          if (large && hooks.onLarge) await hooks.onLarge(tx, large);
          // (its replay leaves what a later op here brings back: looked at with that one)
          if (large?.forget && large.op) for (const [id, seq] of later) if (seq > large.op.seq) waits.add(id);
          const skip = new Set(large?.replay ?? []);
          await textsUp(tx, ns, w.device, taken ?? [], outcomes ?? []);
          await adoptedOver(tx, ns, idbStore(tx, prefix), w.device, taken ?? [], outcomes ?? []);
          await noteNoCopy(tx, ns, idbStore(tx, prefix), w.device, taken ?? [], outcomes ?? []);
          await madeAgain(tx, ns, idbStore(tx, prefix), changed);
          if (taken?.length && emptied(taken[0], w.device)) {
            await overtaken(tx, ns, idbStore(tx, prefix), w.device, taken, changed, comingAfter(ops, taken[taken.length - 1].seq, w.device));
          } else if (taken?.some((o) => o.op === "forget")) await keepUnread(tx, ns, idbStore(tx, prefix), changed, comingAfter(ops, taken[taken.length - 1].seq, w.device));
          const coming = taken?.length ? comingAfter(ops, taken[taken.length - 1].seq, w.device) : [];
          const written = await writtenSince(tx, ns, taken ?? [], outcomes ?? []);
          written.push(...(await trashedSince(tx, ns, idbStore(tx, prefix), w.device, taken ?? [], coming)));
          const store = idbStore(tx, prefix), upTo = taken?.length ? taken[taken.length - 1].seq : 0, now: string[] = [];
          for (const id of changed) if ((later.get(id) ?? 0) > upTo && (await store.gone(id)) !== undefined) { waits.add(id); skip.add(id); }
          for (const id of waits) if (!skip.has(id) && later.get(id)! <= upTo) { waits.delete(id); now.push(id); }
          const over: string[] = [];
          const going = async (id: string, there: boolean) => {
            const p = await pendingOf(tx, id), { goes, ...st } = stateOf(p, ns);
            if (!goes) return there;
            // (another device made it again)
            if (there) { putPending(tx, p, ns, st, undefined); return true; }
            // (brought back here since: made again after all)
            const e = goes === "trash" ? ((await req(tx.objectStore("entries").index("byIdent").get(id))) as Entry | undefined) : undefined;
            if (e && !within(e.path, TRASH)) { putPending(tx, p, ns, st, undefined); await noteAgain(tx, ns, [id]); return false; }
            over.push(id);
            return true;
          };
          const echoed = await own(taken, store, going);
          // (and the folders they were in, if gone: they were left for what was in them, which may be elsewhere now, or goes)
          const mine = (taken ?? []).filter((o) => o.device === w.device).map((o) => (o.fid ?? o.ref)!).filter((id) => typeof id === "string");
          const left = [...now, ...over, ...mine], ev = left.length ? await entriesOf(tx) : undefined, up = new Set<string>();
          for (const id of left) for (let p = parentOf((await ev!.byIdent(id))?.path ?? "/"); p !== "/" && p !== TRASH && !up.has(p); p = parentOf(p)) up.add(p);
          for (const p of up) {
            const f = (await ev!.get(p))?.ident;
            if (f && (await store.gone(f)) !== undefined) now.push(f);
          }
          const ids = [...new Set([...changed, ...now, ...written, ...echoed])];
          last = await applyView({ w, tx, ns, store, cap, ownPlaced, coming, settle: true }, ids.filter((id) => !skip.has(id)));
          for (const id of over) await goneNow(tx, ns, id);
        },
        afterLarge: hooks.afterLarge,
      });
      keep();
    } finally {
      // (this device's own entries the reducer renamed, with the change: a page with one open says so)
      w.tell({ ops: told, ...(renamed.length ? { renamed } : {}) });
    }
    // (and a document among them retitled, as a rename made here retitles it: its title is its file's name again)
    for (const r of renamed) await w.retitleRenamed(r).catch((err) => console.warn("sync: retitling a renamed document:", err));
    if (gone.length) await w.dropContents(gone, "free").catch((err) => console.warn("sync: dropping forgotten contents:", err));
    return { ...r, listed };
  })();
}

/** What a view couldn't put at its place, or take away (its folder came in a later page, say), looked at again: as long as one
 * of them could, for it may be the next one's folder.  At the end of a pull, when all that is on the server is known here. */
export async function placeAgain(w: Workspace, ns: string): Promise<void> {
  const cap = await capNow();
  for (let round = 0; round <= MAX_DEPTH; round++) {
    let on = false;
    for (let from = `sync:${ns}:unplaced:`; ; ) {
      const v = await w.locked(() => inTx(w.ws, [...new Set([...VIEW_STORES, "syncIndex", META])], "readwrite", async (tx) => {
        const meta = tx.objectStore(META), all = unplacedKeys(ns);
        const gen = genPrefix(ns, ((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0);
        const keys = (await req(meta.getAllKeys(IDBKeyRange.bound(from, all.upper, true, true), D11.page))) as string[];
        // (a large move under way places what it holds itself)
        if (!keys.length || (await req(meta.get(crecordKey(gen)))) !== undefined || (await req(meta.get(markerKey(ns)))) !== undefined) return null;
        // (sync turned off here, and something changed since: that isn't known to sync, so nothing here is moved or taken away)
        if (await changedOff(tx, ns)) return null;
        for (const k of keys) meta.delete(k);
        // (nothing said which one a large deletion of something in place took by mistake: those stay (sync-rebuild.ts goneStep))
        const ids: string[] = [], index = tx.objectStore("syncIndex");
        for (const id of keys.map((k) => k.slice(all.lower.length))) if (!((await req(index.get([gen, id]))) as { unsure?: true } | undefined)?.unsure) ids.push(id);
        const r = await applyView({ w, tx, ns, store: idbStore(tx, gen), cap, relook: true, settle: true }, ids);
        const left = (await req(meta.getAllKeys(IDBKeyRange.bound(keys[0], keys[keys.length - 1])))) as string[];
        return { ...r, last: keys[keys.length - 1], went: left.length < keys.length };
      }));
      if (!v) break;
      from = v.last;
      on ||= v.went;
      w.tell({ ops: v.ops, ...(v.renamed.length ? { renamed: v.renamed } : {}) });
      for (const r of v.renamed) await w.retitleRenamed(r).catch((err) => console.warn("sync: retitling a renamed document:", err));
      if (v.gone.length) await w.dropContents(v.gone, "free").catch((err) => console.warn("sync: dropping forgotten contents:", err));
    }
    if (!on) return;
  }
}

/** This device's texts in a page that a rebuild's journal still has to send: one that gave a file its bytes there, the file
 * itself or a copy beside it (Outcome.holder), is the server's now, and doesn't go up once more, which would make another
 * copy.  One that did nothing goes.  Only this device's newest confirmed text of the file counts (`echo`, sync-outbox.ts
 * confirmed): after an older one the server's is another.  Before the page's view: the file is then the server's to show. */
async function textsUp(tx: IDBTransaction, ns: string, device: string, taken: SyncOp[], outcomes: Outcome[]) {
  const mine = taken.filter((o, i) => o.device === device && o.kind === "file" && o.fid && o.sha256 && outcomes[i]?.holder !== undefined);
  const jp = mine.length ? ((await req(tx.objectStore(META).get(`sync:${ns}:journal`))) as string | undefined) : undefined;
  if (jp === undefined) return;
  const j = tx.objectStore("adoptJournal");
  for (const o of mine) {
    const r = (await req(j.get([jp, o.fid!]))) as JournalRecord | undefined;
    if (!r || r.sent || r.gone || r.sha256 !== o.sha256 || r.echo !== o.seq) continue;
    // (another text of it still in the queue comes after this one: then these bytes are to go after that)
    const later = (await req(tx.objectStore("outbox").index("byIdent").getAll([ns, o.fid!]))) as { op: { sha256?: string } }[];
    if (!later.some((x) => x.op.sha256 && x.op.sha256 !== o.sha256)) j.put({ ...r, bases: [] } satisfies JournalRecord);
  }
}

/** (#22868) This device's adopts in a page of a data file another device had put there first, unseen when they were sent
 * (after "Delete my synced data" every device sends its files anew): an adopt of a file already there does nothing.  Where
 * the server's bytes are others, this device's present ones are to go up as a write with no `base`, which keeps both: a
 * successor (sync-outbox.ts), noted before the view of the page, so they stay here until then.  The same bytes: nothing. */
async function adoptedOver(tx: IDBTransaction, ns: string, store: Store, device: string, taken: SyncOp[], outcomes: Outcome[]) {
  const meta = tx.objectStore(META), out: string[] = [];
  const scanned = (await req(meta.get(`sync:${ns}:scanned`))) as number | undefined;
  for (const [i, o] of taken.entries()) {
    if (o.device !== device || o.op !== "adopt" || o.kind !== "file" || !o.fid) continue;
    const p = await pendingOf(tx, o.fid), { fromTrash, ...was } = stateOf(p, ns);
    if (fromTrash) putPending(tx, p, ns, was, scanned);
    if (outcomes[i]?.skipped === undefined) continue;
    const there = await store.byId(o.fid), e = (await req(tx.objectStore("entries").index("byIdent").get(o.fid))) as Entry | undefined;
    // (edited here since: that edit goes up on its own, and is kept beside the server's)
    if (!there || there.sha256 === o.sha256 || !e || e.remote || e.sha256 !== o.sha256) continue;
    // (put in Trash by the person here: it stays there.  By another device: it goes up, also once that comes, `out`)
    if (within(e.path, TRASH) && (fromTrash || (await trashedHere(tx, ns, device, e, taken)))) continue;
    putPending(tx, p, ns, { ...was, held: false, successor: { out: true }, heldSeq: 0 }, undefined);
    out.push(o.fid);
  }
  if (!out.length) return;
  const k = `sync:${ns}:successors`, list = ((await req(meta.get(k))) as string[] | undefined) ?? [];
  meta.put([...new Set([...list, ...out])], k);
}

/** (#22856) Whether `o` is another device's deletion for good, as emptying Trash sends it: such ops are a page of their own
 * (applyOps' `end`), so that what each deletes is judged by where it was, and by the text it had, right then: before what
 * comes after them, and with what came before already in the view. */
const emptied = (o: SyncOp, device: string) => o.op === "forget" && o.device !== device;
/** The last op in `ops` that may bring each identity back, once deleted for good: any of `device`'s own, or one by which
 * any device makes it. */
function laterOps(ops: SyncOp[], device: string): Map<string, number> {
  const later = new Map<string, number>();
  for (const o of ops) if ((o.device === device || o.op === "adopt" || o.op === "create" || o.op === "mkdir") && typeof (o.fid ?? o.ref) === "string") later.set((o.fid ?? o.ref)!, o.seq);
  return later;
}
/** The ops of `device` itself in the read `ops` after `seq`.  Their records left the outbox as the read came, but until their
 * own page they are still to be read here: an older removal of this device's, or another device's deletion, in a page before
 * says nothing against them.  Known from the read alone, so also after a reload, which reads it again from the cursor. */
const comingAfter = (ops: SyncOp[], seq: number, device: string) => ops.filter((o) => o.seq > seq && o.device === device && typeof (o.fid ?? o.ref) === "string");
/** …where the page of `ops` from `at` ends. */
export function emptiedEnd(ops: SyncOp[], at: number, device: string): number {
  const first = emptied(ops[at], device);
  let to = at + 1;
  while (to < ops.length && emptied(ops[to], device) === first) to++;
  return to;
}
/** (#22856) A rebuild reads the whole log before its view: what a page of such deletions (`ops`) deletes though it was in place
 * is said by its gone row (`over`: the text it had, "" for what isn't a data file), as overtaken finds it in an ordinary
 * page.  Asked before the page's rows are written. */
async function overOf(store: Store, device: string, ops: SyncOp[], gone: [string, string][]): Promise<Map<string, string>> {
  const out = new Map<string, string>(), was = new Map(gone);
  if (!ops.length || !emptied(ops[0], device)) return out;
  const tops = ops.filter((o) => emptied(o, device) && within(o.path, TRASH)).flatMap((o) => { const p = was.get((o.fid ?? o.ref) as string); return p !== undefined && !within(p, TRASH) ? [p] : []; });
  if (tops.length) for (const [id, p] of gone) if (tops.some((t) => within(p, t))) out.set(id, (await store.byId(id))?.sha256 ?? "");
  return out;
}
/** …and what was done to one after that, in the log too: a write came back as a copy of its own (writtenSince), so what has
 * its text here, or the one it was made from (`since`), isn't made again; `device`'s own restore came too late to bring it back there: that is made again
 * (restoredHere's `coming`). */
export async function goneSince(tx: IDBTransaction, prefix: string, device: string, taken: SyncOp[], outcomes: Outcome[]) {
  const st = tx.objectStore("syncIndex");
  for (const [i, o] of taken.entries()) {
    if (o.op === "restore" && o.device === device && (o.fid ?? o.ref)) {
      const r = (await req(st.get([prefix, o.fid ?? o.ref!]))) as Row | undefined;
      if (r && "gone" in r) st.put({ ns: backNs(prefix), id: backId(r.by, r.lastPath) });
    }
    if (o.op !== "write" || !o.fid || outcomes[i]?.skipped !== undefined) continue;
    const r = (await req(st.get([prefix, o.fid]))) as Row | undefined;
    if (r && "gone" in r) st.put({ ...r, since: [...new Set([...(r.since ?? []), ...[o.sha256, o.base].filter((x) => x !== undefined)])].slice(-64) });
  }
}
/** (#22856) What a page of such deletions deletes though it was in place: another device emptied its Trash, not having read
 * that it was brought back.  The index says so: a deleted identity keeps the path it last had.  What is in place here too,
 * with the bytes it had, stays and is made again (Outbox.scanPage), noted before the view of the page, which would drop it.
 * Each device that has it does so: made twice under one identity is made once.  What was in Trash as it was deleted, or has
 * been put there here, goes.  (An entry deleted where it is, by a page's own `forget`, goes too.) */
async function overtaken(tx: IDBTransaction, ns: string, store: Store, device: string, taken: SyncOp[], changed: string[], coming: SyncOp[]) {
  const tops: string[] = [];
  for (const o of taken) {
    const id = o.fid ?? o.ref;
    if (!emptied(o, device) || !id || !within(o.path, TRASH)) continue;
    const was = await store.gone(id);
    if (was !== undefined && !within(was, TRASH)) tops.push(was);
  }
  await keepOvertaken(tx, ns, store, changed, coming, (was) => tops.some((t) => within(was, t)));
}
type Out = { op: { op: string } };
/** The local ops the outbox hasn't scanned yet (a few, most often none). */
async function unscannedOps(tx: IDBTransaction, ns: string): Promise<Op[]> {
  const scanned = ((await req(tx.objectStore(META).get(`sync:${ns}:scanned`))) as number | undefined) ?? 0;
  return ((await req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(scanned, true)))) as Op[]).filter((o) => o.origin !== "server");
}
/** (#22856) What the person here brought back from Trash by an op the server hasn't had yet, or had too late (`coming`): the
 * identities restored, and what was moved out of one of those since.  That counts like a write of each, and of what was in Trash
 * with it. */
async function restoredHere(tx: IDBTransaction, ns: string, coming: Moves[]): Promise<string[]> {
  const out = new Set<string>(), at: string[] = [];
  for (const o of coming) if (takenBack(at, o)) out.add((o.fid ?? o.ref)!);
  for (const r of (await req(tx.objectStore("outbox").getAll(IDBKeyRange.bound([ns, -Infinity], [ns, Infinity])))) as { op: Moves; id: string }[]) if (takenBack(at, r.op)) out.add(r.id);
  for (const o of await unscannedOps(tx, ns)) if (takenBack(at, o)) out.add((o.fid ?? o.ref)!);
  return [...out];
}
type Moves = Pick<SyncOp, "op" | "fid" | "ref"> & Partial<Pick<SyncOp, "path" | "to" | "kind">>;
/** Whether `o`, the next of this device's ops, takes something back from Trash, or moves on what is in such a folder (`at`: where
 * those are): each part of it stays taken back, wherever another device had it in Trash. */
export function takenBack(at: string[], o: Moves): boolean {
  const back = o.op === "restore" || (o.op === "rename" && at.some((p) => within(o.path!, p)));
  if (back && o.kind === "folder" && o.to) at.push(o.to);
  return back;
}
/** The records with a text of their own: a move, a removal or a restore names its file's hash too, and brings nothing back. */
const WRITES: ReadonlySet<string> = new Set(["create", "write", "adopt"]);
/** (#22856) The one place that says what stays here of `ids`, gone by another device's deletion for good, and is made again
 * (a page's, or those of a page of a large deletion's replay, sync-replay.ts): noted before the view, which would drop it.
 * That is what was deleted though in place (`inPlace`, by the path it had), and of what was in Trash, what the person here
 * brought back (`restoredHere`): each such one, what was in it there, wherever it is here by now and whatever was done to it
 * since (only a write that goes up speaks for itself: it comes back as its copy), and what is in it here.  Any other goes, a
 * move of this device's own still to go or not: at once, or once that is echoed (`goes`), for a move brings nothing back.
 * And what was made, written or moved since the deletion's device had last read the log (`goneUnread`): the person who deleted
 * it can't have seen that.  It stays wherever it is here, in Trash too, and is made again where it was.
 * What was in Trash with one brought back is what the same deletion took from under its path there: another thing deleted
 * before or since may have had that path too.
 * (A rebuild's, sync-rebuild.ts: "goes" for one that was in place, but goes too; `brought`, whether it, or what it was in
 * in Trash, was brought back too late; `written`: whether its text here is one written since, so in that write's copy.) */
export async function keepOvertaken(tx: IDBTransaction, ns: string, store: Store, all: Iterable<string>, coming: Moves[], inPlace: (was: string, id: string) => boolean | "goes" = () => true, brought?: (id: string) => Promise<boolean>, written?: (id: string) => boolean) {
  const ids: string[] = [], inTrash = new Map<string, string>(), goes = new Set<string>();
  for (const id of all) {
    const was = await store.gone(id);
    if (was === undefined) continue;
    if (within(was, TRASH)) inTrash.set(id, was);
    else {
      const y = inPlace(was, id);
      if (y || (await store.goneUnread?.(id)) !== undefined) ids.push(id);
      if (y === "goes") goes.add(id);
    }
  }
  if (!ids.length && !inTrash.size) return;
  const restored = inTrash.size ? await restoredHere(tx, ns, coming) : [];
  const ev = await entriesOf(tx), out = tx.objectStore("outbox").index("byIdent"), keep: string[] = [], back = new Set(restored), tops: { p: string; by?: number; there?: true }[] = [];
  const unsent = new Map<string, boolean>(); // (with an op not scanned yet: whether one's text goes up)
  for (const o of await unscannedOps(tx, ns)) {
    const id = o.fid ?? o.ref;
    if (id) unsent.set(id, unsent.get(id) || sendsText(stateOf(await pendingOf(tx, id), ns), o));
  }
  const by = async (id: string) => store.goneBy?.(id);
  for (const id of back) {
    const was = await store.gone(id), p = was ?? (await store.byId(id))?.path;
    if (p && within(p, TRASH)) tops.push(was === undefined ? { p, there: true } : { p, by: await by(id) });
  }
  const withOne = async (id: string, was: string) => {
    const over = tops.filter((t) => within(was, t.p));
    if (!over.length) return false;
    const mine = await by(id);
    return over.some((t) => t.there || t.by === mine);
  };
  const folders = new Map<string, Promise<boolean>>();
  const folderBack = (p: string): Promise<boolean> => {
    if (p === "/" || !back.size) return Promise.resolve(false);
    if (!folders.has(p)) folders.set(p, (async () => { const f = (await ev.get(p))?.ident; return (f !== undefined && back.has(f)) || folderBack(parentOf(p)); })());
    return folders.get(p)!;
  };
  for (const id of [...ids, ...inTrash.keys()]) {
    const e = await ev.byIdent(id), was = inTrash.get(id);
    if (!e) continue;
    const mine = ((await req(out.getAll([ns, id]))) as Out[]), live = !within(e.path, TRASH);
    // (one with a write still to be decided comes back as that write's copy)
    if (e.kind === "file" && (unsent.get(id) || mine.some((r) => WRITES.has(r.op.op)))) continue;
    const over = await store.goneUnread?.(id), unread = over !== undefined && (e.kind !== "file" || e.sha256 === over);
    // (in Trash with a folder that another device put there: not by the person here, whose own removal has an `id`)
    if ((live || unread || (was !== undefined && !(await trashTop(ev, e.path))?.trashed?.id)) && !goes.has(id) && !written?.(id) && (was === undefined || unread || (await withOne(id, was)) || (await brought?.(id)) || (await folderBack(e.path)))) {
      // (one whose bytes aren't here goes once they are downloaded, for no other device may have it any more.  Where they can't
      // be, a device that has them makes it again)
      if (e.kind !== "file" || (e.migrated && e.sha256 && (!e.remote || e.fetch))) keep.push(id);
    } else if (mine.length || unsent.has(id)) {
      const p = await pendingOf(tx, id);
      putPending(tx, p, ns, { ...stateOf(p, ns), goes: live ? "live" : "trash" }, undefined);
    }
  }
  await noteAgain(tx, ns, keep);
}
/** What a deletion of this device's own took of `ids` though it is still here, in place or not read of by then: it isn't what
 * the person deleted here, so it is kept in the same way. */
export async function keepUnread(tx: IDBTransaction, ns: string, store: Store, ids: Iterable<string>, coming: Moves[]) {
  const ev = await entriesOf(tx), un: string[] = [];
  for (const id of ids) {
    const e = (await store.gone(id)) === undefined ? undefined : await ev.byIdent(id);
    if (e && (!within(e.path, TRASH) || (await store.goneUnread?.(id)) !== undefined)) un.push(id);
  }
  if (un.length) await keepOvertaken(tx, ns, store, un, coming, () => true, async () => true);
}
/** (#22856) What a rebuild looks at again by the whole log: whether it is made again is said anew (keepOvertaken), for it may
 * have been made again by another device since, and deleted for good after that. */
export async function unnoteAgain(tx: IDBTransaction, ns: string, ids: string[]) {
  const meta = tx.objectStore(META), k = againKey(ns), list = ((await req(meta.get(k))) as string[] | undefined) ?? [], now = new Set(ids.filter((id) => list.includes(id)));
  if (!now.size) return;
  for (const id of now) {
    const p = await pendingOf(tx, id), { again: _a, ...st } = stateOf(p, ns);
    putPending(tx, p, ns, st, undefined);
  }
  meta.put(list.filter((id) => !now.has(id)), k);
}
/** (#22856) What was to be made again, but was written after it was deleted, from the text this device has: that write came
 * back as a copy of its own, so the older text goes.  Told by the write, in whichever page it comes: nothing is made again
 * before the log is read to its end.  Returns those, whose view is the deletion now. */
async function writtenSince(tx: IDBTransaction, ns: string, taken: SyncOp[], outcomes: Outcome[]): Promise<string[]> {
  const meta = tx.objectStore(META), k = againKey(ns), out: string[] = [];
  let list: string[] | undefined;
  for (const [i, o] of taken.entries()) {
    if (o.op !== "write" || !o.fid || outcomes[i]?.skipped !== undefined) continue;
    list ??= ((await req(meta.get(k))) as string[] | undefined) ?? [];
    if (!list.includes(o.fid)) continue;
    const e = (await req(tx.objectStore("entries").index("byIdent").get(o.fid))) as Entry | undefined;
    if (!e?.sha256 || (e.sha256 !== o.sha256 && e.sha256 !== o.base)) continue;
    // (one with a move of its own still to go is held by that until its echo comes: gone then, `own`)
    const p = await pendingOf(tx, o.fid), { again: _a, ...st } = stateOf(p, ns);
    const moved = p.latest !== undefined || (await req(tx.objectStore("outbox").index("byIdent").count([ns, o.fid]))) > 0;
    putPending(tx, p, ns, { ...st, ...(moved ? { goes: "live" as const } : {}) }, undefined);
    list = list.filter((id) => id !== o.fid);
    out.push(o.fid);
  }
  if (out.length) meta.put(list!, k);
  return out;
}
/** The entry in Trash that what is at `path` there is, or is in. */
export const trashTop = (ev: Pick<EntriesView, "get">, path: string) => ev.get(`${TRASH}/${path.slice(TRASH.length + 1).split("/")[0]}`);
/** (#22856) What was to be made again, but was put in Trash here before it was: as what is in Trash again when the deletion is
 * read (keepOvertaken), it goes, once that removal's echo is here.  Returns those. */
async function trashedSince(tx: IDBTransaction, ns: string, store: Store, device: string, taken: SyncOp[], coming: SyncOp[]): Promise<string[]> {
  const mine = new Set(taken.filter((o) => o.device === device && o.op === "remove").map((o) => (o.fid ?? o.ref)!));
  if (!mine.size) return [];
  const ev = await entriesOf(tx);
  const meta = tx.objectStore(META), k = againKey(ns), list = ((await req(meta.get(k))) as string[] | undefined) ?? [], out: string[] = [];
  for (const id of list) {
    const e = (await req(tx.objectStore("entries").index("byIdent").get(id))) as Entry | undefined;
    if (!e || !within(e.path, TRASH) || (await store.gone(id)) === undefined) continue;
    // (not one another device put there, with its folder)
    const top = await trashTop(ev, e.path);
    if (top?.ident && !mine.has(top.ident)) continue;
    const p = await pendingOf(tx, id), { again: _a, ...st } = stateOf(p, ns);
    putPending(tx, p, ns, st, undefined);
    out.push(id);
  }
  if (!out.length) return out;
  meta.put(list.filter((id) => !out.includes(id)), k);
  await keepOvertaken(tx, ns, store, out, coming);
  return out;
}
/** …and once it is gone from here, nothing is left to note. */
async function goneNow(tx: IDBTransaction, ns: string, id: string) {
  if ((await req(tx.objectStore("entries").index("byIdent").getKey(id))) !== undefined) return;
  const p = await pendingOf(tx, id), { goes: _g, ...st } = stateOf(p, ns);
  putPending(tx, p, ns, st, undefined);
}
/** (#22856) What was to be made again and is on the server as it is here, made by another device: nothing left to do.  (So a
 * later deletion, by a device that had read it, stands.) */
async function madeAgain(tx: IDBTransaction, ns: string, store: Store, changed: string[]) {
  const meta = tx.objectStore(META), k = againKey(ns), list = (await req(meta.get(k))) as string[] | undefined;
  if (!list?.length) return;
  const now = new Set(changed), left: string[] = [];
  for (const id of list) {
    const there = now.has(id) ? await store.byId(id) : undefined;
    const e = there ? ((await req(tx.objectStore("entries").index("byIdent").get(id))) as Entry | undefined) : undefined;
    if (!there || (e?.kind === "file" && e.sha256 !== there.sha256)) { left.push(id); continue; }
    const p = await pendingOf(tx, id), { again: _a, ...st } = stateOf(p, ns);
    putPending(tx, p, ns, st, undefined);
  }
  if (left.length !== list.length) meta.put(left, k);
}
const againKey = (ns: string) => `sync:${ns}:again`;
export async function noteAgain(tx: IDBTransaction, ns: string, ids: string[]) {
  if (!ids.length) return;
  for (const id of ids) {
    const p = await pendingOf(tx, id);
    putPending(tx, p, ns, { ...stateOf(p, ns), again: true }, undefined);
  }
  const meta = tx.objectStore(META), k = againKey(ns), list = ((await req(meta.get(k))) as string[] | undefined) ?? [];
  meta.put([...new Set([...list, ...ids])], k);
}

/** The client's `onIndex` (sync-client.ts) for the confirmed index and its view (step 4).  D11: a pending replay (a
 * large move's view) is driven to its end before any later page (r5 §4's barrier); a large move published by a page
 * starts its replay in the same transaction, and the replay runs once its confirmed rewrite has drained.  A page the
 * fence refuses (`busy`: a local large move is being applied under it) waits for that move, then applies. */
/** What pull has verified (e2e PR 5c, sync-seal.ts PullState), kept with the cursor. */
export const sealedPullKey = (ns: string) => `sync:${ns}:sealedPull`;
/** (e2e PR 3b-2) A file's blob address and the epoch it is under, by the file's SHA-256, per index generation (`gen`: its
 * prefix): written only from a verified op (verifyRow derives it), read by a download, which an end-to-end client makes
 * from nothing else. */
export const addrKey = (gen: string, sha: string) => `sync:${gen}:addr:${sha}`;

/**
 * What a page of verified ops leaves beside its rows, in the transaction that moves the cursor, for index generation
 * `prefix` (the active one, or a rebuild's own): the index's references (e2e PR 5d; a release op that can't be accepted
 * throws, so nothing of its page is kept), its document key declarations, each by the verdict its row's verification
 * found, in log order, and what had been verified as of its last op (e2e PR 5c), at `stateAt`, so that a reload resumes
 * verifying from exactly there.
 */
export async function sealedPage(tx: IDBTransaction, prefix: string, taken: SyncOp[], outcomes: Outcome[], p: { sealed: ReadonlyMap<number, unknown>; docKeys?: ReadonlyMap<number, DocKeyVerdict>; stateAt: string }) {
  if (!taken.length) return;
  const meta = tx.objectStore(META), top = taken[taken.length - 1].seq;
  await ledgerPage(meta, idbStore(tx, prefix), prefix, taken, outcomes, (seq) => p.sealed.has(seq));
  await docKeyPage(meta, prefix, taken, (seq) => (p.sealed.has(seq) ? p.docKeys?.get(seq) : undefined));
  let at = -1, state: unknown;
  for (const [s, st] of p.sealed) if (s <= top && s > at) [at, state] = [s, st];
  if (at >= 0) meta.put(state, p.stateAt);
}

export const confirmedIndex = (w: Workspace) => async (page: { ns: string; ops: SyncOp[]; after?: number; more?: boolean; sealed?: ReadonlyMap<number, unknown>; docKeys?: ReadonlyMap<number, DocKeyVerdict> }) => {
  const { runReplay, startReplay, startForget, comingKey } = await import("./sync-replay.ts");
  const { rewriting } = await import("./sync-rewrite.ts");
  for (let tries = 0; ; tries++) {
    try {
      await runReplay(w, page.ns);
      // (with no ops too: a large move a page before began is ended by it)
      await applyConfirmed(w, page.ns, page.ops, {
        after: page.ops.length ? page.after : undefined,
        sealed: page.sealed,
        docKeys: page.docKeys,
        onLarge: async (tx, large) => {
          if (!large.maps.length) return;
          const coming = large.op ? comingAfter(page.ops, large.op.seq, w.device) : [];
          if (coming.length) tx.objectStore(META).put(coming, comingKey(page.ns));
          else tx.objectStore(META).delete(comingKey(page.ns));
          // (the entries' one record reserved for the replay's plan: a local large move pending there makes the
          // page wait for it (r3 §3a's both slots))
          if (large.forget) return startForget(tx, page.ns, large.rec.gen, !!large.op && emptied(large.op, w.device) && within(large.op.path, TRASH), large.op ? [...laterOps(page.ops, w.device)].filter(([, seq]) => seq > large.op!.seq).map(([id]) => id) : [], coming.length > 0, large.op?.device === w.device);
          if ((await req(tx.objectStore("entries").getKey(RW))) !== undefined) throw busy();
          await startReplay(tx, page.ns, large.rec.gen, large.maps.map((m) => m.to), coming.length > 0);
        },
        afterLarge: () => runReplay(w, page.ns),
      });
      if (!page.more) await placeAgain(w, page.ns);
      return;
    } catch (e) {
      if (!((e as { code?: string })?.code === "busy") || tries > 10_000) throw e;
      // (a local large move holds the entries: its drain awaited, then the page applied again)
      for (;;) {
        const r = await rewriting(w.ws);
        if (!r || r.kind !== "local" || r.stuck) break;
        await new Promise((ok) => setTimeout(ok, 500));
      }
      await new Promise((ok) => setTimeout(ok, 200));
    }
  }
};
const busy = () => Object.assign(new Error("a large move is still being applied here"), { code: "busy" });

/** The durable cursor of `ns` (0 before any page). */
export async function cursorOf(w: Workspace, ns: string): Promise<number> {
  return ((await inTx(w.ws, META, "readonly", (tx) => req(tx.objectStore(META).get(cursorKey(ns))))) as number | undefined) ?? 0;
}

/** One entry of the confirmed index, or its gone path (tests, the view). */
export async function confirmedEntry(w: Workspace, ns: string, id: string): Promise<SyncEntry | { gone: string } | undefined> {
  return inTx(w.ws, ["syncIndex", META], "readonly", async (tx) => {
    const gen = ((await req(tx.objectStore(META).get(genKey(ns)))) as number | undefined) ?? 0;
    // (through the store: a large move being rewritten read at its projection, D11)
    const store = idbStore(tx, genPrefix(ns, gen)), e = await store.byId(id);
    if (e) return e;
    const g = await store.gone(id);
    return g !== undefined ? { gone: g } : undefined;
  });
}

export { OVERLAY };
