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
const DEPTH_MAX = 200, NAMED = 20;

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

/** One rule of the person's list, checked: as it's kept, or null. */
export function skipRule(s: unknown): string | null {
  if (typeof s !== "string" || s.length > 300 || /[\u0000-\u001f\u007f]/.test(s)) return null;
  const t = s.trim().replace(/^(\.?\/)+/, "").replace(/\/+$/, "");
  return t && !t.split("/").some((x) => !x || x === "." || x === "..") ? t : null;
}
function matcher(rules: string[]): (rel: string, name: string) => boolean {
  // (a pattern's names, each cut at its stars)
  const names = new Set<string>(), paths = new Set<string>(), globs: string[][][] = [];
  for (const r of rules) (r.includes("*") ? globs.push(r.split("/").map((n) => n.split("*"))) : (r.includes("/") ? paths : names).add(r));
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
export type Left = {
  /** files over FILE_MAX: how many, their bytes, and the first ones' names */
  big: number; bigBytes: number;
  /** links and other things that aren't files */
  other: number;
  /** files and folders that couldn't be read */
  unreadable: number;
  /** folders left out by a rule */
  folders: number;
  names: { path: string; why: "big" | "other" | "unreadable" }[];
};
export type Walked = {
  files: number; bytes: number; left: Left;
  /** it was stopped: too many files, or the time given ran out */
  stopped: "files" | "time" | null;
  /** folders walked (for the watch) */
  folders: number;
  /** folders of which something couldn't be read, so what's in them isn't known: nothing under these is taken as deleted
   *  ("": the whole folder's own files); and which ones they are (idOf): under another name since the last save, they're
   *  known by that */
  unknown: Set<string>; unknownIds: Set<string>;
  /** every file over FILE_MAX: which one it is, and when it last changed, its name too */
  big: Map<string, { id: string; ctimeMs: number }>;
};
export const noneLeft = (): Left => ({ big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] });

/** Is this folder marked as a cache by its program (CACHEDIR.TAG)? */
function marked(dir: string): boolean {
  let fd: number;
  // (a pipe or a link of that name isn't one, and is never waited for)
  try { fd = openSync(join(dir, "CACHEDIR.TAG"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return false; }
  try { if (!fstatSync(fd).isFile()) return false; const b = Buffer.alloc(CACHEDIR.length); return readSync(fd, b, 0, b.length, 0) === b.length && b.toString("latin1") === CACHEDIR; }
  catch { return false; } finally { closeSync(fd); }
}

/** Walk `root`, giving each file to be saved to `file` and each folder walked to `folder`, with its path from
 *  `root` and which one it is. */
export async function walk(root: string, rules: Rules, o: { file?: (f: Found) => void; folder?: (abs: string, rel: string, id: string) => void; ms?: number; max?: number; signal?: AbortSignal } = {}): Promise<Walked> {
  const out: Walked = { files: 0, bytes: 0, left: noneLeft(), stopped: null, folders: 0, unknown: new Set(), unknownIds: new Set(), big: new Map() };
  const skip = matcher(rules.skip), end = o.ms ? Date.now() + o.ms : Infinity, max = o.max ?? FILES_MAX;
  const note = (path: string, why: Left["names"][number]["why"]) => { if (out.left.names.length < NAMED) out.left.names.push({ path, why }); };
  const lookAt = (abs: string) => { try { return idOf(lstatSync(abs)); } catch { return ""; } };
  const unknown = (rel: string, id: string) => { out.unknown.add(rel); if (id) out.unknownIds.add(id); };
  const stack: { rel: string; depth: number; up?: { rel: string; id: string } }[] = [{ rel: "", depth: 0 }];
  let since = Date.now();
  while (stack.length) {
    const { rel, depth, up } = stack.pop()!, abs = rel ? join(root, rel) : root, id = lookAt(abs);
    // (the host's own folder, whatever name led here)
    let real: string;
    try { real = realpathSync(abs); } catch (e) {
      // (the folder it's in may be listed but not entered: then nothing at all is known of what's in that)
      if (up && !id && (e as NodeJS.ErrnoException).code !== "ENOENT") unknown(up.rel, up.id);
      out.left.unreadable++; unknown(rel, id); note(rel, "unreadable"); continue;
    }
    if (rules.never.some((n) => under(real, n))) continue;
    let names;
    try { names = readdirSync(abs, { withFileTypes: true }); } catch (e) {
      if (!rel) throw e;
      out.left.unreadable++; unknown(rel, id); note(rel, "unreadable"); continue;
    }
    if (rel && names.some((e) => e.name === "CACHEDIR.TAG") && marked(abs)) { out.left.folders++; continue; }
    // (a virtual environment, whatever it's called)
    if (rel && names.some((e) => e.name === "pyvenv.cfg")) { out.left.folders++; continue; }
    out.folders++;
    o.folder?.(abs, rel, id);
    const inHome = rules.homes.some((h) => under(real, h) && under(h, real));
    names.sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const e of names) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (Date.now() - since > 20) { await new Promise<void>((r) => setImmediate(r)); since = Date.now(); if (o.signal?.aborted) throw new Error("stopped"); if (since > end) { out.stopped = "time"; return out; } }
      if (inHome && settings(join(real, e.name), rules.homes)) { if (e.isDirectory()) out.left.folders++; continue; }
      if (JUNK.test(e.name) || skip(path, e.name)) { if (e.isDirectory()) out.left.folders++; continue; }
      if (e.name === ".git" && !rules.git) { out.left.folders++; continue; }
      // (a name that isn't UTF-8 reads back with the replacement character: it can't be told from another)
      if (e.name.includes("\ufffd")) { out.left.unreadable++; note(path, "unreadable"); continue; }
      if (e.isDirectory()) {
        if (REMADE.has(e.name)) { out.left.folders++; continue; }
        if (depth >= DEPTH_MAX) { out.left.unreadable++; note(path, "unreadable"); continue; }
        stack.push({ rel: path, depth: depth + 1, up: { rel, id } });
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
      if (st.size > FILE_MAX) { out.left.big++; out.left.bigBytes += st.size; out.big.set(path, { id: idOf(st), ctimeMs: st.ctimeMs }); note(path, "big"); continue; }
      if (out.files >= max) { out.stopped = "files"; return out; }
      out.files++; out.bytes += st.size;
      o.file?.({ path, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, id: idOf(st), mode: st.mode & 0o7777 });
    }
  }
  return out;
}
