// A notebook's Python onto a cocalc.ai project's files (the Jan 4 plan, section 3, S10): the port the file channel's
// handler (fileHandler, web/shell/file-channel.ts) serves the worker's mediated file system with, over the project's
// file-sync service (web/project/file-sync.ts).  So Python sees the project's folder recursively and lazily: a file's
// bytes are fetched on its first open or import, through the page (the worker never holds the token).
//
// - Python's "/" is the project folder `root`; the worker's working folder (cwd and sys.path[0]) is the notebook's.
// - Bounds: a file read or written at most 64 MB; at most 256 MB read in a session; a folder listed at most 10,000
//   entries.  Past one, the operation is refused with words, never truncated.
// - Writes: only under `writable` (the notebook's folder), never a dot-path or a notebook (.ipynb: its editor saves
//   it).  Local first (plan section 3): a write lands at once in the session's pending copy, which this notebook's
//   Python reads back, and is pushed in the background: after `pushMs` without another write to it, at `settle()` (a
//   cell's end) and before a rename or removal of it.  Each push is a compare-and-swap on the SHA-256 the file was
//   read at (writeIfUnchanged), or an exclusive create for a new file: a file changed elsewhere meanwhile is never
//   overwritten; the push is dropped and reported (`failed`), and Python's next read sees the project's file.  Each
//   push that lands is reported (`wrote`), for the status line.  So a file written in many small pieces is sent once.
// - Delete is a move into the project's Sagebrush Trash, of a file: a folder isn't moved or removed from Python (its
//   hidden files and notebooks aren't all visible here, so they can't be checked).  Folders can't be made through the service yet: mkdir of a
//   missing folder is refused as PermissionError (a write into an existing folder is fine).
import { failureCode, type FileSync, type ListEntry } from "./file-sync";
import type { FilePort } from "../shell/file-channel";

export const PROJECT_BOUNDS = { fileBytes: 64 * 2 ** 20, sessionBytes: 256 * 2 ** 20, entries: 10_000 } as const;
export type ProjectBounds = { fileBytes: number; sessionBytes: number; entries: number };

export interface ProjectPortOptions {
  /** the project folder Python's "/" is (default the project's home, "/") */
  root?: string;
  /** the Python path below which Python may write: the notebook's folder */
  writable: string;
  /** the person's permission for this notebook to change `path` (File > Permissions): true, or why not in words;
   * asked at every change, after the folder's own rule (default: allowed); `what` the change, as web/shims/fs.ts names
   * it (open, write, mkdir, unlink, rename), only where a grant could let it happen (a refusal to prompt for) */
  allowed?: (path: string, what?: string) => true | string;
  bounds?: Partial<ProjectBounds>;
  /** how long a folder's listing is reused before it is asked again, in ms (default 2 s) */
  listMs?: number;
  /** a write that reached the project, by its Python path (the status line: "wrote out.csv to the project") */
  wrote?: (path: string) => void;
  /** a write that didn't (changed elsewhere since Python read it, or the service refused it): `why` in words */
  failed?: (path: string, why: string) => void;
  /** how long after a file's last write its push starts, in ms (default 1 s) */
  pushMs?: number;
  /** how long a cell's end, the session's end, or a removal or rename waits for pushes the service asked to pause, in
   * ms (default 60 s): past it the write stays pending and its push goes on; a removal or rename is refused (EBUSY) */
  waitMs?: number;
  /** how many writes are pending (not in the project yet), each time that changes: the page asks before it is left
   * while any are */
  pending?: (n: number) => void;
  /** writes the service asked to pause: at a push's first pause, and those still pending when a wait for them ended
   * (a cell's end, the session's); their pushes go on.  Python paths */
  waiting?: (paths: string[]) => void;
  /** whether the operation being served was given up (a Stop): asked again just before each change it would make, after
   * every lookup it waited on, so a stopped one changes nothing (default: never) */
  cancelled?: () => boolean;
  /** each pending write kept in this browser as it changes (`put`, resolved once it is kept or couldn't be: a write is
   * answered to Python only after that, or KEEP_MS), and dropped (`drop`) once it is in the project or refused for good;
   * `leave`: not pending here any more, but kept for a later page (the project couldn't be reached now)
   * (web/project/drafts.ts); project paths */
  keep?: { put(pp: string, p: string, bytes: Uint8Array, base: string | null): Promise<unknown> | void; rebase(pp: string, p: string, bytes: Uint8Array, base: string | null): void; drop(pp: string): void; leave(pp: string): void; kept(pp: string): boolean };
  /** a write the project refused that a reload brought back (replay): its bytes, to offer the person as a download */
  lost?: (path: string, bytes: Uint8Array) => void;
  /** (tests) the clock */
  now?: () => number;
  /** (tests) the timers: a push's delay (pushMs), a pause's retry, a bounded wait (waitMs); default the real ones */
  timers?: PortTimers;
}

/** The timers a port schedules with (tests drive them with a clock of their own, not real time). */
export interface PortTimers {
  set(f: () => void, ms: number): unknown;
  clear(h: unknown): void;
}
const REAL_TIMERS: PortTimers = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** A refusal: an errno and the words Python's error carries. */
export class ProjectRefusal extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}
class Over extends Error {
  constructor(readonly key: string) {
    super(`${key} exceeded`);
  }
}

