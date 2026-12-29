// Downloads (design/sync-client.md C5, L1, L2, D9): the durable fetch queue is the entries carrying `fetch` (the
// SHA-256 to fetch; the view sets it, sync-view.ts), read through the sparse index byFetch, so queuing a file costs no
// write of its own.  A fetched blob is installed by compare-and-swap, holding the workspace's lock: only if the entry
// is still that identity, still `remote`, with the fetched hash, at the revision the fetch began with.  Otherwise the
// bytes are discarded: they never replace newer bytes, or clear a newer `remote` state.  The client (sync-client.ts)
// runs the queue.
import type { Entry, Workspace } from "./api";
import { inTx, req } from "./db";
import { entriesOf, fenceCheck } from "./sync-rewrite";
import { TRASH, parentOf } from "./paths";
import { underLease, pendingOf, stateOf, putPending } from "./sync-pins";
import { noteToken, chainOf, historyActive, indexGeneration, HIST_STORES } from "../history/tokens";

/** A queue item: what to fetch, for which revision; a signed URL once asked for, kept with its expiry, so a retry or a
 * reload never asks again while it is valid (L1). */
export type FetchItem = { fid: string; sha256: string; size: number; rev: number; url?: string; exp?: number; /** the size of what this device has of it */ had?: number; /** (#23025) it has waited for room, so often */ room?: number };
/** (#23025) The files whose download waits for room here, by `fid`: for which bytes, when each is asked for next, and the
 * note on its row (the entry may have none: the browser may be too full to write it). */
export type NoRooms = Map<string, { sha256: string; rev: number; n: number; next: number; note?: Entry["fetchFailed"] }>;
/** A file that can never be fetched here (too large, D9): set apart, listed, never retried. */
export const finalKey = (ns: string, fid: string) => `sync:${ns}:fetchFinal:${fid}`;
/** The queue's durable pause (L1: the daily read budget spent): `{until}`. */
export const pauseKey = (ns: string) => `sync:${ns}:fetchPause`;
/** A signed URL kept for an item: `{url, exp, sha256, rev}`. */
const urlKey = (ns: string, fid: string) => `sync:${ns}:url:${fid}`;
/** D9: a canonical Content-Length, no leading zeroes. */
export const CANONICAL_LENGTH = /^(0|[1-9]\d{0,11})$/;

/** At most `n` queued files, in the index's order, each with its kept URL if it is still for that fetch; without those that
 * wait for room until after `now`, so they never keep the others from being fetched (`waits`: kept up to date here, from
 * their rows' notes too, but for notes older than `since`: the person has asked to go on). */
export async function queued(w: Workspace, ns: string, n: number, waits: NoRooms = new Map(), now = 0, since = 0): Promise<FetchItem[]> {
  return inTx(w.ws, ["entries", "meta"], "readonly", async (tx) => {
    const v = await entriesOf(tx), seen = new Set<string>(), out: FetchItem[] = [];
    for (let most = n + waits.size; ; most += ROOM_PAGE) {
      const ents = await v.byFetch(most);
      for (const e of ents) {
        if (out.length >= n) break;
        if (e.kind !== "file" || !e.fid || !e.fetch || seen.has(e.fid)) continue;
        seen.add(e.fid);
        const it: FetchItem = { fid: e.fid, sha256: e.fetch, size: e.size ?? 0, rev: e.rev ?? 0, ...(e.had ? { had: e.had } : {}) };
        let x = waits.get(e.fid);
        // (other bytes since: asked for as any)
        if (x && (x.sha256 !== it.sha256 || x.rev !== it.rev)) { waits.delete(e.fid); x = undefined; }
        const note = e.fetchFailed?.room;
        if (!x && note && e.fetchFailed!.at >= since) waits.set(e.fid, x = { sha256: it.sha256, rev: it.rev, n: note.n, next: note.next });
        if (x && x.next > now) continue;
        if (x ?? note) it.room = (x ?? note)!.n;
        const u = (await req(tx.objectStore("meta").get(urlKey(ns, e.fid)))) as (FetchItem & { url: string; exp: number }) | undefined;
        if (u && u.sha256 === it.sha256 && u.rev === it.rev) Object.assign(it, { url: u.url, exp: u.exp });
        out.push(it);
      }
      // (every queued file seen: one that waits and isn't among them is gone, or no longer to be fetched)
      if (ents.length < most && out.length < n) for (const fid of waits.keys()) if (!seen.has(fid)) waits.delete(fid);
      // (all of them wait: the next ones)
      if (out.length || ents.length < most) return out;
    }
  });
}
const ROOM_PAGE = 200;

