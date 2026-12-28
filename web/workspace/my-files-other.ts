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
import { asOlder, olderHere, type Older } from "./older-here";
import { TRASH, within } from "./paths";
import { claimFor, madeIn, MY_FILES_KEY, myFilesIn, TAKE_OVER, type MyFilesBinding } from "./my-files-bind";
import { DRIVE_FOLDER, identOf } from "./my-files-ws";
import { goesTo } from "./my-files-first";
import { isElsewhere, type ContentHere } from "./row-meta";
import { awayFrom, unreadSince, whoMade } from "./signed-in";
import { detectOldSync, PROTO, PROTO_KEY, PROTO_UNSEALED } from "./sync-old";
import { untouched } from "./sync-kept";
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
  /** those whose newer version isn't here, but an older one is (olderHere): that one stays held */
  older: number;
  /** how many of those here were made while another account was signed in, or may have been: they stay held (othersMade) */
  others: number;
  /** …and of those that go into My files, how many it can't be told of who was signed in when they were made: from before
   *  this browser kept that */
  early: number;
  /** …and the first of those, by name */
  earlyNames: string[];
  /** …and each, by identity: no other file of that kind goes (bindHere) */
  earlyIds: string[];
  /** it is in the middle of the files here (a large folder's move, a rebuild): "stuck", and doesn't get on by itself */
  half?: "moving" | "stuck";
};
/** Whether its files go into My files with the person's yes (TAKE_OVER): it is on, as the account that is signed in here. (Of
 *  one that is off, or that an earlier version left, it isn't known what it had.) */
export const takes = (o: OtherSync | null): boolean => TAKE_OVER.on && !!o?.on && !o.otherAccount;
/** Whether a file here was made in another account's time (or, with nobody signed in, before another's came in), by its
 *  own mark where there is one, else by when: no file from before this browser was an account's copy has a mark. Not known who
 *  was in, but another may have been: so too. */
function othersMade(account: string, marks: Map<string, unknown>, who = whoMade()): (e: Entry) => boolean {
  return (e) => {
    const mark = marks.get(identOf(e));
    if (mark !== undefined) return mark !== account;
    const by = who(e.created);
    return by ? by !== account : awayFrom(account, null);
  };
}
/** Whether it can't be told of a file here who was signed in when it was made: from before this browser kept that. */
const isEarly = (e: Entry, marks: Map<string, unknown>, who: (at: number) => string | null): boolean => !marks.has(identOf(e)) && who(e.created) === null;
/** Whether the person can say yes to `o` now: nothing of it is on its way. */
export const canSayYes = (o: OtherSync) => !o.coming && !o.half;

/** That sync as it is read here (`seen`, seenIn); as the person was asked about it. */
export type Was = { seen: string; other: OtherSync | null };
export type Shown = { seen: string; other: OtherSync };

/** The person's word (meta): for this account, the sync that was there then, and as many files without their contents as
 *  they were told of; `takes`: that its files go into My files, or not said: that they stay in this browser. A yes to the one
 *  is none to the other. `early`: the files the question counted as from before this browser kept who was signed in. */
const YES = "myfiles-instead";
type Yes = { account: string; seen: string; away: number; takes?: true; early?: string[] };
const saidYes = (yes: Yes | undefined, account: string, seen: string, other: OtherSync, away = other.away) => yes?.account === account && yes.seen === seen && away <= yes.away && !!yes.takes === takes(other);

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
  const other: OtherSync = { on, otherAccount: on && (cur!.ns as string).split(":")[0] !== account, brings, ...(await missing(w, brings, account)), ...(half ? { half } : {}) };
  const said = saidYes(yes, account, seen, other) && canSayYes(other);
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

