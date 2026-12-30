// The first visit's notebook (Welcome, or Sage on a Sage link) kept off sync while nobody has changed it (#22823): each
// new browser makes its own, so uploading it as it is gave the account one more Welcome for every browser that turned
// sync on.  It stays an ordinary notebook of this browser, listed and open as before; the account just isn't told of it.
//
// - Which: decided when a namespace's first sync begins (capture's `start`, sync-adopt.ts), from what is stored, never
//   from a flag: the record is exactly what Sagebrush made (its texts by their digest, MADE; no output, no other field),
//   its history is that one version, and nothing was done to it in the op log but making it.  Any doubt (another text, a
//   run, a read that fails) and it is the person's: adopted as every other entry is.
// - The list of them is `meta`'s KEPT (sync-kept-list.ts); the capture leaves them out, the view places one beside a confirmed entry of its
//   name as if its create were waiting (sync-view.ts), and DocSync neither pulls nor sends their contents (doc-sync.ts).
// - The first change ends it: a save (any tab's: every tab's owner watches, watchKept, and looks at the stored content
//   after each and when it starts, which covers those made while none ran), or any op of this browser's on it
//   (Workspace.log).  Both take it off the list and log its `create`, in one transaction, so it goes up from there as a
//   new notebook does, whichever tab holds the connection.
// - One in Trash (alone or in a folder: a tab of an older build put it there, which knows no such list) stays on the list
//   wherever it is: nothing is made up for the account, which never had it.  Emptied from Trash, it is gone; brought back
//   to where it was, it is as before; brought back anywhere else, its `create` is logged there.
// - What is done to one while it is on the list never puts it in a journal, the first sync's or a rebuild's (keptOut):
//   the account would list a notebook whose contents are held here.  Nothing is lost by that: whatever lets it go logs
//   its `create` after, as it then is.
import type { Entry, Op, Workspace } from "./api";
import { inTx, req } from "./db";
import { entriesOf } from "./sync-rewrite";
import { genKey, genPrefix } from "./sync-confirmed";
import { keptIn, putKept } from "./sync-kept-list";
import { TRASH, nameOf, parentOf, splitExt, within } from "./paths";
import { IdbStore, bytesHash, openHistoryDb } from "../notebook/stores.js";
import { readCursor, readSync } from "../notebook/journal-rows.js";

/** What a first visit makes, by its name: its language, and the SHA-256 of its cells' types and texts (madeDigest;
 * web/examples/test-examples-welcome.mjs holds them to the corpus). */
export const MADE: Readonly<Record<string, { mode: string; sha256: string }>> = {
  Welcome: { mode: "python", sha256: "263ed74e478f3b43e47e15c70208a9c34979c715741088aa435555f088bf436d" },
  Sage: { mode: "sage", sha256: "5f0ac54d3df79634f82492b22a31f7c4e272c20623d120f74302e41d1a0ab7c8" },
};
type Cell = { type?: string; code?: string };
export const madeDigest = (cells: Cell[]): Promise<string> => bytesHash(new TextEncoder().encode(JSON.stringify(cells.map((c) => [c.type ?? "code", c.code ?? ""]))));

export const keptNow = (w: Workspace): Promise<string[]> => inTx(w.ws, "meta", "readonly", (tx) => keptIn(tx.objectStore("meta")));
/** Those of them namespace `ns`'s account hasn't been told of, in a transaction with KEPT_OUT: what its captures leave out,
 * and whose contents aren't sent.  A tab of an older build, which knows no such list, may have captured one that it
 * touched: then the account's journal, the outbox or the confirmed index has it, and it syncs there as any other. */
export const KEPT_OUT = ["meta", "adoptJournal", "outbox", "syncIndex"];
export async function keptOut(tx: IDBTransaction, ns: string): Promise<Set<string>> {
  const meta = tx.objectStore("meta"), out = new Set(await keptIn(meta));
  if (!out.size) return out;
  const jp = (await req(meta.get(`sync:${ns}:journal`))) as string | undefined;
  const gp = genPrefix(ns, ((await req(meta.get(genKey(ns)))) as number | undefined) ?? 0);
  for (const ref of [...out]) {
    const [journal, recs, row] = await Promise.all([
      jp === undefined ? undefined : req(tx.objectStore("adoptJournal").getKey([jp, ref])),
      req(tx.objectStore("outbox").index("byIdent").getAll([ns, ref])),
      req(tx.objectStore("syncIndex").get([gp, ref])),
    ]) as [IDBValidKey | undefined, { op: { op: string } }[], { gone?: true } | undefined];
    if (journal !== undefined || recs.some((r) => r.op.op === "adopt" || r.op.op === "create") || (row && !row.gone)) out.delete(ref);
  }
  return out;
}

