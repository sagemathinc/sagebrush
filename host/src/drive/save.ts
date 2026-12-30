// One save of the folder into its volume (host/docs/drive.md), in a process of its own (saver.ts) that ends after it:
// the walk, the changed files read and encrypted by the core (cloud-core/, a restic v2 repository), sent, and HEAD moved.
//   - In steps of about STEP_BYTES: each step's objects are stored before HEAD names them, and HEAD moves only from the
//     version this save read (a compare-and-swap), so a stop at any moment leaves the version before, whole.
//   - What each file was when it was saved (size, both times, which one it was, mode) is kept in saved.sqlite, written after HEAD:
//     only files that differ are read again. HEAD is the truth: when it isn't the one this file goes with (a crash
//     between the two, an older copy of the host's folder), the list is made again from HEAD, and every file is read
//     again: what HEAD says of one can't tell a change that kept its size and time. What's stored isn't sent again.
//   - What's gone from the folder is taken out last, after what's new is in; and a file isn't written over before what
//     was in it is saved under the name it has now (known by which file it is, or by its size and time, as a move keeps
//     them). So a file that was moved is in every version, also when another has its old name by now.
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
//   - Where what's new doesn't fit beside what's gone, on the way, it's stored first in versions that HEAD doesn't name, and
//     one step puts it in its place and takes out what's gone.
import { Database } from "bun:sqlite";
import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { partsOf, type Change, type Core, type Repo, type Snapshot } from "../../../web/workspace/cloud-core.ts";
import { settleFolder, under } from "../files/place.ts";
import { isThere, writeFileAtomic } from "../state-file.ts";
import { openAbout, sealAbout, type About } from "./about.ts";
import { CACHED } from "./cached.ts";
import { mergeIndexes, RepoKey } from "./repo-key.ts";
import type { VolumeStore } from "./s3.ts";
import { settings } from "./settings.ts";
import { FILE_MAX, fileEntry, FILES_MAX, folderEntry, idOf, LIST_MAX, walk, type Found, type Left, type Rules } from "./walk.ts";
import type { Staged } from "../../../web/workspace/cloud-core.ts";

export const STEP_BYTES = 32 << 20, STEP_FILES = 2000;
/** HEAD's index list is written again as few files past this many. */
export const INDEX_MANY = 200;
/** More folders than this aren't told to the host, which then looks at times instead of watching. */
export const FOLDERS_TOLD = 25_000;
const CACHE_MAX = 96 << 20, UNSURE_MS = 2000;
/** Files whose names were exchanged go in one step up to this many bytes; and those that may have been, at most so many. */
const TIED_MAX = 2 * FILE_MAX, TIED_FILES = 100;
/** What was renamed since the last save changed no longer before its end than this. */
const SAVE_MS = 24 * 3600_000;
const HEX = /^[0-9a-f]{64}$/, dec = new TextDecoder(), enc = new TextEncoder();

/** (`about`: what the copy is of, sealed: about.ts) */
export type Head = { snapshot: string; generation: number; host: string; time: number; index: string[]; about?: string };
export function parseHead(b: Uint8Array): Head {
  let h: Head;
  try { h = JSON.parse(dec.decode(b)); } catch { throw new SaveError("broken", "the saved copy's HEAD can't be read"); }
  if (!h || !HEX.test(h.snapshot) || !Number.isSafeInteger(h.generation) || h.generation < 1 || !Array.isArray(h.index) || !h.index.every((i) => typeof i === "string" && HEX.test(i))) throw new SaveError("broken", "the saved copy's HEAD can't be read");
  return { snapshot: h.snapshot, generation: h.generation, host: String(h.host ?? ""), time: Number(h.time) || 0, index: h.index, ...(typeof h.about === "string" ? { about: h.about } : {}) };
}

