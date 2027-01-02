// A saved copy put back into a folder (host/docs/drive.md, "Putting it back"), in the saving process (saver.ts): on the
// host that saved it, or another the person gives it to. Nothing that's there is ever replaced: a file of the same size,
// time and bytes is taken as put back already, so one that was stopped goes on where it was; any other is left as it is
// and counted. Each file is written beside its place under a private name, a few of them at a time, and moved there whole
// once it's on the disk. The work for a file is the same however many are in its folder.
//   A file over FILE_MAX comes a part at a time, into a private name that a file at that place has again another time:
// what a run before this one brought, also of another version, is read, each piece compared with its hash, and only the rest is fetched. Once it's on
// the disk the whole of it is read from there and compared again, before it gets its name.
//   What fails for one file alone (a folder that can't be written, something in its place) leaves that one out, counted as
// missing. What fails for the disk (no room, no inodes, a quota, an error of its own, read only) ends it, and says so. And
// it's over only once the folders are on the disk too: a power cut after that takes no name back.
//   What the copy says is a path is checked as any stranger's is: names only, in real folders under the one chosen,
// through no link (a save goes through none either, so what was put behind one would count as gone from the folder). And
// nothing is written among a home folder's own settings (settings.ts), which programs start from and trust: they
// aren't saved from a home folder either (walk.ts).
import { createHash, randomBytes } from "node:crypto";
import { accessSync, chmodSync, closeSync, constants, fchmodSync, fstatSync, fsync, fsyncSync, ftruncateSync, futimesSync, lstatSync, lutimesSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, symlinkSync, readSync, realpathSync, rmSync, statfsSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { sizeText } from "../../../web/workspace/size-text.ts";
import { partsOf, type Core } from "../../../web/workspace/cloud-core.ts";
import { diskFailure, FsError, moveNoReplace, realish, settleFolder, under } from "../files/place.ts";
import { openAbout } from "./about.ts";
import { treeBack } from "./away-tree.ts";
import { PIECE } from "./large.ts";
import type { VolumeStore } from "./s3.ts";
import { openWith, parseHead, SaveError } from "./save.ts";
import { nothingIn, settings } from "./settings.ts";
import { FILE_MAX, FILES_MAX, WHOLE_MAX } from "./walk.ts";

/** Packs kept in memory: a folder's files are mostly in the same few. */
const CACHE_MAX = 64 << 20, DEPTH_MAX = 200, NAMED = 20;
/** So many packs are on their way at once, each before its files' turn comes; which those are is looked up after so many bytes of files,
 *  or so many files, and no further ahead than so many bytes. (To look it up takes as long as finding a file does.) */
const PACKS_AHEAD = 4, LOOK_EACH = 1 << 20, LOOK_FILES = 500, LOOK_MOST = 4 * CACHE_MAX;
/** So many files are written out to the disk at once: it has them in a third of the time it takes one after the other. */
const AT_ONCE = 8;
/** A large file's pieces are fetched, or read, so many at once. */
const PIECES = 16;

export type RestoreJob = {
  folder: string; password: string;
  /** folders never written in, by their real paths: the host's own */
  never: string[];
  /** the person's home folder, by its real path (more than one where the system and the environment say different ones) */
  homes: string[];
  /** the newest version known of. By the time inside it, whatever the number is, where that's known; `names`: the versions of that very time
   *  that were seen, where they are known. By HEAD's number (`generation`) only for one whose time nobody knows: HEAD is the site's word.
   *  An older one isn't put back as the last */
  generation: number; at?: number; names?: string[];
  /** the person says so of this one version, by its name: it's put back though it's older, in a folder with nothing in it */
  older?: string;
  /** a folder that was put away, brought back (away.ts): the version it has to be, into a folder that's new or empty, or (`goOn`) one that
   *  this very bringing back had begun to fill */
  whole?: { version: string; goOn?: boolean;
    /** where it goes once it's whole: `folder` lies beside that, and is made here, and no other. What may not be written is told by this place */ at?: string;
    /** so many bytes stay free on the disk, whatever was free before */ leaves?: number;
    /** nothing but its git worktrees: it's at its place, and their repositories have them again (away-tree.ts) */ trees?: boolean };
  /** these files of it alone, and the folders they're in (away-sample.ts) */
  only?: string[];
};
/** `clash`: names that are one on this disk ("A" and "a"), each with the other: nothing was written */
export class Clash extends SaveError { constructor(readonly clash: [string, string][], readonly total: number) { super("names", "some of its names are the same on this disk"); } }
/** How the disk under `dir` takes names: whether a capital, or an accent written in two ways, makes another. */
function namesOf(dir: string): (n: string) => string {
  const at = join(dir, `.sb-${randomBytes(6).toString("hex")}.restoring`), made: string[] = [], one = (a: string, b: string) => {
    const p = at + a; writeFileSync(p, "", { flag: "wx" }); made.push(p);
    try { lstatSync(at + b); return true; } catch { return false; }
  };
  try {
    const caps = one("a", "A"), accents = one("\u00e9", "e\u0301");
    return (n) => { const x = accents ? n.normalize("NFD") : n; return caps ? x.toUpperCase().toLowerCase() : x; };
  } finally { for (const p of made) rmSync(p, { force: true }); }
}
export type Restored = { /** it isn't at its place yet (`whole.at`): the worktrees whose repositories may have to be told once it is, and where those keep them */ treesAt?: { path: string; at: string }[]; /** git worktrees in it: their repositories had forgotten them and have them again; or have nothing of them */ trees?: { made: string[]; without: string[] }; /** links that were made (a folder that was put away) */ links?: number; /** of all below: put beside a file that's empty now, and the first one's name */ beside?: number; besideAs?: string; files: number; bytes: number; /** there already, as saved */ had: number; /** left as they were: another file of the name is there, or it couldn't be written */ kept: number; names: string[]; /** of those, the ones of which there's no file at all under their name: nothing, or a folder or a link */ missing: number; /** left out: a home folder's settings, and the first of them */ settings: number; setting?: string; /** the copy may not have all the folders with nothing in them: a program that didn't save them, or no room */ bare?: true; /** its last save isn't over: files may be missing */ unfinished?: true; /** repositories the copy has without folders they need, which were made (`mended`); and those that aren't complete in it, left as they are, the first of them */ mended?: number; partial?: number; part?: string; /** when the copy was saved, ms */ saved: number };
export type RestoreOptions = { store: VolumeStore; core: Core; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number; large?: { path: string; size: number; done: number } }) => void; /** tests only: a file is large over so many bytes */ over?: number; /** tests only: the most files, in place of FILES_MAX */ max?: number; /** tests only: so many bytes of packs are kept, not CACHE_MAX */ cache?: number; /** tests only: before each thing done to the disk; it may throw, as the disk would */ disk?: (what: "look" | "read" | "folder" | "file" | "bytes" | "probe" | "name" | "sync" | "link" | "again", path: string, bytes?: Uint8Array) => void; /** tests only: how the disk takes names */ as?: (n: string) => string; /** tests only: what the disk says it has, each time it's asked */ free?: () => { bavail: number; bsize: number; files: number; ffree: number } };

