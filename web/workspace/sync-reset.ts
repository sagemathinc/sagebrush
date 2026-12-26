// Reset sync on this browser: the way out of the blocked "older version" state (sync-old.ts) without clearing the
// site's data.  It forgets how this browser was linked to sync:
//
// 1. sync turned off here as "Turn sync off" does (syncOffIf: the lease off, the lifecycle epoch moved on), or, with no
//    live lease, the epoch moved on alone, so every pin is of an older epoch; no pin is taken after that (a save pins
//    only while a lease is live: noteChange);
// 2. the pins released a page at a time by the cleanup (cleanPins' purge), each with what its release implies: a
//    version kept for sync no longer exempt from the normal version cleanup, and bytes or versions kept only for sync
//    (of a file deleted for good) let go;
// 3. what the purge left (pins of no older epoch; an older build's pins without the shape this build reads, deleted;
//    orphan markers) released the same way, a bounded slice a transaction (releaseLeftovers);
// 4. in one transaction, once nothing is left to release: every `sync:` meta key and the sync-only stores
//    (SYNC_ONLY_STORES) cleared but for what fences (fences(): the lease, kept turned off at the next generation, the
//    epoch moved on, and each namespace's counters), then this build's marker (`sync:proto` = PROTO) written, so the
//    detector reads clean and the next enable starts afresh, never at a generation, epoch or dseq used before.
//
// What stays: the entries (files, folders, notebooks, boards, Trash) and their bytes, and both history databases.  What
// sync alone kept goes: bytes and versions held back for upload are released, and the normal version cleanup applies to
// versions from then on.  The history databases are not touched because the journal reads a synced notebook's content
// from its synced rows (`<id>:s<n>`, journal/rows.js): removing them would put a notebook back to what it was before
// sync.  Their sync-only rows stay dormant under the marker (sync-old.ts's accepted risk, OLD10).  Nothing is asked of
// the server and nothing on it is deleted.
//
// The next enable is a first sync for this browser (a new device under the account's generation): the local tree is
// adopted (sync-adopt.ts), and where a local entry and a synced one have the same name, the server's reducer keeps both,
// the one from this browser renamed `name (k)`, listed in the Sync panel as renamed.  Re-runnable: each step is its own
// transactions, and a reset cut short (a reload) is finished by running it again.
import type { Workspace } from "./api";
import { inTx, req } from "./db";
import { PROTO, PROTO_KEY, SYNC_ONLY_STORES } from "./sync-old";
import type { Entry, Op } from "./api";
import { MADE_FROM } from "./sync-adopt";
import { genKey, genPrefix } from "./sync-confirmed";
import type { OutboxRecord } from "./sync-outbox";
import type { JournalRecord } from "./sync-view";
import { MAPS, RW, queueKey, type ERecord } from "./sync-rewrite";
import { PINS, RELEASE_COST, RELEASE_STORES, afterReleases, liveLease, newEpoch, pendingOf, release, sameAgain, scheduleClean, stateOf, syncOffIf, type OffWhy, type Pending, type Pin } from "./sync-pins";

/** Why sync can't be turned on in this browser: its sync data is from an older version (a reset clears it), or
 * couldn't be read (reload; no reset offered). */
export type SyncBlockedWhy = "old-format" | "unreadable";
export type SyncBlocked = { why: SyncBlockedWhy; canReset: boolean; line: string };

export const BLOCKED_LINE: Record<SyncBlockedWhy, string> = {
  "old-format": "This browser has sync data from an older version of Sagebrush, so sync can't start here.",
  unreadable: "Couldn't read this browser's sync data. Reload and try again.",
};
export const RESET_BUTTON = "Reset sync on this browser…";
/** What a browser that joins again with the files it has may bring back, said before the person agrees and once after. */
export const MAY_BE_BACK = "Files deleted on another device may be back; if two versions differed, both are kept.";
export const RESET_CONFIRM = `Reset sync on this browser? This forgets how this browser was linked to sync. Your files here stay, and nothing on the server is deleted. Afterwards, turn sync on again: this browser joins as a new device. ${MAY_BE_BACK}`;
export const RESET_DONE = "Sync was reset on this browser. Turn sync on to join as a new device.";
export const RENAMED_NOTE = "Some files here had the same name as synced ones: both were kept, the ones from this browser renamed.";

