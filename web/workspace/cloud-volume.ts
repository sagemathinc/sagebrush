// Two-way sync between a folder of this workspace and a cloud volume (DEV; plans/browser-sync-core-interface.md, draft
// 3). The core (cloud-core.ts: the WebAssembly one, or cloud-core-mock.ts until it lands) reads and writes the volume's
// objects; CloudClient (cloud-client.ts) moves them over /api/cloud/v1. Nothing here parses the format.
//
// One sync, from the volume's HEAD and this device's base (the snapshot it last agreed with, and each file's SHA-256
// then):
//   1. read HEAD; load its index files;
//   2. the remote changes: diff(base, head); the local ones: every file whose SHA-256 differs from the base's;
//   3. merge at file level: a path changed on one side only takes that side; changed on both, both are kept: the
//      remote's under the name, ours renamed "name (conflict, <device>).ext" and pushed (workspace-files §7.2). So too
//      where one side has a file and the other a folder of that name. A file whose two changes can be put together
//      (VolumeOptions.merge, from the version both were made of) is that, here and in the push, and no copy is made;
//   4. edit(head, our changes) -> staged objects; upload them under a push's lease; commit at HEAD's generation;
//   5. a 409 (HEAD moved) starts again at 1; a 410 (a staged object gone) uploads the same objects again once.
//
// What it never does (the security review's ruling, A0 §1b): treat an error as an empty volume. On any error in a pull, no
// remote removal is applied, every local file is kept and the base doesn't move (it moves once a pull is whole, and
// again after a commit; what a pull did until then is in its journal): a pull that fails partway may already have
// written some files, but each only once its own bytes were read and checked, and removals come after all of them, so
// the next sync converges. A volume that answers 404 or 410 stops here as "volume-missing", every local
// file kept, and is recreated only when the person confirms (not this week). A remote removal moves the local file to
// Trash (Files.remove), never deletes it outright; a remote write over a file changed since it was listed keeps both. A
// file that isn't the volume's (Files.owned: held back, another account's) is never read for a push, written over or
// removed: where the volume writes its path, or needs its name, it is moved aside first, still not the volume's.

import { CloudClient, CloudError, type Full } from "./cloud-client.ts";
import { MAX_NAME, PathError } from "./paths.ts";
import { isToken, ofToken, sumOf, trackers, tokenOf, type Mark, type Marked } from "./cloud-marks.ts";
import { CoreError, MAX_FILE_BYTES, MAX_INDEX_FILES, type Bytes, type Change, type Core, type Fetch, type Repo, type Node, type Snapshot, type Staged } from "./cloud-core.ts";
import type { IndexKeep } from "./index-store.ts";

/** The folder being synced, by paths relative to it ("a/b.txt", no leading "/"). */
export interface Files {
  /** which folder on this device the base belongs to */
  readonly scope?: string;
  /** every file under the folder, with its SHA-256 (hex); paths still awaiting a hash go in `skipped`, those of what
   *  is there but isn't synced (a notebook, a board) in `others`, and those of files that aren't the volume's (`owned`)
   *  in `apart`. `idents`: the identity of each file listed whose contents are here, its own for good, wherever it goes and
   *  whatever is written in it. A file of the volume's listed here without its contents has its mark's token for a SHA-256
   *  (cloud-marks.ts), here and wherever one is given or taken below; `marks`: every entry with a mark, those in Trash too.
   *  `empty`: folders here with no file in them, nor in any folder of theirs, which have no entry in the volume but may
   *  have to make way for a file. `back`: those in `apart` that the person took back out of the volume, which stay here (path
   *  -> identity): theirs in the volume goes, as if they had deleted it here. Those of them that are at no path here, in Trash
   *  or gone, are in it as "/<identity>". `bad`: those whose contents couldn't be read, and the error of each: in `skipped`
   *  too. Without it such an error is the listing's */
  list(skipped?: Set<string>, others?: Set<string>, apart?: Set<string>, idents?: Map<string, string>, marks?: Marked[], empty?: Set<string>, back?: Map<string, string>, bad?: Map<string, unknown>): Promise<Map<string, string>>;
  /** a sync that listed these as taken `back` ended well: the volume has none of them any more (their identities) */
  tookBack?(idents: string[]): Promise<void>;
  /** the file here of this identity is one that another device had there too, before this one sent any: as much its */
  met?(ident: string): Promise<void>;
  /** each of `files` listed here without its contents, if what is at its path is still `now` (null: nothing), which it takes
   *  the place of: only another such file, never contents. Whether each was. Absent: this device holds every file whole */
  place?(files: { path: string; mark: Omit<Mark, "vid">; now: string | null }[]): Promise<Placed[]>;
  /** Whether the folder (`EVERY`: this copy) still holds about as many files as it can. */
  full?(folder: string): Promise<boolean>;
  /** the contents of each of these files go, if they are still these (SHA-256) and nobody has the file open; it stays listed,
   *  with this mark; but one used at `since` or later, or kept here. Whether each went */
  letGo?(files: { path: string; sha: string; mark: Pick<Mark, "at" | "v"> }[], since?: number): Promise<boolean[]>;
  /** the mark of each of these entries, if it is still the one given: another, or none any more (null; its contents are here).
   *  Whether each was changed */
  mark?(changes: { was: Marked; mark: Mark | null }[]): Promise<boolean[]>;
  /** whether a file written at `path` becomes something that isn't synced (`others`), by its name */
  unsynced?(path: string): boolean;
  /** names that differ only in how their accents are encoded can't be side by side here */
  readonly lookalikes?: boolean;
  /** the longest path this device can hold (UTF-16 units); any length without it */
  readonly maxPath?: number;
  /** the name `path` is listed under here, when a name typed in another form is the same one to this device */
  listed?(path: string): string;
  /** whether this device can hold no file at `path` (a name it doesn't allow): it stays the volume's only */
  refuses?(path: string): boolean;
  /** whether one more file, at `path`, still fits here under this device's own limits on how many (not its storage): as the
   *  last listing says, and with those it said yes to since. One that doesn't is the volume's only until it does */
  fits?(path: string): boolean;
  /** whether the file at `path` is the volume's to receive (true when nothing is there): one that isn't (held back,
   *  another account's) is never read for a push, never written over and never removed */
  owned?(path: string): Promise<boolean>;
  /** an identity for a file about to be made at `path` (`write`), so that one a sync made and was stopped before saying so
   *  is known for it: by that identity, whatever is in it, and never by its bytes, which any file may have */
  ident?(path: string): string;
  /** the file at `path` is the volume's, if it is one of those made as `idents`: which, or null */
  adopt?(path: string, idents: string[]): Promise<string | null>;
  /** the one of `idents` the file at path is, whoever's it is, or without them its own; null: none. Nothing changes */
  which?(path: string, idents?: string[]): Promise<string | null>;
  /** the one of `idents` that is in Trash, and its SHA-256 (as a file at `path` has it), or null */
  trashed?(idents: string[], path?: string): Promise<{ ident: string; sha: string | null } | null>;
  /** whether what differs at `path` here (written, made or removed) was done by someone else than the volume's account
   *  (another account signed in here then): not sent as its change; what was written is set aside, no longer the
   *  volume's (`disown`), and the volume's own is written back. One that's gone was removed by whoever put the file that is
   *  one of `idents` in Trash; not there, or its identity not known, that isn't known */
  foreign?(path: string, idents?: string[]): Promise<boolean>;
  /** the file at `path` is no longer the volume's to receive, if it is still these bytes (SHA-256): false if it isn't */
  disown?(path: string, sha: string): Promise<boolean>;
  /** whatever a listing keeps between calls is read again by the next one */
  fresh?(): void;
  /** the document `ref` (a notebook's id) was saved: it is read again by the next listing */
  saved?(ref: string): void;
  /** one file's SHA-256 now, or null if it isn't there */
  sha(path: string): Promise<string | null>;
  read(path: string): Promise<Bytes>;
  // (write, remove and rename take the SHA-256 the file must still have, null for no file there: it is checked in the
  // change itself, so an edit landing after the caller's last look is never written over or moved away. Not as
  // expected: nothing changed, and they say so. Without `expect`, write and remove change whatever is there.)
  /** false if what's there isn't `expect`; "unread": these bytes can't be shown here (a document of a later format, say):
   *  nothing was written, and they stay the volume's only; "full": as little, for want of room (`fits`). A new file is made
   *  as `ident`, where that is given; over one there: false too if that is another file than `ident`. `is`: false too if what's there isn't that very file (`version`).
   *  `copy`: My files checks that this other file still has the bytes about to be replaced, just before writing. */
  write(path: string, bytes: Bytes, expect?: string | null, ident?: string, is?: string, copy?: string): Promise<boolean | "unread" | "full">;
  /** as `write`, for bytes that aren't the volume's yet: a file changed here and there, put together, or this side's of it kept
   *  beside that; no folder makes way for it. Without it: `write` */
  put?(path: string, bytes: Bytes, expect: string | null, ident?: string, is?: string, copy?: string): Promise<boolean | "unread" | "full">;
  /** which file is at `path`, as it is: another one, or the same one put back from Trash, moved there or written again, is
   *  another version, whatever is in it. Null: none is there. (Without it a removal cut short can't tell a file put back) */
  version?(path: string): Promise<string | null>;
  /** to Trash: recoverable; false if what's there isn't `expect`, or, given `is`, not that very file (`version`) as it goes */
  remove(path: string, expect?: string, is?: string): Promise<boolean>;
  /** a folder to Trash as one thing, to be put back as one: only if the files in it, at any depth, are `files` and no
   *  others, each with that SHA-256, and the one `is` says (as in `remove`). False: nothing was done. Without it: each file
   *  by itself */
  removeFolder?(folder: string, files: ReadonlyMap<string, string>, is?: ReadonlyMap<string, string>): Promise<boolean>;
  /** "changed" if `from` isn't `expect` (without it: whatever file is there that isn't the volume's), "taken" if something
   *  is at `to` */
  rename(from: string, to: string, expect?: string): Promise<"done" | "changed" | "taken">;
  /** Move a folder only if there is still no file in it. */
  renameEmpty?(from: string, to: string): Promise<"done" | "changed" | "taken">;
  /** called after any change under the folder (to sync soon); returns its unsubscribe */
  watch?(f: () => void): () => void;
}

/** Where a device keeps its base between page loads. */
export interface BaseStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const RECORD_TEXTS = [":pull", ":copies", ":joined", ":sought", ":taking"] as const;
export type RecordText = (typeof RECORD_TEXTS)[number];
/** What a device has agreed with a volume, its journal and its conflict copies, as the sync asks for and says them. As texts
 *  in a BaseStore (TextRecord), or as rows in IndexedDB (record-store.ts), where what is said is there at once and written soon
 *  after: `kept` waits for that. */
export interface BaseRecord {
  base(): Base | null;
  /** throws if it can't be, or `kept` does */
  keep(b: Base | null): void;
  /** the journal (":pull"), the conflict copies not yet reported (":copies"), what was put together (":joined"), how far
   *  one looked back for files that wait for that (":sought"), and which files are about to be removed (":taking") */
  text(what: RecordText): string;
  write(what: RecordText, text: string): void;
  append(what: RecordText, more: string): void;
  /** something that is another whenever the base is */
  mark(): unknown;
  /** what other tabs have written is here from now on */
  fresh(): Promise<void>;
  /** all that was said is written, or an error; `Moved` if another tab wrote meanwhile, and then none of it is */
  kept(): Promise<void>;
  /** what couldn't be written was never said */
  unsaid?(): void;
  /** nothing is done, here or in the volume, that isn't written here first */
  readonly sure?: boolean;
}
/** `t`, a record as text, or null if it's none. */
export function readBase(t: string | null): Base | null {
  if (!t) return null;
  try {
    const b = JSON.parse(t) as Base;
    return typeof b.generation !== "number" || !b.files || typeof b.files !== "object" ? null : copyOf(b);
  } catch {
    return null;
  }
}
/** `b`, whole, for the caller to change. (JSON gives a table a prototype: here every path, even "__proto__", is just a file) */
export function copyOf(b: Base): Base {
  const list = (l: unknown) => (Array.isArray(l) ? [...l] : []), c: Base = { ...b, files: Object.assign(Object.create(null), b.files), owed: Object.assign(Object.create(null), b.owed), away: list(b.away), twins: list(b.twins), removed: list(b.removed), unread: Object.assign(Object.create(null), b.unread) };
  if (typeof c.seen?.snapshot !== "string" || typeof c.seen.time !== "number") delete c.seen;
  if (b.idents) c.idents = Object.assign(Object.create(null), b.idents);
  return c;
}
class TextRecord implements BaseRecord {
  constructor(private readonly store: BaseStore, private readonly key: string) {}
  mark() { return this.store.get(this.key); }
  base() { return readBase(this.store.get(this.key)); }
  keep(b: Base | null) {
    const t = b === null ? "" : JSON.stringify(b);
    this.store.set(this.key, t);
    if (this.text("") !== t) throw new Error("this browser's record of the volume couldn't be changed");
  }
  text(what: string) { return this.store.get(this.key + what) ?? ""; }
  write(what: string, text: string) { this.store.set(this.key + what, text); }
  append(what: string, more: string) { this.write(what, this.text(what) + more); }
  async fresh() {}
  async kept() {}
}

// (the page's localStorage when it can be had, and this instance's last agreed base in memory beside it: a page that
// denies storage, or storage cleared under a running sync, still keeps a deletion a deletion while the instance lives.
// A save that storage refuses (a full quota) is an error, as it always was: the sync reports it, the next save
// tries storage again, and a reopened page never meets a base older than the one it last reported as synced)
function defaultBaseStore(): BaseStore {
  const memory = new Map<string, string>();
  let storage: Storage | undefined;
  try { storage = globalThis.localStorage ?? undefined; } catch {}
  return {
    get(key) {
      let t: string | null = null;
      try { t = storage ? storage.getItem(key) : null; } catch {}
      if (t !== null) memory.set(key, t);
      return t ?? memory.get(key) ?? null;
    },
    set(key, value) {
      memory.set(key, value);
      storage?.setItem(key, value);
    },
  };
}

export type SyncState =
  /** too_large: files over the core's per-file limit, kept here and not pushed; name_taken: the volume's files that aren't
   *  here, because something that isn't synced has the name (or a name in the way of it), and files here in the way of
   *  those: each stays where it is; too_large_at: the SHA-256 each of `too_large` has; unread: files the volume has that
   *  this device can't take (Files.write, refuses): only there; no_room: …for it holds as many as it may (Files.fits); too_long: those of name_taken left so because their path
   *  leaves no room for a conflict copy's name beside them; trouble: files left out of this sync, each for an error of its
   *  own: as they were, here and in the volume, and tried again (why, of each); deletions: so many wait till those are through, for one of them may be a deleted file under a new name; replaced: files that another one replaced, here or on another device, or another text (`edited`): that waits too, for the same reason; lost: files listed here without their contents that were moved or
   *  put back, and whose contents no snapshot of the volume has any more; over: the folders (EVERY: all) with more files
   *  than this copy lists */
  | { state: "idle"; generation: number; snapshot: string | null; conflicts: string[]; stored?: { used: number; max: number }; too_large?: string[]; too_large_at?: Record<string, string>; name_taken?: string[]; too_long?: string[]; unread?: string[]; no_room?: string[]; lost?: string[]; over?: string[]; trouble?: Record<string, string>; deletions?: number; replaced?: string[] }
  | { state: "pulling" }
  | { state: "pushing"; staged: number; total: number }
  /** quota: this device's storage refused a write (full); access: this browser isn't let at the volume (not, or no longer,
   *  one of the account's) */
  /** …full: the account's limits in Cloud leave no room for what is to go up; what only deletes files went, and what others
   *  sent came; waits: nothing may go up before the account's change of keys is finished (volume-following.ts KeyWaits) */
  | { state: "error"; message: string; quota?: true; access?: true; full?: true; waits?: true }
  /** the volume has as many index files as a snapshot may name: nothing can be pushed until it's compacted; pulls
   *  still work, and no file is to blame */
  | { state: "needs-compaction"; index_files: number }
  /** the volume answered 404 or 410: nothing applied, every local file kept; recreate only on the person's word */
  | { state: "volume-missing"; status: number };

/** `owed`: files removed on the volume and not yet here, with the SHA-256 each had (or may have had, an unfinished
 *  pull's): those a pull is about to remove, and those whose bytes are still to come. To Trash if they're still those bytes. `away`: the volume's files that aren't here (SyncState's name_taken):
 *  not in `files`, so never missed as deleted here. `unread`: those this device couldn't take, at the SHA-256 they have
 *  there ("" when not read; LATER: not looked at yet, for one was left out of the sync): an older version of one may be here still, and be in `files`, but nothing here is sent over it.
 *  `twins`: of `files`, those whose path here is held by a file that isn't the volume's (`owned`) with the same bytes: the
 *  volume's own isn't here, so what becomes of the other (changed, moved, deleted) says nothing of it.
 *  `time`: the snapshot's own, which each commit makes later than the one it's made on. `removed`: of `files`, those the
 *  person had removed or renamed here when this device let go of its copies (`forget`): theirs, whoever was signed in since.
 *  `seen`: the snapshot it had last agreed with then, `snapshot` being null since: HEAD has to be that one or a later one,
 *  and nothing else is known of it. `cloud`: the sum of the marks (cloud-marks.ts) of the files that are here without
 *  their contents, as they were agreed on: they aren't in `files`. `over`: the folders (EVERY: all) of which this copy
 *  lists only some files, for they are more than it holds.
 *  `idents`: of `files` and `owed`, the identity (Files.list) of the file here that had those bytes, with their
 *  SHA-256: one with another says nothing. What became of that file, wherever it went, is what the person did to it; what
 *  became of others of its name isn't */
export type Base = { key?: number; over?: string[]; cloud?: string; generation: number; snapshot: string | null; time?: number; files: Record<string, string>; owed?: Record<string, string | string[]>; away?: string[]; unread?: Record<string, string>; twins?: string[]; removed?: string[]; idents?: Record<string, Ident>; seen?: Seen };
/** A file's SHA-256, and its identity ("": none that was here is known to have been it). */
export type Ident = [sha: string, ident: string];
/** Who the file at p is, as `b` has it. */
const identIn = (b: Base | null, p: string): string[] => { const x = b?.idents?.[p]; return x && [b!.files[p] ?? b!.owed?.[p]].flat().includes(x[0]) && x[1] !== "" ? [x[1]] : []; };
/** …or, of one that is or was here without its contents, as its mark's entry has it: here, or in Trash. */
const whoseIn = (b: Base | null, by: ReadonlyMap<string, Marked>, p: string): string[] => { const l = identIn(b, p), m = l.length ? undefined : by.get(p); return m?.id ? [m.id] : l; };
/** A snapshot, and its time. */
type Seen = { snapshot: string; time: number };
/** What HEAD has to follow, as `b` has it. */
const seenIn = (b: Base | null): Seen | undefined => (b?.snapshot ? (b.time === undefined ? undefined : { snapshot: b.snapshot, time: b.time }) : b?.seen);
/** In `Base.unread`: what the volume has there now isn't here yet, for the file was left out: `files` still says what both had. */
const LATER = "?";
/** …that it has none any more, the same */
const GOES = LATER + "-";
/** …that it has none any more, and this one stays for as long as any file is still to come (LATER): that may be this
 *  very file under a new name, or over another one, and this the only one here */
const WAITS = LATER + "+";
/** …that it has another file there now, and this one stays so, for the same reason */
const OTHER = LATER + "=";
const isLater = (sha: string | undefined) => sha?.startsWith(LATER) === true;
/** So many files are left out in one sync, each for an error of its own. One more, and it is no longer any file's: the sync
 *  ends there, as at any other error, and the next goes on. */
const FEW = 8;
/** How long one is left out before it is tried again (ms), after its `n`th error in a row. */
const PAUSE = (n: number) => (n < 2 ? 0 : Math.min(300_000, 15_000 * 2 ** (n - 1)));
/** …what isn't said of one file, whichever it happened at: no room on this device, or its storage is closed. */
const ofAll = (e: unknown) => e instanceof Moved || ["QuotaExceededError", "InvalidStateError", "AbortError", "TransactionInactiveError"].includes((e as { name?: string })?.name ?? "");
/** The kind of file, by its name: one renamed is hardly ever given another. */
const kindOf = (p: string) => /\.[^./]*$/.exec(p)?.[0].toLowerCase() ?? "";
/** More than so much of an old text has to be in the new one, for that to count as an edit of it: of its lines, or a
 *  notebook's cells. (Another file made from the same template may pass as one. Where the files' identities are known, they
 *  decide, not this; and of one that comes, the old text is whole in the volume, and comes under its new name.) */
const STILL = 1 / 2;
/** Whether `next`, at p, is `old` edited: more than STILL of it is in it. Of one or two lines (or cells) all has to be, and
 *  nothing more. */
function edited(p: string, old: Bytes, next: Bytes): boolean {
  const [was, is] = [old, next].map((b) => {
    const t = new TextDecoder().decode(b);
    if (kindOf(p) === ".ipynb") try { return (JSON.parse(t).cells as { source: string | string[] }[]).map((c) => [c.source].flat().join("").trim()).filter(Boolean); } catch {}
    return t.split("\n").map((l) => l.trim()).filter(Boolean);
  });
  const left = new Map<string, number>();
  for (const l of is) left.set(l, (left.get(l) ?? 0) + 1);
  const still = was.filter((l) => { const n = left.get(l) ?? 0; left.set(l, n - 1); return n > 0; }).length;
  return was.length > 2 ? still > was.length * STILL : still === was.length && (was.length === 0 || is.length === was.length);
}
/** No sum of any marks: the volume is listed again. */
export const UNSURE = "?";
/** `b` as it is kept: of the files that are here without their contents, the sum of their tokens alone. */
function asKept(b: Base): Base {
  const files: Record<string, string> = Object.create(null), tokens: string[] = [], { cloud: _, ...rest } = b;
  for (const [p, sha] of Object.entries(b.files)) if (isToken(sha)) tokens.push(sha); else files[p] = sha;
  return { ...rest, files, ...(b.cloud === UNSURE ? { cloud: UNSURE } : tokens.length ? { cloud: sumOf(tokens) } : {}) };
}
/** `states`, and what the entry at p itself says it is: a file of the volume's, listed there without its contents, or with
 *  those fetched since. */
const also = (states: States, by: Map<string, Marked>, p: string): States => {
  const m = by.get(p);
  if (!m || m.trashed || m.path !== p) return states;
  const t = tokenOf(m.mark), { sha } = m.mark;
  if (sha !== undefined) return states.includes(t) && !states.includes(sha) ? [...states, sha] : states;
  return states.includes(t) ? states : [...states, t];
};
/** What p may be here as `b` has it. */
const stateIn = (b: Base | null, p: string): States => [b?.files[p] ?? b?.owed?.[p] ?? null, b?.twins?.includes(p) ? null : []].flat();

/** What an unfinished sync changed the marks for paths of the volume from, and to; null: none. `sent`: by a push, so the
 *  volume is known to be as the record has it there. */
type Moves = Map<string, { was: string | null; now: (string | null)[]; sent?: boolean }>;
type Move = [at: string, was: string | null, now: string | null, sent?: boolean];
/** …as the journal has those to the marks of one snapshot (null: to none), by their snapshots alone: each is its path's. */
type MovesTo = { to: string | null; moves: [at: string, was: string | null, sent?: 1][] };
/** `files`, and what the marks say of the paths they stand for: the token of a file whose contents aren't here, or what the
 *  contents fetched since were. (Those are the record's own once it has the path: it is the newer of the two.) `agree`:
 *  whether these are the marks that `base` follows, or were before this sync changed some of them (`moves`): `early`, then,
 *  but for those whose name another file has here (`here`), which is a change of it like any other. */
function withMarks(base: Base | null, marks: Iterable<Marked>, moves: Moves, here?: ReadonlyMap<string, string>): { files: Record<string, string>; by: Map<string, Marked>; agree: boolean; early: string[]; sum: string } {
  const files: Record<string, string> = Object.assign(Object.create(null), base?.files), by = trackers(marks), tokens = new Map<string, string>();
  for (const [at, { mark }] of by) {
    const known = files[at] !== undefined;
    if (!known || mark.sha === undefined) tokens.set(at, tokenOf(mark));
    if (mark.sha === undefined) files[at] = tokenOf(mark);
    else if (!known) files[at] = mark.sha;
  }
  const sum = sumOf(tokens.values()), follows = () => sumOf(tokens.values()) === (base?.cloud ?? "");
  let agree = follows();
  const early: string[] = [];
  if (!agree && moves.size) {
    // (one whose contents the record itself has isn't among those it sums up)
    for (const [at, { was, now }] of moves) if (now.includes(tokens.get(at) ?? null)) { if (was === null || base?.files[at] !== undefined) tokens.delete(at); else tokens.set(at, was); }
    agree = follows();
    if (agree) for (const [at, { was, sent }] of moves) {
      if (!sent || !here?.has(at)) early.push(at);
      if (sent && was !== null && !by.has(at)) files[at] = was; // (no entry says so: the volume has it there still)
    }
  }
  return { files, by, agree, early, sum };
}

