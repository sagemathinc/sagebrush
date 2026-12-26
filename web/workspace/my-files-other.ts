// Another sync on this browser's files: the notebook page's own (sync-owner.ts), on, or left here by an earlier version. A
// browser with one isn't made My files' copy (my-files.ts) until the person says that My files takes its place here.
// Decided from the workspace's meta, by `seenIn`, and all of it again in the transaction that binds (bindHere), which ends
// that sync too: so nothing it does, or another tab, is missed right before, and it does nothing right after.
//
//   the sync's lease            its marker (sync-old.ts)       asked first
//   none                        none, and nothing of a sync    no
//   turned off                  any                            no (nothing runs that would end)
//   on                          any                            yes
//   none, or not to be read     an earlier version's, or what one leaves, or a store that can't be read: yes
//
// What that sync lists and hasn't brought yet is a name without contents, which never goes into My files. A file that is on
// its way is waited for, whatever the person said, and so is a large folder's move, or a rebuild, that is in the middle of
// the files here; one that can't be finished is said, with what to do. The rest (one that can't be had here, a notebook or a board, which may
// never come) is counted before the person is asked, and stays on that sync's server.
import type { Entry, Workspace } from "./api";
import { inTx, req } from "./db";
import { claimFor, madeIn, MY_FILES_KEY, myFilesIn, TAKE_OVER, type MyFilesBinding } from "./my-files-bind";
import { identOf } from "./my-files-ws";
import { isElsewhere, type ContentHere } from "./row-meta";
import { detectOldSync, PROTO, PROTO_KEY, PROTO_UNSEALED } from "./sync-old";
import { syncEnded, syncOffIn, type Ended } from "./sync-pins";
import { showing } from "./sync-rebuild";
import { forgetReplay, replayStopped, SENDER_HOLD } from "./sync-replay";
import { dropPlan, movesNow, moveUnderWay } from "./sync-reset";
import { dropView, entriesOf, fenceCheck } from "./sync-rewrite";

export type OtherSync = {
  /** it is on now */
  on: boolean;
  /** …as another account than the one signed in here */
  otherAccount: boolean;
  /** this version can go on with it: the files on their way are waited for */
  brings: boolean;
  /** how many those are */
  coming: number;
  /** the others it lists whose contents aren't here */
  away: number;
  /** it is in the middle of the files here (a large folder's move, a rebuild): "stuck", and doesn't get on by itself */
  half?: "moving" | "stuck";
};
/** Whether its files go into My files with the person's yes (TAKE_OVER): it is on, as the account that is signed in here. (Of
 *  one that is off, or that an earlier version left, it isn't known what it had.) */
export const takes = (o: OtherSync | null): boolean => TAKE_OVER.on && !!o?.on && !o.otherAccount;
/** Whether the person can say yes to `o` now: nothing of it is on its way. */
export const canSayYes = (o: OtherSync) => !o.coming && !o.half;

/** That sync as it is read here (`seen`, seenIn); as the person was asked about it. */
export type Was = { seen: string; other: OtherSync | null };
export type Shown = { seen: string; other: OtherSync };

/** The person's word (meta): for this account, the sync that was there then, and as many files without their contents as
 *  they were told of. */
const YES = "myfiles-instead";
type Yes = { account: string; seen: string; away: number };
const saidYes = (yes: Yes | undefined, account: string, seen: string, away: number) => yes?.account === account && yes.seen === seen && away <= yes.away;

/** That sync's state here in one line, but for what a sync that goes on changes itself. */
export async function seenIn(meta: IDBObjectStore): Promise<string> {
  const cur = await req(meta.get("sync:current"));
  return JSON.stringify([cur === undefined ? null : [cur?.ns, cur?.off], await req(meta.get("sync:epoch")), await req(meta.get(PROTO_KEY))]);
}