/** (tests) faults by step: "off", "clean" and "forget-before", thrown as that step begins; "slice", after each
 * committed slice of the leftovers' release; "forget", inside the last transaction after its deletes (so it aborts,
 * nothing of it written) */
export const SYNC_RESET_HOOK: { fault?: (step: string) => void } = {};
/** The leftovers' release (step 3): IndexedDB requests one slice's transaction makes at most, as the cleanup's slices
 * (PINS.slice.requests) */
export const RESET = { requests: PINS.slice.requests };

/** Whether a large move that sync applies has begun to move files here (its plan published). */
export const moveUnderWay = (w: Workspace): Promise<boolean> => inTx(w.ws, "entries", "readonly", (tx) => movesNow(tx));
/** …asked in a transaction with entries. */
export async function movesNow(tx: IDBTransaction): Promise<boolean> {
  const r = (await req(tx.objectStore("entries").get(RW))) as ERecord | undefined;
  return !!r && r.kind !== "local" && r.published;
}
/** What a reset, or the end of that sync here (my-files-other.ts), leaves of a large move that sync was to apply here: nothing of its plan, which is seen only once it is
 * published (left, it would keep every later large move waiting for it).  With files on their way it can't be forgotten
 * yet: refused, nothing written; the next page finishes it first (sync-owner.ts applyRead). */
export async function dropPlan(tx: IDBTransaction) {
  const st = tx.objectStore("entries"), r = (await req(st.get(RW))) as ERecord | undefined;
  if (!r || r.kind === "local") return;
  if (r.published) throw new Error("a large move is still being applied here: reload, and try again");
  st.delete(RW);
  st.delete(IDBKeyRange.bound(`${MAPS}${r.rid}/`, `${MAPS}${r.rid}0`, false, true));
  st.delete(queueKey(r.rid));
}
/** What each data file edited here and not known to be with the server was made from, for namespace `ns`: said to the next
 * first sync (sync-adopt.ts MADE_FROM), which else could only keep both texts.  Followed back from its bytes, edit by edit,
 * each naming the bytes it replaced: the edits not looked at yet (in this browser's log, noted or not), what never went up
 * (held, or one that stays here), what waits in the outbox, and an undrained journal's record.  Never taken from the
 * index, which is ahead of an edit that still waits as soon as another device's version has been read, nor guessed from the
 * versions kept here: a text that was here once may be another device's newest.  Where the way back ends at once, nothing is
 * said, and both are kept.  One known from a start over before that isn't finished stays known. */
async function madeFrom(tx: IDBTransaction, ns: string): Promise<Record<string, string[]>> {
  const meta = tx.objectStore("meta"), out = { ...((await req(meta.get(MADE_FROM))) as Record<string, string[]> | undefined) };
  const gp = genPrefix(ns, ((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0);
  const rows = (await req(tx.objectStore("syncIndex").getAll(IDBKeyRange.bound([gp], [gp, []])))) as { id: string; kind?: string; sha256?: string; gone?: true }[];
  const there = new Map(rows.filter((r) => r.kind === "file" && !r.gone && r.sha256).map((r) => [r.id, r.sha256!]));
  const edited = new Map<string, string>();
  if (there.size) for (const e of (await req(tx.objectStore("entries").getAll())) as Entry[]) {
    const was = e.kind === "file" && e.ident && !e.remote && e.sha256 ? there.get(e.ident) : undefined;
    if (was === undefined) continue;
    delete out[e.ident!];
    if (was !== e.sha256) edited.set(e.ident!, e.sha256!);
  }
  if (!edited.size) return out;
  type Edit = { op: string; kind: string; sha256?: string; base?: string };
  const newest = new Map<string, Edit[]>(), add = (id: string | undefined, o: Edit) => {
    if (id && edited.has(id) && o.kind === "file" && o.sha256 && (o.op === "create" || o.op === "write" || o.op === "adopt") && !sameAgain(o)) newest.set(id, [...(newest.get(id) ?? []), o]);
  };
  const scanned = (await req(meta.get(`sync:${ns}:scanned`))) as number | undefined;
  const ops = scanned === undefined ? [] : ((await req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(scanned, true)))) as Op[]);
  for (const o of ops.reverse()) if (o.origin !== "server") add(o.after?.id ?? o.fid, o);
  for (const id of edited.keys()) {
    const u = stateOf(await pendingOf(tx, id), ns).unsent;
    if (u) add(id, { op: "write", kind: "file", ...u });
  }
  const recs = (await req(tx.objectStore("outbox").getAll(IDBKeyRange.bound([ns], [ns, []])))) as OutboxRecord[];
  for (const r of recs.reverse()) add(r.id, r.op);
  const journal = (await req(meta.get(`sync:${ns}:journal`))) as string | undefined;
  for (const [id, sha] of edited) {
    let cur: string | undefined = sha;
    const back: string[] = [];
    for (const o of newest.get(id) ?? []) if (cur && o.sha256 === cur) {
      cur = o.base;
      if (cur) back.unshift(cur);
    }
    const j = cur && journal ? ((await req(tx.objectStore("adoptJournal").get([journal, id]))) as JournalRecord | undefined) : undefined;
    if (j && !j.gone && j.sha256 === cur && j.bases) back.unshift(...j.bases);
    const from = back.filter((b, i) => b !== sha && back.lastIndexOf(b) === i);
    if (from.length) out[id] = from;
  }
  return out;
}

