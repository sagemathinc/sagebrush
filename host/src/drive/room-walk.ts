// Which folders take the disk's room (the look at the whole disk): how large each is, about how much would come free without it,
// when it last changed, and what of it can be made again. In a process of its own, which the host starts at low priority for
// one look and ends whenever it likes: this only looks, so nothing is left to tidy.
//   in   one line of JSON (Job)
//   out  lines of JSON, as it goes: {t: "seen", files, bytes} about once a second; {t: "folder", …} (Folder) for each folder with
//        `least` or more, down to `depth`, after those in it; {t: "into", …} (Into) for the links that need another folder, when all was walked;
//        {t: "tree", …} (Tree) for each worktree on a repository's list, {t: "needs", …} (Needs) for each folder that needs a git store by its own word; and
//        last {t: "end", whole, why?, missing?, linksCut?, intoCut?}. Without that line it broke off.
//   - Names and what the disk says of them, no more: no file is opened but a `.git` (which tells a worktree), a repository's list of its worktrees, and
//     the one that says whose objects it borrows, no link is
//     followed, and it stays on the disk that a root is on.
//   - No limit on how many files there are, so nothing is kept for each: only the folders that it's in at the moment, and the
//     files with several names (hard links) until all their names were seen, at most LINKS of them (about 300 MB then).
//   - What it can't tell makes `frees` smaller, never larger: a file counts there only in the lowest folder that has all its names.
//     (Blocks that the disk itself shares between files (APFS, btrfs, xfs) can't be seen here: so "about", in what's said of it.)
//   - A folder with a name of `again` (packages, build output) is counted apart, as one, and nothing in it has a line. It's known by
//     its name alone: whether it can really be made again is looked at before anything is cleaned.
import { closeSync, constants, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, writeSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

export type Job = {
  /** full paths; one that lies in another is left to that one */
  roots: string[];
  /** full paths that are never entered, nor counted */
  skip: string[];
  /** how far below a root folders have a line of their own (0: only the root), and from how many bytes (the root always has one) */
  depth: number; least: number;
  /** folders that the system may ask the person about before anybody reads them (a Mac: Documents and the like), by full, real path: nothing
   *  in them is touched, not by a link that leads there either, but for what's in those of their folders that `but` names. Each that's
   *  there is told as Hidden */
  leave?: Left[];
  /** names of folders that can be made again (walk.ts REMADE) */
  again: string[];
  /** full paths (real ones): only these and the roots have a line, whatever `depth` and `least` say of others */
  only?: string[];
  /** closed folders on their way back now, by their runs: what's fetched of them isn't counted. Any other of that name is one like any folder: nobody takes it away */
  coming?: string[];
  /** a path on the disk that this is about: a root on another one is marked `elsewhere` */
  disk?: string;
  /** files with several names kept at once (default LINKS); a test's own */
  links?: number;
  /** pairs of folders kept for `into` (default PAIRS); a test's own */
  pairs?: number;
};
export type Left = { at: string; but?: string[] };
/** Whether `p` is left alone: such a folder, or in one */
export const isLeft = (p: string, leave: Left[] | undefined): boolean => !!leave?.some(({ at, but }) => inside(p, at) && !but?.some((b) => inside(p, at + sep + b)));
/** (large and small letters are the same: to a Mac's disk, as a rule, they are) */
const inside = (a: string, b: string) => { const p = a.toLowerCase(), folder = b.toLowerCase(); return p === folder || p.startsWith(folder.endsWith(sep) ? folder : folder + sep); };
/** `touched`: when anything in it was last changed (ms). A hint, no more: newer than its program's own record doesn't mean
 *  changed by hand (Python writes __pycache__ at a first import, bundlers a cache), and older doesn't mean that nothing was (each
 *  install renews the record). Whether something was changed by hand is looked at package by package before anything is cleaned.
 *  The later of a file's two times, as the second (ctime) can't be set back; but for a file with several names only the first
 *  (mtime), since a new name elsewhere moves its second */
export type Again = { path: string; files: number; frees: number; touched: number };
export type Folder = {
  t: "folder"; path: string; files: number;
  /** the files' sizes, one with two names here twice; and what the disk gets back without this folder */
  size: number; frees: number;
  /** the newest change of anything in it (ms), by the files' own word: what's unpacked or copied may bring an old one along */
  changed: number;
  /** when anything in it was last changed, as in Again: also what came here with an old date */
  touched: number;
  /** a root; and one that's on another disk than Job.disk */
  root?: true; elsewhere?: true;
  /** its name isn't UTF-8, so `path` isn't quite it, and names nothing (or another folder) */
  odd?: true;
  /** the largest AGAIN of those that can be made again, and what the others are together */
  again: Again[]; more?: { n: number; files: number; frees: number };
  git?: "repository" | "worktree";
  /** a repository's worktrees elsewhere, as many as it has on its list: they need it */
  trees?: number;
  /** places in it where another disk begins: not entered, nor counted. (One that shows a part of the same disk isn't seen) */
  other?: number;
  /** parts of it that weren't to be looked at (Job.skip) */
  skipped?: number;
  /** what couldn't be read, or has a name that isn't UTF-8 (that is counted): the numbers may be too small */
  unread: number;
};
/** Symbolic links in `from` that lead into `to` (`n` of them): without `to` they lead nowhere. Both are cut at `depth` and at a folder of `again`, or are the
 *  link itself and what it names where those are higher up. So a folder P, not deeper than `depth`, is needed from outside if a line
 *  has its `to` in P (or P itself) and its `from` not. Links in folders that weren't walked aren't known. */
export type Into = { t: "into"; from: string; to: string; n: number };
/** A worktree (`at`: its folder) on the list of the repository in `repo`, also one without files beside it. Without `at` it couldn't be read. One that's
 *  gone isn't told, unless it's locked: its disk may only be away */
export type Tree = { t: "tree"; repo: string; at?: string };
/** The folder `from` needs the git store at `to`: its `.git` is a file that names it (a worktree, also one that was moved; a store kept apart), or
 *  it borrows objects from there (git clone --shared, --reference) */
export type Needs = { t: "needs"; from: string; to: string };
/** A folder that couldn't be read, where another disk begins, or that was left alone (`left`; but for those in it that are named in `but`): what's
 *  in it isn't known, so neither is whom it needs. The first UNSEEN of them, and each that was left alone */
export type Hidden = { t: "hidden"; path: string; disk?: true; left?: true; but?: string[] };
export type Line = Folder | Into | Tree | Needs | Hidden | { t: "seen"; files: number; bytes: number } | { t: "end"; whole: boolean; why?: string; /** roots that aren't there, if that's all that keeps it from being whole */ missing?: string[]; /** more files with several names than were kept: `frees` may be too small */ linksCut?: true; /** more pairs than were kept: some `into` are missing */ intoCut?: true };

/** a closed folder that's on its way back (away-run.ts boxOf): not a folder of the person's yet */
const COMING = /^\.sagebrush-opening-([0-9a-f]{16})$/;
const LINKS = 1_000_000, PAIRS = 100_000, AGAIN = 50, SEEN_MS = 1000, UNSEEN = 100;

/** A folder it's in, or was. `path` is a Buffer where a name in it isn't UTF-8 */
type At = {
  up: At | null; open: boolean; path: string | Buffer; depth: number;
  /** can be made again itself; or lies in one that can */
  remade: boolean; inside: boolean;
  /** folders in it still to be entered */
  dirs: (string | Buffer)[];
  files: number; size: number; frees: number; changed: number; touched: number; unread: number; other: number; skipped: number; git?: Folder["git"]; trees?: number;
  again: Again[]; more: { n: number; files: number; frees: number };
};
type Name = { left: number; frees: number; at: At | null };

const gone = (e: unknown) => ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "");
const SEP = Buffer.from(sep);
function under(dir: string | Buffer, name: string | Buffer): string | Buffer {
  if (typeof dir === "string" && typeof name === "string") return dir.endsWith(sep) ? dir + name : dir + sep + name;
  const d = Buffer.from(dir as Buffer);
  return Buffer.concat(d.at(-1) === SEP[0] ? [d, Buffer.from(name as Buffer)] : [d, SEP, Buffer.from(name as Buffer)]);
}
/** The names in a folder; those that aren't UTF-8 as bytes, since as text they name nothing */
function namesIn(dir: string | Buffer): (string | Buffer)[] {
  const names: string[] = readdirSync(dir);
  if (process.platform === "win32" || !names.some((n) => n.includes("\ufffd"))) return names;
  return (readdirSync(dir, { encoding: "buffer" }) as unknown as Buffer[]).map((b) => { const s = b.toString("utf8"); return Buffer.from(s).equals(b) ? s : b; });
}
/** What a `.git` says: a folder is a repository's, a file names one that is elsewhere: a worktree, or a part of the
 *  repository above (a submodule: neither) */
