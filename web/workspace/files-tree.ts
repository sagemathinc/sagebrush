// The Files tree (spec r1, Dec 18 2026), in the sidebar, as VS Code has it: each place files live (This browser, a Cloud
// volume, a machine: the Files section's registered locations, web/workspace/locations.ts, each seen through
// place-io.ts's placeIOOf), each with a line saying whether it's live, read only or offline. Folders open and close as
// they're asked for, and an open folder follows what changes in it (the location's onChange). Files open beside the
// chat; every row has Copy address (the canonical `place:/path`, address.ts's addressOf).
// What it does to files: New (notebook, Markdown, LaTeX, whiteboard, whitespace, any file, folder), Upload (and drop),
// Rename (in place), Delete (to that place's Trash, with Undo), Cut, Copy and Paste (within a place by its own rename;
// across places by reading the file and writing it there), with Ctrl/Cmd+C, X, V and Delete on the focused tree.
// A place that's offline is greyed, with what was last seen of it (kept small, in this browser).
// Ported from the Agents prototype's files-tree.ts (its hosts' fs.* verbs and Cloud's store are the locations' verbs
// here; its Cloud History, host terminals and "Move to Cloud" parts are left for their own slices).
import { type Download, leftWords, type Moved, saveBlob } from "./place-download";
import { folderExpect, type FolderRow, type FolderExpect } from "./folder-expect";
import { byTree, sortTree } from "./name-order";
import { copyPath, extAt } from "./copy-name";
import { FILES_AT_KEY, FILES_BIG_KEY as BIGS, FILES_KEEP_KEY as KEEP, FILES_OPEN_KEY as OPEN, FILES_RECENT_KEY as RECENT, FILES_SEEN_KEY as SEEN } from "./hostlink/sign-out";
import { fileIcon, icon, isIcon } from "./icons";
import { sizeText } from "./size-text";

export type HostState = "connected" | "connecting" | "offline";
export type Entry = { name: string; kind: "file" | "dir" | "link"; size: number; mtime?: number; target?: string;
  /** which file it is and its version, where the place says (LocationEntry's id and version) */
  id?: string; version?: string;
  /** kept on this device, how much of it is here, a write on its way, what's wrong with it (LocationEntry's) */
  pinned?: boolean; cached?: "none" | "partial" | "all"; sending?: "uploading" | "pending" | "error"; error?: string };
/** What a change is meant for: the entry of this id, holding these bytes (locations.ts Expect); another there, refused. */
export type Expected = { id?: string; sha256?: string; folder?: FolderExpect };
/** A place the tree shows (one per registered location): its key (`place`, the location's id), its heading, its files,
 *  how it is (`state`, and its line's words; `quiet`: all is as it should be, so a dot says it, with the words in its
 *  title), its icon (one of icons.ts's, or a character), and whether the person can change files there. */
export type TreePlace = { place: string; label: string; io: PlaceIO; state: HostState; line: string; quiet?: boolean; /** connected, but not answering just now, or not all right (its line says what) */ slow?: boolean; /** what an empty one says instead of "(empty)" */ none?: string; icon?: string; writable: boolean; kind?: string; /** what it takes where it's stored, in few words ("12 MB used"), and what that counts */ used?: { text: string; title: string };
  /** its files are its saved copy's now (locations.ts `copied`): listed and opened, though it's offline */
  copied?: boolean;
  /** it can't be used until it's updated: said so, and never that it's offline */
  old?: boolean };
/** A file or folder of a place, as the tree names it: its place's key and its path there. */
export type TreeAddr = { place: string; path: string };
/** What the tree's Trash shows of a place's Trash: each entry's name, where it is in the Trash, the folder it was in
 *  (when the place says), when it went, its size; put back (what's said) and, a file, read to be shown. */
export type TrashItem = { name: string; path: string; from: string; time: number; size?: () => Promise<string>; restore: (() => Promise<string>) | null; restoreLabel?: string; read?: () => Promise<Uint8Array> };
export interface TreeHooks {
  /** the places, in the order they're drawn */
  places(): TreePlace[];
  /** a place dragged onto another one: put where that is, and drawn again (none: the places stand as they are) */
  arrange?(place: string, to: string): void;
  /** the window that tells about a place, which a click on its name opens, and what its title says of that (null: none,
   *  so the name opens and closes the place, as the rest of its row does) */
  about?(place: string): { hint: string; open(): void } | null;
  /** a file opened (from the tree: editable). `preview`: a single click in the tree, a preview tab (the next single
   *  click replaces it, as VS Code has it); `pin`: a double click, a normal tab */
  open(a: TreeAddr, how: { readOnly?: boolean; preview?: boolean; pin?: boolean; /** just made here */ made?: boolean }): void;
  /** a new notebook was named with Enter: the person writes in it next. `into`: it's being opened; `not`: it wasn't made */
  writes?(): { into(a: TreeAddr): void; not(): void };
  /** a file or folder about to be moved or renamed: what's open of it saved first (its tabs follow it after: moved) */
  moving?(a: TreeAddr, to: TreeAddr): Promise<(() => void) | undefined>;
  /** a file or folder about to be deleted: nothing more can be typed in what's open of it till `release`. `saved`: what was
   *  typed is saved, or can't be */
  deleting?(a: TreeAddr): { saved: Promise<unknown>; release(): void };
  /** A file or folder is back out of the Trash, where it was: what's still open of it goes on with it. */
  back?(at: TreeAddr): void;
  /** a file or folder moved or renamed (`from` → `to`, either a place's): its open tabs follow it */
  moved?(from: TreeAddr, to: TreeAddr): void;
  /** The rows hidden while the move to Trash is in progress. */
  trashing?(items: TreeAddr[], work: Promise<void>): void;
  /** After each successful move to Trash, including a partially successful selection. */
  trashed?(at: TreeAddr): void;
  /** files dragged from the tree (null: that drag is over), for the page's own places that take one */
  carries?(files: TreeAddr[] | null): void;
  /** what letting go here would do, said beside the pointer */
  dragSays?(e: DragEvent, text: string): void;
  /** a file opened beside an agent the person picks */
  beside?(a: TreeAddr): void;
  /** something said for a moment; answers whether that very notice is still there (not closed, replaced or over) */
  toast(text: string, o?: { ms?: number; undo?: () => unknown; near?: boolean }): () => boolean;
  copyText(text: string): void;
  /** a deleted file shown, read only, in `box` (a notebook as a notebook, Markdown drawn, text as text) */
  preview?(box: HTMLElement, name: string, bytes: Uint8Array): void;
  /** the deleted files of a place that this browser's Trash doesn't have, each given to `draw`, in `box` (null: none) */
  deleted?(place: string): ((box: HTMLElement, draw: (t: TrashItem, into: HTMLElement) => void) => void) | null;
  /** what shows a file's earlier versions, where its place keeps them for the person to look at (null: it doesn't) */
  earlier?(a: TreeAddr): (() => void) | null;
  /** the 3D view, where this page offers it: a folder's 3D view (`kind` "folder") and a notebook's View in 3D
   *  ("notebook"), by ⋯ and right-click */
  view3d?(a: TreeAddr, kind: "folder" | "notebook"): void;
  /** whether the 3D view opens a place's files (none: every place's) */
  view3dIn?(place: string): boolean;
  /** a place that holds some of its files on this device: how much, the person's to change (null: not so) */
  space?(place: string): (() => void) | null;
  /** a terminal in a folder, for the places whose computer has one (terminalIn) */
  terminal?(a: TreeAddr): void;
  terminalIn?(place: string): boolean;
  /** more to do with a place (its top), a folder or a file, in its menu */
  acts?(a: TreeAddr, kind: "place" | "folder" | "file"): { label: string; run: () => void; ext?: string }[];
  examples?(): void;
  /** New is near (its menu opened): what it opens with, loaded now */
  warm?(): void;
  /** the file shown beside the chat now, highlighted in the tree (null: none) */
  shown?(): TreeAddr | null;
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
export { sizeText };
const ago = (t: number) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };
const joinPath = (dir: string, name: string) => (dir === "/" ? "/" + name : `${dir}/${name}`);
const parentOf = (p: string) => p.replace(/\/[^/]*$/, "") || "/";
const baseOf = (p: string) => p.split("/").pop() || p;
const errText = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200);
const badName = (n: string) => !n || n === "." || n === ".." || /[/\x00-\x1f]/.test(n);
// (a place that doesn't say how large a file it takes (PlaceIO.maxBytes): files of up to 9 MB are written to it from
//  here)
const WRITE_MAX = 9_000_000;
/** the most files a folder dropped from the desktop is taken with (as many as a copied folder) */
const DROP_MAX = 20_000;
// ---- what this browser keeps (small): the listings last seen of each place's open folders (for when it's offline), the
//      places seen (each opens the first time it's seen)
const HIDDEN = "sb-files-hidden";
type Kept = { lists: Record<string, { at: number; entries: Entry[] }> };
const readJSON = <T>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? "null"); return v ?? d; } catch { return d; } };
const kept: Kept = (() => { const k = readJSON<Kept>(KEEP, { lists: {} }); return { lists: k.lists && typeof k.lists === "object" ? k.lists : {} }; })();
let keepTimer = 0;
function keep() {
  clearTimeout(keepTimer);
  keepTimer = window.setTimeout(() => {
    // (at most ~250 KB: the oldest listings go first)
    let text = JSON.stringify(kept);
    if (text.length > 250_000) {
      const keys = Object.keys(kept.lists).sort((a, b) => kept.lists[a].at - kept.lists[b].at);
      while (text.length > 250_000 && keys.length) { delete kept.lists[keys.shift()!]; text = JSON.stringify(kept); }
    }
    try { localStorage.setItem(KEEP, text); } catch {}
  }, 300);
}
/** Places that are gone for good (a host forgotten): what this page knows of them goes, so it's not written again (their
 *  records are hostlink/sign-out.ts's to clear). */
export function forgetPlaces(gone: (place: string) => boolean) { for (const f of forgetters) f((key) => gone(key.split("\u0000")[0])); }
const forgetters = new Set<(gone: (key: string) => boolean) => void>([(gone) => { for (const x of Object.keys(kept.lists)) if (gone(x)) { delete kept.lists[x]; keep(); } }]);
/** The files opened last (addresses, newest first): the @ picker shows them first. */
export function recentFiles(): string[] { const v = readJSON<string[]>(RECENT, []); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
/** The recent files' addresses, each made `f` of it (null: dropped): a file renamed, or gone. */
export function changeRecent(f: (t: string) => string | null) {
  const was = recentFiles(), now = [...new Set(was.map(f).filter((x): x is string => x !== null))];
  if (now.length !== was.length || now.some((x, i) => x !== was[i])) try { localStorage.setItem(RECENT, JSON.stringify(now)); } catch {}
}
/** A file opened: its address (the canonical text) first among the recent ones. */
export function noteRecent(t: string) {
  try { localStorage.setItem(RECENT, JSON.stringify([t, ...recentFiles().filter((x) => x !== t)].slice(0, 30))); } catch {}
}

// ---- a place's files: what the tree, the editors and Paste do with them
export interface PlaceIO {
  place: string;
  label: string;
  live(): boolean;
  /** whether a saved copy currently stands in for the place */
  saved?(): boolean;
  /** asked for by the person: connected now if it isn't; whether it is (locations.ts reach) */
  reach?(): Promise<boolean>;
  /** whether this browser keeps the file as it last read it there: opened from that while the place can't be reached */
  kept?(path: string): Promise<boolean>;
  /** whether the person can change files there now (absent: yes) */
  writable?(): boolean;
  list(path: string): Promise<{ entries: Entry[]; truncated?: boolean }>;
  /** every entry of a folder, or refused in words (absent: `list`, unless it says `truncated`); `live`: as the place has
   *  it now, never a saved copy's; `left`: how many links aren't among them, as they can't be followed */
  listWhole?(path: string, o?: { live?: boolean }): Promise<{ entries: Entry[]; left: number; links?: Map<string, string> }>;
  /** A page of a folder (a host's fs.list by pages: in the tree's order, every page of one `version` the same order;
   *  `hidden`: dot files counted and shown; `found`: where the names in `find` are). `full`: the host lists folders
   *  whole (an older host): its listing, as list() has it. */
  listPage?(path: string, o: { offset: number; limit: number; hidden: boolean; find?: string[] }): Promise<ListPage | { full: true; entries: Entry[]; truncated?: boolean }>;
  /** (`fresh`: shown from what this browser kept; settles once read live: true if it had changed) */
  read(path: string, o?: { live?: boolean }): Promise<{ bytes: Uint8Array; etag?: string; mime?: string; fresh?: Promise<boolean> }>;
  /** the file as another place keeps it (this browser's notebook as its .ipynb; absent: what `read` gives) */
  readOut?(path: string): Promise<{ bytes: Uint8Array; missing: number }>;
  /** a file of any size, or a folder as a .zip, to be saved to this device (absent: the place can't) */
  download?(path: string, folder: boolean, o: { signal: AbortSignal; moved: (m: Moved) => void }): Promise<Download>;
  /** written: `etag` the version it replaces (a conflict if the file isn't that one now); `create` only if it isn't there;
   *  `person`: made here by the person (New), not brought in (an upload, a copy);
   *  `queued`: told as soon as a read would find it (My files: queued for its next version, before that's saved) */
  write(path: string, bytes: Uint8Array, o?: { etag?: string; create?: boolean; person?: boolean; queued?: () => void }): Promise<{ etag?: string; conflict?: boolean; version?: string }>;
  exists(path: string): Promise<boolean>;
  /** each file's version now (null: not there), as `write` with `create` gives the one it made */
  versions?(paths: string[]): Promise<(string | null)[]>;
  /** why `path` can't be read here yet, while the place is up (Cloud: its folder's key not open yet, as while the
   *  account's keychain opens after a sign-in); null when it can */
  whyNot?(path: string): string | null;
  stat?(path: string): Promise<{ etag?: string; size?: number; kind?: string }>;
  /** `existed`: it was there already, where the place says so */
  mkdir(path: string): Promise<{ existed?: boolean } | void>;
  /** to the place's Trash; what undoes it */
  trash(path: string, expect?: Expected): Promise<() => Promise<unknown>>;
  /** its id after, where the place says */
  rename?(from: string, to: string, expect?: Expected): Promise<{ id?: string } | void>;
  /** a file copied within the place by its own means, with what its bytes alone don't carry (absent: read and written);
   *  `left`: how many of its pictures couldn't be */
  copy?(from: string, to: string, expect?: Expected): Promise<{ files?: number; bytes?: number; left?: number }>;
  /** whether what's at `path` is still the entry of this `id` */
  still?(path: string, id: string): Promise<boolean>;
  /** kept on this device, or no longer (absent: the place can't) */
  pin?(path: string, on: boolean): Promise<void>;
  /** Many writes into a place that saves versions (My files): queued, saved a batch at a time (a version per 500
   *  files or 64 MB, or at the end), not one version per file; done() saves what's left and waits for all of it.
   *  Only for what can't be there already (a folder this copy just made). Null: write one by one. */
  batch?(path: string): Batch | null;
  /** the canonical address of a path there (`place:/path`), or null if it has none */
  address?(path: string): string | null;
  /** what's in its Trash, where it has one */
  trashList?(): Promise<TrashItem[]>;
  /** told when anything in it may have changed; returns the unsubscribe */
  onChange?(cb: () => void): () => void;
  /** the largest file written to it from here (absent: WRITE_MAX) */
  maxBytes?: number;
}
export type ListPage = { entries: Entry[]; offset: number; total: number; version: string; found?: Record<string, number> };
export type Batch = { write(path: string, bytes: Uint8Array): void; mkdir(path: string): void; done(): Promise<void> };
/** A new notebook's .ipynb (nbformat 4): one empty code cell, in `mode`'s kernel (Python by default). What a new
 *  notebook is made with, and what an empty .ipynb (0 bytes) opens as. */
export function emptyNotebook(mode: "python" | "sage" = "python"): string {
  const ks = mode === "sage" ? { name: "sagemath", display_name: "SageMath", language: "sage" } : { name: "python3", display_name: "Python 3", language: "python" };
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  return JSON.stringify({ cells: [{ cell_type: "code", execution_count: null, id, metadata: {}, outputs: [], source: [] }], metadata: { kernelspec: ks, language_info: { name: ks.language } }, nbformat: 4, nbformat_minor: 5 }, null, 1) + "\n";
}
// (the names being written now by an upload, a paste or a drop (place, path), until each is there or has failed: two at
//  once never choose one name)
const claimed = new Set<string>();
// (the folders a stopped move is taking back now (place, path): what goes into one waits for it)
const clearing = new Map<string, Promise<void>>();
/** Run `write` at a name free in that folder: the name, else "name (copy).ext", "name (copy 2).ext", ... No other
 *  upload or paste from here takes it meanwhile. `from`: its copies from that one on (the names before it were refused,
 *  though none is there: one that only looks the same, say). */
async function atFreeName<T>(io: PlaceIO, to: string, write: (at: string) => Promise<T>, from = 0): Promise<T> {
  // (into a folder being taken back: once that's done)
  // (looked at again after each wait, so none begins between this and the name being claimed)
  for (;;) { let w: Promise<void> | undefined; for (let d = to; d !== "/" && !w; d = parentOf(d)) w = clearing.get(`${io.place}\u0000${d}`); if (!w) break; await w; }
  for (let i = from; i < 1000; i++) {
    const t = i ? copyPath(to, i) : to, key = `${io.place}\u0000${t}`;
    if (claimed.has(key)) continue;
    claimed.add(key);
    try { if (!(await io.exists(t))) return await write(t); } finally { claimed.delete(key); }
  }
  throw new Error("no free name for it");
}
/** A new file written under a free name; one refused (taken meanwhile, or too like one that's there): the next. */
async function writeFree(io: PlaceIO, to: string, bytes: Uint8Array): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const at = await atFreeName(io, to, async (t) => ((await io.write(t, bytes, { create: true })).conflict ? null : t), i);
    if (at) return at;
  }
  throw new Error("no free name for it");
}
/** All that's in a folder of `io`; refused if the place can't list it whole. What's copied, and checked before an original
 *  goes, is by this list, never by one cut short. `left`: its links that can't be followed, which aren't copied. */
async function wholeList(io: PlaceIO, path: string, live = false): Promise<{ entries: Entry[]; left: number; links?: Map<string, string> }> {
  if (io.listWhole) return io.listWhole(path, { live });
  const l = await io.list(path);
  if (l.truncated) throw new Error(`${baseOf(path)} has more files than ${io.label} can list`);
  const entries = l.entries.filter((e) => e.kind !== "link");
  return { entries, left: l.entries.length - entries.length };
}
/** How a copy is going: files and bytes so far; `tick` told after each file; `batch` its writes' (dst.batch). */
/** (`missing`: pictures that couldn't be read or copied, left out of a copy; `links`: those that can't be followed, left out of a copy or a move; `whole`: a move, which isn't made without them) */
/** (`made`: what it has made there: a folder (null), a file with the version it was written as (undefined: not known)) */
/** (`read`: each file's etag as it was read, a move's, checked before the original goes; `id`: which file it is, the one
 *  asked for, of the place's own copy) */
/** `rows`: a moved folder as it was copied, for the source to compare after taking it aside. `lists`: its folders as they
 *  were counted before anything was written, which are the ones copied. `live`: read from the place itself to the end: one
 *  that goes away meanwhile stops the copy, never finishes it from its saved copy. */
type Copying = { rows?: FolderRow[]; lists?: Lists; live?: boolean; made?: Map<string, string | null | undefined>; read?: Map<string, string | undefined>; id?: string; missing?: number; links?: number; whole?: boolean; files: number; bytes: number; tick?: (n: Copying) => void; batch?: Batch | null; cancelled?: () => boolean };
/** A file or folder copied from one place to another, by reading and writing; how many files and bytes. In a folder it
 *  made itself (`fresh`), its files are read a few at a time and written in the place's batches (My files: a version per
 *  batch, not per file: William, Dec 19, 175 files made 175 versions). */
async function copyAcross(src: PlaceIO, from: string, kind: string, dst: PlaceIO, to: string, n: Copying = { files: 0, bytes: 0 }, fresh = false, prefix: string | null = ""): Promise<Copying> {
  const b = fresh ? n.batch ?? null : null;
  if (kind === "dir") {
    // (a folder already there isn't this copy's)
    const had = !!n.made && (await dst.exists(to));
    const there = b ? null : (await dst.mkdir(to)) || null;
    if (!had && !there?.existed) n.made?.set(to, null);
    const { entries: es, left, links } = n.lists?.get(from) ?? await wholeList(src, from, n.live);
    // A link is copied as what it leads to, but the move takes only the link away.
    const child = (name: string) => prefix === null || links?.has(name) ? null : prefix + name;
    if (n.rows && prefix !== null) {
      for (const [name, version] of links ?? []) n.rows.push([prefix + name, -2, version]);
      for (const e of es) if (e.kind === "dir" && !links?.has(e.name)) n.rows.push([prefix + e.name, -1, ""]);
    }
    n.links = (n.links ?? 0) + left;
    // (its files a few at a time; its folders one after another)
    const files = es.filter((e) => e.kind !== "dir");
    let at = 0;
    // (one failed or cancelled: the others start no more, and those on their way are waited for, so nothing is written
    //  there after this has returned)
    let failed = false;
    const done = await Promise.allSettled(Array.from({ length: Math.min(6, files.length) }, async () => {
      try { while (at < files.length && !failed) {
        const e = files[at++];
        if (n.cancelled?.()) throw new Error("cancelled");
        if (n.files >= FILES_MAX) throw new Error(TOO_MANY);
        await copyAcross(src, joinPath(from, e.name), e.kind, dst, joinPath(to, e.name), n, true, child(e.name));
      } } catch (e) { failed = true; throw e; }
    }));
    const bad = done.find((x) => x.status === "rejected");
    if (bad) throw (bad as PromiseRejectedResult).reason;
    for (const e of es) if (e.kind === "dir") {
      if (n.cancelled?.()) throw new Error("cancelled");
      const name = child(e.name);
      await copyAcross(src, joinPath(from, e.name), e.kind, dst, joinPath(to, e.name), n, true, name === null ? null : name + "/");
    }
    return n;
  }
  // (within a place that copies its own files: by that, whole, as it keeps them)
  if (!b && src.place === dst.place && dst.copy) {
    const c = await dst.copy(from, to, n.id === undefined ? undefined : { id: n.id });
    n.files++; n.bytes += c.bytes ?? 0; n.missing = (n.missing ?? 0) + (c.left ?? 0);
    n.tick?.(n);
    return n;
  }
  // (to another place: the file as places keep it, never this browser's own record of it. A move's is read here first as
  //  well, for its etag: changed between the two, or after, and the original stays)
  const out = src.place !== dst.place ? src.readOut : undefined;
  const r = !out || n.read ? await src.read(from, { live: n.live }) : null;
  if (r) n.read?.set(from, r.etag);
  if (r && prefix !== null) n.rows?.push([prefix, r.bytes.length, r.etag ?? ""]);
  const whole = out ? await out(from) : null, bytes = whole ? whole.bytes : r!.bytes;
  if (whole?.missing) {
    if (n.whole) throw new Error(`${whole.missing === 1 ? "a picture" : `${whole.missing} pictures`} in ${baseOf(from)} can't be read here, so it stays (a copy can be made without)`);
    n.missing = (n.missing ?? 0) + whole.missing;
  }
  if (b) { b.write(to, bytes); n.made?.set(to, undefined); }
  else { const w = await dst.write(to, bytes, { create: true }); if (w.conflict) throw new Error(`${baseOf(to)} is already there, or a name that looks the same`); n.made?.set(to, w.version); }
  n.files++; n.bytes += bytes.length;
  n.tick?.(n);
  return n;
}
/** copyAcross, its writes batched where the place batches them, and all of them saved when it returns. */
async function copyAll(src: PlaceIO, from: string, kind: string, dst: PlaceIO, to: string, tick?: (n: Copying) => void, cancelled?: () => boolean, more: Pick<Copying, "rows" | "lists" | "live" | "whole" | "made" | "read" | "id"> = {}): Promise<Copying> {
  const n: Copying = { files: 0, bytes: 0, tick, cancelled, ...more, batch: kind === "dir" ? dst.batch?.(to) ?? null : null };
  // (a folder at a free name (Paste's, a drop's): nothing there to keep, so it's written whole in the batches too)
  try { await copyAcross(src, from, kind, dst, to, n, !!n.batch); }
  finally { if (n.batch) await n.batch.done(); }
  return n;
}
/** Throws unless the folder at `path` still holds exactly the files read from it, each as it was read, and the folders and
 *  links of `lists`: what a move across places copied, checked before the original goes. Its whole list is had again after
 *  the files are read, until nothing in it has changed since the list before. */