/** Whether a notebook that sync brought has no record here. */
const noRecordOf = (here: ContentHere) => (e: Entry): boolean => !!e.remote && e.kind === "notebook" && !isElsewhere(e, here) && !here.records?.has(e.ref!);
const NAMES = 100;
/** How many are listed here without their contents: on their way, and the others. */
async function missing(w: Workspace, brings: boolean, account: string): Promise<{ coming: number; away: number; others: number; early: number; earlyNames: string[]; earlyIds: string[]; older: number }> {
  const [all, coming, marks] = await inTx(w.ws, ["entries", "meta"], "readonly", async (tx) => [await filesIn(tx), brings ? await toCome(tx) : 0, await madeIn(tx.objectStore("meta"))] as const);
  const here = await contentHere(w, all), who = whoMade(), theirs = othersMade(account, marks, who), older = await olderIn(w, all);
  const files = all.filter((e) => e.kind !== "folder" && !e.trashed && !isElsewhere(e, here)), others = files.filter(theirs).length;
  // (what stays held for another reason isn't said to go: see bindHere. A notebook with no record yet goes where bringRecords
  //  makes it one after the yes: its history is here)
  const early: Entry[] = [], stays = (e: Entry) => noRecordOf(here)(e) && !(here.arrived?.has(e.ref!) && !e.missing);
  for (const e of files) if (!theirs(e) && isEarly(e, marks, who) && !stays(e) && !DRIVE_FOLDER.test(e.path.slice(1)) && !(await untouched(w, e).catch(() => false))) early.push(e);
  return { coming, away: awayOf(all, here, brings, older), older: all.filter((e) => older.has(identOf(e)) && !(brings && e.fetch)).length, others, early: early.length, earlyNames: early.map((e) => e.path).sort().slice(0, NAMES), earlyIds: early.map(identOf) };
}
/** Every entry here as its readers see it: a large move that is under way is in the same store, with its own records. */
const filesIn = async (tx: IDBTransaction): Promise<Entry[]> => (await entriesOf(tx)).all();
/** The files still to be fetched (sync-fetch.ts). */
const toCome = (tx: IDBTransaction): Promise<number> => req(tx.objectStore("entries").index("byFetch").count());
/** The documents whose contents are here, looked up only where one of these came by a sync. */
export const contentHere = async (w: Workspace, entries: Entry[]): Promise<ContentHere> =>
  (entries.some((e) => e.remote && e.kind !== "file") ? await w.contentIds() : { notebook: new Set<string>(), board: new Set<string>() });
const awayOf = (all: Entry[], here: ContentHere, brings: boolean, older: ReadonlyMap<string, unknown>) => all.filter((e) => isElsewhere(e, here) && !(brings && e.fetch) && !older.has(identOf(e))).length;
/** …and what of them is here in an older version. (With the switch off nothing is made of those: they stay as they are.) */
const olderIn = async (w: Workspace, all: Entry[]): Promise<Map<string, Older>> => (TAKE_OVER.on ? olderHere(w, all) : new Map());

/** The notebooks that sync brought are its history here until they are opened, and those opened before may have more in
 *  theirs than was shown since: the record of each made from it, as opening it does, for My files reads the record. One
 *  that couldn't be, and has no record from before, stays held (bindHere); one that has goes on as that, and what its history
 *  has more follows when it is opened. Before the binding, while that sync is on: nothing else is changed. */
export async function bringRecords(w: Workspace): Promise<void> {
  const { arrived } = await w.contentIds();
  if (!arrived.size) return;
  for (const e of await inTx(w.ws, "entries", "readonly", filesIn)) {
    if (e.kind !== "notebook" || !e.ref || e.missing || !arrived.has(e.ref)) continue;
    await w.fromHistory(e.ref).catch((x) => console.warn(`my files: ${e.path} as another sync brought it:`, x));
  }
}

/** The person says that My files takes that sync's place, as it was `shown` to them: said for nothing else that may be there
 *  by now, and by nobody but the account they were asked as (`away`: another, or nobody, is signed in here). */
