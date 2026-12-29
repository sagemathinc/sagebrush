// The file system in the browser: in memory, in the worker.  The page
// keeps a copy in IndexedDB (files survive reloads and restarts): it loads
// the files with load() when a worker starts, and hooks.changed() tells it
// about every change Python makes.  Paths are absolute from "/", which is
// also the initial working directory.  Output streams go to hooks.write.
// (read: a file's contents were read, for the reactive notebook's file
// tracking; with the version of the page's file whose bytes they are (its
// origin, below) if they are still those, for the replay bundle:
// web/notebook/bundle-blobs.mjs)  A shared collection's files are mounted (mount()): fetched from
// the user-content domain the first time Python reads them, and checked
// against their SHA-256, so a notebook that reads one file of a large
// collection downloads only that file.
const hooks: {
  write: (fd: number, s: string) => void;
  changed: (path: string, data: Uint8Array | null) => void;
  source?: (origin: string) => void;
  read: (path: string, origin?: string, missing?: boolean) => void;
  /** a change refused (outside what this document may change, or the permissions changed meanwhile: `why`): the page
   * shows its prompt for that path */
  refused: (path: string, what: string, why: Refusal) => void;
  /** a rename, as one change of every path it moves (confinement phase 2: the page admits it whole or not at all);
   * unset, each path's change goes to `changed`. `dirs`: a folder's, it and those below it, from its own path on ("" is it) */
  renamed: ((from: string, to: string, changes: [string, Uint8Array | null][], dirs: string[]) => void) | null;
  /** a change refused as outside what this document may change: the person asked while the run waits (web/worker.ts);
   * "allowed" once a new policy covering it is adopted, "denied" (asked, and not allowed: no other prompt), or
   * "unavailable" (no waiting here: the refusal goes on as `refused` says) */
  ask: ((path: string, what: string) => "allowed" | "denied" | "unavailable") | null;
  /** what the code looked for and didn't find, and each folder it listed: only where this document was given no files
   * of the page's, which then asks about them (web/worker.ts filesWithheld) */
  looked: ((path: string) => void) | null;
  /** whether a file not here is there all the same, asked before one is made: only where this document was given no files
   * of the page's, so that what it can't read isn't written over */
  unseen: ((path: string) => boolean) | null;
  /** a folder made or removed, where the page keeps folders */
  folder: ((path: string, present: boolean) => void) | null;
} = { write: () => {}, changed: () => {}, read: () => {}, refused: () => {}, renamed: null, ask: null, looked: null, unseen: null, folder: null };
export const __hooks = hooks;

// What this document may change (the page's policy, web/notebook/permissions.js; confinement phase 2, write trees):
// checked at every change, before anything changes: a write, an append, a truncate, an open for writing (a handle
// opened before, at its next write, with the entry's current path), mkdir, unlink, rmdir, rename (both ends), rm.
// `allowed(path)` answers for the resolved, canonical path: true, or why not ("refused": outside what may be changed;
// "changed": the permissions changed since this run began, so nothing is changed until the next run). /tmp and
// /$pyjs (by path segment) are scratch: changed freely. Refused: a PermissionError saying why.
export type Refusal = "refused" | "changed";
let allowed: (path: string) => true | Refusal = () => true;
export function setWritable(f: (path: string) => true | Refusal) { allowed = f; }
export const NOT_WRITABLE = "this notebook isn't allowed to change this file: allow its folder when Sagebrush asks, or in File > Permissions…, then run the cell again";
export const UNSEEN = "a file may be here already that this notebook isn't allowed to read, so nothing was written: allow reading when Sagebrush asks, or in File > Permissions…, then run the cell again";
export const PERMS_CHANGED = "this notebook's permissions changed while it ran: run it again";
/** Scratch: /tmp and /$pyjs and what is below them, by path segment (/tmpfile and /tmp2 are ordinary paths). */
export const scratch = (r: string) => r === "/tmp" || r.startsWith("/tmp/") || r === "/$pyjs" || r.startsWith("/$pyjs/");
function mayChange(r: string, what: string) {
  mayTouch(r, what);
  // (its own file that another has changed since, and that it can't read: not written over with what it has)
  if (!changedSince.has(r)) return;
  if (hooks.unseen?.(r)) refuse(UNSEEN);
  changedSince.delete(r);
}
const changedSince = new Set<string>();
/** The file at `p`, this session's own, was changed or deleted by another since, and isn't given to it. */
export function stale(p: string) { const r = resolve(p); if (files.has(r)) changedSince.add(r); }
function mayTouch(r: string, what: string) {
  if (scratch(r)) return;
  const ok = allowed(r);
  if (ok === true) return;
  // (outside what may be changed: asked while the run waits, where it can; allowed, the change goes ahead in this run,
  // checked again against the policy just adopted; a change while the permissions are changing is never asked)
  const asked = ok === "refused" && hooks.ask ? hooks.ask(r, what) : "unavailable";
  if (asked === "allowed" && allowed(r) === true) return;
  if (asked === "unavailable") hooks.refused(r, what, ok);
  refuse(ok === "changed" ? PERMS_CHANGED : NOT_WRITABLE);
}
/** A file not here is made at `r`: refused where one is there that this document can't read. */
function mayMake(r: string) {
  if (hooks.unseen && !scratch(r) && !files.has(r) && !dirs.has(r) && hooks.unseen(r)) refuse(UNSEEN);
}
// (named so the runtime's open() and os calls raise PermissionError with these words, src/runtime/file-once.ts)
function refuse(words: string): never {
  const e: any = new Error(words);
  e.name = "PermissionDenied";
  e.code = "EACCES";
  e.errno = -13;
  throw e;
}

import { sha256Hex } from "../../src/runtime/sha256";
import { gitBlobSha1 } from "../../src/runtime/sha1";
import { listingEpoch } from "../../src/runtime/listing-epoch";

// ------------------------------------------------------------------ the mediated mode (a Terminal command's worker)
// PR 3a (b1) design r4 §3: in a worker that runs one Terminal command, every path outside the scratch trees (exactly
// /tmp and /$pyjs and below, by path segment, after resolve) is the page's.  The shim keeps no bytes and no listing of
// any of them: each stat, listing, open, read, write and change is one request on the command's file channel
// (web/term-sync.ts), and a change succeeds only once the page has committed it.  A descriptor holds the file's
// identity and revision (fid, rev) and its position, never its bytes, so a refused or failed request changes nothing
// here.  A notebook calls mediate() only inside a cocalc.ai project (web/worker.ts {projectFiles}, the Jan 4 plan's
// S10), its files then the project's; any other notebook's shim is the one above and below, unchanged.
export interface MediatedChannel {
  request(h: { op: string; args: Record<string, unknown> }, opts?: { body?: Uint8Array; max?: number }): { bytes: Uint8Array } | { json: any };
}
let med: { ch: MediatedChannel; cancelled: () => never } | null = null;
// (the mediated roots: null, every path but the scratch trees (a Terminal command's, a cocalc.ai project's); else only
// these folders and what is below them, by path segment (an agent's Python in the Agents page: /cloud), every other path
// this worker's own as without mediate())
let medRoots: string[] | null = null;
// (an address's place as a path's start, below those roots: "browser:/x" is "/cloud/My files/x")
let medPlaces = new Map<string, string>();
/** The Terminal command's worker: its file channel, and how a Stop ends the program (KeyboardInterrupt). With `roots`,
 * only those folders (absolute, by path segment) are the page's: the rest stays this worker's own. `places` maps an
 * address's place to its folder there ({browser: "/cloud/My files"}): open("browser:/x") then opens /cloud/My files/x. */