/** Whether a name in the copy may be one in a folder here. */
export const plainName = (n: unknown): n is string => typeof n === "string" && n !== "" && n !== "." && n !== ".." && !/[/\u0000]/.test(n) && !(process.platform === "win32" && /[\\:]/.test(n)) && Buffer.byteLength(n) <= 255;

/** After how many bytes of a large file the disk's room is looked at again; before each other file it is too. */
const ROOM_EACH = 32 << 20;
/** Free on the disk at the end, bytes: this many are left for the person, or a tenth of what was free at the start where that's less. */
const LEAVES = 1 << 30;
const noRoom = (leaves?: number) => new SaveError("room", leaves === undefined ? "there isn't enough room on the disk, up to 1 GB of which stays free" : `there isn't enough room on the disk: ${sizeText(leaves)} of it have to stay free`);
/** Thrown on, if it's the disk that failed. */
const ends = (e: unknown) => { const c = diskFailure(e); if (c === "ENOSPC" || c === "EDQUOT") throw noRoom(); if (c) throw Object.assign(new Error(c), { code: c }); };

/** The copy isn't the newest that's known of: which one it is, and its own time where that was read. */
export class OlderCopy extends SaveError {
  constructor(readonly snapshot: string, readonly time?: number) { super("older", "the site has an older copy than the last one saved, or another one"); }
}

/** the folder a path of the copy is in ("" its top) */
const up = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

/** What went wrong isn't about this file's place on the disk */
class Line extends Error { constructor(readonly why: unknown) { super("the saved copy"); } }
/** Where a large file is until it's whole. (By its place alone: what's there of an older version of it is of use too) */
const partName = (f: { path: string }) => `.sb-${createHash("sha256").update(f.path).digest("hex").slice(0, 12)}.restoring`;
const PART = /^\.sb-[0-9a-f]{12}\.restoring$/, PROBE = /^\.sb-[0-9a-f]{12}\.probe$/;
/** Which of these pieces aren't in the file as they should be: read a part at a time. */
async function wrong(fd: number, l: { id: string; bytes: number }[], tell?: (done: number) => void): Promise<number[]> {
  const out: number[] = [], b = new Uint8Array(PIECE);
  for (let i = 0; i < l.length; i++) {
    let n = 0;
    while (n < l[i].bytes) { const r = readSync(fd, b, n, l[i].bytes - n, i * PIECE + n); if (r <= 0) break; n += r; }
    if (n !== l[i].bytes || createHash("sha256").update(b.subarray(0, n)).digest("hex") !== l[i].id) out.push(i);
    if (i % PIECES === PIECES - 1) { tell?.(i * PIECE + n); await new Promise<void>((r) => setImmediate(r)); }
  }
  return out;
}

