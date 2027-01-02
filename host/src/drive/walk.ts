// What of a folder is saved (host/docs/drive.md, "What is saved"): a walk of it, by names and stats. It opens no file but
// a cache's mark and the programs of a Python environment, for how they start. Links are never followed. What's left out is
// counted, and the first of it named, so the person is told and never finds out when they need a file.
import { closeSync, constants, type Dirent, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { under } from "../files/place.ts";
import { settings } from "./settings.ts";

/** What the core reads or writes of a file at once (web/workspace/cloud-core.ts MAX_FILE_BYTES), and the most that a browser opens. A larger one
 *  is stored a part at a time (large.ts). */
export const FILE_MAX = 64 << 20;
/** More files than this aren't saved: their list alone would be too much for a browser to open. */
export const FILES_MAX = 300_000;
/** …but a folder that's put away is opened whole by a host alone, and a browser only opens the lists it shows: what the saving process has
 *  memory for (web/cloud/hostdrive/measure-away.mjs). Not measured yet: the same */
export const WHOLE_MAX = 300_000;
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
export const REMADE = new Set(["node_modules", "bower_components", "__pycache__", ".cache", ".venv", ".virtualenv", ".tox", ".nox", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".hypothesis", ".ipynb_checkpoints", ".parcel-cache", ".turbo", ".next", ".nuxt", ".svelte-kit", ".gradle", ".terraform", ".ccache", ".eggs", ".direnv", ".pnpm-store", ".npm", ".rustup", ".Trash", ".Trashes", ".fseventsd", ".Spotlight-V100", "$RECYCLE.BIN", "lost+found"]);
/** What nobody misses: the desktop's own, what an editor or this host is writing now, and a closed folder that's on its way back (away-run.ts). */
const JUNK = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\.sb-[0-9a-f]{12}\..*|\.nfs[0-9a-f]+|\.sagebrush-opening-[0-9a-f]{16})$/;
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
  /** the person's word on folders that look like something a program makes again, by their paths from the top: saved like any
   *  other; or left out, for as long as they look like that */
  keep?: string[]; drop?: string[];
  /** no rule but `never`, and these paths left out: a folder that's put away is saved whole (away.ts) */
  all?: { leave: string[] };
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
export type BigWhy = "list" | "changes" | "room" | "later";
export type Left = {
  /** files over FILE_MAX that this version doesn't have as they are now: how many, their bytes, and the largest (an older host doesn't say), with
   *  the reason: too many pieces for its folder's list; it was being written; no room for all of it; its turn comes with the next save (an older host stores none: no reason) */
  big: number; bigBytes: number; bigs?: { path: string; size: number; why?: BigWhy }[];
  /** one that's being written is tried again after a while as it is at one moment (an older host doesn't say so, and doesn't) */
  moments?: true;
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
  /** folders that look like something a program makes again, on which the person has said nothing (an older host doesn't say) */
  made?: Made;
  /** (the full folders first) */
  names: { path: string; why: "big" | "other" | "unreadable" | "full" }[];
};
/** Those: `was`: files of it are in the saved copy, and it goes on being saved until the person has said something; else it was
 *  marked as a cache, and is left out. `more`: at least so much, as not all of it was counted. All of the first kind first, then
 *  the largest; at most MADE of them, and `n` is how many there are. */