function gitOf(path: string | Buffer, folder: boolean): Folder["git"] {
  return folder ? "repository" : /[\\/]worktrees[\\/][^\\/]+$/.test(namedBy(path) ?? "") ? "worktree" : undefined;
}
/** A path as git writes it: in quotes if it has strange signs, those as \\n and the like, or by their bytes in octal */
function unquoted(l: string): string {
  if (!/^".*"$/.test(l)) return l;
  const out: Buffer[] = [], signs: Record<string, string> = { a: "\x07", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r" };
  for (const m of l.slice(1, -1).matchAll(/\\([0-3][0-7]{2})|\\(.)|[^\\]+/gu)) out.push(m[1] ? Buffer.from([parseInt(m[1], 8)]) : Buffer.from(m[2] ? signs[m[2]] ?? m[2] : m[0]));
  return Buffer.concat(out).toString("utf8");
}
/** The store that a `.git` file names; "" if it names none, null if it can't be read */
function namedBy(path: string | Buffer): string | null {
  let fd: number | null = null;
  try {
    // (never waits, should it be a pipe by now)
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const b = Buffer.alloc(8192), text = b.toString("utf8", 0, readSync(fd, b, 0, b.length, 0));
    return /^gitdir: (.*?)\s*$/m.exec(text)?.[1] ?? "";
  } catch { return null; } finally { if (fd !== null) closeSync(fd); }
}

/** Walk the job's roots, one after the other, each line given to `say` as it's known. */
export function roomWalk(job: Job, say: (line: Line) => void): void {
  const again = new Set(job.again), max = job.links ?? LINKS;
  const left = (p: string) => isLeft(p, job.leave);
  /** Where a path leads, one name at a time, so that nothing in a folder that's left alone is touched: then as far as it's known. Fails as realpath does */
  const trace = (p: string): string => {
    let at = resolve(p), from = 0, links = 0;
    for (;;) {
      const next = at.indexOf(sep, from + 1), here = next < 0 ? at : at.slice(0, next);
      if (left(here) && left(at)) return at;
      if (here !== sep && here !== "" && lstatSync(here).isSymbolicLink()) {
        if (++links > 40) throw Object.assign(new Error("too many links"), { code: "ELOOP" });
        at = resolve(dirname(here), readlinkSync(here)) + (next < 0 ? "" : at.slice(next)); from = 0;
      } else if (next < 0) return at;
      else from = next;
    }
  };
  const follow = (p: string) => (job.leave?.length ? trace(p) : realpathSync(p));
  const real = (p: string) => { try { return follow(p); } catch { return resolve(p); } };
  const skip = new Set(job.skip.flatMap((p) => [resolve(p), real(p)]));
  const runs = new Set(job.coming ?? []), coming = (name: string) => { const m = COMING.exec(name); return !!m && runs.has(m[1]); };
  const names = new Map<string, Name>();
  const pairs = new Map<string, Into>(), most = job.pairs ?? PAIRS;
  let cut = false, intoCut = false, why: string | undefined, files = 0, bytes = 0, told = Date.now(), n = 0, hidden = 0, home: number | undefined;
  const missing: string[] = [], only = job.only && new Set(job.only);
  /** A git store (.git, a repository without files beside it, a submodule's): whom its list names, and whose objects it borrows */
  const store = (dir: string | Buffer, name: string, at: At) => {
    const repo = name === ".git" ? dirname(dir.toString()) : dir.toString(), trees = under(dir, "worktrees"), text = (p: string | Buffer) => {
      // (a pipe there would hold this up for good)
      if (!lstatSync(p).isFile()) throw new Error("not a file");
      return readFileSync(p, "utf8");
    };
    let all: string[] = [];
    try { if (!may(trees)) throw new Error("left alone"); all = readdirSync(trees); } catch (e) { if (!gone(e)) say({ t: "tree", repo }); }
    for (const x of all) {
      const d = under(trees, x);
      try {
        // (a plain file there is no worktree, but a desktop's own, .DS_Store say)
        if (!lstatSync(d).isDirectory()) continue;
        const tree = dirname(resolve(d.toString(), text(under(d, "gitdir")).trim()));
        if (!left(real(tree))) try { lstatSync(tree); } catch (e) { if (gone(e) && !readdirSync(d).includes("locked")) continue; }
        say({ t: "tree", repo, at: real(tree) });
      } catch { say({ t: "tree", repo }); }
    }
    const objects = under(dir, "objects");
    try {
      if (!may(under(objects, "info"))) throw new Error("left alone");
      for (const l of text(under(under(objects, "info"), "alternates")).split("\n")) {
        // (a path with strange signs is in quotes; a comment, taken for a path, is one of its own folder: no need)
        if (!l) continue;
        say({ t: "needs", from: repo, to: real(resolve(objects.toString(), unquoted(l))) });
      }
    } catch (e) { if (!gone(e)) at.unread++; }
  };
  /** Whether a part of a git store may be looked at: a link in the store may lead to a folder that's left alone */
  const may = (p: string | Buffer) => !job.leave?.length || (typeof p === "string" && !left(real(p)));
  let failed = false;
  if (job.disk !== undefined) try { home = lstatSync(real(job.disk)).dev; } catch {}
  const seen = () => { if (++n % 256 === 0 && Date.now() - told >= SEEN_MS) { told = Date.now(); say({ t: "seen", files, bytes }); } };

  const roots = [...new Set(job.roots.map(real))].filter((r, _i, all) => !all.some((o) => o !== r && r.startsWith(o.endsWith(sep) ? o : o + sep)));
  /** A path cut at `depth` below its root, or at a folder that can be made again (its links in itself are nobody's need); null if it's in none */
  const cutAt = (p: string): string | null => {
    const root = roots.find((r) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep));
    if (root === undefined) return null;
    const base = root.endsWith(sep) ? root : root + sep;
    if (p === root) return root;
    const parts = p.slice(base.length).split(sep), made = parts.findIndex((x) => again.has(x)) + 1;
    return base + parts.slice(0, Math.min(Math.max(1, job.depth), made || Infinity)).join(sep);
  };
  /** A link: which folder it needs, if that's another. What it names and where that ends in the end: links between are
   *  links themselves, and have their own line */
  const point = (path: string | Buffer, at: At): void => {
    let text: string;
    try { text = readlinkSync(path); } catch (e) { if (!gone(e)) at.unread++; return; }
    if (text.includes("\ufffd")) { at.unread++; return; }
    // (by its shown name, where that isn't UTF-8: what counts is where it leads)
    const from = cutAt(path.toString())!, named = resolve(dirname(path.toString()), text);
    if (cutAt(named) === from) return;
    const to = new Set<string>();
    // (one that leads nowhere, or in a circle, needs nothing; where another leads isn't known)
    let shut = false;
    const no = (e: unknown) => { if (!gone(e) && (e as NodeJS.ErrnoException).code !== "ELOOP") shut = true; };
    // (one that ends in a folder that's left alone: what it needs has no line here)
    let end: string | null = null;
    // (by its bytes: as text, one whose name isn't UTF-8 is another path, or none)
    try { end = typeof path === "string" ? follow(path) : job.leave?.length ? trace(named) : realpathSync(path); } catch (e) { no(e); }
    if (end !== null && left(end)) return;
    try { lstatSync(named); to.add(named); } catch (e) { no(e); }
    if (end !== null) to.add(end);
    if (shut) at.unread++;
    for (const end of new Set([...to].map(cutAt))) {
      if (end === null || end === from || from.startsWith(end.endsWith(sep) ? end : end + sep)) continue;
      const key = `${from}\0${end}`, had = pairs.get(key);
      if (had) had.n++;
      else if (pairs.size < most) pairs.set(key, { t: "into", from, to: end, n: 1 });
      else intoCut = true;
    }
  };
  for (const root of roots) {
    let dev: number;
    try { const st = lstatSync(root); if (!st.isDirectory()) throw new Error("it isn't a folder"); dev = st.dev; if (skip.has(root)) continue; }
    catch (e) { if (gone(e)) missing.push(root); else failed = true; why ??= `${root}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`; continue; }

    /** What the disk gets back for a file */
    const blocksOf = (st: { blocks: number; size: number }) => (process.platform === "win32" || typeof st.blocks !== "number" ? st.size : st.blocks * 512);
    const enter = (up: At | null, path: string | Buffer, name: string): At | null => {
      const at: At = { up, open: true, path, depth: up ? up.depth + 1 : 0, remade: !!up && !up.remade && !up.inside && again.has(name), inside: !!up && (up.remade || up.inside), dirs: [],
        files: 0, size: 0, frees: 0, changed: 0, touched: 0, unread: 0, other: 0, skipped: 0, again: [], more: { n: 0, files: 0, frees: 0 } };
      let all: (string | Buffer)[];
      try {
        // (looked at only now, as it's entered: it may be something else than when its name was read)
        const st = lstatSync(path);
        if (!st.isDirectory() || st.dev !== dev) return null;
        at.frees = blocksOf({ blocks: st.blocks, size: 0 }); at.changed = st.mtimeMs; at.touched = Math.max(st.mtimeMs, st.ctimeMs);
        all = namesIn(path);
      } catch (e) { if (gone(e)) return null; at.unread++; if (hidden++ < UNSEEN) say({ t: "hidden", path: path.toString() }); return at; }
      if (typeof path === "string" && up && left(path)) at.skipped++;
      if (["HEAD", "objects", "refs"].every((x) => all.includes(x))) store(path, name, at);
      for (const name of all) {
        seen();
        const p = under(path, name);
        if (typeof p === "string" && (skip.has(p) || coming(name as string))) { at.skipped++; continue; }
        // (before anything is asked of it)
        if (typeof name !== "string" && typeof path === "string" && left(path)) continue;
        if (typeof p === "string" && left(p)) {
          const l = job.leave!.find((x) => x.at.toLowerCase() === p.toLowerCase());
          // (in one of which only some are looked at: it's told as a whole)
          if (!l) continue;
          say({ t: "hidden", path: p, left: true, ...(l.but ? { but: l.but } : {}) });
          if (!l.but) { at.skipped++; continue; }
        }
        if (typeof name !== "string") at.unread++;
        let st;
        try { st = lstatSync(p); } catch (e) { if (!gone(e)) at.unread++; continue; }
        if (name === ".git" && !at.inside && !at.remade && (st.isDirectory() || st.isFile())) {
          at.git = gitOf(p, st.isDirectory());
          if (st.isDirectory() && may(under(p, "worktrees"))) try { at.trees = readdirSync(under(p, "worktrees")).length; } catch {}
        }
        if (name === ".git" && st.isFile()) {
          const to = namedBy(p);
          if (to === null) at.unread++; else if (to) say({ t: "needs", from: path.toString(), to: real(resolve(path.toString(), to)) });
        }
        if (st.dev !== dev) { at.other++; if (hidden++ < UNSEEN) say({ t: "hidden", path: p.toString(), disk: true }); continue; }
        if (st.isDirectory()) { at.dirs.push(name); continue; }
        if (st.isSymbolicLink()) point(p, at);
        files++; bytes += st.size;
        at.files++; at.size += st.size; at.changed = Math.max(at.changed, st.mtimeMs);
        at.touched = Math.max(at.touched, st.mtimeMs, st.nlink > 1 ? 0 : st.ctimeMs);
        const frees = blocksOf(st);
        if (st.nlink <= 1) { at.frees += frees; continue; }
        const key = `${st.dev}:${st.ino}`, had = names.get(key);
        if (!had) {
          // (a number that isn't exact could be two files': not known, so it doesn't count as free)
          if (!Number.isSafeInteger(st.ino)) cut = true;
          else if (names.size < max) names.set(key, { left: st.nlink - 1, frees, at });
          else cut = true;
          continue;
        }
        // (the lowest folder that has the names seen so far: one that it's still in; none, if they're in two roots)
        while (had.at && !had.at.open) had.at = had.at.up;
        if (--had.left <= 0) { if (had.at) had.at.frees += had.frees; names.delete(key); }
      }
      return at;
    };
    const leave = (at: At) => {
      at.open = false;
      const path = at.path.toString(), up = at.up;
      if (!at.inside && !at.remade && (at.depth === 0 || (only ? only.has(path) : at.depth <= job.depth && Math.max(at.size, at.frees) >= job.least)))
        say({ t: "folder", path, files: at.files, size: at.size, frees: at.frees, changed: Math.round(at.changed), touched: Math.round(at.touched), ...(up ? {} : { root: true as const, ...(home !== undefined && dev !== home ? { elsewhere: true as const } : {}) }), ...(typeof at.path === "string" ? {} : { odd: true as const }), again: at.again, ...(at.more.n ? { more: at.more } : {}), ...(at.git ? { git: at.git } : {}), ...(at.trees ? { trees: at.trees } : {}), ...(at.other ? { other: at.other } : {}), ...(at.skipped ? { skipped: at.skipped } : {}), unread: at.unread });
      if (!up) return;
      up.files += at.files; up.size += at.size; up.frees += at.frees; up.unread += at.unread; up.other += at.other; up.skipped += at.skipped; up.changed = Math.max(up.changed, at.changed); up.touched = Math.max(up.touched, at.touched);
      const its = at.remade ? [{ path, files: at.files, frees: at.frees, touched: Math.round(at.touched) }] : at.again;
      if (!its.length) return;
      const all = [...up.again, ...its].sort((a, b) => b.frees - a.frees), rest = all.splice(AGAIN);
      up.again = all;
      for (const r of [...rest.map((x) => ({ n: 1, ...x })), at.more]) { up.more.n += r.n; up.more.files += r.files; up.more.frees += r.frees; }
      at.again = [];
    };
    let at = enter(null, root, "");
    if (!at) { missing.push(root); why ??= `${root}: it's gone`; }
    while (at) {
      const next = at.dirs.pop();
      if (next === undefined) { leave(at); at = at.up; continue; }
      const p = under(at.path, next);
      if (typeof p === "string" && skip.has(p)) continue;
      at = enter(at, p, next.toString()) ?? at;
    }
  }
  for (const line of pairs.values()) say(line);
  say({ t: "end", whole: why === undefined, ...(why === undefined ? {} : { why }), ...(missing.length && !failed ? { missing } : {}), ...(cut ? { linksCut: true as const } : {}), ...(intoCut ? { intoCut: true as const } : {}) });
}

/** The job from standard input, the lines to standard output, each written before the walk goes on: so whoever ends this
 *  has all that was found. It ends by itself when nobody reads any more (the host is gone). */
export function runRoomWalk(): void {
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  const busy = (e: unknown) => (e as NodeJS.ErrnoException).code === "EAGAIN";
  const parts: Buffer[] = [];
  for (let end = false; !end; ) {
    const b = Buffer.alloc(65536);
    let k = 0;
    try { k = readSync(0, b, 0, b.length, null); } catch (e) { if (busy(e)) { pause(); continue; } if ((e as NodeJS.ErrnoException).code !== "EOF") throw e; }
    const nl = b.subarray(0, k).indexOf(10);
    parts.push(b.subarray(0, nl < 0 ? k : nl));
    end = k === 0 || nl >= 0;
  }
  const write = (line: Line) => {
    let b = Buffer.from(JSON.stringify(line) + "\n");
    while (b.length) try { b = b.subarray(writeSync(1, b)); } catch (e) { if (!busy(e)) process.exit(1); pause(); }
  };
  roomWalk(JSON.parse(Buffer.concat(parts).toString("utf8")) as Job, write);
}
if (import.meta.main) runRoomWalk();