// (a bytes-kept-for-sync marker: sync-pins' ORPHAN; and what sweeping one costs: its entry count, its bytes' delete,
// its own delete)
const ORPHAN = "sync:orphan:";
const ORPHAN_COST = 3;
const wellFormed = (p: Pin | undefined) => !!p && typeof p.storage === "object" && p.storage !== null && ("fileBytes" in p.storage || "version" in p.storage);

/** This browser's sync link forgotten (see above): files and the history databases untouched, nothing sent. `why`: kept
 * in the lease if sync was on here (OffWhy).  `only`: the link of these namespaces alone, others' kept as they are (synced
 * encrypted: sync-owner.ts clearUnsealed): off here only if the one in use is among them. */
export async function resetSyncHere(w: Workspace, why?: OffWhy, only?: string[]): Promise<void> {
  if (only) return forget(w, only, why);
  // (1) off: a live lease turned off as the switch does; else the epoch moved on, if there are pins to purge
  SYNC_RESET_HOOK.fault?.("off");
  const live = await inTx(w.ws, "meta", "readonly", async (tx) => !!(await liveLease(tx.objectStore("meta"))));
  if (live) await syncOffIf(w, undefined, why);
  else {
    await inTx(w.ws, ["meta", "pins"], "readwrite", async (tx) => {
      if (((await req(tx.objectStore("pins").count())) as number) > 0) await newEpoch(tx.objectStore("meta"));
    });
    afterReleases(w);
  }
  // (2) the purge run to its end, a slice a transaction
  SYNC_RESET_HOOK.fault?.("clean");
  await scheduleClean(w);
  SYNC_RESET_HOOK.fault?.("forget-before");
  for (;;) {
    // (3) what the purge left (pins of no older epoch, an older build's malformed ones, orphan markers), released a
    // slice at a time
    await releaseLeftovers(w);
    // (4) the link forgotten and the marker written, in one transaction, once nothing is left to release (else (3)
    // again: nothing pins without a live lease, so this ends)
    const done = await inTx(w.ws, ["meta", "entries", "ops", ...SYNC_ONLY_STORES], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta");
      if (((await req(tx.objectStore("pins").count())) as number) > 0 || ((await req(meta.count(IDBKeyRange.bound(ORPHAN, ORPHAN + "\uffff")))) as number) > 0) return false;
      // (what fences must never go back (a lease taken before, a lifecycle, a dseq, a rebuild's or the ledger's
      // revision): read before the clear and written after it, moved on)
      await dropPlan(tx);
      const cur = (await req(meta.get("sync:current"))) as { ns?: unknown } | undefined;
      const from = typeof cur?.ns === "string" ? await madeFrom(tx, cur.ns) : {};
      const kept = await fences(meta, why === "encrypted");
      if (Object.keys(from).length) kept.push([MADE_FROM, from]);
      await req(meta.delete(IDBKeyRange.bound("sync:", "sync;", false, true)));
      for (const [k, v] of kept) meta.put(v, k);
      for (const s of SYNC_ONLY_STORES) await req(tx.objectStore(s).clear());
      SYNC_RESET_HOOK.fault?.("forget");
      meta.put(PROTO, PROTO_KEY);
      return true;
    });
    if (done) break;
  }
  // (versions released made due: the cleanup begun)
  afterReleases(w);
}

/** Namespaces `only` forgotten, the others' state as it is.  Pins are the namespace in use's only (another's were purged as
 * it was left), so there are none to release for any other. */