export type Made = { n: number; list: { path: string; files: number; bytes: number; more?: true; was: boolean }[] };
export type Walked = {
  /** as Left `made`, before anything of it is counted */
  made: { path: string; was: boolean }[];
  /** of Rules `drop`, those that are ordinary folders by now: they're saved, and that word is over */
  plain: string[];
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
  /** every file over FILE_MAX, also those given to `large`: which one it is, and when it last changed, its name too */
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

/** Is this folder marked as a cache by its program (CACHEDIR.TAG)? (A pipe or a link of that name isn't a mark, and is never
 *  waited for.) */
const marked = (dir: string): boolean => startOf(join(dir, "CACHEDIR.TAG"), CACHEDIR.length) === CACHEDIR;

/** Where a folder is in one that a program makes in the midst of a person's own: a Python environment's lib, include and
 *  programs, one Python's folder in its lib; cargo's. */
type Part = "lib" | "inc" | "bin" | "py" | "share" | "etc" | "cargo";
const PY = /^(python|pypy)\d[\d.]*t?$/;
/** Which part of an environment a folder right in it is. */
const partOf = (name: string): Part | undefined => (/^(lib|lib64|Lib)$/.test(name) ? "lib" : /^(include|Include)$/.test(name) ? "inc" : /^(bin|Scripts)$/.test(name) ? "bin" : name === "share" || name === "etc" ? name : undefined);
/** Whether the folder `name`, in that part, is made again whatever is beside it: installed packages; cargo's downloads. */
const surely = (part: Part | undefined, name: string) => ((part === "lib" || part === "py") && name === "site-packages") || (part === "cargo" && /^(registry|git)$/.test(name));
/** What programs put in an environment's bin beside Python's own, and packages in its share and etc. */
const BIN = /^((de)?activate([._].*)?|Activate\.ps1|pydoc\.bat|(python|pypy|pip|wheel|easy_install)[\w.-]*)$/;
const SHARE = /^(jupyter|man|doc|applications|icons|locale|python-wheels|bash-completion|fish|zsh)$/;

/** The start of a file, as Latin-1; "" when it can't be read. */
function startOf(path: string, n: number): string {
  let fd: number;
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return ""; }
  try { if (!fstatSync(fd).isFile()) return ""; const b = Buffer.alloc(n); return b.toString("latin1", 0, readSync(fd, b, 0, n, 0)); }
  catch { return ""; } finally { closeSync(fd); }
}
/** A program that a package installed: a compiled one, or a script that starts an environment's own Python. */
function installed(path: string): boolean {
  const s = startOf(path, 1024);
  return s.includes("\0") || (/^#!.*(\n.*)?[/\\](bin|Scripts)[/\\](python|pypy)/.test(s) && !/^#!\s*(\/usr(\/local)?|\/opt\/homebrew)?\/bin\/(python|pypy)/.test(s));
}
/** Is there nothing in this Python environment but what programs put there? (`python3 -m venv .` makes one in the midst of
 *  a person's project: that isn't left out for it. In doubt it's no.) */
function onlyMade(dir: string, names: Dirent[], part?: Part | "top"): boolean {
  return names.every((e) => {
    const at = join(dir, e.name), folder = e.isDirectory();
    if (JUNK.test(e.name) || (folder && REMADE.has(e.name)) || e.isSymbolicLink()) return true;
    if (part === "top" ? !folder && /^(pyvenv\.cfg|\.gitignore|CACHEDIR\.TAG|\.lock|pip-selfcheck\.json)$/.test(e.name) : part === "bin" ? !folder && (BIN.test(e.name) || installed(at)) : part === "share" ? SHARE.test(e.name) : part === "etc" ? e.name === "jupyter" : folder && (surely(part, e.name) || (part === "inc" && (PY.test(e.name) || e.name === "site")))) return true;
    const below = !folder ? undefined : part === "top" ? partOf(e.name) : part === "lib" && PY.test(e.name) ? "py" : undefined;
    if (!below) return false;
    try { return onlyMade(at, readdirSync(at, { withFileTypes: true }), below); } catch { return false; }
  });
}

export type WalkOptions = {
  /** each file to be saved */
  file?: (f: Found) => void;
  /** each file over FILE_MAX that its folder's list has room for: they're to be saved too, a part at a time. Without this they're left out */
  large?: (f: Found) => void;
  /** (tests only: over so many bytes instead of FILE_MAX) */
  over?: number;
  /** each folder walked, with its path from the top and which one it is */
  folder?: (abs: string, rel: string, id: string) => void;
  /** each symbolic link. Without this they're left out, and counted (Left `other`) */
  link?: (path: string) => void;
  /** each file or folder left out by a rule (the person's, or one of this file's), all of them: not what can't be read or saved */
  ruledOut?: (path: string) => void;
  /** whether files of this folder (its path from the top; which one it is) are in the saved copy: no rule of this file's takes
   *  it out of there by itself. It's walked like any other, and named in `made` */
  was?: (rel: string, id: string) => boolean;
  /** each folder left out by a rule of this file's for what programs make again */
  ours?: (rel: string) => void;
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
  const out: Walked = { files: 0, bytes: 0, left: noneLeft(), stopped: null, counted: true, full: new Map(), wide: [], folders: 0, unknown: new Set(), unknownIds: new Set(), big: new Map(), made: [], plain: [] };
  const all = rules.all, leave = new Set(all?.leave), skip = all ? (rel: string) => leave.has(rel) : matcher(rules.skip), end = o.ms ? Date.now() + o.ms : Infinity, max = o.max ?? FILES_MAX, most = o.list ?? LIST_MAX;
  const keep = new Set(rules.keep), drop = new Set(all ? [] : rules.drop);
  /** (kept to twice as many, now and then cut to the largest) */
  const large: NonNullable<Left["bigs"]> = [], cut = (n: number) => { if (large.length > n) { large.sort((a, b) => b.size - a.size); large.length = BIGS; } };
  const big = (path: string, size: number, why?: BigWhy) => { out.left.big++; out.left.bigBytes += size; note(path, "big"); large.push({ path, size, ...(why ? { why } : {}) }); cut(2 * BIGS); };
  const why = new Map<LeftWhy, { why: LeftWhy; n: number; paths: string[] }>();
  const say = (path: string, w: LeftWhy, n = 1) => { let x = why.get(w); if (!x) why.set(w, (x = { why: w, n: 0, paths: [] })); x.n += n; if (x.paths.length < EACH) x.paths.push(path); if (w !== "other" && w !== "unreadable" && w !== "full") o.ruledOut?.(path); };
  const note = (path: string, why: Left["names"][number]["why"]) => { if (why !== "big") say(path, why); if (out.left.names.length < NAMED) out.left.names.push({ path, why }); };
  /** Is this folder, which looks like something a program makes again, saved all the same? By the person's word; or as files of
   *  it are in the copy, which is said once for all that's in it (`within`: it was). If not, it's left out. (`tell`: it may hold
   *  the person's own, for all that's known; `inIt`: it's by what is in it, not by its name) */
  const first: string[] = [];
  const stays = (rel: string, id: string, within: boolean, tell: boolean, inIt = false): boolean => {
    if (keep.has(rel)) return true;
    if (drop.has(rel)) { out.left.folders++; say(rel, "rule"); return false; }
    if (o.was?.(rel, id)) { if (!within) out.made.push({ path: rel, was: true }); return true; }
    if (tell) out.made.push({ path: rel, was: false });
    if (inIt && first.length < EACH) first.push(rel);
    out.left.folders++; say(rel, "made"); o.ours?.(rel);
    return false;
  };
  const lookAt = (abs: string) => { try { return idOf(lstatSync(abs)); } catch { return ""; } };
  const unknown = (rel: string, id: string) => { out.unknown.add(rel); if (id) out.unknownIds.add(id); };
  /** a folder (after the one it's in): how long its list is, its own files' part of that, how many and how big they are, and
   *  themselves, where they're asked for and may be saved */
  type Dir = { rel: string; up: Dir | null; list: number; own: number; n: number; bytes: number; files: Found[]; large: Found[]; some: boolean; /** nothing at all is in it; it has nothing to save but folders like that; what these take in its list */ empty: boolean; bare: boolean; more: number };
  const dirs: Dir[] = [];
  /** files in folders that have room for them, whatever is in those below */
  let sure = 0;
  const stack: { rel: string; depth: number; part?: Part; /** it, or one it's in, is saved though it looks like something a program makes */ within?: boolean; up?: { id: string; dir: Dir } }[] = o.only ? [...o.only.folders].map((rel) => ({ rel, depth: 0 })) : [{ rel: "", depth: 0 }];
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
      // (as many of the large ones as its list has room for beside the rest, the smaller first: one that's too large by itself keeps no other out)
      if (d.large.length) {
        const entry = (f: Found) => fileEntry(f.path.slice(f.path.lastIndexOf("/") + 1), f.size), fit = d.list <= most;
        let more = d.large.reduce((n, f) => n + entry(f), 0);
        d.large.sort((a, b) => b.size - a.size);
        while (fit && d.list + more > most) { const f = d.large.shift()!; more -= entry(f); big(f.path, f.size, "list"); }
        d.list += more; d.own += more; d.n += d.large.length; d.bytes += d.large.reduce((n, f) => n + f.size, 0);
      }
      if (d.n && d.list > most) {
        out.full.set(d.rel, d.n); out.left.full++; out.left.fullFiles += d.n; full.push({ path: d.rel || ".", why: "full" }); say(d.rel || ".", "full");
        d.list -= d.own; d.n = d.bytes = 0; d.files = []; d.large = [];
      }
      if (d.list > most) out.wide.push(d.rel);
      const entry = folderEntry(d.rel.slice(d.rel.lastIndexOf("/") + 1));
      if (d.empty) empty.push(d.rel);
      if (d.up && (d.n || d.some)) { has++; d.up.some = true; d.up.list += entry; }
      else if (d.up && (d.empty || d.bare)) { bare++; d.up.bare = true; d.up.more += entry; }
      if (d.list + d.more > most) wide = true;
      out.files += d.n; out.bytes += d.bytes;
    }
    // (a cache by its mark, which may hold the person's own, and an environment are named before those known by their names)
    const x = why.get("made"), marked = new Set(out.made.map((m) => m.path));
    if (x && first.length) x.paths = [...new Set([...first.filter((p) => marked.has(p)), ...first, ...x.paths])].slice(0, EACH);
    if (why.size) out.left.out = [...why.values()];
    if (large.length) { cut(BIGS); out.left.bigs = large.sort((a, b) => b.size - a.size); }
    out.left.names = [...full.reverse(), ...out.left.names].slice(0, NAMED);
    out.counted = counted;
    out.stopped = out.files > max || out.files + has > 2 * max || out.wide.length ? "files" : counted ? null : "time";
    // (they never keep a file from being saved)
    if (empty.length && (wide || out.files + has + bare > 2 * max)) out.left.empty = empty.length;
    else if (out.stopped !== "files") for (const d of empty.reverse()) o.empty?.(d);
    for (const d of dirs) { if (d.n) o.own?.(d.rel, d.n); if (out.stopped !== "files") { for (const f of d.files) o.file?.(f); for (const f of d.large) o.large?.(f); } }
    return out;
  };
  while (stack.length) {
    const { rel, depth, up, part, within = false } = stack.pop()!, abs = rel ? join(root, rel) : root, id = lookAt(abs);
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
    // (a virtual environment, whatever it's called; one in the midst of a person's own files is walked, without its packages)
    const env = !all && !!rel && names.some((e) => e.name === "pyvenv.cfg" && e.isFile());
    const made = env ? onlyMade(abs, names, "top") : !all && !!rel && names.some((e) => e.name === "CACHEDIR.TAG") && marked(abs);
    if (made && !stays(rel, id, within, !env, true)) continue;
    if (!made && drop.has(rel)) out.plain.push(rel);
    out.folders++;
    o.folder?.(abs, rel, id);
    const inHome = !all && rules.homes.some((h) => under(real, h) && under(h, real));
    names.sort((a, b) => (a.name < b.name ? 1 : -1));
    const dir: Dir = { rel, up: up?.dir ?? null, list: 0, own: 0, n: 0, bytes: 0, files: [], large: [], some: false, empty: !!rel && !names.length, bare: false, more: 0 };
    // (one with nothing but what's never saved isn't empty)
    if (rel && !all && names.length && names.every((e) => JUNK.test(e.name) && !e.isDirectory())) out.left.folders++;
    dirs.push(dir);
    let below = 0;
    for (const e of names) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (await late()) return ended(false);
      if (inHome && settings(join(real, e.name), rules.homes)) { if (e.isDirectory()) out.left.folders++; say(path, "setting"); continue; }
      if ((!all && JUNK.test(e.name)) || skip(path, e.name)) { if (e.isDirectory()) out.left.folders++; say(path, JUNK.test(e.name) ? "junk" : "rule"); continue; }
      if (e.name === ".git" && !rules.git && !all) { out.left.folders++; out.left.git = (out.left.git ?? 0) + 1; say(path, "git"); continue; }
      // (a name that isn't UTF-8 reads back with the replacement character: it can't be told from another)
      if (e.name.includes("\ufffd")) { out.left.unreadable++; note(path, "unreadable"); continue; }
      if (e.isDirectory()) {
        if (o.only) continue;
        const again = !all && (REMADE.has(e.name) || surely(part, e.name));
        if (again && !stays(path, o.was ? lookAt(join(root, path)) : "", within || made, false)) continue;
        if (depth >= DEPTH_MAX) { out.left.unreadable++; note(path, "unreadable"); continue; }
        stack.push({ rel: path, depth: depth + 1, within: within || made || again, part: e.name === ".cargo" ? "cargo" : made ? undefined : env ? partOf(e.name) : part === "lib" && PY.test(e.name) ? "py" : undefined, up: { id, dir } }); below += folderEntry(e.name);
        continue;
      }
      // (cargo's sign-in: beside a project's own config.toml, which is saved)
      if (!all && part === "cargo" && /^credentials(\.toml)?$/.test(e.name)) { say(path, "setting"); continue; }
      if (o.link && e.isSymbolicLink()) { o.link(path); continue; }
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
      if (st.size > (o.over ?? FILE_MAX)) { out.big.set(path, { id: f.id, ctimeMs: st.ctimeMs }); if (o.large) dir.large.push(f); else big(path, st.size); continue; }
      dir.n++; dir.bytes += st.size; dir.own += fileEntry(e.name, st.size);
      // (more than that, and they're left out, or it's more than can be saved: either way none of them is asked for)
      if (o.file && dir.own <= most && dir.n <= max) dir.files.push(f); else dir.files = [];
    }
    dir.list = dir.own;
    if (dir.own + below <= most && (sure += dir.n) > max && !o.own) return ended(false);
  }
  return ended(true);
}

