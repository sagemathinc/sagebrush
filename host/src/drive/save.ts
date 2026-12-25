// One save of the folder into its volume (host/docs/drive.md), in a process of its own (saver.ts) that ends after it:
// the walk, the changed files read and encrypted by the core (cloud-core/, a restic v2 repository), sent, and HEAD moved.
//   - In steps of about STEP_BYTES: each step's objects are stored before HEAD names them, and HEAD moves only from the
//     version this save read (a compare-and-swap), so a stop at any moment leaves the version before, whole.
//   - What each file was when it was saved (size, both times, inode, mode) is kept in saved.sqlite, written after HEAD:
//     only files that differ are read again. HEAD is the truth: when it isn't the one this file goes with (a crash
//     between the two, an older copy of the host's folder), the list is made again from HEAD, and every file is read
//     again: what HEAD says of one can't tell a change that kept its size and time. What's stored isn't sent again.
//   - What's gone from the folder is taken out last, after what's new is in: a file that was moved is in every version.
//   - A file written so lately that a second write could have the same time isn't trusted: it's read again next time.
import { Database } from "bun:sqlite";
import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Change, Core, Repo, Snapshot } from "../../../web/workspace/cloud-core.ts";
import { under } from "../files/place.ts";
import { CACHED } from "./cached.ts";
import { mergeIndexes, RepoKey } from "./repo-key.ts";
import type { VolumeStore } from "./s3.ts";
import { settings } from "./settings.ts";
import { FILE_MAX, walk, type Found, type Left, type Rules } from "./walk.ts";

export const STEP_BYTES = 32 << 20, STEP_FILES = 2000;
/** HEAD's index list is written again as few files past this many. */
export const INDEX_MANY = 200;
/** More folders than this aren't told to the host, which then looks at times instead of watching. */
export const FOLDERS_TOLD = 25_000;
const CACHE_MAX = 96 << 20, UNSURE_MS = 2000;
const HEX = /^[0-9a-f]{64}$/, dec = new TextDecoder(), enc = new TextEncoder();

export type Head = { snapshot: string; generation: number; host: string; time: number; index: string[] };
export function parseHead(b: Uint8Array): Head {
  let h: Head;
  try { h = JSON.parse(dec.decode(b)); } catch { throw new SaveError("broken", "the saved copy's HEAD can't be read"); }
  if (!h || !HEX.test(h.snapshot) || !Number.isSafeInteger(h.generation) || h.generation < 1 || !Array.isArray(h.index) || !h.index.every((i) => typeof i === "string" && HEX.test(i))) throw new SaveError("broken", "the saved copy's HEAD can't be read");
  return { snapshot: h.snapshot, generation: h.generation, host: String(h.host ?? ""), time: Number(h.time) || 0, index: h.index };
}

export type SaveCode = "gone" | "empty" | "many" | "other-host" | "moved" | "password" | "broken";
export class SaveError extends Error { constructor(readonly code: SaveCode, message: string) { super(message); } }

export type SaveJob = {
  /** this host's id: HEAD says who wrote it, and only this host may */
  host: string;
  folder: string; password: string; rules: Rules;
  /** the host's place for this volume's list and cache (never in the folder) */
  state: string;
  /** an empty folder is meant: everything in it was removed on purpose */
  emptied?: boolean;
};
export type Saved = { snapshot: string | null; generation: number; time: number; files: number; bytes: number; left: Left; /** files that changed while they were read, or too lately to be sure: look again soon */ again: boolean; /** the folders walked, for the host's watch (null: more than FOLDERS_TOLD) */ folders: string[] | null; steps: number };
export type SaveOptions = { store: VolumeStore; core: Core; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number }) => void; step?: { bytes?: number; files?: number; index?: number; cache?: number }; now?: () => number };

type Row = { size: number; mtime: number; ctime: number; ino: number; mode: number };
const SAME = (a: Row, f: Found) => a.size === f.size && a.mtime === Math.floor(f.mtimeMs) && a.mode === f.mode && (a.ctime === f.ctimeMs && a.ino === f.ino);

function openList(path: string): Database {
  const open = () => {
    const db = new Database(path, { create: true });
    // (another save, stopped just now, may still have it: SQLite waits only when it's told to, and before anything else)
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, size INTEGER, mtime INTEGER, ctime REAL, ino INTEGER, mode INTEGER) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS head (one INTEGER PRIMARY KEY CHECK (one = 1), snapshot TEXT)");
    db.query("SELECT COUNT(*) FROM files").get();
    return db;
  };
  // (it can be made again from HEAD: a damaged one is no loss; one in use is no damaged one)
  try { return open(); } catch (e) { if (/^SQLITE_(BUSY|LOCKED)/.test(String((e as { code?: unknown }).code))) throw e; for (const x of ["", "-wal", "-shm"]) rmSync(path + x, { force: true }); return open(); }
}