export function mediate(ch: MediatedChannel, cancelled: () => never, roots?: string[], places?: Record<string, string>) {
  med = { ch, cancelled };
  medRoots = roots ? roots.map((x) => resolve(x)).filter((x) => x !== "/" && !scratch(x)) : null;
  medPlaces = new Map(Object.entries(places ?? {}).map(([p, r]): [string, string] => [p, resolve(r)]).filter(([, r]) => (medRoots ?? []).some((x) => under(r, x))));
  // (the scratch tree is this worker's own, and always there; a root's folder is named in its parent's listing)
  if (!dirs.has("/tmp")) dirs.set("/tmp", Date.now());
  for (const x of medRoots ?? []) ensureDirs(x + "/.");
}
const under = (r: string, root: string) => r === root || r.startsWith(root + "/");
const live = (r: string) => med !== null && !scratch(r) && (medRoots === null || medRoots.some((x) => under(r, x)));
// A Terminal command's stdin: its finite bytes, then end of file (plan §2: a command whose stdin wasn't redirected gets
// none, so input() raises EOFError at once).  Read through descriptor 0, as sys.stdin reads.
let termStdin: Uint8Array | null = null, termStdinPos = 0;
export function setStdin(b: Uint8Array) {
  termStdin = b;
  termStdinPos = 0;
}
function stdinRead(n: number): Uint8Array {
  if (termStdin === null) return new Uint8Array(0);
  const out = termStdin.subarray(termStdinPos, termStdinPos + Math.max(0, n));
  termStdinPos += out.length;
  return out;
}
// (the page's refusal codes, as the runtime raises them: PermissionError for EACCES, OSError by code otherwise)
const MED_ERRNO: Record<string, number> = { ENOENT: -2, EIO: -5, E2BIG: -7, EBADF: -9, EBUSY: -16, EEXIST: -17, ENOTDIR: -20, EISDIR: -21, EINVAL: -22, EMFILE: -24, EFBIG: -27, ENOSPC: -28, EROFS: -30, ENAMETOOLONG: -36, ENOTEMPTY: -39, ESTALE: -116, EACCES: -13 };
// (the requests that may add, remove or move a name in a folder: the page's folders keep their times, so each advances
// the import search's listing epoch, src/runtime/listing-epoch.ts, and a module this command writes is found by its
// next import)
const RENAMING = new Set(["mkdir", "openw", "remove", "rename", "write"]);
function ask(op: string, args: Record<string, unknown>, opts?: { body?: Uint8Array; max?: number }): any {
  if (RENAMING.has(op)) listingEpoch.n++;
  try {
    const a = med!.ch.request({ op, args }, opts);
    return "bytes" in a ? a.bytes : a.json;
  } catch (err: any) {
    if (err?.cancelled) med!.cancelled();
    const code = typeof err?.code === "string" ? (err.code === "ECONFLICT" ? "ESTALE" : err.code) : "EIO";
    const e: any = new Error(err?.code ? String(err.message) : `the page's file channel failed (${String(err?.message ?? err).slice(0, 120)})`);
    if (code === "EACCES") e.name = "PermissionDenied";
    e.code = MED_ERRNO[code] !== undefined ? code : "EIO";
    e.errno = MED_ERRNO[e.code];
    throw e;
  }
}
type Kind = { kind: "file" | "folder"; size: number; mtime: number; fid: string; rev: number };
const statOf = (r: string): Kind => ask("stat", { path: r });
// (an inode number for a fid: stable for the session, never shared, as the local entries' are)
const fidIno = new Map<string, number>();
const inoOfFid = (fid: string) => fidIno.get(fid) ?? (fidIno.set(fid, nextIno), nextIno++);
// (session-local metadata for workspace paths: os.chmod's bits and os.utime's times, as for the local entries; os.utime's
// times with the page's mtime and fid they were set over: once the page's mtime moves (a name added to the folder, the
// file changed, here or elsewhere), the page's is the mtime again, as a change after os.utime sets a POSIX mtime, so
// the import search sees a module added since (#5381); another file at the path keeps neither)
const livePerm = new Map<string, number>(), liveTimes = new Map<string, [number, number, number, string]>();
function liveStat(r: string, k: Kind = statOf(r)) {
  const t = liveTimes.get(r);
  // (renamed here since: anchored on what the page has at this path now, its mtime only if os.utime's still held)
  if (t && t[3] === "") {
    t[3] = k.fid;
    if (!Number.isNaN(t[2])) t[2] = k.mtime;
  }
  const set = t !== undefined && t[2] === k.mtime && t[3] === k.fid;
  // (the mtime os.utime set gone for good; its access time stays: a change doesn't set it)
  if (t && !set) t[2] = NaN;
  return {
    isDirectory: () => k.kind === "folder", isFile: () => k.kind === "file", isSymbolicLink: () => false,
    size: k.kind === "file" ? k.size : 0,
    mode: k.kind === "file" ? 0o100000 | (livePerm.get(r) ?? 0o644) : 0o40000 | (livePerm.get(r) ?? 0o755),
    ino: inoOfFid(k.fid), dev: 1, nlink: 1, uid: 0, gid: 0,
    atimeMs: t && t[3] === k.fid ? t[0] : k.mtime, mtimeMs: set ? t[1] : k.mtime, ctimeMs: k.mtime,
  };
}
// A workspace file held open: its identity, revision and position; never its bytes
interface LiveFd {
  path: string;
  fid: string;
  rev: number;
  pos: number;
  read: boolean;
  write: boolean;
  append: boolean;
  /** open()'s (holdFd) */
  held?: boolean;
}
const liveFds = new Map<number, LiveFd>();
function liveRead(h: LiveFd, n: number): Uint8Array {
  if (!h.read) fail("EBADF", -9, "read", "");
  if (n <= 0) return new Uint8Array(0);
  const b: Uint8Array = ask("read", { path: h.path, fid: h.fid, pos: h.pos, max: n }, { max: n });
  h.pos += b.length;
  return b;
}
function liveWrite(h: LiveFd, data: Uint8Array): number {
  if (!h.write) fail("EBADF", -9, "write", "");
  // (nothing to write asks the page nothing and moves nothing, appending or not, as writeFd: no read, no quota, no
  // buffer across a seek gap)
  if (data.length === 0) return 0;
  // (an append to that fid's file as it is now; a positional write only over the revision this descriptor holds)
  const args = h.append ? { path: h.path, fid: h.fid, mode: "append" } : { path: h.path, fid: h.fid, mode: "at", rev: h.rev, pos: h.pos };
  let r: any;
  try {
    r = ask("write", args, { body: data });
  } catch (e: any) {
    // (open()'s file, changed by another of the program's files since: written over as it is now, as a descriptor's
    // write is)
    if (e?.code !== "ESTALE" || !h.held || h.append) throw e;
    h.rev = liveFile(h, "write").rev;
    r = ask("write", { ...args, rev: h.rev }, { body: data });
  }
  h.rev = r.rev;
  h.pos = h.append ? r.size : h.pos + data.length;
  return data.length;
}