async function unchangedSince(io: PlaceIO, path: string, read: Map<string, string | undefined>, lists: Lists, cancelled?: () => boolean): Promise<void> {
  let before: Map<string, string | undefined> | null = null;
  for (let again = 0; again < 6; again++) {
    const now = new Map<string, string | undefined>();
    const walk = async (p: string): Promise<void> => {
      const was = lists.get(p), l = await wholeList(io, p, true);
      if (!was) throw new Error(`${baseOf(p)} was added to it meanwhile`);
      const dirs = new Set(l.entries.filter((e) => e.kind === "dir").map((e) => e.name));
      for (const e of was.entries) if (e.kind === "dir" && !dirs.has(e.name)) throw new Error(`${e.name} was moved or deleted meanwhile`);
      if (l.left !== was.left || (l.links?.size ?? 0) !== (was.links?.size ?? 0) || [...(l.links ?? [])].some(([name, version]) => was.links?.get(name) !== version)) throw new Error(`a link in ${baseOf(p)} was added, changed or deleted meanwhile`);
      for (const e of l.entries) { const q = joinPath(p, e.name); if (cancelled?.()) throw new Error("cancelled"); if (e.kind === "dir") await walk(q); else now.set(q, e.version); }
    };
    await walk(path);
    if (cancelled?.()) throw new Error("cancelled");
    for (const f of now.keys()) if (!read.has(f)) throw new Error(`${baseOf(f)} was added to it meanwhile`);
    if (now.size !== read.size) throw new Error("some of its files were moved or deleted meanwhile");
    const files = [...now.keys()].filter((f) => !before || before.get(f) !== now.get(f));
    if (before && !files.length) return;
    let at = 0;
    await Promise.all(Array.from({ length: Math.min(6, files.length) }, async () => {
      while (at < files.length) {
        const f = files[at++];
        if (cancelled?.()) throw new Error("cancelled");
        if ((await io.read(f)).etag !== read.get(f)) throw new Error(`${baseOf(f)} was changed meanwhile`);
      }
    }));
    before = now;
  }
  throw new Error("its files kept changing");
}
/** Throws unless all that a move made in `io` is still there by its name: looked at once more before the original goes. */
async function allThere(io: PlaceIO, made: NonNullable<Copying["made"]>): Promise<void> {
  const by = new Map<string, string[]>();
  for (const p of made.keys()) { const d = parentOf(p), l = by.get(d); if (l) l.push(baseOf(p)); else by.set(d, [baseOf(p)]); }
  for (const [dir, names] of by) {
    // (a place may keep a name's accents written another way)
    const has = new Set((await wholeList(io, dir, true)).entries.map((e) => e.name.normalize("NFC")));
    for (const name of names) if (!has.has(name.normalize("NFC"))) throw new Error(`${name} isn't in the copy in ${io.label} any more`);
  }
}
/** Whether the place itself has something at `path` now, asked for a few seconds; false: it hasn't, or doesn't answer. */
async function hasIt(io: PlaceIO, path: string): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000));
    if (await wholeList(io, parentOf(path), true).then((l) => l.entries.some((e) => e.name === baseOf(path)), () => false)) return true;
  }
  return false;
}
/** What a stopped move had made in `io` (`made`, the folder `to` first), to its Trash: only that, and only what nobody
 *  has changed since. The folder as one where all in it is the move's; with anything else in it (another move's file, an
 *  edit), file by file, and the folders left empty. True if something else is there, which stays. */
async function takeBack(io: PlaceIO, to: string, made: NonNullable<Copying["made"]>): Promise<boolean> {
  if (!made.size) return false;
  const key = `${io.place}\u0000${to}`;
  let done = () => {};
  clearing.set(key, new Promise<void>((r) => (done = r)));
  // (what is on its way into it already: an upload, a paste, another move. What comes after this waits)
  const coming = [...claimed].filter((x) => x.startsWith(key + "/"));
  try {
    // (each folder by its live list, with the versions that list gives)
    const rows: FolderRow[] = [], files: string[] = [], dirs: string[] = [];
    const only = async (dir: string): Promise<boolean> => {
      const l = await wholeList(io, dir, true).catch(() => null), own = made.get(dir) === null;
      if (!l) return false;
      // (a folder that isn't the move's stays, and what the move wrote in it goes)
      let clean = own && !l.left && !l.links?.size;
      for (const e of l.entries) {
        const p = joinPath(dir, e.name), rel = p.slice(to.length + 1);
        if (l.links?.has(e.name)) continue;
        if (e.kind === "dir" && made.get(p) === null) {
          rows.push([rel, -1, ""]);
          if (!(await only(p))) clean = false;
        } else if (e.kind === "file" && e.version !== undefined && made.get(p) === e.version) {
          rows.push([rel, e.size, e.version]);
          files.push(p);
        } else {
          clean = false;
          if (e.kind === "dir" && [...made.keys()].some((x) => x.startsWith(p + "/"))) await only(p);
        }
      }
      if (own) dirs.push(dir);
      return clean;
    };
    const whole = await only(to) && !coming.length && rows.length + 1 === made.size;
    // Recheck files reported as ours, in batches. No answer means no cleanup.
    const mine: string[] = [];
    for (let i = 0; io.versions && i < files.length; i += 200) {
      const part = files.slice(i, i + 200), versions = await io.versions(part);
      part.forEach((p, j) => { if (versions[j] === made.get(p)) mine.push(p); });
    }
    if (whole && mine.length === files.length) {
      await io.trash(to, { folder: await folderExpect(rows) });
      return false;
    }
    // (something else is here too: it stays, and only the unchanged files go)
    for (const p of mine) await io.trash(p).catch(() => {});
    const empty = await folderExpect([]);
    for (const p of dirs) {
      const l = await wholeList(io, p, true).catch(() => null);
      if (l && !l.left && !l.links?.size && !l.entries.length && !coming.some((x) => x.startsWith(`${io.place}\u0000${p}/`))) await io.trash(p, { folder: empty }).catch(() => {});
    }
    return await io.exists(to);
  } finally { clearing.delete(key); done(); }
}
const FILES_MAX = 20_000;
type Lists = Map<string, Awaited<ReturnType<typeof wholeList>>>;
/** How many files are under `path` (a folder), each folder's list had whole: a copy's "42 of 175"; and those lists, which
 *  the copy is made by. Refused, before anything is written, where one can't be, or they're more than are copied at once. */
async function countFiles(io: PlaceIO, path: string, live: boolean, cancelled: () => boolean): Promise<{ total: number; lists: Lists }> {
  let total = 0;
  const lists: Lists = new Map();
  const walk = async (p: string): Promise<void> => {
    if (cancelled()) throw new Error("cancelled");
    const l = await wholeList(io, p, live);
    lists.set(p, l);
    for (const e of l.entries) { if (e.kind === "dir") await walk(joinPath(p, e.name)); else if (++total > FILES_MAX) throw new Error(TOO_MANY); }
  };
  await walk(path);
  return { total, lists };
}
const TOO_MANY = `more than ${FILES_MAX.toLocaleString("en")} files: copy fewer at once`;

type Clip = { cut: boolean; items: { place: string; path: string; kind: string; size: number; id?: string; /** its version as it was shown when it was cut, copied or dragged, where the place says */ version?: string }[] };
type Row = { key: string; place: string; path: string; kind: "place" | "dir" | "file" | "link" | "note" | "trash" | "slot"; depth: number; name: string; size?: number; off: boolean; editing?: Editing; target?: string; action?: { label: string; run: () => void }; pending?: boolean; pendingWhat?: string;
  /** a host's folder in Cloud: its line, and its lock's words */
  status?: string; lock?: string;
  /** a folder: how many entries it has, when that's known (a large one says so: "huge (100,000 items)") */
  count?: number;
  /** a row of a folder listed by pages: its index there (a "slot" is one not fetched yet; its `path` is the folder's) */
  at?: number;
  /** the file shown beside the chat */
  shown?: boolean;
  /** the entry as listed (which file it is, where it is, what's wrong with it) */
  entry?: Entry };
/** A name being typed in the tree: a rename, or a new file or folder (`initial`: the name offered, e.g. Untitled.ipynb) */
type Editing = { kind: "rename" | "file" | "folder"; place: string; dir: string; path?: string; initial?: string; whole?: boolean;
  /** a rename: which file it is (its entry's id when the name was asked for); each asking its own number */
  id?: string; was?: Row["kind"]; n?: number;
  /** left by a click elsewhere, not Enter: not asked again */
  left?: boolean };
/** What "+" makes in a folder: a notebook, a Markdown file, a LaTeX document, a whiteboard, a whitespace, any file
 *  (named by the person), a folder */
export type NewKind = "notebook" | "markdown" | "latex" | "whiteboard" | "whitespace" | "file" | "folder";
const NEW_NAME: Record<NewKind, [string, string]> = { notebook: ["Untitled", ".ipynb"], markdown: ["Untitled", ".md"], latex: ["Untitled", ".tex"], whiteboard: ["Untitled", ".board.json"], whitespace: ["Untitled", ".space.json"], file: ["untitled", ".txt"], folder: ["New folder", ""] };
/** The New section, one list for every place it's shown (William, Dec 19: the "+" menu and ⋯ had drifted apart): Files'
 *  "+" and each folder's, ⋯ and right-click on a row. The same items in the same order, in sentence case; an ellipsis
 *  exactly where the item asks for more (a name typed whole, a file chosen, an example picked); the extension made, as
 *  quiet text on the right of a menu's item. `null`: the rule between making and bringing in. */
export type NewKey = NewKind | "upload" | "examples";
export const NEW_SECTION: ({ key: NewKey; label: string; ext?: string; title: string } | null)[] = [
  { key: "notebook", label: "New notebook", ext: ".ipynb", title: "A Jupyter notebook: code and its output, math and text" },
  { key: "markdown", label: "New Markdown file", ext: ".md", title: "A Markdown document, with math" },
  { key: "latex", label: "New LaTeX document", ext: ".tex", title: "A LaTeX document, built in this browser as you type" },
  { key: "whiteboard", label: "New whiteboard", ext: ".board.json", title: "A whiteboard: notes, math and code on an endless page" },
  { key: "whitespace", label: "New whitespace (3D)", ext: ".space.json", title: "A whitespace: notes, math and code as a space in 3D, to walk or fly through" },
  { key: "file", label: "New file…", title: "A file of any kind: type its whole name" },
  { key: "folder", label: "New folder", title: "A folder" },
  null,
  { key: "upload", label: "Upload…", title: "Files from this computer" },
  { key: "examples", label: "Examples…", title: "Notebooks, whiteboards and documents to start from" },
];
/** A new LaTeX document's text (as Home's New LaTeX document makes it). */
export const NEW_TEX = "\\documentclass{article}\n\\begin{document}\n\n\\end{document}\n";
/** A new whitespace's text (New whitespace (3D)): one note, saying what to do (web/space/format.md). */
export const NEW_SPACE = JSON.stringify({
  format: "sagebrush-space", version: 1, title: "A new whitespace",
  nodes: [{ id: "start", kind: "note", title: "Start here", group: "notes",
    text: "# A new whitespace\n\nA board in 3D. Press **I** (or **Edit**) to add notes and code, link them and move them around; notes are Markdown with math, such as $e^{i\\pi} + 1 = 0$.\n\n**Save** writes it back to this file." }],
  edges: [], selected: null,
}, null, 1) + "\n";
/** A new whiteboard's text (New whiteboard): an empty board (web/board-format.md). */
export const NEW_BOARD = JSON.stringify({ format: "sagebrush-board", version: 1, title: "Untitled", nodes: [], edges: [] }, null, 1) + "\n";
/** A new file's first bytes: a notebook is a real one (nbformat 4, one empty code cell), a LaTeX document, a whiteboard
 *  and a whitespace their first text, the rest empty. */
const firstBytes = (name: string) => (/\.ipynb$/i.test(name) ? new TextEncoder().encode(emptyNotebook()) : /\.tex$/i.test(name) ? new TextEncoder().encode(NEW_TEX) : /\.space\.json$/i.test(name) ? new TextEncoder().encode(NEW_SPACE) : /\.board\.json$/i.test(name) ? new TextEncoder().encode(NEW_BOARD.replace('"Untitled"', () => JSON.stringify(name.replace(/\.board\.json$/i, "") || "Untitled"))) : new Uint8Array());
const DND = "application/x-sb-files";
/** …and the type of a place dragged among the places: no file */
const PLACE = "application/x-sb-place";
/** The drag going on in this browser: a mark made for that one drag, kept in this site's storage (which no other site
 *  reads) while it lasts. A drop of DND from another tab of this site carries it, once; one without it (any page can set
 *  a drag's types) is ignored, and what a page it passed over read of it is no use after. */
const DND_MARK = "sb-files-drag-v2";
function dragMark(): string {
  const mark = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
  try { localStorage.setItem(DND_MARK, mark); localStorage.removeItem("sb-files-dnd-token-v1"); } catch {}
  return mark;
}
/** Whether `mark` is the drag's going on; it is used up by asking. */
function takeDragMark(mark: string): boolean {
  try { const m = localStorage.getItem(DND_MARK); if (!m || m !== mark) return false; localStorage.removeItem(DND_MARK); return true; } catch { return false; }
}
/** A drag's items, each checked: a place the tree has, a file, folder or link, a clean absolute path; null if any isn't
 *  (or there are none, or too many). */
function dragItems(v: unknown, places: string[]): Clip["items"] | null {
  if (!Array.isArray(v) || !v.length || v.length > 1000) return null;
  const out: Clip["items"] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") return null;
    const { place, path, kind, size, id, version } = x as Record<string, unknown>;
    if (typeof place !== "string" || !places.includes(place)) return null;
    if (kind !== "file" && kind !== "dir" && kind !== "link") return null;
    if (typeof path !== "string" || !path.startsWith("/") || path === "/" || path.length > 4096 || /[\u0000-\u001f\u007f]/.test(path) || path.split("/").slice(1).some((n) => !n || n === "." || n === "..")) return null;
    if ([id, version].some((v) => v !== undefined && (typeof v !== "string" || v.length > 1000))) return null;
    out.push({ place, path, kind, ...(id !== undefined ? { id: id as string } : {}), ...(version !== undefined ? { version: version as string } : {}), size: typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : 0 });
  }
  return out;
}