const size = (n: number) => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)} GB` : `${Math.ceil(n / 1e6)} MB`);
/** Why nothing more goes up, for the status line. */
function fullWords({ what, max, again_ms }: Full, deletions: boolean): string {
  // (none at all, whatever is there)
  if (what === "stored" && max === 0) return `this account has no room in Cloud now: what is there stays, to open, download or delete, and what changes here stays here. Nothing was lost${deletions ? ". What you delete here isn't deleted in Cloud yet" : ""}`;
  if (what === "stored") return `the ${size(max)} this account has in Cloud are used up: what changes here stays here. Nothing was lost. ${deletions ? "What you delete here isn't deleted in Cloud either" : "What you delete is deleted in Cloud too, unless it may be a file you renamed, but that makes no room yet: Cloud keeps earlier versions"}`;
  const hours = Math.max(1, Math.ceil((again_ms ?? 0) / 3600_000));
  return `this account has sent as much to Cloud as it may in a day (${what === "day" ? size(max) : `${max.toLocaleString("en-US")} times`}): the rest goes up in ${hours === 1 ? "an hour at most" : `${hours} hours`}. Nothing was lost`;
}

/** HEAD, or another tab's base, moved on past this attempt: start it again. */
export class Moved extends Error { constructor() { super("another tab changed this browser's record of the files meanwhile"); } }
/** An index file that Cloud has no more, and this browser hasn't got. */
class Damaged extends Error {
  constructor(vid: string) { super(`the list of your files in Cloud is damaged (folder ${vid}). Every file in this browser is kept. Another of your browsers may still have the list: a file saved there repairs it`); }
}
/** A removal that failed: what it said. */
class Failed extends Error { constructor(readonly error: unknown) { super(); } }

/** What a file here may be, as SHA-256s, null for no file. */
type States = (string | null)[];

/** A commit sent and not yet answered: its snapshot, the one it was made on (the base's), and what each path it changed
 *  became (`idents`: as Base's). HEAD with that snapshot is our own push landed, whatever became of the reply. */
type Sent = { snapshot: string; on: string | null; files: Record<string, string | null>; idents?: Record<string, Ident> };

/** How many of HEAD's ancestors are looked at for a commit of ours whose reply was lost before it is asked whether Cloud has
 *  that one at all. (It has: looked for back to the base, however many others came since) */
const ANCESTORS = 32;
/** …and for the base, when HEAD's time says that it's the older of the two (another device's clock may be behind). */
const FOLLOWS = 256;
/** Commits without an answer are kept up to so many characters: page storage holds about five million, for the whole site.
 *  Only one on the base can have landed, and HEAD was still the base when the later ones were made: what is dropped, the
 *  oldest first, is one still on its way since. */
const UNANSWERED_CHARS = 2 ** 20;

/** Files of a pull read and noted down together, so a pull of many doesn't write the journal again for each. */
const AHEAD = 64, AHEAD_BYTES = 2 ** 23;
/** Files read before anything makes way for them: how much is held. The rest is read to see that it can be, and again at
 *  its turn. */
const HELD_BYTES = 2 ** 26;

/** What the sync has done, or was about to do, to the folder since its base was kept: written before each change, beside
 *  the base, so a page closed at any point, or a pull that failed, never leaves the sync's own changes to be taken for the
 *  person's. For each path, every state the sync itself may have left it in: a file found in one of them wasn't changed by
 *  the person. One state when the change is known to have been made, the old and the new while it isn't: then even the
 *  person's own removal of a file just brought is taken for the change not made, and the file comes back; but where that very
 *  file is found, in Trash or under another name: it was made.
 *
 *  Kept as text under its own key: a first line naming the base it follows (its generation and snapshot; a journal of
 *  another base says nothing), then a line for each change, added at the end, so a pull of many files doesn't write the
 *  whole base again for each; a path's last line stands. Written again with a line a path when the store has no room for
 *  more. A line's third part is what the sync itself may have put there, of those states: all that matters to a later base
 *  (`onto`). A commit about to be sent is a line too (Sent). Two tabs on one folder share it: each takes in the other's lines
 *  before it adds its own. A fourth part is the identities a new file there may have been made as (Files.ident), until
 *  that file is said to be the volume's; a fifth, the one it was made as. The marks it changes (Moves) are
 *  lines of their own, each before the change. (A pull's removals are `owed` in the base it keeps before it makes them: here they are for other tabs.) */
class Journal {
  did = new Map<string, States>();
  /** of `did`, what the sync itself may have put there, not only found: none for a change not made */
  private made = new Map<string, States>();
  /** the identities new files may have been made as and not yet said to be the volume's, by their path */
  private idents = new Map<string, string[]>();
  /** the identity the sync made the file at a path as */
  private as = new Map<string, string>();
  /** …those this tab may make, and those dealt with since: a line another tab wrote meanwhile says neither */
  private mine = new Map<string, string>();
  private dealt = new Set<string>();
  /** the paths this attempt has changed, or was about to */
  private touched = new Set<string>();
  sent: Sent[] = [];
  /** the marks this sync changed since the record was last kept, or was about to (a line of its own, before each is) */
  readonly moves: Moves = new Map();
  private generation = -1;
  /** the paths left out of this sync: nothing is settled of them by a base kept meanwhile */
  leftOut: ReadonlySet<string> = new Set();
  private first = "";
  /** the store's text as this tab last read or wrote it: what follows is another tab's */
  private text = "";
  /** what other tabs added while this attempt ran: until its end, for it may keep more than one base */
  private others = new Map<string, States>();
  private othersMade = new Map<string, States>();
  /** paths whose line is still to be written, with the next change's: what became of the ones before it. Lost, a path only
   *  has a state too many */
  private late = new Set<string>();
  /** the paths whose next change is written down already, with what they may be, and were made, if it isn't made */
  private expected = new Map<string, { was: States; made: States; ident?: string }>();
  /** the store refused a line: what is here is more than what it holds */
  refused = false;
  /** another tab kept a newer base in the middle of this one's changes: they aren't in it, nor in its journal */
  private overtaken = false;
  constructor(private readonly record: BaseRecord) {}

  private static line(base: { generation: number; snapshot: string | null } | null) {
    return JSON.stringify([base?.generation ?? 0, base?.snapshot ?? null]) + "\n";
  }
  private static generationOf(text: string): number {
    try { return Number(JSON.parse(text.slice(0, text.indexOf("\n")))[0]) || 0; } catch { return 0; }
  }
  private static also(did: Map<string, States>, more: Map<string, States>) {
    for (const [p, states] of more) did.set(p, [...new Set([...(did.get(p) ?? []), ...states])]);
  }
  /** `did` as a later base sees it, that has p as `files` does: a state only found there says nothing of p since, only one
   *  the sync may have put there. (A file that wasn't here before a pull that another tab finished isn't missing for that:
   *  missing now, the person deleted it) */
  private static onto(base: Base, made: Map<string, States>): Map<string, States> {
    return new Map([...made].filter(([, states]) => states.length > 0).map(([p, states]) => [p, [...states, ...stateIn(base, p)]]));
  }
  private read(lines: string, made = new Map<string, States>(), idents = new Map<string, string[]>()) {
    const did = new Map<string, States>();
    for (const t of lines.split("\n")) {
      if (t === "") continue;
      try {
        const x = JSON.parse(t) as [string, States, (States | null)?, string[]?, string?] | Sent | MovesTo;
        if ("moves" in x) this.move(x.moves.map(([at, was, sent]) => [at, was && tokenOf({ at, v: was }), x.to && tokenOf({ at, v: x.to }), !!sent]));
        else if (Array.isArray(x)) {
          did.set(x[0], x[1]);
          made.set(x[0], x[2] ?? x[1]);
          idents.set(x[0], x[3] ?? []);
          if (x[4]) this.as.set(x[0], x[4]); else this.as.delete(x[0]);
        } else {
          for (const p of Object.keys(x.files)) { did.delete(p); made.delete(p); idents.delete(p); this.as.delete(p); } // (as in send)
          if (!this.sent.some((y) => y.snapshot === x.snapshot)) this.sent.push(x);
        }
      } catch {}
    }
    return did;
  }
  /** the identities lines say, with what this tab knows of them since */
  private named(idents: Map<string, string[]>) {
    for (const [p, l] of idents) this.idents.set(p, l);
    for (const [p, id] of this.mine) if (!this.idents.get(p)?.includes(id)) this.idents.set(p, [...(this.idents.get(p) ?? []), id]);
    for (const [p, l] of this.idents) { const left = l.filter((id) => !this.dealt.has(id)); if (left.length) this.idents.set(p, left); else this.idents.delete(p); }
  }
  /** the store's text, what another tab added to it taken in */
  look(): string {
    const text = this.record.text(":pull");
    if (text !== this.text && text.startsWith(this.first)) {
      const made = new Map<string, States>(), idents = new Map<string, string[]>(), theirs = this.read(text.slice((text.startsWith(this.text) && this.text !== "" ? this.text : this.first).length), made, idents);
      this.named(idents);
      Journal.also(this.did, theirs);
      Journal.also(this.made, made);
      Journal.also(this.others, theirs);
      Journal.also(this.othersMade, made);
      this.text = text;
    }
    return text;
  }
  private write(text: string, more?: string): unknown {
    try {
      if (more !== undefined) this.record.append(":pull", more); else this.record.write(":pull", text);
      this.text = text;
      return null;
    } catch (e) {
      this.refused = true;
      return e ?? new Error("the sync's journal couldn't be kept");
    }
  }
  /** …and an error if another tab has moved the base on: what this attempt read is old */
  current(): string {
    const text = this.look();
    if (!text.startsWith(this.first) && Journal.generationOf(text) > this.generation) {
      this.overtaken = true;
      throw new Moved();
    }
    return text;
  }
  /** p's line (its third part left out where it says the same as the second, its fourth and fifth where there is none) */
  private lineOf(p: string): string {
    const did = this.did.get(p)!, made = this.made.get(p) ?? [], idents = this.idents.get(p), as = this.as.get(p), all = did.every((x) => made.includes(x));
    return JSON.stringify(as ? [p, did, all ? null : made, idents ?? [], as] : idents ? [p, did, all ? null : made, idents] : all ? [p, did] : [p, did, made]) + "\n";
  }
  /** all of it, a line a path; the commits first, for what is left in `did` came after them */
  private whole() {
    return this.first + this.sent.map((x) => JSON.stringify(x) + "\n").join("") + Journal.movesOf([...this.moves].flatMap(([at, { was, now, sent }]) => now.map((x): Move => [at, was, x, sent]))) + [...this.did.keys()].map((p) => this.lineOf(p)).join("");
  }
  /** `line`, of what is in `did` or `sent` already */
  private add(line: string): unknown {
    const text = this.current();
    const late = [...this.late].map((p) => this.lineOf(p)).join("");
    const on = text.startsWith(this.first), longer = (on ? text : this.first) + late + line;
    let failed = this.write(longer, on ? late + line : undefined);
    if (failed) {
      const whole = this.whole();
      if (whole.length < longer.length && !this.write(whole)) {
        failed = null;
        this.refused = false;
      }
    }
    if (!failed) this.late.clear();
    return failed;
  }

  /** what the store's journal of `base` says of each path, to look at only (for a count: nothing here moves) */
  states(base: Base | null): Map<string, States> {
    const first = Journal.line(base), text = this.record.text(":pull");
    return text.startsWith(first) ? new Journal(this.record).read(text.slice(first.length)) : new Map();
  }
  /** what the commits on `base` that no answer came for were to change, whichever tab sent them */
  unanswered(base: Base): Set<string> {
    const first = Journal.line(base), text = this.record.text(":pull"), j = new Journal(this.record);
    if (text.startsWith(first)) j.read(text.slice(first.length));
    return new Set(j.sent.filter((c) => c.on === base.snapshot).flatMap((c) => Object.keys(c.files)));
  }
  private static movesOf(moves: Move[]): string {
    const to = new Map<string | null, MovesTo["moves"]>(), v = (t: string | null) => t && ofToken(t).v;
    for (const [at, was, now, sent] of moves) { if (!to.has(v(now))) to.set(v(now), []); to.get(v(now))!.push(sent ? [at, v(was), 1] : [at, v(was)]); }
    return [...to].map(([to, moves]) => JSON.stringify({ to, moves } satisfies MovesTo) + "\n").join("");
  }
  move(moves: Move[]) {
    for (const [at, was, now, sent] of moves) {
      const m = this.moves.get(at);
      this.moves.set(at, { was: m ? m.was : was, now: [...new Set([...(m?.now ?? []), now])], ...(sent ? { sent } : {}) });
    }
  }
  /** marks about to be changed: written down first, so that a page closed anywhere after leaves them known for this sync's */
  async moving(moves: Move[]) {
    if (moves.length === 0) return;
    this.move(moves);
    // (…as the last that may be there)
    for (const [at, , now] of moves) if (now !== null && this.did.has(at)) { this.did.set(at, [...this.did.get(at)!.filter((x) => x !== now), now]); this.late.add(at); }
    const failed = this.add(Journal.movesOf(moves)) ?? (await this.unkept());
    if (failed && this.record.sure) throw failed;
  }
  /** the identities of the files a sync may have made here, and not yet said to be the volume's */
  unsaid(): string[] {
    return [...this.idents.values()].flat();
  }
  /** …by the path each was to be made at */
  unsaidAt(): [string, string[]][] {
    return [...this.idents];
  }
  /** …and the one written down already for a new file at p, if one is */
  identFor(p: string): string | undefined {
    return this.expected.get(p)?.ident;
  }
  /** the identities a file the sync put at p was made as, or may have been */
  identsAt(p: string): string[] {
    const as = this.as.get(p);
    return [...(as === undefined ? [] : [as]), ...(this.idents.get(p) ?? [])];
  }
  /** whether the sync has put just this at p, and it is written down that it was done */
  wrote(p: string, sha: string): boolean {
    const did = this.did.get(p);
    return did?.length === 1 && did[0] === sha && !!this.made.get(p)?.includes(sha);
  }
  /** what a file the sync put at p, that the base hasn't, was made as, or may have been; null: it put none there */
  madeAs(p: string): string[] | null {
    const as = this.as.get(p), l = as === undefined ? this.idents.get(p) : [as];
    return l?.length && this.made.get(p)?.some((x) => x !== null) ? l : null;
  }
  /** `ident` is dealt with: its file is known for the volume's by now (`made`), or was never made */
  said(ident: string, made = false) {
    this.dealt.add(ident);
    for (const [p, l] of this.idents) if (l.includes(ident)) {
      if (made) {
        // (as what it was to be, then, whatever has become of it since)
        const as = this.made.get(p)?.filter((x) => x !== null) ?? [];
        this.as.set(p, ident);
        if (as.length) { this.did.set(p, as); this.made.set(p, as); }
      }
      if (this.mine.get(p) === ident) this.mine.delete(p);
      if (this.did.has(p)) this.late.add(p);
    }
    this.named(new Map());
  }
  /** the states of p another tab's sync may have put there since this attempt began */
  elsewhere(p: string): States {
    return this.othersMade.get(p) ?? [];
  }
  /** the store's journal of `base`, as an attempt starts */
  open(base: Base | null) {
    this.flush();
    this.yield(base);
    const first = Journal.line(base), same = first === this.first, text = this.record.text(":pull");
    const kept = this.refused && same ? { did: this.did, made: this.made } : null;
    this.generation = base?.generation ?? 0;
    this.first = first;
    this.late.clear();
    this.expected.clear();
    this.others = new Map();
    this.othersMade = new Map();
    this.touched.clear();
    this.mine.clear();
    this.idents = new Map();
    this.as.clear();
    this.overtaken = false;
    if (!same) this.sent = [];
    if (!text.startsWith(first)) {
      if (!same) { this.did = new Map(); this.made = new Map(); }
      // (a journal of an older base: the later one's was refused. What it says of the files' states is old, but an identity
      //  is the volume's for good: a file made as one and cut off is known by it, as below)
      const idents = new Map<string, string[]>();
      new Journal(this.record).read(text.slice(text.indexOf("\n") + 1), new Map(), idents);
      for (const [p, l] of idents) {
        if (l.length === 0) continue;
        this.idents.set(p, l);
        if (!this.did.has(p)) { this.did.set(p, stateIn(base, p)); this.made.set(p, []); }
      }
      if (text !== "") this.write(this.idents.size ? this.whole() : first);
      return;
    }
    this.made = new Map();
    const idents = new Map<string, string[]>();
    this.did = this.read(text.slice(first.length), this.made, idents);
    this.named(idents);
    if (kept) { Journal.also(this.did, kept.did); Journal.also(this.made, kept.made); }
    this.text = text;
  }
  /** what an attempt overtaken did, handed to the base that overtook it: at once, for later it would be old news */
  yield(base: Base | null) {
    if (!this.overtaken || !base) return;
    this.moved(base, true);
    this.overtaken = false;
  }
  /** nothing more is said of `paths` (no sync runs, in any tab); throws, with all as it was, if that can't be written */
  leave(base: Base, paths: Iterable<string>) {
    this.open(base);
    let any = false;
    for (const p of paths) if (this.did.delete(p)) { any = true; this.made.delete(p); }
    const failed = any ? this.write(this.whole()) : null;
    if (failed) throw failed;
  }
  /** the lines still to be written, as an attempt ends without its base; false: they aren't */
  flush(): boolean {
    if (this.late.size === 0) return true;
    try { return !this.add(""); } catch { return false; } // (overtaken: open sees to it)
  }
  /** changes about to be made, each of a path that has one of `from` to `next`: written down together, for `change` (or
   *  `settle`); `ident`, what a new file at p would be made as */
  expect(changes: { p: string; from: States; next: string | null; ident?: string }[]) {
    if (changes.length === 0) return;
    this.current(); // (overtaken: none of them will be made)
    let lines = "";
    for (const { p, from, next, ident } of changes) {
      const was = [...new Set([...from, ...(this.did.get(p) ?? [])])], made = this.made.get(p) ?? [];
      this.expected.set(p, { was, made, ident });
      this.begin(p, ident);
      this.touched.add(p);
      this.did.set(p, [...new Set([...was, next])]);
      this.made.set(p, [...new Set([...made, next])]);
      lines += this.lineOf(p);
    }
    // (one line may fit where all of them don't: `change` tries each again)
    if (this.add(lines)) this.expected.clear();
  }
  private begin(p: string, ident: string | undefined) {
    if (ident === undefined) return;
    this.mine.set(p, ident);
    this.named(new Map());
  }
  /** `f`, a change that leaves p as `next`, or refuses and says so (`done` of its answer false). A removal the store can't
   *  keep a line for isn't made: after a reload it would be taken for the person's, and pushed. Nor is one that `needs` its
   *  line: a new file, made as `ident` in a folder that says whose each is, which, cut off before that was said, would be
   *  nobody's for good. And none at all where the store is one to go by (`sure`). */
  async change<T>(p: string, from: States, next: string | null, f: () => Promise<T>, done: (r: T) => boolean, needs = next === null, ident?: string): Promise<T> {
    this.current();
    const at = this.expected.get(p), before = next === null || (ident !== undefined && at?.ident !== ident) ? undefined : at;
    this.expected.delete(p);
    const was = [...new Set(before ? [...before.was, ...(this.others.get(p) ?? [])] : [...from, ...(this.did.get(p) ?? [])])];
    const made = [...new Set(before ? [...before.made, ...(this.othersMade.get(p) ?? [])] : (this.made.get(p) ?? []))];
    this.did.set(p, [...new Set([...was, next])]);
    this.made.set(p, [...new Set([...made, next])]);
    this.touched.add(p);
    if (!before) this.begin(p, ident);
    const failed = (before ? null : this.add(this.lineOf(p))) ?? (await this.unkept());
    if (failed && (needs || this.record.sure)) {
      this.did.set(p, was);
      this.made.set(p, made);
      if (ident !== undefined) this.said(ident);
      throw failed;
    }
    // (an error says nothing of whether it was made: either, then)
    const r = await f();
    for (const id of [ident, at?.ident]) if (id !== undefined) this.said(id); // (made, and the volume's; or not made)
    if (done(r)) {
      if (ident !== undefined) this.as.set(p, ident); else if (next === null) this.as.delete(p);
      this.settle(p, [next]);
    }
    else {
      // (another tab may have been the one that made it, meanwhile: its line isn't to be overruled by this one's)
      this.look();
      this.settle(p, [...new Set([...was, ...(this.others.get(p) ?? [])])], [...new Set([...made, ...(this.othersMade.get(p) ?? [])])]);
    }
    return r;
  }
  /** why what was said isn't written, or null */
  private async unkept(): Promise<unknown> {
    try { await this.record.kept(); return null; } catch (e) {
      if (e instanceof Moved) throw e;
      this.refused = true;
      return e;
    }
  }
  settle(p: string, states: States, made = states) {
    const ident = this.expected.get(p)?.ident;
    if (ident !== undefined) this.said(ident); // (written down, and no file was to be made)
    this.did.set(p, states);
    this.made.set(p, made);
    this.touched.add(p);
    this.expected.delete(p);
    this.late.add(p);
  }
  /** a commit, before it is sent. What the sync did to its files is history: they are the person's now, and if it lands, as
   *  it says. A store that refuses it doesn't stop the push: a lost reply is all it is for */
  // (…or stops it, where it is one to go by: attempt)
  send(c: Sent) {
    if (this.sent.some((x) => x.snapshot === c.snapshot)) return;
    this.current();
    this.sent.push(c);
    // (…but for what another tab has put there while this attempt ran: that isn't in it. What is sent isn't among those
    //  states: it is the person's, and only `landed` makes it the volume's)
    let theirs = "";
    for (const p of Object.keys(c.files)) {
      this.did.delete(p);
      this.made.delete(p);
      this.late.delete(p);
      this.as.delete(p);
      const made = this.othersMade.get(p) ?? [];
      if (made.length === 0) { this.idents.delete(p); continue; }
      this.did.set(p, [...new Set([...(this.others.get(p) ?? []), ...made])]);
      this.made.set(p, made);
      theirs += this.lineOf(p);
    }
    const sizes = this.sent.map((x) => JSON.stringify(x).length);
    let from = 0;
    while (from < sizes.length - 1 && sizes.slice(from).reduce((a, b) => a + b) > UNANSWERED_CHARS) from++;
    if (from === 0) return void this.add(JSON.stringify(c) + "\n" + theirs);
    this.sent = this.sent.slice(from);
    this.write(this.whole());
  }
  /** `base` was kept, the last one with what a commit of ours found landed changed: what was done here since that commit
   *  was sent isn't in it, to its own files as little as to others */
  landed(base: Base) {
    const first = Journal.line(base), text = this.look();
    if (first !== this.first && text.startsWith(first)) {
      const made = new Map<string, States>(), idents = new Map<string, string[]>();
      Journal.also(this.did, this.read(text.slice(first.length), made, idents));
      this.named(idents);
      Journal.also(this.made, made);
    }
    for (const p of Object.keys(this.sent.find((c) => c.snapshot === base.snapshot)?.files ?? {})) if (this.did.has(p)) this.did.set(p, [...new Set([base.files[p] ?? null, ...this.did.get(p)!])]);
    this.start(base);
  }
  /** Whether a sync put another version of p here, perhaps, since the record was kept, than `sha`. */
  brought(p: string, sha: string) {
    return !!this.made.get(p)?.some((x) => x !== null && x !== UNKNOWN && x !== sha);
  }
  private start(base: Base, did = this.did, made = this.made) {
    // (nor of one that waits for such a one: it may have made way here already, and isn't the person's to have deleted)
    for (const p of new Set([...this.leftOut, ...Object.keys(base.unread ?? {}).filter((p) => isLater(base.unread![p]))])) if (did.has(p)) {
      // (just as it was: what was sure of one stays so. And what another tab may have put there meanwhile)
      this.did.set(p, [...new Set([...did.get(p)!, ...(this.made.get(p) ?? [])])]);
      this.made.set(p, [...new Set([...(made.get(p) ?? []), ...(this.made.get(p) ?? [])])]);
    }
    this.sent = this.sent.filter((c) => c.on === base.snapshot);
    for (const p of this.idents.keys()) if (!this.did.has(p)) this.idents.delete(p);
    this.generation = base.generation;
    this.first = Journal.line(base);
    this.late.clear();
    this.expected.clear();
    this.refused = false;
    this.write(this.whole());
  }
  /** `base` was kept: a new journal, without what was done here (it's in the base); or with it, `still`, another tab's
   *  base. What another tab did meanwhile, and commits made on this very snapshot and not answered, stay in either case.
   *  `same`: the volume hasn't moved since the last base, so another tab may be in the middle of a pull from that one, and
   *  is to know what was done here: it stays too, each path as it is now */
  moved(base: Base, still = false, same = false) {
    const { did, made } = this, left = new Map(did), leftMade = new Map(made);
    if (same) {
      this.look();
      for (const p of this.did.keys()) if (!(p in (base.owed ?? {}))) {
        // (what an earlier attempt, or a page closed since, had put there is in the base just kept: only what this one did, or
        // another is doing, matters to one kept later)
        const made = [...new Set([...(this.touched.has(p) ? this.made.get(p) ?? [] : []), ...(this.othersMade.get(p) ?? [])])];
        this.did.set(p, [...new Set([...stateIn(base, p), ...made])]);
        this.made.set(p, made);
      }
      return this.start(base, left, leftMade);
    }
    // (what was only expected here, and not begun, wasn't made)
    for (const [p, { made }] of this.expected) this.made.set(p, [...new Set([...made, ...(this.othersMade.get(p) ?? [])])]);
    const first = Journal.line(base), text = this.look(), mine = this.made;
    let theirs = this.othersMade;
    if (first !== this.first && text.startsWith(first)) {
      const idents = new Map<string, string[]>();
      this.read(text.slice(first.length), (theirs = new Map()), idents);
      this.named(idents);
    }
    this.did = new Map();
    this.made = new Map();
    for (const made of still ? [theirs, mine] : [theirs]) {
      Journal.also(this.did, Journal.onto(base, made));
      Journal.also(this.made, new Map([...made].filter(([, states]) => states.length > 0)));
    }
    this.start(base, left, leftMade);
  }
  /** `f`, which keeps the base, with the room the journal takes if there is none without it */
  making<T>(f: () => T): T {
    const text = this.look();
    try {
      return f();
    } catch (e) {
      if (text === "") throw e;
      this.write("");
      try {
        return f();
      } catch {
        this.write(text);
        throw e;
      }
    }
  }
}

/** Syncs one after the other for changes made meanwhile: past that, the caller's next one has them (they count as waiting), so
 *  a file that never holds still doesn't ask Cloud without end. */
const ROUNDS = 50;
/** Attempts at one file of a pull while it keeps changing here. */
const FILE_TRIES = 20;

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (bytes: Bytes) => hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
export const b64 = (bytes: Bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The folders of p, from the top. */
const above = (p: string) => { const out: string[] = []; for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) out.push(p.slice(0, i)); return out; };
/** Two names that look the same: the same characters, their accents encoded alike. */
const look = (p: string) => p.normalize("NFC");
/** What of q can't be beside p, or null: q itself or a folder of it that is a file where p has a folder, or the reverse,
 *  or (`lookalikes`) that only looks the same as p or a folder of p. */
function inWay(q: string, p: string, lookalikes: boolean): string | null {
  if (q === p) return null;
  const a = q.split("/"), b = p.split("/");
  for (let i = 0; i < a.length && i < b.length; i++) {
    if (a[i] === b[i]) continue;
    return lookalikes && look(a[i]) === look(b[i]) ? a.slice(0, i + 1).join("/") : null;
  }
  return a.length < b.length ? q : p;
}

/** A push's changes in an order that can be cut anywhere between units, so that at every commit the volume has a file's
 *  bytes under its old name or its new one, and no name is both a file and a folder:
 *  - a change that takes some bytes away (a file removed, or written over) comes after the write of the same bytes under
 *    another name, if there is one (`had`: what the volume has at a path; `now`: what a write leaves there);
 *  - a write comes after the removals its name needs (a file where its folder goes, or the files of a folder where it goes),
 *    each of them in one unit with the first write that needs it;
 *  - the other removals come last.
 *  Changes that wait for each other (two files that swap names) are one unit. */
export function inOrder(changes: Change[], had: (p: string) => string | undefined = () => undefined, now: (p: string) => string | null | undefined = () => undefined): Change[][] {
  const removals = new Map<string, number>(), writes = new Map<string, number>(), written = new Map<string, number>();
  changes.forEach((c, i) => {
    if (c.bytes === null && c.from === undefined) return void removals.set(c.path, i);
    writes.set(c.path, i);
    const sha = now(c.path);
    if (sha && !written.has(sha)) written.set(sha, i);
  });
  // (what each must come after)
  const after: number[][] = changes.map(() => []), needed = new Set<number>();
  const need = (write: number, removal: number) => {
    after[write].push(removal);
    if (!needed.has(removal)) after[removal].push(write); // (one unit)
    needed.add(removal);
  };
  for (const [p, i] of removals) for (const f of above(p)) if (writes.has(f)) need(writes.get(f)!, i);
  for (const [p, i] of writes) for (const f of above(p)) if (removals.has(f)) need(i, removals.get(f)!);
  // (a file that takes another's name without its contents: with what becomes of that one, in one unit)
  changes.forEach((c, i) => {
    const j = c.from === undefined || c.of !== undefined ? undefined : writes.get(c.from) ?? removals.get(c.from);
    if (j !== undefined && j !== i) { after[i].push(j); after[j].push(i); }
  });
  changes.forEach((c, i) => {
    const sha = had(c.path), to = sha === undefined ? undefined : written.get(sha);
    if (to !== undefined && to !== i) after[i].push(to);
  });
  // (Tarjan's strongly connected components, which come out with what each must come after first; its own stack, for a chain
  // of renames can be as long as the push)
  const index = new Array<number>(changes.length).fill(-1), low = index.slice(), on = new Set<number>(), open: number[] = [], units: number[][] = [];
  let n = 0;
  const visit = (root: number) => {
    const stack: [number, number][] = [[root, 0]];
    while (stack.length) {
      const top = stack[stack.length - 1], [i, k] = top;
      if (k === 0) {
        index[i] = low[i] = n++;
        open.push(i);
        on.add(i);
      }
      if (k < after[i].length) {
        top[1]++;
        const j = after[i][k];
        if (index[j] < 0) stack.push([j, 0]);
        else if (on.has(j)) low[i] = Math.min(low[i], index[j]);
        continue;
      }
      stack.pop();
      if (stack.length) { const [up] = stack[stack.length - 1]; low[up] = Math.min(low[up], low[i]); }
      if (low[i] !== index[i]) continue;
      const unit = open.splice(open.indexOf(i));
      for (const j of unit) on.delete(j);
      units.push(unit);
    }
  };
  for (const i of [...writes.values(), ...removals.values()]) if (index[i] < 0) visit(i);
  // (in a unit, removals first)
  return units.map((unit) => unit.map((i) => changes[i]).sort((x, y) => Number(!removes(x)) - Number(!removes(y))));
}
const removes = (c: Change) => c.bytes === null && c.from === undefined;

/** A conflict copy can't be named here: its path would be longer than this device holds. */
class NoRoom extends PathError {}
/** …or, `FolderFull`, the folder a copy is to be made in holds no more folders. */
class FolderFull extends NoRoom {}

/** A file's name without its extension, and that (`conflictName`). */
function stemOf(name: string): [string, string] {
  const board = /\.board\.json$/i.exec(name), dot = board && board.index > 0 ? board.index : name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}
/** "dir/name (conflict, device).ext": the extension kept last; a dotfile's leading dot is part of its name; a board's
 *  ".board.json" is its extension whole, so its copy is a board too. The name shortened to fit, the whole path in `most`
 *  units too (an ending too long to be kept whole is cut with the rest); NoRoom if not even one letter of it does. */
export function conflictName(path: string, device: string, taken: (p: string) => boolean, most = Infinity): string {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1), name = path.slice(slash + 1);
  let [stem, ext] = stemOf(name);
  const enc = new TextEncoder();
  for (let n = 1; ; n++) {
    const suffix = ` (conflict, ${device}${n > 1 ? ` ${n}` : ""})`;
    // (in bytes of UTF-8, of which a name never has fewer than units)
    const roomFor = (end: string) => Math.min(MAX_NAME - enc.encode(suffix + end).length, most - dir.length - suffix.length - end.length);
    if (ext && roomFor(ext) < 1) [stem, ext] = [name, ""];
    const room = roomFor(ext), tail = suffix + ext;
    if (room < 1) throw new NoRoom("a conflict copy's name doesn't fit: the path is too long");
    // (encodeInto reads only whole characters that fit, including when the number gets longer)
    const { read } = enc.encodeInto(stem, new Uint8Array(room));
    const p = dir + stem.slice(0, read) + tail;
    if (!taken(p)) return p;
  }
}

/** `fetch`, with what it brought kept, up to `max` bytes in all: beyond that, what was used longest ago is let go of. The
 *  core keeps nothing from one file to the next, and the next file's folders and pack are mostly the same ones. An object of
 *  more than half of `max` isn't kept: it holds one large file. */
export function keepParts(fetch: Fetch, max = 64 << 20): Fetch & { clear(): void } {
  const kept = new Map<string, Bytes>(), parts = new Map<string, number>(), block = max >> 6;
  let held = 0;
  const drop = (k: string) => { held -= kept.get(k)?.length ?? 0; kept.delete(k); };
  const one = async (key: string, range?: { start: number; end: number }) => {
    const k = range ? `${key}#${range.start}-${range.end}` : key, b = kept.get(k) ?? (await fetch(key, range));
    if (b.length > max / 2) return b;
    drop(k);
    // (a copy with nothing around it: one may be a view of something larger, or the caller's to change)
    kept.set(k, new Uint8Array(b));
    held += b.length;
    for (const x of kept.keys()) { if (held <= max) break; drop(x); }
    return b;
  };
  // (of a pack of which many small parts were asked for, the others are likely to be too: from then on it comes in blocks,
  //  each once, so many small files aren't as many requests, and in whatever order they are read, hardly more than the pack)
  const get = async (key: string, range?: { start: number; end: number }) => {
    if (!range || kept.has(`${key}#${range.start}-${range.end}`)) return one(key, range);
    const start = range.start - (range.start % block), end = start + block - 1, n = parts.get(key) ?? 0;
    if (range.end > end || (n < MANY_PARTS && !kept.has(`${key}#${start}-${end}`))) { parts.set(key, n + 1); return one(key, range); }
    return new Uint8Array((await one(key, { start, end })).subarray(range.start - start, range.end + 1 - start));
  };
  return Object.assign(get, { clear() { kept.clear(); parts.clear(); held = 0; } });
}
const MANY_PARTS = 8;

