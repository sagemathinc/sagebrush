// One save of the folder into its volume (host/docs/drive.md), in a process of its own (saver.ts) that ends after it:
// the walk, the changed files read and encrypted by the core (cloud-core/, a restic v2 repository), sent, and HEAD moved.
//   - In steps of about STEP_BYTES: each step's objects are stored before HEAD names them, and HEAD moves only from the
//     version this save read (a compare-and-swap), so a stop at any moment leaves the version before, whole.
//     The next step is read and sealed while one is on its way, never more than one ahead; its objects go once that HEAD has moved.
//   - What each file was when it was saved (size, both times, which one it was, mode) is kept in saved.sqlite, written after HEAD:
//     only files that differ are read again. HEAD is the truth: when it isn't the one this file goes with (a crash
//     between the two, an older copy of the host's folder), the list is made again from HEAD, and every file is read
//     again: what HEAD says of one can't tell a change that kept its size and time. What's stored isn't sent again.
//   - What's gone from the folder is taken out last, after what's new is in; and a file isn't written over before what
//     was in it is saved under the name it has now (known by which file it is, or by its size and time, as a move keeps
//     them). So a file that was moved is in every version, also when another has its old name by now.
//   - And a file that's gone stays in the copy for a day, while the host looks (AWAY): it may be a disk that isn't connected, or be
//     back soon. Then a few go; many, or much, stay until the person has said whether they're to be kept in the copy or
//     to go. One that's only under another name, that the walk left out by a rule, or whose place something else has
//     taken goes at once; one that's there by now and that the walk didn't see (a disk connected meanwhile) stays.
//   - What can't be read, or is too big, keeps what was saved of it; when it has another name now (known by which file it
//     is), under the old one. Where the list doesn't say which one it was, what's gone and may be it is kept.
//   - A host's disk with no room for that list (or the cache) doesn't keep the folder from being saved: the list is made
//     from HEAD in memory then, for this one save, and the one on the disk is taken away before: what it knows (which
//     folder is which) would be older than the version saved.
//   - Versions without a HEAD are no new place: nothing is written there. Only a first save that was cut off leaves that by
//     itself, and it's known by start.json, kept from before anything is stored until HEAD is there, with the HEAD that's
//     to be sent as soon as it is: the next save sends that very one, and goes on from it.
//   - A file written so lately that a second write could have the same time isn't trusted: it's read again next time.
//   - Which files a version has is decided by the walk alone, before the first step: all, but for those right in a folder
//     whose list can't have them (walk.ts LIST_MAX). Nothing that's saved leaves the copy for that: when some of it is
//     still there, the save stops, and says which folder it is. So does one that would be more than can be put back.
//   - A file over FILE_MAX comes after all the others, a part at a time (large.ts), and is in a version only once all of it is
//     there; until then the copy keeps what was saved of it before. That goes on for LARGE_MS, then this save ends, and the next one
//     saves what's small and new before it goes on.
//   - Where what's new doesn't fit beside what's gone, on the way, it's stored first in versions that HEAD doesn't name, and
//     one step puts it in its place and takes out what's gone.
import { Database } from "bun:sqlite";
import { existsSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { partsOf, type Change, type Core, type Node as CopyNode, type Repo, type Snapshot } from "../../../web/workspace/cloud-core.ts";
import { settleFolder, under } from "../files/place.ts";
import { isThere, writeFileAtomic } from "../state-file.ts";
import { openAgain } from "./away-opened.ts";
import { openAbout, sealAbout, type About } from "./about.ts";
import { treeFiles, treeOf, treeSum } from "./away-tree.ts";
import { CACHED } from "./cached.ts";
import { mergeIndexes, RepoKey } from "./repo-key.ts";
import { LargeList, storeLarge, type Half } from "./large.ts";
import { createAll, StoreError, type VolumeStore } from "./s3.ts";
import { settings } from "./settings.ts";
import { FILE_MAX, fileEntry, FILES_MAX, folderEntry, idOf, LIST_MAX, madeOf, walk, WHOLE_MAX, type BigWhy, type Found, type Left, type Rules, type Walked } from "./walk.ts";
import type { Staged, StagedObject } from "../../../web/workspace/cloud-core.ts";

export const STEP_BYTES = 32 << 20, STEP_FILES = 2000;
/** HEAD's index list is written again as few files past this many. */
export const INDEX_MANY = 200;
/** More folders than this aren't told to the host, which then looks at times instead of watching. */
export const FOLDERS_TOLD = 25_000;
const CACHE_MAX = 96 << 20, UNSURE_MS = 2000;
/** Large files take turns with all the others: so long at once. And one that was written less than this ago is still being written
 *  (not in a folder saved whole to be put away: nobody is to work there, no later save comes for it, and what changes all the same is found as it's compared). */
const LARGE_MS = 300_000, LARGE_QUIET = 60_000;
/** One that couldn't be saved for so long, as it kept changing, is saved as it is at one moment (large.ts `moment`) */
const LARGE_BUSY = 30 * 60_000;
/** A large file's step in a folder saved whole: its pieces are all in memory until its list is made, as they're opened again before they go */
const WHOLE_STEP = 64 << 20;
/** Files whose names were exchanged go in one step up to this many bytes; and those that may have been, at most so many. */
const TIED_MAX = 2 * FILE_MAX, TIED_FILES = 100;
/** What was renamed since the last save changed no longer before its end than this. */
const SAVE_MS = 24 * 3600_000;
/** How long a file has to be gone before that's believed, and the most that counts between two looks: a host that was off, or
 *  whose clock was changed, didn't see it gone all that time. (An idle host looks every 6 hours) */
export const AWAY_MS = 24 * 3600_000, AWAY_LOOK = 7 * 3600_000;
/** This much gone isn't taken out of the copy without the person's word: so many files, so many bytes, or half of either
 *  (but for a few files, or little) */
export const AWAY_FILES = 1000, AWAY_BYTES = 100_000_000, AWAY_FEW = 3, AWAY_LITTLE = 1_000_000;
const HEX = /^[0-9a-f]{64}$/, dec = new TextDecoder(), enc = new TextEncoder();

/** A closed folder in one that's saved */
export type Apart = { path: string; at: number; has?: string; cleaned?: string[]; hold?: true };
/** `about`: what the copy is of, sealed (about.ts).  `empty`: 1, the folders with nothing in them are in it, 0, not all of them: there was no room, or the
 *  save isn't over (`unfinished`: files may be missing, too); none: from a program that didn't
 *  save them. */
export type Head = { snapshot: string; generation: number; host: string; time: number; index: string[]; empty?: 0 | 1; unfinished?: 1; about?: string;
  /** each piece that is there was opened again before it was sent (away-opened.ts), by every save since the store was empty */ opened?: 1 };
export function parseHead(b: Uint8Array): Head {
  let h: Head;
  try { h = JSON.parse(dec.decode(b)); } catch { throw new SaveError("broken", "the saved copy's HEAD can't be read"); }
  if (!h || !HEX.test(h.snapshot) || !Number.isSafeInteger(h.generation) || h.generation < 1 || !Array.isArray(h.index) || !h.index.every((i) => typeof i === "string" && HEX.test(i))) throw new SaveError("broken", "the saved copy's HEAD can't be read");
  return { snapshot: h.snapshot, generation: h.generation, host: String(h.host ?? ""), time: Number(h.time) || 0, index: h.index, ...(h.empty === 0 || h.empty === 1 ? { empty: h.empty } : {}), ...(h.unfinished === 1 ? { unfinished: 1 } : {}), ...(typeof h.about === "string" ? { about: h.about } : {}), ...(h.opened === 1 ? { opened: 1 } : {}) };
}

export type SaveCode = "gone" | "empty" | "many" | "other-host" | "moved" | "password" | "broken" | "room" | "older" | "names" | "taken" | "costly";
/** A folder with more files right in it than can be saved, and how many. */
export type Full = { path: string; files: number };
export class SaveError extends Error { constructor(readonly code: SaveCode, message: string, /** ("many": because of these) */ readonly full?: Full[]) { super(message); } }

/** Files that are gone from the folder and still in the copy: how much, and the folders with most of it ("": its top) */
/** (`empty`: so many of the files are still in the folder, with nothing in them any more) */
export type Gone = { files: number; bytes: number; empty?: number; folders: { path: string; files: number; bytes: number }[] };
/** `asks`: the person's word is waited for, on these (`n`: which question); `waits`: not gone for long; `kept`: only in the copy, by
 *  the person's word */
export type Away = { n?: number; asks?: Gone; waits?: Gone; kept?: Gone };
/** The person's word: to question `n`, or (`kept`) to what they had kept before */
export type AwayAnswer = { keep: boolean; n?: number; kept?: boolean };
export type SaveJob = {
  /** this host's id: HEAD says who wrote it, and only this host may */
  host: string;
  folder: string; password: string; rules: Rules;
  /** the host's place for this volume's list and cache (never in the folder) */
  state: string;
  /** an empty folder is meant: everything in it was removed on purpose */
  emptied?: boolean;
  /** the host's name, the folder and the home folder, for a browser that has only what opens the copy */
  about?: Pick<About, "name" | "folder" | "home">;
  /** …and what's gone at this look goes at once: the person has just said so. (Not what they chose to keep only in the copy) */
  goes?: boolean;
  /** by what the host was told last, some of what's gone was asked about, or kept by the person's word: if the list doesn't
   *  know of it any more, it's asked about, and doesn't go by itself */
  asked?: boolean;
  answer?: AwayAnswer;
  /** folders in this one that were closed (closed.ts), by their paths in it: each has a whole copy of its own. What's gone with one waits its
   *  day like all else (it may have been deleted by hand just before), and then goes without a question, however much it is; but only what that
   *  copy has, by the list of it (`has`; no list: nothing), or what the person said isn't stored (`cleaned`), and what wasn't changed after `at`.
   *  All else was lost at another time, and is asked about like anything. `hold`: no browser could open that copy, so this one may be the only
   *  good one: all of it is asked about. The small text at its place isn't taken for a file that came instead, till those files are gone */
  apart?: Apart[];
  /** which those are couldn't be told: nothing that's gone leaves the copy by itself, and nothing is asked about, till it can be */
  unsure?: boolean;
  /** all that's in the folder, but these paths: links, and the rights and times of folders too (away.ts). In a store of its own, which no
   *  program from before it opens */
  whole?: { leave: string[]; /** git worktrees in it whose repositories stay, by their paths ("": the folder itself) */ trees?: string[] };
  /** the time inside the last version that this host saved: the next one's is later, also where the store was put back to one before it, or the clock */
  last?: number;
  /** how long what's gone stays by itself (AWAY_MS). 0, in tests: it goes at once, and nobody is asked */
  away?: number;
};
export type Saved = { snapshot: string | null; generation: number; time: number; /** the last version's own time, inside it: each one's is later than that of the one before */ at: number; files: number; bytes: number; left: Left; /** walk.ts Walked `plain` */ plain?: string[]; /** files that changed while they were read, or too lately to be sure: look again soon */ again: boolean; /** the folders walked, for the host's watch (null: more than FOLDERS_TOLD) */ folders: string[] | null; steps: number;
  /** large files that aren't all there yet: `more`: the next save goes on with them, at once; `half`: those with a part stored */
  more?: true; half?: Half[] };
/** `mayAdd`: what may still be added, by the last access given (`left`: in all, not with this access alone), and the size of what didn't fit last time; undefined: not known. `mixed`: told once a version is saved
 *  that has only some of what changed, with more to come */
export type SaveOptions = { store: VolumeStore; core: Core; mayAdd?: () => { bytes: number; left?: number; whose: "account" | "computer"; needs?: number } | undefined; mixed?: () => void; /** what's gone and still in the copy, as soon as it's known; null: nothing */ away?: (a: Away | null) => void; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number; large?: { path: string; size: number; done: number } }) => void; step?: { bytes?: number; files?: number; tied?: number; index?: number; cache?: number; list?: number; max?: number; /** a file is large over so many bytes; its step; how long its turn is, and how long it hasn't to have been written; how long one waits that never rests */ large?: { over?: number; bytes?: number; ms?: number; turn?: number; quiet?: number; busy?: number; read?: (path: string) => void } }; now?: () => number };

