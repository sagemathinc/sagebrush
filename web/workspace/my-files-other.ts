// Another sync on this browser's files: the notebook page's own (sync-owner.ts), on, or left here by an earlier version. A
// browser with one isn't made My files' copy (my-files.ts) until the person says that My files takes its place here.
// Decided from the workspace's meta, by `seenIn`: read again in the transaction that binds, so a sync that another tab
// turns on (or off) meanwhile is never missed.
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
import { isElsewhere } from "./row-meta";
import { detectOldSync, PROTO, PROTO_KEY, PROTO_UNSEALED } from "./sync-old";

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

/** The person's word (meta): for this account, and the sync that was there then. */
const YES = "myfiles-instead";
type Yes = { account: string; seen: string };

/** That sync's state here in one line, but for what a sync that goes on changes itself. */
export async function seenIn(meta: IDBObjectStore): Promise<string> {
  const cur = await req(meta.get("sync:current"));
  return JSON.stringify([cur === undefined ? null : [cur?.ns, cur?.off], await req(meta.get("sync:epoch")), await req(meta.get(PROTO_KEY))]);
}

/** The other sync here, or null; `seen`: what was there; `yes`: the person said that My files takes its place. */
export async function otherSync(w: Workspace, account: string): Promise<{ seen: string; other: OtherSync | null; yes: boolean }> {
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
  return { seen, other, yes: yes?.account === account && yes.seen === seen };
}

/** How many are listed here without their contents: on their way, and the others. */
async function missing(w: Workspace, brings: boolean): Promise<{ coming: number; away: number }> {
  const [all, coming] = await inTx(w.ws, "entries", "readonly", async (tx) => {
    const st = tx.objectStore("entries");
    return [((await req(st.getAll())) as Entry[]).filter((e) => e.remote), brings ? await toCome(tx) : 0] as const;
  });
  const here = all.some((e) => e.kind !== "file") ? await w.contentIds() : { notebook: new Set<string>(), board: new Set<string>() };
  return { coming, away: all.filter((e) => isElsewhere(e, here) && !(brings && e.fetch)).length };
}
/** The files still to be fetched (sync-fetch.ts). */
const toCome = (tx: IDBTransaction): Promise<number> => req(tx.objectStore("entries").index("byFetch").count());

/** The person says that My files takes that sync's place, `seen` as they saw it: said for nothing else that may be there. */
export const sayInstead = (w: Workspace, account: string, seen: string): Promise<void> =>
  inTx(w.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").put({ account, seen } satisfies Yes, YES); });

/** In the transaction that binds: that sync is as it was when `was` was read (and the person asked about it), and none of its
 *  files is on its way. */
export async function mayBind(tx: IDBTransaction, was: { seen: string; other: OtherSync | null }): Promise<boolean> {
  const meta = tx.objectStore("meta");
  if ((await seenIn(meta)) !== was.seen || (was.other?.brings && (await toCome(tx)))) return false;
  meta.delete(YES);
  return true;
}