export function createFiles(page: TreeHooks) {
  // (the Undo of the last thing said here, while that shows: Ctrl+Z in the list is a press on it)
  let undoing: { run: () => unknown; shown: () => boolean } | null = null;
  const hooks: TreeHooks = Object.create(page, { toast: { value: ((text, o) => {
    let done = false;
    const run = o?.undo && (() => { if (done) return; done = true; undoing = null; return o.undo!(); });
    const shown = page.toast(text, run ? { ...o, undo: run } : o);
    undoing = run ? { run, shown } : null;
    return shown;
  }) satisfies TreeHooks["toast"] } });
  /** A place by its key: its files, how it's doing. */
  function placeOf(name: string): { io: PlaceIO; pl: TreePlace } | null {
    const pl = hooks.places().find((p) => p.place === name);
    return pl ? { io: pl.io, pl } : null;
  }
  const placeNames = () => hooks.places().map((p) => p.place);
  const labelOf = (place: string) => placeOf(place)?.pl.label ?? place;
  // (every place's files start at its top)
  const rootOf = (place: string) => (placeOf(place) ? "/" : null);
  // ---- listings: in memory, and the open folders' kept for when a host is offline. A host's folder is listed by pages
  //      (Dec 19 2026: a folder of 100,000 files): its first page, then each page as it's scrolled into view (`paged`:
  //      the host's order and count, the entries fetched so far by index); Cloud's are listed whole (decoded once).
  type Pages = { total: number; version: string; hidden: boolean; slots: (Entry | undefined)[]; asked: Set<number> };
  type Listing = { entries: Entry[]; truncated?: boolean; paged?: Pages };
  const lists = new Map<string, Listing | "loading" | { error: string }>();
  const PAGE = 500;
  const pagedOf = (key: string) => { const l = lists.get(key); return l && typeof l === "object" && "entries" in l ? l.paged ?? null : null; };
  /** A folder's entries, when it's listed: the count (a paged one's total), else undefined. */
  const countOf = (key: string) => { const l = lists.get(key); return l && typeof l === "object" && "entries" in l ? (l.paged ? l.paged.total : l.entries.length) : undefined; };
  // (the large folders seen (1,000 entries or more), with their counts, kept in this browser: "Loading 100,000 entries…"
  //  while one is listed again, and its count on its row before)
  const BIG = 1000;
  const bigSeen: Record<string, number> = (() => { const v = readJSON<Record<string, number>>(BIGS, {}); return v && typeof v === "object" ? v : {}; })();
  const noteCount = (key: string, n: number) => {
    if ((n >= BIG ? bigSeen[key] === n : !(key in bigSeen))) return;
    if (n >= BIG) bigSeen[key] = n; else delete bigSeen[key];
    const ks = Object.keys(bigSeen); for (const x of ks.slice(0, Math.max(0, ks.length - 200))) delete bigSeen[x];
    try { localStorage.setItem(BIGS, JSON.stringify(bigSeen)); } catch {}
  };
  /** What a folder being listed says: how many entries it's loading, when known; how much a large one has to decode. */
  const loadingText = (place: string, path: string) => {
    const n = bigSeen[k(place, path)];
    if (n) return `Loading ${n.toLocaleString("en")} entries…`;
    return "Loading…";
  };
  // (a file or folder just made here, shown at once and kept shown until a listing has it: a listing asked for before it
  //  was made, or Cloud's from the drive before the sync, never makes it blink out)
  const pendingNew = new Map<string, { place: string; dir: string; entry: Entry; at: number; what?: string }>();
  // (a file or folder being moved: hidden where it was at once, shown where it goes (greyed, "moving…"), until it's
  //  done; put back, with a toast, if it fails (William, Dec 19: a move "took about 10s for anything to happen"))
  const movingAway = new Map<string, number>();
  // ---- transfers running (William, Dec 19: the progress toast sat "right in the middle of the document I'm looking
  //      at"): shown in the Files panel, a strip at its foot (a thin bar, what and how far, Cancel, and ✕ to hide it
  //      while it goes on), the target folder's row, and Files' Activity; one short toast near the panel at the end
  type Transfer = { id: number; what: string; done: number; total: number; bytes: number; /** the bytes there are in all, where that's known */ size?: number; /** stops it at once (absent: it ends after the file it's on) */ stop?: () => void; started: number; hidden: boolean; cancelled: boolean };
  const transfers = new Map<number, Transfer>();
  let transferSeq = 0;
  const transferWatchers = new Set<() => void>();
  const stripSlot = el("div", "ft-transfers");
  const howFar = (t: Transfer) => (t.size !== undefined && t.total === 1 ? "" : `${t.total ? `${t.done.toLocaleString("en")} of ${t.total.toLocaleString("en")} files` : `${t.done.toLocaleString("en")} files`}${t.bytes ? ", " : ""}`) + (t.size ? `${sizeText(t.bytes)} of ${sizeText(t.size)}` : t.bytes ? sizeText(t.bytes) : "");
  // (each one's row stays the same as it moves, many times a second: a press on Cancel is never lost with it)
  type Strip = { row: HTMLElement; bar: HTMLElement; fill: HTMLElement; text: HTMLElement; cancel: HTMLButtonElement };
  const strips = new Map<number, Strip>();
  function stripOf(t: Transfer): Strip {
    const had = strips.get(t.id);
    if (had) return had;
    const row = el("div", "ft-transfer");
    row.dataset.transfer = String(t.id);
    const bar = el("div", "ft-transfer-bar"), fill = el("div", "ft-transfer-fill"), text = el("span", "ft-transfer-text");
    bar.append(fill);
    const cancel = el("button", "ft-transfer-cancel", "Cancel"); cancel.type = "button"; cancel.title = t.stop ? "Stop it" : "Stop it after the file it's on (what's copied stays)";
    cancel.onclick = () => cancelTransfer(t.id);
    const hide = el("button", "ft-transfer-hide", "✕"); hide.type = "button"; hide.title = "Hide this (it goes on; Files' Activity shows it)"; hide.setAttribute("aria-label", hide.title);
    hide.onclick = () => { t.hidden = true; drawStrip(); };
    row.append(bar, text, cancel, hide);
    const s: Strip = { row, bar, fill, text, cancel };
    strips.set(t.id, s);
    return s;
  }
  function drawStrip() {
    const shown = [...transfers.values()].filter((t) => !t.hidden && Date.now() - t.started >= 400);
    for (const id of [...strips.keys()]) if (!shown.some((t) => t.id === id)) { strips.get(id)!.row.remove(); strips.delete(id); }
    for (const t of shown) {
      const { row, bar, fill, text, cancel } = stripOf(t);
      fill.style.width = t.size || t.total ? `${Math.min(100, Math.round((100 * (t.size ? t.bytes / t.size : t.done / t.total))))}%` : "0%";
      bar.classList.toggle("busy", !t.total);
      text.textContent = t.cancelled ? `${t.what}: cancelling…` : `${t.what}: ${howFar(t)}…`;
      cancel.disabled = t.cancelled;
      if (!row.isConnected) stripSlot.append(row);
    }
    for (const f of transferWatchers) try { f(); } catch {}
  }
  const beginTransfer = (what: string): Transfer => { const t: Transfer = { id: ++transferSeq, what, done: 0, total: 0, bytes: 0, started: Date.now(), hidden: false, cancelled: false }; transfers.set(t.id, t); setTimeout(drawStrip, 450); return t; };
  let stripFrame = 0;
  const transferMoved = () => { if (!stripFrame) stripFrame = requestAnimationFrame(() => { stripFrame = 0; drawStrip(); }); };
  const endTransfer = (t: Transfer) => { transfers.delete(t.id); drawStrip(); };
  function cancelTransfer(id: number) { const t = transfers.get(id); if (t) { t.cancelled = true; t.stop?.(); drawStrip(); } }
  /** folders a copy is filling now (their keys): never "(empty)" while it does */
  const filling = new Set<string>();
  const inFilling = (place: string, path: string) => { for (const f of filling) { const [pl, pa] = f.split("\u0000"); if (pl === place && (path === pa || path.startsWith(pa + "/"))) return true; } return false; };
  const k = (place: string, path: string) => `${place}\u0000${path}`;
  const open = new Set<string>(readJSON<string[]>(OPEN, []));
  const saveOpen = () => { try { localStorage.setItem(OPEN, JSON.stringify([...open].slice(-300))); } catch {} };
  let showHidden = (() => { try { return localStorage.getItem(HIDDEN) === "1"; } catch { return false; } })();
  /** A folder listed (again); `reveal`: a name in it to scroll to once it's drawn (a file renamed: in its new place in
   *  the order, maybe a page not fetched yet). */
  // (each asked for numbered: an older one answering late never replaces a newer one's, nor does one of a place that has
  //  been registered anew since)
  let asked = 0;
  const answered = new Map<string, number>();
  /** those read before their place went out of reach, till they're read again */
  const older = new Set<string>();
  async function load(place: string, path: string, reveal?: string, again = false): Promise<boolean> {
    const p = placeOf(place);
    // (`again`: asked for by the person, or the network is back: an offline place is tried, which is how it says it's back)
    if (!p || !p.io.live() && !again) return false;
    const key = k(place, path), nth = ++asked;
    const late = () => placeOf(place)?.io !== p.io || (answered.get(key) ?? 0) > nth;
    if (!lists.has(key)) lists.set(key, "loading");
    try {
      // (what's shown being made or moved here: found in the host's whole listing, not only in the page fetched)
      const pre = path === "/" ? key : key + "/";
      const names = [...(reveal ? [reveal] : []), ...[...pendingNew.values()].filter((pn) => pn.place === place && pn.dir === path).map((pn) => pn.entry.name),
        ...[...movingAway.keys()].filter((mk) => mk.startsWith(pre) && !mk.slice(pre.length).includes("/")).map((mk) => mk.slice(pre.length))];
      let r: Listing, has: (name: string) => boolean;
      const hidden = showHidden, first = p.io.listPage ? await p.io.listPage(path, { offset: 0, limit: PAGE, hidden, find: names.slice(0, 50) }) : null;
      if (late()) return true;
      if (first && !("full" in first) && first.total > first.entries.length) {
        // (a large folder: its first page now, the rest as it's scrolled to; the pages on screen now asked for again)
        const pg: Pages = { total: first.total, version: first.version, hidden, slots: new Array(first.total), asked: new Set([0]) };
        first.entries.forEach((e, i) => { pg.slots[first.offset + i] = e; });
        // (listed before: with it the pages of what's selected, focused or open there, so that those rows stay)
        const held = pagesHeld(key, first.total);
        for (let j = 0; j < held.length; j += 4) await Promise.all(held.slice(j, j + 4).map(async (i) => {
          const x = await p.io.listPage!(path, { offset: i * PAGE, limit: PAGE, hidden }).catch(() => null);
          if (x && !("full" in x) && x.version === pg.version && x.total === pg.total) { pg.asked.add(i); x.entries.forEach((e, n) => { pg.slots[x.offset + n] = e; }); }
        }));
        if (late()) return true;
        // (hidden files shown or hidden meanwhile: this is the other list)
        if (hidden !== showHidden) return load(place, path, reveal, again);
        r = { entries: pg.slots.filter((e): e is Entry => !!e), paged: pg };
        const found = first.found ?? {};
        has = (n) => n in found || r.entries.some((e) => e.name === n);
        const shownNow = pagesShown(key);
        lists.set(key, r); older.delete(key);
        for (const i of shownNow) if (i) void loadPage(place, path, i);
        // (a row made here, found in the listing: its page fetched, and it shown if it's focused)
        for (const [n, at] of Object.entries(found)) { const pk = k(place, joinPath(path, n)); if (pendingNew.has(pk) || n === reveal) { void loadPage(place, path, Math.floor(at / PAGE)); if (focusOn(pk)) revealWanted = pk; } }
      } else {
        if (reveal && focusOn(k(place, joinPath(path, reveal)))) revealWanted = k(place, joinPath(path, reveal));
        const got = first ? first : await p.io.list(path);
        if (late()) return true;
        // (sorted once, as it arrives, if it isn't already: folders first, then names, numbers as numbers)
        r = { entries: sortTree(got.entries), ...("truncated" in got && got.truncated ? { truncated: true } : {}) };
        has = (n) => r.entries.some((e) => e.name === n);
        lists.set(key, r); older.delete(key);
      }
      answered.set(key, nth);
      noteCount(key, countOf(key) ?? 0);
      for (const [pk, pn] of pendingNew) if (pn.place === place && pn.dir === path && !pn.what && (has(pn.entry.name) || Date.now() - pn.at > 120_000)) pendingNew.delete(pk);
      for (const [mk, until] of movingAway) { const i = mk.lastIndexOf("/"); if ((mk.slice(0, i) === key || (path === "/" && mk.slice(0, i + 1) === k(place, "/"))) && (Date.now() > until || !has(mk.slice(i + 1)))) movingAway.delete(mk); }
      if (placeOf(place)?.pl.kind !== "browser") { kept.lists[key] = { at: Date.now(), entries: r.entries.filter((e) => !e.name.startsWith(".")).slice(0, 300).map((e) => ({ name: e.name, kind: e.kind, size: e.size, ...(e.version !== undefined ? { version: e.version } : {}), ...(e.cached === "all" ? { cached: e.cached } : {}), ...(e.pinned ? { pinned: true } : {}) })) }; keep(); }
    } catch (e) { if (late()) return true; answered.set(key, nth); if (p.io.live()) lists.set(key, { error: errText(e) }); else if (lists.get(key) === "loading") lists.delete(key); drawSoon(); return false; }
    drawSoon();
    return true;
  }
  /** Page `i` of a folder listed by pages, fetched (once); a folder changed meanwhile (another version): listed again. */
  async function loadPage(place: string, path: string, i: number) {
    const key = k(place, path), pg = pagedOf(key), io = placeOf(place)?.io;
    if (!pg || pg.asked.has(i) || !io?.listPage || !io.live() || i * PAGE >= pg.total) return;
    pg.asked.add(i);
    try {
      const r = await io.listPage(path, { offset: i * PAGE, limit: PAGE, hidden: pg.hidden });
      const l = lists.get(key);
      if (!l || typeof l !== "object" || !("entries" in l) || l.paged !== pg) return;
      if ("full" in r || r.version !== pg.version || r.total !== pg.total) { if (reach) reach.changed++; relist(place, path); return; }
      r.entries.forEach((e, j) => { pg.slots[r.offset + j] = e; });
      l.entries = pg.slots.filter((e): e is Entry => !!e);
      // (a row focused before its entry came: the entry focused)
      if (focusKey?.startsWith(key + "\u0001slot")) {
        const at = Number(focusKey.slice(key.length + 5)), e = pg.slots[at];
        if (e) { const nk = k(place, joinPath(path, e.name)); if (selected.delete(focusKey)) selected.add(nk); if (anchorKey === focusKey) anchorKey = nk; if (offKey === focusKey) offKey = nk; if (reach?.from === focusKey) reach.from = nk; if (reach?.to === focusKey) reach.to = nk; focusKey = nk; }
      }
      drawSoon();
    } catch { pg.asked.delete(i); if (reach) { reach.failed = true; drawSoon(); } }
  }
  /** The pages, of a folder listed by pages, that what's selected, focused or open in it is on; and, with another number
   *  of files in it now, where those rows moved to if all that's new or gone comes before them. The first is always there. */
  function pagesHeld(key: string, total: number): number[] {
    const by = total - (pagedOf(key)?.total ?? total), at = new Set<number>();
    for (const r of rows) if (r.at !== undefined && r.kind !== "slot" && k(r.place, parentOf(r.path)) === key && (selected.has(r.key) || r.key === focusKey || r.key === anchorKey || open.has(r.key))) for (const i of [r.at, r.at + by]) at.add(Math.floor(i / PAGE));
    return [...at].filter((i) => i > 0 && i * PAGE < total);
  }
  // (listings the tree asks for by itself (a host connecting, the page loading): one at a time, once the page has
  //  settled, so they never hold up what the person is doing, and one that
  //  doesn't answer holds the others 10 s at most; a folder opened by hand is listed at once)
  const bgQueue: [string, string][] = [];
  let bgRunning = false, settledAt = Date.now() + 1500;
  function bgLoad(place: string, path: string) {
    // (this browser's own: nothing to wait for, so its rows are there from the start)
    if (placeOf(place)?.pl.kind === "browser") return void load(place, path);
    if (!bgQueue.some(([a, b]) => a === place && b === path)) bgQueue.push([place, path]);
    if (!bgRunning) void (async () => {
      bgRunning = true;
      try {
        const wait = settledAt - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        while (bgQueue.length) { const [pl, pa] = bgQueue.shift()!; await Promise.race([load(pl, pa), new Promise((r) => setTimeout(r, 10_000))]); }
      } finally { bgRunning = false; }
    })();
  }
  // (a large folder that keeps changing is listed again a second after the last change, not every 120 ms)
  const relist = (() => { const t = new Map<string, number>(); return (place: string, path: string) => { const key = k(place, path); clearTimeout(t.get(key)); t.set(key, window.setTimeout(() => { t.delete(key); void load(place, path); }, (countOf(key) ?? 0) > 5000 ? 1000 : 120)); }; })();

  // ---- each place's changes followed (its location's onChange): its folders shown listed again
  const watched = new Map<string, { io: PlaceIO; off: () => void }>();
  function syncHosts() {
    const now = new Set<string>();
    for (const { place, io } of hooks.places()) {
      now.add(place);
      const w = watched.get(place);
      if (w && w.io === io) continue;
      if (w) { w.off(); forget(place); }
      const off = io.onChange?.(() => placeChanged(place)) ?? (() => {});
      watched.set(place, { io, off });
    }
    for (const [place, w] of watched) if (!now.has(place)) { w.off(); watched.delete(place); forget(place); }
  }
  /** A place gone, or another registered under its key: nothing listed of it is kept as if it were the new one's. */
  function forget(place: string) {
    const pre = place + "\u0000";
    for (const m of [lists, answered, pendingNew, movingAway, older]) for (const key of [...m.keys()]) if (key.startsWith(pre)) m.delete(key);
    wasLive.delete(place); indexOf.delete(place);
  }
  /** A place changed: its folders that are listed or open listed again (one that went offline: drawn as it is now). */
  function placeChanged(place: string) {
    const pre = place + "\u0000";
    unindex(place);
    for (const key of new Set([...lists.keys(), ...open])) if (key.startsWith(pre) && (lists.has(key) || placeOf(place)?.io.live())) relist(place, key.slice(pre.length));
    for (const f of fileWatchers) f(place, "/");
    // (its state may have changed too: back online, its open folders listed again)
    refresh();
  }
  const fileWatchers = new Set<(place: string, path: string) => void>();

  // ---- the tree
  let root: HTMLElement | null = null;
  let focusKey: string | null = null, anchorKey: string | null = null;
  const selected = new Set<string>();
  let editing: Editing | null = null, edits = 0;
  /** a name asked for (each time a new field, even for the same row) */
  const ask = (e: Editing) => { editing = { ...e, n: ++edits }; draw(); };
  const TYPING = "input.ft-input:not(.done)";
  /** A file or folder moved by `f`: what's open of it saved first, and its tabs follow it; not moved: as before. */
  const followed = async (was: TreeAddr, now: TreeAddr, f: () => Promise<unknown>) => {
    const back = await hooks.moving?.(was, now);
    try { await f(); } catch (e) { back?.(); throw e; }
    hooks.moved?.(was, now);
  };
  /** The renames under way: both names (as rows' keys), which file it is (its entry's id, where the place has them),
   *  whether the place has answered, and whether the tree has listed the new name. For a moment neither name may be in the
   *  tree, and the keyboard and the selection still mean that file. `away`: the old name was seen gone; `taken`: another
   *  file was seen there. What meant the file until then means it by `own`, a key no row ever has: the old name's row is
   *  the other file from then on. */
  type Renaming = { was: string; now: string; own: string; id?: string; /** its id under the new name, as its place said */ to?: string; done?: boolean; listed?: boolean; away?: boolean; taken?: boolean };
  const renames: Renaming[] = [];
  let renamings = 0;
  /** how often the person has gone to a row, changed what's selected or asked for a rename (`placing`: the tree itself moves the focus) */
  let picks = 0, placing = false;
  /** rows to be selected once the pages between them are here (selectTo); `changed`: how often the folder did meanwhile */
  let reach: { from: string; to: string; since: number; changed: number; failed: boolean } | null = null;
  const within = (key: string, of: string) => key === of || key.startsWith(`${of}/`);
  const renamedKey = (r: Renaming, key: string) => { const of = within(key, r.own) ? r.own : within(key, r.was) ? r.was : null; return of === null ? key : r.now + key.slice(of.length); };
  /** Whether the focus is on `key`, or on what is being renamed to it. */
  const focusOn = (key: string) => focusKey === key || !!focusKey && renames.some((r) => renamedKey(r, focusKey!) === key);
  /** Whether the row at the new name is the file renamed: the place has said so, or it has that file's id. */
  const arrived = (r: Renaming) => !!r.done || (r.id !== undefined && rowOf(r.now)?.entry?.id === r.id);
  /** Another file seen at a rename's old name: what meant the one renamed until now goes on meaning that. */
  function setApart(r: Renaming) {
    const there = rowOf(r.was);
    if (!there) { r.away = true; return; }
    const id = there.entry?.id;
    if (r.taken || !(id !== undefined && r.id !== undefined ? id !== r.id : r.away || r.listed || indexOfKey(r.now) >= 0)) return;
    r.taken = true;
    const own = (key: string) => (within(key, r.was) ? r.own + key.slice(r.was.length) : key);
    const sel = [...selected].map((key) => { const to = own(key); if (to !== key) moveNoted(key, to); return to; });
    selected.clear(); for (const key of sel) selected.add(key);
    if (focusKey) focusKey = own(focusKey);
    if (anchorKey) anchorKey = own(anchorKey);
    if (offKey) offKey = own(offKey);
  }
  /** What `key` means now: itself while it's in the tree, else what its rename made of it; not in the tree under that
   *  name either: itself until that's listed, then the nearest folder of it that is (`shut`), if any. */
  function nameNow(key: string): { key: string | null; shut?: boolean } {
    if (indexOfKey(key) >= 0) return { key };
    let to = key, by: Renaming | undefined;
    for (const r of renames) {
      const at = renamedKey(r, to);
      if (at !== to) { to = at; by = r; if (indexOfKey(to) >= 0 && arrived(r)) return { key: to }; }
      else if (within(to, r.now)) by = r;
    }
    if (by && !by.listed) return { key };
    while (by && to !== by.now) { to = to.slice(0, to.lastIndexOf("/")); if (indexOfKey(to) >= 0) return { key: to, shut: true }; }
    return { key: null };
  }
  /** What each selected row was when it was selected: another thing at its path since isn't what's selected. (By its id
   *  where its place gives one, the same however it's written to; else by its kind) */
  type Noted = { id?: string; kind: string };
  const was = new Map<string, Noted>();
  const another = (a: Noted | undefined, r: Row | null) => !!a && !!r && !r.pending && (a.kind !== r.kind || (a.id !== undefined && r.entry?.id !== undefined && a.id !== r.entry.id));
  /** Before the rows change: what's selected now, as its row shows it. */
  function noteSelected() {
    for (const key of [...was.keys()]) if (!selected.has(key)) was.delete(key);
    for (const key of selected) { const r = rowOf(key), a = was.get(key); if (!r || r.pending) continue; if (!a) was.set(key, { id: r.entry?.id, kind: r.kind }); else if (a.id === undefined && a.kind === r.kind) a.id = r.entry?.id; }
  }
  const moveNoted = (from: string, to: string) => {
    const a = was.get(from), by = renames.find((r) => r.done && within(to, r.now));
    was.delete(from);
    // (an id may have the path in it: under its new name, the one its place said; of what's in a renamed folder, as listed)
    if (a) was.set(to, by ? { kind: a.kind, id: to === by.now ? by.to : undefined } : a);
  };
  /** `key` selected by the person: as its row shows it now. */
  function choose(key: string) {
    const r = rowOf(key);
    selected.add(key);
    if (r && !r.pending) was.set(key, { id: r.entry?.id, kind: r.kind }); else was.delete(key);
    lost.delete(key); told.delete(key);
  }
  /** Nothing selected, before the person's next selection is made. */
  const chooseAnew = () => { selected.clear(); was.clear(); lost.clear(); told.clear(); };
  /** what was selected and isn't listed any more: said at the next press (`take`); `told`: said already, listed still.
   *  (Each with its note in `was`: the same key selected again is another selection) */
  const lost = new Map<string, Noted | undefined>(), told = new Map<string, Noted>();
  const lose = (key: string) => { const a = was.get(key), said = !!a && told.get(key) === a; told.delete(key); if (!said) lost.set(key, a); };
  /** Whether `key`'s file, and each folder it's in, is in the lists read (it's in a folder that's shut, say). */
  function listed(key: string): boolean {
    const at = key.indexOf("\u0000"), place = key.slice(0, at);
    for (let p = key.slice(at + 1), first = true; p && p !== "/"; p = parentOf(p), first = false) {
      const l = lists.get(k(place, parentOf(p)));
      if (l && typeof l === "object" && "entries" in l ? !l.entries.some((e) => e.name === baseOf(p)) && !pendingNew.has(k(place, p)) : first) return false;
    }
    return true;
  }
  /** Whether `key` may be on a page of its folder that isn't here. */
  function unread(key: string): boolean {
    const at = key.indexOf("\u0000"), l = lists.get(k(key.slice(0, at), parentOf(key.slice(at + 1))));
    return !!l && typeof l === "object" && "entries" in l && !!l.paged && l.entries.length < l.paged.total;
  }
  /** The rows changed: the focus and the selection on the same files, under their new names; what's gone from the tree
   *  no longer in them (what's selected is what's shown selected). */
  function followRows() {
    for (const r of renames) setApart(r);
    const f = focusKey ? nameNow(focusKey) : { key: null }, some = selected.size > 0;
    // (a file in a folder that's shut now: the focus is on the folder, and only that is selected, so what's shown is what
    //  a key acts on; never a folder selected for a file in it beside others)
    if (f.shut) { selected.clear(); if (some) selected.add(f.key!); else offKey = f.key; anchorKey = f.key; }
    else {
      // (some no longer listed as their place is offline: none of them stays selected, never a part of what was; said)
      // (or as they may be on pages not read again: none either)
      let away = "", at = true, part = false;
      for (const key of [...selected]) { const to = nameNow(key); if (to.key === key) { if (another(was.get(key), rowOf(key))) { selected.delete(key); lose(key); if (key === f.key) at = false; } continue; } selected.delete(key); if (to.key && !to.shut) { selected.add(to.key); moveNoted(key, to.key); } else if (!to.key) { const p = placeOf(key.slice(0, key.indexOf("\u0000"))); if (p && !p.io.live()) away = p.pl.label; else if (!listed(key)) { if (unread(key)) part = true; else lose(key); } } }
      if (away && selected.size) { selected.clear(); offKey = f.key; hooks.toast(`Nothing is selected any more: ${away} is offline`, { ms: 4000 }); }
      if (part) { chooseAnew(); offKey = f.key; hooks.toast("Nothing is selected any more: the folder changed", { ms: 4000 }); }
      // (the focused one isn't what was selected, others are: the focus goes to one of them, as when it's gone)
      if (!at && selected.size) f.key = null;
    }
    focusKey = f.key;
    if (anchorKey) anchorKey = nameNow(anchorKey).key ?? anchorKey;
    if (offKey) offKey = nameNow(offKey).key ?? offKey;
    // (nothing that was selected is in sight: no action means the row that has the keyboard, never selected)
    if (some && !selected.size && f.key) offKey = f.key;
    for (let i = renames.length; i--; ) if (renames[i].listed) renames.splice(i, 1);
  }
  /** Renamed by `f`, then listed by `list`. The keyboard and the selection go to its new name, unless the person has gone
   *  elsewhere since `since` (`picks` when they asked for it): what they press next (Delete, say) is about that.
   *  `undo`: asked for by a button outside the tree, gone with its press: the keyboard is on the file then. */
  async function renamed(place: string, from: string, to: string, id: string | undefined, since: number, f: () => Promise<string | undefined>, list: () => Promise<unknown>, undo = false) {
    const r: Renaming = { was: k(place, from), now: k(place, to), own: `\u0004${++renamings}`, id };
    renames.push(r);
    try { await followed({ place, path: from }, { place, path: to }, async () => { r.to = await f(); }); } catch (e) { renames.splice(renames.indexOf(r), 1); throw e; }
    r.done = true;
    // (its row under the old name until the new one is listed: what's shown selected is what a click beside it adds to)
    if (picks === since) { focusKey = anchorKey = indexOfKey(r.now) < 0 && !r.taken && indexOfKey(r.was) >= 0 ? r.was : r.now; offKey = null; chooseAnew(); choose(focusKey); }
    await list();
    // (its open folders that the keyboard or the selection is in, listed anew too: what's known of them may be from before)
    const need = new Set<string>();
    for (const key of focusKey ? [focusKey, ...selected] : selected) {
      const at = renamedKey(r, key);
      if (within(at, r.now)) for (let p = at; p !== r.now; ) { p = p.slice(0, p.lastIndexOf("/")); if (open.has(p)) need.add(p); }
    }
    const end = () => {
      r.listed = true;
      draw();
      const a = document.activeElement;
      if (undo && picks === since && focusKey && (!a || a === document.body || !a.getClientRects().length)) (elOf(focusKey) ?? root)?.focus({ preventScroll: true });
    };
    if (!need.size) return end();
    void Promise.race([Promise.all([...need].map((key) => load(place, key.slice(place.length + 1)))), new Promise((ok) => setTimeout(ok, 10_000))]).then(end);
  }
  let clip: Clip | null = null;
  let rows: Row[] = [];
  let pending = false;
  /** a drop's highlight, drawn again after a redraw (the tree redraws as listings and lines change, mid-drag too) */
  let relight: (() => void) | null = null;

  function entriesOf(place: string, path: string, off: boolean): Entry[] | "loading" | { error: string } | null {
    const l = lists.get(k(place, path));
    const kk = kept.lists[k(place, path)];
    if (off || !l) return kk ? kk.entries : off ? null : "loading";
    // (what's known of it from before stays until its list is here; a large one says how much it's loading)
    if (l === "loading") return kk?.entries.length && !bigSeen[k(place, path)] ? kk.entries : l;
    return "error" in l ? l : l.entries;
  }
  function buildRows(): Row[] {
    const out: Row[] = [];
    /** An entry's row (and, a folder open, its rows). */
    const entryRow = (place: string, path: string, depth: number, off: boolean, e: Entry, isNew: boolean, at?: number) => {
      const p = joinPath(path, e.name), key = k(place, p);
      const ed = editing?.kind === "rename" && editing.place === place && editing.path === p ? editing : undefined;
      const row: Row = { key, place, path: p, entry: e, kind: e.kind, depth, name: e.name, size: e.size, off, editing: ed, target: e.target, ...(at !== undefined ? { at } : {}), ...(isNew && pendingNew.has(key) ? { pending: true, pendingWhat: pendingNew.get(key)!.what } : {}) };
      if (e.kind === "dir") { const n = countOf(key) ?? bigSeen[key]; if (n !== undefined) row.count = n; }
      out.push(row);
      if (e.kind === "dir" && open.has(key)) children(place, p, depth + 1, off);
    };
    /** A folder listed by pages: what's made or moved here first (until its page has it), then each entry by its index,
     *  a "slot" for one not fetched yet (fetched as it's scrolled into view). */
    const pagedRows = (place: string, path: string, depth: number, pg: Pages, loaded: Entry[]) => {
      const fk = k(place, path);
      const have = new Set<string>();
      for (const pn of pendingNew.values()) if (pn.place === place && pn.dir === path) have.add(pn.entry.name);
      if (have.size) { for (const e of loaded) have.delete(e.name); for (const pn of pendingNew.values()) if (pn.place === place && pn.dir === path && have.has(pn.entry.name)) entryRow(place, path, depth, false, pn.entry, true); }
      if (!pg.total && !have.size) out.push({ key: fk + "\u0001empty", place, path, kind: "note", depth, name: inFilling(place, path) ? "copying…" : "(empty)", off: false });
      const moving = movingAway.size > 0, now = Date.now();
      for (let i = 0; i < pg.total; i++) {
        const e = pg.slots[i];
        if (!e) { out.push({ key: fk + "\u0001slot" + i, place, path, kind: "slot", depth, name: "", off: false, at: i }); continue; }
        if (moving) { const u = movingAway.get(k(place, joinPath(path, e.name))); if (u && now <= u) continue; }
        entryRow(place, path, depth, false, e, false, i);
      }
    };
    const children = (place: string, path: string, depth: number, off: boolean) => {
      if (editing && editing.kind !== "rename" && editing.place === place && editing.dir === path) out.push({ key: "\u0002new", place, path, kind: editing.kind === "folder" ? "dir" : "file", depth, name: "", off, editing });
      const l = entriesOf(place, path, off);
      if (l === null) return out.push({ key: k(place, path) + "\u0001none", place, path, kind: "note", depth, name: (path === "/" && placeOf(place)?.pl.none) || "(not seen yet)", off });
      if (l === "loading") {
        for (const pn of pendingNew.values()) if (pn.place === place && pn.dir === path) { const p = joinPath(path, pn.entry.name); out.push({ key: k(place, p), place, path: p, kind: pn.entry.kind, depth, name: pn.entry.name, size: pn.entry.size, off, pending: true, pendingWhat: pn.what }); }
        return out.push({ key: k(place, path) + "\u0001loading", place, path, kind: "note", depth, name: loadingText(place, path), off });
      }
      if ("error" in l) return out.push({ key: k(place, path) + "\u0001err", place, path, kind: "note", depth, name: `Couldn't list it: ${l.error}`, off });
      const pg = off ? null : pagedOf(k(place, path));
      if (pg) return pagedRows(place, path, depth, pg, l);
      const extra = [...pendingNew.values()].filter((pn) => pn.place === place && pn.dir === path && !l.some((e) => e.name === pn.entry.name)).map((pn) => pn.entry);
      const all = extra.length ? [...l, ...extra].sort(byTree) : l;
      const es0 = movingAway.size ? all.filter((e) => { const u = movingAway.get(k(place, joinPath(path, e.name))); return !u || Date.now() > u; }) : all;
      const es = showHidden ? es0 : es0.filter((e) => !e.name.startsWith("."));
      if (!es.length && !(editing && editing.kind !== "rename" && editing.place === place && editing.dir === path)) out.push({ key: k(place, path) + "\u0001empty", place, path, kind: "note", depth, name: inFilling(place, path) ? "copying…" : (path === "/" && placeOf(place)?.pl.none) || "(empty)", off });
      // (every entry: only the rows in view are drawn)
      const pend = extra.length ? new Set(extra.map((e) => e.name)) : null;
      for (const e of es) entryRow(place, path, depth, off, e, pend?.has(e.name) ?? false);
      const lt = lists.get(k(place, path));
      if (lt && typeof lt === "object" && "truncated" in lt && lt.truncated) out.push({ key: k(place, path) + "\u0001more", place, path, kind: "note", depth, name: "(more not shown)", off });
    };
    // each place: its top, its files, and its Trash, where it has one (offline too, so that nothing below moves)
    for (const pl of hooks.places()) {
      const off = pl.state !== "connected";
      const key = k(pl.place, "/");
      out.push({ key, place: pl.place, path: "/", kind: "place", depth: 0, name: pl.label, off });
      if (!open.has(key)) continue;
      children(pl.place, "/", 1, off);
      // (its files still being read: they come above it)
      if (!pl.copied && pl.io.trashList && entriesOf(pl.place, "/", off) !== "loading") out.push({ key: key + "\u0001trash", place: pl.place, path: "/", kind: "trash", depth: 1, name: "Trash", off });
    }
    // (the file shown beside the chat: its row highlighted)
    const sh = hooks.shown?.();
    if (sh) { const sk = k(sh.place, sh.path); for (const r of out) if (r.key === sk) r.shown = true; }
    return out;
  }
  const statusOf = (r: Row): string => placeOf(r.place)?.pl.line ?? "";
  const addrOf = (r: Row): TreeAddr => ({ place: r.place, path: r.path || "/" });
  const iconOf = (r: Row): Node => {
    if (r.kind !== "place") return icon(r.kind === "trash" ? "trash" : r.kind === "dir" ? (open.has(r.key) ? "folder-open" : "folder") : r.kind === "link" ? "link" : fileIcon(r.name));
    const own = placeOf(r.place)?.pl.icon ?? "computer";
    return isIcon(own) ? icon(own) : document.createTextNode(own);
  };

  // (redrawn once a frame at most, as listings arrive)
  let frame = 0;
  function drawSoon() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); }
  // (not redrawn while a button is held on it: a redraw between the press and the release would take the row pressed
  //  away, and the click with it; drawn on the release)
  let pressed = false;
  /** a row to scroll to once it's drawn (a file made in a large folder, found in the host's listing) */
  let revealWanted: string | null = null;
  let droppedPlace: string | null = null;
  function draw() {
    if (!root) return;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (pending) return;
    if (pressed) return;
    // (a name being typed: not redrawn under the typing; its end redraws)
    if (root.querySelector(TYPING) && editing) { pending = false; return; }
    syncHosts();
    const were = rows, had = indexOfKey(focusKey), held = !!focusKey;
    noteSelected();
    rows = buildRows();
    keyIndex = null;
    followRows();
    // (the focused row gone, deleted or moved: the next one beside it has the focus, or the one above, never the list's top)
    if (held && !focusKey) {
      const g = were[had], stays = (r: Row) => r.kind !== "note" && r.kind !== "slot" && indexOfKey(r.key) >= 0;
      // (others are selected still: the nearest of them, so the keys act on what's shown selected)
      const others = [...selected].filter((key) => indexOfKey(key) >= 0), off = (key: string) => Math.abs(indexOfKey(key) - had);
      focusKey = others.length ? others.reduce((x, y) => (off(y) < off(x) ? y : x)) : (g && (were.slice(had + 1).find((r) => r.place === g.place && parentOf(r.path) === parentOf(g.path) && stays(r)) ?? were.slice(0, had).findLast(stays)))?.key ?? null;
      // (no action means the row that comes instead, but after a delete made here: the next Delete is about the next row)
      if (!others.length && g && !movingAway.has(g.key)) offKey = focusKey;
    }
    goOn();
    // (a name to type: its row scrolled into view first; a row asked for, once it's there)
    const ed = editing ? rows.findIndex((r) => r.editing) : -1;
    if (ed >= 0) scrollToIndex(ed);
    else if (revealWanted && indexOfKey(revealWanted) >= 0) { scrollToIndex(indexOfKey(revealWanted)); revealWanted = null; }
    paint();
    // A place moves with its children. The old scroll position can now show only its last files.
    if (droppedPlace) { scrollToIndex(indexOfKey(droppedPlace)); droppedPlace = null; }
    if (back) backTo();
  }
  // (a reload: the list where it was scrolled to, as soon as the row that was at its top is there, its host asked again;
  //  and kept there while more comes above it, till the person does anything in the list)
  let back: { key: string; dy: number; until: number } | null = null;
  function backTo() {
    const i = indexOfKey(back!.key);
    if (Date.now() > back!.until) { back = null; return; }
    if (i < 0) return;
    if (topsFor !== rows || topsStale) measureTops();
    const { sc, y0 } = view(), by = tops[i] - back!.dy - y0;
    if (Math.abs(by) >= 1) { sc.scrollTop += by; if (rows.length > FULL) paint(); }
  }
  function keepAt() {
    try {
      const { sc, y0 } = view();
      if (!sc.clientHeight) return;
      if (topsFor !== rows || topsStale) measureTops();
      const r = sc.scrollTop > 0 ? rows[rowAt(y0)] : undefined;
      if (r) sessionStorage.setItem(FILES_AT_KEY, JSON.stringify({ key: r.key, dy: Math.round(tops[indexOfKey(r.key)] - y0) }));
      else if (!back) sessionStorage.removeItem(FILES_AT_KEY);
    } catch {}
  }

  // ---- drawn: only the rows in view (Dec 19 2026: a folder of 100,000 entries drew 100,000 rows). Every row is in
  //      `rows`, each with a height (measured once drawn, else the usual row's); the tree is two spacers and the rows
  //      between them that the scroller shows, and a few more each side. A row's element is kept while it's drawn the
  //      same (its signature): a press, the focus and a drag's source survive a scroll. Up to FULL rows: all drawn.
  const FULL = 300, OVER = 24;
  let keyIndex: Map<string, number> | null = null;
  /** a row's index in `rows`, by its key (-1: none) */
  const indexOfKey = (key: string | null | undefined) => {
    if (!key) return -1;
    if (rows.length < 64) return rows.findIndex((r) => r.key === key);
    if (!keyIndex) { keyIndex = new Map(); rows.forEach((r, i) => keyIndex!.set(r.key, i)); }
    return keyIndex.get(key) ?? -1;
  };
  const heights = new Map<string, number>();
  let rowH = 26, tops = new Float64Array(1), topsFor: Row[] | null = null, topsStale = true;
  const padTop = el("div", "ft-pad"), padEnd = el("div", "ft-pad");
  padTop.setAttribute("aria-hidden", "true"); padEnd.setAttribute("aria-hidden", "true");
  /** the rows' elements drawn now, by key, with what each was drawn from */
  const drawn = new Map<string, { sig: string; el: HTMLElement }>();
  /** the rows being dragged (their elements are kept, hidden, while scrolled away: the drag's events are theirs) */
  const dragKeys = new Set<string>();
  let win = { s: 0, e: 0 };
  let scrollEl: HTMLElement | null = null;
  /** the element that scrolls the tree: the nearest scrolling ancestor (#files-tree) */
  const scroller = (): HTMLElement => {
    if (scrollEl && root && scrollEl.contains(root)) return scrollEl;
    for (let e: HTMLElement | null = root?.parentElement ?? null; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if (o === "auto" || o === "scroll") { scrollEl = e; break; } }
    return scrollEl ?? (document.scrollingElement as HTMLElement) ?? document.body;
  };
  const heightOf = (r: Row) => heights.get(r.key) ?? (r.kind === "place" ? rowH + (placeOf(r.place)?.pl.quiet ? 6 : 24) : r.status || r.lock ? rowH + 16 : rowH);
  function measureTops() {
    const n = rows.length;
    if (tops.length !== n + 1) tops = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) tops[i + 1] = tops[i] + heightOf(rows[i]);
    topsFor = rows; topsStale = false;
  }
  /** the first row whose bottom is below y (in the tree's own coordinates) */
  const rowAt = (y: number) => { let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tops[m + 1] <= y) lo = m + 1; else hi = m; } return lo; };
  /** what the scroller shows, in the tree's coordinates */
  const view = () => { const sc = scroller(), y0 = sc.getBoundingClientRect().top + sc.clientTop - root!.getBoundingClientRect().top; return { sc, y0, y1: y0 + sc.clientHeight }; };
  /** row i brought into view (the nearest edge), then drawn */
  function scrollToIndex(i: number) {
    if (!root || i < 0 || i >= rows.length) return;
    if (rows.length > FULL) {
      if (topsFor !== rows || topsStale) measureTops();
      const { sc, y0, y1 } = view();
      if (tops[i] < y0) sc.scrollTop -= y0 - tops[i];
      else if (tops[i + 1] > y1) sc.scrollTop += Math.min(tops[i] - y0, tops[i + 1] - y1);
      paint();
    }
    elOf(rows[i].key)?.scrollIntoView({ block: "nearest" });
  }
  /** the places the person can't change files in, as the rows are being drawn */
  let readOnly = new Set<string>();
  /** Where a file is, in words (kept on this device, how much of it is here, a write on its way); nothing: "". */
  const stateWords = (e: Entry) => [
    e.sending === "uploading" ? "uploading" : e.sending === "pending" ? "waiting to upload" : e.sending ? "upload failed" : "",
    e.pinned ? (e.cached === "all" ? "kept on this device" : "kept on this device, not all here yet") : e.cached === "all" ? "on this device" : e.cached === "partial" ? "partly on this device" : "",
  ].filter(Boolean).join(" · ");
  /** What a row is drawn from: drawn again only when that changed (its selection is set on it, not redrawn). */
  const sigOf = (r: Row) => [r.key, r.name, r.kind, r.off ? 1 : 0, r.size, r.depth, r.path, r.target ?? "", r.count ?? "", r.editing?.n ?? "", r.pending ? 1 : 0, r.pendingWhat ?? "", r.action?.label ?? "", open.has(r.key) ? 1 : 0,
    clip?.cut && clip.items.some((x) => k(x.place, x.path) === r.key) ? 1 : 0, r.shown ? 1 : 0, readOnly.has(r.place) ? 1 : 0, r.entry ? `${r.entry.id ?? ""}\u0004${stateWords(r.entry)}\u0004${r.entry.error ?? ""}\u0004${r.entry.pinned ? 1 : 0}` : "",
    r.kind === "place" ? [statusOf(r), placeOf(r.place)?.pl.state, placeOf(r.place)?.pl.copied ? 1 : 0, placeOf(r.place)?.pl.quiet ? 1 : 0, placeOf(r.place)?.pl.label, placeOf(r.place)?.pl.writable ? 1 : 0, placeOf(r.place)?.pl.used?.text ?? "", hooks.about?.(r.place) ? 1 : 0].join("\u0004") : "", r.status ?? "", r.lock ?? ""].join("\u0003");
  /** The rows in view drawn (the elements of those drawn the same kept), the spacers sized; the folders' pages in view
   *  asked for. */
  function paint(again = 0, hadFocus?: boolean, wasChanged = false) {
    if (!root) return;
    if (root.querySelector(TYPING) && editing) return;
    readOnly = new Set(hooks.places().filter((p) => !p.writable).map((p) => p.place));
    if (topsFor !== rows || topsStale) measureTops();
    const n = rows.length;
    let s = 0, e = n;
    // (scrolled to the end (a jump there, or a list growing under it): kept at the end once the rows there are measured)
    let atEnd = false;
    if (n > FULL) { const { sc, y0, y1 } = view(); atEnd = sc.scrollTop > 0 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2; s = Math.max(0, rowAt(y0) - OVER); e = Math.min(n, rowAt(y1) + 1 + OVER); }
    win = { s, e };
    // (a second pass, after heights were measured: what the first found, the focus before it and what it changed)
    const had = hadFocus ?? root.contains(document.activeElement);
    let changed = wasChanged;
    const want: HTMLElement[] = [padTop], keep = new Set<string>();
    for (let i = s; i < e; i++) {
      const r = rows[i], sig = sigOf(r);
      let x = drawn.get(r.key);
      if (!x || x.sig !== sig && !dragKeys.has(r.key)) {
        const old = x?.el;
        x = { sig, el: rowEl(r) }; drawn.set(r.key, x); changed = true;
        // (in its old one's place: all the rows taken out first, as when their host is back, would scroll the tree to its top)
        if (old && old.parentElement === root) old.replaceWith(x.el);
      }
      if (x.el.hidden) x.el.hidden = false;
      want.push(x.el); keep.add(r.key);
    }
    want.push(padEnd);
    for (const key of dragKeys) { const x = drawn.get(key); if (x && !keep.has(key)) { x.el.hidden = true; want.push(x.el); keep.add(key); } }
    for (const key of [...drawn.keys()]) if (!keep.has(key)) drawn.delete(key);
    // (the tree's children made what's wanted, in order, without moving what stays: a focused row keeps its focus)
    const wanted = new Set<Element>(want);
    for (const c of [...root.children]) if (!wanted.has(c)) { c.remove(); changed = true; }
    let at = root.firstElementChild;
    for (const x of want) { if (at === x) { at = at.nextElementSibling; continue; } root.insertBefore(x, at); changed = true; }
    padTop.style.height = `${tops[s]}px`; padEnd.style.height = `${tops[n] - tops[e]}px`;
    // (a name's field just made: the caret in it at once, before its row's height, once measured, has all drawn again)
    if (changed && editing) root.querySelector<HTMLInputElement>(TYPING)?.focus();
    // (each drawn row's selection and focus, as they are now)
    const fk = focusKey && keep.has(focusKey) ? focusKey : null;
    let first: HTMLElement | null = null;
    for (let i = s; i < e; i++) {
      const r = rows[i], d = drawn.get(r.key)!.el, sel = selected.has(r.key);
      if (d.classList.contains("sel") !== sel) d.classList.toggle("sel", sel);
      if (dragKeys.size && d.classList.contains("dragging") !== dragKeys.has(r.key)) d.classList.toggle("dragging", dragKeys.has(r.key));
      if (d.hasAttribute("aria-selected") && d.getAttribute("aria-selected") !== String(sel)) d.setAttribute("aria-selected", String(sel));
      const ti = r.key === fk ? 0 : -1;
      if (d.tabIndex !== ti) d.tabIndex = ti;
      if (!first && r.kind !== "note") first = d;
    }
    if (!fk && first && !focusKey) first.tabIndex = 0;
    // (the tree itself takes the focus while the focused row is scrolled away, so the keys still work)
    root.tabIndex = fk || (first && !focusKey) ? -1 : 0;
    // (heights measured: a row drawn taller or shorter than guessed moves what's after it. The usual row's height, every
    //  row not drawn yet, is the height most of the plain rows drawn have: one icon's glyph a pixel taller never moves
    //  100,000 rows)
    let moved = false;
    const plain = new Map<number, number>();
    for (let i = s; i < e; i++) {
      const r = rows[i], d = drawn.get(r.key)!.el;
      const h = d.offsetHeight + (r.kind === "place" ? parseFloat(getComputedStyle(d).marginTop) || 0 : 0);
      if (!h) continue;
      if ((r.kind === "file" || r.kind === "slot") && !r.editing && !r.pending) plain.set(h, (plain.get(h) ?? 0) + 1);
      if (h !== heightOf(r)) { if (h === rowH) heights.delete(r.key); else heights.set(r.key, h); moved = true; }
      else if (h === rowH && heights.has(r.key)) heights.delete(r.key);
    }
    let most = 0, usual = rowH;
    for (const [h, c] of plain) if (c > most) { most = c; usual = h; }
    if (most >= 8 && usual !== rowH) { for (const [key, h] of heights) if (h === usual) heights.delete(key); rowH = usual; moved = true; }
    if (moved) { topsStale = true; if (again < 2) return paint(again + 1, had, changed); measureTops(); padTop.style.height = `${tops[s]}px`; padEnd.style.height = `${tops[n] - tops[e]}px`; }
    if (atEnd && again < 3) { const sc = scroller(); if (sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2) { sc.scrollTop = sc.scrollHeight; return paint(again + 1, had, changed); } }
    if (changed) {
      relight?.();
      const f = focusKey ?? rows[0]?.key, fe = elOf(f);
      const input = root.querySelector<HTMLInputElement>("input.ft-input");
      if (had && !input) { if (fe) { if (document.activeElement !== fe) { placing = true; fe.focus({ preventScroll: true }); placing = false; } } else if (!root.contains(document.activeElement)) root.focus({ preventScroll: true }); }
      input?.focus();
    } else if (fk && !editing && (document.activeElement === root || (root.contains(document.activeElement) && document.activeElement!.classList.contains("ft-row") && document.activeElement !== elOf(fk)))) elOf(fk)?.focus({ preventScroll: true });
    // (the pages of the folders in view, fetched)
    let last = "";
    for (let i = s; i < e; i++) { const r = rows[i]; if (r.kind === "slot") { const p = Math.floor(r.at! / PAGE), id = `${r.place}\u0000${r.path}\u0000${p}`; if (id !== last) { last = id; void loadPage(r.place, r.path, p); } } }
  }
  /** The pages of folder `key` (listed by pages) whose rows are drawn now: asked for again when it's listed again. */
  function pagesShown(key: string): number[] {
    const out = new Set<number>();
    for (let i = win.s; i < Math.min(win.e, rows.length); i++) {
      const r = rows[i];
      if (r.at === undefined) continue;
      const dir = r.kind === "slot" ? r.path : parentOf(r.path);
      if (k(r.place, dir) === key) out.add(Math.floor(r.at / PAGE));
    }
    return [...out];
  }
  function rowEl(r: Row): HTMLElement {
    const d = el("div", `ft-row ft-${r.kind === "trash" ? "trashrow" : r.kind}${r.off ? " off" : ""}${selected.has(r.key) ? " sel" : ""}${r.pending ? " pending" : ""}${clip?.cut && clip.items.some((x) => k(x.place, x.path) === r.key) ? " cut" : ""}${dragKeys.has(r.key) ? " dragging" : ""}`);
    d.dataset.key = r.key;
    // (its place and path, as data, for what reads the tree from outside it (tests, the page))
    d.dataset.place = r.place; d.dataset.path = r.path;
    if (r.shown) d.classList.add("shown");
    // (an entry of a large folder not fetched yet: its place, kept, until its page comes)
    if (r.kind === "slot") { d.tabIndex = -1; d.style.paddingLeft = `${4 + r.depth * 14}px`; d.setAttribute("role", "treeitem"); d.setAttribute("aria-busy", "true"); d.setAttribute("aria-level", String(r.depth + 1)); d.append(el("span", "ft-caret"), el("span", "ft-ic"), el("span", "ft-name", "…")); return d; }
    // (a file or folder is dragged onto a folder: moved there, or copied with Ctrl or Alt held)
    if ((r.kind === "file" || r.kind === "dir" || r.kind === "link") && !r.off && !r.editing && !r.pending) d.draggable = true;
    // (a place, among the places)
    if (r.kind === "place" && hooks.arrange) d.draggable = true;
    d.tabIndex = -1;
    d.style.paddingLeft = `${4 + r.depth * 14}px`;
    if (r.kind !== "note") {
      d.setAttribute("role", "treeitem");
      d.setAttribute("aria-level", String(r.depth + 1));
      d.setAttribute("aria-selected", String(selected.has(r.key)));
      if (r.kind === "dir" || r.kind === "place") d.setAttribute("aria-expanded", String(open.has(r.key)));
    }
    if (r.action) { const b = el("button", "ft-link", r.action.label); b.type = "button"; b.onclick = (e) => { e.stopPropagation(); r.action!.run(); }; d.append(el("span", "ft-caret"), el("span", "ft-name", r.name + " "), b); return d; }
    const caret = el("span", "ft-caret", r.kind === "dir" || r.kind === "place" ? (open.has(r.key) ? "▾" : "▸") : "");
    const ic = el("span", "ft-ic");
    if (r.kind !== "note") ic.append(iconOf(r));
    d.append(caret, ic);
    if (r.editing) {
      const inp = Object.assign(el("input", "ft-input"), { value: r.editing.kind === "rename" ? r.name : r.editing.initial ?? "", placeholder: r.editing.kind === "folder" ? "New folder's name" : "New file's name" }) as HTMLInputElement;
      inp.setAttribute("aria-label", inp.placeholder);
      let done = false;
      const finish = (commit: boolean, left = false) => { if (done) return; done = true; inp.classList.add("done"); const ed = editing; editing = null; if (commit && ed) void commitEdit({ ...ed, left }, inp.value.trim(), r.name); else draw(); };
      inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } };
      inp.onblur = () => finish(!!inp.value.trim() && inp.value.trim() !== r.name, true);
      // (a rename, or a new file's offered name: the name selected, without its extension, so typing replaces it)
      queueMicrotask(() => { const v = inp.value; if (!v) return; const dot = extAt(v); inp.setSelectionRange(0, dot > 0 && r.kind !== "dir" && !r.editing?.whole ? dot : v.length); });
      d.append(inp);
      return d;
    }
    // (a place's row: its heading; its addresses' place beside, in its title)
    const label = r.name;
    const name = el("span", "ft-name", label);
    if (r.kind === "place") { const at = placeOf(r.place)?.io.address?.("/"), about = hooks.about?.(r.place), hint = about || hooks.arrange ? `\n${about?.hint ?? "Click to open or close it"}${hooks.arrange ? "; drag to move it" : ""}` : "";
      if (about) caret.title = ic.title = open.has(r.key) ? "Hide its files" : "Show its files";
      name.title = `${at ? `${label}: its files' addresses are ${at.replace(/\/$/, "")}/…` : label}${hint}`; }
    // (a place's name and its dot together take what room the buttons leave, the name cut short: neither gets a line of its own)
    const head = r.kind === "place" ? el("span", "ft-head") : null;
    if (head) { head.append(name); d.append(head); } else d.append(name);
    if (r.kind === "place") {
      const used = placeOf(r.place)?.pl.used;
      d.append(Object.assign(el("span", "ft-root", used?.text ?? ""), { title: used?.title ?? "" }));
      const acts = el("span", "ft-acts");
      const act = (t: string | Node, title: string, f: () => void) => { const b = el("button", "ft-act"); b.append(t); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); b.tabIndex = -1; b.onclick = (e) => { e.stopPropagation(); f(); }; return b; };
      const plus = act("＋", `${newWords()} (in the folder selected here)`, () => newMenu(plusTarget(r), plus));
      plus.setAttribute("aria-haspopup", "menu"); plus.classList.add("ft-plus");
      // (a place the person can't change files in (Cloud, for now): no "+", no upload)
      if (placeOf(r.place)?.pl.writable !== false) acts.append(plus, act(icon("folder-new"), "New folder", () => startNew(plusTarget(r), "folder")), act(icon("upload"), "Upload", () => pickUpload(plusTarget(r))));
      d.append(acts);
      // (as it should be: a dot after its name says so, in words to a pointer or a screen reader. Else those words too, on
      //  the same line: a host that goes away or comes back moves no row)
      const pl = placeOf(r.place)?.pl, dot = el("span", `ft-dot ${pl?.copied ? "off" : pl?.state === "connected" ? (pl.slow ? "wait" : "on") : pl?.state === "connecting" ? "wait" : "off"}`);
      if (pl?.quiet) { dot.title = statusOf(r); dot.setAttribute("role", "img"); dot.setAttribute("aria-label", statusOf(r)); name.after(dot); }
      else { const st = el("span", `ft-status${r.off ? " off" : ""}`, statusOf(r)); st.title = statusOf(r); name.after(dot, st); }
    }
    // (every folder (a host's, one in Cloud, My files, a subfolder): its own "+", on hover or focus (William, Dec 19:
    //  "there's no way to make a new file on a host")), the same New menu, into that folder
    if (r.kind === "dir" && !r.off && !r.pending && placeOf(r.place)?.pl.writable !== false) {
      const acts = el("span", "ft-acts ft-dir-acts");
      const plus = el("button", "ft-act ft-plus", "＋"); plus.type = "button"; plus.tabIndex = -1;
      plus.title = `${newWords()} in ${r.name}`; plus.setAttribute("aria-label", plus.title); plus.setAttribute("aria-haspopup", "menu");
      plus.onclick = (e) => { e.stopPropagation(); focusRow(r.key); newMenu(r, plus); };
      acts.append(plus);
      name.after(acts);
    }
    // (where it is, and what's wrong with it, in words, on the row and in its accessible name; Keep on this device, where
    //  the place can)
    if (r.entry && !r.pending) {
      const said = stateWords(r.entry), wrong = r.entry.error;
      // (this browser's own: a word, for its name needs the room)
      if (said) { const x = el("span", "ft-state", placeOf(r.place)?.pl.kind === "browser" && r.entry.pinned ? (r.entry.cached === "all" ? "kept" : "coming") : said); x.title = said; d.append(x); }
      if (wrong) d.append(el("span", "ft-err", wrong));
      if (said || wrong) d.setAttribute("aria-label", [r.name, said, wrong].filter(Boolean).join(": "));
      // (this browser's own: in its menu alone, for most files here come and go by themselves)
      if (!r.off && placeOf(r.place)?.io.pin && placeOf(r.place)?.pl.kind !== "browser") {
        const keepIt = el("button", "ft-keep", r.entry.pinned ? "Kept" : "Keep"); keepIt.type = "button"; keepIt.tabIndex = -1;
        keepIt.title = r.entry.pinned ? "Stop keeping on this device" : "Keep on this device";
        keepIt.setAttribute("aria-pressed", String(!!r.entry.pinned)); keepIt.setAttribute("aria-label", `Keep ${r.name} on this device`);
        keepIt.onclick = (e) => { e.stopPropagation(); void pin(r); };
        keepIt.ondblclick = (e) => e.stopPropagation();
        d.append(keepIt);
      }
    }
    // (a large folder: how many entries it has, beside its name)
    if (r.kind === "dir" && r.count !== undefined && r.count >= BIG) {
      const n = el("span", "ft-count", `(${r.count.toLocaleString("en")} items)`);
      name.classList.add("has-count"); name.after(n);
      d.title = `${r.name} · ${r.count.toLocaleString("en")} items`;
    }
    // (its menu, by ⋯ too (on hover or focus; always on a touch screen), as by a right-click (William, Dec 19: one menu,
    //  both ways, on chats and on files))
    if (r.kind === "file" || r.kind === "dir" || r.kind === "link" || r.kind === "place") {
      // (its "⋯" drawn by CSS: the row's text stays its name)
      const more = el("button", "ft-act ft-more"); more.type = "button"; more.tabIndex = -1;
      more.title = `More for ${label}`; more.setAttribute("aria-label", more.title); more.setAttribute("aria-haspopup", "menu");
      more.onclick = (e) => { e.stopPropagation(); if (!selected.has(r.key)) focusRow(r.key); const b = more.getBoundingClientRect(); menu(r, b.left, b.bottom + 2); };
      let acts = d.querySelector<HTMLElement>(":scope > .ft-acts");
      if (!acts) { acts = el("span", "ft-acts"); name.after(acts); }
      acts.append(more);
    }
    if (r.kind === "place") { /* (its "+" and its line: above) */ }
    else if (r.lock) {
      // (a host's folder in Cloud: a lock (its own key), and its line)
      const lk = el("span", "ft-lock"); lk.append(icon("lock")); lk.setAttribute("role", "img"); lk.title = r.lock; lk.setAttribute("aria-label", r.lock);
      name.after(lk); d.title = r.lock;
      d.append(el("div", `ft-status${r.off ? " off" : ""}`, r.status ?? ""));
    } else if (r.pending) { d.title = `${r.name} · ${r.pendingWhat ?? "being made"}…`; if (r.pendingWhat) d.append(el("span", "ft-pending", `${r.pendingWhat}…`)); }
    else if (r.kind === "file" && r.size !== undefined) d.title = `${r.name} · ${sizeText(r.size)}${r.target ? ` → ${r.target}` : ""}${r.entry?.error ? ` · ${r.entry.error}` : ""}`;
    else if (r.kind === "link" && r.target) d.title = `${r.name} → ${r.target}`;
    return d;
  }
  const rowOf = (key: string | null | undefined) => { const i = indexOfKey(key); return i >= 0 ? rows[i] : null; };
  /** A row's element, by its key, if it's drawn (in view). (Never a [data-key="…"] selector: a key has a NUL between
   *  its place and path, which CSS.escape makes U+FFFD, so such a selector matches nothing: a drop onto a file found no
   *  folder, Dec 19.) */
  const elOf = (key: string | null | undefined): HTMLElement | null => { if (!root || !key) return null; const x = drawn.get(key); return x && !x.el.hidden && x.el.parentElement === root ? x.el : null; };
  /** The folder a row means: a folder or place itself, a file's own folder. */
  const dirOf = (r: Row) => {
    const d = r.kind === "dir" || r.kind === "place" || r.kind === "slot" ? r.path : parentOf(r.path);
    return d;
  };

  function toggle(r: Row, want?: boolean) {
    if (r.kind !== "dir" && r.kind !== "place") return;
    const on = want ?? !open.has(r.key);
    if (on) { open.add(r.key); if (r.path && !lists.has(k(r.place, r.path)) || (r.path && lists.get(k(r.place, r.path)) && typeof lists.get(k(r.place, r.path)) === "object" && "error" in (lists.get(k(r.place, r.path)) as object))) void load(r.place, r.path); }
    else open.delete(r.key);
    saveOpen();
    draw();
  }
  const pinning = new Set<string>();
  /** Keep on this device, or stop: one request at a time for each, the row drawn from the place's own answer. */
  async function pin(r: Row) {
    const io = live(r.place);
    if (!io?.pin || pinning.has(r.key)) return;
    pinning.add(r.key);
    try { await io.pin(r.path, !r.entry?.pinned); } catch (e) { hooks.toast(`${r.name}: ${errText(e)}`, { ms: 5000 }); }
    finally { pinning.delete(r.key); }
    await load(r.place, parentOf(r.path));
  }
  let opens = 0; // (each file opened or asked for numbered: the last one counts)
  function openFile(r: Row, how: { preview?: boolean; pin?: boolean; made?: boolean } = {}) {
    if (r.kind !== "file" && r.kind !== "link") return;
    const p = placeOf(r.place);
    // (offline, a file that's all on this device still opens)
    if (!p || !p.io.live() && r.entry?.cached !== "all") {
      // (and it's tried now)
      if (p) void askAgain(r.place, parentOf(r.path));
      // (a file this browser keeps, opened here lately, opens from that, unless something else was picked meanwhile)
      const n = ++opens;
      void (p?.io.kept?.(r.path) ?? Promise.resolve(false)).catch(() => false).then((kept) => {
        if (n !== opens) return;
        if (kept) hooks.open(addrOf(r), how);
        else hooks.toast(`${awayOf(r.place)}${placeOf(r.place)?.pl.old ? "" : ": its files open when it's back"}`, { ms: 4000 });
      });
      return;
    }
    opens++;
    // (a damaged or missing file: why, said; nothing opened)
    if (r.entry?.error) return hooks.toast(`${r.name}: ${r.entry.error}`, { ms: 5000 });
    const a = addrOf(r);
    const t = p.io.address?.(a.path);
    if (t) noteRecent(t);
    hooks.open(a, how);
  }
  /** Why nothing of a place can be had now: "studio is offline", or what it needs. */
  const awayOf = (place: string) => `${labelOf(place)} ${placeOf(place)?.pl.old ? "needs an update" : placeOf(place)?.pl.state === "connecting" ? "is still connecting" : "is offline"}`;
  const live = (place: string) => { const p = placeOf(place); if (p?.io.live()) return p.io; hooks.toast(awayOf(place), { ms: 4000 }); return null; };
  /** A place's files to change: live, and one the person can change files in (else said, and null). */
  const writable = (place: string) => { const io = live(place); if (!io) return null; if (placeOf(place)?.pl.writable === false || io.writable?.() === false) { hooks.toast(`${labelOf(place)} is read only here`, { ms: 4000 }); return null; } return io; };
  /** The listing of a folder now, as far as this page has it (the pending new ones too): for a free name, without a round trip. */
  const namesIn = (place: string, dir: string) => { const l = lists.get(k(place, dir)); const es = l && typeof l === "object" && "entries" in l ? l.entries : []; return new Set([...es.map((e) => e.name), ...[...pendingNew.values()].filter((p) => p.place === place && p.dir === dir).map((p) => p.entry.name)]); };
  const freeIn = (place: string, dir: string, base: string, ext: string) => { const taken = namesIn(place, dir); for (let i = 1; i < 1000; i++) { const n = `${base}${i > 1 ? ` ${i}` : ""}${ext}`; if (!taken.has(n)) return n; } return `${base} ${Date.now()}${ext}`; };
  /** A new notebook, Markdown file, file or folder, in the folder `r` means: its row at once, its name being typed
   *  (offered: "Untitled.ipynb", the first free one). */
  function startNew(r: Row, what: NewKind | "file" | "folder") {
    if (!writable(r.place)) return;
    const dir = dirOf(r);
    if (!dir) return;
    const dk = r.kind === "file" || r.kind === "link" || dir !== r.path ? k(r.place, dir) : r.key;
    open.add(dk); saveOpen();
    if (!lists.has(k(r.place, dir))) void load(r.place, dir);
    const [base, ext] = NEW_NAME[what as NewKind];
    // (a file of any kind: "untitled.txt" offered, all of it selected, so its name is typed whole, extension too)
    ask({ kind: what === "folder" ? "folder" : "file", place: r.place, dir, initial: freeIn(r.place, dir, base, ext), whole: what === "file" });
  }
  /** "+": what to make (a menu under it), in the folder `r` means: the full New menu (William, Dec 19: "New whiteboard",
   *  "Examples" and a LaTeX document were missing). Examples are the page's (copied into this browser). */
  function newMenu(r: Row, at: HTMLElement) {
    const b = at.getBoundingClientRect();
    hooks.warm?.();
    popMenu(b.left, b.bottom + 2, newItems(r), "ft-newmenu", () => focusRow(r.key));
  }
  /** The New section (NEW_SECTION), for the folder `r` means: what this page offers of it (Examples… where it has
   *  them). The "+" menus, ⋯ and right-click all show this; in a place that's read only here, each item off. */
  const newItems = (r: Row): Item[] => {
    const run: Record<NewKey, (() => void) | null> = {
      notebook: () => startNew(r, "notebook"), markdown: () => startNew(r, "markdown"), latex: () => startNew(r, "latex"),
      whiteboard: () => startNew(r, "whiteboard"), whitespace: () => startNew(r, "whitespace"),
      file: () => startNew(r, "file"), folder: () => startNew(r, "folder"),
      upload: () => pickUpload(r), examples: hooks.examples ? () => hooks.examples!() : null,
    };
    const ro = placeOf(r.place)?.pl.writable === false;
    return NEW_SECTION.flatMap((x): Item[] => (!x ? [null] : run[x.key] ? [[x.label, run[x.key]!, "", ro && x.key !== "examples", x.ext ?? "", x.title]] : []));
  };
  /** What a "+" makes, for its title. */
  const newWords = () => `New notebook, Markdown file, LaTeX document, whiteboard${hooks.view3d ? ", whitespace" : ""}, file or folder`;
  /** A place's own "+" (its row's, at the top): into the folder selected in that place, if one is (a file: its folder),
   *  else the place's top. */
  const plusTarget = (r: Row): Row => {
    const f = rowOf(focusKey);
    return f && f.place === r.place && f.kind !== "note" && f.kind !== "place" && !f.off ? f : r;
  };
  async function commitEdit(ed: Editing, name: string, was: string) {
    if (badName(name)) { if (name) hooks.toast(`"${name}" can't be a file's name`, { ms: 3000 }); draw(); return; }
    const io = writable(ed.place);
    if (!io) return draw();
    const to = joinPath(ed.dir, name), key = k(ed.place, to), since = ++picks;
    if (ed.kind !== "rename") {
      // (made at once: its row shown now, as it will be; the file written, then opened; the folder listed again after.
      //  A name taken: said, and the name is offered again to change)
      if (namesIn(ed.place, ed.dir).has(name)) { hooks.toast(`${name} is already there${ed.left ? ": nothing made" : ": give it another name"}`, { ms: 3000 }); if (ed.left) return draw(); return ask({ ...ed, initial: name }); }
      const bytes = ed.kind === "file" ? firstBytes(name) : null, writes = bytes && !ed.left && /\.ipynb$/i.test(name) ? hooks.writes?.() : undefined;
      pendingNew.set(key, { place: ed.place, dir: ed.dir, entry: { name, kind: ed.kind === "folder" ? "dir" : "file", size: bytes?.length ?? 0 }, at: Date.now() });
      focusKey = key; chooseAnew(); choose(key); picks++;
      draw();
      // (opened as soon as it can be read: My files' at once, its first version saved meanwhile (William, Dec 19: a new
      //  notebook took 5 s to show its cell); a host's once written there)
      let opened = false;
      const openIt = () => {
        if (opened || !bytes) return;
        opened = true;
        openFile({ key, place: ed.place, path: to, kind: "file", depth: 0, name, off: false }, { pin: true, made: !ed.left });
        writes?.into({ place: ed.place, path: to });
      };
      try {
        if (bytes) { const w = await io.write(to, bytes, { create: true, person: true, queued: openIt }); if (w.conflict) throw new Error("it's already there"); }
        else await io.mkdir(to);
        const pn = pendingNew.get(key); if (pn) pn.at = Date.now();
        openIt();
        void load(ed.place, ed.dir);
      } catch (e) {
        pendingNew.delete(key);
        writes?.not();
        hooks.toast(`Not made: ${/exists|already/.test(errText(e)) ? `${name} is already there` : errText(e)}`, { ms: 5000 });
        draw();
        void load(ed.place, ed.dir);
      }
      return;
    }
    try {
      // (while its name was typed: still that one?)
      const { now, not } = await sure([{ place: ed.place, path: ed.path!, kind: ed.was ?? "file", id: ed.id }]);
      if (!now.length) { nothingDone(not); return draw(); }
      if (await io.exists(to)) { hooks.toast(`${name} is already there`, { ms: 3000 }); return draw(); }
      let id: string | undefined;
      await renamed(ed.place, ed.path!, to, ed.id, since, async () => (id = await move(io, ed.path!, to, rows.find((r) => r.key === k(ed.place, ed.path!))?.kind ?? "file", ed.id)), () => load(ed.place, ed.dir, name));
      // (Undo: named back, if that name is still free)
      const from = ed.path!, kind = rows.find((r) => r.key === key)?.kind ?? "file";
      hooks.toast(`Renamed ${was} to ${name}`, { ms: 8000, undo: async () => {
        const since = ++picks;
        try {
          if (await io.exists(from)) throw new Error(`${was} is there again`);
          await renamed(ed.place, to, from, id, since, () => move(io, to, from, kind, id), () => load(ed.place, ed.dir, was), true);
          hooks.toast(`Named ${was} again`, { ms: 2500 });
        } catch (e) { hooks.toast(`Not undone: ${errText(e)}`, { ms: 5000 }); draw(); }
      } });
    } catch (e) { hooks.toast(`Not renamed: ${errText(e)}`, { ms: 5000 }); draw(); }
  }
  const expecting = (id?: string): Expected | undefined => (id === undefined ? undefined : { id });
  /** Within one place: its own rename, else a copy and the original to the Trash. `id`: which file is meant (another at
   *  that path now is refused). Its id after, where the place says. */
  async function move(io: PlaceIO, from: string, to: string, kind: string, id?: string): Promise<string | undefined> {
    if (io.rename) return ((await io.rename(from, to, expecting(id))) as { id?: string } | undefined)?.id;
    await copyAll(io, from, kind, io, to, undefined, undefined, { live: true });
    await io.trash(from, expecting(id));
  }
  /** To the Trash, at once (William, Dec 19: "nothing at all appears to happen for several seconds"): the rows gone and
   *  the toast with Undo shown now; the Trash's own work (a large folder's commit in Cloud) done after, and a failure
   *  puts the rows back, said. Undo before it's done waits for it, then puts them back. */
  /** deletes whose Trash work isn't done yet (a Trash shown waits for them) */
  const trashing = new Set<Promise<unknown>>();
  /** a file, folder or link, and not one still being copied or moved to where it's shown */
  const settledItem = (r: Row) => (r.kind === "file" || r.kind === "dir" || r.kind === "link") && !(r.pending && r.pendingWhat);
  /** Whether what's at `path` is only what was there before: its folder's list is on its way (the page just loaded, or its
   *  place just back), and it may be another thing by now (a folder of that name). */
  const unsure = (place: string, path: string) => { const key = k(place, parentOf(path)), l = lists.get(key); return !!placeOf(place)?.io.live() && !pendingNew.has(k(place, path)) && (older.has(key) || !(l && typeof l === "object")); };
  const UNREAD = "its folder couldn't be read in time";
  /** What the person pointed at, as it was shown then (a menu opened, a drag begun, a file cut: Row and Clip's items) */
  type Pointed = { place: string; path: string; kind: string; id?: string; version?: string; entry?: Entry };
  /** The entry at `path` by its folder's list now; undefined: there is none; null: that can't be told. */
  function entryNow(place: string, path: string): Entry | undefined | null {
    const l = lists.get(k(place, parentOf(path))), name = baseOf(path);
    if (unsure(place, path)) return null;
    if (!l || typeof l !== "object") return undefined;
    if (!("entries" in l)) return null;
    const e = l.entries.find((x) => x.name === name);
    if (e) return e;
    // (not all of it is here: a very long list cut short, or one read by pages)
    return l.truncated || l.paged ? null : undefined;
  }
  const GONE = "it isn't there any more", CHANGED = "it has changed since it was last read";
  /** Just before anything is deleted, renamed, moved or copied: each of `l` against its folder's list now (waited for, if
   *  it's on its way). `now`: those that are still what was pointed at, with their entries; `not`: the others, each with
   *  why; `gone`: those of them that are known to be another thing, or nothing. What is another by now (its kind; its id,
   *  else its version, where both were told) is never touched.
   *  `ask`: their places are asked too, where they know files by an id: a change may not be listed yet. `copy`: what's
   *  written in it since makes no difference, and a list that isn't here isn't waited for. */
  async function sure<T extends Pointed>(l: T[], { ask = false, copy = false } = {}): Promise<{ now: { it: T; e?: Entry }[]; not: Map<T, string>; gone: Set<T> }> {
    const now: { it: T; e?: Entry }[] = [], not = new Map<T, string>(), gone = new Set<T>(), wait = copy ? [] : l.filter((x) => unsure(x.place, x.path));
    const idOf = (it: T) => (it.entry ?? it).id;
    const slow = setTimeout(() => hooks.toast("Reading what's there now…", { ms: 3000 }), 700);
    try {
      if (wait.length) await Promise.all([...new Set(wait.map((x) => k(x.place, parentOf(x.path))))].map((d) => { const [pl, pa] = d.split("\u0000"); return Promise.race([load(pl, pa), new Promise((r) => setTimeout(r, 15_000))]); }));
      // (asked before the lists are looked at, so nothing is waited for between that and what's done)
      if (ask) await Promise.all(l.map(async (it) => {
        const io = placeOf(it.place)?.io, id = idOf(it);
        if (id === undefined || !io?.still || !io.live()) return;
        try {
          const still = await Promise.race([io.still(it.path, id), new Promise<null>((r) => setTimeout(r, 15_000, null))]);
          if (still === null) not.set(it, UNREAD); else if (!still) { not.set(it, GONE); gone.add(it); }
        } catch (e) { not.set(it, errText(e)); }
      }));
    } finally { clearTimeout(slow); }
    // (what the lists don't say yet: read again)
    for (const d of new Set([...gone].map((x) => k(x.place, parentOf(x.path))))) { const [pl, pa] = d.split("\u0000"); void load(pl, pa); }
    for (const it of l) {
      if (not.has(it)) continue;
      const was = it.entry ?? it, e = entryNow(it.place, it.path);
      // (just made here: in no list yet)
      if (!e && (pendingNew.has(k(it.place, it.path)) || (copy && e === null))) { now.push({ it }); continue; }
      const why = e === null ? UNREAD : !e ? GONE : e.kind !== it.kind ? (e.kind === "dir" ? "it's a folder now" : "it's another thing now")
        : was.id !== undefined && e.id !== undefined ? (was.id !== e.id ? GONE : "") : !copy && was.version !== undefined && e.version !== undefined && was.version !== e.version ? CHANGED : "";
      if (why) { not.set(it, why); if (why !== UNREAD) gone.add(it); } else now.push({ it, e: e! });
    }
    if (not.size) draw();
    return { now, not, gone };
  }
  /** What was left alone, and why, to be said */
  const whyNot = (not: Map<Pointed, string>) => { const l = [...not].map(([x, why]) => `${baseOf(x.path)}: ${why}`); return `${l.slice(0, 3).join("; ")}${l.length > 3 ? `; and ${l.length - 3} more` : ""}`; };
  const nothingDone = (not: Map<Pointed, string>) => { if (not.size) hooks.toast(`${whyNot(not)}. Nothing was done.`, { ms: 6000 }); };
  async function rename(r: Row) {
    if (!writable(r.place)) return;
    // (by what it is, here and as the name is given: what's written in it (a log, a folder an agent works in) makes it no
    //  other, and a new name takes nothing from it)
    const waits = unsure(r.place, r.path), { now, not } = await sure([{ place: r.place, path: r.path, kind: r.kind, id: r.entry?.id }]);
    if (!now.length) return nothingDone(not);
    if (waits && focusKey !== r.key) return;
    ask({ kind: "rename", place: r.place, dir: parentOf(r.path), path: r.path, id: (now[0].e ?? r.entry)?.id, was: r.kind });
  }
  /** those a Delete is asking about: pressed again for them alone meanwhile, it's the same one */
  const deleting = new Set<string>();
  async function trashRows(rs: Row[]) {
    rs = topsOf(rs.filter(settledItem));
    if (!rs.length || rs.some((r) => !writable(r.place)) || rs.every((r) => deleting.has(r.key))) return;
    const asked = new Map(rs.map((r) => [r.key, was.get(r.key)]));
    for (const r of rs) deleting.add(r.key);
    const { now, not, gone } = await sure(rs, { ask: true }).finally(() => { for (const r of rs) deleting.delete(r.key); });
    if (not.size) {
      // (said now, so not again at the next press, which is about the others)
      for (const r of gone) {
        const key = r.key, a = asked.get(key);
        if (!a || not.get(r) === CHANGED) continue;
        if (lost.get(key) === a) lost.delete(key); else if (selected.has(key) && was.get(key) === a) told.set(key, a);
      }
      if ([...not.values()].every((why) => why === GONE)) return sayGone(not.size, rs.length, rs.every((r) => not.has(r) || selected.has(r.key)));
      return nothingDone(not);
    }
    rs = now.map(({ it, e }) => (e ? { ...it, entry: e, size: e.size } : it)).filter((r) => !((movingAway.get(r.key) ?? 0) > Date.now()));
    if (!rs.length) return;
    const ios = rs.map((r) => writable(r.place));
    if (ios.some((io) => !io)) return;
    const dirs = new Set(rs.map((r) => k(r.place, parentOf(r.path))));
    const relistAll = () => { for (const d of dirs) { const [pl, pa] = d.split("\u0000"); void load(pl, pa); } };
    for (const r of rs) movingAway.set(r.key, Date.now() + 15 * 60_000);
    // (only these: something else may have been selected since)
    const going = new Set(rs.map((r) => r.key));
    for (const key of [...selected]) for (let x = key; x; x = x.slice(0, Math.max(0, x.lastIndexOf("/")))) if (going.has(x)) { selected.delete(key); break; }
    draw();
    const undos: { r: Row; undo: () => Promise<unknown> }[] = [];
    // (what's typed in it and not saved yet goes into it first, so that it's there if this is undone; one that can't be saved,
    //  or not soon, is deleted as it is)
    const trashOne = async (io: PlaceIO, r: Row) => {
      const its = hooks.deleting?.(addrOf(r));
      try {
        await Promise.race([its?.saved, new Promise((ok) => setTimeout(ok, 3000))]).catch(() => {});
        undos.push({ r, undo: await io.trash(r.path, expecting(r.entry?.id)) });
      } finally { its?.release(); }
    };
    const work = (async () => {
      for (let i = 0; i < rs.length; i++) {
        await trashOne(ios[i]!, rs[i]);
        hooks.trashed?.(addrOf(rs[i]));
      }
    })();
    work.catch(() => {});
    hooks.trashing?.(rs.map(addrOf), work);
    trashing.add(work); void work.finally(() => trashing.delete(work)).catch(() => {});
    const where = labelOf(rs[0].place).replace(/s?$/, (s) => (s ? "s'" : "'s"));
    let undone = false;
    // (each put back on its own: one that can't be never keeps the others in the Trash)
    const putBack = async () => {
      const back = undos.splice(0).reverse(), wrong: string[] = [];
      for (const { r, undo } of back) try { await undo(); hooks.back?.(addrOf(r)); } catch (e) { wrong.push(errText(e)); }
      hooks.toast(!wrong.length ? "Put back" : `Not put back${back.length > 1 ? ` (${wrong.length} of ${back.length})` : ""}: ${wrong[0]}`, { ms: wrong.length ? 5000 : 2000 });
      for (const r of rs) movingAway.delete(r.key);
      draw(); relistAll();
    };
    hooks.toast(`${rs.length === 1 ? rs[0].name : `${rs.length} items`} moved to ${where} Trash`, {
      ms: 8000,
      undo: async () => {
        undone = true;
        try { await work; } catch { return; } // (its failure is said, with an Undo for what went)
        await putBack();
      },
    });
    try {
      await work;
      // (gone: kept out of view until its folder's listing hasn't it)
      if (!undone) for (const r of rs) movingAway.set(r.key, Date.now() + 30_000);
    } catch (e) {
      for (const r of rs) movingAway.delete(r.key);
      draw();
      hooks.toast(`Not deleted: ${errText(e)}${undos.length ? ` (${undos.length} of ${rs.length} were)` : ""}`, { ms: 8000, ...(undos.length ? { undo: putBack } : {}) });
    } finally { relistAll(); }
  }
  function setClip(cut: boolean, rs: Row[]) {
    rs = topsOf(rs.filter(settledItem));
    if (!rs.length || (cut && rs.some((r) => !writable(r.place)))) return;
    clip = { cut, items: rs.map(itemOf) };
    hooks.toast(`${cut ? "Cut" : "Copied"} ${rs.length === 1 ? rs[0].name : `${rs.length} items`}: paste it into a folder (Ctrl+V)`, { ms: 2500 });
    draw();
  }
  const itemOf = (r: Row): Clip["items"][number] => ({ place: r.place, path: r.path, kind: r.kind, size: r.size ?? 0, ...(r.entry?.id !== undefined ? { id: r.entry.id } : {}), ...(r.entry?.version !== undefined ? { version: r.entry.version } : {}) });
  /** what was cut, while it's being moved */
  let pasting: Clip | null = null;
  /** of what was cut or copied: what's another thing by now, or gone (it isn't any more) */
  const others = new WeakSet<Clip["items"][number]>();
  async function paste(target: Row) {
    const c = clip;
    if (!c) return hooks.toast("Nothing to paste: cut or copy a file first", { ms: 2500 });
    if (c === pasting) return hooks.toast("Still moving what was cut: paste again when it's done", { ms: 3000 });
    if (c.cut) pasting = c;
    const went: Clip["items"] = [];
    await transfer(c.items, target, c.cut, went).finally(() => { if (pasting === c) pasting = null; });
    // (a move: what went isn't cut any more; what didn't (it failed, or was cancelled) still is. What isn't there any more
    //  is out of it, cut or copied: the next Paste is of the others)
    if (clip === c) { const left = c.items.filter((x) => !(c.cut && went.includes(x)) && !others.has(x)); if (left.length < c.items.length) clip = left.length ? { cut: c.cut, items: left } : null; draw(); }
  }
  /** Files and folders into the folder `target` means: moved (`cut`: within a place, its own rename; across places, a
   *  copy, then the original to its place's Trash once the copy is whole), or copied. The toast says what was done.
   *  `went`: told each one that did. */
  async function transfer(items: Clip["items"], target: Row, cut: boolean, went: Clip["items"] = []): Promise<void> {
    const dstIo = writable(target.place);
    const dir = dirOf(target);
    if (!dstIo || !dir) return;
    // (a move takes its files from where they are: each of those places changed too)
    if (cut && items.some((it) => !writable(it.place))) return;
    // (every place it comes from there now, before anything is shown on its way)
    if (items.some((it) => !live(it.place))) return;
    // (all of them, or none)
    {
      const { now, not, gone } = await sure(items, { ask: true, copy: !cut });
      for (const it of gone) others.add(it);
      if (not.size) return nothingDone(not);
      for (const { it, e } of now) if (e) Object.assign(it, { size: e.size, ...(e.id !== undefined ? { id: e.id } : {}) });
      items = now.map((x) => x.it);
    }
    let files = 0, folders = 0, bytes = 0, missing = 0, links = 0, stayed = 0, left = "", unreached = false; // (`stayed`: there already)
    /** the folder being copied now: a copy that stops leaves what it made of it */
    let making: Clip["items"][number] | null = null;
    // (what was moved within its place, for Undo: by its new id, where the place says one)
    const back: { from: string; to: string; kind: string; id?: string }[] = [];
    const where = labelOf(target.place);
    const tr = beginTransfer(`${cut ? "Moving" : "Copying"} ${items.length === 1 ? baseOf(items[0].path) : `${items.length} items`} to ${where}`);
    tr.total = items.filter((it) => it.kind !== "dir").length;
    // (shown at once: each where it goes, greyed ("moving…", "copying…"), a moved one gone from where it was; the
    //  folder it goes into open. Put back if it fails)
    const shown: { away?: string; at: string }[] = [];
    {
      const taken = namesIn(target.place, dir);
      for (const it of items) {
        if (it.place === target.place && (dir === it.path || dir.startsWith(it.path + "/") || (cut && parentOf(it.path) === dir))) continue;
        let name = baseOf(it.path);
        for (let i = 1; i < 1000 && taken.has(name); i++) name = copyPath(baseOf(it.path), i);
        taken.add(name);
        const at = k(target.place, joinPath(dir, name));
        pendingNew.set(at, { place: target.place, dir, entry: { name, kind: it.kind === "dir" ? "dir" : it.kind === "link" ? "link" : "file", size: it.size }, at: Date.now(), what: cut ? "moving" : "copying" });
        const away = cut ? k(it.place, it.path) : undefined;
        if (away) movingAway.set(away, Date.now() + 120_000);
        shown.push({ away, at });
      }
      if (shown.length) { open.add(target.kind === "file" || target.kind === "link" || dir !== target.path ? k(target.place, dir) : target.key); draw(); }
    }
    // (done: kept hidden where it was until that folder's listing hasn't it (a moment), shown where it is until its
    //  listing has it; failed: back as it was)
    const unshow = (failed: boolean) => { for (const x of shown) { if (failed) { if (x.away) movingAway.delete(x.away); pendingNew.delete(x.at); } else { if (x.away) movingAway.set(x.away, Date.now() + 30_000); const pn = pendingNew.get(x.at); if (pn) { pn.what = undefined; pn.at = Date.now(); } } } draw(); };
    try {
      for (const it of items) {
        if (tr.cancelled) throw new Error("cancelled");
        const src = live(it.place);
        if (!src) throw new Error(awayOf(it.place));
        if (it.place === target.place && (dir === it.path || dir.startsWith(it.path + "/"))) throw new Error(`${baseOf(it.path)} can't go into itself`);
        if (cut && it.place === target.place && parentOf(it.path) === dir) { went.push(it); stayed++; continue; }
        // (the one that was cut, copied or dragged, not another at its name since)
        if (it.id !== undefined && src.still && !(await src.still(it.path, it.id))) throw new Error(`${baseOf(it.path)} was moved or replaced meanwhile`);
        // (cancelled: nothing after the one it was on; the others stay where they are)
        if (tr.cancelled) throw new Error("cancelled");
        await atFreeName(dstIo, joinPath(dir, baseOf(it.path)), async (to) => {
          // (named otherwise than shown (taken meanwhile): the one shown goes; the listing shows it as it is)
          { const x = shown.find((y) => y.away === k(it.place, it.path) || (!y.away && pendingNew.get(y.at)?.entry.name === baseOf(it.path))); if (x && x.at !== k(target.place, to)) { pendingNew.delete(x.at); x.at = k(target.place, to); pendingNew.set(x.at, { place: target.place, dir, entry: { name: baseOf(to), kind: it.kind === "dir" ? "dir" : "file", size: it.size }, at: Date.now(), what: cut ? "moving" : "copying" }); draw(); } }
          // (a move: what's open of it saved first, and its tabs follow it)
          const was = { place: it.place, path: it.path }, now = { place: target.place, path: to };
          if (it.place === target.place && cut) { await followed(was, now, async () => { back.push({ from: it.path, to, kind: it.kind, id: await move(dstIo, it.path, to, it.kind, it.id) }); }); it.kind === "dir" ? folders++ : (files++, tr.done++, bytes += it.size); transferMoved(); }
          else {
            // (a folder: how many files first, then "copying 42 of 175 files" on its row and in the toast as it goes, and
            //  "saving…" while its last batch is saved; never "(empty)" while it fills)
            const at = k(target.place, to);
            // (a move's always from the place itself; a copy's from its saved copy only if that's all there was at its start)
            const fromLive = cut || !src.saved?.();
            const { total, lists } = it.kind === "dir" ? await countFiles(src, it.path, fromLive, () => tr.cancelled) : { total: 0, lists: undefined };
            const say = (t: string) => { const pn = pendingNew.get(at); if (pn) { pn.what = t; drawSoon(); } };
            const made: Copying["made"] = cut && it.kind === "dir" ? new Map() : undefined, read: Copying["read"] = cut ? new Map() : undefined;
            if (it.kind === "dir" && !cut) making = it;
            let saidAt = 0;
            if (total) { say(`copying 0 of ${total.toLocaleString("en")} files`); filling.add(at); tr.total += total; transferMoved(); }
            const base = { done: tr.done, bytes: tr.bytes };
            const rows: FolderRow[] | undefined = made && src.listWhole ? [] : undefined;
            const across = () => copyAll(src, it.path, it.kind, dstIo, to, (c) => {
              tr.done = base.done + c.files; tr.bytes = base.bytes + c.bytes; transferMoved();
              if (!total) return;
              if (c.files >= total) say(`saving ${total.toLocaleString("en")} files`);
              else if (Date.now() - saidAt > 200) { saidAt = Date.now(); say(`copying ${c.files.toLocaleString("en")} of ${total.toLocaleString("en")} files`); }
            }, () => tr.cancelled, { whole: cut, live: fromLive, lists, made, read, rows, id: it.kind === "dir" ? undefined : it.id }).finally(() => filling.delete(at));
            let n: { files: number; bytes: number; missing?: number; links?: number } = { files: 0, bytes: 0 };
            if (cut) await followed(was, now, async () => {
              // (stopped or failed partway: what this move had made there goes to that place's Trash, never what came into
              //  that folder otherwise; the folder is whole where it was, so moving it again makes it once)
              let folder: FolderExpect | undefined;
              try {
                n = await across();
                if (rows) folder = await folderExpect(rows);
                if (made && tr.cancelled) throw new Error("cancelled");
                // (the original goes only as it was read: changed meanwhile, it stays, with what was written since)
                if (made) { say("checking…"); await unchangedSince(src, it.path, read!, lists!, () => tr.cancelled); await allThere(dstIo, made); }
                if (made && tr.cancelled) throw new Error("cancelled");
              }
              catch (e) { if (made) { const stays = await takeBack(dstIo, to, made).catch(() => null); left = stays !== false ? to : ""; unreached = stays === null; } throw e; }
              try { await src.trash(it.path, { ...expecting(it.id), ...(made ? { folder } : { sha256: read!.get(it.path) }) }); }
              catch (e) {
                // (no answer came: it may be done all the same, unless the place says that it has it)
                if ((e as { code?: unknown })?.code === "offline" && !(await hasIt(src, it.path))) throw new Error(`${errText(e)}. ${baseOf(it.path)} may be in the Trash of ${labelOf(it.place)} already; ${where} has the copy`);
                // A checked folder could be back at its name or still in the Trash. The host says which.
                if (folder && (e as { code?: unknown })?.code !== "offline") throw new Error(`${errText(e)} ${where} has the copy made before.`);
                throw new Error(`${errText(e)}. ${baseOf(it.path)} is still in ${labelOf(it.place)}, as it is now; ${where} has the copy made before`);
              }
            }); else n = await across();
            files += n.files; bytes += n.bytes; missing += n.missing ?? 0; links += n.links ?? 0; if (it.kind === "dir") folders++;
          }
        });
        making = null; went.push(it);
        void load(it.place, parentOf(it.path));
      }
      const some = (n: number, of: string) => (n ? [`${n.toLocaleString("en")} ${of}${n === 1 ? "" : "s"}`] : []);
      const n = files + folders, what = n && items.length === 1 ? baseOf(items[0].path) : [...some(files, "file"), ...some(folders, "folder")].join(" and ") || "nothing";
      // (Cancel pressed once the last original was on its way to the Trash, or renamed: it's moved all the same, and said)
      const did = cut && tr.cancelled ? `Cancelled too late: ${what} ${items.length === 1 || n === 1 ? "was" : "were"} moved` : `${cut ? "Moved" : "Copied"} ${what}`;
      hooks.toast(`${did} to ${dir === "/" ? labelOf(target.place) : baseOf(dir)}${missing ? `; without ${missing === 1 ? "a picture" : `${missing} pictures`} that can't be read here` : ""}${links ? `; without ${links === 1 ? "a link" : `${links.toLocaleString("en")} links`} that can't be followed` : ""}`, { ms: missing || links || back.length ? 8000 : 4000, near: true, undo: back.length && back.length === went.length - stayed ? () => unmove(dstIo, back) : undefined });
      unshow(false);
    } catch (e) {
      unshow(true);
      // (what of it is done, said: the items that went, and a folder's copy left partly made)
      const some = went.length ? `${went.length.toLocaleString("en")} of ${items.length.toLocaleString("en")} ${cut ? "were moved" : "were copied"}` : "";
      const part = left && unreached ? `what was copied of it is still in ${where}, as ${baseOf(left)}` : left ? `${baseOf(left)} in ${where} has other files too, which stay there` : making ? `what was copied of ${baseOf((making as Clip["items"][number]).path)} is in ${where}` : "";
      const rest = [some, part].filter(Boolean).join("; ");
      // (cancelled: what's copied stays, and the toast says how far it got; an error, said plainly, where it's seen)
      if (tr.cancelled && /cancelled/.test(errText(e)) && items.length > 1) hooks.toast(`Cancelled: ${went.length.toLocaleString("en")} of ${items.length.toLocaleString("en")} items ${cut ? "moved" : "copied"} (they stay)${part ? `; ${part}` : ""}`, { ms: 6000, near: true });
      else if (tr.cancelled && /cancelled/.test(errText(e)) && cut) hooks.toast(`Cancelled: ${baseOf(items[0].path)} stays where it was${part ? `; ${part}` : ""}`, { ms: 6000, near: true });
      else if (tr.cancelled && /cancelled/.test(errText(e))) hooks.toast(`Cancelled: ${tr.done.toLocaleString("en")} of ${tr.total.toLocaleString("en")} files copied (they stay)`, { ms: 6000, near: true });
      else hooks.toast(`${cut ? "Not moved" : "Not copied"}: ${errText(e)}${rest ? ` (${rest})` : ""}`, { ms: 8000 });
    }
    finally { endTransfer(tr); }
    open.add(target.kind === "file" || target.kind === "link" || dir !== target.path ? k(target.place, dir) : target.key); saveOpen();
    await load(target.place, dir);
  }
  /** A move's Undo: each back where it was, if its name there is free, and, where the place knows files by an id, if it's
   *  still the one moved. (A host doesn't: what has the name now goes back, with whatever was written to it since.) */
  async function unmove(io: PlaceIO, items: { from: string; to: string; kind: string; id?: string }[]) {
    const place = io.place, dirs = new Set<string>();
    try {
      for (const it of [...items].reverse()) {
        if (await io.exists(it.from)) throw new Error(`${baseOf(it.from)} is there again`);
        await followed({ place, path: it.to }, { place, path: it.from }, () => move(io, it.to, it.from, it.kind, it.id));
        // (shown there again at once, whether or not its folder has been listed since it was moved)
        movingAway.delete(k(place, it.from)); pendingNew.delete(k(place, it.to));
        dirs.add(parentOf(it.from)).add(parentOf(it.to));
      }
      hooks.toast(`Moved ${items.length === 1 ? baseOf(items[0].from) : `${items.length} items`} back`, { ms: 2500, near: true });
    } catch (e) { hooks.toast(`Not undone: ${errText(e)}`, { ms: 5000, near: true }); }
    for (const d of dirs) await load(place, d);
    draw();
  }
  async function upload(r: Row, files: (File | { file: File; rel: string })[]) {
    const io = writable(r.place);
    const dir = dirOf(r);
    if (!io || !dir || !files.length) return;
    const max = io.maxBytes ?? WRITE_MAX;
    let n = 0, bytes = 0;
    const made = new Set<string>(), large: string[] = [], odd: string[] = [];
    // (My files: in batches, a version per 500 files or 64 MB, not one per file)
    const batch = io.batch?.(dir) ?? null;
    const tr = beginTransfer(`Uploading to ${labelOf(r.place)}`);
    tr.total = files.length;
    try {
      for (const x of files) {
        const f = x instanceof File ? x : x.file, relp = x instanceof File ? f.name : x.rel;
        if (f.size > max) { large.push(`${f.name} (${sizeText(f.size)})`); continue; }
        if (tr.cancelled) throw new Error("cancelled");
        // (a dropped folder's files: in folders of the same names)
        // (a name that can't be a file's here (a control character in it): that file left out, said, never put elsewhere)
        const parts = relp.split("/").filter(Boolean);
        if (!parts.length || parts.some(badName)) { odd.push(JSON.stringify(relp).slice(1, -1)); continue; }
        let at = dir;
        for (const p of parts.slice(0, -1)) { at = joinPath(at, p); if (!made.has(at)) { made.add(at); if (!(await io.exists(at))) { if (batch) batch.mkdir(at); else await io.mkdir(at).catch(async (e) => { if (!(await io.exists(at))) throw e; }); } } }
        // (another upload of the same name at once: each its own file, the second named as a copy)
        const to = joinPath(at, parts.at(-1)!), data = new Uint8Array(await f.arrayBuffer());
        if (batch) await atFreeName(io, to, async (t) => batch.write(t, data)); else await writeFree(io, to, data);
        n++; bytes += f.size; tr.done = n; tr.bytes = bytes; transferMoved();
      }
      if (batch) await batch.done();
      const some = (xs: string[]) => `${xs.slice(0, 3).join(", ")}${xs.length > 3 ? ` and ${xs.length - 3} more` : ""}`;
      const tooLarge = [large.length ? `too large for now (files of up to ${sizeText(max)} can be uploaded here): ${some(large)}` : "", odd.length ? `a name that can't be used here: ${some(odd)}` : ""].filter(Boolean).join("; ");
      hooks.toast(!n && tooLarge ? `Not uploaded, ${tooLarge}` : `Uploaded ${n.toLocaleString("en")} file${n === 1 ? "" : "s"}, ${sizeText(bytes)}, to ${labelOf(r.place)}${dir !== rootOf(r.place) && dir !== "/" ? ` (${baseOf(dir)})` : ""}${tooLarge ? `. Not uploaded, ${tooLarge}` : ""}`, { ms: tooLarge ? 8000 : 4000, near: true });
    } catch (e) { if (tr.cancelled && /cancelled/.test(errText(e))) { if (batch) await batch.done().catch(() => {}); hooks.toast(`Cancelled: ${n} of ${files.length} files uploaded (they stay)`, { ms: 6000, near: true }); } else hooks.toast(`${n ? `Stopped: ${n} of ${files.length} files uploaded (they stay)` : "Not uploaded"}: ${errText(e)}`, { ms: 8000 }); }
    finally { endTransfer(tr); }
    open.add(r.kind === "file" || r.kind === "link" || dir !== r.path ? k(r.place, dir) : r.key); saveOpen();
    await load(r.place, dir);
  }
  const picker = Object.assign(document.createElement("input"), { type: "file", multiple: true, hidden: true });
  let pickFor: Row | null = null;
  picker.onchange = () => { const fs = [...(picker.files ?? [])]; picker.value = ""; if (pickFor) void upload(pickFor, fs); };
  function pickUpload(r: Row) { if (!writable(r.place)) return; pickFor = r; picker.click(); }
  /** An address as shown and copied: the place's own (address.ts's addressOf); a place without one, its name and the
   *  path, which no agent reads as an address. */
  const shownAddress = (a: TreeAddr) => placeOf(a.place)?.io.address?.(a.path) ?? `${labelOf(a.place)}: ${a.path}`;
  function copyAddress(r: Row) {
    const t = placeOf(r.place)?.io.address?.(r.path || "/");
    if (!t) return hooks.toast(`${labelOf(r.place)} has no address agents can use (its name can't be part of one)`, { ms: 4000 });
    hooks.copyText(t);
  }
  /** A place's Trash (William, Dec 19: "there is no way to show the trash"): the Trash row at the bottom of its listing,
   *  or its menu's Trash…. What was deleted, newest first: its name, the folder it was in (where the place says), when,
   *  its size; each put back (where it was, or beside it if that's taken: the place's own restore) or shown, read only.
   *  No Empty Trash yet: what's deleted is kept for the retention period. */
  async function showTrash(r: Row) {
    const p = placeOf(r.place);
    if (!p?.io.live()) return hooks.toast(`${awayOf(r.place)}${placeOf(r.place)?.pl.old ? "" : ": its Trash shows once it's back"}`, { ms: 3000 });
    if (!p.io.trashList) return hooks.toast(`${labelOf(r.place)} has no Trash to show here`, { ms: 3000 });
    document.querySelector(".ft-trash")?.remove();
    const dlg = el("div", "host-dlg ft-trash");
    dlg.dataset.folder = r.place;
    const box = el("div", "host-box ft-trash-box");
    const close = () => dlg.remove();
    const list = el("div", "ft-trash-list", "Reading…"), view = el("div", "ft-trash-view"); view.hidden = true;
    const row = el("div", "row"); const cb = el("button", "", "Close"); cb.type = "button"; cb.onclick = close; row.append(cb);
    const kept = el("p", "muted ft-trash-kept", "Deleted files stay here, each put back where it was by Restore. There's no Empty Trash here yet.");
    const more = hooks.deleted?.(r.place), elsewhere = el("div");
    box.append(el("h2", "", `Trash · ${labelOf(r.place)}`), kept, list, elsewhere, view, row);
    dlg.append(box); document.body.append(dlg);
    dlg.onpointerdown = (e) => { if (e.target === dlg) close(); };
    dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    // (a delete just made, still being done: waited for, so what was just deleted is listed)
    if (trashing.size) await Promise.allSettled([...trashing]);
    // (one put back: its folder listed again)
    const after = (t: TrashItem) => { void load(r.place, t.from && t.from.startsWith("/") ? t.from : "/"); changedHere(r.place, "/"); };
    try {
      const items = await p.io.trashList();
      list.replaceChildren();
      const head = el("div", "ft-trash-item ft-trash-head");
      head.append(el("span", "", "Name"), el("span", "", "Was in"), el("span", "", "Deleted"), el("span", "", "Size"), el("span", "", ""));
      if (items.length) list.append(head);
      // (a few hundred drawn at a time, the rest by Show more, which says how many)
      const rest = items.sort((a, b) => b.time - a.time);
      const older = el("button", "ft-trash-more"); older.type = "button";
      const empty = () => { if (!list.querySelector(".ft-trash-item:not(.ft-trash-head)")) { if (rest.length) showMore(); else list.textContent = more ? "Nothing in this browser's Trash." : "The Trash is empty."; } };
      const showMore = () => {
        for (const t of rest.splice(0, 300)) drawItem(t);
        older.remove();
        if (rest.length) { older.textContent = `Show more (${rest.length.toLocaleString("en")} older)`; list.append(older); }
      };
      older.onclick = showMore;
      const drawItem = (t: TrashItem, into = list) => {
        const it = el("div", "cloud-row ft-trash-item");
        it.dataset.path = t.path;
        const when = el("span", "ft-trash-when", t.time ? ago(t.time) : ""); if (t.time) when.title = new Date(t.time).toLocaleString();
        const size = el("span", "ft-trash-size", "…");
        void t.size?.().then((x) => { size.textContent = x; });
        const acts = el("span", "ft-trash-acts");
        if (t.read) {
          const ob = el("button", "", "Open"); ob.type = "button"; ob.title = "Show it as it was when deleted (read only)";
          ob.onclick = () => void t.read!().then((bytes) => {
            view.replaceChildren(el("div", "ft-trash-view-head", `${t.name} · as it was when deleted · read only`));
            const body = el("div", "ft-trash-view-body"); view.append(body);
            if (hooks.preview) hooks.preview(body, t.name, bytes); else body.append(el("pre", "code", new TextDecoder().decode(bytes.subarray(0, 200_000))));
            view.hidden = false; view.scrollIntoView({ block: "nearest" });
          }, (e) => hooks.toast(`Couldn't show it: ${errText(e)}`, { ms: 5000 }));
          acts.append(ob);
        }
        const rb = el("button", "primary", t.restoreLabel ?? "Restore"); rb.type = "button";
        rb.disabled = !t.restore; if (!t.restore) rb.title = "Not from this browser";
        rb.onclick = () => { rb.disabled = true; void t.restore!().then((said) => { it.remove(); hooks.toast(said, { ms: 3000 }); after(t); if (into === list) empty(); }, (e) => { rb.disabled = false; hooks.toast(`Not put back: ${errText(e)}`, { ms: 5000 }); }); };
        acts.prepend(rb);
        const nm = el("span", "ft-trash-name", t.name); nm.title = t.path;
        it.append(nm, el("span", "ft-trash-from", t.from), when, size, acts);
        into.append(it);
      };
      empty();
      more?.(elsewhere, drawItem);
    } catch (e) { list.textContent = `Couldn't read the Trash: ${errText(e)}`; }
  }

  // ---- menus: the context menu, and "+"'s
  /** a menu's item: its words, what it does, its keys, off, its extension (quiet text on its right), its tooltip */
  type Item = [string, () => void, string?, boolean?, string?, string?] | null;
  function popMenu(x: number, y: number, items: Item[], cls = "", onEscape?: () => void) {
    document.querySelector(".ft-menu")?.remove();
    const m = el("div", `ft-menu${cls ? " " + cls : ""}`);
    m.setAttribute("role", "menu");
    for (const it of items) {
      if (!it) { if (m.lastElementChild && m.lastElementChild.tagName !== "HR") m.append(el("hr")); continue; }
      const [t, f, keys = "", disabled = false, ext = "", title = ""] = it;
      const b = el("button", "", ""); b.type = "button"; b.setAttribute("role", "menuitem"); b.append(el("span", "", t), ext ? el("span", "ft-ext", ext) : el("kbd", "", keys)); b.disabled = disabled; if (title) b.title = title; b.onclick = () => { m.remove(); f(); }; m.append(b);
    }
    document.body.append(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    Object.assign(m.style, { left: `${Math.max(4, Math.min(x, innerWidth - w - 6))}px`, top: `${Math.max(4, Math.min(y, innerHeight - h - 6))}px` });
    (m.querySelector("button:not(:disabled)") as HTMLButtonElement | null)?.focus();
    m.addEventListener("keydown", (e) => {
      const bs = [...m.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus(); }
      else if (e.key === "Escape") { e.preventDefault(); m.remove(); onEscape?.(); }
    });
    setTimeout(() => addEventListener("pointerdown", function off(e) { if (!m.contains(e.target as Node)) { m.remove(); removeEventListener("pointerdown", off, true); } }, true), 0);
    return m;
  }
  function menu(r: Row, x: number, y: number) {
    const sel = selection(r);
    const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
    const isItem = r.kind === "file" || r.kind === "dir" || r.kind === "link";
    const isFile = r.kind === "file" || r.kind === "link";
    const p = placeOf(r.place);
    // (a place the person can't change files in: what would change it, off)
    const ro = p?.pl.writable === false;
    // (the 3D view: a folder's (a place's top, any folder), and a notebook's, its cells laid out by what each reads)
    const v3 = hooks.view3d && !r.off && (hooks.view3dIn?.(r.place) ?? true) ? hooks.view3d : null;
    const nb3d = v3 && isFile && /\.ipynb$/i.test(r.path), dir3d = v3 && (r.kind === "dir" || r.kind === "place") && !!r.path;
    hooks.warm?.();
    popMenu(x, y, [
      ...(isFile ? [["Open", () => openFile(r, { pin: true }), "Enter"] as Item, ...(nb3d ? [["View in 3D", () => v3!(addrOf(r), "notebook"), "", false, "", "This notebook as a space in 3D: its cells laid out by what each one reads from another"] as Item] : []), ...(hooks.beside ? [["Open beside an agent…", () => { elOf(r.key)?.focus({ preventScroll: true }); hooks.beside!(addrOf(r)); }] as Item] : []), null] : []),
      ...(dir3d ? [["3D view", () => v3!(addrOf(r), "folder"), "", false, "", "This folder's files and notebooks as a space in 3D, to walk or fly through"] as Item, null] : []),
      ...newItems(r),
      ...((r.kind === "dir" || r.kind === "place") && !!r.path && !r.off && hooks.terminalIn?.(r.place) ? [["Terminal here", () => hooks.terminal!(addrOf(r)), "", false, "", "A shell on that computer, in this folder"] as Item] : []),
      ...((r.kind === "dir" || r.kind === "place") && !!r.path ? (hooks.acts?.(addrOf(r), r.kind === "place" ? "place" : "folder") ?? []).map((a) => [a.label, a.run, "", false, a.ext ?? ""] as Item) : []),
      null,
      ...(isItem ? [["Cut", () => setClip(true, take(sel)), `${mod}X`, ro] as Item, ["Copy", () => setClip(false, take(sel)), `${mod}C`] as Item] : []),
      ["Paste", () => void paste(r), `${mod}V`, !clip || ro],
      null,
      ...(isItem && p?.io.pin && !r.off ? [[r.entry?.pinned ? "Stop keeping on this device" : "Keep on this device", () => void pin(r)] as Item] : []),
      ...(isItem && p?.io.download ? [["Download", () => void downloadRows(take(sel)), "", r.off, r.kind === "dir" && sel.length < 2 ? ".zip" : ""] as Item] : []),
      ...(r.kind === "file" && sel.length < 2 ? (hooks.acts?.(addrOf(r), "file") ?? []).map((a) => [a.label, a.run] as Item) : []),
      ["Copy address", () => copyAddress(r), "", !p?.io.address?.(r.path || "/")],
      ...(isFile && sel.length < 2 && !r.off && hooks.earlier?.(addrOf(r)) ? [["Earlier versions…", hooks.earlier(addrOf(r))!, "", false, "", "What this file was before: look at it, or bring it back"] as Item] : []),
      ...(isItem ? [["Rename", () => void rename(r), "F2", ro] as Item, ["Delete", () => { focusRow(r.key, true); void trashRows(take(sel)); }, "Delete", ro] as Item] : []),
      ...(r.kind === "place" || r.kind === "dir" ? [["Refresh", () => void refreshFolder(r)] as Item] : []),
      ...(r.kind === "place" ? [
        null,
        ...(p?.io.trashList ? [["Trash…", () => void showTrash(r)] as Item] : []),
        ...(hooks.space?.(r.place) ? [["Files on this device…", () => hooks.space!(r.place)?.()] as Item] : []),
        [showHidden ? "Hide hidden files" : "Show hidden files", () => { showHidden = !showHidden; try { localStorage.setItem(HIDDEN, showHidden ? "1" : ""); } catch {} draw(); for (const key of [...lists.keys()]) { const [pl, pa] = key.split("\u0000"); if (pagedOf(key)) void load(pl, pa); } }] as Item,
      ] : []),
    ], "", () => {
      // (the keyboard back on its row, and what's selected as it is)
      if (selected.has(r.key) && indexOfKey(r.key) >= 0) focusKey = r.key;
      paint();
      (elOf(focusKey) ?? root)?.focus({ preventScroll: true });
    });
  }
  /** The person asks for a folder of a place that may be out of reach. */
  async function askAgain(place: string, path: string) {
    const io = placeOf(place)?.io;
    // (one whose saved copy is shown is read from there meanwhile)
    if (io?.live()) void io.reach?.();
    else if (io?.reach && !(await io.reach()) && !io.live()) return false;
    return load(place, path, undefined, true);
  }
  // (the downloads running, by what they're of: asked for again, the same one goes on)
  const downloading = new Set<string>();
  /** Files, and folders as .zips, saved to this device, one after another. */
  async function downloadRows(rs: Row[]) { for (const r of rs) if (!(await download(addrOf(r), r.kind === "dir"))) return; }
  /** One file or folder saved to this device; `moved`: told how far it is, 0 to 1. False when the person stopped it. */
  async function download(a: TreeAddr, folder: boolean, moved?: (share: number) => void): Promise<boolean> {
    const io = placeOf(a.place)?.io, key = k(a.place, a.path), name = baseOf(a.path);
    if (!io?.download || downloading.has(key)) return true;
    const stop = new AbortController(), tr = beginTransfer(`Downloading ${name}`);
    tr.stop = () => stop.abort();
    downloading.add(key);
    try {
      const d = await io.download(a.path, folder, { signal: stop.signal, moved: (m) => { Object.assign(tr, m); transferMoved(); moved?.(m.size ? Math.min(1, m.bytes / m.size) : 0); } });
      if (tr.cancelled) return false;
      saveBlob(d);
      // (what isn't in it, by name: longer to read where it's more than links)
      const without = leftWords(d.left);
      if (without) hooks.toast(`${d.name} was saved without ${without}`, { ms: d.left.others ? 20_000 : 6000, near: true });
    } catch (e) {
      if (!tr.cancelled) hooks.toast(`${name} wasn't downloaded: ${errText(e)}`, { ms: 8000 });
    } finally { downloading.delete(key); endTransfer(tr); }
    return !tr.cancelled;
  }
  /** A folder listed again. */
  async function refreshFolder(r: Row) {
    if (!(await askAgain(r.place, r.path)) && r.off) hooks.toast(placeOf(r.place)?.pl.old || placeOf(r.place)?.pl.state === "connecting" ? awayOf(r.place) : `${labelOf(r.place)} is still offline`, { ms: 3000 });
  }
  /** A file changed by this page (a restore, its Undo, an agent's edit through the page): its folder listed again, if
   *  it's shown, and the editors showing it told, as for a place's own change */
  function changedHere(place: string, p: string) {
    for (const path of [p, parentOf(p)]) if (lists.has(k(place, path))) relist(place, path);
    for (const f of fileWatchers) f(place, p);
  }
  /** What an action applies to: the selection if this row is in it, else this row. */
  const selection = (r: Row) => ((selected.size ? !selected.has(r.key) : r.key === offKey) ? [] : topsOf(selected.size > 1 ? rows.filter((x) => selected.has(x.key)) : [r]));
  /** What a press takes: `rs`, all of it; or nothing, said, when a part of what was selected isn't there any more. The next
   *  press is about what's still selected. */
  function take(rs: Row[]): Row[] {
    // (another thing at its path since a menu was opened: not what was selected)
    const gone = rs.filter((r) => (indexOfKey(r.key) < 0 ? !listed(r.key) : another({ id: r.entry?.id, kind: r.kind }, rowOf(r.key)))).length, n = gone || lost.size, of = gone ? rs.length : selected.size + n;
    lost.clear(); told.clear();
    if (!n) return rs;
    sayGone(n, of);
    return [];
  }
  /** (`left`: whether the others are still selected) */
  const sayGone = (n: number, of: number, left = true) => {
    hooks.toast(`${of === 1 ? "What was selected isn't" : `${n.toLocaleString("en")} of the ${of.toLocaleString("en")} selected ${n === 1 ? "isn't" : "aren't"}`} there any more. Nothing was done${left && of > n ? `: ${of - n === 1 ? "the other one is" : `the other ${(of - n).toLocaleString("en")} are`} still selected` : ""}.`, { ms: 6000 });
  };
  /** Without what's inside a folder that's there too: the folder takes it along. */
  function topsOf(rs: Row[]): Row[] {
    const dirs = new Set(rs.filter((r) => r.kind === "dir").map((r) => r.key));
    const inside = (r: Row) => { for (let p = parentOf(r.path); p !== "/"; p = parentOf(p)) if (dirs.has(k(r.place, p))) return true; return false; };
    return dirs.size && rs.length > 1 ? rs.filter((r) => !inside(r)) : rs;
  }
  /** the focused row, when it was just taken out of the selection and nothing else is in it: no action means it */
  let offKey: string | null = null;
  /** The rows from the anchor to `key` selected, and only those; `key` focused. With pages between that aren't here yet,
   *  nothing is selected till all of them are (`reach`), and no key acts on a part. */
  function selectTo(key: string) {
    if (indexOfKey(anchorKey) < 0) anchorKey = key;
    chooseAnew();
    const rs = between(anchorKey!, key), wait = rs.some((x) => x.kind === "slot");
    if (!wait) for (const x of rs) if (x.kind !== "note") choose(x.key);
    focusRow(key, true);
    if (!wait) return;
    offKey = key;
    reach = { from: anchorKey!, to: key, since: picks, changed: 0, failed: false };
    goOn();
  }
  const between = (x: string, y: string) => { const a = indexOfKey(x), b = indexOfKey(y); return a < 0 || b < 0 ? [] : rows.slice(Math.min(a, b), Math.max(a, b) + 1); };
  /** The pages of `reach` asked for, a few at a time; once they're all here, its rows selected. */
  function goOn() {
    if (!reach) return;
    if (reach.since !== picks) { reach = null; return; }
    const rs = between(reach.from, reach.to), gaps = new Map<string, Row>();
    for (const x of rs) if (x.kind === "slot") gaps.set(`${x.place}\u0000${x.path}\u0000${Math.floor(x.at! / PAGE)}`, x);
    const live = [...gaps.values()].every((x) => placeOf(x.place)?.io.live());
    if (!rs.length || focusKey !== reach.to || reach.failed || reach.changed > 5 || !live) { reach = null; offKey = focusKey; hooks.toast("Nothing is selected: not all the files in between could be read", { ms: 6000 }); return; }
    if (gaps.size) { for (const x of [...gaps.values()].slice(0, 4)) void loadPage(x.place, x.path, Math.floor(x.at! / PAGE)); return; }
    reach = null; offKey = null;
    for (const x of rs) if (x.kind !== "note") choose(x.key);
  }
  function focusRow(key: string | null, extend = false, scroll = true) {
    if (!root || !key) return;
    focusKey = key; offKey = null; picks++;
    if (!extend) { chooseAnew(); choose(key); anchorKey = key; }
    // (scrolled to it first: a row out of view isn't drawn)
    if (scroll && !elOf(key)) scrollToIndex(indexOfKey(key));
    for (const e of root.querySelectorAll<HTMLElement>(".ft-row")) { e.tabIndex = e.dataset.key === key ? 0 : -1; const s = selected.has(e.dataset.key!); e.classList.toggle("sel", s); if (e.getAttribute("role")) e.setAttribute("aria-selected", String(s)); }
    const fe = elOf(key);
    if (fe) { fe.focus({ preventScroll: true }); if (scroll) fe.scrollIntoView({ block: "nearest" }); }
    else root.focus({ preventScroll: true });
  }

  // (a notice at the top of Files: the page's, shown here)
  const noticeSlot = el("div", "ft-notice-slot");
  function mount(container: HTMLElement) {
    settledAt = Date.now() + 1500;
    container.append(noticeSlot);
    root = el("div", "ft");
    root.setAttribute("role", "tree");
    root.setAttribute("aria-label", "Files: your places");
    container.append(root, stripSlot, picker);
    // (scrolled or resized: the rows now in view drawn, once a frame)
    {
      let f = 0;
      const onScroll = () => { if (!f) f = requestAnimationFrame(() => { f = 0; if (rows.length > FULL) paint(); }); };
      scrollEl = null;
      const sc = scroller();
      sc.addEventListener("scroll", onScroll, { passive: true });
      if (typeof ResizeObserver !== "undefined") new ResizeObserver(onScroll).observe(sc);
      try { const v = JSON.parse(sessionStorage.getItem(FILES_AT_KEY) ?? "null"); if (typeof v?.key === "string" && Number.isFinite(v.dy)) back = { key: v.key, dy: v.dy, until: Date.now() + 30_000 }; } catch {}
      for (const t of ["wheel", "touchstart", "pointerdown", "keydown"]) sc.addEventListener(t, () => { back = null; }, { capture: true, passive: true });
      window.addEventListener("pagehide", keepAt);
    }
    // (this computer's network back: each place that was offline tried; in the background, once the page is looked at)
    const online = () => {
      if (document.visibilityState === "hidden") { document.addEventListener("visibilitychange", online, { once: true }); return; }
      for (const { place, io } of hooks.places()) if (!io.live()) void load(place, "/", undefined, true);
    };
    window.addEventListener("online", online);
    root.addEventListener("pointerdown", (e) => { if (e.button === 0) pressed = true; });
    // (a press on one row takes the keyboard from another: that blur isn't the window's, and the button is still held)
    const released = (e: Event) => { if (!pressed || (e.type === "blur" && e.target !== window)) return; pressed = false; drawSoon(); };
    for (const t of ["pointerup", "pointercancel", "dragend", "drop", "blur"]) window.addEventListener(t, released, true);
    /** Whether the row is one whose new name was given and isn't listed yet: what a click on it opened would be its old
     *  name, so it selects it and opens nothing. */
    const beingRenamed = (r: Row) => !!r.editing || renames.some((x) => !x.taken && x.was === r.key);
    root.addEventListener("click", (e) => {
      const re = (e.target as Element).closest<HTMLElement>(".ft-row");
      const r = rowOf(re?.dataset.key);
      // (a row whose name is being typed; one whose new name was given, still drawn so until the place answers, is selected)
      if (!r || r.kind === "note" || (r.editing && (editing || r.editing.kind !== "rename"))) return;
      if (r.kind === "slot") { focusRow(r.key); return; }
      if (r.kind === "trash") { focusRow(r.key); void showTrash(r); return; }
      if (e.metaKey || e.ctrlKey) {
        // (taken out of the selection: the focus goes to a row still in it, so the keys act on what's shown selected)
        if (selected.delete(r.key)) {
          const still = [...selected].filter((x) => indexOfKey(x) >= 0).at(-1);
          focusRow(still ?? r.key, true, false);
          if (!still) offKey = r.key;
        } else { choose(r.key); anchorKey = r.key; focusRow(r.key, true); }
        return;
      }
      if (e.shiftKey && anchorKey) { selectTo(r.key); return; }
      focusRow(r.key);
      // (a file: a single click opens it in the preview tab; the click of a double click, nothing more: its dblclick
      //  keeps it)
      if (beingRenamed(r)) return;
      // (a place's name, and the room right of it: its window. Its triangle, its picture and left of them: opened, closed)
      const about = r.kind === "place" && (e.target as Element).closest(".ft-head, .ft-root") ? hooks.about?.(r.place) : null;
      if (about) { about.open(); return; }
      if (r.kind === "dir" || r.kind === "place") toggle(r); else if (e.detail < 2) openFile(r, { preview: true });
    });
    root.addEventListener("dblclick", (e) => {
      const r = rowOf((e.target as Element).closest<HTMLElement>(".ft-row")?.dataset.key);
      if (!r || beingRenamed(r) || e.metaKey || e.ctrlKey || e.shiftKey || (r.kind !== "file" && r.kind !== "link")) return;
      openFile(r, { pin: true });
    });
    root.addEventListener("contextmenu", (e) => {
      const r = rowOf((e.target as Element).closest<HTMLElement>(".ft-row")?.dataset.key);
      if (!r || r.kind === "note" || r.kind === "trash" || r.kind === "slot") return;
      e.preventDefault();
      if (!selected.has(r.key)) focusRow(r.key);
      menu(r, e.clientX, e.clientY);
    });
    // (a long press on a touch screen: the same menu, where it was pressed; its click then not a click)
    {
      let timer = 0, x0 = 0, y0 = 0, fired = false;
      root.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "touch") return;
        const r = rowOf((e.target as Element).closest<HTMLElement>(".ft-row")?.dataset.key);
        if (!r || r.kind === "note" || r.kind === "trash" || r.kind === "slot") return;
        fired = false; x0 = e.clientX; y0 = e.clientY; clearTimeout(timer);
        timer = window.setTimeout(() => { fired = true; if (!selected.has(r.key)) focusRow(r.key); menu(r, x0, y0); }, 550);
      });
      const stop = () => clearTimeout(timer);
      root.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
      root.addEventListener("pointerup", stop); root.addEventListener("pointercancel", stop);
      root.addEventListener("click", (e) => { if (fired) { fired = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    }
    root.addEventListener("keydown", (e) => {
      if ((e.target as Element).closest("input")) return;
      if ((e.key === "Enter" || e.key === " ") && (e.target as Element).closest(".ft-keep")) return;
      const r = rowOf(focusKey) ?? rows[0];
      if (!r) return;
      const i = rows.indexOf(r);
      const mod = e.ctrlKey || e.metaKey;
      const go = (j: number) => { const dir = j > i ? 1 : -1; j = Math.max(0, Math.min(rows.length - 1, j)); let n = j; while (rows[n] && rows[n].kind === "note") n += dir; if (!rows[n]) for (n = j; rows[n] && rows[n].kind === "note"; ) n -= dir; if (!rows[n] || n === i) return; if (e.shiftKey) { if (indexOfKey(anchorKey) < 0) anchorKey = r.key; selectTo(rows[n].key); } else focusRow(rows[n].key); };
      // (a page: as many rows as the scroller shows)
      const pageRows = () => Math.max(1, Math.floor(scroller().clientHeight / rowH) - 1);
      if (e.key === "ArrowDown") { e.preventDefault(); go(i + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); go(i - 1); }
      else if (e.key === "PageDown") { e.preventDefault(); go(i + pageRows()); }
      else if (e.key === "PageUp") { e.preventDefault(); go(i - pageRows()); }
      else if (e.key === "Home" && !mod) { e.preventDefault(); go(0); }
      else if (e.key === "End" && !mod) { e.preventDefault(); go(rows.length - 1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); if ((r.kind === "dir" || r.kind === "place") && !open.has(r.key)) toggle(r, true); else go(i + 1); }
      else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if ((r.kind === "dir" || r.kind === "place") && open.has(r.key)) toggle(r, false);
        else { for (let j = i - 1; j >= 0; j--) if (rows[j].depth < r.depth && rows[j].kind !== "note") { focusRow(rows[j].key); break; } }
      }
      else if (e.key === "Enter" && r.kind === "trash") { e.preventDefault(); void showTrash(r); }
      else if (e.key === "Enter" && r.kind === "place" && hooks.about?.(r.place)) { e.preventDefault(); hooks.about(r.place)!.open(); }
      else if (e.key === "Enter") { e.preventDefault(); if (r.kind === "dir" || r.kind === "place") toggle(r); else openFile(r, { pin: true }); }
      else if (e.key === "F2" && r.kind !== "place" && r.kind !== "note" && r.kind !== "trash" && r.kind !== "slot") { e.preventDefault(); void rename(r); }
      else if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) { e.preventDefault(); if (!e.repeat) void trashRows(take(selection(r))); } // (held down: once, as the next row has the focus by then)
      // (never the browser's own Undo, which would take back what was typed last in an editor beside)
      else if (mod && e.key.toLowerCase() === "z" && !e.altKey) { e.preventDefault(); const u = undoing; if (u && !e.shiftKey && !e.repeat && u.shown()) void u.run(); }
      else if (mod && e.key.toLowerCase() === "c" && !e.shiftKey) { e.preventDefault(); if (!e.repeat) setClip(false, take(selection(r))); }
      else if (mod && e.key.toLowerCase() === "x") { e.preventDefault(); if (!e.repeat) setClip(true, take(selection(r))); }
      else if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); if (!e.repeat) void paste(r); }
      else if ((e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) && r.kind !== "slot" && r.kind !== "note") { e.preventDefault(); if (!elOf(r.key)) scrollToIndex(i); const b = (elOf(r.key) ?? root!).getBoundingClientRect(); menu(r, b.left + 20, b.bottom); }
    });
    root.addEventListener("focusin", (e) => { const key = (e.target as HTMLElement).dataset?.key; if (!key) return; if (key !== focusKey && !placing) { if (!pressed && selected.size < 2 && !selected.has(key) && rowOf(key)?.kind !== "note") return focusRow(key, false, false); picks++; } focusKey = key; }); // (gone to by other means than a press, as a screen reader does: selected, as with the arrows; several selected stay so)
    // ---- drag and drop: rows dragged onto a folder or a place are moved there (within a place, renamed; across
    //      places, copied, then the originals trashed), or copied with Ctrl or Alt held; files and folders from the
    //      desktop are uploaded there. The folder a drop goes into is highlighted, and the toast says what was done.
    let dragging: Clip["items"] | null = null, myMark = "";
    /** the place being dragged among the places */
    let moving: string | null = null;
    const placed = () => { if (moving) for (const x of root!.querySelectorAll(".ft-above, .ft-below")) x.classList.remove("ft-above", "ft-below"); moving = null; };
    let litKey: string | null = null;
    const clearDrop = () => { litKey = null; for (const x of root!.querySelectorAll(".dropto, .droparea")) x.classList.remove("dropto", "droparea"); root!.classList.remove("dropping"); };
    /** The folder row a drop at `t` goes into: a folder or a place itself; a file's folder (its row, or its place's). */
    // (its folder's row may be far above, not drawn: the drop goes there all the same, its drawn rows lit)
    const dropRow = (t: EventTarget | null): { row: Row; el: HTMLElement | null } | null => {
      const re = (t as Element | null)?.closest?.<HTMLElement>(".ft-row");
      const r = rowOf(re?.dataset.key);
      if (!r || !re || r.off || r.kind === "trash" || r.kind === "note" && !r.path) return null;
      if (r.kind === "dir" || r.kind === "place") return { row: r, el: re };
      const dir = r.kind === "note" || r.kind === "slot" ? r.path : parentOf(r.path);
      const pr = rowOf(k(r.place, dir)) ?? rows.find((x) => x.kind === "place" && x.place === r.place && x.path === dir);
      return pr && !pr.off ? { row: pr, el: elOf(pr.key) } : null;
    };
    /** The folder a drop goes into, highlighted as VS Code does: its row, and every row shown under it. (Cloud's top
     *  takes a drop into My files: that folder is the one lit.) */
    const paintLit = (key: string) => {
      const ti = indexOfKey(key);
      if (ti < 0) return;
      const top = rows[ti];
      root!.classList.add("dropping");
      elOf(key)?.classList.add("dropto");
      // (the rows under it: only those drawn are lit; one scrolled into view is lit as it's drawn)
      let end = ti + 1; while (end < rows.length && rows[end].depth > top.depth) end++;
      for (let j = Math.max(ti + 1, win.s); j < Math.min(end, win.e); j++) elOf(rows[j].key)?.classList.add("droparea");
    };
    relight = () => { if (litKey) paintLit(litKey); };
    const lightDrop = (d: { row: Row; el: HTMLElement | null }) => {
      const dir = dirOf(d.row);
      const top = d.row.path === dir ? d.row : rows.find((x) => x.place === d.row.place && x.path === dir && (x.kind === "dir" || x.kind === "place")) ?? d.row;
      if (litKey === top.key && (elOf(top.key)?.classList.contains("dropto") ?? root!.classList.contains("dropping"))) return;
      clearDrop();
      litKey = top.key;
      paintLit(top.key);
    };
    /** Not a drop: a folder into itself, or a move into the folder it's in. */
    const intoItself = (items: Clip["items"], r: Row, copy: boolean) => { const dir = dirOf(r); return items.some((it) => it.place === r.place && (dir === it.path || dir.startsWith(it.path + "/") || (!copy && parentOf(it.path) === dir))); };
    // (a drag whose end never came, its row gone from the page meanwhile: over once anything is pressed again, or
    //  something else is dragged)
    const dropOld = () => { dragging = null; placed(); if (dragKeys.size) { dragKeys.clear(); for (const x of root!.querySelectorAll(".dragging")) x.classList.remove("dragging"); drawSoon(); } };
    root.addEventListener("pointerdown", dropOld, true);
    for (const t of ["dragenter", "dragover", "drop"]) root.addEventListener(t, (e) => { const dt = (e as DragEvent).dataTransfer; if ((dragging && dt && !dt.types.includes(DND)) || (moving && dt && !dt.types.includes(PLACE))) dropOld(); }, true);
    // (a place dragged among the places: put where the one it's let go over is, a line showing where. Its drag has a type of
    //  its own and no file's, so nothing takes it for a file, nor a file for it. Escape, or let go elsewhere: as it was)
    root.addEventListener("dragstart", (e) => {
      const r = rowOf((e.target as Element).closest?.<HTMLElement>(".ft-row")?.dataset.key);
      if (r?.kind !== "place" || !hooks.arrange || !e.dataTransfer) return;
      moving = r.place; dragKeys.clear(); dragKeys.add(r.key);
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(PLACE, "1");
      elOf(r.key)?.classList.add("dragging");
    });
    /** The place at this height where no row is, as in the room above a place: of the two around it, the one on the side the
     *  drag comes from (so it goes just there, whichever way it's dragged). Past the ends: the first or the last. */
    const nearAt = (y: number): string | undefined => {
      let above = -1, below = -1;
      for (let i = win.s; i < win.e; i++) {
        const b = elOf(rows[i].key)?.getBoundingClientRect();
        if (!b) continue;
        if (b.top <= y && y < b.bottom) return rows[i].place;
        if (b.bottom <= y) above = i; else if (below < 0) below = i;
      }
      return rows[below < 0 || (above >= 0 && rows.findIndex((r) => r.place === moving) <= above) ? above : below]?.place;
    };
    /** The place it would take the place of, let go here. */
    const placeAt = (e: DragEvent): Row | null => {
      if (!moving || !e.dataTransfer?.types.includes(PLACE)) return null;
      const on = rowOf((e.target as Element).closest?.<HTMLElement>(".ft-row")?.dataset.key), place = on ? on.place : nearAt(e.clientY);
      return place === moving ? null : rows.find((r) => r.kind === "place" && r.place === place) ?? null;
    };
    const line = (x: HTMLElement | null, cls: string) => { for (const y of root!.querySelectorAll(".ft-above, .ft-below")) if (y !== x || !y.classList.contains(cls)) y.classList.remove("ft-above", "ft-below"); x?.classList.add(cls); };
    root.addEventListener("dragover", (e) => {
      const to = placeAt(e);
      if (!moving) return;
      if (!to) { line(null, ""); return; }
      e.preventDefault(); e.dataTransfer!.dropEffect = "move";
      // (from above: below all that's shown of that one)
      if (rows.findIndex((r) => r.place === moving) > rows.indexOf(to)) line(elOf(to.key), "ft-above");
      else line(elOf(rows.findLast((r) => r.place === to.place)?.key), "ft-below");
    });
    root.addEventListener("dragleave", (e) => { if (moving && !root!.contains(e.relatedTarget as Node | null)) line(null, ""); });
    root.addEventListener("drop", (e) => {
      const to = placeAt(e), from = moving;
      if (!to || !from) return;
      e.preventDefault(); dropOld();
      droppedPlace = k(from, "/");
      hooks.arrange!(from, to.place);
    });
    root.addEventListener("dragend", () => { if (moving) dropOld(); });
    root.addEventListener("dragstart", (e) => {
      const re = (e.target as Element).closest?.<HTMLElement>(".ft-row");
      const r = rowOf(re?.dataset.key);
      if (!r || !e.dataTransfer || !(r.kind === "file" || r.kind === "dir" || r.kind === "link")) return;
      if (!selected.has(r.key)) focusRow(r.key, false, false);
      const sel = take(selection(r)).filter(settledItem);
      if (!sel.length) return e.preventDefault();
      dragging = sel.map(itemOf);
      dragKeys.clear(); for (const x of sel) dragKeys.add(x.key);
      const files = sel.filter((x) => x.kind !== "dir").map(addrOf);
      hooks.carries?.(files.length ? files : null);
      e.dataTransfer.effectAllowed = "copyMove";
      e.dataTransfer.setData(DND, JSON.stringify({ mark: (myMark = dragMark()), items: dragging }));
      e.dataTransfer.setData("text/plain", dragging.map((x) => shownAddress({ place: x.place, path: x.path })).join("\n"));
      for (const x of sel) elOf(x.key)?.classList.add("dragging");
    });
    // (its mark gone with it: at once if it went nowhere; dropped, perhaps in another tab that hasn't got to it yet, soon)
    root.addEventListener("dragend", (e) => { dragging = null; hooks.carries?.(null); const m = myMark; if (e.dataTransfer?.dropEffect === "none") takeDragMark(m); else setTimeout(() => takeDragMark(m), 5000); clearDrop(); for (const x of root!.querySelectorAll(".dragging")) x.classList.remove("dragging"); if (dragKeys.size) { dragKeys.clear(); paint(); } });
    root.addEventListener("dragover", (e) => {
      const dt = e.dataTransfer;
      if (!dt) return;
      const mine = !!dragging || dt.types.includes(DND), outside = !mine && dt.types.includes("Files");
      if (!mine && !outside) return;
      const d = dropRow(e.target);
      if (!d || (mine && dragging && intoItself(dragging, d.row, e.ctrlKey || e.altKey))) { clearDrop(); if (mine || outside) dt.dropEffect = "none"; return; }
      e.preventDefault();
      dt.dropEffect = outside || e.ctrlKey || e.altKey ? "copy" : "move";
      lightDrop(d);
      if (mine && placeOf(d.row.place)?.pl.writable !== false) { const dir = dirOf(d.row); hooks.dragSays?.(e, `${dt.dropEffect === "copy" ? "Copy" : "Move"} to ${dir === "/" ? labelOf(d.row.place) : baseOf(dir)}`); }
    });
    // (dragging near the list's top or bottom edge, or past it, scrolls the list, as file managers do (William, Dec 19: a
    //  file dragged up from far down the list couldn't reach Cloud at the top). Faster the closer to (or further past) the
    //  edge; while a drag of ours or of desktop files is on. The scroller is the tree itself or its nearest scrolling
    //  ancestor (#files-tree).)
    if (!(window as any).__sbTreeAutoScroll) {
      (window as any).__sbTreeAutoScroll = true;   // (once per page: it reads the current tree, so a new mount needs no other)
      const EDGE = 48, MAX = 22;
      let vy = 0, raf = 0, lastOver = 0;
      const scroller = (): HTMLElement => { for (let el: HTMLElement | null = root!; el; el = el.parentElement) { const o = getComputedStyle(el).overflowY; if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight) return el; } return root!; };
      const step = () => {
        raf = 0;
        if (!vy || Date.now() - lastOver > 150) { vy = 0; return; }
        scroller().scrollTop += vy;
        raf = requestAnimationFrame(step);
      };
      const onOver = (e: DragEvent) => {
        const dt = e.dataTransfer;
        if (!dt || !root?.isConnected || !(dragging || dt.types.includes(DND) || dt.types.includes(PLACE) || dt.types.includes("Files"))) return;
        const sc = scroller(), b = sc.getBoundingClientRect();
        if (e.clientX < b.left - 60 || e.clientX > b.right + 60) { vy = 0; return; }
        const up = b.top + EDGE - e.clientY, down = e.clientY - (b.bottom - EDGE);
        vy = up > 0 ? -Math.min(MAX, Math.ceil(up / 4) + 2) : down > 0 ? Math.min(MAX, Math.ceil(down / 4) + 2) : 0;
        lastOver = Date.now();
        if (vy && !raf) raf = requestAnimationFrame(step);
      };
      document.addEventListener("dragover", onOver);
      const stop = () => { vy = 0; if (raf) cancelAnimationFrame(raf); raf = 0; };
      document.addEventListener("dragend", stop);
      document.addEventListener("drop", stop);
    }
    root.addEventListener("dragenter", (e) => { const dt = e.dataTransfer; if (dt && (dragging || dt.types.includes(DND) || dt.types.includes("Files")) && dropRow(e.target)) e.preventDefault(); });
    root.addEventListener("dragleave", (e) => { if (!root!.contains(e.relatedTarget as Node | null)) clearDrop(); });
    root.addEventListener("drop", (e) => {
      const dt = e.dataTransfer;
      const d = dropRow(e.target);
      clearDrop();
      if (!dt || !d) return;
      // (this tree's own drag; else one from another tab of this site, carrying this browser's mark, each item checked.
      //  Anything else of that type (another site's page can set it on what it asks the person to drag) does nothing)
      let items = dragging ? dragItems(dragging, placeNames()) : null;
      if (!dragging && dt.types.includes(DND)) {
        try { const v = JSON.parse(dt.getData(DND)); if (v && typeof v === "object" && typeof v.mark === "string" && takeDragMark(v.mark)) items = dragItems(v.items, placeNames()); } catch {}
        if (!items) { e.preventDefault(); return; }
      }
      if (items && items.length) {
        e.preventDefault();
        dragging = null;
        if (intoItself(items, d.row, e.ctrlKey || e.altKey)) return;
        void transfer(items, d.row, !(e.ctrlKey || e.altKey));
        return;
      }
      if (!dt.files.length) return;
      e.preventDefault();
      // (a folder from the desktop: its files, in folders of the same names; read while the drop's items are there)
      const entries = [...dt.items].map((it) => (it.kind === "file" ? (it as DataTransferItem & { webkitGetAsEntry?(): FileSystemEntry | null }).webkitGetAsEntry?.() ?? null : null));
      const plain = [...dt.files];
      if (!entries.some((x) => x?.isDirectory)) { void upload(d.row, plain); return; }
      void (async () => {
        const out: { file: File; rel: string }[] = [];
        const walk = async (en: FileSystemEntry, pre: string): Promise<void> => {
          if (en.isFile && out.length >= DROP_MAX) throw new Error(`more than ${DROP_MAX.toLocaleString("en")} files: drop fewer at once`);
          if (en.isFile) { const f = await new Promise<File>((res, rej) => (en as FileSystemFileEntry).file(res, rej)); out.push({ file: f, rel: pre + en.name }); return; }
          const rd = (en as FileSystemDirectoryEntry).createReader();
          for (;;) { const batch = await new Promise<FileSystemEntry[]>((res, rej) => rd.readEntries(res, rej)); if (!batch.length) break; for (const c of batch) await walk(c, pre + en.name + "/"); }
        };
        // (read whole first: too many, or one that can't be read, and nothing is uploaded, said)
        try { for (const en of entries) if (en) await walk(en, ""); }
        catch (e) { hooks.toast(`Nothing uploaded: ${errText(e)}`, { ms: 8000 }); return; }
        await upload(d.row, out);
      })();
    });
    draw();
  }
  /** Something about the places changed (one registered or gone, one's state): redrawn; a place newly seen opens; a
   *  place back online has its open folders listed again. */
  const seenPlaces = new Set<string>(readJSON<string[]>(SEEN, []));
  const wasLive = new Map<string, boolean>();
  forgetters.add((gone) => {
    for (const s of [open, seenPlaces]) for (const x of [...s]) if (gone(x)) s.delete(x);
    for (const m of [lists, wasLive]) for (const x of [...m.keys()]) if (gone(x)) (m as Map<string, unknown>).delete(x);
    for (const x of Object.keys(bigSeen)) if (gone(x)) delete bigSeen[x];
    for (const x of [...indexOf.keys()]) if (gone(x)) unindex(x);
  });
  function refresh() {
    syncHosts();
    for (const { place, io } of hooks.places()) {
      // (a place starts open, the first time it's seen)
      if (!seenPlaces.has(place)) { seenPlaces.add(place); open.add(k(place, "/")); saveOpen(); try { localStorage.setItem(SEEN, JSON.stringify([...seenPlaces].slice(-100))); } catch {} }
      // (live now: its open folders listed, once each time it comes back)
      const on = io.live(), before = wasLive.get(place);
      wasLive.set(place, on);
      if (!on) continue;
      // (back: a closed folder's listing from before is let go, so it's listed again when it's opened)
      if (before === false) { unindex(place); for (const key of [...lists.keys()]) if (key.startsWith(place + "\u0000") && !open.has(key)) lists.delete(key); else if (key.startsWith(place + "\u0000")) older.add(key); }
      for (const key of open) {
        if (!key.startsWith(place + "\u0000")) continue;
        const l = lists.get(key), failed = !!l && typeof l === "object" && "error" in l;
        if (!l || before === false || failed && before !== true) bgLoad(place, key.slice(place.length + 1));
      }
    }
    drawSoon();
  }

  // ---- for the @ picker: files across places, best first
  const indexOf = new Map<string, { at: number; items: { path: string; kind: string }[] }>(), indexTurn = new Map<string, number>();
  const unindex = (place: string) => { indexOf.delete(place); indexTurn.set(place, (indexTurn.get(place) ?? 0) + 1); };
  async function placeItems(place: string, io: PlaceIO): Promise<{ path: string; kind: string }[]> {
    const got = indexOf.get(place), turn = indexTurn.get(place) ?? 0;
    if (got && Date.now() - got.at < 60_000) return got.items;
    if (!io.live()) return [];
    const items: { path: string; kind: string }[] = [];
    const queue: [string, number][] = [["/", 0]];
    while (queue.length && items.length < 600) {
      const [dir, depth] = queue.shift()!;
      const l = await io.list(dir).catch(() => ({ entries: [] as Entry[] }));
      for (const e of l.entries.slice(0, Math.max(0, 600 - items.length))) { if (e.name.startsWith(".")) continue; const p = joinPath(dir, e.name); items.push({ path: p, kind: e.kind }); if (e.kind === "dir" && depth < 4) queue.push([p, depth + 1]); }
    }
    // (not kept if the place changed while it was walked)
    if ((indexTurn.get(place) ?? 0) === turn) indexOf.set(place, { at: Date.now(), items });
    return items;
  }
  /** Files whose path has what's typed, in every live place (its listings, a few folders deep). */
  async function search(q: string): Promise<{ addr: TreeAddr; kind: string }[]> {
    const out: { addr: TreeAddr; kind: string }[] = [];
    const ql = q.toLowerCase();
    await Promise.all(hooks.places().map(({ place, io }) => placeItems(place, io).then((items) => { for (const x of items) if (!q || x.path.toLowerCase().includes(ql)) out.push({ addr: { place, path: x.path }, kind: x.kind }); }, () => {})));
    return out;
  }

  return {
    mount, refresh, placeOf, placeNames, search, download,
    /** a file opened as a double click on its row opens it (its row needn't be there) */
    openFile: (a: TreeAddr) => openFile(rowOf(k(a.place, a.path)) ?? { key: k(a.place, a.path), ...a, kind: "file", depth: 0, name: baseOf(a.path), off: false }, { pin: true }),
    /** A notice at the top of Files (null: none) */
    notice(n: HTMLElement | null) { noticeSlot.replaceChildren(...(n ? [n] : [])); },
    /** Files and folders copied into a place's folder (made if it isn't there), by reading and writing: how many. */
    async copyInto(place: string, dir: string, files: { rel: string; bytes: Uint8Array }[], progress?: (n: number) => void): Promise<{ files: number; bytes: number; failed: string[] }> {
      const io = placeOf(place)?.io;
      if (!io?.live()) throw new Error(awayOf(place));
      const made = new Set<string>(), failed: string[] = [];
      let n = 0, bytes = 0;
      const mk = async (d: string) => { if (d === "/" || made.has(d)) return; await mk(parentOf(d)); made.add(d); if (!(await io.exists(d))) await io.mkdir(d); };
      for (const f of files) {
        try {
          const to = joinPath(dir, f.rel.replace(/^\/+/, ""));
          await mk(parentOf(to));
          await writeFree(io, to, f.bytes);
          n++; bytes += f.bytes.length; progress?.(n);
        } catch (e) { failed.push(`${f.rel}: ${errText(e)}`); }
      }
      open.add(k(place, dir)); saveOpen();
      void load(place, parentOf(dir)); void load(place, dir);
      return { files: n, bytes, failed };
    },
    /** A file this page changed (an agent's edit or write through the page): its folder listed again, if it's shown,
     *  and the editors showing it told */
    changedHere,
    /** told when a place says a file changed (an open editor shows it) */
    onFileChanged(f: (place: string, path: string) => void) { fileWatchers.add(f); return () => fileWatchers.delete(f); },
    /** the tree drawn again (the file shown beside the chat changed: its highlight) */
    redraw: drawSoon,
    focus() { (root?.querySelector<HTMLElement>(".ft-row[tabindex='0']") ?? root)?.focus(); },
    /** The row last focused in the tree (a file, a folder or a place's top), if it's still shown: the current folder an
     *  agent is told of is its folder */
    focused(): { place: string; path: string; kind: "dir" | "file" | "place" } | null { const r = rowOf(focusKey); return r && (r.kind === "dir" || r.kind === "file" || r.kind === "place") ? { place: r.place, path: r.path, kind: r.kind } : null; },
    /** the transfers running (Files' Activity lists them, with Cancel) */
    transfers: () => [...transfers.values()].map(({ id, what, done, total, bytes, cancelled }) => ({ id, what, done, total, bytes, cancelled })),
    cancelTransfer,
    onTransfers(f: () => void) { transferWatchers.add(f); return () => transferWatchers.delete(f); },
  };
}
export type Files = ReturnType<typeof createFiles>;