export async function restore(job: RestoreJob, o: RestoreOptions): Promise<Restored> {
  const { store } = o;
  const read = await store.get("HEAD");
  if (!read) throw new SaveError("broken", "there's no saved copy there");
  const head = parseHead(read.body);
  if (job.older !== undefined) {
    if (head.snapshot !== job.older) throw new SaveError("moved", "that copy isn't the one in Cloud any more");
    if (!nothingIn(job.folder)) throw new SaveError("gone", "an older copy is put back only into a new or an empty folder");
  } else if (head.generation < job.generation) throw new OlderCopy(head.snapshot);
  const config = await store.get("repo/config");
  if (!config) throw new SaveError("broken", "the saved copy has no configuration");
  const { repo } = await openWith(store, o.core, config.body, job.password), big = repo.parts, large = o.over ?? FILE_MAX, room = o.cache ?? CACHE_MAX;
  const packs = new Map<string, Uint8Array>();
  let held = 0;
  /** what's done before the line is asked for more, which may take long */
  let first = async () => {};
  /** …and what that failed with: it's told of whoever asked for the pack */
  let broke: { e: unknown } | null = null;
  /** packs that were asked for before their turn: how long the index says they are, and what came of it (never a rejection) */
  const coming = new Map<string, { bytes: number; got: Promise<{ body?: Uint8Array | null; e?: unknown }> }>();
  let onWay = 0;
  /** those that the last file read was in; and whether one is needed for what comes next, as far as was looked */
  let used = new Set<string>(), needed: (k: string) => boolean = () => false;
  const drops = (k: string) => { held -= packs.get(k)!.length; packs.delete(k); };
  const keep = (k: string, body: Uint8Array) => {
    packs.set(k, body); held += body.length;
    for (const x of [...packs.keys()]) { if (held + onWay <= room) break; if (x !== k) drops(x); }
  };
  const fetch = partsOf(async (k: string) => {
    used.add(k);
    const had = packs.get(k);
    if (had) { packs.delete(k); packs.set(k, had); return had; }
    try { await first(); } catch (e) { broke = { e }; throw e; }
    // (it may have come while the disk was asked)
    const is = packs.get(k) ? { body: packs.get(k) } : await (coming.get(k)?.got ?? store.get(`repo/${k}`));
    if (is && "e" in is) throw is.e;
    if (!is?.body) throw Object.assign(new Error("not there"), { status: 404 });
    if (!packs.has(k)) keep(k, is.body);
    return is.body;
  });
  /** A pack asked for before its turn. False: not now, as there's no room for it, or the line isn't fast enough for one more. What's kept and
   *  what's on its way are never more than `room` together by this, and nothing goes for it that is still needed. */
  const early = (p: { id: string; bytes: number }): boolean => {
    const k = `data/${p.id.slice(0, 2)}/${p.id}`;
    if (packs.has(k) || coming.has(k)) return true;
    if (coming.size >= PACKS_AHEAD || !store.besideIn?.(onWay, p.bytes)) return false;
    // (the largest go first: the small ones, folders mostly, make no room and would each be asked for again)
    const old = [...packs.keys()].filter((x) => !used.has(x) && !needed(x)).sort((a, b) => packs.get(b)!.length - packs.get(a)!.length);
    if (held + onWay + p.bytes - old.reduce((n, x) => n + packs.get(x)!.length, 0) > room) return false;
    for (const x of old) { if (held + onWay + p.bytes <= room) break; drops(x); }
    onWay += p.bytes;
    const got = store.get(`repo/${k}`).then((r) => ({ body: r?.body ?? null }), (e: unknown) => ({ e })).then((r) => {
      coming.delete(k); onWay -= p.bytes;
      if ("body" in r && r.body) keep(k, r.body);
      return r;
    });
    coming.set(k, { bytes: p.bytes, got });
    return true;
  };
  await repo.loadIndex(head.index, fetch);
  const snap = await repo.snapshot(head.snapshot, fetch);
  if (job.older === undefined && job.at !== undefined && (snap.time_ms < job.at || (snap.time_ms === job.at && job.names?.length && !job.names.includes(head.snapshot)))) throw new OlderCopy(head.snapshot, snap.time_ms);

  // ---- what there is, all of it known before the first byte is written
  /** (`of`: what the copy calls it, where it's put beside its place: `path` is the name it gets here) */
  type File = { path: string; size: number; mtime: number; mode: number; of?: string };
  const said = (f: File) => f.of ?? f.path;
  if (job.whole && head.snapshot !== job.whole.version) throw new SaveError("broken", "the saved copy isn't the version that was put away");
  if (job.whole && !snap.whole) throw new SaveError("broken", "that isn't the copy of a folder that was put away");
  const aboutIt = async () => (job.whole && head.about !== undefined ? openAbout(job.password, { host: head.host, snapshot: head.snapshot }, head.about) : null);
  /** Only at the place that it was saved from, as they look for it nowhere else */
  const treesOf = async (root: string): Promise<Restored["trees"]> => {
    const about = await aboutIt();
    if (!about?.trees || realish(about.folder) !== root) return;
    const trees = { made: [] as string[], without: [] as string[] };
    for (const [i, { path }] of about.trees.of.entries()) {
      // (the disk there may say no, or the copy may lack that small version: the folder is back all the same)
      const is = await treeBack(root, about.trees, i, repo, fetch).catch((e) => { if (typeof (e as NodeJS.ErrnoException)?.syscall === "string" || (e as { status?: unknown })?.status === 404) return "without" as const; throw e; });
      if (is !== "there") trees[is].push(path);
    }
    return trees.made.length || trees.without.length ? trees : undefined;
  };
  if (job.whole?.trees) return { files: 0, bytes: 0, had: 0, kept: 0, names: [], missing: 0, settings: 0, saved: snap.time_ms, trees: await treesOf(realpathSync(job.folder)) };
  const files: File[] = [], folders: string[] = [], others: string[] = [], dirs = [""], links: { path: string; to: string; mtime: number }[] = [];
  /** the rights and time of each folder, where the copy has them */
  const owns = new Map<string, { mode: number; mtime: number }>(), siblings: string[][] = [];
  if (snap.whole) { const n = await repo.node!(snap, "", fetch); if (n) owns.set("", { mode: n.mode & 0o777, mtime: n.mtime_ms }); }
  let ofBytes = 0;
  while (dirs.length) {
    const d = dirs.pop()!;
    const inIt = await repo.list(snap, d, fetch);
    if (snap.whole) siblings.push(inIt.map((n) => (d ? `${d}/${n.name}` : n.name)));
    for (const n of inIt) {
      if (!plainName(n.name)) throw new SaveError("broken", "the saved copy has a name that can't be a file's");
      const path = d ? `${d}/${n.name}` : n.name;
      if (n.type === "dir") { if (path.split("/").length > DEPTH_MAX) throw new SaveError("broken", "the saved copy is too deep"); folders.push(path); dirs.push(path); if (snap.whole) owns.set(path, { mode: n.mode & 0o777, mtime: n.mtime_ms }); }
      else if (n.type === "file") { files.push({ path, size: n.size, mtime: n.mtime_ms, mode: n.mode & 0o777 }); ofBytes += n.size; }
      else if (n.type === "symlink" && snap.whole && n.target) links.push({ path, to: n.target, mtime: n.mtime_ms });
      else others.push(path);
    }
    if (files.length + folders.length > (o.max ?? (job.whole ? WHOLE_MAX : FILES_MAX)) * 2) throw new SaveError("many", "the saved copy has too many files");
  }

  if (job.only) {
    const these = new Set(job.only), ways = new Set<string>();
    for (const p of these) for (let d = up(p); d && !ways.has(d); d = up(d)) ways.add(d);
    const keep = files.filter((f) => these.has(f.path)), dirs = folders.filter((d) => ways.has(d));
    if (keep.length !== these.size) throw new SaveError("broken", "a file that was asked for isn't in the saved copy");
    files.splice(0, files.length, ...keep); folders.splice(0, folders.length, ...dirs); links.length = others.length = siblings.length = 0;
    for (const d of owns.keys()) if (d && !ways.has(d)) owns.delete(d);
    ofBytes = keep.reduce((n, f) => n + f.size, 0);
  }
  const seat = job.whole?.at === undefined ? null : realish(job.whole.at, true);
  /** where that lies in the end */
  const lastly = (real: string) => (seat !== null && under(real, root) ? join(seat, real.slice(root.length)) : real);
  let root = realish(job.folder);
  const own = (real: string) => settings(lastly(real), job.homes);
  if (own(root)) throw new SaveError("gone", "that's among a home folder's settings");
  if (job.never.some((n) => under(lastly(root), n))) throw new SaveError("gone", "that's Sagebrush's own folder");
  try { mkdirSync(job.folder, { recursive: seat === null }); } catch (e) { ends(e); if (seat === null || (e as NodeJS.ErrnoException).code !== "EEXIST" || !lstatSync(job.folder).isDirectory()) throw e; }
  root = realpathSync(job.folder);
  const refused = (real: string) => !under(real, root) || job.never.some((n) => under(real, n) || under(lastly(real), n));
  if (refused(root)) throw new SaveError("gone", "that's Sagebrush's own folder");
  if (job.whole) {
    if (!job.whole.goOn && readdirSync(root).length) throw new SaveError("taken", "that folder isn't empty");
    let as: (n: string) => string;
    try { as = o.as ?? namesOf(root); } catch (e) { ends(e); throw e; }
    const clash: [string, string][] = []; let total = 0;
    for (const l of siblings) { const had = new Map<string, string>(); for (const p of l) { const k = as(p.slice(up(p) ? up(p).length + 1 : 0)), x = had.get(k); if (x === undefined) had.set(k, p); else { total++; if (clash.length < NAMED) clash.push([x, p]); } } }
    if (total) throw new Clash(clash, total);
  }
  const out: Restored = { files: 0, bytes: 0, had: 0, kept: 0, names: [], missing: 0, settings: 0, saved: snap.time_ms };
  /** files of the copy that aren't there as they were saved */
  const notBack: string[] = others.slice();
  const left = (p: string) => { out.kept++; if (out.names.length < NAMED) out.names.push(p); };
  // (by where it would be: a folder on the way that's a link is looked at below, by where it leads)
  const wanted = files.filter((f) => { const no = own(join(root, f.path)); if (no) { notBack.push(f.path); out.settings++; out.setting ??= f.path; } return !no; });
  /** whether a folder of the copy is a real one here, and no file or link in its place */
  let ways = new Map<string, boolean>();
  const way = (rel: string): boolean => {
    if (!rel) return true;
    let is = ways.get(rel);
    if (is === undefined) {
      try { is = way(up(rel)) && lstatSync(join(root, rel)).isDirectory(); } catch (e) { ends(e); is = false; }
      ways.set(rel, is);
    }
    return is;
  };
  /** What's there under a file's name: nothing (null), a file of the same size and time, another, or no file at all but
   *  something else, which no save takes for one. */
  const there = (f: File): "like" | "other" | "no file" | null => {
    if (!way(up(f.path))) return null;
    try { o.disk?.("look", f.path); const s = lstatSync(join(root, f.path)); return !s.isFile() ? "no file" : s.size === f.size && Math.floor(s.mtimeMs) === f.mtime ? "like" : "other"; } catch (e) { ends(e); return null; }
  };
  /** left as it is; missing, unless there's a file of the name by now */
  const leave = (f: File) => {
    left(said(f));
    notBack.push(said(f));
    ways = new Map();
    if (!["like", "other"].includes(there(f) ?? "")) out.missing++;
  };
  /** not here, and no file: an empty folder, or something else than either */
  const lacks = (p: string) => { left(p); out.missing++; };
  // (a host saves files alone: anything else in a copy is said, and never taken as put back)
  for (const p of others) lacks(p);
  const like: File[] = [], todo: File[] = [];
  /** it's there now, beside its place */
  const isBeside = (f: File) => { if (f.of !== undefined) { out.beside = (out.beside ?? 0) + 1; out.besideAs ??= f.path; notBack.push(f.of); } };
  /** The file beside its place, as what's there is empty: a cut-off writing or a full disk leaves such a one, and it isn't known which of
   *  the two is meant. Under a name that nothing in the copy or here has, but the same file from a run before; or null */
  const names = new Set(files.map((f) => f.path)), empty = (f: File) => { try { return f.size > 0 && lstatSync(join(root, f.path)).size === 0; } catch (e) { ends(e); return false; } };
  const beside = (f: File): File | null => {
    const d = up(f.path), n = f.path.slice(d ? d.length + 1 : 0), dot = n.lastIndexOf("."), at = dot > 0 ? dot : n.length;
    for (let i = 1; i < 10; i++) {
      const name = `${n.slice(0, at)} (from Cloud${i > 1 ? ` ${i}` : ""})${n.slice(at)}`, g = { ...f, path: d ? `${d}/${name}` : name, of: f.path };
      if (!plainName(name)) return null;
      if (!names.has(g.path) && [null, "like"].includes(there(g))) return g;
    }
    return null;
  };
  for (let f of wanted) {
    let t = there(f);
    if (t === "other" && empty(f)) { const g = beside(f); if (g) { t = there((f = g)); } }
    if (t === null) todo.push(f); else if (t === "like") like.push(f); else leave(f);
  }
  const need = todo.reduce((n, f) => n + f.size, 0);
  // (room for what can be put there, that is: not behind a file or a link, or in a folder that can't be written. Its inodes
  //  as well, where the file system has a number of them)
  const takes = new Map<string, boolean>(), open = (rel: string): boolean => {
    let is = takes.get(rel);
    if (is === undefined) {
      const p = join(root, rel);
      try { lstatSync(p); is = way(rel) && !refused(realpathSync(p)); if (is) accessSync(p, constants.W_OK | constants.X_OK); }
      catch (e) { ends(e); is = !!rel && (e as NodeJS.ErrnoException).code === "ENOENT" && open(up(rel)); }
      takes.set(rel, is);
    }
    return is;
  };
  const fits = todo.filter((f) => (f.size <= large || big) && open(up(f.path))), inodes = fits.length + folders.filter((d) => !way(d) && open(d) && !own(join(root, d))).length;
  /** …and what a run before this one brought of a large one is there already */
  const brought = (f: File) => { if (f.size <= large) return 0; try { const s = lstatSync(join(root, up(f.path), partName(f))); return s.isFile() ? Math.min(f.size, s.blocks * 512) : 0; } catch (e) { ends(e); return 0; } };
  let free: { bavail: number; bsize: number; files: number; ffree: number } | null = null;
  try { free = o.free?.() ?? statfsSync(root); } catch (e) { ends(e); }
  /** left for the person; looked at again while it runs, which can take hours, since others write too */
  const leaves = job.whole?.leaves, spare = leaves ?? (free ? Math.min(LEAVES, Math.floor((free.bavail * free.bsize) / 10)) : 0);
  /** what a file takes there: whole blocks. (One with two names in the copy comes back as two) */
  const takesUp = (n: number) => (leaves === undefined || !free ? n : Math.ceil(n / free.bsize) * free.bsize);
  let sinceRoom = 0;
  /** (`n`: bytes that come next, of a large file or a whole one) */
  const roomFor = (n: number, whole = false) => {
    if (!whole && (sinceRoom += n) < ROOM_EACH) return;
    sinceRoom = 0;
    let f: { bavail: number; bsize: number } | null = null; try { f = o.free?.() ?? statfsSync(root); } catch (e) { ends(e); }
    if (f ? f.bavail * f.bsize < takesUp(n) + spare : leaves !== undefined) throw noRoom(leaves);
  };
  if (!free && leaves !== undefined) throw noRoom(leaves);
  if (free && (free.bavail * free.bsize < spare + fits.reduce((n, f) => n + takesUp(f.size) - brought(f), 0) + (leaves === undefined ? 0 : (inodes - fits.length) * free.bsize) || (free.files > 0 && free.ffree >= 0 && free.ffree < inodes))) throw noRoom(leaves);

  const looks = like.reduce((n, f) => n + f.size, 0);
  let doneFiles = files.length - todo.length - like.length, doneBytes = ofBytes - need - looks;
  const tell = () => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: files.length, ofBytes });
  tell();
  /** …with so many bytes of this file done */
  const tellIn = (f: File, n: number) => o.progress?.({ files: doneFiles, bytes: doneBytes + n, ofFiles: files.length, ofBytes, large: { path: f.path, size: f.size, done: n } });
  // (the same size and time says little: its bytes are compared, by what the copy says of them, with none of it fetched)
  for (const f of like) {
    let b: Uint8Array | null = null;
    // (one that the disk can't read isn't another than was saved: that isn't known)
    if (f.size > large && big) {
      let same = false;
      // (what the line or the copy fails with isn't this file's)
      const l = await big.pieces(snap, said(f), fetch);
      try {
        o.disk?.("read", f.path);
        const fd = openSync(join(root, f.path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try { same = fstatSync(fd).size === f.size && (await wrong(fd, l, (n) => tellIn(f, n))).length === 0; } finally { closeSync(fd); }
      } catch (e) { ends(e); }
      if (same) { out.had++; isBeside(f); } else leave(f);
      doneFiles++; doneBytes += f.size;
      tell();
      continue;
    }
    if (f.size <= FILE_MAX) try {
      o.disk?.("read", f.path);
      const fd = openSync(join(root, f.path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try { b = readFileSync(fd); } finally { closeSync(fd); }
    } catch (e) { ends(e); }
    if (b && (await repo.holds(snap, said(f), b, fetch))) { out.had++; isBeside(f); } else leave(f);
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
        try { if (!own(p) && lstatSync(p).isDirectory()) { const r = realpathSync(p); if (!refused(r) && !own(r)) real = r; } } catch (e) { ends(e); }
      }
    }
    known.set(rel, real);
    return real;
  };
  const holding = new Set(files.map((f) => up(f.path))), above = new Set(folders.map(up));
  for (const d of folders) if (!folder(d) && !holding.has(d) && !above.has(d) && !own(join(root, d))) lacks(d);
  /** files written beside their places, and not in them yet */
  const parts: { f: File; dir: string; tmp: string; fd: number; asked?: boolean }[] = [];
  const name = (f: File) => f.path.slice(f.path.lastIndexOf("/") + 1);
  const shut = (p: (typeof parts)[number]) => { const { fd } = p; p.fd = -1; if (fd >= 0) closeSync(fd); };
  const drop = (p: (typeof parts)[number]) => { try { shut(p); } catch {} try { rmSync(p.tmp, { force: true }); } catch {} };
  const over = (f: File) => { doneFiles++; doneBytes += f.size; tell(); };
  const failed = (f: File, e: unknown) => { ends(e); leave(f); over(f); };
  /** …in its place, now that it's on the disk. (Not through a link that's in the folder's place by now, even one that leads to
   *  where the folder went; and with another folder there it isn't found.) */
  /** (a name that the next run knows for ours: a kill may leave it) */
  const aside = (dir: string) => join(dir, `.sb-${randomBytes(6).toString("hex")}.restoring`);
  const put = (p: (typeof parts)[number]) => { shut(p); if (realpathSync(p.dir) !== p.dir) throw new FsError("not a folder here"); moveNoReplace(p.tmp, join(p.dir, name(p.f)), (step) => o.disk?.(step.startsWith("probe:") ? "probe" : "name", p.f.path), undefined, aside(p.dir)); };
  /** It ends before the last: what's written is put in its place still, or taken away. (The disk says only once that it lost
   *  something of a file: one that it's asked about already isn't asked about again.) */
  const finish = () => { for (const p of parts.splice(0)) try { if (p.asked) throw 0; fsyncSync(p.fd); put(p); } catch { drop(p); } };
  const place = async () => {
    const no = await Promise.all(parts.map((p) => new Promise<unknown>((r) => {
      p.asked = true;
      // (one alone isn't waited for among other things: whoever stops it then finds it done)
      try { o.disk?.("bytes", p.f.path); if (parts.length > 1) fsync(p.fd, r); else r(void fsyncSync(p.fd)); } catch (e) { r(e); }
    })));
    for (const e of no) {
      const p = parts.shift()!;
      try { if (e) throw e; put(p); } catch (x) { drop(p); failed(p.f, x); continue; }
      out.files++; out.bytes += p.f.size; isBeside(p.f);
      over(p.f);
    }
  };
  /** A large file, a part at a time. Throws what goes wrong; what's there of it stays for another time, unless the disk is full. */
  const piecemeal = async (f: File, dir: string) => {
    // (what the line or the copy fails with ends it all, as for any other file; what the disk fails with may be this file's alone)
    const asked = <T>(p: Promise<T>): Promise<T> => p.catch((e) => { throw new Line(e); });
    const at = () => { if (realpathSync(dir) !== dir || own(join(dir, name(f)))) throw new FsError("not a folder here"); };
    const tmp = join(dir, partName(f)), l = await asked(big!.pieces(snap, said(f), fetch));
    if (l.length !== Math.ceil(f.size / PIECE) || l.some((x, i) => x.bytes !== Math.min(PIECE, f.size - i * PIECE))) {
      // (a list that says it's another size: that file isn't brought, the others are. A folder that was put away is whole or it isn't back)
      const what = "a large file in the saved copy isn't in pieces that this computer's Sagebrush knows";
      throw job.whole ? new Line(new SaveError("broken", what)) : new FsError(what);
    }
    const packOf: ({ id: string; bytes: number } | undefined)[] = [];
    for (const x of l) packOf.push(x.pack ?? packOf.at(-1));
    at();
    o.disk?.("file", f.path);
    // (one of that name that somebody else made, a link say, isn't written in)
    let fd: number;
    try { fd = openSync(tmp, constants.O_RDWR | constants.O_CREAT | constants.O_EXCL, 0o600); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const s = lstatSync(tmp);
      if (!s.isFile() || s.nlink !== 1 || (process.getuid && s.uid !== process.getuid())) throw new FsError("something else is in its place");
      // (it had the file's own mode already, read only it may be, when it was stopped before it got its name)
      chmodSync(tmp, 0o600);
      fd = openSync(tmp, constants.O_RDWR | (constants.O_NOFOLLOW ?? 0));
    }
    const p: (typeof parts)[number] = { f, dir, tmp, fd };
    try {
      fchmodSync(fd, 0o600);
      if (fstatSync(fd).size > f.size) ftruncateSync(fd, f.size);
      let todo = await wrong(fd, l), done = f.size - todo.reduce((n, i) => n + l[i].bytes, 0);
      tellIn(f, done);
      for (let i = 0; i < todo.length; ) {
        const n = todo[i];
        let k = 1;
        while (k < PIECES && todo[i + k] === n + k) k++;
        try { roomFor(k * PIECE); } catch (e) { throw new Line(e); }
        // (the packs of these pieces and of those after them, as far as there's room for them)
        used = new Set();
        const soon = new Set(todo.slice(i, i + k).map((x) => packOf[x])), asks = new Set<unknown>();
        needed = (x) => [...soon].some((p) => !!p && x.endsWith(p.id));
        for (let j = i; j < Math.min(todo.length, i + LOOK_MOST / PIECE); j++) { const p = packOf[todo[j]]; if (!p || (!asks.has(p) && !early(p))) break; asks.add(p); soon.add(p); }
        const b = await asked(big!.part(l.slice(n, n + k).map((x) => x.id), fetch));
        o.disk?.("bytes", f.path);
        for (let w = 0; w < b.length; ) w += writeSync(fd, b, w, b.length - w, n * PIECE + w);
        i += k; done += b.length;
        tellIn(f, done);
      }
      fsyncSync(fd);
      // (as it lies on the disk now, not as it was sent)
      todo = await wrong(fd, l);
      if (todo.length || fstatSync(fd).size !== f.size) throw new FsError("the disk has it otherwise than it was written");
      fchmodSync(fd, f.mode); futimesSync(fd, (f.mtime + 0.5) / 1000, (f.mtime + 0.5) / 1000); fsyncSync(fd);
      at();
      put(p);
    } catch (e) {
      try { shut(p); } catch {}
      if (["ENOSPC", "EDQUOT"].includes(diskFailure(e) ?? "")) rmSync(tmp, { force: true });
      throw e;
    }
  };
  // ---- the packs of the files that come next, asked for while this one is read and written
  /** the next file to look up, by its place in `todo`; bytes of the files before it, and before the one that's read now */
  let next = 0, looked = 0, passed = 0, waiting: { id: string; bytes: number }[] = [];
  /** of each pack, the last file that was seen to be in it */
  const last = new Map<string, number>();
  const ahead = async (i: number) => {
    needed = (k) => (last.get(k) ?? -1) >= i;
    if (next < i) { next = i; looked = passed; waiting = []; }
    for (;;) {
      while (waiting.length) { if (!early(waiting[0])) return; waiting.shift(); }
      if (next >= todo.length || todo[next].size > large || looked - passed > LOOK_MOST || !store.besideIn?.(onWay, 1)) return;
      // (what's wrong with that file, it says when its turn comes; but the disk may have failed with files that were waiting for
      //  their place, and says so only once. What this reads itself is no use of a pack by the last file)
      const was = used; used = new Set(was);
      const l = todo[next].size > FILE_MAX ? null : await repo.packs(snap, said(todo[next]), fetch).catch(() => { if (broke) throw broke.e; return null; });
      used = was;
      for (const p of l ?? []) last.set(`data/${p.id.slice(0, 2)}/${p.id}`, next);
      waiting = l ?? [];
      const from = next, most = looked + LOOK_EACH;
      do looked += todo[next++].size; while (next < todo.length && next - from < LOOK_FILES && looked < most && todo[next].size <= large);
    }
  };
  // (also when the process is stopped, which it may be while the disk is asked)
  process.on("exit", finish);
  first = place;
  try {
    for (const [i, f] of todo.entries()) {
      if (f.size <= large) await ahead(i);
      passed += f.size;
      const dir = folder(up(f.path));
      if (dir && f.size <= large) roomFor(f.size, true);
      if (f.size > large && big) {
        // (what waits goes to its place first: this one may take hours)
        await place();
        try { if (!dir) throw new FsError("not a folder here"); await piecemeal(f, dir); out.files++; out.bytes += f.size; isBeside(f); over(f); } catch (e) { if (e instanceof Line) throw e.why; failed(f, e); }
        continue;
      }
      // (bigger than any that's saved: nothing a host wrote)
      used = new Set();
      const bytes = f.size > FILE_MAX ? null : await repo.read(snap, said(f), fetch);
      const p: (typeof parts)[number] = { f, dir: dir ?? "", tmp: join(dir ?? "", `.sb-${randomBytes(6).toString("hex")}.restoring`), fd: -1 };
      try {
        // (still the very folder it was: no link in its place, or in that of one on the way)
        if (!bytes || !dir || realpathSync(dir) !== dir || own(join(dir, name(f)))) throw new FsError("not a folder here");
        o.disk?.("file", f.path);
        p.fd = openSync(p.tmp, "wx+", 0o600);
        parts.push(p);
        for (let n = 0; n < bytes.length; ) n += writeSync(p.fd, bytes, n);
        // (it may be the only one there is: read again before it gets its name)
        if (snap.whole) { const b = Buffer.alloc(bytes.length); let n = 0; while (n < b.length) { const k = readSync(p.fd, b, n, b.length - n, n); if (k <= 0) break; n += k; } o.disk?.("again", f.path, b); if (n !== b.length || !b.equals(bytes)) throw new FsError("the disk has it otherwise than it was written"); }
        // (setuid and the like aren't put back. Half a millisecond more: a time that isn't a whole number in binary would
        //  else read back as the millisecond before)
        fchmodSync(p.fd, f.mode); futimesSync(p.fd, (f.mtime + 0.5) / 1000, (f.mtime + 0.5) / 1000);
      } catch (e) { if (p.fd >= 0) { parts.pop(); drop(p); } failed(f, e); continue; }
      if (parts.length === AT_ONCE) await place();
    }
    await place();
  } finally { process.off("exit", finish); finish(); }
  // (what was brought in part of a file that this version doesn't have, or of a small one when a run was stopped: nobody else would take
  //  it away, and it may be large. That of a large one that failed now stays for the next time)
  const later = new Set([...files, ...todo].filter((f) => f.size > large).map((f) => `${up(f.path)}/${partName(f)}`));
  ways = new Map();
  for (const rel of ["", ...folders]) try {
    const d = join(root, rel);
    if (!way(rel) || own(d) || refused(realpathSync(d))) continue;
    const all = readdirSync(d);
    for (const n of all) if (PART.test(n) && !later.has(`${rel}/${n}`) && !names.has(rel ? `${rel}/${n}` : n)) {
      const p = join(d, n), s = lstatSync(p);
      if (!s.isFile() || (process.getuid && s.uid !== process.getuid())) continue;
      // (killed while it tried whether the disk gives a file a second name: that one is ours too, and nothing else is)
      const two = s.nlink === 2 ? all.find((x) => PROBE.test(x) && !names.has(rel ? `${rel}/${x}` : x) && ((t) => t?.ino === s.ino && t.dev === s.dev)(lstatSync(join(d, x), { throwIfNoEntry: false }))) : undefined;
      if (two) rmSync(join(d, two), { force: true });
      // (or between its name and the end of this one, where a rename may replace: the same file is there as the copy's, and stays)
      const there = s.nlink === 2 && all.some((x) => names.has(rel ? `${rel}/${x}` : x) && ((t) => t?.ino === s.ino && t.dev === s.dev)(lstatSync(join(d, x), { throwIfNoEntry: false })));
      if (s.nlink === 1 || two || there) rmSync(p, { force: true });
    }
  } catch (e) { ends(e); }
  // (what a save that isn't over says of itself; its next step may have had anything)
  if (head.unfinished) out.unfinished = true; else if (head.empty !== 1) out.bare = true;
  // A repository isn't one without its folders `refs` and `objects`, also with nothing in them; and they may not be in the copy: a folder with only
  // what's never saved in it isn't either. They're made only where the copy shows that nothing else is missing, as far as can be seen: all the files it
  // has are back, and with packed refs, or a commit in HEAD, there are objects; without them it's one with nothing in it yet; and what its own files name is there (`named`). Any other looks new
  // once they're made, while its commits are there, or are still missing: so nothing is made, and it's said that it isn't complete.
  const has = new Set(files.map((f) => f.path)), dirsOf = new Set(folders), sized = new Map(files.map((f) => [f.path, f.size]));
  const textOf = async (p: string) => ((sized.get(p) ?? 0) > FILE_MAX ? "" : new TextDecoder().decode(await repo.read(snap, p, fetch)));
  /** Whether what a repository's own files name is in the copy too: `at`, a name of the repository's in the copy; `all`, the names it has; `head`, what HEAD says. (There are no refs in files of
   *  their own: each is in packed-refs.) */
  const named = async (at: (n: string) => string, all: Set<string>, head: string): Promise<boolean> => {
    const ID = "[0-9a-f]{40}|[0-9a-f]{64}", refs = new Map<string, string>(), its = [...all], pack = its.some((x) => /^objects\/pack\/[^/]+\.pack$/.test(x)), elsewhere = all.has("objects/info/alternates");
    // (a pack is of no use without its list, nor that without the pack; and git keeps note of the packs that it made)
    if (its.some((x) => /^objects\/pack\/[^/]+\.(pack|idx)$/.test(x) && !all.has(x.endsWith("idx") ? x.replace(/idx$/, "pack") : x.replace(/pack$/, "idx")))) return false;
    if (all.has("objects/info/packs")) for (const [, n] of (await textOf(at("objects/info/packs"))).matchAll(/^P (\S+\.pack)$/gm)) if (!all.has(`objects/pack/${n}`)) return false;
    if (all.has("packed-refs")) for (const [, id, n] of (await textOf(at("packed-refs"))).matchAll(new RegExp(`^(${ID}) (refs/.+)$`, "gm"))) refs.set(n, id);
    const now = head.startsWith("ref: ") ? refs.get(head.slice(5)) : head;
    if (!pack && !elsewhere) for (const id of [...refs.values(), ...(now ? [now] : [])]) if (!all.has(`objects/${id.slice(0, 2)}/${id.slice(2)}`)) return false;
    // (the last line of a log says what its ref is; one with no lines says nothing, nor does one of a ref that was taken out)
    for (const x of its) {
      const ref = x === "logs/HEAD" ? "HEAD" : /^logs\/refs\//.test(x) ? x.slice(5) : null, id = ref && new RegExp(`(?:^|\n)(?:${ID}) (${ID}) [^\n]*\n?$`).exec(await textOf(at(x)))?.[1];
      if (id && !/^0+$/.test(id) && id !== (ref === "HEAD" ? now : refs.get(ref!))) return false;
    }
    return true;
  };
  // (one that was saved whole has what was there, and nothing is added to it)
  for (const f of snap.whole ? [] : files) {
    if (name(f) !== "HEAD" || f.size > 1024) continue;
    const g = up(f.path), at = (n: string) => (g ? `${g}/${n}` : n);
    if (!has.has(at("config")) || has.has(at("commondir")) || has.has(at("refs")) || has.has(at("objects")) || dirsOf.has(at("refs"))) continue;
    const text = new TextDecoder().decode(await repo.read(snap, f.path, fetch)).trim(), branch = /^ref: refs\/\S+$/.test(text);
    if (!branch && !/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(text)) continue;
    const its = files.filter((x) => x.path.startsWith(at(""))).map((x) => x.path.slice(at("").length)), all = new Set(its);
    const some = its.some((x) => /^objects\/[0-9a-f]{2}\/[0-9a-f]{38,62}$/.test(x) || (/^objects\/pack\/[^/]+\.pack$/.test(x) && all.has(x.replace(/pack$/, "idx"))));
    const fresh = !its.some((x) => (x.startsWith("objects/") && !x.startsWith("objects/info/")) || x.startsWith("logs/") || x === "index");
    const whole = !head.unfinished && (branch && !all.has("packed-refs") ? fresh : some) && !notBack.some((p) => p.startsWith(at(""))) && (await named(at, all, text));
    if (whole && [...(dirsOf.has(at("objects")) ? [] : ["objects"]), "refs", "refs/heads", "refs/tags"].map((n) => folder(at(n))).every((d) => d !== null)) out.mended = (out.mended ?? 0) + 1;
    else { out.partial = (out.partial ?? 0) + 1; out.part ??= g || "."; }
  }
  // ---- a folder that was put away: its links, when all else is there, so that nothing is ever written through one; then what folders are,
  // the deepest first, as one may not be written in after that
  for (const l of links) {
    const dir = folder(up(l.path)), at = dir && join(dir, l.path.slice(l.path.lastIndexOf("/") + 1));
    try {
      if (!at || realpathSync(dir) !== dir || own(at)) throw new FsError("not a folder here");
      try { o.disk?.("link", l.path); symlinkSync(l.to, at); out.links = (out.links ?? 0) + 1; }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST" || !lstatSync(at).isSymbolicLink() || readlinkSync(at) !== l.to) throw e; }
      lutimesSync(at, (l.mtime + 0.5) / 1000, (l.mtime + 0.5) / 1000);
    } catch (e) { ends(e); lacks(l.path); }
  }
  for (const [d, x] of [...owns].sort((a, b) => (b[0] ? b[0].split("/").length : 0) - (a[0] ? a[0].split("/").length : 0))) {
    const dir = folder(d);
    try {
      if (!dir || realpathSync(dir) !== dir) continue;
      const fd = openSync(dir, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0));
      try { fchmodSync(fd, x.mode); futimesSync(fd, (x.mtime + 0.5) / 1000, (x.mtime + 0.5) / 1000); } finally { closeSync(fd); }
    } catch (e) { ends(e); left(d || "."); }
  }
  // (all of them, and those on the way to it on its disk: a run before this one may have made any, and been stopped before
  //  it came to this, or in it)
  const on = new Set([...known.values(), root].filter((d) => d !== null));
  try { for (let d = root, { dev } = statSync(root); dirname(d) !== d && statSync(dirname(d)).dev === dev; ) on.add((d = dirname(d))); } catch (e) { ends(e); }
  try { for (const d of on) settleFolder(d, (x) => o.disk?.("sync", x)); } catch (e) { ends(e); }
  // ---- the repositories of its worktrees, once all of it is there
  if (seat === null) { const trees = await treesOf(root); if (trees) out.trees = trees; }
  // (not at its place yet: whoever moves it there asks for them then)
  else { const a = await aboutIt(); if (a?.trees && realish(a.folder) === seat) out.treesAt = a.trees.of.map(({ path, at }) => ({ path, at })); }
  return out;
}