/** (id: walk.ts's; "" in a list made again from HEAD, which doesn't have it) */
type Row = { size: number; mtime: number; ctime: number; id: string; mode: number };
const SAME = (a: Row, f: Found) => a.size === f.size && a.mtime === Math.floor(f.mtimeMs) && a.mode === f.mode && a.ctime === f.ctimeMs && a.id === f.id;

/** SQLite's word that the disk has no room for it, or that it can't write there: nothing about what's in the file. */
const noList = (e: unknown) => /^SQLITE_(FULL|CANTOPEN|READONLY_DIRECTORY|IOERR(?!_(SHORT_)?READ))/.test(String((e as { code?: unknown }).code));

function openList(path: string): Database {
  const open = () => {
    // (names and pieces of a person's files: its owner's alone, also where the folder it's in isn't)
    // (where that can't be, SQLite says what's wrong with the place)
    if (path !== ":memory:") try { const fd = openSync(path, constants.O_CREAT | constants.O_RDWR, 0o600); try { fchmodSync(fd, 0o600); } finally { closeSync(fd); } } catch {}
    const db = new Database(path, { create: true });
    // (another save, stopped just now, may still have it: SQLite waits only when it's told to, and before anything else)
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, size INTEGER, mtime INTEGER, ctime REAL, id TEXT, mode INTEGER) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS away (path TEXT PRIMARY KEY, waited INTEGER, ask INTEGER, keep INTEGER, go INTEGER) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS looked (one INTEGER PRIMARY KEY, t INTEGER); CREATE TABLE IF NOT EXISTS dirs (path TEXT, id TEXT, PRIMARY KEY (path, id)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS head (one INTEGER PRIMARY KEY CHECK (one = 1), snapshot TEXT)");
    db.query("SELECT COUNT(id) FROM files").get(); db.query("SELECT COUNT(id) FROM dirs").get();
    return db;
  };
  // (it can be made again from HEAD: a damaged one is no loss; one in use, or that a full disk can't open, isn't damaged)
  try { return open(); } catch (e) { if (/^SQLITE_(BUSY|LOCKED)/.test(String((e as { code?: unknown }).code)) || noList(e)) throw e; for (const x of ["", "-wal", "-shm"]) rmSync(path + x, { force: true }); return open(); }
}

/** Which folders have files in the saved copy, by the list of it: by their paths, or by which ones they are, under another name
 *  since. (Without a list, or with one that can't be read, none.) */
const heldIn = (db: Database) => {
  const under = db.query("SELECT 1 FROM files WHERE path > ? AND path < ? LIMIT 1"), has = (d: string) => under.get(`${d}/`, `${d}0`) !== null;
  let names: Map<string, string> | undefined;
  return (rel: string, id: string): boolean => {
    if (has(rel)) return true;
    names ??= new Map((db.query("SELECT path, id FROM dirs WHERE id <> '' AND path <> ''").all() as { path: string; id: string }[]).map((r) => [r.id, r.path]));
    const was = id ? names.get(id) : undefined;
    return was !== undefined && was !== rel && has(was);
  };
};
/** Whether the lists of other copies have a file just as it is in this one. One that can't be read has none */
function lists() {
  const open = new Map<string, Database | null>();
  return { has(list: string | undefined, path: string, r: Row): boolean {
    if (!list) return false;
    let db = open.get(list); if (db === undefined) { try { db = new Database(list, { readonly: true }); } catch { db = null; } open.set(list, db); }
    try { const x = db?.query("SELECT size, mtime, ctime FROM files WHERE path = ?").get(path) as Row | null | undefined; return !!x && x.size === r.size && x.mtime === r.mtime && !(x.ctime > 0 && r.ctime > x.ctime); } catch { return false; }
  }, close() { for (const db of open.values()) try { db?.close(); } catch {} } };
}
export function savedIn(list: string): { was: (rel: string, id: string) => boolean; close: () => void } {
  let db: Database | undefined;
  const close = () => { try { db?.close(); } catch {} };
  if (list !== ":memory:" && existsSync(list)) try { db = new Database(list, { readonly: true }); db.exec("PRAGMA busy_timeout=5000"); const f = heldIn(db); return { was: (rel, id) => { try { return f(rel, id); } catch { return false; } }, close }; } catch { close(); }
  return { was: () => false, close };
}
/** A volume's list, in the host's place for it. */
export const listOf = (state: string) => join(state, "saved.sqlite");

/** Objects the core reads again at every step (the folder's own trees, the index files), kept here, still sealed. */
class Cache {
  constructor(private dir: string) { try { mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch {} }
  private at(key: string) { return join(this.dir, key.slice(key.lastIndexOf("/") + 1)); }
  get(key: string): Uint8Array | null { try { const p = this.at(key), b = readFileSync(p); const t = new Date(); utimesSync(p, t, t); return new Uint8Array(b); } catch { return null; } }
  put(key: string, bytes: Uint8Array) { const p = this.at(key); try { writeFileSync(p + ".part", bytes, { mode: 0o600 }); renameSync(p + ".part", p); } catch { rmSync(p + ".part", { force: true }); } }
  /** (only what this put there: a file of the person's that came to be among them isn't touched) */
  private own() { try { return readdirSync(this.dir).filter((n) => CACHED.test(n)); } catch { return []; } }
  clear() { for (const n of this.own()) rmSync(join(this.dir, n), { force: true }); }
  trim(most = CACHE_MAX) {
    const all = this.own().flatMap((n) => { try { const s = statSync(join(this.dir, n)); return [{ p: join(this.dir, n), size: s.size, t: s.mtimeMs }]; } catch { return []; } }).sort((a, b) => b.t - a.t);
    let sum = 0;
    for (const f of all) if ((sum += f.size) > most) rmSync(f.p, { force: true });
  }
}

const unb64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
/** A first save under way (start.json): the config and the key file it made, and the HEAD it was about to send, if it came to
 *  that. No version after the first is ever made while it's there. */
type Start = { key?: string; config?: string; head?: string };
const startAt = (state: string) => join(state, "start.json");
/** null: none. (One that can't be read isn't none: that's thrown) */
function readStart(state: string): Start | null {
  if (!isThere(startAt(state))) return null;
  const text = readFileSync(startAt(state), "utf8");
  try { const s = JSON.parse(text) as Start; return s && typeof s === "object" ? s : null; } catch { return null; }
}
const keepStart = (state: string, s: Start) => writeFileAtomic(startAt(state), JSON.stringify(s), settleFolder);
const endStart = (state: string) => { rmSync(startAt(state), { force: true }); settleFolder(state); };
/** The repository, opened by the first of its key files that the password opens it with (one that it opens may be another
 *  repository's, left by a save that began one beside this). That it's another password is said only when every key file
 *  was read, each as its name (its own hash) says, and it opens none of them. */
export async function openWith(store: VolumeStore, core: Core, config: Uint8Array, password: string): Promise<{ repo: Repo; key: () => RepoKey }> {
  const names = (await store.names("repo/keys/")).filter((n) => HEX.test(n));
  let whole = names.length > 0, opened = false, costly = false;
  for (const n of names) {
    const k = await store.get(`repo/keys/${n}`);
    if (!k) { whole = false; continue; }
    const key = () => RepoKey.open(k.body, password);
    try { return { repo: await core.open(config, k.body, password), key }; }
    catch (e) {
      const { kind } = e as { kind?: string };
      // (its numbers ask for more memory or work than the core gives a key: nothing was tried. Another one may open it)
      if (kind === "TooLarge") { costly = true; continue; }
      if (kind !== "BadKey") throw e;
    }
    if (new Bun.CryptoHasher("sha256").update(k.body).digest("hex") !== n) { whole = false; continue; }
    // (the core says the same of a config that's damaged, or another repository's: then the password does open the key file)
    try { key(); opened = true; } catch {}
  }
  if (costly && !opened) throw new SaveError("costly", "the saved copy's key file asks for more memory or work than this program gives it; the page in a browser may still open the copy");
  if (whole && !opened) throw new SaveError("password", "the saved copy was made with another password");
  throw new SaveError("broken", `the saved copy's ${whole ? "configuration" : "key"} can't be read`);
}
/** The volume's config and key file: opened with the password; made first when there's no repository yet. */
async function openRepo(store: VolumeStore, core: Core, password: string, state: string): Promise<{ repo: Repo; key: () => RepoKey }> {
  for (let made = false; ; made = true) {
    const config = await store.get("repo/config");
    if (config) return openWith(store, core, config.body, password);
    if (made) throw new SaveError("broken", "the saved copy couldn't be started");
    // (the key file first: a config is only there with a key that opens it. The two are kept here till the config is
    //  stored, and a save that was stopped between them goes on with the same: another key file beside the config's own
    //  would open nothing, and a reader that tries only the first would be told the password is wrong)
    let start = readStart(state);
    try { await core.open(unb64(start!.config!), unb64(start!.key!), password); }
    catch {
      const config = await core.createConfig(), key = await core.createKey(password);
      start = { key: Buffer.from(key).toString("base64"), config: Buffer.from(config).toString("base64") };
      keepStart(state, start);
    }
    const key = unb64(start!.key!);
    await store.create(`repo/keys/${new Bun.CryptoHasher("sha256").update(key).digest("hex")}`, key);
    await store.create("repo/config", unb64(start!.config!));
  }
}

/** The file open, to be read; it's in a real folder of the one that's saved (the walk saw real folders all the way; one that became a
 *  link since leads nowhere this save goes). null: it may not be read, or is no file. Throws what the disk says. */
function openFile(realRoot: string, rules: Rules, f: Found): number | null {
  const abs = join(realRoot, f.path), real = realpathSync(dirname(abs));
  if (!under(real, realRoot) || rules.never.some((n) => under(real, n)) || settings(join(real, basename(abs)), rules.homes)) return null;
  const fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  if (fstatSync(fd).isFile()) return fd;
  closeSync(fd);
  return null;
}
/** The file's bytes and what it was, as read; null when it can't be read (or isn't the file that was seen). */
function readFile(root: string, realRoot: string, rules: Rules, f: Found, over = FILE_MAX): { bytes: Uint8Array; row: Row; sure: boolean } | "gone" | "unreadable" | "big" {
  const abs = join(root, f.path);
  try {
    // (the walk saw real folders all the way; one that became a link since leads nowhere this save goes)
    const real = realpathSync(dirname(abs));
    if (!under(real, realRoot) || rules.never.some((n) => under(real, n)) || settings(join(real, basename(abs)), rules.homes)) return "unreadable";
    for (let i = 0; ; i++) {
      const fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const a = fstatSync(fd), start = Date.now();
        if (!a.isFile()) return "unreadable";
        if (a.size > over) return "big";
        const bytes = new Uint8Array(a.size);
        let n = 0;
        for (; n < a.size; ) { const k = readSync(fd, bytes, n, a.size - n, n); if (k <= 0) break; n += k; }
        const b = fstatSync(fd), still = n === a.size && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
        // (one that's written all the time, a log: what was read, and it's read again next time)
        if (!still && i < 2) continue;
        return { bytes: bytes.subarray(0, n), row: { size: n, mtime: Math.floor(a.mtimeMs), ctime: a.ctimeMs, id: idOf(a), mode: a.mode & 0o7777 }, sure: still && a.ctimeMs < start - UNSURE_MS };
      } finally { closeSync(fd); }
    }
  } catch (e) { const c = (e as NodeJS.ErrnoException).code; return c === "ENOENT" || c === "ENOTDIR" ? "gone" : "unreadable"; }
}