/** Whether notebook `id`'s contents stay off the account at `ns`: kept so (above), or deleted for good, by the account's
 * list as this browser has read it.  An end-to-end encrypted account's server can't read that list, so it takes and serves
 * a deleted notebook's document as any other: a browser that was offline then may still send it, once, before it reads
 * that it is gone, and no other asks for it. (One this browser is making or bringing back is not gone.) */
export async function offAccount(tx: IDBTransaction, ns: string, id: string): Promise<boolean> {
  if ((await keptOut(tx, ns)).has(id)) return true;
  const gp = genPrefix(ns, ((await req(tx.objectStore("meta").get(genKey(ns)))) as number | undefined) ?? 0);
  if (!((await req(tx.objectStore("syncIndex").get([gp, id]))) as { gone?: true } | undefined)?.gone) return false;
  const recs = (await req(tx.objectStore("outbox").index("byIdent").getAll([ns, id]))) as { op: { op: string } }[];
  return !recs.some((r) => ["adopt", "create", "restore", "duplicate"].includes(r.op.op));
}

// (the fields a notebook's record, and a cell of it, have before anyone does anything: another one is a change)
const RECORD = new Set(["id", "name", "mode", "cells", "rev", "updated", "historyAutosaveId", "j", "hash", "unjournaled", "at", "from", "proof"]);
const CELL = new Set(["id", "type", "code", "outputs", "n"]);
// (its name, or the same with the number sync's view gave the file: the page may not have retitled it yet, or not again)
const titled = (name: unknown, made: string) => typeof name === "string" && name.replace(/( \(\d+\))+$/, "") === made;
const only = (o: object, keys: Set<string>) => Object.keys(o).every((k) => keys.has(k));

/** The name a notebook at `e` was made with, if that is where it was made, or where sync's view then put it (`name (k)`,
 * marked so); undefined anywhere else: a person moved it. */
export function keptAt(e: Entry): string | undefined {
  const made = splitExt(nameOf(e.path))[0].replace(/( \(\d+\))+$/, "");
  return Object.hasOwn(MADE, made) && (e.path === `/${made}.ipynb` || (parentOf(e.path) === "/" && e.renamed?.to === e.path)) ? made : undefined;
}

/** Whether `doc` holds exactly the cells `want` names, none ever run. */
async function cellsAsMade(doc: { mode?: string; cells?: unknown } | undefined, want: { mode: string; sha256: string }): Promise<boolean> {
  if (!doc || doc.mode !== want.mode || !Array.isArray(doc.cells)) return false;
  let n = 0;
  const ids = new Set<unknown>();
  for (const c of doc.cells) {
    if (typeof c?.id !== "string" || !c.id || ids.has(c.id) || typeof c.code !== "string") return false;
    ids.add(c.id);
    if (!only(c, CELL) || (c.outputs !== undefined && !(Array.isArray(c.outputs) && c.outputs.length === 0))) return false;
    if (c.type === undefined) n++;
    // (its number as shown, given at the first save: its place among the code cells)
    if (c.n !== undefined && (c.type !== undefined || String(c.n) !== String(n))) return false;
  }
  return (await madeDigest(doc.cells)) === want.sha256;
}
/** Whether the notebook at `e` is stored exactly as a first visit made it: its record and its history.  `first`: and its
 * contents were never sent from here, nor received (before a reset of this browser's sync, say: the account may have it). */
