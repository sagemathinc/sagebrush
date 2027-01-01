// A saved copy put back into a folder (host/docs/drive.md, "Putting it back"), in the saving process (saver.ts): on the
// host that saved it, or another the person gives it to. Nothing that's there is ever replaced: a file of the same size,
// time and bytes is taken as put back already, so one that was stopped goes on where it was; any other is left as it is
// and counted. Each file is written beside its place under a private name, a few of them at a time, and moved there whole
// once it's on the disk. The work for a file is the same however many are in its folder.
//   What fails for one file alone (a folder that can't be written, something in its place) leaves that one out, counted as
// missing. What fails for the disk (no room, no inodes, a quota, an error of its own, read only) ends it, and says so. And
// it's over only once the folders are on the disk too: a power cut after that takes no name back.
//   What the copy says is a path is checked as any stranger's is: names only, in real folders under the one chosen,
// through no link (a save goes through none either, so what was put behind one would count as gone from the folder). And
// nothing is written among a home folder's own settings (settings.ts), which programs start from and trust: they
// aren't saved from a home folder either (walk.ts).
import { randomBytes } from "node:crypto";
import { accessSync, closeSync, constants, fchmodSync, fsync, fsyncSync, futimesSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statfsSync, statSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { partsOf, type Core } from "../../../web/workspace/cloud-core.ts";
import { diskFailure, FsError, moveNoReplace, realish, settleFolder, under } from "../files/place.ts";
import type { VolumeStore } from "./s3.ts";
import { openWith, parseHead, SaveError } from "./save.ts";
import { nothingIn, settings } from "./settings.ts";
import { FILE_MAX, FILES_MAX } from "./walk.ts";

/** Packs kept in memory: a folder's files are mostly in the same few. */
const CACHE_MAX = 64 << 20, DEPTH_MAX = 200, NAMED = 20;
/** So many files are written out to the disk at once: it has them in a third of the time it takes one after the other. */
const AT_ONCE = 8;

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
};
export type Restored = { files: number; bytes: number; /** there already, as saved */ had: number; /** left as they were: another file of the name is there, or it couldn't be written */ kept: number; names: string[]; /** of those, the ones of which there's no file at all under their name: nothing, or a folder or a link */ missing: number; /** left out: a home folder's settings, and the first of them */ settings: number; setting?: string; /** the copy may not have all the folders with nothing in them: a program that didn't save them, or no room */ bare?: true; /** its last save isn't over: files may be missing */ unfinished?: true; /** repositories the copy has without folders they need, which were made (`mended`); and those that aren't complete in it, left as they are, the first of them */ mended?: number; partial?: number; part?: string; /** when the copy was saved, ms */ saved: number };
export type RestoreOptions = { store: VolumeStore; core: Core; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number }) => void; /** tests only: before each thing done to the disk; it may throw, as the disk would */ disk?: (what: "look" | "read" | "folder" | "file" | "bytes" | "probe" | "name" | "sync", path: string) => void; /** tests only: what the disk says it has */ free?: () => { bavail: number; bsize: number; files: number; ffree: number } };

/** Whether a name in the copy may be one in a folder here. */
export const plainName = (n: unknown): n is string => typeof n === "string" && n !== "" && n !== "." && n !== ".." && !/[/\u0000]/.test(n) && !(process.platform === "win32" && /[\\:]/.test(n)) && Buffer.byteLength(n) <= 255;

const noRoom = () => new SaveError("room", "there isn't enough room on the disk");
/** Thrown on, if it's the disk that failed. */
const ends = (e: unknown) => { const c = diskFailure(e); if (c === "ENOSPC" || c === "EDQUOT") throw noRoom(); if (c) throw Object.assign(new Error(c), { code: c }); };

/** The copy isn't the newest that's known of: which one it is, and its own time where that was read. */
export class OlderCopy extends SaveError {
  constructor(readonly snapshot: string, readonly time?: number) { super("older", "the site has an older copy than the last one saved, or another one"); }
}