const REASON: Record<string, string> = {
  ENOENT: "No such file or directory", EEXIST: "File exists", ECONFLICT: "changed elsewhere", ENOTDIR: "Not a directory",
  EISDIR: "Is a directory", EACCES: "Permission denied", EINVAL: "Invalid argument",
};
const refuse = (code: string, p: string, why = REASON[code] ?? code) => new ProjectRefusal(code, `${p}: ${why}`);
const within = (p: string, d: string) => d === "/" || p === d || p.startsWith(d + "/");
const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
const MB = (n: number) => (n % 2 ** 20 === 0 ? `${n / 2 ** 20} MB` : `${n} bytes`);

/** `p` as an absolute path with no ".", ".." or empty segments (".." above "/" stays at "/"), or a refusal. */
export function canonPath(p: unknown): string {
  if (typeof p !== "string" || !p.startsWith("/") || p.includes("\0")) throw refuse("EINVAL", String(p).slice(0, 200));
  const out: string[] = [];
  for (const s of p.split("/")) {
    if (s === "" || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return "/" + out.join("/");
}

// The session's errors, as the worker's errnos (web/shims/fs.ts MED_ERRNO), with words for those that aren't a file's
// (a push refused for good: the project answered, and won't take these bytes; any other failure (offline, moving, not
// running, archived, full, or no answer) leaves a kept write in this browser for the next page)
// (a lapsed sign-in is not one: it is reconnected as the same account, and an account's own sign-out removes its drafts)
const REFUSED_FOR_GOOD = new Set(["CONFLICT", "EEXIST", "NOT_FOUND", "BAD_PATH", "TOO_LARGE"]);
// (how long a write waits for this browser to keep it before it is answered anyway: then said as not kept)
const KEEP_MS = 2000;

const ERRNO: Record<string, [string, string]> = {
  NOT_FOUND: ["ENOENT", "No such file or directory"],
  EEXIST: ["EEXIST", "File exists"],
  BAD_PATH: ["EINVAL", "a path the project's files don't accept"],
  CONFLICT: ["ECONFLICT", "changed elsewhere"],
  TOO_LARGE: ["EFBIG", "too large for the project's files"],
  DISK_FULL: ["ENOSPC", "the project's disk is full"],
  RATE_LIMITED: ["EBUSY", "the project's files are busy: try again in a moment"],
  PROJECT_MOVING: ["EBUSY", "the project is moving to another server: try again in a moment"],
  PROJECT_NOT_RESIDENT: ["EIO", "the project isn't running: start it in cocalc.ai"],
  ARCHIVED: ["EIO", "the project is archived: restore it in cocalc.ai"],
  OFFLINE: ["EIO", "offline: the project's files can't be reached"],
  AUTH_LAPSED: ["EIO", "signed out of cocalc.ai: sign in again"],
};

// (version: the service's, of a file as listed: what a removal or a rename is conditional on)
type Entry = { kind: "file" | "folder"; fid: string; rev: number; size: number; updated: number; version?: string };

/**
 * The port for one notebook session onto `client`'s project.  `close()` ends it: every later operation is EBADF.
 */
export function projectPort(service: FileSync, o: ProjectPortOptions) {
  // (the service's paths are project-relative, with no leading "/", and "" its top; this port's are absolute: one
  // boundary, here)
  const rel = (pp: string) => pp.slice(1);
  const client = {
    list: (d: string) => service.list(rel(d)),
    read: (p: string) => service.read(rel(p)),
    writeIfUnchanged: (p: string, b: Uint8Array, sha: string) => service.writeIfUnchanged(rel(p), b, sha),
    create: (p: string, b: Uint8Array) => service.create(rel(p), b),
    rename: (a: string, b: string, ifVersion?: string) => service.rename(rel(a), rel(b), ifVersion === undefined ? undefined : { ifVersion }),
    trash: (p: string, ifVersion?: string) => service.trash(rel(p), ifVersion === undefined ? undefined : { ifVersion }),
    mkdir: (p: string) => service.mkdir!(rel(p)),
  };
  const root = canonPath(o.root ?? "/");
  const writable = canonPath(o.writable);
  const bounds: ProjectBounds = { ...PROJECT_BOUNDS, ...o.bounds };
  const listMs = o.listMs ?? 2000;
  const now = o.now ?? Date.now;
  const timers = o.timers ?? REAL_TIMERS;
  const limits = { write_bytes: bounds.fileBytes, written_bytes: bounds.sessionBytes, ops: 1_000_000 };
  const used = { ops: 0, written_bytes: 0, read_bytes: 0 };
  let open = true;
  // (the session's end has begun: no change is accepted from then on, so every write it saves was accepted before)
  let closing = false;

  // Python's path -> the project's
  const proj = (p: string) => (root === "/" ? p : p === "/" ? root : root + p);
  // (a project path's path as Python sees it: proj's inverse, for a path at or under the root)
  const unproj = (pp: string) => (root === "/" ? pp : pp === root ? "/" : pp.slice(root.length));
  // (per project path: its versions as small revisions, in the order seen; the SHA-256 of each revision read or
  // written; when each version was first seen, as its mtime)
  const revs = new Map<string, Map<string, number>>();
  const shas = new Map<string, string>();
  const seen = new Map<string, number>();
  const revOf = (pp: string, version: string) => {
    let m = revs.get(pp);
    if (!m) revs.set(pp, (m = new Map()));
    let r = m.get(version);
    if (r === undefined) {
      m.set(version, (r = m.size + 1));
      seen.set(`${pp}\0${r}`, now());
    }
    return r;
  };
  const listings = new Map<string, { at: number; entries: ListEntry[] }>();
  // (each file's or folder's id, short whatever its path's length (the channel takes 128 characters): one per
  // incarnation, so a handle on a file Python removed or renamed, or that became a folder, never reaches what is at its
  // path now)
  const ids = new Map<string, string>();
  let idN = 0;
  const fidOf = (pp: string, kind: "file" | "folder") => {
    const k = kind === "file" ? "f" : "d";
    let x = ids.get(pp);
    if (x === undefined || x[0] !== k) ids.set(pp, (x = k + ++idN));
    return x;
  };
  // (the writes not pushed yet, by project path: the content, the SHA-256 it replaces (null: a file to create), its
  // revision, and the push's timer)
  // (replayed: brought back by a reload from this browser's drafts: if the project refuses it, its bytes are offered)
  type Pending = { p: string; bytes: Uint8Array; base: string | null; rev: number; timer: unknown; replayed?: boolean };
  const pending = new Map<string, Pending>();
  const pushMs = o.pushMs ?? 1000;
  // (a push the service asks to pause (RATE_LIMITED) is tried again after each pause until it is taken, the write
  // pending meanwhile: never dropped for that; at most PUSH_SLOTS pushes reach the service at once, each path's in
  // order, but a path a removal or rename waits on (hurried) goes without waiting for a slot)
  const PUSH_SLOTS = 2;
  const waitMs = o.waitMs ?? 60_000;
  let freeSlots = PUSH_SLOTS;
  const slotWaiters: { pp: string; go: (slotted: boolean) => void }[] = [];
  const hurried = new Set<string>();
  const takeSlot = (pp: string): Promise<boolean> => {
    if (hurried.has(pp)) return Promise.resolve(false);
    if (freeSlots > 0) {
      freeSlots--;
      return Promise.resolve(true);
    }
    return new Promise((go) => slotWaiters.push({ pp, go }));
  };
  const giveSlot = () => {
    const next = slotWaiters.shift();
    if (next) next.go(true);
    else freeSlots++;
  };
  const hurry = (pp: string) => {
    for (const k of pending.keys()) if (within(k, pp)) hurried.add(k);
    for (let i = slotWaiters.length - 1; i >= 0; i--) {
      if (hurried.has(slotWaiters[i].pp)) slotWaiters.splice(i, 1)[0].go(false);
    }
  };
  // (`p` settled, or past `ms`: whether it settled; the timer cleared either way, so it doesn't hold the event loop open)
  const within_ = async <T>(p: Promise<T>, ms: number) => {
    let timer: unknown;
    try {
      return await Promise.race([p.then(() => true), new Promise<boolean>((res) => (timer = timers.set(() => res(false), ms)))]);
    } finally {
      if (timer !== undefined) timers.clear(timer);
    }
  };
  let localN = 0;
  // (each path's pushes, one at a time, in order; another path's never waits on them)
  const pushing = new Map<string, Promise<unknown>>();
  // (each push that failed, by project path: its errno. It stands until Python's version of that path is pushed, Python
  // reads the path's content again, or the path is gone from the project: until then a change at or above it (a
  // removal, a move) would act on another writer's version that Python never saw, so it is refused, audit B2035)
  let pushesDone = 0;
  const pushFailed = new Map<string, { at: number; code: string }>();

  // (listGen: invalidate()'s count: a listing asked before it is answered but not kept, as it may predate what the
  // project has now)
  let listGen = 0;
  // (each folder's time, its mtime: when its names were first listed as they are now, so it moves, strictly later, when
  // a listing finds a name added or removed elsewhere or one that changed kind, as a POSIX folder's does (CPython's
  // import search keeps a folder's listing while its mtime stays, as src/compile.ts does); the names kept as a short
  // digest, not themselves)
  const dirTimes = new Map<string, { names: string; at: number }>();
  const digest = (entries: ListEntry[]) => {
    let a = 0x811c9dc5, b = 0x01000193;
    for (const n of entries.map((e) => e.name + (e.isDir ? "/" : "")).sort()) {
      for (let i = 0; i <= n.length; i++) {
        const c = i < n.length ? n.charCodeAt(i) : 0;
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
      }
    }
    return `${entries.length}:${a >>> 0}:${b >>> 0}`;
  };
  // (folders whose last listing was over the bound, and when: as a kept listing, not listed again for their time within
  // listMs or before a cell's start, its entries not kept)
  const oversized = new Map<string, number>();
  // (fresh: listed now, the cached listing kept if that fails)
  async function listing(pp: string, fresh = false): Promise<ListEntry[]> {
    const c = listings.get(pp);
    if (!fresh && c && now() - c.at < listMs) return c.entries;
    const gen = listGen;
    // (pushes finished when the listing was asked: only a failure from before then can be cleared by its answer)
    const mark = pushesDone;
    const entries = await client.list(pp);
    const names = digest(entries);
    const t = dirTimes.get(pp);
    if (t === undefined) dirTimes.set(pp, { names, at: now() });
    else if (t.names !== names) dirTimes.set(pp, { names, at: Math.max(now(), t.at + 1) });
    if (entries.length > bounds.entries) {
      oversized.set(pp, now());
      throw refuse("E2BIG", pp, `a folder of more than ${bounds.entries} entries isn't listed here`);
    }
    oversized.delete(pp);
    if (gen === listGen) listings.set(pp, { at: now(), entries });
    // (a failed push, from before this listing was asked, of a file the listing doesn't have: gone from the project,
    // nothing of another writer's left there to lose; one made there later starts clean.  A failure while the listing
    // was on its way isn't cleared by it: the listing may predate the file that made the push fail)
    for (const [k, f] of [...pushFailed]) if (f.at <= mark && parentOf(k) === pp && !entries.some((x) => x.name === k.slice(k.lastIndexOf("/") + 1))) pushFailed.delete(k);
    return entries;
  }
  // (a folder's time, from its own listing (cached for listMs): a stat never fails for it, as a POSIX folder's stat
  // needs no listing: one that can't be listed now (busy, too large, gone since its parent was listed) keeps its time)
  async function dirTime(pp: string): Promise<number> {
    const o = oversized.get(pp);
    if (o === undefined || now() - o >= listMs) await listing(pp).catch(() => {});
    return dirTimes.get(pp)?.at ?? 0;
  }
  const forget = (pp: string) => {
    listings.delete(parentOf(pp));
    listings.delete(pp);
  };

  async function stat(p: string, fresh = false): Promise<Entry | undefined> {
    const pp = proj(p);
    if (p === "/") return { kind: "folder", fid: fidOf(pp, "folder"), rev: 0, size: 0, updated: await dirTime(pp) };
    const w = pending.get(pp);
    if (w) return { kind: "file", fid: fidOf(pp, "file"), rev: w.rev, size: w.bytes.length, updated: seen.get(`${pp}\0${w.rev}`) ?? 0 };
    // (fresh: the parent listed now, not from the cache: what a change is decided on)
    const name = pp.slice(pp.lastIndexOf("/") + 1);
    let entries: ListEntry[];
    try {
      entries = await listing(parentOf(pp), fresh);
    } catch (e) {
      // (its folder gone: nothing in it is what was there, whatever is made there later)
      if (failureCode(e) === "NOT_FOUND") {
        for (const k of [...ids.keys()]) if (within(k, parentOf(pp))) ids.delete(k);
        return undefined;
      }
      throw e;
    }
    const x = entries.find((e) => e.name === name);
    // (nothing there now: a file made at its name later is another, with its own id, and so is anything made again
    // under it, as a folder)
    if (!x) {
      for (const k of [...ids.keys()]) if (within(k, pp)) ids.delete(k);
      return undefined;
    }
    if (x.isDir) return { kind: "folder", fid: fidOf(pp, "folder"), rev: 0, size: 0, updated: await dirTime(pp) };
    const rev = revOf(pp, x.version);
    return { kind: "file", fid: fidOf(pp, "file"), rev, size: x.size, updated: seen.get(`${pp}\0${rev}`) ?? 0, version: x.version };
  }

  // The checks before any change of `p` (the handler calls it first): the notebook's folder only, never a dot-path or a
  // notebook
  function mutating(p: string, what?: string) {
    if (!open || closing) throw refuse("EBADF", p, "this session has ended");
    if (!within(p, writable)) throw refuse("EACCES", p, "Python writes to the project only in the notebook's folder");
    // (the project's path too: a hidden folder as the root Python sees, say)
    if (proj(p).split("/").some((s) => s.startsWith("."))) throw refuse("EACCES", p, "a hidden path: Python doesn't change those in the project");
    // (a notebook by its name's suffix, in any case: X.IPYNB opens as one too)
    if (p.slice(p.lastIndexOf("/") + 1).toLowerCase().endsWith(".ipynb")) throw refuse("EACCES", p, "a notebook: edit it in its editor");
    const may = o.allowed ? o.allowed(p, what) : true;
    if (may !== true) throw refuse("EACCES", p, may);
  }

  // (gates: until the drafts an earlier page kept are known (all), and each one's replay has ended (by project path),
  // an operation on its path waits: Python reads and writes what the replay leaves, never the project's older file
  // under a kept draft; operations on other paths go on)
  let gateAll: Promise<unknown> | null = null;
  const gates = new Map<string, Promise<unknown>>();
  const gateOf = (p: string): Promise<unknown> | null => {
    if (gateAll) return gateAll;
    if (!gates.size) return null;
    let pp: string;
    try { pp = proj(canonPath(p)); } catch { return null; }
    return gates.get(pp) ?? null;
  };
  // (an operation's other path (a rename's destination) waits for its replay too, inside the operation's turn)
  const gatePath = async (p: string) => { const g = gates.size ? gateOf(p) : null; if (g) await g.catch(() => {}); };
  // One queue: each operation's turn, its value or its refusal answered as the shell's are
  let queue: Promise<unknown> = Promise.resolve();
  function turn<T>(p: string, fn: () => Promise<T>): Promise<{ ok: T } | { err: { code: string; message: string } }> {
    const gate = gateOf(p);
    if (gate) return gate.then(() => turn(p, fn), () => turn(p, fn));
    const next = queue.then(async () => {
      if (!open) return { err: { code: "EBADF", message: "this session has ended" } };
      try {
        return { ok: await fn() };
      } catch (e) {
        if (e instanceof ProjectRefusal) return { err: { code: e.code, message: e.message } };
        if (e instanceof Over) return { err: { code: "EFBIG", message: `${p}: more than ${e.key === "write_bytes" ? MB(bounds.fileBytes) : MB(bounds.sessionBytes)} written` } };
        const known = ERRNO[failureCode(e) ?? ""];
        if (known) return { err: { code: known[0], message: `${p}: ${known[1]}` } };
        return { err: { code: "EIO", message: `${p}: the project's files didn't answer (${String((e as Error)?.message ?? e).slice(0, 120)})` } };
      }
    });
    queue = next.catch(() => {});
    return next as any;
  }

  // A folder isn't moved or removed from Python: what is in it can't all be seen (the service lists no hidden paths), so
  // its notebooks and hidden files would go with it unchecked.  Files are; a folder, in the file browser.
  // (decided on the project as it is now (a fresh listing), after p's pending writes are pushed: a file the cache or a
  // pending write says is here may be a folder now)
  async function noFolder(p: string, what: string): Promise<Entry> {
    const e = await stat(p, true);
    if (!e) throw refuse("ENOENT", p);
    if (e.kind === "folder") throw refuse("EACCES", p, `a folder isn't ${what} from Python in the project: use the file browser`);
    return e;
  }
  // (the change, for the person's prompt, only where a grant could let it happen: a file that is there; a folder isn't
  // moved or removed from Python (noFolder), so its refusal asks nothing)
  // (looked up only once the person's permission refuses the change (`also`: its other end): an allowed change lists
  // nothing more than it did)
  async function fileWhat(p: string, what: string, also = p): Promise<string | undefined> {
    if (!o.allowed || (o.allowed(p) === true && o.allowed(also) === true)) return what;
    return (await stat(p).catch(() => undefined))?.kind === "file" ? what : undefined;
  }
  // The change itself, conditional on the version just looked up (the service checks it with the change, under the
  // path's lock): one that finds something else there is refused, said by what is there now
  async function ifStill<T>(p: string, what: string, e: Entry, change: (version?: string) => Promise<T>): Promise<T> {
    try {
      return await change(e.version);
    } catch (err) {
      if (failureCode(err) !== "CONFLICT") throw err;
      await noFolder(p, what);
      throw refuse("ECONFLICT", p, `it changed in the project just now, so it wasn't ${what}`);
    }
  }

  // One pending write pushed (one at a time, in order): the content as it is when its push starts, by compare-and-swap
  // or exclusive create.  Later writes to the same file stay pending, on the pushed SHA-256.
  // (`idle`: the idle timer's push of the write of that revision: none once a later write replaced it, while it waited
  // for its turn, a slot or a pause: the later write's own timer pushes it, pushMs after it, not as soon as a slot
  // frees.  By its revision, not the write itself: a push queued behind a held one keeps no replaced write's bytes)
  function push(pp: string, idle?: number): Promise<string | null> {
    const run = (pushing.get(pp) ?? Promise.resolve()).then(async (): Promise<string | null> => {
      // (the service asking for a pause (RATE_LIMITED): the same push again after it, the write kept pending meanwhile;
      // the first pause said, so the page can say the file is still being saved)
      let told = false;
      for (;;) {
        const w = pending.get(pp);
        if (!w || (idle !== undefined && w.rev !== idle)) return null;
        if (w.timer) timers.clear(w.timer);
        w.timer = null;
        let err: unknown;
        const slotted = await takeSlot(pp);
        // (written again while this waited for a slot: an idle push leaves it to the new write's timer; a settle's or a
        // barrier's pushes the latest)
        if (pending.get(pp) !== w) {
          if (slotted) giveSlot();
          continue;
        }
        try {
          return await pushOnce(pp, w);
        } catch (e) {
          err = e;
        } finally {
          if (slotted) giveSlot();
        }
        // (refused as changed, or as there already: if what is there now is these very bytes (this write landed once
        // and the page went before it knew, or another tab replayed the same draft), it is saved)
        const code = failureCode(err);
        const there = code === "CONFLICT" || code === "EEXIST" ? await sameBytes(pp, w.bytes) : null;
        if (there) return landed(pp, w, there);
        if (code !== "RATE_LIMITED") return pushLost(pp, w, err);
        if (!told) {
          told = true;
          o.waiting?.([w.p]);
        }
        const ms = Math.min(5000, Math.max(50, Number((err as { retryMs?: unknown })?.retryMs) || 500));
        await new Promise<void>((res) => void timers.set(res, ms));
      }
    });
    const tail = run.catch(() => {});
    pushing.set(pp, tail);
    void tail.then(() => { if (pushing.get(pp) === tail) pushing.delete(pp); });
    return run;
  }
  // (the project's file at `pp`, if it is these bytes now: its version)
  async function sameBytes(pp: string, b: Uint8Array): Promise<{ version: string; sha256: string } | null> {
    try {
      const r = await client.read(pp);
      return r.bytes.length === b.length && r.bytes.every((x, i) => x === b[i]) ? { version: r.version, sha256: r.sha256 } : null;
    } catch {
      return null;
    }
  }
  async function pushOnce(pp: string, w: Pending): Promise<null> {
    const r = w.base === null ? await client.create(pp, w.bytes) : await client.writeIfUnchanged(pp, w.bytes, w.base);
    return landed(pp, w, r);
  }
  function landed(pp: string, w: Pending, r: { version: string; sha256: string }): null {
    shas.set(`${pp}\0${revOf(pp, r.version)}`, r.sha256);
    listings.delete(parentOf(pp));
    if (pending.get(pp) === w) {
      pending.delete(pp);
      o.pending?.(pending.size);
      o.keep?.drop(pp);
      // (the revision Python holds is the pushed version's now)
      revs.get(pp)!.set(r.version, w.rev);
      shas.set(`${pp}\0${w.rev}`, r.sha256);
    } else {
      const next = pending.get(pp)!;
      next.base = r.sha256;
      // (the kept draft of the newer write now replaces this version: only if it is still this page's record, never
      // over one another tab kept at that path since)
      o.keep?.rebase(pp, next.p, next.bytes, next.base);
    }
    pushFailed.delete(pp);
    pushesDone++;
    o.wrote?.(w.p);
    return null;
  }
  // (a push the project refused for good: Python's write is lost, said in the status line)
  function pushLost(pp: string, w: Pending, e: unknown): string {
    const code = failureCode(e);
    const forGood = REFUSED_FOR_GOOD.has(code ?? "");
    // (said as kept for the next page only if this browser has its latest bytes)
    const kept = !forGood && !!o.keep?.kept(pp);
    if (pending.get(pp) === w) {
      pending.delete(pp);
      o.pending?.(pending.size);
      if (forGood) {
        o.keep?.drop(pp);
        // (a write a reload brought back, refused now: its bytes offered to the person, never lost silently)
        if (w.replayed) o.lost?.(w.p, w.bytes);
      } else o.keep?.leave(pp);
    }
    // (Python's file wasn't saved: its handles reach no other)
    ids.delete(pp);
    listings.delete(parentOf(pp));
    const why = code === "CONFLICT" || code === "EEXIST"
      ? "it changed in the project since Python read it, so Python's version wasn't saved"
      : `the project didn't take it (${ERRNO[code ?? ""]?.[1] ?? String((e as any)?.message ?? e).slice(0, 120)})${kept ? "; it is kept in this browser and saved when this project is opened here again" : ""}`;
    o.failed?.(w.p, why);
    const errno = code === "CONFLICT" || code === "EEXIST" ? "ECONFLICT" : "EIO";
    pushFailed.set(pp, { at: ++pushesDone, code: errno });
    return errno;
  }
  // Every pending write at or under project path `pp` pushed now: the errno of the first that wasn't saved, or null
  async function settleUnder(pp: string): Promise<string | null> {
    let failed: string | null = null;
    for (const k of [...pending.keys()]) if (within(k, pp)) failed = (await push(k)) ?? failed;
    return failed;
  }
  // … waiting at most waitMs: "EBUSY" when a push is still paused (its write pending, its push going on)
  async function settleWithin(pp: string): Promise<string | null> {
    let failed: string | null = null;
    const all = (async () => {
      failed = await settleUnder(pp);
      for (const [k, t] of [...pushing]) if (within(k, pp)) await t;
    })();
    if (await within_(all, waitMs)) return failed;
    // (still pending: said, so the page can say so and ask before it is left)
    const still = [...pending.entries()].filter(([k]) => within(k, pp)).map(([, w]) => w.p);
    if (still.length) o.waiting?.(still);
    return "EBUSY";
  }
  // (a change that needs p's pending writes in the project first: none saved, nothing changed; and none refused earlier
  // and still standing, whether it failed before this began or while it waited. `mark`: pushes finished when the change
  // began, so one in flight then that fails while it waits always counts, even if the file it would have made is absent)
  async function barrier(p: string, what: string, mark = pushesDone) {
    const pp = proj(p);
    // (p's own pushes go first, not after other files' in the slots; a push of p in flight as this began (a pending
    // write's own timer) is waited for too; another path's isn't)
    hurry(pp);
    let failed: string | null;
    try {
      failed = await settleWithin(pp);
    } finally {
      for (const k of [...hurried]) if (within(k, pp)) hurried.delete(k);
    }
    if (failed === "EBUSY") throw refuse("EBUSY", p, `the project asked to wait while Python's version is saved, so nothing was ${what} yet: try again`);
    if (failed) throw refuse(failed, p, `Python's version wasn't saved to the project, so nothing was ${what}`);
    for (const [k, f] of [...pushFailed]) {
      if (!within(k, pp)) continue;
      // (failed before this began, and gone from the project since: no other writer's version left there to lose)
      if (f.at <= mark && !(await stat(unproj(k), true))) {
        pushFailed.delete(k);
        continue;
      }
      const shown = unproj(k);
      throw refuse(f.code, p, f.code === "ECONFLICT"
        ? `${shown} changed in the project and Python's version wasn't saved, so nothing was ${what}: read it again in Python (or reopen it) first`
        : `Python's version of ${shown} wasn't saved to the project, so nothing was ${what}: read it again in Python (or reopen it) first`);
    }
  }

  const port = {
    live: () => open,
    turn,
    canon: canonPath,
    check: () => {},
    mutating,
    ws: () => ({ stat: (p: string, o?: { fresh?: boolean }) => stat(p, !!o?.fresh) }),
    statsRoot: true,
    // A read of p begins: what to call once Python has its content (a read that returned bytes, or the whole of an
    // empty file) and the run wasn't stopped.  Python has then seen the project's version, so a failed push of p
    // recorded before the read began no longer stands in the way of a change; one recorded after (the read was served
    // from the pending write it failed to push) still does.  Not a merge read under a write, a read past the end, a
    // zero-byte read, or a read that failed (audit B2035)
    seen(p: string) {
      const pp = proj(p), mark = pushesDone;
      return () => {
        if (o.cancelled?.()) return;
        const f = pushFailed.get(pp);
        if (f && f.at <= mark) pushFailed.delete(pp);
      };
    },
    async readCapped(p: string): Promise<{ entry: Entry; content: Uint8Array }> {
      const pp = proj(p);
      const w = pending.get(pp);
      if (w) return { entry: (await stat(p))!, content: w.bytes };
      const e = await stat(p);
      if (!e) throw refuse("ENOENT", p);
      if (e.kind === "folder") throw refuse("EISDIR", p);
      if (e.size > bounds.fileBytes) throw refuse("EFBIG", p, `a file of more than ${MB(bounds.fileBytes)} isn't read here`);
      if (used.read_bytes + e.size > bounds.sessionBytes) throw refuse("EFBIG", p, `this notebook has read ${MB(bounds.sessionBytes)} of the project's files this session`);
      const r = await client.read(pp);
      if (r.bytes.length > bounds.fileBytes) throw refuse("EFBIG", p, `a file of more than ${MB(bounds.fileBytes)} isn't read here`);
      used.read_bytes += r.bytes.length;
      const rev = revOf(pp, r.version);
      shas.set(`${pp}\0${rev}`, r.sha256);
      return { entry: { kind: "file", fid: fidOf(pp, "file"), rev, size: r.bytes.length, updated: seen.get(`${pp}\0${rev}`) ?? 0 }, content: r.bytes };
    },
    async commit(p: string, b: Uint8Array, base: { fid: string; rev: number } | null): Promise<{ fid: string; rev: number }> {
      mutating(p, "write");
      const pp = proj(p);
      if (b.length > bounds.fileBytes) throw new Over("write_bytes");
      const w = pending.get(pp);
      if (w ? base === null || base.rev !== w.rev : false) throw refuse("ECONFLICT", p);
      let baseSha: string | null;
      if (w) baseSha = w.base;
      else if (base === null) {
        if (await stat(p)) throw refuse("EEXIST", p);
        // (a new file's folder must be there, now: else the write would be accepted here and lost at its push; Python's
        // "/" is the root folder, there too unless it is the project's top: looked up in its parent's listing, fresh,
        // which isn't held to the bound on listings, as that folder is outside what Python sees (#5597))
        if (parentOf(p) !== "/") {
          const d = await stat(parentOf(p), true);
          if (!d) throw refuse("ENOENT", p);
          if (d.kind !== "folder") throw refuse("ENOTDIR", p);
        } else if (root !== "/") {
          const x = (await client.list(parentOf(root)).catch((e) => (failureCode(e) === "NOT_FOUND" ? [] : Promise.reject(e)))).find((e) => e.name === root.slice(root.lastIndexOf("/") + 1));
          if (!x) throw refuse("ENOENT", p);
          if (!x.isDir) throw refuse("ENOTDIR", p);
        }
        baseSha = null;
      } else {
        if (base.fid !== fidOf(pp, "file")) throw refuse("EBADF", p, "the file was removed");
        let sha = shas.get(`${pp}\0${base.rev}`);
        if (sha === undefined) {
          // (a revision seen in a listing but never read: its SHA-256 is read now, and must still be that revision's)
          const r = await client.read(pp);
          if (revOf(pp, r.version) !== base.rev) throw refuse("ECONFLICT", p);
          shas.set(`${pp}\0${base.rev}`, (sha = r.sha256));
        }
        baseSha = sha;
      }
      if (o.cancelled?.()) throw refuse("EIO", p, "stopped");
      // (the session's end began while this looked its file up: not accepted, as close() saves only what came before)
      if (closing) throw refuse("EBADF", p, "this session has ended");
      const grow = b.length - (w?.bytes.length ?? 0);
      if (used.written_bytes + Math.max(0, grow) > bounds.sessionBytes) throw new Over("written_bytes");
      used.ops++;
      used.written_bytes += Math.max(0, grow);
      const rev = revOf(pp, `local:${++localN}`);
      if (w?.timer) timers.clear(w.timer);
      const next: Pending = { p, bytes: b, base: baseSha, rev, timer: null };
      next.timer = timers.set(() => void push(pp, rev), pushMs);
      pending.set(pp, next);
      o.pending?.(pending.size);
      // (answered once kept in this browser: a page that goes right after Python's write loses none of it)
      const kept = o.keep?.put(pp, p, b, baseSha);
      if (kept) await within_(Promise.resolve(kept), KEEP_MS);
      if (!w) listings.delete(parentOf(pp));
      return { fid: fidOf(pp, "file"), rev };
    },
    async mkdir(p: string, recursive: boolean) {
      // (what is there first, as CPython's mkdir: FileExistsError, or nothing for makedirs, whatever may be changed; the
      // person is asked (the prompt) only for a folder a grant would let Python make)
      // (a lookup that fails: refused as before by what may be changed (PermissionError, no prompt), else its error)
      let e: Entry | undefined;
      try {
        e = await stat(p, true);
      } catch (err) {
        mutating(p);
        throw err;
      }
      if (e && (!recursive || e.kind !== "folder")) throw refuse("EEXIST", p);
      if (e) return;
      mutating(p, service.mkdir ? "mkdir" : undefined);
      // (PermissionError in Python, with these words)
      if (!service.mkdir) throw refuse("EACCES", p, "making folders in the project isn't supported yet: write into an existing folder");
      // (one folder at a time, its parents first: the service makes no parent folders)
      // (each looked up fresh: a folder deleted elsewhere since it was listed is missing, and made again only by makedirs)
      const missing: string[] = [];
      let q = p;
      for (; q !== "/"; q = parentOf(q)) {
        const d = await stat(q, true);
        if (d?.kind === "file") throw refuse("ENOTDIR", p);
        if (d) break;
        missing.unshift(q);
      }
      if (missing.length > 1 && !recursive) throw refuse("ENOENT", parentOf(p));
      for (const q of missing) {
        mutating(q, "mkdir");
        if (o.cancelled?.()) throw refuse("EIO", p, "stopped");
        await client.mkdir(proj(q));
        forget(proj(q));
      }
      used.ops++;
    },
    async rm(p: string, _recursive: boolean, empty = false) {
      mutating(p, await fileWhat(p, "unlink"));
      await barrier(p, "removed");
      const e = await noFolder(p, "removed");
      // (rmdir: a folder is never removed from Python (noFolder's EACCES), and a file at p now, one that replaced the
      // folder since the caller looked, is not a folder to remove: ENOTDIR, the file kept, never trashed)
      if (empty) throw refuse("ENOTDIR", p);
      if (o.cancelled?.()) throw refuse("EIO", p, "stopped");
      if (closing) throw refuse("EBADF", p, "this session has ended");
      await ifStill(p, "removed", e, (v) => client.trash(proj(p), v));
      used.ops++;
      forget(proj(p));
      ids.delete(proj(p));
      o.wrote?.(p);
    },
    async mv(a: string, b: string) {
      await gatePath(b);
      const what = await fileWhat(a, "rename", b);
      mutating(a, what);
      mutating(b, what);
      const mark = pushesDone;
      await barrier(a, "moved", mark);
      await barrier(b, "moved", mark);
      const e = await noFolder(a, "moved");
      if (o.cancelled?.()) throw refuse("EIO", a, "stopped");
      if (closing) throw refuse("EBADF", a, "this session has ended");
      await ifStill(a, "moved", e, (v) => client.rename(proj(a), proj(b), v));
      used.ops++;
      forget(proj(a));
      forget(proj(b));
      ids.delete(proj(a));
      ids.delete(proj(b));
      o.wrote?.(b);
    },
    flush: async (_p: string) => {},
    async list(p: string): Promise<{ name: string }[]> {
      const e = await stat(p);
      if (!e) throw refuse("ENOENT", p);
      if (e.kind !== "folder") throw refuse("ENOTDIR", p);
      const pp = proj(p);
      const names = new Set((await listing(pp)).map((x) => x.name));
      // (a file Python made that isn't pushed yet is listed too)
      for (const k of pending.keys()) if (parentOf(k) === pp) names.add(k.slice(k.lastIndexOf("/") + 1));
      // (the bound holds for what Python sees: the project's entries and its own not yet pushed)
      if (names.size > bounds.entries) throw refuse("E2BIG", pp, `a folder of more than ${bounds.entries} entries isn't listed here`);
      return [...names].sort().map((name) => ({ name }));
    },
    refuse,
    over: (key: string) => new Over(key),
    limits,
    ledger: () => ({ ops: used.ops, written_bytes: used.written_bytes }),
  };
  return Object.assign(port satisfies FilePort, {
    /** every pending write pushed (a cell's end), waiting at most waitMs: a push still paused goes on after */
    settle: () => settleWithin("/"),
    /** the session's end: no change is accepted from its start (EBADF), what is pending pushed (waiting at most waitMs;
     * a paused one goes on), then every later operation is EBADF */
    close: async () => {
      closing = true;
      await settleWithin("/");
      open = false;
    },
    /** what the project has changed since is seen: every listing read again when next needed (a cell's start) */
    invalidate: () => {
      listGen++;
      listings.clear();
      oversized.clear();
    },
    /**
     * A write a reload brought back from this browser's drafts (web/project/drafts.ts), by project path: each one checked
     * as a write now (the notebook's folder, the person's permission: one not allowed here stays kept, for the
     * notebook it belongs to) and pushed at once, by compare-and-swap against the version it replaced or as a new
     * file, resolved when that push ends (landed or refused). One the project refuses is said, and its bytes offered
     * (lost). True if it was taken here.
     */
    async replay(d: { path: string; p: string; bytes: Uint8Array; base: string | null }): Promise<boolean> {
      const pp = canonPath(d.path);
      if (pending.has(pp)) return false;
      const pyPath = root === "/" ? pp : pp === root ? "/" : pp.startsWith(root + "/") ? pp.slice(root.length) : null;
      if (pyPath === null) return false;
      try {
        mutating(pyPath);
      } catch {
        return false;
      }
      if (d.bytes.length > bounds.fileBytes) return false;
      const rev = revOf(pp, `local:${++localN}`);
      pending.set(pp, { p: pyPath, bytes: d.bytes, base: d.base, rev, timer: null, replayed: true });
      o.pending?.(pending.size);
      await push(pp);
      return true;
    },
    /** every operation waits for `until` (the kept drafts listed); then those on project path `pp` for `gate(pp, …)`'s */
    gateAll(until: Promise<unknown>) {
      const g = (gateAll = until.then(() => {}, () => {}).then(() => { if (gateAll === g) gateAll = null; }));
    },
    gate(pp: string, until: Promise<unknown>) {
      const k = canonPath(pp);
      const g = until.then(() => {}, () => {}).then(() => { if (gates.get(k) === g) gates.delete(k); });
      gates.set(k, g);
    },
    /** whether a write to project path `pp` is pending here */
    isPending: (pp: string) => pending.has(canonPath(pp)),
    /** (tests) how many writes are pending */
    pendingCount: () => pending.size,
    /** what this session has read and written, in bytes */
    usage: () => ({ ...used }),
  });
}
