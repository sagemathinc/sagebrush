// The first visit's notebook (Welcome, or Sage on a Sage link) kept off sync while nobody has changed it (#22823): each
// new browser makes its own, so uploading it as it is gave the account one more Welcome for every browser that turned
// sync on.  It stays an ordinary notebook of this browser, listed and open as before; the account just isn't told of it.
//
// - Which: decided when a namespace's first sync begins (capture's `start`, sync-adopt.ts), from what is stored, never
//   from a flag: the record is exactly what Sagebrush made (its texts by their digest, MADE; no output, no other field),
//   its history is that one version, and nothing was done to it in the op log but making it.  Any doubt (another text, a
//   run, a read that fails) and it is the person's: adopted as every other entry is.
// - The list of them is `meta`'s KEPT; the capture leaves them out, the view places one beside a confirmed entry of its
//   name as if its create were waiting (sync-view.ts), and DocSync neither pulls nor sends their contents (doc-sync.ts).
// - The first change ends it: a save (any tab's: watchKept looks at the stored content again after each, and at every
//   connection, which covers those made while no client ran), or any op of this browser's on it (Workspace.log).  Both
//   take it off the list and log its `create`, in one transaction, so it goes up from there as a new notebook does.
import type { Entry, Op, Workspace } from "./api";
import { inTx, req } from "./db";
import { entriesOf } from "./sync-rewrite";
import { nameOf, splitExt } from "./paths";
import { IdbStore, bytesHash, openHistoryDb } from "../notebook/stores.js";

const KEPT = "firstVisit:kept";
/** What a first visit makes, by its name: its language, and the SHA-256 of its cells' types and texts (madeDigest;
 * web/examples/test-examples-welcome.mjs holds them to the corpus). */
export const MADE: Readonly<Record<string, { mode: string; sha256: string }>> = {
  Welcome: { mode: "python", sha256: "263ed74e478f3b43e47e15c70208a9c34979c715741088aa435555f088bf436d" },
  Sage: { mode: "sage", sha256: "5f0ac54d3df79634f82492b22a31f7c4e272c20623d120f74302e41d1a0ab7c8" },
};
type Cell = { type?: string; code?: string };
export const madeDigest = (cells: Cell[]): Promise<string> => bytesHash(new TextEncoder().encode(JSON.stringify(cells.map((c) => [c.type ?? "code", c.code ?? ""]))));

/** The notebooks kept off sync, in a transaction with `meta`. */
export const keptIn = async (meta: IDBObjectStore): Promise<string[]> => ((await req(meta.get(KEPT))) as string[] | undefined) ?? [];
export const keptNow = (w: Workspace): Promise<string[]> => inTx(w.ws, "meta", "readonly", (tx) => keptIn(tx.objectStore("meta")));
export const putKept = (meta: IDBObjectStore, refs: string[]) => { if (refs.length) meta.put(refs, KEPT); else meta.delete(KEPT); };

// (the fields a notebook's record, and a cell of it, have before anyone does anything: another one is a change)
const RECORD = new Set(["id", "name", "mode", "cells", "rev", "updated", "historyAutosaveId", "j", "hash", "unjournaled", "at", "from", "proof"]);
const CELL = new Set(["id", "type", "code", "outputs", "n"]);
const only = (o: object, keys: Set<string>) => Object.keys(o).every((k) => keys.has(k));

/** The name a kept notebook was made with, from where it is: sync's view may have put it at `name (k)` (a person's own
 * rename takes it off the list). */
export const madeName = (path: string) => splitExt(nameOf(path))[0].replace(/( \(\d+\))+$/, "");

/** Whether `doc` holds exactly the cells `want` names, none ever run. */
async function cellsAsMade(doc: { mode?: string; cells?: unknown } | undefined, want: { mode: string; sha256: string }): Promise<boolean> {
  if (!doc || doc.mode !== want.mode || !Array.isArray(doc.cells)) return false;
  let n = 0;
  for (const c of doc.cells) {
    if (!only(c, CELL) || (c.outputs !== undefined && !(Array.isArray(c.outputs) && c.outputs.length === 0))) return false;
    if (c.type === undefined) n++;
    // (its number as shown, given at the first save: its place among the code cells)
    if (c.n !== undefined && (c.type !== undefined || String(c.n) !== String(n))) return false;
  }
  return (await madeDigest(doc.cells)) === want.sha256;
}
/** Whether the notebook at `e` is stored exactly as a first visit made it: its record and its history.  `first`: and its
 * contents never began to sync here (before a reset of this browser's sync, say: the account may have it). */
