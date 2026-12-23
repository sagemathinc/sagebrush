// A conflict copy that couldn't be made (#22928).  Two devices change one file at once: the reducer keeps the later text as
// `name (conflict, <device>).ext` beside it.  Where that longer name doesn't fit (the path, or an extension that fills the
// name), the write is skipped, on the server and on every device: its text is only here.  The rules are the log's, the same
// for every device and version, so they stay; the device whose write it was keeps the text by itself, as a new file under a
// name that fits, which syncs as any other.
//
// The text is kept with its bytes, in the page's own transaction, before the page's view can replace or drop them (the
// other's version downloaded, the file deleted for good).  The file is made later, and what was kept deleted in the same
// transaction: so never twice, whatever is cut short, and whichever tab makes it.  Its key isn't among sync's own ("sync:"):
// "Reset sync on this browser" leaves it, and the next connection makes it.
import type { Entry, Version, Workspace } from "./api";
import type { Outcome, SyncEntry, SyncOp } from "./sync-reduce";
import { inTx, req } from "./db";
import { MAX_NAME, MAX_PATH, TRASH, join, nameOf, parentOf, splitExt, within } from "./paths";

type Kept = { at: string; bytes: Uint8Array };
const KEPT = "conflictText:";
/** The text of a write whose verdict comes later in the same pull. */
const MAYBE = "conflictMaybe:";
/** A namespace's first dseq whose writes count: those before it were this device's before its first sync there (after a
 * reset, which reads the log again from its start), and what came of them was settled then. */
export const noCopyFrom = (ns: string) => `sync:${ns}:nocopyFrom`;
/** At most so many tries for a free name, in one folder. */
const TRIES = 50;
/** An extension longer than this is a part of the name, cut as the rest is. */
const EXT = 20;

/** This device's writes in a page that did nothing, their text not the file's: kept.  Before the page's view is applied.
 * `rest`: the pull's ops after this page.  Its records are confirmed by now, all of them, so nothing else keeps their texts
 * from this page's view: those of this device's writes are set aside until the page with their verdict. */
export async function noteNoCopy(tx: IDBTransaction, ns: string, store: { byId(id: string): Promise<SyncEntry | undefined>; gone(id: string): Promise<string | undefined> }, device: string, taken: SyncOp[], outcomes: Outcome[], rest: SyncOp[]) {
  const meta = tx.objectStore("meta"), mine = (o: SyncOp) => o.device === device && o.op === "write" && o.kind === "file" && !!o.fid && !!o.sha256;
  let from: number | undefined;
  for (const [i, o] of taken.entries()) {
    if (!mine(o) || !o.fid || !o.sha256) continue;
    const id = `${o.fid}:${o.sha256}`, aside = (await req(meta.get(MAYBE + id))) as Uint8Array | undefined;
    if (aside && !rest.some((x) => x.fid === o.fid && x.sha256 === o.sha256)) meta.delete(MAYBE + id);
    if (outcomes[i]?.skipped === undefined) continue;
    from ??= ((await req(meta.get(noCopyFrom(ns)))) as number | undefined) ?? 0;
    if (o.dseq < from) continue;
    const there = await store.byId(o.fid);
    if (there?.sha256 === o.sha256) continue;
    const at = there?.path ?? (await store.gone(o.fid)) ?? o.path, bytes = aside ?? (await bytesOf(tx, o.fid, o.sha256));
    if (bytes) meta.put({ at, bytes } satisfies Kept, KEPT + id);
    else console.warn("sync: a conflict's text is no longer here:", at);
  }
  for (const o of rest) {
    if (!mine(o) || (await req(meta.getKey(`${MAYBE}${o.fid}:${o.sha256}`))) !== undefined) continue;
    const bytes = await bytesOf(tx, o.fid!, o.sha256!);
    if (bytes) meta.put(bytes, `${MAYBE}${o.fid}:${o.sha256}`);
  }
}
/** The text: the file's present bytes, or one of its versions. */
async function bytesOf(tx: IDBTransaction, fid: string, sha256: string): Promise<Uint8Array | undefined> {
  const e = (await req(tx.objectStore("entries").index("byIdent").get(fid))) as Entry | undefined;
  if (e && !e.remote && e.sha256 === sha256) {
    const b = (await req(tx.objectStore("fileBytes").get(fid))) as Uint8Array | undefined;
    if (b) return b;
  }
  const vs = (await req(tx.objectStore("versions").index("byFile").getAll(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity])))) as Version[];
  const v = vs.findLast((x) => x.sha256 === sha256);
  return v ? ((await req(tx.objectStore("versionBytes").get(v.id!))) as Uint8Array | undefined) : undefined;
}

/** The names to try for a copy of what was at `at`, folder by folder: its own, then each above it where a name of use fits. */
export function* copyFolders(at: string, device: string): Generator<string[]> {
  const name = nameOf(at);
  let [stem, ext] = splitExt(name);
  if (ext.length > EXT) [stem, ext] = [name, ""];
  const tag = ` (conflict, ${device.slice(0, 8)})`;
  // (from Trash: a copy is made in place)
  let folder = within(at, TRASH) ? "/" : parentOf(at);
  for (;;) {
    // (room for " (50)" too)
    const room = Math.min(MAX_NAME, MAX_PATH - (folder === "/" ? 1 : folder.length + 1)) - tag.length - ext.length - 5;
    if (room >= Math.min(8, stem.length)) {
      let s = stem.slice(0, room);
      if (/[\ud800-\udbff]$/.test(s)) s = s.slice(0, -1);
      s = s.trim() || "file";
      yield Array.from({ length: TRIES }, (_, k) => join(folder, `${s}${tag}${k ? ` (${k + 1})` : ""}${ext}`));
    }
    if (folder === "/") return;
    folder = parentOf(folder);
  }
}

/** The texts kept, each made a file.  True: some can't be made yet (no room), and are for a later try. */
export async function makeNoCopies(w: Workspace): Promise<boolean> {
  const keys = (await inTx(w.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").getAllKeys(IDBKeyRange.bound(KEPT, KEPT + "\uffff"))))) as string[];
  let left = false;
  for (const key of keys) {
    try {
      const x = (await inTx(w.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(key)))) as Kept | undefined;
      if (x) await makeOne(w, key, x);
    } catch (e) {
      console.warn("sync: a conflict's text couldn't be made a file yet:", e);
      left = true;
      // (the whole workspace is full: so for the next one too.  Another may be small enough, or in a folder with room)
      const { code, folderFull } = e as { code?: string; folderFull?: string };
      if (code === "limit" && folderFull === undefined) break;
    }
  }
  return left;
}
async function makeOne(w: Workspace, key: string, x: Kept) {
  let last: unknown;
  for (const names of copyFolders(x.at, w.device)) for (const p of names) {
    if (await w.stat(p)) continue;
    try {
      await w.createKept(p, x.bytes, key);
      return;
    } catch (err) {
      const { code, folderFull } = err as { code?: string; folderFull?: string };
      last = err;
      if (code === "exists") continue;
      // (that folder is full, or no folder now: the next one up)
      if (folderFull !== undefined || code === "invalid" || code === "missing") break;
      throw err;
    }
  }
  throw last ?? new Error("no name for it is free");
}