/** The most folders of Left `made` that are named; how many things are counted for them, in one and in all. */
const MADE = 20, MADE_ONE = 5000, MADE_ALL = 50_000;
/** How much is in the folders that a walk of `root` found to look like something a program makes: by names and stats, and no
 *  more of it than doesn't keep the save waiting. */
export async function madeOf(root: string, made: Walked["made"]): Promise<Made | undefined> {
  if (!made.length) return undefined;
  const list: Made["list"] = [];
  let all = MADE_ALL;
  for (const { path, was } of [...made].sort((a, b) => Number(b.was) - Number(a.was))) {
    const x: Made["list"][number] = { path, files: 0, bytes: 0, was }, stack = [join(root, path)];
    let n = Math.min(MADE_ONE, all);
    while (stack.length && n > 0) {
      const d = stack.pop()!;
      let names: Dirent[];
      try { names = readdirSync(d, { withFileTypes: true }); } catch { x.more = true; continue; }
      for (const e of names) {
        if (n-- <= 0) break;
        all--;
        if (e.isDirectory()) stack.push(join(d, e.name));
        else if (e.isFile()) try { x.bytes += lstatSync(join(d, e.name)).size; x.files++; } catch {}
      }
    }
    if (stack.length || n < 0 || all <= 0) x.more = true;
    list.push(x);
    await new Promise<void>((r) => setImmediate(r));
    if (all <= 0 && list.length >= MADE) break;
  }
  return { n: made.length, list: list.sort((a, b) => Number(b.was) - Number(a.was) || b.bytes - a.bytes || (a.path < b.path ? -1 : 1)).slice(0, MADE) };
}