/** Objects the core reads again at every step (the folder's own trees, the index files), kept here, still sealed. */
class Cache {
  constructor(private dir: string) { mkdirSync(dir, { recursive: true, mode: 0o700 }); }
  private at(key: string) { return join(this.dir, key.slice(key.lastIndexOf("/") + 1)); }
  get(key: string): Uint8Array | null { try { const p = this.at(key), b = readFileSync(p); const t = new Date(); utimesSync(p, t, t); return new Uint8Array(b); } catch { return null; } }
  put(key: string, bytes: Uint8Array) { const p = this.at(key); try { writeFileSync(p + ".part", bytes, { mode: 0o600 }); renameSync(p + ".part", p); } catch { rmSync(p + ".part", { force: true }); } }
  /** (only what this put there: a file of the person's that came to be among them isn't touched) */
  private own() { return readdirSync(this.dir).filter((n) => CACHED.test(n)); }
  clear() { for (const n of this.own()) rmSync(join(this.dir, n), { force: true }); }
  trim(most = CACHE_MAX) {
    const all = this.own().flatMap((n) => { try { const s = statSync(join(this.dir, n)); return [{ p: join(this.dir, n), size: s.size, t: s.mtimeMs }]; } catch { return []; } }).sort((a, b) => b.t - a.t);
    let sum = 0;
    for (const f of all) if ((sum += f.size) > most) rmSync(f.p, { force: true });
  }
}

const unb64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
/** The volume's config and key file: opened with the password; made first when there's no repository yet. */
async function openRepo(store: VolumeStore, core: Core, password: string, state: string): Promise<{ repo: Repo; key: () => RepoKey }> {
  for (let made = false; ; made = true) {
    const config = await store.get("repo/config");
    if (config) {
      const names = (await store.names("repo/keys/")).filter((n) => HEX.test(n));
      for (const n of names.slice(0, 20)) {
        const k = await store.get(`repo/keys/${n}`);
        if (!k) continue;
        try { return { repo: await core.open(config.body, k.body, password), key: () => RepoKey.open(k.body, password) }; }
        catch (e) { if ((e as { kind?: string }).kind !== "BadKey") throw e; }
      }
      throw new SaveError("password", "the saved copy was made with another password");
    }
    if (made) throw new SaveError("broken", "the saved copy couldn't be started");
    // (the key file first: a config is only there with a key that opens it. The two are kept here till the config is
    //  stored, and a save that was stopped between them goes on with the same: another key file beside the config's own
    //  would open nothing, and a reader that tries only the first would be told the password is wrong)
    const begun = join(state, "start.json");
    let start: { key: string; config: string };
    try { start = JSON.parse(readFileSync(begun, "utf8")); await core.open(unb64(start.config), unb64(start.key), password); }
    catch {
      const config = await core.createConfig(), key = await core.createKey(password);
      start = { key: Buffer.from(key).toString("base64"), config: Buffer.from(config).toString("base64") };
      writeFileSync(begun + ".part", JSON.stringify(start), { mode: 0o600 }); renameSync(begun + ".part", begun);
    }
    const key = unb64(start.key);
    await store.create(`repo/keys/${new Bun.CryptoHasher("sha256").update(key).digest("hex")}`, key);
    await store.create("repo/config", unb64(start.config));
    rmSync(begun, { force: true });
  }
}

/** The file's bytes and what it was, as read; null when it can't be read (or isn't the file that was seen). */
function readFile(root: string, realRoot: string, rules: Rules, f: Found): { bytes: Uint8Array; row: Row; sure: boolean } | "gone" | "unreadable" | "big" {
  const abs = join(root, f.path);
  try {
    // (the walk saw real folders all the way; one that became a link since leads nowhere this save goes)
    const real = realpathSync(dirname(abs));
    if (!under(real, realRoot) || rules.never.some((n) => under(real, n)) || settings(real, rules.homes)) return "unreadable";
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
        return { bytes: bytes.subarray(0, n), row: { size: n, mtime: Math.floor(a.mtimeMs), ctime: a.ctimeMs, ino: a.ino, mode: a.mode & 0o7777 }, sure: still && a.ctimeMs < start - UNSURE_MS };
      } finally { closeSync(fd); }
    }
  } catch (e) { const c = (e as NodeJS.ErrnoException).code; return c === "ENOENT" || c === "ENOTDIR" ? "gone" : "unreadable"; }
}