/** A Fetch for the core over one volume's objects (keys relative to v/<vid>/). CloudError keeps its status, so a 404
 *  reaches the core as MissingBlob. A pack may be named in restic's layout, data/<first two hex digits>/<id>: the
 *  route serves it by its id alone (the fan-out is only how the bucket stores it), so the id is the last segment. */
export function volumeFetch(client: CloudClient, vid: string): Fetch {
  return (key, range) => {
    const parts = key.split("/");
    const kind = parts[0], id = parts[parts.length - 1];
    const shaped =
      kind === "data" ? parts.length === 2 || (parts.length === 3 && parts[1] === id.slice(0, 2)) : (kind === "index" || kind === "snapshots" || kind === "keys" || kind === "before") && parts.length === 2;
    if (!shaped) return Promise.reject(new CoreError("Unsupported", key));
    return client.read(vid, kind as "data" | "index" | "snapshots" | "keys" | "before", id, range ? [range.start, range.end] : undefined);
  };
}

/** Whether a file was listed; `full`: not, for its folder holds no more; `all`: this copy holds no more. */
export type Placed = boolean | "full" | "all";
/** In `Base.over`: any folder. */
export const EVERY = "*";
/** Files listed in one go (a page closed in between has listed whole ones only). */
const LIST_AT_ONCE = 500;
/** More folders than this that aren't listed whole are said to be all of them: the record stays small. */
const OVER_MOST = 500;
const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));

/** `many`: so many index files of about one size are made one; `max`: none is made bigger than that (bytes): four minutes'
 *  upload at 150 kbit/s; `slow`: …where an upload of one failed */
export const INDEX = { many: 8, max: 4 << 20, slow: 1 << 18 };
/** Which index files are made one, the smallest first: where there are INDEX.many within a fourfold of each other, those and
 *  all smaller ones. What is made is more than twice as big as any of them, so each change is written again only a few times
 *  until it is in one of the biggest, which stay, however many pushes there are and however big the volume. `now`: any, if
 *  there is no other way; `max`: how many bytes they are together. */
export function small(files: { id: string; size: number }[], now = false, max = INDEX.max): string[] {
  const some = files.filter((f) => f.size <= max / 2).sort((a, b) => a.size - b.size), out: string[] = [];
  let upTo = now ? some.length : 0;
  for (let i = 0, j = 0; i < some.length && !now; i++) {
    while (j < some.length && some[j].size <= 4 * some[i].size) j++;
    if (j - i >= INDEX.many) upTo = j;
  }
  let sum = 0;
  for (const f of some.slice(0, upTo)) {
    if (sum + f.size > max) break;
    out.push(f.id);
    sum += f.size;
  }
  return out.length > 1 ? out : [];
}

/** Files listed only, with a volume whose keys change: refused. A browser that was given another key than the account's other
 *  browsers begins anew under the right one (beginAnew), and sends again what is here. A file whose contents it let go of is only
 *  in Cloud, under that other key: it would be lost. So the other key has to be kept aside until each such file has gone up
 *  again, and what can't be read has to be named. Until that is written, never both. */
export const NOT_BEFORE = "Files can't be listed only (listOnly) while the volume's keys change (TURNS): not before another key than the volume's is kept aside for what was let go of here";

export type VolumeOptions = {
  /** what the volume has and this copy hasn't is listed without its contents, which come when it is opened; else (the
   *  default) every file is downloaded */
  listOnly?: boolean;
  vid: string;
  client: CloudClient;
  /** the volume's repository, unlocked; absent (locked) every sync is an error, and nothing is touched, until setRepo,
   *  while pending() and hasBase() still answer */
  repo?: Repo;
  /** this device's name in conflict copies and snapshots */
  device: string;
  store?: BaseStore;
  /** …or what it is kept in instead, under this name (baseKey) */
  record?: (key: string) => BaseRecord;
  /** where the index files read are kept from page to page (index-store.ts); none: they are asked of Cloud by each page */
  index?: IndexKeep;
  /** the same of the snapshots read in looking back for an earlier version (`earlier`) */
  past?: IndexKeep;
  now?: () => number;
  /** how long a file is left out after its nth error in a row (ms) */
  pause?: (n: number) => number;
  /** for tests: called after every staged object is uploaded, before the commit (a crash point) */
  hooks?: { beforeCommit?: (staged: number) => Promise<void> };
  /** what the person should know of a change of the volume's key: this browser had another one, and began anew; or files went
   *  to Trash here by what the volume said under a key that a removed browser may have had too */
  told?: (x: { what: "other_key" } | { what: "removed"; paths: string[] }) => void;
  /** attempts at one sync when HEAD keeps moving under it */
  attempts?: number;
  /** a file changed here (`mine`) and in the volume (`theirs`) since both had `base` (null: it isn't known): both changes in
   *  one, or null: both files are kept (merge-both.ts). Without it, always both. `keepCopy`:
   *  as one, and `mine` as a conflict copy too */
  merge?: (path: string, base: Bytes | null, mine: Bytes, theirs: Bytes) => { bytes: Bytes; keepCopy?: true } | null;
  /** (`mine` came here by another way) whether it is, but for what it never had, an earlier version of the volume's: asked of
   *  each; null: only the very same bytes are */
  lacking?: (path: string, mine: Bytes) => ((was: Bytes) => boolean) | null;
};

/** How far one looks back for what a file here was in the volume once: snapshots, and versions of it read whole; and for how
 *  long in one pass, for all its files (ms): then the rest of the files go on, and the next pass looks on. */
export const EARLIER = { snapshots: 3000, reads: 200, ms: 5000 };

type Sought = { sha: string; from: string; at: string; last: string; n: number; reads: number };

/** A file put together with the volume's version `sha`, of `snapshot`. `is`: what it is once written, noted before that; left
 *  out once it is known to be written. */
type Joined = { sha: string; snapshot: string; is?: string };
/** (states no file has) */
const UNKNOWN = "?", STRANGER = "!";

/** What the volume no longer keeps: null. Any other failure ends this sync, to be tried again. */
const noLonger = (e: unknown): null => {
  if ((e instanceof CloudError && (e.status === 404 || e.status === 410)) || (e instanceof CoreError && e.kind === "MissingBlob")) return null;
  throw e;
};

export class VolumeSync {
  readonly vid: string;
  private readonly o: VolumeOptions;
  private readonly fetch: Fetch;
  private readonly record: BaseRecord;
  private readonly now: () => number;
  private subs = new Set<(s: SyncState) => void>();
  private last: SyncState = { state: "pulling" };
  private running: Promise<SyncState> | null = null;
  /** contents being let go of (letGo): no sync runs meanwhile */
  private letting: Promise<unknown> | null = null;
  private again = false;
  /** …since the record was last kept: a sync that begins again (Moved) then still knows its marks for those the record
   *  follows, and what the person deleted meanwhile for deleted */
  private get moves(): Moves { return this.journal.moves; }
  private moved(at: string, was: string | null, now: string | null) { this.journal.move([[at, was, now]]); }
  /** …and where a pull found or wrote each file, by its identity (in a folder that has none, those it found: by contents) */
  private readonly homes = new Map<string, Set<string>>();
  private readonly journal: Journal;
  /** the generation of the base this attempt has read or kept last */
  private from = 0;
  /** a sync of this one came to rest: its record isn't one the browser's storage has back from before */
  private rested = false;
  /** the HEAD this sync has asked for once more, for it may have been an older one */
  private asked: string | null = null;
  /** the files that base had as ones this device can't take */
  private knew = new Set<string>();
  /** the conflict copies made since a sync last ended in sync: a push split or retried, or an error, forgets none; nor does
   *  a page closed, for they are kept beside the base too (`noted`) */
  private conflicts: string[] = [];
  private unwatch: (() => void) | null = null;
  private repo: Repo | null;
  private kept = new Map<string, Bytes>();
  /** what the account keeps in Cloud, as far as the last push of this page knows */
  private stored: { used: number; max: number } | null = null;
  /** the account's limits left no room for a push: this sync sends only what deletes files */
  private full: CloudError | null = null;
  /** …nor for that */
  private fullToo = false;
  /** the packs read of late, while a sync runs */
  private parts: ReturnType<typeof keepParts>;
  /** the files left only in the volume for being unreadable here were tried again: once by this page (a newer one may take them) */
  private retried = false;
  /** how many bytes of index files are made one at most (fewer) */
  private most = INDEX.max;
  private merged: { of: string; bytes: Bytes } | null = null;
  /** …and it was said that they couldn't be */
  private unmerged = false;

  readonly files: Files;
  /** which file an error is of, by where it was thrown */
  private readonly blamed = new WeakMap<object, string>();
  /** the errors the folder gave, that one or any: none is the record's */
  private readonly given = new WeakSet<object>();
  /** the files with an error of their own: why, how often in a row, and when each is tried again */
  private readonly trouble = new Map<string, { why: string; n: number; at: number }>();
  /** those left out of this sync, and how many of them it has met itself */
  private leftOut = new Set<string>();
  /** …of the ones with an error, those whose mark couldn't be changed */
  private readonly unmarked = new Set<string>();
  private met = 0;
  /** entries are placed and marked one by one, to know which one can't be */
  private singly = false;
  /** so many files at most are sent at once, to find the one that is refused; null: all */
  private atMost: number | null = null;