/** the folder a path of the copy is in ("" its top) */
const up = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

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
  const { repo } = await openWith(store, o.core, config.body, job.password);
  const packs = new Map<string, Uint8Array>();
  let held = 0;
  /** what's done before the line is asked for more, which may take long */
  let first = async () => {};
  const fetch = partsOf(async (k: string) => {
    const had = packs.get(k);
    if (had) { packs.delete(k); packs.set(k, had); return had; }
    await first();
    const r = await store.get(`repo/${k}`);
    if (!r) throw Object.assign(new Error("not there"), { status: 404 });
    packs.set(k, r.body); held += r.body.length;
    for (const [x, y] of packs) { if (held <= CACHE_MAX || x === k) break; packs.delete(x); held -= y.length; }
    return r.body;
  });
  await repo.loadIndex(head.index, fetch);
  const snap = await repo.snapshot(head.snapshot, fetch);
  if (job.older === undefined && job.at !== undefined && (snap.time_ms < job.at || (snap.time_ms === job.at && job.names?.length && !job.names.includes(head.snapshot)))) throw new OlderCopy(head.snapshot, snap.time_ms);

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
  try { mkdirSync(job.folder, { recursive: true }); } catch (e) { ends(e); throw e; }
  const root = realpathSync(job.folder);
  const refused = (real: string) => !under(real, root) || job.never.some((n) => under(real, n));
  if (refused(root)) throw new SaveError("gone", "that's Sagebrush's own folder");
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
    left(f.path);
    notBack.push(f.path);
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
  const fits = todo.filter((f) => f.size <= FILE_MAX && open(up(f.path))), names = fits.length + folders.filter((d) => !way(d) && open(d) && !own(join(root, d))).length;
  let free: { bavail: number; bsize: number; files: number; ffree: number } | null = null;
  try { free = o.free?.() ?? statfsSync(root); } catch (e) { ends(e); }
  if (free && (free.bavail * free.bsize < fits.reduce((n, f) => n + f.size, 0) || (free.files > 0 && free.ffree >= 0 && free.ffree < names))) throw noRoom();

  const looks = like.reduce((n, f) => n + f.size, 0);
  let doneFiles = files.length - todo.length - like.length, doneBytes = ofBytes - need - looks;
  const tell = () => o.progress?.({ files: doneFiles, bytes: doneBytes, ofFiles: files.length, ofBytes });
  tell();
  // (the same size and time says little: its bytes are compared, by what the copy says of them, with none of it fetched)
  for (const f of like) {
    let b: Uint8Array | null = null;
    // (one that the disk can't read isn't another than was saved: that isn't known)
    if (f.size <= FILE_MAX) try {
      o.disk?.("read", f.path);
      const fd = openSync(join(root, f.path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try { b = readFileSync(fd); } finally { closeSync(fd); }
    } catch (e) { ends(e); }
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
  const put = (p: (typeof parts)[number]) => { shut(p); if (realpathSync(p.dir) !== p.dir) throw new FsError("not a folder here"); moveNoReplace(p.tmp, join(p.dir, name(p.f)), (step) => o.disk?.(step.startsWith("probe:") ? "probe" : "name", p.f.path)); };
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
      out.files++; out.bytes += p.f.size;
      over(p.f);
    }
  };
  // (also when the process is stopped, which it may be while the disk is asked)
  process.on("exit", finish);
  first = place;
  try {
    for (const f of todo) {
      const dir = folder(up(f.path));
      // (bigger than any that's saved: nothing a host wrote)
      const bytes = f.size > FILE_MAX ? null : await repo.read(snap, f.path, fetch);
      const p: (typeof parts)[number] = { f, dir: dir ?? "", tmp: join(dir ?? "", `.sb-${randomBytes(6).toString("hex")}.restoring`), fd: -1 };
      try {
        // (still the very folder it was: no link in its place, or in that of one on the way)
        if (!bytes || !dir || realpathSync(dir) !== dir || own(join(dir, name(f)))) throw new FsError("not a folder here");
        o.disk?.("file", f.path);
        p.fd = openSync(p.tmp, "wx", 0o600);
        parts.push(p);
        for (let n = 0; n < bytes.length; ) n += writeSync(p.fd, bytes, n);
        // (setuid and the like aren't put back. Half a millisecond more: a time that isn't a whole number in binary would
        //  else read back as the millisecond before)
        fchmodSync(p.fd, f.mode); futimesSync(p.fd, (f.mtime + 0.5) / 1000, (f.mtime + 0.5) / 1000);
      } catch (e) { if (p.fd >= 0) { parts.pop(); drop(p); } failed(f, e); continue; }
      if (parts.length === AT_ONCE) await place();
    }
    await place();
  } finally { process.off("exit", finish); finish(); }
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
  for (const f of files) {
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
  // (all of them, and those on the way to it on its disk: a run before this one may have made any, and been stopped before
  //  it came to this, or in it)
  const on = new Set([...known.values(), root].filter((d) => d !== null));
  try { for (let d = root, { dev } = statSync(root); dirname(d) !== d && statSync(dirname(d)).dev === dev; ) on.add((d = dirname(d))); } catch (e) { ends(e); }
  try { for (const d of on) settleFolder(d, (x) => o.disk?.("sync", x)); } catch (e) { ends(e); }
  return out;
}