/** An item's signed URL kept (`url` undefined: dropped, a fresh one asked for next time). */
export async function keepUrl(w: Workspace, ns: string, it: FetchItem, url: string | undefined, exp: number | undefined) {
  await inTx(w.ws, "meta", "readwrite", async (tx) => {
    const meta = tx.objectStore("meta");
    await underLease(meta, ns);
    if (url === undefined || exp === undefined) meta.delete(urlKey(ns, it.fid));
    else meta.put({ fid: it.fid, sha256: it.sha256, size: it.size, rev: it.rev, url, exp }, urlKey(ns, it.fid));
  });
}

/** What a file says whose bytes aren't here, and that no device has sent encrypted: it was listed by an earlier sync. */
export const AWAY = "not here: open Sagebrush on the device that has it";
/** A file that can't be fetched here, set apart: its `fetch` cleared (it stays `remote`, listed), why recorded.
 * `away`, for one no device has sent (AWAY): the keys under which where it is would be, none of them there still (one sent
 * just now is fetched); it is asked for again once a device sends it (sync-view.ts contentOf). */
export async function finalize(w: Workspace, ns: string, it: FetchItem, why: string, away?: string[]) {
  await w.locked(() => inTx(w.ws, ["entries", "meta"], "readwrite", async (tx) => {
    await underLease(tx.objectStore("meta"), ns);
    // (by identity, the row where it physically is: a large move's rows keep their fetch (D11 r8 N4); nothing moves)
    await fenceCheck(tx, []);
    const st = tx.objectStore("entries"), meta = tx.objectStore("meta");
    const e = (await req(st.index("byIdent").get(it.fid))) as Entry | undefined;
    if (!e || e.fetch !== it.sha256 || (e.rev ?? 0) !== it.rev) return;
    for (const k of away ?? []) if ((await req(meta.getKey(k))) !== undefined) return;
    const n: Entry = { ...e };
    delete n.fetch;
    n.fetchFailed = { why, at: Date.now(), final: true, ...(away ? { away: true as const } : {}) };
    st.put(n);
    meta.delete(urlKey(ns, it.fid));
    if (away) return;
    meta.put({ ...it, url: undefined, exp: undefined, why }, finalKey(ns, it.fid));
  }));
}

/** A download of `it` that failed and will be tried again: why, on its entry (by identity, while it still waits for
 * these bytes), so its row says so rather than "on another device" (B5, Nov 1 2026); gone once it is installed. */
export async function noteFetchFailed(w: Workspace, ns: string, it: FetchItem, why: string, room?: { n: number; next: number }) {
  await w.locked(() => inTx(w.ws, ["entries", "meta"], "readwrite", async (tx) => {
    await underLease(tx.objectStore("meta"), ns);
    await fenceCheck(tx, []);
    const st = tx.objectStore("entries");
    const e = (await req(st.index("byIdent").get(it.fid))) as Entry | undefined;
    if (!e || e.fetch !== it.sha256 || (e.rev ?? 0) !== it.rev) return;
    st.put({ ...e, fetchFailed: { why: why.slice(0, 200), at: Date.now(), ...(room ? { room } : {}) } });
  }));
}

export type Installed = "installed" | "stale";
/** (#23025) The browser has no room for what this device has of the file beside what comes in its place: nothing of it was
 * written.  This device's text may be the only copy there is, so the download waits. */
export class NoRoom extends Error {}
const quota = (e: unknown) => (e as { name?: string } | null)?.name === "QuotaExceededError" || /quota/i.test(String((e as { message?: string } | null)?.message ?? ""));
/** …`put` in one transaction, which keeps this device's bytes: a write the browser had no room for said as NoRoom (as the
 * request's error, or only as its transaction's). */
async function withRoom<T>(w: Workspace, stores: string[], put: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  let t: IDBTransaction | undefined;
  try {
    return await inTx(w.ws, stores, "readwrite", (tx) => put((t = tx)));
  } catch (e) {
    if (quota(e) || quota(t?.error)) throw new NoRoom("sync: no room to keep this device's version of a file");
    throw e;
  }
}
/** Before `it`, which waited for room, is asked for again, in its reservation (L2): this device's bytes of it kept as a
 * version now, and room for the others as the browser counts it, so nothing is downloaded while there is still none
 * (NoRoom).  The install finds the version kept. */
