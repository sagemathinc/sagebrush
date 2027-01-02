// My files: a signed-in person's files are Cloud ▸ My files everywhere, and this browser's storage
// is a cache of them, never a place of its own; Sagebrush keeps working without the network, and what was made or changed
// meanwhile is saved to Cloud when it's back ("local first").
//
// - My files is the account's own volume on /api/cloud/v1 (GET/POST own), made by the first browser that opens it, and
//   opened with this browser's own key (MyFilesKeys; my-files-keys.ts), which no storage or message of this file's holds.
// - Its local copy is this browser's workspace (every file, notebook and board; my-files-ws.ts), so everything that
//   reads and writes the workspace (the Files tree, the editors, agents, history) works on My files, offline too.
// - One sync owns those files: VolumeSync (cloud-volume.ts). Once this workspace is the account's copy (my-files-bind.ts)
//   the workspace's own account sync (/api/sync/v1, sync-owner.ts) runs no client here, in any tab.
// - One tab per browser syncs, under a Web Lock; the others show its state (a BroadcastChannel) and their own count of
//   changes waiting. The holder syncs on every change (a moment after), when the browser is back online, and when Cloud
//   says the volume moved (my-files-feed.ts: a change from elsewhere). While that feed is up, it looks by itself only
//   every pullUpMs, for a message that got lost; while it isn't, every pullMs and when the page is shown again.
// - A look that finds nothing says nothing: the view is given out only when something in it changed.
// - A file goes up only when it is the account's (my-files-bind.ts owners, by identity): made here while this account
//   was signed in (said with the file, in its own save, or seen by My files in any tab), pulled from its My files, or moved into it by the person. The files
//   that were here before this browser became the account's copy, and any made while nobody (or another account) was
//   signed in here, are held back until the person moves them into My files ("Move them to Cloud"): nothing goes up
//   without their word, nothing is dropped. Where the volume has a file at a held file's path, the held one is moved
//   aside (a conflict copy, still held, still only here) and the volume's written at its name. The notebook that a first
//   visit made (Welcome, or Sage), while nobody has changed it, is nobody's: not counted, never sent, and the volume's of
//   that name is written into it. Changed, it's a file of the account's like any other.
// - Bound to one account: another account signed in here gets no sync (said), and this account's files stay as they are;
//   the files made meanwhile are that other account's, kept here and never sent to this one's Cloud.
//
// Never lost, on any path: every change is in this browser's storage first; a sync that fails, or a reload in the middle
// of one, moves no base and removes nothing (VolumeSync's rules); changed on two devices, both are kept (a conflict copy)
// and said; a write the browser's storage refuses (full) is said, and nothing of the volume's is taken as removed.
import type { Workspace, Entry } from "./api";
import { CloudClient, CloudError } from "./cloud-client";
import type { Repo } from "./cloud-core";
import { EVERY, sha256, VolumeSync, type BaseStore, type SyncState, keepParts, volumeFetch } from "./cloud-volume";
import { DriveHistory, type Deleted, type Version } from "./cloud-history";
import { IndexStore } from "./index-store";
import { lacking, mergeBoth } from "./merge-both";
import { RecordStore } from "./record-store";
import { Feed } from "./my-files-feed";
import { longWait } from "./volume-following";
import { NotWhole, ReadBack } from "./my-files-read";
import { Room, choose, isPhone, roomOf, setting, type Coming, type Setting } from "./my-files-room";
import { typedBeside } from "./my-files-typed";
import { docText, myFilesFiles, identOf, DRIVE_FOLDER, type Copy } from "./my-files-ws";
import { isElsewhere } from "./row-meta";
import { notePast, readMyFiles, readPast, takeMade, updateMyFiles, ownersOf, claimFor, type MyFilesBinding } from "./my-files-bind";
import { accountStill, awayFrom, awayPast, setFilesBound, setRecentOnly, signedInHere, signedInSince, unreadSince, SIGNED_IN_EVENT, SIGNED_IN_KEY, UNREAD_KEY } from "./signed-in";
import { WS_DB } from "./db";
import { TRASH, freePath, kindOf, nameOf as fileName, parentOf, splitExt, within } from "./paths";
import { gatherPresence } from "../shell/presence";
import { syncOffIf } from "./sync-pins";
import { untouched } from "./sync-kept";
import { canStay, freeOf, namesIn, placeFor, stillIn, type Chats, type InCloud, StillSaved, type Place } from "./my-files-first";
import { bindHere, bringRecords, contentHere, finishMove, otherSync, sayInstead, takes, type FinishRead, type OtherSync, type Shown, type Was } from "./my-files-other";
import { accountHash } from "../sync-protocol/protocol";

export const MY_FILES = {
  /** a file this browser hasn't got is listed only, and comes when it is opened (VolumeOptions.listOnly); and those not used
   *  for long are let go of here (my-files-room.ts). Off until a run, a search and an export know of such files too. And not
   *  before VolumeSync.beginAnew keeps the other key aside for them: with keys that change (volume-keys.ts TURNS) a sync refuses
   *  it (cloud-volume.ts NOT_BEFORE) */
  listOnly: false,
  /** others' changes looked for this often while the page is visible and the feed isn't up; what failed, or waits, tried
   *  again this often in any case */
  pullMs: 30_000,
  /** …and this often while the feed is up, which tells of each */
  pullUpMs: 5 * 60_000,
  /** a local change is synced this long after it (a burst of saves goes up as one) */
  settleMs: 800,
  /** a notebook's save counted and synced this long after the first of a run of them (they are saved as they are typed) */
  docMs: 2000,
  /** the pending count read again at most this often */
  countMs: 250,
  /** one request to Cloud at most (its body read included): a connection that hangs fails the sync, which is tried
   *  again, never one that waits for good */
  requestMs: 120_000,
  /** …and this much longer for its body, sent or read: at this many bytes a ms (a slow connection, not a dead one) */
  minRate: 16,
  /** a start that failed (Cloud didn't answer, or answered an error) tried again this long after, as well as when the
   *  browser is back online */
  retryMs: 15_000,
  /** keys that weren't there (this browser not approved yet, say) looked for again this long after */
  keysMs: 10_000,
  /** what was sent is read back from Cloud this long after a sync ended (my-files-read.ts) */
  readMs: 5_000,
  /** the other tabs given this long to let go of the files they have open, and then to end their sync, before this one
   *  deletes the copies here; none is deleted otherwise */
  aloneMs: 15_000,
  /** …asked again this often meanwhile (one just starting may not have heard) */
  askMs: 1_000,
  /** what the pages that show one document (a notebook's, a board's) have open is asked for this long */
  pagesMs: 500,
  /** what My files takes in Cloud is asked at most this often, and only once something changed there */
  usedMs: 60_000,
  /** what was read to look back is kept this long after the last look */
  pastMs: 120_000,
};

/** What has to happen before My files opens in this browser. */
export type Need =
  /** the account has no keys yet: the person sets My files up */
  | "setup"
  /** the account has files in the notebook page's sync, and My files can't be set up beside them yet */
  | "earlier"
  /** another of the person's browsers approves this one, or the recovery code does */
  | "approve"
  /** approved, and not yet added by the other browser */
  | "finishing"
  /** in with the recovery code, and the person hasn't said yet which of the account's other browsers stay */
  | "others"
  /** it was one of the account's browsers, and was removed */
  | "removed"
  /** the person confirms their sign-in */
  | "sign_in"
  /** a browser that has opened these files before has to finish a removal */
  | "unseen"
  /** the server has the account's keys no more */
  | "gone"
  /** this browser's own checks refuse the keys the server gives */
  | "refused"
  /** its key is kept here, and can't be read: the person forgets it, and adds this browser again */
  | "lost";
export class NeedsKeys extends Error {
  constructor(readonly need: Need) { super("My files can't be opened here yet: " + need); this.name = "NeedsKeys"; }
}
/** This site has no keys to give: My files isn't offered. */
export class NoKeys extends Error {}
export interface MyFilesKeys {
  /** The volume `own` opened with this browser's key; null: the account has none, and it is made, its key stored, and only
   *  then claimed. NeedsKeys while something has to happen first. */
  open(own: string | null): Promise<{ vid: string; repo: Repo }>;
  /** What this browser's keys wait for; null: nothing. */
  need(): Promise<Need | null>;
  /** What is kept in memory, forgotten. */
  close(): void;
  /** This browser's own keys deleted: it has to be approved again. `removed`: those of the device `need` found removed. */
  forget(removed?: boolean): Promise<void>;
}

/** fetch, each request given up after MY_FILES.requestMs, and longer by its body's size (a file going up or coming down
 *  on a slow connection gets there); its body too: the abort reaches a body still being read. */
export const timedFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const c = new AbortController();
  const giveUp = (bytes: number) => setTimeout(() => c.abort(new Error("Cloud didn't answer in time")), MY_FILES.requestMs + bytes / MY_FILES.minRate);
  const t = giveUp(init.body instanceof Uint8Array ? init.body.byteLength : 0);
  try {
    const r = await fetch(input, { ...init, signal: c.signal });
    const part = /^bytes=(\d+)-(\d+)$/.exec((init.headers as Record<string, string> | undefined)?.range ?? "");
    giveUp(Number(r.headers.get("content-length")) || (part ? Number(part[2]) - Number(part[1]) : 0));
    return r;
  } finally { clearTimeout(t); }
};

export type MyFilesState =
  | "starting"
  /** no /api/cloud/v1 here (another site, or not allowed): My files isn't offered; the page keeps This browser */
  | "unavailable"
  /** this browser's files are another account's My files copy: nothing synced for this one */
  | "other-account"
  /** the notebook page's own sync has these files (`other`): this browser is no copy of My files until the person says so */
  | "other-sync"
  /** not opened here yet (`need`: what for): changes are kept here and wait */
  | "locked"
  | "saved" | "waiting" | "syncing" | "offline" | "error" | "missing" | "compaction";

export type MyFilesView = {
  state: MyFilesState;
  /** (locked) what it waits for */
  need?: Need;
  /** (other-sync) what that sync is */
  other?: OtherSync;
  /** changes here the volume doesn't have yet */
  pending: number;
  /** conflict copies made by a sync, still there: both versions kept */
  conflicts: string[];
  /** files from before, not moved into My files yet */
  held: number;
  /** files made here before the first sign-in that are in My files since, till the person has said that they stay; `into`: in
   *  that folder */
  brought?: { n: number; into?: string; chats?: number };
  /** (error) nothing goes up until a change of the account's keys is finished, and since when (ms); `message` says for what */
  waits?: number;
  /** files over the volume's per-file limit: kept here, never sent (not counted as waiting) */
  tooLarge?: string[];
  /** files in Cloud this browser can't take (a document of a later version, a name not allowed here): only there */
  unread?: string[];
  /** files in Cloud that this browser has no room for: as many are here, or in their folder, as may be */
  noRoom?: string[];
  /** names Cloud and this browser can't both have (a file where the other has a folder, say): each stays where it is */
  nameTaken?: string[];
  /** …those of which both versions can't be kept side by side, for the path leaves no room for a copy's name */
  tooLong?: string[];
  /** folders with more files than are listed here (`EVERY`: all of them, perhaps) */
  over?: string[];
  /** listed here, and their contents nowhere any more */
  lost?: string[];
  /** left out of the last sync, each for an error of its own (why, of each): as they were here and in Cloud, tried again */
  trouble?: Record<string, string>;
  /** …and so many deletions, made here or on another device, wait till those are through: one of them may be the deleted file, renamed */
  deletions?: number;
  /** …and so do these files, that others replaced here or there, for the same reason */
  replaced?: string[];
  /** this browser holds the recent files only (MY_FILES.listOnly): what is kept on this device is the person's to say */
  recent?: boolean;
  /** what is kept on this device and is still to come */
  coming?: Coming;
  /** whether this tab is the one that syncs */
  holder: boolean;
  /** the status line's words */
  line: string;
  message?: string;
  /** (locked) this file is still being saved, so what was made here before signing in isn't moved into its folder yet */
  saving?: string;
  quota?: boolean;
  /** `message` says that the account may send or keep no more in Cloud */
  full?: boolean;
  /** of what the account may keep in Cloud, so many percent are used: said from 80 on */
  stored?: number;
  vid?: string;
  /** what My files takes in Cloud's storage, in bytes, earlier versions with it (not there: not known) */
  used?: number;
};

export type MyFilesHost = {
  ws: Workspace;
  /** the signed-in account's id */
  account: string;
  keys: MyFilesKeys;
  /** this browser's name in conflict copies */
  device: string;
  client?: CloudClient;
  /** the workspace sync's owners told to look again (this page's, and every tab's through its channel) */
  nudgeWorkspaceSync?(): void;
  /** the workspace sync's own reading (`confirmedIndex(ws)`), to finish a folder's move it left half done here; without it
   *  My files says that one is in the way */
  finishRead?: FinishRead;
  /** where the sync's base, aliases and conflicts are kept (localStorage) */
  store?: BaseStore;
  /** this browser found itself removed from the account's: its copies of what is in Cloud are gone, `kept` files are left,
   *  the ones at `open` for a tab still has them open */
  removed?(o: { wiped: number; kept: number; open: string[] }): Promise<void> | void;
  /** This browser's copies are about to be deleted, by this tab or another: what this page has open of these files (`files`,
   *  their paths) is let go of, each saved or kept in a copy; `left`: those that couldn't be. Nothing is opened or written
   *  here until `over`. */
  leave?(over: Promise<void>): Leaving;
  /** The paths of these files this page has open now. Absent: not known, and nothing is let go of. */
  open?(): string[];
  /** The contents of a file listed here without them, fetched (bring-from.ts). */
  bring?(e: Entry): Promise<void>;
  /** This page's chats (my-files-first.ts). Absent: none are known. */
  chats?: Chats;
  locks?: LockManager | null;
  online?: () => boolean;
  /** tests: VolumeSync's hooks */
  hooks?: ConstructorParameters<typeof VolumeSync>[1]["hooks"];
  /** the account signed in here now (its hash; "" none; null not known): signed-in.ts by default */
  signedIn?: () => string | null;
  /** files made here from this time on are the account's, while it stays signed in here (the page's load, when the
   *  account it read is the one that was signed in before it loaded); the start by default */
  since?: number;
};