/** The other sync here, or null; `seen`: what was there; `yes`: the person said that My files takes its place. */
export async function otherSync(w: Workspace, account: string): Promise<Was & { yes: boolean }> {
  const { seen, cur, proto, yes, half } = await inTx(w.ws, ["meta", "entries"], "readonly", async (tx) => {
    const meta = tx.objectStore("meta");
    return { seen: await seenIn(meta), cur: (await req(meta.get("sync:current"))) as { ns?: unknown; off?: unknown } | undefined, proto: (await req(meta.get(PROTO_KEY))) as unknown, yes: (await req(meta.get(YES))) as Yes | undefined, half: await halfIn(tx) };
  });
  if (cur?.off === true && !half) return { seen, other: null, yes: false };
  const on = typeof cur?.ns === "string" && (cur.off === undefined || cur.off === false);
  if (!on && cur === undefined && !(await detectOldSync(w)).old) return { seen, other: null, yes: false };
  // (what comes only by a sync that this version can go on with)
  const brings = on && (proto === PROTO || proto === PROTO_UNSEALED);
  const other: OtherSync = { on, otherAccount: on && (cur!.ns as string).split(":")[0] !== account, brings, ...(await missing(w, brings)), ...(half ? { half } : {}) };
  const said = saidYes(yes, account, seen, other.away) && canSayYes(other);
  // (said of something else than what is here now: not kept until that is so again, as the person is asked anew)
  if (yes && yes.account === account && !said) await inTx(w.ws, "meta", "readwrite", async (tx) => {
    const meta = tx.objectStore("meta");
    if (JSON.stringify(await req(meta.get(YES))) === JSON.stringify(yes)) meta.delete(YES);
  });
  return { seen, other, yes: said };
}
/** Whether that sync is in the middle of the files here: a large folder's move of it has begun (its plan published in the
 *  entries: a file may be on its way from one place to the other), or, while it's on, a rebuild shows them as the server has
 *  them. Not a move of the person's own, which is read as it will be, nor one that hasn't begun in the files. */
async function halfIn(tx: IDBTransaction): Promise<OtherSync["half"]> {
  const meta = tx.objectStore("meta"), cur = (await req(meta.get("sync:current"))) as { ns?: unknown; off?: unknown } | undefined, proto = (await req(meta.get(PROTO_KEY))) as unknown;
  const ns = typeof cur?.ns === "string" ? cur.ns : undefined, goesOn = ns !== undefined && !cur!.off && (proto === PROTO || proto === PROTO_UNSEALED);
  if (await movesNow(tx)) return goesOn && !(await replayStopped(meta, ns)) ? "moving" : "stuck";
  return goesOn && (await showing(meta, ns)) ? "moving" : undefined;
}
/** That sync's reading of the server's entries, given none of them: what it does first is to finish a move begun here. */
export type FinishRead = (r: { ns: string; ops: [] }) => Promise<unknown>;
/** A large folder's move that such a sync, now off, had begun in the files here: brought to its end first, as no page goes on
 *  with it (like sync-owner.ts applyRead). One that can't be: otherSync says so. `finish` (sync-confirmed.ts) is handed in by
 *  the page, whose bundle has that sync: imported here, all of it would be in the Cloud chunk a second time. */
export async function finishMove(w: Workspace, finish: FinishRead | undefined): Promise<void> {
  if (!finish) return;
  const run = async () => {
    const cur = (await inTx(w.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get("sync:current")))) as { ns?: unknown; off?: unknown } | undefined;
    if (cur?.off !== true || typeof cur.ns !== "string" || !(await moveUnderWay(w))) return;
    try { await finish({ ns: cur.ns, ops: [] }); } catch (e) { console.warn("my files: a folder's move left by another sync:", e); }
  };
  const locks = globalThis.navigator?.locks;
  await (locks ? locks.request("sagebrush-sync-reset:" + w.ws.name, run) : run());
}

/** How many are listed here without their contents: on their way, and the others. */
async function missing(w: Workspace, brings: boolean): Promise<{ coming: number; away: number }> {
  const [all, coming] = await inTx(w.ws, "entries", "readonly", async (tx) => [await filesIn(tx), brings ? await toCome(tx) : 0] as const);
  return { coming, away: awayOf(all, await contentHere(w, all), brings) };
}
/** Every entry here as its readers see it: a large move that is under way is in the same store, with its own records. */
const filesIn = async (tx: IDBTransaction): Promise<Entry[]> => (await entriesOf(tx)).all();
/** The files still to be fetched (sync-fetch.ts). */
const toCome = (tx: IDBTransaction): Promise<number> => req(tx.objectStore("entries").index("byFetch").count());
/** The documents whose contents are here, looked up only where one of these came by a sync. */
export const contentHere = async (w: Workspace, entries: Entry[]): Promise<ContentHere> =>
  (entries.some((e) => e.remote && e.kind !== "file") ? await w.contentIds() : { notebook: new Set<string>(), board: new Set<string>() });
const awayOf = (all: Entry[], here: ContentHere, brings: boolean) => all.filter((e) => isElsewhere(e, here) && !(brings && e.fetch)).length;

/** The person says that My files takes that sync's place, as it was `shown` to them: said for nothing else that may be there
 *  by now, and by nobody but the account they were asked as (`away`: another, or nobody, is signed in here). */
export const sayInstead = (w: Workspace, account: string, shown: Shown, away: () => boolean): Promise<boolean> =>
  inTx(w.ws, "meta", "readwrite", async (tx) => {
    const meta = tx.objectStore("meta");
    if ((await seenIn(meta)) !== shown.seen || away()) return false;
    meta.put({ account, seen: shown.seen, away: shown.other.away } satisfies Yes, YES);
    return true;
  });