export type SaveCode = "gone" | "empty" | "many" | "other-host" | "moved" | "password" | "broken" | "room";
/** A folder with more files right in it than can be saved, and how many. */
export type Full = { path: string; files: number };
export class SaveError extends Error { constructor(readonly code: SaveCode, message: string, /** ("many": because of these) */ readonly full?: Full[]) { super(message); } }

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
};
export type Saved = { snapshot: string | null; generation: number; time: number; /** the last version's own time, inside it: each one's is later than that of the one before */ at: number; files: number; bytes: number; left: Left; /** files that changed while they were read, or too lately to be sure: look again soon */ again: boolean; /** the folders walked, for the host's watch (null: more than FOLDERS_TOLD) */ folders: string[] | null; steps: number };
export type SaveOptions = { store: VolumeStore; core: Core; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number }) => void; step?: { bytes?: number; files?: number; tied?: number; index?: number; cache?: number; list?: number; max?: number }; now?: () => number };

/** (id: walk.ts's; "" in a list made again from HEAD, which doesn't have it) */
type Row = { size: number; mtime: number; ctime: number; id: string; mode: number };
const SAME = (a: Row, f: Found) => a.size === f.size && a.mtime === Math.floor(f.mtimeMs) && a.mode === f.mode && a.ctime === f.ctimeMs && a.id === f.id;

/** SQLite's word that the disk has no room for it, or that it can't write there: nothing about what's in the file. */
const noList = (e: unknown) => /^SQLITE_(FULL|CANTOPEN|READONLY_DIRECTORY|IOERR(?!_(SHORT_)?READ))/.test(String((e as { code?: unknown }).code));

function openList(path: string): Database {
  const open = () => {
    const db = new Database(path, { create: true });
    // (another save, stopped just now, may still have it: SQLite waits only when it's told to, and before anything else)
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, size INTEGER, mtime INTEGER, ctime REAL, id TEXT, mode INTEGER) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS dirs (path TEXT, id TEXT, PRIMARY KEY (path, id)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS head (one INTEGER PRIMARY KEY CHECK (one = 1), snapshot TEXT)");
    db.query("SELECT COUNT(id) FROM files").get(); db.query("SELECT COUNT(id) FROM dirs").get();
    return db;
  };
  // (it can be made again from HEAD: a damaged one is no loss; one in use, or that a full disk can't open, isn't damaged)
  try { return open(); } catch (e) { if (/^SQLITE_(BUSY|LOCKED)/.test(String((e as { code?: unknown }).code)) || noList(e)) throw e; for (const x of ["", "-wal", "-shm"]) rmSync(path + x, { force: true }); return open(); }
}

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
  const names = (await store.names("repo/keys/")).filter((n) => HEX.test(n)).slice(0, 20);
  let whole = names.length > 0, opened = false;
  for (const n of names) {
    const k = await store.get(`repo/keys/${n}`);
    if (!k) { whole = false; continue; }
    const key = () => RepoKey.open(k.body, password);
    try { return { repo: await core.open(config, k.body, password), key }; }
    catch (e) { if ((e as { kind?: string }).kind !== "BadKey") throw e; }
    if (new Bun.CryptoHasher("sha256").update(k.body).digest("hex") !== n) { whole = false; continue; }
    // (the core says the same of a config that's damaged, or another repository's: then the password does open the key file)
    try { key(); opened = true; } catch {}
  }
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

