// A saved copy put back into a folder (host/docs/drive.md, "Putting it back"), in the saving process (saver.ts): on the
// host that saved it, or another the person gives it to. Nothing that's there is ever replaced: a file of the same size,
// time and bytes is taken as put back already, so one that was stopped goes on where it was; any other is left as it is
// and counted. Each file is written beside its place under a private name and moved there whole.
//   What fails for one file alone (a folder that can't be written, something in its place) leaves that one out, counted as
// missing. What fails for the disk (no room, no inodes, a quota, an error of its own, read only) ends it, and says so. And
// it's over only once the folders are on the disk too: a power cut after that takes no name back.
//   What the copy says is a path is checked as any stranger's is: names only, in real folders under the one chosen,
// through no link (a save goes through none either, so what was put behind one would count as gone from the folder). And
// nothing is written among a home folder's own settings (settings.ts), which programs start from and trust: they
// aren't saved from a home folder either (walk.ts).
import { randomBytes } from "node:crypto";
import { closeSync, constants, fchmodSync, fsyncSync, futimesSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statfsSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { partsOf, type Core } from "../../../web/workspace/cloud-core.ts";
import { FsError, moveNoReplace, realish, under } from "../files/place.ts";
import type { VolumeStore } from "./s3.ts";
import { parseHead, SaveError } from "./save.ts";
import { settings } from "./settings.ts";
import { FILE_MAX, FILES_MAX } from "./walk.ts";

/** Packs kept in memory: a folder's files are mostly in the same few. */
const CACHE_MAX = 64 << 20, DEPTH_MAX = 200, NAMED = 20;
const HEX = /^[0-9a-f]{64}$/;

export type RestoreJob = {
  folder: string; password: string;
  /** folders never written in, by their real paths: the host's own */
  never: string[];
  /** the person's home folder, by its real path (more than one where the system and the environment say different ones) */
  homes: string[];
  /** the newest version known of, by HEAD's number and by the time inside it (HEAD's own is only the site's word): an
   *  older one isn't put back as the last */
  generation: number; at?: number;
};
export type Restored = { files: number; bytes: number; /** there already, as saved */ had: number; /** left as they were: another file of the name is there, or it couldn't be written */ kept: number; names: string[]; /** of those, the ones of which there's no file at all under their name: nothing, or a folder or a link */ missing: number; /** left out: a home folder's settings, and the first of them */ settings: number; setting?: string; /** when the copy was saved, ms */ saved: number };
export type RestoreOptions = { store: VolumeStore; core: Core; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number }) => void; /** tests only: before each thing done to the disk; it may throw, as the disk would */ disk?: (what: "folder" | "file" | "name" | "sync", path: string) => void; /** tests only: what the disk says it has */ free?: () => { bavail: number; bsize: number; files: number; ffree: number } };

/** Whether a name in the copy may be one in a folder here. */
export const plainName = (n: unknown): n is string => typeof n === "string" && n !== "" && n !== "." && n !== ".." && !/[/\u0000]/.test(n) && !(process.platform === "win32" && /[\\:]/.test(n)) && Buffer.byteLength(n) <= 255;

/** The disk's own failures, and this process's files: the next file would meet the same. */
const NO_ROOM = ["ENOSPC", "EDQUOT"], ENDS = [...NO_ROOM, "EIO", "EROFS", "EMFILE", "ENFILE"];
const codeOf = (e: unknown) => String((e as { code?: unknown }).code ?? (e as { cause?: { code?: unknown } }).cause?.code ?? "");
const noRoom = () => new SaveError("room", "there isn't enough room on the disk");
/** Thrown on, if it's one of those. */
const ends = (e: unknown) => { const c = codeOf(e); if (NO_ROOM.includes(c)) throw noRoom(); if (ENDS.includes(c)) throw Object.assign(new Error(c), { code: c }); };
/** A folder's names, on the disk (some file systems, and Windows, have no such call for a folder). */
const settled = (dir: string, disk: RestoreOptions["disk"]) => { try { disk?.("sync", dir); const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } } catch (e) { ends(e); } };

/** the folder a path of the copy is in ("" its top) */
const up = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