// (a mounted file is checked by one hash: a shared collection's SHA-256, or a GitHub listing's git blob id)
interface Remote {
  url: string;
  sha256?: string;
  gitSha1?: string;
  size: number;
}
interface Entry {
  data: Uint8Array;
  mtime: number;
  /** not fetched yet */
  remote?: Remote;
  /** the path that names it now, null once it is unlinked (an open file
   * keeps the entry, as a descriptor keeps an inode: onceOpen) */
  path: string | null;
  /** a file the page gave (load, put): which version of the page's file its
   * bytes are, while they are still (or still begin with) that version's:
   * "s:<path>" for one the session started with, else the token the page gave
   * with it (a put's, or a load's third element); kept through a rename and an
   * append, gone once Python writes it over or truncates it, or the page puts
   * it again (another version) */
  origin?: string;
  /** os.chmod's permission bits and os.utime's access time: session-local (P3b-2, the coordinator's ruling): stat shows
   * them for the session, the page's change callback (bytes only) never carries them, a reload forgets them */
  perm?: number;
  atime?: number;
}
const files = new Map<string, Entry>();
// (an entry named r; one that r named before is unlinked)
function place(r: string, f: Entry): void {
  const old = files.get(r);
  if (old === undefined) touch(parent(r));
  else if (old !== f) old.path = null;
  files.set(r, f);
  f.path = r;
  changedSince.delete(r);
}
function drop(r: string): void {
  const f = files.get(r);
  if (f !== undefined) {
    f.path = null;
    touch(parent(r));
  }
  files.delete(r);
  changedSince.delete(r);
}
const dirs = new Map<string, number>([["/", Date.now()]]); // path -> mtime
// (a folder's mtime when a name in it is added or removed, as POSIX's: strictly later, so two changes in one
// millisecond differ too; the import search keeps a folder's listing while its mtime stays, src/compile.ts)
function touch(d: string): void {
  const t = dirs.get(d);
  if (t !== undefined) dirs.set(d, Math.max(Date.now(), t + 1));
}
// (inode numbers, given at a file's or folder's first stat: a file's is its entry's, kept through a rename as a
// descriptor's inode is; a folder's moves with it; os.path.samefile and pathlib's samefile compare them, as
// CPython's do, so two files must never share one)
let nextIno = 2;
const fileIno = new WeakMap<Entry, number>();
const dirIno = new Map<string, number>();
const inoOfFile = (f: Entry) => fileIno.get(f) ?? (fileIno.set(f, nextIno), nextIno++);
const inoOfDir = (d: string) => dirIno.get(d) ?? (dirIno.set(d, nextIno), nextIno++);
// (a folder's os.chmod bits and os.utime access time, session-local as a file's: they move with a rename, go with rmdir)
const dirPerm = new Map<string, number>();
const dirAtime = new Map<string, number>();
let cwd = "/";

const g = globalThis as any;
if (g.process) {
  g.process.cwd = () => cwd;
  g.process.chdir = (p: string) => {
    const d = resolve(p);
    if (live(d) ? statOf(d).kind !== "folder" : !dirs.has(d)) fail("ENOENT", -2, "chdir", p);
    cwd = d;
  };
}

function fail(code: string, errno: number, what: string, path: string): never {
  const e: any = new Error(`${code}: ${what} '${path}'`);
  e.code = code;
  e.errno = errno;
  if (code === "ENOENT") hooks.looked?.(resolve(path));
  throw e;
}