/** The folder a path is in ("": the top). */
const up = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
/** Whether these files, and folders with nothing in them (size null), can't be one version: the folder whose list would be too long ("": the top's), or true: too many. */
function tooMuch(files: Iterable<[path: string, size: number | null]>, list: number, max: number, entries: number): string | true | null {
  const lists = new Map<string, number>([["", 0]]);
  const over = (dir: string, by: number) => { const l = lists.get(dir)! + by; lists.set(dir, l); return l > list; };
  let n = 0;
  for (const [p, size] of files) {
    const way: string[] = [];
    for (let d = size === null ? p : up(p); !lists.has(d); d = up(d)) { lists.set(d, 0); way.push(d); }
    if (size !== null) n++;
    if (n > max || n + lists.size - 1 > entries) return true;
    for (const d of way) if (over(up(d), folderEntry(basename(d)))) return up(d);
    if (size !== null && over(up(p), fileEntry(basename(p), size))) return up(p);
  }
  return null;
}

/** The files in an order in which none is written over (or taken out, `inWay`) before what was saved there is, under the
 *  name it has now: in groups, one for each file, or for those that go round in a circle, which have to be in one step. */
function inOrder(tied: number, files: Found[], saved: Map<string, Row>, inWay: (p: string) => string[]): Found[][] {
  const like = (size: number, mtime: number) => `${size} ${Math.floor(mtime)}`;
  // Where what was saved at a name is now: in the very file it was, under another name, as it was; or else (a copy, another
  // disk, a list that was lost) in any of the same size and time. Those are one node among the files, so that many alike
  // don't make a line from each to each. One that had the same under its own name isn't among them; but if it's another
  // file by now, or that isn't known, a few alike may have changed places: they are, and so go in one step.
  type Node = { f?: Found; to: Node[] | null; n: number; low: number; on: boolean };
  const node = (f?: Found): Node => ({ ...(f ? { f } : {}), to: null, n: 0, low: 0, on: false });
  const nodes = files.map(node), byId = new Map<string, Node>(), alike = new Map<string, Node>();
  const others = new Map<string, { n: number; bytes: number }>();
  /** it has what was saved under its name, by size and time: "it" the same file, "other" another, or not known */
  const own = (f: Found) => { const r = saved.get(f.path); return !r || like(r.size, r.mtime) !== like(f.size, f.mtimeMs) ? null : r.id && r.id === f.id ? "it" : "other"; };
  for (const f of files) if (own(f) === "other") { const k = like(f.size, f.mtimeMs), a = others.get(k); if (a) { a.n++; a.bytes += f.size; } else others.set(k, { n: 1, bytes: f.size }); }
  for (const x of nodes) {
    const f = x.f!, o = own(f), k = like(f.size, f.mtimeMs), many = others.get(k);
    if (f.id) byId.set(f.id, x);
    if (!f.size || o === "it" || (o && (many!.n > TIED_FILES || many!.bytes > tied))) continue;
    let a = alike.get(k);
    if (!a) alike.set(k, (a = node()));
    (a.to ??= []).push(x);
  }
  /** what has to come before it */
  const before = (f: Found) => [f.path, ...inWay(f.path)].flatMap((p) => {
    const r = saved.get(p);
    if (!r) return [];
    const k = like(r.size, r.mtime), x = byId.get(r.id), moved = x && x.f !== f ? [x] : [], a = alike.get(k);
    return a && !(moved.length && like(x!.f!.size, x!.f!.mtimeMs) === k) ? [...moved, a] : moved;
  });
  // (Tarjan's: each circle comes out whole, after all it needs)
  const out: Found[][] = [], open: Node[] = [];
  let n = 0;
  for (const first of nodes) {
    if (first.n) continue;
    const stack: { x: Node; at: number }[] = [];
    const enter = (x: Node) => { x.n = x.low = ++n; x.on = true; open.push(x); if (x.f) x.to = before(x.f); stack.push({ x, at: 0 }); };
    enter(first);
    while (stack.length) {
      const s = stack.at(-1)!, { x } = s, y = x.to?.[s.at++];
      if (y) { if (!y.n) enter(y); else if (y.on) x.low = Math.min(x.low, y.n); continue; }
      stack.pop();
      const up = stack.at(-1);
      if (up) up.x.low = Math.min(up.x.low, x.low);
      if (x.low !== x.n) continue;
      const all = open.splice(open.lastIndexOf(x)).reverse();
      for (const z of all) z.on = false;
      const g = all.flatMap((z) => (z.f ? [z.f] : []));
      if (g.length) out.push(g);
    }
  }
  return out;
}

export async function save(job: SaveJob, o: SaveOptions): Promise<Saved> {
  const list = listOf(job.state);
  // (a file that was seen, and is gone when it's to be read, may be elsewhere by now, where nobody looked: git packs a repository like that.  So all is
  //  looked at once more.  HEAD says till then that the save isn't over)
  const looks = async (l: string): Promise<Saved> => {
    const { missed, ...first } = await saveWith(job, o, l, false);
    if (!missed) return first;
    // (the word that what's gone goes was said of what the first look didn't see, and is noted with it)
    const { missed: _, ...r } = await saveWith({ ...job, goes: undefined }, o, l, true);
    return { ...r, steps: first.steps + r.steps };
  };
  try { return await looks(list); }
  catch (e) {
    if (!noList(e)) throw e;
    try { for (const x of ["", "-wal", "-shm"]) rmSync(list + x, { force: true }); settleFolder(job.state); } catch { throw e; }
    return looks(":memory:");
  }
}
/** HEAD, or null in a place where nothing was ever saved; nothing is written there but the HEAD of a first save that was
 *  cut off as it sent it. */
async function readHead(store: VolumeStore, state: string) {
  const start = readStart(state);
  let read = await store.get("HEAD");
  if (!read) {
    const there = await store.names("repo/snapshots/"), first = start?.head ? enc.encode(start.head) : null;
    if (there.length && (!start || !(await store.get("repo/config")) || (first && !there.includes(parseHead(first).snapshot)))) throw new SaveError("broken", "the saved copy's HEAD isn't there");
    if (there.length && first) {
      await store.swap("HEAD", first, null);
      read = await store.get("HEAD");
      if (!read) throw new SaveError("broken", "the saved copy's HEAD isn't there");
    }
  }
  if (read && start) endStart(state);
  return read;
}
/** In a repository, by their names there: what it has, or says that it has (none that git makes for a moment); and what says so: when that changes, there may be
 *  objects that nobody saw. */
