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
import type { Outcome, SyncOp } from "./sync-reduce";
import type { Store } from "./sync-overlay";
import { inTx, req } from "./db";
import { entriesOf } from "./sync-rewrite";
import { sha256Hex } from "../../src/runtime/sha256";
import { MAX_NAME, MAX_PATH, TRASH, join, nameOf, parentOf, splitExt, within } from "./paths";

type Kept = { at: string; bytes: Uint8Array };
const KEPT = "conflictText:";
/** A namespace's first dseq whose writes count: those before it were this device's before its first sync there (after a
 * reset, which reads the log again from its start), and what came of them was settled then. */
export const noCopyFrom = (ns: string) => `sync:${ns}:nocopyFrom`;
/** An extension longer than this is a part of the name, cut as the rest is. */
const EXT = 20;

/** The copies made of this device's texts there, not known to be here yet: what is in them (a namespace's, the newest). */
const copiesKey = (ns: string) => `sync:${ns}:copies`;
const COPIES = 1000;
type Copy = { id: string; fid: string; sha256: string; at: string };

/** This device's writes in a page that did nothing, their text not the file's: kept.  So too one whose copy was deleted for good
 * by a device that hadn't read of it, this one say, before it was here: it is nowhere here.  Before the page's view is applied.  (Until
 * the page with its verdict, a write is an intent here, and its bytes stay: sync-confirmed.ts comingAfter.) */
export async function noteNoCopy(tx: IDBTransaction, ns: string, store: Store, device: string, taken: SyncOp[], outcomes: Outcome[]) {
  const meta = tx.objectStore("meta");
  let from: number | undefined;
  const keep = async (at: string, fid: string, sha256: string) => {
    const bytes = await bytesOf(tx, fid, sha256);
    if (bytes) meta.put({ at, bytes } satisfies Kept, `${KEPT}${fid}:${sha256}`);
    else console.warn("sync: a conflict's text is no longer here:", at);
  };
  const copies = ((await req(meta.get(copiesKey(ns)))) as Copy[] | undefined) ?? [], left: Copy[] = [];
  for (const c of copies) {
    const e = (await req(tx.objectStore("entries").index("byIdent").get(c.id))) as Entry | undefined;
    if (e && !e.remote) continue;
    if ((await store.gone(c.id)) === undefined) left.push(c);
    // (one listed here is kept as any other file: sync-confirmed.ts keepOvertaken)
    else if (!e && (await store.goneUnread?.(c.id)) !== undefined) await keep(c.at, c.fid, c.sha256);
  }
  const made: Copy[] = [];
  for (const [i, o] of taken.entries()) {
    if (o.device !== device || o.op !== "write" || o.kind !== "file" || !o.fid || !o.sha256) continue;
    const copy = outcomes[i]?.holder;
    if (outcomes[i]?.skipped === undefined && (copy === undefined || copy === o.fid)) continue;
    if (copy !== undefined && (await store.goneUnread?.(copy)) === undefined) {
      if ((await store.gone(copy)) === undefined) made.push({ id: copy, fid: o.fid, sha256: o.sha256, at: (await store.byId(copy))?.path ?? o.path });
      continue;
    }
    from ??= ((await req(meta.get(noCopyFrom(ns)))) as number | undefined) ?? 0;
    if (o.dseq < from) continue;
    const there = await store.byId(o.fid);
    if (there?.sha256 === o.sha256) continue;
    await keep(there?.path ?? (await store.gone(o.fid)) ?? o.path, o.fid, o.sha256);
  }
  if (made.length || left.length !== copies.length) meta.put([...left, ...made].slice(-COPIES), copiesKey(ns));
}
/** The text: the file's present bytes, or one of its versions. */
async function bytesOf(tx: IDBTransaction, fid: string, sha256: string): Promise<Uint8Array | undefined> {
  const e = (await req(tx.objectStore("entries").index("byIdent").get(fid))) as Entry | undefined;
  if (e && (e.remote || e.sha256 === sha256)) {
    // (of a file listed with another text, not downloaded yet: what is here is still the one before)
    const b = (await req(tx.objectStore("fileBytes").get(fid))) as Uint8Array | undefined;
    if (b && (!e.remote || sha256Hex(b) === sha256)) return b;
  }
  const vs = (await req(tx.objectStore("versions").index("byFile").getAll(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity])))) as Version[];
  const v = vs.findLast((x) => x.sha256 === sha256);
  return v ? ((await req(tx.objectStore("versionBytes").get(v.id!))) as Uint8Array | undefined) : undefined;
}