async function forget(w: Workspace, only: string[], why?: OffWhy): Promise<void> {
  const cur = await inTx(w.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get("sync:current"))) as { ns: string } | undefined;
  if (cur && only.includes(cur.ns)) {
    SYNC_RESET_HOOK.fault?.("off");
    await syncOffIf(w, undefined, why);
    SYNC_RESET_HOOK.fault?.("clean");
    await scheduleClean(w);
    await releaseLeftovers(w);
  }
  SYNC_RESET_HOOK.fault?.("forget-before");
  await inTx(w.ws, ["meta", "entries", "ops", ...SYNC_ONLY_STORES], "readwrite", async (tx) => {
    const meta = tx.objectStore("meta"), now = (await req(meta.get("sync:current"))) as { ns: string; off?: boolean } | undefined;
    if (now && only.includes(now.ns)) {
      await dropPlan(tx);
      const from = await madeFrom(tx, now.ns);
      if (Object.keys(from).length) meta.put(from, MADE_FROM);
      if (why === "encrypted" && now.off) meta.put({ ...now, rejoins: true }, "sync:current");
    }
    let top = 0;
    for (const ns of only) {
      const kept = [] as [string, unknown][];
      for (const c of KEPT_COUNTERS) kept.push([`sync:${ns}:${c}`, await req(meta.get(`sync:${ns}:${c}`))]);
      for (const c of ["genNext", "indexGen"]) {
        const v = (await req(meta.get(`sync:${ns}:${c}`))) as unknown;
        if (Number.isSafeInteger(v)) top = Math.max(top, v as number);
      }
      // (its own keys, and its index generations')
      for (const [from, to] of [[`sync:${ns}:`, `sync:${ns};`], [`sync:${ns}#`, `sync:${ns}$`]]) await req(meta.delete(IDBKeyRange.bound(from, to, false, true)));
      for (const [k, v] of kept) if (Number.isSafeInteger(v)) meta.put(v, k);
      if (top) meta.put(top, `sync:${ns}:genNext`);
      for (const s of ["outbox", "syncIndex", "adoptJournal", "syncLedger"]) for (const range of [IDBKeyRange.bound([ns], [ns, []]), IDBKeyRange.bound([ns + "#"], [ns + "$"], false, true)]) await req(tx.objectStore(s).delete(range));
    }
    const was = (await req(meta.get("sync:genTop"))) as unknown;
    if (top > (Number.isSafeInteger(was) ? (was as number) : 0)) meta.put(top, "sync:genTop");
    await new Promise<void>((ok, no) => {
      const c = tx.objectStore("pending").openCursor();
      c.onerror = () => no(c.error);
      c.onsuccess = () => {
        const x = c.result;
        if (!x) return ok();
        const p = x.value as Pending;
        if (only.some((ns) => p.byNs?.[ns])) {
          const byNs = Object.fromEntries(Object.entries(p.byNs!).filter(([ns]) => !only.includes(ns)));
          x.update({ id: p.id, ...(p.latest ? { latest: p.latest } : {}), ...(Object.keys(byNs).length ? { byNs } : {}) });
        }
        x.continue();
      };
    });
    SYNC_RESET_HOOK.fault?.("forget");
    meta.put(PROTO, PROTO_KEY);
  });
  afterReleases(w);
}

/** The counters that fence, kept across a reset (as turning sync off never deletes the lease, so none comes back):
 * the lease, as a lease turned off at the next generation (`rejoins`: with a note that this browser had synced before, for
 * what is said until sync is on again) (every lease taken before fenced; the next enable takes
 * the one after it); the lifecycle epoch, moved on (every owner's lifecycle before it fenced); and, for the lease's
 * namespace and those queued for their ledgers' deletion (at most OBSOLETE.max), the dseq allocator (a dseq is never
 * reused in its namespace, so a re-enable of the same namespace sends after what the server has from this device),
 * the rebuild's counter, the sender's intent revision and the ledger's revision.  And one for all namespaces, those
 * left long ago too: the highest generation a rebuild took (`sync:genTop`; the next is above it, so what an ended
 * connection still does for a rebuild of before never meets another of the same number).  The namespaces above have it
 * as their own last one too, for a tab of an earlier version, which doesn't read the shared one. */