export type Leaving = { files: string[]; left: Promise<string[]> };

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const except = (all: string[] | undefined, those: string[]) => { const not = new Set(those), left = all?.filter((p) => !not.has(p)); return left?.length ? left : undefined; };
/** `all` without `those` and what is in a folder at one of their names (undefined when none is left). */
const apartFrom = (all: string[] | undefined, those: string[] | undefined) => { const left = all?.filter((p) => !those?.some((q) => p === q || p.startsWith(q + "/"))); return left?.length ? left : undefined; };
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

const LOCKED: Record<Need, string> = {
  setup: "not in Cloud yet",
  earlier: "not in Cloud yet: the notebook page syncs this account's files",
  approve: "not syncing yet: approve this browser",
  finishing: "not syncing yet: this browser is being added",
  others: "not syncing yet: which of your other browsers stay?",
  removed: "not syncing: this browser was removed from your account",
  sign_in: "not syncing yet: confirm that it's you",
  unseen: "not syncing yet: open Sagebrush in a browser that has these files",
  gone: "not syncing: the keys of your files are gone from the server; every file is kept here",
  refused: "not syncing: this browser can't check your keys; every file is kept here",
  lost: "not syncing: this browser can't read its key for your files; every file is kept here",
};

/** Why one file couldn't be synced, in words for the person whose it is. */
const whyLeft = (why: string) => (/^in Cloud there is/.test(why) ? why : /^(CorruptBlob|MissingBlob)|^HTTP (404|410|500)/.test(why) ? "Cloud couldn't give its contents, or they came damaged" : `couldn't be synced (${why.length > 120 ? why.slice(0, 120) + "…" : why})`);

/** The status line: saved, waiting to sync, offline, a conflict; and why it can't sync, when it can't. */
export function lineOf(v: Pick<MyFilesView, "state" | "need" | "other" | "saving" | "pending" | "conflicts" | "message" | "quota" | "tooLarge" | "unread" | "noRoom" | "nameTaken" | "tooLong" | "over" | "lost" | "trouble" | "deletions" | "replaced" | "coming" | "full" | "stored" | "waits"> & { held?: number }): string {
  const waiting = v.pending > 0 ? `${plural(v.pending, "change")} waiting to sync` : "";
  let s: string;
  switch (v.state) {
    case "starting": s = "opening…"; break;
    case "unavailable": s = "on this device"; break;
    case "other-account": s = "this browser holds another account's My files: nothing is synced for you here"; break;
    case "other-sync": s = !v.other?.on ? "not synced" : v.other.otherAccount ? "synced with another account" : "synced by the notebook page"; break;
    case "locked": s = `${v.need ? LOCKED[v.need] : v.saving ? `not syncing yet: ${nameOf(v.saving)} is still being saved in this browser` : "not syncing yet"}${waiting ? ` · ${waiting}` : ""}`; break;
    case "offline": s = `offline · ${waiting || "every change is saved in this browser"}`; break;
    case "syncing": s = v.pending > 0 ? `saving ${plural(v.pending, "change")} to Cloud…` : "checking Cloud…"; break;
    case "waiting": s = waiting; break;
    case "saved": s = v.trouble ? "not everything is synced" : "saved"; break;
    case "error": s = v.quota ? `this browser's storage is full: nothing was lost; free some space${waiting ? ` · ${waiting}` : ""}` : v.waits !== undefined ? `${v.message}${waiting ? ` · ${waiting}` : ""}${longWait(v.waits) ? ` · nothing has been saved in Cloud since ${longWait(v.waits)}` : ""}` : v.full ? `${v.message}${waiting ? ` · ${waiting}` : ""}` : `couldn't sync: ${v.message ?? "unknown error"}${waiting ? ` · ${waiting}` : ""}`; break;
    case "missing": s = "My files is missing in Cloud: every file is kept here, nothing is synced"; break;
    case "compaction": s = `Cloud needs tidying before more changes go up: your files are kept here${waiting ? ` · ${waiting}` : ""}`; break;
  }
  // (also after Not now, or while the notice says something else: "saved" alone would be taken for these too)
  if (v.held && v.state !== "other-account" && v.state !== "unavailable") s += ` · ${plural(v.held, "file")} only in this browser`;
  if (v.stored && v.stored >= 80 && !v.full) s += ` · Cloud is ${v.stored} % full`;
  if (v.conflicts.length) s += ` · conflict: both versions kept (${v.conflicts.length === 1 ? nameOf(v.conflicts[0]) : plural(v.conflicts.length, "copy", "copies")})`;
  if (v.tooLarge?.length) s += ` · kept only here, too large for Cloud (over 64 MiB): ${v.tooLarge.length === 1 ? nameOf(v.tooLarge[0]) : plural(v.tooLarge.length, "file")}`;
  if (v.unread?.length) s += ` · only in Cloud, can't be opened here: ${v.unread.length === 1 ? nameOf(v.unread[0]) : plural(v.unread.length, "file")}`;
  if (v.noRoom?.length) s += ` · ${v.noRoom.length === 1 ? `${nameOf(v.noRoom[0])} is` : `${plural(v.noRoom.length, "file")} are`} only in Cloud: this browser, or a folder in it, holds as many files as it can. Nothing was lost`;
  if (v.nameTaken?.length) s += ` · not synced, something else has the name (rename one): ${v.nameTaken.length === 1 ? nameOf(v.nameTaken[0]) : plural(v.nameTaken.length, "file")}`;
  if (v.tooLong?.length) s += ` · not synced, Cloud has another version and the path is too long to keep both (rename or move it): ${v.tooLong.length === 1 ? nameOf(v.tooLong[0]) : plural(v.tooLong.length, "file")}`;
  if (v.lost?.length) s += ` · couldn't be found in Cloud any more: ${v.lost.length === 1 ? nameOf(v.lost[0]) : plural(v.lost.length, "file")}`;
  const left = Object.keys(v.trouble ?? {}), swapped = v.replaced ?? [], many = (v.deletions ?? 0) + swapped.length;
  const waits = [v.deletions ? plural(v.deletions, "deletion") : "", swapped.length ? `the new ${swapped.slice(0, 3).map(nameOf).join(", ")}${swapped.length > 3 ? ` and ${swapped.length - 3} more` : ""}` : ""].filter(Boolean).join(" and ").replace(/^the/, "The");
  if (left.length) s += ` · ${left.length === 1 ? `${nameOf(left[0])}: ${whyLeft(v.trouble![left[0]])}` : `${plural(left.length, "file")} couldn't be synced (${left.slice(0, 3).map(nameOf).join(", ")}${left.length > 3 ? ", …" : ""})`}; ${left.length === 1 ? "it stays as it is" : "they stay as they are"} here and in Cloud${["saved", "waiting", "syncing"].includes(v.state) ? `, and the sync tries again. ${waits ? `${waits} ${many === 1 ? "waits" : "wait"} till then: ${left.length === 1 ? "it" : "one of them"} may be ${many === 1 ? "the file that was there" : "one of the files that were there"}, renamed. ` : ""}Everything else goes on` : ""}`;
  if (v.coming) s += v.coming.full ? ` · no room on this device for ${plural(v.coming.files, "file")} you keep here` : ` · ${plural(v.coming.files, "file")} still to come to this device`;
  // (nothing is lost, nor sent over: a folder this large is a host's to show)
  if (v.over?.length) s += ` · too many files to list them all here (open it on one of your computers): ${v.over.length === 1 && v.over[0] !== EVERY ? nameOf(v.over[0]) || "My files" : v.over.includes(EVERY) ? "My files" : plural(v.over.length, "folder")}`;
  return s;
}

type Msg =
  | { t: "view"; view: MyFilesView; tooLargeAt?: Record<string, string> }
  | { t: "view?" }
  | { t: "flush"; id: string }
  | { t: "flushed"; id: string; pending: number | null }
  /** a tab that doesn't sync is visible: others' changes are looked for, also while the one that does is hidden */
  | { t: "look" }
  /** the binding changed in another tab (files moved into My files): counted again, synced by the holder */
  | { t: "changed" }
  /** the sync just kept both versions of these files: each tab may say so */
  | { t: "copied"; paths: string[] }
  /** this browser's keys changed in another tab (set up, approved): each looks again; `gone`: forgotten there, so each closes
   *  at once, before it looks */
  | { t: "keys"; gone?: true }
  /** another tab is about to delete this browser's copies: the files open here are let go of first… */
  | { t: "leave"; id: string }
  /** …which tab `tab` has open, still (`done`: it has let go of all it could) */
  | { t: "open"; id: string; tab: string; files: string[]; done: boolean }
  /** which of these files does each tab have open? */
  | { t: "using?"; id: string }
  | { t: "using"; id: string; tab: string; files: string[] | null }
  /** another tab deletes this browser's copies: this one stops, and starts again once that is done */
  | { t: "clear" };

/** (the workspace's own limits, api.ts LIMITS: of a folder, or in all) */
const NO_ROOM = "its folder here, or this browser, has as many files as it can hold";
/** Whether Cloud refused for this browser isn't, or is no longer, one of the account's. */
const noAccess = (e: unknown) => e instanceof CloudError && (e.code === "device" || e.code === "removed");

/** Whether the last to make a conflict copy of the file at `path` was `device` (conflictName, cloud-volume.ts). */
const copyBy = (path: string, device: string) => /.* \(conflict, ([^()]*?)(?: \d+)?\)[^/]*$/.exec(path)?.[1] === device;

/** My files was closed while a start or an opening of before was still at it: that one does nothing more. */
class Closed extends Error {}
type Going = <T>(step: T | Promise<T>) => Promise<T>;

export class MyFiles {
  view: MyFilesView = { state: "starting", pending: 0, conflicts: [], held: 0, holder: false, line: "opening…" };
  sync: VolumeSync | null = null;
  binding: MyFilesBinding | null = null;
  private readonly h: MyFilesHost;
  private readonly client: CloudClient;
  private readonly store: BaseStore | null;
  private subs = new Set<(v: MyFilesView) => void>();
  /** Told the paths of conflict copies a sync just made, in every tab. */
  onCopied: ((paths: string[]) => void) | null = null;
  private ch: BroadcastChannel | null = null;
  private holderView: MyFilesView | null = null;
  private stopped = false;
  private releaseLock: (() => void) | null = null;
  /** the request for the lock that is this tab's now: one from before it last stopped isn't */
  private turn: object | null = null;
  private timers: (() => void)[] = [];
  private settle: ReturnType<typeof setTimeout> | null = null;
  /** a notebook was saved: the look that is to follow (watchNotebooks) */
  private docs: ReturnType<typeof setTimeout> | null = null;
  private counting: ReturnType<typeof setTimeout> | null = null;
  /** something changed while the count was read: read again */
  private countAgain = false;
  /** when the sync now running started */
  private askedAt = 0;
  /** what pastNow noted last, and for which volume */
  private past = "";
  /** when a sync last ended well, and the volume's generation then */
  private lookedAt = 0;
  private at = 0;
  /** Cloud's word that volumes move (the tab that syncs) */
  private feed: Feed | null = null;
  /** the newest generation it told of, not seen here yet, and when */
  private told: { generation: number; at: number } | null = null;
  /** the view as it was last given out */
  private given = "";
  private syncState: SyncState | null = null;
  /** files too large for Cloud, by path, at the SHA-256 they were too large at (a file changed since is waiting again) */
  private tooLarge = new Map<string, string>();
  private unlocking: Promise<boolean> | null = null;
  private opening: Promise<boolean> | null = null;
  /** keys that weren't there aren't looked for before this time */
  private keysAt = 0;
  private read: ReadBack | null = null;
  private reading: ReturnType<typeof setTimeout> | null = null;
  private copy: Copy | null = null;
  private room: Room | null = null;
  /** this browser's copies are being deleted: nothing syncs, and `alone` is told once no other tab does */
  private clearing: { alone: () => void } | null = null;
  /** …which only one tab does at a time, under a lock of its own, from before the open files are let go of until it's over */
  private cleared: (() => void) | null = null;
  /** this tab, as the others know it, by the lock it holds for as long as it lives */
  private readonly tab = Math.random().toString(36).slice(2);
  private leaveTab: (() => void) | null = null;
  /** the last such deletion this tab was asked to let go for, and what it still has open */
  private asked: { id: string; files: string[]; done: boolean } | null = null;
  /** this account's hash */
  private me = "";
  /** files made here from this time are this account's, while it is the one signed in here */
  private since: number | null = null;
  private observing = false;
  private claiming: ReturnType<typeof setTimeout> | null = null;
  private retrying = false;
  /** the start now running */
  private startRun: Promise<unknown> | null = null;
  /** another tab asks for a look at Cloud (the tab that syncs) */
  private lookNow: (() => void) | null = null;