export async function save(job: SaveJob, o: SaveOptions): Promise<Saved> {
  const { store } = o, stepBytes = o.step?.bytes ?? STEP_BYTES, now = o.now ?? Date.now;
  // ---- what's there: the folder first (it costs nothing when it's gone)
  let realRoot: string;
  try { realRoot = realpathSync(job.folder); if (!statSync(realRoot).isDirectory()) throw 0; } catch { throw new SaveError("gone", "the folder isn't there"); }
  // (its name may lead elsewhere than when it was chosen)
  if (settings(realRoot, job.rules.homes) || job.rules.never.some((n) => under(realRoot, n))) throw new SaveError("gone", "that folder is never saved");
  const found: Found[] = [];
  const folders: string[] = [];
  const w = await walk(realRoot, job.rules, { file: (f) => found.push(f), folder: (d) => { if (folders.length <= FOLDERS_TOLD) folders.push(d); } });
  if (w.stopped) throw new SaveError("many", "the folder has too many files");

  mkdirSync(job.state, { recursive: true, mode: 0o700 });
  const db = openList(join(job.state, "saved.sqlite")), cache = new Cache(join(job.state, "cache"));
  try {
    const { repo, key } = await openRepo(store, o.core, job.password, job.state);
    const read = await store.get("HEAD");
    let head = read ? parseHead(read.body) : null, etag = read?.etag ?? null;
    if (head && head.host !== job.host) throw new SaveError("other-host", "another host saves there");
    const staged = new Map<string, Uint8Array>();
    const fetch = async (k: string) => {
      const kept = staged.get(k) ?? cache.get(k);
      if (kept) return kept;
      const r = await store.get(`repo/${k}`);
      if (!r) throw Object.assign(new Error("not there"), { status: 404 });
      cache.put(k, r.body);
      return r.body;
    };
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
            if (n.type === "dir") dirs.push(p); else rows.push([p, { size: n.size, mtime: n.mtime_ms, ctime: 0, ino: 0, mode: n.mode }]);
          }
        }
      }
      db.transaction(() => { db.exec("DELETE FROM files; DELETE FROM head"); for (const [p, r] of rows) put.run(p, r.size, r.mtime, r.ctime, r.ino, r.mode); if (head) at.run(head.snapshot); })();
    }
    const saved = new Map<string, Row>((db.query("SELECT * FROM files").all() as (Row & { path: string })[]).map((r) => [r.path, r]));

    // ---- what to do
    if (saved.size && !found.length && !w.unknown.length && !w.big.length && !job.emptied) throw new SaveError("empty", "the folder is empty now");
    const here = new Set(found.map((f) => f.path));
    /** the folders a path is in */
    const above = (p: string) => { const out: string[] = []; for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) out.push(p.slice(0, i)); return out; };
    // (where something couldn't be read, what isn't seen may still be there; but not inside what's a file now, or as a
    //  file where there's a folder now)
    const dirs = new Set(w.unknown.length ? found.flatMap((f) => above(f.path)) : []);
    const kept = (p: string) => w.unknown.some((d) => !d || p.startsWith(d + "/")) && !dirs.has(p) && !above(p).some((d) => here.has(d));
    // (a file that's too big now keeps the version that was saved)
    const big = new Set(w.big);
    const gone = [...saved.keys()].filter((p) => !here.has(p) && !big.has(p) && !kept(p));
    const change: Found[] = [];
    let ofBytes = 0;
    for (const f of found) {
      const r = saved.get(f.path);
      if (r && SAME(r, f)) continue;
      change.push(f); ofBytes += f.size;
    }
    // (a file where a folder was, or a folder where a file was: what's in its way goes in the same step as it comes, and
    //  they come last, since what was there may be what's new elsewhere)
    const goes = new Set(gone), news = new Set(change.map((f) => f.path)), inside = new Map<string, string[]>();
    for (const p of gone) for (const d of above(p)) if (news.has(d)) { const l = inside.get(d); if (l) l.push(p); else inside.set(d, [p]); }
    const inWay = (p: string) => [...(inside.get(p) ?? []), ...above(p)].filter((x) => goes.has(x));
    const last = gone.length ? change.filter((f) => inWay(f.path).length) : [], late = new Set(last);
    const order = last.length ? [...change.filter((f) => !late.has(f)), ...last] : change;

    // (each step writes the lists of the folders it's in again: with very many small files, at most ten or so of them)
    const stepFiles = o.step?.files ?? Math.max(STEP_FILES, Math.ceil(change.length / 10));
    let again = false, steps = 0, doneFiles = 0, doneBytes = 0;
    const tell = () => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: change.length, ofBytes });
    tell();

    /** HEAD moved to these, from the version this save goes on from */
    const moveHead = async (snapshot: string, index: string[]) => {
      const h: Head = { snapshot, generation: (head?.generation ?? 0) + 1, host: job.host, time: Math.floor(now() / 1000), index };
      let e: string | null = null, x: unknown = new SaveError("moved", "something else saved there meanwhile");
      try { e = await store.swap("HEAD", enc.encode(JSON.stringify(h)), etag); } catch (y) { x = y; }
      if (e === null) {
        // (no answer, or one to its second try: it may have moved, to this)
        const r = await store.get("HEAD").catch(() => null), n = r && parseHead(r.body);
        if (!n || n.snapshot !== h.snapshot || n.generation !== h.generation || n.host !== h.host || n.index.join() !== h.index.join()) throw x;
        e = r!.etag;
      }
      head = h; etag = e;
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
      await moveHead(head.snapshot, merged.map((m) => m.id));
    };

    const step = async (deletes: string[], writes: { path: string; bytes: Uint8Array; row: Row; sure: boolean }[]) => {
      const changes: Change[] = [...deletes.map((path) => ({ path, bytes: null, mtime_ms: 0 })), ...writes.map((x) => ({ path: x.path, bytes: x.bytes, mtime_ms: x.row.mtime, mode: x.row.mode }))];
      const s = await trusted(() => repo.edit(base, changes, fetch, { device: job.host, time_ms: now() }));
      staged.clear();
      for (const b of s.objects) staged.set(b.key, b.bytes);
      const next = await repo.snapshot(s.snapshot, fetch);
      if (!base || next.tree !== base.tree) {
        for (const role of ["data", "index", "snapshot"]) for (const b of s.objects) if (b.role === role) await store.create(`repo/${b.key}`, b.bytes);
        // (the last data object has this step's trees, which the next one reads)
        const trees = s.objects.filter((b) => b.role === "data").at(-1);
        for (const b of s.objects) if (b.role !== "data" || b === trees) cache.put(b.key, b.bytes);
        await moveHead(s.snapshot, s.index);
        base = next;
        steps++;
      } else if (head) await repo.loadIndex(head.index, fetch);
      staged.clear();
      db.transaction(() => {
        for (const p of deletes) del.run(p);
        // (one that can't be trusted has no inode's number: it differs next time)
        for (const x of writes) put.run(x.path, x.row.size, x.row.mtime, x.sure ? x.row.ctime : -1, x.row.ino, x.row.mode);
        at.run(head!.snapshot);
      })();
      for (const x of writes) if (!x.sure) again = true;
      doneFiles += writes.length; doneBytes += writes.reduce((n, x) => n + x.bytes.length, 0);
      tell();
      await fewer();
      if (head) at.run(head.snapshot);
      cache.trim(o.step?.cache);
    };

    let part: { path: string; bytes: Uint8Array; row: Row; sure: boolean }[] = [], away: string[] = [], size = 0;
    for (const f of order) {
      if (part.length && (size + f.size > stepBytes || part.length >= stepFiles)) { await step(away, part); part = []; away = []; size = 0; }
      const r = readFile(realRoot, realRoot, job.rules, f);
      if (typeof r === "string") {
        if (r === "unreadable") { w.left.unreadable++; if (w.left.names.length < 20) w.left.names.push({ path: f.path, why: "unreadable" }); } else again = true;
        continue;
      }
      part.push({ path: f.path, ...r }); size += r.bytes.length;
      if (late.has(f)) for (const p of inWay(f.path)) { goes.delete(p); away.push(p); }
    }
    for (const rest = [...goes]; part.length || rest.length; part = [], away = []) await step([...away, ...rest.splice(0, STEP_FILES * 5)], part);
    // (an empty folder is saved as one)
    if (!head) await step([], []);
    const sum = db.query("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM files").get() as { n: number; b: number };
    return { snapshot: head!.snapshot, generation: head!.generation, time: now(), files: sum.n, bytes: sum.b, left: w.left, again, folders: folders.length > FOLDERS_TOLD ? null : folders, steps };
  } finally { try { cache.trim(); } catch {} db.close(); }
}