/** This browser made `account`'s copy of `vid`, in one transaction with all that has to be so: that sync is as it was when
 *  `was` was read, and not in the middle of the files here; where there is one, the person said yes to it, none of its files is
 *  on its way, and no more of them are without their contents than the person was told of. Then every file here (`mine`) is
 *  held, but for those taken over (below), and that sync is off: a page of it, or a file's contents, that is still at it is
 *  refused by the lease (sync-pins.ts underLease), and what it had still to do with a large move is forgotten. (But a notebook's contents still on their way: they go
 *  to another database, whole or not at all, and the notebook is held with them or without.) "changed": it isn't so any more,
 *  and nothing is written; the yes is gone, as a yes counts once. Null: another account, or nobody, is signed in here
 *  (`left`). A binding that is there already: that.
 *
 *  Taken over (`takes`): every file here is the account's from now on, held no more, and My files' own sync does the rest. At a
 *  path that Cloud has too, as another browser took the same files over before:
 *    - the same contents: one file, nothing sent;
 *    - a notebook with the same cells: one, with this browser's results, and the other's where it has none (that sync never
 *      carried results; merge-both.ts);
 *    - this browser's as Cloud had it once: Cloud's, which was changed since. (A notebook too that differs from what Cloud had
 *      only in having no results.)
 *    - other contents: both, this browser's as a conflict copy. Which is the later one isn't known: that sync's versions and
 *      Cloud's have nothing in common.
 *  A file that sync only listed here (a board made elsewhere, say) stays a name until Cloud has one there (my-files-ws.ts); a
 *  document it listed so and brought since is one like any other. Left held: another account's, and what a first visit made
 *  (`first`, nobody's yet). */
export async function bindHere(w: Workspace, b: { account: string; vid: string }, was: Was, left: () => boolean, mine: (e: Entry) => boolean, first: ReadonlySet<string>): Promise<MyFilesBinding | "unreadable" | "changed" | null> {
  // (which contents are here is in another database: looked up before, so that one that came since counts as missing still,
  //  and is looked at again)
  const here = await contentHere(w, was.other ? await inTx(w.ws, "entries", "readonly", filesIn) : []);
  let ended: Ended | null = null, ns: unknown, came: Entry[] = [];
  const after = await w.locked(() => inTx(w.ws, ["meta", "entries"], "readwrite", async (tx) => {
    const meta = tx.objectStore("meta"), cur = await myFilesIn(meta);
    if (cur !== null) return cur;
    await fenceCheck(tx, []);
    const entries = await filesIn(tx);
    const asWas = async () => {
      if ((await seenIn(meta)) !== was.seen || (await halfIn(tx))) return false;
      if (!was.other) return true;
      return saidYes((await req(meta.get(YES))) as Yes | undefined, b.account, was.seen, awayOf(entries, here, was.other.brings)) && !(was.other.brings && (await toCome(tx)));
    };
    if (!(await asWas())) { meta.delete(YES); return "changed"; }
    if (left()) return null;
    const all = entries.filter(mine), whose = takes(was.other) ? await madeIn(meta) : null;
    const taken = whose ? all.filter((e) => !first.has(identOf(e)) && (whose.get(identOf(e)) ?? b.account) === b.account) : [];
    const ids = new Set(taken.map((e) => identOf(e))), held = all.map((e) => identOf(e)).filter((id) => !ids.has(id)), nobodys = held.filter((id) => first.has(id));
    const bound: MyFilesBinding = { ...b, at: Date.now(), held, ...(nobodys.length ? { first: nobodys } : {}) }, made = claimFor(bound, b.account, ids) ?? bound;
    came = taken.filter((e) => e.remote && !e.cloud && e.kind !== "file" && !isElsewhere(e, here)).map(({ remote: _, ...e }) => e);
    if (came.length) await fenceCheck(tx, came.map((e) => e.path));
    for (const e of came) tx.objectStore("entries").put(e);
    meta.put(made, MY_FILES_KEY);
    meta.delete(YES);
    ns = ((await req(meta.get("sync:current"))) as { ns?: unknown } | undefined)?.ns;
    if (typeof ns === "string") await forgetReplay(tx, ns);
    await dropPlan(tx);
    dropView(tx);
    ended = await syncOffIn(meta, "myfiles");
    return made;
  }));
  if (after && typeof after === "object") {
    if (typeof ns === "string") SENDER_HOLD.delete(ns);
    syncEnded(w, ended);
    if (came.length) w.tell({ ops: came.map((e) => ({ t: e.updated, device: "", by: "my files", op: "adopt", path: e.path, kind: e.kind })) });
  }
  return after;
}