/** The file's bytes and what it was, as read; null when it can't be read (or isn't the file that was seen). */
function readFile(root: string, realRoot: string, rules: Rules, f: Found): { bytes: Uint8Array; row: Row; sure: boolean } | "gone" | "unreadable" | "big" {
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
        if (a.size > FILE_MAX) return "big";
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
/** Whether these files can't be one version: the folder whose list would be too long ("": the top's), or true: too many. */
function tooMuch(files: Iterable<[path: string, size: number]>, list: number, max: number, entries: number): string | true | null {
  const lists = new Map<string, number>([["", 0]]);
  const over = (dir: string, by: number) => { const l = lists.get(dir)! + by; lists.set(dir, l); return l > list; };
  let n = 0;
  for (const [p, size] of files) {
    const way: string[] = [];
    for (let d = up(p); !lists.has(d); d = up(d)) { lists.set(d, 0); way.push(d); }
    if (++n > max || n + lists.size - 1 > entries) return true;
    for (const d of way) if (over(up(d), folderEntry(basename(d)))) return up(d);
    if (over(up(p), fileEntry(basename(p), size))) return up(p);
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
  const list = join(job.state, "saved.sqlite");
  try { return await saveWith(job, o, list); }
  catch (e) {
    if (!noList(e)) throw e;
    try { for (const x of ["", "-wal", "-shm"]) rmSync(list + x, { force: true }); settleFolder(job.state); } catch { throw e; }
    return saveWith(job, o, ":memory:");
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
async function saveWith(job: SaveJob, o: SaveOptions, list: string): Promise<Saved> {
  const { store } = o, stepBytes = o.step?.bytes ?? STEP_BYTES, tied = o.step?.tied ?? TIED_MAX, now = o.now ?? Date.now;
  // ---- what's there: the folder first (it costs nothing when it's gone)
  let realRoot: string;
  try { realRoot = realpathSync(job.folder); if (!statSync(realRoot).isDirectory()) throw 0; } catch { throw new SaveError("gone", "the folder isn't there"); }
  // (its name may lead elsewhere than when it was chosen)
  if (settings(realRoot, job.rules.homes) || job.rules.never.some((n) => under(realRoot, n))) throw new SaveError("gone", "that folder is never saved");
  const found: Found[] = [], listMax = o.step?.list ?? LIST_MAX, filesMax = o.step?.max ?? FILES_MAX;
  const folders: string[] = [], ids = new Map<string, string>();
  const w = await walk(realRoot, job.rules, { file: (f) => found.push(f), folder: (d, rel, id) => { ids.set(rel, id); if (folders.length <= FOLDERS_TOLD) folders.push(d); }, list: listMax, max: filesMax });
  if (w.stopped) throw new SaveError("many", "the folder has too many files", w.wide.map((path) => ({ path, files: 0 })));

  mkdirSync(job.state, { recursive: true, mode: 0o700 });
  const db = openList(list), cache = new Cache(join(job.state, "cache"));
  try {
    // (before anything is written)
    const read = await readHead(store, job.state), { repo, key } = await openRepo(store, o.core, job.password, job.state);
    let head = read ? parseHead(read.body) : null, etag = read?.etag ?? null;
    if (head && head.host !== job.host) throw new SaveError("other-host", "another host saves there");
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
    if (listed !== (head?.snapshot ?? null)) {
      const rows: [string, Row][] = [];
      if (base) {
        const dirs = [""];
        while (dirs.length) {
          const d = dirs.pop()!;
          for (const n of await trusted(() => repo.list(base!, d, fetch))) {
            const p = d ? `${d}/${n.name}` : n.name;
            if (n.type === "dir") dirs.push(p); else rows.push([p, { size: n.size, mtime: n.mtime_ms, ctime: 0, id: "", mode: n.mode }]);
          }
        }
      }
      db.transaction(() => { db.exec("DELETE FROM files; DELETE FROM head"); for (const [p, r] of rows) put.run(p, r.size, r.mtime, r.ctime, r.id, r.mode); if (head) at.run(head.snapshot); })();
    }
    const saved = new Map<string, Row>((db.query("SELECT * FROM files").all() as (Row & { path: string })[]).map((r) => [r.path, r]));

    // ---- what to do
    /** it's more than can be saved: these folders are why */
    const many = (full: Iterable<[string, number]>) => new SaveError("many", "too many files in one folder", [...full].map(([path, files]) => ({ path, files })));
    const none = saved.size > 0 && !found.length && !w.unknown.size && !w.big.size && !job.emptied;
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
    const gone = [...saved.keys()].filter((p) => !here.has(p) && !grew(p) && !(w.unknown.size && kept(p)));
    // (what was saved, and isn't seen, or is another file by now: in a folder with too many files it may still be there)
    if (w.full.size) {
      const seen = new Map(found.map((f) => [f.path, f])), names = new Set(gone), which = new Set<string>(), like = new Set<string>(), alike = (size: number, mtime: number) => `${size} ${Math.floor(mtime)}`;
      for (const [p, r] of saved) {
        const f = seen.get(p);
        if (f ? (r.id ? r.id === f.id : alike(r.size, r.mtime) === alike(f.size, f.mtimeMs)) : !names.has(p)) continue;
        if (r.id) which.add(r.id); else like.add(alike(r.size, r.mtime));
      }
      const still = new Set<string>();
      if (which.size || like.size) await walk(realRoot, job.rules, { only: { folders: w.full.keys(), each: (f) => { if (names.has(f.path) || which.has(f.id) || like.has(alike(f.size, f.mtimeMs))) still.add(up(f.path)); } } });
      if (still.size) throw many([...w.full].filter(([d]) => still.has(d)));
    }
    /** what would be in a version, with these taken out */
    const version = function* (out: Set<string>): Generator<[string, number]> { for (const f of found) yield [f.path, f.size]; for (const [p, r] of saved) if (!here.has(p) && !out.has(p)) yield [p, r.size]; };
    const fits = (out: Set<string>, most = filesMax) => tooMuch(version(out), listMax, most, 2 * filesMax);
    const cannot = (why: string | true) => new SaveError("many", "the folder has too many files", why === true ? [] : [{ path: why, files: 0 }]);
    const over = fits(new Set(gone));
    if (over !== null) throw cannot(over);
    // (the folders as they are for the next save, and those of what's kept under an old name: it's still known by them)
    const held = !w.unknown.size ? [] : [...were].filter(([d]) => elsewhere(d) || above(d).some(elsewhere));
    const change: Found[] = [];
    let ofBytes = 0;
    for (const f of found) {
      const r = saved.get(f.path);
      if (r && SAME(r, f)) continue;
      change.push(f); ofBytes += f.size;
    }
    // (a file where a folder was, or a folder where a file was: what's in its way goes in the same step as it comes, and
    //  they come last, since what was there may be what's new elsewhere; and before them what's written over)
    const goes = new Set(gone), aside = gone.length > 0 && fits(new Set(), Infinity) !== null, news = new Set(change.map((f) => f.path)), inside = new Map<string, string[]>();
    for (const p of gone) for (const d of above(p)) if (news.has(d)) { const l = inside.get(d); if (l) l.push(p); else inside.set(d, [p]); }
    const inWay = (p: string) => [...(inside.get(p) ?? []), ...above(p)].filter((x) => goes.has(x));
    const last = gone.length ? change.filter((f) => inWay(f.path).length) : [], late = new Set(aside ? [] : last);
    const groups = aside ? change.map((f) => [f]) : inOrder(tied, [...change.filter((f) => !saved.has(f.path) && !late.has(f)), ...change.filter((f) => saved.has(f.path) && !late.has(f)), ...last], saved, inWay);

    // (each step writes the lists of the folders it's in again: with very many small files, at most ten or so of them)
    const stepFiles = o.step?.files ?? Math.max(STEP_FILES, Math.ceil(change.length / 10));
    let again = false, steps = 0, doneFiles = 0, doneBytes = 0;
    const tell = () => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: change.length, ofBytes });
    tell();

    /** HEAD moved to these, from the version this save goes on from; `at`: that version's own time */
    const moveHead = async (snapshot: string, index: string[], at: number) => {
      const generation = (head?.generation ?? 0) + 1;
      const h: Head = { snapshot, generation, host: job.host, time: Math.floor(now() / 1000), index, ...(job.about ? { about: await sealAbout(job.password, { host: job.host, snapshot }, { ...job.about, generation, at }) } : {}) };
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
    const fewer = async () => {
      if (!head || head.index.length <= (o.step?.index ?? INDEX_MANY)) return;
      const files = [];
      for (const id of head.index) files.push(await fetch(`index/${id}`));
      const merged = mergeIndexes(key(), files);
      // (checked by the core before HEAD names them: every pack it needs is found through them)
      await repo.loadIndex(merged.map((m) => m.id), async (k) => { const m = merged.find((x) => k === `index/${x.id}`); if (!m) throw Object.assign(new Error("not there"), { status: 404 }); return m.bytes; });
      await repo.list(base!, "", fetch);
      for (const m of merged) { await store.create(`repo/index/${m.id}`, m.bytes); cache.put(`index/${m.id}`, m.bytes); }
      await moveHead(head.snapshot, merged.map((m) => m.id), base!.time_ms);
    };

    /** a file to be written: its bytes, or the version it's stored in already */
    type Write = { path: string; bytes: Uint8Array | null; of?: string; row: Row; sure: boolean };
    const written = (l: Write[]): Change[] => l.map((x) => ({ path: x.path, mtime_ms: x.row.mtime, ...(x.of ? { bytes: null, from: x.path, of: x.of } : { bytes: x.bytes, mode: x.row.mode }) }));
    /** a version's objects stored, before HEAD names them */
    const send = async (s: Staged) => {
      for (const role of ["data", "index", "snapshot"]) for (const b of s.objects) if (b.role === role) await store.create(`repo/${b.key}`, b.bytes);
      // (the last data object has this step's trees, which the next one reads)
      const trees = s.objects.filter((b) => b.role === "data").at(-1);
      for (const b of s.objects) if (b.role !== "data" || b === trees) cache.put(b.key, b.bytes);
    };
    /** These files stored, in a version of their own that isn't HEAD's; HEAD's list says where they are, so a save that's
     *  stopped after it needn't send them again. */
    const apart = async (writes: Write[]): Promise<Write[]> => {
      const s = await trusted(() => repo.edit(null, written(writes), fetch, { device: job.host, time_ms: now() }));
      await send(s);
      await moveHead(head!.snapshot, s.index, base!.time_ms);
      steps++; doneFiles += writes.length; doneBytes += writes.reduce((n, x) => n + x.bytes!.length, 0);
      tell();
      await fewer();
      cache.trim(o.step?.cache);
      return writes.map((x) => ({ ...x, bytes: null, of: s.snapshot }));
    };
    const step = async (deletes: string[], writes: Write[]) => {
      const changes: Change[] = [...deletes.map((path) => ({ path, bytes: null, mtime_ms: 0 })), ...written(writes)];
      const s = await trusted(() => repo.edit(base, changes, fetch, { device: job.host, time_ms: base ? Math.max(now(), base.time_ms + 1) : now() }));
      staged.clear();
      for (const b of s.objects) staged.set(b.key, b.bytes);
      const next = await repo.snapshot(s.snapshot, fetch);
      if (!base || next.tree !== base.tree) {
        if (!head && !readStart(job.state)) keepStart(job.state, {});
        await send(s);
        await moveHead(s.snapshot, s.index, next.time_ms);
        base = next;
        steps++;
      } else if (head) await repo.loadIndex(head.index, fetch);
      staged.clear();
      db.transaction(() => {
        for (const p of deletes) del.run(p);
        // (one that can't be trusted has no such time: it differs next time)
        for (const x of writes) put.run(x.path, x.row.size, x.row.mtime, x.sure ? x.row.ctime : -1, x.row.id, x.row.mode);
        at.run(head!.snapshot);
      })();
      for (const x of writes) if (!x.sure) again = true;
      for (const x of writes) if (x.bytes) { doneFiles++; doneBytes += x.bytes.length; }
      tell();
      await fewer();
      if (head) at.run(head.snapshot);
      cache.trim(o.step?.cache);
    };

    const known = (l: Iterable<[string, string[]]>) => { const add = db.query("INSERT OR IGNORE INTO dirs VALUES (?, ?)"); for (const [d, i] of l) for (const id of i) if (id) add.run(d, id); };
    // (which folders these are, before anything from them is saved: a save that's stopped leaves that too)
    if (groups.length || goes.size) db.transaction(() => known([...ids].map(([d, id]) => [d, [id]])))();

    let part: Write[] = [], away: string[] = [], size = 0;
    const stored: Write[] = [];
    /** the files read so far, on their way */
    const flush = async () => { if (aside) stored.push(...(await apart(part))); else await step(away, part); part = []; away = []; size = 0; };
    let byId: Map<string, string[]> | null = null;
    /** the names gone from the folder that this file was saved under, or, where that isn't known, may have been: one of its
     *  size and time, or any if it has grown since the walk */
    const goneAs = (f: Found, grown: boolean) => {
      if (!byId) { byId = new Map(); for (const p of gone) { const { id } = saved.get(p)!, l = byId.get(id); if (l) l.push(p); else byId.set(id, [p]); } }
      return [...((f.id && byId.get(f.id)) || []), ...(byId.get("") ?? []).filter((p) => { const r = saved.get(p)!; return grown || (r.size === f.size && r.mtime === Math.floor(f.mtimeMs)); })];
    };
    for (const g of groups) {
      // (a group goes in one step, up to `tied`, with nothing else where that's more than a step)
      const all = g.reduce((n, f) => n + f.size, 0);
      if (part.length && (size + all > stepBytes || part.length + g.length > stepFiles)) await flush();
      for (const f of g) {
        if (part.length && all > tied && size + f.size > tied) await flush();
        const r = readFile(realRoot, realRoot, job.rules, f);
        if (typeof r === "string") {
          // (what was saved of it under the name it had stays)
          const own = saved.get(f.path), itself = !!own && (own.id ? own.id === f.id : r === "big" || (own.size === f.size && own.mtime === Math.floor(f.mtimeMs)));
          if (!itself) for (const p of goneAs(f, r === "big")) if (room(p)) goes.delete(p);
          if (r === "unreadable") { w.left.unreadable++; if (w.left.names.length < 20) w.left.names.push({ path: f.path, why: "unreadable" }); } else again = true;
          continue;
        }
        part.push({ path: f.path, ...r }); size += r.bytes.length;
        if (late.has(f)) for (const p of inWay(f.path)) { goes.delete(p); away.push(p); }
      }
    }
    if (aside) {
      if (part.length) await flush();
      // (what couldn't be read keeps its old name: it may be too much with that)
      const now = tooMuch((function* (): Generator<[string, number]> { const w = new Set(stored.map((x) => x.path)); for (const x of stored) yield [x.path, x.row.size]; for (const [p, r] of saved) if (!w.has(p) && !goes.has(p)) yield [p, r.size]; })(), listMax, filesMax, 2 * filesMax);
      if (now !== null) throw cannot(now);
      await step([...goes], stored);
      goes.clear();
    }
    for (const rest = [...goes]; part.length || rest.length; part = [], away = []) await step([...away, ...rest.splice(0, STEP_FILES * 5)], part);
    // (an empty folder is saved as one)
    if (!head) await step([], []);
    // (the host has another name, or the same files are in another folder now: said again)
    if (job.about) {
      const was = head!.about === undefined ? null : await openAbout(job.password, { host: job.host, snapshot: head!.snapshot }, head!.about);
      if (!was || was.name !== job.about.name || was.folder !== job.about.folder || was.home !== job.about.home) await moveHead(head!.snapshot, head!.index, base!.time_ms);
    }
    db.transaction(() => { db.exec("DELETE FROM dirs"); known([...ids].map(([d, id]) => [d, [id]])); known(held); })();
    const sum = db.query("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM files").get() as { n: number; b: number };
    return { snapshot: head!.snapshot, generation: head!.generation, time: now(), at: base!.time_ms, files: sum.n, bytes: sum.b, left: w.left, again, folders: folders.length > FOLDERS_TOLD ? null : folders, steps };
  } finally { try { cache.trim(); } catch {} db.close(); }
}