async function asMade(w: Workspace, e: Entry | undefined, first = false): Promise<boolean> {
  if (!w.main || e?.kind !== "notebook" || !e.ref || e.trashed || e.remote || e.missing) return false;
  const made = keptAt(e);
  if (!made) return false;
  const want = MADE[made];
  const [rec, waiting] = await inTx(w.main, ["notebooks", "pendingHistory"], "readonly", (tx) => Promise.all([
    req(tx.objectStore("notebooks").get(e.ref!)),
    req(tx.objectStore("pendingHistory").getAll(IDBKeyRange.bound([e.ref!], [e.ref!, []]))),
  ])) as [Record<string, any> | undefined, { base?: any; doc?: any }[]];
  if (!rec || !only(rec, RECORD) || rec.id !== e.ref || !titled(rec.name, made) || !(await cellsAsMade(rec, want))) return false;
  // (a save whose version is still to be made, as the page's own first one is for a moment: of these same cells)
  for (const p of waiting) if (!(await cellsAsMade(p.base, want)) || !(await cellsAsMade(p.doc, want))) return false;
  // (its history: the version it was made with, and, once notebooks' contents sync here, the synced history's root; an
  // edit taken back, or a run, left more)
  const hdb = await openHistoryDb();
  try {
    const [own, synced, { slot, wire }, { cursor }] = await inTx(hdb, "history", "readonly", (tx) => {
      const st = tx.objectStore("history"), count = (a: string, b: string) => req(st.count(IDBKeyRange.bound([a, ""], [b, "\uffff"])));
      return Promise.all([count(e.ref!, e.ref!), count(e.ref! + ":s", e.ref! + ":s\uffff"), readSync(st, e.ref!), readCursor(st, e.ref!)]);
    }) as [number, number, { slot: any; wire: unknown }, { cursor: unknown }];
    // (the page's own first save may come after sync is turned on and before this look, and make that root: it is this
    // browser's alone while its first client has claimed nothing, which comes before any send, nothing was pulled, and
    // it goes as no other document (one that synced before: rows.js goesAs))
    const here = !synced || (slot?.gen === 1 && slot.claimed === null && cursor === null && !wire);
    return own <= 1 && synced <= 1 && own + synced > 0 && (!first || here);
  } finally { hdb.close(); }
}

/** (My files' question, my-files.ts) The same: nobody has done anything to it. */
export const untouched = (w: Workspace, e: Entry): Promise<boolean> => asMade(w, e);

const entryOf = (w: Workspace, ref: string) => inTx(w.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).byIdent(ref));
/** Lets a kept notebook sync unless it is still as it was made, or in Trash: a read that fails lets it too. */
async function recheck(w: Workspace, ref: string): Promise<void> {
  try {
    const e = await entryOf(w, ref);
    if ((e && within(e.path, TRASH)) || (await asMade(w, e))) return;
  } catch (e) {
    console.warn("sync: the first visit's notebook not read, so it syncs as any other:", e);
  }
  await w.releaseKept(ref);
}

/** What a namespace's first sync may keep back beside those kept until now: those `found` to be as a first visit made
 * them, with the latest op looked at.  None once another namespace of this browser's has synced: it may be there.
 * Those kept until now and changed since are let go first, their create logged for every namespace of this browser's
 * (one that couldn't be stays listed, for watchKept to try again). */
type Picked = { found: string[]; upTo: number };
export async function pickKept(w: Workspace): Promise<Picked> {
  try {
    const { list, before } = await inTx(w.ws, "meta", "readonly", async (tx) => {
      const meta = tx.objectStore("meta");
      const keys = (await req(meta.getAllKeys(IDBKeyRange.bound("sync:", "sync;", false, true)))) as string[];
      return { list: await keptIn(meta), before: keys.some((k) => k.endsWith(":scanned")) };
    });
    for (const ref of list) await recheck(w, ref);
    const found: string[] = [];
    for (const name of before ? [] : Object.keys(MADE)) {
      const e = await w.stat(`/${name}.ipynb`);
      if (e?.ref && !list.includes(e.ref) && (await asMade(w, e, true))) found.push(e.ref);
    }
    // (moved, put in Trash and back, …: any op of this browser's on it but the one that made it)
    // (those up to the latest now, however many are logged meanwhile: keepPicked looks at the later ones, once)
    const made = new Map<string, number>(), upTo = found.length ? await w.lastSeq() : 0;
    for (let at = 0, page: Op[]; at < upTo && (page = await w.opsPage(at, 500)).length; at = page[page.length - 1].seq!)
      for (const o of page) if (o.seq! <= upTo && o.ref && found.includes(o.ref) && o.origin !== "server") made.set(o.ref, (made.get(o.ref) ?? 0) + (o.op === "adopt" ? 1 : 2));
    return { found: found.filter((r) => made.get(r) === 1), upTo };
  } catch (e) {
    console.warn("sync: the first visit's notebook not read, so it syncs as any other:", e);
    return { found: [], upTo: 0 };
  }
}
/** `p` added to the list, in capture's `start` transaction (with meta and ops): less those an op of this browser's was made
 * on since they were looked at. */