async function asMade(w: Workspace, e: Entry | undefined, first = false): Promise<boolean> {
  if (!w.main || e?.kind !== "notebook" || !e.ref || e.trashed || e.remote || e.missing) return false;
  const base = splitExt(nameOf(e.path))[0], made = first ? base : madeName(e.path);
  const want = Object.hasOwn(MADE, made) ? MADE[made] : undefined;
  if (!want || e.path !== `/${base}.ipynb`) return false;
  const [rec, waiting] = await inTx(w.main, ["notebooks", "pendingHistory"], "readonly", (tx) => Promise.all([
    req(tx.objectStore("notebooks").get(e.ref!)),
    req(tx.objectStore("pendingHistory").getAll(IDBKeyRange.bound([e.ref!], [e.ref!, []]))),
  ])) as [Record<string, any> | undefined, { base?: any; doc?: any }[]];
  if (!rec || !only(rec, RECORD) || ![made, base, e.renamed && splitExt(nameOf(e.renamed.to))[0]].includes(rec.name) || !(await cellsAsMade(rec, want))) return false;
  // (a save whose version is still to be made, as the page's own first one is for a moment: of these same cells)
  for (const p of waiting) if (!(await cellsAsMade(p.base, want)) || !(await cellsAsMade(p.doc, want))) return false;
  // (its history: the version it was made with, and, once notebooks' contents sync here, the synced history's root; an
  // edit taken back, or a run, left more)
  const hdb = await openHistoryDb();
  try {
    const [own, synced] = await inTx(hdb, "history", "readonly", (tx) => {
      const st = tx.objectStore("history"), count = (a: string, b: string) => req(st.count(IDBKeyRange.bound([a, ""], [b, "\uffff"])));
      return Promise.all([count(e.ref!, e.ref!), count(e.ref! + ":s", e.ref! + ":s\uffff")]);
    }) as [number, number];
    return own <= 1 && synced <= (first ? 0 : 1) && own + synced > 0;
  } finally { hdb.close(); }
}

const entryNow = (w: Workspace, ref: string) => inTx(w.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).byIdent(ref));

/** What a namespace's first sync may keep back: those kept until now, and those `found` to be as a first visit made
 * them, with the latest op looked at.  None found once another namespace of this browser's has synced: it may be there. */
type Picked = { known: string[]; found: string[]; upTo: number };
export async function pickKept(w: Workspace): Promise<Picked> {
  const { list, before } = await inTx(w.ws, "meta", "readonly", async (tx) => {
    const meta = tx.objectStore("meta");
    const keys = (await req(meta.getAllKeys(IDBKeyRange.bound("sync:", "sync;", false, true)))) as string[];
    return { list: await keptIn(meta), before: keys.some((k) => k.endsWith(":scanned")) };
  });
  // (one kept until now and changed since: its create logged first, for every namespace of this browser's)
  const known: string[] = [];
  for (const ref of list) {
    if (await asMade(w, await entryNow(w, ref))) known.push(ref);
    else await w.releaseKept(ref);
  }
  try {
    let upTo = 0;
    const found: string[] = [];
    for (const name of before ? [] : Object.keys(MADE)) {
      const e = await w.stat(`/${name}.ipynb`);
      if (e?.ref && !known.includes(e.ref) && (await asMade(w, e, true))) found.push(e.ref);
    }
    // (moved, put in Trash and back, …: any op of this browser's on it but the one that made it)
    const made = new Map<string, number>();
    for (let page: Op[]; found.length && (page = await w.opsPage(upTo, 500)).length; upTo = page[page.length - 1].seq!)
      for (const o of page) if (o.ref && found.includes(o.ref) && o.origin !== "server") made.set(o.ref, (made.get(o.ref) ?? 0) + (o.op === "adopt" ? 1 : 2));
    return { known, found: found.filter((r) => made.get(r) === 1), upTo };
  } catch (e) {
    console.warn("sync: the first visit's notebook not read, so it syncs as any other:", e);
    return { known, found: [], upTo: 0 };
  }
}
/** The list `p` makes, in capture's `start` transaction (with meta and ops): less those an op of this browser's was made
 * on since they were looked at. */
export async function keepPicked(tx: IDBTransaction, p: Picked): Promise<void> {
  const meta = tx.objectStore("meta"), still = await keptIn(meta);
  const since = p.found.length ? ((await req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(p.upTo, true)))) as Op[]) : [];
  putKept(meta, [...p.known.filter((r) => still.includes(r)), ...p.found.filter((r) => !since.some((o) => o.ref === r && o.origin !== "server"))]);
}

/** How long a look that failed (the workspace busy) waits to be made again. */
const AGAIN_MS = 5000;
/** Looks at each kept notebook now and after every save of it, in any tab, and lets it sync once it isn't as it was made
 * (`released`: told then, and when an op of this browser's did).  Subscribed before the first look, so a save made
 * meanwhile is seen by one or the other.  Resolves how to stop. */
export async function watchKept(w: Workspace, released: (ref: string) => void): Promise<() => void> {
  const subs = new Map<string, () => void>();
  let over = false;
  const done = (ref: string) => {
    subs.get(ref)?.();
    if (subs.delete(ref)) released(ref);
  };
  const look = async (ref: string): Promise<void> => {
    if (over || w.closed || !subs.has(ref)) return;
    try {
      if (await asMade(w, await entryNow(w, ref))) return;
      await w.releaseKept(ref);
      done(ref);
    } catch (e) {
      console.warn("sync: the first visit's notebook, looked at again shortly:", e);
      setTimeout(() => void look(ref), AGAIN_MS);
    }
  };
  const refs = await keptNow(w);
  if (!refs.length) return () => {};
  const unwatch = w.watch((c) => { for (const o of c.ops) if (o.ref && o.origin !== "server") done(o.ref); });
  for (const ref of refs) subs.set(ref, new IdbStore(w.main!, ref).subscribe(() => void look(ref)));
  await Promise.all(refs.map(look));
  return () => {
    over = true;
    unwatch();
    for (const off of subs.values()) off();
  };
}