export async function restore(job: RestoreJob, o: RestoreOptions): Promise<Restored> {
  const { store } = o;
  const read = await store.get("HEAD");
  if (!read) throw new SaveError("broken", "there's no saved copy there");
  const head = parseHead(read.body);
  if (head.generation < job.generation) throw new SaveError("broken", "the site has an older copy than the last one saved");
  const config = await store.get("repo/config");
  let repo = null;
  for (const n of config ? (await store.names("repo/keys/")).filter((x) => HEX.test(x)).slice(0, 20) : []) {
    const k = await store.get(`repo/keys/${n}`);
    if (!k) continue;
    try { repo = await o.core.open(config!.body, k.body, job.password); break; } catch (e) { if ((e as { kind?: string }).kind !== "BadKey") throw e; }
  }
  if (!repo) throw new SaveError("password", "the saved copy was made with another password");
  const packs = new Map<string, Uint8Array>();
  let held = 0;
  const fetch = partsOf(async (k: string) => {
    const had = packs.get(k);
    if (had) { packs.delete(k); packs.set(k, had); return had; }
    const r = await store.get(`repo/${k}`);
    if (!r) throw Object.assign(new Error("not there"), { status: 404 });
    packs.set(k, r.body); held += r.body.length;
    for (const [x, y] of packs) { if (held <= CACHE_MAX || x === k) break; packs.delete(x); held -= y.length; }
    return r.body;
  });
  await repo.loadIndex(head.index, fetch);
  const snap = await repo.snapshot(head.snapshot, fetch);
  if (job.at !== undefined && snap.time_ms < job.at) throw new SaveError("broken", "the site has an older copy than the last one saved");

  // ---- what there is, all of it known before the first byte is written
  type File = { path: string; size: number; mtime: number; mode: number };
  const files: File[] = [], folders: string[] = [], others: string[] = [], dirs = [""];
  let ofBytes = 0;
  while (dirs.length) {
    const d = dirs.pop()!;
    for (const n of await repo.list(snap, d, fetch)) {
      if (!plainName(n.name)) throw new SaveError("broken", "the saved copy has a name that can't be a file's");
      const path = d ? `${d}/${n.name}` : n.name;
      if (n.type === "dir") { if (path.split("/").length > DEPTH_MAX) throw new SaveError("broken", "the saved copy is too deep"); folders.push(path); dirs.push(path); }
      else if (n.type === "file") { files.push({ path, size: n.size, mtime: n.mtime_ms, mode: n.mode & 0o777 }); ofBytes += n.size; }
      else others.push(path);
    }
    if (files.length + folders.length > FILES_MAX * 2) throw new SaveError("many", "the saved copy has too many files");
  }

  const own = (real: string) => settings(real, job.homes);
  if (own(realish(job.folder))) throw new SaveError("gone", "that's among a home folder's settings");
  let made: string | undefined;
  try { made = mkdirSync(job.folder, { recursive: true }); } catch (e) { ends(e); throw e; }
  const root = realpathSync(job.folder);
  const refused = (real: string) => !under(real, root) || job.never.some((n) => under(real, n));
  if (refused(root)) throw new SaveError("gone", "that's the host's own folder");
  const out: Restored = { files: 0, bytes: 0, had: 0, kept: 0, names: [], missing: 0, settings: 0, saved: snap.time_ms };
  const left = (p: string) => { out.kept++; if (out.names.length < NAMED) out.names.push(p); };
  // (by where it would be: a folder on the way that's a link is looked at below, by where it leads)
  const wanted = files.filter((f) => { const no = own(join(root, f.path)); if (no) { out.settings++; out.setting ??= f.path; } return !no; });
  /** whether a folder of the copy is a real one here, and no file or link in its place */
  let ways = new Map<string, boolean>();
  const way = (rel: string): boolean => {
    if (!rel) return true;
    let is = ways.get(rel);
    if (is === undefined) {
      try { is = way(up(rel)) && lstatSync(join(root, rel)).isDirectory(); } catch { is = false; }
      ways.set(rel, is);
    }
    return is;
  };
  /** What's there under a file's name: nothing (null), a file of the same size and time, another, or no file at all but
   *  something else, which no save takes for one. */
  const there = (f: File): "like" | "other" | "no file" | null => {
    if (!way(up(f.path))) return null;
    try { const s = lstatSync(join(root, f.path)); return !s.isFile() ? "no file" : s.size === f.size && Math.floor(s.mtimeMs) === f.mtime ? "like" : "other"; } catch { return null; }
  };
  /** left as it is; missing, unless there's a file of the name by now */
  const leave = (f: File) => {
    left(f.path);
    ways = new Map();
    if (!["like", "other"].includes(there(f) ?? "")) out.missing++;
  };
  /** not here, and no file: an empty folder, or something else than either */
  const lacks = (p: string) => { left(p); out.missing++; };
  // (a host saves files alone: anything else in a copy is said, and never taken as put back)
  for (const p of others) lacks(p);
  const like: File[] = [], todo: File[] = [];
  for (const f of wanted) { const t = there(f); if (t === null) todo.push(f); else if (t === "like") like.push(f); else leave(f); }
  const need = todo.reduce((n, f) => n + f.size, 0);
  // (its inodes as well, where the file system has a number of them)
  const names = todo.length + folders.filter((d) => !way(d) && !own(join(root, d))).length;
  try { const s = o.free?.() ?? statfsSync(root); if (s.bavail * s.bsize < need || (s.files > 0 && s.ffree >= 0 && s.ffree < names)) throw noRoom(); } catch (e) { if (e instanceof SaveError) throw e; }

  const looks = like.reduce((n, f) => n + f.size, 0);
  let doneFiles = files.length - todo.length - like.length, doneBytes = ofBytes - need - looks;
  const tell = () => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: files.length, ofBytes });
  tell();
  // (the same size and time says little: its bytes are compared, by what the copy says of them, with none of it fetched)
  for (const f of like) {
    let b: Uint8Array | null = null;
    if (f.size <= FILE_MAX) try {
      const fd = openSync(join(root, f.path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try { b = readFileSync(fd); } finally { closeSync(fd); }
    } catch {}
    if (b && (await repo.holds(snap, f.path, b, fetch))) out.had++; else leave(f);
    doneFiles++; doneBytes += f.size;
    tell();
  }
  /** a folder of the copy, made if it isn't there: its real path, or null where a link or a file is in the way */
  const known = new Map<string, string | null>();
  const folder = (rel: string): string | null => {
    if (known.has(rel)) return known.get(rel)!;
    let real: string | null = root;
    if (rel) {
      const at = folder(up(rel));
      real = null;
      if (at) {
        const p = join(at, rel.slice(rel.lastIndexOf("/") + 1));
        // (a link isn't gone through, wherever it leads)
        if (!own(p)) try { o.disk?.("folder", p); mkdirSync(p); } catch (e) { ends(e); }
        try { if (!own(p) && lstatSync(p).isDirectory()) { const r = realpathSync(p); if (!refused(r) && !own(r)) real = r; } } catch {}
      }
    }
    known.set(rel, real);
    return real;
  };
  const holding = new Set(files.map((f) => up(f.path))), above = new Set(folders.map(up));
  for (const d of folders) if (!folder(d) && !holding.has(d) && !above.has(d) && !own(join(root, d))) lacks(d);
  for (const f of todo) {
    const dir = folder(up(f.path));
    // (bigger than any that's saved: nothing a host wrote)
    const bytes = f.size > FILE_MAX ? null : await repo.read(snap, f.path, fetch);
    const tmp = dir && join(dir, `.sb-${randomBytes(6).toString("hex")}.restoring`);
    let fd = -1;
    try {
      // (still the very folder it was: no link in its place, or in that of one on the way)
      if (!bytes || !tmp || !dir || realpathSync(dir) !== dir || own(join(dir, f.path.slice(f.path.lastIndexOf("/") + 1)))) throw new FsError("not a folder here");
      o.disk?.("file", f.path);
      fd = openSync(tmp, "wx", 0o600);
      for (let n = 0; n < bytes.length; ) n += writeSync(fd, bytes, n);
      // (setuid and the like aren't put back. Half a millisecond more: a time that isn't a whole number in binary would
      //  else read back as the millisecond before)
      fchmodSync(fd, f.mode); futimesSync(fd, (f.mtime + 0.5) / 1000, (f.mtime + 0.5) / 1000); fsyncSync(fd);
      { const it = fd; fd = -1; closeSync(it); }
      moveNoReplace(tmp, join(dir, f.path.slice(f.path.lastIndexOf("/") + 1)), () => o.disk?.("name", f.path));
      out.files++; out.bytes += bytes.length;
    } catch (e) {
      if (fd >= 0) closeSync(fd);
      if (tmp) try { rmSync(tmp, { force: true }); } catch {}
      ends(e);
      leave(f);
    }
    doneFiles++; doneBytes += f.size;
    tell();
  }
  // (those a run before this one wrote in as well: it may have been stopped before it came to this)
  for (const d of new Set([...known.values(), root])) if (d) settled(d, o.disk);
  if (made) for (let d = job.folder; d.length >= made.length; d = dirname(d)) settled(dirname(d), o.disk);
  return out;
}