export async function keepPicked(tx: IDBTransaction, p: Picked): Promise<void> {
  const meta = tx.objectStore("meta"), still = await keptIn(meta);
  const since = p.found.length ? ((await req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(p.upTo, true)))) as Op[]) : [];
  putKept(meta, [...still, ...p.found.filter((r) => !since.some((o) => o.ref === r && o.origin !== "server"))]);
}

// (a browser without BroadcastChannel: this tab's own watches are told, as the workspace's changes are)
const channelOf = (w: Workspace) => (typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-first-visit:" + w.ws.name) : null);
const here = new WeakMap<Workspace, Set<() => void>>();
/** Every tab's watch told to look at the list, and each one on it, again (by the connection's holder, once its capture
 * has ended). */
export function tellKept(w: Workspace) {
  const ch = channelOf(w);
  if (!ch) return here.get(w)?.forEach((f) => f());
  ch.postMessage(1);
  ch.close();
}

/** How long a release that failed (the workspace busy) waits to be tried again. */
const AGAIN_MS = 5000;
/** Looks at each kept notebook now and after every save of it and op on it, in any tab, and lets it sync once it isn't as it was made,
 * or can't be read.  Every tab watches, whichever holds sync's connection: that may be an older build's, which knows
 * nothing of the list and only sends the `create` logged (once: releaseKept takes it off the list with it).
 * `released`: told when one no longer is on the list, whoever took it off; `waiting`: how many should sync and couldn't
 * be let yet.  Returns how to stop. */
export function watchKept(w: Workspace, released: (ref: string) => void, waiting: (n: number) => void): () => void {
  const subs = new Map<string, { off: () => void; at?: string }>(), failed = new Map<string, ReturnType<typeof setTimeout>>();
  let over = false;
  // (`f` for `what`, tried again until it works; subscribed before the first look, so a save made meanwhile is seen by
  // one or the other)
  const attempt = async (what: string, f: () => Promise<void>): Promise<void> => {
    if (over || w.closed) return;
    clearTimeout(failed.get(what));
    let again = false;
    try { await f(); } catch (e) {
      console.warn("sync: the first visit's notebook, tried again shortly:", e);
      again = true;
    }
    if (over) return;
    clearTimeout(failed.get(what));
    if (again) failed.set(what, setTimeout(() => void attempt(what, f), AGAIN_MS));
    else failed.delete(what);
    waiting(failed.size);
  };
  const look = (ref: string) => attempt(ref, async () => {
    if (subs.has(ref)) await recheck(w, ref);
  });
  const list = (again: (ref: string) => boolean) => attempt("", async () => {
    const refs = await keptNow(w), at = new Map<string, string | undefined>();
    // (one that can't be read is looked at, which lets it go)
    for (const ref of refs) at.set(ref, await entryOf(w, ref).then((e) => e?.path, () => ""));
    if (over) return;
    for (const [ref, s] of [...subs]) if (!refs.includes(ref)) {
      s.off();
      subs.delete(ref);
      released(ref);
    }
    for (const ref of refs) {
      const had = subs.get(ref), s = had ?? { off: new IdbStore(w.main!, ref).subscribe(() => void look(ref)) }, was = s.at;
      subs.set(ref, s);
      s.at = at.get(ref);
      // (elsewhere now, by no op on it: its folder was moved, or taken out of Trash)
      if (!had || s.at !== was || again(ref)) void look(ref);
    }
  });
  // (an op on one that left it on the list: an older build's tab renamed it, or put it in Trash)
  const unwatch = w.watch((c) => void list((ref) => c.ops.some((o) => o.ref === ref && o.origin !== "server"))), ch = channelOf(w), all = () => void list(() => true);
  if (ch) ch.onmessage = all;
  else here.set(w, (here.get(w) ?? new Set()).add(all));
  void list(() => false);
  return () => {
    over = true;
    unwatch();
    ch?.close();
    here.get(w)?.delete(all);
    for (const t of failed.values()) clearTimeout(t);
    for (const s of subs.values()) s.off();
  };
}