export const KEPT_COUNTERS = ["dseq", "rebuildN", "intentRev", "ledgerRev"] as const;
async function fences(meta: IDBObjectStore, rejoins: boolean): Promise<[string, unknown][]> {
  const out: [string, unknown][] = [];
  const cur = (await req(meta.get("sync:current"))) as { ns?: unknown; gen?: unknown; why?: OffWhy } | undefined;
  const epoch = (await req(meta.get("sync:epoch"))) as unknown;
  out.push(["sync:epoch", (Number.isSafeInteger(epoch) && (epoch as number) >= 0 ? (epoch as number) : 0) + 1]);
  const names = new Set<string>();
  if (cur && typeof cur.ns === "string") {
    out.push(["sync:current", { ns: cur.ns, gen: (Number.isSafeInteger(cur.gen) && (cur.gen as number) >= 0 ? (cur.gen as number) : 0) + 1, off: true, ...(cur.why === "encrypted" ? { why: cur.why } : {}), ...(rejoins ? { rejoins: true } : {}) }]);
    names.add(cur.ns);
  }
  const queued = (await req(meta.get("sync:obsolete"))) as unknown;
  if (Array.isArray(queued)) for (const n of queued.slice(0, 8)) if (typeof n === "string") names.add(n);
  for (const ns of names) for (const c of KEPT_COUNTERS) {
    const v = await req(meta.get(`sync:${ns}:${c}`));
    if (Number.isSafeInteger(v)) out.push([`sync:${ns}:${c}`, v]);
  }
  let top = 0;
  for (const k of (await req(meta.getAllKeys(IDBKeyRange.bound("sync:", "sync;", false, true)))) as string[]) {
    if (!/^sync:(genTop|.*:(genNext|indexGen))$/.test(k)) continue;
    const v = (await req(meta.get(k))) as unknown;
    if (Number.isSafeInteger(v)) top = Math.max(top, v as number);
  }
  if (top) {
    out.push(["sync:genTop", top]);
    // (and as each namespace's own last one, all that a tab still running an earlier version reads)
    for (const ns of names) out.push([`sync:${ns}:genNext`, top]);
  }
  return out;
}

/** The leftover pins released, then the leftover orphan markers swept, each a slice a transaction within
 * RESET.requests IndexedDB requests.  Each pin or marker a slice takes is deleted in that slice's transaction (a
 * release deletes its pin; a malformed pin is deleted; a marker is deleted with its sweep), so the stores themselves
 * are the cursor: a reset cut short (a reload) goes on from what is left, and never takes one twice. */
async function releaseLeftovers(w: Workspace): Promise<void> {
  // (each slice: its read of keys and rows (2), then per pin at most a release (RELEASE_COST) or one delete)
  const pinsPer = Math.max(1, Math.floor((RESET.requests - 2) / RELEASE_COST));
  for (;;) {
    const more = await inTx(w.ws, [...RELEASE_STORES], "readwrite", async (tx) => {
      const pins = tx.objectStore("pins");
      const keys = (await req(pins.getAllKeys(null, pinsPer))) as IDBValidKey[], list = (await req(pins.getAll(null, pinsPer))) as Pin[];
      for (let i = 0; i < keys.length; i++) {
        if (wellFormed(list[i])) await release(tx, list[i]);
        else pins.delete(keys[i]);
      }
      return keys.length === pinsPer;
    });
    SYNC_RESET_HOOK.fault?.("slice");
    if (!more) break;
  }
  // (each slice: its read of keys (1), then per marker ORPHAN_COST)
  const orphansPer = Math.max(1, Math.floor((RESET.requests - 1) / ORPHAN_COST));
  for (;;) {
    const more = await inTx(w.ws, ["meta", "entries", "fileBytes"], "readwrite", async (tx) => {
      const meta = tx.objectStore("meta");
      const keys = (await req(meta.getAllKeys(IDBKeyRange.bound(ORPHAN, ORPHAN + "\uffff"), orphansPer))) as string[];
      for (const k of keys) {
        // (bytes kept only for sync, of a file deleted for good: gone with their marker, as the cleanup's sweep does)
        const fid = k.slice(ORPHAN.length);
        if (((await req(tx.objectStore("entries").index("byIdent").count(fid))) as number) === 0) tx.objectStore("fileBytes").delete(fid);
        meta.delete(k);
      }
      return keys.length === orphansPer;
    });
    SYNC_RESET_HOOK.fault?.("slice");
    if (!more) break;
  }
}