/** The names for a copy of what was at `at`, folder by folder: its own, then each above it where a name of use fits.  In each,
 * the k-th name, from 1. */
export function* copyFolders(at: string, device: string): Generator<{ folder: string; name: (k: number) => string }> {
  const name = nameOf(at);
  let [stem, ext] = splitExt(name);
  if (ext.length > EXT) [stem, ext] = [name, ""];
  const tag = ` (conflict, ${device.slice(0, 8)})`;
  // (from Trash: a copy is made in place)
  let folder = within(at, TRASH) ? "/" : parentOf(at);
  for (;;) {
    const here = folder, room = Math.min(MAX_NAME, MAX_PATH - (here === "/" ? 1 : here.length + 1)) - tag.length - ext.length;
    // (room for " (9999)" too)
    if (room - 7 >= Math.min(8, stem.length)) yield {
      folder: here,
      name: (k) => {
        const n = k > 1 ? ` (${k})` : "";
        let s = stem.slice(0, room - Math.max(5, n.length));
        if (/[\ud800-\udbff]$/.test(s)) s = s.slice(0, -1);
        return join(here, `${s.trim() || "file"}${tag}${n}${ext}`);
      },
    };
    if (here === "/") return;
    folder = parentOf(here);
  }
}
/** The first k whose name is free, near enough: twice as far each time until one is, then the gap halved.  So any number of
 * copies of one name is made, each by a few looks. */
async function freeFrom(taken: (k: number) => Promise<boolean>): Promise<number> {
  let hi = 1, lo = 0;
  while (await taken(hi)) [lo, hi] = [hi, hi * 2];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (await taken(mid)) lo = mid;
    else hi = mid;
  }
  return hi;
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
      // (the whole workspace is full, no room for one file anywhere: so for the next one too)
      const { code, current } = e as { code?: string; current?: { folderFull?: string } };
      if (code === "limit" && current?.folderFull === undefined) break;
    }
  }
  return left;
}
/** Where the file it was a text of is now (it, or its folder, renamed since); not in Trash. */
async function placeNow(w: Workspace, key: string): Promise<string | undefined> {
  const fid = key.slice(KEPT.length, key.lastIndexOf(":"));
  const e = await inTx(w.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).byIdent(fid));
  return e && !within(e.path, TRASH) ? e.path : undefined;
}
async function makeOne(w: Workspace, key: string, x: Kept) {
  let last: unknown;
  for (const { folder, name } of copyFolders((await placeNow(w, key)) ?? x.at, w.device)) {
    // (a name refused though nothing is at it exactly (one that looks the same is there, or another tab took it since the
    // look) counts as taken from then on)
    const refused = new Set<number>();
    for (let tries = 0; tries < 50; tries++) {
      const k = await freeFrom(async (n) => refused.has(n) || !!(await w.stat(name(n))));
      try {
        await w.createKept(name(k), x.bytes, key);
        return;
      } catch (err) {
        last = err;
        const { code, current } = err as { code?: string; current?: { folderFull?: string } };
        if (code === "exists") {
          refused.add(k);
          continue;
        }
        // (that folder is full, or no folder now: the next one up.  So too with no room for that folder made again and the
        // file in it: the file alone may fit further up)
        if (code === "invalid" || code === "missing" || (code === "limit" && (current?.folderFull !== undefined || (folder !== "/" && !(await w.stat(folder)))))) break;
        throw err;
      }
    }
  }
  throw last ?? new Error("no name for it is free");
}