export function resolve(p: string): string {
  p = String(p);
  // (an address of a mediated place: its path)
  if (medPlaces.size) {
    const m = /^([a-z0-9-]{2,63}):(\/.*)?$/.exec(p);
    const root = m ? medPlaces.get(m[1]) : undefined;
    if (root !== undefined) p = root + (m![2] ?? "/");
  }
  const parts = (p.startsWith("/") ? p : cwd + "/" + p).split("/");
  const out: string[] = [];
  for (const s of parts) {
    if (s === "" || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return "/" + out.join("/");
}
/** (no links here) */
export const realpathSync = resolve;
const parent = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
const bytes = (data: any): Uint8Array =>
  typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data.slice() : new Uint8Array(data);

function ensureDirs(p: string) {
  let d = parent(p);
  const made: string[] = [];
  for (; !dirs.has(d); d = parent(d)) made.push(d);
  if (made.length) touch(d);
  for (const m of made) dirs.set(m, Date.now());
}

/** The interpreter starts in `d` (a notebook's own folder, as Jupyter runs a notebook: the Nov 4 ruling): it and the
 * folders above it are known here, without a change to the person's files, and relative paths resolve against it.
 * `d` is the worker's checked absolute path (web/worker.ts startDirOf). */
export function startIn(d: string) {
  ensureDirs(d + "/.");
  dirs.set(d, dirs.get(d) ?? Date.now());
  cwd = d;
}

// The page's files (path -> bytes, and a version's token if not one the session
// starts with), as a worker starts: no change hooks.
export function load(entries: [string, Uint8Array, string?][]) {
  for (const [p, data, tok] of entries) {
    const r = resolve(p);
    ensureDirs(r);
    place(r, { data: new Uint8Array(data), mtime: Date.now(), path: r, origin: typeof tok === "string" ? tok : "s:" + String(p) });
  }
}
// A shared collection's files: [path, {url, sha256, size}], fetched when read; or a GitHub repository's, each with its
// git blob id in place of the SHA-256 (web/gh). One without either hash isn't mounted: nothing is read unchecked.
const HEX = (n: number) => new RegExp(`^[0-9a-f]{${n}}$`);
export function mount(entries: [string, Remote][]) {
  if (med !== null && medRoots === null) throw new Error("a shared collection can't be mounted in a Terminal command");
  for (const [p, remote] of entries) {
    const sha256 = typeof remote.sha256 === "string" && HEX(64).test(remote.sha256) ? remote.sha256 : undefined;
    const gitSha1 = !sha256 && typeof remote.gitSha1 === "string" && HEX(40).test(remote.gitSha1) ? remote.gitSha1 : undefined;
    if (!sha256 && !gitSha1) continue;
    const r = resolve(p);
    ensureDirs(r);
    place(r, { data: new Uint8Array(0), mtime: Date.now(), remote: { url: String(remote.url), ...(sha256 ? { sha256 } : { gitSha1 }), size: Number(remote.size) }, path: r });
  }
}
// (synchronously: Python's open() is synchronous, and a worker may block)
function fetchRemote(path: string, m: Remote): Uint8Array {
  let data: Uint8Array;
  const sync = (globalThis as any).__SAGEBRUSH_FETCH_SYNC__;
  if (typeof sync === "function") {
    // (in the runner, which has no network, the page fetches it: web/runner)
    try {
      data = sync(m.url);
    } catch (e) {
      fail("EIO", -5, `fetch (${(e as Error)?.message ?? e})`, path);
    }
  } else {
    if (typeof XMLHttpRequest !== "function") fail("EIO", -5, "fetch", path);
    const x = new XMLHttpRequest();
    x.open("GET", m.url, false);
    x.responseType = "arraybuffer";
    try {
      x.send();
    } catch {
      fail("EIO", -5, "fetch", path);
    }
    if (x.status !== 200) fail("EIO", -5, `fetch (HTTP ${x.status})`, path);
    data = new Uint8Array(x.response as ArrayBuffer);
  }
  if (data.length !== m.size || (m.sha256 ? sha256Hex(data) !== m.sha256 : !m.gitSha1 || gitBlobSha1(data) !== m.gitSha1)) fail("EIO", -5, `fetch (the file is not the one shared: wrong ${m.sha256 ? "SHA-256" : "git blob id"})`, path);
  return data;
}
function contents(r: string, f: Entry): Uint8Array {
  if (f.remote) {
    f.data = fetchRemote(r, f.remote);
    delete f.remote;
  }
  return f.data;
}

// Workspace folders include empty ones. Their files are updated separately, without Python write hooks.
export function putDir(p: string, present: boolean) {
  const r = resolve(p);
  if (present) ensureDirs(r + "/.");
  else if (r !== "/" && dirs.delete(r)) {
    touch(parent(r));
    dirIno.delete(r);
    dirPerm.delete(r);
    dirAtime.delete(r);
  }
}

// Changes the page makes (an upload, a delete in the files panel), with the
// new version's token (none: bytes no version of the page's, e.g. another
// interpreter's write).
export function put(p: string, data: Uint8Array | null, tok?: string) {
  const r = resolve(p);
  if (data === null) drop(r);
  else {
    changedSince.delete(r);
    ensureDirs(r);
    rewrite(r, new Uint8Array(data));
    const f = files.get(r)!;
    if (typeof tok === "string") f.origin = tok;
    else delete f.origin;
  }
}
// (a file's new contents: the same entry if there is one, as a write to an
// existing file is the same file to every descriptor open on it)
function rewrite(r: string, data: Uint8Array): void {
  const f = files.get(r);
  if (f === undefined) place(r, { data, mtime: Date.now(), path: r });
  else {
    delete f.remote;
    f.data = data;
    f.mtime = Date.now();
  }
}

function setFile(r: string, data: Uint8Array) {
  if (dirs.has(r)) fail("EISDIR", -21, "open", r);
  if (!dirs.has(parent(r))) fail("ENOENT", -2, "open", r);
  rewrite(r, data);
  hooks.changed(r, data);
}

// A file held open (open(F, M).write(S)'s, src/runtime/file-once.ts): its
// entry, not its path, so that a rename, an unlink or a new file at the path
// while S is evaluated leaves the write where a descriptor's would go
export interface OpenFile {
  entry: Entry;
  append: boolean;
  pos: number;
  /** a workspace file's, in the mediated mode */
  live?: LiveFd;
}
// open for writing: create, or truncate ("w"), or keep ("a")
export function onceOpen(p: string, append: boolean): OpenFile {
  const r = resolve(p);
  if (live(r)) {
    const o = ask("openw", { path: r, create: true, trunc: !append, excl: false });
    return { entry: { data: new Uint8Array(0), mtime: 0, path: r }, append, pos: 0, live: { path: r, fid: o.fid, rev: o.rev, pos: 0, read: false, write: true, append } };
  }
  if (dirs.has(r)) fail("EISDIR", -21, "open", p);
  if (!dirs.has(parent(r))) fail("ENOENT", -2, "open", p);
  mayChange(r, "open");
  let f = files.get(r);
  if (f === undefined) {
    mayMake(r);
    f = { data: new Uint8Array(0), mtime: Date.now(), path: r };
    place(r, f);
    hooks.changed(r, f.data);
  } else if (!append) {
    delete f.remote;
    delete f.origin;
    f.data = new Uint8Array(0);
    f.mtime = Date.now();
    hooks.changed(r, f.data);
  }
  return { entry: f, append, pos: 0 };
}
// bytes at the handle's position, or at the end when appending; the page
// told of the change while a path names the file
export function onceWrite(h: OpenFile, data: Uint8Array): void {
  if (h.live) {
    liveWrite(h.live, data);
    return;
  }
  const f = h.entry;
  if (f.path !== null) mayChange(f.path, "write");
  const old = contents(f.path ?? "", f);
  const at = h.append ? old.length : h.pos;
  const out = new Uint8Array(Math.max(old.length, at + data.length));
  out.set(old);
  out.set(data, at);
  f.data = out;
  f.mtime = Date.now();
  h.pos = at + data.length;
  if (f.path !== null) hooks.changed(f.path, out);
}

// The interpreter's file descriptors (os.open, os.read, os.write, os.lseek, os.fstat, os.close: P3b-2, the design note
// the correctness review cleared): this worker's own table, one per session, dropped with the worker. A descriptor holds its entry,
// not its path, as onceOpen's handle does (a rename keeps it, an unlink orphans it, a new file at the path is another
// entry). Numbers are the lowest free from 3 (0, 1 and 2 stay the standard streams), and name only entries here: no
// host, Tauri or internal descriptor is reachable through them. Every write is checked when it happens
// (mayChange with the entry's current path), never once at the open.
interface Fd {
  entry: Entry;
  read: boolean;
  write: boolean;
  append: boolean;
  pos: number;
  held?: boolean;
}
const fds = new Map<number, Fd>();
// (Linux's open flags: the access mode, the effects, and those with nothing to do here; anything else is refused)
const O_ACCMODE = 3, O_CREAT = 64, O_EXCL = 128, O_TRUNC = 512, O_APPEND = 1024;
const O_NOEFFECT = 2048 | 131072 | 524288; // O_NONBLOCK, O_NOFOLLOW (no symlinks here), O_CLOEXEC
// (an operation this file system doesn't do: os raises NotImplementedError with these words, before any effect)
function unsupported(what: string): never {
  const e: any = new Error(`${what} is not supported in Sagebrush's browser filesystem`);
  e.unsupported = true;
  throw e;
}
// (a descriptor's file is at most what a bytes object can be, the runtime's checked limit (ops.ts, 2**32 - 1): a
// position past it is EINVAL at lseek and a write past it EFBIG, as a file system's maximum size is; a growth the
// host can't allocate is MemoryError)
const FILE_MAX = 2 ** 32 - 1;
function noMemory(): never {
  const e: any = new Error("out of memory");
  e.memory = true;
  throw e;
}
const fdOf = (fd: number, what: string): Fd => fds.get(fd) ?? fail("EBADF", -9, what, "");
// (the permissions a new file or folder gets: those asked for, less the usual umask's)
const UMASK = 0o022;
export function openSync(p: string, flags: number, mode = 0o666): number {
  // (the whole value checked before any bitwise operator, which would drop the bits above 31: a C int, never negative)
  if (typeof flags !== "number" || !Number.isInteger(flags) || flags < 0 || flags > 0x7fffffff) unsupported("open with these flags");
  const acc = flags & O_ACCMODE;
  if (acc === 3) fail("EINVAL", -22, "open", p);
  if (flags & ~(O_ACCMODE | O_CREAT | O_EXCL | O_TRUNC | O_APPEND | O_NOEFFECT)) unsupported(`open with flags 0o${(flags & ~(O_ACCMODE | O_CREAT | O_EXCL | O_TRUNC | O_APPEND | O_NOEFFECT)).toString(8)}`);
  const write = acc !== 0;
  if (flags & O_TRUNC && !write) unsupported("open with O_TRUNC and O_RDONLY");
  const r = resolve(p);
  if (live(r)) {
    // (a create or a truncation, even to zero bytes, is a change: the page commits it before the open succeeds)
    // (a new file's permissions, kept here as os.chmod's: a page's file has none of its own)
    const perm = mode & 0o7777 & ~UMASK, fresh = !!(flags & O_CREAT) && perm !== 0o644 && (!!(flags & O_EXCL) || !existsSync(r));
    const o = write || flags & O_CREAT ? ask("openw", { path: r, create: !!(flags & O_CREAT), trunc: !!(flags & O_TRUNC), excl: !!(flags & O_CREAT && flags & O_EXCL) }) : ask("open", { path: r });
    if (flags & O_CREAT && flags & O_EXCL) livePerm.delete(r);
    if (fresh) livePerm.set(r, perm);
    let fd = 3;
    while (fds.has(fd) || liveFds.has(fd)) fd++;
    liveFds.set(fd, { path: r, fid: o.fid, rev: o.rev, pos: 0, read: acc !== 1, write, append: !!(flags & O_APPEND) });
    return fd;
  }
  if (dirs.has(r)) unsupported("open of a folder");
  let f = files.get(r);
  if (f === undefined) {
    if (!(flags & O_CREAT)) fail("ENOENT", -2, "open", p);
    if (!dirs.has(parent(r))) fail("ENOENT", -2, "open", p);
    mayChange(r, "open");
    mayMake(r);
    f = { data: new Uint8Array(0), mtime: Date.now(), path: r };
    if ((mode & 0o7777 & ~UMASK) !== 0o644) f.perm = mode & 0o7777 & ~UMASK;
    place(r, f);
    hooks.changed(r, f.data);
  } else {
    if (flags & O_CREAT && flags & O_EXCL) fail("EEXIST", -17, "open", p);
    if (flags & O_TRUNC) {
      mayChange(r, "open");
      delete f.remote;
      delete f.origin;
      f.data = new Uint8Array(0);
      f.mtime = Date.now();
      hooks.changed(r, f.data);
    }
  }
  let fd = 3;
  while (fds.has(fd) || liveFds.has(fd)) fd++;
  fds.set(fd, { entry: f, read: acc !== 1, write, append: !!(flags & O_APPEND), pos: 0 });
  return fd;
}
// ------------------------------------------------------------------ open()'s files (src/runtime/modules.ts's _fs.hold)
// (fd is one: a workspace file's is then written over as it is now, whatever changed it; and what the page gave is told
// read, as readFileSync tells it)
export function holdFd(fd: number): void {
  const h = liveFds.get(fd) ?? fdOf(fd, "open");
  h.held = true;
  if (h.read && !("fid" in h) && h.entry.path !== null) hooks.read(h.entry.path, h.entry.origin);
}
// (a descriptor follows its file through a rename, and keeps its bytes when it is removed or replaced, an os.open one
// before open() has it too, as tempfile's: the workspace files open under r, about to be removed or replaced, with their bytes; then, once they are, each a
// file with no name)
function orphans(r: string): () => void {
  const kept: [number, LiveFd, Uint8Array, number | undefined][] = [];
  for (const [fd, h] of liveFds) {
    if (!under(h.path, r)) continue;
    let data = new Uint8Array(0);
    try { data = ask("read", { path: h.path, fid: h.fid, pos: 0, max: 2 ** 31 - 1 }); } catch (e: any) { if (e?.$cls !== undefined) throw e; }
    kept.push([fd, h, data, livePerm.get(h.path)]);
  }
  return () => {
    for (const [fd, h, data, perm] of kept) {
      liveFds.delete(fd);
      fds.set(fd, { entry: { data, mtime: Date.now(), path: null, perm }, read: h.read, write: h.write, append: h.append, pos: h.pos, held: h.held });
    }
  };
}
export function ftruncateSync(fd: number, n: number): void {
  if (n > FILE_MAX) fail("EFBIG", -27, "ftruncate", "");
  const lf = liveFds.get(fd);
  if (lf) {
    if (!lf.write) fail("EINVAL", -22, "ftruncate", "");
    const size = liveFile(lf, "ftruncate").size;
    if (n === size) return;
    const out = new Uint8Array(n);
    if (n > 0) out.set(ask("read", { path: lf.path, fid: lf.fid, pos: 0, max: Math.min(n, size) || 1 }).subarray(0, n));
    lf.rev = ask("write", { path: lf.path, mode: "replace" }, { body: out }).rev;
    return;
  }
  const h = fdOf(fd, "ftruncate");
  if (!h.write) fail("EINVAL", -22, "ftruncate", "");
  const f = h.entry, old = contents(f.path ?? "", f);
  if (n === old.length) return;
  if (f.path !== null) mayChange(f.path, "write");
  let out: Uint8Array;
  try {
    out = new Uint8Array(n);
  } catch (e) {
    if (e instanceof RangeError) noMemory();
    throw e;
  }
  out.set(old.subarray(0, n));
  f.data = out;
  f.mtime = Date.now();
  delete f.origin;
  if (f.path !== null) hooks.changed(f.path, out);
}
// (what tells that fd's file has been written since: a workspace file's revision, as this descriptor has it or as the
// page has it now, else its size and time)
export function stampFd(fd: number, now: boolean): string {
  const lf = liveFds.get(fd);
  if (lf) return `r${now ? liveFile(lf, "fstat").rev : lf.rev}`;
  const f = fdOf(fd, "fstat").entry;
  return `${f.remote ? f.remote.size : f.data.length}:${f.mtime}`;
}
export function closeSync(fd: number): void {
  if (liveFds.delete(fd)) return;
  fdOf(fd, "close");
  fds.delete(fd);
}
// (a workspace descriptor's file as it is now, which must still be its own file (its fid): replaced or removed since,
// EBADF, as a read on it is; never the metadata of whatever is at its path now)
function liveFile(lf: { path: string; fid: string }, op: string): Kind {
  let k: Kind | undefined;
  try {
    k = statOf(lf.path);
  } catch (e: any) {
    if (e?.code !== "ENOENT" && e?.code !== "ENOTDIR") throw e;
  }
  if (k?.kind !== "file" || k.fid !== lf.fid) fail("EBADF", -9, op, "");
  return k;
}
export function fstatSync(fd: number) {
  const lf = liveFds.get(fd);
  if (lf) return liveStat(lf.path, liveFile(lf, "fstat"));
  const f = fdOf(fd, "fstat").entry;
  return {
    isDirectory: () => false, isFile: () => true, isSymbolicLink: () => false,
    size: f.remote ? f.remote.size : f.data.length,
    mode: 0o100000 | (f.perm ?? 0o644),
    ino: inoOfFile(f), dev: 1, nlink: f.path === null ? 0 : 1, uid: 0, gid: 0,
    atimeMs: f.atime ?? f.mtime, mtimeMs: f.mtime, ctimeMs: f.mtime,
  };
}
// (os.lseek: the descriptor's position; SEEK_END from the entry's size now)
export function seekFd(fd: number, pos: number, how: number): number {
  const lf = liveFds.get(fd);
  if (lf) {
    const base = how === 0 ? 0 : how === 1 ? lf.pos : how === 2 ? liveFile(lf, "lseek").size : NaN;
    if (Number.isNaN(base) || !Number.isSafeInteger(pos) || base + pos < 0 || base + pos > FILE_MAX) fail("EINVAL", -22, "lseek", "");
    return (lf.pos = base + pos);
  }
  const h = fdOf(fd, "lseek");
  const base = how === 0 ? 0 : how === 1 ? h.pos : how === 2 ? contents(h.entry.path ?? "", h.entry).length : NaN;
  if (Number.isNaN(base) || !Number.isSafeInteger(pos)) fail("EINVAL", -22, "lseek", "");
  const at = base + pos;
  if (at < 0 || at > FILE_MAX) fail("EINVAL", -22, "lseek", "");
  h.pos = at;
  return at;
}
// (os.write on a descriptor of this table: the bytes at its position, or the end when appending; checked now)
function writeFd(h: Fd, data: Uint8Array): number {
  if (!h.write) fail("EBADF", -9, "write", "");
  const f = h.entry;
  if (f.path !== null) mayChange(f.path, "write");
  const old = contents(f.path ?? "", f);
  const at = h.append ? old.length : h.pos;
  // (nothing to write changes nothing, wherever the position is, as POSIX's write of 0 bytes to a regular file)
  if (data.length === 0) return 0;
  if (at + data.length > FILE_MAX) fail("EFBIG", -27, "write", "");
  let out: Uint8Array;
  try {
    out = new Uint8Array(Math.max(old.length, at + data.length));
  } catch (e) {
    if (e instanceof RangeError) noMemory();
    throw e;
  }
  out.set(old);
  out.set(data, at);
  f.data = out;
  f.mtime = Date.now();
  if (!(h.held && h.append)) delete f.origin;
  h.pos = at + data.length;
  if (f.path !== null) hooks.changed(f.path, out);
  return data.length;
}
export function writeSync(fd: number, data: any) {
  const lf = liveFds.get(fd);
  if (lf) return liveWrite(lf, typeof data === "string" ? new TextEncoder().encode(data) : data);
  const h = fds.get(fd);
  if (h !== undefined) return writeFd(h, typeof data === "string" ? new TextEncoder().encode(data) : data);
  // (a closed, never-opened or negative descriptor: EBADF, as the kernel says; only 0, 1 and 2 are the standard
  // streams, 1 and 2 the page's)
  if (!(fd >= 0 && fd <= 2)) fail("EBADF", -9, "write", "");
  hooks.write(fd, typeof data === "string" ? data : new TextDecoder().decode(data));
}
// (so that the runtime's writeAll knows this writeSync, which takes all of
// its data at once and returns no count, from Node's)
(writeSync as any).webShim = true;
// (a descriptor of this table: up to buf.length bytes from its position, advanced; 0 at the end. Any other
// descriptor, the standard input among them, reads nothing here, as before)
export function readSync(fd?: number, buf?: Uint8Array) {
  const lf = fd === undefined ? undefined : liveFds.get(fd);
  if (lf) {
    const b = liveRead(lf, buf!.length);
    buf!.set(b);
    return b.length;
  }
  const h = fd === undefined ? undefined : fds.get(fd);
  if (h === undefined) {
    if (fd !== undefined && !(fd >= 0 && fd <= 2)) fail("EBADF", -9, "read", "");
    if (fd === 0 && termStdin !== null) {
      const b = stdinRead(buf!.length);
      buf!.set(b);
      return b.length;
    }
    return 0;
  }
  if (!h.read) fail("EBADF", -9, "read", "");
  const data = contents(h.entry.path ?? "", h.entry);
  const n = Math.max(0, Math.min(buf!.length, data.length - h.pos));
  buf!.set(data.subarray(h.pos, h.pos + n));
  h.pos += n;
  return n;
}
// (os.read on a descriptor of this table: up to n bytes from its position, advanced; the result exactly the bytes
// read, never a buffer of n)
export function readFd(fd: number, n: number): Uint8Array {
  const lf = liveFds.get(fd);
  if (lf) return liveRead(lf, n);
  if (fd === 0 && termStdin !== null) return stdinRead(n).slice();
  const h = fdOf(fd, "read");
  if (!h.read) fail("EBADF", -9, "read", "");
  const data = contents(h.entry.path ?? "", h.entry);
  const out = data.slice(h.pos, h.pos + Math.max(0, Math.min(n, data.length - h.pos)));
  h.pos += out.length;
  return out;
}
// os.chmod: the permission bits only (never the kind or identity), checked before the change; session-local.  A
// page's path: the page asked first whether it may be changed (its "access" check, as os.access(W_OK) asks), so a
// path Python may not write keeps its metadata too (a PermissionError, as a write there)
export function chmodSync(p: string, mode: number) {
  const r = resolve(p);
  if (live(r)) {
    statOf(r);
    ask("access", { path: r, write: true });
    livePerm.set(r, mode & 0o7777);
    return;
  }
  const f = files.get(r);
  if (!f && !dirs.has(r)) fail("ENOENT", -2, "chmod", p);
  mayChange(r, "chmod");
  if (f) f.perm = mode & 0o7777;
  else dirPerm.set(r, mode & 0o7777);
}
// os.utime: access and modification times in milliseconds, checked before the change; session-local (a page's
// path: asked first, as os.chmod's)
export function utimesMs(p: string, atimeMs: number, mtimeMs: number) {
  const r = resolve(p);
  if (live(r)) {
    const k = statOf(r);
    ask("access", { path: r, write: true });
    liveTimes.set(r, [atimeMs, mtimeMs, k.mtime, k.fid]);
    return;
  }
  const f = files.get(r);
  if (!f && !dirs.has(r)) fail("ENOENT", -2, "utime", p);
  mayChange(r, "utime");
  if (f) {
    f.atime = atimeMs;
    f.mtime = mtimeMs;
  } else {
    dirAtime.set(r, atimeMs);
    dirs.set(r, mtimeMs);
  }
}
export const existsSync = (p: string) => {
  const r = resolve(p);
  if (live(r)) {
    try {
      statOf(r);
      return true;
    } catch (e: any) {
      if (e?.code === "ENOENT" || e?.code === "ENOTDIR") return false;
      throw e;
    }
  }
  const is = files.has(r) || dirs.has(r);
  if (!is) hooks.looked?.(r);
  return is;
};
/** os.listdir's folder (the import search lists folders too, which isn't the code's own look). */
export function listed(p: string) { hooks.looked?.(resolve(p)); }
// Only explicit data reads create reactive edges. In particular, the import search's existsSync,
// readdirSync and readFileSync must never let placing a module in the workspace run a cell.
export function existsRead(p: string) {
  const r = resolve(p), found = existsSync(r);
  if (!live(r)) hooks.read(r, files.get(r)?.origin, !found);
  return found;
}
export function readData(p: string) {
  const r = resolve(p), f = files.get(r);
  // A failed open is a dependency too.
  if (!live(r)) hooks.read(r, f?.origin, !f);
  return readFileSync(r);
}
export function readFileSync(p: string, enc?: any): any {
  const r = resolve(p);
  if (live(r)) {
    // (one read of the whole file as it is now: the page answers its bytes, bounded by the run's read limit)
    const o = ask("open", { path: r });
    const data: Uint8Array = ask("read", { path: r, fid: o.fid, pos: 0, max: 2 ** 31 - 1 });
    const encoding = typeof enc === "string" ? enc : enc?.encoding;
    return encoding ? new TextDecoder().decode(data) : data;
  }
  const f = files.get(r);
  // Preserve module bytes for replay independently of reactive dependencies.
  if (f?.origin !== undefined) hooks.source?.(f.origin);
  if (!f) dirs.has(r) ? fail("EISDIR", -21, "read", p) : fail("ENOENT", -2, "open", p);
  const data = contents(r, f!);
  const encoding = typeof enc === "string" ? enc : enc?.encoding;
  return encoding ? new TextDecoder().decode(data) : data.slice();
}
export function writeFileSync(p: string, data: any) {
  const r = resolve(p);
  if (live(r)) {
    ask("write", { path: r, mode: "replace" }, { body: bytes(data) });
    return;
  }
  mayChange(r, "write");
  mayMake(r);
  setFile(r, bytes(data));
  delete files.get(r)!.origin; // (Python's bytes now, not the page's; an append keeps them: appendFileSync)
}
export function appendFileSync(p: string, data: any) {
  const r = resolve(p);
  if (live(r)) {
    ask("write", { path: r, mode: "append" }, { body: bytes(data) });
    return;
  }
  mayChange(r, "append");
  mayMake(r);
  const f = files.get(r);
  const old = f ? contents(r, f) : new Uint8Array(0);
  const add = bytes(data);
  const both = new Uint8Array(old.length + add.length);
  both.set(old);
  both.set(add, old.length);
  setFile(r, both);
}
export function mkdirSync(p: string, opts?: any) {
  const r = resolve(p);
  if (live(r)) {
    const perm = opts?.mode === undefined ? 0o755 : opts.mode & 0o7777 & ~UMASK, fresh = perm !== 0o755 && !(opts?.recursive && existsSync(r));
    ask("mkdir", { path: r, recursive: !!opts?.recursive });
    if (fresh) livePerm.set(r, perm);
    return;
  }
  if (opts?.recursive) {
    if (files.has(r)) fail("EEXIST", -17, "mkdir", p);
    for (let d = r, todo: string[] = []; ; d = parent(d)) {
      if (dirs.has(d)) {
        if (todo.length) mayChange(r, "mkdir");
        if (todo.length) touch(d);
        for (const t of todo.reverse()) dirs.set(t, Date.now());
        if (todo.length) hooks.folder?.(r, true);
        if (todo.length && opts.mode !== undefined && (opts.mode & 0o7777 & ~UMASK) !== 0o755) dirPerm.set(r, opts.mode & 0o7777 & ~UMASK);
        return;
      }
      if (files.has(d)) fail("ENOTDIR", -20, "mkdir", p);
      todo.push(d);
    }
  }
  if (dirs.has(r) || files.has(r)) fail("EEXIST", -17, "mkdir", p);
  if (!dirs.has(parent(r))) fail("ENOENT", -2, "mkdir", p);
  mayChange(r, "mkdir");
  touch(parent(r));
  dirs.set(r, Date.now());
  hooks.folder?.(r, true);
  if (opts?.mode !== undefined && (opts.mode & 0o7777 & ~UMASK) !== 0o755) dirPerm.set(r, opts.mode & 0o7777 & ~UMASK);
}
export function readdirSync(p: string): string[] {
  const r = resolve(p);
  if (live(r)) {
    const names = ask("list", { path: r });
    if (!Array.isArray(names) || !names.every((n) => typeof n === "string")) fail("EIO", -5, "scandir", p);
    return [...names].sort();
  }
  if (!dirs.has(r)) files.has(r) ? fail("ENOTDIR", -20, "scandir", p) : fail("ENOENT", -2, "scandir", p);
  const pre = r === "/" ? "/" : r + "/";
  const names = new Set<string>();
  for (const k of [...files.keys(), ...dirs.keys()]) {
    if (k !== r && k.startsWith(pre)) names.add(k.slice(pre.length).split("/")[0]);
  }
  return [...names].sort();
}
// (whether `p` may be written (mode's W_OK, 2), with nothing changed: open()'s "a", which writes only at its flush,
// refused at the open as CPython's is)
export function accessSync(p: string, mode = 0) {
  const r = resolve(p);
  if (live(r)) {
    statOf(r);
    if (mode & 2) ask("access", { path: r, write: true });
    return;
  }
  if (!files.has(r) && !dirs.has(r)) fail("ENOENT", -2, "access", p);
  if (mode & 2) mayChange(r, "open");
}
export function statSync(p: string) {
  const r = resolve(p);
  if (live(r)) return liveStat(r);
  const f = files.get(r), d = dirs.get(r);
  if (!f && d === undefined) fail("ENOENT", -2, "stat", p);
  const t = f ? f.mtime : d!;
  return {
    isDirectory: () => !f,
    isFile: () => !!f,
    isSymbolicLink: () => false,
    size: f ? (f.remote ? f.remote.size : f.data.length) : 0,
    mode: f ? 0o100000 | (f.perm ?? 0o644) : 0o40000 | (dirPerm.get(r) ?? 0o755),
    ino: f ? inoOfFile(f) : inoOfDir(r), dev: 1, nlink: 1, uid: 0, gid: 0,
    atimeMs: (f ? f.atime : dirAtime.get(r)) ?? t, mtimeMs: t, ctimeMs: t,
  };
}
export function unlinkSync(p: string) {
  const r = resolve(p);
  if (live(r)) {
    const gone = orphans(r);
    ask("remove", { path: r, folder: false, recursive: false });
    gone();
    livePerm.delete(r);
    return;
  }
  if (!files.has(r)) dirs.has(r) ? fail("EISDIR", -21, "unlink", p) : fail("ENOENT", -2, "unlink", p);
  mayChange(r, "unlink");
  drop(r);
  hooks.changed(r, null);
}
export function rmdirSync(p: string) {
  const r = resolve(p);
  if (live(r)) {
    ask("remove", { path: r, folder: true, recursive: false });
    livePerm.delete(r);
    return;
  }
  if (!dirs.has(r)) fail("ENOENT", -2, "rmdir", p);
  if (readdirSync(r).length) fail("ENOTEMPTY", -39, "rmdir", p);
  mayChange(r, "rmdir");
  if (r !== "/") {
    dirs.delete(r);
    touch(parent(r));
    dirIno.delete(r);
    dirPerm.delete(r);
    dirAtime.delete(r);
    hooks.folder?.(r, false);
  }
}
export function renameSync(a: string, b: string) {
  const ra = resolve(a), rb = resolve(b);
  // (one request, the page's to do whole or not at all; between the workspace and scratch: refused, as a device boundary)
  if (live(ra) || live(rb)) {
    if (!live(ra) || !live(rb)) fail("EXDEV", -18, "rename", a);
    // (os.utime's times, each checked first against what the page has at its old path: a change since os.utime, with no
    // stat between, as shutil.copy2, an append, then the rename, already ended os.utime's mtime; the Codex narrow review
    // of #10434)
    // (one gone from the page since keeps none: its entry dropped; any other failure is the rename's)
    if (ra !== rb) for (const k of [...liveTimes.keys()]) if (k === ra || k.startsWith(ra + "/")) {
      try { liveStat(k); } catch (e: any) { if (e?.code === "ENOENT" || e?.code === "ENOTDIR") liveTimes.delete(k); else throw e; }
    }
    const gone = ra === rb ? () => {} : orphans(rb);
    ask("rename", { from: ra, to: rb });
    gone();
    if (ra !== rb) for (const h of liveFds.values()) if (under(h.path, ra)) {
      h.path = rb + h.path.slice(ra.length);
      const k = statOf(h.path);
      h.fid = k.fid;
      h.rev = k.rev;
    }
    // (its permissions too)
    if (ra !== rb) {
      const moved = [...livePerm].filter(([k]) => under(k, ra));
      for (const k of [...livePerm.keys()]) if (under(k, ra) || under(k, rb)) livePerm.delete(k);
      for (const [k, m] of moved) livePerm.set(rb + k.slice(ra.length), m);
    }
    // (os.utime's times go with what was renamed, as a POSIX rename keeps a file's times; anchored again at its next stat,
    // the page's fid and mtime at the new path being its own)
    if (ra !== rb) {
      const moved = [...liveTimes].filter(([k]) => under(k, ra));
      for (const k of [...liveTimes.keys()]) if (under(k, ra) || under(k, rb)) liveTimes.delete(k);
      for (const [k, t] of moved) liveTimes.set(rb + k.slice(ra.length), [t[0], t[1], t[2], ""]);
    }
    return;
  }
  if (!dirs.has(parent(rb))) fail("ENOENT", -2, "rename", b);
  const f = files.get(ra);
  if (!f && !dirs.has(ra)) fail("ENOENT", -2, "rename", a);
  mayChange(ra, "rename");
  mayChange(rb, "rename");
  // (every path the rename moves, told as one change when the page takes renames whole: confinement phase 2)
  const batch: [string, Uint8Array | null][] = [];
  const told = (p: string, d: Uint8Array | null) => { if (hooks.renamed) batch.push([p, d]); else hooks.changed(p, d); };
  if (ra !== rb) mayMake(rb);
  if (f) {
    // (the same entry under its new name: a file held open follows it)
    if (dirs.has(rb)) fail("EISDIR", -21, "rename", b);
    const data = contents(ra, f);
    if (ra === rb) return;
    drop(ra);
    told(ra, null);
    place(rb, f);
    f.mtime = Date.now();
    told(rb, data);
    if (hooks.renamed) hooks.renamed(ra, rb, batch, []);
    return;
  }
  // (as POSIX: not into itself, nor over a file, nor over a folder with something in it)
  if (ra === rb) return;
  const pre = ra + "/", moved: string[] = [];
  if (rb.startsWith(pre) || ra === "/") fail("EINVAL", -22, "rename", a);
  if (files.has(rb)) fail("ENOTDIR", -20, "rename", b);
  if (dirs.has(rb) && readdirSync(rb).length) fail("ENOTEMPTY", -39, "rename", b);
  for (const [k, v] of [...files]) {
    if (k.startsWith(pre)) {
      const data = contents(k, v);
      files.delete(k);
      told(k, null);
      const nk = rb + k.slice(ra.length);
      place(nk, v);
      told(nk, data);
    }
  }
  touch(parent(ra));
  touch(parent(rb));
  for (const [k, v] of [...dirs]) {
    if (k === ra || k.startsWith(pre)) {
      dirs.delete(k);
      dirs.set(rb + k.slice(ra.length), v);
      moved.push(k.slice(ra.length));
      for (const meta of [dirIno, dirPerm, dirAtime]) {
        const x = meta.get(k);
        if (x !== undefined) {
          meta.delete(k);
          meta.set(rb + k.slice(ra.length), x);
        }
      }
    }
  }
  if (hooks.renamed) hooks.renamed(ra, rb, batch, moved);
}
export function rmSync(p: string, opts?: { recursive?: boolean; force?: boolean }) {
  const r = resolve(p);
  if (live(r)) {
    try {
      const gone = orphans(r);
      ask("remove", { path: r, folder: null, recursive: !!opts?.recursive });
      gone();
      for (const k of [...livePerm.keys()]) if (under(k, r)) livePerm.delete(k);
    } catch (e: any) {
      if (!(opts?.force && e?.code === "ENOENT")) throw e;
    }
    return;
  }
  if (files.has(r)) return unlinkSync(r);
  if (!dirs.has(r)) return opts?.force ? undefined : fail("ENOENT", -2, "rm", p);
  if (!opts?.recursive) fail("EISDIR", -21, "rm", p);
  for (const f of readdirSync(r)) rmSync(r + "/" + f, opts);
  rmdirSync(r);
}
export default { onceOpen, onceWrite, writeSync, readSync, openSync, closeSync, fstatSync, ftruncateSync, holdFd, stampFd, seekFd, readFd, chmodSync, utimesMs, existsSync, existsRead, listed, readData, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync, rmdirSync, rmSync, renameSync };