export async function makeRoom(w: Workspace, ns: string, it: FetchItem): Promise<void> {
  await w.locked(async () => {
    const was = await w.replacedVersion(it.fid, it.sha256);
    if (!was || was.v.sha256 === it.sha256) return;
    await withRoom(w, ["entries", "meta", "versions", "versionBytes", "prunable"], async (tx) => {
      await underLease(tx.objectStore("meta"), ns);
      await fenceCheck(tx, []);
      const e = (await req(tx.objectStore("entries").index("byIdent").get(it.fid))) as Entry | undefined;
      if (e?.fetch === it.sha256) await w.keepReplaced(tx, was);
    });
    w.versionsLeft();
  });
  const est = await globalThis.navigator?.storage?.estimate?.().catch(() => undefined);
  if (est?.quota !== undefined && est.usage !== undefined && est.quota - est.usage < it.size) throw new NoRoom("sync: no room for the file's other version");
}

/**
 * `bytes` (checked: their length and SHA-256 are the item's) installed for `it`, by compare-and-swap (C5), holding
 * the workspace's lock, in one transaction: the entry with identity `it.fid`, still `remote`, with hash `it.sha256`,
 * at revision `it.rev`, gets the bytes in fileBytes and loses `remote` and `fetch`.  Otherwise nothing is written
 * ("stale"); a newer fetch the entry carries stays queued.  The bytes it replaces go into the file's version history, as
 * a save's do (#22836): what this device had when another's version took its place can be looked at and brought back.
 * No room for them: NoRoom, and nothing is written (#23025).  `ns`'s sync turned off or replaced meanwhile: Fenced, the same.
 */
export async function install(w: Workspace, ns: string, it: FetchItem, bytes: Uint8Array): Promise<Installed> {
  if (bytes.byteLength !== it.size) throw new Error("sync: install given bytes of another length than the item's");
  return w.locked(async () => {
    const was = await w.replacedVersion(it.fid, it.sha256), keep = was && was.v.sha256 !== it.sha256 ? was : null;
    const stores = ["entries", "fileBytes", "meta", "ops", ...HIST_STORES, "versions", "versionBytes", "prunable", "pending"];
    const put = async (tx: IDBTransaction): Promise<string | undefined> => {
      await underLease(tx.objectStore("meta"), ns);
      const v = await fenceCheck(tx, []);
      const st = tx.objectStore("entries");
      const e = (await req(st.index("byIdent").get(it.fid))) as Entry | undefined;
      tx.objectStore("meta").delete(urlKey(ns, it.fid));
      if (!e || e.kind !== "file" || e.fid !== it.fid || !e.remote || e.sha256 !== it.sha256 || (e.rev ?? 0) !== it.rev) return undefined;
      if (keep) await w.keepReplaced(tx, keep);
      tx.objectStore("fileBytes").put(bytes, it.fid);
      // (a write that never went up (`unsent`) is no longer what is here: what is written next isn't made from it)
      const p = await pendingOf(tx, it.fid), { unsent, ...state } = stateOf(p, ns);
      if (unsent) putPending(tx, p, ns, state, (await req(tx.objectStore("meta").get(`sync:${ns}:scanned`))) as number | undefined);
      const n: Entry = { ...e };
      delete n.remote;
      delete n.fetch;
      delete n.had;
      delete n.fetchFailed;
      // (another device's bytes: who wrote them there isn't said, so they count as a person's)
      delete n.code;
      st.put(n);
      // (the bytes now here are a change a version needs (stage A: exports are always hydrated): history's token, in
      // this transaction (web/history/tokens.ts; inert until history is turned on: one read), at the index's generation
      // (A1.1: no op is logged here), its place read through the logical view, as a large move may have its row elsewhere)
      const at = v.logical(n).path;
      if (await historyActive(tx)) {
        await noteToken(tx, { ident: it.fid, rev: await indexGeneration(tx), kind: "file", chain: () => chainOf(at, !!n.trashed || at === TRASH || at.startsWith(TRASH + "/"), (p) => v.get(p), parentOf) });
      }
      return at;
    };
    // (no room for both: nothing is replaced, for this device's text may be nowhere else (#23025))
    const installed = await (keep ? withRoom(w, stores, put) : inTx(w.ws, stores, "readwrite", put));
    if (keep) w.versionsLeft();
    if (!installed) return "stale";
    // The server op announced the entry before its bytes were here. Tell open pages once they are.
    w.tell({ ops: [], installed });
    return "installed";
  });
}