  constructor(files: Files, o: VolumeOptions) {
    this.files = this.telling(files);
    this.o = o;
    this.vid = o.vid;
    this.repo = o.repo ?? null;
    // (the index files and snapshots read are kept while HEAD names them: each is what its name says, for good, and a
    //  look at a volume nothing changed in asks for its HEAD only, however many pushes it has had)
    const fetch = (this.parts = keepParts(volumeFetch(o.client, o.vid)));
    this.fetch = async (key, range) => {
      if (range || !/^(index|snapshots|before)\//.test(key)) return fetch(key, range);
      const had = this.kept.get(key);
      if (had) return had.slice();
      const id = key.slice(key.indexOf("/") + 1), index = key.startsWith("index/") ? o.index : this.searching ? o.past : undefined, whole = async (b: Bytes) => (await sha256(b)) === id;
      const here = await index?.get(id);
      if (here && (await whole(here))) { this.kept.set(key, here); return here.slice(); }
      const b = await fetch(key);
      // (one that came broken isn't: it is asked for again at the next look)
      if (await whole(b)) {
        this.kept.set(key, b);
        index?.put(id, b);
        if (index && index === o.past) this.past = true;
      }
      return b.slice();
    };
    this.record = o.record?.(this.baseKey()) ?? new TextRecord(o.store ?? defaultBaseStore(), this.baseKey());
    this.now = o.now ?? Date.now;
    this.journal = new Journal(this.record);
  }

  // ---- a file with an error of its own
  /** `e`, known from now on for an error of the file at p alone. */
  private of<E>(e: E, p: string): E {
    if (typeof e === "object" && e !== null) {
      this.given.add(e);
      if (!ofAll(e)) this.blamed.set(e, p);
    }
    return e;
  }
  /** `files`, whose errors say which file they are of. */
  private telling(files: Files): Files {
    const one = new Set(["sha", "read", "write", "put", "remove", "removeFolder", "rename", "renameEmpty", "owned", "foreign", "disown", "adopt", "which", "version"]);
    const each = <T>(k: "place" | "mark", pathOf: (x: T) => string) => async (l: T[]) => {
      const f = (x: T[]) => (files[k] as unknown as (x: T[]) => Promise<unknown[]>).call(files, x);
      const no = (e: unknown, p: string) => { if (k === "mark" && !ofAll(e)) this.unmarked.add(p); return this.of(e, p); }, skips = (p: string) => this.leftOut.has(p) && (k === "place" || this.unmarked.has(p));
      if (!this.singly && !l.some((x) => skips(pathOf(x)))) try { return await f(l); } catch (e) {
        if (l.length === 1) throw no(e, pathOf(l[0]));
        if (l.length === 0 || ofAll(e)) throw e;
        this.singly = true;
        throw new Moved();
      }
      const out: unknown[] = [];
      // (one that can't be stays as it is, as one changed meanwhile would. That of a file left out for anything else goes on
      //  saying what the volume has: else list and record would belong together no more, and nothing here be taken for deleted)
      for (const x of l) out.push(skips(pathOf(x)) ? false : (await f([x]).catch((e) => { throw no(e, pathOf(x)); }))[0]);
      return out;
    };
    // (of nothing, not of `files`: a proxy may not give another function for one that is read-only there)
    return new Proxy({} as Files, {
      set: (_, k, v) => Reflect.set(files, k, v), // (a method put in another's place, as the tests do)
      get: (_, k) => {
        const t = files, v = Reflect.get(t, k, t);
        if (typeof v !== "function") return v;
        if (k === "mark") return each("mark", (c: { was: Marked }) => c.was.path);
        if (k === "place") return each("place", (c: { path: string }) => c.path);
        // (nobody asks which are bad: they are skipped)
        if (k === "list") return (skipped?: Set<string>, others?: Set<string>, apart?: Set<string>, idents?: Map<string, string>, marks?: Marked[], empty?: Set<string>, back?: Map<string, string>, bad = new Map<string, unknown>()) => (v as Files["list"]).call(t, skipped, others, apart, idents, marks, empty, back, bad);
        if (!one.has(k as string)) return v.bind(t);
        return async (p: string, ...more: unknown[]) => { try { return await v.call(t, p, ...more); } catch (e) { throw this.of(e, p); } };
      },
    });
  }
  /** Whether the sync goes on without the file that `e` is an error of: the one place that says so. */
  private leaveOut(e: unknown): boolean {
    const p = typeof e === "object" && e !== null ? this.blamed.get(e) : undefined;
    if (p === undefined || this.leftOut.has(p)) return false;
    const n = (this.trouble.get(p)?.n ?? 0) + 1, why = e instanceof Error ? e.message : String(e);
    this.trouble.set(p, { why, n, at: performance.now() + (this.o.pause ?? PAUSE)(n) });
    this.atMost = null;
    if (++this.met > FEW) return false;
    this.leftOut.add(p);
    return true;
  }

  // ---- making and opening a volume
  /** A new volume for `passphrase`: its config and its one key file (at the core's KDF floor or above). */
  static async create(client: CloudClient, core: Core, passphrase: string): Promise<string> {
    const config = await core.createConfig(), key = await core.createKey(passphrase);
    const made = await client.createVolume({ sealed_meta: "", config: b64(config), key_commitment: await sha256(key), key: b64(key) });
    return made.vid;
  }

  /** The volume's repository, unlocked by `passphrase` with one of its key files; CoreError BadKey if none opens. */
  static async open(client: CloudClient, core: Core, vid: string, passphrase: string): Promise<Repo> {
    const config = await client.read(vid, "config");
    const ids = await client.keys(vid);
    if (ids.length === 0) throw new CoreError("BadKey", "this volume has no key file");
    let last: unknown;
    for (const id of ids) {
      try {
        return await core.open(config, await client.read(vid, "keys", id), passphrase);
      } catch (e) {
        if (!(e instanceof CoreError && e.kind === "BadKey")) throw e;
        last = e;
      }
    }
    throw last;
  }

  // ---- state
  onState(f: (s: SyncState) => void): () => void {
    this.subs.add(f);
    f(this.last);
    return () => this.subs.delete(f);
  }
  get state(): SyncState {
    return this.last;
  }
  private tell(s: SyncState): SyncState {
    this.last = s;
    if (s.state === "idle") this.retried = true;
    for (const f of this.subs) f(s);
    return s;
  }

  /** The volume's repository, unlocked, or null: locked again. */
  setRepo(repo: Repo | null) {
    this.repo = repo;
  }
  get unlocked(): boolean {
    return this.repo !== null;
  }
  /** A sync is running. */
  get busy(): boolean {
    return this.running !== null || this.letting !== null;
  }

  /** Resolves once no sync runs. */
  async ended(): Promise<void> {
    while (this.running ?? this.letting) await (this.running ?? this.letting)!.catch(() => {});
  }

  /** What other tabs have agreed on since is known from here on. (Not while a sync runs here: it goes by what it began with,
   *  and finds out by itself) */
  async fresh(): Promise<void> {
    if (!this.running) await this.record.fresh();
  }
  /** What this device and the volume last agreed on: the volume's generation, and each file's SHA-256. */
  agreed(): { generation: number; snapshot: string | null; files: Record<string, string> } | null {
    const b = this.loadBase();
    return b && { generation: b.generation, snapshot: b.snapshot, files: b.files };
  }
  /** What the person has removed or renamed here and the volume hasn't yet is kept as theirs, whoever is signed in here before
   *  the next sync (no sync may run, in any tab). */
  async keepRemoved(): Promise<void> {
    const { base, by, local, missing } = await this.look(), was = base?.removed ?? [];
    // (one whose file is here again isn't removed any more: if it goes later, that may be somebody else's doing)
    const had = new Set(was.filter((p) => !local.has(p))), more: string[] = [];
    for (const p of missing) if (!had.has(p) && !(await this.files.foreign?.(p, whoseIn(base, by, p)))) more.push(p);
    if (!base || (!more.length && had.size === was.length)) return;
    const { removed: _, ...rest } = base, all = [...had, ...more];
    this.record.keep({ ...rest, ...(all.length ? { removed: all } : {}) });
    await this.record.kept();
  }
  /** The copies here of the files `wiped`, at these SHA-256s, are about to be deleted (no sync may run, in any tab): none of
   *  them missing from here on was deleted by the person. What the person did and the volume hasn't yet stays known, with the
   *  version it was done to: a file they removed or renamed is still to be removed there, unless it is changed there first;
   *  one they changed is still a change of that version. The next sync reads the volume from the start, once that's no older
   *  than what this device has seen (`seen`). Throws, with everything as it was, when that can't be kept. Which of them may go:
   *  one that a sync had removed and that was put back here is the person's, and stays, new to the volume from here on. */
  async forget(wiped: ReadonlyMap<string, string>): Promise<Map<string, string>> {
    const { base, baseFiles, by, marks, agree, local, skipped, known, missing, back } = await this.look(), files: Record<string, string> = Object.create(null), removed: string[] = [];
    // (a file listed here without its contents says itself what it is, and what was done to it: not in the record)
    for (const p of new Set([...Object.keys(baseFiles), ...(base ? this.journal.states(base).keys() : [])])) {
      const sha = local.get(p);
      if (p in (base?.owed ?? {}) || (sha !== undefined && (wiped.get(p) === sha || known(p).every((x) => x === null)))) continue;
      const agreed: string | undefined = baseFiles[p];
      if (!base || isToken(agreed) || isToken(sha)) continue;
      if (sha !== undefined) { const was = known(p).includes(sha) ? sha : agreed; if (was !== undefined) files[p] = was; }
      else if (agreed === undefined) continue;
      else if (skipped.has(p)) files[p] = agreed;
      else if (missing.includes(p) && (base.removed?.includes(p) || !(await this.files.foreign?.(p, whoseIn(base, by, p))))) { files[p] = agreed; removed.push(p); }
    }
    const owed = Object.fromEntries(Object.entries(base?.owed ?? {}).filter(([p]) => local.has(p) && !back.has(p)));
    const seen = seenIn(base);
    const next: Base = { generation: 0, snapshot: null, files, ...(Object.keys(owed).length ? { owed } : {}), ...(removed.length ? { removed } : {}), ...(base?.idents ? { idents: Object.fromEntries(Object.entries(base.idents).filter(([p, [sha]]) => [files[p] ?? owed[p]].flat().includes(sha))) } : {}), ...(seen ? { seen } : {}), ...(base?.key ? { key: base.key } : {}) };
    await this.record.kept(); // (all of before: what is unsaid below is this alone)
    // (the entries that say what the person did stay, and the record is of those: else what is gone with the clearing would
    //  look like a loss, after which nothing counts as deleted or moved. Cut off before all the others are gone, it does)
    const cloud = agree ? withMarks(next, marks.filter((m) => m.trashed || m.path !== m.mark.at), new Map()).sum : UNSURE;
    if (cloud) next.cloud = cloud;
    // (the record first: the journal of another says nothing)
    this.record.keep(Object.keys(files).length || next.owed || cloud || seen ? next : null);
    this.taking([], (p) => !(p in owed));
    for (const w of RECORD_TEXTS) if (w !== ":taking") this.record.write(w, "");
    await this.record.kept().catch(async (e) => {
      this.record.unsaid?.();
      await this.record.fresh().catch(() => {}); // (`agreed` is as it was)
      throw e;
    });
    return new Map([...wiped].filter(([p, sha]) => local.get(p) === sha && known(p).includes(sha)));
  }

  /** What was agreed until now was agreed with another volume than this one is, by another key: none of it counts any more. The
   *  next look is a first one: a file here that the volume hasn't is a change to send, never one that was deleted there, and
   *  of one that both have in two versions both are kept. */
  private async beginAnew(): Promise<void> {
    this.record.keep(null);
    // (the conflict copies that are still to be told of are there all the same)
    for (const w of RECORD_TEXTS) if (w !== ":copies") this.record.write(w, "");
    await this.record.kept();
  }

  /** The contents of these files (path -> SHA-256) are let go of here, each only where the volume has them just so, as the
   *  record and the folder say now; the files stay listed. None unless the last sync of this one came to rest: a record that is
   *  an older one again would have files the volume no longer has. Nor one that a commit was to change that no answer came for.
   *  No other tab may sync meanwhile; a sync of this one's is waited for, and waits. Which were. The record says so before
   *  any goes: cut off between the two, the volume is listed again, and nothing missing here was a removal. `since`: one used
   *  then or later stays (Files.letGo). (A file another device has since deleted, which no sync here knows
   *  of yet, goes too: it is in that one's Trash and in the volume's earlier versions, not in this one's Trash.) */
  async letGo(files: ReadonlyMap<string, string>, since?: number): Promise<string[]> {
    if (this.repo?.turns) throw new Error(NOT_BEFORE);
    while (this.running ?? this.letting) await (this.running ?? this.letting)!.catch(() => {});
    const now = this.lettingGo(files, since).finally(() => { this.letting = null; });
    this.letting = now;
    return now;
  }
  private async lettingGo(files: ReadonlyMap<string, string>, since?: number): Promise<string[]> {
    if (!this.files.letGo || !this.rested) return [];
    const { base, baseFiles, by, agree, local, known } = await this.look();
    if (!base?.snapshot || !agree) return [];
    const { snapshot } = base, unanswered = this.journal.unanswered(base), sure = [...files].filter(([p, sha]) => !unanswered.has(p) && base.files[p] === sha && local.get(p) === sha && !by.has(p) && known(p).every((x) => x === sha)
      && !(p in (base.owed ?? {})) && !(p in (base.unread ?? {})) && !base.twins?.includes(p));
    if (sure.length === 0) return [];
    // (until the record is kept: one that couldn't be is followed by none, before a sync has put it right)
    this.rested = false;
    this.from = base.generation;
    // (nor does the journal say more of them than the record: their contents, which it may know, aren't missed from now on)
    this.journal.leave(base, sure.map(([p]) => p));
    const next: Record<string, string> = Object.assign(Object.create(null), baseFiles);
    for (const [p] of sure) next[p] = tokenOf({ at: p, v: snapshot });
    this.saveBase({ ...base, files: next }, () => {});
    await this.record.kept();
    const gone = await this.files.letGo(sure.map(([path, sha]) => ({ path, sha, mark: { at: path, v: snapshot } })), since);
    if (gone.includes(false)) {
      for (const [i, [p, sha]] of sure.entries()) if (!gone[i]) next[p] = sha;
      this.saveBase({ ...base, files: next }, () => {});
      await this.record.kept();
    }
    this.rested = true;
    return sure.filter((_, i) => gone[i]).map(([p]) => p);
  }

  /** Whether this device has synced this folder with this volume before. */
  hasBase(): boolean {
    return this.loadBase() !== null;
  }

  /** This device's changes the volume doesn't have yet, as far as this device knows (no request): every file written,
   *  made or removed here since the last sync agreed, but for what a sync itself did (its journal). Files over the core's
   *  per-file limit count (they never go up). `shas`: what each is now, null for removed. */
  async pending(): Promise<{ count: number; paths: string[]; shas: Record<string, string | null> }> {
    const { local, known, missing } = await this.look(), shas: Record<string, string | null> = Object.create(null);
    for (const [p, sha] of local) if (!known(p).includes(sha)) shas[p] = sha;
    for (const p of missing) shas[p] = null;
    const paths = Object.keys(shas).sort();
    return { count: paths.length, paths, shas };
  }
  /** The folder as it is now against what was last agreed: what each file may be here without the person having changed it
   *  (`known`), and those they removed (`missing`). */
  private async look() {
    let skipped = new Set<string>(), others = new Set<string>(), apart = new Set<string>(), local = new Map<string, string>(), base: Base | null = null, marks: Marked[] = [], takenBack = new Map<string, string>();
    // (a sync, this tab's or another's, may keep a new base while the files are listed: listed again then)
    for (let tries = 0; tries < 3; tries++) {
      await this.fresh();
      const at = this.record.mark();
      [skipped, others, apart, marks, takenBack] = [new Set(), new Set(), new Set(), [], new Map()];
      local = await this.files.list(skipped, others, apart, undefined, marks, undefined, takenBack);
      await this.fresh();
      base = this.loadBase();
      if (this.record.mark() === at) break;
    }
    const did = this.journal.states(base), { files: baseFiles, by, agree } = withMarks(base, marks, this.moves);
    const said = (p: string): States => also(did.get(p) ?? stateIn(base && { ...base, files: baseFiles }, p), by, p), { back } = await this.putBack(local, base, did, said);
    const known = (p: string): States => (back.has(p) ? [null] : said(p));
    // (a list and a record that don't belong together say of nothing that it was removed: see attempt)
    const missing = !agree ? [] : Object.keys(baseFiles).filter((p) => {
      if (local.has(p) || skipped.has(p) || (apart.has(p) && !takenBack.has(p)) || known(p).includes(null) || p in (base?.unread ?? {})) return false;
      return !this.files.unsynced?.(p) && ![...others].some((q) => q === p || inWay(q, p, this.files.lookalikes === true) !== null);
    });
    return { base, baseFiles, by, marks, agree, local, skipped, known, missing, back };
  }
  /** Of the files here that a sync was to remove, and was cut off: those that aren't the ones it meant (Files.version). It had
   *  removed them, and the person has put them back since, from Trash or from where they had been moved to, or something wrote
   *  them again: the same bytes or not, they are the person's. So is one of which it can't be told (a record from before it was
   *  written down): it stays. `meant`: of the others, which file it is. */
  private async putBack(local: ReadonlyMap<string, string>, base: Base | null, did: ReadonlyMap<string, States>, said: (p: string) => States): Promise<{ back: Set<string>; meant: Map<string, string> }> {
    const back = new Set<string>(), meant = new Map<string, string>(), old = !this.record.text(":taking"), noted = this.taken();
    if (this.files.version) for (const p of new Set([...Object.keys(base?.owed ?? {}), ...did.keys()])) {
      const sha = local.get(p), states = said(p);
      // (…removed as a sync has it, or to be. With nothing ever written down here, a line that ends with "none" may say so.
      //  Not one listed here without its contents: its mark says what was done to it)
      if (sha === undefined || isToken(sha) || !states.includes(sha) || !(p in (base?.owed ?? {}) || (states.includes(null) && (noted.has(p) || (old && states.at(-1) === null))))) continue;
      const is = await this.files.version(p);
      if (is !== null && is === noted.get(p)) meant.set(p, is); else if (is !== null) back.add(p);
    }
    return { back, meant };
  }
  /** Which files a sync is about to remove, by their path: as they are (Files.version). Kept beside the base; never empty once
   *  written: a record there says that every removal since was written down. */
  private taken(): Map<string, string> {
    try { return new Map(Object.entries(JSON.parse(this.record.text(":taking") || "{}") as Record<string, string>)); } catch { return new Map(); }
  }
  /** …with `more`, before any of them goes, and without those that are `over`. Throws if `more` can't be kept, or the record's
   *  `kept` does: then none goes. */
  private taking(more: Iterable<[string, string]>, over: (p: string, is: string) => boolean = () => false) {
    const added = [...more], had = this.record.text(":taking"), next = JSON.stringify(Object.fromEntries([...[...this.taken()].filter(([p, is]) => !over(p, is)), ...added]));
    if (next !== had) try { this.record.write(":taking", next); } catch (e) {
      try { this.record.write(":taking", had); } catch {} // (a store may say what it couldn't keep, for as long as the page is open)
      if (added.length) throw e;
    }
  }

  /** What the record of this folder, on this device, with this volume is kept under. */
  baseKey() {
    const key = `sagebrush-cloud-volume:${this.vid}:${this.o.device}`;
    return this.files.scope === undefined ? key : `sagebrush-cloud-folder:${JSON.stringify([this.vid, this.o.device, this.files.scope])}`;
  }
  private loadBase(): Base | null {
    return this.record.base();
  }
  /** Keeps `b`, unless another tab of this folder has kept one later than this attempt's (`from`): then that stands, and
   *  the attempt starts again from it, for what that tab did here isn't known to this one. (Read, then written: two tabs saving at the same instant can still cross.) */
  private saveBase(b: Base, then = (x: Base) => this.journal.moved(x)) {
    const kept = this.loadBase();
    if (kept && kept.generation > this.from) {
      this.journal.moved(kept, true);
      throw new Moved();
    }
    // (a file another tab found, since this attempt began, that this device can't take: still one, or it would be missed here
    //  as deleted)
    for (const [p, sha] of Object.entries(kept?.unread ?? {})) if (!this.knew.has(p) && !(p in (b.unread ?? {})) && p in b.files && b.files[p] === kept!.files[p]) (b.unread ??= Object.create(null) as Record<string, string>)[p] = sha;
    this.journal.making(() => this.record.keep(asKept(b)));
    // (what a push moved from a path the volume still has a file at stays known, for as long as the record has that file)
    //  (…and of one left out: its entry may be as it was, or as it was to be)
    for (const [at, m] of this.moves) if (this.leftOut.has(at)) continue; else if (!m.sent || m.was === null || b.files[at] !== m.was) this.moves.delete(at);
    this.from = b.generation;
    this.walked.clear();
    then(b);
  }

  /** What was put together here since `b` was kept (VolumeOptions.merge), and with which version of the volume's. It says
   *  nothing beside another base. */
  private joined(b: Base | null): Record<string, Joined> {
    const at = b?.snapshot ?? null, files: Record<string, Joined> = Object.create(null);
    try {
      const kept = JSON.parse(this.record.text(":joined") || "null");
      if (kept && at !== null && kept.base === at) Object.assign(files, kept.files);
    } catch {}
    return files;
  }
  /** …with `p`. False: the store refuses it. */
  private join(b: Base | null, p: string, now: Joined): boolean {
    if (!b?.snapshot) return false;
    try { this.record.write(":joined", JSON.stringify({ base: b.snapshot, files: { ...this.joined(b), [p]: now } })); return true; } catch { return false; }
  }
  /** Whether that note is written. (Nothing is put together where the store is one to go by and refuses it) */
  private async noteKept(): Promise<boolean> {
    try { await this.record.kept(); return true; } catch (e) { if (e instanceof Moved || this.record.sure) throw e; return false; }
  }
  /** The file at `p` was put together with `j`'s version: that one is what both sides have of it from here on. (The journal
   *  first: with the note as it is before, a page closed in between finds the file as `j.is`, or keeps both) */
  private isJoined(b: Base | null, p: string, { sha, snapshot }: Joined) {
    this.journal.settle(p, [sha]);
    if (this.journal.flush()) this.join(b, p, { sha, snapshot });
  }

  /** The conflict copies kept beside the base, `more` added and `less` taken out. (A store that refuses it: this page still
   *  has them) */
  private noted(more: string[] = [], less: string[] = []): string[] {
    let kept: string[] = [];
    try { kept = JSON.parse(this.record.text(":copies") || "[]"); } catch {}
    if (!Array.isArray(kept)) kept = [];
    const now = [...new Set([...kept, ...more])].filter((c) => !less.includes(c));
    if (now.length !== kept.length || now.some((c, i) => c !== kept[i])) try { this.record.write(":copies", now.length ? JSON.stringify(now) : ""); } catch {}
    return now;
  }

  /** Sync now, and again after every local change (Files.watch). The page also calls sync() on the account
   *  socket's volume_head notice. */
  start(): Promise<SyncState> {
    this.unwatch ??= this.files.watch?.(() => void this.sync()) ?? null;
    return this.sync();
  }
  stop() {
    this.unwatch?.();
    this.unwatch = null;
  }

  /** One sync, or the one running (and one more after it, if this was asked for while it ran). */
  sync(): Promise<SyncState> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      await this.letting?.catch(() => {});
      let s: SyncState;
      const told: string[] = [];
      // (the copies noted are in the record: read first. One that can't be read says so below)
      await this.record.fresh().catch(() => {});
      this.conflicts = [...new Set([...this.conflicts, ...this.noted()])];
      let rounds = 0;
      this.leftOut = this.journal.leftOut = new Set([...this.trouble].filter(([, t]) => t.at > performance.now()).map(([p]) => p));
      this.met = 0;
      this.singly = false;
      this.atMost = null;
      do {
        this.again = this.stepped = false;
        this.waits.clear();
        s = await this.once();
        if (s.state === "idle") this.looked();
        if (s.state === "idle") for (const p of [...this.trouble.keys()]) if (!this.leftOut.has(p)) { this.trouble.delete(p); this.unmarked.delete(p); }
        for (const c of this.conflicts) if (!told.includes(c)) told.push(c);
        // (a folder with more than this copy holds, which this very pull made room in: looked at whole, once)
        if (rounds === 0 && s.state === "idle" && s.over && (await this.withRoom(s.over)).length) this.again = true;
      } while (this.again && s.state === "idle" && ++rounds < ROUNDS);
      if (s.state === "idle") {
        this.noted([], told);
        this.conflicts = [];
        if (this.back.length && !this.again) await this.files.tookBack?.(this.back);
      }
      return s;
    })().finally(() => { this.running = null; this.parts.clear(); });
    return this.running;
  }

  /** what the attempt that ran last listed as taken back (Files.list) */
  private back: string[] = [];

  private async once(): Promise<SyncState> {
    const attempts = this.o.attempts ?? 5;
    this.full = null;
    this.fullToo = false;
    this.asked = null;
    this.rested = false; // (until it does: a pull cut short has listed files of a later snapshot than the record's)
    try {
      for (let i = 0; i < attempts; ) {
        const r = await this.attempt().catch((e) => { this.journal.flush(); this.journal.yield(this.loadBase()); if (e instanceof Moved) return "moved" as const; if (this.leaveOut(e)) return "more" as const; throw e; });
        // (a push split because the core refused it whole: the rest is pushed next, not counted as a retry)
        if (r === "more") continue;
        if (r !== "moved") return r;
        i++;
      }
      return this.tell({ state: "error", message: "the volume kept changing during the sync; it will be tried again" });
    } catch (e) {
      if (e instanceof CloudError && (e.status === 404 || e.status === 410) && e.code !== "gone")
        return this.tell({ state: "volume-missing", status: e.status });
      if (e instanceof CloudError && e.full) return this.tell({ state: "error", message: fullWords(e.full, this.fullToo), full: true });
      const quota = (e as { name?: string })?.name === "QuotaExceededError" || /quota/i.test(String((e as Error)?.message ?? ""));
      return this.tell({ state: "error", message: e instanceof Error ? e.message : String(e), ...(quota ? { quota: true as const } : {}), ...((e as { code?: string })?.code === "key_waits" ? { waits: true as const } : {}), ...(e instanceof CloudError && (e.code === "device" || e.code === "removed") ? { access: true as const } : {}) });
    }
  }

  /** One pass: pull and merge, then push. "moved" when HEAD moved under the commit (start again); "more" when only
   *  part of our changes fit one push (the core's TooLarge: over its packs or index files per snapshot). */
  private async attempt(): Promise<SyncState | "moved" | "more"> {
    if (this.o.listOnly && this.repo?.turns) throw new Error(NOT_BEFORE);
    const { client, device } = this.o, repo = this.repo;
    if (!repo) throw new CoreError("BadKey", "this volume isn't unlocked here yet");
    this.tell({ state: "pulling" });
    // (any error from here on removes nothing and leaves the base where it was: it propagates to once())
    const head = await client.head(this.vid);
    if (head.generation > 0 && !head.snapshot) throw new CoreError("CorruptBlob", "the volume HEAD has no snapshot");
    try { await repo.loadIndex(head.index, this.fetch, head); } catch (e) {
      const { why, accept } = e as { why?: string; accept?: () => Promise<void> };
      if (why === "earlier_other" && accept) { await this.beginAnew(); await accept(); this.o.told?.({ what: "other_key" }); return "moved"; }
      if (!(e instanceof CoreError && e.kind === "MissingBlob")) throw e;
      // (another browser may have written the list anew meanwhile, and its old files are no more)
      if ((await client.head(this.vid)).generation !== head.generation) return "moved";
      throw new Damaged(this.vid);
    }
    const headSnap: Snapshot | null = head.snapshot ? await repo.snapshot(head.snapshot, this.fetch) : null;
    const headNames = new Set([...head.index.map((id) => `index/${id}`), `snapshots/${head.snapshot}`, `before/${head.before}`]);
    this.parts.clear();
    const journal = this.journal;
    await this.record.fresh();
    let base = this.loadBase();
    // (this HEAD is older than the base: another tab synced on past it while it was on its way, or the server says less than
    // it has said before. Compared with it, everything since would be undone here)
    if (base && base.generation > head.generation) throw new Moved();
    // (nor is it by an earlier key again, once this device has seen it under a later one: who was removed since has the earlier,
    //  so what is under it now may be anybody's, whatever time it says)
    if (base && (base.key ?? 1) > (head.key_gen ?? 1)) throw new Error("Cloud gave these files under an older key than this device has seen, so nothing was changed here");
    // (what an older HEAD doesn't name is kept, and all when it names none)
    if (head.index.length) for (const k of this.kept.keys()) if (!headNames.has(k)) this.kept.delete(k);
    if (head.index.length) this.o.index?.only(head.index);
    journal.open(base);
    this.from = base?.generation ?? 0;
    this.knew = new Set(Object.keys(base?.unread ?? {}));
    const same = base !== null && base.snapshot === head.snapshot;
    // (a commit of ours that landed, its reply lost: agreed, as the reply would have made it, before anything is compared)
    const landed = head.snapshot !== (base?.snapshot ?? null) && headSnap ? await this.landed(headSnap, base?.snapshot ?? null) : null;
    if (landed) {
      // (marks that aren't those the base follows say nothing sure of the volume: it is listed again)
      const were = await this.marks(), marked = withMarks(base, were, this.moves), files: Record<string, string> = marked.agree ? marked.files : Object.assign(Object.create(null), base?.files);
      // (a file sent under a new name while its old one stays: its one entry says the new one, if the page was closed right
      //  after that was written there. The volume has the old one still, and only the journal knows)
      if (marked.agree) for (const [p, { was }] of this.moves) if (was !== null && files[p] === undefined && !Object.hasOwn(landed.sent.files, p)) files[p] = was;
      for (const [p, sha] of Object.entries(landed.sent.files)) {
        if (sha === null) delete files[p];
        else files[p] = isToken(sha) ? tokenOf({ at: p, v: landed.sent.snapshot }) : sha;
      }
      // (what it said of a path is the volume's by now: nothing there that this device couldn't take)
      const unread = base?.unread && Object.fromEntries(Object.entries(base.unread).filter(([p]) => !Object.hasOwn(landed.sent.files, p)));
      const left = await this.stamp(landed.sent, were, marked.agree ? undefined : landed.since);
      base = { ...base, generation: (base?.generation ?? 0) + 1, snapshot: landed.sent.snapshot, time: landed.time, files, away: base?.away?.filter((p) => !Object.hasOwn(landed.sent.files, p)), ...(unread ? { unread } : {}), ...(landed.sent.idents ? { idents: { ...base?.idents, ...landed.sent.idents } } : {}), cloud: marked.agree ? undefined : UNSURE };
      try {
        this.saveBase(base, (b) => journal.landed(b));
        await this.record.kept();
        await this.apartFrom(left, files);
      } catch (e) {
        if (e instanceof Moved || this.record.sure) throw e; // (a store that refuses it: found again by the next attempt)
      }
      base = asKept(base);
    }
    // (a HEAD's number is only what the server says: which of two snapshots is the later one is in the snapshots. One from
    //  before the base would undo here, and on each device, everything since)
    //  (nor one with nothing in it yet, for a device that let go of its copies)
    const seen = seenIn(base);
    if (seen && (headSnap ? !(await this.follows(headSnap, seen.snapshot, seen.time)) : !base!.snapshot)) throw new Error("Cloud gave an older version of these files than this device has seen, so nothing was changed here");
    const skipped = new Set<string>(), others = new Set<string>(), apart = new Set<string>(), lookalikes = this.files.lookalikes === true;
    const marks: Marked[] = [];
    const empty = new Set<string>();
    const { leftOut } = this;
    const asListed = new Map<string, string>(); // (what the ones left out have here, where that could be read)
    const whose = new Map<string, Ident>(), list: Files["list"] = async (skipped, others, apart, _, marks, empty, back) => {
      const ids = new Map<string, string>(), bad = new Map<string, unknown>(), l = await this.files.list(skipped, others, apart, ids, marks, empty, back, bad);
      for (const [p, e] of bad) if (!leftOut.has(p)) throw this.of(e, p);
      for (const [p, id] of ids) if (l.has(p)) whose.set(p, [l.get(p)!, id]);
      // (one left out is there, and no more is said of it: as one that is still to be listed)
      // (…nor is one of them said to be taken back: it is still in the volume, and goes once it isn't left out)
      for (const p of leftOut) { asListed.delete(p); if (l.has(p)) asListed.set(p, l.get(p)!); if (l.delete(p) || apart?.delete(p)) skipped?.add(p); back?.delete(p); }
      return l;
    };
    // (what the person took back: gone from the volume by their word, though a file is here, which isn't its any more)
    const takenBack = new Map<string, string>(), local = await list(skipped, others, apart, undefined, marks, empty, takenBack), first = new Map([...whose].map(([p, [, id]]) => [p, id]));
    this.back = [...takenBack.values()];
    // (what this device last agreed on: its record, and what the files listed here without their contents say themselves)
    const recorded: Record<string, string> = base?.files ?? Object.create(null), { files: baseFiles, by, agree, early } = withMarks(base, marks, this.moves, local);
    // (one deleted from Trash too whose file was listed here again since: that entry says what becomes of it, and no more this)
    // (…nor does one the volume has no more, with nothing of it on its way there)
    const told = marks.filter((m) => m.gone && (m.mark.out || by.get(m.mark.at)?.trashed === false));
    if (told.length) await this.files.mark?.(told.map((was) => ({ was, mark: { ...was.mark, out: true } })));
    const owed: Record<string, string | string[]> = Object.assign(Object.create(null), base?.owed);
    // (what p may have here without the person having changed it)
    const said = (p: string): States => also(journal.did.get(p) ?? [baseFiles[p] ?? owed[p] ?? null].flat(), by, p);
    const known = (p: string): States => (back.has(p) ? [null] : said(p));
    // (another tab on this folder may have changed it since the base was read: its lines are known from here. A base it kept
    // meanwhile starts this again at the first change made here, or at the base kept below)
    journal.look();
    const mine = this.taken(), { back, meant } = await this.putBack(local, base, journal.did, said);
    // (removed by a sync that saw a later HEAD than this one, which has them still: another tab's. Asked once more; the same
    //  again, then none is later: they were put back, and are what the volume has)
    if (same && this.asked !== head.snapshot && [...back].some((p) => baseFiles[p] === local.get(p))) { this.asked = head.snapshot; throw new Moved(); }
    if (this.files.version) this.taking(Array.from(back, (p) => [p, this.taken().get(p) ?? ""]));
    for (const p of back) if (!mine.has(p)) mine.set(p, "");
    // (what an attempt cut short put together with a later version than the base's: that one is what both sides have of it,
    //  where the file is known to have been written. Else what the person started from isn't known: whatever is there, but
    //  for that version itself, is their change, and never put together with another)
    const joined = this.joined(base);
    for (const p in joined) {
      const j = joined[p], now = local.get(p);
      if (!(p in baseFiles)) { delete joined[p]; continue; }
      if (j.is !== undefined && now !== j.is && now !== j.sha) {
        delete joined[p];
        journal.settle(p, [UNKNOWN, j.sha], []);
        continue;
      }
      baseFiles[p] = j.sha;
      if (j.is !== undefined) this.isJoined(base, p, j);
    }
    /** where a pull cut short may have written another version than the one both had: what the person changed isn't known */
    const unsure = new Set([...journal.did].filter(([p, was]) => was.length !== 1 || was[0] !== (baseFiles[p] ?? null)).map(([p]) => p));
    const away = new Set(base?.away), wasAway = new Set(away);
    // (the folders whose files aren't all listed here, for there are more than this copy holds: `Base.over`. What the volume
    //  has in one and this copy doesn't is neither gone nor made here: asked of the volume itself. Once one has room again it
    //  is looked at whole)
    const over = new Set(base?.over), wasOver = new Set(over), of = (s: Set<string>, p: string) => s.has(EVERY) || s.has(dirOf(p)), beyond = (p: string) => of(over, p);
    let whole = !agree;
    const room: string[] = [];
    for (const d of await this.withRoom(over)) { over.delete(d); if (d === EVERY) whole = true; else room.push(d); }
    const isOver = (d: string) => { over.add(d); if (over.size > OVER_MOST) { over.clear(); over.add(EVERY); } };
    // (whether something here that isn't synced, or isn't downloaded, has p's name or is in the way of it)
    const as = (p: string) => this.files.listed?.(p) ?? p;
    const stands = (q: string, p: string) => q === as(p) || inWay(q, as(p), lookalikes) !== null;
    const isTaken = (p: string) => [...others].some((q) => stands(q, p));

    /** A sync itself took these contents from p, where they were till then: that they aren't there says nothing of a file moved. */
    const noMore = (p: string, was: string | null) => { if (!this.files.which && was !== null) this.homes.get(was)?.delete(p); };
    /** p has these contents of the volume's (or of both) by this pull, found there or put there: the one place that notes it,
     *  whatever way it was. `ids`: which file that is, asked before anything was written, for it may be moved as soon as it is;
     *  in a folder whose files have no identity it goes by the contents. `was`: what it wrote these over */
    const isHome = (p: string, sha: string, ids: string[], was: string | null = null) => {
      if (was !== sha) noMore(p, was);
      for (const key of this.files.which ? ids : [sha]) this.homes.set(key, (this.homes.get(key) ?? new Set()).add(p));
    };
    // (a file a sync made here and was stopped before saying whose it is: the volume's, whatever was done to it since. Known
    //  by its identity alone: any file may have those bytes, and it may be somewhere else by now)
    // (`madeAt`: that sync made it at this name, so at any other it was moved there by the person)
    const madeAt = (ident: string) => { for (const [q, l] of journal.unsaidAt()) if (l.includes(ident)) isHome(q, "", [ident]); };
    const takeUp = async (p: string): Promise<string | null> => {
      if (!this.files.adopt) return null;
      journal.look(); // (another tab's may be the sync that made it)
      const idents = journal.unsaid(), ident = idents.length ? await this.files.adopt(p, idents) : null;
      if (ident === null || !(await this.files.owned?.(p))) return null;
      madeAt(ident);
      journal.said(ident, true);
      const sha = await this.files.sha(p);
      if (sha !== null) { apart.delete(p); whose.set(p, [sha, ident]); }
      return sha;
    };
    for (const p of [...apart]) {
      const sha = await takeUp(p);
      if (sha !== null) local.set(p, sha);
    }
    // (one that was said to be the volume's before the sync was stopped: no more to be known by its identity. Here, or under
    //  another name by now, or in Trash: it was made then, and what became of it since is the person's doing)
    const at = new Map([...whose].map(([p, [, id]]) => [id, p]));
    for (const [p, idents] of journal.unsaidAt()) {
      const ident = idents.find((id) => at.has(id)) ?? (local.has(p) ? await this.files.which?.(p, idents) : null) ?? (await this.files.trashed?.(idents))?.ident;
      if (ident) madeAt(ident), journal.said(ident, true);
    }
    // (…and one written over, or not, that is elsewhere: it was, if that file has those contents wherever it is now)
    for (const [p, was] of journal.did) {
      if (was.length < 2 || skipped.has(p) || apart.has(p)) continue;
      // (listed last, and that entry is there: it was. `also` says what its contents are by now)
      const m = by.get(p)?.mark, t = m && tokenOf(m);
      if (t && t === was.at(-1)) { journal.settle(p, [t], []); continue; }
      const l = [...journal.identsAt(p), ...whoseIn(base, by, p)], q = l.map((id) => at.get(id)).find((x) => x !== undefined);
      if (q === p || (local.has(p) && !whose.has(p))) continue;
      // (about to be taken off here, and in Trash: by that sync, or by the person. Not known, so if the volume has it, it is back)
      if (q === undefined && was.at(-1) === null) continue;
      const sha = q !== undefined ? whose.get(q)![0] : l.length ? (await this.files.trashed?.(l, p))?.sha : null;
      if (sha && was.includes(sha)) journal.settle(p, [sha]);
    }
    // (what is at a path is the volume's if it is the very file that the record has there, or one that this sync made. Its
    //  bytes say nothing: any other file with the same is a change of the person's)
    const stranger = (p: string, ident: string | null | undefined) => {
      const l = [...journal.identsAt(p), ...whoseIn(base, by, p)];
      // (a record of before identities were kept has none)
      if (!ident || l.includes(ident) || (!l.length && !base?.idents?.[p] && stateIn(base, p)[0] !== null)) return;
      unsure.add(p);
      journal.settle(p, [STRANGER], []);
    };
    for (const [p, sha] of local) if (whose.get(p)?.[0] === sha && known(p).includes(sha)) stranger(p, whose.get(p)![1]);
    // (another file is at p than was listed there, with the same bytes)
    const replaced = async (p: string) => { const x = whose.get(p); return !!x && x[0] === local.get(p) && !!this.files.which && !(await this.files.which(p, [x[1]])); };
    // (the volume's file at p is about to be let go, for someone else changed it: nor is it from then on, wherever it goes)
    const letGo = async (p: string) => {
      const idents = journal.unsaid(), ident = idents.length ? await this.files.which?.(p, idents) : null;
      if (ident) journal.said(ident);
    };

    // (the volume's files that aren't here for one that isn't its own, with the same bytes. That one gone, or another in its
    //  place: nothing was done to the volume's, which is written here, `redo`; beside a new one of the person's, as any
    //  other two of one name)
    const twins = new Set(base?.twins), redo = new Map<string, string | null>();
    const twin = (p: string, sha: string) => {
      twins.add(p);
      journal.settle(p, [sha, null], []); // (the same bytes, but not the volume's: not the sync's either)
    };
    for (const p of takenBack.keys()) twins.delete(p);
    for (const p of apart) if (p in baseFiles && !takenBack.has(p) && !twins.has(p) && (await this.files.sha(p)) === baseFiles[p]) twin(p, baseFiles[p]);
    for (const p of [...twins]) if (local.has(p) || !(p in baseFiles)) {
      twins.delete(p);
      if (p in baseFiles && local.get(p) !== baseFiles[p]) redo.set(p, null);
    }

    // (our changes since the base: written, made or removed.
    //  Where the marks aren't those the record follows, an entry was lost, or the list or the record is an older one again: a
    //  file missing here then may be one that was let go of, or put back since. It is listed again, never taken for deleted;
    //  so one that was deleted before is back too, to be deleted once more)
    const ours = new Map<string, string | null>(), missed = new Set<string>();
    for (const [p, sha] of local) if (!known(p).includes(sha)) ours.set(p, sha);
    // (a file missing here because something that isn't synced has its name wasn't deleted: it stays on the volume)
    const agreed: Record<string, string> = Object.assign(Object.create(null), baseFiles);
    /** the names of the record whose files the volume has there no more: removed, or another version put there */
    const offThere = new Set<string>();
    /** Whether the file `id`, at `p` here, is one the volume has under another name, moved here by the person (perhaps there and
     *  back, as this sync ran): no version of the volume's p, whatever is in it. Its removal there is sent, so it never gives
     *  way to that, nor goes with it: it may be the only one left. */
    const isFrom = async (p: string, id: string, of?: Marked[]) => {
      const other = (l?: Iterable<string>) => !!l && [...l].some((q) => q !== p);
      // (by the contents, only if the other hasn't got them any more: else nothing was moved)
      if (this.files.which) { if (other(this.homes.get(id))) return true; }
      else for (const q of this.homes.get(id) ?? []) if (q !== p && (await this.files.sha(q)) !== id) return true;
      const at = [...((stood ??= standsAt(marks)).get(id) ?? []), ...((of && standsAt(of).get(id)) ?? [])];
      // (by the record it is p's own by now. But where it is another's too, which this sync removes, or puts another file at,
      //  it was moved to and fro while syncs ran: with the one name taken off here and the other there, it would be at
      //  neither. Nor where it was listed at the other name, and came to this one since: it is gone from there too, though
      //  that isn't known yet. Not where the volume itself has it at the other name no more: what became of each was done there)
      if (base?.idents?.[p]?.[1] === id && p in baseFiles) return [...at, ...beganAt(id)].some((q) => q !== p && (ours.has(q) || whose.get(q)?.[1] === id) && q in baseFiles && !offThere.has(q)) ||
        // (nor where the record has those very contents at another name, but not which file they were in, and nothing is there)
        (alike().get(baseFiles[p]) ?? []).some((q) => q !== p && ours.get(q) === null && !offThere.has(q));
      return other(at);
    };
    // (the record's names whose file it doesn't know, by their contents. Made once it is asked for)
    let likes: Map<string, string[]> | null = null;
    const alike = () => {
      if (!likes) { likes = new Map(); for (const q in baseFiles) if (!base?.idents?.[q]?.[1]) { const l = likes.get(baseFiles[q]); if (l) l.push(q); else likes.set(baseFiles[q], [q]); } }
      return likes;
    };
    // (the names it was listed at as this began: the record may not know which file it has there)
    let sorted: Map<string, string[]> | null = null;
    const beganAt = (id: string) => {
      if (!sorted) { sorted = new Map(); for (const [q, x] of first) sorted.set(x, [...(sorted.get(x) ?? []), q]); }
      return sorted.get(id) ?? [];
    };
    // (by the record, and by what each listed without its contents says: identity -> paths. Made once it is asked for)
    let stood: Map<string, string[]> | null = null;
    const standsAt = (marks: Marked[]) => {
      const to = new Map<string, string[]>(), add = (id: string, q: string) => { const l = to.get(id); if (l) l.push(q); else to.set(id, [q]); };
      for (const q in base?.idents) if (q in baseFiles) add(base.idents[q][1], q);
      for (const m of marks) if (m.id && !m.trashed && !m.mark.out) add(m.id, m.mark.at);
      return to;
    };
    // (what a sync that was cut short had put at a name, and isn't there any more: a file with those contents, at a name where
    //  they aren't known, is that one, moved since. The journal has no more of it than the contents, so one that just looks
    //  like it is kept too)
    if (journal.did.size) {
      const strays = new Map<string, string[]>();
      for (const [p, sha] of local) if (!isToken(sha) && !known(p).includes(sha)) strays.set(sha, [...(strays.get(sha) ?? []), ...(whose.has(p) ? [whose.get(p)![1]] : [])]);
      for (const [q, states] of journal.did) {
        // (as it was before, or as it was to be: nothing was moved from there)
        const at = local.get(q);
        if (at !== undefined && states.includes(at)) continue;
        for (const sha of states) if (sha !== null && strays.has(sha)) isHome(q, sha, strays.get(sha)!);
      }
    }
    // (the file at `p` with these contents, seen there just now: gone again as it is asked which it is, any of those listed)
    const which = async (p: string, now: string) => { const id = await this.files.which?.(p); return id ? [id] : [...whose.values()].filter(([sha]) => sha === now).map(([, x]) => x); };
    const movedHere = async (p: string, now: string, fresh = false) => {
      if (this.files.which) {
        // (`fresh`: of one listed by this pull and moved here since, or that was in Trash then and is put back, only its mark knows
        //  as it is now. One that was here as this began is none)
        for (const id of await which(p, now)) if (await isFrom(p, id, fresh && first.get(p) !== id ? await this.marks() : undefined)) return true;
        return false;
      }
      // (by the contents, at a name the record hasn't got, where the other is gone)
      return (await isFrom(p, now)) || (baseFiles[p] === undefined && Object.keys(baseFiles).some((q) => q !== p && baseFiles[q] === now && !local.has(q)));
    };
    /** the same of what was listed at `p` */
    const wasMoved = async (p: string) => { const x = this.files.which ? whose.get(p)?.[1] : local.get(p); return !!x && (await isFrom(p, x)); };
    for (const p of new Set([...Object.keys(baseFiles), ...journal.did.keys()])) {
      if (takenBack.has(p) && p in baseFiles) { ours.set(p, null); continue; }
      if (leftOut.has(p) || local.has(p) || skipped.has(p) || apart.has(p) || (known(p).includes(null) && !twins.has(p))) continue;
      if (this.files.unsynced?.(p) || isTaken(p)) {
        if (p in agreed) away.add(p);
        delete agreed[p];
        twins.delete(p);
      } else if (twins.has(p)) redo.set(p, null);
      // (nor was one that the volume has and no file here stands for, its own being under another name by now: listed anew)
      else if (agree && headSnap && this.moves.get(p)?.sent && !by.has(p)) { missed.add(p); early.push(p); }
      else if (agree || !headSnap) ours.set(p, null);
      else missed.add(p);
    }
    // (an older version removed here of a file whose newer one was never shown here: that one stays in the volume)
    const unread: Record<string, string> = Object.assign(Object.create(null), base?.unread);
    for (const [p, sha] of [...ours]) if (sha === null && p in unread && !isLater(unread[p])) { ours.delete(p); delete agreed[p]; }
    for (const p of [...missed]) if (p in unread && !isLater(unread[p])) { missed.delete(p); delete agreed[p]; }
    // (what someone else than the volume's account did here isn't its change: `redo`, the volume's own written back, as
    //  if it had changed there; what they wrote over it first moved aside, below)
    const removed = new Set(base?.removed), went = new Map<string, string[]>(), was = (p: string) => went.get(p) ?? journal.madeAs(p) ?? whoseIn(base, by, p);
    // (which file each that's gone was, as it is known now: once a base is kept below, the journal no longer says)
    for (const [p, sha] of ours) if (sha === null) went.set(p, was(p));
    if (this.files.foreign) for (const [p, sha] of [...ours]) {
      if ((sha === null && removed.has(p)) || !(await this.files.foreign(p, was(p)))) continue;
      ours.delete(p);
      // (or one an unfinished pull brought, not in the base yet)
      if (known(p).some((x) => x !== null)) redo.set(p, sha);
      else if (sha !== null) {
        await letGo(p);
        journal.flush(); // (before it is let go: a page closed in between leaves it the volume's, and seen again as it is)
        if ((await this.files.disown?.(p, sha)) === false) throw new Moved(); // (written again since: looked at anew)
        local.delete(p);
        apart.add(p);
      }
    }
    // (…and a file that isn't the volume's where the volume's own was: who took that one away can't be told, so it isn't
    //  taken for deleted. It is written back, and the other moved aside, still not the volume's. One with the same bytes
    //  stays: there is nothing to bring back)
    for (const p of apart) if (p in baseFiles && !takenBack.has(p) && !redo.has(p) && (await this.files.sha(p)) !== baseFiles[p]) redo.set(p, null);
    /** `Base.idents`, of these files. */
    const identsOf = (files: Record<string, string | null>, owed: Base["owed"] = {}): { idents?: Record<string, Ident> } => {
      const of: Record<string, Ident> = Object.create(null);
      for (const p in owed) { const x = whose.get(p); if (x && [owed[p]].flat().includes(x[0])) of[p] = x; }
      for (const p in files) {
        const x = whose.get(p), l = went.get(p), was = base?.idents?.[p], sha = files[p];
        if (sha !== null && isToken(sha)) continue; // (its mark's entry says which it is)
        if (x && x[0] === sha) of[p] = x;
        else if (l) { if (sha !== null && l.length === 1) of[p] = [sha, l[0]]; }
        else if (was && was[0] === sha) of[p] = was;
        if (!of[p] && sha !== null && this.files.which) of[p] = [sha, ""];
      }
      return Object.keys(of).length ? { idents: of } : {};
    };
    const baseNow = (generation: number, snapshot: string | null, time = headSnap?.time_ms): Base => ({ generation, snapshot, ...(repo.key && repo.key > 1 ? { key: repo.key } : {}), ...(time === undefined ? {} : { time }), files: agreed, owed, away: [...away], ...(over.size ? { over: [...over] } : {}), ...(Object.keys(unread).length ? { unread } : {}), ...(twins.size ? { twins: [...twins] } : {}), ...(removed.size ? { removed: [...removed].filter((p) => p in agreed && ours.get(p) === null) } : {}), ...identsOf(agreed, owed) });

    // (none but the file written down, `take`: not asked of one listed here without its contents)
    const takeAway = async (p: string, sha: string) => {
      const went = await this.files.remove(p, sha, this.files.version && !isToken(sha) ? meant.get(p) ?? "" : undefined);
      if (went && isToken(sha)) this.moved(ofToken(sha).at, sha, null);
      if (went) noMore(p, sha);
      return went;
    };
    // (which file it is written down first: `putBack`. One that was before stays that one.
    //  Not of one listed here without its contents: its mark says what it is)
    const listedOnly = (p: string) => isToken(local.get(p) ?? "");
    const take = async (paths: string[]) => {
      if (!this.files.version) return;
      // (…and of those put back that nothing is written down of, "": no version is that)
      const had = this.taken(), more: [string, string][] = [...back].filter((p) => !had.has(p)).map((p) => [p, ""]);
      for (const p of paths) if (!listedOnly(p)) {
        const is = meant.get(p) ?? (back.has(p) || p in (base?.owed ?? {}) ? had.get(p) : undefined) ?? (await this.files.version(p));
        if (is !== null) more.push([p, is]);
      }
      // (another tab may have removed one since it was listed, and the person put it back: looked at anew)
      journal.current();
      const now = this.taken();
      if (more.some(([p]) => now.get(p) !== mine.get(p))) throw new Moved();
      for (const [p, is] of more) mine.set(p, is);
      this.taking(more);
      for (const [p, is] of more) meant.set(p, is);
    };
    // (…also where the store had no room for it, and a base is kept after all: never one with a removal nothing is written of)
    const owing = async () => { const had = this.taken(), left = Object.keys(owed).filter((p) => !had.has(p)); if (left.length) await take(left); };
    // (these weren't removed: one put back or written again since is the person's from here on, for the next sync too if this one
    //  is cut off)
    const stayed = async (ps: string[]) => {
      for (const p of ps) if (!listedOnly(p)) {
        const is = (await this.files.version?.(p)) ?? null;
        if (is !== null && is !== meant.get(p)) { back.add(p); journal.settle(p, [...new Set([...said(p), null])], [null]); }
      }
      return false;
    };
    const remove = async (p: string, sha: string) => { await take([p]); return (await journal.change(p, known(p), null, () => takeAway(p, sha), (r) => r)) || stayed([p]); };

    // (…a folder with all that is in it: `ps`, each noted as one removed by itself is)
    const removeWhole = async (d: string, ps: string[]) => {
      await take(ps);
      return (await ps.reduceRight<() => Promise<boolean>>((f, p) => () => journal.change(p, known(p), null, f, (r) => r), () => this.files.removeFolder!(d, new Map(ps.map((p) => [p, local.get(p)!])), this.files.version && meant))()) || stayed(ps);
    };

    // (a file removed there, to Trash here: only the bytes listed, and only the file it was. An edit made since stays, and is
    // pushed again as any other)
    const trash = async (p: string) => {
      if (!(await replaced(p)) && (await takeAway(p, local.get(p)!))) return true;
      const now = await this.files.sha(p);
      if (now !== null) ours.set(p, now);
      return false;
    };

    /** The folders in which every file, here or in the volume (also one that couldn't be taken here), is one of `ps`: the
     *  outermost, each with those in it. `from`: a folder all of `ps` are in, and none around it, whose name the volume
     *  has for another file by now: what is there no more, nor here, doesn't count. `under`: only folders in that one. */
    const wholeFolders = (ps: string[], from = "", under = false): [string, string[]][] => {
      if (!this.files.removeFolder) return [];
      const count = (files: Iterable<string>) => {
        const n = new Map<string, number>();
        for (const p of files) for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) n.set(p.slice(0, i), (n.get(p.slice(0, i)) ?? 0) + 1);
        return n;
      };
      const go = count(ps), all = go.size ? count(new Set([...local.keys(), ...skipped, ...others, ...apart, ...(from ? [] : [...away, ...Object.keys(agreed), ...Object.keys(unread)])])) : go, out = new Map<string, string[]>();
      for (const p of ps) for (let i = p.indexOf("/", from.length + (under ? 1 : 0)); i > 0; i = p.indexOf("/", i + 1)) {
        const d = p.slice(0, i);
        if (go.get(d) !== all.get(d) || leftOut.has(d)) continue; // (nor one that couldn't go as a whole)
        const l = out.get(d);
        if (l) l.push(p); else out.set(d, [p]);
        break;
      }
      return [...out];
    };

    // (names no conflict copy may take: any here, any the volume has or is sending, any found taken as one was moved)
    const used = new Set<string>();
    // (every name here, folders too, by how it looks: read once something is to be moved or written)
    const names = new Map<string, Set<string>>(), folders = new Set<string>();
    const named = (p: string) => {
      const up = above(p);
      for (const f of up) folders.add(f);
      for (const f of [...up, p]) names.set(look(f), (names.get(look(f)) ?? new Set()).add(f));
    };
    const index = () => { if (names.size === 0) for (const p of [...local.keys(), ...skipped, ...others, ...apart]) named(p); };
    const listed = (p: string, sha: string) => { local.set(p, sha); named(p); };
    // (…its folders too, for a file of the volume's may be gone from here, and its removal still to be sent)
    let volumes: Set<string> | null = null;
    const theirFolder = (p: string) => (volumes ??= new Set([...Object.keys(baseFiles), ...Object.keys(unread)].flatMap(above))).has(p);
    const taken = (p: string) => local.has(p) || empty.has(p) || folders.has(p) || theirFolder(p) || skipped.has(p) || apart.has(p) || ours.has(p) || p in agreed || p in unread || used.has(p);
    // (a conflict copy's name for p, `more` units of the path still to come after it; null: there is no room for one. Then
    //  neither version is moved or written over: the volume's stays in the volume, ours here, said (`long`), and the other
    //  files go on)
    const long = new Set<string>(), seeking = new Set<string>(), notSaid = new Set<string>();
    const copyName = (p: string, more = 0): string | null => {
      try { return conflictName(p, device, taken, (this.files.maxPath ?? Infinity) - more); }
      catch (e) { if (e instanceof NoRoom) return null; throw e; }
    };
    // (a folder whose files make way is made anew beside itself: not where its own holds no more. Its files stay then, held,
    //  and the person renames one or the other)
    const packed = async (top: string) => !!this.o.listOnly && (!!(await this.files.full?.(dirOf(top))) || !!(await this.files.full?.(EVERY)));
    const cramped = (p: string) => (local.has(p) || apart.has(p)) && copyName(as(p)) === null;
    const moveTo = async (p: string, copy: string, sha?: string, first?: () => Promise<unknown> | undefined) => {
      const moved = await journal.change(p, known(p), null, async () => { await first?.(); return this.files.rename(p, copy, sha); }, (r) => r === "done");
      // (its folders too: one with nothing in it, which the listing didn't tell of, may be what has the name)
      if (moved === "taken") for (const f of [copy, ...above(copy)]) used.add(f);
      if (moved === "done") {
        if (this.files.which || sha !== undefined) { isHome(copy, sha!, whose.has(p) ? [whose.get(p)![1]] : []); noMore(p, sha ?? null); }
        local.delete(p);
      }
      return moved === "done";
    };
    // (our file moved to `copy`, to be pushed under that name; false if it wasn't: it changed, or the name was taken)
    const aside = async (p: string, copy: string, sha: string) => {
      this.noted([copy]); // (before it is made: one never made isn't said. Left noted then, for another tab may be the one that made it)
      if (!(await moveTo(p, copy, sha))) return false;
      ours.delete(p);
      listed(copy, sha);
      ours.set(copy, sha);
      this.noted([copy]); // (…again: another tab may have found the name free just before, and taken it off)
      this.conflicts.push(copy);
      return true;
    };
    type Kept = { copy: string; sha: string; ident?: string };
    // (another file with the same bytes is not ours to edit or remove. Ask for its version first, so a replacement
    //  after the identity check is caught by the change itself)
    const copyVersion = async ({ copy, ident }: Kept) => {
      const is = await this.files.version?.(copy);
      if (this.files.which && (!ident || (await this.files.which(copy)) !== ident)) return null;
      return is;
    };
    // (ours as it is now, kept as a copy too, to be pushed under that name. Only update one we made in this pull)
    const copied = async (p: string, copy: string, bytes: Bytes, sha: string, prev: Kept | null): Promise<Kept | null> => {
      const is = prev ? await copyVersion(prev) : undefined;
      if (is === null) return null;
      this.noted([copy]);
      const was = prev?.sha ?? null, ident = prev ? undefined : this.files.ident?.(copy);
      if ((await (this.files.put ? this.files.put(copy, bytes, was, ident, is) : this.files.write(copy, bytes, was, ident, is)).catch((e) => { throw this.of(e, p); })) !== true) return null;
      isHome(copy, sha, ident === undefined ? [] : [ident], was);
      listed(copy, sha);
      ours.set(copy, sha);
      this.noted([copy]); // (as for `aside`)
      if (was === null) this.conflicts.push(copy);
      return { copy, sha, ident: prev?.ident ?? ident };
    };
    // (…and one that isn't wanted after all: to Trash, if nobody changed it. Only where one tab at a time syncs, as My files'
    //  do: "put back as it was" may be another tab's doing otherwise)
    const uncopied = async (kept: Kept) => {
      const { copy, sha } = kept, is = await copyVersion(kept);
      if (is === null || !(await this.files.remove(copy, sha, is).catch(() => false))) return; // (no room in Trash, say: it stays, one more)
      noMore(copy, sha);
      local.delete(copy);
      ours.delete(copy);
      this.conflicts = this.conflicts.filter((c) => c !== copy);
      this.noted([], [copy]);
    };
    // (a file that isn't the volume's moved to `copy`, still not the volume's: never pushed. With `sha`, the volume's own
    //  file as someone else left it, no longer the volume's from now on: said as a conflict. Disowned within the change, so
    //  a page closed in between has it in the journal, and never sends it)
    const setApart = async (p: string, copy: string, sha?: string) => {
      // (a conflict copy already, under its new name from now on)
      const again = sha === undefined && (this.conflicts.includes(p) || this.noted().includes(p));
      if (sha !== undefined || again) this.noted([copy]);
      if (sha !== undefined) await letGo(p); // (written down with the change below)
      if (!(await moveTo(p, copy, sha, sha === undefined ? undefined : () => this.files.disown?.(p, sha)))) return false;
      apart.delete(p);
      apart.add(copy);
      named(copy);
      if (sha !== undefined || again) this.conflicts.push(copy);
      return true;
    };
    // (what was written here at p, moved to `copy`: ours, or someone else's in the volume's file, written since it was listed)
    // (our file and the volume's were both changed, ours to `sha`: the one place that says what becomes of the two. Both are
    //  kept, ours under a new name, and the volume's is written at p next. False: it stays, for there is no room for a name)
    const bothChanged = async (p: string, sha: string) => {
      const copy = copyName(as(p));
      if (copy === null) long.add(p); else await makeWay(p, copy, sha);
      return copy !== null;
    };
    const makeWay = async (p: string, copy: string, sha: string) => ((await this.files.foreign?.(p)) ? setApart(p, copy, sha) : aside(p, copy, sha));
    // (…moved to the first of its names that is free: a folder with nothing in it may have one that the listing didn't tell of.
    //  Null: there is no name for it. Changed again since: looked at anew)
    const besideIt = async (p: string, name: () => string | null, sha: string, move: (p: string, copy: string, sha: string) => Promise<boolean>) => {
      for (let tries = 0; tries < FILE_TRIES; tries++) {
        const copy = name();
        if (copy === null) return null;
        if (await move(p, copy, sha)) return copy;
        if ((await this.files.sha(p)) !== sha) break;
      }
      throw new Moved();
    };

    // (theirs, applied: what HEAD has that the base didn't, and the files that weren't here for want of their names, once
    // those are free. A name that isn't synced itself is tried only when the volume has something new for it: gone from
    // here, the person removed it)
    const undone = [...journal.did].filter(([p, was]) => was.length > 1 || was[0] !== (baseFiles[p] ?? null)).map(([p]) => p).filter((p) => !(twins.has(p) && apart.has(p)));
    // (one left for want of a copy's name stays so until the one here is renamed or gone: not read again at every look)
    //  (but one that waits for a look at its earlier versions may need no copy)
    const waiting = (p: string) => { const s = this.looks().get(p); return s !== undefined && s.sha === local.get(p); };
    for (const p of away) if (cramped(p) && !waiting(p)) long.add(p);
    const free = [...away].filter((p) => !long.has(p) && !this.files.unsynced?.(p) && !isTaken(p) && ![...skipped].some((q) => stands(q, p)));
    // (with `listOnly`, what there is no room for isn't listed one by one: `over` says of which folders)
    const roomy = new Map<string, boolean>(), fits = (p: string) => { if (!roomy.has(p)) roomy.set(p, this.o.listOnly || (this.files.fits?.(p) ?? true)); return roomy.get(p)!; };
    // (one of the volume's left there for want of room: brought as soon as there is some)
    const forRoom = (p: string) => unread[p] === "" && !this.files.refuses?.(p);
    // (the files that were left out of this sync, or of one before, and are still to come)
    const toCome = () => new Set(Object.keys(unread).filter((p) => unread[p] === LATER && leftOut.has(p)));
    const waited = new Set(Object.keys(unread).filter((p) => unread[p] === WAITS || unread[p] === OTHER)), waits = new Set(Object.keys(unread).filter((p) => isLater(unread[p]) && !waited.has(p)));
    const retry = Object.keys(unread).filter((p) => (isLater(unread[p]) ? !leftOut.has(p) : forRoom(p) ? !local.has(p) && fits(p) : !this.retried));
    const drop: string[] = [];
    // (what is new here where not all of the volume's files are listed: the volume may have one of that name, or of a folder
    //  of its path)
    const met = new Set<string>(), under = new Map<string, string>();
    const meets = async (p: string): Promise<string | null> => {
      if (!headSnap || !(over.size || wasOver.size) || p in agreed) return null;
      for (const f of [...above(p), p]) {
        if (f in agreed) continue; // (it was here, and is gone or moved: sent with this)
        const n = beyond(f) || of(wasOver, f) ? await this.there(headSnap, f) : undefined;
        if (n && (f === p || n.type !== "dir")) return f;
      }
      return null;
    };
    for (const [p, sha] of ours) {
      const f = sha === null ? null : await meets(p);
      if (f === p && (await this.node(headSnap!, p))) met.add(p);
      else if (f !== null) under.set(p, f);
    }
    const toList = room.length || met.size || under.size;
    if (headSnap && (toList || whole || base?.snapshot !== head.snapshot || free.length > 0 || undone.length > 0 || redo.size > 0 || retry.length > 0 || early.length > 0)) {
      const baseSnap = base?.snapshot ? await repo.snapshot(base.snapshot, this.fetch) : null;
      let diff = base?.snapshot === head.snapshot ? [] : await repo.diff(baseSnap, headSnap, this.fetch);
      const told = new Set(diff.map((d) => d.path)), changed = new Set(baseSnap ? told : []);
      const tell = (p: string, kind: "changed" | "removed") => { if (!told.has(p)) { told.add(p); diff.push({ path: p, kind }); } };
      // (a record that follows no snapshot (`forget`): what the volume has is all in the diff, so a file that isn't is gone)
      if (!base?.snapshot) for (const p of Object.keys(baseFiles)) tell(p, "removed");
      // (the list and the record don't belong together: the volume listed whole. What the record itself has, and is here, needs
      //  no second look; whatever is missing here is listed again)
      const nodes = new Map(diff.map((d) => [d.path, d.node]));
      if (whole) {
        const all = new Set<string>();
        for (const d of await repo.diff(null, headSnap, this.fetch)) {
          if (d.kind === "removed") continue;
          all.add(d.path);
          nodes.set(d.path, d.node);
          if (!(d.path in recorded) && !(agree && d.path in agreed) && !away.has(d.path) && !(d.path in unread)) tell(d.path, "changed");
        }
        if (!agree) for (const p of [...by.keys(), ...missed]) tell(p, all.has(p) ? "changed" : "removed");
      }
      for (const d of room) for (const n of await this.nodesIn(headSnap, d)) {
        const p = d ? `${d}/${n.name}` : n.name;
        if (n.type !== "file" || p in agreed || away.has(p) || p in unread || local.has(p)) continue;
        nodes.set(p, n);
        tell(p, "changed");
      }
      for (const p of met) tell(p, "changed");
      // (what became there of those that wait: the volume says)
      const asking = new Set(retry);
      for (const p of Object.keys(unread)) if (isLater(unread[p]) && (asking.has(p) || journal.did.has(p) || redo.has(p))) tell(p, (await this.node(headSnap, p)) ? "changed" : "removed");
      // (listed by an unfinished pull, of a snapshot that the record knows nothing of)
      for (const p of early) tell(p, (await this.node(headSnap, p)) ? "changed" : "removed");
      // (…of those that are as they were in the snapshot they were listed from, nothing: what the person has done to one since
      //  stands. But one that nothing here stands for is listed again)
      const listedAt = new Map<string, Set<string>>();
      for (const p of early) {
        const m = journal.moves.get(p), v = by.get(p)?.mark.v ?? (m?.sent && m.was ? ofToken(m.was).v : null);
        if (v && !missed.has(p)) listedAt.set(v, (listedAt.get(v) ?? new Set()).add(p));
      }
      for (const [v, ps] of listedAt) {
        const was = await repo.snapshot(v, this.fetch).catch(noLonger), since = was && new Set((await repo.diff(was, headSnap, this.fetch)).map((d) => d.path));
        if (since) diff = diff.filter((d) => {
          const told = since.has(d.path) || !ps.has(d.path);
          if (!told && isLater(unread[d.path])) delete unread[d.path]; // (dealt with, as it was listed)
          return told;
        });
      }
      // (what an unfinished pull did, and HEAD has since undone: to be undone here too. In a folder not all of which was listed
      //  here, the record may be without a file that HEAD has)
      for (const p of [...undone, ...redo.keys()]) tell(p, p in baseFiles || away.has(p) || p in unread || (of(wasOver, p) && (await this.node(headSnap, p))) ? "changed" : "removed");
      // (one that had no place here, but was sent away from there since by what the person did here: the volume hasn't got it any more)
      for (const p of [...free, ...retry]) tell(p, told.has(p) || (await this.node(headSnap, p)) ? "changed" : "removed");
      // (in HEAD as in the base, but not as it was put together with)
      for (const p in joined) tell(p, "changed");
      // (what the volume has of one left out, or that it has it no more, waits; and while one is to come, so does every
      //  deletion, of whatever file and whenever either was made there: WAITS)
      const later = (p: string, how: string) => { unread[p] = how; ours.delete(p); redo.delete(p); };
      diff = diff.filter(({ path: p, kind }) => {
        if (leftOut.has(p)) later(p, kind === "removed" ? GOES : LATER);
        return !leftOut.has(p);
      });
      const coming = toCome();
      diff = diff.filter(({ path: p, kind }) => {
        if (kind !== "removed" && waited.has(p) && p in agreed && !ours.has(p) && coming.size) { later(p, OTHER); return false; }
        if (kind !== "removed" || ours.has(p) || !coming.size || !(p in agreed || local.has(p))) return true;
        agreed[p] ??= local.get(p)!; // (brought by a pull that was cut off: the volume's, as the others)
        later(p, WAITS);
        return false;
      });
      // (p has another text there now (`next`), and what this device has at p may be one of those to come)
      const onlyHere = async (p: string, next: Bytes) => coming.size > 0 && !edited(p, await this.files.read(p), next);
      // (a name this device doesn't allow: only in the volume, and the rest goes on)
      diff = diff.filter((d) => {
        if (d.kind === "removed" || !this.files.refuses?.(d.path)) return true;
        unread[d.path] = "";
        return false;
      });
      // (nor one there is no room for: not even read. If room was kept for one that is gone from the volume by now, there is
      //  some after all: looked at again)
      const vain = retry.some((p) => diff.some((d) => d.path === p && d.kind === "removed"));
      diff = diff.filter(({ path: p, kind }) => {
        // (one removed here is read, once: only if it is another than the one removed does it come back)
        if (kind === "removed" || local.has(p) || skipped.has(p) || apart.has(p) || others.has(p) || Object.hasOwn(agreed, p) || fits(p)) return true;
        unread[p] = "";
        if (vain) this.again = true;
        for (const l of [away, twins, redo]) l.delete(p);
        ours.delete(p); // (an older version removed here: the newer one stays in the volume)
        delete agreed[p];
        return false;
      });
      const gone = new Set(diff.filter((d) => d.kind === "removed").map((d) => d.path));
      offThere.clear();
      for (const { path: p } of diff) if (gone.has(p) || changed.has(p)) offThere.add(p);
      for (const d of diff) if (d.kind !== "removed") used.add(d.path);
      index();
      // (a file made here where the volume has a folder, or a folder where it has a file: beside it)
      const blocked = new Set<string>(), tops = new Map<string, string>();
      for (const [p, f] of under) {
        if (blocked.has(f)) continue;
        if (f !== p && !tops.has(f) && (await packed(as(f)))) { blocked.add(f); away.add(f); continue; }
        // (a folder's files go together: all to the first's, if the longest of their paths fits)
        const sha = ours.get(p)!, own = as(f).length, rest = as(p).slice(own), more = [...under].reduce((n, [q, g]) => (g === f ? Math.max(n, as(q).length - own) : n), 0);
        let first = tops.get(f);
        const name = () => { const top = first ?? copyName(as(f), more); first = undefined; return top && top + rest; };
        const copy = await besideIt(p, name, sha, makeWay);
        if (copy === null) { long.add(p); ours.delete(p); } else if (!tops.has(f)) tops.set(f, copy.slice(0, copy.length - rest.length));
      }
      for (const [p, sha] of redo) {
        if (sha !== null && (await besideIt(p, () => copyName(as(p)), sha, setApart)) === null) long.add(p); // (left where it is, below)
      }
      // (whether anything may be in the way of p: a quick look, before every name here is compared)
      const maybe = (p: string) => empty.has(as(p)) || folders.has(p) || [...above(p), p].some((f) => (f !== p && (local.has(f) || skipped.has(f) || others.has(f) || apart.has(f))) || [...(names.get(look(f)) ?? [])].some((x) => x !== f)) || others.has(p) || apart.has(p);
      // (a name is a file or a folder, never both, and where lookalikes are refused, only one of the names that look the
      // same: what stands here in the way of the volume's p goes first, to Trash if it's as agreed (the volume can't have
      // it any more), and otherwise aside as a conflict copy, a folder's files together. False if any of it changed)
      const inTheWay = (p: string) => (maybe(p) ? [...local.keys(), ...apart].filter((q) => inWay(q, as(p), lookalikes) !== null) : []);
      const clear = async (p: string) => {
        // A folder already empty when listed has no files to move aside below. Keep the folder itself.
        const dir = as(p);
        if (empty.has(dir) && this.files.renameEmpty) {
          if (await packed(dir)) throw new FolderFull(dir);
          const copy = copyName(dir);
          if (!copy) throw new NoRoom(dir);
          this.noted([copy]); // (before it is moved, and again after: as for `aside`)
          const moved = await this.files.renameEmpty(dir, copy);
          if (moved === "changed") throw new Moved();
          if (moved === "taken") { used.add(copy); return false; }
          empty.delete(dir);
          empty.add(copy);
          this.noted([copy]);
          this.conflicts.push(copy);
        }
        const copies = new Map<string, string>(), all = inTheWay(p);
        const copyOf = async (q: string) => {
          const top = inWay(q, as(p), lookalikes)!;
          if (!copies.has(top)) {
            if (q !== top && (await packed(top))) throw new FolderFull(top);
            // (a folder's files go with it: the longest of their paths has to fit)
            const more = all.reduce((n, x) => (inWay(x, as(p), lookalikes) === top ? Math.max(n, x.length - top.length) : n), 0), copy = copyName(top, more);
            if (copy === null) throw new NoRoom(top);
            copies.set(top, copy);
          }
          return copies.get(top)! + q.slice(top.length);
        };
        // (a folder that is only the volume's, as agreed, goes whole; one that can't, for an empty folder in it, say, or its
        //  path's length in Trash: those in it that can)
        const whole = async (ps: string[], top: string, under = false) => {
          for (const [d, qs] of wholeFolders(ps, top, under)) {
            if (await removeWhole(d, qs)) for (const q of qs) { local.delete(q); ours.delete(q); }
            else await whole(qs, d, true);
          }
        };
        for (const top of new Set(all.map((q) => inWay(q, as(p), lookalikes)!))) {
          const agreedOn: string[] = [];
          for (const q of all) if (q.startsWith(top + "/") && !apart.has(q) && known(q).includes(local.get(q)!) && !(await wasMoved(q))) agreedOn.push(q);
          await whole(agreedOn, top);
        }
        for (const q of all) {
          if (!local.has(q) && !apart.has(q)) continue; // (just went)
          // (…the volume's own by now, written there since: as any other)
          if (apart.has(q) && (await this.files.owned?.(q))) apart.delete(q);
          if (apart.has(q)) {
            if (!(await setApart(q, await copyOf(q)))) return false;
            continue;
          }
          const now = await this.files.sha(q);
          // (its contents fetched since it was listed: looked at anew)
          if (now !== null && local.has(q) && isToken(now) !== isToken(local.get(q))) throw new Moved();
          if (now === null) local.delete(q);
          // (…nor is one listed only that was put back, or moved, and waits to be sent: it is the person's, whatever the journal says)
          else if (known(q).includes(now) && !(isToken(now) && (await this.marks()).some((m) => !m.trashed && m.path === q && m.mark.out)) && !(await movedHere(q, now))) {
            await journal.moving(isToken(now) ? [[ofToken(now).at, now, null]] : []);
            if (!(await remove(q, now))) return false;
            local.delete(q);
            ours.delete(q);
          } else if (!(await makeWay(q, await copyOf(q), now))) return false;
        }
        return true;
      };
      // (as `clear`; null: what is in the way of p can't be moved aside, for want of a name that fits)
      const cleared = (p: string) => clear(p).catch((e) => { if (e instanceof NoRoom) { if (!(e instanceof FolderFull)) long.add(p); return null; } throw e; });
      // (p can't be here: what is in its way isn't synced, or isn't downloaded yet, or is the volume's too. Asked before
      // anything makes way for it)
      const stuck = (p: string) => maybe(p) && (isTaken(p) || [...skipped].some((q) => q !== as(p) && stands(q, p)) || inTheWay(p).some((q) => (q in agreed && !gone.has(q)) || (told.has(q) && !gone.has(q))));
      const leave = (p: string) => {
        away.add(p);
        twins.delete(p);
        delete agreed[p];
        ours.delete(p);
      };
      // (written and changed files first, each once its own bytes are read and checked; removals only after all of
      // them: a pull that fails partway has written only correct files, removed nothing, and not moved the base. The one
      // removal that can't wait, of what stands in the way of a file, comes once that file's bytes are checked)
      // (…so the files something may have to make way for are the last of them, begun once each of those can be read)
      const written: string[] = [], last: string[] = [];
      for (const { path, kind } of diff) if (kind !== "removed") (maybe(path) ? last : written).push(path);
      const plain = written.length;
      written.push(...last);
      // (one the person deleted here isn't left out for its name: that stands, unless it was changed there)
      const leaves = (p: string) => !local.has(p) && !skipped.has(p) && ours.get(p) !== null && stuck(p);
      // (not changed there since: whatever changed here stands. Where it isn't sure what the sync itself left here, that is
      // what the person surely changed. But where the sync was putting two versions together, theirs may be in what is here:
      // undone there since, it differs from what stands here, and both are kept. And one deleted here was perhaps not that
      // one: the last a sync had put here was another)
      // (nor for one that was left out: it was changed there, and what is there now may have been put there since)
      const unchanged = (p: string, sha: string) => !(waits.has(p) && ours.get(p) === null) && !redo.has(p) && !missed.has(p) && ![owed[p]].flat().includes(sha) && (known(p).every((x) => x === sha) || (sha === baseFiles[p] && ours.has(p) && !known(p).includes(UNKNOWN) && !(ours.get(p) === null && journal.brought(p, sha))));
      // (the next few files' bytes, checked, and what they're about to be here written down at once. One that can't be read
      // is an error only at its turn, those before it written)
      const ahead = new Map<string, { bytes: Bytes; sha: string }>(), ready = new Map<string, Bytes>();
      // (a file whose contents weren't here isn't fetched for having changed there: only what is listed of it changes, and
      //  its mark says so itself, so the journal needn't)
      // (nor, with `listOnly`, one that has never been here, or is deleted here and changed there)
      const light = (p: string) => !!this.files.place && (local.has(p) ? isToken(local.get(p)) : isToken(baseFiles[p]) || (!!this.o.listOnly && !apart.has(p) && !skipped.has(p) && !this.files.unsynced?.(p)));
      // (not listed, for want of room)
      const pass = (p: string, how: "full" | "all") => {
        isOver(how === "all" ? EVERY : dirOf(p));
        if (!blocked.has(p)) away.delete(p);
        delete agreed[p];
        delete unread[p];
        twins.delete(p);
        ours.delete(p);
      };
      const markAt = async (p: string): Promise<Omit<Mark, "vid">> => {
        const node = nodes.get(p) ?? (await this.node(headSnap, p));
        if (!node) throw new CoreError("MissingBlob", p);
        return { at: p, v: headSnap.id, size: node.size, mtime: node.mtime_ms };
      };
      // (what one couldn't be read from is asked for again: it may have come broken)
      //  (contents that are missing in the volume, damaged, or not to be had just now are that file's own trouble)
      const its = (p: string) => (e: unknown) => { this.parts.clear(); throw e instanceof CloudError ? ([404, 410, 500].includes(e.status) && !e.fromToken ? this.of(e, p) : e) : e instanceof CoreError && (e.kind === "MissingBlob" || e.kind === "CorruptBlob") ? this.of(e, p) : e; };
      const read = (p: string) => repo.read(headSnap, p, this.fetch).catch(its(p));
      const readReady = async () => {
        let size = 0;
        for (const p of last) {
          if (others.has(p) || ahead.has(p) || light(p)) continue;
          const bytes = await read(p).catch((e) => { if (leaves(p)) return null; throw e; });
          if (bytes && (size += bytes.length) <= HELD_BYTES) ready.set(p, bytes);
        }
      };
      const merged = new Map<string, string>(), late = new Set<string>();
      let lateSize = 0;
      // (nothing was agreed on of p: no commit of ours put it there, for one that landed is agreed on by now)
      const metHere = async (p: string) => {
        if (!this.files.met || p in baseFiles) return;
        const id = await this.files.which?.(p);
        if (id) await this.files.met(id);
      };
      let until: number | null = null;
      /** The file at `p`, changed here (`now`) and in the volume (`theirs`), as one, and `mine`, if that is to be kept
       *  beside it; null: not to be had. */
      const bothOf = async (p: string, now: string, theirs: Bytes, sha: string): Promise<{ bytes: Bytes; mine: Bytes | null } | "later" | null> => {
        // (contents that aren't here, or a file the volume has under another name: nothing to put together, both are kept)
        if (isToken(now) || (await movedHere(p, now, true))) return null;
        const was = baseFiles[p];
        // (what both were made from has to be sure)
        const from = joined[p] ? await repo.snapshot(joined[p].snapshot, this.fetch).catch(noLonger) : baseSnap;
        if (!this.o.merge || (was !== undefined && unsure.has(p)) || journal.elsewhere(p).length > 0 || (await this.files.foreign?.(p))) return null;
        const mine = await this.files.read(p);
        if ((await sha256(mine)) !== now) return null;
        // (both had it before they met here. What is here may be what the volume had once: another device brought the same file
        //  there, and changed it since. Then the volume's is the later one. Not after a pull that was cut short: the person may
        //  have undone what it wrote. The same cells' results are put together all the same, nothing goes by that.
        const base = was !== undefined && from ? await repo.read(from, p, this.fetch).catch(noLonger) : null;
        if (was !== undefined && !(base && (await sha256(base)) === was)) return null;
        //  Nor where this device had the volume's file at p by then, and has it no more: what is there is what the person has put
        //  there since, an older version of it as well)
        const met = was === undefined && !unsure.has(p) && (wasAway.has(p) || !baseSnap || !(await this.held(baseSnap.id, p)));
        // (asked first: a notebook that is a version from before may be the same but for its runs, and the volume's are newer)
        const earlier = met && (await this.earlier(headSnap, p, mine, now, (until ??= performance.now() + EARLIER.ms)));
        if (earlier === "later") return earlier;
        const both = earlier ? { bytes: theirs } : this.o.merge(p, base, mine, theirs);
        // (another device met the volume's with just this file, and it has a conflict copy's name there: no second one)
        if (!both && met && (await this.asCopy(headSnap, p, mine))) return { bytes: theirs, mine: null };
        return both && { bytes: both.bytes, mine: both.keepCopy ? mine : null };
      };
      const readAhead = async (from: number) => {
        ahead.clear();
        const expected: { p: string; from: States; next: string; ident?: string }[] = [];
        for (let i = from, size = 0; i < written.length && ahead.size < AHEAD && size < AHEAD_BYTES; i++) {
          const p = written[i];
          if (leaves(p) || light(p)) continue;
          const bytes = ready.get(p) ?? (await read(p).catch((e) => { if (i === from) throw e; return null; }));
          if (!bytes) break;
          ready.delete(p);
          const sha = await sha256(bytes);
          ahead.set(p, { bytes, sha });
          size += bytes.length;
          // (one both had before they met may have to wait (`earlier`): said once that is known, before it is written)
          if (local.has(p) && baseFiles[p] === undefined && !known(p).includes(local.get(p)!)) { notSaid.add(p); continue; }
          // (My files can tell a new file by its identity and needs the old base to recognise the one in Trash.
          //  On a drive only the contents tell: if the old bytes reappear after a close, keep them as an edit)
          if (!this.files.unsynced?.(p) && !apart.has(p) && local.get(p) !== sha && !unchanged(p, sha)) {
            // (a file waiting for its bytes was listed too, just without a hash)
            expected.push({ p, from: this.files.ident || local.has(p) || skipped.has(p) ? known(p) : [null], next: sha, ...(local.has(p) ? {} : { ident: this.files.ident?.(p) }) });
          }
        }
        journal.expect(expected);
      };
      // (what is only to be listed, and new here, with nothing in its way: many at a time. Any that isn't then takes its turn
      //  below, like the others)
      const quick = new Set<string>();
      // (but for one that was here whole, deleted or replaced since. That stands, if the volume has the same there still, or
      //  again)
      for (const p of written) {
        if (!light(p) || !ours.has(p) || known(p).every((x) => x === null || isToken(x))) continue;
        const sha = await sha256(await read(p));
        if (!unchanged(p, sha)) continue;
        quick.add(p);
        agreed[p] = sha;
        away.delete(p);
        delete unread[p];
      }
      for (let i = 0; i < plain; ) {
        const some: { path: string; mark: Omit<Mark, "vid">; now: null }[] = [];
        for (; i < plain && some.length < LIST_AT_ONCE; i++) {
          const p = written[i];
          if (local.has(p) || by.has(p) || quick.has(p) || !light(p) || beyond(p) || leaves(p)) continue;
          const mark = await markAt(p);
          if (!unchanged(p, tokenOf(mark))) some.push({ path: p, mark, now: null });
        }
        await journal.moving(some.map(({ path, mark }) => [path, null, tokenOf(mark)]));
        if (some.length) for (const [j, is] of (await this.files.place!(some)).entries()) {
          const { path: p, mark } = some[j];
          if (!is) continue;
          quick.add(p);
          if (is !== true) { pass(p, is); continue; }
          agreed[p] = tokenOf(mark);
          away.delete(p);
          delete unread[p];
          twins.delete(p);
          ours.delete(p);
          by.set(p, { id: "", path: p, trashed: false, mark: { vid: this.vid, ...mark } });
        }
      }
      // (something new here, perhaps in the way of a file: listed again, and ours as any other, but for what this pull wrote)
      const again = async () => {
        // (which file each name listed before had stays as it was: another put there since isn't the one this pull means)
        const had = new Map(whose), found = await list(skipped, others, apart);
        for (const q of local.keys()) { const x = had.get(q); if (x) whose.set(q, x); else whose.delete(q); }
        for (const q of (await this.putBack(found, base, journal.did, said)).back) back.add(q);
        for (const q of [...skipped, ...others, ...apart]) named(q);
        for (const [q, was] of found) {
          if (local.has(q)) continue;
          if (ours.get(q) === null) throw new Moved(); // (missing when this began, and back since: looked at anew)
          listed(q, was);
          if (!known(q).includes(was)) ours.set(q, was);
        }
      };
      // (the file at p, `is` before that, has `sha` in it by now, or that and what was put together with it: still the one it
      //  was)
      const stays = async (p: string, sha: string, is: string | null | undefined) => {
        if (is && (await this.files.which?.(p, [is]))) whose.set(p, [sha, is]);
      };
      for (const [i, p] of written.entries()) {
        if (i === plain) await readReady();
        if (quick.has(p)) continue;
        if (!local.has(p) && light(p) && beyond(p)) { pass(p, over.has(EVERY) ? "all" : "full"); continue; }
        if (leaves(p)) {
          leave(p);
          continue;
        }
        const mark = light(p) ? await markAt(p) : null;
        if (!mark && !ahead.has(p)) await readAhead(i);
        const { bytes, sha } = mark ? { bytes: null, sha: tokenOf(mark) } : ahead.get(p)!;
        ahead.delete(p);
        // (written once, as whatever its name makes it here, and from then on left alone)
        if (bytes && this.files.unsynced?.(p) && !local.has(p)) {
          // (what the volume no longer has makes way for it, as for any other)
          // (a file of the person's own doesn't: this one may be a notebook they deleted, or no notebook at all)
          const agreedToGo = async () => {
            for (const q of inTheWay(p)) { const now = await this.files.sha(q); if (now !== null && !known(q).includes(now)) return false; }
            return true;
          };
          for (let tries = 0; tries < FILE_TRIES && !stuck(p) && (await agreedToGo()); tries++) {
            const way = await cleared(p);
            if (way === null) break;
            if (!way) continue;
            await this.files.write(p, bytes, null);
            break;
          }
          leave(p);
          continue;
        }
        // (another text comes here: after all the others, and once each of these could be looked at, for any may be the file that
        //  was here till now, and not to be had)
        if (bytes && !late.has(p) && local.has(p) && !isToken(local.get(p)) && !ours.has(p) && !apart.has(p) && !unchanged(p, sha) && i + 1 < written.length && !edited(p, await this.files.read(p), bytes)) {
          await this.files.sha(p); // (one that can't be looked at is left out here, before any of these is written)
          late.add(p);
          if ((lateSize += bytes.length) <= HELD_BYTES) ready.set(p, bytes); // (else it is asked for once more)
          written.push(p);
          continue;
        }
        agreed[p] = sha;
        away.delete(p);
        delete unread[p];
        if (unchanged(p, sha)) continue;
        twins.delete(p);
        // (each step only if the file is still what was just read here: an edit landing in between starts the file again)
        // (only reuse a copy made in this pull. After an interruption, an editor may be saving to the old copy
        //  even if its bytes still match. Let bothChanged move the local file to a fresh name before writing theirs)
        let kept: Kept | null = null;
        for (let tries = 0; ; tries++) {
          if (tries === FILE_TRIES) throw this.of(new Error(inTheWay(p).some((q) => q.startsWith(as(p) + "/")) ? `in Cloud there is a file ${p}, and here a folder ${p}: rename the folder here` : `${p} couldn't be written: it kept changing here, or something that isn't synced has its name`), p);
          const now = await this.files.sha(p), ids = now === null ? [] : await which(p, now);
          // (fetched, or let go of, since it was listed: looked at anew)
          if (now !== null && !apart.has(p) && isToken(now) !== (mark !== null)) throw new Moved();
          // (just what the volume has was here, and is deleted or moved since it was listed: looked at anew too)
          if (now === null && local.get(p) === sha) throw new Moved();
          if (now === sha) {
            for (const id of ids) whose.set(p, [sha, id]);
            isHome(p, sha, ids);
            // (whose it is, of the file those bytes were in: one gone meanwhile was perhaps not the volume's)
            if ((await this.files.owned?.(p)) !== false) {
              if (this.files.owned && (await this.files.sha(p)) !== sha) continue;
              await metHere(p);
              journal.settle(p, [sha]);
            } else if ((await takeUp(p)) !== null) continue;
            else twin(p, sha);
            break;
          }
          // (one put back since it was listed: the person's, and kept beside this one)
          if (now !== null && (meant.has(p) || !local.has(p))) for (const q of (await this.putBack(new Map([[p, now]]), base, journal.did, said)).back) back.add(q);
          // (a file here that isn't the volume's: aside, still not the volume's, nothing of it goes up)
          if ((now !== null || apart.has(p)) && this.files.owned && !(await this.files.owned(p))) {
            if ((await takeUp(p)) !== null) continue;
            const copy = copyName(as(p));
            if (copy === null) { long.add(p); leave(p); break; }
            await setApart(p, copy);
            continue;
          }
          // (just what the volume had here, and still a file it has under another name: both kept)
          if (now !== null && known(p).includes(now) && (await movedHere(p, now))) {
            if (await bothChanged(p, now)) continue;
            leave(p);
            break;
          }
          // (…or has perhaps, and it can't come yet: this one stays till then)
          if (now !== null && !ours.has(p) && p in agreed && known(p).includes(now) && !isToken(now) && (await onlyHere(p, bytes!))) { later(p, OTHER); agreed[p] = now; break; }
          // (…or another file with the same bytes put there since it was listed)
          const id = now !== null && !mark ? await this.files.which?.(p) : null;
          if (id && known(p).includes(now)) stranger(p, id);
          // (changed on both sides, or here since it was listed: the two put together, if that is plain. Written as an edit of
          //  the person's is, and what it is put together with is noted before and after: were this sync cut short, the next
          //  one starts from there, or keeps both, so nothing deleted here meanwhile is back)
          if (now !== null && !known(p).includes(now)) {
            const one = await bothOf(p, now, bytes, sha).catch(its(p));
            // (not known yet what the two are to each other: both stay where they are till then, and the rest goes on)
            if (one === "later") { leave(p); seeking.add(p); this.again = true; break; }
            if (notSaid.delete(p)) { journal.expect([{ p, from: known(p), next: sha }]); await this.noteKept(); }
            const both = one?.bytes, is = both && (await sha256(both)), note = { sha, snapshot: head.snapshot! };
            // (a copy somebody changed since doesn't keep ours any more: another is made)
            if (kept && (await this.files.sha(kept.copy)) !== kept.sha) kept = null;
            let safe = !one?.mine;
            if (one?.mine) {
              const by = kept?.copy ?? copyName(as(p));
              if (by !== null && kept?.sha !== now) kept = await copied(p, by, one.mine, now, kept);
              safe = kept !== null;
            }
            // (one nothing was known of before has no version both started from, so nothing to note: cut short, the journal says what was
            //  taken, or the two meet anew)
            if (both && is && safe && (baseFiles[p] === undefined || (this.join(base, p, { ...note, is }) && (await this.noteKept())))) {
              const copy = one?.mine ? kept?.copy : undefined;
              if (copy && (await this.files.sha(copy)) !== now) continue;
              const put = await (is !== sha && this.files.put ? this.files.put(p, both, now, undefined, undefined, copy) : this.files.write(p, both, now, undefined, undefined, copy));
              if (!put) continue;
              // (what the volume has, if nothing of ours is left to send)
              if (put === true) {
                await metHere(p);
                this.isJoined(base, p, note);
                if (is !== sha) merged.set(p, is);
                isHome(p, is, ids, now);
                await stays(p, sha, id);
                // (what the copy was for is undone meanwhile: nothing of ours is missing from this)
                if (kept && !one?.mine) await uncopied(kept);
                break;
              }
            }
            // (the two couldn't be put together. Another tab may save to the copy even after a last check.
            //  Leave it alone and move the local file to a fresh name before writing the volume's version)
            kept = null;
            if (await bothChanged(p, now)) continue;
            leave(p);
            break;
          }
          if (now === null && stuck(p)) {
            leave(p);
            break;
          }
          if (now === null) {
            const way = await cleared(p);
            if (way === null) { leave(p); break; }
            if (!way) continue;
            // (what was deleted or moved here of p is what the volume had: from now on this one stands for p. Said first,
            //  for a page closed in between lists it anew, and two that stand for p are not told apart)
            const was = by.get(p);
            if (was) await this.outdated(was.trashed || was.path !== p ? marks.filter((m) => m.mark.at === p) : null, agreed, new Set([p]));
          }
          if (mark) {
            await journal.moving([[p, now, sha]]);
            const [is] = await this.files.place!([{ path: p, mark, now }]);
            if (!is) { if (now === null) await again(); continue; }
            if (is !== true) { pass(p, is); break; }
            by.set(p, { id: "", path: p, trashed: false, mark: { vid: this.vid, ...mark } });
            break;
          }
          // (put back meanwhile as it was before: the copy of what was undone goes)
          if (kept && now !== null) { await uncopied(kept); kept = null; }
          // (on a drive the file may have gone since the listing. In that case discard the earlier
          //  expectation so change writes the new one before it creates the file)
          const absentOnDrive = now === null && !this.files.ident;
          if (absentOnDrive && journal.did.get(p)?.some((x) => x !== null && x !== sha)) journal.settle(p, [null], []);
          const ident = now === null ? journal.identFor(p) ?? this.files.ident?.(p) : undefined;
          // (over the file looked at above, not over another with the same contents moved there since)
          const over = now !== null && this.files.which && ids.length === 1 ? ids[0] : ident;
          // (one that was to be removed: only as it was then. Saved again since, as it was too, it is looked at anew)
          const put = await journal.change(p, absentOnDrive ? [null] : known(p), sha, () => this.files.write(p, bytes!, now, over, now === null ? undefined : meant.get(p)), (r) => r === true, ident !== undefined, ident);
          // (no room for it here, where only some files are listed anyway)
          if (put === "full" && now === null && this.o.listOnly) { pass(p, (await this.files.full?.(EVERY)) ? "all" : "full"); break; }
          // (not taken here: only in the volume, and what this device had there is still what it agreed on)
          if (put === "unread" || put === "full") {
            unread[p] = put === "full" ? "" : sha;
            if (now === null) delete agreed[p];
            else agreed[p] = now;
            // (the room kept for it is another's)
            if (put === "unread" && now === null && Object.keys(unread).some(forRoom)) this.again = true;
          }
          if (put === true) {
            isHome(p, sha, ident === undefined ? ids : [ident], now);
            if (ident === undefined) await stays(p, sha, id); else whose.set(p, [sha, ident]);
          }
          if (put) break;
          if (now === null) await again();
        }
        const is = merged.get(p);
        if (is === undefined) ours.delete(p); else ours.set(p, is);
      }
      const putHere = (p: string): boolean => {
        const sha = local.get(p)!, m = by.get(p), id = whose.get(p)?.[1], token = isToken(sha) ? sha : m && !m.trashed && m.path === p && m.mark.sha === sha ? tokenOf(m.mark) : null;
        if (token) return !!journal.moves.get(p)?.now.includes(token);
        return id !== undefined && (journal.identsAt(p).includes(id) || (journal.wrote(p, sha) && identIn(base, p).includes(id)));
      };
      for (const p of gone) {
        delete agreed[p];
        away.delete(p);
        twins.delete(p);
        delete unread[p];
        if (ours.has(p)) continue; // (changed here, removed there: ours is pushed again)
        // (removed by a commit of ours that no answer came for: here now, it was put back since, and is the person's; unless
        //  it is known that this sync put that very file there)
        if (local.has(p) && !putHere(p) && journal.sent.some((c) => c.on === (base?.snapshot ?? null) && c.files[p] === null)) { ours.set(p, local.get(p)!); continue; }
        // (one listed without its contents has nothing to put in Trash: it goes, once the record is without it)
        //  (moved here from another name, whose removal is sent: the volume is to have it at this one, as `wasMoved` below)
        if (isToken(local.get(p))) {
          const id = by.get(p)?.id;
          if (id && (await isFrom(p, id))) ours.set(p, local.get(p)!); else drop.push(p);
          continue;
        }
        const was = known(p).filter((x) => x !== null);
        if (was.length && (local.has(p) || skipped.has(p))) owed[p] = was.length === 1 ? was[0] : was;
      }
    }

    // (what was made or changed here at the path of a file only the volume has, for this device couldn't take it: kept
    //  beside it, never sent over it)
    for (const [p, sha] of [...ours]) {
      if (sha === null || !(p in unread)) continue;
      index();
      if ((await besideIt(p, () => copyName(p), sha, makeWay)) === null) { long.add(p); continue; } // (kept where it is, and not sent: `held`, below)
      delete agreed[p];
    }

    // (removals owed, of this pull or from before: the volume has the file again, or it is here, or gone, or still to come)
    const due: string[] = [];
    for (const p of Object.keys(owed)) {
      if (!(p in agreed) && skipped.has(p)) continue;
      // (one the person put back since it was removed here is theirs, the same bytes or not)
      if (!(p in agreed) && local.has(p) && !ours.has(p) && [owed[p]].flat().includes(local.get(p)!)) {
        if (!(await wasMoved(p))) { due.push(p); continue; }
        // (moved from here to where the volume has it by now, and perhaps back: the person's, wherever it is)
        const now = await this.files.sha(p);
        if (now !== null) ours.set(p, now);
      }
      delete owed[p];
    }

    // (the pull is done: agreed before anything is pushed. If HEAD moves before our commit, what was just pulled is
    // compared with this, so a file removed there meanwhile is removed here, never taken for a new one of ours. A store
    // that refuses it, as a full one, doesn't keep our changes from going up: the error is said when nothing is left to push.
    // (Not so where it is one to go by.) And removals come after it, for it says what they are: a page closed among them makes the rest when it is back)
    let refused: { error: unknown } | null = null;
    try {
      // (those listed that the record is without, and that go once it is kept)
      const keep = () => this.saveBase(baseNow(head.generation, head.snapshot), (b) => { for (const p of drop) journal.moves.set(p, { was: null, now: [local.get(p)!] }); journal.moved(b, false, same); });
      const were = new Map(due.map((p) => [p, known(p)]));
      await take(Object.keys(owed));
      // (looked at anew if the volume has taken any of them away: it may have been moved or deleted here since)
      // (…and one put back from Trash since is none of the volume's any more)
      await this.outdated(marks.some(({ mark: m }) => !m.out && !(m.at in agreed)) ? null : marks, agreed, undefined, new Set(drop));
      keep();
      await this.record.kept();
      this.homes.clear(); // (from now on the record says it)
      await this.settled(marks);
      const back = new Set<string>();
      await journal.moving(drop.map((p) => [p, local.get(p)!, null]));
      for (const p of drop) if (!(await takeAway(p, local.get(p)!))) back.add(p);
      if (back.size) {
        // (its contents came in meanwhile: they are what the volume had, and go to Trash as any other's. Written down like any
        //  other's too: closed just then, it isn't the person who deleted it)
        for (const { path, trashed, mark: m } of await this.marks()) if (!trashed && path === m.at && back.has(path) && m.sha !== undefined && !m.out && tokenOf(m) === local.get(path)) {
          const { sha } = m, is = (await this.files.version?.(path)) ?? undefined;
          if (is !== undefined) { this.taking([[path, is]]); mine.set(path, is); }
          // (not made: it is gone from there by now, or another. Either way what is there later is the person's)
          await journal.change(path, [sha], null, () => this.files.remove(path, sha, is), () => true);
        }
        // (deleted here meanwhile, and perhaps put back, or written since: from now on it's one of the person's own, that the
        //  volume has no more)
        await this.outdated(null, agreed, back);
      }
      for (const p of [...due]) if (await replaced(p)) { due.splice(due.indexOf(p), 1); delete owed[p]; ours.set(p, local.get(p)!); }
      // (the volume is under a key that isn't the account's last any more: a browser that was removed has that one too, so what
      //  this says of them may be its doing. They go to Trash, as any, and the person hears which)
      if (due.length && (await repo.overtaken?.())) {
        const still = new Set(Object.values(agreed)), paths = due.filter((p) => !still.has(local.get(p)!));
        if (paths.length) this.o.told?.({ what: "removed", paths });
      }
      journal.expect(due.map((p) => ({ p, from: were.get(p)!, next: null })));
      // (a folder with nothing else in it goes whole: none is left here empty, and Trash has the folder, not its files)
      for (const [d, ps] of wholeFolders(due)) {
        if (leftOut.has(d)) continue;
        if (!(await this.files.removeFolder!(d, new Map(ps.map((p) => [p, local.get(p)!])), this.files.version && meant).catch((e) => { throw new Failed(e); }))) continue;
        for (const p of ps) { journal.settle(p, [null]); delete owed[p]; }
      }
      for (const p of due) {
        if (!(p in owed)) continue;
        const gone = await trash(p).catch((e) => { throw new Failed(e); });
        // (one that stays is the person's, and none of the volume's: a sync after this one isn't to find it as its own)
        if (gone) journal.settle(p, [null]); else journal.settle(p, were.get(p)!, []);
        delete owed[p];
      }
      if (were.size) { keep(); await this.record.kept(); }
      if (due.length && Object.keys(unread).some(forRoom)) this.again = true; // (there may be room now)
      // (what was there as this began, or is of this: another tab may have written down more since, and not yet why)
      // (…nor while the store, which may refuse a shorter journal too, still has the lines they go with)
      if (!journal.refused) this.taking([], (p, is) => mine.get(p) === is && !(p in owed) && !journal.elsewhere(p).length);
    } catch (error) {
      if (error instanceof Failed) throw error.error;
      //  (nor where it is the folder that refused, and not the record: what was taken off there by now, and what is still to go,
      //   the journal knows, and a push would make another record without it)
      if (error instanceof Moved || this.record.sure || this.given.has(error as object)) throw error;
      refused = { error };
    }
    const settled = async (s: SyncState) => {
      if (refused) throw refused.error;
      await this.record.kept();
      if (s.state === "idle") this.rested = true;
      return this.tell(s);
    };
    for (const p of leftOut) ours.delete(p);
    // (a file of ours the volume can't take beside one that isn't here: kept, and said, for the person to rename)
    const beside = (more: Iterable<string> = []) => { const absent = [...away, ...Object.keys(unread), ...leftOut, ...more]; return (p: string) => absent.some((q) => q === p || inWay(q, p, false) !== null); };
    const cant = beside(), held = [...ours.keys()].filter((p) => ours.get(p) !== null && cant(p)), heldAs = new Set(held.map((p) => ours.get(p)!));
    for (const p of held) ours.delete(p);
    // (a conflict copy the person has deleted or renamed since is dealt with: not reported)
    const standing = async () => {
      const gone = async (c: string) => !empty.has(c) && (await this.files.sha(c).catch(() => undefined)) === null;
      for (const c of [...this.conflicts]) if (await gone(c)) {
        this.conflicts = this.conflicts.filter((x) => x !== c);
        this.noted([], [c]);
        // (another tab may have made one of this name while that was looked up: that one is still to be said)
        if (!(await gone(c))) this.noted([c]);
      }
    };
    const instead = new Set<string>(); // (what is another file here now, and waits)
    let kept = 0; // (deletions made here that wait, `staying`)
    const lost: string[] = []; // (listed here without contents that no snapshot has any more)
    const tooLarge: string[] = [], tooLargeAt: Record<string, string> = Object.create(null);
    const swapped = () => [...instead, ...Object.keys(unread).filter((p) => unread[p] === OTHER)].sort();
    const waitingNow = () => kept + Object.keys(unread).filter((p) => unread[p] === WAITS).length;
    const idle = (generation: number, snapshot: string | null): SyncState => ({ state: "idle", generation, snapshot, conflicts: [...new Set(this.conflicts)], ...(this.stored ? { stored: this.stored } : {}),
      ...(tooLarge.length ? { too_large: tooLarge, too_large_at: tooLargeAt } : {}), ...(Object.keys(unread).some((p) => !isLater(unread[p])) ? { unread: Object.keys(unread).filter((p) => !isLater(unread[p])).sort() } : {}), ...(Object.keys(unread).some(forRoom) ? { no_room: Object.keys(unread).filter(forRoom).sort() } : {}), ...(away.size + held.length ? { name_taken: [...new Set([...away, ...held])].filter((p) => !seeking.has(p)) } : {}), ...(long.size ? { too_long: [...long].sort() } : {}), ...(lost.length ? { lost: lost.sort() } : {}), ...(leftOut.size ? { trouble: Object.fromEntries([...leftOut].sort().map((p) => [p, this.trouble.get(p)?.why ?? ""])) } : {}), ...(waitingNow() ? { deletions: waitingNow() } : {}), ...(swapped().length ? { replaced: swapped() } : {}), ...(over.size ? { over: [...over].sort() } : {}) });

    if (ours.size === 0) {
      await standing();
      return settled(idle(head.generation, head.snapshot));
    }

    // (ours, pushed on HEAD; a file over the core's per-file limit is kept here and named, never sent)
    const changes: Change[] = [];
    const pushed: Record<string, string | null> = Object.create(null), from = new Map<string, Ident>(); // (`from`: which files that was read from)
    const missing: string[] = [];
    // (a file left out may be one of those that are gone from their names, under a new name: what was there stays in the volume
    //  till that one is sent)
    const out = [...leftOut].filter((p) => skipped.has(p)), mayBe = (p: string, marks: Marked[], at = out) => at.some((q) => {
      // (its mark says where one listed only is from, or had its contents from; and what became of p, if p was one. Else it
      //  may be p, unless it is what the volume has there, or known to be another file, there before: a new one with another
      //  identity may be a copy)
      const m = marks.find((x) => !x.trashed && x.path === q);
      if (m || isToken(agreed[p])) return m?.mark.at === p;
      const id = whose.get(q)?.[1], l = was(p);
      // (by the record both names may be of that one file, moved to and fro as a sync ran: with the contents the record has for q
      //  it is p all the same)
      return !(q in agreed) || (id && l.length ? l.includes(id) : asListed.get(q) !== agreed[q] || (!l.length && agreed[q] === agreed[p]));
    });
    // (…neither deleted there, nor written over: not by another file at its name, nor, where that isn't known, by another text.
    //  An edit goes)
    const swaps = async (p: string, id: string | undefined, bytes: Bytes | null) => {
      if (!(p in agreed) || !mayBe(p, marks)) return false;
      const l = was(p);
      if (!bytes) return true;
      if (id && l.length) return !l.includes(id); // (the file that was there, whatever is in it now, or another)
      const old = await repo.read(headSnap!, p, this.fetch).catch(() => null);
      return !old || !edited(p, old, bytes);
    };
    for (const [p] of ours) {
      // (a name in another form than this device lists: gone, its file sent under the name it has here)
      const sha = as(p) === p && !(takenBack.has(p) && ours.get(p) === null) ? await this.files.sha(p) : null;
      if (sha === null) {
        missing.push(p);
        continue;
      }
      if (await meets(p)) throw new Moved(); // (made here since: looked at anew)
      // (asked again right before it's read: a file that isn't the volume's is never sent, whatever path brought it here)
      if (this.files.owned && !(await this.files.owned(p))) continue;
      // (a file moved, or put back, whose contents aren't here: the volume has them, at the path and in the snapshot its
      //  mark says, and nothing of them is sent. Where that is still so in HEAD, from there)
      if (isToken(sha)) {
        if (sha === agreed[p]) continue;
        if (await this.files.foreign?.(p)) { this.again = true; continue; }
        const { at, v } = ofToken(sha), there = agreed[at] === sha;
        if (!there && !(await this.held(v, at))) { lost.push(p); continue; }
        if (await swaps(p, whose.get(p)?.[1], null)) { instead.add(p); continue; }
        changes.push({ path: p, bytes: null, from: at, ...(there ? {} : { of: v }), mtime_ms: this.now() });
        pushed[p] = sha;
        continue;
      }
      const is = await this.files.which?.(p);
      // (gone, or not the volume's any more, as it was read: the next sync looks at it again, the others go up)
      const bytes = await this.files.read(p).catch(async (e) => {
        if ((await this.files.sha(p)) !== null && (await this.files.owned?.(p)) !== false) throw e;
        return null;
      });
      // (someone else's writing by now, in what was read: the next sync sets it aside. And one written over since was
      //  perhaps someone else's when it was read: only what is still there after the answer is sent)
      if (!bytes || (this.files.foreign && ((await this.files.foreign(p)) || (await this.files.sha(p)) !== (await sha256(bytes)) || (await this.files.owned?.(p)) === false))) {
        this.again = true;
        continue;
      }
      if (bytes.length > MAX_FILE_BYTES) {
        tooLarge.push(p);
        tooLargeAt[p] = sha;
        continue;
      }
      const now = await sha256(bytes);
      if (now === agreed[p]) continue; // (as the volume has it already)
      if (is && !(await this.files.which!(p, [is]))) { this.again = true; continue; } // (another took its name as it was read: looked at anew)
      if (await swaps(p, is, bytes)) { instead.add(p); continue; }
      changes.push({ path: p, bytes, mtime_ms: this.now() });
      pushed[p] = now;
      if (is) from.set(p, [now, is]);
    }
    // (deletions, all looked at again after the last wait before the push: something that isn't synced may have the name of
    // any of them by now)
    if (missing.length) {
      const staying = new Set<string>(); // (moved here, its new name not one the volume can take now: as it was there)
      const pending = new Set<string>(), still: Marked[] = [], backNow = new Map<string, string>(), found = await list(pending, others, pending, undefined, still, undefined, backNow), were = away.size, now = trackers(still);
      // (left out by now as well: what is gone from p may have come to that name since this began)
      const outNow = [...leftOut].filter((q) => skipped.has(q) || pending.has(q));
      journal.look();
      for (const p of missing) {
        if (pending.has(p) && !backNow.has(p)) continue; // (or a file that isn't the volume's is there now)
        if (found.has(p)) {
          this.again = true; // (back since: compared by the next sync)
          continue;
        }
        if (!removed.has(p) && (await this.files.foreign?.(p, was(p)))) {
          this.again = true; // (removed by someone else since: the next sync brings it back)
          continue;
        }
        if (p in agreed && journal.elsewhere(p).includes(null)) {
          this.again = true; // (another tab's sync moved it aside, and may not have written the volume's back yet)
          continue;
        }
        if (this.files.unsynced?.(p) || isTaken(p)) {
          if (p in agreed) away.add(p);
          delete agreed[p];
          continue;
        }
        // (a file whose contents aren't here goes there only for what is seen here: its entry in Trash, or at another path
        //  that is sent with this, or that a push has sent. An entry that is just gone is no removal: it is listed here again)
        const to = journal.moves.get(p);
        if (isToken(agreed[p]) && !(to?.sent && to.was === agreed[p])) {
          const m = now.get(p);
          if (!m || tokenOf(m.mark) !== agreed[p]) { this.again = true; continue; }
          if (!m.trashed && pushed[m.path] !== agreed[p]) { staying.add(p); continue; }
        }
        // (one taken back that is at its path still is none of those left out. And while what replaced another waits, it may be
        //  this one)
        if (p in agreed && !backNow.has(p) && (instead.size || mayBe(p, still, outNow))) { staying.add(p); kept++; continue; }
        if (p in agreed) changes.push({ path: p, bytes: null, mtime_ms: this.now() });
        pushed[p] = null;
      }
      // (a file of ours that can't be beside one of those is held, as above; and where one was moved from, it stays, with
      //  whatever is beside that in turn)
      for (let more = away.size !== were || staying.size > 0; more; ) {
        more = false;
        const cant = beside(staying);
        for (const c of [...changes]) {
          if (removes(c) || !cant(c.path)) continue;
          changes.splice(changes.indexOf(c), 1);
          held.push(c.path);
          const from = c.from !== undefined && pushed[c.path] === agreed[c.from] ? changes.findIndex((x) => x.path === c.from && removes(x)) : -1;
          if (c.from === undefined) heldAs.add(pushed[c.path]!);
          delete pushed[c.path];
          if (from < 0) continue;
          delete pushed[c.from!];
          changes.splice(from, 1);
          staying.add(c.from!);
          more = true;
        }
      }
      // (one whose contents are here, too: with its old path gone, and no other file there with the same, they would be on this
      //  device alone. Not where that name is needed by what goes up)
      if (heldAs.size) {
        const there = new Set([...Object.keys(agreed).filter((p) => !(p in pushed)).map((p) => agreed[p]), ...Object.values(pushed)]);
        for (const { path: p } of changes.filter(removes)) {
          if (!heldAs.has(agreed[p]) || there.has(agreed[p]) || changes.some((c) => !removes(c) && inWay(p, c.path, false) !== null)) continue;
          changes.splice(changes.findIndex((c) => c.path === p), 1);
          delete pushed[p];
          there.add(agreed[p]);
        }
      }
      // (while a deletion has to wait, none of those taken back is said to be gone yet: what waits may be one of them, in Trash or
      //  under another name, or come to be at a path that one has by then. What is known goes with this push all the same)
      if (staying.size || heldAs.size || instead.size) this.back = [];
      // (kept before it is said: with the name free again, the file is one that comes back, not one deleted here)
      if (away.size !== were) {
        try {
          await owing();
          this.saveBase(baseNow(head.generation, head.snapshot), (b) => journal.moved(b, false, true));
        } catch (error) {
          if (error instanceof Moved) throw error;
          refused ??= { error };
        }
      }
    }
    // (a file moved here since this sync looked: its old path goes with it, so the next one sends both. By itself it would
    //  be a copy, and nothing here would stand for the old path any more)
    for (let i = changes.length - 1; i >= 0; i--) {
      const { path: p, from, of } = changes[i];
      if (from !== undefined && of === undefined && leftOut.has(from)) { changes.splice(i, 1); delete pushed[p]; continue; } // (with that one)
      if (from === undefined || of !== undefined || pushed[from] === null || (await this.files.sha(from)) !== null) continue;
      changes.splice(i, 1);
      delete pushed[p];
      this.again = true;
    }
    if (changes.length === 0) {
      await standing();
      return settled(idle(head.generation, head.snapshot));
    }
    // (every push adds one index file, and HEAD names so many at most: those that are many of a size are made one, in this push. One at
    //  the limit whose files can't be takes none, whatever we send: that's the volume's state, not any file's)
    // (from here on under the key that the account's browsers write with now, if that is another)
    await repo.toWrite?.(headSnap, this.fetch);
    const fewer = await this.fewer(repo, head.index);
    if (head.index.length - fewer.gone + 1 > MAX_INDEX_FILES) return settled({ state: "needs-compaction", index_files: head.index.length });
    // (too large for one push: half of it, then half again, until it fits; the rest goes in the next push)
    const time_ms = headSnap ? Math.max(this.now(), headSnap.time_ms + 1) : this.now();
    let units = inOrder(changes, (p) => agreed[p], (p) => pushed[p]), batch = changes, staged: Staged;
    // (no room for all of it: what deletes files still goes, but for a file that has another name now, which is to go up first.
    //  One with the same bytes is that file, once each; a new one with others may be one renamed and changed, and which one isn't
    //  known: none of its kind goes)
    if (this.full) {
      const kind = kindOf, as = new Map<string, string[]>();
      for (const c of changes) if (c.bytes !== null) { const sha = pushed[c.path]!; as.set(sha, [...(as.get(sha) ?? []), c.path]); }
      units = units.filter((u) => u.every((c) => c.bytes === null)).filter((u) => u.every((c) => !as.get(agreed[c.path])?.pop()));
      const unknown = new Set([...as.values()].flat().filter((p) => !(p in agreed)).map(kind));
      units = units.filter((u) => u.every((c) => !unknown.has(kind(c.path))));
      batch = units.flat();
      if (batch.length === 0) throw this.full;
    }
    /** The core or the server refuses something of what is sent: half of it, then half of that, until it is one file's, which
     *  is left out. */
    const refusedOne = (e: unknown): "more" => {
      if (units.length > 1) { this.atMost = Math.ceil(units.length / 2); return "more"; }
      throw this.of(e, (batch.find((c) => !removes(c)) ?? batch[0]).path);
    };
    if (this.atMost !== null && units.length > this.atMost) batch = (units = units.slice(0, this.atMost)).flat();
    for (;;) {
      try {
        staged = await repo.edit(headSnap, batch, this.fetch, { device, time_ms });
        break;
      } catch (e) {
        if (e instanceof CoreError ? !["TooLarge", "BadKey", "WeakKey", "MissingBlob", "CorruptBlob", "OtherKey"].includes(e.kind) : !(e instanceof CloudError || ofAll(e))) return refusedOne(e);
        if (!(e instanceof CoreError && e.kind === "TooLarge")) throw e;
        // (many files that took each other's names, more than one push takes: cut by their names alone, then)
        if (units.length === 1) units = inOrder(batch);
        if (units.length === 1) throw batch.length === 1 ? this.of(e, batch[0].path) : e;
        units = units.slice(0, Math.ceil(units.length / 2));
        batch = units.flat();
      }
    }
    staged.objects.push(...fewer.made);
    const inBatch = new Set(batch.map((c) => c.path));
    const sent: Sent = { snapshot: staged.snapshot, on: head.snapshot, files: Object.assign(Object.create(null), Object.fromEntries(Object.entries(pushed).filter(([p]) => inBatch.has(p)))) };
    // (by what was sent, which is no longer what was listed where it was put together, or saved again, since)
    for (const [p, x] of from) if (inBatch.has(p)) whose.set(p, x);
    Object.assign(sent, identsOf(sent.files));
    let generation: number | "moved";
    try {
      generation = await this.push(head.generation, staged, batch.every((c) => c.bytes === null), async () => {
        journal.send(sent);
        await this.record.kept().catch((e) => { if (e instanceof Moved || this.record.sure) throw e; });
      });
    } catch (e) {
      if (e instanceof Moved) throw e;
      // (it may be the index file, more than this connection takes or the account has room for, that the change waits for:
      //  sent without it, where HEAD has room, and with small ones from then on)
      if (fewer.made.length && head.index.length < MAX_INDEX_FILES && this.most !== 0) {
        this.most = 0;
        return "moved";
      }
      // (no room for what changed: what deletes files goes up all the same)
      if (e instanceof CloudError && !e.full && !e.fromToken && (e.status === 400 || e.status === 413) && !/^(key|before)_/.test(e.code)) return refusedOne(e);
      if (!(e instanceof CloudError && e.full)) throw e;
      this.fullToo = batch.every((c) => c.bytes === null);
      if (this.full || this.fullToo) throw e;
      this.full = e;
      return "more";
    }
    if (this.most === 0) this.most = INDEX.slow;
    if (generation === "moved") return "moved";
    this.atMost = null;
    this.merged = null;
    // (what this push added to the index needn't come back from Cloud)
    for (const x of staged.objects) if (x.role === "index") { this.kept.set(x.key, x.bytes); this.o.index?.put(x.sha256, x.bytes); }
    const deferred = new Set(changes.filter((c) => !inBatch.has(c.path)).map((c) => c.path));
    for (const [p, sha] of Object.entries(pushed)) {
      if (deferred.has(p)) continue;
      if (sha === null) delete agreed[p];
      else agreed[p] = isToken(sha) ? tokenOf({ at: p, v: staged.snapshot }) : sha;
    }
    const left = marks.length || by.size ? await this.stamp(sent) : []; // (else there are none: only this sync makes any)
    await owing();
    this.saveBase(baseNow(generation, staged.snapshot, time_ms));
    await this.record.kept();
    await this.apartFrom(left, agreed);
    if (deferred.size > 0) return "more";
    await standing();
    this.rested = true;
    return this.tell(idle(generation, staged.snapshot));
  }

  // ---- files listed here without their contents (cloud-marks.ts)
  /** Of the folders `over` (`EVERY`), those that have room by now: none has while the workspace itself is full. */
  private async withRoom(over: Iterable<string>): Promise<string[]> {
    const of = [...over], out: string[] = [];
    if (of.includes(EVERY) && (await this.files.full?.(EVERY))) return out;
    for (const d of of) if (!(await this.files.full?.(d))) out.push(d);
    return out;
  }
  private async marks(): Promise<Marked[]> {
    const out: Marked[] = [];
    if (this.files.mark) await this.files.list(undefined, undefined, undefined, undefined, out);
    return out;
  }
  /** `sent` is the volume's: each entry that it moved is at its new path there now, and what stood for a path it removed or
   *  wrote over doesn't any more. Returns the marks as they were whose entry stands for another path now.
   *  `since`: the snapshots later than `sent`, where the marks may not be those the record follows: one of such a snapshot was
   *  listed after `sent`, which says nothing of it. Any other says what the volume had before; left as it is, a file put back
   *  from Trash meanwhile would be taken for one deleted elsewhere. */
  private async stamp(sent: Sent, marks?: Marked[], since?: ReadonlySet<string>): Promise<Pick<Mark, "at" | "v">[]> {
    const left: Pick<Mark, "at" | "v">[] = [];
    // (one whose contents were fetched, or that was moved, in between: looked at anew)
    for (let tries = 0; tries < FILE_TRIES && this.files.mark; tries++) {
      const all = (tries === 0 && marks) || (await this.marks()), changes = this.stamps(sent, all, since, left);
      // (another entry may stand there: the same file listed twice, one of them put back from Trash)
      const stands = (m: Mark) => all.some((x) => !x.trashed && x.path === m.at && x.mark.at === m.at && !changes.some((c) => c.was === x && c.mark?.at !== m.at));
      const done = changes.length ? await this.marking(all, changes) : [];
      for (const [i, { was, mark }] of changes.entries()) if (done[i] && mark && mark.at !== was.mark.at && !stands(was.mark)) left.push(was.mark);
      if (!done.includes(false)) break;
    }
    return left;
  }
  /** Those of them that the volume still has where they were (another took their name here while they were sent under a new
   *  one, say) are listed by nothing here now: this sync's doing, not a loss. What has the name here is what the person put
   *  there in its place. Said once the record is kept. */
  private async apartFrom(left: Pick<Mark, "at" | "v">[], agreed: Record<string, string>) {
    await this.journal.moving(left.filter((m) => agreed[m.at] === tokenOf(m)).map((m) => [m.at, tokenOf(m), null, true]));
  }
  /** Changes these marks, of `all` there are, once it is written down what stands for each path then. */
  private async marking(all: Marked[], changes: { was: Marked; mark: Mark | null }[]): Promise<boolean[]> {
    const to = new Map(changes.map((c) => [c.was, c.mark])), of = (l: Marked[]) => new Map([...trackers(l)].map(([at, m]) => [at, tokenOf(m.mark)]));
    const was = of(all), now = of(all.flatMap((m) => { const mark = to.get(m); return mark === undefined ? [m] : mark ? [{ ...m, mark }] : []; }));
    await this.journal.moving([...new Set([...was.keys(), ...now.keys()])].filter((at) => was.get(at) !== now.get(at)).map((at) => [at, was.get(at) ?? null, now.get(at) ?? null]));
    return this.files.mark!(changes);
  }
  private stamps(sent: Sent, marks: Marked[], since: ReadonlySet<string> | undefined, left: Pick<Mark, "at" | "v">[]) {
    const changes: { was: Marked; mark: Mark | null }[] = [], done = new Set<Marked>();
    for (const [p, sha] of Object.entries(sent.files)) {
      if (!isToken(sha)) continue;
      const same = marks.filter((m) => !done.has(m) && tokenOf(m.mark) === sha), was = same.find((m) => !m.trashed && m.path === p) ?? same.find((m) => !m.trashed) ?? same[0];
      if (!was) {
        // (renamed while it was sent, one went to its old path and to its new one: it stands for the first of them alone)
        const twin = marks.some((m) => done.has(m) && tokenOf(m.mark) === sha);
        if (twin) left.push({ at: p, v: sent.snapshot });
        continue;
      }
      done.add(was);
      const { out: _, ...mark } = was.mark;
      changes.push({ was, mark: { ...mark, at: p, v: sent.snapshot } });
    }
    // (one whose contents were fetched is a file like any other: the record says what was sent of it. Those of `sent` itself
    //  were said before a page was closed in the middle of this)
    for (const was of marks) if (!done.has(was) && !was.mark.out && was.mark.v !== sent.snapshot && !since?.has(was.mark.v) && was.mark.at in sent.files) changes.push({ was, mark: was.mark.sha === undefined ? { ...was.mark, out: true } : null });
    return changes;
  }
  /** What the volume has at a mark's path isn't what the mark says any more: it stands for that path no longer. (`of`: only
   *  those of these paths, and one that is there too. `drop`: one at its path that isn't among these, and that the volume
   *  has no more, is a file of the person's own.) */
  private async outdated(marks: Marked[] | null, agreed: Record<string, string>, of?: Set<string>, drop?: Set<string>) {
    for (let tries = 0; tries < FILE_TRIES && this.files.mark; tries++) {
      const changes: { was: Marked; mark: Mark | null }[] = [];
      const all = marks ?? (await this.marks());
      for (const was of all) {
        const { path, trashed, mark: m } = was, away = trashed || path !== m.at || (!!drop && !(m.at in agreed) && !drop.has(m.at));
        if (m.out || (of ? !of.has(m.at) : !away)) continue;
        if (agreed[m.at] !== tokenOf(m) && (m.sha === undefined || ((away || of) && agreed[m.at] !== m.sha))) changes.push({ was, mark: m.sha === undefined ? { ...m, out: true } : null });
      }
      if (changes.length === 0) return;
      const done = await this.marking(all, changes);
      if (!done.includes(false)) return;
      marks = null; // (fetched, or moved, in between)
    }
  }
  /** The record has the files whose contents were fetched: they are like any other from now on. */
  private async settled(marks: Marked[]) {
    const changes = marks.filter((m) => m.mark.sha !== undefined).map((was) => ({ was, mark: null }));
    if (changes.length) await this.files.mark?.(changes);
  }
  private folders: { of: string; nodes: Map<string, Map<string, Node>> } | null = null;
  /** The file at p in a snapshot. */
  private async node(snap: Snapshot, p: string): Promise<Node | undefined> {
    const n = await this.any(snap, p);
    return n?.type === "file" ? n : undefined;
  }
  private async any(snap: Snapshot, p: string): Promise<Node | undefined> {
    if (this.folders?.of !== snap.id) this.folders = { of: snap.id, nodes: new Map() };
    const dir = dirOf(p), { nodes } = this.folders;
    if (!nodes.has(dir)) nodes.set(dir, new Map((await this.repo!.list(snap, dir, this.fetch)).map((n) => [n.name, n])));
    return nodes.get(dir)!.get(p.slice(p.lastIndexOf("/") + 1));
  }
  /** What a snapshot has at p, where a folder above it may not be there. */
  private async there(snap: Snapshot, p: string): Promise<Node | undefined> {
    for (const f of above(p)) if ((await this.any(snap, f))?.type !== "dir") return undefined;
    return this.any(snap, p);
  }
  /** What is in a folder of a snapshot; nothing if it isn't there. */
  private async nodesIn(snap: Snapshot, dir: string): Promise<Node[]> {
    if (dir && (await this.there(snap, dir))?.type !== "dir") return [];
    return this.repo!.list(snap, dir, this.fetch);
  }
  /** Whether the snapshot `v` is still there, with a file at `at`. */
  private async held(v: string, at: string): Promise<boolean> {
    try {
      return (await this.node(await this.repo!.snapshot(v, this.fetch), at)) !== undefined;
    } catch (e) {
      if (e instanceof CoreError && (e.kind === "MissingBlob" || e.kind === "Unsupported")) return false;
      throw e;
    }
  }

  /** Of the index files that HEAD names, the small ones made one when there are many (small): stored by the push that is
   *  about to be made, and loaded here in their place (`gone`: how many fewer HEAD will name). What can't be done now waits
   *  for the next push: until the limit nothing depends on it. The old files stay in the store, for whoever reads by a HEAD
   *  of before. */
  private async fewer(repo: Repo, index: string[]): Promise<{ gone: number; made: Staged["objects"] }> {
    const none = { gone: 0, made: [] };
    const files = index.map((id) => ({ id, size: this.kept.get(`index/${id}`)?.length ?? Infinity })), full = index.length >= MAX_INDEX_FILES;
    try {
      // (at the limit the change waits for it: a small one, unless there are none)
      for (let max = full && small(files, full, INDEX.slow).length ? INDEX.slow : full ? INDEX.max : this.most; ; ) {
        const l = small(files, full, max), ones = new Set(l), of = `${repo.key ?? 1} ${l.join()}`;
        if (!l.length) return none;
        // (as it was made for a push that didn't land, if it is under the key that this one is)
        const bytes = this.merged?.of === of ? this.merged.bytes : await repo.mergeIndex(l, this.fetch).catch((e) => { if (e instanceof CoreError && e.kind === "TooLarge") return null; throw e; });
        // (they were packed, by another program, and are longer as one: fewer of them, now and from then on)
        if (!bytes || bytes.length > INDEX.max) {
          max = Math.floor(files.reduce((n, f) => (ones.has(f.id) ? n + f.size : n), 0) / 2);
          if (!full) this.most = max;
          continue;
        }
        this.merged = { of, bytes };
        const sha = await sha256(bytes), key = `index/${sha}`;
        this.kept.set(key, bytes);
        await repo.loadIndex([...index.filter((id) => !ones.has(id)), sha], this.fetch);
        return { gone: ones.size - 1, made: [{ key, bytes, sha256: sha, role: "index" }] };
      }
    } catch (e) {
      if (!this.unmerged) console.warn("cloud: the index files made fewer:", e);
      this.unmerged = true;
      return none;
    }
  }

  /** The file at `p` in any snapshot, whose folders may not all be there. */
  private async fileAt(snap: Snapshot, p: string): Promise<Node | undefined> {
    for (let dir = "", from = 0; ; ) {
      const to = p.indexOf("/", from), name = p.slice(from, to < 0 ? undefined : to), n = (await this.repo!.list(snap, dir, this.fetch)).find((x) => x.name === name);
      if (to < 0) return n?.type === "file" ? n : undefined;
      if (n?.type !== "dir") return undefined;
      dir = p.slice(0, to);
      from = to + 1;
    }
  }
  /** Whether a conflict copy of `p` in `snap`, whichever device's, is exactly these bytes. (One whose name was shortened isn't
   *  known for one: then there's a copy more.) */
  private async asCopy(snap: Snapshot, p: string, bytes: Bytes): Promise<boolean> {
    let at = "";
    for (let to = p.indexOf("/"); to >= 0; to = p.indexOf("/", to + 1)) {
      const name = p.slice(at ? at.length + 1 : 0, to);
      if (!(await this.repo!.list(snap, at, this.fetch)).some((x) => x.name === name && x.type === "dir")) return false;
      at = p.slice(0, to);
    }
    const [stem, ext] = stemOf(p.slice(at ? at.length + 1 : 0));
    for (const x of await this.repo!.list(snap, at, this.fetch)) {
      if (x.type !== "file" || x.size !== bytes.length || !x.name.startsWith(stem + " (conflict, ") || !x.name.endsWith(")" + ext)) continue;
      if (await this.repo!.holds(snap, at ? `${at}/${x.name}` : x.name, bytes, this.fetch).catch(noLonger)) return true;
    }
    return false;
  }
  /** Whether the volume had exactly these bytes at `p` once (or what they are taken for: VolumeOptions.lacking), in the versions
   *  of it that led to HEAD's: as far back as `p` was there, and the volume keeps them, but no further than EARLIER (then both
   *  files are kept). They name each other, so they come one after another. (A version of the size and time of the one after it
   *  isn't told from that one.) "later": not known by `until`, but for the first read of a pass. The file waits then, the others
   *  go on, and the next pass goes on from there, in this page or another. */
  private async earlier(head: Snapshot, p: string, bytes: Bytes, sha: string, until: number): Promise<boolean | "later"> {
    const like = this.o.lacking?.(p, bytes), sought = this.looks(), end = (r: boolean) => { sought.delete(p); return r; };
    const snapshot = async (id: string) => {
      const snap = this.snaps.get(id) ?? (await this.repo!.snapshot(id, this.fetch).catch(noLonger));
      if (snap) this.snaps.set(snap.id, snap);
      return snap;
    };
    let s = sought.get(p), at = head, last = "", n = 0, reads = 0;
    if (s?.sha !== sha) s = undefined;
    this.searching = true;
    try {
      for (;;) {
        // (looked at before, as far as that went)
        if (s && at.id === s.from) {
          const there = s.at === at.id ? at : await snapshot(s.at);
          if (!there) return end(false);
          [at, last] = [there, s.last];
          n += s.n; reads += s.reads; s = undefined;
        }
        if (!s && this.stepped && performance.now() > until) { sought.set(p, { sha, from: head.id, at: at.id, last, n, reads }); this.waits.add(p); return "later"; }
        this.stepped = true;
        if (!at.parent || ++n > EARLIER.snapshots) return end(false);
        const snap = await snapshot(at.parent);
        if (!snap) return end(false);
        const node = await this.fileAt(snap, p).catch(noLonger), is = node ? `${node.size} ${node.mtime_ms}` : "";
        if (!is) return end(false);
        if (is !== last) {
          if (node!.size === bytes.length && (await this.repo!.holds(snap, p, bytes, this.fetch).catch(noLonger))) return end(true);
          if (like && ++reads > EARLIER.reads) return end(false);
          const was = like && (await this.repo!.read(snap, p, this.fetch).catch(noLonger));
          if (was && like!(was)) return end(true);
        }
        [at, last] = [snap, is];
      }
    } finally { this.searching = false; }
  }
  /** how far `earlier` came with each file that waits for it (the record's ":sought"): what is here, and from which snapshot to
   *  which. Read anew when another tab wrote it. */
  private sought = new Map<string, Sought>();
  private soughtIs = "";
  /** something was put in `VolumeOptions.past`, or may have been by a page that was closed before it was looked after */
  private past = true;
  private looks(): Map<string, Sought> {
    const text = this.record.text(":sought");
    if (text !== this.soughtIs) {
      let l: [string, Sought][] = [];
      try { l = JSON.parse(text || "[]"); } catch {}
      this.sought = new Map(Array.isArray(l) ? l : []);
      this.soughtIs = text;
    }
    return this.sought;
  }
  /** …kept after a pass, of the files that still wait. (A store that refuses it: this page still has it) */
  private looked(): void {
    const sought = this.looks(), waited = this.soughtIs !== "";
    for (const p of [...sought.keys()]) if (!this.waits.has(p)) sought.delete(p);
    const text = sought.size ? JSON.stringify([...sought]) : "";
    try { if (text !== this.soughtIs) this.record.write(":sought", text); } catch {}
    this.soughtIs = this.record.text(":sought");
    if (sought.size) return;
    this.snaps.clear();
    // (what was read for that is kept no longer)
    if (waited || this.past) { this.past = false; this.o.past?.only([]); }
  }
  /** in this pass: the files left to wait, and whether anything was read for one */
  private waits = new Set<string>();
  private stepped = false;
  private snaps = new Map<string, Snapshot>();
  private searching = false;

  /** Whether HEAD is the base's snapshot or a later one. */
  private async follows(head: Snapshot, base: string, time: number): Promise<boolean> {
    if (head.id === base || head.time_ms > time) return true;
    for (let at = head, n = 0; at.parent && n < FOLLOWS; n++) {
      if (at.parent === base) return true;
      try {
        at = await this.repo!.snapshot(at.parent, this.fetch);
      } catch (e) {
        if (e instanceof CoreError && e.kind === "MissingBlob") return false; // (no longer kept)
        throw e;
      }
    }
    return false;
  }

  /** The commit of ours, made on `on` and never answered, that HEAD is or follows, its time, and the snapshots since; or null. */
  private async landed(head: Snapshot, on: string | null): Promise<{ sent: Sent; time: number; since: Set<string> } | null> {
    const sent = this.journal.sent.filter((c) => c.on === on);
    if (sent.length === 0) return null;
    const since = new Set<string>();
    let at = head;
    for (let n = 0; ; n++) { // (HEAD itself, then its ancestors, back to the one they were made on)
      if (n === ANCESTORS + 1 && !(await this.anyThere(sent))) return null;
      const found = sent.find((c) => c.snapshot === at.id);
      if (found) return { sent: found, time: at.time_ms, since };
      since.add(at.id);
      if (!at.parent || at.parent === on) return null;
      try {
        const next = this.walked.get(at.parent) ?? (await this.repo!.snapshot(at.parent, this.fetch));
        this.walked.set(next.id, next);
        at = next;
      } catch (e) {
        if (e instanceof CoreError && e.kind === "MissingBlob") return null; // (no longer kept)
        throw e;
      }
    }
  }
  /** (read on the way by an attempt that failed: the next goes on from there) */
  private walked = new Map<string, Snapshot>();
  /** Whether Cloud has the snapshot of any of these commits: it hasn't that of one that never came. */
  private async anyThere(sent: Sent[]): Promise<boolean> {
    for (const c of [...sent].reverse()) if (await this.repo!.snapshot(c.snapshot, this.fetch).catch(noLonger)) return true;
    return false;
  }

  /** Whether Cloud took nothing because the account has a newer key for its files, and this page can take it: the save is made
   *  anew under that one. (An older page shows what Cloud says.) */
  private async newerKey(e: CloudError): Promise<boolean> { return e.code === "key_needed" && !!(await this.repo?.overtaken?.()); }
  /** Upload `staged` under a push's lease and commit it at `base` (`sending` called just before): the new generation, or "moved" on a 409. A 410
   *  (a staged object gone, or the lease ended) uploads it all again once, under a new push. An index file that Cloud had and
   *  has no more goes with it, if it is kept here. */
  private async push(base: number, staged: Staged, deletes: boolean, sending: () => Promise<void>): Promise<number | "moved"> {
    const { client } = this.o, under = staged.key_gen === undefined ? {} : { key_gen: staged.key_gen };
    for (let round = 0; ; round++) {
      let push_id: string, renew: number, room: { used: number; max: number } | null;
      const bytes = staged.objects.reduce((n, o) => n + o.bytes.length, 0);
      try {
        const lease = await client.push(this.vid, base, { bytes, ...(deletes ? { deletes } : {}), ...under });
        room = lease.stored === undefined || !lease.stored_max ? null : { used: lease.stored, max: lease.stored_max };
        this.stored = room;
        push_id = lease.push_id;
        renew = this.now() + lease.lease_ms / 3;
      } catch (e) {
        if (e instanceof CloudError && (e.status === 409 || (await this.newerKey(e)))) return "moved";
        throw e;
      }
      const total = staged.objects.length;
      this.tell({ state: "pushing", staged: 0, total });
      let n = 0;
      for (const obj of staged.objects) {
        // (the lease kept while it uploads: a push slower than one lease would otherwise never be committed)
        if (this.now() >= renew) renew = this.now() + (await client.renew(this.vid, push_id)).lease_ms / 3;
        await client.putObject(this.vid, push_id, obj.sha256, obj.bytes);
        this.tell({ state: "pushing", staged: ++n, total });
      }
      await this.o.hooks?.beforeCommit?.(n);
      // (a browser was removed while this went up, say: nothing more is saved under the key it has)
      if (await this.repo?.overtaken?.()) return "moved";
      await sending();
      try {
        const r = await client.commit(this.vid, { push_id, base_generation: base, snapshot: staged.snapshot, index: staged.index, packs: staged.packs, declared_bytes: staged.declared_bytes, on_conflict: "reject", ...under, ...(staged.before ? { before: staged.before } : {}) });
        if (room) this.stored = { ...room, used: room.used + bytes }; // (there now)
        return r.generation;
      } catch (e) {
        if (e instanceof CloudError && (e.status === 409 || (await this.newerKey(e)))) return "moved";
        if (e instanceof CloudError && e.status === 410 && e.code === "gone") {
          const ours = new Set(staged.objects.map((o) => o.sha256)), lost = (e.absent ?? []).filter((id) => !ours.has(id));
          for (const id of lost) {
            const key = `index/${id}`, bytes = this.kept.get(key) ?? (await this.o.index?.get(id));
            if (!bytes || (await sha256(bytes)) !== id) throw new Damaged(this.vid);
            staged = { ...staged, objects: [...staged.objects, { key, sha256: id, role: "index", bytes }] };
          }
          if (lost.length || round === 0) continue;
        }
        throw e;
      }
    }
  }
}

