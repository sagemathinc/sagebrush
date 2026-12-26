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
// its way is waited for, whatever the person said; the rest (one that can't be had here, a notebook or a board, which may
// never come) is counted before the person is asked, and stays on that sync's server.
import type { Entry, Workspace } from "./api";
import { inTx, req } from "./db";
import { MY_FILES_KEY, myFilesIn, type MyFilesBinding } from "./my-files-bind";
import { identOf } from "./my-files-ws";
import { isElsewhere, type ContentHere } from "./row-meta";
import { detectOldSync, PROTO, PROTO_KEY, PROTO_UNSEALED } from "./sync-old";
import { syncEnded, syncOffIn, type Ended } from "./sync-pins";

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
};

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
  const { seen, cur, proto, yes } = await inTx(w.ws, "meta", "readonly", async (tx) => {
    const meta = tx.objectStore("meta");
    return { seen: await seenIn(meta), cur: (await req(meta.get("sync:current"))) as { ns?: unknown; off?: unknown } | undefined, proto: (await req(meta.get(PROTO_KEY))) as unknown, yes: (await req(meta.get(YES))) as Yes | undefined };
  });
  if (cur?.off === true) return { seen, other: null, yes: false };
  const on = typeof cur?.ns === "string" && (cur.off === undefined || cur.off === false);
  if (!on && cur === undefined && !(await detectOldSync(w)).old) return { seen, other: null, yes: false };
  // (what comes only by a sync that this version can go on with)
  const brings = on && (proto === PROTO || proto === PROTO_UNSEALED);
  const other = { on, otherAccount: on && (cur!.ns as string).split(":")[0] !== account, brings, ...(await missing(w, brings)) };
  return { seen, other, yes: saidYes(yes, account, seen, other.away) };
}

/** How many are listed here without their contents: on their way, and the others. */
async function missing(w: Workspace, brings: boolean): Promise<{ coming: number; away: number }> {
  const [all, coming] = await inTx(w.ws, "entries", "readonly", async (tx) => [(await req(tx.objectStore("entries").getAll())) as Entry[], brings ? await toCome(tx) : 0] as const);
  return { coming, away: awayOf(all, await contentHere(w, all), brings) };
}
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
 *  `was` was read; where there is one, the person said yes to it, none of its files is on its way, and no more of them are
 *  without their contents than the person was told of. Then every file here (`mine`) is held, and that sync is off: a page of
 *  it that is still at it is refused by its own check, and writes nothing after. "changed": it isn't so any more, and
 *  nothing is written. Null: another account, or nobody, is signed in here (`left`). A binding that is there already: that. */
export async function bindHere(w: Workspace, b: { account: string; vid: string }, was: Was, left: () => boolean, mine: (e: Entry) => boolean): Promise<MyFilesBinding | "unreadable" | "changed" | null> {
  // (which contents are here is in another database: looked up before, so that one that came since counts as missing still,
  //  and is looked at again)
  const all = async (tx: IDBTransaction) => (await req(tx.objectStore("entries").getAll())) as Entry[];
  const here = await contentHere(w, was.other ? await inTx(w.ws, "entries", "readonly", all) : []);
  let ended: Ended | null = null;
  const after = await inTx(w.ws, ["meta", "entries"], "readwrite", async (tx) => {
    const meta = tx.objectStore("meta"), cur = await myFilesIn(meta);
    if (cur !== null) return cur;
    if ((await seenIn(meta)) !== was.seen) return "changed";
    const entries = await all(tx);
    if (was.other) {
      const yes = (await req(meta.get(YES))) as Yes | undefined;
      if (!saidYes(yes, b.account, was.seen, awayOf(entries, here, was.other.brings)) || (was.other.brings && (await toCome(tx)))) return "changed";
    }
    if (left()) return null;
    const made: MyFilesBinding = { ...b, at: Date.now(), held: entries.filter(mine).map((e) => identOf(e)) };
    meta.put(made, MY_FILES_KEY);
    meta.delete(YES);
    ended = await syncOffIn(meta, "myfiles");
    return made;
  });
  if (after && typeof after === "object") syncEnded(w, ended);
  return after;
}
