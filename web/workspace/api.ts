// The workspace (design/workspace-files.md §2, §8.2): one tree of paths in
// this browser, notebooks, boards, data files and folders, and the verbs on
// it that the File menu, the file browser and agents all use: list, stat,
// read, write, create, mkdir, rename, duplicate, remove (to Trash),
// restore, watch.
//
// Where things are kept (§2.2): the index is "sagebrush-workspace"/entries;
// a notebook stays in "sagebrush"/notebooks under its id (IdbStore, so its
// tabs and TimeTravel are unchanged), a board in
// "sagebrush-workspace"/boards under its id, and a data file's bytes in
// "sagebrush-workspace"/fileBytes under its own id (fid), beside the index
// (design/capabilities.md §2a): a change to a data file (its bytes, its
// entry, the version it keeps, Trash) is one transaction of that database,
// all of it or none.  A data file kept before that is still in
// "sagebrush"/files under its path (in Trash: in "sagebrush-workspace"/trash)
// until it is moved (migrateOne: the migrator, web/workspace/migrator.ts, or
// the first change to it), and is read from there meanwhile.  A document's
// contents are written first and its entry second, and an entry is removed
// before its contents, so a failure between the two leaves contents without
// an entry (which reconcile lists again, web/workspace/migrate.ts), never an
// entry pointing at nothing that was there.  Every change here, in every
// tab, holds one Web Lock ("sagebrush-workspace"), so the steps that span
// the two databases are never interleaved with another change.
//
// There is no verb that empties Trash or removes contents for good: only a
// person does that, from the file browser (§2.4, §8.2).
import { docValue, hasRawAttachments } from "./notebook-form";
import { BRANCHES, BRANCH_KEY, BRANCH_HASH_KEY, BRANCH_LIMITS, BRANCH_NAME, branchCopy, branchRefusal, BranchStop, BRANCH_REVIEW_KEY, BRANCH_RUNS_KEY, mergeRun, type BranchAt, type BranchCanon, type BranchRecord, type BranchReview, type BranchRun, type BranchRuns, type BranchSource } from "./branch-rules";
import { TERM_KEPT_KEY, keepable, termKeptOf, type TermKept } from "./term-kept";
import { inTx, req, hex, openWorkspaceDb, WS_DB, type JournalState, type OpenInfo } from "./db";
import { best, decide, newer, placeOf, readLocal, readOpfs, resolveReset, writeLocal, writeOpfs, type Held, type Place, type ResetKind, type State, type Witness } from "./witness";
import { RECOVERED, TRASH, PathError, freePath, join, kindOf, nameOf, normPath, parentOf, splitExt, within, type Kind } from "./paths";
import { IdbStore, heldFor, bytesHash, openDb as openMainDb, openHistoryDb, openBoardHistoryDb, FENCE, deleteNotebookRecord, nextRecord, tellAcked } from "../notebook/stores.js";
import { dropRows } from "../notebook/journal-rows.js";
import { SYNC_NB } from "../notebook/sync-rows.js";
import { isBoard } from "../board/doc";
import { copyBoardPictures, filePictureNames, type PictureFile, type PictureKeep } from "./board-pictures";
import { fitCells, fromNbformat, kernelMode, withCellIds } from "../notebook/nbformat.js";
import { reserve, tryReserve, type Release } from "./reserve";
import { keptIn, putKept } from "./sync-kept-list";
import { lowestWatermark, syncState as ledgerState, waitSync as ledgerWait, type SyncAnswer, type SyncLevel, type WaitResult } from "./sync-ledger";
import { entriesOf, fenceCheck, physicalOf, busyError, dropView, rewriting, under, D11, RW, FENCE_READ, STAGE, type ERecord } from "./sync-rewrite";
import { noteToken, chainOf, HIST_STORES, type Chain } from "../history/tokens";
import { authorOf, type Author, type Step } from "./author";
import { myFilesIn, noteMade, readMyFiles } from "./my-files-bind";
import { BEGUN, noteBegun } from "./my-files-first";
import { accountsSeen, filesBound, filesLocked, lockedFor, makerHere, othersSince, recentOnly, setFilesBound, LOCKED_WHY, OTHERS_WHY } from "./signed-in";
import { BLOB_STORES, BlobError, blobPresent, inBlobReset, readBlob } from "./blobs";
import type { NoRooms } from "./sync-fetch";
import { Given, type GivenFile } from "./given";
import { EMPTIED, type Mark, type Marked } from "./cloud-marks";
import { FIRST_REV, newIdent } from "./ident";
import { watchLock } from "./lock-watch";
import { VDUE, VOVER, PINS, SYNC_STORES, RELEASE_STORES, noteChange, syncView, VIEW_READ, unsentOf, pendingOf, pinOfCurrent, prunableOf, charge, release, collapse, scheduleClean, capNow, liveLease, pinTotal, epochOf, finishBackfillFor, afterReleases, GONE, filePage, type Pin } from "./sync-pins";

export type Entry = {
  path: string;
  kind: Kind;
  /** the contents: a notebook's or board's id; a data file's path (its key in "sagebrush"/files, or in Trash in "sagebrush-workspace"/trash, until it is migrated); null for a folder */
  ref: string | null;
  /** a document's language */
  mode?: string;
  /** a data file's bytes */
  size?: number;
  created: number;
  updated: number;
  /** a data file's revision (a document's is its record's) */
  rev?: number;
  /** (only as an agent is given it, forAgent) its real revision, where `rev` is a number of its own (given.ts) */
  realRev?: number;
  /** a data file's or folder's own id, which a rename keeps: a file's versions' (§2.5) and its bytes' key in
   * fileBytes; a folder's, what a grant names (design/capabilities.md §6).  Never reused: a folder removed
   * and made again is a new one */
  fid?: string;
  /** a document's provenance (design/capabilities.md §6, CORR-CAP-5), kept by the host, never read from the
   * document, a file or a URL, never exported: "person", made by the person in this site's own UI (File ▸
   * New board or New notebook, the file browser's New, a first visit's blank board); "elsewhere",
   * anything else (an upload, a drop, Open as…, an agent, an example, a conversion); absent, unknown (made
   * before this was kept), which counts as elsewhere.  A copy has its source's */
  made?: "person" | "elsewhere";
  /** its folder and the NFC form of its name (nkeyOf): what names that look the same share (index byNfc,
   * design/capabilities.md §3); absent on an entry made before, until the migrator gives it */
  nkey?: string;
  /** a data file whose bytes are in "sagebrush-workspace"/fileBytes under its fid (design/capabilities.md §2b) */
  migrated?: boolean;
  /** a data file whose bytes are in blobs, under this SHA-256 (always its `sha256`): read first, before `migrated`
   * and the legacy stores (db.ts version 11, blobs.ts). Such an entry keeps `migrated: true` too, so that nothing
   * takes it for a file still kept the old way; its fileBytes row is gone */
  blob?: string;
  /** a data file's SHA-256 (hex): of the bytes it was made, moved or last written with (the migrator gives it to
   * a file written before it was kept: design/sync-client.md §3) */
  sha256?: string;
  /** its identity (identOf: a data file's or folder's fid, a document's ref), the entries' index byIdent's
   * key; written with the entry, and by the migrator for one made before (design/sync-client.md §3a) */
  ident?: string;
  /** a data file's bytes that a program wrote (a notebook's code, an agent), by their SHA-256: other bytes are nobody's of those */
  code?: string;
  /** a data file kept the old way that the migrator won't move (its bytes larger than LEGACY_MAX): why */
  unmoved?: string;
  /** in Trash: where it was, when it was put there, and that time's own id (Undo's, CORR-989-2) */
  trashed?: { from: string; at: number; id?: string };
  /** a board made from an edited example or a board on the web: its address */
  origin?: string;
  /** a data file recovered from Trash bytes with no entry: from which Trash key, and their SHA-256 (CORR-DF0-1) */
  recovered?: { from: string; sha: string };
  /** contents reconcile could not find (shown, never dropped) */
  missing?: boolean;
  /** (P0 #1 (b1)) this device's own entry, placed by the server's index at another name than it had here (another
   * device has one with its name: the shared reducer gives the later one `name (k)`, on every device): from where, to
   * where; said while it is still at `to` */
  renamed?: { from: string; to: string };
  /** listed from the server's index (design/sync-client.md C3): a data file whose bytes (its `sha256`) aren't
   * fetched yet, or a document whose content isn't here (slice 2); read-only until they are */
  remote?: boolean;
  /** a file of My files (Cloud) that is listed here without its contents (then `remote` too), or whose contents were
   * fetched since and are still to be told to the sync: which they are, and where the volume has them (cloud-marks.ts).
   * Changed by contents.ts alone; a rename and Trash take it along */
  cloud?: Mark;
  /** (a file or a folder of My files) kept on this device, with what is in it: never let go of here (contents.ts keep) */
  keep?: true;
  /** a data file listed from the server: the SHA-256 whose bytes are to be fetched (the fetch queue, index byFetch:
   * design/sync-client.md L1); gone once they are installed, or once the file is written here */
  fetch?: string;
  /** …the size of the bytes it still has here, which the download replaces (#23025); none here, not there */
  had?: number;
  /** a data file whose bytes couldn't be downloaded yet (B5): why, and when; `final` when it is set apart for good
   * (sync-fetch.ts finalize), else it is tried again; gone once they are installed or the server lists new bytes */
  fetchFailed?: { why: string; at: number; final?: boolean; /** no device has sent it: it is fetched once one does */ away?: true; /** (#23025) it waits for room to keep what this device has too: how often there was none, and when it is asked for next */ room?: { n: number; next: number } };
};
/** An op's identity as the op left it (design/sync-client.md §3): its identity, the folder it is in (that
 * folder's fid; null for the root, or for something put in Trash itself), its name, its kind, a data file's
 * SHA-256 and size, and whether it was put in Trash (an entry in a folder put there isn't: its folder is). */
export type OpAfter = { id: string; parent: string | null; name: string; kind: Kind; sha256?: string; size?: number; trashed: boolean };
/** One record of the operation log.  With sync's identity (design/sync-client.md §3): `fid` (a data file's or
 * folder's) or `ref` (a document's); a data file's `sha256` and `size` as the op left it, and, on a write,
 * `base`, the SHA-256 it replaced; `parent`, on an op that puts something in a folder (create, adopt, mkdir,
 * write, rename, restore), that folder's fid (absent for the root or Trash); `after`, what the op left
 * (null: its identity is gone; absent: it has none yet, or the op changes no entry, as dropVersions).
 * `origin: "server"` marks an op applied from the server (sync's next steps), never sent back. */
export type Op = {
  seq?: number; t: number; device: string; by: string; op: string; path: string; to?: string; kind: Kind;
  ref?: string; fid?: string; sha256?: string; size?: number; base?: string; parent?: string; after?: OpAfter | null; origin?: "server";
  /** (dropVersions, never sent) the newest old versions of each file it kept, and whether it named only some: the
   * account's history it releases follows them (e2e PR 5d) */
  keep?: number; partial?: true;
  /** (dropVersions) what the person saw when asking (e2e PR 5d): the verified index's cursor then, and the files in its
   * scope by identity (none: every file).  (emptyTrash, discard, forget) that cursor too: what came after it the person
   * can't have meant */
  view?: number; fids?: string[];
  /** the sync namespace `view` was read in (its account and server generation): in another it says nothing */
  viewNs?: string;
};
/** Why a file listed here without its contents can't be read or written. */
export const notHere = (path: string) => `${path} is in Cloud, not on this device: open it first`;
const elsewhere = (e: Entry) => (e.cloud ? new NotHere(e) : new WorkspaceError("invalid", `${e.path}'s content is synced in the next step: open it on the device that made it`));
/** An entry's identity (design/sync-client.md §3): a data file's or folder's fid, a document's ref; undefined
 * where it has none yet (a folder or file from before ids were kept, until the migrator gives it one). */
export const identOf = (e: Pick<Entry, "kind" | "fid" | "ref">): string | undefined => ((e.kind === "file" || e.kind === "folder" ? e.fid : e.ref) ?? undefined);
/** Whether `e` is a data file whose bytes are beside the index but whose SHA-256 isn't kept (written before it
 * was: design/sync-client.md §3): the migrator hashes it (Workspace.fillHash). */
export const needsHash = (e: Entry): boolean => e.kind === "file" && !!e.migrated && !!e.fid && !e.sha256 && !e.remote;

/** Bytes kept the old way that reconcile found no entry for, to be adopted (Workspace.adoptOld): "free", nobody's;
 * "older", written at a moved file's key by an older tab since it moved; "trash", bytes in Trash with no entry
 * (recovered to /Recovered by migrate.ts's recoverTrash). */
export type OldBytes = { kind: "free" | "older" | "trash"; key: string; folder: string; base: string; ext: string; count: "files" | "recovered" };
/** An earlier version of a data file (§2.5): its bytes are in versionBytes under `id`. */
/** `pinned`: kept for sync, its bytes committed here and not yet decided (design/sync-client.md C2): exempt from
 * pruning, dropVersions and emptying Trash until its pin is released. */
/** `code`: its bytes are what a program wrote (Entry.code): counted apart, so these never push out what a person wrote. */
/** `author`, `step` (S6): kept around an agent's write, the state just before it ("before") and its result ("after"),
 * with who made it (author.ts); absent on every other version, and on every one kept before them. */
export type Version = { id?: number; fid: string; t: number; size: number; sha256: string; by: string; device: string; pinned?: boolean; author?: Author; step?: Step; code?: true };
/** A version not kept for sync, in the store `prunable` (db.ts, version 5). */
type Prunable = { fid: string; id: number; t: number; size: number; code?: true };
/** A board's row as any write but the journal's makes it: no journal envelope (its absence explicit; every raw write
 * puts plainRow of what it is given, whatever it carries). */
export type PlainBoardRecord = { id: string; doc: any; rev: number; updated: number; docId?: string; origin?: string; tag?: string; j?: never; hash?: never; unjournaled?: never; stampOf?: never };
/** The board journal's envelope on a row (db.ts version 9): flat beside `doc`, never in it,
 * all or none: `j` a safe integer ≥ 0, `hash` a string, `unjournaled` (true or "too-large") only beside them.
 * `stampOf`: the row is a pure stamp, its value that of revision `stampOf`
 * (recovery's T2 of an unchanged document, written in that T2's transaction); any write that changes the document,
 * and every ordinary write, drops it. */
export type BoardEnvelope = { j: number; hash: string; unjournaled?: true | "too-large"; stampOf?: number };
type NoEnvelope = { j?: undefined; hash?: undefined; unjournaled?: undefined; stampOf?: undefined };
export type BoardRecord = Omit<PlainBoardRecord, "j" | "hash" | "unjournaled" | "stampOf"> & (NoEnvelope | BoardEnvelope);
/** The journal's own fields of a board record (web/journal/store.js): never a board document's. */
export const BOARD_STORE_FIELDS = ["rev", "j", "hash", "unjournaled", "stampOf", "baseRev"] as const;
/** A board document without the journal's own fields (the record/document boundary: what a row's `doc` and a version hold). */
export function stripBoard<T extends object>(doc: T): T {
  const out: any = { ...doc };
  for (const k of BOARD_STORE_FIELDS) delete out[k];
  return out;
}
/** Whether a row has a whole envelope (a safe integer j ≥ 0 and a string hash). */
export const hasEnvelope = (r: { j?: unknown; hash?: unknown } | undefined): boolean => !!r && Number.isSafeInteger(r.j) && (r.j as number) >= 0 && typeof r.hash === "string";
/** A row with its envelope dropped: what an ordinary write leaves (no write but the journal's keeps one). */
function plainRow(r: BoardRecord | PlainBoardRecord): PlainBoardRecord {
  const { j: _j, hash: _h, unjournaled: _u, stampOf: _s, ...rest } = r as BoardRecord;
  return rest;
}
// (canonical JSON, object keys sorted: whether two board documents are the same value)
const canonJson = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
/** A board row's provenance for the board journal's load bridge (page.ts journalLoad): its revision, its tag, and, a
 * pure stamp's, the revision whose value it stamped. */
export type BoardProvenance = { rev: number; tag?: string; stampOf?: number };
/** The board journal's record of a row (web/journal/store.js's Base): the document, its revision and its envelope. */
export function boardRecordOf(r: BoardRecord): any {
  return { ...stripBoard(r.doc ?? {}), rev: r.rev, ...(hasEnvelope(r) ? { j: r.j, hash: r.hash, ...(r.unjournaled ? { unjournaled: r.unjournaled } : {}), ...(Number.isSafeInteger(r.stampOf) ? { stampOf: r.stampOf } : {}) } : {}) };
}
/** The journal's word for a board's T2 (web/journal/store.js; as notebooks' IdbStore checks it, stores.js save). */
export type BoardJournalWord = { j?: number; hash: string; unjournaled?: boolean | "too-large"; keep?: boolean; markOnly?: boolean };
const journalWordOk = (w: BoardJournalWord | undefined): boolean => !!w && (w.keep === true || (Number.isSafeInteger(w.j) && w.j! >= 0)) && typeof w.hash === "string" && [undefined, false, true, "too-large"].includes(w.unjournaled as any) && (!w.markOnly || (w.keep === true && w.unjournaled === true));
export const BOARD_NOT_JOURNALED = "not saved: this board's save didn't come through sync's journal: reload this page";
export const BOARD_NOT_JOURNAL_PHASE = "not saved: this browser's workspace isn't saving through sync's journal yet: reload this page";
/** How often it is written down that a file of My files is used (readContents), at most. */
export const USED_EVERY_MS = 600_000;
export const BOARD_MARK_CHANGED = "not cleared: this board changed while its versions were being cleared: try again";
/** For tests (web/board/test-board-journal.page.js): awaited in Workspace.journalWrite, `beforeLock` before it asks
 * for the workspace's lock (another writer may run then), `afterBoards` once the board's transaction has committed,
 * before its entry's (holding the lock). */
export const BOARD_JOURNAL_HOOK: { beforeLock?: (ref: string, word: BoardJournalWord) => Promise<void> | void; afterBoards?: (ref: string) => Promise<void> | void } = {};
export type Limits = { maxFileBytes: number; maxBoardBytes: number; maxEntries: number; maxFolderEntries: number; maxVersions: number; maxVersionAgeMs: number; maxVersionBytes: number };
/** §6.3: one upload at most 200 MB; a board's JSON at most 64 MB; the
 * workspace at most 100,000 entries, a folder at most 10,000 of its own.  §2.5: a data file's latest 20
 * versions that a person wrote and its latest 20 that a program did, none older than 30 days, all of them at most 1 GB. */
/** The ids of `fid`'s newest prunable versions past its newest `keep` that a person wrote, and past its newest `keep` that a
 * program did; -Infinity for a kind that has no more than `keep` among those looked at (it keeps what it has): the newest
 * 4 keep, 100 at most, or keep + 1 (pastLook). And how many that were, and whether that was enough to say
 * it of both (`all`): not where an older group of one kind may lie under a newer one of the other. */
const pastLook = (keep: number) => Math.max(keep + 1, Math.min(4 * keep, 100));
function pastEach(pr: IDBObjectStore, fid: string, keep: number): Promise<{ past: [number, number]; looked: number; all: boolean }> {
  return new Promise((ok, no) => {
    const c = pr.openCursor(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity]), "prev"), n = [0, 0], past: [number, number] = [-Infinity, -Infinity], most = pastLook(keep);
    let looked = 0;
    c.onsuccess = () => {
      const x = c.result?.value as Prunable | undefined;
      if (!x) return ok({ past, looked, all: true });
      const k = x.code ? 1 : 0;
      if (++n[k] === keep + 1) past[k] = x.id;
      if (n[0] > keep && n[1] > keep) return ok({ past, looked: looked + 1, all: true });
      if (++looked === most) return ok({ past, looked, all: false });
      c.result!.continue();
    };
    c.onerror = () => no(c.error);
  });
}
/** The requests a slice of the versions' cleanup has for dropping, at least: 16 versions, 3 each */
const VERSIONS_PAGE = 48;
/** The id of `fid`'s newest prunable version past its newest `keep`, or -Infinity if it has no more than `keep`:
 * two requests, a key cursor from the newest advanced over `keep` keys. */
function newestPast(pr: IDBObjectStore, fid: string, keep: number): Promise<number> {
  return new Promise((ok, no) => {
    const c = pr.openKeyCursor(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity]), "prev");
    let moved = false;
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return ok(-Infinity);
      if (!moved) { moved = true; cur.advance(keep); return; }
      ok((cur.key as [string, number])[1]);
    };
    c.onerror = () => no(c.error);
  });
}
/** The most versions one save drops past its file's count or age (see putVersion): one is kept a save, so
 * without sync at most one is due past the count; the rest, by the cleanup. */
export const PRUNE_STEP = 1;
export const LIMITS: Limits = { maxFileBytes: 200 * 2 ** 20, maxBoardBytes: 64 * 2 ** 20, maxEntries: 100_000, maxFolderEntries: 10_000, maxVersions: 20, maxVersionAgeMs: 30 * 864e5, maxVersionBytes: 2 ** 30 };

export type WorkspaceErrorCode = "invalid" | "exists" | "missing" | "conflict" | "limit" | "storage" | "quarantined" | "busy" | "locked";
/** The kinds of document whose saves go through the journal once it is active (plan-sync-slice2-client r4 §1a). */
export const JOURNAL_KINDS = ["notebooks", "boards"] as const;
const journalWriters = new Set<string>();
/** This build's documents of `kind` work under an active journal: notebooks are saved through it (web/notebook/journal.js);
 * boards keep their save and follow the fences' phase (web/board/page.ts; their own journal is 2c-1b's).
 * activateJournal is refused until every kind has said so, in the page that activates. */
export function registerJournalWriter(kind: (typeof JOURNAL_KINDS)[number]): void {
  if (!(JOURNAL_KINDS as readonly string[]).includes(kind)) throw new TypeError(`no journal writer of kind ${String(kind)}`);
  journalWriters.add(kind);
}
export class WorkspaceError extends Error {
  constructor(public code: WorkspaceErrorCode, message: string, public current?: unknown) { super(message); }
}
/** Whether `e` says that the workspace is full. By its code: it may come from another script of the page, whose class it is. */
export const isLimit = (e: unknown): e is WorkspaceError => (e as { code?: unknown } | null)?.code === "limit";
/** `entry` is in Cloud, not on this device. */
export class NotHere extends WorkspaceError {
  constructor(public entry: Entry) { super("missing", notHere(entry.path)); }
}
/** `here`: only what is on this device is read; else what is in Cloud is fetched first (bring.ts). */
type Fetched = { here?: boolean };

/** Meta: a notebook in Trash that was written in there, by its id (Workspace.typedInTrash). */
const TYPED = "typedInTrash:";
/** Meta: the header of the pending copy a board had as it was taken out of Trash, by its id (Workspace.untyped). */
const TAKEN = "takenOutWith:";
/** Whether this browser may keep a text typed in the notebook `ref` and not saved (web/page/cells-kept.ts, which says what it is). */
const mayHaveTyped = (ref: string): boolean => {
  const its = JSON.stringify("notebook:" + ref);
  try { return [globalThis.localStorage, globalThis.sessionStorage].some((s) => !!s && Object.keys(s).some((k) => k.includes(its))); } catch { return false; }
};
/** What a board's page keeps of a board not saved yet: its header, and the board; null: nothing. */
const unsavedOf = (ref: string): [string, string] | null => {
  let t: string | null = null;
  try { t = globalThis.localStorage.getItem(BOARD_KEYS.pending(ref)); } catch { /* (no localStorage here) */ }
  const i = t?.indexOf("\n") ?? -1;
  return i < 0 ? null : [t!.slice(0, i), t!.slice(i + 1)];
};
/** What the board page keeps of a board of this browser's in localStorage, by its id (web/board/page.ts). */
export const BOARD_KEYS = {
  local: (id: string) => "sagebrush-board:local:" + id,
  here: (id: string) => "sagebrush-board:local:" + id + "#here",
  pending: (id: string) => "sagebrush-workspace-pending:" + id,
  unread: (id: string) => "sagebrush-workspace-pending-unread:" + id,
};
// (dropVersions: files' versions dropped per transaction, and records per transaction when all go)
/** dropVersions and emptyTrash's versions: at most DROP_PAGE records read a request, and DROP_REQUESTS requests a
 * transaction, each going on from the last id it looked at (a key range), never over a page again (the correctness review's
 * CORR-E5C-3) */
export const DROP_PAGE = 130, DROP_REQUESTS = 400;
/** a save's own drops past the bytes (the rest by the cleanup) */
export const BYTES_STEP = 2;

// (an old copy compared and kept as a file of its own at most this many times per dropStale: an older tab that
// keeps writing there is caught up with by the next cleanup pass)
const STALE_ROUNDS = 8;
// (a folder's drop: at most this many operations since it was confirmed are looked at; more, it is asked again)
const SEQ_SCAN = 10_000;
// The first time the person saves something of their own here (not on a
// first visit): the browser asked to keep this site's storage when space
// runs short (§6.3), once per page.  The workspace's own writes call it;
// the notebook page calls it for a notebook's saves.
let keepAsked = false;
export function askToKeep() {
  if (keepAsked) return;
  keepAsked = true;
  try { (globalThis.navigator as any)?.storage?.persist?.()?.catch?.(() => {}); } catch {}
}
const CHANNEL = "sagebrush-workspace";
// (the Storage panel's list of names that look the same: groups, and paths in each, shown)
const LOOKALIKE_GROUPS = 100, LOOKALIKE_MEMBERS = 10;
/** The lookalike report's page of index rows (plan L2b). */
const LOOKALIKE_PAGE = 500;
/** (a test build only: web/build.ts SAGEBRUSH_TEST_HOOKS) whether the browser tests' seams are built in. */
declare const __SB_TEST_HOOKS__: boolean | undefined;
/** (tests only) the lookalike report's hook (window.__SB_LOOKALIKE_TEST__), inert unless a test page sets it. */
type LookalikeTest = { deliver?(path: string): void; request?(kind: "getAll" | "count" | "cursor"): void; mark?(kind: "page" | "count" | "resume" | "value"): void; result?(r: unknown): void; afterCount?(k: string): void; countFor?(k: string, n: number): number };
// (the stores a version is kept in, with the change that keeps it)
const VERSION_STORES = ["versions", "versionBytes", "prunable", "meta"];
// (a change's stores with sync's: its pending note and pins in its own transaction (design/sync-client.md C2))
export const withSync = (...stores: string[]) => [...new Set([...stores, ...SYNC_STORES])];
/** A transaction that writes a board's row: its stores, with the index (the board's place) and history's. */
export const withBoard = (...stores: string[]) => [...new Set([...stores, "boards", "entries", ...HIST_STORES])];
/** Every write of a board's row, with its history token in the same transaction (web/history/tokens.ts; inert until
 * history is turned on): `row` put (or added), or the row of `id` deleted (`row` null).  `rev`, the row's revision
 * after the write (a delete's: the revision it removed, or 0). */
export async function boardRowWrite(tx: IDBTransaction, id: string, row: object | null, rev: number, add = false): Promise<void> {
  const st = tx.objectStore("boards");
  if (row === null) st.delete(id);
  else if (add) st.add(row);
  else st.put(row);
  await noteToken(tx, { ident: id, rev, kind: "board", chain: row === null ? null : () => boardChain(tx, id) });
}
/** A board's chain: the place of the one entry that names it, read through the index's logical view; null when none
 * does (not placed yet, or gone); "broken" when more than one does. */
async function boardChain(tx: IDBTransaction, id: string): Promise<Chain> {
  const v = await entriesOf(tx), es = await v.byRef("board", id, 2);
  if (es.length === 0) return null;
  if (es.length > 1) return "broken";
  const e = es[0], inT = !!e.trashed || e.path === TRASH || e.path.startsWith(TRASH + "/");
  return chainOf(e.path, inT, (p) => v.get(p), parentOf);
}
// (an old copy of a migrated file's bytes, in "sagebrush"/files or in trash, not yet deleted: a key
// in meta, so that reconcile never takes it for a file of its own and the migrator deletes it)
const STALE = "stale:";
const staleKey = (where: "files" | "trash", key: string) => STALE + where + ":" + key;
/** A stale old copy's mark: the bytes moved, by their size and SHA-256, and the file they went to. */
/** An old copy's mark: the bytes it should hold (their file's id, size and SHA-256); and, once cleanups have left it
 * in place, how many (`fails`, at most STALE_FAILS_CAP) and why the last one did (`why`; `folder`, the full one) */
type StaleMark = { fid: string; size: number; sha256: string; fails?: number; why?: StaleWhy; folder?: string };
/** Why an old copy is still there after a cleanup: the folder it would be kept in as a file of its own is full; another of
 * the workspace's limits (its entries, a free name); an error each time (storage); it kept changing (its rounds ran out). */
export type StaleWhy = "folder-full" | "limit" | "storage" | "rounds";
export const STALE_FAILS_CAP = 1000;
/** The old copies that cleanups keep leaving (migrator.ts, after a full lap): how many, a few of them, and why. */
export type StaleStuck = { count: number; paths: { path: string; why: StaleWhy; folder?: string }[]; reasons: Partial<Record<StaleWhy, number>> };
const STUCK_KEY = "staleStuck";
/** A folder's share (Share folder, book links B2): the collection it was shared as, or a first upload's attempt
 * whose share isn't known yet (one of the two, never both), in meta by the folder's fid, which a rename keeps.  Per
 * browser: not exported or synced; a reset forgets it with the folder (the coordinator's ruling on B2 design r1, Q1). */
export type FolderShare = { share_id: string; share_attempt: null } | { share_id: null; share_attempt: string };
const FOLDER_SHARE = "folder-share:";
const isFolderShare = (x: any): x is FolderShare => !!x && typeof x === "object" && Object.keys(x).length === 2
  && ((typeof x.share_id === "string" && /^[\w-]{1,64}$/.test(x.share_id) && x.share_attempt === null)
    || (x.share_id === null && typeof x.share_attempt === "string" && /^[0-9a-f]{32}$/.test(x.share_attempt)));
const sameShare = (a: FolderShare | undefined, b: FolderShare | undefined) => a === undefined || b === undefined ? a === b : a.share_id === b.share_id && a.share_attempt === b.share_attempt;
const fidOk = (fid: unknown): fid is string => typeof fid === "string" && /^[\w-]{1,128}$/.test(fid);
/** Where a copy made from a public GitHub repository came from (Open from GitHub, web/gh): the repository, the ref it
 * was opened at and the commit that named (null where jsDelivr listed it at the ref), the file's path there and its
 * listed id (git blob SHA-1, or SHA-256), and, a notebook's, the files of its folder that stayed on GitHub. In meta by
 * the copy's identity (a notebook's ref, a data file's fid), which a rename keeps. Per browser: not exported or synced,
 * and changing nothing of the entry's own provenance, which stays "elsewhere". */
export type GhSource = { owner: string; repo: string; ref: string; commit: string | null; path: string; listed: string; left: string[] };
const GH_SOURCE = "gh:src:";
const ghText = (s: unknown, max: number): s is string => typeof s === "string" && s.length > 0 && s.length <= max && !/[\u0000-\u001f\u007f]/.test(s);
const isGhSource = (x: any): x is GhSource => !!x && typeof x === "object" && Object.keys(x).length === 7
  && ghText(x.owner, 100) && ghText(x.repo, 100) && ghText(x.ref, 255) && ghText(x.path, 4096)
  && (x.commit === null || (typeof x.commit === "string" && /^[0-9a-f]{40}$/.test(x.commit))) && typeof x.listed === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x.listed)
  && Array.isArray(x.left) && x.left.length <= 10000 && x.left.every((p: unknown) => ghText(p, 4096));
const ghIdent = (kind: "notebook" | "file", id: string) => {
  if ((kind !== "notebook" && kind !== "file") || !fidOk(id)) throw new WorkspaceError("invalid", "a copy's id");
  return GH_SOURCE + kind + ":" + id;
};
/** The most a value kept the old way can be (design/capabilities.md §2b, LIMIT-CAP1A-1): the page's
 * writes were bounded by FILE_QUEUE_MAX (256 MiB) and uploads by maxFileBytes (200 MB).  Its size isn't
 * known until it is read, so reading one reserves this × COPIES, exclusively, first. */
export const LEGACY_MAX = 256 * 2 ** 20;
/** The copies of a file's bytes held while it is moved (as read, and as compared or given to IndexedDB). */
export const COPIES = 2;
// (a file kept the old way that is too large to move beside the index: what can't be done with it, and what can)
const tooLarge = (e: Entry) => `${e.path} is too large to change here (${e.size} bytes, kept by an older version of Sagebrush): download it, then delete it and upload it again`;
/** A path's folder and the NFC form of its name: equal for names that look the same in one folder (every
 * name, ASCII included: U+212A KELVIN SIGN is "K" in NFC). */
export const nkeyOf = (p: string) => parentOf(p) + "\u0000" + nameOf(p).normalize("NFC");
const isPath = (k: string) => { try { return normPath(k) === k && k !== "/"; } catch { return false; } };
const LOCK = "sagebrush-workspace";
/** This device's own entry put at another name by sync, because another device has one with its name (the shared
 * reducer's `name (k)`): its kind, ref (a document's) or fid, and the path it had and has. */
export type SyncRenamed = { kind: Entry["kind"]; ref: string | null; fid?: string; from: string; to: string };
/** A change: its ops; and `renamed`, this device's own entries sync renamed in it (sync-confirmed's applyConfirmed),
 * so a page with one open can say so. `installed` names a synced file whose bytes just arrived without a new op. */
type Change = { ops: Op[]; renamed?: SyncRenamed[]; installed?: string };
/** The workspace's identity, in meta (design/workspace-durability.md A.1): its own id, and the generation a
 * deliberate reset bumps.  The witnesses kept outside IndexedDB are compared with it. */
export type Identity = { workspace: string; generation: number };
const isIdentity = (x: any): x is Identity => !!x && typeof x.workspace === "string" && /^[0-9a-f]{16}$/.test(x.workspace) && Number.isSafeInteger(x.generation) && x.generation >= 1;
// (the stores a reset to a new workspace empties, a page at a time, those holding files' bytes first; and meta's
// keys it keeps)
// (the blob stores first, with the other bytes: the one place blobs go without dropBlobRef, the reset's, fenced by
// its `resetting` state, and marked for the test build's guard: blobs.ts BLOB_HOOK)
const RESET_STORES = ["blobs", "versionBlobs", "fileBytes", "versionBytes", "trash", "entries", "boards", "ops", "versions", "grants", "outbox", "syncIndex", "adoptJournal", "pins", "pending", "prunable", "syncLedger", "htokens", "hmeta"];
/** A verb's `collect` (task #14): the list each op the call commits is appended to; anything else refused. */
type Collect = { collect?: number[] };
/** What a rename was asked for: the entry by its identity, and optionally the revision read (rename's `expect`). */
export type RenameExpect = Pick<Entry, "kind" | "ref" | "fid" | "created"> & { rev?: number };
function sinkOf(c: unknown): number[] | undefined {
  if (c === undefined) return undefined;
  if (!Array.isArray(c)) throw new WorkspaceError("invalid", "collect is a list the call appends its op seqs to");
  return c;
}
/** A host's check at use (plan-bash-shell r3 §2.3, design/capabilities.md §2a: nothing checked in one call and
 * used in another), for a verb's `admit`: what `path` is to the verb (`role`), the entry there now (undefined:
 * nothing there), and the folders above it that are there, from the top down (`chain`: what a folder grant, by
 * its fid, covers at the moment of use).  Called holding the workspace's lock (stat and list: in their own read's
 * transaction), after the path resolves and before anything changes, once for every path the verb's grant check
 * needs: a rename's or duplicate's source and destination, an absent destination by the folders above it.  It is
 * synchronous, and throws to refuse: the verb then changes nothing and rejects with what it threw.  The host's
 * alone: not offered to agents (forAgent), as `collect` isn't. */
/** `branch`: for a path in /Branches asked holding the lock (admitAt), the branch there, read in the same
 * transaction (branch-rules.ts: its root folder and that folder's record), for the agent's ownership check. */
export type AdmitCheck = { op: AdmitOp; role: "target" | "source" | "destination" | "child"; path: string; entry: Entry | undefined; chain: Entry[]; branch?: BranchAt };
export type AdmitOp = "stat" | "read" | "list" | "create" | "write" | "mkdir" | "rename" | "duplicate" | "remove" | "restore";
/** A save's condition on another data file (chat plan PR 4b, N4: the correctness review's and the hardening review's rulings): the file at `path`
 * still the one a run's snapshot read, its id, revision and bytes' SHA-256, checked in the save's own transaction with
 * both paths fenced. Only the run host passes one (runHost's putFile): no verb or option of the facade carries it. */
export type SaveGuard = { path: string; fid: string; rev: number; sha256: string };
const guardOk = (g: SaveGuard) => !!g && typeof g.path === "string" && typeof g.fid === "string" && g.fid !== "" && Number.isInteger(g.rev) && typeof g.sha256 === "string" && /^[0-9a-f]{64}$/.test(g.sha256);
/** The guard checked inside `tx` (its path fenced first): anything else there, or a field missing, is a conflict. */
async function guardIn(tx: IDBTransaction, g: SaveGuard): Promise<void> {
  const q = path(g.path);
  await fenceCheck(tx, [q]);
  const cur: Entry | undefined = await req(tx.objectStore("entries").get(q));
  if (!cur || cur.kind !== "file" || cur.path !== q || cur.trashed || within(q, TRASH) || cur.missing || cur.fid !== g.fid || (cur.rev ?? 0) !== g.rev || typeof cur.sha256 !== "string" || cur.sha256 !== g.sha256) throw new WorkspaceError("conflict", `${q} changed`);
}
type Admitted = { admit?: (c: AdmitCheck) => void };
/** `author` (S6): who an agent's write is by, given by its host (forAgent's `author`), never by the agent. */
type Authored = { author?: Author };
/** A page's own condition on remove() (B1, #447): `still`, asked holding the lock before anything moves (false, and
 * nothing is moved); `recheck`, asked again right before the move publishes (its commit, or a large move's
 * publication), after every other wait (false, and nothing is published, the correctness review's B1-R4-CODE-1); `pause`, a test seam
 * at those two points (unset in production: the page passes it only when its test seam is armed). */
export type TrashGate = { still?: () => boolean | Promise<boolean>; recheck?: () => boolean; pause?: (stage: "publishing:small" | "publishing:large") => Promise<void> };
const pageMoved = () => new WorkspaceError("conflict", "the page changed meanwhile (a document in it was opened), so it wasn't moved to Trash");
async function passGate(gate: TrashGate, stage: "publishing:small" | "publishing:large") {
  if (gate.pause) await gate.pause(stage);
  if (gate.recheck && !gate.recheck()) throw pageMoved();
}
/** What an `admit` throws to say "outside the caller's scope": the one refusal list() filters on (an entry it
 * refuses is left out).  Anything else an admit throws (a revocation, a fault) is the verb's error, list's too. */
export class OutOfScope extends Error {}
function admitOf(a: unknown): ((c: AdmitCheck) => void) | undefined {
  if (a === undefined) return undefined;
  if (typeof a !== "function") throw new WorkspaceError("invalid", "admit is a function that throws to refuse");
  return a as (c: AdmitCheck) => void;
}
/** makeBranchRoot's refusal by the grant, thrown so that its transaction aborts (the root folder with it). */
const ROOT_REFUSED = Symbol("the grant changed"), PUBLISH_REFUSED = Symbol("the grant changed"), REVIEW_REFUSED = Symbol("the grant changed"), RUN_NOTE_REFUSED = Symbol("the grant changed");
/** The longest the workspace's lock is held for an agent's edit (holdChange) before it is let go regardless. */
const HOLD_MS = 5_000;
/** How many files of one listing an agent is given with their identities (forAgent; given.ts). */
const GIVEN_LISTED = 5_000;
/** (tests) dropVersions: run just before its request is logged, the deletion done (e2e PR 5d: a namespace switch then
 * must not rebind the request) */
export const DROP_HOOK: { beforeLog?: () => Promise<void> | void } = {};
/** Tests' hooks inside the branch's transactions (each may throw, as a tab closed there would: nothing of that
 * transaction is kept): `inRoot`, the root and record written, before the commit; `inPublish`, ready and its pages. */
export const BRANCH_HOOK: { inRoot?: () => void; inPublish?: () => void; atCheck?: (where: "root" | "root-late" | "copy" | "copy-late" | "folder-late" | "publish") => void; afterRead?: (path: string) => Promise<void> } = {};
const sameSource = (e: Entry, s: BranchSource) =>
  e.kind === s.kind && e.created === s.created && e.fid === s.fid && (e.kind === "file" || e.kind === "folder" || e.ref === s.ref) && (e.kind !== "file" || (e.sha256 === s.sha256 && e.size === s.size));
/** Whether `p` is a branch's root's place, `/Branches/<name>`. */
const atBranchRoot = (p: string) => within(p, BRANCHES) && p !== BRANCHES && !p.slice(BRANCHES.length + 1).includes("/");
/** Every record of the branch whose root folder is `fid`, deleted in `tx` (which has "meta"): its record, review
 * state, runs and hash pages, as reconcileBranches deletes them.  Done in the transaction that puts the root in Trash,
 * so nothing of the branch outlives its removal: a folder restored from Trash afterwards is a plain folder. */
function dropBranch(tx: IDBTransaction, fid: string): void {
  const st = tx.objectStore("meta");
  st.delete(BRANCH_KEY + fid);
  st.delete(BRANCH_REVIEW_KEY + fid);
  st.delete(BRANCH_RUNS_KEY + fid);
  st.delete(IDBKeyRange.bound(`${BRANCH_HASH_KEY}${fid}:`, `${BRANCH_HASH_KEY}${fid}:\uffff`));
}
async function branchRecordsIn(tx: IDBTransaction): Promise<Map<string, BranchRecord>> {
  const st = tx.objectStore("meta"), range = IDBKeyRange.bound(BRANCH_KEY, BRANCH_KEY + "\uffff");
  const [keys, values] = await Promise.all([req(st.getAllKeys(range)), req(st.getAll(range))]);
  return new Map((keys as string[]).map((k, i) => [k.slice(BRANCH_KEY.length), values[i] as BranchRecord]));
}
/** The folders above `p`, from the top down (not "/", which no grant names, and not `p`). */
function foldersAbove(p: string): string[] {
  const out: string[] = [];
  for (let i = p.indexOf("/", 1); i > 0; i = p.indexOf("/", i + 1)) out.push(p.slice(0, i));
  return out;
}
const BYTE_STORES = new Set(["blobs", "fileBytes", "versionBytes", "trash", "files"]);
// (`journal`: a reset keeps the journal's activation, which is one way (plan-sync-slice2-client r4 §1a))
const META_KEPT = new Set(["device", "identity", "resetting", "opsFloor", "purgeMain", "purgeLocal", "fenceStep", "fenceBlocked", "journal", BEGUN]);
/** The notebooks' fence record's counters of their unjournaled entries (plan-sync-slice2-client r4 §2.1, 2c-1d):
 * kept by every write of the fence. */
export const FENCE_COUNTERS = ["unjournaledBytes", "unjournaledCount"] as const;
/** Tests' hooks: `afterFence`, called after each store's fence is written, stops the write of the fences there if
 * it throws, as a tab closed at that point would; `unopened` takes a store's database as one that couldn't be
 * opened. */
export const JOURNAL_HOOK: { afterFence?: (db: string) => void; unopened?: (db: string) => boolean } = {};
/** A notebook's TimeTravel as an agent's write keeps versions in it (S6): `keep(doc, meta)` keeps `doc` as a version
 * with `meta` (its author and step), resolving once it is stored, rejecting (with why) if it isn't (paused, refused,
 * too large); `close()` once done. */
export type AuthoredHistory = { keep(doc: unknown, meta: { author: Author; step: Step }): Promise<unknown>; fits?(from: unknown, doc: unknown, meta: { author: Author; step: Step }): boolean; same?(a: unknown, b: unknown): boolean; missed?(doc: unknown, author: Author): void; close(): void };
/** The page's (the history's classes are in its own bundle): the notebook `ref`'s TimeTravel, the page's own when it
 * shows that notebook; null where there is none (no storage for it).  Unset: an agent's write of a notebook kept by
 * this browser is refused, nothing written. */
export const NB_HISTORY_HOOK: { open?: (ref: string, main: IDBDatabase) => Promise<AuthoredHistory | null> } = {};
/** A notebook's journal store as an agent's write with no tab holding the notebook makes it (S6c): the page's (its
 * classes are in its history bundle), a fresh one for each write, over the workspace's notebooks database `main` (the
 * journal's JournalStore: acquire, load, loadRecord, recordingHolds, authorNext, save, release, history, patches).
 * Unset: such a write is refused, nothing written. */
export const NB_JOURNAL_HOOK: { store?: (main: IDBDatabase, ref: string) => Promise<any> } = {};
// (agents' writes of one notebook kept by TimeTravel, one at a time in this tab: each one's before, write and after
// together, so a second one's "before" is the first one's result, never a head read in between)
const nbAuthoring = new Map<string, Promise<unknown>>();
/** The operations read back for who last wrote a file (S6: the state before an agent's change, credited to them). */
const LAST_WRITER_SCAN = 2000;
/** Records deleted per transaction by a reset's cleanup (the hardening review's L2 on 2a4e53a8: never one transaction
 * over the whole workspace). */
export const RESET_PAGE = 500;
/** Records per transaction where values are files' bytes (up to 200 MB each): deleting them costs about the same
 * whatever their size (measured on Chrome 155: 50 records of 8 MiB in 14 ms, 500 of 64 B in 7 ms; the bytes'
 * own files are removed after), so a count bounds the page, kept smaller here (the hardening review's LIMIT-99B-1). */
export const RESET_BYTES_PAGE = 32;
/** Bytes per page of files' bytes whose sizes are known (the index's, the versions'): with RESET_PAGE records at
 * most, so many small versions take few pages (the hardening review's LIMIT-0EE-2); those of unknown size, RESET_BYTES_PAGE. */
export const RESET_PAGE_BYTES = 32 * 2 ** 20;
/** localStorage keys removed per step of the old store's purge. */
export const LOCAL_PAGE = 200;
/** A reset under way, in meta: the new identity it switches to, once every store is emptied. */
type Resetting = { to: Identity; seq: number };
// (the OPFS witness: written at most this often, and when the page is hidden)
const OPFS_EVERY_MS = 10_000;
/** Test hooks at the reset's boundaries (A.3a): each is called holding the lock, and may throw, as a kill
 * there would stop the reset; the next open then resolves it. */
export const RESET_HOOK: { afterFirstWitness?: () => void; afterPrepare?: () => void; afterPage?: (store: string, n: number, ms?: number) => void; openBudgetMs?: number; beforePurge?: () => void; afterIdb?: () => void | Promise<void>; afterFirstCommit?: () => void; failCleanup?: boolean; historyDb?: () => Promise<IDBDatabase | null> } = {};

// (bytes compared four at a time where both are aligned: a 200 MB file in well under a second, inside one
// transaction's callback, which can't yield; a byte at a time was 2 s there)
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0) {
    const n = a.length >>> 2, x = new Uint32Array(a.buffer, a.byteOffset, n), y = new Uint32Array(b.buffer, b.byteOffset, n);
    for (let k = 0; k < n; k++) if (x[k] !== y[k]) return false;
    i = n << 2;
  }
  for (; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
// (the same entry, put in Trash the same time: each time something is put
// in Trash has an id of its own, which a clock that ties can't give
// (CORR-989-2); and the same entry: a data file known by its own id (its
// key is its path), a document by its id)
const sameTrashed = (e: Entry, x: Entry) =>
  !!e.trashed?.id && e.trashed.id === x.trashed?.id &&
  e.kind === x.kind && e.created === x.created && e.fid === x.fid && (e.kind === "file" || e.ref === x.ref) && e.trashed.from === x.trashed?.from;
/** The bytes of a data file's contents as given (bytes, a buffer, or text). */
// (bytes the caller gave, copied once, at the call, before anything is awaited: what is hashed is what is kept,
// whatever the caller does with its buffer meanwhile (the correctness review's CORR-9C2-1).  The copy is the engine's own: the
// view's buffer, offset and length read through %TypedArray%.prototype's getters, never the instance's, and
// copied with %TypedArray%.prototype.set into a new Uint8Array, so no method or getter of the caller's (a
// subclass's slice, set, subarray or buffer, a species) runs.  One copy, at most `max` bytes: larger is refused
// at once, as too large.  A view of another kind (a DataView, an Int16Array) isn't bytes here: refused, as before)
const TA = Object.getPrototypeOf(Uint8Array.prototype);
const nativeGet = (proto: object, k: string) => Object.getOwnPropertyDescriptor(proto, k)!.get!;
const TA_BUFFER = nativeGet(TA, "buffer"), TA_OFFSET = nativeGet(TA, "byteOffset"), TA_LENGTH = nativeGet(TA, "byteLength"), TA_TAG = Object.getOwnPropertyDescriptor(TA, Symbol.toStringTag)!.get!;
const TA_SET = TA.set as (this: Uint8Array, src: ArrayLike<number>, at?: number) => void;
const AB_LENGTH = nativeGet(ArrayBuffer.prototype, "byteLength");
function owned(c: unknown, max: number): unknown {
  let buffer: ArrayBuffer, offset: number, length: number;
  if (ArrayBuffer.isView(c)) {
    // (a typed array's own kind, from the engine: Uint8Array's subclasses included, nothing else)
    if (TA_TAG.call(c) !== "Uint8Array") throw new WorkspaceError("invalid", "a file's contents are bytes or text");
    buffer = TA_BUFFER.call(c);
    offset = TA_OFFSET.call(c);
    length = TA_LENGTH.call(c);
  } else {
    try { length = AB_LENGTH.call(c); } catch { return c; }
    buffer = c as ArrayBuffer;
    offset = 0;
  }
  if (length > max) throw new WorkspaceError("limit", `a file is at most ${max} bytes`);
  const out = new Uint8Array(length);
  TA_SET.call(out, new Uint8Array(buffer, offset, length));
  return out;
}
function bytesOf(c: unknown): Uint8Array {
  if (c instanceof Uint8Array) return c;
  if (c instanceof ArrayBuffer) return new Uint8Array(c);
  if (typeof c === "string") return new TextEncoder().encode(c);
  throw new WorkspaceError("invalid", "a file's contents are bytes or text");
}
// (a path made one, its errors said as the workspace's)
function path(p: unknown): string {
  try { return normPath(p); } catch (e) { throw new WorkspaceError("invalid", e instanceof PathError ? e.message : String(e)); }
}
// (every path under `p`: the keys from `p/` up to, not including, `p0`, "0"
// being the character after "/", so every name, whatever its first
// character, is in it: CORR-4A0-3)
export const subtree = (p: string) => (p === "/" ? undefined : IDBKeyRange.bound(p + "/", p + "0", false, true));

/** pathOfFile reads at most this many entries with one identity (normally one); more is "ambiguous", unread. */
export const PATH_OF_FILE_MAX = 64;

/** A notebook's document as written (web/notebook/nbformat.js: Jupyter's nbformat made Sagebrush's), what it can't
 * convert (a heading level not 1 to 6) refused as invalid. */
/** A notebook's writer lock under sync's journal (notebook/journal.js's lockPrefix + its ref), held by the one tab of
 * this browser that writes it. */
export const NB_WRITER_LOCK = "sagebrush-nb-writer:";
/** How long a whole write waits for the notebook's holder to answer, each phase. */
export const NB_HOLDER_MS = 5000;
/** A write that found a notebook under sync's journal: written through the journal (Workspace.writeJournaled). */
class ToJournal { constructor(readonly ref: string) {} }
/** The whole writes of notebooks a page may have under way at once (each holds its document until it ends). */
export const NB_WRITES_MAX = 64;
function nbDoc(content: unknown): unknown {
  try {
    const doc = fromNbformat(content) as any, cells = fitCells(doc?.cells);
    return cells === doc?.cells ? doc : { ...doc, cells };
  } catch (err) { throw new WorkspaceError("invalid", (err as Error)?.message ?? String(err)); }
}

export class Workspace {
  private subs = new Set<(c: Change) => void>();
  /** The whole writes of notebooks under sync's journal under way here, by what they write (writeJournaled). */
  private nbWrites = new Map<string, { run: Promise<{ entry: Entry; rev: number }> }>();
  private channel: BroadcastChannel | null = null;
  private tab = hex(8);
  /** The files agents here were given, by path and revision (forAgent). */
  private given = new Given();
  private readonly since = Date.now();
  /** Who makes the changes from here: "person", or "agent:<name>" (§8.3); in the operation log and on versions. */
  actor = "person";
  /** Where this workspace's witnesses are kept, and its identity as this page knows it. */
  private place: Place = placeOf(WS_DB);
  identity: Identity = { workspace: "0".repeat(16), generation: 1 };
  /** What the open decided about a lost workspace (design/workspace-durability.md A.2). Confirmed or suspected:
   * quarantined, every change refused, until the person decides (A.3). */
  durability: State = { state: "ok" };
  /** The witnesses that couldn't be written in this session, and why: the Storage panel says so. */
  witnessDown: { local?: string; opfs?: string } = {};
  private opfsTimer: ReturnType<typeof setTimeout> | null = null;
  private opfsDue = false;
  private onHidden: (() => void) | null = null;
  get quarantined(): boolean { const s = this.durability.state; return s === "confirmed" || s === "suspected" || s === "resetting" || s === "purging"; }
  private durabilitySubs = new Set<() => void>();
  private stuckSubs = new Set<() => void>();
  /** `f` called when the old copies cleanups keep leaving are counted again (staleStuck). */
  onStaleStuck(f: () => void): () => void {
    this.stuckSubs.add(f);
    return () => this.stuckSubs.delete(f);
  }
  /** The Terminal's kept folder and commands (term-kept.ts): this browser's, never synced, exported or an agent's. */
  async termKept(): Promise<TermKept> {
    return termKeptOf(await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(TERM_KEPT_KEY))));
  }
  /** Keeps `cwd` and what of `history` is kept, if End session hasn't cleared them since `gen` was read: whether it did. */
  async putTermKept(gen: number, cwd: string, history: readonly string[]): Promise<boolean> {
    const v: TermKept = { gen, cwd: typeof cwd === "string" && cwd.startsWith("/") ? cwd : "/", history: keepable(history) };
    return inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta");
      if (termKeptOf(await req(st.get(TERM_KEPT_KEY))).gen !== gen) return false;
      st.put(v, TERM_KEPT_KEY);
      return true;
    });
  }
  /** End session: the kept folder and commands cleared, and the gen moved on (a write for the old one is refused). */
  async clearTermKept(): Promise<number> {
    return inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta"), gen = termKeptOf(await req(st.get(TERM_KEPT_KEY))).gen + 1;
      st.put({ gen, cwd: "/", history: [] } satisfies TermKept, TERM_KEPT_KEY);
      return gen;
    });
  }
  /** The old copies cleanups keep leaving, as the last full lap found them (migrator.ts), or undefined if none. */
  async staleStuck(): Promise<StaleStuck | undefined> {
    return (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(STUCK_KEY)))) as StaleStuck | undefined;
  }
  /** (the migrator's, after a full lap: `s`, or none) */
  async setStaleStuck(s: StaleStuck | null) {
    await inTx(this.ws, "meta", "readwrite", async (tx) => { if (s && s.count) tx.objectStore("meta").put(s, STUCK_KEY); else tx.objectStore("meta").delete(STUCK_KEY); });
    for (const f of this.stuckSubs) try { f(); } catch (e) { console.warn("workspace onStaleStuck:", e); }
  }
  /** A folder's share, by its fid: undefined if it has none; a row that isn't one is refused (an upload must stop,
   * never take it as none: a second share could be made beside the first). */
  async folderShare(fid: string): Promise<FolderShare | undefined> {
    if (!fidOk(fid)) throw new WorkspaceError("invalid", "a folder's id");
    const v = await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(FOLDER_SHARE + fid)));
    if (v === undefined || isFolderShare(v)) return v;
    throw new WorkspaceError("invalid", "this folder's share record couldn't be read");
  }
  /** Sets a folder's share to `next` (undefined: none) if it is still `expect`, in one transaction: whether it did.
   * A row that isn't a share is never replaced. */
  async setFolderShare(fid: string, expect: FolderShare | undefined, next: FolderShare | undefined): Promise<boolean> {
    if (!fidOk(fid)) throw new WorkspaceError("invalid", "a folder's id");
    if ((expect !== undefined && !isFolderShare(expect)) || (next !== undefined && !isFolderShare(next))) throw new WorkspaceError("invalid", "a folder's share is a share id or an attempt");
    return inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta"), k = FOLDER_SHARE + fid, v = await req(st.get(k));
      if (v !== undefined && !isFolderShare(v)) return false;
      if (!sameShare(v, expect)) return false;
      if (next === undefined) st.delete(k);
      else st.put({ share_id: next.share_id, share_attempt: next.share_attempt }, k);
      return true;
    });
  }
  /** A GitHub copy's source, by its identity (a notebook's ref, a data file's fid): undefined if it has none, or if
   * its row isn't one (then it isn't a copy this site can name the source of). */
  async ghSource(kind: "notebook" | "file", id: string): Promise<GhSource | undefined> {
    const k = ghIdent(kind, id);
    const v = await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(k)));
    return isGhSource(v) ? { ...v, left: [...v.left] } : undefined;
  }
  /** Records a GitHub copy's source, by its identity, made just now: written over any row there. */
  async setGhSource(kind: "notebook" | "file", id: string, src: GhSource): Promise<void> {
    const k = ghIdent(kind, id);
    if (!isGhSource(src)) throw new WorkspaceError("invalid", "a GitHub copy's source");
    const row: GhSource = { owner: src.owner, repo: src.repo, ref: src.ref, commit: src.commit, path: src.path, listed: src.listed, left: [...src.left] };
    await inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").put(row, k); });
  }
  /** (the migrator's cleanup, holding the lock: an old copy's mark still there after its attempt, counted, and why;
   * the mark as written, or undefined if it went) */
  async noteStaleFailure(where: "files" | "trash", key: string, why: StaleWhy, folder?: string): Promise<StaleMark | undefined> {
    const mk = staleKey(where, key);
    return inTx(this.ws, "meta", "readwrite", async (tx) => {
      const meta = tx.objectStore("meta"), m = (await req(meta.get(mk))) as StaleMark | undefined;
      if (m === undefined) return undefined;
      // (a mark of the old shape: no count yet, so 0; one that isn't a record (older still) becomes one, and still
      // compares as no bytes, as dropStale reads it)
      const was = typeof m === "object" && m ? m : ({} as StaleMark);
      const { folder: _f, ...rest } = was;
      const next: StaleMark = { ...rest, fails: Math.min(STALE_FAILS_CAP, (was.fails ?? 0) + 1), why, ...(folder !== undefined ? { folder } : {}) };
      meta.put(next, mk);
      return next;
    });
  }
  /** `f()` whenever what this page knows of the workspace's durability changes (a quarantine learnt from
   * another tab, a witness found unwritable): the pages show it.  Returns how to stop. */
  onDurability(f: () => void): () => void {
    this.durabilitySubs.add(f);
    return () => this.durabilitySubs.delete(f);
  }
  private durabilityChanged() {
    for (const f of this.durabilitySubs) try { f(); } catch (e) { console.warn("workspace onDurability:", e); }
  }
  // (a quarantine another tab found, persisted in meta or broadcast: this page's changes refused from now on)
  private adoptQuarantine(q: State) {
    // (the tab that found it wrote the fence; this one only stops writing: a closed tab, stale, does nothing)
    if (this.quarantined || this.closed) return;
    this.durability = q;
    this.durabilityChanged();
  }
  /** The workspace's fence in the notebooks' store and their history's (notebook/stores.js FENCE): its identity,
   * and whether it is quarantined or being reset, which every notebook and history write checks in its own
   * transaction.  Written at every open and every change of state, so it always says what meta says.
   * Once the journal's activation has begun (meta's `journal`), each says "journal" where it would say "ok"
   * (plan-sync-slice2-client r4 §1a). */
  async writeFence(again = false) {
    // (called holding the lock, which orders writes within a generation; a fence is never replaced by an earlier
    // generation's, compared in the same transaction, so a stale tab can't put an older one back; one that can't
    // be written is never deleted (its absence would read as a database the workspace never had): its database is
    // marked blocked instead, every write to it refused: the correctness review's CORR-2A4-2 on 28f6511b.  The step, counted
    // in meta, says which write it was)
    const s = this.durability.state;
    const phase = s === "confirmed" || s === "suspected" ? "quarantined" : s === "resetting" ? "resetting" : s === "purging" ? "purging" : "ok";
    // (a tab whose identity meta no longer holds (a reset elsewhere, carried on here or not) writes nothing)
    let jm: JournalState | undefined;
    const step = await inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta"), id = (await req(st.get("identity"))) as Identity | undefined;
      if (id && (id.workspace !== this.identity.workspace || id.generation !== this.identity.generation)) return null;
      jm = (await req(st.get("journal"))) as JournalState | undefined;
      const n = (((await req(st.get("fenceStep"))) as number | undefined) ?? 0) + 1;
      st.put(n, "fenceStep");
      return n;
    });
    if (step === null) return;
    // (the workspace's database named in it: the authority each write confirms, notebook/stores.js)
    const fence = { workspace: this.identity.workspace, generation: this.identity.generation, step, phase, primary: this.ws.name };
    // (the journal's activation (§1a), one way: from its first write on, a store's fence says "journal" where it
    // would say "ok", which every writer of before the journal refuses, and carries the mark `journal: 1`, which
    // no later write takes off, a reset's, a quarantine's or an ordinary refresh's alike.  A store's counters of
    // its unjournaled entries (2c-1d) are kept as they are: only the journal's writes change them)
    const journaling = jm?.active === true || jm?.activating === true;
    const fenceFor = (was: any) => (journaling || was?.journal === 1 ? { ...fence, phase: phase === "ok" ? "journal" : phase, journal: 1 } : fence);
    const kept = (was: any) => Object.fromEntries(FENCE_COUNTERS.filter((k) => was && typeof was === "object" && k in was).map((k) => [k, was[k]]));
    let marked = false, written = 0;
    const put = (db: IDBDatabase, store: string, key: IDBValidKey, rec: (f: object, was: any) => unknown, cur: (v: any) => any) => new Promise<void>((ok, no) => {
      const tx = db.transaction(store, "readwrite"), st = tx.objectStore(store), g = st.get(key);
      // (never replaced by an earlier generation's: a tab left over from before a reset can't put its fence back;
      // within a generation every write holds the workspace's lock, which orders them.  One of a later generation
      // left there (the workspace's own database rolled back behind it) is not this fence written: the database
      // is blocked, as if the write had failed: the correctness review's CORR-56C-1)
      let skipped: unknown = null;
      g.onsuccess = () => {
        const c = cur(g.result);
        if (typeof c?.generation === "number" && c.generation > fence.generation) { skipped = c; return; }
        if (c?.journal === 1) marked = true;
        try { st.put(rec(fenceFor(c), g.result)); } catch (e) { tx.abort(); no(e); }
      };
      tx.oncomplete = () => (skipped ? no(new Error(`a fence of a later generation is there: ${JSON.stringify(skipped)}`)) : ok());
      tx.onerror = () => no(tx.error);
      tx.onabort = () => no(tx.error);
    });
    // (every store the editors write outside the lock, design/workspace-durability.md A.3b: the notebooks', their
    // history's, the boards' history's; one whose fence can't be written is marked blocked in meta, which every
    // write to it reads first (notebook/stores.js), so its writes are refused until a later write succeeds; a
    // fence is never deleted.  meta itself refusing the mark fails the open)
    const blocked: string[] = [];
    const fenceIn = async (db: IDBDatabase | null, store: string, key: IDBValidKey, rec: (f: object, was: any) => unknown, cur: (v: any) => any) => {
      if (!db || JOURNAL_HOOK.unopened?.(db.name)) return;
      try {
        await put(db, store, key, rec, cur);
      } catch (e) {
        console.warn(`workspace fence (${db.name}):`, e);
        blocked.push(db.name);
        return;
      }
      written++;
      JOURNAL_HOOK.afterFence?.(db.name);
    };
    await fenceIn(this.main, "notebooks", FENCE, (f, was) => ({ ...kept(was), id: FENCE, ...f }), (v) => v);
    try { this.hdb ??= await openHistoryDb(); } catch {}
    await fenceIn(this.hdb, "history", [FENCE, ""], (f, was) => ({ ...kept(was), nb: FENCE, time: "", fence: f }), (v) => v?.fence);
    try { this.bhdb ??= await openBoardHistoryDb(); } catch {}
    await fenceIn(this.bhdb, "history", [FENCE, ""], (f, was) => ({ ...kept(was), nb: FENCE, time: "", fence: f }), (v) => v?.fence);
    this.fenceBlocked = blocked;
    // (activation's last barrier, `active`, only once all three fences say "journal": none missing or blocked, the
    // workspace neither quarantined nor being reset; until then it stays begun, and the next write of the fences,
    // at the next open if this tab is gone, carries it on.  A store's mark where meta records no activation (meta's
    // is activation's first write, and a reset keeps it, so only a workspace database lost while the editors'
    // stores were kept) is an activation begun, as it can't go back: recorded, and one more pass makes it whole)
    const done = journaling && phase === "ok" && !blocked.length && written === 3;
    const adopt = !journaling && marked;
    await inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta");
      if (blocked.length) st.put(blocked, "fenceBlocked"); else st.delete("fenceBlocked");
      if (done && jm?.active !== true) st.put({ v: 1, active: true } satisfies JournalState, "journal");
      if (adopt) st.put({ v: 1, active: false, activating: true } satisfies JournalState, "journal");
    });
    if (adopt && !again) await this.writeFence(true);
  }
  /** The journal's activation on this device (plan-sync-slice2-client r4 §1a): begun in meta, then every fence
   * written to say "journal", then `active`, all under the workspace's lock.  One way: nothing turns it off.  A
   * stop at any step (the tab closed, a fence that can't be written) leaves it begun, and the next write of the
   * fences carries it on.  Refused while the workspace is quarantined.  Resolves whether it is active. */
  async activateJournal(): Promise<boolean> {
    // (one way, and for both kinds of document at once: not until this build's boards save through the journal too
    // (board's ask; 2c-1b registers it), so no activation can leave boards' saves refused)
    const missing = JOURNAL_KINDS.filter((k) => !journalWriters.has(k));
    if (missing.length) throw new Error(`the journal can't be turned on yet: ${missing.join(" and ")} don't save through it in this version`);
    return this.locked(async () => {
      await inTx(this.ws, "meta", "readwrite", async (tx) => {
        const st = tx.objectStore("meta"), j = (await req(st.get("journal"))) as JournalState | undefined;
        if (j?.active !== true) st.put({ v: 1, active: false, activating: true } satisfies JournalState, "journal");
      });
      await this.writeFence();
      return this.journalActive();
    }, undefined, { quiet: true });
  }
  /** Whether this device's journal is active: every fence says "journal" (§1a).  Neither the journal's writers
   * nor its sender start before. */
  async journalActive(): Promise<boolean> {
    const j = await inTx(this.ws, "meta", "readonly", async (tx) => (await req(tx.objectStore("meta").get("journal"))) as JournalState | undefined);
    return j?.active === true;
  }
  /** Whether this device's journal activation has begun (or is done): one way, so a page that asked for it can't
   * treat it as undone (DEV's switch, doc-sync-switch.ts enableDocSync). */
  async journalBegun(): Promise<boolean> {
    const j = await inTx(this.ws, "meta", "readonly", async (tx) => (await req(tx.objectStore("meta").get("journal"))) as JournalState | undefined);
    return j?.active === true || j?.activating === true;
  }
  /** The latest generation any of the editors' stores' fences names (0 if none). */
  private async fencesUpTo(): Promise<number> {
    const gen = async (db: IDBDatabase | null, store: string, key: IDBValidKey, f: (v: any) => any) => {
      if (!db) return 0;
      const v = f(await new Promise((ok) => { try { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); } catch { ok(undefined); } }));
      return typeof v?.generation === "number" ? v.generation : 0;
    };
    try { this.hdb ??= await openHistoryDb(); } catch {}
    try { this.bhdb ??= await openBoardHistoryDb(); } catch {}
    return Math.max(await gen(this.main, "notebooks", FENCE, (v) => v), await gen(this.hdb, "history", [FENCE, ""], (v) => v?.fence), await gen(this.bhdb, "history", [FENCE, ""], (v) => v?.fence));
  }
  /** The stores whose fence couldn't be written at the latest try: their writes are refused (the pages' gates too). */
  fenceBlocked: string[] = [];
  private bhdb: IDBDatabase | null = null;
  private hdb: IDBDatabase | null = null;

  /** `ws`: the workspace's database; `main`: "sagebrush" (notebooks, files), or null where there is none. */
  constructor(readonly ws: IDBDatabase, readonly main: IDBDatabase | null, readonly device: string, readonly limits: Limits = LIMITS, private now: () => number = Date.now) {
    if (typeof BroadcastChannel === "function") {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = (ev) => {
        if (ev.data?.from === this.tab) return;
        // (another workspace's, by its database's name: its paths aren't this one's.  A page from before the name was
        // sent says none, and is heard)
        if (typeof ev.data?.db === "string" && ev.data.db !== this.ws.name) return;
        if (Array.isArray(ev.data?.ops)) this.tell({ ops: ev.data.ops, ...(typeof ev.data.installed === "string" ? { installed: ev.data.installed } : {}), ...(Array.isArray(ev.data.renamed) ? { renamed: ev.data.renamed } : {}) }, false);
        if (ev.data?.quarantine) this.adoptQuarantine(ev.data.quarantine);
        // (reset in another tab: this page's workspace is no longer the workspace; reload, as after an upgrade)
        if (ev.data?.reset && (ev.data.reset.workspace !== this.identity.workspace || ev.data.reset.generation !== this.identity.generation)) this.closedElsewhere();
      };
    }
  }

  /** Whether another page (a newer version of Sagebrush) upgraded the workspace's database, closing it here: nothing more can be read or changed from this page until it is reloaded. */
  closed = false;
  private closedSubs = new Set<() => void>();
  /** `f()` when the workspace closes here because another page upgraded it (once); returns how to stop. */
  onClosed(f: () => void): () => void {
    this.closedSubs.add(f);
    return () => this.closedSubs.delete(f);
  }
  private closedElsewhere() {
    if (this.closed) return;
    this.closed = true;
    for (const f of this.closedSubs) try { f(); } catch (e) { console.warn("workspace onClosed:", e); }
  }
  /** This page lets go of the files, for good: a change asked for from now on is refused, saying `why`. */
  letGo(why: string) { this.left = why; this.closed = true; this.close(); }
  private left = "";
  // (closed by another page's upgrade, or let go of: said, not an IndexedDB error)
  private open() {
    if (this.left) throw new WorkspaceError("locked", this.left);
    if (this.closed) throw new WorkspaceError("storage", "your files were upgraded by a newer Sagebrush page: reload this page to use them");
  }

  /** The account whose My files these are (its hash), as known here (my-files-bind.ts); null: nobody's. */
  filesOf: string | null = null;
  /** The accounts that had been in here as this page opened the workspace (signed-in.ts). */
  seen = accountsSeen();
  /** The account whose files these are now (bound by another tab since this page opened: the browser's own workspace says so). */
  private boundTo(): string | null { return this.filesOf ?? (this.ws.name === WS_DB ? filesBound() : null); }
  /** Whether another account was signed in here while this page had these files open, or it let go of them (letGo): then
   *  nothing is written from it. */
  get others(): boolean { if (this.left) return true; const of = this.boundTo(); return of !== null && othersSince(this.seen, of); }
  /** Why nothing is written from this page any more, or null. */
  get othersWhy(): string | null { return this.others ? this.left || OTHERS_WHY : null; }
  /** (contents.ts asks it too, in each of its transactions.) */
  own() { if (this.others) throw new WorkspaceError("locked", OTHERS_WHY); }
  /** The store of the notebook `ref`, which asks this in each write's own transaction. */
  private nbStore(ref: string, journal = false) {
    return Object.assign(journal ? new IdbStore(this.main!, ref, null, { journal: true }) : new IdbStore(this.main!, ref), { gate: () => this.othersWhy });
  }
  /** In the transaction that makes `e`: whose it is written with it, where these files are an account's My files and it is
   *  the one signed in here, so a page closed right after the save leaves no file nobody owns. */
  private noteMaker(tx: IDBTransaction, e: Entry) {
    const who = makerHere(this.boundTo()), id = identOf(e);
    if (who && id) noteMade(tx.objectStore("meta"), id, who);
  }

  /** The workspace of this browser (both databases opened), or a WorkspaceError("storage"); "locked" when it is an
   * account's copy of its My files and that account isn't the one signed in here (signed-in.ts). */
  static async open(opts: { name?: string; mainName?: string; limits?: Limits; now?: () => number } = {}): Promise<Workspace> {
    let ws: IDBDatabase, made: Workspace | undefined, early = false;
    const info: OpenInfo = { fresh: false }, seen = accountsSeen();
    try { ws = await openWorkspaceDb(opts.name, () => (made ? made.closedElsewhere() : (early = true)), undefined, info); } catch (e) { throw new WorkspaceError("storage", `this browser's storage can't be opened: ${(e as Error)?.message ?? e}`); }
    const bound = await readMyFiles({ ws }), owner = bound && bound !== "unreadable" ? bound.account : null;
    if (opts.name === undefined && bound !== "unreadable") setFilesBound(owner);
    // (a binding that can't be read: the account last known for it)
    if (owner !== null ? lockedFor(owner) : bound === "unreadable" && opts.name === undefined && filesLocked()) {
      ws.close();
      throw new WorkspaceError("locked", LOCKED_WHY);
    }
    const main = await openMainDb(opts.mainName ?? "sagebrush");
    const device = await inTx(ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta");
      let d = await req(st.get("device"));
      const made = !(typeof d === "string" && /^[0-9a-f]{16}$/.test(d));
      if (made) st.put((d = hex(8)), "device");
      await noteBegun(st, made, seen);
      return d as string;
    });
    made = new Workspace(ws, main, device, opts.limits ?? LIMITS, opts.now);
    made.place = placeOf(opts.name ?? WS_DB);
    made.filesOf = owner;
    made.seen = seen;
    if (early) made.closedElsewhere();
    await made.arrive(info);
    return made;
  }
  /** meta's identity, quarantine and an unfinished purge, read together. */
  private async metaState(): Promise<{ identity?: Identity; kept?: State; purge: boolean; purgeLocal: boolean; resetting?: Resetting; of: string | null }> {
    return inTx(this.ws, "meta", "readonly", async (tx) => {
      const st = tx.objectStore("meta"), id = await req(st.get("identity")), q = (await req(st.get("quarantine"))) as State | undefined;
      const r = (await req(st.get("resetting"))) as Resetting | undefined, b = await myFilesIn(st), of = b && b !== "unreadable" ? b.account : null;
      return { identity: isIdentity(id) ? id : undefined, kept: q && (q.state === "confirmed" || q.state === "suspected") ? q : undefined, purge: !!(await req(st.get("purgeMain"))), purgeLocal: !!(await req(st.get("purgeLocal"))), resetting: r && isIdentity(r.to) ? r : undefined, of };
    });
  }

  /** The open's decision (design/workspace-durability.md A.2): a prepared reset resolved first (A.3a), then
   * what IndexedDB holds compared with the witnesses; a loss quarantines the workspace, kept in meta so a
   * reload doesn't lift it; otherwise the workspace's identity made if it had none, and the witnesses
   * brought up to it. */
  private async arrive(info: OpenInfo) {
    // (decided and installed holding the lock: two tabs opening at once find one identity, the second reading
    // what the first installed; the correctness review's probe on 2a4e53a8.  Without Web Locks, as before them: unlocked)
    const locks = (globalThis.navigator as any)?.locks;
    // (the fence brought to what meta says in the same hold, at every open)
    const decided = async () => {
      await this.decideHere(info);
      if (this.purgePending && !this.quarantined) this.durability = { state: "purging" };
      await this.writeFence();
    };
    if (locks && typeof locks.request === "function") await this.locked(decided, undefined, { internal: true });
    else await decided();
    // (a reset resumed, or a purge: run here for at most a short while, then on in the background: LIMIT-99B-3)
    if (this.durability.state === "resetting" || this.purgePending || this.localPending) await Promise.race([this.cleanUp(), new Promise((r) => setTimeout(r, RESET_HOOK.openBudgetMs ?? 250))]);
    // (the witnesses brought up to what IndexedDB holds: IndexedDB ahead of them is harmless; a first visit gets none until its first save)
    if (!this.quarantined && this.durability.state !== "first" && locks) await this.locked(async () => {}, undefined, { internal: true, publish: true }).catch(() => {});
    this.watchHidden();
    // (a large move left by a closed page: resumed, or abandoned if it wasn't published (D11))
    if (!this.quarantined && locks) this.resumeRewrite();
  }
  private async decideHere(info: OpenInfo) {
    const { identity, kept, purge, purgeLocal, resetting } = await this.metaState();
    this.localPending = purgeLocal;
    // (a database is new only if, read now under the lock, nobody has made it a workspace yet: another tab's
    // first open may have, since this one's indexedDB.open made it: the correctness review's CORR-2A4-1; Chrome's dataLoss stands)
    if (info.fresh && (identity || (await this.generation()) > 0)) info = { ...info, fresh: false };
    // (a reset to a new workspace stopped part way through its cleanup: resumed in the background, a page per
    // hold of the lock, the open returning at once with every writer refused meanwhile: LIMIT-99B-3)
    if (resetting) {
      this.identity = identity ?? this.identity;
      this.durability = { state: "resetting" };
      return;
    }
    if (kept) {
      this.identity = identity ?? this.identity;
      this.durability = kept;
      return;
    }
    // (an old store's purge not finished: finished after the open, a page at a time; every writer refused until
    // then, so nothing new is made that it would delete: the correctness review's CORR-2A4-3 on 0eefec71)
    if (purge) this.purgePending = true;
    const reads = [readLocal(this.place), await readOpfs(this.place)];
    const held: Held = { fresh: info.fresh, dataLoss: info.dataLoss, dataLossMessage: info.dataLossMessage, workspace: identity?.workspace, generation: identity?.generation, seq: await this.generation() };
    const prepared = best(reads).witness;
    if (prepared?.reset) {
      const out = resolveReset(prepared, held);
      if (out === "rollback") {
        const back: Witness = { ...prepared };
        delete back.reset;
        await this.writeWitnesses(back, true);
        this.identity = identity!;
        this.durability = { state: "ok" };
        return;
      }
      if (out === "finish") {
        await this.setIdentity(identity!, null);
        await this.writeWitnesses(await this.sample(), true);
        this.durability = { state: "ok" };
        return;
      }
      if (out === "unknown") {
        this.identity = identity ?? this.identity;
        this.durability = { state: "unknown", why: "a reset of this workspace was under way, and this browser's storage can't tell how far it got" };
        return;
      }
      // ("lost": a new database under a prepared reset; decided as any loss, below)
    }
    const state = decide(held, reads);
    if (state.state === "confirmed" || state.state === "suspected") {
      // (quarantined: the witness's identity kept, so the next open finds the same; nothing published; other tabs told)
      const w = state.witness;
      const id = identity ?? (w ? { workspace: w.workspace, generation: w.generation } : { workspace: hex(8), generation: 1 });
      await this.setIdentity(id, state);
      this.durability = state;
      this.channel?.postMessage({ from: this.tab, db: this.ws.name, quarantine: state });
      return;
    }
    await this.setIdentity(identity ?? { workspace: hex(8), generation: best(reads).witness?.generation ?? 1 }, null);
    this.durability = state;
    if (state.state === "ok" && state.unavailable) this.witnessDown.local ??= state.unavailable;
  }
  private async setIdentity(id: Identity, quarantine: State | null) {
    await inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta");
      st.put(id, "identity");
      if (quarantine) st.put(quarantine, "quarantine");
      else st.delete("quarantine");
    });
    this.identity = id;
  }
  /** A witness of the workspace as it is now (its identity, its counter and its entries). */
  private async sample(): Promise<Witness> {
    const { seq, entries } = await inTx(this.ws, ["ops", "meta", "entries"], "readonly", async (tx) => {
      const last = await new Promise<number>((ok, no) => { const c = tx.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); });
      const floor = ((await req(tx.objectStore("meta").get("opsFloor"))) as number | undefined) ?? 0;
      return { seq: Math.max(last, floor), entries: await (await entriesOf(tx)).count() };
    });
    return { v: 1, workspace: this.identity.workspace, generation: this.identity.generation, seq, entries, sampled: this.now() };
  }
  /** Both witnesses written: `force` for a reset's own phases and its resolution; otherwise each only if it is
   * newer than the one there (never over a prepared reset).  A write that fails is noted, not thrown. */
  private async writeWitnesses(w: Witness, force = false, which: { local?: boolean; opfs?: boolean } = { local: true, opfs: true }) {
    // (a workspace nobody has made anything in: none, so that one that goes before that isn't said to be lost)
    if (!force && w.generation === 1 && !w.seq && !w.entries) return;
    if (which.local) {
      try {
        const cur = readLocal(this.place);
        if (force || !("witness" in cur) || newer(w, cur.witness)) writeLocal(this.place, w);
        if (this.witnessDown.local) { delete this.witnessDown.local; this.durabilityChanged(); }
      } catch (e) {
        const was = this.witnessDown.local;
        this.witnessDown.local = String((e as Error)?.message ?? e);
        if (!was) this.durabilityChanged();
      }
    }
    if (which.opfs) {
      try {
        const cur = await readOpfs(this.place);
        if (force || !("witness" in cur) || newer(w, cur.witness)) await writeOpfs(this.place, w);
        if (this.witnessDown.opfs) { delete this.witnessDown.opfs; this.durabilityChanged(); }
      } catch (e) {
        const was = this.witnessDown.opfs;
        this.witnessDown.opfs = String((e as Error)?.message ?? e);
        if (!was) this.durabilityChanged();
      }
    }
  }
  /** After a commit, holding the lock: the localStorage witness at once (the first save has one before it is
   * reported), the OPFS one at most every OPFS_EVERY_MS. */
  private async publish() {
    if (this.quarantined) return;
    const w = await this.sample();
    await this.writeWitnesses(w, false, { local: true });
    this.opfsDue = true;
    if (!this.opfsTimer) this.opfsTimer = setTimeout(() => this.flushOpfs(), OPFS_EVERY_MS);
  }
  /** The OPFS witness brought up to date now (holding the lock), if a commit made it due. */
  async flushOpfs() {
    if (this.opfsTimer) clearTimeout(this.opfsTimer);
    this.opfsTimer = null;
    if (!this.opfsDue || this.closed || this.quarantined) return;
    this.opfsDue = false;
    // (only if the lock is free now: a background write never waits behind another tab's hold, which may last;
    // otherwise due still, tried again in OPFS_EVERY_MS)
    const done = await this.locked(async () => { await this.writeWitnesses(await this.sample(), false, { opfs: true }); return true; }, undefined, { internal: true, ifAvailable: true }).catch(() => true);
    if (done !== true && !this.closed) {
      this.opfsDue = true;
      this.opfsTimer ??= setTimeout(() => this.flushOpfs(), OPFS_EVERY_MS);
    }
  }
  private watchHidden() {
    const doc = (globalThis as any).document;
    if (!doc || this.onHidden) return;
    this.onHidden = () => { if (doc.visibilityState === "hidden") void this.flushOpfs(); };
    doc.addEventListener("visibilitychange", this.onHidden);
  }

  /** A deliberate reset (A.3a), prepared in both witnesses, then IndexedDB in one transaction, then the witnesses
   * committed: "new" (a new, empty workspace here: what this browser had is deleted), "delete" (the same), or
   * "keep" (what this browser has now accepted as the workspace, after a suspected loss: nothing deleted).
   * A witness write that fails while preparing refuses the reset, nothing changed. */
  async reset(kind: ResetKind): Promise<Identity> {
    return this.locked(async () => {
      // (a tab whose workspace was reset elsewhere resets nothing: the correctness review's probe on 2a4e53a8; nor while a reset or
      // its purge is under way, from here or another tab: one reset at a time, the correctness review's CORR-28F-1)
      await this.sameIdentity();
      // (a reset to a new workspace already admitted, here or in another tab, is joined: carried on to the target
      // it chose, never another; anything else meanwhile is refused as busy)
      const now0 = await this.metaState();
      if (now0.resetting && kind !== "keep") {
        this.durability = { state: "resetting" };
        return { id: now0.resetting.to, before: null };
      }
      if (now0.resetting || now0.purge) throw new WorkspaceError("storage", "a reset of this workspace is already under way: wait for it to finish, then reload");
      // (past every fence left in the editors' stores too: one of a later generation, left by a rollback of this
      // database, would otherwise block the new workspace's fence for good: CORR-56C-1)
      const g = this.identity.generation, to = Math.max(g, await this.fencesUpTo()) + 1, now = this.now();
      const before = await this.sample();
      const prepared: Witness = { ...before, reset: { to, kind, at: now } };
      // 1. prepared, in both witnesses (one already known unwritable this session is passed over)
      // (both prepared, whatever failed earlier this session; passed over only where storage can't be read at
      // all, which no open can take a witness from)
      const was = readLocal(this.place), wasOpfs = await readOpfs(this.place);
      try {
        if (!("unreadable" in was)) writeLocal(this.place, prepared);
        RESET_HOOK.afterFirstWitness?.();
        if (!("unreadable" in wasOpfs)) await writeOpfs(this.place, prepared);
      } catch (e) {
        // (the first written, the second not: the first put back; if that fails too, the next open finds the
        // prepared reset and rolls it back, IndexedDB being unchanged)
        try {
          if (RESET_HOOK.failCleanup) throw new Error("cleanup refused (test)");
          if (!("unreadable" in was)) writeLocal(this.place, "witness" in was ? was.witness : null);
        } catch {}
        throw new WorkspaceError("storage", `the workspace wasn't reset: its record outside IndexedDB couldn't be written (${String((e as Error)?.message ?? e)}). Nothing was changed`);
      }
      RESET_HOOK.afterPrepare?.();
      // 2. IndexedDB: this workspace kept, at generation g+1, in one small transaction; or a new workspace:
      // the reset marked under way (every writer refused meanwhile, and a stop resumed by the next open), every
      // store emptied a page at a time, then the new identity switched to in one small transaction
      const id: Identity = { workspace: kind === "keep" ? this.identity.workspace : hex(8), generation: to };
      if (kind === "keep") {
        await inTx(this.ws, "meta", "readwrite", async (tx) => {
          const meta = tx.objectStore("meta");
          meta.put(id, "identity");
          meta.delete("quarantine");
        });
      } else {
        await inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").put({ to: id, seq: before.seq } satisfies Resetting, "resetting"); });
        this.durability = { state: "resetting" };
        await this.writeFence();
      }
      return { id, before: before as Witness | null };
    }, undefined, { internal: true }).then(async ({ id }) => {
      // (the cleanup: a page per hold of the lock, then the switch, each in its own hold; then the witnesses committed)
      if (kind !== "keep") await this.cleanUp(true);
      this.identity = id;
      // (the old store's purge still pending (the notebooks' history couldn't be had): writers refused until it's done)
      this.durability = this.purgePending ? { state: "purging" } : { state: "ok" };
      await RESET_HOOK.afterIdb?.();
      return this.locked(async () => {
      // (published only if the workspace is still the one this reset made: the correctness review's CORR-28F-1)
      const { identity: now1 } = await this.metaState();
      if (!now1 || now1.workspace !== id.workspace || now1.generation !== id.generation) throw new WorkspaceError("storage", "the workspace was reset again meanwhile, in another tab: reload this page");
      await this.writeFence();
      // 3. committed, in both witnesses (a write that fails is noted: the next open finds IndexedDB ahead, and harmless)
      const after = await this.sample();
      await this.writeWitnesses(after, true, { local: true });
      RESET_HOOK.afterFirstCommit?.();
      await this.writeWitnesses(after, true, { opfs: true });
      this.channel?.postMessage({ from: this.tab, db: this.ws.name, reset: id });
      this.watchHidden();
      this.durabilityChanged();
      return id;
    }, undefined, { internal: true });
    });
  }

  private cleaning: Promise<void> | null = null;
  private purgePending = false;
  private localPending = false;
  /** Resolves when the cleanup under way here (a reset's, resumed or not, and the old store's purge) is done. */
  settled(): Promise<void> { return this.cleaning ?? Promise.resolve(); }
  /** A reset to a new workspace carried through, or resumed, and the old store's purge: a page per hold of the
   * workspace's lock, yielding between, until nothing is left; then, after a reset, the witnesses committed and
   * the page told.  (`throws`: a stop is thrown, as a reset asked for by the person waits on it; in the
   * background it is noted, and the next open resumes.) */
  cleanUp(throws = false): Promise<void> {
    this.cleaning ??= (async () => {
      let wasResetting = false;
      this.localDoomed = null;
      this.localChecked = false;
      try {
        if ((await this.metaState()).resetting) await this.learnSizes();
        for (;;) {
          const step = await this.locked(() => this.cleanStep(), undefined, { internal: true });
          if (step === "reset") wasResetting = true;
          if (step === "done") break;
          await new Promise((r) => setTimeout(r, 0));
        }
        // (resumed in the background: done, the witnesses committed here; a person's reset commits them itself)
        if (wasResetting && !throws && this.durability.state === "resetting") {
          const { identity } = await this.metaState();
          if (identity) this.identity = identity;
          this.durability = this.purgePending ? { state: "purging" } : { state: "ok" };
          await this.locked(async () => { await this.writeWitnesses(await this.sample(), true); await this.writeFence(); }, undefined, { internal: true });
          this.durabilityChanged();
        }
      } catch (e) {
        if (throws) throw e;
        console.warn("workspace: a reset's cleanup stopped; the next open resumes it:", e);
      } finally {
        this.cleaning = null;
      }
    })();
    return this.cleaning;
  }
  /** One page of the cleanup, holding the lock: a page of a store a reset empties (its files' bytes first), a
   * page of meta's other keys, the switch to the new identity, or a page of the old store's purge. */
  private async cleanStep(): Promise<"reset" | "purge" | "done"> {
    const { resetting, purge, purgeLocal } = await this.metaState();
    if (resetting) {
      for (const name of RESET_STORES) if (await this.deletePage(this.ws, name)) return "reset";
      // (meta's own keys, those it keeps aside: a bounded key cursor, never every key read again: LIMIT-99B-2)
      const keys = await inTx(this.ws, "meta", "readonly", (tx) => new Promise<IDBValidKey[]>((ok, no) => {
        const out: IDBValidKey[] = [], c = tx.objectStore("meta").openKeyCursor();
        c.onsuccess = () => {
          const k = c.result;
          if (!k || out.length >= RESET_PAGE) return ok(out);
          if (!META_KEPT.has(String(k.key))) out.push(k.key);
          k.continue();
        };
        c.onerror = () => no(c.error);
      }));
      if (keys.length) {
        await inTx(this.ws, "meta", "readwrite", async (tx) => { for (const k of keys) tx.objectStore("meta").delete(k); });
        RESET_HOOK.afterPage?.("meta", keys.length);
        return "reset";
      }
      await inTx(this.ws, "meta", "readwrite", async (tx) => {
        const meta = tx.objectStore("meta");
        meta.put(resetting.to, "identity");
        meta.put(resetting.seq, "opsFloor");
        meta.delete("quarantine");
        meta.delete("resetting");
        // (what the old store and localStorage keep is purged next, so nothing brings it back in; a stop
        // before that finishes is finished by the next open or migrate: the correctness review's CORR-2A4-3)
        meta.put(true, "purgeMain");
      });
      this.identity = resetting.to;
      RESET_HOOK.beforePurge?.();
      return "reset";
    }
    if (purge) {
      // (history's stores too where this database has them (web/history/tokens.ts): the next workspace's lineage starts empty)
      if (this.main) for (const st of ["files", "notebooks", ...(this.main.objectStoreNames.contains("pendingHistory") ? ["pendingHistory"] : []), ...(HIST_STORES.every((h) => this.main!.objectStoreNames.contains(h)) ? HIST_STORES : [])]) if (await this.deletePage(this.main, st)) return "purge";
      // (then the notebooks' history database, every row but its fence (2c-1d-iii §6): unknown while it can't be had,
      // so the marker stays, writers stay refused, and the next open tries again)
      const h = await this.purgeHistoryPage();
      if (h === "unknown") {
        // (writers refused meanwhile, here too: a row written now would be purged with the old ones at the next open)
        this.purgePending = true;
        if (this.durability.state === "ok") { this.durability = { state: "purging" }; this.durabilityChanged(); }
        return "done";
      }
      if (h) return "purge";
      // (the old store emptied: writers let go; localStorage's part marked pending in the same transaction)
      await inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").delete("purgeMain"); tx.objectStore("meta").put(true, "purgeLocal"); });
      this.purgePending = false;
      if (this.durability.state === "purging") { this.durability = { state: "ok" }; this.durabilityChanged(); }
      await this.writeFence();
      return "purge";
    }
    if (purgeLocal) {
      // (localStorage's boards and pending copies: LOCAL_PAGE a step from one list (LIMIT-28F-1); its marker
      // dropped only once a full listing finds none left.  Storage that can't be had, listed or emptied now is
      // unknown, never empty (the correctness review's CORR-2A4-3 on 28f6511b): the marker kept, every migrate refused meanwhile,
      // tried again at the next open.  Writers aren't held up by it: the board page's pending copies and a board's
      // marks of the new workspace are under the same prefixes, and each key is removed only if the board it names
      // isn't the workspace's now (the correctness review's CORR-2A4-3 on 56c60932))
      let n: number | "unknown";
      try { n = await this.purgeLocal(); } catch (e) { n = "unknown"; console.warn("workspace: localStorage's old boards couldn't be removed yet; tried again at the next open:", e); }
      if (n === "unknown") { this.localUnknown = true; return "done"; }
      if (n) return "purge";
      await inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").delete("purgeLocal"); });
      this.localUnknown = false;
      return "purge";
    }
    return "done";
  }
  /** One page of `store` deleted (RESET_PAGE records, RESET_BYTES_PAGE where values are files' bytes): how many. */
  private async deletePage(db: IDBDatabase, store: string): Promise<number> {
    const t0 = performance.now();
    const withVersions = db === this.ws && store === "versionBytes";
    const n = await inTx(db, withVersions ? [store, "versions"] : store, "readwrite", async (tx) => {
      // (the notebooks' fence is not a notebook: kept, and never counted)
      const st = tx.objectStore(store), fence = store === "notebooks" ? await req(st.get(FENCE)) : undefined;
      let keys = ((await req(st.getAllKeys(null, RESET_PAGE + 1))) as IDBValidKey[]).filter((k) => k !== FENCE).slice(0, RESET_PAGE);
      if (keys.length && BYTE_STORES.has(store)) {
        // (files' bytes: cut at RESET_PAGE_BYTES by the sizes recorded for them; a size not known counts so
        // that such records go at most RESET_BYTES_PAGE a page)
        const known = withVersions
          ? new Map(((await req(tx.objectStore("versions").getAll(IDBKeyRange.bound(keys[0], keys[keys.length - 1])))) as Version[]).map((v) => [v.id as IDBValidKey, v.size]))
          : this.sizes[store];
        let total = 0, cut = 0;
        for (const k of keys) {
          const size = known?.get(k as any) ?? RESET_PAGE_BYTES / RESET_BYTES_PAGE;
          if (cut > 0 && total + size > RESET_PAGE_BYTES) break;
          total += size;
          cut++;
        }
        keys = keys.slice(0, cut);
      }
      if (keys.length) {
        // (every page a reset deletes is marked as the reset's: the blob stores', and the references in entries,
        // versions and pins it takes with them, the one change of them made without the blob helpers)
        inBlobReset(() => st.delete(IDBKeyRange.bound(keys[0], keys[keys.length - 1])));
      }
      if (fence) st.put(fence);
      return keys.length;
    });
    if (n) {
      RESET_HOOK.afterPage?.(store, n, performance.now() - t0);
      this.resetRemoved += n;
      if (this.durability.state === "resetting" && ++this.resetPages % 20 === 0) this.durabilityChanged();
    }
    return n;
  }
  /** One page of the notebooks' history database's purge (2c-1d-iii §6, the hardening review's D3): at most RESET_PAGE keys,
   * from a bounded getAllKeys page, each deleted by its key in the page's own transaction (never a range: the fence's
   * key, the composite [FENCE, ""], sorts among the notebooks' and is never deleted); the journal's counters (its
   * handles' and its budgets') only once nothing else is left.  How many, or "unknown" if the database can't be had. */
  private async purgeHistoryPage(): Promise<number | "unknown"> {
    let hdb: IDBDatabase | null = null;
    try { hdb = RESET_HOOK.historyDb ? await RESET_HOOK.historyDb() : (this.hdb ??= await openHistoryDb()); } catch {}
    if (!hdb) { console.warn("workspace: the notebooks' history couldn't be opened to empty it; tried again at the next open"); return "unknown"; }
    try {
      const n = await inTx(hdb, "history", "readwrite", async (tx) => {
        const st = tx.objectStore("history");
        const isFence = (k: IDBValidKey) => Array.isArray(k) && k[0] === FENCE && k[1] === "";
        // (the counters: the handles' ([SYNC_NB, "n"]) and each namespace's budgets ([SYNC_NB, "b:..."]), a few)
        const last = [...((await req(st.getAllKeys(IDBKeyRange.bound([SYNC_NB, "b:"], [SYNC_NB, "b:\uffff"])))) as IDBValidKey[])];
        if (await req(st.getKey([SYNC_NB, "n"]))) last.push([SYNC_NB, "n"]);
        const isLast = (k: IDBValidKey) => Array.isArray(k) && k[0] === SYNC_NB && (k[1] === "n" || String(k[1]).startsWith("b:"));
        const keys = (await req(st.getAllKeys(null, RESET_PAGE + last.length + 1))) as IDBValidKey[];
        const page = keys.filter((k) => !isFence(k) && !isLast(k)).slice(0, RESET_PAGE);
        for (const k of page.length ? page : last) st.delete(k);
        return page.length || last.length;
      });
      if (n) RESET_HOOK.afterPage?.("history", n);
      return n;
    } catch (e) {
      console.warn("workspace: the notebooks' history couldn't be emptied yet; tried again at the next open:", e);
      return "unknown";
    }
  }
  /** Files' bytes' sizes, by their keys, from the index: read before the cleanup's pages, a page at a time
   * (writers are refused meanwhile), so its pages can be cut by bytes. */
  private sizes: Record<string, Map<IDBValidKey, number> | undefined> = {};
  /** How many records a reset's cleanup has removed so far here: the resetting notice shows it. */
  resetRemoved = 0;
  private resetPages = 0;
  private async learnSizes() {
    const files = new Map<IDBValidKey, number>(), trash = new Map<IDBValidKey, number>();
    let after: string | undefined;
    for (;;) {
      const page = (await inTx(this.ws, "entries", "readonly", (tx) => req(tx.objectStore("entries").getAll(after === undefined ? IDBKeyRange.lowerBound(STAGE) : IDBKeyRange.lowerBound(after, true), RESET_PAGE)))) as Entry[];
      if (!page.length) break;
      for (const e of page) {
        if (e.kind !== "file") continue;
        if (e.migrated && e.fid) files.set(e.fid, e.size ?? 0);
        if (e.ref && (e.trashed || within(e.path, TRASH))) trash.set(e.ref, e.size ?? 0);
      }
      after = page[page.length - 1].path;
      await new Promise((r) => setTimeout(r, 0));
    }
    this.sizes = { fileBytes: files, trash };
  }
  /** localStorage's boards kept before the workspace, and their pending copies, deleted (after a reset to a new
   * workspace: nothing to bring back in); a key of a board the workspace has now (its pending copy, its marks) kept. */
  // (the keys to purge, listed by one pass over localStorage per cleanup run, then removed LOCAL_PAGE a step from
  // the list: never a scan per step, nor key(i) indexes trusted across removals: the hardening review's LIMIT-28F-1)
  private localDoomed: string[] | null = null;
  private localChecked = false;
  /** Whether localStorage's part of the old store's purge couldn't be done at the latest try (it is tried
   * again at every open; until it is done no migrate brings anything in). */
  localUnknown = false;
  // (how many keys a step went through; a throw when localStorage can't be had, listed or emptied)
  private async purgeLocal(): Promise<number> {
    const doomedKey = (k: string | null) => !!k && (k.startsWith("sagebrush-board:local:") || k.startsWith(BOARD_KEYS.pending("")) || k.startsWith(BOARD_KEYS.unread("")));
    const ls: Storage = globalThis.localStorage;
    if (!ls) throw new Error("no localStorage");
    if (!this.localDoomed?.length && !this.localChecked) {
      // (a list once per run; listed again once when it runs out, to find any key it missed)
      this.localChecked = this.localDoomed !== null;
      const keys: string[] = [];
      for (let i = 0, n = ls.length; i < n; i++) { const k = ls.key(i); if (k !== null) keys.push(k); }
      this.localDoomed = keys.filter(doomedKey);
    }
    const page = this.localDoomed!.splice(0, LOCAL_PAGE);
    if (!page.length) return 0;
    // (the board each key names: "sagebrush-board:local:REF…", or the pending copy's prefix and REF)
    const refOf = (k: string) => (k.startsWith("sagebrush-board:local:") ? k.slice(22, 34) : k.slice((k.startsWith(BOARD_KEYS.unread("")) ? BOARD_KEYS.unread("") : BOARD_KEYS.pending("")).length));
    const ours = await inTx(this.ws, "entries", "readonly", async (tx) => {
      const ix = tx.objectStore("entries").index("byRef");
      const found = await Promise.all(page.map((k) => req(ix.getKey(["board", refOf(k)]))));
      return new Set(page.filter((_, i) => found[i] !== undefined));
    });
    // (read just before each removal: never a key the workspace's board has; a later replacement of one listed
    // for an old board is the same old board's, which the workspace doesn't have)
    for (const k of page) if (!ours.has(k)) ls.removeItem(k);
    RESET_HOOK.afterPage?.("localStorage", page.length);
    return page.length;
  }

  close() {
    this.hdb?.close();
    this.bhdb?.close();
    if (this.opfsTimer) clearTimeout(this.opfsTimer);
    this.opfsTimer = null;
    if (this.onHidden) (globalThis as any).document?.removeEventListener("visibilitychange", this.onHidden);
    this.channel?.close();
    this.ws.close();
    this.main?.close();
  }

  // ------------------------------------------------------------ reading

  /** The entries in `folder` (with `recursive`, everything under it), by path.  Trash shows only when listed itself. */
  /** `opts.admit` (the host's, AdmitCheck): asked about the folder, in the same read, then about each entry
   * listed (role "child"); an entry it refuses as out of scope (OutOfScope) is left out, a refused folder lists
   * nothing, and any other error is list's. */
  /** (P0 #1) The documents whose content is in this browser: a notebook's record, or its synced history started here
   * (arrived by sync: its record is made from that history at its first open); a board's record.  The Files list says
   * "on another device" for another device's documents not among them.  `unread`: the synced histories couldn't be read,
   * so a notebook not among them may be here all the same. */
  /** `records`: the notebooks that have a record. `arrived`: those with a synced history here, of one version at
   *  least (one that was only started has none yet, and no record can be made from it). */
  async contentIds(): Promise<{ notebook: Set<string>; board: Set<string>; records: Set<string>; arrived: Set<string>; unread?: boolean }> {
    let unread = false;
    const records = new Set<string>(this.main ? ((await this.mainTx("notebooks", "readonly", (st) => st.getAllKeys())) as string[]).filter((k) => k !== FENCE) : []);
    const notebook = new Set(records), arrived = new Set<string>();
    const board = new Set<string>((await inTx(this.ws, "boards", "readonly", (tx) => req(tx.objectStore("boards").getAllKeys()))) as string[]);
    try {
      const hdb: IDBDatabase = await openHistoryDb();
      try {
        // (the registry, then each registered notebook's start row, in one transaction)
        await new Promise<void>((ok, no) => {
          const tx = hdb.transaction("history", "readonly"), st = tx.objectStore("history"), pre = "d:local:";
          const regs = st.getAll(IDBKeyRange.bound([SYNC_NB, pre], [SYNC_NB, pre + "\uffff"]));
          regs.onsuccess = () => {
            for (const r of regs.result as { time: string; v?: { h?: unknown } }[]) {
              const h = r?.v?.h;
              if (typeof h !== "string") continue;
              const m = st.get([SYNC_NB + h, "m"]);
              m.onsuccess = () => {
                if (!m.result?.v) return;
                notebook.add(r.time.slice(pre.length));
                const j = st.get([SYNC_NB + h, "j"]);
                j.onsuccess = () => { if (j.result?.v?.j) arrived.add(r.time.slice(pre.length)); };
              };
            }
          };
          tx.oncomplete = () => ok();
          tx.onerror = tx.onabort = () => no(tx.error);
        });
      } finally {
        hdb.close();
      }
    } catch (e) {
      // (the history database unreadable here: notebooks known only by their records; said, sync-docs' N-AD-3)
      console.warn("workspace: the notebooks' synced histories couldn't be read for the Files list:", e);
      unread = true;
    }
    return { notebook, board, records, arrived, ...(unread ? { unread } : {}) };
  }
  /** The record of the notebook `ref` as its synced history has it, as its first open makes it, and later ones take in what
   *  came since (journal/store.js load). Whether it could be: not where this page can't write it, or another tab does. */
  async fromHistory(ref: string): Promise<boolean> {
    const make = NB_JOURNAL_HOOK.store;
    if (!make || !this.main) return false;
    const store = await make(this.main, ref);
    store.gate = () => this.othersWhy;
    if (store.patches) store.patches.gate = store.gate;
    try {
      await store.load();
      return !!store.writer;
    } finally { try { await store.release?.(); } catch {} }
  }
  /** `opts.trash`: the root's list has Trash and what is in it too, all as they are at one moment. */
  async list(folder: string = "/", opts: { recursive?: boolean; trash?: boolean } & Admitted = {}): Promise<Entry[]> {
    const f = path(folder), admit = admitOf(opts.admit);
    this.open();
    // (through the read model: while a large move is being applied, the tree as it is after it, D11)
    // (with admit, each entry's chain: the folder's own and the folder, then the listed folders between it and
    // the entry, all from this one read)
    const top: Entry[] = [];
    const all: Entry[] = await inTx(this.ws, "entries", "readonly", async (tx) => {
      const ev = await entriesOf(tx);
      if (admit) {
        const at = await this.admitIn(tx, admit, "list", "target", f);
        for (const a of foldersAbove(f)) {
          const e = await ev.get(a);
          if (!e) break;
          top.push(e);
        }
        if (at) top.push(at);
      }
      return opts.recursive ? ev.subtree(f) : ev.list(f);
    });
    const shown = all.filter((e) => (opts.recursive || parentOf(e.path) === f) && (opts.trash || within(f, TRASH) || !within(e.path, TRASH))).map((e) => this.withNote(e));
    if (!admit) return shown;
    const folders = new Map(shown.filter((e) => e.kind === "folder").map((e) => [e.path, e]));
    return shown.filter((e) => {
      const chain = [...top, ...foldersAbove(e.path).filter((a) => a.length > f.length && within(a, f)).map((a) => folders.get(a)).filter((x): x is Entry => !!x)];
      try {
        admit({ op: "list", role: "child", path: e.path, entry: e, chain });
        return true;
      } catch (err) {
        // (only an entry outside the scope is left out; a revocation or a fault is list's error, never a shorter list)
        if (err instanceof OutOfScope) return false;
        throw err;
      }
    });
  }

  // ------------------------------------------------------------ for "Export all current files" (export plan E1 r2c §2)
  /** Up to `limit` rows of `entries` after path `after` (null: from the first), in path order, Trash's and the root's
   * included (the caller leaves them out).  Refused `busy` while a large move is being applied: the export pages the
   * physical rows, which are the logical tree only when no move record is active. */
  async entriesPage(after: string | null, limit: number): Promise<Entry[]> {
    this.open();
    return inTx(this.ws, "entries", "readonly", async (tx) => {
      if ((await entriesOf(tx)).active) throw busyError();
      return (await req(tx.objectStore("entries").getAll(after === null ? undefined : IDBKeyRange.lowerBound(after, true), limit))) as Entry[];
    });
  }
  /** Up to `limit` op records after seq `after`, in order. */
  async opsPage(after: number, limit: number): Promise<Op[]> {
    return inTx(this.ws, "ops", "readonly", (tx) => req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(after, true), limit)));
  }
  /** The highest seq of op records deleted (dropOps): ops after a seq below it may be gone. */
  async opsFloor(): Promise<number> {
    return ((await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get("opsFloor")))) as number | undefined) ?? 0;
  }
  /** An entry and its contents read together, holding the workspace's lock (exclusive across tabs): what is returned
   * is one state of that entry (the export's capture). */
  async readLocked(p: string, signal?: AbortSignal): Promise<{ entry: Entry; content: any; rev: number; tag?: string }> {
    // (`signal`: the wait for the lock ends at a Cancel (the export's, the correctness review's E1-A4); a read already under way runs to
    // its end, and the export's capture stops without waiting for it: run.ts stoppable)
    return this.locked(() => this.readNow(p), signal);
  }
  /** Whether an entry's contents are in this browser, checked by key without reading them (the export's preflight:
   * an unflagged data file without its bytes is refused before anything is written, the correctness review's E1-A2). */
  async present(p: string): Promise<boolean> {
    const e = await this.stat(p);
    if (!e || e.remote || e.missing) return false;
    if (e.kind === "folder") return true;
    if (e.kind === "notebook") return (await this.mainTx("notebooks", "readonly", (st) => st.getKey(e.ref!))) !== undefined;
    if (e.kind === "board") return (await inTx(this.ws, "boards", "readonly", (tx) => req(tx.objectStore("boards").getKey(e.ref!)))) !== undefined;
    if (e.blob !== undefined) return (await inTx(this.ws, "blobs", "readonly", (tx) => blobPresent(tx, e.blob!)));
    if (e.migrated) return (await inTx(this.ws, "fileBytes", "readonly", (tx) => req(tx.objectStore("fileBytes").getKey(e.fid!)))) !== undefined;
    // (kept the old way: read, as contents() does; such files are few, and the migrator moves them)
    return (await this.contents(e)) !== undefined;
  }
  /** The last export prepared on this device, of this workspace (meta "export:last"), or undefined. */
  async lastExport(): Promise<{ at: number; partial: boolean; members: number; bytes: number } | undefined> {
    return (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get("export:last")))) as any;
  }
  async setLastExport(r: { at: number; partial: boolean; members: number; bytes: number }): Promise<void> {
    await inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").put(r, "export:last"); });
  }
  /** A Delegate Merge's record on this device, for one task (meta "delegate-merge:<task>": web/agents/delegate-merge.ts
   * writes and checks it), or undefined; `null` clears it. */
  async delegateMerge(task: string): Promise<unknown> {
    return inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get("delegate-merge:" + task)));
  }
  async setDelegateMerge(task: string, rec: unknown): Promise<void> {
    await inTx(this.ws, "meta", "readwrite", async (tx) => { const st = tx.objectStore("meta"); if (rec === null) st.delete("delegate-merge:" + task); else st.put(rec, "delegate-merge:" + task); });
  }

  /** One entry, or undefined.  `opts.admit` (the host's, AdmitCheck): asked in the same read, before it answers. */
  async stat(p: string, opts: Admitted = {}): Promise<Entry | undefined> {
    const q = path(p), admit = admitOf(opts.admit);
    this.open();
    const e = await inTx(this.ws, "entries", "readonly", async (tx) => (admit ? this.admitIn(tx, admit, "stat", "target", q) : (await entriesOf(tx)).get(q)));
    return e && this.withNote(e);
  }
  /** (#23025) The files whose download waits for room in this browser (sync-fetch.ts): kept here, so for as long as the
   * page is open, whatever becomes of the connection. */
  readonly noRooms: NoRooms = new Map();
  /** `e` with the note that it waits for room, also where there was none even to write that note on it. */
  private withNote(e: Entry): Entry {
    const x = e.fetch && e.fid ? this.noRooms.get(e.fid) : undefined;
    return x?.note && x.sha256 === e.fetch && x.rev === (e.rev ?? 0) && !(e.fetchFailed && e.fetchFailed.at >= x.note.at) ? { ...e, fetchFailed: x.note } : e;
  }

  /** An entry and its contents: a notebook's document, a board's document,
   * a data file's bytes, a folder's entries; with the revision to give
   * write() as `base`. */
  /** A data file's bytes, only if they are at most `max` bytes: checked
   * holding the lock (a write can't grow it between the check and the
   * read), and by the bytes read; else a WorkspaceError("limit"), with
   * nothing more read than the check needs (a preview, LIMIT-F85-1). */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, before anything is read. */
  async readUpTo(p: string, max: number, opts: Admitted & Fetched = {}): Promise<{ entry: Entry; content: Uint8Array }> {
    const admit = admitOf(opts.admit);
    return this.brought(opts, () => this.locked(async () => {
      await this.admitAt(admit, "read", "target", path(p));
      const e = await this.mustStat(p);
      if (e.kind !== "file") throw new WorkspaceError("invalid", `${e.path} isn't a data file`);
      if ((e.size ?? 0) > max) throw new WorkspaceError("limit", `${e.path} is larger than ${max} bytes`);
      const c = await this.readContents(e);
      if (c === undefined) throw e.remote && e.cloud ? new NotHere(e) : new WorkspaceError("missing", `the contents of ${e.path} are not in this browser`);
      if (c.byteLength > max) throw new WorkspaceError("limit", `${e.path} is larger than ${max} bytes`);
      return { entry: e, content: c };
    }));
  }
  /** The contents of `e` fetched, if they are in Cloud and not on this device (a page that opens a document by its record). */
  async fetched(e: Entry | undefined): Promise<void> {
    if (e?.remote && e.cloud) await (await import("./bring.ts")).bring(this, e);
  }
  private readonly usedAt = new Map<string, number>();
  /** A person's read, as distinct from the sync looking at the same bytes. Only files in fileBytes can be let go of. */
  private async readContents(e: Entry) {
    const now = this.now(), id = e.ident;
    if (e.kind !== "file" || e.remote || !id || !recentOnly() || !this.boundTo()) return this.contents(e);
    let bytes: Uint8Array | undefined;
    if (now - (this.usedAt.get(id) ?? -Infinity) < USED_EVERY_MS) bytes = await this.contents(e);
    else try {
      const C = await this.cloudFiles();
      if (e.migrated && e.blob === undefined && e.fid) bytes = await C.readUsed(this, e.fid, id);
      else {
        bytes = await this.contents(e);
        if (bytes !== undefined) await C.used(this, id, now);
      }
      if (bytes !== undefined) this.usedAt.set(id, now);
    } catch (x) {
      // (a full store mustn't prevent a read)
      console.warn("workspace: used", x);
      bytes = await this.contents(e);
    }
    if (bytes === undefined) {
      // (another tab let go of it after the stat, before this read, for read() doesn't hold the lock: fetch it as usual)
      const current = await this.stat(e.path);
      if (current?.ident === id && current.remote && current.cloud) throw new NotHere(current);
    }
    return bytes;
  }
  /** `f`; if what it needs is in Cloud, not on this device, that is fetched, and `f` run again. Never called holding the
   *  lock: a fetch takes as long as it takes. */
  private async brought<T>(o: Fetched, f: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      try { return await f(); } catch (e) {
        // (…let go of again before it was read, or changed elsewhere)
        if (!(e instanceof NotHere) || o.here || i === 5) throw e;
        await this.fetched(e.entry);
      }
    }
  }
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, then the entry and its contents read in the
   * same hold, so what is returned is what was admitted (a document read is one checked operation). */
  async read(p: string, opts: Admitted & Fetched = {}): Promise<{ entry: Entry; content: any; rev: number; tag?: string }> {
    const admit = admitOf(opts.admit);
    if (!admit) return this.brought(opts, () => this.readNow(p));
    return this.brought(opts, () => this.locked(async () => {
      await this.admitAt(admit, "read", "target", path(p));
      return this.readNow(p, admit);
    }));
  }
  /** An entry's revision as readNow gives it (a notebook's record's, a board's record's, a data file's), its contents
   * not there: undefined. */
  private async revNow(e: Entry): Promise<number | undefined> {
    if (e.kind === "folder") return 0;
    if (e.kind === "file") return e.rev ?? 0;
    const c = await this.contents(e);
    if (c === undefined) return undefined;
    return e.kind === "notebook" ? c.rev ?? 0 : (c as BoardRecord).rev;
  }
  private async readNow(p: string, admit?: (c: AdmitCheck) => void): Promise<{ entry: Entry; content: any; rev: number; tag?: string }> {
    const e = await this.mustStat(p);
    if (e.kind === "folder") return { entry: e, content: await this.list(e.path, admit ? { admit } : {}), rev: 0 };
    const c = await this.readContents(e);
    if (c === undefined) throw e.remote && e.cloud ? new NotHere(e) : new WorkspaceError("missing", `the contents of ${e.path} are not in this browser`);
    if (e.kind === "notebook") return { entry: e, content: c, rev: c.rev ?? 0 };
    if (e.kind === "board") return { entry: e, content: (c as BoardRecord).doc, rev: (c as BoardRecord).rev, ...((c as BoardRecord).tag ? { tag: (c as BoardRecord).tag } : {}) };
    return { entry: e, content: c, rev: e.rev ?? 0 };
  }

  // ------------------------------------------------------------ changing

  /** A folder, and any folders above it that aren't there. */
  async mkdir(p: string, opts: Collect & Admitted = {}): Promise<Entry> {
    const q = path(p), collect = sinkOf(opts?.collect), admit = admitOf(opts?.admit);
    if (q === "/") throw new WorkspaceError("invalid", "the top folder is always there");
    if (within(q, TRASH)) throw new WorkspaceError("invalid", "Trash holds only what was deleted");
    return this.locked(async () => {
      await this.admitAt(admit, "mkdir", "target", q);
      const ops: Op[] = [];
      const e = await inTx(this.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
        const ev = await fenceCheck(tx, [q]);
        await this.folders(tx, q, ops);
        return (await ev.get(q))!;
      });
      this.tell({ ops });
      return e;
    }, undefined, { collect });
  }

  /** A new notebook, board or data file at `p`, its kind said by its name;
   * `content` its document or bytes (else a blank one), `mode` a document's
   * language.  A path that's taken is refused, never written over. */
  /** Its provenance: "elsewhere" (`made` given here is not read: only the host's createByPerson says "person"). */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, before anything is made. */
  /** `opts.ident` (the page's own sync's, newIdent): the new file's identity, chosen before it is made, so that a sync cut
   * off just after making it knows the file for its own. One in use is refused; never an agent's to give (forAgent). */
  async create(p: string, opts: { content?: unknown; mode?: string; signal?: AbortSignal; ident?: string; code?: boolean } & Collect & Admitted = {}): Promise<Entry> {
    return this.createAs(p, opts, "elsewhere");
  }
  /** create(), made by the person in this site's own UI: provenance "person" (design/capabilities.md §6).
   * For the pages' own New only: not offered to agents (forAgent), and no option of create() reaches it. */
  async createByPerson(p: string, opts: { content?: unknown; mode?: string; signal?: AbortSignal } & Collect = {}): Promise<Entry> {
    return this.createAs(p, opts, "person");
  }
  /** create(), a copy of `source` (a page's copy of a board: a conflict's, a closed page's changes,
   * Duplicate): the source's provenance, whatever it is (unknown stays unknown).  Not offered to agents. */
  async createCopyOf(source: Pick<Entry, "made">, p: string, opts: { content?: unknown; mode?: string; signal?: AbortSignal } & Collect = {}): Promise<Entry> {
    return this.createAs(p, opts, source.made);
  }
  /** (sync, #22928) A data file at `p` of `bytes`, which `meta`'s record at `key` has kept: the record deleted in the file's own
   * transaction, so it is made once.  False: the record isn't there any more (another tab made it), and nothing is made. */
  async createKept(p: string, bytes: Uint8Array, key: string): Promise<boolean> {
    const q = path(p), gone = new Error("made already");
    if (q === "/" || within(q, TRASH) || kindOf(q) !== "file") throw new WorkspaceError("invalid", `can't make ${q}`);
    try {
      await this.locked(() => this.make(q, "file", bytes, undefined, undefined, "elsewhere", async (tx) => {
        const meta = tx.objectStore("meta");
        if ((await req(meta.getKey(key))) === undefined) throw gone;
        meta.delete(key);
        return () => {};
      }));
      return true;
    } catch (e) {
      if (e === gone) return false;
      throw e;
    }
  }
  /** The notebook `content`, typed in a page that couldn't save it, at `p`: made once, by the identity its page gave it (null:
   *  it was already). Where it came from isn't known. */
  async createTyped(p: string, content: unknown, mode: string, ident: string): Promise<Entry | null> {
    const q = path(p);
    if (within(q, TRASH) || kindOf(q) !== "notebook") throw new WorkspaceError("invalid", `can't make ${q}`);
    return this.locked(async () => (await this.pathOf("notebook", ident)) ? null
      : this.make(q, "notebook", content, mode, undefined, undefined, async (tx) => { this.noteMaker(tx, { kind: "notebook", ref: ident } as Entry); return () => {}; }, ident));
  }
  private async createAs(p: string, opts: { content?: unknown; mode?: string; signal?: AbortSignal; ident?: string; code?: boolean } & Collect & Admitted, made: Entry["made"], guard?: SaveGuard): Promise<Entry> {
    const q = path(p), kind = kindOf(q), content = owned(opts.content, this.limits.maxFileBytes), collect = sinkOf(opts.collect), admit = admitOf(opts.admit);
    if (q === "/" || within(q, TRASH)) throw new WorkspaceError("invalid", `can't make ${q}`);
    return this.locked(async () => {
      await this.admitAt(admit, "create", "target", q);
      // (a guard: checked in the entry's own transaction, make()'s gate)
      return this.make(q, kind, content, opts.mode, undefined, made, guard ? async (tx) => { await guardIn(tx, guard); return () => {}; } : undefined, opts.ident, opts.code || this.actor !== "person");
    }, opts.signal, { collect }).then((e) => { this.askToKeep(); return e; });
  }

  /** New contents for a notebook, board or data file; with `base` (the
   * revision read() gave), only if nothing else wrote it since: otherwise a
   * WorkspaceError("conflict") with the current contents, nothing written. */
  /** `tag` (a board): who wrote it, kept on the record (a page's session, so that page can tell its own writes from others'). `keepEmpty: false` (a data file): no version of empty bytes (Python's open("w") empties a file before writing it); a version of an empty file is kept otherwise. `code` (a data file): what a notebook's code writes (Entry.code). */
  /** `fid` (a data file): only if the file at `p` is still that one, its own id, not another put at its path since (a WorkspaceError("conflict")).  Checked holding the lock, before anything else is done: another file at `p`, not yet moved beside the index, isn't moved first (the correctness review R6-A3-1). */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, before anything is read or changed. */
  /** `opts.expect`: only that entry (its kind, fid, creation and, a document's, ref, as remove's), checked holding the
   * lock: another there now, a WorkspaceError("conflict"), nothing written. */
  async write(p: string, content: unknown, opts: { base?: number; tag?: string; keepEmpty?: boolean; fid?: string; over?: boolean; code?: boolean; expect?: Pick<Entry, "kind" | "fid" | "created" | "ref"> } & Collect & Admitted & Authored = {}): Promise<{ entry: Entry; rev: number; late?: string }> {
    // (an agent's write with its author (S6): only from an agent's view (forAgent, whose host gives it), the author's
    // actor that view's; anything else refused before anything is read or written)
    if (opts.author !== undefined) {
      const a = authorOf(opts.author);
      if (!a || a.actor !== this.actor) throw new WorkspaceError("invalid", "an author is given by the agent's host, for that agent's own writes");
      opts = { ...opts, author: a };
    }
    // (the bytes as given at the call, copied before any wait: a caller's change to them afterwards is never written)
    const c = owned(content, this.limits.maxFileBytes);
    // (every write takes its turn for the workspace's lock at the call, as before; one that finds a notebook under
    // sync's journal there is written through the journal instead (writeJournaled), which checks the path again under
    // the lock before anything is written.  Refused, when NB_WRITES_MAX are already under way, before it is read as a
    // notebook or anything is made or sent for it (its copy above, taken at the call, is let go with it))
    const out = await this.brought({}, async (): Promise<{ entry: Entry; rev: number; late?: string }> => { try {
      // (an agent's write of a notebook kept by this browser's TimeTravel: the version before it and its result, each
      // with its author, around the write (authoredNotebook); a data file's are kept in the write's own transaction)
      const nb = opts.author ? await this.authoredNotebook(p, c, opts.author, opts) : null;
      return nb ? await nb.around((expect) => this.writeLocked(p, c, { ...opts, expect })) : await this.writeLocked(p, c, opts);
    } catch (e) {
      if (!(e instanceof ToJournal)) throw e;
      this.nbWriteRoom();
      return this.writeJournaled(p, c, opts, e.ref);
    } });
    this.askToKeep();
    return out;
  }
  /** A whole write of the notebook at `p` (ref `ref`) under sync's journal (design: an agent's whole write of a
   * notebook under sync's journal, r3).  The notebook's writer is whoever holds its writer lock
   * (NB_WRITER_LOCK + ref, the journal store's): with no holder, the record is written as `create` writes one under
   * the journal (marked unjournaled, the stored j kept) for the next writer's load to take in; with one, the holder
   * makes the write, asked on the notebook's handover channel (web/page/handover.ts) in two phases, the commit sent
   * only after the path and the grant are checked again.  The workspace's lock is held only around bounded steps,
   * never across another tab's answer or save; every ok comes from reading the record again (this ref, a revision
   * past the base, this whole document), never from an answer alone. */
  private async writeJournaled(p: string, content: unknown, opts: { base?: number; tag?: string; expect?: Pick<Entry, "kind" | "fid" | "created" | "ref"> } & Collect & Admitted & Authored, ref: string): Promise<{ entry: Entry; rev: number; late?: string }> {
    const base = opts.base;
    const doc = nbDoc(content) as any;
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.cells)) throw new WorkspaceError("invalid", "a notebook is {cells: [...]}");
    const { id: _i, rev: _r, updated: _u, baseRev: _b, ...rest } = doc;
    // (each cell with its id: one it was given, or the one the page gives it on every device and load (nbformat.js
    //  cellIdFor), so the notebook stored is the one shown: an agent's notebook that runs by itself is compared by its
    //  cells' ids)
    // (and in the form a tab that shows it keeps it, or its record is another document than this one (#15454): an empty
    //  notebook has one empty cell, and a line of code or Markdown ends in LF alone; a raw cell's text is kept as it is)
    const given = rest.cells.length ? rest.cells.map((c: any) => (c?.type !== "raw" && typeof c?.code === "string" && c.code.includes("\r") ? { ...c, code: c.code.replace(/\r\n?/g, "\n") } : c)) : [{ code: "" }];
    const want = { ...rest, cells: withCellIds(ref, given) };
    // (an ok: the record holds this whole document (notebook-form docValue: every field but the store's envelope, each
    // cell whole), its language too if it names one)
    const withMode = want.mode !== undefined, key = docValue(want, withMode);
    // (one request per document asked for at once: the same write asked again while it is under way is that one; at
    // most NB_WRITES_MAX under way, each holding its document; one that ended is forgotten at once, its document with it)
    const one = `${ref}\n${base ?? ""}\n${opts.author ? JSON.stringify(opts.author) : ""}\n${key}`, running = this.nbWrites.get(one);
    if (running) return running.run;
    this.nbWriteRoom();
    const entry = { run: null as unknown as Promise<{ entry: Entry; rev: number }> };
    this.nbWrites.set(one, entry);
    entry.run = this.writeJournaledOnce(p, want, key, withMode, opts, ref).finally(() => { if (this.nbWrites.get(one) === entry) this.nbWrites.delete(one); });
    return entry.run;
  }
  /** An agent's write of the notebook at `p` (S6), when this browser's TimeTravel keeps it (not under sync's journal,
   * whose saves keep its versions: writeJournaled): `around(write)` keeps the notebook as it is now as a version (the
   * state before the change, unless TimeTravel's latest version already holds it), makes the write, then keeps what it
   * wrote (its result), each with the author.  Refused before anything is written when TimeTravel can't keep the first
   * (unavailable, paused, the store refusing) or the write would be refused anyway (a base that isn't the record's,
   * another notebook at `p`, contents that aren't a notebook).  One that changes nothing a version holds keeps none.
   * The result kept after the write: two databases, so not one transaction with it; if it isn't kept, the write
   * stands and `late` says so (the notebook's next open records it, as its catch-up does, without the author).  Null
   * for anything else (a data file: writeFile keeps its versions in the write's own transaction). */
  private async authoredNotebook(p: string, content: unknown, author: Author, opts: { base?: number; expect?: Pick<Entry, "kind" | "fid" | "created" | "ref"> } & Admitted): Promise<{ around(write: (expect: Pick<Entry, "kind" | "fid" | "created" | "ref">) => Promise<{ entry: Entry; rev: number }>): Promise<{ entry: Entry; rev: number; late?: string }> } | null> {
    const base = opts.base, admit = admitOf(opts.admit);
    // (the host's admission first, as the write's own: a write it refuses keeps nothing, and says nothing of the path)
    const e = await this.lockedFor(p, async () => { await this.admitAt(admit, "write", "target", path(p)); return this.stat(p); });
    if (!e || e.kind !== "notebook" || !e.ref || !this.main || e.remote || e.trashed) return null;
    if ((await this.mainTx("notebooks", "readonly", (st) => st.get(FENCE)))?.phase === "journal") return null;
    // (the record as the page shows it: each cell with its id (one stored without, as a notebook from before cell ids
    // is, given the one the page gives it on every load: nbformat.js cellIdFor), so TimeTravel keeps every cell)
    const ref = e.ref, record = async () => { const r = (await this.mainTx("notebooks", "readonly", (st) => st.get(ref))) as any; return r && Array.isArray(r.cells) ? { ...r, cells: withCellIds(ref, r.cells) } : r; };
    const why = (x: unknown) => String((x as Error)?.message ?? x).slice(0, 300);
    // (what the write would be refused for, asked before anything is kept: the file it is of, and what it writes)
    const { kind, fid, created } = e, expect = opts.expect ?? { kind, fid, created, ref };
    const still = () => this.lockedFor(p, async () => {
      await this.admitAt(admit, "write", "target", path(p));
      const n = await this.mustStat(p);
      if (n.trashed || within(n.path, TRASH)) throw new WorkspaceError("invalid", "restore it from Trash first");
      if (n.kind !== expect.kind || n.fid !== expect.fid || n.created !== expect.created || (n.ref ?? null) !== (expect.ref ?? null) || n.ref !== ref) throw new WorkspaceError("conflict", `${n.path} is another file now`);
    });
    const doc = nbDoc(content) as any;
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.cells)) throw new WorkspaceError("invalid", "a notebook is {cells: [...]}");
    const once = async (write: (at: typeof expect) => Promise<{ entry: Entry; rev: number }>): Promise<{ entry: Entry; rev: number; late?: string }> => {
        const h = NB_HISTORY_HOOK.open ? await NB_HISTORY_HOOK.open(ref, this.main!).catch(() => null) : null;
        if (!h) throw new WorkspaceError("storage", `${e.path}: TimeTravel isn't available in this page, so an agent's change to it can't be kept in its history: nothing was written`);
        try {
          // (the state before: refused here, nothing written, if it can't be kept, or if the write would be refused
          // anyway (its base not the record's revision now): so a refused write keeps nothing)
          await still();
          const before = await record();
          if (base !== undefined && (before?.rev ?? 0) !== base) throw new WorkspaceError("conflict", `${e.path} was changed elsewhere`, before ?? null);
          // (nothing a version holds would change: none is kept, of before or after)
          const same = !!before && !!h.same?.(before, { ...doc, mode: doc.mode ?? before.mode ?? e.mode, cells: withCellIds(ref, doc.cells) });
          if (before && !same) {
            try { await h.keep(before, { author, step: "before" }); } catch (x) { throw new WorkspaceError("storage", `${e.path}: TimeTravel couldn't keep the notebook as it is before this change (${why(x)}): nothing was written`); }
          }
          const out = await write(expect);
          if (same && out.rev === before.rev + 1) return out;
          // (its result: the record as this write left it (the same notebook, at this write's revision))
          const after = await record();
          if (!after || after.rev !== out.rev || out.entry.ref !== ref) return { ...out, late: "TimeTravel didn't keep this change as its own version: the notebook changed again at once" };
          try { await h.keep(after, { author, step: "after" }); } catch (x) {
            // (noted, so the notebook's next open, recording it, says whose change it was: agent-history.ts)
            try { h.missed?.(after, author); } catch {}
            return { ...out, late: `TimeTravel didn't keep this change as its own version (${why(x)}); it is kept with the notebook's next version` };
          }
          return out;
        } finally { h.close(); }
    };
    return {
      around(write) {
        const prev = nbAuthoring.get(ref) ?? Promise.resolve();
        const run = prev.catch(() => {}).then(() => once(write));
        const tail = run.catch(() => {});
        nbAuthoring.set(ref, tail);
        void tail.then(() => { if (nbAuthoring.get(ref) === tail) nbAuthoring.delete(ref); });
        return run;
      },
    };
  }
  /** Refuses a whole write of a notebook when NB_WRITES_MAX are under way in this page (each holds its document). */
  private nbWriteRoom() {
    if (this.nbWrites.size >= NB_WRITES_MAX) throw new WorkspaceError("busy", `too many notebook writes are under way in this page (${NB_WRITES_MAX}): nothing changed (try again shortly)`);
  }
  /** An authored write uses the editor that holds the notebook, or a private
   * journal writer when no editor has it open. Both require a recorded base. */
  private async writeJournaledOnce(p: string, want: any, key: string, withMode: boolean, opts: { base?: number; tag?: string; expect?: Pick<Entry, "kind" | "fid" | "created" | "ref"> } & Collect & Admitted & Authored, ref: string): Promise<{ entry: Entry; rev: number; late?: string }> {
    const collect = sinkOf(opts.collect), admit = admitOf(opts.admit), base = opts.base;
    const lock = NB_WRITER_LOCK + ref, locks = (globalThis as any).navigator?.locks;
    if (!locks?.request) throw new WorkspaceError("storage", "this browser can't take a notebook's writer lock, which sync's journal needs");
    // (the path still this notebook, outside Trash, and the grant in force: under the workspace's lock, right before a
    // mutation or an ok)
    const target = async (): Promise<Entry> => {
      await this.admitAt(admit, "write", "target", path(p));
      const e = await this.mustStat(p);
      if (e.trashed || within(e.path, TRASH)) throw new WorkspaceError("invalid", "restore it from Trash first");
      if (e.kind !== "notebook" || e.ref !== ref) throw new WorkspaceError("conflict", `${e.path} is another notebook now (read it again)`);
      if (e.remote) throw elsewhere(e);
      if (opts.expect && (e.kind !== opts.expect.kind || e.fid !== opts.expect.fid || e.created !== opts.expect.created || (e.ref ?? null) !== (opts.expect.ref ?? null))) throw new WorkspaceError("conflict", `${e.path} is another notebook now (read it again)`);
      return e;
    };
    // (an ok: the record holds this document, at a revision not before the base; then its entry and op, as write's)
    const verified = () => this.lockedFor(p, async () => {
      const e = await target();
      const rec = await this.mainTx("notebooks", "readonly", (st) => st.get(ref));
      if (!rec || (base !== undefined && !(rec.rev > base)) || docValue(rec, withMode) !== key) return null;
      const ops: Op[] = [], t = this.now();
      const entry = await inTx(this.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
        await fenceCheck(tx, [e.path]);
        const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
        if (!cur || cur.ref !== ref) throw new WorkspaceError("conflict", `${e.path} was moved while it was written`);
        const next: Entry = { ...cur, updated: t };
        delete next.missing;
        st.put(next);
        await this.logged(tx, ops, { op: "write", path: e.path, kind: e.kind }, next);
        return next;
      });
      this.tell({ ops });
      return { entry, rev: rec.rev as number };
    }, undefined, collect, true);
    // (no holder: the writer lock taken if free (never waited for) for the write, under the workspace's lock; null if a
    // tab holds it)
    const direct = () => this.lockedFor(p, async () => {
      const e = await target();
      return locks.request(lock, { ifAvailable: true }, async (l: unknown) => {
        if (!l) return null;
        const mode = want.mode ?? (await this.mainTx("notebooks", "readonly", (st) => st.get(ref)))?.mode ?? e.mode;
        const out = await this.nbStore(ref, true).save({ ...want, ...(mode !== undefined ? { mode } : {}), name: splitExt(nameOf(e.path))[0], ...(base !== undefined ? { baseRev: base } : {}) }, { lockHeld: true, journal: { keep: true, hash: "", unjournaled: true } });
        if (typeof out === "string") { this.own(); throw new WorkspaceError("storage", out); }
        if (out.conflict) throw new WorkspaceError("conflict", `${e.path} was changed elsewhere`, out.conflict);
        return out.rev as number;
      });
    }, undefined, collect);
    // (a holder: asked on the notebook's channel; its answers only steer, never decide an ok)
    const id = hex(16);
    let sent = false; // (the commit asked for: only then can what the record holds be this write)
    const ask = async (): Promise<any> => {
      const ch = new BroadcastChannel(lock);
      try {
        const answer = (ts: string[]) => new Promise<any>((done) => {
          const timer = setTimeout(() => done({ t: "timeout" }), NB_HOLDER_MS);
          ch.onmessage = (ev) => { const m = ev.data; if (m && typeof m === "object" && m.req === id && ts.includes(m.t)) { clearTimeout(timer); done(m); } };
        });
        let a = answer(["ready", "wrote", "conflict", "lost", "failed"]);
        ch.postMessage({ t: "write", req: id, ref, doc: want, base: base ?? null, ...(opts.author ? { author: opts.author } : {}) });
        const m = await a;
        if (m.t !== "ready") return m;
        a = answer(["wrote", "conflict", "lost", "failed"]);
        // (the path and the grant checked again, and the commit sent in the same hold of the workspace's lock)
        await this.lockedFor(p, async () => { await target(); sent = true; ch.postMessage({ t: "commit", req: id, ref }); }, undefined, collect);
        return await a;
      } finally {
        ch.close();
      }
    };
    // (an agent's write with no tab holding the notebook: made by this tab as its writer, headless (a fresh journal
    // store of its own, never one the page shows): the writer's lock taken only if free (else a holder has it: null,
    // and the holder is asked); its load (recovery: the notebook as it is kept as a version first, as any writer's
    // load keeps it); the base checked against the record it loaded; then, holding the workspace's lock, the path and
    // the grant checked again and the save made, its version marked with the author; the store let go whatever
    // happens; and the ok from the record, as every write's.  Refused, nothing written, where it can't be made)
    // (a test build's seam, SAGEBRUSH_TEST_HOOKS=1 (web/build.ts): the journal write test's step into it (W13b-c); any
    //  other build defines __SB_TEST_HOOKS__ false, and this is a no-op with no hook in the bundle)
    const testStage = typeof __SB_TEST_HOOKS__ !== "undefined" && __SB_TEST_HOOKS__ ? async (stage: string) => { const f = (globalThis as any).__sbTestHeadless; if (typeof f === "function") await f(stage, ref); } : async (_stage: string) => {};
    const headless = async (): Promise<{ entry: Entry; rev: number; late?: string } | null> => {
      const author = opts.author!, meta = { author, step: "after" as const };
      // Check both documents. Even a replacement that omits the attachment
      // would let recovery strip it from the original before reporting conflict.
      const refuseRaw = () => new WorkspaceError("busy", `${path(p)}: the notebook journal cannot preserve raw cell attachments. Nothing was written.`);
      if (hasRawAttachments(want)) throw refuseRaw();
      const make = NB_JOURNAL_HOOK.store;
      if (!make || !this.main) throw new WorkspaceError("busy", `${path(p)}: no tab of this browser has it open, and this page can't write it itself: open it, then ask again. Nothing was written`);
      await testStage("acquire");
      const store = await make(this.main, ref);
      store.gate = () => this.othersWhy;
      if (store.patches) store.patches.gate = store.gate;
      let late: string | undefined;
      try {
        if (!(await store.acquire())) return null;
        // (the base checked against the record as the agent read it, before the load: the load's own writes (a record
        // from before cell ids normalized, recovery's stamp) keep its value, and are any writer's, not a change)
        const before = await this.mainTx("notebooks", "readonly", (st) => st.get(ref));
        if (!before) throw new WorkspaceError("missing", `${path(p)} isn't there`);
        if (base !== undefined && before.rev !== base) throw new WorkspaceError("conflict", `${path(p)} was changed elsewhere`, before);
        // Recovery may create a record if none exists. Revalidate ownership and keep
        // Empty Trash out until all recovery writes finish, including history writes.
        try {
          await testStage("load");
          await this.lockedFor(p, async () => {
            await target();
            const current = await store.loadRecord();
            if (!current) throw new WorkspaceError("missing", `${path(p)} isn't there`);
            if (hasRawAttachments(current)) throw refuseRaw();
            await heldFor([store, store.patches], () => store.load());
          }, undefined, collect);
        } catch (x) {
          if (x instanceof WorkspaceError) throw x;
          throw new WorkspaceError("busy", `${path(p)}: couldn't open the notebook to write it (${String((x as Error)?.message ?? x).slice(0, 200)}). Nothing was written`);
        }
        const rec = await store.loadRecord();
        if (!rec) throw new WorkspaceError("missing", `${path(p)} isn't there`);
        const valueOf = (r: any) => docValue({ ...r, cells: withCellIds(ref, Array.isArray(r.cells) ? r.cells : []) }, true);
        if (rec.rev !== before.rev && valueOf(rec) !== valueOf(before)) throw new WorkspaceError("conflict", `${path(p)} was changed elsewhere`, rec);
        if (!(await store.recordingHolds(rec))) throw new WorkspaceError("storage", `${path(p)}: TimeTravel isn't recording this notebook now (paused, or still catching up), so an agent's change to it couldn't be kept in its history. Nothing was written`);
        const out = await this.lockedFor(p, async () => {
          const e = await target();
          const mode = want.mode ?? rec.mode ?? e.mode;
          const doc = { ...want, ...(mode !== undefined ? { mode } : {}), name: splitExt(nameOf(e.path))[0], baseRev: rec.rev };
          if (store.history?.fitsCommit && !store.history.fitsCommit(doc, rec, meta)) throw new WorkspaceError("limit", `${path(p)}: this change with its author is too large for TimeTravel to keep and sync as one version. Nothing was written`);
          await testStage("save");
          return heldFor([store, store.patches], () => store.saveHeadless(doc, rec, meta));
        }, undefined, collect);
        if (typeof out === "string") { this.own(); throw new WorkspaceError("storage", `not saved: ${out.slice(0, 300)}`); }
        if (out?.conflict) throw new WorkspaceError("conflict", `${path(p)} was changed elsewhere`, out.conflict);
        if (!out.time && !out.same) late = "TimeTravel didn't keep this change as a version of its own: it is kept with the notebook's next version";
      } finally {
        await store.release();
      }
      const ok = await verified();
      if (!ok) throw new WorkspaceError("busy", `couldn't confirm the write of ${path(p)}: its record no longer matches it (read it again)`);
      return late ? { ...ok, late } : ok;
    };
    for (let i = 0; i < 3; i++) {
      // (an agent's write: made here if no tab holds the notebook; else the holder is asked, as any write's)
      if (opts.author) { const done = await headless(); if (done) return done; }
      const rev = opts.author ? null : await direct();
      if (rev !== null) {
        const ok = await verified();
        if (ok) return ok;
        throw new WorkspaceError("busy", `couldn't confirm the write of ${path(p)}: its record no longer matches it (read it again)`);
      }
      // Only the direct store can keep these bytes. Decide under the actual writer
      // protocol, before even offering the document to the editor holding the lock.
      if (hasRawAttachments(want)) throw new WorkspaceError("busy", `${path(p)}: the open editor's journal cannot preserve raw cell attachments. Close the notebook and retry. Nothing was written.`);
      const m = await ask();
      if (m.t === "conflict") throw new WorkspaceError("conflict", `${path(p)} was changed elsewhere`, m.current ?? null);
      if (m.t === "failed") throw new WorkspaceError("storage", `not saved: ${typeof m.why === "string" ? m.why.slice(0, 300) : "the tab that has it open couldn't save it"}`);
      // (written, or not answered, or the holder let go first: what the record holds decides; a write already made (an
      // answer that came late, or none) is answered ok, once; with what the holder said its TimeTravel missed)
      // (never asked for, and the record past the base: another's write, also when it holds this same document)
      if (!sent && base !== undefined) {
        const now = await this.mainTx("notebooks", "readonly", (st) => st.get(ref));
        if (now && now.rev !== base) throw new WorkspaceError("conflict", `${path(p)} was changed elsewhere`, now);
        // (nor is one from here on this one: tried again from the start, against the base)
        continue;
      }
      const ok = await verified();
      if (ok) return opts.author && m.t === "wrote" && typeof m.late === "string" ? { ...ok, late: m.late.slice(0, 300) } : ok;
    }
    // (not confirmed: a commit already sent may still be made, so what happened isn't said, only what to do)
    throw new WorkspaceError("busy", `couldn't confirm the write of ${path(p)}: a tab of this browser has it open and didn't confirm it (read it again before trying again)`);
  }
  private async writeLocked(p: string, content: unknown, opts: { base?: number; tag?: string; keepEmpty?: boolean; fid?: string; over?: boolean; code?: boolean; expect?: Pick<Entry, "kind" | "fid" | "created" | "ref"> } & Collect & Admitted & Authored, guard?: SaveGuard): Promise<{ entry: Entry; rev: number }> {
    const collect = sinkOf(opts.collect), admit = admitOf(opts.admit);
    return this.lockedFor(p, async () => {
      await this.admitAt(admit, "write", "target", path(p));
      let e = await this.mustStat(p);
      if (e.trashed || within(e.path, TRASH)) throw new WorkspaceError("invalid", "restore it from Trash first");
      if (opts.fid !== undefined && (e.kind !== "file" || e.fid !== opts.fid)) throw new WorkspaceError("conflict", `${e.path} is another file now`);
      if (opts.expect && (e.kind !== opts.expect.kind || e.fid !== opts.expect.fid || e.created !== opts.expect.created || (e.kind !== "file" && (e.ref ?? null) !== (opts.expect.ref ?? null)))) throw new WorkspaceError("conflict", `${e.path} is another file now`);
      // (an agent's write with its author: only where its versions are kept, a data file's (writeFile) or a notebook's
      // (TimeTravel: authoredNotebook, writeJournaled); any other kind (a board) refused, nothing written)
      if (opts.author && e.kind !== "file" && e.kind !== "notebook") throw new WorkspaceError("invalid", `${e.path}: a ${e.kind} doesn't keep an agent's versions yet, so agents don't change it: nothing was written`);
      if (e.kind === "file") return this.writeFile(await this.migrateOne(e), content, opts, guard);
      if (guard) throw new WorkspaceError("invalid", "a guarded save is of a data file");
      // (a document listed from the server: its content comes in slice 2, read-only until then)
      if (e.remote) throw elsewhere(e);
      const t = this.now();
      let rev: number;
      if (e.kind === "notebook") {
        if (!this.main) throw new WorkspaceError("storage", "this browser has no storage for notebooks");
        // (sync's journal writes this browser's notebooks: written through it, outside this hold (write)
        if (opts.fid === undefined && (await this.mainTx("notebooks", "readonly", (st) => st.get(FENCE)))?.phase === "journal") throw new ToJournal(e.ref!);
        // (written as Jupyter's nbformat, as agents do: its cells made Sagebrush's, or the page shows them empty)
        const doc = nbDoc(content) as any;
        if (!doc || typeof doc !== "object" || !Array.isArray(doc.cells)) throw new WorkspaceError("invalid", "a notebook is {cells: [...]}");
        const { id: _i, rev: _r, updated: _u, ...rest } = doc;
        // (a cell without an id given one, the same on every device (nbformat.js cellIdFor): never stored without)
        rest.cells = withCellIds(e.ref!, rest.cells);
        // (one that names no mode, as nbformat's doesn't, keeps the notebook's: the save replaces the whole record
        // (the hardening review, #928))
        const mode = rest.mode ?? (await this.mainTx("notebooks", "readonly", (st) => st.get(e.ref!)))?.mode ?? e.mode;
        const out = await this.nbStore(e.ref!).save({ ...rest, ...(mode !== undefined ? { mode } : {}), name: splitExt(nameOf(e.path))[0], ...(opts.base !== undefined ? { baseRev: opts.base } : {}) }, { lockHeld: true });
        if (typeof out === "string") { this.own(); throw new WorkspaceError("storage", out); }
        if (out.conflict) throw new WorkspaceError("conflict", `${e.path} was changed elsewhere`, out.conflict);
        rev = out.rev;
      } else if (e.kind === "board") {
        this.checkBoard(content);
        rev = await inTx(this.ws, withBoard(), "readwrite", async (tx) => {
          const st = tx.objectStore("boards"), cur: BoardRecord | undefined = await req(st.get(e.ref!));
          if (!cur) throw new WorkspaceError("missing", `the contents of ${e.path} are not in this browser`);
          if (opts.base !== undefined && cur.rev !== opts.base) throw new WorkspaceError("conflict", `${e.path} was changed elsewhere`, cur.doc);
          // (not the journal's write: the row left without its envelope, which spoke of the value before; the next
          // journaled load stamps it)
          const { tag: _t, ...rest } = plainRow(cur);
          this.own();
          await boardRowWrite(tx, e.ref!, { ...rest, doc: content, rev: cur.rev + 1, updated: t, ...(opts.tag ? { tag: opts.tag } : {}) } satisfies PlainBoardRecord, cur.rev + 1);
          return cur.rev + 1;
        });
      } else throw new WorkspaceError("invalid", "a folder has no contents to write");
      const ops: Op[] = [];
      const entry = await inTx(this.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
        await fenceCheck(tx, [e.path]);
        const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
        if (!cur || cur.ref !== e.ref) throw new WorkspaceError("conflict", `${e.path} was moved while it was written`);
        const next: Entry = { ...cur, updated: t };
        delete next.missing;
        st.put(next);
        await this.logged(tx, ops, { op: "write", path: e.path, kind: e.kind }, next);
        return next;
      });
      this.tell({ ops });
      return { entry, rev };
    }, undefined, collect);
  }

  /** The board journal's T2 of the board `ref` (web/board/journal.ts's BoardRecordStore, the
   * Base of web/journal/store.js): `doc` (its journal's own fields dropped) written with the journal's envelope, in
   * one transaction of `boards` and `meta`, holding the workspace's lock, as `write` writes a board: its path, admit,
   * Trash and quarantine checked under the same hold; then its entry and op, as `write`'s.
   * - the journal's word checked first (as notebooks' IdbStore checks it); the journal active, in the transaction;
   * - `markOnly`: the row marked, decided on the row read in the transaction: a whole envelope whose hash is the
   *   caller's, unmarked, is marked; marked already, or without an envelope (an ordinary write came after the caller
   *   read it), nothing is written; a whole envelope of another hash is refused (its proof changed: the caller's clear
   *   must not run).  Never a revision, an entry or an op;
   * - a compare and swap on `doc.baseRev`, and a stored j never moved back: `{conflict}` with the record as it is;
   * - `keep`: the stored j kept.
   * Resolves {saved: true, rev} (`late`: the entry's step failed after the board's committed: kept all the same),
   * {conflict}, {marked: true}, or a refusal's text. */
  async journalWrite(ref: string, doc: any, opts: { tag?: string; journal: BoardJournalWord } & Collect & Admitted): Promise<{ saved: true; rev: number; late?: string } | { conflict: any } | { marked: true } | string> {
    const jw = opts.journal, admit = admitOf(opts.admit);
    if (!journalWordOk(jw)) return BOARD_NOT_JOURNALED;
    try {
      await BOARD_JOURNAL_HOOK.beforeLock?.(ref, jw);
      const p = await this.pathOf("board", ref);
      if (!p) return "not saved: this board isn't in your files";
      const out = await this.lockedFor(p, async () => {
        // (its path read again holding the lock: where it is now, whatever moved it since)
        const q = await this.pathOf("board", ref);
        if (!q) return "not saved: this board isn't in your files";
        await this.admitAt(admit, "write", "target", path(q));
        const e = await this.mustStat(q);
        if (e.kind !== "board" || e.ref !== ref) return "not saved: this board was moved while it was written: try again";
        if (e.trashed || within(e.path, TRASH)) throw new WorkspaceError("invalid", "restore it from Trash first");
        if (e.remote) throw elsewhere(e);
        const body = jw.markOnly ? null : stripBoard(doc ?? {});
        if (body) this.checkBoard(body);
        const t = this.now();
        const r = await inTx(this.ws, withBoard("meta"), "readwrite", async (tx) => {
          const state = (await req(tx.objectStore("meta").get("journal"))) as JournalState | undefined;
          if (state?.active !== true) return { refused: BOARD_NOT_JOURNAL_PHASE };
          const st = tx.objectStore("boards"), cur: BoardRecord | undefined = await req(st.get(ref));
          if (!cur) return { refused: `not saved: the contents of ${e.path} are not in this browser` };
          this.own();
          if (jw.markOnly) {
            if (!hasEnvelope(cur) || cur.unjournaled) return { marked: true as const };
            if (cur.hash !== jw.hash) return { refused: BOARD_MARK_CHANGED };
            st.put({ ...cur, unjournaled: true as const });
            return { marked: true as const };
          }
          if (doc?.baseRev !== undefined && cur.rev !== doc.baseRev) return { conflict: boardRecordOf(cur) };
          const have = hasEnvelope(cur) ? (cur.j as number) : 0, j = jw.keep ? have : (jw.j as number);
          if (have > j) return { conflict: boardRecordOf(cur) };
          // (a pure stamp, derived here, never from the caller: an OLD-STYLE row's own value again, with no tag given
          // (recovery's T2 of a row from before the journal): its tag kept, and `stampOf` the revision whose value it
          // wraps (so rev === stampOf + 1), for the load's bridge; any other T2 writes its own tag, or none, and no
          // stampOf)
          const stamp = !hasEnvelope(cur) && !opts.tag && canonJson(stripBoard(cur.doc ?? {})) === canonJson(body);
          const { tag: _t, ...rest } = plainRow(cur);
          const tag = stamp ? cur.tag : opts.tag;
          await boardRowWrite(tx, ref, { ...rest, doc: body!, rev: cur.rev + 1, updated: t, ...(tag ? { tag } : {}), j, hash: jw.hash, ...(jw.unjournaled ? { unjournaled: jw.unjournaled } : {}), ...(stamp ? { stampOf: cur.rev } : {}) }, cur.rev + 1);
          return { rev: cur.rev + 1 };
        });
        if ("refused" in r) return r.refused as string;
        if (!("rev" in r)) return r;
        // (the entry and the op, as write's; the board's T2 is kept whatever happens here: said, never refused)
        let late: string | undefined;
        try {
          await BOARD_JOURNAL_HOOK.afterBoards?.(ref);
          const ops: Op[] = [];
          await inTx(this.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
            await fenceCheck(tx, [e.path]);
            const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
            if (!cur || cur.ref !== e.ref) throw new WorkspaceError("conflict", `${e.path} was moved while it was written`);
            const next: Entry = { ...cur, updated: t };
            delete next.missing;
            st.put(next);
            await this.logged(tx, ops, { op: "write", path: e.path, kind: e.kind }, next);
          });
          this.tell({ ops });
        } catch (err) { late = String((err as Error)?.message ?? err); }
        return { saved: true as const, rev: r.rev, ...(late ? { late } : {}) };
      }, undefined, sinkOf(opts.collect));
      if (typeof out === "object" && "saved" in out) this.askToKeep();
      return out;
    } catch (err) {
      if (err instanceof WorkspaceError) return `not saved: ${err.message}`;
      throw err;
    }
  }

  /** A data file's new bytes (its entry migrated first, holding the lock):
   * in one transaction of the workspace's database, the bytes it had kept as
   * a version, the new bytes, its entry and the operation: all of it, or
   * none (design/capabilities.md §2a). */
  /** `opts.author` (an agent's write, S6): the bytes it replaces kept as the version before it, unless the file's
   * latest version is already those bytes, and its new bytes kept as a version too (its result), both with the
   * author, in the same transaction: kept with the write, or nothing is (a write whose versions can't be kept doesn't
   * happen). */
  private async writeFile(e: Entry, content: unknown, opts: { base?: number; keepEmpty?: boolean; fid?: string; over?: boolean; code?: boolean } & Authored, guard?: SaveGuard): Promise<{ entry: Entry; rev: number }> {
    // (in Cloud, and nobody here has seen what it says: fetched first, then written)
    if (e.remote && e.cloud) throw new NotHere(e);
    const b = bytesOf(content);
    if (b.length > this.limits.maxFileBytes) throw new WorkspaceError("limit", `a file is at most ${this.limits.maxFileBytes} bytes`);
    if (opts.fid !== undefined && e.fid !== opts.fid) throw new WorkspaceError("conflict", `${e.path} is another file now`);
    // (one too large to move beside the index: not written, and its old bytes not read to be kept (the correctness review))
    if (e.unmoved) throw new WorkspaceError("limit", tooLarge(e));
    let old = await this.contents(e);
    if (opts.base !== undefined && (e.rev ?? 0) !== opts.base) throw new WorkspaceError("conflict", `${e.path} was changed elsewhere`, old);
    // (sync, #22836: another device's version listed here, its bytes not down yet: this write is made from the bytes still
    // here, not from that version.  The same bytes again are no edit, so that version still comes, unless they never
    // went up (refused): then this save sends them.  `over`: a version restored over the listed one, made from that)
    if (e.remote && e.migrated && e.fid) old = await inTx(this.ws, "fileBytes", "readonly", (tx) => req(tx.objectStore("fileBytes").get(e.fid!)));
    if (e.remote && !opts.over && old !== undefined && sameBytes(old, b) && (await unsentOf(this.ws, e.fid!)) !== (await bytesHash(b))) return { entry: e, rev: e.rev ?? 0 };
    // (the bytes it had, kept as a version: a write that can't keep them doesn't happen)
    // (nothing to lose, nothing kept: the same bytes again, or, asked for (Python's writes: open("w") empties a file first), empty bytes; CORR-12C-4)
    const fid = e.fid ?? hex(8);
    const version = old !== undefined && !sameBytes(old, b) && (old.length > 0 || opts.keepEmpty !== false) ? await this.versionOf({ ...e, fid }, old) : null;
    const t = this.now(), rev = (e.rev ?? 0) + 1, ops: Op[] = [];
    // (a file kept the old way that wasn't moved (too large): its old copy marked, and deleted after, as a move's is)
    const where = e.trashed || within(e.path, TRASH) ? "trash" : "files";
    const oldMark: StaleMark | null = !e.migrated && old !== undefined && e.ref !== null ? { fid, size: old.byteLength, sha256: await bytesHash(old) } : null;
    // (its new bytes' SHA-256, before the transaction (none can await anything else), and the one it replaces:
    // as kept, else as just computed for its version or its old copy's mark; the bytes hashed only when no
    // hash of them is at hand: design/sync-client.md §3)
    const sha256 = await bytesHash(b);
    // (listed but not here: the bytes still here; none ever here, or that very version written: the listed one)
    const base = e.remote && !opts.over && old !== undefined && sha256 !== e.sha256 ? (version?.sha256 ?? (await bytesHash(old))) : e.sha256 ?? version?.sha256 ?? oldMark?.sha256 ?? (old === undefined ? undefined : sameBytes(old, b) ? sha256 : await bytesHash(old));
    // (sync on: bytes it replaces that are pinned (committed here, not yet decided) are kept as a version even where
    // they otherwise wouldn't be (empty, keepEmpty false), within the cap (read now: it can't be awaited in the
    // transaction); new bytes are pinned, the same bytes again not (one pin per storage): design/sync-client.md C2)
    const same = old !== undefined && sameBytes(old, b) && sha256 === (e.sha256 ?? sha256);
    // (whether sync is on is read in the transaction itself, its stores always taken; the cap, the browser's
    // estimate, asked at most every 2 s; the version only bytes that aren't kept would need is of empty bytes)
    const cap = await capNow();
    const pinnedVersion = old !== undefined && !same && !version ? await this.versionOf({ ...e, fid }, old) : null;
    // (an agent's write: what it replaces marked as the state before it, and its result kept as a version of its own;
    // the same bytes again change nothing, so nothing is kept for them)
    const author = opts.author ?? null;
    for (const v of [version, pinnedVersion]) if (v && author) Object.assign(v, { author, step: "before" as const });
    // (the state before an agent's change is credited, as its bytes, to whoever wrote them: set in the transaction)
    const byOld = async (tx: IDBTransaction, v: Version) => { if (author) v.by = await this.lastWriter(tx, e, v.sha256); return v; };
    const result = author && !same ? await this.versionOf({ ...e, fid }, b, sha256) : null;
    if (result) Object.assign(result, { author, step: "after" as const, code: true as const });
    let entry: Entry, collapsed: { ns: string; epoch: number } | null = null;
    try {
      entry = await inTx(this.ws, withSync("entries", "ops", "fileBytes", ...(version || oldMark || pinnedVersion || result ? VERSION_STORES : []), ...RELEASE_STORES), "readwrite", async (tx) => {
        await fenceCheck(tx, [e.path]);
        // (a guard (the run host's): the other file checked here, in the transaction that keeps the bytes)
        if (guard) await guardIn(tx, guard);
        const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
        // (still the file read, at the revision read: CORR-CAP-2's identity at use)
        if (!cur || cur.kind !== "file" || cur.ref !== e.ref || cur.fid !== e.fid || (cur.rev ?? 0) !== (e.rev ?? 0)) throw new WorkspaceError("conflict", `${e.path} changed while it was written`);
        const lease = !same && old !== undefined ? await liveLease(tx.objectStore("meta")) : undefined;
        const pin = lease ? await pinOfCurrent(tx, fid, cur.sha256) : undefined;
        let kept = false;
        if (pin) {
          // (past the cap: this identity's unscanned writes collapsed first; still past it, the bytes it replaces
          // aren't kept for sync: their pin released, its record unpinned, said; C2)
          const meta = tx.objectStore("meta"), room = async () => (await pinTotal(meta)) + pin.size <= cap;
          if (!(await room()) && (await collapse(tx, fid, lease!.ns))) collapsed = { ns: lease!.ns, epoch: await epochOf(meta) };
          // (the collapse may have released this very pin: an unscanned write's, not to be sent)
          const still = collapsed ? ((await req(tx.objectStore("pins").get([pin.id, pin.seq]))) as Pin | undefined) : pin;
          const v = version ?? pinnedVersion;
          if (still && v && (await room())) {
            const vid = await this.putVersion(tx, await byOld(tx, { ...v, pinned: true }), old!);
            kept = await charge(tx, still, { version: vid }, cap, true);
          } else if (still) await release(tx, still, true, true);
        }
        // (an agent's write: the state before it not kept again when the file's latest version already holds it)
        // (any write: bytes already the latest version when it is an agent's change's result (its "after"), not kept again)
        const latest = version && !kept ? await this.latestVersion(tx, fid) : null;
        // (…unless that version is past the age the pruning below drops: the bytes it holds kept again, so the state
        // before this write isn't lost with it)
        const young = !!latest && latest.t > t - this.limits.maxVersionAgeMs;
        if (version && !kept && !(latest?.sha256 === version.sha256 && young && (author || latest.step === "after"))) await this.putVersion(tx, await byOld(tx, version), old!);
        if (result) await this.putVersion(tx, result, b);
        tx.objectStore("fileBytes").put(b, fid);
        if (oldMark) tx.objectStore("meta").put(oldMark, staleKey(where, e.ref!));
        const next: Entry = { ...cur, fid, ident: fid, migrated: true, rev, size: b.length, sha256, updated: t };
        if (!same) { if (opts.code || author || this.actor !== "person") next.code = sha256; else delete next.code; }
        delete next.missing;
        delete next.unmoved;
        // (its own bytes now: a fetch of the server's (C5) finds another revision and is discarded)
        delete next.remote;
        delete next.fetch;
        delete next.had;
        st.put(next);
        await this.log(tx, ops, { op: "write", path: e.path, kind: "file" }, next, undefined, base, !same);
        return next;
      });
    } catch (err) {
      if (err instanceof WorkspaceError) throw err;
      throw new WorkspaceError("storage", `${e.path} couldn't be saved (${(err as Error)?.name ?? err}): nothing was changed`);
    }
    if (oldMark) {
      const box = { bytes: old };
      old = undefined;
      await this.dropStale(where, e.ref!, box).catch(() => {});
    }
    // (a collapse released only a few of its pins in the save, and a save drops only a few versions: the rest
    // by the cleanup, a slice at a time, begun after this save has returned, so none of it is the save's work)
    if (collapsed) scheduleClean(this, collapsed);
    this.versionsLeft();
    this.tell({ ops });
    return { entry, rev };
  }

  /** `from` (and, for a folder, everything in it) moved to `to`, which must
   * be free.  A document whose title was its name gets the new name.
   * `opts.still`, asked holding the lock: false, and nothing is moved
   * (undefined returned): a rename asked for earlier and since superseded,
   * as a typed title's by a rename in the file browser (CORR-0B0-1).
   * `opts.retitle` false: the title left to the page that has the document
   * open, which saves it with its other changes (written here, it would be
   * a change from elsewhere to that page: CORR-0B0-2). */
  /** `opts.expect`: the entry the rename was asked for, by its identity
   * (a document's ref, a data file's fid, and when it was made): checked
   * holding the lock, a WorkspaceError("conflict") if what is at `from` now
   * is another (moved away meanwhile, something else put there: CORR-4B2-1).  `expect.rev`: also the revision read
   * (read's `rev`), checked holding the lock: written since, a WorkspaceError("conflict"), nothing moved (a rename
   * decided on what was read, never applied to what another wrote after: the correctness review's BOARD-RENAME-1 on #531). */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, after `expect` and before anything moves, about
   * both ends: `from` (role "source") and `to` (role "destination"). */
  async rename(from: string, to: string, opts?: { retitle?: boolean; expect?: RenameExpect } & Collect & Admitted): Promise<Entry>;
  async rename(from: string, to: string, opts: { still: () => boolean | Promise<boolean>; retitle?: boolean; expect?: RenameExpect } & Collect & Admitted): Promise<Entry | undefined>;
  async rename(from: string, to: string, opts: { still?: () => boolean | Promise<boolean>; retitle?: boolean; expect?: RenameExpect } & Collect & Admitted = {}): Promise<Entry | undefined> {
    const a = path(from), b = path(to), collect = sinkOf(opts.collect), admit = admitOf(opts.admit);
    if (a === "/" || b === "/") throw new WorkspaceError("invalid", "the top folder can't be moved");
    if (within(a, TRASH) || within(b, TRASH)) throw new WorkspaceError("invalid", "use remove and restore for Trash");
    if (within(b, a)) throw new WorkspaceError("invalid", "a folder can't go inside itself");
    return this.lockedFor(a, async () => {
      if (opts.still && !(await opts.still())) return undefined;
      if (opts.expect) {
        const x = opts.expect, cur = await this.stat(a);
        if (!cur || cur.kind !== x.kind || cur.created !== x.created || cur.fid !== x.fid || (cur.kind !== "file" && cur.ref !== x.ref)) throw new WorkspaceError("conflict", `${a} was moved or replaced meanwhile`);
        if (x.rev !== undefined && (await this.revNow(cur)) !== x.rev) throw new WorkspaceError("conflict", `${a} was changed meanwhile`);
      }
      await this.admitAt(admit, "rename", "source", a);
      await this.admitAt(admit, "rename", "destination", b);
      if (a === b) return this.mustStat(a);
      const moved = await this.move(a, b, "rename");
      if (opts.retitle !== false) await this.retitle(moved[0], a);
      return moved[0];
    }, undefined, collect);
  }

  /** A copy of a notebook, board or data file, at `to` (else the first free `name (2)`, … beside it). */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, before anything is made, about both ends:
   * `p` (role "source") and the copy's path (role "destination", once it is chosen). */
  /** `opts.expect`: the source as the caller measured it, by its identity and revision (rename's `expect`): checked
   * holding the lock, on the very record being copied, before the destination is admitted or anything is made; another
   * entry there, or another revision of it, a WorkspaceError("conflict") and nothing copied. */
  /** A board's copy also gets copies of its picture files, in its own folder (board-pictures.ts), made as the copy
   * was, each admitted on its own: by `pictures.admit(bytes)` (a fresh check for that picture and its size: the
   * shell's charge), else by `admit` (a check that keeps no state). A picture not copied is offered to
   * `pictures.keep`; `picturesLeft`, how many were neither copied nor kept (the copy shows those as missing). */
  /** `pictures.expect` (the shell's: the picture files as it measured them): only those copied, each only as it was
   * then, else a WorkspaceError("conflict"). An admit's refusal of a picture (a limit, a revoked grant) is thrown as
   * it is, after the board's copy is made: never counted as a picture that couldn't be copied. */
  async duplicate(p: string, to?: string, opts: Collect & Admitted & { expect?: RenameExpect; pictures?: { admit?: (bytes: number) => (c: AdmitCheck) => void; keep?: PictureKeep; expect?: PictureFile[] } } = {}): Promise<Entry & { picturesLeft?: number }> {
    const collect = sinkOf(opts?.collect), admit = admitOf(opts?.admit);
    let pictures: { from: Entry; names: string[] } | undefined;
    // (the picture files as measured: each still that file at that size, before anything is made; changed since, a
    // conflict and nothing copied (each is held to it again as it is copied))
    for (const f of opts.pictures?.expect ?? []) {
      const st = await this.stat(f.path);
      if (!st || st.kind !== "file" || (st.size ?? 0) !== f.size || (f.fid !== undefined && st.fid !== f.fid) || (f.rev !== undefined && st.rev !== f.rev)) throw new WorkspaceError("conflict", `${f.path} was changed since it was measured`);
    }
    const made = await this.brought({}, () => this.locked(async () => {
      await this.admitAt(admit, "duplicate", "source", path(p));
      const e = await this.mustStat(p);
      if (e.kind === "folder") throw new WorkspaceError("invalid", "a folder can't be duplicated yet");
      if (e.unmoved) throw new WorkspaceError("limit", tooLarge(e));
      const c = await this.contents(e);
      if (c === undefined) throw e.remote && e.cloud ? new NotHere(e) : new WorkspaceError("missing", `the contents of ${e.path} are not in this browser`);
      if (opts.expect) {
        const x = opts.expect;
        // (the revision is the record's own, the one this call clones: a notebook's, a board's, or a file's entry's)
        const rev = e.kind === "notebook" ? (c.rev ?? 0) : e.kind === "board" ? (c as BoardRecord).rev : (e.rev ?? 0);
        if (e.kind !== x.kind || e.created !== x.created || e.fid !== x.fid || (e.kind !== "file" && e.ref !== x.ref)) throw new WorkspaceError("conflict", `${e.path} was moved or replaced`);
        if (x.rev !== undefined && rev !== x.rev) throw new WorkspaceError("conflict", `${e.path} was changed meanwhile`);
      }
      let dest = to === undefined ? undefined : path(to);
      if (dest === undefined) {
        const folder = parentOf(e.path), taken = new Set((await this.list(folder)).map((x) => x.path));
        const [base, ext] = splitExt(nameOf(e.path));
        dest = freePath(folder, base, ext, (x) => taken.has(x));
        if (!dest) throw new WorkspaceError("limit", "no free name for the copy");
      }
      if (within(dest, TRASH) || (e.kind !== "file" && kindOf(dest) !== e.kind)) throw new WorkspaceError("invalid", `a copy of ${e.path} can't be ${dest}`);
      await this.admitAt(admit, "duplicate", "destination", dest);
      if (e.kind === "notebook") {
        const { id: _i, rev: _r, updated: _u, ...doc } = c;
        // (a copy is another notebook, with its own folder: its source's images go into it embedded, read from the
        //  source's own folder only, never as references to that folder, which the copy doesn't follow; as Save a copy.
        //  Loaded here, not imported: the image store stays out of every bundle that holds the workspace (the terminal's))
        const { embedAttachments, imageFolder } = await import("./image-store.ts");
        const { doc: copy } = await embedAttachments(doc, e.ref ? imageFolder("nb", e.ref) : null, async (q) => {
          const f = await this.stat(q);
          const b = f?.kind === "file" ? await this.contents(f) : undefined;
          return b instanceof Uint8Array ? b : null;
        });
        // (the notebook's own mode, as it is now; the entry's is the one it was made with)
        return this.make(dest, "notebook", copy, (copy as { mode?: string }).mode ?? e.mode, undefined, e.made);
      }
      // (a copy has its source's provenance: a copy of something from elsewhere is still from elsewhere)
      if (e.kind === "board") {
        const doc = (c as BoardRecord).doc as { images?: Record<string, unknown> };
        if (doc?.images && typeof doc.images === "object") pictures = { from: e, names: filePictureNames(doc.images) };
        return this.make(dest, "board", structuredClone((c as BoardRecord).doc), e.mode, (c as BoardRecord).origin, e.made);
      }
      return this.make(dest, "file", c);
    }, undefined, { collect }));
    if (!pictures || !pictures.names.length || !pictures.from.ref || !made.ref) return made;
    const src = pictures.from;
    const pa = opts.pictures?.admit;
    // (an admit's own refusal, kept to be thrown as it is: saveImage takes any failed create as a picture not saved)
    let refused: unknown;
    const held = (a?: (c: AdmitCheck) => void) => a && ((c: AdmitCheck) => { try { a(c); } catch (err) { refused ??= err; throw err; } });
    const left = await copyBoardPictures(this, src.ref!, made.ref, pictures.names,
      (q, content) => this.createAs(q, { content, collect: opts.collect, admit: held(pa ? pa(content.length) : opts.admit) }, src.made), opts.pictures?.keep,
      { expect: opts.pictures?.expect, stale: (q) => new WorkspaceError("conflict", `${q} was changed since it was measured`), stopped: () => refused });
    return left.length ? { ...made, picturesLeft: left.length } : made;
  }

  /** `p` (and what's in it) put in Trash, as `/Trash/<its name>` (or the
   * first free `name (2)`, …); nothing of its contents removed. */
  /** `expect`: the entry asked for, by its identity (as rename's): another at `q` now, a WorkspaceError("conflict"), nothing moved.
   * With `expect.rev`, also only at that revision (as write's `base`: a data file's, a notebook's or board's record's),
   * checked holding the lock, which a page's own saves wait for: a change since, a conflict, nothing moved. */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock, before anything moves. */
  async remove(p: string, expect?: Pick<Entry, "kind" | "ref" | "fid" | "created"> & { rev?: number }, signal?: AbortSignal, opts: Collect & Admitted & TrashGate = {}): Promise<Entry> {
    const q = path(p), collect = sinkOf(opts?.collect), admit = admitOf(opts?.admit);
    if (q === "/" || within(q, TRASH)) throw new WorkspaceError("invalid", `can't put ${q} in Trash`);
    return this.lockedFor(q, async () => {
      await this.admitAt(admit, "remove", "target", q);
      const cur = await this.mustStat(q);
      if (expect && (cur.kind !== expect.kind || cur.created !== expect.created || cur.fid !== expect.fid || (cur.kind !== "file" && cur.ref !== expect.ref))) throw new WorkspaceError("conflict", `${q} was moved or replaced meanwhile`);
      if (expect?.rev !== undefined && (cur.kind === "folder" || (await this.revNow(cur)) !== expect.rev)) throw new WorkspaceError("conflict", `${q} was changed meanwhile`);
      // (a name that only looks the same is taken too: the move would refuse it)
      const taken = new Set((await this.list(TRASH)).map((x) => x.path.normalize("NFC")));
      const [base, ext] = splitExt(nameOf(q));
      const dest = freePath(TRASH, base, ext, (x) => taken.has(x.normalize("NFC")));
      if (!dest) throw new WorkspaceError("limit", "Trash is full: empty it first");
      // (the caller's own condition, checked holding the lock, right before the move: a page that switched meanwhile
      // to a document inside what goes refuses here, B1's the correctness review R2 on #447; admitted, the page holds its navigation
      // until this settles, and the move asks `recheck` again right before it publishes, the correctness review's B1-R4-CODE-1)
      if (opts.still && !(await opts.still())) throw pageMoved();
      await this.untyped(q);
      return (await this.move(q, dest, "remove", { from: q, at: this.now(), id: hex(8) }, opts))[0];
    }, signal, collect);
  }

  /** What `p` in Trash was, put back where it was (or, if that's taken now,
   * the first free `name (2)`, … there).  With `expect` (what remove
   * returned), only that same entry, put in Trash that time: checked
   * holding the lock, a WorkspaceError("missing") if it isn't the one
   * there now, nothing moved (Undo, CORR-0B0-3). */
  /** `opts.admit` (the host's, AdmitCheck): asked holding the lock about the path it is put back at, once chosen
   * (role "destination"), before anything moves. */
  async restore(p: string, expect?: Entry, opts: Admitted = {}): Promise<Entry> {
    const admit = admitOf(opts?.admit);
    return this.lockedFor(p, async () => {
      const e = await this.mustStat(p);
      if (expect && !sameTrashed(e, expect)) throw new WorkspaceError("missing", `${nameOf(expect.trashed?.from ?? expect.path)} was already restored or deleted`);
      if (!e.trashed) throw new WorkspaceError("invalid", within(e.path, TRASH) ? "restore the folder it is in" : `${e.path} isn't in Trash`);
      const from = e.trashed.from, folder = parentOf(from);
      const taken = new Set((await this.list(folder).catch(() => [] as Entry[])).map((x) => x.path.normalize("NFC"))); // (as in remove)
      const [base, ext] = splitExt(nameOf(from));
      const dest = taken.has(from.normalize("NFC")) ? freePath(folder, base, ext, (x) => taken.has(x.normalize("NFC"))) : from;
      if (!dest) throw new WorkspaceError("limit", `no free name in ${folder}`);
      await this.admitAt(admit, "restore", "destination", dest);
      const back = (await this.move(e.path, dest, "restore", null))[0];
      await this.untyped(back.path, true);
      return back;
    });
  }

  /** The document `ref` (a notebook's or board's id), if it is in Trash, taken out again (web/page/deleted-here.ts). Where it was, or beside what has its name now; out of a folder deleted with it, whose other
   * files stay in Trash. Where it is then; undefined if no entry names it. */
  async takeOut(kind: "notebook" | "board", ref: string): Promise<string | undefined> {
    const at = await this.pathOf(kind, ref);
    if (!at || !within(at, TRASH)) return at;
    return this.lockedFor(at, async () => {
      const p = await this.pathOf(kind, ref);
      if (!p || !within(p, TRASH)) return p;
      const e = await this.mustStat(p), top = e.trashed ? e : await this.mustStat(p.split("/", 3).join("/"));
      if (!top.trashed) throw new WorkspaceError("invalid", `${p} isn't in Trash`);
      const from = top.trashed.from + p.slice(top.path.length), folder = parentOf(from);
      const taken = new Set((await this.list(folder).catch(() => [] as Entry[])).map((x) => x.path.normalize("NFC"))); // (as in remove)
      const [base, ext] = splitExt(nameOf(from));
      const dest = taken.has(from.normalize("NFC")) ? freePath(folder, base, ext, (x) => taken.has(x.normalize("NFC"))) : from;
      if (!dest) throw new WorkspaceError("limit", `no free name in ${folder}`);
      const to = (e.trashed ? await this.move(p, dest, "restore", null) : await this.move(p, dest, "rename"))[0].path;
      await this.untyped(to, true);
      return to;
    });
  }

  /** Changes made from here or in another tab of this browser: `f({ops})`; returns how to stop. */
  watch(f: (c: Change) => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }

  /** Where each of these local ops is in sync (task #14; at most 1,000 seqs): local, sent, accepted (the server
   * has it, durably), confirmed (its echo read back), refused (with its code), superseded (with why) or none (with
   * why).  Not offered to agents: the host's (a shell's own ops, as a verb's `collect` gave them). */
  syncState(seqs: number[]): Promise<SyncAnswer[]> {
    return ledgerState(this, seqs);
  }
  /** Resolves once every one of `seqs` (at most 10,000: a call's `collect`) has reached `level` (accepted unless
   * said) or a final state: {sync: the worst state among them, counts}.  `signal` is required; `timeoutMs` is
   * optional, with no default.  Offline is a long wait, not an error.  Not offered to agents. */
  waitSync(seqs: number[], opts: { level?: SyncLevel; signal: AbortSignal; timeoutMs?: number }): Promise<WaitResult> {
    return ledgerWait(this, seqs, opts);
  }

  /** The operation log, oldest first, from `after` (a seq). */
  /** The operation log's latest seq (0 if none). */
  async lastSeq(): Promise<number> {
    return inTx(this.ws, "ops", "readonly", (tx) => new Promise<number>((ok, no) => { const c = tx.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); }));
  }
  /** The index's generation: the latest op's seq, or the highest seq of op records deleted (meta's
   * "opsFloor"), whichever is larger; it never goes down (db.ts, "ops"). */
  async generation(): Promise<number> {
    return inTx(this.ws, ["ops", "meta"], "readonly", async (tx) => {
      const last = await new Promise<number>((ok, no) => { const c = tx.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); });
      const floor = ((await req(tx.objectStore("meta").get("opsFloor"))) as number | undefined) ?? 0;
      return Math.max(last, floor);
    });
  }
  /** Op records up to `upTo` deleted (none yet calls this: sync will, once what it sends is acknowledged),
   * the highest seq deleted recorded first as opsFloor, in the same transaction: the generation never goes down. */
  async dropOps(upTo: number): Promise<number> {
    return inTx(this.ws, ["ops", "meta"], "readwrite", async (tx) => {
      const ops = tx.objectStore("ops"), meta = tx.objectStore("meta");
      // (never past a sync namespace's scan watermark: the ops after it are still to be sent (C1))
      const low = await lowestWatermark(meta);
      if (low !== undefined) upTo = Math.min(upTo, low);
      const keys = (await req(ops.getAllKeys(IDBKeyRange.upperBound(upTo)))) as number[];
      if (!keys.length) return 0;
      const floor = ((await req(meta.get("opsFloor"))) as number | undefined) ?? 0;
      meta.put(Math.max(floor, keys[keys.length - 1]), "opsFloor");
      ops.delete(IDBKeyRange.upperBound(upTo));
      return keys.length;
    });
  }
  async ops(after = 0): Promise<Op[]> {
    return inTx(this.ws, "ops", "readonly", (tx) => req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(after, true))));
  }

  /** A data file's kept versions, in the order they were kept (§2.5); `version(p, i)` reads one's bytes.  (Notebooks' and boards' TimeTravel comes with the pages, step 1b.) */
  async history(p: string): Promise<Version[]> {
    const e = await this.mustStat(p);
    if (e.kind !== "file") throw new WorkspaceError("invalid", "history() is for data files here; a document's is its TimeTravel");
    if (!e.fid) return [];
    const vs: Version[] = await inTx(this.ws, "versions", "readonly", (tx) => req(tx.objectStore("versions").index("byFile").getAll(IDBKeyRange.bound([e.fid, -Infinity], [e.fid, Infinity]))));
    // (in the order they were kept: the ids count up, whatever the clock did)
    return vs.sort((x, y) => x.id! - y.id!);
  }

  /** The bytes of a data file's version `i` (an index into history()). */
  async version(p: string, i: number): Promise<Uint8Array> {
    const v = (await this.history(p))[i];
    if (!v) throw new WorkspaceError("missing", `${path(p)} has no version ${i}`);
    const b = await inTx(this.ws, "versionBytes", "readonly", (tx) => req(tx.objectStore("versionBytes").get(v.id!)));
    if (b === undefined) throw new WorkspaceError("missing", `the bytes of that version are gone`);
    return b;
  }

  /** Old versions of data files dropped for good (§2.5): those of `p` (a
   * file, every file in a folder, or with "/" every version kept), each
   * file keeping its latest `keep` (default none).  Only a person may, from
   * the file browser or the Storage panel after confirming: a workspace
   * acting for an agent (actor "agent:…") is refused, and the agent surfaces
   * (window.sagebrush.workspace, MCP, the endpoint) don't offer it.  Logged.
   * Returns the bytes freed. */
  /** The bytes of `p`'s version `id` (as history() lists it): a
   * WorkspaceError("missing") if it isn't one of this file's, or is gone. */
  async versionById(p: string, id: number): Promise<Uint8Array> {
    const e = await this.mustStat(p);
    if (e.kind !== "file" || !e.fid) throw new WorkspaceError("missing", `${path(p)} has no versions`);
    return inTx(this.ws, ["versions", "versionBytes"], "readonly", async (tx) => {
      const v: Version | undefined = await req(tx.objectStore("versions").get(id));
      if (!v || v.fid !== e.fid) throw new WorkspaceError("missing", `that version of ${e.path} is gone`);
      const b = await req(tx.objectStore("versionBytes").get(id));
      if (b === undefined) throw new WorkspaceError("missing", "the bytes of that version are gone");
      return b as Uint8Array;
    });
  }
  /** `p`'s version `id` written back, only over what was seen (CORR-F85-2):
   * the file still `expect.fid`, at revision `expect.rev`, checked with the
   * write, holding the lock; else a WorkspaceError("conflict") (another
   * file there now, or written since) or ("missing"), nothing written.
   * What it had is kept as a version, as for any write. */
  async restoreVersion(p: string, id: number, expect: { fid: string; rev: number }): Promise<Entry> {
    const bytes = await this.versionById(p, id);
    return (await this.write(p, bytes, { base: expect.rev, fid: expect.fid, over: true })).entry;
  }

  /** `expect` (what the person confirmed, CORR-F85-1): for a data file,
   * its id `fid` (the file there now must be that one) and the version
   * `ids` shown (only those go); for a folder or "/", the `count` and
   * `bytes` versionsUsage gave, and a folder's `created` (the same
   * folder): checked holding the lock, a WorkspaceError("conflict") if
   * they changed since, nothing dropped.  And `maxId` (versionsUsage's,
   * when it was confirmed): no newer version goes, one kept since then
   * not having been confirmed (CORR-AC5-1); a folder's are its files' at
   * the drop. */
  async dropVersions(p: string, opts: { keep?: number; expect?: { fid?: string; ids?: number[]; count?: number; bytes?: number; created?: number; maxId?: number; seq?: number } } = {}): Promise<number> {
    const q = path(p), keep = Math.max(0, Math.floor(opts.keep ?? 0)), x = opts.expect;
    if (this.actor !== "person") throw new WorkspaceError("invalid", "only a person can drop old versions");
    return this.locked(async () => {
      // (the sync namespace and its verified index as the person asked, read before any deletion page: the request is
      // that namespace's for good. sync:current can change while the pages run (switchToIf doesn't take this lock), and
      // a request read at the end would be stamped with the next namespace and release its history (e2e PR 5d))
      const asked = await inTx(this.ws, "meta", "readonly", async (tx) => {
        const meta = tx.objectStore("meta"), cur = (await req(meta.get("sync:current"))) as { ns?: string } | undefined;
        return cur?.ns ? { viewNs: cur.ns, view: ((await req(meta.get(`sync:${cur.ns}:cursor`))) as number | undefined) ?? 0 } : { view: 0 };
      });
      if (x) {
        const e = q === "/" ? undefined : await this.mustStat(q);
        if (x.fid !== undefined && e?.fid !== x.fid) throw new WorkspaceError("conflict", `${q} is another file now`);
        if (x.created !== undefined && e?.created !== x.created) throw new WorkspaceError("conflict", `${q} is another folder now`);
        // (a folder's: nothing moved, made, restored or removed in it since
        // it was confirmed, by the operation log after `seq` (writes only
        // add versions, which maxId fences); else asked again, CORR-5D2-2)
        if (x.seq !== undefined && q !== "/") {
          const later = (await inTx(this.ws, "ops", "readonly", (tx) => req(tx.objectStore("ops").getAll(IDBKeyRange.lowerBound(x.seq!, true), SEQ_SCAN + 1)))) as Op[];
          const touched = (o: Op) => o.op !== "write" && o.op !== "dropVersions" && (within(o.path, q) || within(q, o.path) || (o.to !== undefined && (within(o.to, q) || within(q, o.to))));
          if (later.length > SEQ_SCAN || later.some(touched)) throw new WorkspaceError("conflict", `${q} changed since: see its old versions again`);
        }
        if (x.count !== undefined || x.bytes !== undefined) {
          const u = await this.versionsUsage(q);
          if ((x.count !== undefined && u.count !== x.count) || (x.bytes !== undefined && u.bytes !== x.bytes)) throw new WorkspaceError("conflict", `the old versions in ${q} changed since: see them again`);
        }
      }
      // (only the ids confirmed; or, bulk, none newer than the newest shown when it was confirmed: CORR-AC5-1)
      const only = x?.ids ? new Set(x.ids) : null, upTo = x?.maxId ?? Infinity;
      // (only the versions asked about are read, a bounded batch per
      // transaction: a file's or a folder's by their files' ids, at most
      // maxVersions each; all of them, a batch of records at a time, never
      // their bytes: LIMIT-F85-2)
      let kind: Kind = "folder", fids: string[] | null = null;
      if (q !== "/") {
        const e = await this.mustStat(q);
        kind = e.kind;
        const files = e.kind === "folder" ? (await this.list(q, { recursive: true })).filter((x) => x.kind === "file") : e.kind === "file" ? [e] : [];
        fids = [...new Set(files.map((x) => x.fid).filter((x): x is string => !!x))];
      } else if (keep > 0) {
        // (every data file's, Trash's too, by the entries: each file's newest `keep` stay)
        const all = await inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).all());
        fids = [...new Set(all.filter((x) => x.kind === "file" && x.fid).map((x) => x.fid!))];
      }
      const stores = ["versions", "versionBytes", "prunable", "meta"];
      const less = async (tx: IDBTransaction, f: number, all = false) => {
        const meta = tx.objectStore("meta"), total = ((await req(meta.get("versionBytes"))) as number | undefined) ?? 0;
        meta.put(all ? 0 : Math.max(0, total - f), "versionBytes");
      };
      let freed = 0;
      if (fids) {
        // (a file's newest `keep`, and the fence, are by the order its versions were kept, which the prunable store
        // has: its versions kept before database v5 put there first, that file's alone, a bounded page at a time,
        // so the drop covers them all however far the backfill had got (the correctness review's CORR-FB0-1; the coordinator's (b)))
        for (let k = 0; k < fids.length; k++) {
          await finishBackfillFor(this, fids[k]);
          if (fids.length > 1) this.noteDeleting((k + 1) / (2 * fids.length));
        }
        // (each file's not kept for sync, from its oldest, up to its newest `keep` of them and the fence (those kept
        // for sync stay, and aren't counted); a transaction at most DROP_REQUESTS requests, going on from the
        // last id looked at)
        let i = 0, after = -Infinity, upper: number | null = null;
        while (i < fids.length) {
          freed += await inTx(this.ws, stores, "readwrite", async (tx) => {
            const vs = tx.objectStore("versions"), vb = tx.objectStore("versionBytes"), pr = tx.objectStore("prunable");
            let f = 0, left = DROP_REQUESTS - 2;
            while (i < fids!.length && left >= 6) {
              const fid = fids![i];
              if (upper === null) { upper = Math.min(keep > 0 ? await newestPast(pr, fid, keep) : Infinity, upTo); left -= 2; }
              const want = Math.min(DROP_PAGE, Math.floor((left - 1) / 3));
              // (at the upper bound already: nothing past it, and no range to make from it (the correctness review's round 2))
              const list = after >= upper ? [] : ((await req(pr.getAll(IDBKeyRange.bound([fid, after], [fid, upper], true, false), want))) as Prunable[]);
              left -= 1;
              for (const v of list) {
                after = v.id;
                if (only && !only.has(v.id)) continue;
                vs.delete(v.id); vb.delete(v.id); pr.delete([fid, v.id]); f += v.size;
                left -= 3;
              }
              if (list.length < want) { i++; after = -Infinity; upper = null; }
            }
            await less(tx, f);
            return f;
          });
          if (fids.length > 1) this.noteDeleting(0.5 + i / (2 * fids.length));
        }
      } else {
        // (everyone's not kept for sync, up to the fence: from the versions store itself, by id, a page a
        // transaction, each going on from the last id, those kept for sync passed over; each with its prunable
        // record, if it has one.  Never waiting for the backfill: a version it hasn't reached goes all the same
        // (the coordinator's (b)))
        const all = (await inTx(this.ws, "versions", "readonly", (tx) => req(tx.objectStore("versions").count(upTo === Infinity ? undefined : IDBKeyRange.upperBound(upTo))))) as number;
        let after = -Infinity, done = false, seen = 0;
        while (!done) {
          freed += await inTx(this.ws, stores, "readwrite", async (tx) => {
            const vs = tx.objectStore("versions"), vb = tx.objectStore("versionBytes"), pr = tx.objectStore("prunable");
            // (at the fence already: nothing past it, and no range to make from it (the correctness review's round 2))
            const list = after >= upTo ? [] : ((await req(vs.getAll(IDBKeyRange.bound(after, upTo, true, false), DROP_PAGE))) as Version[]);
            let f = 0;
            for (const v of list) {
              after = v.id!;
              if (v.pinned) continue;
              vs.delete(v.id!); vb.delete(v.id!); pr.delete([v.fid, v.id!]); f += v.size;
            }
            seen += list.length;
            done = list.length < DROP_PAGE || after >= upTo;
            // (the total set to 0 only when no version is left at all: a drop fenced by maxId leaves newer ones,
            // CORR-5D2-1; and versions kept for sync stay until their pins go, design/sync-client.md C2)
            await less(tx, f, done && upTo === Infinity && (await req(vs.count())) === 0);
            return f;
          });
          this.noteDeleting(all ? seen / all : 1);
        }
      }
      this.noteDeleting(1);
      await DROP_HOOK.beforeLog?.();
      const ops: Op[] = [];
      // (what the person saw, kept with the request (e2e PR 5d): the account's history it releases is bounded by the
      // verified index as it was asked (`asked`, never read again here) and these files by identity, never by what has
      // come since)
      await inTx(this.ws, withSync("ops"), "readwrite", async (tx) => {
        await this.log(tx, ops, { op: "dropVersions", path: q, kind, ...asked, ...(fids ? { fids } : {}), ...(keep > 0 ? { keep } : {}), ...(only ? { partial: true as const } : {}) });
      });
      this.tell({ ops });
      return freed;
    });
  }


  /** The old versions kept of `p`'s data files (a file, a folder's, or
   * with "/" all of them, Trash's too): how many, and their bytes; what
   * dropVersions(p) would free.  Read only: the versions' records, never
   * their bytes. */
  async versionsUsage(p = "/"): Promise<{ count: number; bytes: number; maxId: number; seq: number }> {
    const q = path(p);
    // (seq: the operation log's latest, read first: what is in scope as of then, CORR-5D2-2)
    const seq = await this.lastSeq();
    let fids: Set<string> | null = null;
    if (q !== "/") {
      const e = await this.mustStat(q);
      const files = e.kind === "folder" ? (await this.list(q, { recursive: true })).filter((x) => x.kind === "file") : e.kind === "file" ? [e] : [];
      fids = new Set(files.map((x) => x.fid).filter((x): x is string => !!x));
      if (!fids.size) return { count: 0, bytes: 0, maxId: 0, seq };
    }
    // (all of them: their count and the running total kept with them, no
    // record read; a folder's: each file's, at most maxVersions each)
    return inTx(this.ws, ["versions", "meta"], "readonly", async (tx) => {
      const vs = tx.objectStore("versions");
      // (maxId: the newest version's id, the high-water mark a drop confirmed now is bound to, CORR-AC5-1)
      if (!fids) {
        const last = await new Promise<number>((ok, no) => { const c = vs.openKeyCursor(null, "prev"); c.onsuccess = () => ok((c.result?.key as number | undefined) ?? 0); c.onerror = () => no(c.error); });
        return { count: (await req(vs.count())) as number, bytes: (((await req(tx.objectStore("meta").get("versionBytes"))) as number | undefined) ?? 0), maxId: last, seq };
      }
      let count = 0, bytes = 0, maxId = 0;
      for (const fid of fids) {
        const list: Version[] = await req(vs.index("byFile").getAll(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity])));
        for (const v of list) { count++; bytes += v.size; maxId = Math.max(maxId, v.id!); }
      }
      return { count, bytes, maxId, seq };
    });
  }

  /** What this browser's workspace holds, for the Storage panel (§6.3):
   * notebooks and boards (how many), data files (how many, their bytes),
   * old versions, and Trash (its entries, and its data files' bytes). */
  /** How many entries the workspace holds: the logical count room() checks against maxEntries (every entry once,
   * staged ones too, no control row).  For a caller's preflight, as the shell's cp -r (plan-bash-shell r3 §3.4). */
  async entryCount(): Promise<number> {
    return inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).count());
  }
  async usage(): Promise<{ documents: number; files: { count: number; bytes: number }; versions: { count: number; bytes: number; maxId: number }; trash: { count: number; bytes: number }; migration: { left: number }; lookalikes: string[][]; lookalikesMore: { groups: number; members: number } }> {
    let all: Entry[] | undefined = await inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).all());
    const out = { documents: 0, files: { count: 0, bytes: 0 }, versions: await this.versionsUsage("/"), trash: { count: 0, bytes: 0 }, migration: { left: 0 }, lookalikes: [] as string[][], lookalikesMore: { groups: 0, members: 0 } };
    for (const e of all) {
      // (data files whose bytes the migrator hasn't moved yet, Trash's too: capabilities §2b)
      if (e.kind === "file" && !e.migrated && !e.unmoved && !e.missing && e.ref !== null) out.migration.left++;
      if (within(e.path, TRASH)) {
        if (e.path !== TRASH && parentOf(e.path) === TRASH) out.trash.count++;
        if (e.kind === "file") out.trash.bytes += e.size ?? 0;
      } else if (e.kind === "file") { out.files.count++; out.files.bytes += e.size ?? 0; }
      else if (e.kind === "notebook" || e.kind === "board") out.documents++;
    }
    // (every entry let go before the walk below, so its pages aren't read while all of them are held: lookalike
    // plan L2b r2 code, A4)
    all = undefined;
    // (names that look the same in one folder, made before they were refused: by a cursor over the index
    // byNfc, where they are next to one another; at most LOOKALIKE_GROUPS groups of LOOKALIKE_MEMBERS shown,
    // the rest counted, never all of them held: LIMIT-CAP1B-1)
    Object.assign(out, await this.lookalikeGroups());
    return out;
  }

  /** Names that look the same in one folder: at most `groups` groups of at most `members` paths each, and
   * how many beyond those weren't listed: `groups`, the groups left out; `members`, every path not listed,
   * whether its group was listed or left out (the hardening review).
   * (Plan L2b: the entries' byNfc index read by VALUES in fixed pages, each row's own nkey and path, never a key
   * getter: an index key or primary key is a string the browser makes for each row (about 200,000 at 100,000
   * entries), an external string with a weak handle that the page's next full collection paid for, about 100 ms,
   * after the Storage panel opened.  The index's keyPath is nkey and the store's path, so the values give that key and
   * primary key exactly.  A full page's trailing group may go on past it: it is taken by key, its size by count(), its
   * first rows (beyond those in hand) by a value cursor advanced past them; the next page starts after it.  So every
   * row's value is read at most once, one page is held at a time, and all of it is one read-only transaction.) */
  async lookalikeGroups(groups = LOOKALIKE_GROUPS, members = LOOKALIKE_MEMBERS): Promise<{ lookalikes: string[][]; lookalikesMore: { groups: number; members: number } }> {
    // (tests only, inert unless a test page sets it: each value read, each request, a mark in each callback, the
    // result; and, for its fixtures, a hook after the count and a count to use instead)
    const T = (globalThis as any).__SB_LOOKALIKE_TEST__ as LookalikeTest | undefined;
    return inTx(this.ws, "entries", "readonly", async (tx) => {
      const ev = await entriesOf(tx);
      return new Promise<{ lookalikes: string[][]; lookalikesMore: { groups: number; members: number } }>((ok, no) => {
      const out: string[][] = [], more = { groups: 0, members: 0 };
      let key: string | null = null, cur: string[] = [], n = 0;
      const flush = () => {
        if (n > 1) {
          if (out.length < groups) { out.push(cur); more.members += n - cur.length; }
          else { more.groups++; more.members += n; }
        }
      };
      const shown = (p: string) => (ev.active ? ev.ms.logicalOf(p).L : p);
      const take = (e: Entry) => {
        if (e.nkey !== key) { flush(); key = e.nkey as string; cur = []; n = 0; }
        n++;
        if (cur.length < members) cur.push(shown(e.path));
      };
      const done = () => { flush(); const v = { lookalikes: out, lookalikesMore: more }; T?.result?.(v); ok(v); };
      const ix = tx.objectStore("entries").index("byNfc");
      const page = (lower: IDBKeyRange | undefined) => {
        T?.request?.("getAll");
        const q = ix.getAll(lower, LOOKALIKE_PAGE);
        q.onerror = () => no(q.error);
        q.onsuccess = () => {
          T?.mark?.("page");
          const rows = q.result as Entry[], len = rows.length;
          if (len < LOOKALIKE_PAGE) {
            // (the index's end)
            for (let i = 0; i < len; i++) { T?.deliver?.(rows[i].path); take(rows[i]); }
            return done();
          }
          // (a full page: its trailing run of one key may go on past it)
          const k = rows[len - 1].nkey as string;
          let j = len - 1;
          while (j > 0 && rows[j - 1].nkey === k) j--;
          for (let i = 0; i < j; i++) { T?.deliver?.(rows[i].path); take(rows[i]); }
          flush();
          key = null; cur = []; n = 0;
          const m = len - j, paths: string[] = [];
          for (let i = j; i < len; i++) { T?.deliver?.(rows[i].path); if (paths.length < members) paths.push(shown(rows[i].path)); }
          T?.request?.("count");
          const c = ix.count(IDBKeyRange.only(k));
          c.onerror = () => no(c.error);
          c.onsuccess = () => {
            T?.mark?.("count");
            T?.afterCount?.(k);
            const total = T?.countFor ? T.countFor(k, c.result as number) : (c.result as number);
            const group = () => { key = k; cur = paths; n = total; flush(); key = null; cur = []; n = 0; page(IDBKeyRange.lowerBound(k, true)); };
            const want = Math.min(members, total) - m;
            if (want <= 0) return group();
            // (the group's next rows, past the m in hand: the cursor's first answer advanced past them unread)
            T?.request?.("cursor");
            const r = ix.openCursor(IDBKeyRange.only(k));
            let first = true, got = 0;
            r.onerror = () => no(r.error);
            r.onsuccess = () => {
              const x = r.result;
              if (first) {
                T?.mark?.("resume");
                first = false;
                if (!x) return no(new Error("the lookalike report's rows were fewer than counted"));
                return x.advance(m);
              }
              T?.mark?.("value");
              if (!x) return no(new Error("the lookalike report's rows were fewer than counted"));
              const e = x.value as Entry;
              T?.deliver?.(e.path);
              paths.push(shown(e.path));
              if (++got < want) x.continue(); else group();
            };
          };
        };
      };
      page(undefined);
      });
    });
  }

  /** (askToKeep, for the person's own writes; never for an agent's, or the migration's, which writes through adopt) */
  private askToKeep() {
    if (this.actor === "person") askToKeep();
  }

  /** Entries in Trash removed for good (§2.4): `paths` (each with what is
   * in it), or everything in Trash.  Their contents go too: a notebook's
   * record and its TimeTravel, a board's record and its TimeTravel, a data
   * file's bytes and its versions.  Only a person may, from the file
   * browser after confirming: refused for an agent's workspace, and not
   * offered to agents.  The entries go first, so a failure part way leaves
   * contents without entries (listed again by reconcile), never entries
   * without contents.  Logged.  Returns how many entries went; `kept`, if given, takes where the ones are that didn't,
   * written in since they were put there (dropContents).
   * `only`: these entries of `paths`, as `remove` returned each, with its contents' revision then: one goes only if
   * it is still there from that very time, not written since (and a folder only with nothing in it); whatever else
   * has its name by now stays. */
  async emptyTrash(paths?: string[], only?: (Entry & { rev?: number })[], kept: string[] = []): Promise<number> {
    if (this.actor !== "person") throw new WorkspaceError("invalid", "only a person can empty Trash");
    const tops = paths?.map((p) => path(p)) ?? [TRASH];
    for (const t of tops) if (!within(t, TRASH) || (paths && t === TRASH)) throw new WorkspaceError("invalid", `${t} isn't in Trash`);
    // (sync on: a file's present bytes, if pinned, stay until their pin is decided, charged as its own, within the
    // cap read now (design/sync-client.md C2))
    const cap = await capNow(), were = only && new Map(only.map((e) => [e.path, e]));
    return this.locked(async () => {
      const ops: Op[] = [];
      // (a document's revision is its record's, in the other database: read holding the lock, which every save of it waits for)
      const revs = new Map<string, number | undefined>();
      for (const e of only ?? []) if (e.kind !== "file" && e.kind !== "folder") { const cur = await this.stat(e.path); if (cur) revs.set(e.path, await this.revNow(cur)); }
      const asPut = (e: Entry, under: Entry[]) => {
        const was = were!.get(e.path);
        return !!was && sameTrashed(e, was) && under.length === 0 && (e.kind === "folder" || (e.kind === "file" ? (e.rev ?? 0) === (was.rev ?? 0) && e.sha256 === was.sha256 : was.rev !== undefined && revs.get(e.path) === was.rev));
      };
      const gone: Entry[] = await inTx(this.ws, withSync(...RELEASE_STORES, ...VIEW_READ, "entries", "ops", "fileBytes", "trash"), "readwrite", async (tx) => {
        await fenceCheck(tx, tops);
        const st = tx.objectStore("entries"), out: Entry[] = [];
        const lease = await liveLease(tx.objectStore("meta"));
        for (const t of tops) {
          const top: Entry | undefined = t === TRASH ? undefined : await req(st.get(t));
          if (t !== TRASH && !top) continue;
          const under: Entry[] = await req(st.getAll(subtree(t)));
          if (were && !(top && asPut(top, under))) continue;
          for (const e of [...(top ? [top] : []), ...under]) {
            st.delete(e.path);
            // (listed here without its contents, or fetched and not in the sync's record yet: its mark stays until the
            // account's Cloud has it no more, or it would be listed again. Also of one it has no more: it may be on its way
            // there again, put back from Trash)
            if (e.cloud && e.ident) tx.objectStore("meta").put({ id: e.ident, path: e.path, trashed: true, mark: e.cloud } satisfies Marked, EMPTIED + e.ident);
            // (its versions to go too, said durably with the entry's going: a reload part way through deleting them
            // leaves the cleanup to finish (sync-pins.ts, GONE); the backfill never makes them prunable)
            if (e.kind === "file" && e.fid) tx.objectStore("meta").put(1, GONE + e.fid);
            // (a data file's bytes with its entry, in this one transaction: in fileBytes, or the old way in trash)
            if (e.kind === "file" && e.migrated && e.fid) {
              const pin = lease ? await pinOfCurrent(tx, e.fid, e.sha256) : undefined;
              if (!pin || !(await charge(tx, pin, { orphan: true }, cap))) tx.objectStore("fileBytes").delete(e.fid);
            }
            else if (e.kind === "file" && e.ref !== null) tx.objectStore("trash").delete(e.ref);
            out.push(e);
          }
          // (one op for each identity removed whole: the entry asked for, or, Trash emptied, each thing in
          // it; what was in a folder removed goes with it, as sync's forget has it: design/sync-client.md §3.
          // So at most maxFolderEntries (10,000) ops, Trash's own entries, whatever is in them: a burst of
          // records and of watchers' notices bounded at about a kilobyte each, low tens of MiB (the hardening review))
          const inIt = new Map<string, Entry[]>();
          for (const x of top ? [top, ...under] : under) {
            const at = top ? top.path : x.path.split("/", 3).join("/"), l = inIt.get(at);
            if (l) l.push(x);
            else inIt.set(at, [x]);
          }
          for (const e of top ? [top] : under.filter((x) => parentOf(x.path) === TRASH)) await this.log(tx, ops, { op: "emptyTrash", path: e.path, kind: e.kind }, null, e, undefined, false, undefined, inIt.get(e.path));
        }
        return out;
      });
      // (then their contents, and their histories. With `only`, nobody has written in them since)
      kept.push(...(await this.dropContents(gone, only ? "all" : "locked")));
      afterReleases(this);
      this.tell({ ops });
      return gone.length - kept.length;
    });
  }

  /** A notebook in Trash is about to be written in, or was at `at`, after it was put there: told by the page it is open in
   * (web/page/deleted-here.ts), so that emptying Trash keeps that (dropContents). A result alone isn't told. */
  async typedInTrash(ref: string, at = Infinity): Promise<void> {
    this.open();
    const since = await inTx(this.ws, "entries", "readonly", async (tx) => {
      const v = await entriesOf(tx), e = (await v.byRef("notebook", ref, 1))[0];
      if (!e || !within(e.path, TRASH)) return Infinity;
      return ((e.trashed ? undefined : await v.get(e.path.split("/", 3).join("/"))) ?? e).updated;
    });
    if (since !== Infinity && at >= since) await inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").put(1, TYPED + ref); });
  }
  /** `p`, not in Trash: what was written there in it, or in a notebook in it, is no longer apart. Asked as it is taken out of
   * Trash (`out`: a board's too), and before it is put there again (it may have come out another way). */
  private async untyped(p: string, out = false) {
    const marks = (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").getAllKeys(IDBKeyRange.bound(TYPED, TYPED + "\uffff"))))) as string[];
    if (!marks.length && !out) return;
    const l = await inTx(this.ws, "entries", "readonly", async (tx) => [await req(tx.objectStore("entries").get(p)), ...(await req(tx.objectStore("entries").getAll(subtree(p))))] as (Entry | undefined)[]);
    const in_ = new Set(l.map((e) => TYPED + e?.ref)), old = marks.filter((k) => in_.has(k)), taken: [string, string][] = [];
    if (out) for (const e of l) if (e?.kind === "board") { const had = unsavedOf(e.ref!); if (had) taken.push([TAKEN + e.ref, had[0]]); }
    if (old.length || taken.length)
      await inTx(this.ws, "meta", "readwrite", async (tx) => { const m = tx.objectStore("meta"); for (const k of old) m.delete(k); for (const [k, v] of taken) m.put(v, k); });
  }
  /** What was written in `e` after it was put in Trash (`since`), if anything was: a notebook, in its record, or typed and not saved
   * yet as its page went, which is put back in it as it's opened again; a board, which takes nothing there, in its page's pending copy. */
  private async writtenSince(e: Entry, since: () => number): Promise<{ board?: PlainBoardRecord } | null> {
    if (e.kind === "notebook") {
      const noted = (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(TYPED + e.ref)))) !== undefined;
      if (!noted && !mayHaveTyped(e.ref!)) return null;
      const rec: { cells?: any[] } | undefined = await this.mainTx("notebooks", "readonly", (st) => st.get(e.ref!));
      if (!rec || noted) return rec ? {} : null;
      // (what can't be read here, its code not loaded, is kept)
      const kept = await import("../page/cells-kept.ts").catch(() => null);
      return !kept || kept.keptSince(e.ref!, since(), rec.cells ?? []) ? {} : null;
    }
    if (e.kind !== "board") return null;
    const had = unsavedOf(e.ref!);
    let doc: any = null;
    if (had) try { doc = JSON.parse(had[1]); } catch { /* (not one the board's page would read either) */ }
    // (nor one it had when it was last taken out of Trash)
    if (!isBoard(doc) || (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(TAKEN + e.ref)))) === had![0]) return null;
    const rec: BoardRecord | undefined = await inTx(this.ws, "boards", "readonly", (tx) => req(tx.objectStore("boards").get(e.ref!)));
    if (rec && canonJson(stripBoard(rec.doc)) === canonJson(stripBoard(doc))) return null;
    return { board: { ...(rec ? plainRow(rec) : { id: e.ref! }), doc, rev: (rec?.rev ?? 0) + 1, updated: this.now() } };
  }
  /** The contents and histories of entries removed for good (emptying Trash; a forget from the server, C3), after
   * their entries' transaction: a failure part way leaves contents without entries, never the reverse.
   * What the person wrote in a notebook or board after it was put in Trash outlives that: the document is a file again, in
   * /Recovered, under its own id, with its history, so its open page goes on in it. (`how`: "locked", the caller holds the
   * workspace's lock; "free", it doesn't; "all", nothing is kept)  Where those files are. */
  async dropContents(gone: Entry[], how: "locked" | "free" | "all" = "locked"): Promise<string[]> {
    const kept: string[] = [];
    // (debt a removal frees is told to the writers waiting on it, not awaited: the caller may hold the workspace lock
    // that a resuming writer's queued ack needs, and waiting here would close that circle)
    const released = (db: IDBDatabase, freed: boolean) => { if (freed) void tellAcked(null, db.name).catch((e) => console.warn("history:", e)); };
    const hdb = gone.some((e) => e.kind === "notebook") ? await openHistoryDb() : null;
    const bdb = gone.some((e) => e.kind === "board") ? await openBoardHistoryDb() : null;
    const fids = new Set(gone.filter((e) => e.kind === "file" && e.fid).map((e) => e.fid!));
    // (when each was put in Trash: what is in a folder there, as that was. Not known: anything typed counts)
    const tops = new Map(gone.filter((e) => e.trashed).map((e) => [e.path, Math.min(e.trashed!.at, e.updated)]));
    const since = (e: Entry) => tops.get(e.path) ?? tops.get(e.path.split("/", 3).join("/")) ?? 0;
    for (const e of gone) {
      if (e.ref === null) continue;
      try {
        const left = how === "all" ? null : await this.writtenSince(e, () => since(e));
        if (left) {
          kept.push(await this.keepWritten(e, left.board, how === "locked"));
          if (e.kind === "board") try { globalThis.localStorage.removeItem(BOARD_KEYS.pending(e.ref)); } catch { /* (then it is what the board has) */ }
        } else if (e.kind === "notebook") {
          await this.deleteNotebook(e.ref!);
          // (its versions, and its journal's rows with their charges, in one transaction: web/notebook/journal-rows.js.
          // Its versions' keys are [id, patch id], a string: [id, -Infinity] up to [id, []] takes every key of its whose
          // second part is a number, a date, a string or binary (they sort in that order, below every array); no
          // array is ever written there)
          if (hdb) released(hdb, await inTx(hdb, "history", "readwrite", async (tx) => { const st = tx.objectStore("history"); st.delete(IDBKeyRange.bound([e.ref, -Infinity], [e.ref, []])); return await dropRows(st, e.ref!); }));
        } else if (e.kind === "board") {
          await inTx(this.ws, withBoard(), "readwrite", async (tx) => { await boardRowWrite(tx, e.ref!, null, 0); });
          // (its TimeTravel: by the board's source, "board:local:<id>", with its name in this browser after it)
          const pre = "board:local:" + e.ref;
          // (and its journal's rows, keyed by the same name, the board journal's store's id)
          if (bdb) released(bdb, await inTx(bdb, "history", "readwrite", async (tx) => { const st = tx.objectStore("history"); st.delete(IDBKeyRange.bound([pre, -Infinity], [pre + ":\uffff", Infinity])); return await dropRows(st, pre); }));
          // (and what the board page keeps of it in localStorage: the copy
          // from before the workspace, its mark as written here, a closed
          // page's changes; none of them bring it back, or vouch for a
          // board under its id)
          try {
            const ls = (globalThis as any).localStorage as Storage | undefined;
            for (const k of Object.values(BOARD_KEYS)) ls?.removeItem(k(e.ref));
          } catch {}
        }
        if (e.kind !== "file") await inTx(this.ws, "meta", "readwrite", async (tx) => { for (const k of [TYPED, TAKEN]) tx.objectStore("meta").delete(k + e.ref); });
      } catch (err) { console.warn("workspace: emptying Trash:", err); }
    }
    if (fids.size) {
      // (their versions not kept for sync: from the versions store itself, by the index byFile, a transaction at
      // most DROP_REQUESTS requests, each going on from the last one looked at (a key cursor); those kept for sync
      // stay until their pins go (design/sync-client.md C2).  Never waiting for the backfill: a version it hasn't
      // reached goes all the same.  A file's last page also deletes its whole prunable range, one request, and its
      // gone mark: done only when every one of its versions not kept for sync is gone (the coordinator's (b) and (c))
      const list = [...fids];
      const all = (await inTx(this.ws, "versions", "readonly", async (tx) => {
        let n = 0;
        for (const fid of list) n += (await req(tx.objectStore("versions").index("byFile").count(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity])))) as number;
        return n;
      })) as number;
      let i = 0, at: [IDBValidKey, number] | null = null, seen = 0;
      while (i < list.length) {
        await inTx(this.ws, ["versions", "versionBytes", "prunable", "meta"], "readwrite", async (tx) => {
          const vs = tx.objectStore("versions"), vb = tx.objectStore("versionBytes"), pr = tx.objectStore("prunable"), meta = tx.objectStore("meta");
          let freed = 0, left = DROP_REQUESTS - 4;
          while (i < list.length && left >= 8) {
            const fid = list[i], want = Math.min(DROP_PAGE, Math.floor((left - 4) / 3));
            const page = await filePage(vs.index("byFile"), fid, at, want);
            left -= page.list.length + 2;
            for (const v of page.list) {
              seen++;
              if (v.pinned) continue;
              vs.delete(v.id!); vb.delete(v.id!); freed += v.size;
              left -= 2;
            }
            at = page.last;
            if (page.end) {
              pr.delete(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity]));
              meta.delete(GONE + fid);
              left -= 2;
              i++;
              at = null;
            }
          }
          const total = ((await req(meta.get("versionBytes"))) as number | undefined) ?? 0;
          meta.put(Math.max(0, total - freed), "versionBytes");
        });
        this.noteDeleting(all ? seen / all : 1);
      }
      this.noteDeleting(1);
    }
    hdb?.close();
    bdb?.close();
    return kept;
  }

  /** `e`, gone from Trash, listed in /Recovered (what was written in it since: writtenSince). Not so, its contents stay, and are
   * listed there at the next opening (migrate.ts reconcile). */
  private keepWritten(e: Entry, board: PlainBoardRecord | undefined, locked: boolean): Promise<string> {
    const keep = async () => {
      // (its page has made it a file again meanwhile: with what is in it)
      const at = await this.pathOf(e.kind as "notebook" | "board", e.ref!);
      if (at) return at;
      const [base, ext] = splitExt(nameOf(e.trashed?.from ?? e.path));
      // (a file of the person's has that name: beside it)
      const taken = await this.stat(RECOVERED);
      return (await this.adopt(taken && taken.kind !== "folder" ? "/" : RECOVERED, base, ext, { kind: e.kind, ref: e.ref, mode: e.mode, ...(e.made ? { made: e.made } : {}), ...(e.origin ? { origin: e.origin } : {}) }, board ? { board } : {})).path;
    };
    return locked ? keep() : this.locked(keep);
  }

  // ------------------------------------------------------------ for the pages

  /** Where the data file with this fid is now, read-only (for a page bound to a file by its id, which may have been
   * moved since): exactly one live entry (not in Trash) with that fid, found through the index byIdent (every entry
   * with it is read: none is left unseen) and checked at its path in the same read.  Otherwise why not: "none" (no
   * such file, or not that one at its path), "trashed" (only in Trash), "ambiguous" (more than one live entry, never
   * the first of them; or more than PATH_OF_FILE_MAX entries with that identity, which are not read).  Writes, moves
   * and repairs nothing. */
  async pathOfFile(fid: string): Promise<{ ok: true; path: string; entry: Entry } | { ok: false; why: "none" | "trashed" | "ambiguous" }> {
    if (typeof fid !== "string" || fid === "") return { ok: false, why: "none" };
    this.open();
    return inTx(this.ws, "entries", "readonly", async (tx) => {
      const v = await entriesOf(tx);
      // (counted first: past the bound it fails closed, unread; under it, every entry with the identity is read)
      const n = await v.byIdentCount(fid);
      if (n > PATH_OF_FILE_MAX) return { ok: false, why: "ambiguous" } as const;
      const all = (await v.byIdentAll(IDBKeyRange.only(fid))).filter((e) => e.kind === "file" && e.fid === fid);
      const live = all.filter((e) => !e.trashed && !within(e.path, TRASH));
      if (live.length > 1) return { ok: false, why: "ambiguous" } as const;
      if (live.length === 0) return { ok: false, why: all.length ? "trashed" : "none" } as const;
      const cur = await v.get(live[0].path);
      if (!cur || cur.kind !== "file" || cur.fid !== fid || cur.trashed) return { ok: false, why: "none" } as const;
      return { ok: true, path: cur.path, entry: cur } as const;
    });
  }

  /** The document `ref` (a notebook's or board's id) was edited at `t` (ms): a save here, or its changes stored from
   * another device.  Its entry's `updated` (what Files shows as last modified) moves up to `t`, never back.  This
   * device's entry only: no op is logged (the contents travel on their own, and each device stamps its own), and
   * nothing is told (Files shows it at its next refresh).  False if no live entry names `ref`. */
  async touch(ref: string, t: number): Promise<boolean> {
    if (typeof ref !== "string" || ref === "" || !Number.isFinite(t)) return false;
    this.open();
    return inTx(this.ws, "entries", "readwrite", async (tx): Promise<boolean> => {
      const v = await entriesOf(tx), st = tx.objectStore("entries");
      if ((await v.byIdentCount(ref)) > PATH_OF_FILE_MAX) return false;
      let found = false;
      for (const e of await v.byIdentAll(IDBKeyRange.only(ref))) {
        if (e.kind === "folder" || e.kind === "file" || e.ref !== ref || e.trashed || within(e.path, TRASH)) continue;
        found = true;
        if (t > e.updated) st.put({ ...e, updated: t });
      }
      return found;
    });
  }

  /** The path of the entry naming these contents (a board's or notebook's id, a data file's key), or undefined. */
  async pathOf(kind: Exclude<Kind, "folder">, ref: string): Promise<string | undefined> {
    return inTx(this.ws, "entries", "readonly", async (tx) => (await (await entriesOf(tx)).byRef(kind, ref, 1))[0]?.path);
  }

  /** A data file written at `p`: made if it isn't there, else written over (its old bytes kept as a version, §2.5).  What Python's writes and the Files panel's uploads go through.  `opts.admit` (the host's, AdmitCheck): asked holding the lock by whichever verb makes the change, create's or write's, the race's write included. */
  async putFile(p: string, bytes: unknown, opts: { keepEmpty?: boolean; code?: boolean } & Collect & Admitted = {}): Promise<Entry> {
    const q = path(p), admit = admitOf(opts.admit);
    const e = await this.stat(q);
    if (!e) return this.create(q, { content: bytes, collect: opts.collect, ...(opts.code ? { code: true } : {}), ...(admit ? { admit } : {}) }).catch(async (err) => {
      // (made meanwhile, by another tab: written over instead)
      if (err instanceof WorkspaceError && err.code === "exists" && (await this.stat(q))) return (await this.write(q, bytes, opts)).entry;
      throw err;
    });
    if (e.kind !== "file") throw new WorkspaceError("exists", `${q} is a ${e.kind}, not a file`);
    return (await this.write(q, bytes, opts)).entry;
  }
  /** putFile under a guard (the run host's only, runHost: PR 4b's results save): its three ways (made, written over,
   * made meanwhile then written over) each check the guard in the transaction that keeps the bytes. */
  private async putFileGuarded(p: string, bytes: unknown, admit: (c: AdmitCheck) => void, guard: SaveGuard): Promise<Entry> {
    if (!guardOk(guard)) throw new WorkspaceError("conflict", "the condition of this save isn't complete");
    const q = path(p);
    const over = async () => (await this.brought({}, () => this.writeLocked(q, owned(bytes, this.limits.maxFileBytes), { admit, code: true }, guard)).then((out) => { this.askToKeep(); return out; })).entry;
    const e = await this.stat(q);
    if (!e) return this.createAs(q, { content: bytes, admit, code: true }, "elsewhere", guard).catch(async (err) => {
      if (err instanceof WorkspaceError && err.code === "exists" && (await this.stat(q))) return over();
      throw err;
    });
    if (e.kind !== "file") throw new WorkspaceError("exists", `${q} is a ${e.kind}, not a file`);
    return over();
  }

  /** A data file too large to move beside the index (`unmoved`), deleted for good WITHOUT reading it:
   * Trash can't take it (putting it there would read it, the hardening review).  Only a person may, after confirming
   * (the file browser's Delete), and not an agent.  `expect`: the entry confirmed, by its identity.  Its
   * old copy goes first, then its entry (a failure between leaves an entry naming nothing, which reconcile
   * marks missing; never bytes no entry names).  Logged. */
  async discard(p: string, expect: Pick<Entry, "fid" | "created">): Promise<void> {
    if (this.actor !== "person") throw new WorkspaceError("invalid", "only a person can delete a file for good");
    const q = path(p);
    return this.locked(async () => {
      const e = await this.mustStat(q);
      if (e.kind !== "file" || !e.unmoved) throw new WorkspaceError("invalid", `${q} goes to Trash; only a file too large to move is deleted for good`);
      if (e.fid !== expect.fid || e.created !== expect.created) throw new WorkspaceError("conflict", `${q} is another file now`);
      if (e.ref !== null) {
        if (e.trashed || within(e.path, TRASH)) await inTx(this.ws, "trash", "readwrite", async (tx) => { this.own(); tx.objectStore("trash").delete(e.ref!); });
        else if (this.main) await this.mainTx("files", "readwrite", (st) => { this.own(); return st.delete(e.ref!); });
      }
      const ops: Op[] = [];
      await inTx(this.ws, withSync(...VIEW_READ, "entries", "ops"), "readwrite", async (tx) => {
        await fenceCheck(tx, [q]);
        const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(q));
        if (cur && cur.fid === e.fid && cur.created === e.created) st.delete(q);
        await this.logged(tx, ops, { op: "discard", path: q, kind: "file" }, null, e);
      });
      this.tell({ ops });
    });
  }

  /** An entry dropped from the index, its contents already removed by the
   * page (a notebook deleted from the Open dialog, as before Trash is in
   * the UI).  For the pages only: not offered to agents.  `still`, asked holding the lock: false, and nothing is
   * dropped, which it resolves to. */
  async forget(p: string, opts: { still?: () => boolean | Promise<boolean> } & Collect = {}): Promise<boolean> {
    const q = path(p), collect = sinkOf(opts.collect);
    if (this.actor !== "person") throw new WorkspaceError("invalid", "only the page itself forgets entries");
    return this.locked(async () => {
      if (opts.still && !(await opts.still())) return false;
      const ops: Op[] = [];
      await inTx(this.ws, withSync(...VIEW_READ, "entries", "ops"), "readwrite", async (tx) => {
        await fenceCheck(tx, [q]);
        const st = tx.objectStore("entries"), e: Entry | undefined = await req(st.get(q));
        if (!e) return;
        if (e.kind === "folder" && (await req(st.count(subtree(q)))) > 0) throw new WorkspaceError("invalid", `${q} isn't empty`);
        st.delete(q);
        await this.log(tx, ops, { op: "forget", path: q, kind: e.kind }, null, e);
      });
      this.tell({ ops });
      return true;
    }, undefined, { collect });
  }

  /** The grants the person gave paired agents (design/workspace-agent-protocol.md §2.2), by pairing id: kept in
   * this browser's workspace (so per site and workspace), for the page's pairing alone, never offered to agents
   * (forAgent). */
  async agentGrants(): Promise<Record<string, unknown>> {
    return inTx(this.ws, "meta", "readonly", async (tx) => {
      const st = tx.objectStore("meta"), out: Record<string, unknown> = {};
      const keys = (await req(st.getAllKeys(IDBKeyRange.bound("grant:", "grant:\uffff")))) as IDBValidKey[];
      for (const k of keys) if (typeof k === "string") out[k.slice("grant:".length)] = await req(st.get(k));
      return out;
    });
  }
  /** Keep (or, with null, forget) the grant of pairing `id`: revoking a grant forgets it here too. */
  async putAgentGrant(id: string, g: unknown | null): Promise<void> {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new WorkspaceError("invalid", "a pairing id is 1 to 64 letters, digits, _ or -");
    await inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta");
      if (g === null) st.delete("grant:" + id);
      else st.put(g, "grant:" + id);
    });
  }

  /** The workspace as an agent sees it (§8.2): the verbs, its changes
   * credited to `actor` ("agent:<name>"), and none of what only a person
   * does (dropVersions, forget).  Every change passes the branches' ownership rule (branch-rules.ts), asked by the
   * workspace holding its lock: `owner`, the host's, gives the agent's grant's id (none: no branch is its own). */
  /** The workspace as the page's own code makes an agent's changes with it (S6: the Files locations' writes for the
   * agents' file tools): every verb, its changes credited to `author`'s actor, and each write keeping the version
   * before it and its result with `author`.  The page's, never given to an agent (an agent's is forAgent's). */
  asAgent(author: Author): Workspace {
    const a = authorOf(author);
    if (!a) throw new WorkspaceError("invalid", "not an author");
    const as: Workspace = Object.create(this);
    as.actor = a.actor;
    const write = as.write;
    as.write = (p, content, opts = {}) => write.call(as, p, content, { ...opts, author: a });
    return as;
  }
  /** `author` (S6), the host's: who this agent is, as history shows it (author.ts), its actor `actor`: every write of
   * this view then keeps the version before it and its result, with it.  Never the agent's to give.  `notebookAuthor`:
   * the same for its writes of notebooks alone, anything else written as without one (a connected agent's: a board
   * takes no author's write, a data file keeps its versions by `actor`); `missed`: asked as such a write begins, for
   * whom to tell if its change is written and its result's version not kept.  `live`: whether its grant is in force,
   * asked with the branches' rule before every change: one still waiting when the grant ends isn't made. */
  forAgent(actor: string, host: { owner?: () => string | null; live?: () => boolean; author?: () => Author | null; notebookAuthor?: () => Author | null; missed?: () => (path: string) => void } = {}) {
    if (!/^agent:[\w.-]{1,64}$/.test(actor)) throw new WorkspaceError("invalid", "an agent is agent:<name>");
    const as: Workspace = Object.create(this);
    as.actor = actor;
    const owner = typeof host.owner === "function" ? host.owner : () => null;
    const admit = (c: AdmitCheck) => {
      if (host.live && !host.live()) throw new WorkspaceError("invalid", "the grant ended or changed before this was made: nothing changed");
      const no = branchRefusal(c, owner());
      if (no) throw new WorkspaceError("invalid", no);
    };
    const verbs = ["list", "stat", "read", "write", "create", "mkdir", "rename", "duplicate", "remove", "restore", "history", "version", "watch", "ops"] as const;
    const bound: Record<string, unknown> = Object.fromEntries(verbs.map((v) => [v, (as as any)[v].bind(as)]));
    // (an agent writes with base only: a board's tag says which page session wrote it, and isn't an agent's to claim)
    const authored = () => { const a = host.author?.() ?? null; return a ? { author: a } : {}; };
    // (what an agent was given at a path and a revision: its write at that revision is of that very file, or refused
    //  (given.ts). One this page never gave (it was loaded since, or the agent knows it another way) is of the file there
    //  now, unless that is newer than the page and another was there before it)
    const { given } = this;
    // (`e` as the agent has it: its revision as it is to say it; the real one beside it, where that is another)
    const gaveFile = <E extends Entry | undefined>(e: E): E => {
      if (e?.kind !== "file") return e;
      const rev = e.rev ?? 0, n = given.gave(e, rev);
      return n === rev ? e : { ...e, rev: n, realRev: rev };
    };
    const gaveAt = <R extends { entry: Entry; rev: number }>(r: R): R => (r.entry.kind === "folder" ? r : r.entry.kind === "file" ? { ...r, rev: given.gave(r.entry, r.rev), entry: gaveFile(r.entry) } : { ...r, rev: given.gave(r.entry, r.rev) });
    const real = <O,>(o: O): O => { const x = (o as { expect?: Entry & { realRev?: number } } | undefined)?.expect; return x?.realRev === undefined ? o : { ...o, expect: { ...x, rev: x.realRev } }; };
    const asGiven = async (p: string, base: number): Promise<{ base: number; expect?: GivenFile }> => {
      const was = given.at(path(p), base);
      if (was) { const { rev, ...expect } = was; return { base: rev, expect }; }
      const e = await as.stat(p);
      if (!e) return { base }; // (nothing there: the write says so, or is of the file made there before its turn came)
      // (no file's: the write is refused as of another, once the agent is known to be allowed there)
      if (e.created >= this.since && (await this.replacedAt(e))) return { base, expect: { kind: e.kind, created: -1, ref: "" } };
      return { base, expect: { kind: e.kind, fid: e.fid, created: e.created, ref: e.ref } };
    };
    bound.write = async (p: string, content: unknown, opts: { base?: number } = {}) => {
      const c = owned(content, as.limits.maxFileBytes), base = opts?.base; // (as given at the call)
      const tell = host.missed?.();
      const mine = host.notebookAuthor && (await as.stat(p))?.kind === "notebook" ? host.notebookAuthor() : null;
      const w = await as.write(p, c, { ...(base !== undefined ? await asGiven(p, base) : {}), admit, ...authored(), ...(mine ? { author: mine } : {}) });
      if (mine && w.late) tell?.(w.entry.path);
      return gaveAt(w);
    };
    // (a call's collector is the host's (task #14): never an agent's)
    // (nor its admit, the host's check at use: plan-bash-shell r3 §2.3; nor a new file's identity, the page's sync's)
    const bare = <O,>(o: O): O => { if (o && typeof o === "object" && ("collect" in o || "admit" in o || "ident" in o)) { const { collect: _c, admit: _a, ident: _i, ...rest } = o as Record<string, unknown>; return rest as O; } return o; };
    bound.list = async (folder?: string, opts?: { recursive?: boolean }) => { const l = await as.list(folder, opts?.recursive ? { recursive: true } : {}); return l.map((e, i) => (i < GIVEN_LISTED ? gaveFile(e) : e)); };
    bound.read = async (p: string) => gaveAt(await as.read(p));
    bound.stat = async (p: string) => gaveFile(await as.stat(p));
    bound.mkdir = (p: string) => as.mkdir(p, { admit });
    // (a document just made, at its first revision)
    bound.create = async (p: string, opts?: Parameters<Workspace["create"]>[1]) => { const e = await as.create(p, { ...bare(opts), admit }); if (e.kind !== "file") given.gave(e, FIRST_REV); return gaveFile(e); };
    bound.rename = async (from: string, to: string, opts?: Parameters<Workspace["rename"]>[2]) => gaveFile(await as.rename(from, to, { ...real(bare(opts)), admit } as any));
    bound.duplicate = async (p: string, to?: string) => gaveFile(await as.duplicate(p, to, { admit }));
    bound.remove = (p: string, expect?: Parameters<Workspace["remove"]>[1], signal?: AbortSignal) => as.remove(p, real({ expect }).expect, signal, { admit });
    bound.restore = async (p: string, expect?: Entry) => gaveFile(await as.restore(p, real({ expect }).expect, { admit }));
    // (the same rule for a change made elsewhere, notebook.edit's: asked holding the lock, which is then kept until the
    //  caller's release (its synchronous apply), so nothing moves the branch between the check and the change; let go
    //  after HOLD_MS whatever happens, so a caller that never releases can't keep the workspace from changing)
    bound.holdChange = (p: string) => new Promise<() => void>((ok, no) => {
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      // (its time counted from when the lock is had, not while it is waited for)
      as.locked(async () => { await as.admitAt(admit, "write", "target", path(p)); setTimeout(release, HOLD_MS); ok(release); await held; }, undefined, { quiet: true }).catch(no);
    });
    // (the real revision of a number an agent was given, for a change made elsewhere: notebook.edit's, which names the
    //  notebook by its own ref)
    bound.realRev = (p: string, n: number) => given.at(path(p), n)?.rev ?? n;
    return Object.freeze(bound) as Pick<Workspace, (typeof verbs)[number]> & { holdChange(p: string): Promise<() => void>; realRev(p: string, n: number): number };
  }

  // ------------------------------------------------------------ an agent's branches (chat plan PR 3)

  /** What git_branch does to the workspace (git-branch.ts), its changes credited to `actor`: the host's alone,
   * never offered to agents (forAgent).  The caller holds the creation lock (BRANCH_LOCK) around all of it. */
  branchHost(actor: string) {
    if (!/^agent:[\w.-]{1,64}$/.test(actor)) throw new WorkspaceError("invalid", "an agent is agent:<name>");
    const as: Workspace = Object.create(this);
    as.actor = actor;
    return Object.freeze({
      dbName: as.ws.name,
      list: (folder: string) => as.list(folder, { recursive: true }),
      stat: (p: string) => as.stat(p),
      read: (p: string) => as.read(p),
      records: () => as.branchRecords(),
      makeBranchRoot: (name: string, charge: { owner: string; entries: number; bytes: number }, live: () => boolean) => as.makeBranchRoot(name, charge, live),
      copyLength: (dest: string, content: unknown, mode?: string) => as.copyLength(dest, content, mode),
      copyForBranch: (src: BranchSource, dest: string, root: { fid: string; name: string }, live: () => boolean, canon?: BranchCanon) => as.copyForBranch(src, dest, root, live, canon),
      publishBranch: (fid: string, name: string, pages: [string, string][][], live: () => boolean, canon?: 2) => as.publishBranch(fid, name, pages, live, canon),
      failBranch: (fid: string, reason: string) => as.failBranch(fid, reason),
      reconcileBranches: (closed: string) => as.reconcileBranches(closed),
      branchAtName: (name: string) => as.branchAtName(name),
      branchReview: (fid: string, name: string) => as.branchReview(fid, name),
      putBranchReview: (fid: string, name: string, next: BranchReview, expect: number | null, gate?: { owner: string; live: () => boolean }) => as.putBranchReview(fid, name, next, expect, gate),
    });
  }

  // ------------------------------------------------------------ an agent's runs (chat plan PR 4)

  /** What a run of an agent's code (run-verbs.ts) does to the workspace, credited to `actor`: the host's alone, never
   * offered to agents (forAgent). Every change passes the branches' rule for the grant `owner` (as forAgent's do) and
   * then the run's own `admit`, both asked holding the lock, before anything is read or changed. */
  runHost(actor: string, owner: () => string | null) {
    if (!/^agent:[\w.-]{1,64}$/.test(actor)) throw new WorkspaceError("invalid", "an agent is agent:<name>");
    const as: Workspace = Object.create(this);
    as.actor = actor;
    const rule = (c: AdmitCheck) => { const no = branchRefusal(c, owner()); if (no) throw new WorkspaceError("invalid", no); };
    const both = (admit: (c: AdmitCheck) => void) => (c: AdmitCheck) => { rule(c); admit(c); };
    return Object.freeze({
      list: (folder: string) => as.list(folder, { recursive: true }),
      stat: (p: string) => as.stat(p),
      read: (p: string, admit: (c: AdmitCheck) => void) => as.read(p, { admit }),
      /** A data file's bytes, at most `max`, checked holding the lock with the run's own read admission (the correctness review's
       * RUN-READ-BOUND-4): the entry returned is the one read */
      readUpTo: (p: string, max: number, admit: (c: AdmitCheck) => void) => as.readUpTo(p, max, { admit }),
      /** The branches' rule for a change at `p` (as a write there is asked), and the branch's root: asked at a run's
       * start, so another agent's branch is refused before anything runs */
      branchAt: async (p: string): Promise<{ no: string | null; root?: { path: string; fid?: string; name?: string; canon?: 1 | 2 } }> => {
        let got: AdmitCheck | undefined;
        await as.admitAt((c) => { got = c; }, "write", "target", path(p));
        const rec = got?.branch?.record;
        return { no: got ? branchRefusal(got, owner()) : null, ...(got?.branch?.root ? { root: { path: got.branch.root.path, fid: got.branch.root.fid, ...(rec ? { name: rec.name, canon: rec.canon ?? 1 } : {}) } } : {}) };
      },
      /** A finished run's note in its branch (run-verbs.ts): for the grant `owner()` names, while `live()` */
      noteBranchRun: (fid: string, name: string, p: string, run: BranchRun, live: () => boolean) => as.noteBranchRun(fid, name, p, run, { owner: owner() ?? "", live }),
      dbName: as.ws.name,
      putFile: (p: string, bytes: Uint8Array, admit: (c: AdmitCheck) => void, guard?: SaveGuard) => (guard === undefined ? as.putFile(p, bytes, { admit: both(admit) }) : as.putFileGuarded(p, bytes, both(admit), guard)),
      remove: (p: string, admit: (c: AdmitCheck) => void) => as.remove(p, undefined, undefined, { admit: both(admit) }),
      write: (p: string, content: unknown, base: number, admit: (c: AdmitCheck) => void) => as.write(p, content, { base, admit: both(admit) }),
    });
  }

  /** The person's own host for their review of a branch (review-actions.ts' PersonHost): their own workspace, its
   * writes by compare-and-swap on the revision checked, and a removal only of the entry checked, at its revision,
   * both checked holding the path's lock. */
  reviewHost() {
    return Object.freeze({
      dbName: this.ws.name,
      list: (folder: string) => this.list(folder, { recursive: true }),
      stat: (p: string) => this.stat(p),
      read: (p: string) => this.read(p),
      branchAtName: (name: string) => this.branchAtName(name),
      branchReview: (fid: string, name: string) => this.branchReview(fid, name),
      putBranchReview: (fid: string, name: string, next: BranchReview, expect: number | null) => this.putBranchReview(fid, name, next, expect),
      branchRuns: (fid: string, name: string) => this.branchRuns(fid, name),
      branchRecords: () => this.branchRecords(),
      write: (p: string, content: unknown, opts: { base: number; expect: Pick<Entry, "kind" | "fid" | "created" | "ref"> }) => this.write(p, content, { base: opts.base, expect: opts.expect }),
      create: (p: string, opts: { content: unknown; mode?: string }) => this.createByPerson(p, opts),
      // (a WorkspaceError("conflict") either way: another entry there now, or this one at another revision)
      remove: (p: string, expect: { entry: Entry; base: number }) => this.remove(p, expect.entry, undefined, { still: async () => (await this.readNow(p)).rev === expect.base }),
    });
  }

  /** The workspace's database name (the branch store's key, branch-store.ts). */
  get dbName(): string {
    return this.ws.name;
  }

  /** The branch records, by their root folder's fid. */
  async branchRecords(): Promise<Map<string, BranchRecord>> {
    return inTx(this.ws, "meta", "readonly", (tx) => branchRecordsIn(tx));
  }

  /** The branch's root folder `/Branches/<name>` and its record (`making`, charged with `charge`), made together in
   * one transaction of the workspace's stores, or nothing made: refused if the name is taken (a record of that name,
   * or anything at that path) or a limit would be passed (every record counts, whatever its status), or the grant
   * (`live`) is no longer in force, checked in that transaction before anything is written. */
  private async makeBranchRoot(name: string, charge: { owner: string; entries: number; bytes: number }, live: () => boolean): Promise<{ fid: string } | { refused: "taken" | "branches" | "entries" | "bytes" | "grant" }> {
    if (!BRANCH_NAME.test(name)) throw new WorkspaceError("invalid", "not a branch name");
    if (typeof charge.owner !== "string" || !charge.owner) throw new WorkspaceError("invalid", "a branch has an owner");
    const q = BRANCHES + "/" + name;
    return this.locked(async () => {
      const ops: Op[] = [];
      const out = await inTx(this.ws, withSync("entries", "ops", "meta"), "readwrite", async (tx): Promise<{ fid: string } | { refused: "taken" | "branches" | "entries" | "bytes" | "grant" }> => {
        const ev = await fenceCheck(tx, [q]);
        const recs = await branchRecordsIn(tx);
        if ([...recs.values()].some((r) => r.name === name) || (await ev.get(q)) !== undefined) return { refused: "taken" };
        if (recs.size >= BRANCH_LIMITS.branches) return { refused: "branches" };
        if (!(charge.entries <= BRANCH_LIMITS.entries)) return { refused: "entries" };
        if (!(charge.bytes <= BRANCH_LIMITS.bytes)) return { refused: "bytes" };
        BRANCH_HOOK.atCheck?.("root");
        await this.folders(tx, q, ops);
        const root = (await ev.get(q))!;
        const rec: BranchRecord = { name, owner: charge.owner, status: "making", entries: charge.entries, bytes: charge.bytes, made: this.now() };
        tx.objectStore("meta").put(rec, BRANCH_KEY + root.fid);
        BRANCH_HOOK.inRoot?.();
        BRANCH_HOOK.atCheck?.("root-late");
        // (the grant the transaction's last act, after every write and wait: a refusal aborts the folder and record)
        if (!live()) throw ROOT_REFUSED;
        return { fid: root.fid! };
      }).catch((e) => { if (e === ROOT_REFUSED) return { refused: "grant" as const }; throw e; });
      if ("fid" in out) this.tell({ ops });
      return out;
    });
  }

  /** One captured entry copied into the branch (packet r4 P3-1/P3-3): read and hashed first; then, holding the lock
   * (under which no source changes: the workspace's verbs and the notebooks' saves all take it), its revision
   * checked; then, inside the copy's own entry transaction, before anything of it is written, the branch's record
   * and root, the source's identity, and the live grant (`live`), the last thing before the write.  The copy has a
   * fresh identity (a new ref, fid or id) and provenance "elsewhere".  Its base hash, or null for a folder; a
   * BranchStop if anything moved (and then nothing of this entry is kept). */
  private async copyForBranch(src: BranchSource, dest: string, root: { fid: string; name: string }, live: () => boolean, canon?: BranchCanon): Promise<string | null> {
    let copy: ReturnType<typeof branchCopy> | undefined, hash: string | null = null, mode: string | undefined, origin: string | undefined;
    if (src.kind !== "folder") {
      let r: Awaited<ReturnType<Workspace["read"]>>;
      try { r = await this.read(src.path); } catch { throw new BranchStop("changed", src.path); }
      if (!sameSource(r.entry, src) || r.rev !== src.rev) throw new BranchStop("changed", src.path);
      copy = branchCopy(src.kind, r.content);
      if (copy.size > src.size) throw new BranchStop("changed", src.path);
      // (the base hash's bytes: the caller's canonical function (branch-canon.ts, on the pages that offer branches),
      //  else git_branch's first form, canon 1)
      hash = await bytesHash(canon ? canon(src.kind, r.content) : copy.canonical);
      mode = (src.kind === "notebook" ? (r.content as { mode?: string } | null)?.mode : undefined) ?? r.entry.mode;
      if (src.kind === "board") origin = ((await this.journalRecord(r.entry.ref!)) as { origin?: string } | null)?.origin;
    }
    await BRANCH_HOOK.afterRead?.(src.path);
    // (in the entry's transaction: the branch still this one, the source still that entry; then, returned to be called
    //  as the transaction's last act, after all its writes and waits, the grant)
    const gate = async (tx: IDBTransaction): Promise<() => void> => {
      const ev = await entriesOf(tx);
      const rec = (await req(tx.objectStore("meta").get(BRANCH_KEY + root.fid))) as BranchRecord | undefined, at = await ev.get(BRANCHES + "/" + root.name);
      if (!(rec?.status === "making" && rec.name === root.name && at?.kind === "folder" && at.fid === root.fid)) throw new BranchStop("moved");
      const cur = await ev.get(src.path);
      if (!cur || !sameSource(cur, src) || (cur.kind === "file" && (cur.rev ?? 0) !== src.rev)) throw new BranchStop("changed", src.path);
      // (tests: a revoke here, before the transaction's remaining waits, is what the final check must see)
      BRANCH_HOOK.atCheck?.("copy");
      return () => { if (!live()) throw new BranchStop("grant"); };
    };
    return this.locked(async () => {
      const cur = await this.stat(src.path);
      if (!cur || !sameSource(cur, src) || (await this.revNow(cur)) !== src.rev) throw new BranchStop("changed", src.path);
      if (src.kind === "folder") {
        const ops: Op[] = [];
        // (a folder's: its writes, then the grant, the callback's last act: a refusal aborts them all)
        await inTx(this.ws, withSync("entries", "ops"), "readwrite", async (tx) => { await fenceCheck(tx, [dest]); const last = await gate(tx); await this.folders(tx, dest, ops); BRANCH_HOOK.atCheck?.("folder-late"); last(); });
        this.tell({ ops });
        return null;
      }
      await this.make(dest, src.kind, copy!.content, mode, origin, "elsewhere", gate);
      return hash;
      // (quiet: the witness published once, by publishBranch's or failBranch's own hold, not after each of up to 2,000 copies)
    }, undefined, { quiet: true });
  }

  /** The branch made ready, with its base hashes' pages (hashPages), in one transaction, holding the lock: only if
   * its record is still `making`, `/Branches/<name>` is still its root folder ("moved" otherwise) and the grant
   * (`live`) is still in force ("grant"), checked in that transaction; else nothing written. */
  private async publishBranch(fid: string, name: string, pages: [string, string][][], live: () => boolean, canon?: 2): Promise<"ok" | "moved" | "grant"> {
    return this.locked(() => inTx(this.ws, ["entries", "meta"], "readwrite", async (tx): Promise<"ok" | "moved" | "grant"> => {
      const st = tx.objectStore("meta"), rec = (await req(st.get(BRANCH_KEY + fid))) as BranchRecord | undefined, at = await (await entriesOf(tx)).get(BRANCHES + "/" + name);
      if (rec?.status !== "making" || rec.name !== name || at?.kind !== "folder" || at.fid !== fid) return "moved";
      BRANCH_HOOK.atCheck?.("publish");
      st.put({ ...rec, status: "ready", ...(canon ? { canon } : {}) } satisfies BranchRecord, BRANCH_KEY + fid);
      pages.forEach((page, k) => st.put(page, `${BRANCH_HASH_KEY}${fid}:${k}`));
      BRANCH_HOOK.inPublish?.();
      // (the grant the transaction's last act: a refusal aborts ready and its pages)
      if (!live()) throw PUBLISH_REFUSED;
      return "ok";
    }).catch((e) => { if (e === PUBLISH_REFUSED) return "grant" as const; throw e; }));
  }

  /** The branch named `name` now: its root folder's fid and its record, read together, if `/Branches/<name>` is a
   * folder that has a record naming it (git_branch's rule: a renamed root is no branch); else null. */
  async branchAtName(name: string): Promise<{ fid: string; record: BranchRecord } | null> {
    if (!BRANCH_NAME.test(name)) return null;
    return inTx(this.ws, ["entries", "meta"], "readonly", async (tx) => {
      const at = await (await entriesOf(tx)).get(BRANCHES + "/" + name);
      if (at?.kind !== "folder" || !at.fid) return null;
      const rec = (await req(tx.objectStore("meta").get(BRANCH_KEY + at.fid))) as BranchRecord | undefined;
      return rec && rec.name === name ? { fid: at.fid, record: rec } : null;
    });
  }

  /** A branch's record and review state, read together, only while `/Branches/<name>` is still its root (by fid and
   * name); null otherwise.  The review is null before its first commit. */
  async branchReview(fid: string, name: string): Promise<{ record: BranchRecord; review: BranchReview | null } | null> {
    return inTx(this.ws, ["entries", "meta"], "readonly", async (tx) => {
      const st = tx.objectStore("meta"), rec = (await req(st.get(BRANCH_KEY + fid))) as BranchRecord | undefined;
      const at = await (await entriesOf(tx)).get(BRANCHES + "/" + name);
      if (!rec || rec.name !== name || at?.kind !== "folder" || at.fid !== fid) return null;
      return { record: rec, review: ((await req(st.get(BRANCH_REVIEW_KEY + fid))) as BranchReview | undefined) ?? null };
    });
  }

  /** A branch's review state replaced by `next`, by compare-and-swap: only if the branch is still ready at its root
   * (by fid and name) and the stored state's seq is `expect` (null: none yet), checked in the same transaction.
   * With `gate` (an agent's call): the record's owner must be `gate.owner`, and `gate.live()` (its grant still in
   * force) is the transaction's last act, so a revoke aborts the write.
   * "ok", "moved" (no longer this branch), "stale" (another change came first: read again) or "grant". */
  async putBranchReview(fid: string, name: string, next: BranchReview, expect: number | null, gate?: { owner: string; live: () => boolean }): Promise<"ok" | "moved" | "stale" | "grant"> {
    return this.locked(() => inTx(this.ws, ["entries", "meta"], "readwrite", async (tx): Promise<"ok" | "moved" | "stale" | "grant"> => {
      const st = tx.objectStore("meta"), rec = (await req(st.get(BRANCH_KEY + fid))) as BranchRecord | undefined;
      const at = await (await entriesOf(tx)).get(BRANCHES + "/" + name);
      if (rec?.status !== "ready" || rec.name !== name || at?.kind !== "folder" || at.fid !== fid) return "moved";
      const cur = (await req(st.get(BRANCH_REVIEW_KEY + fid))) as BranchReview | undefined;
      if ((cur?.seq ?? null) !== expect) return "stale";
      if (gate && rec.owner !== gate.owner) return "grant";
      st.put(next, BRANCH_REVIEW_KEY + fid);
      if (gate && !gate.live()) throw REVIEW_REFUSED;
      return "ok";
    }).catch((e) => { if (e === REVIEW_REFUSED) return "grant" as const; throw e; }));
  }

  /** A branch's runs (BranchRuns), only while `/Branches/<name>` is still its root (by fid and name); null otherwise. */
  async branchRuns(fid: string, name: string): Promise<BranchRuns | null> {
    return inTx(this.ws, ["entries", "meta"], "readonly", async (tx) => {
      const st = tx.objectStore("meta"), rec = (await req(st.get(BRANCH_KEY + fid))) as BranchRecord | undefined;
      const at = await (await entriesOf(tx)).get(BRANCHES + "/" + name);
      if (!rec || rec.name !== name || at?.kind !== "folder" || at.fid !== fid) return null;
      return ((await req(st.get(BRANCH_RUNS_KEY + fid))) as BranchRuns | undefined) ?? { seq: 0, runs: [] };
    });
  }

  /** A finished run's note (run-verbs.ts, through runHost only): `run` for the file `p` (its real path) of the branch
   * `name` (root fid `fid`), in one transaction, holding the lock: the branch ready at its root, its record's owner
   * `gate.owner`, `p` a document under the root now; merged as mergeRun says (the newer run kept, paths gone dropped,
   * bounded); `gate.live()` the transaction's last act, so a revoke aborts the write.  "ok" with the new seq (the
   * caller's wake), "same" (nothing to write), "moved" (not this branch, or `p` gone) or "grant". */
  private async noteBranchRun(fid: string, name: string, p: string, run: BranchRun, gate: { owner: string; live: () => boolean }): Promise<{ r: "ok"; seq: number } | { r: "same" | "moved" | "grant" }> {
    const root = BRANCHES + "/" + name, q = path(p);
    if (!within(q, root) || q === root) return { r: "moved" };
    return this.locked(() => inTx(this.ws, ["entries", "meta"], "readwrite", async (tx): Promise<{ r: "ok"; seq: number } | { r: "same" | "moved" | "grant" }> => {
      const st = tx.objectStore("meta"), ev = await entriesOf(tx), rec = (await req(st.get(BRANCH_KEY + fid))) as BranchRecord | undefined;
      const at = await ev.get(root);
      if (rec?.status !== "ready" || rec.name !== name || at?.kind !== "folder" || at.fid !== fid) return { r: "moved" };
      if (!gate.owner || rec.owner !== gate.owner) return { r: "grant" };
      const t = await ev.get(q);
      if (!t || t.kind === "folder") return { r: "moved" };
      const cur = ((await req(st.get(BRANCH_RUNS_KEY + fid))) as BranchRuns | undefined) ?? null;
      // (the paths kept, each looked up once: at most RUNS_LIMITS.count)
      const alive = new Set<string>();
      for (const [rel] of cur?.runs ?? []) { const e = await ev.get(root + rel); if (e && e.kind !== "folder") alive.add(rel); }
      const next = mergeRun(cur, q.slice(root.length), run, (rel) => alive.has(rel));
      if (!next) return { r: "same" };
      st.put(next, BRANCH_RUNS_KEY + fid);
      if (!gate.live()) throw RUN_NOTE_REFUSED;
      return { r: "ok", seq: next.seq };
    }).catch((e) => { if (e === RUN_NOTE_REFUSED) return { r: "grant" as const }; throw e; }));
  }

  /** A `making` branch turned `failed`, with why: still charged, read-only to every agent, until the person removes it. */
  /** (holding the lock, not quiet: the witness published once for the copies made before it stopped) */
  private async failBranch(fid: string, reason: string): Promise<void> {
    await this.locked(() => inTx(this.ws, "meta", "readwrite", async (tx) => {
      const st = tx.objectStore("meta"), rec = (await req(st.get(BRANCH_KEY + fid))) as BranchRecord | undefined;
      if (rec?.status === "making") st.put({ ...rec, status: "failed", reason } satisfies BranchRecord, BRANCH_KEY + fid);
    }));
  }

  /** The records made right with the folders (packet r4c), in one transaction: a record whose root folder is no
   * longer at `/Branches/<name>` (the person removed, moved or renamed it) is deleted with its hash pages, which frees
   * its slot and name; a `making` one whose root is there is a run that ended (the caller holds the creation lock, so
   * none is alive): `failed`, with `closed` as why, still charged.  How many were released and failed. */
  async reconcileBranches(closed: string): Promise<{ released: number; failed: number }> {
    return inTx(this.ws, ["entries", "meta"], "readwrite", async (tx) => {
      const st = tx.objectStore("meta"), ev = await entriesOf(tx), out = { released: 0, failed: 0 };
      for (const [fid, rec] of await branchRecordsIn(tx)) {
        const at = await ev.get(BRANCHES + "/" + rec.name);
        if (at?.kind !== "folder" || at.fid !== fid) {
          st.delete(BRANCH_KEY + fid);
          st.delete(BRANCH_REVIEW_KEY + fid);
          st.delete(BRANCH_RUNS_KEY + fid);
          st.delete(IDBKeyRange.bound(`${BRANCH_HASH_KEY}${fid}:`, `${BRANCH_HASH_KEY}${fid}:\uffff`));
          out.released++;
        } else if (rec.status === "making") {
          st.put({ ...rec, status: "failed", reason: closed } satisfies BranchRecord, BRANCH_KEY + fid);
          out.failed++;
        }
      }
      return out;
    });
  }

  // ------------------------------------------------------------ inside

  /** `bytes`, what the data file `e` had, kept as its version (§2.5), and
   * the oldest versions dropped past the bounds (never this one): the
   * file's latest maxVersions, a person's and a program's each, none older than maxVersionAgeMs, all of them
   * within maxVersionBytes.  Bytes that can't be kept are an error. */
  async keepVersion(e: Entry, bytes: Uint8Array) {
    const v = await this.versionOf(e, bytes);
    if (!v) return;
    try {
      await inTx(this.ws, VERSION_STORES, "readwrite", async (tx) => { this.own(); await this.putVersion(tx, v, bytes); });
      this.versionsLeft();
    } catch (err) {
      if (err instanceof WorkspaceError) throw err;
      throw new WorkspaceError("storage", `${e.path}'s present bytes couldn't be kept as a version (${(err as Error)?.name ?? err}), so it isn't written over`);
    }
  }
  /** (sync, #22836) The bytes data file `fid` had here, which a download is about to replace, as a version to keep: null
   * for none, empty ones, or ones too large to keep (the download still goes on: the server's version is shown).  Read
   * only while the file still waits for the bytes `sha256`: they are then as large as its `had`, which is reserved. */
  async replacedVersion(fid: string, sha256: string): Promise<{ v: Version; bytes: Uint8Array } | null> {
    let code: string | undefined;
    const bytes = await inTx(this.ws, ["entries", "fileBytes"], "readonly", async (tx) => {
      const e = (await req(tx.objectStore("entries").index("byIdent").get(fid))) as Entry | undefined;
      code = e?.code;
      return e?.fetch === sha256 ? ((await req(tx.objectStore("fileBytes").get(fid))) as Uint8Array | undefined) : undefined;
    });
    if (!bytes?.length || bytes.length > this.limits.maxVersionBytes) return null;
    const v = await this.versionOf({ fid, code } as Entry, bytes);
    return v && { v, bytes };
  }
  /** …kept, in the download's transaction (with VERSION_STORES), unless the file's latest version is those bytes (and
   * will be for a while yet). */
  async keepReplaced(tx: IDBTransaction, { v, bytes }: { v: Version; bytes: Uint8Array }) {
    const latest = await this.latestVersion(tx, v.fid);
    if (latest?.sha256 !== v.sha256 || latest.t <= v.t - this.limits.maxVersionAgeMs / 2) await this.putVersion(tx, v, bytes);
  }
  /** The record of `bytes` kept as `e`'s version (hashed here, before any transaction), or null for a file with no id. */
  private async versionOf(e: Entry, bytes: Uint8Array, sha256?: string): Promise<Version | null> {
    const fid = e.fid;
    if (!fid) return null;
    if (bytes.length > this.limits.maxVersionBytes) throw new WorkspaceError("limit", `${e.path}'s present bytes are too large to keep as a version, so it isn't written over`);
    return { fid, t: this.now(), size: bytes.length, sha256: (sha256 ??= await bytesHash(bytes)), by: this.actor, device: this.device, ...(e.code === sha256 ? { code: true as const } : {}) };
  }
  /** The file `fid`'s latest kept version, in `tx` (with "versions"), or null if it has none. */
  private async latestVersion(tx: IDBTransaction, fid: string): Promise<Version | null> {
    const c = (await req(tx.objectStore("versions").index("byFile").openCursor(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity]), "prev"))) as IDBCursorWithValue | null;
    return (c?.value as Version | undefined) ?? null;
  }
  /** Who wrote the bytes `sha256` of the file `e` (by its identity, wherever it was then: a file renamed into this
   * name keeps its own writers), from the operation log in `tx` (with "ops"), its latest LAST_WRITER_SCAN operations
   * read newest first: the write or creation that left those bytes, else that file's latest; "unknown" when none. */
  private async lastWriter(tx: IDBTransaction, e: Entry, sha256: string): Promise<string> {
    return new Promise((ok) => {
      let n = 0, latest: string | undefined;
      const r = tx.objectStore("ops").openCursor(null, "prev");
      r.onsuccess = () => {
        const c = r.result;
        if (!c || ++n > LAST_WRITER_SCAN) return ok(latest ?? "unknown");
        const o = c.value as Op & { by?: string; fid?: string; ref?: string; sha256?: string };
        const mine = e.fid ? o.fid === e.fid : e.ref ? o.ref === e.ref : false;
        if (mine && (o.op === "write" || o.op === "create") && typeof o.by === "string") {
          if (o.sha256 === sha256) return ok(o.by);
          latest ??= o.by;
        }
        c.continue();
      };
      r.onerror = () => ok("unknown");
    });
  }
  /** Whether another entry than `e` was at its path before it, and left (moved, or into Trash; itself or with a folder), as
   *  the latest LAST_WRITER_SCAN operations say. */
  private replacedAt(e: Entry): Promise<boolean> {
    const id = identOf(e);
    return inTx(this.ws, "ops", "readonly", (tx) => new Promise((ok, no) => {
      let n = 0;
      const r = tx.objectStore("ops").openCursor(null, "prev");
      r.onsuccess = () => {
        const c = r.result, o = c?.value as Op | undefined;
        if (!c || !o || ++n > LAST_WRITER_SCAN) return ok(false);
        if ((o.to !== undefined || o.after === null) && within(e.path, o.path) && (o.kind === "folder" || (o.fid ?? o.ref) !== id)) return ok(true);
        c.continue();
      };
      r.onerror = () => no(r.error);
    }));
  }
  /** The version `v` (its `bytes`) kept in `tx` (with VERSION_STORES), and the oldest dropped past the bounds:
   * a bounded few, the rest left to the cleanup (versionsSlice). */
  private async putVersion(tx: IDBTransaction, v: Version, bytes: Uint8Array): Promise<number> {
    const { fid, t } = v;
    const vs = tx.objectStore("versions"), vb = tx.objectStore("versionBytes"), pr = tx.objectStore("prunable"), meta = tx.objectStore("meta");
    const id = (await req(vs.add(v))) as number;
    vb.put(bytes, id);
    // (one kept for sync (pinned) is exempt: no prunable record, design/sync-client.md C2)
    if (!v.pinned) pr.put(prunableOf({ ...v, id }) satisfies Prunable);
    let total = ((await req(meta.get("versionBytes"))) as number | undefined ?? 0) + bytes.length;
    const drop = (x: Prunable) => { vs.delete(x.id); vb.delete(x.id); pr.delete([x.fid, x.id]); total -= x.size; };
    // (this file's others not kept for sync, oldest first, by the order they were kept (the ids count up; a
    // clock set back doesn't reorder them): past the count left beside the one just kept, or past the age, at
    // most PRUNE_STEP dropped a save.  One is kept a save, so without sync at most one is due past the count;
    // versions released by sync together fall due together, as ones past the age do, and the cleanup drops the
    // rest (the file marked due).  What a program wrote is counted apart from what a person did, `keep` of each.
    // At most 2 keep + PRUNE_STEP + 1 read for each version kept, never the file's whole list: as many as that and more are past the count (the hardening review's LIMIT-E5C-2).  A file left alone keeps what it has until
    // its next save or the next cleanup that has it due)
    const keep = this.limits.maxVersions, oldest = t - this.limits.maxVersionAgeMs, look = 2 * keep + PRUNE_STEP + 1;
    const others = (await req(pr.getAll(IDBKeyRange.bound([fid, -Infinity], [fid, id], false, true), look))) as Prunable[];
    const excess = [false, true].map((c) => others.filter((x) => !!x.code === c).length + (!!v.code === c ? 1 : 0) - Math.max(1, keep));
    let dropped = 0, due = false;
    for (const x of others) {
      const c = x.code ? 1 : 0;
      if (excess[c] <= 0 && x.t >= oldest) continue;
      if (dropped === PRUNE_STEP) { due = true; break; }
      drop(x);
      dropped++;
      excess[c]--;
    }
    if (due) meta.put(1, VDUE + fid);
    // (everyone's not kept for sync, oldest first, past the bytes: at most BYTES_STEP here, the rest by the
    // cleanup (VOVER); deletes made above are already out of this read)
    if (total > this.limits.maxVersionBytes) {
      const old = (await req(pr.index("byId").getAll(null, BYTES_STEP + 1))) as Prunable[];
      let n = 0;
      for (const x of old) {
        if (total <= this.limits.maxVersionBytes || n === BYTES_STEP) break;
        if (x.id === id) continue;
        drop(x);
        n++;
      }
      if (total > this.limits.maxVersionBytes) { meta.put(1, VOVER); due = true; }
    }
    meta.put(Math.max(0, total), "versionBytes");
    if (due) this.versionsDue = true;
    return id;
  }
  /** (after a change that kept a version: the cleanup begun if it left versions due) */
  versionsLeft() {
    // (a pin released in the change: its version prunable again, its file due: the cleanup begun)
    afterReleases(this);
    if (!this.versionsDue) return;
    this.versionsDue = false;
    scheduleClean(this);
  }
  private versionsDue = false;

  /** What versionsSlice asks for at most before it drops anything, and a page to drop */
  get versionsCost() { return 8 + pastLook(this.limits.maxVersions) + 1 + VERSIONS_PAGE; }
  /** The cleanup's step for versions (sync-pins.ts cleanSlice), in its transaction, within `left` requests: a file
   * a save left due (its versions not kept for sync past the count or the age, oldest first), else everyone's
   * past the bytes (VOVER).  Whether there may be more. */
  async versionsSlice(tx: IDBTransaction, left: number): Promise<boolean> {
    if (left < 16) return true;
    const vs = tx.objectStore("versions"), vb = tx.objectStore("versionBytes"), pr = tx.objectStore("prunable"), meta = tx.objectStore("meta");
    // (the due key's read, the total's read and write, a key's delete, a page)
    left -= 6;
    let total = ((await req(meta.get("versionBytes"))) as number | undefined) ?? 0, changed = false;
    const drop = (x: Prunable) => { vs.delete(x.id); vb.delete(x.id); pr.delete([x.fid, x.id]); total -= x.size; left -= 3; changed = true; };
    const max = this.limits.maxVersionBytes;
    let more = false;
    const due = ((await req(meta.getAllKeys(IDBKeyRange.bound(VDUE, VDUE + "￿"), 1))) as string[])[0];
    if (due !== undefined) {
      // (from the last id it dropped (its marker's `after`): never over the deleted ones again, which IndexedDB's
      // store may still walk until it compacts them)
      const at = (await req(meta.get(due))) as { after?: number } | number | undefined;
      const after = typeof at === "object" && typeof at.after === "number" ? at.after : -Infinity;
      left -= 2;
      const fid = due.slice(VDUE.length);
      const oldest = this.now() - this.limits.maxVersionAgeMs;
      // (the newest maxVersions stay, a person's and a program's each: the ids just past them found by a cursor from the
      // newest, 4 maxVersions records at most; never a count of the file's whole list (the hardening review's LIMIT-563-1))
      const { past, looked, all } = await pastEach(pr, fid, this.limits.maxVersions);
      // (a page always fits after it: what is left of a slice whose requests went elsewhere may be less than the look took)
      left = Math.max(left - looked, VERSIONS_PAGE);
      const want = Math.min(PINS.slice.examine, Math.floor(left / 3));
      const list = (await req(pr.getAll(IDBKeyRange.bound([fid, after], [fid, Infinity], true, false), want))) as Prunable[];
      let done = list.length < want, last = after;
      for (const x of list) {
        if (x.id > past[0] && x.id > past[1] && x.t >= oldest) { done = true; break; }
        if (left < 3) { done = false; break; }
        if (x.id <= past[x.code ? 1 : 0] || x.t < oldest) drop(x);
        last = x.id;
      }
      // (one kind's versions past its count dropped, and the look ended among them: from the oldest again, as what the other
      // kind has under them can be counted now)
      if (done && !all && Math.max(...past) > -Infinity) meta.put(1, due);
      else if (done) meta.delete(due);
      else meta.put({ after: last }, due);
      more = true;
    } else if ((await req(meta.get(VOVER))) !== undefined) {
      if (total <= max) meta.delete(VOVER);
      else {
        const want = Math.min(PINS.slice.examine, Math.floor(left / 3));
        const list = (await req(pr.index("byId").getAll(null, want))) as Prunable[];
        for (const x of list) {
          if (total <= max || left < 3) break;
          drop(x);
        }
        // (none left to drop: the rest are kept for sync, which sync's own cap bounds)
        if (total <= max || list.length < want) meta.delete(VOVER);
        else more = true;
      }
    }
    if (changed) meta.put(Math.max(0, total), "versionBytes");
    return more;
  }

  /** `f` holding the workspace's lock, as locked(), for a change to `p`: if it would read values kept
   * the old way (`p`, or anything under it, a data file not yet moved), with a reservation of LEGACY_MAX ×
   * COPIES taken before the lock, never while holding it (LIMIT-CAP1A-1).  The lock is asked for at once,
   * so changes keep the order they were asked for; only one that finds such a file, holding no
   * reservation, gives the lock back unchanged, reserves, and asks again. */
  /** (the cleanup of sync's pins a collapsing save started after it, if any: for tests to wait for) */
  pinsCleaning: Promise<unknown> | null = null;
  private deletingSubs = new Set<(done: number) => void>();
  /** `f` called with how much of a deletion of old versions is done (0 to 1, 1 at its end), while dropVersions or
   * emptying Trash goes on, page by page: so a long one is said, and never looks stuck. */
  onDeleting(f: (done: number) => void): () => void {
    this.deletingSubs.add(f);
    return () => this.deletingSubs.delete(f);
  }
  private noteDeleting(done: number) {
    for (const f of this.deletingSubs) try { f(Math.max(0, Math.min(1, done))); } catch (e) { console.warn("workspace onDeleting:", e); }
  }
  /** (the cleanups asked for and not yet begun, by tag: sync-pins.ts scheduleClean) */
  pinsQueued?: Set<string>;
  /** (the reservation the change now holding the lock took before it, lockedFor's; null if none) */
  private lockToken: Release | null = null;
  /** the collector of the call holding the lock, if it asked for one (task #14) */
  private sink: number[] | null = null;
  /** The reservation to read bytes whole in (LEGACY_MAX × COPIES): `t`, the caller's (else the lock holder's),
   * which must be live and that large, or an Error, loudly (the hardening review: whose reservation it is, not the page's
   * total); with none, one of its own taken now without waiting (the lock's holder never waits for one,
   * LIMIT-CAP1A-1), or a WorkspaceError("storage") if it can't be had: try again.  `mine`: released by the
   * caller, in a finally. */
  private readToken(t?: Release | null): { t: Release; mine: boolean } {
    t ??= this.lockToken;
    if (t) {
      if (!t.live() || t.n < LEGACY_MAX * COPIES) throw new Error("workspace: bytes read in the name of a reservation that isn't held, or is smaller than LEGACY_MAX × COPIES");
      return { t, mine: false };
    }
    const own = tryReserve(LEGACY_MAX * COPIES);
    if (!own) throw new WorkspaceError("storage", "a file's bytes can't be read just now (the page's memory for reading files is in use): try again");
    return { t: own, mine: true };
  }

  private async lockedFor<T>(p: string, f: () => Promise<T>, signal?: AbortSignal, collect?: number[], made = false): Promise<T> {
    let release: Release | null = null, held = 0;
    try {
      for (;;) {
        let need = 0;
        const out = await this.locked(async () => {
          need = await this.readsUnder(p);
          if (need > held) return undefined as T;
          // (its reservation the lock holder's, while it holds the lock: what it reads whole is read in its name)
          this.lockToken = release;
          try {
            return await f();
          } finally {
            this.lockToken = null;
          }
        }, signal, { collect, made });
        if (need <= held) return out;
        release?.();
        release = await reserve(need);
        held = need;
      }
    } finally {
      release?.();
    }
  }
  /** What a change to `p` may read whole, to reserve before the lock: a data file's bytes still kept the old
   * way at or under it (moved first: LEGACY_MAX × COPIES), else `p` itself a data file whose SHA-256 isn't
   * kept yet (hashed first, so that its op carries it: its size × COPIES, the correctness review's CORR-9C2-2); else 0. */
  private async readsUnder(p: string): Promise<number> {
    if (await this.oldWayUnder(p)) return LEGACY_MAX * COPIES;
    let q: string;
    try { q = path(p); } catch { return 0; }
    const top: Entry | undefined = await inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).get(q));
    return top && needsHash(top) ? (top.size ?? 0) * COPIES : 0;
  }
  /** Whether `p` or anything under it is a data file whose bytes are still kept the old way. */
  private async oldWayUnder(p: string): Promise<boolean> {
    let q: string;
    try { q = path(p); } catch { return false; }
    const old = (e: Entry) => e.kind === "file" && !e.migrated && !e.unmoved && e.ref !== null;
    const top = await inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).get(q));
    if (!top) return false;
    if (top.kind !== "folder") return old(top);
    // (a page of rows at a time, never the subtree whole: a folder may hold 100,000 (D11))
    let after = q + "/";
    for (let first = true; ; first = false) {
      const page = (await inTx(this.ws, "entries", "readonly", (tx) => req(tx.objectStore("entries").getAll(IDBKeyRange.bound(after, q + "0", !first, true), D11.page)))) as Entry[];
      if (page.some(old)) return true;
      if (page.length < D11.page) return false;
      after = page[page.length - 1].path;
    }
  }

  /** `f` holding the workspace's lock: one change at a time in all of this
   * browser's tabs.  Without Web Locks there is no such lock, and changes
   * that span the two databases could interleave and undo each other's
   * bytes, so none are made (CORR-4A0-5): a WorkspaceError("storage").
   * With `signal`: aborted before the lock is held, `f` never runs, now or
   * later, and this rejects (an AbortError); once held, it runs to its end
   * (the hardening review's LIMIT-59D-1).
   * `made`: `f` only notes what is written already, so it isn't asked whether another account came in since. */
  async locked<T>(f: () => Promise<T>, signal?: AbortSignal, how: { internal?: boolean; publish?: boolean; ifAvailable?: boolean; quiet?: boolean; collect?: number[]; made?: boolean } = {}): Promise<T> {
    const locks = (globalThis.navigator as any)?.locks;
    if (!locks || typeof locks.request !== "function") throw new WorkspaceError("storage", "this browser has no Web Locks, which changes to the workspace need: nothing was changed");
    this.open();
    if (!how.internal) { this.unquarantined(); if (!how.made) this.own(); }
    const g = async () => {
      this.open();
      if (!how.internal) {
        this.unquarantined();
        await this.sameIdentity(true);
        if (!how.made) this.own();
      }
      // (a call's collector (task #14), installed only once the lock is held and cleared before it is released: the
      // lock is exclusive across tabs, and every op-logging transaction runs under it, so what tell() is given
      // meanwhile is this call's alone (delta 1 r2, D2))
      const prev = this.sink;
      this.sink = how.collect ?? null;
      let out: T;
      try {
        out = await f();
      } finally {
        this.sink = prev;
      }
      // (the witness brought up to the commit, in the same hold: design/workspace-durability.md A.1)
      // (`quiet`: a long series of changes (a large move's view, D11) publishes once at its end, not each time)
      if ((!how.internal && !how.quiet) || how.publish) await this.publish().catch(() => {});
      return out;
    };
    // (ifAvailable: run only if the lock is free now; else nothing runs, and this resolves to undefined)
    if (how.ifAvailable) return locks.request(LOCK, { ifAvailable: true }, (lock: unknown) => (lock ? g() : undefined));
    // (one the browser doesn't pass on when the page that held it is gone: lock-watch.ts)
    const held = watchLock(locks, LOCK), had = () => { held(); return g(); };
    try { return await (signal ? locks.request(LOCK, { signal }, had) : locks.request(LOCK, had)); } finally { held(); }
  }
  // (quarantined: every change refused until the person decides, A.3)
  private unquarantined() {
    if (this.quarantined) throw new WorkspaceError("quarantined", `this browser's copy of your workspace was lost or is missing changes (${(this.durability as any).why}): nothing can be changed until you decide what to do`);
  }
  // (a tab opened before a reset elsewhere: its workspace is no longer this one, by id or generation, A.1)
  private async sameIdentity(quarantineToo = false) {
    const { identity: id, kept, resetting, of } = await this.metaState();
    this.filesOf ??= of;
    if (id && (id.workspace !== this.identity.workspace || id.generation !== this.identity.generation)) {
      this.closedElsewhere();
      throw new WorkspaceError("storage", "this workspace was reset in another tab: reload this page to use it");
    }
    // (a reset under way in another tab, stopped part way: nothing written until an open finishes it)
    if (quarantineToo && resetting) throw new WorkspaceError("quarantined", "this workspace is being reset: reload this page");
    // (quarantined by another tab since this one opened: refused from now on, the correctness review's probe on 2a4e53a8)
    if (quarantineToo && kept) {
      this.adoptQuarantine(kept);
      this.unquarantined();
    }
  }

  /** `admit` asked about `p` (AdmitCheck), read in `tx`: the entry there, and the folders above it that are there. */
  private async admitIn(tx: IDBTransaction, admit: (c: AdmitCheck) => void, op: AdmitOp, role: AdmitCheck["role"], p: string): Promise<Entry | undefined> {
    const ev = await entriesOf(tx), chain: Entry[] = [];
    for (const f of foldersAbove(p)) {
      const e = await ev.get(f);
      if (!e) break;
      chain.push(e);
    }
    const entry = await ev.get(p);
    // (in /Branches, with meta in the transaction: the branch's root there now and its record, in the same read)
    let branch: BranchAt | undefined;
    if (p !== BRANCHES && within(p, BRANCHES) && tx.objectStoreNames.contains("meta")) {
      const rootPath = BRANCHES + "/" + p.slice(BRANCHES.length + 1).split("/")[0];
      const root = rootPath === p ? entry : chain.find((e) => e.path === rootPath);
      const record = root?.fid ? ((await req(tx.objectStore("meta").get(BRANCH_KEY + root.fid))) as BranchRecord | undefined) : undefined;
      branch = { ...(root ? { root: { path: root.path, kind: root.kind, fid: root.fid } } : {}), ...(record ? { record } : {}) };
    }
    admit({ op, role, path: p, entry, chain, ...(branch ? { branch } : {}) });
    return entry;
  }
  /** admitIn in a read of its own: for a verb holding the lock, before it changes anything. */
  private admitAt(admit: ((c: AdmitCheck) => void) | undefined, op: AdmitOp, role: AdmitCheck["role"], p: string): Promise<Entry | undefined> | undefined {
    return admit && inTx(this.ws, within(p, BRANCHES) ? ["entries", "meta"] : "entries", "readonly", (tx) => this.admitIn(tx, admit, op, role, p));
  }

  async mustStat(p: string): Promise<Entry> {
    const e = await this.stat(p);
    if (!e) throw new WorkspaceError("missing", `${path(p)} isn't in this workspace`);
    return e;
  }

  /** The board journal's record of the board `ref` (its document, its revision and its
   * envelope; web/board/journal.ts BoardRecordStore.loadRecord), or null: read under no lock, as a load reads. */
  async journalRecord(ref: string): Promise<any> {
    this.open();
    const r: BoardRecord | undefined = await inTx(this.ws, "boards", "readonly", (tx) => req(tx.objectStore("boards").get(ref)));
    return r ? boardRecordOf(r) : null;
  }
  /** The board `ref`'s row's provenance (BoardProvenance), or null: what the board journal's load bridge orders a
   * pending copy by, read after the store's load settled the row (its rev then checked against the settled one). */
  async boardProvenance(ref: string): Promise<BoardProvenance | null> {
    this.open();
    const r: BoardRecord | undefined = await inTx(this.ws, "boards", "readonly", (tx) => req(tx.objectStore("boards").get(ref)));
    return r ? { rev: r.rev, ...(r.tag ? { tag: r.tag } : {}), ...(hasEnvelope(r) && Number.isSafeInteger(r.stampOf) && r.stampOf === r.rev - 1 ? { stampOf: r.stampOf } : {}) } : null;
  }

  /** An entry's contents: a notebook's record, a board's record, a data file's bytes; undefined if not there. */
  async contents(e: Entry): Promise<any> {
    // (whatever is kept under its id isn't what the entry stands for)
    if (e.remote && e.cloud) return undefined;
    if (e.kind === "notebook") return this.mainTx("notebooks", "readonly", (st) => st.get(e.ref!));
    if (e.kind === "board") return inTx(this.ws, "boards", "readonly", (tx) => req(tx.objectStore("boards").get(e.ref!)));
    if (e.kind === "file") {
      // (listed from the server, its bytes not fetched yet: not here)
      if (e.remote) return undefined;
      // (a missing blob reads as not here, as a missing fileBytes row does)
      if (e.blob !== undefined) return inTx(this.ws, "blobs", "readonly", (tx) => readBlob(tx, e.blob!)).catch((x) => { if (x instanceof BlobError) return undefined; throw x; });
      if (e.migrated) return inTx(this.ws, "fileBytes", "readonly", (tx) => req(tx.objectStore("fileBytes").get(e.fid!)));
      const old = await this.legacyBytes(e);
      if (old !== undefined) return old;
      // (moved meanwhile by another tab, its old copy deleted: read where it is now; a file is never
      // unreadable because it is being moved)
      const now = await this.stat(e.path);
      if (now?.blob !== undefined && now.fid !== undefined && (e.fid === undefined || now.fid === e.fid)) return this.contents(now);
      if (now?.migrated && now.fid !== undefined && (e.fid === undefined || now.fid === e.fid)) return inTx(this.ws, "fileBytes", "readonly", (tx) => req(tx.objectStore("fileBytes").get(now.fid!)));
      return undefined;
    }
    return undefined;
  }
  /** What lists a file of My files without its contents, and puts them in or takes them out (contents.ts). */
  cloudFiles(): Promise<typeof import("./contents.ts")> { return import("./contents.ts"); }
  /** A data file's bytes where they were kept before fileBytes: "sagebrush"/files, or in Trash, trash. */
  private async legacyBytes(e: Entry): Promise<Uint8Array | undefined> {
    // (a row a large move hasn't rewritten yet: its bytes at its physical key, D11 r3 §4)
    e = physicalOf(e);
    if (e.ref === null) return undefined;
    if (e.trashed || within(e.path, TRASH)) return inTx(this.ws, "trash", "readonly", (tx) => req(tx.objectStore("trash").get(e.ref!)));
    if (!this.main) return undefined;
    return this.mainTx("files", "readonly", (st) => st.get(e.ref!));
  }

  /** An entry made before it would have had them given its identities (the migrator, holding the lock): a
   * folder its fid, any entry its nkey; only if it is still that entry (its path, kind and when it was
   * made).  True if anything was given. */
  async fillIdentity(e: Pick<Entry, "path" | "kind" | "created">): Promise<boolean> {
    return inTx(this.ws, "entries", "readwrite", async (tx) => {
      await fenceCheck(tx, [e.path]);
      const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
      if (!cur || cur.kind !== e.kind || cur.created !== e.created) return false;
      const fid = cur.kind === "folder" && !cur.fid, nk = cur.nkey !== nkeyOf(cur.path);
      const n: Entry = { ...cur, ...(fid ? { fid: hex(8) } : {}), nkey: nkeyOf(cur.path) };
      // (its identity as the index byIdent's key: design/sync-client.md §3a)
      const ident = identOf(n);
      if (!fid && !nk && n.ident === ident) return false;
      if (ident) n.ident = ident;
      st.put(n);
      return true;
    });
  }

  /** Its SHA-256 kept (fillHash), holding the lock (and, taken before it, a reservation of its size ×
   * COPIES: its bytes are read whole, and hashing copies them): read from fileBytes, hashed, then put on its
   * entry only if it is still the file read (path, fid, revision) with no hash yet, its size set from the
   * bytes.  The reservation trusts the entry's size: this API writes the true one with the bytes, in the same
   * transaction; a record changed by other means is outside that (its bytes are read and hashed all the
   * same, past the reservation, once, and its size corrected; the hardening review).  Returns whether it was. */
  async fillHash(e: Entry): Promise<boolean> {
    if (!needsHash(e)) return false;
    const bytes: Uint8Array | undefined = await inTx(this.ws, "fileBytes", "readonly", (tx) => req(tx.objectStore("fileBytes").get(e.fid!)));
    if (bytes === undefined) return false;
    const sha256 = await bytesHash(bytes);
    return inTx(this.ws, "entries", "readwrite", async (tx) => {
      await fenceCheck(tx, [e.path]);
      const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
      if (!cur || !needsHash(cur) || cur.fid !== e.fid || (cur.rev ?? 0) !== (e.rev ?? 0)) return false;
      st.put({ ...cur, sha256, size: bytes.byteLength });
      return true;
    });
  }

  /** A data file's bytes moved into fileBytes (design/capabilities.md §2b),
   * holding the lock (and, taken before it, a reservation of LEGACY_MAX ×
   * COPIES: a value kept the old way has no size until it is read,
   * LIMIT-CAP1A-1).  Read where they are; then in one transaction of the
   * workspace's database, put under the file's fid, its entry marked
   * `migrated` with the size and SHA-256 of the bytes read (the index's
   * size corrected by them), and the old copy marked stale (its size and
   * SHA-256), only if the entry is still the one read (path, ref, fid,
   * revision).  Then the old copy deleted if it is still those bytes
   * (dropStale).  Bytes larger than `max` aren't moved: the entry says so
   * (`unmoved`), with their size, and isn't read for this again.  A file
   * whose bytes aren't there, or that changed meanwhile, is left as it is.
   * Returns the entry as it is now. */
  async migrateOne(e: Entry, max = LEGACY_MAX, token?: Release): Promise<Entry> {
    if (e.kind !== "file" || e.migrated || e.unmoved || e.ref === null) return e;
    // (its bytes read whole in a reservation: the caller's, else one of its own, readToken)
    const { t, mine } = this.readToken(token);
    try {
      return await this.migrateIn(e, max, t);
    } finally {
      if (mine) t();
    }
  }
  private async migrateIn(e: Entry, max: number, token: Release): Promise<Entry> {
    const same = (cur: Entry | undefined) => !!cur && cur.kind === "file" && !cur.migrated && cur.ref === e.ref && cur.fid === e.fid && (cur.rev ?? 0) === (e.rev ?? 0);
    const mark = async (size: number) => (await inTx(this.ws, "entries", "readwrite", async (tx) => {
      await fenceCheck(tx, [e.path]);
      const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
      if (!same(cur)) return cur;
      const n: Entry = { ...cur!, size, unmoved: "too large to move" };
      st.put(n);
      return n;
    })) ?? e;
    // (its index already says it is larger than the bound: marked without reading it (the hardening review). Only an
    // index that says less than the bytes are costs a read past the reservation, once: IndexedDB gives no
    // value's length without materializing it, so that case can't be found any earlier)
    if (typeof e.size === "number" && Number.isFinite(e.size) && e.size > max) return mark(e.size);
    let old = await this.legacyBytes(e);
    if (old === undefined) return e;
    if (old.byteLength > max) return mark(old.byteLength);
    const fid = e.fid ?? hex(8), sha256 = await bytesHash(old);
    const where = e.trashed || within(e.path, TRASH) ? "trash" : "files", key = e.ref as string, got = old;
    const now: Entry | undefined = await inTx(this.ws, ["entries", "fileBytes", "meta"], "readwrite", async (tx) => {
      await fenceCheck(tx, [e.path]);
      const st = tx.objectStore("entries"), cur: Entry | undefined = await req(st.get(e.path));
      if (!same(cur)) return cur;
      tx.objectStore("fileBytes").put(got, fid);
      tx.objectStore("meta").put({ fid, size: got.byteLength, sha256 } satisfies StaleMark, staleKey(where, key));
      const n: Entry = { ...cur!, fid, ident: fid, migrated: true, size: got.byteLength, sha256 };
      delete n.missing;
      st.put(n);
      return n;
    });
    if (now?.migrated && now.fid === fid) {
      const box = { bytes: old };
      old = undefined;
      await this.dropStale(where, key, box, token).catch(() => {});
    }
    return now ?? e;
  }
  /** (tests: awaited between a stale copy's comparison and its deletion) */
  beforeStaleDelete: (() => Promise<void> | void) | null = null;
  /** An old copy left by migrateOne (hold the lock, and a reservation of
   * LEGACY_MAX × COPIES: its bytes are read): deleted only if its bytes are
   * still the ones moved, the last comparison made in the deletion's own
   * transaction, so a page still running the code from before can't have
   * written there in between (CORR-F81-1).  Bytes written there since are
   * kept, as "<name> (from an older tab)" beside where they are; then the
   * mark goes.  `moved`: the bytes just moved, if the caller has them. */
  async dropStale(where: "files" | "trash", key: string, moved?: { bytes?: Uint8Array }, token?: Release) {
    // (its bytes read whole in a reservation: the caller's, else one of its own, readToken)
    const { t, mine } = this.readToken(token);
    try {
      return await this.dropStaleIn(where, key, moved, t);
    } finally {
      if (mine) t();
    }
  }
  private async dropStaleIn(where: "files" | "trash", key: string, moved: { bytes?: Uint8Array } | undefined, token: Release) {
    const mk = staleKey(where, key);
    const forget = () => inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").delete(mk); });
    // (one pair of copies at a time (the correctness review): the bytes this round compares, and those read when they differ;
    // each round's are let go before the next, and an older tab's bytes kept as a file of their own (keepOld)
    // don't recurse here; past STALE_ROUNDS the mark stays for the next cleanup pass)
    // (the bytes moved, taken out of the caller's box: the caller keeps no other reference to them)
    let seen = moved?.bytes;
    if (moved) moved.bytes = undefined;
    for (let round = 0; round < STALE_ROUNDS; round++) {
      const mark = (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").get(mk)))) as StaleMark | undefined;
      if (mark === undefined) return;
      // (ownership first (the correctness review's CORR-1F3-1): a key an entry already names as its bytes, not moved (an adoption
      // that committed unmoved before its mark could be dropped, say), is that file's: the mark dropped, nothing
      // read, adopted or deleted.  The entry and the mark are in different databases, so this order, under the
      // lock, is what makes a replay do nothing twice)
      if (await this.storageOf(key)) return forget();
      if (!seen) {
        const cur = await this.readOld(where, key);
        if (cur === undefined) return forget();
        if (typeof mark !== "object" || cur.byteLength !== mark.size || (await bytesHash(cur)) !== mark.sha256) {
          if ((await this.keepOld(where, key, cur, token)) !== "moved") return;
          seen = cur;
          continue;
        }
        seen = cur;
      }
      await this.beforeStaleDelete?.();
      // (never the storage of a file: a key an entry still names as its bytes, not moved (one adopted unmoved,
      // or not yet moved), is never deleted, its mark dropped; we hold the lock, so no entry changes meanwhile
      // (the correctness review's CORR-AC1-2))
      if (await this.storageOf(key)) return forget();
      const still = seen;
      const gone = await this.oldTx(where, "readwrite", async (st) => {
        const v = await req(st.get(key));
        if (v === undefined) return true;
        if (!sameBytes(bytesOf(v), still)) return false;
        st.delete(key);
        return true;
      });
      if (gone) return forget();
      seen = undefined;
      const cur = await this.readOld(where, key);
      if (cur === undefined) return forget();
      // (deleted only after a move of exactly these bytes: kept unmoved, the key is that file's storage now)
      if ((await this.keepOld(where, key, cur, token)) !== "moved") return;
      seen = cur;
    }
  }
  /** Whether an entry names `key` as where its bytes are (a data file not moved: kept the old way, or unmoved). */
  private async storageOf(key: string): Promise<boolean> {
    const naming: Entry[] = await inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).byRef("file", key));
    return naming.some((e) => !e.migrated);
  }
  // (bytes written at a stale key since the move: a file of their own, its mark dropped with its entry; in
  // trash (where no page writes) the mark alone goes, and reconcile recovers them to /Recovered)
  /** Bytes kept the old way ("sagebrush"/files, under `key`) that no entry names, adopted as a data file of
   * their own (reconcile's, through migrate: OldBytes), with their SHA-256, so that the adopt's op carries it
   * (never a data file's op without its hash: the correctness review's CORR-9C2-2).  Their size isn't known until they are
   * read, so first LEGACY_MAX × COPIES is reserved, before the lock (LIMIT-CAP1A-1, as the migrator does);
   * then, holding it: still there, still nobody's (`a.kind` "free": no entry names the key; "older": a moved
   * file's key, written since by an older tab, and no entry of its own yet), not a moved file's marked old copy:
   * read, hashed, adopted at `folder`/`base``ext` (or the first free name).  Larger than LEGACY_MAX: adopted
   * marked unmoved, as the migrator marks one, so they aren't read for that again.  Returns the entry, or
   * undefined when they were gone or someone's meanwhile. */
  async adoptOld(a: OldBytes): Promise<Entry | undefined> {
    if (!this.main) return undefined;
    const release = await reserve(LEGACY_MAX * COPIES);
    const token = release;
    try {
      return await this.locked(async () => {
        if ((await this.staleCopies(Infinity)).some(([w, k]) => w === "files" && k === a.key)) return undefined;
        const naming: Entry[] = await inTx(this.ws, "entries", "readonly", async (tx) => (await entriesOf(tx)).byRef("file", a.key));
        const mine = naming.filter((e) => !e.migrated && !e.trashed && !within(e.path, TRASH));
        if (a.kind === "free" ? naming.length > 0 : mine.length > 0 || !naming.some((e) => e.migrated)) return undefined;
        const box = { bytes: await this.readOld("files", a.key) };
        if (box.bytes === undefined) return undefined;
        return this.adopt(a.folder, a.base, a.ext, { kind: "file", ref: a.key, rev: 0 }, { bytes: box, token });
      });
    } finally {
      release();
    }
  }
  /** Returns what happened (the correctness review's CORR-AC1-2): "moved", adopted and moved beside the index, its own mark
   * replacing this one (dropStale's next round compares and deletes the old copy); "unmoved", adopted but too
   * large to move, so the old key is that file's storage now, never to be deleted (the mark dropped); "dropped",
   * the mark dropped, nothing kept (Trash's, recovered by reconcile; or a key that isn't a path). */
  private async keepOld(where: "files" | "trash", key: string, bytes: Uint8Array, token: Release): Promise<"moved" | "unmoved" | "dropped"> {
    const mk = staleKey(where, key);
    const forget = () => inTx(this.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").delete(mk); });
    if (where === "trash" || !isPath(key)) {
      await forget();
      return "dropped";
    }
    const [base, ext] = splitExt(nameOf(key));
    // (moved as it is adopted: its own mark replaces this one, in the adopt's transaction; its old copy is
    // dropStale's next round, not a call from the adopt)
    const e = await this.adopt(parentOf(key), base + " (from an older tab)", ext, { kind: "file", ref: key, rev: 0 }, { bytes: { bytes }, token, leaveOld: true });
    if (e.migrated) return "moved";
    await forget();
    return "unmoved";
  }
  private async readOld(where: "files" | "trash", key: string): Promise<Uint8Array | undefined> {
    return this.oldTx(where, "readonly", (st) => req(st.get(key))) as Promise<Uint8Array | undefined>;
  }
  private async oldTx<T>(where: "files" | "trash", mode: IDBTransactionMode, f: (st: IDBObjectStore) => Promise<T>): Promise<T> {
    if (where === "trash") return inTx(this.ws, "trash", mode, (tx) => f(tx.objectStore("trash")));
    if (!this.main) throw new WorkspaceError("storage", "this browser has no storage for files");
    return inTx(this.main, "files", mode, (tx) => f(tx.objectStore("files")));
  }
  /** Old copies not yet deleted (at most `n`): [where, key]. */
  async staleCopies(n = 100, after?: string): Promise<["files" | "trash", string][]> {
    // (`after`: only marks after that one (a mark's "where:key"), in key order: a cleanup's cursor)
    const range = after ? IDBKeyRange.bound(STALE + after, STALE + "\uffff", true) : IDBKeyRange.bound(STALE, STALE + "\uffff");
    const keys = (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").getAllKeys(range, Number.isFinite(n) ? n : undefined)))) as string[];
    return keys.map((k) => { const rest = k.slice(STALE.length), i = rest.indexOf(":"); return [rest.slice(0, i) as "files" | "trash", rest.slice(i + 1)]; });
  }
  /** Whether `key` in "sagebrush"/files (or trash) is a migrated file's old copy, not yet deleted. */
  async isStale(where: "files" | "trash", key: string): Promise<boolean> {
    return (await inTx(this.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").getKey(staleKey(where, key))))) !== undefined;
  }

  /** Every data file not in Trash, with its bytes (where they are): what a notebook's interpreter is given when it starts. */
  async dataFiles(folders?: string[]): Promise<[string, Uint8Array][]> {
    const entries = await this.list("/", { recursive: true });
    if (folders) for (const e of entries) if (e.kind === "folder") folders.push(e.path);
    return this.readDataFiles(entries.filter((e) => e.kind === "file"));
  }

  /** Read the files of a listing together (also used in chunks for a folder move). */
  async readDataFiles(all: Entry[]): Promise<[string, Uint8Array][]> {
    // (the bytes kept beside the index read in one transaction, not one each: what a kernel's start waits for;
    // any other, or all of them if that transaction fails, read one at a time as before)
    const kept = all.filter((e) => e.blob === undefined && e.migrated && !e.remote && e.fid !== undefined);
    const got = new Map<Entry, unknown>();
    // (files kept in blobs, likewise in one transaction, each blob read once however many files name it; a missing
    // one is left out, as a missing fileBytes row is)
    const byBlob = all.filter((e) => e.blob !== undefined && !e.remote);
    if (byBlob.length) {
      const shas = [...new Set(byBlob.map((e) => e.blob!))];
      const read = await inTx(this.ws, "blobs", "readonly", (tx) => Promise.all(shas.map((sha) => readBlob(tx, sha).catch((x) => { if (x instanceof BlobError) return undefined; throw x; })))).catch(() => null);
      if (read) {
        const bytes = new Map(shas.map((sha, i) => [sha, read[i]]));
        for (const e of byBlob) got.set(e, bytes.get(e.blob!));
      }
    }
    if (kept.length) {
      const read = await inTx(this.ws, "fileBytes", "readonly", (tx) => {
        const st = tx.objectStore("fileBytes");
        return Promise.all(kept.map((e) => req(st.get(e.fid!))));
      }).catch(() => null);
      if (read) kept.forEach((e, i) => got.set(e, read[i]));
    }
    const out: [string, Uint8Array][] = [];
    for (const e of all) {
      const b = got.has(e) ? got.get(e) : await this.contents(e).catch(() => undefined);
      if (b !== undefined) out.push([e.path, b as Uint8Array]);
    }
    return out;
  }

  /** A notebook's record deleted, with its history token (notebook/stores.js deleteNotebookRecord), or a
   * WorkspaceError("storage") where there is no notebooks' database, as mainTx. */
  deleteNotebook(id: string): Promise<void> {
    if (!this.main) throw new WorkspaceError("storage", "this browser has no storage for notebooks and files");
    return deleteNotebookRecord(this.main, id);
  }

  /** One request on "sagebrush" (notebooks, files), or a WorkspaceError("storage") where there is none. */
  async mainTx<T>(store: string, mode: IDBTransactionMode, f: (st: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    if (!this.main) throw new WorkspaceError("storage", "this browser has no storage for notebooks and files");
    return inTx(this.main, store, mode, (tx) => req(f(tx.objectStore(store))));
  }

  checkBoard(doc: unknown) {
    if (!isBoard(doc)) throw new WorkspaceError("invalid", "not a board");
    if (JSON.stringify(doc).length > this.limits.maxBoardBytes) throw new WorkspaceError("limit", `a board is at most ${this.limits.maxBoardBytes} characters of JSON`);
  }

  /** What make() saves for a new notebook at `q`, `ref` its identity: its document, and the journal's word with it. */
  private async firstRecord(q: string, content: unknown, mode: string | undefined, ref: string): Promise<{ doc: any; journal?: { keep: true; hash: string; unjournaled: true } }> {
    // (made as Jupyter's nbformat, as agents do: its cells made Sagebrush's, its mode its kernel's)
    const given = nbDoc(content ?? {}) as any;
    if (typeof given !== "object" || (given.cells !== undefined && !Array.isArray(given.cells))) throw new WorkspaceError("invalid", "a notebook is {cells: [...]}");
    const { id: _i, rev: _r, updated: _u, baseRev: _b, ...doc } = given;
    // (with the journal active (the notebooks' fence says "journal": plan-sync-slice2-client r4 §1a), the record is
    // written as the journal's own store leaves a save whose T1 isn't made yet: marked unjournaled, with no j, so the
    // notebook's first writer load takes it into the journal (recovery's catch-up, 2c-1d-iii §3); a plain store's
    // save is refused there, and so was every notebook made here: the Files' New, create, duplicate, an upload)
    const journaled = (await this.mainTx("notebooks", "readonly", (st) => st.get(FENCE)))?.phase === "journal";
    return {
      doc: { ...doc, cells: withCellIds(ref, doc.cells ?? []), mode: mode ?? doc.mode ?? kernelMode(doc) ?? "python", name: splitExt(nameOf(q))[0], id: ref },
      ...(journaled ? { journal: { keep: true, hash: "", unjournaled: true } } : {}),
    };
  }
  /** The bytes of JSON that a branch's copy at `dest` of the notebook `content` (`mode`, its entry's) will be, before
   * it is made: its own identity, name and first revision in it, as make() writes them. */
  private async copyLength(dest: string, content: any, mode?: string): Promise<number> {
    const ref = newIdent("notebook"), { doc, journal } = await this.firstRecord(dest, branchCopy("notebook", content).content, content?.mode ?? mode, ref);
    return new TextEncoder().encode(JSON.stringify(nextRecord(undefined, doc, ref, journal ? { journal } : {}))).length;
  }

  /** The record of the new notebook `ref`, of the entry at `q`, with this document: the language it is in. Holding the lock. */
  async keepNotebook(ref: string, q: string, content: unknown, mode?: string): Promise<string> {
    if (!this.main) throw new WorkspaceError("storage", "this browser has no storage for notebooks");
    const first = await this.firstRecord(q, content, mode, ref);
    const out = await this.nbStore(ref, !!first.journal).save(first.doc, { lockHeld: true, ...(first.journal ? { journal: first.journal } : {}) });
    if (typeof out === "string") { this.own(); throw new WorkspaceError("storage", out); }
    return first.doc.mode;
  }

  /** The contents written, then the entry; the contents taken back if the entry can't be. */
  /** `gate` (the host's: a branch copy's checks, copyForBranch): asked inside the entry's own transaction, before
   * the entry's writes: its reads, then the synchronous check it returns, called as the transaction's last act, after
   * every write and wait (if it throws, nothing is kept: the transaction aborted, the folders above with it, the
   * contents taken back). */
  async make(q: string, kind: Exclude<Kind, "folder">, content: unknown, mode?: string, origin?: string, made?: Entry["made"], gate?: (tx: IDBTransaction) => Promise<() => void>, ident?: string, code = false): Promise<Entry> {
    if (await this.stat(q)) throw new WorkspaceError("exists", `${q} is there already`);
    if (ident !== undefined && (await inTx(this.ws, "entries", "readonly", (tx) => req(tx.objectStore("entries").index("byIdent").getKey(ident)))) !== undefined) throw new WorkspaceError("storage", "that identity is another file's");
    const t = this.now(), synced = ident !== undefined;
    let ref: string, size: number | undefined, undo: () => Promise<unknown>, fileBytes: Uint8Array | undefined, sha256: string | undefined;
    if (kind === "notebook") {
      ref = ident ?? newIdent(kind);
      mode = await this.keepNotebook(ref, q, content, mode);
      undo = () => this.deleteNotebook(ref);
    } else if (kind === "board") {
      const doc = content ?? { title: splitExt(nameOf(q))[0], ...(mode && mode !== "python" ? { mode } : {}), nodes: [] };
      this.checkBoard(doc);
      mode = mode ?? (doc as any).mode ?? "python";
      ref = await inTx(this.ws, withBoard(), "readwrite", async (tx) => {
        const st = tx.objectStore("boards");
        for (;;) {
          const id = ident ?? newIdent(kind);
          if ((await req(st.getKey(id))) !== undefined) { if (ident !== undefined) throw new WorkspaceError("storage", "that identity is another board's"); }
          else {
            await boardRowWrite(tx, id, { id, doc, rev: FIRST_REV, updated: t, ...(origin ? { origin } : {}) } satisfies BoardRecord, 1, true);
            return id;
          }
        }
      });
      undo = () => inTx(this.ws, withBoard(), "readwrite", async (tx) => boardRowWrite(tx, ref, null, 0));
    } else {
      const b = bytesOf(content ?? new Uint8Array(0));
      if (b.length > this.limits.maxFileBytes) throw new WorkspaceError("limit", `a file is at most ${this.limits.maxFileBytes} bytes`);
      // (bytes kept at that path the old way, with no entry, are someone's: not hidden by a new file there
      // (reconcile lists them), unless they are a migrated file's old copy)
      if (this.main && (await this.mainTx("files", "readonly", (st) => st.getKey(q))) !== undefined && !(await this.isStale("files", q))) throw new WorkspaceError("exists", `${q} is there already (as a file not yet listed)`);
      ref = q;
      size = b.length;
      fileBytes = b;
      sha256 = await bytesHash(b);
      undo = async () => {};
    }
    const ops: Op[] = [];
    try {
      const fid = kind === "file" ? ident ?? newIdent(kind) : undefined;
      const entry = await inTx(this.ws, withSync("entries", "ops", ...(fileBytes ? ["fileBytes"] : [])), "readwrite", async (tx) => {
        await fenceCheck(tx, [q]);
        const st = tx.objectStore("entries");
        if ((await req(st.getKey(q))) !== undefined) throw new WorkspaceError("exists", `${q} is there already`);
        await this.folders(tx, parentOf(q), ops);
        await this.lookalike(st, q);
        await this.room(st, q);
        // (the host's gate: its reads now; its synchronous final check the callback's last act, below)
        const last = gate ? await gate(tx) : null;
        // (a data file's bytes with its entry, in this one transaction)
        if (fileBytes) tx.objectStore("fileBytes").put(fileBytes, fid!);
        const e: Entry = { path: q, kind, ref, created: t, updated: t, ...(mode ? { mode } : {}), ...(kind === "file" ? { size, rev: 0, fid, migrated: true, ...(sha256 ? { sha256, ...(code ? { code: sha256 } : {}) } : {}) } : {}), ...(origin ? { origin } : {}), ...(kind !== "file" && made ? { made } : {}), nkey: nkeyOf(q) };
        const ident = identOf(e);
        if (ident) e.ident = ident;
        st.put(e);
        await this.log(tx, ops, { op: "create", path: q, kind }, e, undefined, undefined, kind === "file");
        if (!synced) this.noteMaker(tx, e); // (one a sync makes is its own to say)
        // (after every wait of this transaction, nothing after it: if it throws, all of it is aborted; tests revoke just
        //  before it, after the writes and waits)
        if (last) BRANCH_HOOK.atCheck?.("copy-late");
        last?.();
        return e;
      });
      this.tell({ ops });
      return entry;
    } catch (e) {
      await undo().catch(() => {});
      throw e;
    }
  }

  /** An entry for contents that are already kept (migration, reconcile):
   * at `base + ext` in `folder`, or the first free `base (2) + ext`, …
   * Hold the lock (locked()) around it. */
  /** `also.bytes`: a data file's bytes as the caller read them (its reservation held), else read here
   * (readToken).  A data file adopted from bytes kept the old way is moved as it is adopted (the correctness review's
   * CORR-12E-1; the coordinator's decision): the bytes read (a snapshot: what IndexedDB gave), hashed, put in
   * fileBytes under its fid in the same transaction as its entry, marked migrated, and its op, with the old
   * copy marked stale (its size and hash) there too, as migrateOne does.  So the entry, its bytes and its op's
   * hash and `after` all name the same bytes, whatever an older tab writes at the old key meanwhile.  Then the
   * old copy goes as the migrator's does (dropStale): deleted if it is still those bytes, else (an older tab
   * wrote there since the read) kept as a file of its own, adopted in turn with its own hash.  Bytes larger than
   * LEGACY_MAX aren't moved: adopted marked unmoved, with their hash, as the migrator marks one (larger than
   * the 200 MiB file limit, so never synced).  Never a data file's op without its hash (CORR-9C2-2). */
  async adopt(folder: string, base: string, ext: string, fields: Omit<Entry, "path" | "created" | "updated"> & { created?: number; updated?: number }, also: { at?: string; board?: PlainBoardRecord; meta?: [string, unknown][]; dropMeta?: string[]; dropTrash?: string[]; bytes?: { bytes?: Uint8Array }; token?: Release; leaveOld?: boolean } = {}): Promise<Entry> {
    // (with the entry, in its transaction: a board's record, records put in
    // or dropped from meta, bytes dropped from trash; all of it, or none)
    const ops: Op[] = [];
    let move: { bytes: Uint8Array; where: "files" | "trash"; key: string; mark: StaleMark } | null = null, release: (() => void) | null = null, token: Release | undefined;
    try {
      if (fields.kind === "file" && fields.ref !== null && !fields.migrated) {
        // (bytes given, in the caller's box (taken out of it: the caller keeps no reference), were read under the
        // caller's reservation, held until it is done with them and with the old copy: said loudly if not, so no
        // future caller reads bytes whole outside one (the hardening review's LIMIT-6B7-1))
        let bytes = also.bytes?.bytes;
        if (also.bytes) also.bytes.bytes = undefined;
        // (bytes given: read in the caller's reservation, which it names (its token: the hardening review), not merely one
        // the page holds; else read here, in the caller's or one of this adopt's own (readToken))
        if (bytes && !(also.token?.live() && also.token.n >= LEGACY_MAX * COPIES)) throw new Error("workspace: adopt given bytes without the live reservation of LEGACY_MAX × COPIES they were read in");
        const got = this.readToken(also.token);
        token = got.t;
        if (got.mine) release = got.t;
        if (!bytes) {
          bytes = await this.readOld(fields.trashed ? "trash" : "files", fields.ref!);
          if (bytes === undefined) throw new WorkspaceError("missing", `the bytes of ${fields.ref} are not in this browser`);
        }
        const sha256 = await bytesHash(bytes);
        const where = fields.trashed ? "trash" : "files";
        if (bytes.byteLength > LEGACY_MAX) fields = { ...fields, sha256, size: bytes.byteLength, unmoved: "too large to move" };
        else {
          const fid = fields.fid ?? hex(8);
          fields = { ...fields, fid, migrated: true, size: bytes.byteLength, sha256 };
          move = { bytes, where, key: fields.ref!, mark: { fid, size: bytes.byteLength, sha256 } };
        }
        bytes = undefined;
      } else if (fields.kind === "file" && !fields.sha256) throw new WorkspaceError("invalid", "a data file is adopted with its SHA-256 (design/sync-client.md §3)");
      const stores = ["entries", "ops", ...(also.board ? ["boards", ...HIST_STORES] : []), ...(also.meta?.length || also.dropMeta?.length || move ? ["meta"] : []), ...(also.dropTrash?.length ? ["trash"] : []), ...(move ? ["fileBytes"] : [])];
      const entry = await inTx(this.ws, withSync(...stores), "readwrite", async (tx) => {
        const ev = await fenceCheck(tx, [folder]);
        const st = tx.objectStore("entries");
        const taken = new Set(ev.active ? (await ev.list(folder)).map((x) => x.path) : ((await req(st.getAllKeys(subtree(folder)))) as string[]));
        const p = also.at ?? freePath(folder, base, ext, (x) => taken.has(x));
        if (!p) throw new WorkspaceError("limit", `no free name in ${folder}`);
        await fenceCheck(tx, [p]);
        if (also.at && (await req(st.getKey(also.at))) !== undefined) throw new WorkspaceError("exists", `${also.at} is there already`);
        // (an old-style row whatever it was given: its envelope dropped)
        if (also.board) await boardRowWrite(tx, also.board.id, plainRow(also.board), also.board.rev);
        for (const [k, v] of also.meta ?? []) tx.objectStore("meta").put(v, k);
        for (const k of also.dropMeta ?? []) tx.objectStore("meta").delete(k);
        for (const k of also.dropTrash ?? []) tx.objectStore("trash").delete(k);
        // (the snapshot moved with the entry, and the old copy marked, all in this one transaction)
        if (move) {
          tx.objectStore("fileBytes").put(move.bytes, move.mark.fid);
          tx.objectStore("meta").put(move.mark, staleKey(move.where, move.key));
        }
        await this.folders(tx, parentOf(p), ops);
        await this.room(st, p);
        const t = this.now();
        const e: Entry = { created: t, updated: t, ...fields, ...(fields.kind === "file" && !fields.fid ? { fid: hex(8) } : {}), ...(fields.kind === "folder" && !fields.fid ? { fid: hex(8) } : {}), path: p, nkey: nkeyOf(p) };
        const ident = identOf(e);
        if (ident) e.ident = ident;
        st.put(e);
        await this.log(tx, ops, { op: "adopt", path: p, kind: e.kind }, e, undefined, undefined, !!move);
        // (a new notebook of the notebook page's; what an older page left, or a first visit's, isn't)
        if (e.kind === "notebook" && fields.created === undefined) this.noteMaker(tx, e);
        return e;
      });
      this.tell({ ops });
      // (then the old copy, as the migrator's: deleted if it is still the bytes moved, else kept as a file of its own)
      if (move && !also.leaveOld) {
        const { where, key } = move, box = { bytes: move.bytes as Uint8Array | undefined };
        move = null;
        await this.dropStale(where, key, box, token).catch((err) => console.warn("workspace: an old copy:", err));
      }
      return entry;
    } finally {
      release?.();
    }
  }

  /** The folders `folder` and those above it, made where missing (in `tx`); a file in the way is an error. */
  async folders(tx: IDBTransaction, folder: string, ops: Op[]) {
    const st = tx.objectStore("entries");
    const names = folder === "/" ? [] : folder.slice(1).split("/");
    let at = "";
    for (const n of names) {
      at += "/" + n;
      const e: Entry | undefined = await req(st.get(at));
      if (e && e.kind !== "folder") throw new WorkspaceError("exists", `${at} is a ${e.kind}, not a folder`);
      if (!e) {
        await this.lookalike(st, at);
        // (Trash itself always: a full workspace, or top folder, can still delete)
        if (at !== TRASH) await this.room(st, at);
        const t = this.now();
        // (its own id, never reused: a folder made again is a new one, which no grant of the old names)
        const fid = hex(8), f: Entry = { path: at, kind: "folder", ref: null, created: t, updated: t, fid, ident: fid, nkey: nkeyOf(at) };
        st.put(f);
        await this.log(tx, ops, { op: "mkdir", path: at, kind: "folder" }, f);
      }
    }
  }

  /** `p` refused when a name in its folder looks the same but isn't (the same NFC form, different
   * characters: design/capabilities.md §3, CORR-CAP-3).  Names are kept exactly; this only stops a new
   * lookalike.  A name all ASCII has none, so is let through without looking at its folder. */
  async lookalike(st: IDBObjectStore, p: string) {
    // (one bounded lookup by the index: at most two keys, whatever the folder holds; every name, ASCII
    // included, as U+212A KELVIN SIGN is "K" in NFC: CORR-9A3-1, LIMIT-CAP1B-1; through the read model, D11)
    const others = (await (await entriesOf(st.transaction)).lookalikes(p, 2)).map((e) => e.path).filter((k) => k !== p);
    if (others.length) throw new WorkspaceError("exists", `"${nameOf(others[0])}" is already in ${parentOf(p)}, and looks the same as "${nameOf(p)}": choose another name`);
  }

  /** Room for one more entry, `p`: in the workspace (maxEntries) and in its
   * folder (maxFolderEntries direct entries, §6.3: LIMIT-094-1).  A folder's
   * own entries are counted only when everything under it comes near the
   * bound, so the usual case costs two counts. */
  private async room(st: IDBObjectStore, p: string) {
    // (the logical count: every entry once, staged ones too, no control row (D11 r8 N4))
    const total = await (await entriesOf(st.transaction)).count();
    if (total + 1 > this.limits.maxEntries) throw new WorkspaceError("limit", `a workspace holds at most ${this.limits.maxEntries} entries`, { workspaceFull: true });
    await this.folderRoom(st, parentOf(p), total);
  }

  private async folderRoom(st: IDBObjectStore, folder: string, total?: number) {
    const max = this.limits.maxFolderEntries;
    const ev = await entriesOf(st.transaction);
    // (while a large move is being applied, the folder's logical children counted: D11)
    if (ev.active) {
      if ((await ev.childCount(folder)) + 1 > max) throw new WorkspaceError("limit", `a folder holds at most ${max} entries: ${folder} is full`, { folderFull: folder });
      return;
    }
    const under = folder === "/" ? (total ?? (await ev.count())) : await req(st.count(subtree(folder)));
    if (under + 1 <= max) return;
    const keys = (await req(st.getAllKeys(subtree(folder)))) as string[];
    const direct = keys.filter((k) => k.indexOf("/", folder === "/" ? 1 : folder.length + 1) === -1).length;
    // (the folder named, for the old copies' notice: one that couldn't be kept for want of room here, migrator.ts)
    if (direct + 1 > max) throw new WorkspaceError("limit", `a folder holds at most ${max} entries: ${folder} is full`, { folderFull: folder });
  }

  /** The op recorded in `tx`, with its identity (design/sync-client.md §3): `now`, the entry as the op left it
   * (null: the op removed `gone`; undefined: it changed no entry), and, on a data file's write, `base`, the
   * SHA-256 it replaced.  Its parent folder read in `tx`: one lookup.  `taken`: what goes for good with `gone`, itself too. */
  private async log(tx: IDBTransaction, ops: Op[], op: Omit<Op, "t" | "device" | "by">, now?: Entry | null, gone?: Entry, base?: string, pin = false, parentHint?: string | null, taken?: Entry[]) {
    // (asked here too, in the change's own transaction: another account may have come in since the lock was had)
    this.own();
    await this.logged(tx, ops, op, now, gone, base, pin, parentHint, taken);
  }
  /** The same of a change that has been made already, in a transaction of its own that asked (a notebook's or a board's
   * contents): it is noted whoever came in since, for a refusal now would say of what is written that it isn't. */
  private async logged(tx: IDBTransaction, ops: Op[], op: Omit<Op, "t" | "device" | "by">, now?: Entry | null, gone?: Entry, base?: string, pin = false, parentHint?: string | null, taken?: Entry[]) {
    // (Trash's own folder is the workspace's, not something synced: no identity, as the root has none)
    const e = (now ?? gone)?.path === TRASH ? undefined : now ?? gone, id: Partial<Op> = {};
    // (a first visit's notebook kept off sync, and now something is done to it: from here it syncs, its create first)
    if (e?.kind === "notebook" && (op as Op).origin !== "server") await this.unkeep(tx, ops, { ...e, path: op.path });
    if (e) {
      if (e.kind === "file" || e.kind === "folder") { if (e.fid) id.fid = e.fid; }
      else if (e.ref !== null) id.ref = e.ref;
      if (now && now.kind === "file") {
        if (now.sha256) id.sha256 = now.sha256;
        if (now.size !== undefined) id.size = now.size;
        if (base) id.base = base;
      }
    }
    if (now && e) {
      const after = await this.afterOf(tx.objectStore("entries"), now, op.op, parentHint);
      if (after) {
        id.after = after;
        // (an op whose result is in a folder is one that put it there: create, adopt, mkdir, write, rename,
        // restore; one in Trash has no folder here (after.parent null), and nothing is written or made in Trash)
        if (after.parent !== null) id.parent = after.parent;
      }
    } else if (now === null && e && identOf(e)) id.after = null;
    if (now === null && (op as Op).origin !== "server") Object.assign(id, await syncView(tx, taken ?? (e ? [e] : [])));
    const rec: Op = { ...op, ...id, t: this.now(), device: this.device, by: this.actor };
    rec.seq = (await req(tx.objectStore("ops").add(rec))) as number;
    ops.push(rec);
    // (history's change token, in this transaction (web/history/tokens.ts; inert until history is turned on): the
    // identity the op changed, its op seq, and its folder ancestry after it.  An entry the migrator hasn't given an
    // identity yet is named by its path with a broken chain, which forces a repair: never a change left unrecorded)
    if (e) {
      const ident = identOf(e), at = now ? now.path : null;
      await noteToken(tx, {
        ident: ident ?? `path:${e.path}`, rev: rec.seq, kind: e.kind,
        chain: ident ? async () => chainOf(at, !!now?.trashed || (at !== null && (at === TRASH || at.startsWith(TRASH + "/"))), async (p) => (await entriesOf(tx)).get(p), parentOf) : "broken",
      });
    }
    // (sync's pending note, and a pin on new bytes, in this transaction: design/sync-client.md C2)
    await noteChange(tx, rec, pin);
  }

  /** A notebook kept off sync (sync-kept.ts) taken off that list, its `create` logged as it is at `e`: the scan then
   * sends it as it does any new notebook.  Nothing if it isn't on it.
   * One in Trash stays on it, whatever is done to it there: only a tab of an older build, which knows no such list, puts
   * one there with no `create`, so the account has nothing of it to follow. */
  private async unkeep(tx: IDBTransaction, ops: Op[], e: Entry) {
    const meta = tx.objectStore("meta"), kept = await keptIn(meta);
    if (!e.ref || !kept.includes(e.ref) || within(e.path, TRASH)) return;
    putKept(meta, kept.filter((r) => r !== e.ref));
    const { trashed: _t, ...was } = e;
    await this.logged(tx, ops, { op: "create", path: e.path, kind: e.kind }, was);
  }
  /** (sync-kept.ts) The same, for one whose contents changed. */
  async releaseKept(ref: string): Promise<void> {
    await this.locked(async () => {
      const ops: Op[] = [];
      await inTx(this.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
        const e = await (await entriesOf(tx)).byIdent(ref);
        if (e) return this.unkeep(tx, ops, e);
        const meta = tx.objectStore("meta");
        putKept(meta, (await keptIn(meta)).filter((r) => r !== ref));
      });
      this.tell({ ops });
    });
  }

  /** For sync's view (sync-view.ts, design/sync-client.md C3), in the caller's transaction (its stores include
   * entries, ops and SYNC_STORES), holding the lock: a change applied from the server, logged as `origin: "server"`,
   * so it is never sent back and notes no local intent. */
  async logServer(tx: IDBTransaction, ops: Op[], op: Omit<Op, "t" | "device" | "by" | "origin">, now?: Entry | null, gone?: Entry, parent?: string | null) {
    await this.log(tx, ops, { ...op, origin: "server" }, now, gone, undefined, false, parent);
  }

  /** What an op left of `e` (OpAfter), read in `st`'s transaction; undefined when it has no identity yet, or the folder
   * it is in has none and the op puts it there (the migrator gives them).  A write always has one: it changes no place, and
   * what a person saved goes up whether or not its folder can be named. */
  private async afterOf(st: IDBObjectStore, e: Entry, op: string, parentHint?: string | null): Promise<OpAfter | undefined> {
    const id = identOf(e);
    if (!id) return undefined;
    // (never a data file's op without its hash (the correctness review's CORR-9C2-2): every path to one has it first: create and
    // write compute it, adopt is given it, a move migrates the file or hashes it first.  Should one not, the
    // change is refused whole (its transaction aborted) rather than an op left incomplete for ever)
    // (one listed without its contents has none to have a hash of, and no sync of ops to go to)
    if (e.kind === "file" && !e.sha256 && !e.cloud) throw new WorkspaceError("invalid", `${e.path}: a data file's op without its SHA-256 (design/sync-client.md §3)`);
    const folder = parentOf(e.path);
    let parent: string | null = null;
    if (!e.trashed && folder !== "/" && folder !== TRASH && parentHint !== undefined) parent = parentHint;
    else if (!e.trashed && folder !== "/" && folder !== TRASH) {
      const ev = await entriesOf(st.transaction), f: Entry | undefined = await ev.get(folder);
      if (!f?.fid && op !== "write") return undefined;
      // (its folder gone, moved to Trash by another device while an edit of the file waits here (sync-view.ts leaves the file
      // at its place): the folder the last change of the file's place put it in, there or here, by its identity, never one
      // found by the path; and only one still here, in Trash or not.  Else the server goes by the file's own identity, or
      // its path)
      if (f) parent = f.fid ?? null;
      else {
        const p = await pendingOf(st.transaction, id), last = p.folder !== undefined ? p.folder : p.latest?.after?.parent;
        parent = last && (await ev.byIdent(last)) ? last : null;
      }
    }
    return { id, parent, name: nameOf(e.path), kind: e.kind, ...(e.kind === "file" ? { ...(e.sha256 ? { sha256: e.sha256 } : {}), ...(e.size !== undefined ? { size: e.size } : {}) } : {}), trashed: !!e.trashed };
  }

  /** `a` and everything under it moved to `b` (free).  Its data files are
   * migrated first (migrateOne, one at a time: their bytes in fileBytes, by
   * their own ids, which a move keeps), so the move itself is one
   * transaction of the index: every entry moves, or none does
   * (design/capabilities.md §2a).  A data file whose bytes aren't there
   * moves alone, as before. */
  private async move(a: string, b: string, op: "rename" | "remove" | "restore", trashed?: Entry["trashed"] | null, gate: TrashGate = {}): Promise<Entry[]> {
    // (a folder of more than D11.chunk entries is moved in chunks (D11): published at once, rewritten after)
    const large = await inTx(this.ws, "entries", "readonly", async (tx) => {
      const ev = await entriesOf(tx);
      if (ev.ms.conflicts(a) || ev.ms.conflicts(b)) throw busyError();
      const st = tx.objectStore("entries"), top: Entry | undefined = await req(st.get(a));
      return top?.kind === "folder" && ((await req(st.count(under(a)))) as number) > D11.chunk ? top : null;
    });
    if (large) return [await this.largeMove(a, b, op, trashed, gate)];
    const t = this.now();
    const read = async () => inTx(this.ws, "entries", "readonly", async (tx) => {
      const st = tx.objectStore("entries"), top: Entry | undefined = await req(st.get(a));
      if (!top) throw new WorkspaceError("missing", `${a} isn't in this workspace`);
      return top.kind === "folder" ? [top, ...((await req(st.getAll(subtree(a)))) as Entry[])] : [top];
    });
    const to = (p: string) => b + p.slice(a.length);
    // (every new path a path the workspace takes, before anything moves: CORR-4A0-4)
    for (const e of await read()) {
      try { normPath(to(e.path)); } catch (err) { throw new WorkspaceError("invalid", `moving ${a} to ${b} would make ${to(e.path).slice(0, 80)}…: ${(err as Error).message}`); }
    }
    // (bytes kept the old way at a new path, with no entry, are someone's: not hidden behind a moved file;
    // nothing moves (a migrated file's own old copy aside))
    if (this.main) for (const e of await read()) {
      if (e.kind !== "file" || within(to(e.path), TRASH)) continue;
      const key = to(e.path);
      if (key !== e.ref && (await this.mainTx("files", "readonly", (st) => st.getKey(key))) !== undefined && !(await this.isStale("files", key))) throw new WorkspaceError("exists", `${key} is there already (as a file not yet listed)`);
    }
    // (its data files' bytes in fileBytes first, one at a time, holding the lock as the caller does)
    for (const e of await read()) if (e.kind === "file" && !e.migrated) await this.migrateOne(e);
    // (a data file moved whose SHA-256 isn't kept yet, written before it was: hashed first, holding the lock
    // (reserved by lockedFor), so that the move's op carries it; ops can't be mended later (the correctness review's
    // CORR-9C2-2).  Only the moved entry's: what is in a moved folder has no op of its own)
    const [top] = await read();
    if (top && needsHash(top)) await this.fillHash(top);
    const old = await read();
    // (a file too large to move beside the index stays where its bytes are, so it isn't moved; nothing is)
    const stuck = old.find((e) => e.kind === "file" && e.unmoved);
    if (stuck) throw new WorkspaceError("limit", tooLarge(stuck));
    await passGate(gate, "publishing:small");
    const ops: Op[] = [];
    // (a branch's root put in Trash: the branch's records go in the same transaction)
    const branch = op === "remove" && atBranchRoot(a);
    const moved = await inTx(this.ws, withSync("entries", "ops", ...(branch ? ["meta"] : [])), "readwrite", async (tx) => {
      await fenceCheck(tx, [a, b]);
      const st = tx.objectStore("entries");
      if ((await req(st.getKey(b))) !== undefined || (await req(st.count(subtree(b)))) > 0) throw new WorkspaceError("exists", `${b} is there already`);
      for (const e of old) {
        const now: Entry | undefined = await req(st.get(e.path));
        if (!now || now.ref !== e.ref || now.fid !== e.fid) throw new WorkspaceError("conflict", `${e.path} changed while it was moved`);
      }
      await this.folders(tx, parentOf(b), ops);
      await this.lookalike(st, b);
      // (one more entry in b's folder, unless it was already there: LIMIT-094-1)
      if (parentOf(a) !== parentOf(b)) await this.folderRoom(st, parentOf(b));
      const out: Entry[] = [];
      for (const e of old) {
        st.delete(e.path);
        const n: Entry = { ...e, path: to(e.path), ...(e.kind === "file" && e.ref !== null ? { ref: to(e.path) } : {}), nkey: nkeyOf(to(e.path)) };
        if (e.path === a) {
          n.updated = t;
          if (trashed) n.trashed = trashed;
          else if (trashed === null) delete n.trashed;
        }
        st.put(n);
        out.push(n);
      }
      await this.log(tx, ops, { op, path: a, to: b, kind: old[0].kind }, out[0]);
      if (branch && old[0].kind === "folder" && old[0].fid) dropBranch(tx, old[0].fid);
      return out;
    });
    this.tell({ ops });
    return moved;
  }

  // ------------------------------------------------------------ large moves (design/sync-client.md D11)

  /**
   * `a` (a folder of more than D11.chunk entries) moved to `b` in chunks (D11 r2–r4): holding the workspace's lock,
   * its data files migrated first, a page at a time; then the record made (the fence in force from it on), the
   * preflight's pages (every new path checked, as the one-transaction move checks them), and the publication: the
   * top moved, its op logged, the record published, in one transaction.  From then on every reader sees the moved
   * tree (sync-rewrite.ts), and the rows under `a` are rewritten a page at a time by the rewrite's driver, whichever
   * tab holds its lock.  Returns the top as moved.  Refused `busy` while another large move is being applied.
   */
  private async largeMove(a: string, b: string, op: "rename" | "remove" | "restore", trashed?: Entry["trashed"] | null, gate: TrashGate = {}): Promise<Entry> {
    const t = this.now(), to = (p: string) => b + p.slice(a.length);
    // (pages of rows from `a`'s subtree, in key order, with `f` for each page)
    const pages = async (f: (page: Entry[]) => Promise<boolean | void>) => {
      let after = a + "/", first = true;
      for (;;) {
        const page = (await inTx(this.ws, "entries", "readonly", (tx) => req(tx.objectStore("entries").getAll(IDBKeyRange.bound(after, a + "0", !first, true), D11.page)))) as Entry[];
        first = false;
        if (page.length && (await f(page)) === false) return;
        if (page.length < D11.page) return;
        after = page[page.length - 1].path;
        await new Promise((ok) => setTimeout(ok, 0));
      }
    };
    // (its data files' bytes in fileBytes first, one at a time, before the fence (r3 §2a))
    await pages(async (page) => { for (const e of page) if (e.kind === "file" && !e.migrated && !e.unmoved && e.ref !== null) await this.migrateOne(e); });
    const top0 = await this.stat(a);
    if (!top0) throw new WorkspaceError("missing", `${a} isn't in this workspace`);
    if (needsHash(top0)) await this.fillHash(top0);
    // (the record, in its own transaction: one at a time, the fence in force from it on (r3 §1, r4 §1))
    const rid = hex(8);
    await inTx(this.ws, ["entries", "meta"], "readwrite", async (tx) => {
      FENCE_READ.add(tx);
      const st = tx.objectStore("entries");
      if ((await req(st.getKey(RW))) !== undefined) throw busyError("a large move is still being applied here: try again in a moment");
      // (D11 r4 §4: not while sync's rebuild applies its view or retires: its timed interval holds no entries record)
      const meta = tx.objectStore("meta"), cur = (await req(meta.get("sync:current"))) as { ns?: string } | undefined;
      const pass = cur?.ns ? ((await req(meta.get(`sync:${cur.ns}:pass`))) as { phase?: string } | undefined) : undefined;
      if (pass?.phase === "view" || pass?.phase === "retire") throw busyError("sync is finishing a rebuild: try again shortly");
      if ((await req(st.getKey(b))) !== undefined || ((await req(st.count(under(b)))) as number) > 0) throw new WorkspaceError("exists", `${b} is there already`);
      const top = (await req(st.get(a))) as Entry | undefined;
      if (!top || top.fid !== top0.fid) throw new WorkspaceError("conflict", `${a} changed while it was moved`);
      st.put({ path: RW, rid, kind: "local", published: false, rev: 1, n: 1, maps: [{ i: 0, from: a, to: b, ...(top.ident ? { top: top.ident } : {}) }], fails: 0, at: t, tab: this.tab } satisfies ERecord);
    });
    const drop = () => inTx(this.ws, "entries", "readwrite", async (tx) => {
      FENCE_READ.add(tx);
      const st = tx.objectStore("entries"), rec = (await req(st.get(RW))) as ERecord | undefined;
      if (rec?.rid === rid && !rec.published) st.delete(RW);
    });
    try {
      // (the preflight's pages, read-only, under the fence: every new path one the workspace takes, no file too large
      // to move, no bytes kept the old way at a new path (CORR-4A0-4); each at most D11.page rows and D11.requests
      // requests, the old way's lookups counted)
      await pages(async (page) => {
        const keys: string[] = [];
        for (const e of page) {
          try { normPath(to(e.path)); } catch (err) { throw new WorkspaceError("invalid", `moving ${a} to ${b} would make ${to(e.path).slice(0, 80)}…: ${(err as Error).message}`); }
          if (e.kind === "file" && e.unmoved) throw new WorkspaceError("limit", tooLarge(e));
          if (this.main && e.kind === "file" && !within(to(e.path), TRASH) && to(e.path) !== e.ref) keys.push(to(e.path));
        }
        // (the page's new paths looked up in the old store at once: one transaction, D11.requests keys at a time)
        for (let i = 0; i < keys.length; i += D11.requests) {
          const batch = keys.slice(i, i + D11.requests);
          const found = await inTx(this.main!, "files", "readonly", async (tx) => {
            const st = tx.objectStore("files");
            const got = await Promise.all(batch.map((k) => req(st.getKey(k))));
            return batch.filter((_, j) => got[j] !== undefined);
          });
          for (const key of found) if (!(await this.isStale("files", key))) throw new WorkspaceError("exists", `${key} is there already (as a file not yet listed)`);
        }
      });
      await passGate(gate, "publishing:large");
      // (the publication: the top moved, its op logged, the record published, one transaction (r4 §1))
      const ops: Op[] = [];
      // (a branch's root put in Trash: the branch's records go in the same transaction)
      const branch = op === "remove" && atBranchRoot(a);
      const moved = await inTx(this.ws, withSync("entries", "ops", ...(branch ? ["meta"] : [])), "readwrite", async (tx) => {
        FENCE_READ.add(tx);
        const st = tx.objectStore("entries"), rec = (await req(st.get(RW))) as ERecord | undefined;
        if (!rec || rec.rid !== rid || rec.published) throw new WorkspaceError("conflict", `the move of ${a} was taken over`);
        const top = (await req(st.get(a))) as Entry | undefined;
        if (!top || top.fid !== top0.fid || top.ref !== top0.ref) throw new WorkspaceError("conflict", `${a} changed while it was moved`);
        await this.folders(tx, parentOf(b), ops);
        await this.lookalike(st, b);
        if (parentOf(a) !== parentOf(b)) await this.folderRoom(st, parentOf(b));
        const n: Entry = { ...top, path: b, nkey: nkeyOf(b), updated: t };
        if (trashed) n.trashed = trashed;
        else if (trashed === null) delete n.trashed;
        st.delete(a);
        st.put(n);
        st.put({ ...rec, published: true, rev: rec.rev + 1 } satisfies ERecord);
        dropView(tx);
        await this.log(tx, ops, { op, path: a, to: b, kind: top.kind }, n);
        if (branch && top.kind === "folder" && top.fid) dropBranch(tx, top.fid);
        return n;
      });
      this.tell({ ops });
      this.rewriteTold();
      void this.driveRewrite();
      return moved;
    } catch (e) {
      await drop().catch(() => {});
      throw e;
    }
  }

  private rewriteSubs = new Set<(s: ERecord | undefined) => void>();
  /** `f(record)` when a local large move's state changes (published, drained, stuck): the pages say it. */
  onRewrite(f: (s: ERecord | undefined) => void): () => void {
    this.rewriteSubs.add(f);
    return () => this.rewriteSubs.delete(f);
  }
  private rewriteTold() {
    void rewriting(this.ws).then((r) => { for (const f of this.rewriteSubs) try { f(r); } catch (e) { console.warn("workspace onRewrite:", e); } }, () => {});
  }
  /** The `entries` record, if any: a local large move's, or sync's plan (D11). */
  rewriteState(): Promise<ERecord | undefined> {
    return rewriting(this.ws);
  }
  /** (tests) resolves once no local large move is being applied (polled). */
  async rewriteSettled(ms = 600_000): Promise<ERecord | undefined> {
    const end = Date.now() + ms;
    for (;;) {
      const r = await rewriting(this.ws);
      if (!r || r.kind !== "local" || r.stuck || Date.now() > end) return r;
      await new Promise((ok) => setTimeout(ok, 50));
    }
  }
  /** (tests) called inside each rewrite page's transaction, after its reads; throwing there aborts it whole */
  static rewriteCut: ((rec: ERecord) => void) | null = null;
  private driving = false;

  /** The rewrite's driver (r2 §5): one tab at a time (the Web Lock "sagebrush-workspace-rewrite"; another tab waits
   * and takes over if this one goes), a page per transaction with a yield between; a failed page retried from
   * D11.backoffMin doubling to D11.backoffMax; after D11.fails in a row, stuck: the fence and the read model stay,
   * and the person is told.  Woken at open, after a publication and after its own failures. */
  async driveRewrite(): Promise<void> {
    if (this.driving || this.closed) return;
    const locks = (globalThis.navigator as any)?.locks;
    if (!locks?.request) return;
    const rec0 = await rewriting(this.ws);
    if (!rec0 || rec0.kind !== "local" || !rec0.published || rec0.stuck) return;
    this.driving = true;
    try {
      await locks.request("sagebrush-workspace-rewrite", async () => {
        for (;;) {
          if (this.closed) return;
          let r: "more" | "done" | "none";
          try {
            r = await this.rewritePage();
          } catch (e) {
            const rec = await this.rewriteFailed(e);
            if (!rec || rec.stuck) return;
            await new Promise((ok) => setTimeout(ok, Math.min(D11.backoffMax, D11.backoffMin * 2 ** (rec.fails - 1))));
            continue;
          }
          if (r !== "more") {
            if (r === "done") this.rewriteTold();
            return;
          }
          await new Promise((ok) => setTimeout(ok, 0));
        }
      });
    } finally {
      this.driving = false;
    }
  }

  /** One rewrite page (r2 §2): the record checked, the next D11.page rows under the source moved to their new paths
   * (r3 §4's projection), the source range shrinking by them; the record dropped by the page that finds it empty. */
  private async rewritePage(): Promise<"more" | "done" | "none"> {
    return inTx(this.ws, "entries", "readwrite", async (tx) => {
      FENCE_READ.add(tx);
      const st = tx.objectStore("entries"), rec = (await req(st.get(RW))) as ERecord | undefined;
      if (!rec || rec.kind !== "local" || !rec.published || rec.stuck) return "none";
      const m = rec.maps![0];
      const rows = (await req(st.getAll(under(m.from), D11.page))) as Entry[];
      Workspace.rewriteCut?.(rec);
      let k = 0;
      // (the page's rows deleted as one key range: getAll gave every row between its first and last)
      if (rows.length) st.delete(IDBKeyRange.bound(rows[0].path, rows[rows.length - 1].path));
      for (const row of rows) {
        const p = m.to + row.path.slice(m.from.length);
        st.put({ ...row, path: p, nkey: nkeyOf(p), ...(row.kind === "file" && row.ref !== null ? { ref: p } : {}) });
        // (a read awaited every 200 writes: the task ends there, so a page is many short tasks (D10 r2))
        if (++k % 200 === 0) await req(st.getKey(RW));
      }
      if (rows.length < D11.page && ((await req(st.count(under(m.from)))) as number) === 0) {
        st.delete(RW);
        return "done";
      }
      if (rec.fails) st.put({ ...rec, fails: 0 });
      return "more";
    }, { durability: "relaxed" });
  }

  /** A failed page counted; stuck after D11.fails in a row, told. */
  private async rewriteFailed(e: unknown): Promise<ERecord | undefined> {
    console.warn("workspace: a large move's page:", e);
    const rec = await inTx(this.ws, "entries", "readwrite", async (tx) => {
      FENCE_READ.add(tx);
      const st = tx.objectStore("entries"), r = (await req(st.get(RW))) as ERecord | undefined;
      if (!r || r.kind !== "local") return undefined;
      const n: ERecord = { ...r, fails: r.fails + 1 };
      if (n.fails >= D11.fails) n.stuck = `a large move couldn't be applied here: ${String((e as Error)?.message ?? e).slice(0, 200)} (reload to try again)`;
      st.put(n);
      return n;
    }).catch(() => undefined);
    if (rec?.stuck) this.rewriteTold();
    return rec;
  }

  /** At open (r4 §1): a local move's record not yet published was its caller's, gone with its page (the caller
   * holds the workspace's lock until it publishes): abandoned, the move not made.  A published one resumes; a stuck
   * one gets one more try. */
  private resumeRewrite() {
    void (async () => {
      const rec = await rewriting(this.ws);
      if (!rec || rec.kind !== "local") return;
      if (!rec.published) {
        await this.locked(() => inTx(this.ws, "entries", "readwrite", async (tx) => {
          FENCE_READ.add(tx);
          const st = tx.objectStore("entries"), r = (await req(st.get(RW))) as ERecord | undefined;
          if (r?.rid === rec.rid && !r.published) st.delete(RW);
        }), undefined, { internal: true });
        return;
      }
      if (rec.stuck) await inTx(this.ws, "entries", "readwrite", async (tx) => {
        FENCE_READ.add(tx);
        const st = tx.objectStore("entries"), r = (await req(st.get(RW))) as ERecord | undefined;
        if (r?.rid === rec.rid && r.stuck) {
          const n = { ...r, fails: D11.fails - 1 };
          delete n.stuck;
          st.put(n);
        }
      });
      await this.driveRewrite();
    })().catch((e) => console.warn("workspace: resuming a large move:", e));
  }

  /** (sync) This device's own document renamed by sync (SyncRenamed): retitled as a rename made here retitles it,
   * if its title is still its old name, holding the lock as a rename does.  After the view's transaction (the titles
   * are in other stores); nothing if it has moved on since. */
  async retitleRenamed(r: SyncRenamed): Promise<void> {
    if (r.kind !== "notebook" && r.kind !== "board") return;
    await this.lockedFor(r.to, async () => {
      const e = await this.stat(r.to);
      if (!e || e.kind !== r.kind || e.ref !== r.ref) return;
      await this.retitle(e, r.from);
    });
  }

  /** A renamed document whose title was its old name: titled with its new one. */
  private async retitle(e: Entry, was: string) {
    const oldName = splitExt(nameOf(was))[0], newName = splitExt(nameOf(e.path))[0];
    if (oldName === newName) return;
    if (e.kind === "notebook" && this.main) {
      for (let i = 0; i < 5; i++) {
        const rec = await this.contents(e);
        if (!rec || (rec.name ?? "") !== oldName) return;
        const out = await this.nbStore(e.ref!).save({ ...rec, name: newName, baseRev: rec.rev }, { lockHeld: true });
        if (typeof out === "string" || !out.conflict) return;
      }
    } else if (e.kind === "board") {
      await inTx(this.ws, withBoard(), "readwrite", async (tx) => {
        const st = tx.objectStore("boards"), rec: BoardRecord | undefined = await req(st.get(e.ref!));
        // (an ordinary write: without the row's envelope)
        if (rec && String(rec.doc?.title ?? "") === oldName) await boardRowWrite(tx, e.ref!, { ...plainRow(rec), doc: { ...rec.doc, title: newName }, rev: rec.rev + 1, updated: this.now() } satisfies PlainBoardRecord, rec.rev + 1);
      });
    }
  }

  /** Changes told to this tab's watchers, and (made here) to the other tabs. */
  tell(c: Change, broadcast = true) {
    if (!c.ops.length && !c.renamed?.length && !c.installed) return;
    // (this page's own commits, during a call that collects: each local op's seq, once, before the call returns)
    if (broadcast && this.sink) for (const o of c.ops) if (o.origin !== "server" && o.seq !== undefined) this.sink.push(o.seq);
    if (broadcast) try { this.channel?.postMessage({ from: this.tab, db: this.ws.name, ops: c.ops, ...(c.installed ? { installed: c.installed } : {}), ...(c.renamed?.length ? { renamed: c.renamed } : {}) }); } catch {}
    for (const f of this.subs) try { f(c); } catch (e) { console.warn("workspace watcher:", e); }
  }
}


