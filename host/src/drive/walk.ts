// What of a folder is saved (host/docs/drive.md, "What is saved"): a walk of it, by names and stats alone, never
// opening a file. Links are never followed. What's left out is counted, and the first of it named, so the person is
// told and never finds out when they need a file.
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { under } from "../files/place.ts";
import { settings } from "./settings.ts";

/** The core's limit for one file (web/workspace/cloud-core.ts MAX_FILE_BYTES), and the browser's for reading one. */
export const FILE_MAX = 64 << 20;
/** More files than this aren't saved: their list alone would be too much for a browser to open. */
export const FILES_MAX = 300_000;
const DEPTH_MAX = 200, NAMED = 20, BIGS = 50, EACH = 50;
/** What the list of one folder may take, its files' and folders' names, times and pieces: the core's limit for one
 *  (cloud-core/src/pack.rs TREE_LIMIT), which is a reader's too, with a little left over. Some 300,000 files. */
export const LIST_MAX = 63 << 20;
/** What one name takes there: it's a string in a string. */
const nameBytes = (n: string) => (/^[ !#-\[\]-~]*$/.test(n) ? n.length : Buffer.byteLength(JSON.stringify(JSON.stringify(n).slice(1, -1))) - 2);
/** What a file takes in its folder's list (tree.rs Node): the time and the mode at their longest, 67 bytes for each piece. */
export const fileEntry = (name: string, size: number) => 103 + nameBytes(name) + String(size).length + 67 * Math.ceil(size / (1 << 20));
/** …and a folder. */
export const folderEntry = (name: string) => 157 + nameBytes(name);

/** Folders that programs make again: by name, wherever they are. */
export const REMADE = new Set(["node_modules", "bower_components", "__pycache__", ".cache", ".venv", ".virtualenv", ".tox", ".nox", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".hypothesis", ".ipynb_checkpoints", ".parcel-cache", ".turbo", ".next", ".nuxt", ".svelte-kit", ".gradle", ".terraform", ".ccache", ".eggs", ".direnv", ".pnpm-store", ".npm", ".cargo", ".rustup", ".Trash", ".Trashes", ".fseventsd", ".Spotlight-V100", "$RECYCLE.BIN", "lost+found"]);
/** Files nobody misses: the desktop's own, and what an editor or this host is writing now. */
const JUNK = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\.sb-[0-9a-f]{12}\..*|\.nfs[0-9a-f]+)$/;
const CACHEDIR = "Signature: 8a477f597d28d172789f06886806bc55";

export type Rules = {
  /** save .git too */
  git: boolean;
  /** the person's own list: a name ("data"), a pattern of names ("*.iso"), or a path from the folder's top ("big/raw"), which may have
   *  stars in any of its names */
  skip: string[];
  /** folders never read, by their real paths: the host's own */
  never: string[];
  /** the person's home folder, by its real path (more than one where the system and the environment say different ones):
   *  its settings (settings.ts) are left out, wherever it's reached from */
  homes: string[];
};
export const SKIP_MAX = 100;

/** One rule of the person's list, checked: as it's kept, or null. ("/data" is the one at the folder's top alone; a path is
 *  from there in any case. "/ data/", between slashes, is a path with a space at its start or end: that very one.) */
export function skipRule(s: unknown): string | null {
  if (typeof s !== "string" || s.length > 300 || /[\u0000-\u001f\u007f]/.test(s)) return null;
  const exact = /^\/([^*]+)\/$/.exec(s)?.[1];
  if (exact && exact !== exact.trim() && !exact.split("/").some((x) => !x || x === "." || x === "..")) return s;
  const t = s.trim().replace(/^(\.?\/)+/, "").replace(/\/+$/, "");
  return t && !t.split("/").some((x) => !x || x === "." || x === "..") ? (/^\s*\//.test(s) && !/[/*]/.test(t) ? `/${t}` : t) : null;
}
/** The path that a rule with a slash before it says. */
export const ruled = (r: string) => r.replace(/^\/|\/$/g, "");
function matcher(rules: string[]): (rel: string, name: string) => boolean {
  // (a pattern's names, each cut at its stars)
  const names = new Set<string>(), paths = new Set<string>(), globs: string[][][] = [];
  for (const r of rules) if (r.startsWith("/")) paths.add(ruled(r)); else (r.includes("*") ? globs.push(r.split("/").map((n) => n.split("*"))) : (r.includes("/") ? paths : names).add(r));
  // ("*" is any run of characters in one name; matched greedily from both ends, never by a regular expression made of it)
  const glob = (parts: string[], s: string) => {
    if (parts.length === 1) return s === parts[0];
    let at = parts[0].length;
    if (!s.startsWith(parts[0])) return false;
    for (let i = 1; i < parts.length - 1; i++) { const k = s.indexOf(parts[i], at); if (k < 0) return false; at = k + parts[i].length; }
    const end = parts[parts.length - 1];
    return s.length - end.length >= at && s.endsWith(end);
  };
  const whole = (g: string[][], rel: string) => { const s = rel.split("/"); return s.length === g.length && g.every((parts, i) => glob(parts, s[i])); };
  return (rel, name) => names.has(name) || paths.has(rel) || globs.some((g) => (g.length === 1 ? glob(g[0], name) : whole(g, rel)));
}

export type Found = { path: string; size: number; mtimeMs: number; ctimeMs: number; id: string; mode: number };
/** Which file or folder it is, whatever it's called: its inode, and when that was made, since the number of one that was
 *  deleted is given to the next. ("": not known.) */
export const idOf = (s: { ino: number; birthtimeMs: number }) => (s.ino ? `${s.ino} ${s.birthtimeMs}` : "");
/** .git; a folder that a program makes again; by the person's own rule; a home folder's settings; the host's own folder; a desktop's
 *  own files; a link or another thing that isn't a file; what can't be read; a folder with too many files for its list */
export type LeftWhy = "git" | "made" | "rule" | "setting" | "own" | "junk" | "other" | "unreadable" | "full";
export type Left = {
  /** files over FILE_MAX: how many, their bytes, and the largest (an older host doesn't say) */
  big: number; bigBytes: number; bigs?: { path: string; size: number }[];
  /** links and other things that aren't files */
  other: number;
  /** files and folders that couldn't be read */
  unreadable: number;
  /** folders left out by a rule; and how many of them are .git (an older host doesn't say) */
  folders: number; git?: number;
  /** folders whose own files, with the folders in them, are more than a folder's list can have (LIST_MAX): those files are left
   *  out, and how many that is; the folders in them are saved */
  full: number; fullFiles: number;
  /** everything that's left out but the files over FILE_MAX, by reason: how many, and the first ones' names (an older host doesn't say) */
  out?: { why: LeftWhy; n: number; paths: string[] }[];
  /** folders with nothing in them, when a copy has no room for them all: how many (else they're saved) */
  empty?: number;
  /** (the full folders first) */
  names: { path: string; why: "big" | "other" | "unreadable" | "full" }[];
};
export type Walked = {
  files: number; bytes: number; left: Left;
  /** it's more than can be saved (too many files; or folders, or folders right in one), or the time given ran out */
  stopped: "files" | "time" | null;
  /** all of it was seen */
  counted: boolean;
  /** the folders that `left.full` counts, and the files right in each */
  full: Map<string, number>;
  /** folders with more folders right in them than a list can have */
  wide: string[];
  /** folders walked (for the watch) */
  folders: number;
  /** folders of which something couldn't be read, so what's in them isn't known: nothing under these is taken as deleted
   *  ("": the whole folder's own files); and which ones they are (idOf): under another name since the last save, they're
   *  known by that */
  unknown: Set<string>; unknownIds: Set<string>;
  /** every file over FILE_MAX: which one it is, and when it last changed, its name too */
  big: Map<string, { id: string; ctimeMs: number }>;
};
export const noneLeft = (): Left => ({ big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, full: 0, fullFiles: 0, names: [] });

/** The rule for the folder `p` and no other, which stays what it is when it's checked again; null: no rule can say it. */
export const ruleOf = (p: string): string | null => (p && !p.includes("*") ? [`/${p}`, `/${p}/`].map(skipRule).find((r) => r !== null && ruled(r) === p && skipRule(r) === r) ?? null : null);
const inOne = (a: string, b: string) => under(`/${a}`, `/${b}`) || under(`/${b}`, `/${a}`);
/** Which folders to leave out so that at most `max` files are left: at most `room`, with as few files as that takes; the
 *  largest first; none when so many aren't enough. `own`: how many files are right in each folder ("": the top). Each as a
 *  rule of the person's list. */
export function leaveOut(own: Map<string, number>, max = FILES_MAX, room = 5): { rule: string; files: number }[] {
  type One = { p: string; files: number; rule: string };
  const all = new Map<string, number>();
  let over = -max;
  for (const [d, n] of own) { over += n; for (let p = d; p; p = p.slice(0, Math.max(0, p.lastIndexOf("/")))) all.set(p, (all.get(p) ?? 0) + n); }
  if (over <= 0 || room < 1) return [];
  const can: One[] = [...all].flatMap(([p, files]) => { const rule = files ? ruleOf(p) : null; return rule ? [{ p, files, rule }] : []; }).sort((a, b) => a.files - b.files || b.p.length - a.p.length);
  // (the largest that are in no other: when these aren't enough, none are)
  const said = new Set(can.map((x) => x.p)), top = can.filter((x) => { for (let i = x.p.indexOf("/"); i > 0; i = x.p.indexOf("/", i + 1)) if (said.has(x.p.slice(0, i))) return false; return true; }).slice(-Math.min(room, 5)).reverse();
  const sum = (l: One[]) => l.reduce((n, x) => n + x.files, 0);
  while (top.length > 1 && sum(top.slice(0, -1)) >= over) top.pop();
  if (sum(top) < over) return [];
  let best = top, least = sum(top), looks = 200_000;
  /** the first of `can` with so many files */
  const from = (n: number) => { let a = 0, b = can.length; while (a < b) { const m = (a + b) >> 1; if (can[m].files < n) a = m + 1; else b = m; } return a; };
  // (then fewer files, with one folder, with two…: the largest of them first, and the last is the smallest that's enough)
  const search = (out: One[], rest: number, more: number, most: number) => {
    for (let i = from(more === 1 ? rest : Math.ceil(rest / more)); i < can.length && looks-- > 0; i++) {
      const x = can[i];
      if (x.files > most || least - over <= (more === 1 ? x.files - rest : 0) || (more > 1 && x.files >= rest)) return;
      if (out.some((y) => inOne(x.p, y.p))) continue;
      if (more === 1) { best = [...out, x]; least = over + x.files - rest; return; }
      search([...out, x], rest - x.files, more - 1, x.files);
    }
  };
  for (let n = 1; n <= Math.min(room, 5); n++) search([], over, n, Infinity);
  return [...best].sort((a, b) => b.files - a.files).map(({ rule, files }) => ({ rule, files }));
}

/** Is this folder marked as a cache by its program (CACHEDIR.TAG)? */
function marked(dir: string): boolean {
  let fd: number;
  // (a pipe or a link of that name isn't one, and is never waited for)
  try { fd = openSync(join(dir, "CACHEDIR.TAG"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return false; }
  try { if (!fstatSync(fd).isFile()) return false; const b = Buffer.alloc(CACHEDIR.length); return readSync(fd, b, 0, b.length, 0) === b.length && b.toString("latin1") === CACHEDIR; }
  catch { return false; } finally { closeSync(fd); }
}

export type WalkOptions = {
  /** each file to be saved */
  file?: (f: Found) => void;
  /** each folder walked, with its path from the top and which one it is */
  folder?: (abs: string, rel: string, id: string) => void;
  /** each file or folder left out by a rule (the person's, or one of this file's), all of them: not what can't be read or saved */
  ruledOut?: (path: string) => void;
  /** each folder with nothing at all in it, when there's room for them */
  empty?: (rel: string) => void;
  ms?: number; max?: number; list?: number; signal?: AbortSignal;
  /** go on past what can be saved, and give how many files of that are right in each folder */
  own?: (rel: string, files: number) => void;
  /** only what's right in these folders: each file there is given to `each`, whether it can be saved or not */
  only?: { folders: Iterable<string>; each: (f: Found) => void };
};
/** Walk `root`. A folder's own files are to be saved when its list has room for all of them and for the folders in it that
 *  have something to save; else none of them (Left `full`). Known once all of it was seen, so `file` is called then. */
export async function walk(root: string, rules: Rules, o: WalkOptions = {}): Promise<Walked> {
  const out: Walked = { files: 0, bytes: 0, left: noneLeft(), stopped: null, counted: true, full: new Map(), wide: [], folders: 0, unknown: new Set(), unknownIds: new Set(), big: new Map() };
  const skip = matcher(rules.skip), end = o.ms ? Date.now() + o.ms : Infinity, max = o.max ?? FILES_MAX, most = o.list ?? LIST_MAX;
  /** (kept to twice as many, now and then cut to the largest) */
  const large: { path: string; size: number }[] = [], cut = (n: number) => { if (large.length > n) { large.sort((a, b) => b.size - a.size); large.length = BIGS; } };
  const big = (path: string, size: number) => { large.push({ path, size }); cut(2 * BIGS); };
  const why = new Map<LeftWhy, { why: LeftWhy; n: number; paths: string[] }>();
  const say = (path: string, w: LeftWhy, n = 1) => { let x = why.get(w); if (!x) why.set(w, (x = { why: w, n: 0, paths: [] })); x.n += n; if (x.paths.length < EACH) x.paths.push(path); if (w !== "other" && w !== "unreadable" && w !== "full") o.ruledOut?.(path); };
  const note = (path: string, why: Left["names"][number]["why"]) => { if (why !== "big") say(path, why); if (out.left.names.length < NAMED) out.left.names.push({ path, why }); };
  const lookAt = (abs: string) => { try { return idOf(lstatSync(abs)); } catch { return ""; } };
  const unknown = (rel: string, id: string) => { out.unknown.add(rel); if (id) out.unknownIds.add(id); };
  /** a folder (after the one it's in): how long its list is, its own files' part of that, how many and how big they are, and
   *  themselves, where they're asked for and may be saved */
  type Dir = { rel: string; up: Dir | null; list: number; own: number; n: number; bytes: number; files: Found[]; some: boolean; /** nothing at all is in it; it has nothing to save but folders like that; what these take in its list */ empty: boolean; bare: boolean; more: number };
  const dirs: Dir[] = [];
  /** files in folders that have room for them, whatever is in those below */
  let sure = 0;
  const stack: { rel: string; depth: number; up?: { id: string; dir: Dir } }[] = o.only ? [...o.only.folders].map((rel) => ({ rel, depth: 0 })) : [{ rel: "", depth: 0 }];
  let since = Date.now();
  /** now and then, something else's turn; true: the time given ran out */
  const late = async () => {
    if (Date.now() - since <= 20) return false;
    await new Promise<void>((r) => setImmediate(r)); since = Date.now();
    if (o.signal?.aborted) throw new Error("stopped");
    return since > end;
  };
  /** What there is to save in the folders seen: from the last, so that what's below one is known before it is. */
  const ended = (counted: boolean): Walked => {
    const full: Left["names"] = [], empty: string[] = [];
    let has = 0, bare = 0, wide = false;
    for (let i = dirs.length - 1; i >= 0; i--) {
      const d = dirs[i];
      if (d.n && d.list > most) {
        out.full.set(d.rel, d.n); out.left.full++; out.left.fullFiles += d.n; full.push({ path: d.rel || ".", why: "full" }); say(d.rel || ".", "full");
        d.list -= d.own; d.n = d.bytes = 0; d.files = [];
      }
      if (d.list > most) out.wide.push(d.rel);
      const entry = folderEntry(d.rel.slice(d.rel.lastIndexOf("/") + 1));
      if (d.empty) empty.push(d.rel);
      if (d.up && (d.n || d.some)) { has++; d.up.some = true; d.up.list += entry; }
      else if (d.up && (d.empty || d.bare)) { bare++; d.up.bare = true; d.up.more += entry; }
      if (d.list + d.more > most) wide = true;
      out.files += d.n; out.bytes += d.bytes;
    }
    if (why.size) out.left.out = [...why.values()];
    if (large.length) { cut(BIGS); out.left.bigs = large.sort((a, b) => b.size - a.size); }
    out.left.names = [...full.reverse(), ...out.left.names].slice(0, NAMED);
    out.counted = counted;
    out.stopped = out.files > max || out.files + has > 2 * max || out.wide.length ? "files" : counted ? null : "time";
    // (they never keep a file from being saved)
    if (empty.length && (wide || out.files + has + bare > 2 * max)) out.left.empty = empty.length;
    else if (out.stopped !== "files") for (const d of empty.reverse()) o.empty?.(d);
    for (const d of dirs) { if (d.n) o.own?.(d.rel, d.n); if (out.stopped !== "files") for (const f of d.files) o.file?.(f); }
    return out;
  };
  while (stack.length) {
    const { rel, depth, up } = stack.pop()!, abs = rel ? join(root, rel) : root, id = lookAt(abs);
    // (the host's own folder, whatever name led here)
    let real: string;
    try { real = realpathSync(abs); } catch (e) {
      // (the folder it's in may be listed but not entered: then nothing at all is known of what's in that)
      if (up && !id && (e as NodeJS.ErrnoException).code !== "ENOENT") unknown(up.dir.rel, up.id);
      out.left.unreadable++; unknown(rel, id); note(rel, "unreadable"); continue;
    }
    if (rules.never.some((n) => under(real, n))) { say(rel || ".", "own"); continue; }
    let names;
    try { names = readdirSync(abs, { withFileTypes: true }); } catch (e) {
      if (!rel) throw e;
      out.left.unreadable++; unknown(rel, id); note(rel, "unreadable"); continue;
    }
    if (rel && names.some((e) => e.name === "CACHEDIR.TAG") && marked(abs)) { out.left.folders++; say(rel, "made"); continue; }
    // (a virtual environment, whatever it's called)
    if (rel && names.some((e) => e.name === "pyvenv.cfg")) { out.left.folders++; say(rel, "made"); continue; }
    out.folders++;
    o.folder?.(abs, rel, id);
    const inHome = rules.homes.some((h) => under(real, h) && under(h, real));
    names.sort((a, b) => (a.name < b.name ? 1 : -1));
    const dir: Dir = { rel, up: up?.dir ?? null, list: 0, own: 0, n: 0, bytes: 0, files: [], some: false, empty: !!rel && !names.length, bare: false, more: 0 };
    // (one with nothing but what's never saved isn't empty)
    if (rel && names.length && names.every((e) => JUNK.test(e.name) && !e.isDirectory())) out.left.folders++;
    dirs.push(dir);
    let below = 0;
    for (const e of names) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (await late()) return ended(false);
      if (inHome && settings(join(real, e.name), rules.homes)) { if (e.isDirectory()) out.left.folders++; say(path, "setting"); continue; }
      if (JUNK.test(e.name) || skip(path, e.name)) { if (e.isDirectory()) out.left.folders++; say(path, JUNK.test(e.name) ? "junk" : "rule"); continue; }
      if (e.name === ".git" && !rules.git) { out.left.folders++; out.left.git = (out.left.git ?? 0) + 1; say(path, "git"); continue; }
      // (a name that isn't UTF-8 reads back with the replacement character: it can't be told from another)
      if (e.name.includes("\ufffd")) { out.left.unreadable++; note(path, "unreadable"); continue; }
      if (e.isDirectory()) {
        if (o.only) continue;
        if (REMADE.has(e.name)) { out.left.folders++; say(path, "made"); continue; }
        if (depth >= DEPTH_MAX) { out.left.unreadable++; note(path, "unreadable"); continue; }
        stack.push({ rel: path, depth: depth + 1, up: { id, dir } }); below += folderEntry(e.name);
        continue;
      }
      if (!e.isFile()) { out.left.other++; note(path, "other"); continue; }
      let st;
      // (gone since the listing, or in a folder that may be listed but not entered: that isn't gone)
      try { st = lstatSync(join(root, path)); } catch (x) {
        const c = (x as NodeJS.ErrnoException).code;
        if (c === "ENOENT" || c === "ENOTDIR") continue;
        out.left.unreadable++; note(path, "unreadable");
        unknown(rel, id);
        continue;
      }
      if (!st.isFile()) continue;
      const f: Found = { path, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, id: idOf(st), mode: st.mode & 0o7777 };
      if (o.only) { o.only.each(f); continue; }
      if (st.size > FILE_MAX) { out.left.big++; out.left.bigBytes += st.size; out.big.set(path, { id: f.id, ctimeMs: st.ctimeMs }); note(path, "big"); big(path, st.size); continue; }
      dir.n++; dir.bytes += st.size; dir.own += fileEntry(e.name, st.size);
      // (more than that, and they're left out, or it's more than can be saved: either way none of them is asked for)
      if (o.file && dir.own <= most && dir.n <= max) dir.files.push(f); else dir.files = [];
    }
    dir.list = dir.own;
    if (dir.own + below <= most && (sure += dir.n) > max && !o.own) return ended(false);
  }
  return ended(true);
}