  constructor(h: MyFilesHost) {
    this.h = h;
    this.client = h.client ?? new CloudClient("", { fetch: timedFetch });
    this.store = h.store ?? (typeof localStorage === "undefined" ? null : { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) });
  }

  onChange(f: (v: MyFilesView) => void): () => void {
    this.subs.add(f);
    f(this.view);
    return () => this.subs.delete(f);
  }
  private set(v: Partial<MyFilesView>) {
    const next = { ...this.view, ...v };
    if (next.state !== "other-sync") delete next.other;
    next.line = lineOf(next);
    this.view = next;
    // (as it was: nobody is told, and nothing is drawn again)
    const tooLargeAt = Object.fromEntries(this.tooLarge), given = JSON.stringify([next, tooLargeAt]);
    if (given === this.given) return;
    this.given = given;
    for (const f of this.subs) try { f(next); } catch (e) { console.warn("my files:", e); }
    if (next.holder) this.post({ t: "view", view: next, tooLargeAt });
  }
  private online() { return this.h.online ? this.h.online() : typeof navigator === "undefined" || navigator.onLine !== false; }
  private post(m: Msg) { try { this.ch?.postMessage(m); } catch {} }

  /** Opens My files for the account: unavailable, another account's, locked, or syncing (this tab or another). A start
   *  that fails (Cloud's error, no answer) says so and is tried again (MY_FILES.retryMs, and when back online). */
  start(): Promise<MyFilesView> {
    const run = this.startIt();
    this.startRun = run;
    return run;
  }
  private async startIt(): Promise<MyFilesView> {
    const going = this.going();
    try { return await this.startOnce(going); }
    catch (e) {
      if (this.stopped || e instanceof Closed) return this.view;
      const message = e instanceof Error ? e.message : String(e);
      this.set(this.online() && !/fetch|network|NetworkError|Load failed|in time/i.test(message) ? { state: "error", message } : { state: "offline", message });
      this.retryStart();
      return this.view;
    }
  }
  private async startOnce(going: Going): Promise<MyFilesView> {
    const { ws } = this.h;
    // (every request says this account: Cloud refuses it once another's session is the one signed in here)
    const me = (this.me = this.client.account = await going(accountHash(this.h.account)));
    this.since ??= this.h.since ?? Date.now();
    if (!this.ch && typeof BroadcastChannel === "function") {
      this.ch = new BroadcastChannel(this.channel());
      this.ch.onmessage = (ev) => void this.heard(ev.data as Msg);
    }
    this.liveTab();
    let bound = await going(readMyFiles(ws));
    if (bound === "unreadable") { this.set({ state: "error", message: "this browser's My files record can't be read; nothing is synced (reload, or see Storage)" }); return this.view; }
    // (another account's copy: nothing synced; the files made here meanwhile are this account's, never the other's)
    if (bound && bound.account !== me) { this.observe(); this.set({ state: "other-account" }); return this.view; }
    // (the account's own volume, asked once: no route here (404) is "unavailable", unless this browser is its copy
    //  already, which stays My files offline too; any other failure (offline) is retried as the browser comes back)
    let own: string | null | undefined, stranger = false;
    try { own = await going(this.client.ownVolume()); }
    catch (e) {
      if (e instanceof Closed) throw e;
      // (an account with keys, in a browser that has none of them: said, with what to do)
      if (noAccess(e) && !bound) stranger = true;
      else if (e instanceof CloudError && (e.status === 404 || e.status === 401 || (e.status === 403 && e.code !== "account")) && !bound) { this.set({ state: "unavailable" }); return this.view; }
      else if (!bound) { this.set({ state: "offline", message: e instanceof Error ? e.message : String(e) }); this.retryStart(); return this.view; }
    }
    let repo: Repo | null = null;
    let vid = bound?.vid ?? own ?? null;
    if (!bound) {
      // (the notebook page's sync is on here, or an earlier version left one: nothing of these files changes, and nothing is
      //  asked about keys in a browser that has none, until the person says that My files takes its place here, and what that
      //  one is bringing is here)
      await going(finishMove(ws, this.h.finishRead));
      const was = await going(otherSync(ws, me));
      if (was.other && !was.yes) {
        if (stranger) try { if ((await going(this.h.keys.need())) === "removed") { await going(this.h.keys.forget(true)); this.client.forget(); } } catch (e) { if (e instanceof Closed) throw e; console.warn("my files: keys", e); }
        return this.waitForOther(was.other);
      }
      if (stranger) return await going(this.waitFor(await going(this.h.keys.need())));
      // (not this account's copy yet: it becomes one only once its volume is open here, so a browser never set up or
      //  approved stays as it was, its workspace sync too)
      // (nor when another account, or nobody, is signed in here by the time it's open)
      const left = () => { this.h.keys.close(); this.client.forget(); return this.waitFor(null); };
      if (this.away()) return await going(left());
      try { ({ vid, repo } = await going(this.h.keys.open(own ?? null))); } catch (e) {
        if (e instanceof NoKeys) { this.set({ state: "unavailable" }); return this.view; }
        const need = e instanceof NeedsKeys ? e.need : noAccess(e) ? await going(this.h.keys.need()) : undefined;
        if (need === undefined) throw e;
        return await going(this.waitFor(need));
      }
      if (takes(was.other)) await going(bringRecords(ws));
      // (the account has files in Cloud: those made here before it came in go into a folder of their own)
      const cloud = await going(this.namesInCloud(vid, repo));
      const made = await going(this.bindNow(me, vid, was, cloud && placeFor(cloud, [...(await going(ws.list("/"))), ...(await going(ws.list("/Agents").catch(() => [])))], this.h.chats?.folders() ?? [])));
      // (a sync was turned on here, or off, meanwhile: looked at again)
      if (made === "changed") return await this.startOnce(going);
      bound = made;
      // (signed out meanwhile: it isn't one)
      if (!bound) return await going(left());
      if (bound === "unreadable" || bound.account !== me) { this.set({ state: bound !== "unreadable" ? "other-account" : "error" }); return this.view; }
    } else if (own && own !== bound.vid) {
      // (the account's own volume isn't the one this copy was made with: kept as it was, said; nothing synced)
      this.set({ state: "error", message: "this browser's copy belongs to another My files volume of your account; nothing is synced" });
      return this.view;
    }
    if (bound.bring) {
      if (this.away()) return await going(this.waitFor(null));
      // (a start before this one was cut off: nothing is moved, nor sent, before Cloud can be asked what names there are)
      if (!repo) try { ({ repo } = await going(this.h.keys.open(bound.vid))); } catch (e) {
        const need = e instanceof NeedsKeys ? e.need : noAccess(e) ? await going(this.h.keys.need()) : undefined;
        if (need === undefined) throw e;
        return await going(this.waitFor(need));
      }
      // (a file of them is still being saved: they go in a moment, all that is left of them, and it's said till then)
      try { bound = await going(this.bringIn(bound, repo)); } catch (e) {
        if (!(e instanceof StillSaved)) throw e;
        this.set({ state: "locked", need: undefined, saving: e.path });
        this.retryStart();
        return this.view;
      }
      this.set({ saving: undefined });
    }
    this.binding = bound;
    if (ws.ws.name === WS_DB) setFilesBound(me);
    ws.filesOf = me;
    await going(this.endOldSync());
    this.observe();
    this.attach(vid!, this.away() ? null : repo);
    return this.view;
  }

  /** Not opened yet, for `need`; looked at again after a while (an approval may be finished by the other browser alone). */
  private async waitFor(need: Need | null): Promise<MyFilesView> {
    this.set({ state: "locked", need: need ?? undefined });
    if (need === "removed") await this.going()(this.removed());
    this.retryStart(need === null || need === "finishing" ? MY_FILES.retryMs : 2 * MY_FILES.retryMs);
    return this.view;
  }

  /** These files are the notebook page's sync's, looked at again after a while: it may have been turned off, or have brought
   *  all its files by then. */
  private waitForOther(other: OtherSync): MyFilesView {
    this.set({ state: "other-sync", need: undefined, message: undefined, other });
    this.retryStart(2 * MY_FILES.retryMs);
    return this.view;
  }
  /** (other-sync) that sync as it is now, for who asks about it; null: there is none any more. */
  async lookOther(): Promise<Shown | null> {
    const { seen, other } = await otherSync(this.h.ws, this.me);
    if (other && this.view.state === "other-sync") this.set({ other });
    return other && { seen, other };
  }
  /** The person says that My files takes that sync's place in this browser, as it was `shown` to them: it goes on opening
   *  here, and that sync ends as this browser becomes My files' copy (bindHere), not before. Still "other-sync" after: it
   *  isn't as shown any more, or something is on its way. Null: another account, or nobody, is signed in here by now. */
  async useHere(shown: Shown): Promise<MyFilesView | null> {
    if (this.view.state !== "other-sync") return this.view;
    if (!(await sayInstead(this.h.ws, this.me, shown, () => this.away()))) return this.away() ? null : this.view;
    await this.unlocking;
    if (!(await this.unlock())) this.post({ t: "keys" });
    return this.view;
  }

  // ---- whose files are whose (my-files-bind.ts owners)
  private signedIn(): string | null { return this.h.signedIn ? this.h.signedIn() : signedInHere(); }
  /** Whether another account, or nobody, is known to be signed in here. */
  private away(): boolean { const who = this.signedIn(); return who !== null && who !== this.me; }
  /** Whether files made now are this account's: it is the one signed in here (never one this tab only remembers). */
  private following(): boolean { return !!this.me && this.signedIn() === this.me; }
  /** Made while this account was signed in here: since it was read as the one (moved on whenever another account, or
   *  nobody, was in between). */
  private madeHere(e: Entry): boolean {
    return e.kind !== "folder" && !e.trashed && !e.cloud && !DRIVE_FOLDER.test(e.path.slice(1)) && this.following() && e.created >= Math.max(this.since ?? Infinity, signedInSince());
  }
  private claimable(e: Entry): boolean { return this.madeHere(e) && e.created < unreadSince(); }
  /** Made while a page here has asked who is signed in and has no answer yet: this account's once it's read as the same
   *  one, another's if not. Counted as waiting until then, and not sent. */
  private undecided(e: Entry): boolean { return this.madeHere(e) && e.created >= unreadSince(); }
  /** The files made here while this account is signed in, given to it (those nobody owns, not held): the binding after. */
  private async claim(entries: Entry[]): Promise<MyFilesBinding | null> {
    const { ws } = this.h;
    await takeMade(ws);
    let b = await readMyFiles(ws);
    if (!b || b === "unreadable") return null;
    if (!this.following()) return b;
    if (b.account === this.me && b.first?.length) b = await this.changedFirst(b, entries);
    const held = new Set(b.held), known = ownersOf(b);
    const ids = entries.filter((e) => this.claimable(e)).map((e) => identOf(e)).filter((id) => !held.has(id) && !known.has(id));
    if (!ids.length) return b;
    const after = await updateMyFiles(ws, (cur) => {
      if (!cur || cur === "unreadable" || !this.following()) return undefined;
      const h = new Set(cur.held);
      return claimFor(cur, this.me, ids.filter((id) => !h.has(id)));
    });
    return after && after !== "unreadable" ? after : b;
  }
  /** The notebooks a first visit made that somebody has changed or moved since are files like others: this account's, or
   *  held back if another was signed in here then. The binding after. (One in Trash, or not to be read now, waits.) */
  private async changedFirst(b: MyFilesBinding, entries: Entry[]): Promise<MyFilesBinding> {
    const first = new Set(b.first), mine: string[] = [], held: string[] = [];
    for (const e of entries) {
      if (!first.has(identOf(e)) || e.trashed || within(e.path, TRASH) || e.missing) continue;
      if (await untouched(this.h.ws, e).catch(() => true)) continue;
      (awayFrom(this.me, e.updated) ? held : mine).push(identOf(e));
    }
    if (!mine.length && !held.length) return b;
    const after = await updateMyFiles(this.h.ws, (cur) => (cur && cur !== "unreadable" && this.following() ? this.taken(cur, mine, held) : undefined));
    return after && after !== "unreadable" ? after : b;
  }
  /** `cur` with these of a first visit's this account's, and those no longer a first visit's. */
  private taken(cur: MyFilesBinding, mine: string[], held: string[] = []): MyFilesBinding {
    const was = new Set(cur.first), out = new Set(mine.filter((id) => was.has(id))), no = new Set([...mine, ...held]);
    const next = { ...cur, held: cur.held.filter((id) => !out.has(id)), first: cur.first?.filter((id) => !no.has(id)) };
    return claimFor(next, this.me, out) ?? next;
  }
  /** Those of these entries that a first visit made and nobody has changed. */
  private async asFirst(entries: Entry[]): Promise<Set<Entry>> {
    const b = await readMyFiles(this.h.ws), out = new Set<Entry>();
    if (!b || b === "unreadable" || b.account !== this.me || !b.first?.length) return out;
    const first = new Set(b.first);
    for (const e of entries) if (first.has(identOf(e)) && (await untouched(this.h.ws, e).catch(() => false))) out.add(e);
    return out;
  }
  /** Which files are this account's, to send (the sync asks at each listing, and before any file is read or written). */
  private async owned(entries: Entry[]): Promise<(e: Entry) => boolean> {
    const b = await this.claim(entries);
    if (!b || b.account !== this.me) return () => false;
    const held = new Set(b.held), owners = ownersOf(b), me = this.me;
    // (one listed here without its contents, or fetched since: the volume's in its mark)
    return (e) => { const id = identOf(e); return !held.has(id) && (owners.get(id) === me || e.cloud?.vid === b.vid); };
  }
  /** A file pulled from this account's My files, new here: its. */
  private async adopt(e: Entry) {
    await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable" || cur.account !== this.me) return undefined;
      // (put in the place of one that a first visit made)
      return cur.first?.includes(identOf(e)) ? this.taken(cur, [identOf(e)]) : claimFor(cur, this.me, [identOf(e)]);
    });
  }
  /** A file of this account's changed while another was signed in here: held back, until the person moves it. */
  private async disown(e: Entry) {
    const id = identOf(e);
    await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable") return undefined;
      const owners = Object.fromEntries(Object.entries(cur.owners ?? {}).map(([a, ids]) => [a, ids.filter((x) => x !== id)]));
      return { ...cur, owners, held: [...cur.held.filter((x) => x !== id), id] };
    });
  }
  /** Files made in any tab, given to the account signed in here as they're made; who is signed in followed as it changes. */
  private observe() {
    if (this.observing) return;
    this.observing = true;
    const { ws } = this.h;
    const soon = () => {
      if (this.claiming || this.stopped) return;
      this.claiming = setTimeout(() => {
        this.claiming = null;
        if (this.stopped) return;
        void ws.list("/", { recursive: true }).then((entries) => this.claim(entries)).catch((e) => console.warn("my files: owners", e));
      }, Math.min(MY_FILES.countMs, 100));
    };
    this.timers.push(ws.watch(soon));
    if (typeof addEventListener === "function") {
      const changed = () => { this.lockIfAway(); soon(); this.recount(); this.kick(MY_FILES.settleMs); };
      const storage = (ev: StorageEvent) => { if (ev.key === SIGNED_IN_KEY || ev.key === UNREAD_KEY || ev.key === null) changed(); };
      // (another tab says it by its storage, this one by an event)
      addEventListener("storage", storage);
      addEventListener(SIGNED_IN_EVENT, changed);
      this.timers.push(() => { removeEventListener("storage", storage); removeEventListener(SIGNED_IN_EVENT, changed); });
    }
    this.timers.push(() => { if (this.claiming) clearTimeout(this.claiming); this.claiming = null; });
  }

  /** Another account, or nobody, is signed in here now: the volume closed and its keys forgotten, in every tab; this
   *  account signed in again, it's opened again. */
  private lockIfAway() {
    if (!this.sync || !this.away()) return;
    this.forgetPast();
    this.h.keys.close();
    this.client.forget();
    this.keysAt = 0;
    this.sync.setRepo(null);
    this.feed?.stop();
    this.onSyncState(this.syncState);
  }
  /** Every file here given the id it is known by from now on, before whose it is is written down: a file from before files
   *  had ids is known by its path only until it's moved to the new store. */
  private async withIds() {
    const { ws } = this.h;
    for (const e of await this.everything()) if (e.kind === "file" && !e.fid) await ws.locked(() => ws.migrateOne(e));
  }
  /** Everything changed here before `before` is in Cloud: what other accounts' turns that ended by then changed has been seen
   *  to. (Not written, they count on: only more is held back.) */
  private pastNow(before: number) {
    const { ws } = this.h, vid = this.sync?.vid, past = awayPast(this.me, before).join("\n"), noted = `${vid}\n${past}`;
    if (vid && past && noted !== this.past) void notePast(ws, vid, (was) => awayPast(this.me, before, was)).then(() => { this.past = noted; }, () => {});
  }
  /** Every entry here, Trash's too. */
  private async everything(): Promise<Entry[]> {
    const { ws } = this.h;
    return [...(await ws.list("/", { recursive: true })), ...(await ws.list(TRASH, { recursive: true }))];
  }
  /** This workspace made the account's copy of `vid`, in one transaction: the files here now held back, those in Trash too
   *  (one restored later is held, like any other from before), and another sync here off (my-files-other.ts). */
  private async bindNow(account: string, vid: string, was: Was, into: Place | null) {
    await this.withIds();
    const mine = (e: Entry) => e.kind !== "folder" && !DRIVE_FOLDER.test(e.path.slice(1)), first = new Set<string>();
    for (const e of await this.everything()) if (mine(e) && (await untouched(this.h.ws, e).catch(() => false))) first.add(identOf(e));
    return bindHere(this.h.ws, { account, vid }, was, () => this.away(), mine, first, into);
  }
  /** The names in Cloud now, for where these files go; null: it has none. */
  private async namesInCloud(vid: string, repo: Repo | null): Promise<InCloud | null> {
    const { client } = this, head = await client.head(vid);
    return head.snapshot && repo ? namesIn(repo, head, keepParts(volumeFetch(client, vid), 32 << 20)) : null;
  }
  /** The files made here before the first sign-in, moved into the folder they go into, then the account's (`bring`). One that
   *  can't be moved stays where it is, held, as any other from before. Cut off in between, all of them are held still, and the
   *  next start goes on; one tab at a time. The binding after. */
  private async bringIn(b: MyFilesBinding, repo: Repo): Promise<MyFilesBinding> {
    const { ws } = this.h, locks = this.h.locks === undefined ? globalThis.navigator?.locks : this.h.locks;
    const list = () => ws.list("/", { recursive: true }), moves = (from: string, to: string) => this.goes(from, to);
    const run = async (): Promise<MyFilesBinding> => {
      const now = await readMyFiles(ws);
      if (!now || now === "unreadable") return b;
      if (now.account !== this.me || !now.bring || !stillIn(this.me)) return now;
      // (one the person has moved into My files meanwhile is there, where it was)
      const held = new Set(now.held), ids = new Set(now.bring.ids.filter((id) => held.has(id)));
      const { was = [] } = now.bring;
      let { into, stay = [] } = now.bring;
      // (looked at again once all are there: another device may have made a folder of that name, or a chat's, meanwhile. One that
      //  comes after that is met by the sync, and what both have in it stays theirs: `met`)
      for (;;) {
        const cloud = (await this.namesInCloud(b.vid, repo)) ?? { top: [], agents: [] }, may = canStay(cloud, stay);
        if (freeOf(into, cloud.top) === into && may.length === stay.length && into === now.bring.into && !was.length && (await this.allIn(ids, into, stay))) break;
        // (the name first, then what is moved for it: cut off in between, the next start knows both)
        let to = into;
        if (freeOf(into, cloud.top) !== into) {
          to = freeOf(into.replace(/ \(\d+\)$/, ""), [...cloud.top, ...(await ws.list("/")).map((e) => fileName(e.path))]);
          was.push(into);
        }
        const next = await updateMyFiles(ws, (cur) => (cur && cur !== "unreadable" && cur.account === this.me && cur.bring ? { ...cur, bring: { ids: cur.bring.ids, into: to, ...(may.length ? { stay: may } : {}), ...(was.length ? { was } : {}) } } : undefined));
        if (!next || next === "unreadable" || !next.bring) return next && next !== "unreadable" ? next : b;
        [into, stay] = [to, may];
        // (what is in the folder already goes with it: whole, or, where a start before this one was cut off, what is left of it)
        for (const w of was) {
          const from = "/" + w;
          if (!(await ws.stat(from))) continue;
          if (!(await ws.stat("/" + into))) await moves(from, "/" + into);
          else await this.moveInto((await ws.list(from)).map((e) => e.path), from, "/" + into);
        }
        await this.moveInto(await this.tops(ids, "/" + into, stay), "", "/" + into);
        await this.chatsFollow(into, was);
        if (!stillIn(this.me)) return next;
        const done = await updateMyFiles(ws, (cur) => {
          if (!cur || cur === "unreadable" || cur.account !== this.me || !cur.bring) return undefined;
          const { was: _, ...bring } = cur.bring;
          return { ...cur, bring };
        });
        if (!done || done === "unreadable" || !done.bring) return next;
        now.bring = done.bring;
        was.length = 0;
        // (what couldn't be moved stays, held)
        const left = new Set((await list()).filter((e) => ids.has(identOf(e)) && !within(e.path, "/" + into) && !stay.some((d) => within(e.path, d))).map((e) => identOf(e)));
        for (const id of left) ids.delete(id);
      }
      if (!stillIn(this.me)) return now;
      // (all of it moved by a start that was cut off before it had told)
      await this.chatsFollow(into, was);
      const folder = "/" + into, there = (await this.everything()).filter((e) => ids.has(identOf(e))).map((e) => identOf(e)), moved = new Set(there);
      const some = (await list()).some((e) => moved.has(identOf(e)) && within(e.path, folder));
      const after = await updateMyFiles(ws, (cur) => {
        if (!cur || cur === "unreadable" || cur.account !== this.me || !cur.bring || !stillIn(this.me)) return undefined;
        const { bring: _, ...rest } = cur, next = { ...rest, held: cur.held.filter((id) => !moved.has(id)), ...(there.length ? { brought: { ids: there, ...(some ? { into } : {}) } } : {}) };
        return claimFor(next, this.me, there) ?? next;
      });
      return after && after !== "unreadable" ? after : b;
    };
    return locks ? locks.request("sagebrush-myfiles-bring:" + ws.ws.name, run) : run();
  }
  /** Whether each of these files that is here, but for those in Trash, is in the folder `into` or in one of `stay`. */
  private async allIn(ids: ReadonlySet<string>, into: string, stay: string[]): Promise<boolean> {
    return (await this.h.ws.list("/", { recursive: true })).every((e) => !ids.has(identOf(e)) || within(e.path, "/" + into) || stay.some((d) => within(e.path, d)));
  }
  /** What is to be moved for these files to be in `folder`: each file or folder at the top that has one of them, whole (what
   *  else is in it moves along, and stays held), but for one with a folder in it that stays, or a drive's: what else that has. */
  private async tops(ids: ReadonlySet<string>, folder: string, stay: string[]): Promise<string[]> {
    const all = await this.h.ws.list("/", { recursive: true }), out = new Set<string>();
    const stays = (p: string) => stay.some((d) => within(p, d)) || DRIVE_FOLDER.test(p.slice(1)), parted = new Set<string>();
    for (const p of [...stay, ...all.map((e) => e.path).filter((q) => DRIVE_FOLDER.test(q.slice(1)))]) for (let d = parentOf(p); d !== "/"; d = parentOf(d)) parted.add(d);
    for (const e of all) {
      if (!ids.has(identOf(e)) || within(e.path, folder) || stays(e.path)) continue;
      const l = e.path.split("/");
      let n = 2;
      while (n < l.length && parted.has(l.slice(0, n).join("/"))) n++;
      out.add(l.slice(0, n).join("/"));
    }
    return [...out];
  }
  /** One moved, and what is open of it with it. False: it wasn't, the person has signed out meanwhile. */
  private async goes(from: string, to: string): Promise<boolean> {
    const then = this.h.chats?.moving?.(from);
    // (what is typed in it, and is on its way into the file as it is now, is there first; else none of these go yet)
    if (then?.held && !(await then.held)) { then(null); throw new StillSaved(from); }
    if (!stillIn(this.me)) { then?.(null); return false; }
    try { await this.h.ws.rename(from, to, { retitle: false }); } catch (e) { then?.(null); throw e; }
    then?.(to);
    return true;
  }
  /** Each of `paths`, in `from`, at the same place in `folder`, under a free name there. */
  private async moveInto(paths: string[], from: string, folder: string): Promise<void> {
    const { ws } = this.h;
    for (const p of paths) {
      if (!stillIn(this.me)) return;
      try {
        const dir = folder + p.slice(from.length, p.lastIndexOf("/"));
        for (let k = 2; k <= dir.split("/").length; k++) { const d = dir.split("/").slice(0, k).join("/"); if (!(await ws.stat(d))) await ws.mkdir(d); }
        const names = new Set((await ws.list(dir)).map((e) => e.path)), to = freePath(dir, ...splitExt(fileName(p)), (q) => names.has(q));
        if (!to) continue;
        if (await this.goes(p, to)) this.h.chats?.moved(p, to);
      } catch (e) { if (e instanceof StillSaved) throw e; console.warn("my files: not moved into its folder, so only in this browser:", e); }
    }
  }
  /** A chat whose folder isn't where it was goes on where it is by now, in `into`: moved there now, or by a start that was cut off.
   *  So does what is open beside one. */
  private async chatsFollow(into: string, was: string[]): Promise<void> {
    const { ws, chats } = this.h;
    const folders = new Set(chats?.folders());
    for (const f of new Set([...folders, ...(chats?.tabs?.() ?? [])])) {
      if (await ws.stat(f)) continue;
      const w = was.find((x) => within(f, "/" + x)), to = "/" + into + (w === undefined ? f : f.slice(w.length + 1));
      if (await ws.stat(to)) folders.has(f) ? chats!.moved(f, to) : chats!.moving?.(f)(to);
    }
  }
  /** Those files stay in My files: nothing is said of them any more. */
  async keepBrought(): Promise<void> {
    await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable" || cur.account !== this.me || !cur.brought) return undefined;
      const { brought: _, ...rest } = cur;
      return rest;
    });
    this.post({ t: "changed" });
    this.recount();
  }
  /** …or are taken back: here they stay, where and as they are now, only in this browser; in Cloud they go to Trash, by the next
   *  sync that gets through (Files.list `back`). How many. */
  async undoBrought(): Promise<number> {
    const { ws } = this.h, all = (await this.everything()).map((e) => ({ id: identOf(e), trashed: !!e.trashed || within(e.path, TRASH) }));
    const here = new Set(all.map((e) => e.id)), shown = new Set(all.filter((e) => !e.trashed).map((e) => e.id));
    let n = 0;
    await updateMyFiles(ws, (cur) => {
      if (!cur || cur === "unreadable" || cur.account !== this.me || !cur.brought) return undefined;
      const { brought, ...rest } = cur, owners = ownersOf(cur), ids = brought.ids.filter((id) => here.has(id) && owners.get(id) === this.me), out = new Set(ids);
      // (one in Trash here is held and taken back too: that it went there may not be in Cloud yet, and it may be put back before it is)
      n = ids.filter((id) => shown.has(id)).length;
      return { ...rest, held: [...cur.held.filter((id) => !out.has(id)), ...ids], back: [...new Set([...(cur.back ?? []), ...ids])],
        owners: Object.fromEntries(Object.entries(cur.owners ?? {}).map(([a, l]) => [a, l.filter((id) => !out.has(id))])) };
    });
    this.post({ t: "changed" });
    this.recount();
    this.kick(0);
    return n;
  }
  private async takenBack(): Promise<ReadonlySet<string>> {
    const b = await readMyFiles(this.h.ws);
    return new Set(b && b !== "unreadable" && b.account === this.me ? b.back : undefined);
  }
  /** One of those that was another device's too, before this browser sent it: it stays in Cloud if they are taken back. */
  private async met(ident: string): Promise<void> {
    await updateMyFiles(this.h.ws, (cur) => (!cur || cur === "unreadable" || cur.account !== this.me || !cur.brought?.ids.includes(ident) ? undefined : { ...cur, brought: { ...cur.brought, ids: cur.brought.ids.filter((id) => id !== ident) } }));
  }
  private async tookBack(idents: string[]): Promise<void> {
    const gone = new Set(idents);
    await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable" || !cur.back) return undefined;
      const { back, ...rest } = cur, left = back.filter((id) => !gone.has(id));
      return left.length ? { ...rest, back: left } : rest;
    });
  }
  /** The workspace's own sync ended here: its lease turned off, so that no save is noted or kept for it any more, what it
   *  kept let go, and its owners, in every tab, told to look again (bound, they stop). At each start: one cut off between
   *  the binding and this is made good by the next. */
  private async endOldSync() {
    await syncOffIf(this.h.ws, undefined, "myfiles");
    this.h.nudgeWorkspaceSync?.();
  }

  /** The start tried again: when the browser is back online, or after MY_FILES.retryMs (a Cloud that answered an error
   *  and a browser that never went offline), once at a time. */
  private retryStart(ms = MY_FILES.retryMs) {
    if (this.retrying || this.stopped) return;
    this.retrying = true;
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = () => { if (t) clearTimeout(t); t = null; if (typeof removeEventListener === "function") removeEventListener("online", again); };
    const again = () => { off(); this.retrying = false; if (!this.stopped && !this.sync) void this.start(); };
    if (typeof addEventListener === "function") addEventListener("online", again);
    t = setTimeout(again, ms);
    this.timers.push(() => { off(); this.retrying = false; });
  }

  /** This browser's keys changed (set up, approved, confirmed): opened again now, in every tab. Whether My files opened.
   *  `gone`: its key was forgotten here: every tab closes first, this one too, and then looks. */
  unlock(told = false, gone = false): Promise<boolean> {
    if (gone) { this.post({ t: "keys", gone }); return this.closeAndLook(); }
    return (this.unlocking ??= (async () => {
      try {
        this.keysAt = 0;
        this.client.forget();
        if (!this.sync) await this.restart();
        else if (await this.ensureRepo()) this.kick(0);
        const open = !!this.sync?.unlocked;
        if (open && !told) this.post({ t: "keys" });
        return open;
      } finally { this.unlocking = null; }
    })());
  }
  /** This browser's key was forgotten, here or in another tab: nothing more is sent with the one in memory here, whatever became of
   *  the look after it; every file stays. Opened again once a look finds that this browser may, and looked for again until
   *  one has said something. Whether the first look opened it. */
  private async closeAndLook(): Promise<boolean> {
    const { sync } = this, run = ++this.closes;
    this.h.keys.close();
    this.client.forget();
    sync?.setRepo(null);
    this.set({ state: "locked", need: undefined });
    // (an opening begun before this doesn't open it any more; it's waited for, or the look below would be that one)
    await Promise.allSettled([this.opening, this.unlocking]);
    const look = async () => {
      if (this.stopped || this.clearing || this.sync !== sync || run !== this.closes) return false;
      const open = await this.unlock(true).catch(() => false);
      if (!open && !this.view.need) setTimeout(() => void look(), MY_FILES.retryMs);
      return open;
    };
    return look();
  }
  private closes = 0;
  /** For a start or an opening that begins now: each of its steps is awaited through this, which throws Closed once My files
   *  was closed, or this tab's part in it ended or begun anew, since. */
  private going(): Going {
    const { closes } = this;
    return async (step) => {
      await Promise.allSettled([step]);
      if (closes !== this.closes) throw new Closed();
      return step;
    };
  }
  private async restart() {
    this.halt();
    this.stopped = false;
    this.observing = false;
    await this.start();
  }
  private channel() { return "sagebrush-myfiles:" + this.h.ws.ws.name; }
  private locks(): LockManager | null { return this.h.locks === undefined ? (typeof navigator !== "undefined" ? navigator.locks : null) : this.h.locks; }
  /** This tab known to the others from now on, until it goes. */
  private liveTab() {
    if (this.leaveTab) return;
    let gone = false, release: (() => void) | null = null;
    this.leaveTab = () => { gone = true; release?.(); this.leaveTab = null; };
    void this.locks()?.request(`${this.channel()}:tab:${this.tab}`, () => new Promise<void>((r) => { if (gone) r(); else release = r; })).catch((e) => console.warn("my files: lock", e));
  }

  /** What the files here take, and may: `chosen` by the person, or (null) as much as this browser has room for, `auto`.
   *  Null: this browser holds them all. */
  async space(): Promise<{ taken: number; chosen: Setting; auto: number } | null> {
    if (!this.room) return null;
    const est = await navigator.storage?.estimate?.().catch(() => undefined);
    return { taken: await this.room.taken(), chosen: setting(this.store), auto: roomOf(null, est?.quota, isPhone()) };
  }
  setSpace(s: Setting) {
    choose(this.store, s);
    this.post({ t: "changed" });
    this.kick(0);
  }

  /** The account's own volume, as Cloud says. */
  own(): Promise<string | null> { return this.client.ownVolume(); }

  /** The account's browsers changed, or this browser's keys: whether this one was removed, looked at now rather than at the
   *  next sync; or has to be approved: then nothing more is sent, and every file stays. */
  async recheck(): Promise<void> {
    if (!this.sync || this.clearing || this.leaving || this.away()) return;
    const need = await this.h.keys.need();
    if ((need !== "removed" && need !== "approve") || !this.sync || this.clearing) return;
    if (need === "approve" && !this.sync.unlocked) return;
    this.sync.setRepo(null);
    this.client.forget();
    this.set({ state: "locked", need });
    if (need === "removed") await this.removed();
  }

  // ---- the end of this browser's copy
  /** The copies here of what is in Cloud for certain (my-files-read.ts) deleted, with their history; what was never read
   *  back from there, was changed since, or isn't My files' stays, and so does Trash; so does what a tab still has open
   *  (`open`), for what is typed there may not be in it yet, and one with typed text beside it that isn't in it (`typed`). Every tab lets go of its open files first, each saved or kept in
   *  a copy, and none syncs meanwhile, or nothing is deleted. `read`: what isn't in Cloud yet is sent first, and what wasn't
   *  read back is. Afterwards this browser is a copy that has nothing yet but what the person did and Cloud hasn't: a file
   *  they removed is still to be removed there (VolumeSync.forget). `hold`: once done, no tab goes on until this page is gone
   *  (a sign-out) or starts again. Cloud is asked for all of it right before (ReadBack.inCloud): what isn't there, or no answer,
   *  and nothing is deleted, here or of what is kept beside the files (`why`). `closed`: this browser can't open what is in Cloud,
   *  so can't tell, and nothing is deleted either; "page": this page's own core is of before, and can't. `at`: told how many of how
   *  many were looked at. `done`: false, nothing was deleted.
   *  `long`: those that stay because their names are too long to go through Trash; `trash`: the ones of them that could go
   *  if Trash were empty. */
  async clear(o: { read?: boolean; hold?: boolean; closed?: boolean; at?: (n: number, of: number) => void } = {}): Promise<{ done: boolean; wiped: number; kept: number; open: string[]; typed: string[]; long?: string[]; trash?: string[]; why?: "asked" | "missing" | "closed" | "page" }> {
    const none = async () => ({ done: false, wiped: 0, kept: await this.left(), open: [], typed: [] });
    if (!this.sync || this.clearing || !(await this.only())) return none();
    let done = false;
    try {
      if (o.closed) {
        this.clearing = { alone: () => {} };
        this.post({ t: "clear" });
        done = true;
        return { ...(await none()), done };
      }
      const open = await this.letGo();
      if (!open) return await none();
      if (o.read) await this.flush();
      const sync = this.sync, read = this.read, copy = this.copy;
      if (!sync || !read || !copy || this.clearing) return await none();
      const alone = new Promise<boolean>((yes) => {
        this.clearing = { alone: () => yes(true) };
        setTimeout(() => yes(false), MY_FILES.aloneMs);
      });
      this.post({ t: "clear" });
      // (the lock of the tab that syncs is this one's from here to the end: no other syncs without it)
      const mine = !!this.releaseLock || !this.locks();
      if (mine) this.clearing!.alone();
      if (!(await alone)) return await none();
      if (this.settle) clearTimeout(this.settle);
      await sync.ended();
      if (!mine) await read.caughtUp();
      if (o.read && this.online()) await Promise.race([read.check(), new Promise<void>((r) => setTimeout(r, MY_FILES.aloneMs))]).catch((e) => console.warn("my files: read back", e));
      const files = await read.files();
      const stay = open.filter((p) => files.delete(p.slice(1).normalize("NFC")));
      const typed = (await typedBeside(this.h.ws)).filter((p) => files.delete(p.slice(1).normalize("NFC")));
      const sure = await read.inCloud(files, (n) => o.at?.(n, files.size)).catch((e) => { console.warn("my files: is it all in Cloud?", e); return e instanceof NotWhole ? "missing" as const : e instanceof NeedsKeys || this.view.need ? "closed" as const : (e as { kind?: string })?.kind === "Unsupported" ? "page" as const : "asked" as const; });
      if (typeof sure === "string") {
        // (another account may be signed in here before the next sync)
        await sync.keepRemoved().catch((e) => console.warn("my files: what was removed here", e));
        return { ...(await none()), why: sure };
      }
      this.quiet();
      this.forgetPast();
      // (first: a file missing here is no removal from then on)
      const go = await sync.forget(sure);
      read.forget();
      const long: { path: string; trash: boolean }[] = [], wiped = await copy.wipe(go, long);
      // (none deleted: what is kept of Cloud's index stays too)
      if (wiped) await Promise.all([this.index?.drop(), this.looked?.drop()]).catch((e) => console.warn("my files: the index kept here", e));
      done = true;
      this.keepNotes([]);
      return { done, wiped, kept: await this.left(), open: stay, typed, ...(long.length ? { long: long.map((x) => x.path), trash: long.filter((x) => x.trash).map((x) => x.path) } : {}) };
    } finally {
      if (!o.hold || !done) await this.goOn();
    }
  }
  /** This tab is the one that deletes, from now until `goOn` or its end: false, another one is at it. */
  private only(): Promise<boolean> {
    if (this.cleared) return Promise.resolve(false);
    return new Promise((ok) => {
      const locks = this.locks();
      if (!locks) { this.cleared = () => {}; return ok(true); }
      void locks.request(this.channel() + ":clear", { ifAvailable: true }, (lock) => (lock ? new Promise<void>((r) => { this.cleared = r; ok(true); }) : ok(false))).catch((e) => { console.warn("my files: lock", e); ok(false); });
    });
  }
  /** Once no tab deletes. */
  private over(): Promise<void> { return Promise.resolve(this.locks()?.request(this.channel() + ":clear", { mode: "shared" }, () => {})).then(() => {}, () => {}); }
  /** The deletion over, done or not: every tab goes on. */
  private async goOn() {
    const restart = this.clearing !== null;
    this.clearing = null;
    this.cleared?.();
    this.cleared = null;
    if (restart) await this.restart();
  }
  /** What every tab has open of these files let go of (each saved, or kept in a copy), MY_FILES.aloneMs at most: the paths of
   *  those still open. Null: a tab didn't say what it has open. */
  private async letGo(): Promise<string[] | null> {
    const id = Math.random().toString(36).slice(2), name = this.channel() + ":tab:", said = new Map<string, { files: string[]; done: boolean } | null>();
    const deadline = new Promise<void>((r) => setTimeout(r, MY_FILES.aloneMs));
    const own = this.h.leave?.(this.over()), here = { files: own?.files ?? [], done: !own };
    let look = () => {};
    const all = new Promise<void>((r) => { look = () => { if (here.done && [...said.values()].every((x) => x?.done)) r(); }; });
    const on = (ev: MessageEvent) => { const m = ev.data as Msg; if (m?.t === "open" && m.id === id) { said.set(m.tab, m); look(); } };
    const q = await this.locks()?.query?.();
    for (const l of [...(q?.held ?? []), ...(q?.pending ?? [])]) if (l.name?.startsWith(name) && l.name !== name + this.tab) said.set(l.name.slice(name.length), null);
    this.ch?.addEventListener("message", on);
    this.post({ t: "leave", id });
    const again = setInterval(() => this.post({ t: "leave", id }), MY_FILES.askMs);
    void own?.left.then((l) => { here.files = l; }, () => {}).then(() => { here.done = true; look(); });
    look();
    await Promise.race([all, deadline]);
    clearInterval(again);
    this.ch?.removeEventListener("message", on);
    const tabs = [here, ...said.values()];
    if (tabs.includes(null)) return null;
    // (and what the pages that show one document say they have open: nothing here tells what is typed there)
    const pages = await gatherPresence(() => [], MY_FILES.pagesMs, this.tab).catch(() => ({ procs: [] }));
    return [...new Set([...tabs.flatMap((x) => x!.files), ...pages.procs.flatMap((x) => (typeof x.path === "string" ? [x.path] : []))])];
  }
  /** What any tab, or a page that shows one document, has open of these files. Null: a tab didn't say. */
  private async openNow(): Promise<string[] | null> {
    const id = Math.random().toString(36).slice(2), name = this.channel() + ":tab:", said = new Map<string, string[] | null>(), mine = this.h.open?.();
    if (!mine) return null;
    let look = () => {};
    const all = new Promise<void>((r) => { look = () => { if ([...said.values()].every(Boolean)) r(); }; });
    const on = (ev: MessageEvent) => { const m = ev.data as Msg; if (m?.t === "using" && m.id === id) { said.set(m.tab, m.files); look(); } };
    this.ch?.addEventListener("message", on);
    const q = await this.locks()?.query?.();
    for (const l of [...(q?.held ?? []), ...(q?.pending ?? [])]) if (l.name?.startsWith(name) && l.name !== name + this.tab) said.set(l.name.slice(name.length), null);
    this.post({ t: "using?", id });
    look();
    await Promise.race([all, new Promise<void>((r) => setTimeout(r, MY_FILES.askMs))]);
    this.ch?.removeEventListener("message", on);
    if ([...said.values()].includes(null)) return null;
    const pages = await gatherPresence(() => [], MY_FILES.pagesMs, this.tab).catch(() => null);
    return pages && [...mine, ...[...said.values()].flatMap((x) => x!), ...pages.procs.flatMap((x) => (typeof x.path === "string" ? [x.path] : []))];
  }
  /** Another tab is about to delete: this one's open files let go of, and said. */
  private leaveFor(id: string) {
    if (this.asked?.id !== id) {
      const own = this.h.leave?.(this.over()), mine = (this.asked = { id, files: own?.files ?? [], done: !own });
      void own?.left.then((l) => { mine.files = l; }, () => {}).then(() => { mine.done = true; if (this.asked === mine) this.post({ t: "open", tab: this.tab, ...mine }); });
    }
    this.post({ t: "open", tab: this.tab, ...this.asked! });
  }
  /** How many files are here, Trash's too. */
  private async left(): Promise<number> { return (await this.everything()).filter((e) => e.kind !== "folder").length; }

  private leaving = false;
  private index: IndexStore | null = null;
  /** …and the snapshots read to look back for an earlier version */
  private looked: IndexStore | null = null;
  /** This browser was removed from the account's, as its own copy of the key chain says. */
  private async removed() {
    if (this.leaving) return;
    this.leaving = true;
    try {
      this.sync?.setRepo(null);
      this.h.keys.close();
      let r = { wiped: 0, kept: 0, open: [] as string[] };
      if (this.sync) {
        const c = await this.clear({ hold: true, closed: true });
        // (another tab didn't let go: tried again, for its keys still say it was removed)
        if (!c.done) return;
        r = c;
      }
      await this.h.keys.forget(true);
      this.client.forget();
      this.clearing ??= { alone: () => {} };
      await this.goOn();
      void this.h.removed?.(r);
    } catch (e) { console.warn("my files: removed", e); if (this.cleared) await this.goOn(); } finally { this.leaving = false; }
  }

  // ---- the sync, this tab's or another's
  private volume(vid: string, repo: Repo | null): { sync: VolumeSync; files: Copy; read: ReadBack } {
    const { ws } = this.h;
    const files = myFilesFiles(ws, { scope: vid, owned: (entries) => this.owned(entries), adopt: (e) => this.adopt(e), first: (entries) => this.asFirst(entries), away: async (at) => awayFrom(this.me, at) && awayFrom(this.me, at, await readPast(ws, vid)), disown: (e) => this.disown(e), back: () => this.takenBack(), tookBack: (ids) => this.tookBack(ids), met: (id) => this.met(id), ...(this.store ? { store: this.store } : {}) });
    // (what a pull wrote here was read from Cloud; what it put together wasn't: that counts once it is read back. Told to this
    //  sync's own record, also as the page has let go of it)
    const write: (path: string, bytes: Uint8Array, expect?: string | null, ident?: string, is?: string, copy?: string, way?: boolean) => ReturnType<typeof files.write> = files.write;
    files.put = (path, bytes, expect, ident, is, copy) => write(path, bytes, expect, ident, is, copy, false);
    files.write = async (path, bytes, ...how) => {
      const r = await write(path, bytes, ...how);
      if (r === true) await read.pulled(path, bytes);
      return r;
    };
    // (Cloud's index files are kept here too, so a page opened again asks only for new ones. What is read back before
    //  anything here is deleted (ReadBack) is all asked of Cloud)
    this.index = this.h.store || typeof indexedDB === "undefined" ? null : new IndexStore(vid);
    this.looked = this.index && new IndexStore(vid + "/past");
    // (what is agreed with Cloud, a row a file, in IndexedDB; with a store of its own given, there)
    const sync = new VolumeSync(files, { vid, client: this.client, device: this.h.device, merge: mergeBoth, lacking, listOnly: MY_FILES.listOnly, ...(repo ? { repo } : {}), ...(this.h.store ? { store: this.h.store } : { record: (key: string) => new RecordStore(key, this.store) }), ...(this.index ? { index: this.index, past: this.looked! } : {}), ...(this.h.hooks ? { hooks: this.h.hooks } : {}),
      told: (x) => this.keepNotes([...new Set([...this.namesAt(this.notesKey()), ...(x.what === "other_key" ? [""] : x.paths)])]) });
    const read = new ReadBack({ sync, files, client: this.client, store: this.store, open: async () => (await this.h.keys.open(vid)).repo });
    return { sync, files, read };
  }
  private attach(vid: string, repo: Repo | null) {
    const { ws } = this.h, { sync, files, read } = this.volume(vid, repo);
    this.sync = sync;
    this.copy = files;
    this.read = read;
    setRecentOnly(MY_FILES.listOnly);
    this.room = !MY_FILES.listOnly ? null : new Room({
      ws, sync, read: this.read, store: this.store, owned: (l) => this.owned(l), open: () => this.openNow(), ...(this.h.bring ? { bring: this.h.bring } : {}),
      going: () => this.sync === sync && this.view.holder && !this.stopped && !this.clearing && !this.leaving && sync.unlocked && this.online(),
      coming: (c) => { if (this.sync === sync) this.set({ coming: c }); },
    });
    this.set({ vid, recent: !!this.room, coming: undefined, state: repo ? "syncing" : "locked", ...(repo ? { need: undefined } : {}) });
    sync.onState((s) => { this.syncState = s; this.onSyncState(s); });
    const unwatch = ws.watch(() => { this.recount(); if (this.view.holder) this.kick(MY_FILES.settleMs); });
    this.timers.push(unwatch, RecordStore.onOther(sync.baseKey(), () => this.recount()), this.watchNotebooks());
    // (other tabs: the holder's state, and flush requests)
    this.post({ t: "view?" });
    // (a tab that doesn't sync, visible: the one that does looks for others' changes, though it may be hidden itself)
    if (typeof document !== "undefined") {
      // (…and counts what waits again until nothing does: what the tab that syncs has agreed on is in this browser's
      //  storage, which reaches other tabs a moment late, so a count may have been made without the newest of it, and
      //  nothing else would have it made again: that tab said saved before and after)
      const ask = () => {
        if (this.view.holder) return;
        if (this.view.pending > 0) this.recount();
        if (document.visibilityState === "visible") this.post({ t: "look" });
      };
      const every = setInterval(ask, MY_FILES.pullMs);
      document.addEventListener("visibilitychange", ask);
      this.timers.push(() => { clearInterval(every); document.removeEventListener("visibilitychange", ask); });
    }
    // (the holder: one tab per browser, until it goes)
    const locks = this.locks();
    if (locks) {
      // (one of before is let go of at once: it comes before a tab's that waits to delete)
      const turn = (this.turn = {});
      void locks.request(this.channel(), () => new Promise<void>((release) => {
        if (this.turn !== turn) return release();
        this.releaseLock = release;
        void this.becomeHolder();
      })).catch((e) => console.warn("my files: lock", e));
    } else void this.becomeHolder();
    this.recount();
    // (this browser's storage asked to be kept: My files' copy is in it)
    void navigator.storage?.persist?.().catch(() => {});
  }

  /** A notebook's saves (its page's, in this tab or another) aren't changes of the workspace's list, which `watch` tells
   *  of: the notebooks' own channel (web/notebook/stores.js) does. */
  private watchNotebooks(): () => void {
    if (typeof BroadcastChannel !== "function") return () => {};
    const ch = new BroadcastChannel("sagebrush-notebooks");
    ch.onmessage = (ev) => {
      const id = (ev.data as { id?: unknown } | null)?.id;
      if (typeof id !== "string") return;
      this.sync?.files.saved?.(id);
      this.docs ??= setTimeout(() => { this.docs = null; this.recount(); if (this.view.holder) this.kick(0); }, MY_FILES.docMs);
    };
    return () => { ch.close(); if (this.docs) clearTimeout(this.docs); this.docs = null; };
  }

  private async becomeHolder() {
    if (this.stopped) return;
    if (this.clearing) return this.clearing.alone();
    // (what that one read back is known here before this one's first sync moves on from there)
    const { turn, read } = this;
    await read?.takeOver().catch((e) => console.warn("my files: read back", e));
    if (this.stopped || this.turn !== turn || this.read !== read) return;
    if (this.clearing) return this.clearing.alone();
    // (taken over from another tab: what that one last said stands until this one finds otherwise)
    const said = this.view.state === "saved" || this.view.state === "waiting";
    this.set({ holder: true, ...(this.online() ? (said ? {} : { state: "syncing" as const }) : { state: "offline" as const }) });
    const feed = (this.feed = new Feed({
      where: (fresh) => this.client.feed(fresh),
      hello: (at) => { const vid = this.sync?.vid ?? "", g = at.get(vid); if (g === undefined) this.kick(0); else this.moved(vid, g); },
      moved: (vid, generation) => this.moved(vid, generation),
    }));
    // (nothing to do but wait for the feed's word)
    const quiet = () => feed.up && this.view.state === "saved" && !this.view.trouble && this.view.pending === 0 && Math.abs(Date.now() - this.lookedAt) < MY_FILES.pullUpMs;
    const kick = () => { if (!quiet()) this.kick(0); };
    const online = () => { feed.check(true); kick(); };
    const offline = () => this.onSyncState(this.syncState);
    const visible = () => { if (document.visibilityState === "visible") { feed.check(); kick(); } };
    this.lookNow = () => { feed.check(); if (!this.sync?.busy) kick(); };
    addEventListener("online", online);
    addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    // (never asked again of a sync still running: on a connection slower than pullMs a sync, it would run on for good,
    //  never saying saved. This page hidden, the person may be working in another tab: its changes still go up, and it
    //  asks for others' itself ("look"))
    const t = setInterval(() => {
      const seen = document.visibilityState === "visible";
      this.recount();
      if ((seen || this.view.pending > 0 || this.told) && !this.sync?.busy && !quiet()) this.kick(0);
    }, MY_FILES.pullMs);
    this.timers.push(() => { feed.stop(); removeEventListener("online", online); removeEventListener("offline", offline); document.removeEventListener("visibilitychange", visible); clearInterval(t); });
    this.kick(0);
  }

  /** Cloud says the volume is at `generation`: looked at now, unless this browser is there already (its own push), or once
   *  the sync now running ends, if it isn't there then. */
  private moved(vid: string, generation: number) {
    if (vid !== this.sync?.vid || generation <= this.at) return;
    this.told = { generation, at: Date.now() };
    if (!this.sync.busy) this.kick(0);
  }

  /** The volume open here: already, or with this browser's key (again once the network is back). False when it can't be
   *  now; the view says what for. */
  private ensureRepo(): Promise<boolean> {
    const sync = this.sync;
    if (!sync || this.clearing || this.away()) return Promise.resolve(false);
    if (sync.unlocked) return Promise.resolve(true);
    if (Date.now() < this.keysAt) return Promise.resolve(false);
    const going = this.going();
    return (this.opening ??= (async () => {
      let need: Need | null = null;
      try {
        const { repo } = await going(this.h.keys.open(sync.vid));
        if (this.sync !== sync || this.clearing || this.away()) return false;
        sync.setRepo(repo);
        this.set({ need: undefined, ...(this.view.state === "locked" ? { state: "syncing" as const } : {}) });
        return true;
      } catch (e) {
        if (e instanceof Closed) return false;
        if (e instanceof NeedsKeys) need = e.need;
        else if (noAccess(e)) try { need = await going(this.h.keys.need()); } catch (x) { if (x instanceof Closed) return false; }
        else { console.warn("my files: keys", e); return false; }
      } finally { this.opening = null; }
      this.keysAt = Date.now() + MY_FILES.keysMs;
      if (this.sync !== sync) return false;
      this.set({ state: "locked", need: need ?? undefined });
      if (need === "removed") await this.removed();
      return false;
    })());
  }

  /** A sync soon (after `ms`), if this tab holds the sync, it's unlocked and the browser is online. */
  private kick(ms: number) {
    if (!this.view.holder || !this.sync || this.clearing) return;
    if (this.settle) clearTimeout(this.settle);
    this.settle = setTimeout(async () => {
      this.settle = null;
      if (this.stopped || !this.sync || this.clearing) return;
      if (!this.online()) return this.onSyncState(this.syncState);
      if (!(await this.ensureRepo())) return this.onSyncState(this.syncState);
      void this.sync.sync();
    }, ms);
  }

  /** Once My files has opened here, or can't be now: whether it has. */
  async opened(): Promise<boolean> {
    for (let run = this.startRun; ; run = this.startRun) { await run; if (run === this.startRun) return this.sync !== null; }
  }

  /** Syncs now and waits for it, up to `ms`: the changes still waiting after (before a sign-out, a sign-in). */
  async flush(ms = 8000): Promise<number | null> {
    if (this.clearing) return 0;
    const deadline = new Promise<void>((r) => setTimeout(r, ms));
    // (still opening: waited for)
    if (!this.sync) await Promise.race([this.startRun, deadline]);
    if (!this.sync) return this.pendingNow();
    this.sync.files.fresh?.();
    if (this.view.holder) {
      if (this.online() && (await this.ensureRepo())) await Promise.race([this.sync.sync(), deadline]);
    } else if (this.ch) {
      const id = Math.random().toString(36).slice(2);
      await Promise.race([deadline, new Promise<void>((done) => {
        const on = (ev: MessageEvent) => { if ((ev.data as Msg)?.t === "flushed" && (ev.data as { id: string }).id === id) { this.ch?.removeEventListener("message", on); done(); } };
        this.ch!.addEventListener("message", on);
        this.post({ t: "flush", id });
      })]);
      this.recount();
    }
    return this.pendingNow();
  }

  /** This browser's changes My files doesn't have yet (none when this browser isn't a copy; null: not known). Counted also
   *  before My files is open, or while it can't be: from what this browser and Cloud last agreed on, kept here. */
  async pendingNow(): Promise<number | null> {
    try {
      let { sync } = this;
      if (!sync) {
        this.me ||= await accountHash(this.h.account);
        const b = await readMyFiles(this.h.ws);
        if (b === "unreadable") return null;
        if (!b || b.account !== this.me) return 0;
        sync = this.sync ?? this.volume(b.vid, null).sync;
      }
      sync.files.fresh?.();
      const p = await sync.pending(), { undecided } = await this.unowned(await this.h.ws.list("/", { recursive: true }));
      return p.paths.filter((x) => !this.isTooLarge(x, p.shas[x])).length + undecided.length;
    } catch { return this.view.pending || null; }
  }
  /** Too large for Cloud as it is now (the version the sync found too large; a file changed since is waiting again). */
  private isTooLarge(path: string, sha: string | null | undefined) {
    const at = this.tooLarge.get(path);
    return at !== undefined && sha !== null && sha !== undefined && at === sha;
  }

  private async heard(m: Msg) {
    if (!m || typeof m !== "object") return;
    if (m.t === "view?" && this.view.holder) this.post({ t: "view", view: this.view, tooLargeAt: Object.fromEntries(this.tooLarge) });
    else if (m.t === "view" && !this.view.holder) {
      this.holderView = m.view;
      // (the holder's files too large for Cloud: named here too, and not counted as waiting)
      this.tooLarge = new Map(Object.entries(m.tooLargeAt ?? {}));
      this.onSyncState(this.syncState);
      this.recount();
    }
    else if (m.t === "flush" && this.view.holder) { const pending = await this.flush(); this.post({ t: "flushed", id: m.id, pending }); }
    else if (m.t === "copied") this.onCopied?.(m.paths);
    else if (m.t === "look") { if (this.view.holder) this.lookNow?.(); }
    else if (m.t === "changed") { this.recount(); this.kick(0); }
    else if (m.t === "keys" && m.gone) await this.closeAndLook();
    else if (m.t === "keys") { if (!this.sync || (this.view.holder && !this.sync.unlocked)) await this.unlock(true); else await this.recheck(); }
    // (stopped until the tab that deletes lets go of the lock: the start asks for it again, and has it last)
    else if (m.t === "leave") this.leaveFor(m.id);
    else if (m.t === "using?") this.post({ t: "using", id: m.id, tab: this.tab, files: this.h.open?.() ?? null });
    else if (m.t === "clear" && !this.clearing) { this.sync?.setRepo(null); await this.restart(); }
  }

  // ---- the view
  private onSyncState(s: SyncState | null) {
    // (what a pull brought counts as read back once it's done, whatever comes of what is sent after it)
    if (s && s.state !== "pulling") this.read?.keep();
    if (!this.sync || this.clearing) return;
    if (!this.view.holder) {
      // (another tab syncs: its state, this tab's own count)
      const hv = this.holderView;
      // (none has said anything yet, nor may there be one: "saved" is only ever said once Cloud was asked)
      const alone = this.view.state === "locked" ? "locked" : "syncing";
      this.set({ used: hv?.used, state: hv && hv.state !== "starting" ? hv.state : this.online() ? alone : "offline", ...(hv?.message ? { message: hv.message } : {}), waits: hv?.waits, need: hv ? hv.need : this.view.need, unread: hv?.unread, noRoom: hv?.noRoom, nameTaken: hv?.nameTaken, tooLong: hv?.tooLong, over: hv?.over, lost: hv?.lost, trouble: hv?.trouble, deletions: hv?.deletions, replaced: hv?.replaced, coming: hv?.coming, ...(hv?.quota ? { quota: true } : { quota: undefined }), full: hv?.full, stored: hv?.stored });
      return;
    }
    if (!this.sync.unlocked) return this.set({ state: "locked" });
    if (!this.online()) return this.set({ state: "offline" });
    if (!s) return;
    const now = this.view.state;
    switch (s.state) {
      // (a look isn't said by itself, only the first one, and a change being sent: a line that came and went would move the
      //  list each time. What was wrong stays said until a sync gets through)
      case "pulling": this.askedAt = Date.now(); // (and on, as pushing)
      case "pushing":
        if (now === "starting" || now === "locked" || now === "syncing" || (this.view.pending > 0 && (s.state === "pushing" || now === "saved" || now === "waiting"))) this.set({ state: "syncing", message: undefined, quota: undefined, full: undefined });
        break;
      case "idle":
        this.at = s.generation;
        this.lookedAt = Date.now();
        if (!this.stopped) this.feed?.start();
        // (told of a newer one after this look began)
        if (this.told && this.told.generation > this.at && this.askedAt <= this.told.at) this.kick(0);
        else this.told = null;
        if (s.conflicts.length) {
          const kept = new Set(this.keptConflicts()), untold = new Set(this.untold()), paths = s.conflicts.filter((c) => !kept.has(c) || untold.has(c));
          this.addConflicts(s.conflicts);
          if (paths.some((c) => untold.has(c))) { for (const c of paths) untold.delete(c); this.keepUntold([...untold]); }
          if (paths.length) { this.onCopied?.(paths); this.post({ t: "copied", paths }); }
        }
        this.tooLarge = new Map(Object.entries(s.too_large_at ?? {}));
        // (at rest with nothing left to send: what had waited for a change of keys has gone up)
        if (this.store?.get(this.waitsKey())) this.store.set(this.waitsKey(), "");
        this.set({ state: "saved", message: undefined, waits: undefined, quota: undefined, full: undefined, stored: s.stored?.max ? Math.min(100, Math.floor((100 * s.stored.used) / s.stored.max)) : undefined, unread: s.no_room ? except(s.unread, s.no_room) : s.unread, noRoom: s.no_room, nameTaken: apartFrom(s.name_taken, s.too_long), tooLong: s.too_long, over: s.over, lost: s.lost, trouble: s.trouble, deletions: s.deletions, replaced: s.replaced });
        // (Cloud answered as this account: it is the one signed in here, and everything it changed is sent. Unless a file was
        //  left out: whose change that one has is still to be looked at)
        if (!s.trouble) this.pastNow(this.askedAt);
        if (accountStill(this.me, this.askedAt)) this.kick(0);
        void this.room?.run();
        this.readSoon();
        this.recount();
        this.askUsed();
        break;
      case "error": {
        // (not one of the account's browsers any more, perhaps: its own keys say)
        if (s.access) { this.sync.setRepo(null); this.kick(0); break; }
        const offline = !this.online() || /fetch|network|Failed to fetch|NetworkError|Load failed/i.test(s.message);
        this.set(offline ? { state: "offline" } : { state: "error", message: s.message, waits: s.waits ? this.waitsSince() : undefined, full: s.full, ...(s.quota ? { quota: true } : { quota: undefined }) });
        break;
      }
      case "volume-missing": this.set({ state: "missing", used: undefined }); break;
      case "needs-compaction": this.set({ state: "compaction" }); break;
    }
  }

  /** What was sent, read back from Cloud once it's quiet: the copies that may be deleted here one day. */
  private readSoon() {
    if (this.reading) clearTimeout(this.reading);
    this.reading = setTimeout(() => {
      this.reading = null;
      if (this.stopped || this.clearing || !this.sync || !this.online()) return;
      if (this.sync.busy) return this.readSoon();
      void this.read?.check().then(() => this.room?.run(), (e) => console.warn("my files: read back", e));
    }, MY_FILES.readMs);
  }

  /** What My files takes in Cloud, asked once the volume has changed since it was last asked, at most every usedMs. It is
   *  only said: a failure is tried again after the next sync, and a site that doesn't tell isn't asked again. */
  private askUsed() {
    const { sync } = this;
    if (this.askingUsed || !sync || this.stopped || this.usedAt >= this.at) return;
    this.askingUsed = setTimeout(async () => {
      this.usedAsked = Date.now();
      let known = false;
      try {
        const u = await this.client.usage(sync.vid);
        if (this.stopped || this.sync !== sync || this.away()) return;
        this.usedAt = u.generation;
        known = true;
        this.set({ used: u.bytes });
      } catch (e) {
        if (e instanceof CloudError && e.status === 404) this.usedAt = Infinity;
      } finally {
        this.askingUsed = null;
        if (known && this.usedAt < this.at) this.askUsed(); // (changed since: a failure waits for the next sync)
      }
    }, Math.max(0, this.usedAsked + MY_FILES.usedMs - Date.now()));
  }
  private askingUsed: ReturnType<typeof setTimeout> | null = null;
  private usedAsked = 0;
  /** the generation what is said is of */
  private usedAt = -1;

  // ---- looking back: a file's earlier versions (cloud-history.ts)
  private before: { of: DriveHistory; until: ReturnType<typeof setTimeout> } | null = null;
  private forgetPast() { if (this.before) clearTimeout(this.before.until); this.before = null; }
  /** What My files was, read from Cloud (it needs the network). Any tab's: the sync isn't asked, nor in its way. */
  async history(): Promise<DriveHistory> {
    const { sync } = this;
    if (!sync || this.away()) throw new Error("My files isn't open here");
    if (!this.online()) throw new Error("this browser is offline, and earlier versions are in Cloud");
    if (!this.before) {
      const o = await this.h.keys.open(sync.vid).catch((e) => { if (e instanceof NeedsKeys) return null; throw e; });
      if (!o || this.sync !== sync || this.stopped) throw new Error("My files isn't open here yet");
      this.before ??= { of: new DriveHistory(o.repo, this.client, sync.vid, () => this.sync === sync && !this.stopped && !this.away()), until: setTimeout(() => {}, 0) };
    }
    clearTimeout(this.before.until);
    this.before.until = setTimeout(() => this.forgetPast(), MY_FILES.pastMs);
    return this.before.of;
  }
  /** The file at `path` ("/a/b.txt") made what it was in `v`, as a new version. What is there now has to be in Cloud
   *  first, so it stays one of the file's versions: a file with changes Cloud doesn't have is left as it is. Null when it is
   *  that already; else what undoes it, as long as nobody changed the file since. */
  async bringBack(path: string, v: Pick<Version, "snapshot" | "path">): Promise<(() => Promise<void>) | null> {
    const h = await this.history(), bytes = await h.read(v), { sync, copy } = this, rel = path.slice(1).normalize("NFC");
    if (!sync || !copy) throw new Error("My files isn't open here");
    // (written as a change of the person's: in Cloud for certain only once it is read back)
    const { files } = sync, write = (files.put ?? files.write) as typeof files.write, to = await sha256(bytes);
    if (!(await files.owned(rel))) throw new Error("this file isn't in My files yet");
    for (let tries = 0; tries < 3; tries++) {
      await this.flush();
      // (one only listed here comes first: what is there now is what the version is written over, and what undoes it)
      await this.h.ws.fetched(await this.h.ws.stat(path));
      files.fresh?.();
      const now = await files.sha(rel);
      if (now === to) return null;
      if (now !== null && (await sync.pending()).paths.some((p) => p.normalize("NFC") === rel)) throw new Error("its last changes aren't in Cloud yet; try again once they are");
      const was = now === null ? null : await h.newest();
      if (this.away()) throw new Error("My files isn't open here any more");
      const done = await write(rel, bytes, now);
      if (done === "unread") throw new Error("this browser can't open that version");
      if (done === "full") throw new Error(NO_ROOM);
      // (changed meanwhile, by the person or a sync: looked at again)
      if (!done) continue;
      // (what this wrote, as it is here: `to` is what it is known by until it's read, so what somebody wrote over it since
      //  isn't taken for it. Then read once: a document is known by its text here from now on, the same before and after
      //  it is sent)
      const mine = await copy.peek(rel), after = mine?.sha === to ? await sha256(mine.bytes) : null;
      if (after !== null) await files.read(rel);
      return async () => {
        const changed = () => new Error("it was changed since; what it was is in its earlier versions");
        if (after === null) throw changed();
        if (now === null) { if (!(await files.remove(rel, after))) throw changed(); return; }
        const before = await h.read({ snapshot: was!, path: rel });
        if ((await sha256(before)) !== now || (await write(rel, before, after)) !== true) throw changed();
      };
    }
    throw new Error("it keeps changing; try again in a moment");
  }

  /** The files deleted from My files that this browser's Trash doesn't have (deleted on another device before this browser
   *  had them, or gone from its Trash since), the last deleted first; null for each change looked through. */
  async *deletedElsewhere(): AsyncGenerator<(Deleted & { size: number }) | null> {
    const h = await this.history(), { ws } = this.h;
    // (this browser's Trash, by where each file was: a folder put there has its files with it)
    const here = new Map<string, Entry[]>(), all = await ws.list(TRASH, { recursive: true }), tops = all.filter((e) => e.trashed);
    for (const e of all) {
      const top = e.kind === "folder" ? undefined : tops.find((t) => within(e.path, t.path));
      if (!top) continue;
      const from = (top.trashed!.from + e.path.slice(top.path.length)).slice(1).normalize("NFC");
      here.set(from, [...(here.get(from) ?? []), e]);
    }
    // (a file is the same by its bytes; a document by what is in it: its text here is not always, letter for letter, what
    //  Cloud has. One that can't be compared is told, twice at worst)
    const isHere = async (d: Deleted, size: number) => {
      for (const e of here.get(d.path.normalize("NFC")) ?? []) {
        if (e.kind === "notebook" || e.kind === "board") {
          const c = e.remote ? undefined : await ws.contents(e).catch(() => undefined), kind = e.kind;
          if (c === undefined) continue;
          const [a, b] = [c, await h.read(d)].map((x) => { try { return docText(kind, x); } catch { return null; } });
          if (a !== null && a === b) return true;
          continue;
        }
        if (!e.missing && !e.remote && e.size === size && (e.sha256 ?? "") === (await sha256(await h.read(d)))) return true;
      }
      return false;
    };
    for await (const d of h.deleted()) {
      if (!d || DRIVE_FOLDER.test(d.path)) { yield null; continue; }
      const size = await h.size(d);
      if (size === null || await isHere(d, size)) continue;
      yield { ...d, size };
    }
  }
  /** A deleted file made again from its last version, where it was, or beside what has its name now: its path. */
  async putBack(d: Pick<Deleted, "snapshot" | "path">): Promise<string> {
    const bytes = await (await this.history()).read(d), { sync } = this, { ws } = this.h;
    if (!sync) throw new Error("My files isn't open here");
    const from = "/" + d.path.normalize("NFC"), folder = parentOf(from), [base, ext] = splitExt(fileName(from));
    for (let tries = 0; tries < 5; tries++) {
      const names = new Set((await ws.list(folder).catch(() => [] as Entry[])).map((e) => e.path.normalize("NFC")));
      const to = names.has(from) ? freePath(folder, base, ext, (x) => names.has(x.normalize("NFC"))) : from;
      if (!to) break;
      if (this.away()) throw new Error("My files isn't open here any more");
      const done = await ((sync.files.put ?? sync.files.write) as typeof sync.files.write)(to.slice(1), bytes, null);
      if (done === "unread") throw new Error(`this browser can't open it as a ${kindOf(to)}`);
      if (done === "full") throw new Error(NO_ROOM);
      if (done) return to;
    }
    throw new Error(`there is no place for it in ${folder}`);
  }

  /** When what waits for a change of the account's keys began to: kept, over a reload too, until something goes up again. */
  private waitsSince(): number {
    const kept = Number(this.store?.get(this.waitsKey()));
    if (kept > 0) return kept;
    const now = Date.now();
    try { this.store?.set(this.waitsKey(), String(now)); } catch {}
    return now;
  }
  private waitsKey() { return `sagebrush-myfiles-waits:${this.sync?.vid ?? ""}`; }

  /** What the person should know of a change of the volume's key (VolumeOptions.told), until they have read it. */
  keyNotes(): { otherKey: boolean; removed: string[] } { const l = this.namesAt(this.notesKey()); return { otherKey: l.includes(""), removed: l.filter((x) => x) }; }
  readKeyNotes(): void { this.keepNotes([]); this.post({ t: "changed" }); }
  private notesKey() { return `sagebrush-myfiles-keynotes:${this.sync?.vid ?? ""}`; }
  private keepNotes(l: string[]) { try { this.store?.set(this.notesKey(), JSON.stringify(l)); } catch {} }

  private conflictKey() { return `sagebrush-myfiles-conflicts:${this.sync?.vid ?? ""}`; }
  private keptConflicts(): string[] { return this.namesAt(this.conflictKey()); }
  /** Those of them that are there only because a count found them by their name: a sync that then says it made one is the
   *  first to tell, also after a reload, or in the tab that syncs next. */
  private untold(): string[] { return this.namesAt(this.untoldKey()); }
  private untoldKey() { return `sagebrush-myfiles-untold:${this.sync?.vid ?? ""}`; }
  private keepUntold(paths: string[]) { try { this.store?.set(this.untoldKey(), JSON.stringify(paths)); } catch {} }
  private namesAt(key: string): string[] {
    try { const v = JSON.parse(this.store?.get(key) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
  }
  private addConflicts(paths: string[]) {
    const all = [...new Set([...this.keptConflicts(), ...paths])];
    try { this.store?.set(this.conflictKey(), JSON.stringify(all)); } catch {}
  }

  /** The count of changes waiting, conflict copies still there and files held, read again (at most every countMs). */
  private recount() {
    if (this.counting) { this.countAgain = true; return; }
    this.counting = setTimeout(async () => {
      this.countAgain = false;
      try {
        if (!this.sync) return;
        const { ws } = this.h;
        // (only a copy named before the files are listed can be missing from the list: one made and named meanwhile stays)
        // (…and none while a sync runs: it may just be moving one aside for the volume's, written at its name next; so
        //  it's counted again after)
        const named = this.keptConflicts(), rest = !this.sync.busy, asked = this.askedAt;
        const [p, entries] = await Promise.all([this.sync.pending(), ws.list("/", { recursive: true })]);
        const paths = new Set(entries.map((e) => e.path.slice(1).normalize("NFC")));
        const missing = named.filter((c) => !paths.has(c)), atRest = rest && !this.sync?.busy && this.askedAt === asked;
        if (missing.length && !atRest) this.countAgain = true;
        const { held, undecided } = await this.unowned(entries);
        // (and every one of this account's here with this browser's name in it, listed or not: a tab that takes over from one
        //  just killed may write its own list, a moment old, over the newest names; and one dealt with may be back, changed
        //  on another device)
        const others = new Set([...held, ...undecided]), byName = entries.filter((e) => !e.trashed && !others.has(e) && copyBy(e.path, this.h.device)).map((e) => e.path.slice(1).normalize("NFC"));
        const gone = new Set(atRest ? missing : []), all = this.keptConflicts(), conflicts = [...new Set([...all.filter((c) => !gone.has(c)), ...byName])];
        // (by the tab that syncs only, which adds them: another's list may be a moment old, without the newest)
        if (this.view.holder && JSON.stringify(conflicts) !== JSON.stringify(all)) {
          const listed = new Set(all), still = new Set(conflicts), was = this.untold(), untold = [...new Set([...was.filter((c) => still.has(c)), ...conflicts.filter((c) => !listed.has(c))])];
          if (JSON.stringify(untold) !== JSON.stringify(was)) this.keepUntold(untold);
          try { this.store?.set(this.conflictKey(), JSON.stringify(conflicts)); } catch {}
        }
        // (a file too large for Cloud is kept here and named, never counted as waiting: it never goes, as it is)
        const tooLarge = p.paths.filter((x) => this.isTooLarge(x, p.shas[x]));
        const pending = p.count - tooLarge.length + undecided.length;
        const b = await readMyFiles(ws), ids = b && b !== "unreadable" && b.account === this.me && b.brought ? new Set(b.brought.ids) : null;
        const big = new Set(tooLarge), said = ids ? entries.filter((e) => ids.has(identOf(e)) && !others.has(e) && !big.has(e.path.slice(1).normalize("NFC"))) : [], n = said.length, into = b && b !== "unreadable" ? b.brought?.into : undefined;
        // (those of a chat's folder stay there)
        const chats = into ? said.filter((e) => within(e.path, "/Agents")).length : 0;
        // (last, with nothing awaited after it: what the tab that syncs says meanwhile stands)
        const state = this.view.state === "saved" && pending > 0 ? "waiting" : this.view.state === "waiting" && pending === 0 ? "saved" : this.view.state;
        this.set({ pending, conflicts, held: held.length, state, tooLarge, brought: n ? { n, ...(into && chats < n ? { into, ...(chats ? { chats } : {}) } : {}) } : undefined });
      } catch (e) {
        console.warn("my files: count", e);
      } finally {
        this.counting = null;
        if (this.countAgain && !this.stopped) this.recount();
      }
    }, MY_FILES.countMs);
  }

  /** The files held back here (from before, or made while this account wasn't the one signed in here), never another
   *  account's: as the binding says now (any tab may have moved them); and those undecided yet. */
  private async unowned(entries: Entry[]): Promise<{ held: Entry[]; undecided: Entry[] }> {
    const held: Entry[] = [], undecided: Entry[] = [];
    await takeMade(this.h.ws);
    const b = await readMyFiles(this.h.ws);
    if (!b || b === "unreadable" || b.account !== this.me) return { held, undecided };
    const kept = new Set(b.held), owners = ownersOf(b), here = await contentHere(this.h.ws, entries), first = await this.asFirst(entries);
    for (const e of entries) {
      if (first.has(e)) continue;
      // (one another sync only lists isn't stored here)
      if (e.kind === "folder" || isElsewhere(e, here) || e.trashed || DRIVE_FOLDER.test(e.path.slice(1))) continue;
      const id = identOf(e);
      if (kept.has(id)) held.push(e);
      else if (owners.has(id) || e.cloud?.vid === b.vid || this.claimable(e)) continue;
      else (this.undecided(e) ? undecided : held).push(e);
    }
    return { held, undecided };
  }
  private async heldOf(entries: Entry[]): Promise<Entry[]> { return (await this.unowned(entries)).held; }
  /** The files held back: their paths. */
  async heldFiles(): Promise<string[]> {
    return (await this.heldOf(await this.h.ws.list("/", { recursive: true }))).map((e) => e.path).sort();
  }
  /** "Move them to Cloud": the files held back go into My files (uploaded by the next sync, from whichever tab syncs;
   *  where the volume has a file at the same path, both are kept). Never another account's. Returns how many. */
  async moveHeld(): Promise<number> {
    await this.withIds();
    // (one whose contents aren't in this browser can't go up from here: it stays held, said)
    const ids = (await this.heldOf(await this.h.ws.list("/", { recursive: true }))).filter((e) => (!e.remote || e.cloud) && !e.missing).map((e) => identOf(e));
    const move = new Set(ids);
    const after = await updateMyFiles(this.h.ws, (cur) => {
      if (!cur || cur === "unreadable" || cur.account !== this.me) return undefined;
      const { back, ...rest } = cur, stay = back?.filter((id) => !move.has(id)), next = { ...rest, held: cur.held.filter((id) => !move.has(id)), ...(stay?.length ? { back: stay } : {}) };
      return claimFor(next, this.me, ids) ?? next;
    });
    if (after && after !== "unreadable") this.binding = after;
    this.post({ t: "changed" });
    this.recount();
    this.kick(0);
    return ids.length;
  }

  /** For good, until it's started again. */
  stop() {
    this.halt();
    this.leaveTab?.();
  }
  private halt() {
    this.stopped = true;
    this.closes++;
    this.turn = null;
    // (the lock is let go of below: another tab's from then on, until this one has it again)
    this.view = { ...this.view, holder: false };
    this.quiet();
    this.forgetPast();
    // (another tab syncs only once no sync of this one's runs)
    const release = this.releaseLock;
    this.releaseLock = null;
    // (…nor writes the index kept here: the other tab may be about to delete it)
    const index = Promise.all([this.index?.stop(), this.looked?.stop()]);
    this.index = this.looked = null;
    // (…and once what it brought until then is kept as read back: that tab may be about to delete these files' copies)
    const read = this.read, over = this.sync?.ended() ?? Promise.resolve();
    if (release) void over.then(() => { try { read?.keep(); } catch (e) { console.warn("my files: read back", e); } }).then(() => index).then(release);
    try { this.ch?.close(); } catch {}
    this.ch = null;
    this.sync?.stop();
    this.sync = null;
  }
  private quiet() {
    for (const f of this.timers.splice(0)) try { f(); } catch {}
    for (const t of [this.settle, this.reading, this.askingUsed]) if (t) clearTimeout(t);
    this.settle = this.reading = this.askingUsed = null;
    this.usedAt = -1;
  }
}