const PART = /^(?:objects\/(?:[0-9a-f]{2}\/[0-9a-f]{38,62}|pack\/[^/]+\.(?:pack|idx))|packed-refs|(?:refs|reftable)\/.*)$(?<!\.lock)/, SAYS = /^(?:(?:worktrees\/[^/]+\/)?HEAD|packed-refs|(?:refs|reftable)\/.*)$(?<!\.lock)/;
/** Times nearer than this to the clock's aren't told apart (ms). */
const CLOCK_MS = 10;
/** A time further ahead of the clock than this is none of now: it was written while the clock was wrong, and stays till the file is written anew (ms). */
const AHEAD_MS = 60_000;
/** When a file last changed in any way (ms); 0: it isn't there. */
const changedAt = (p: string): number => { try { return lstatSync(p).ctimeMs; } catch { return 0; } };
/** The packs in a folder. */
const packsIn = (dir: string): string[] => { try { return readdirSync(dir).filter((n) => /\.(pack|idx)$/.test(n)); } catch { return []; } };
/** `second`: it was done a moment ago, and files were gone then.  `missed`: files are gone that may be elsewhere by now, or a repository changed so that some of it may not have been seen;
 *  and HEAD doesn't say that the save is over.  The second time only a repository's count: a folder in which files come and go all the time has some each time. */