export const sayInstead = (w: Workspace, account: string, shown: Shown, away: () => boolean): Promise<boolean> =>
  inTx(w.ws, "meta", "readwrite", async (tx) => {
    const meta = tx.objectStore("meta");
    if ((await seenIn(meta)) !== shown.seen || away()) return false;
    meta.put({ account, seen: shown.seen, away: shown.other.away, ...(takes(shown.other) ? { takes: true, early: shown.other.earlyIds } : {}) } satisfies Yes, YES);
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
 *  document it listed so and brought since is one like any other. Left held: another account's, by its
 *  mark or by who was signed in when it was made (othersMade), what a first visit made (`first`, nobody's yet), a notebook
 *  whose record couldn't be made (bringRecords), a file from before this browser kept who was signed in that the question
 *  didn't count, and the older version of a data file whose newer one never came: a file like
 *  any other from now on, which can be opened, and moved into My files by the person.
 *
 *  Where this account is the first there ever was here, and there is no such sync, the files made before it came in are its
 *  own too (my-files-first.ts): from now on, or, `into`, as they are in their place (my-files.ts bringIn). */
export async function bindHere(w: Workspace, b: { account: string; vid: string }, was: Was, left: () => boolean, mine: (e: Entry) => boolean, first: ReadonlySet<string>, into: Place | null = null): Promise<MyFilesBinding | "unreadable" | "changed" | null> {
  // (which contents are here is in another database: looked up before, so that one that came since counts as missing still,
  //  and is looked at again)
  const before = await inTx(w.ws, "entries", "readonly", filesIn), here = await contentHere(w, before), older = await olderIn(w, was.other ? before : []);
  const noRecord = noRecordOf(here);
  let ended: Ended | null = null, ns: unknown, came: Entry[] = [];
  const after = await w.locked(() => inTx(w.ws, ["meta", "entries"], "readwrite", async (tx) => {
    const meta = tx.objectStore("meta"), cur = await myFilesIn(meta);
    if (cur !== null) return cur;
    await fenceCheck(tx, []);
    const entries = await filesIn(tx);
    const asWas = async () => {
      if ((await seenIn(meta)) !== was.seen || (await halfIn(tx))) return false;
      if (!was.other) return true;
      return saidYes((await req(meta.get(YES))) as Yes | undefined, b.account, was.seen, was.other, awayOf(entries, here, was.other.brings, older)) && !(was.other.brings && (await toCome(tx)));
    };
    if (!(await asWas())) { meta.delete(YES); return "changed"; }
    if (left()) return null;
    const begins = !was.other && (await goesTo(meta, b.account)), asked = unreadSince();
    const all = entries.filter(mine), marks = await madeIn(meta), who = whoMade(), theirs = begins || takes(was.other) ? othersMade(b.account, marks, who) : null;
    // (one the question would have counted and didn't, as its contents came since: the yes wasn't to that. By its path too, as
    //  the oldest files have had an id only since bindNow. What is only a name, or in Trash, doesn't go up)
    const early = new Set(((await req(meta.get(YES))) as Yes | undefined)?.early), unsaid = (e: Entry) => !begins && isEarly(e, marks, who) && !e.trashed && !isElsewhere(e, here) && !early.has(identOf(e)) && !early.has("path:" + e.path);
    const old = theirs ? all.flatMap((e) => { const x = older.get(identOf(e)); return x && x.rev === (e.rev ?? 0) && e.remote && !e.cloud ? [asOlder(e, x)] : []; }) : [], olds = new Set(old.map((e) => identOf(e)));
    const some = theirs ? all.filter((e) => !first.has(identOf(e)) && !theirs(e) && !olds.has(identOf(e)) && !noRecord(e) && !unsaid(e) && !(begins && (e.missing || e.remote || e.created >= asked))) : [];
    const taken = begins && into !== null ? [] : some, shown = begins ? some.filter((e) => !e.trashed && !within(e.path, TRASH)).map((e) => identOf(e)) : [];
    const ids = new Set(taken.map((e) => identOf(e))), held = all.map((e) => identOf(e)).filter((id) => !ids.has(id)), nobodys = held.filter((id) => first.has(id));
    const bound: MyFilesBinding = { ...b, at: Date.now(), held, ...(nobodys.length ? { first: nobodys } : {}), ...(!shown.length ? {} : into === null ? { brought: { ids: shown } } : { bring: { ids: shown, ...into } }) }, made = claimFor(bound, b.account, ids) ?? bound;
    came = [...old, ...taken.filter((e) => e.remote && !e.cloud && e.kind !== "file" && !isElsewhere(e, here)).map(({ remote: _, ...e }) => e)];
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