async function saveWith(job: SaveJob, o: SaveOptions, list: string, second: boolean): Promise<Saved & { missed: boolean }> {
  const { store } = o, stepBytes = o.step?.bytes ?? STEP_BYTES, tied = o.step?.tied ?? TIED_MAX, now = o.now ?? Date.now;
  // ---- what's there: the folder first (it costs nothing when it's gone)
  let realRoot: string;
  try { realRoot = realpathSync(job.folder); if (!statSync(realRoot).isDirectory()) throw 0; } catch { throw new SaveError("gone", "the folder isn't there"); }
  // (its name may lead elsewhere than when it was chosen)
  if (settings(realRoot, job.rules.homes) || job.rules.never.some((n) => under(realRoot, n))) throw new SaveError("gone", "that folder is never saved");
  const found: Found[] = [], large: Found[] = [], listMax = o.step?.list ?? LIST_MAX, filesMax = o.step?.max ?? (job.whole ? WHOLE_MAX : FILES_MAX);
  const folders: string[] = [], ids = new Map<string, string>(), bare = new Set<string>(), ruledOut = new Set<string>(), began = now() - CLOCK_MS, packs = new Map<string, Set<string>>();
  const links = new Set<string>(), rules: Rules = job.whole ? { ...job.rules, all: job.whole } : job.rules;
  /** changed since the look began, by the time of it */
  const lately = (ms: number) => ms >= began && ms <= now() + AHEAD_MS;
  /** folders left out by the rules for what programs make again */
  const ours = new Set<string>();
  const look = (was: (rel: string, id: string) => boolean) => {
    for (const x of [ids, bare, ruledOut, packs, ours, links]) x.clear();
    found.length = folders.length = large.length = 0;
    return walk(realRoot, rules, {
      file: (f) => found.push(f), folder: (d, rel, id) => { ids.set(rel, id); if (/(^|\/)objects\/pack$/.test(rel)) packs.set(rel, new Set(packsIn(d))); if (folders.length <= FOLDERS_TOLD) folders.push(d); },
      // (one that's saved whole has a line of its own for each folder)
      ...(job.whole ? { link: (p: string) => links.add(p) } : { empty: (rel: string) => bare.add(rel) }), ruledOut: (p) => ruledOut.add(p),
      large: (f) => large.push(f), over: o.step?.large?.over, list: listMax, max: filesMax, was, ours: (rel) => ours.add(rel),
    });
  };
  const hint = savedIn(list);
  let w: Walked;
  try { w = await look(hint.was); } finally { hint.close(); }
  if (w.stopped) throw new SaveError("many", "the folder has too many files", w.wide.map((path) => ({ path, files: 0 })));

  mkdirSync(job.state, { recursive: true, mode: 0o700 });
  const copies = lists(), db = openList(list), cache = new Cache(join(job.state, "cache"));
  /** the step that's on its way: its objects, then HEAD, then the list. With the index files as they'll be then. At most one, and at
   *  most one more is sealed meanwhile: its objects go only once this HEAD has moved */
  let going: { ended: Promise<void>; index: string[] } | null = null;
  const settled = async () => { const g = going; await g?.ended; going = null; };
  try {
    // (before anything is written)
    const read = await readHead(store, job.state), { repo, key } = await openRepo(store, o.core, job.password, job.state);
    let head = read ? parseHead(read.body) : null, etag = read?.etag ?? null;
    // (what another program stored before is never vouched for by this one)
    const checked = !!job.whole && (!head || head.opened === 1);
    let opener: Repo | null = null;
    /** a folder that is to be put away: nothing is sent that wasn't opened again */
    const opens = async (l: Pick<StagedObject, "key" | "bytes" | "role">[]) => {
      if (!job.whole) return;
      if (!opener) { const config = await store.get("repo/config"); if (!config) throw new SaveError("broken", "the saved copy has no configuration"); opener = (await openWith(store, o.core, config.body, job.password)).repo; }
      await openAgain(l, opener, key());
    };
    if (head && head.host !== job.host) throw new SaveError("other-host", "another computer saves there");
    const staged = new Map<string, Uint8Array>();
    const fetch = partsOf(async (k: string) => {
      const kept = staged.get(k) ?? cache.get(k);
      if (kept) return kept;
      const r = await store.get(`repo/${k}`);
      if (!r) throw Object.assign(new Error("not there"), { status: 404 });
      cache.put(k, r.body);
      return r.body;
    });
    /** `f`, once more without what the cache has if it was damaged */
    const trusted = async <T>(f: () => Promise<T>): Promise<T> => {
      try { return await f(); } catch (e) { if ((e as { kind?: string }).kind !== "CorruptBlob") throw e; cache.clear(); return f(); }
    };
    if (head) await trusted(() => repo.loadIndex(head!.index, fetch));
    let base: Snapshot | null = head ? await trusted(() => repo.snapshot(head!.snapshot, fetch)) : null;

    // ---- the list of what's saved, made again if it isn't HEAD's
    const listed = (db.query("SELECT snapshot FROM head").get() as { snapshot: string } | null)?.snapshot ?? null;
    const put = db.query("INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?, ?, ?)"), del = db.query("DELETE FROM files WHERE path = ?"), at = db.query("INSERT OR REPLACE INTO head VALUES (1, ?)");
    // (and of the folders in it with nothing in them)
    const never = !db.query("SELECT 1 FROM sqlite_master WHERE name = 'empties'").get();
    db.exec("CREATE TABLE IF NOT EXISTS empties (path TEXT PRIMARY KEY) WITHOUT ROWID");
    const putBare = db.query("INSERT OR IGNORE INTO empties VALUES (?)"), delBare = db.query("DELETE FROM empties WHERE path = ?");
    // (another program that doesn't know of them saved since, or this list was made by one)
    if (listed !== (head?.snapshot ?? null) || (head && (never || head.empty === undefined))) {
      const rows: [string, Row][] = [], none: string[] = [], same = listed === (head?.snapshot ?? null);
      if (base) {
        const dirs = [""];
        while (dirs.length) {
          const d = dirs.pop()!;
          const l = await trusted(() => repo.list(base!, d, fetch));
          if (d && !l.length && !job.whole) none.push(d);
          for (const n of l) {
            const p = d ? `${d}/${n.name}` : n.name;
            if (n.type === "dir") dirs.push(p); else if (n.type === "file" || !job.whole) rows.push([p, { size: n.size, mtime: n.mtime_ms, ctime: 0, id: "", mode: n.mode }]);
          }
        }
      }
      db.transaction(() => { db.exec("DELETE FROM empties"); for (const p of none) putBare.run(p); if (same) return; db.exec("DELETE FROM files; DELETE FROM head"); for (const [p, r] of rows) put.run(p, r.size, r.mtime, r.ctime, r.id, r.mode); if (head) at.run(head.snapshot); })();
    }
    const saved = new Map<string, Row>((db.query("SELECT * FROM files").all() as (Row & { path: string })[]).map((r) => [r.path, r]));

    // (the walk went by the list as it was. Where that didn't have what's in the copy, a folder with files of it may have been
    //  taken for something a program makes: none leaves the copy for that)
    const has = heldIn(db);
    if ([...ours].some((d) => has(d, ""))) {
      w = await look(has);
      if (w.stopped) throw new SaveError("many", "the folder has too many files", w.wide.map((path) => ({ path, files: 0 })));
    }
    { const made = await madeOf(realRoot, w.made); if (made) w.left.made = made; }

    // ---- the large files: one that's in the copy as it is now is a file like any other; the rest is for the end, and what was saved of it stays
    /** not in this version as it is now, and why */
    const without = (f: Found, why?: BigWhy) => {
      const l = (w.left.bigs ??= []);
      w.left.big++; w.left.bigBytes += f.size; l.push({ path: f.path, size: f.size, ...(why ? { why } : {}) }); l.sort((a, b) => b.size - a.size).splice(50);
      if (why === "changes" && !job.whole) w.left.moments = true;
      if (w.left.names.length < 20) w.left.names.push({ path: f.path, why: "big" });
    };
    const pending: Found[] = [];
    for (const f of large) { const r = saved.get(f.path); if (r && SAME(r, f)) { found.push(f); w.big.delete(f.path); } else if (repo.parts) pending.push(f); else without(f); }

    // (the text at a closed folder's place: as if nothing lay there, as long as files of it are in this copy)
    if (job.apart?.length || job.unsure) {
      const text = new Set(job.apart?.map((d) => d.path)), held = new Set<string>();
      for (const p of saved.keys()) for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) held.add(p.slice(0, i));
      for (let i = found.length; i--;) if ((job.unsure || text.has(found[i].path)) && held.has(found[i].path)) found.splice(i, 1);
    }

    // ---- what to do
    /** it's more than can be saved: these folders are why */
    const many = (full: Iterable<[string, number]>) => new SaveError("many", "too many files in one folder", [...full].map(([path, files]) => ({ path, files })));
    /** (go: the person has said that it goes, and no version is without it yet) */
    type Wait = { path: string; waited: number; ask: number; keep: number; go: number };
    const waited = new Map((db.query("SELECT * FROM away").all() as Wait[]).map((x) => [x.path, x]));
    // (…but for what's only in the copy because the person wants it there)
    const none = !job.whole && !found.length && !w.unknown.size && !w.big.size && !job.emptied && [...saved.keys()].some((p) => !waited.get(p)?.keep);
    // (nothing of it can be saved: that's no copy, and no empty folder)
    if (!found.length && w.full.size && (none || !head)) throw many(w.full);
    if (none) throw new SaveError("empty", "the folder is empty now");
    const here = new Set(found.map((f) => f.path));
    /** the folders a path is in */
    const above = (p: string) => { const out: string[] = []; for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) out.push(p.slice(0, i)); return out; };
    // (where something couldn't be read, what isn't seen may still be there; but not inside what's a file now, or as a
    //  file where there's a folder now)
    const dirs = new Set<string>();
    for (const f of found) for (const d of above(f.path)) dirs.add(d);
    for (const p of bare) for (const d of [p, ...above(p)]) dirs.add(d);
    /** the repository that a file is a part of, and its name there */
    const inRepo = (p: string): string | null => { for (const g of ["", ...above(p)].reverse()) { const at = g ? `${g}/` : ""; if (ids.has(`${at}objects`) && here.has(`${at}HEAD`)) return p.slice(at.length); } return null; };
    const room = (p: string) => !dirs.has(p) && !above(p).some((d) => here.has(d));
    // (…or be in it under another name: which one each folder saved from was is kept. One of which that isn't known, the
    //  list having been lost, may be any that can't be read)
    const were = new Map<string, string[]>();
    for (const r of db.query("SELECT path, id FROM dirs").all() as { path: string; id: string }[]) { const l = were.get(r.path); if (l) l.push(r.id); else were.set(r.path, [r.id]); }
    const elsewhere = (d: string) => were.get(d)?.some((i) => w.unknownIds.has(i)) ?? !ids.has(d);
    const kept = (p: string) => (w.unknown.has("") || above(p).some((d) => w.unknown.has(d) || elsewhere(d))) && room(p);
    // (a file that's too big now keeps the version that was saved. One that isn't known, and is gone, is taken for the last
    //  that changed of those that have no version, if that was since the last save: from now on it's known as that one)
    const since = head ? head.time * 1000 - SAVE_MS : 0, newBig = [...w.big].filter(([p, b]) => b.id && b.ctimeMs > since && !saved.has(p)).sort((a, b) => b[1].ctimeMs - a[1].ctimeMs)[0]?.[1].id;
    if (newBig) db.transaction(() => { const name = db.query("UPDATE files SET id = ? WHERE path = ?"); for (const [p, r] of saved) if (!r.id && !here.has(p) && !w.big.has(p)) name.run((r.id = newBig), p); })();
    const movedBig = new Set([...w.big].filter(([p, b]) => b.id && saved.get(p)?.id !== b.id).map(([, b]) => b.id));
    const grew = (p: string) => w.big.has(p) || (movedBig.has(saved.get(p)!.id) && room(p));
    let gone = [...saved.keys()].filter((p) => !here.has(p) && !grew(p) && !(w.unknown.size && kept(p)));
    // (what was saved, and isn't seen, or is another file by now: in a folder with too many files it may still be there)
    if (w.full.size) {
      const seen = new Map(found.map((f) => [f.path, f])), names = new Set(gone), which = new Set<string>(), like = new Set<string>(), alike = (size: number, mtime: number) => `${size} ${Math.floor(mtime)}`;
      for (const [p, r] of saved) {
        const f = seen.get(p);
        if (f ? (r.id ? r.id === f.id : alike(r.size, r.mtime) === alike(f.size, f.mtimeMs)) : !names.has(p)) continue;
        if (r.id) which.add(r.id); else like.add(alike(r.size, r.mtime));
      }
      const still = new Set<string>();
      if (which.size || like.size) await walk(realRoot, rules, { was: has, only: { folders: w.full.keys(), each: (f) => { if (names.has(f.path) || which.has(f.id) || like.has(alike(f.size, f.mtimeMs))) still.add(up(f.path)); } } });
      if (still.size) throw many([...w.full].filter(([d]) => still.has(d)));
    }
    // (a file that had something in it and has nothing now, a cut-off writing or a disk that was full: its contents are gone, and they
    //  stay in the copy as those of a file do that's gone from the folder)
    const emptied = new Set(found.filter((f) => f.size === 0 && (saved.get(f.path)?.size ?? 0) > 0).map((f) => f.path));
    /** something is there that the walk didn't see: look again soon */
    let unseen = false;
    /** What's gone and stays in the copy for now: `gone` is without it from here on. (`soon`: asked about at once) */
    function stillIn(soon = false): string[] {
      const byId = new Map(found.map((f) => [f.id, f])), like = (size: number, mtime: number) => `${size} ${Math.floor(mtime)}`, fresh = new Set(found.filter((f) => !saved.has(f.path)).map((f) => like(f.size, f.mtimeMs)));
      const moved = (r: Row) => { const f = byId.get(r.id); return r.id ? !!f && like(f.size, f.mtimeMs) === like(r.size, r.mtime) : fresh.has(like(r.size, r.mtime)); };
      const out = (p: string) => ruledOut.has(p) || above(p).some((d) => ruledOut.has(d));
      // (there by now, though the walk didn't see it: a disk connected meanwhile. Through no link, which no save goes through;
      //  and not by a name that leads to a file the walk did see, where capitals don't count in names)
      const real = new Map<string, boolean>([["", true]]), folder = (d: string): boolean => { let is = real.get(d); if (is === undefined) { try { is = folder(up(d)) && lstatSync(join(realRoot, d)).isDirectory(); } catch { is = false; } real.set(d, is); } return is; };
      const there = (p: string) => { let s; try { return folder(up(p)) && !!(s = lstatSync(join(realRoot, p))).isFile() && !byId.has(idOf(s)); } catch { return false; } };
      const t = now(), before = (db.query("SELECT t FROM looked").get() as { t: number } | null)?.t, last = before ?? t, lost = before === undefined && !!job.asked, passed = Math.min(Math.max(0, t - last), AWAY_LOOK), a = job.answer;
      const all: Wait[] = [], goes = new Set<string>();
      for (const p of soon ? waited.keys() : [...gone, ...emptied]) {
        const r = saved.get(p);
        const x = waited.get(p);
        if (!r || (!soon && (!room(p) || moved(r) || (!x?.keep && out(p))))) { goes.add(p); continue; }
        const y = { path: p, waited: (x?.waited ?? 0) + (x && !soon ? passed : 0), ask: x?.ask ?? 0, keep: x?.keep ?? 0, go: x?.go ?? 0 };
        const back = !soon && there(p);
        // (its day begins again, and no word that was said while it was away is about it)
        if (back) { if (!x || x.waited || x.ask) unseen = true; y.waited = y.ask = y.go = 0; }
        // (the word is noted with the files it was said of: they go, also after a stop, and nothing that's gone later does)
        if (job.goes && !y.keep && !back) y.go = 1;
        if (y.go) goes.add(p);
        if (a?.kept ? y.keep : a?.n !== undefined && y.ask > 0 && y.ask <= a.n && !y.keep) { if (a!.keep) y.keep = 1; else goes.add(p); }
        all.push(y);
      }
      /** it went with a closed folder: that folder's copy has it as it's saved here. (A ctime of -1: when it last changed isn't known, so it may be newer) */
      const closed = (p: string) => !!job.apart?.some((d) => {
        const r = saved.get(p)!; if (d.hold || !p.startsWith(`${d.path}/`) || !(r.ctime > 0 && r.ctime <= d.at)) return false;
        const rel = p.slice(d.path.length + 1); return !!d.cleaned?.some((c) => under(rel, c)) || copies.has(d.has, rel, r);
      });
      const sum = (l: Wait[]) => l.reduce((n, x) => n + saved.get(x.path)!.size, 0), empty = (l: Wait[]) => l.filter((x) => emptied.has(x.path)).length, open = all.filter((x) => !x.keep && !goes.has(x.path)), apart = (x: Wait) => !soon && !lost && !x.ask && closed(x.path), news = open.filter((x) => !x.ask && !apart(x));
      const kept = all.filter((x) => x.keep && !goes.has(x.path)), aside = open.filter(apart), files = saved.size - kept.length - aside.length, bytes = [...saved.values()].reduce((n, r) => n + r.size, 0) - sum(kept) - sum(aside), much = sum(news);
      if (soon || lost || !job.unsure && news.some((x) => x.waited >= awayMs)) {
        if (soon || lost || news.length >= AWAY_FILES || much >= AWAY_BYTES || (news.length >= AWAY_FEW && news.length * 2 >= files) || (much >= AWAY_LITTLE && much * 2 >= bytes)) {
          // (one question for all that's open; a number that no earlier one had)
          const n = Math.max(Math.floor(t / 1000), ...[...waited.values()].map((x) => x.ask + 1));
          for (const x of open) if (!apart(x)) x.ask = n;
        } else for (const x of news) if (x.waited >= awayMs) goes.add(x.path);
      }
      if (!job.unsure) for (const x of aside) if (x.waited >= awayMs) goes.add(x.path);
      waited.clear();
      for (const x of all) waited.set(x.path, x);
      db.transaction(() => { db.exec("DELETE FROM away"); const add = db.query("INSERT INTO away VALUES (?, ?, ?, ?, ?)"); for (const x of all) add.run(x.path, x.waited, x.ask, x.keep, x.go); db.query("INSERT OR REPLACE INTO looked VALUES (1, ?)").run(t); })();
      const told = (l: Wait[]): Gone | undefined => {
        if (!l.length) return undefined;
        const by = new Map<string, { path: string; files: number; bytes: number }>();
        for (const x of l) { const path = x.path.includes("/") ? x.path.slice(0, x.path.indexOf("/")) : "", g = by.get(path) ?? { path, files: 0, bytes: 0 }; g.files++; g.bytes += saved.get(x.path)!.size; by.set(path, g); }
        return { files: l.length, bytes: sum(l), ...(empty(l) ? { empty: empty(l) } : {}), folders: [...by.values()].sort((x, y) => y.bytes - x.bytes || y.files - x.files).slice(0, 5) };
      };
      const left = open.filter((x) => !goes.has(x.path)), asks = told(left.filter((x) => x.ask)), waits = told(left.filter((x) => !x.ask)), keeps = told(kept);
      o.away?.(asks || waits || keeps ? { ...(asks ? { n: Math.max(...left.map((x) => x.ask)), asks } : {}), ...(waits ? { waits } : {}), ...(keeps ? { kept: keeps } : {}) } : null);
      if (!soon) gone = gone.filter((p) => goes.has(p));
      return all.filter((x) => !goes.has(x.path)).map((x) => x.path);
    }
    const awayMs = job.away ?? AWAY_MS, stays = awayMs > 0 ? stillIn() : [];
    /** the files that are empty now, and whose contents stay in the copy */
    const holds = new Set(stays.filter((p) => emptied.has(p)));
    /** what would be in a version, with these taken out */
    const version = function* (out: Set<string>): Generator<[string, number | null]> { for (const p of stay) yield [p, null]; for (const f of found) yield [f.path, holds.has(f.path) ? saved.get(f.path)!.size : f.size]; for (const [p, r] of saved) if (!here.has(p) && !out.has(p)) yield [p, r.size]; };
    const fits = (out: Set<string>, most = filesMax) => tooMuch(version(out), listMax, most, 2 * filesMax);
    const cannot = (why: string | true) => new SaveError("many", "the folder has too many files", why === true ? [] : [{ path: why, files: 0 }]);
    /** the folders that files are in which stay in the copy, though they aren't seen: such a one is no empty folder there, also where it has nothing in it here */
    const filled = new Set<string>();
    { const goes = new Set(gone); for (const p of saved.keys()) if (!here.has(p) && !goes.has(p)) for (const d of above(p)) filled.add(d); }
    // (the folders with nothing in them: those there are, and those saved that may be where something couldn't be read)
    const were0 = (db.query("SELECT path FROM empties").all() as { path: string }[]).map((r) => r.path);
    let stay = new Set([...bare, ...(w.unknown.size ? were0.filter((p) => !here.has(p) && !dirs.has(p) && (w.unknown.has(p) || kept(p))) : [])].filter((p) => !filled.has(p)));
    let over = fits(new Set(gone));
    // (a file is never left out for them)
    if (over !== null && stay.size) { const n = stay.size; stay = new Set(); over = fits(new Set(gone)); if (over === null) w.left.empty = n; }
    const mark: 0 | 1 = w.left.empty ? 0 : 1, had = new Set(were0);
    let comes = [...stay].filter((p) => !had.has(p)), leaves = were0.filter((p) => !stay.has(p));
    if (over !== null) {
      // (it's what's gone that makes it too much: the person is asked now)
      if (stays.length && fits(new Set([...gone, ...stays])) === null) stillIn(true);
      throw cannot(over);
    }
    // (the folders as they are for the next save, and those of what's kept under an old name: it's still known by them)
    const held = !w.unknown.size ? [] : [...were].filter(([d]) => elsewhere(d) || above(d).some(elsewhere));
    let change: Found[] = [], waits: Found[] = [], moves: Found[] = [];
    const goneIds = new Map<string, Row>();
    for (const p of gone) { const x = saved.get(p)!; if (x.id) goneIds.set(x.id, x); }
    for (const f of found) {
      const r = saved.get(f.path);
      if ((r && SAME(r, f)) || holds.has(f.path)) continue;
      change.push(f);
      // (one that's only read again, as its time couldn't be trusted, brings nothing new as far as is known; nor does one
      //  that only has another name now)
      const like = (x: Row | undefined) => x !== undefined && x.size === f.size && x.mtime === Math.floor(f.mtimeMs) && x.id === f.id;
      if (like(r)) continue;
      if (like(goneIds.get(f.id))) moves.push(f); else waits.push(f);
    }
    const adds = waits.reduce((n, f) => n + Math.max(1, f.size), 0), may = o.mayAdd?.();
    // (no room, or still less than what didn't fit last time needs: nothing is read or sent for what can't be stored)
    let full: Error | null = null;
    if (adds && may && (may.bytes === 0 || (may.bytes < (may.needs ?? 0) && may.bytes < adds))) {
      full = Object.assign(new StoreError(403, "QuotaExceeded"), { whose: may.whose, needs: may.needs });
      // (what only goes, or has another name, is saved all the same, and then it says that it's full: that's how somebody
      //  makes room. But nothing leaves the copy that may be in the folder still, in a file that waits: the same file, or
      //  one of its size, a copy; and no name that such a one is in the way of)
      let stay = new Set<string>();
      for (;;) {
        const ids = new Set(waits.map((f) => f.id)), sizes = new Set(waits.map((f) => f.size)), needed = (x: Row) => !x.id || ids.has(x.id) || sizes.has(x.size);
        stay = new Set(gone.filter((p) => needed(saved.get(p)!)));
        const under = new Set([...stay].flatMap(above));
        const not = moves.filter((f) => { const x = saved.get(f.path); return (x && needed(x)) || under.has(f.path) || above(f.path).some((d) => stay.has(d)); });
        if (!not.length) break;
        waits = [...waits, ...not]; moves = moves.filter((f) => !not.includes(f));
      }
      gone = gone.filter((p) => !stay.has(p)); change = moves;
      if ((!gone.length && !change.length) || fits(new Set(gone)) !== null) throw full;
    }
    const ofBytes = change.reduce((n, f) => n + f.size, 0);
    // (a file where a folder was, or a folder where a file was: what's in its way goes in the same step as it comes, and
    //  they come last, since what was there may be what's new elsewhere; and before them what's written over)
    const goes = new Set(gone), aside = gone.length > 0 && fits(new Set(), Infinity) !== null, news = new Set(change.map((f) => f.path)), inside = new Map<string, string[]>();
    for (const p of gone) for (const d of above(p)) if (news.has(d)) { const l = inside.get(d); if (l) l.push(p); else inside.set(d, [p]); }
    const inWay = (p: string) => [...(inside.get(p) ?? []), ...above(p)].filter((x) => goes.has(x));
    const last = gone.length ? change.filter((f) => inWay(f.path).length) : [], late = new Set(aside ? [] : last);
    const groups = aside ? change.map((f) => [f]) : inOrder(tied, [...change.filter((f) => !saved.has(f.path) && !late.has(f)), ...change.filter((f) => saved.has(f.path) && !late.has(f)), ...last], saved, inWay);

    // (each step writes the lists of the folders it's in again: with very many small files, at most ten or so of them)
    const stepFiles = o.step?.files ?? Math.max(STEP_FILES, Math.ceil(change.length / 10));
    let again = unseen, missed = false, steps = 0, doneFiles = 0, doneBytes = 0;
    const tell = () => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: change.length, ofBytes });
    tell();

    /** a new version's own time: later than any that this host knows of */
    const later = () => Math.max(now(), ...[base?.time_ms, job.last].filter((t) => t !== undefined).map((t) => t + 1));
    /** HEAD moved to these, from the version this save goes on from. `at`: that version's own time. `last`: all of this save is in it. (Not before: it may be cut off. The same
     *  version, with other index files, is as whole as it was) */
    let trees: About["trees"];
    const moveHead = async (snapshot: string, index: string[], at: number, last = false) => {
      const whole: Pick<Head, "empty" | "unfinished"> = last ? { empty: mark } : head && snapshot === head.snapshot ? { empty: head.empty, unfinished: head.unfinished } : { empty: 0 as const, unfinished: 1 as const }, generation = (head?.generation ?? 0) + 1;
      const h: Head = { snapshot, generation, host: job.host, time: Math.floor(now() / 1000), index, ...whole, ...(checked ? { opened: 1 as const } : {}), ...(job.about ? { about: await sealAbout(job.password, { host: job.host, snapshot }, { ...job.about, generation, at, ...(trees ? { trees } : {}) }) } : {}) };
      const first = !head;
      if (first) keepStart(job.state, { ...readStart(job.state), head: JSON.stringify(h) });
      let e: string | null = null, x: unknown = new SaveError("moved", "something else saved there meanwhile");
      try { e = await store.swap("HEAD", enc.encode(JSON.stringify(h)), etag); } catch (y) { x = y; }
      if (e === null) {
        // (no answer, or one to its second try: it may have moved, to this)
        const r = await store.get("HEAD").catch(() => null), n = r && parseHead(r.body);
        if (!n || n.snapshot !== h.snapshot || n.generation !== h.generation || n.host !== h.host || n.index.join() !== h.index.join()) throw x;
        e = r!.etag;
      }
      head = h; etag = e;
      if (first) endStart(job.state);
    };
    /** (whether the index was loaded anew for it) */
    const fewer = async (): Promise<boolean> => {
      if (!head || head.index.length <= (o.step?.index ?? INDEX_MANY)) return false;
      const { index } = head;
      // (one damaged in the cache would end every later save here too)
      const merged = await trusted(async () => {
        const files = [];
        for (const id of index) files.push(await fetch(`index/${id}`));
        const merged = mergeIndexes(key(), files);
        // (checked by the core before HEAD names them: every pack it needs is found through them)
        await repo.loadIndex(merged.map((m) => m.id), async (k) => { const m = merged.find((x) => k === `index/${x.id}`); if (!m) throw Object.assign(new Error("not there"), { status: 404 }); return m.bytes; });
        await repo.list(base!, "", fetch);
        return merged;
      });
      for (const m of merged) { await store.create(`repo/index/${m.id}`, m.bytes); cache.put(`index/${m.id}`, m.bytes); }
      await moveHead(head.snapshot, merged.map((m) => m.id), base!.time_ms);
      return true;
    };

    /** a file to be written: its bytes, or the version it's stored in already */
    type Write = { path: string; bytes: Uint8Array | null; of?: string; pieces?: string[]; row: Row; sure: boolean };
    const written = (l: Write[]): Change[] => l.map((x) => ({ path: x.path, mtime_ms: x.row.mtime, ...(x.pieces ? { bytes: null, pieces: { ids: x.pieces, size: x.row.size }, mode: x.row.mode } : x.of ? { bytes: null, from: x.path, of: x.of } : { bytes: x.bytes, mode: x.row.mode }) }));
    /** the data first, several at once; then what names it */
    const stores = async (l: StagedObject[]) => {
      await createAll(store, l.filter((b) => b.role === "data").map((b) => ({ path: `repo/${b.key}`, bytes: b.bytes, sha256: b.sha256 })));
      for (const role of ["index", "snapshot"]) for (const b of l) if (b.role === role) await store.create(`repo/${b.key}`, b.bytes, b.sha256);
    };
    /** a version's objects stored, before HEAD names them */
    const send = async (s: Staged) => {
      await opens(s.objects);
      await stores(s.objects);
      // (the last data object has this step's trees, which the next one reads)
      const trees = s.objects.filter((b) => b.role === "data").at(-1);
      for (const b of s.objects) if (b.role !== "data" || b === trees) cache.put(b.key, b.bytes);
    };
    /** the index files as they are once all that's sealed is stored */
    const tip = () => going?.index ?? head?.index;
    /** a sealed step's objects, where the next one finds them before they're stored */
    const hold = (s: Staged) => { for (const b of s.objects) staged.set(b.key, b.bytes); }, letGo = (s: Staged) => { for (const b of s.objects) staged.delete(b.key); };
    const sendOff = (index: string[], f: () => Promise<void>) => { const ended = f(); ended.catch(() => {}); going = { ended, index }; };
    /** nothing is on its way, and there aren't too many index files: these are made fewer by HEAD's list, which has to have all of them */
    const caughtUp = async () => { await settled(); if (await fewer()) at.run(head!.snapshot); cache.trim(o.step?.cache); };
    /** before a step is sealed: one of very much isn't there beside another */
    const roomAhead = async (writes: Write[]) => { if ((tip()?.length ?? 0) > (o.step?.index ?? INDEX_MANY) || writes.reduce((n, x) => n + (x.bytes?.length ?? 0), 0) > 2 * STEP_BYTES) await caughtUp(); };
    /** These files stored, in a version of their own that isn't HEAD's; HEAD's list says where they are, so a save that's
     *  stopped after it needn't send them again. */
    const apart = async (writes: Write[]): Promise<Write[]> => {
      await roomAhead(writes);
      const s = await trusted(() => repo.edit(null, written(writes), fetch, { device: job.host, time_ms: later() }));
      const files = writes.length, bytes = writes.reduce((n, x) => n + x.bytes!.length, 0), at = base!.time_ms;
      hold(s);
      await settled();
      sendOff(s.index, async () => {
        await send(s);
        await moveHead(head!.snapshot, s.index, at);
        letGo(s);
        steps++; doneFiles += files; doneBytes += bytes;
        tell();
        cache.trim(o.step?.cache);
      });
      return writes.map((x) => ({ ...x, bytes: null, of: s.snapshot }));
    };
    /** (what was a folder with nothing in it goes with the first: a file may come in its place) `ahead`: it's on its way when this
     *  returns, and the next may be sealed; else it's done, with all before it */
    const step = async (deletes: string[], writes: Write[], empty: string[] = [], last = false, more: Change[] = [], ahead = false) => {
      await roomAhead(writes);
      const left = leaves, of = (folder: boolean) => (path: string) => ({ path, bytes: null, folder, mtime_ms: 0 });
      leaves = [];
      const changes: Change[] = [...deletes.map((path) => ({ path, bytes: null, mtime_ms: 0 })), ...left.map(of(false)), ...written(writes), ...empty.map(of(true)), ...more];
      const s = await trusted(() => repo.edit(base, changes, fetch, { device: job.host, time_ms: later() })), was = tip();
      hold(s);
      const next = await repo.snapshot(s.snapshot, fetch), anew = !base || next.tree !== base.tree;
      if (anew) base = next;
      else if (was) await repo.loadIndex(was, fetch);
      // (what the list says of them, without their bytes: those are let go of now)
      const rows = writes.map((x) => ({ path: x.path, row: x.row, sure: x.sure, bytes: x.bytes ? x.bytes.length : null }));
      await settled();
      sendOff(anew ? s.index : was ?? [], async () => {
        if (anew) {
          if (!head && !readStart(job.state)) keepStart(job.state, {});
          await send(s);
          await moveHead(s.snapshot, s.index, next.time_ms, last);
          steps++;
        }
        letGo(s);
        db.transaction(() => {
          for (const p of deletes) del.run(p);
          for (const p of left) delBare.run(p);
          for (const p of empty) putBare.run(p);
          // (one that can't be trusted has no such time: it differs next time)
          for (const x of rows) put.run(x.path, x.row.size, x.row.mtime, x.sure ? x.row.ctime : -1, x.row.id, x.row.mode);
          at.run(head!.snapshot);
        })();
        for (const x of rows) if (!x.sure) again = true;
        for (const x of rows) if (x.bytes !== null) { doneFiles++; doneBytes += x.bytes; }
        tell();
        cache.trim(o.step?.cache);
        if (ahead && steps) o.mixed?.();
      });
      if (!ahead) await caughtUp();
    };

    /** the links and folders of the copy as it is now ("": the folder itself) */
    const others = async (): Promise<(CopyNode & { path: string })[]> => {
      if (!base) return [];
      const out: (CopyNode & { path: string })[] = [], top = await trusted(() => repo.node!(base!, "", fetch)), dirs = [""];
      if (top) out.push({ ...top, path: "" });
      while (dirs.length) { const d = dirs.pop()!; for (const n of await trusted(() => repo.list(base!, d, fetch))) if (n.type !== "file") { const path = d ? `${d}/${n.name}` : n.name; out.push({ ...n, path }); if (n.type === "dir") dirs.push(path); } }
      return out;
    };
    /** it's there, and can't be read */
    const unread = (f: Found) => { w.left.unreadable++; const o = (w.left.out ??= []), x = o.find((y) => y.why === "unreadable"); if (!x) o.push({ why: "unreadable", n: 1, paths: [f.path] }); else { x.n++; if (x.paths.length < 50) x.paths.push(f.path); } if (w.left.names.length < 20) w.left.names.push({ path: f.path, why: "unreadable" }); };
    /** The large files stored, the smallest first, until their turn is over; whether there's more of them to do. */
    const largeOnes = async (list: LargeList): Promise<boolean> => {
      const x = o.step?.large, until = now() + (x?.turn ?? LARGE_MS), parts = repo.parts!;
      let waiting: StagedObject[] = [];
      const send = async (l: StagedObject[]) => {
        // (its pieces can only be found again through the list that ends the step: they wait for that)
        if (job.whole) { waiting.push(...l); if (!l.some((b) => b.role === "index")) return; l = waiting; waiting = []; await opens(l); }
        await stores(l);
        for (const b of l) if (b.role === "index") cache.put(b.key, b.bytes);
      };
      const room = (n: number) => { const m = o.mayAdd?.(); return !m || n <= (m.left ?? m.bytes); };
      list.only(new Set(pending.map((f) => f.path)));
      let more = false, begun = false;
      for (let f of pending.sort((a, b) => a.size - b.size || (a.path < b.path ? -1 : 1))) {
        if (more || (begun && now() >= until)) { more = true; without(f, "later"); continue; }
        begun = true;
        for (let tries = 0; ; tries++) {
          // (a download that's still coming in, or a machine's disk that's in use: read again and again for nothing)
          // (but for one that never rests, a log: it would never be saved)
          const age = now() - f.ctimeMs, fresh = age >= 0 && age < (x?.quiet ?? (job.whole ? 0 : LARGE_QUIET));
          // (only while it goes on: one at rest again, a download that took long, goes on from where it stopped, over as many turns as it takes)
          const moment = fresh && !job.whole && list.due(f.path, now(), x?.busy ?? LARGE_BUSY);
          if (fresh && !moment) { list.busy(f.path, now()); list.end(f.path); without(f, "changes"); again = true; break; }
          let fd: number | null = null;
          try { fd = openFile(realRoot, job.rules, f); } catch (e) { if (["ENOENT", "ENOTDIR"].includes(String((e as NodeJS.ErrnoException).code))) { list.end(f.path); again = true; break; } }
          if (fd === null) { list.end(f.path); unread(f); break; }
          const row: Row = { size: f.size, mtime: Math.floor(f.mtimeMs), ctime: f.ctimeMs, id: f.id, mode: f.mode };
          let end;
          waiting = [];
          try {
            end = await storeLarge(fd, f, { repo: parts, list, send, room, now, until, ...(moment ? { moment } : {}), ...(x?.read ? { read: () => x.read!(f.path) } : {}), ...(x?.bytes || x?.ms || job.whole ? { step: { bytes: x?.bytes ?? (job.whole ? WHOLE_STEP : 256 << 20), ms: x?.ms ?? 300_000 } } : {}),
              index: () => head!.index,
              named: async (index) => { await moveHead(head!.snapshot, index, base!.time_ms); steps++; const anew = await fewer(); cache.trim(o.step?.cache); return anew; },
              progress: (done) => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: change.length, ofBytes, large: { path: f.path, size: f.size, done } }) });
            if (end.end === "whole") {
              // (HEAD as it is now, and every piece looked up in what it names: a trimming may have been there since)
              const r = await store.get("HEAD"), h = r && parseHead(r.body);
              if (!h || h.snapshot !== head!.snapshot || h.host !== job.host) throw new SaveError("moved", "something else saved there meanwhile");
              head = h; etag = r!.etag;
              await repo.loadIndex(head.index, fetch);
              if ((await parts.missing(end.ids)).length) { if (tries < 3) continue; more = true; break; }
              // (a folder was here, or a file where one is now: it goes in this very step, and not before)
              const inPlace = (db.query("SELECT path FROM files WHERE substr(path, 1, length(?1)) = ?1").all(`${f.path}/`) as { path: string }[]).map((x) => x.path);
              await step([...inPlace, ...above(f.path).filter((d) => db.query("SELECT 1 FROM files WHERE path = ?").get(d))], [{ path: f.path, bytes: null, pieces: end.ids, row, sure: !moment && (!job.whole || row.ctime < now() - UNSURE_MS) }], [], !missed && !head!.unfinished && head!.empty !== undefined);
              list.end(f.path); list.calm(f.path);
              break;
            }
          } finally { closeSync(fd); }
          // (one written to all the time was read for nothing here too, and would be read whole again at the very next save)
          if (moment && (end.end === "no room" || end.end === "unreadable")) list.failed(f.path, now());
          // (its pieces stay known: the next save only asks which of them are missing, and reads nothing)
          if (end.end === "no room") { without(f, "room"); break; }
          if (end.end === "unreadable") { unread(f); break; }
          if (end.end === "pause") { more = true; break; }
          // (written over between the two readings, or too large to be read twice in a turn: it waits anew, longer each time, and the others have their turn)
          if (moment) { list.end(f.path); list.failed(f.path, now()); without(f, "changes"); again = true; break; }
          // (it has changed: once more, as it is now)
          list.end(f.path); list.busy(f.path, now());
          let s;
          try { s = tries ? null : lstatSync(join(realRoot, f.path)); } catch { again = true; break; }
          if (!s || !s.isFile() || s.size <= (x?.over ?? FILE_MAX)) { if (!s) without(f, "changes"); again = true; break; }
          f = { ...f, size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs, id: idOf(s), mode: s.mode & 0o7777 };
        }
        if (more) without(f, "later");
      }
      return more;
    };

    const known = (l: Iterable<[string, string[]]>) => { const add = db.query("INSERT OR IGNORE INTO dirs VALUES (?, ?)"); for (const [d, i] of l) for (const id of i) if (id) add.run(d, id); };
    // (which folders these are, before anything from them is saved: a save that's stopped leaves that too)
    if (groups.length || goes.size) db.transaction(() => known([...ids].map(([d, id]) => [d, [id]])))();

    let part: Write[] = [], away: string[] = [], size = 0;
    const stored: Write[] = [];
    /** the files read so far, on their way */
    const flush = async () => { if (aside) stored.push(...(await apart(part))); else await step(away, part, [], false, [], true); part = []; away = []; size = 0; };
    let byId: Map<string, string[]> | null = null;
    /** the names gone from the folder that this file was saved under, or, where that isn't known, may have been: one of its
     *  size and time, or any if it has grown since the walk */
    const goneAs = (f: Found, grown: boolean) => {
      if (!byId) { byId = new Map(); for (const p of gone) { const { id } = saved.get(p)!, l = byId.get(id); if (l) l.push(p); else byId.set(id, [p]); } }
      return [...((f.id && byId.get(f.id)) || []), ...(byId.get("") ?? []).filter((p) => { const r = saved.get(p)!; return grown || (r.size === f.size && r.mtime === Math.floor(f.mtimeMs)); })];
    };
    if (job.whole) {
      // (a link or a folder of the copy that's something else here now, or nothing, first: what comes may lie in its place. Only after a
      //  save that didn't come to its end)
      const stale: Change[] = [], under: string[] = [];
      for (const n of await others()) if (n.type === "symlink" ? !links.has(n.path) : !ids.has(n.path)) { stale.push({ path: n.path, bytes: null, mtime_ms: 0, ...(n.type === "dir" ? { dir: false } : {}) }); if (n.type === "dir") under.push(n.path); }
      if (stale.length) { const out = [...goes].filter((p) => above(p).some((d) => under.includes(d))); for (const p of out) goes.delete(p); await step(out, [], [], false, stale); }
    }
    for (const g of groups) {
      // (a group goes in one step, up to `tied`, with nothing else where that's more than a step)
      const all = g.reduce((n, f) => n + f.size, 0);
      if (part.length && (size + all > stepBytes || part.length + g.length > stepFiles)) await flush();
      for (const f of g) {
        if (part.length && all > tied && size + f.size > tied) await flush();
        const r = readFile(realRoot, realRoot, job.rules, f, o.step?.large?.over);
        // (emptied since the folder was looked at: the next look finds it empty, and what was in it gets its day then)
        const lost = typeof r !== "string" && !r.bytes.length && f.size > 0 && (job.away ?? AWAY_MS) > 0 && ((saved.get(f.path)?.size ?? 0) > 0 || goneAs(f, false).length > 0);
        if (typeof r === "string" || lost) {
          // (what was saved of it under the name it had stays)
          const own = saved.get(f.path), itself = !!own && (own.id ? own.id === f.id : r === "big" || (own.size === f.size && own.mtime === Math.floor(f.mtimeMs)));
          if (!itself) for (const p of goneAs(f, r === "big")) if (room(p) && goes.delete(p)) for (const d of above(p)) filled.add(d);
          if (r === "gone" && (!second || PART.test(inRepo(f.path) ?? ""))) missed = true;
          if (r === "unreadable") unread(f); else again = true;
          continue;
        }
        // (a commit since the look began: what it made may not have been seen.  The index is written at a mere question, too: that counts once)
        if (!missed && (lately(f.ctimeMs) || !SAME(r.row, f))) { const n = inRepo(f.path); if (n !== null && (SAYS.test(n) || (n === "index" && !second))) missed = true; }
        part.push({ path: f.path, ...r }); size += r.bytes.length;
        if (late.has(f)) for (const p of inWay(f.path)) { goes.delete(p); away.push(p); }
        // (what's on its way has its turn between two files)
        if (going) await new Promise((r) => setImmediate(r));
      }
    }
    // (and packs made, or refs packed, since the look began: what was in many files is in one by now that wasn't seen, or not as it is)
    if (!missed) for (const f of found) {
      if (f.path !== "HEAD" && !f.path.endsWith("/HEAD")) continue;
      const g = f.path.slice(0, -4), was = packs.get(`${g}objects/pack`);
      if (!ids.has(`${g}objects`)) continue;
      const dir = join(realRoot, `${g}objects/pack`), now = packsIn(dir);
      // (a folder of packs that wasn't walked is new, or left out by a rule)
      if (was ? now.length !== was.size || now.some((n) => !was.has(n)) : now.some((n) => lately(changedAt(join(dir, n))))) missed = true;
      if (missed || lately(changedAt(join(realRoot, `${g}packed-refs`)))) { missed = true; break; }
    }
    if (missed) again = true;
    if (aside) {
      if (part.length) await flush();
      await caughtUp();
      // (what couldn't be read keeps its old name: it may be too much with that)
      const now = tooMuch((function* (): Generator<[string, number | null]> { for (const p of stay) yield [p, null]; const w = new Set(stored.map((x) => x.path)); for (const x of stored) yield [x.path, x.row.size]; for (const [p, r] of saved) if (!w.has(p) && !goes.has(p)) yield [p, r.size]; })(), listMax, filesMax, 2 * filesMax);
      if (now !== null) throw cannot(now);
      await step([...goes], stored);
      goes.clear();
    }
    await caughtUp();
    // (one whose files stay after all, as they couldn't be read under their new name, comes when they go; without room for new files, they wait too)
    comes = full ? [] : comes.filter((p) => !filled.has(p));
    for (const rest = [...goes]; part.length || rest.length || leaves.length || comes.length; part = [], away = []) {
      const go = rest.splice(0, STEP_FILES * 5), add = rest.length ? [] : comes.splice(0, STEP_FILES * 5), more = rest.length || comes.length;
      // (they come last: a file that's gone may have been in the place of one)
      await step([...away, ...go], part, add, !missed && !full && !more && !job.whole);
      if (more && steps) o.mixed?.();
    }
    if (full) { if (steps) o.mixed?.(); throw full; }
    // (an empty folder is saved as one)
    if (!head) await step([], [], [], !missed && !job.whole);
    // (what was gone when it was to be read is looked for first: the large ones may take hours)
    const list = new LargeList(db), more = !pending.length ? (list.only(new Set()), false) : missed && !second ? false : await largeOnes(list);
    if (job.whole && !more) {
      const had = new Map((await others()).map((n) => [n.path, n])), say: Change[] = [];
      for (const path of links) { const to = readlinkSync(join(realRoot, path)), n = had.get(path); if (n?.target !== to) say.push({ path, bytes: null, link: to, mtime_ms: Math.floor(lstatSync(join(realRoot, path)).mtimeMs) }); }
      // (each folder as it is, once all that's in it is there: what comes or goes in one takes its time and rights from it)
      for (const path of ids.keys()) { const s = statSync(join(realRoot, path)), n = had.get(path), mode = s.mode & 0o7777, mtime_ms = Math.floor(s.mtimeMs); if (!n || n.mode !== mode || n.mtime_ms !== mtime_ms || say.some((c) => up(c.path) === path)) say.push({ path, bytes: null, dir: true, mode, mtime_ms }); }
      if (say.length) await step([], [], [], !missed, say);
    }
    // (all of it is in the copy now, but for the large ones that `left` names, and that's said)
    if (!missed && !(job.whole && more) && (head!.empty !== mark || head!.unfinished)) await moveHead(head!.snapshot, head!.index, base!.time_ms, true);
    // (the host has another name, or the same files are in another folder now: said again)
    if (job.about) {
      const was = head!.about === undefined ? null : await openAbout(job.password, { host: job.host, snapshot: head!.snapshot }, head!.about);
      // (what the repositories of its worktrees keep of them, as it is once all of the folder is saved: in a version that only this says the name of)
      const of = more ? [] : (job.whole?.trees ?? []).map((path) => { const at = treeOf(join(realRoot, path)); if (!at) throw new SaveError("moved", "a git repository doesn't know its worktree any more"); const files = treeFiles(at); return { path, at, sum: treeSum(files), files }; });
      const others = JSON.stringify(was?.trees?.of ?? []) !== JSON.stringify(of.map(({ files: _, ...x }) => x));
      if (others && of.length) {
        const s = await trusted(() => repo.edit(null, of.flatMap((t, i) => t.files.map((f) => ({ path: `${i}/${f.name}`, bytes: f.bytes, mtime_ms: f.mtime, mode: f.mode }))), fetch, { device: job.host, time_ms: later() }));
        await send(s);
        trees = { snapshot: s.snapshot, of: of.map(({ files: _, ...x }) => x) };
        await moveHead(head!.snapshot, s.index, base!.time_ms);
      } else if (others || !was || was.name !== job.about.name || was.folder !== job.about.folder || was.home !== job.about.home) { if (!others) trees = was?.trees; await moveHead(head!.snapshot, head!.index, base!.time_ms); }
    }
    db.transaction(() => { db.exec("DELETE FROM dirs"); known([...ids].map(([d, id]) => [d, [id]])); known(held); })();
    const sum = db.query("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM files").get() as { n: number; b: number };
    return { snapshot: head!.snapshot, generation: head!.generation, time: now(), at: base!.time_ms, files: sum.n, bytes: sum.b, left: w.left, ...(w.plain.length ? { plain: w.plain } : {}), again, folders: folders.length > FOLDERS_TOLD ? null : folders, steps, missed, ...(more ? { more: true as const } : {}), ...(list.half().length ? { half: list.half() } : {}) };
  } catch (e) {
    // (what is on its way comes to its end, and what went wrong with it went wrong first)
    await settled();
    throw e;
  } finally { try { cache.trim(); } catch {} db.close(); copies.close(); }
}
