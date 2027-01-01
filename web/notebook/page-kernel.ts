// The interpreter of a notebook of the Agents page: Python in the sealed frame (runner-worker.js: no network, none of the
// page's storage), this browser's files given to it and its changes to them asked about and kept, as the notebook page has
// it (index.html makeKernel, the original of what is here; design/runner.md, the confinement design). In
// sagebrush-notebook.js, loaded with the first notebook.
import { WorkerKernel } from "./worker-kernel.js";
import { RunnerWorker } from "./runner-worker.js";
import { RUNNER_BROWSER } from "./runner-browser.js";
import { createPermissions, canonicalScope } from "./permissions.js";
import { covers, EPOCH_MAX, meetTrees, sameTrees, stateOf } from "./confine.js";
import type { PageKernel } from "./types";
import { normPath, parentOf, TRASH, within } from "../workspace/paths.ts";
import { filesBound } from "../workspace/signed-in.ts";
import { forget, linesOf, missed, SavingNote, type Missed } from "./saving-mark.ts";

type Tree = string[];
/** A file as it is in the workspace: which, and its revision. */
type Made = { fid?: string; rev?: number };
/** What this needs of the workspace (workspace/api.ts). */
type Files = {
  others: boolean;
  /** the account whose files they are, where it's known by them */
  filesOf: string | null;
  /** which workspace it is */
  identity: { workspace: string };
  limits: { maxFileBytes: number };
  dataFiles(folders?: string[]): Promise<[string, Uint8Array][]>;
  readDataFiles(entries: any[]): Promise<[string, Uint8Array][]>;
  list(p: string, o?: { recursive?: boolean }): Promise<any[]>;
  stat(p: string): Promise<any>;
  read(p: string): Promise<any>;
  pathOf(kind: "notebook", ref: string): Promise<string | undefined>;
  putFile(p: string, bytes: Uint8Array, o: object): Promise<Made>;
  create(p: string, o: object): Promise<Made>;
  write(p: string, bytes: Uint8Array, o: object): Promise<{ entry: Made }>;
  mkdir(p: string, o: object): Promise<unknown>;
  rename(from: string, to: string, o: object): Promise<unknown>;
  remove(p: string, expect: object | undefined, signal: undefined, o: object): Promise<any>;
  emptyTrash(paths: string[], only: any[]): Promise<unknown>;
  watch(f: (c: any) => void): () => void;
  /** once no large folder's move is being applied (`stuck`: it can't be) */
  rewriteSettled?(ms?: number): Promise<{ stuck?: unknown } | undefined>;
};

export type PageKernelOptions = {
  /** the site's address, where the interpreter's files are */
  site: string;
  /** the interpreter's name */
  name?: string;
  /** this browser's files, and the notebook's id there; no id: the Console, where only the person writes code, so it reads
   *  and changes them as they do */
  files?: { ws: Files; ref: string | null } | null;
  /** its name, as the questions say it */
  title(): string;
  /** whether it's in view: only then the person is asked anything about it */
  shown(): boolean;
  say(text: string): void;
  /** the files that a cell wrote and that aren't saved, a line for each reason; none (any more): no line. `read`: some
   *  are of an earlier opening, said till the person has read them */
  unsaved?(cell: string, lines: string[], read?: () => void): void;
  /** the same of an earlier opening, and of no cell that is here */
  missing?(lines: string[], read: () => void): void;
  /** whether what its code did to this browser's files is still being saved: as that begins, and as it ends */
  saving?(on: boolean): void;
  /** files changed that its cells may have read (its own changes too are said to the others only) */
  changed?(paths: string[]): void;
  /** the notebook's component, for its package set (its metadata) */
  comp?(): any;
};

const tests = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(globalThis.location?.hostname ?? "");
const RUNNER = !(tests && new URLSearchParams(location.search).get("runner") === "0") && globalThis.crossOriginIsolated === true && RUNNER_BROWSER;
// (set once the sealed frame didn't start here: what comes after doesn't wait for one again)
let gaveUp = false;
// (without a network it can't be had: once there is one, it's tried again)
if (typeof addEventListener === "function") addEventListener("online", () => { gaveUp = false; });
/** What the notebooks of this page may change and read: the record the notebook page has too. */
let record: ReturnType<typeof createPermissions> | null = null;
const perms = () => (record ??= watched(createPermissions()));
const SCRATCH = /^\/(tmp|\$pyjs)(\/|$)/;
const RESTARTED = "\nThis notebook's permissions changed, so its interpreter was restarted; variables are gone.\n";
const ROTATED = "\nRestarted so the new permission applies (variables are gone).\n";
const RENAME_MAX = 10_000, QUEUE_MAX = 256 * 2 ** 20, CHANGES_MAX = 10_000, BUSY_MS = 600_000;
/** A path as an interpreter must name it: a grant's canonical form, and the workspace's own; not "/". */
const canon = (p: unknown): p is string => { try { return typeof p === "string" && p !== "/" && canonicalScope("write", p) === p && normPath(p) === p; } catch { return false; } };
const isBytes = (d: unknown): d is Uint8Array | null => d === null || d instanceof Uint8Array;

// ---- the notebooks open here, and a change of what one may do
type Live = { ref: string; policyChanged(): void };
const live = new Set<Live>();
// (each notebook's count of such changes: an answer given to a question asked before one answers nothing)
const revs = new Map<string, number>();
const revOf = (ref: string) => revs.get(ref) ?? 0;
function permsChanged(ref: string) {
  revs.set(ref, revOf(ref) + 1);
  for (const l of [...live]) if (l.ref === ref) l.policyChanged();
  if (asked?.ref === ref) asked.close();
}
function watched(p: ReturnType<typeof createPermissions>) {
  p.onChange(permsChanged);
  // (a choice made in another tab)
  addEventListener("storage", (e) => { if (e.key === null || e.key === "sagebrush-grants") for (const ref of new Set([...live].map((l) => l.ref))) permsChanged(ref); });
  return p;
}

// ---- the questions: one at a time, in the middle of the page
type Asked = { ref: string; kernel: object; close(): void };
let asked: Asked | null = null, askCount = 0;
/** How long a question is there before a press answers it: one meant for what was under it doesn't. */
const ARM_MS = 500;
/**
 * Ask: a press of one of `buttons` runs its `run`, once; closed in any other way, `none`. Only a real press, begun after
 * the question was there for a moment, counts, and only if `still()` holds (the same interpreter, the permissions as they
 * were).
 */
function question(o: { ref: string; kernel: object; text: string; note?: string; buttons: { label: string; primary?: boolean; run(): void }[]; still(): boolean; none(): void }): boolean {
  if (asked) return false;
  const d = document.createElement("dialog"), p = document.createElement("p"), row = document.createElement("div");
  d.className = "nb-ask nb-files-ask";
  d.tabIndex = -1;
  p.id = `nb-files-ask-${++askCount}`;
  p.textContent = o.text;
  d.setAttribute("aria-labelledby", p.id);
  row.className = "row";
  d.append(p);
  if (o.note) { const n = document.createElement("p"); n.className = "muted"; n.textContent = o.note; d.append(n); }
  d.append(row);
  const armed = performance.now() + ARM_MS;
  let over = false, pressed: HTMLElement | null = null, lifted = false;
  const end = (f: () => void) => {
    if (over) return;
    over = true;
    if (asked === me) asked = null;
    stop.abort();
    d.close();
    d.remove();
    f();
  };
  const stop = new AbortController(), signal = stop.signal;
  const me: Asked = (asked = { ref: o.ref, kernel: o.kernel, close: () => end(o.none) });
  for (const x of o.buttons) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = x.label;
    if (x.primary) b.className = "primary";
    const press = () => { lifted = false; if (performance.now() >= armed) pressed = b; }, release = () => { if (pressed === b) pressed = null; };
    b.addEventListener("pointerdown", (e) => { if (e.isTrusted) press(); });
    b.addEventListener("keydown", (e) => { if (e.isTrusted && !e.repeat && (e.key === "Enter" || e.key === " ")) press(); });
    // (a finger leaves the button as it's lifted, before the click comes, and one that moved off it is lifted there still)
    b.addEventListener("pointerup", (e) => { const r = b.getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) lifted = true; else release(); });
    b.addEventListener("pointerleave", () => { if (!lifted) release(); });
    for (const t of ["pointercancel", "blur"]) b.addEventListener(t, release);
    b.addEventListener("click", (e) => {
      if (!e.isTrusted || pressed !== b) return;
      pressed = null;
      end(o.still() ? x.run : o.none);
    });
    row.append(b);
  }
  d.addEventListener("cancel", (e) => { e.preventDefault(); me.close(); });
  d.addEventListener("close", () => me.close());
  addEventListener("blur", () => { pressed = null; }, { signal });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pressed = null; }, { signal });
  document.body.append(d);
  d.showModal();
  // (the dialog has the focus, not a button: an Enter meant for the cell answers nothing)
  d.focus();
  return true;
}
const short = (t: string) => (t.length > 120 ? "…" + t.slice(-119) : t);
const where = (folder: string) => (folder === "/" ? "this browser's files" : `${folder} in this browser's files`);
const DOING: Record<string, [string, string]> = {
  write: ["save", "save it"], append: ["save", "save it"], open: ["save", "save it"],
  mkdir: ["create the folder", "create it"], unlink: ["delete", "delete it"], rmdir: ["delete the folder", "delete it"],
  rename: ["move or rename", "make the change"],
};
const fileOf = (p: string) => p.slice(p.lastIndexOf("/") + 1), folderOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

// ---- this browser's files, for all interpreters open here
type Interp = { post(m: object): void; /** what of the files it has, as it is running now */ has(): Has; sees(path: string): boolean; changed(paths: string[]): void; /** another changed what is there, or below */ touched(path: string): void; /** whether what its code did waits to be saved, or is being saved */ saving?(on: boolean): void };
type Change = { path: string; data: Uint8Array | null };
/** What an interpreter's code did: files written (or, no bytes, deleted), a file or folder renamed (`dirs`: a folder's, it and
 *  those below it, from its own path on), a folder made or removed. */
type Did = { changes: Change[]; rename?: { from: string; to: string; dirs: string[] }; folder?: { path: string; present: boolean } };
/** What of the files an interpreter has: all of them, else what is below `given` and what its code made, as long as
 *  nobody else has changed it (`made`: the file as its last write left it); never what is in
 *  `lacks` (a rename that wasn't kept: it's there still, and Python has it no more). */
type Has = { all: boolean; given: Tree; made: Map<string, Made>; lacks: Set<string> };
/** What a cell's code has done at a path since the cell began. `theirs`: a file was there then, or another has changed it
 *  since; else it's the cell's own (another notebook may have been shown it), one it makes for itself: of its rounds, made and deleted, only the last is
 *  in Trash (`trash`: that one). `gone`: its last change there leaves no file. */
type Touched = { theirs: boolean; gone: boolean; trash?: any };
type Queued = Did & { bytes: number; /** of a file: what its cell has done there, as it was then */ cell?: Touched; /** …nobody had the file then but that cell's code */ alone?: boolean; /** of a deletion: the write right before it (`at`), its own */ before?: number; /** of a write: no file was there */ anew?: boolean; /** its Python's own number for it */ told?: number; /** which of all changes it is; `n`: the same, once begun or failed */ at: number; n?: number; /** of a rename: the files that are kept */ kept?: Set<string>; /** what its Python had been given and hadn't read yet as its code did this */ crossed?: Map<string, Sent>; has: Has; may(): boolean; from: Interp; /** whether it may read there, or below, now */ reach(path: string): boolean; refused(): void; unread(path: string, move: boolean): void; say(t: string): void; /** a file it wrote isn't saved, and why */ unsaved?(path: string, why: string): void; /** one that only its Python has goes by another name */ moved?(from: string, to: string): void; /** it's done with: which files are saved */ over?(kept?: Set<string>): void; /** where it is noted till it is saved, and the cell it is of */ note?: SavingNote; run?: string };
/** A file's contents on their way to a Python, which reads them once its code pauses; `theirs`: changed by another; `after`:
 *  the last of its code's changes heard of by then: with a later one at that path, it passes these over (web/worker.ts). */
type Sent = { n: number; /** the first of others' changes there that it hasn't read */ first?: number; theirs: boolean; data: Uint8Array | null; /** renamed to that, if so */ to?: string; after: number };
class NotAdmitted extends Error {}
/** A file is there that the interpreter was never given, or not as it is now: not written over, nor deleted. */
class Unread extends Error { constructor(readonly path: string, readonly move = false, why = move ? "there is a file in it that this notebook can't read" : "a file is there already that this notebook can't read") { super(why); } }
const CHANGED = "the file there isn't the one this notebook has", LATE = "its contents haven't come from Cloud yet";
/** One change being kept: `begun`, once its first part is. */
/** (`code`: what is written is the code's: Entry.code) */
type Op = { admit(): void; collect: number[]; begun: boolean; code: true };
/** What a folder's rename gives its own interpreter: `had`, the files as that one has them; `dirs`, its folders; `other`, what
 *  of `had` it was given anew; `only`, what only its Python has, which nothing there takes the place of. */
type By = { k: Interp; had: Map<string, Uint8Array | null>; dirs: Set<string>; other: string[]; only: Map<string, number>; crossed?: Map<string, Sent> };
const equal = (a: Uint8Array | null | undefined, b: Uint8Array | null) => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));
const told = (h: Has, p: string) => !h.lacks.has(p) && (h.all || h.given.some((t) => covers(t, p)));
const same = (m: Made | undefined, e: any) => !!m && !!e && !e.remote && m.fid === e.fid && (m.rev ?? 0) === (e.rev ?? 0);
/** Whether it has the file at `p`, which is `e` there now. */
const has = (h: Has, p: string, e: any) => told(h, p) || (!h.lacks.has(p) && same(h.made.get(p), e));
/** Whether a change that waits is of what is at `p`. */
const touches = (q: Did, p: string) => q.changes.some((c) => c.path === p) || (!!q.rename && (within(p, q.rename.from) || within(p, q.rename.to))) || (!!q.folder && within(p, q.folder.path));
/** The names that a rename or a folder's change is of, with all below them. */
const names = (d: Did) => (d.rename ? [d.rename.from, d.rename.to] : d.folder ? [d.folder.path] : []);
/** Whether `f` says so of `p`, or of a folder it is in. */
const upTo = (p: string, f: (p: string) => boolean): boolean => { for (; ; p = parentOf(p)) { if (f(p)) return true; if (p === "/") return false; } };
const nameIt = (d: Did) => d.rename?.from ?? d.folder?.path ?? d.changes[0].path;
/**
 * The files as the interpreters have them: what changes in the workspace (this page's, another tab's, sync's) is given to
 * each, and what one's code changes is kept there, one after the other, then given to the others.
 */
class Shared {
  readonly interps = new Set<Interp>();
  private readonly known = new Set<string>();
  private readonly folders = new Set<string>();
  private readonly own = new Map<number[], Interp>();
  private queue = new Map<number, Queued>();
  /** Of each path, the last change that waits: none once another has changed the file after it, or its Python has read of
   *  such a change, or since the last rename or folder's change. */
  private latest = new Map<string, Queued>();
  /** Written and deleted again before it could be saved, and let go for want of room: said, once for each. */
  private readonly dropped = new Set<string>();
  private bytes = 0;
  /** The paths that the waiting changes are of: how many, and which cells' (each one's Python, and how many). Those of renames
   *  and folders' changes, which are of all below too: how many, by their names. */
  private readonly waiting = new Map<string, { n: number; cells: Map<Touched, { has: Has; n: number }> }>();
  private readonly moves = new Map<string, number>();
  /** With more changes waiting than this, room is made. */
  private many = CHANGES_MAX;
  /** What each interpreter's code has done in the cell it runs, by path. */
  private readonly cells = new WeakMap<Has, Map<string, Touched>>();
  private draining: Promise<void> | null = null;
  private pending = new Map<string, { remove?: boolean; to?: string; dir?: boolean; skip?: Set<string>; by?: By }>();
  private updating = false;
  private updated: Promise<void> = Promise.resolve();
  /** What only an interpreter's own Python has, its last save not made: the paths, each with the change that was to keep it. */
  private readonly unkept = new WeakMap<Has, Map<string, number>>();
  /** What each interpreter has been given and hasn't said that it read. */
  private readonly unread = new WeakMap<Has, Map<string, Sent>>();
  /** Which have been asked to say what they've read. */
  private readonly asked = new WeakSet<Has>();
  private count = 0;
  /** The last of its code's changes that each has told of, as its worker counts them. */
  private readonly last = new WeakMap<Has, number>();
  /** The change that is being kept. */
  private now: Queued | null = null;
  /** While changes wait to be saved, the page asks before it goes. (The listener is there only then: a page that has one is left more slowly.) */
  private readonly asks = (e: Event) => { e.preventDefault(); (e as BeforeUnloadEvent).returnValue = ""; };
  private saving(on: boolean) { (on ? globalThis.addEventListener : globalThis.removeEventListener)?.("beforeunload", this.asks); if (on) Shared.busy.add(this); else Shared.busy.delete(this); }
  /** Those with changes that wait. */
  static readonly busy = new Set<Shared>();
  constructor(private readonly ws: Files) { ws.watch((c) => this.watch(c)); }
  /** Given to an interpreter as it starts: every file it sees. */
  async all(sees: (p: string) => boolean): Promise<{ files: [string, Uint8Array][]; folders: string[] }> {
    const folders: string[] = [], files = await this.ws.dataFiles(folders);
    for (const p of folders) this.folders.add(p);
    for (const [p] of files) this.known.add(p);
    return { files: files.filter(([p]) => sees(p)), folders: folders.filter(sees) };
  }
  private unkeptOf(h: Has) { return this.unkept.get(h) ?? this.unkept.set(h, new Map()).get(h)!; }
  /** `q` is to be kept now, or won't be: till it is, only its Python has what it wrote. What it renames goes on under the new
   *  name as it was: only there, or not. */
  private begin(q: Queued) {
    if (q.n) return;
    const n = (q.n = q.at), u = this.unkeptOf(q.has), was = (p: string) => (u.get(p) ?? Infinity) <= n;
    if (q.rename) {
      const { from, to } = q.rename;
      for (const c of q.changes) if (c.data !== null) { const old = from + c.path.slice(to.length); if (was(old)) { u.set(c.path, Math.max(n, u.get(c.path) ?? 0)); q.moved?.(old, c.path); } }
    } else for (const c of q.changes) if (c.data !== null) u.set(c.path, Math.max(n, u.get(c.path) ?? 0));
    for (const c of q.changes) if (c.data === null && was(c.path)) u.delete(c.path);
  }
  /** An interpreter is given a file as it is there: no longer one that only its Python has. */
  private hand(k: Interp, path: string, data: Uint8Array | null, theirs = true, to?: string) { this.unkept.get(k.has())?.delete(path); this.send(k, path, data, theirs, to); }
  private send(k: Interp, path: string, data: Uint8Array | null, theirs: boolean, to?: string) {
    const h = k.has(), u = this.unread.get(h) ?? this.unread.set(h, new Map()).get(h)!, n = ++this.count, first = u.get(path)?.first ?? (theirs ? n : undefined), x: Sent = { n, first, theirs, data, to, after: this.heard(h) };
    u.set(path, x);
    // (and what its code did there already is still to be kept)
    if (theirs) {
      if (this.latest.get(path)?.from === k) this.latest.delete(path);
      for (const q of [this.now, ...this.queue.values()]) if (q?.from === k) (q.crossed ??= new Map()).set(path, x);
    }
    k.post({ fsPut: path, data, after: x.after });
    // (it answers in turn: what its code did before that, it did without having read this)
    if (!this.asked.has(h)) { this.asked.add(h); queueMicrotask(() => { this.asked.delete(h); this.receipt(k, h); }); }
  }
  /** The last change that `h`'s code has told of; `n`: this one now. */
  heard(h: Has, n?: unknown): number { if (typeof n === "number") this.last.set(h, n); return this.last.get(h) ?? 0; }
  /** Whether what was on its way to `q`'s Python, as that made its change at `path`, took it from there again. */
  private over(q: Pick<Queued, "crossed" | "told">, path: string) { const x = q.crossed?.get(path); return !!x && x.after >= (q.told ?? 0); }
  private receipt(k: Interp, h: Has) { if (k.has() === h) k.post({ files: [], given: `read ${this.count}` }); }
  /** An interpreter's answer: it has read all that it was given till then. */
  read(k: Interp, given: unknown) {
    const n = typeof given === "string" && given.startsWith("read ") ? Number(given.slice(5)) : NaN, h = k.has(), u = this.unread.get(h);
    if (!(n <= this.count)) return;
    for (const [p, x] of u ?? []) {
      // (what its code writes from now on, it writes having read that: what it wrote before stays as it was)
      if (x.first !== undefined && x.first <= n) { x.first = n + 1; if (this.latest.get(p)?.has === h) this.latest.delete(p); }
      if (x.n <= n) u!.delete(p);
    }
  }
  /** Whether `path`, as `h`'s code last wrote it, is nowhere but in its Python. */
  only(h: Has, path: string) { return !!this.unkept.get(h)?.has(path); }
  /** `path` is kept as `q` has it. */
  private made(q: Queued, path: string) { const u = this.unkeptOf(q.has); if ((u.get(path) ?? Infinity) <= q.n!) u.delete(path); }
  /** A cell of `h`'s has ended: what is there now was there before the next one. */
  ended(h: Has) { this.cells.delete(h); }
  /** What `h`'s cell has done at `path`, from its first change there on. */
  private touchedBy(h: Has, path: string): Touched {
    const c = this.cells.get(h) ?? this.cells.set(h, new Map()).get(h)!, is = c.get(path);
    if (is) return is;
    // (its own deletion of an earlier cell's still waits: no file is there, as its code has it)
    const l = this.latest.get(path) ?? (this.waiting.has(path) ? null : this.now), changing = !!this.unread.get(h)?.has(path) || upTo(path, (p) => this.pending.has(p));
    const gone = !changing && l?.has === h && !l.rename && !l.folder && l.changes[0].path === path && l.changes[0].data === null && !l.crossed?.has(path);
    const some = !gone && (changing || this.known.has(path) || this.waiting.has(path) || upTo(path, (p) => this.moves.has(p)) || (!!this.now && touches(this.now, path)));
    const t: Touched = { theirs: some, gone: !some };
    c.set(path, t);
    return t;
  }
  /** What is at `path`, or below, is no cell's own any more, but for `but`'s. */
  private notAlone(path: string, but?: Has, below = true) {
    for (const k of this.interps) {
      const h = k.has(), c = h === but ? undefined : this.cells.get(h), at = c?.get(path);
      if (at) at.theirs = true;
      if (c && below) for (const [p, t] of c) if (within(p, path)) t.theirs = true;
    }
    // (nor what a cell that has ended did there, still waiting)
    const { now } = this;
    if (now?.cell && now.has !== but && (below ? within(now.changes[0].path, path) : now.changes[0].path === path)) now.cell.theirs = true;
    for (const w of below ? [...this.waiting].filter(([p]) => within(p, path)).map(([, w]) => w) : [this.waiting.get(path)]) for (const [t, { has }] of w?.cells ?? []) if (has !== but) t.theirs = true;
  }
  private enqueue(q: Queued) {
    this.queue.set(q.at, q);
    this.bytes += q.bytes;
    this.index(q, 1);
  }
  private dequeue(q: Queued) {
    if (!this.queue.delete(q.at)) return;
    this.bytes -= q.bytes;
    this.index(q, -1);
  }
  private index(q: Queued, d: 1 | -1) {
    for (const p of names(q)) { const n = (this.moves.get(p) ?? 0) + d; if (n) this.moves.set(p, n); else this.moves.delete(p); }
    for (const { path } of q.changes) {
      const w = this.waiting.get(path) ?? this.waiting.set(path, { n: 0, cells: new Map() }).get(path)!, c = q.cell && (w.cells.get(q.cell) ?? { has: q.has, n: 0 });
      if (!(w.n += d)) this.waiting.delete(path);
      if (c) { if ((c.n += d)) w.cells.set(q.cell!, c); else w.cells.delete(q.cell!); }
    }
  }
  /** What `from`'s code did, to be kept: after all it did before. */
  keep(did: Did, o: Pick<Queued, "has" | "may" | "from" | "reach" | "refused" | "unread" | "say" | "unsaved" | "moved" | "over" | "note" | "run">) {
    const n = did.changes.reduce((t, c) => t + (c.data?.length ?? 0), 0), file = !did.rename && !did.folder, { path, data } = did.changes[0] ?? { path: "", data: null };
    const cell = file ? this.touchedBy(o.has, path) : undefined;
    const q: Queued = { ...did, bytes: n, cell, alone: !!cell && !cell.theirs, at: ++this.count, told: this.heard(o.has), ...o }, unread = this.unread.get(q.has);
    if (unread?.size) q.crossed = new Map(unread);
    // (what a rename or a folder's change moves is what was there: nothing after it takes the place of what waits before it)
    if (!file) this.latest.clear();
    if (did.rename) {
      const { from, to } = did.rename, whole = did.rename.dirs.length > 0;
      for (const p of [from, to]) this.notAlone(p, o.has, whole);
      // (its own: what was at the old name isn't there any more, and what comes to the new one was made elsewhere. A file that
      //  was there before the cell, and is moved away by it, was not its own)
      if (!whole) { this.touchedBy(o.has, from).gone = true; this.touchedBy(o.has, to).theirs = true; }
      else for (const [x, t] of this.cells.get(o.has) ?? []) if (within(x, from) || within(x, to)) t.theirs = true;
    }
    // (one that waits is replaced only by a later write of the same Python to the same file, if nobody else's change of it came
    //  between them. All else is kept in turn, as it would be had nothing kept it waiting: a deletion comes after what was
    //  written, so that is in Trash; the file made again after that is a new one; and what each of two wrote is there)
    const l = file ? this.latest.get(path) : undefined, own = l && l.has === q.has && l.from === q.from ? l : undefined;
    const gone = !!cell?.gone;
    if (cell) {
      if (data === null && own?.changes[0].data) q.before = own.at;
      cell.gone = data === null;
      this.notAlone(path, o.has, false);
    }
    // (but of a file the cell makes and deletes over and over for itself, only the last round is kept)
    const again = own?.changes[0].data === null, first = own?.before !== undefined ? this.queue.get(own.before) : undefined;
    const over = data === null || !own ? [] : !again ? [own] : own.alone && q.alone && own.cell === cell ? [own, ...(first ? [first] : [])] : [];
    // (what takes the place of a write that made the file makes it; of a deletion alone, what was written before it is there)
    q.anew = data !== null && (!over.length ? gone : again ? !!first?.anew : !!own!.anew);
    q.note?.wait(q, q.run ?? null);
    const more = n - over.reduce((t, x) => t + x.bytes, 0);
    if (this.bytes + more > QUEUE_MAX && !this.room(this.bytes + more - QUEUE_MAX, over)) { q.note?.done(q, false); return this.failed(q, new Error("too much is waiting to be saved")); }
    for (const x of over) this.dequeue(x);
    this.enqueue(q);
    q.from.saving?.(true);
    if (file) this.latest.set(path, q);
    if (this.queue.size > this.many) this.fewer();
    this.draining ??= this.drain();
  }
  /** Room made for `need` bytes, if there can be: what waits and its own code has deleted since goes, the oldest first, and
   *  that is said. */
  private room(need: number, but: Queued[]): boolean {
    const go: Queued[] = [];
    for (const q of this.queue.values()) {
      if (need <= 0) break;
      const w = q.before === undefined ? undefined : this.queue.get(q.before);
      if (!w?.bytes || but.includes(w)) continue;
      go.push(w);
      need -= w.bytes;
    }
    if (need > 0) return false;
    for (const w of go) { this.dequeue(w); this.lost(w); }
    return true;
  }
  /** Too many wait: of the files that a cell makes and deletes over and over for itself, the oldest rounds go, never the last. */
  private fewer() {
    const later = new Set<Touched>(), go: Queued[] = [];
    for (const q of [...this.queue.values()].reverse()) {
      const w = q.alone && q.before !== undefined ? this.queue.get(q.before) : undefined;
      if (!w?.anew || !w.alone) continue;
      if (later.has(q.cell!)) go.push(w, q);
      later.add(q.cell!);
    }
    for (let n = this.queue.size - CHANGES_MAX / 2; n > 0 && go.length; n -= 2) { const q = go.pop()!, w = go.pop()!; this.dequeue(w); this.dequeue(q); this.lost(w); }
    // (looked at again only once there are many more)
    this.many = Math.max(CHANGES_MAX, this.queue.size * 1.5);
  }
  private lost(q: Queued) {
    const { path } = q.changes[0];
    if (!this.dropped.has(path)) { this.dropped.add(path); q.say(`${path} was written and deleted again faster than it can be saved: not all of what was in it is in Trash`); }
  }
  /** Not kept: said, and what a rename left where it was is no longer Python's to write over. */
  failed(q: Omit<Queued, "at"> & { at?: number }, e: unknown) {
    this.begin(Object.assign(q, { at: q.at ?? ++this.count }));
    if (q.cell) q.cell.theirs = true;
    if (q.rename) {
      const u = this.unkeptOf(q.has);
      // (of a rename that wasn't kept, what is not under the new name is only in Python there)
      for (const c of q.changes) if (c.data === null) q.has.lacks.add(c.path); else if (!q.kept?.has(c.path)) u.set(c.path, Math.max(q.n!, u.get(c.path) ?? 0));
    }
    // (what was on its way there took it out of Python: given back)
    if (q.crossed) for (const c of q.changes) if (c.data !== null && this.over(q, c.path) && !q.kept?.has(c.path) && !this.waits(q.from, c.path)) this.send(q.from, c.path, c.data, false);
    const why = String((e as Error)?.message ?? e).slice(0, 200).replace(/\.$/, ""), at = nameIt(q);
    for (const c of q.changes) if (c.data !== null && !q.kept?.has(c.path)) q.unsaved?.(c.path, e instanceof NotAdmitted ? "this notebook isn't allowed to change files there" : why);
    q.over?.(q.kept);
    if (e instanceof NotAdmitted) return q.refused();
    if (e instanceof Unread) q.has.made.delete(e.path);
    if (e instanceof Unread) q.unread(e.path, e.move); // (asked about, where it can be, and said)
    q.say(q.rename ? `${at} isn't renamed in this browser: ${why}. It's still there as it was${q.has.all ? ": restart Python to see it" : ""}`
      : q.folder ? `${at} isn't ${q.folder.present ? "made" : "deleted"} in this browser: ${why}`
      : q.changes[0].data === null ? `${at} isn't deleted in this browser: ${why}` : `${at} isn't saved in this browser: ${why}. It's only in Python's memory: gone when Python stops or the page is loaded again`);
  }
  /** Once nothing waits to be kept. */
  async settled() { while (this.draining) await this.draining; }
  private async drain() {
    this.saving(true);
    try {
      while (this.queue.size) {
        const q = this.queue.values().next().value!;
        this.dequeue(q);
        for (const c of q.changes) if (this.latest.get(c.path) === q) this.latest.delete(c.path);
        const collect: number[] = [];
        this.own.set(collect, q.from);
        // (asked again as it's kept, holding the workspace's lock, at its first change; from then on the rest of a rename follows)
        const o: Op = { collect, code: true, begun: false, admit() { if (!o.begun && !q.may()) throw new NotAdmitted("not allowed"); o.begun = true; } };
        this.begin(this.now = q);
        let saved = false;
        try {
          if (!q.may()) throw new NotAdmitted("not allowed");
          if (q.rename) await this.rename(q, q.rename, o);
          else if (!q.folder) await this.file(q, q.changes[0], o);
          else if (q.folder.present) { const { path } = q.folder; await this.free(o, () => this.ws.mkdir(path, o)); this.tellDir(q, q.folder.path, true); }
          else if (await this.emptied(q.folder.path, o)) this.tellDir(q, q.folder.path, false);
          else {
            q.from.post({ fsDir: q.folder.path, present: true });
            throw new Error("there is something in it that Python doesn't see, such as a notebook");
          }
          q.over?.(q.kept);
          saved = true;
        } catch (e) { this.failed(q, e); } finally { this.own.delete(collect); this.now = null; q.note?.done(q, saved); }
        // (what else of it waits is most often the next)
        let more = false;
        for (const x of this.queue.values()) if ((more = x.from === q.from)) break;
        if (!more) q.from.saving?.(false);
      }
    } finally { this.draining = null; this.dropped.clear(); this.many = CHANGES_MAX; this.saving(false); }
  }
  /** `f`; where the workspace says `busy`, a large folder's move being applied there, once that is done. */
  private async free<T>(o: Op, f: () => Promise<T>): Promise<T> {
    for (const end = Date.now() + BUSY_MS; ; ) {
      const { begun } = o;
      try { return await f(); } catch (e) {
        if ((e as { code?: string })?.code !== "busy" || Date.now() > end) throw e;
        // (not kept yet: whether it may be is asked again)
        o.begun = begun;
        if ((await this.ws.rewriteSettled?.(end - Date.now()))?.stuck) throw e;
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }
  /** Written there, whether another makes or deletes it in that moment. */
  private async putAnyway(path: string, data: Uint8Array, o: Op) {
    const { begun } = o;
    // (each try asks again whether it may)
    for (let n = 4; ; n--) try { o.begun = begun; return await this.ws.putFile(path, data, { keepEmpty: false, ...o }); } catch (e) { if (!n || !["missing", "exists"].includes((e as { code?: string })?.code ?? "") || !["file", undefined].includes((await this.ws.stat(path))?.kind)) throw e; }
  }
  /** One file written or deleted. One that Python doesn't have, or not as it is now, is neither: the others hear only of
   *  what was done. */
  private async file(q: Queued, c: Change, o: Op) {
    const { ws } = this, h = q.has, { path, data } = c, e = await ws.stat(path), known = this.known.has(path);
    let anew = !e && known;
    const went = this.pending.get(path)?.to;
    // (one of which only the name is here, its contents still to come, is nobody's yet)
    const late = e?.kind === "file" && !!e.remote, all = !late && told(h, path), ours = !late && has(h, path, e);
    // (its own by the revision it made: asked again under the workspace's lock)
    const since = (err: any) => { throw err?.code === "conflict" || err?.code === "exists" || err?.code === "missing" ? new Unread(path) : err; };
    if (data === null) {
      // (a notebook of that name isn't a file of Python's; what a rename leaves there is another's)
      if (e && e.kind !== "file") { if (q.rename) return; throw new Error(`there is a ${e.kind} of that name`); }
      if (e && !ours) throw new Unread(path, false, late ? LATE : CHANGED);
      const was = h.made.get(path), put = e && await this.free(o, () => ws.remove(path, all ? undefined : e, undefined, o)).catch(all ? (err) => { if (err?.code !== "missing") throw err; } : since); // (another has deleted it: so be it)
      // (by the file itself: another tab's change may be heard of only after this)
      if (put && q.cell && !same(was, put)) q.cell.theirs = true;
      if (put && q.alone && !q.cell!.theirs) {
        // (what is there is as this cell last wrote it, and goes there in the place of its round before: that one by what it was
        //  as this cell put it there, whatever else has its name by now stays)
        const { trash } = q.cell!;
        q.cell!.trash = put;
        if (trash) await ws.emptyTrash([trash.path], [trash]).catch((err) => console.warn("workspace: a temporary file in Trash:", err));
      }
      h.made.delete(path);
      this.known.delete(path);
    } else {
      if (late) throw new Unread(path, false, LATE);
      const is = await this.free(o, async () => (all ? await this.putAnyway(path, data, o)
        : e && ours ? (await ws.write(path, data, { keepEmpty: false, base: e.rev ?? 0, fid: e.fid, ...o })).entry
        : await ws.create(path, { content: data, ...o }))).catch(all ? (err) => { throw err; } : since);
      if (e && is.fid !== e.fid) anew = true;
      // (written over what another left there: that is in its history now)
      if (q.cell && !(e ? same(h.made.get(path), e) && is.fid === e.fid && (is.rev ?? 0) === (e.rev ?? 0) + 1 : !is.rev)) q.cell.theirs = true;
      h.lacks.delete(path);
      h.made.set(path, { fid: is.fid, rev: is.rev });
      this.known.add(path);
      this.made(q, path);
      (q.kept ??= new Set()).add(path);
    }
    this.tellFile(q, c);
    const x = q.crossed?.get(path);
    // (deleted by another before it heard of that)
    if (data !== null && !q.rename && (anew || (x?.theirs && x.data === null))) { if (x) x.theirs = false; const to = went ?? x?.to; q.say(`${path} was ${!to ? "deleted or renamed" : within(to, TRASH) ? "deleted" : "renamed"} while this notebook's code ran, and the code has written it again${!to ? "" : within(to, TRASH) ? ": what was in it before is in Trash" : `: what was in it before is ${to} now`}`); }
    else if (e && x?.theirs && x.data && !equal(x.data, data)) { x.theirs = false; q.say(`${path} was changed while this notebook's code ran, and the code has ${data === null ? "deleted it: it's in Trash, with that change" : "written over that: what was there is kept as an earlier version"}`); }
  }
  private async rename(q: Queued, { from, to, dirs }: { from: string; to: string; dirs: string[] }, o: Op) {
    const { ws } = this, h = q.has, there = SCRATCH.test(to) ? null : await ws.stat(to), news = q.changes.filter((c) => c.data !== null), olds = q.changes.filter((c) => c.data === null);
    const taken = () => new Error(`${to} is there already, with something in it`);
    if (dirs.length && !SCRATCH.test(from) && !SCRATCH.test(to) && (await ws.stat(from))?.kind === "folder") {
      // (a folder: as it is there, with what Python doesn't see in it, a notebook too)
      // (but nothing it can't read comes to where it reads by that: then it isn't renamed)
      const files = async (at: string) => new Map<string, any>(h.all ? [] : (await ws.list(at, { recursive: true })).filter((e) => e.kind === "file").map((e) => [e.path, e])), below = await files(from);
      const unread = q.reach(to) ? [...below.values()].find((e) => !has(h, e.path, e)) : undefined;
      if (unread) throw new Unread(unread.path, true);
      if (there && !(await this.emptied(to, o))) throw taken();
      await this.free(o, () => ws.rename(from, to, o));
      // (Python has under the new name what it had under the old one, and nothing else that moved)
      const now = await files(to), was = (c: Change) => from + c.path.slice(to.length), had = new Map<string, Uint8Array | null>();
      for (const c of news) if (has(h, was(c), below.get(was(c)))) had.set(c.path, c.data);
      for (const s of [h.made, h.lacks]) for (const p of [...s.keys()]) if (within(p, from)) s.delete(p);
      for (const c of news) {
        h.made.delete(c.path);
        if (!had.has(c.path)) { h.lacks.add(c.path); continue; }
        const e = below.get(was(c));
        h.lacks.delete(c.path);
        if (e && same(e, now.get(c.path))) h.made.set(c.path, { fid: e.fid, rev: e.rev });
      }
      // (what is there now, not only what this one's Python knew of: all that was below the old name goes, and each, this one
      //  too, is given what is below the new one)
      const moved = new Set([...olds.map((c) => c.path), ...dirs.map((d) => from + d)]);
      const gone = [...this.known].filter((p) => within(p, from)), left = [...this.folders].filter((p) => within(p, from)).sort((a, b) => b.length - a.length);
      for (const p of gone) this.known.delete(p);
      for (const p of left) this.folders.delete(p);
      for (const k of [...this.interps]) {
        const mine = k === q.from, its = (p: string) => k.sees(p) && !(mine && ((moved.has(p) && !q.crossed?.has(p)) || this.waits(k, p))), told = [...gone.filter(its), ...left.filter(its)];
        if (!mine) k.touched(from);
        for (const p of gone) if (its(p)) this.hand(k, p, null);
        for (const p of left) if (its(p)) k.post({ fsDir: p, present: false });
        if (told.length) k.changed(told);
      }
      const change = { skip: new Set<string>(), by: { k: q.from, had, dirs: new Set(dirs.map((d) => to + d)), other: [] as string[], only: this.unkeptOf(h), crossed: q.crossed } };
      this.supersede(to);
      for (const p of [...this.pending.keys()]) if (within(p, to)) this.pending.delete(p);
      this.pending.set(to, change);
      do await this.refresh(); while (this.pending.get(to) === change);
      // (changed by another as its code ran: that was on its way to it, under the old name)
      for (const p of change.by.other) { const old = from + p.slice(to.length); if (!this.known.has(old) && !this.waits(q.from, old)) q.from.post({ fsPut: old, data: null, after: this.heard(h) }); }
      return;
    }
    // (first whether each can be there, and each old one is as Python has it; then all of them made; only then are the old
    //  ones deleted, so nothing is ever in neither place)
    if (dirs.length && there && there.kind !== "folder") throw taken();
    for (const c of news) {
      const e = await ws.stat(c.path);
      if (e && e.kind !== "file") throw new Error(`${c.path} is a ${e.kind}`);
      if (e && (e.remote || !has(h, c.path, e))) throw new Unread(c.path, false, e.remote ? LATE : undefined);
    }
    for (const c of olds) {
      const e = await ws.stat(c.path);
      if (e?.kind === "file" && (e.remote || !has(h, c.path, e))) throw new Unread(c.path, true, e.remote ? LATE : CHANGED);
    }
    if (!SCRATCH.test(to)) for (const d of dirs) await this.free(o, () => ws.mkdir(to + d, o));
    for (const c of news) await this.file(q, c, o);
    for (const c of olds) await this.file(q, c, o);
    if (!SCRATCH.test(to)) for (const d of dirs) this.tellDir(q, to + d, true);
    if (!SCRATCH.test(from)) for (const d of [...dirs].reverse()) if (await this.emptied(from + d, o)) this.tellDir(q, from + d, false);
  }
  /** Whether something `k`'s code did there is still to be kept: its Python has that, not what is there now. */
  private waits(k: Interp, path: string) {
    for (const q of this.queue.values()) if (q.from === k && touches(q, path)) return true;
    return false;
  }
  /** A folder deleted if nothing is in it; whether it's gone. */
  private async emptied(path: string, o: Op): Promise<boolean> {
    const e = await this.ws.stat(path);
    if (!e) return true;
    if (e.kind !== "folder") return false;
    let full = false;
    const still = async () => !(full = (await this.ws.list(path)).length > 0);
    try { await this.free(o, () => this.ws.remove(path, undefined, undefined, { ...o, still })); } catch (err) { if (!full) throw err; }
    return !full;
  }
  private tellFile(q: Queued, c: Change) {
    for (const k of this.interps) if (k !== q.from) k.touched(c.path);
    for (const k of [...this.interps]) if (k !== q.from && k.sees(c.path)) {
      this.hand(k, c.path, c.data);
      k.changed([c.path]);
    }
    // (its own Python reads only now what another did there before: then what its code made of it)
    if (this.over(q, c.path) && this.interps.has(q.from) && !this.waits(q.from, c.path)) this.hand(q.from, c.path, c.data, false);
  }
  private tellDir(q: Queued, path: string, present: boolean) {
    if (present) this.folders.add(path); else this.folders.delete(path);
    if (!present) for (const k of this.interps) if (k !== q.from) k.touched(path);
    for (const k of [...this.interps]) if (k !== q.from && k.sees(path)) { k.post({ fsDir: path, present }); k.changed([path]); }
  }
  /** Given to each that sees it (`by`: to the one whose rename it is only what that hasn't), and who was. */
  private give(m: { fsPut: string; data: Uint8Array | null } | { fsDir: string; present: boolean }, changed: Map<Interp, Set<string>>, by?: By, to?: string) {
    const path = "fsPut" in m ? m.fsPut : m.fsDir;
    for (const k of this.interps) {
      if (!k.sees(path) || (k === by?.k && (by.only.has(path) || ("fsPut" in m ? by.had.has(path) && equal(by.had.get(path), m.data) && !by.crossed?.has(path) : by.dirs.has(path)) || this.waits(k, path)))) continue;
      if ("fsPut" in m) this.hand(k, path, m.data, true, to); else k.post(m);
      if (k === by?.k && by.had.has(path)) by.other.push(path);
      (changed.get(k) ?? changed.set(k, new Set()).get(k)!).add(path);
    }
  }
  private put(path: string, data: Uint8Array | null, changed: Map<Interp, Set<string>>, by?: By, to?: string) {
    if (data === null) this.known.delete(path);
    else this.known.add(path);
    this.give({ fsPut: path, data }, changed, by, to);
  }
  private folder(path: string, present: boolean, changed: Map<Interp, Set<string>>, by?: By) {
    if (present) this.folders.add(path);
    else this.folders.delete(path);
    this.give({ fsDir: path, present }, changed, by);
  }
  private async moved(path: string, change: { skip?: Set<string>; by?: By }, changed: Map<Interp, Set<string>>) {
    const entries = await this.ws.list(path, { recursive: true });
    const current = () => this.pending.get(path) === change;
    if (!current()) return;
    this.folder(path, true, changed, change.by);
    // (a later change below this folder counts, a whole folder moved again too)
    const skipped = (p: string) => { for (; p !== path && p !== "/"; p = parentOf(p)) if (change.skip!.has(p)) return true; return false; };
    let batch: any[] = [], bytes = 0;
    const send = async () => {
      for (const [p, data] of await this.ws.readDataFiles(batch)) if (current() && !skipped(p)) this.put(p, data, changed, change.by);
      batch = [];
      bytes = 0;
    };
    for (const e of entries) {
      if (skipped(e.path)) continue;
      if (e.kind === "folder") this.folder(e.path, true, changed, change.by);
      if (e.kind !== "file" || e.remote) continue;
      if (batch.length && (batch.length >= 64 || bytes + e.size > this.ws.limits.maxFileBytes)) { await send(); if (!current()) return; }
      batch.push(e);
      bytes += e.size;
    }
    if (batch.length) await send();
    // (what the one that renamed it brought along, and is there no more: deleted meanwhile)
    if (change.by && current()) { const is = new Set(entries.map((e) => e.path)); for (const p of change.by.had.keys()) if (!is.has(p) && !skipped(p)) this.put(p, null, changed, change.by); }
  }
  /** What waits to be given is, once this resolves. */
  private refresh() { if (!this.updating) this.updated = this.update(); return this.updated; }
  private async update() {
    this.updating = true;
    const changed = new Map<Interp, Set<string>>(), { ws, pending } = this;
    try {
      while (pending.size) {
        const [path, change] = pending.entries().next().value!;
        try {
          if (change.skip) await this.moved(path, change, changed);
          else if (change.dir) this.folder(path, !change.remove, changed);
          else {
            let data: Uint8Array | null = null;
            if (!change.remove) {
              const r = await ws.read(path).catch((e) => { if (e.code !== "missing") throw e; });
              // (sync says a file is replaced before it has come: the old bytes stay till then)
              if (!r && (await ws.stat(path))?.remote) continue;
              if (r?.entry.kind === "file") data = r.content;
            }
            if (pending.get(path) === change) this.put(path, data, changed, undefined, change.to);
          }
        } catch (e) { console.warn("workspace: updating Python's files", path, e); }
        finally { if (pending.get(path) === change) pending.delete(path); }
      }
    } finally { this.updating = false; }
    for (const [k, its] of changed) if (this.interps.has(k)) k.changed([...its]);
  }
  /** Changed since: a folder moved above it isn't to give what was there. */
  private supersede(path: string) { for (let p = parentOf(path); p !== "/"; p = parentOf(p)) this.pending.get(p)?.skip?.add(path); }
  private watch({ ops = [], installed }: { ops?: any[]; installed?: string }) {
    // (no interpreter: the next is given the files as they are then)
    if (!this.interps.size) return;
    const { pending } = this;
    // (moves are told by identity (a swap: a to b, b to a): in one batch, what's gone from its place first, then what came)
    const came = new Map<string, { skip?: Set<string> }>();
    if (installed) for (const k of this.interps) k.touched(installed);
    if (installed && !within(installed, TRASH)) { this.supersede(installed); pending.set(installed, {}); }
    for (const { op, kind, path, to, seq } of ops) {
      if (kind !== "file" && kind !== "folder") continue;
      if (!["mkdir", "create", "write", "rename", "remove", "discard", "forget", "restore"].includes(op)) continue;
      this.supersede(path);
      const own = [...this.own.keys()].some((a) => a.includes(seq));
      // (one made on the way to a file is kept in mind; the others make it with the file)
      if (own && kind === "folder" && op === "mkdir" && !within(path, TRASH)) this.folders.add(path);
      if (own) { pending.delete(path); continue; }
      if (op !== "mkdir") {
        for (const k of this.interps) for (const p of [path, to]) if (p) k.touched(p);
        // (nor does what a notebook's code writes after this take the place of what it wrote before)
        for (const p of [path, to]) if (p) {
          this.notAlone(p, undefined, kind !== "file");
          if (kind === "file") this.latest.delete(p); else for (const x of [...this.latest.keys()]) if (within(x, p)) this.latest.delete(x);
        }
      }
      if (kind === "folder" && op === "mkdir") { if (!within(path, TRASH)) pending.set(path, { dir: true }); continue; }
      if (!within(path, TRASH)) {
        if (kind === "file") { const remove = op !== "create" && op !== "write"; pending.set(path, remove && to ? { remove, to } : { remove }); }
        else {
          for (const p of [...pending.keys()]) if (within(p, path)) pending.delete(p);
          for (const p of this.known) if (within(p, path)) pending.set(p, { remove: true, ...(to && { to: to + p.slice(path.length) }) });
          for (const p of this.folders) if (within(p, path)) pending.set(p, { dir: true, remove: true });
        }
      }
      if (to && !within(to, TRASH)) { this.supersede(to); came.set(to, kind === "folder" ? { skip: new Set() } : {}); }
    }
    for (const [path, change] of came) { pending.delete(path); pending.set(path, change); }
    if (pending.size) void this.refresh();
  }
}
// (for the page's other parts, which don't load this module: whether changes wait or are being saved, a notebook's that is
//  closed by now and the Console's too; and once none are)
(globalThis as { __sbFilesSaving?: unknown }).__sbFilesSaving = { any: () => Shared.busy.size > 0, settled: async () => { for (const s of Shared.busy) await s.settled(); } };
const shared = new WeakMap<object, Shared>();
const sharedOf = (ws: Files) => shared.get(ws) ?? shared.set(ws, new Shared(ws)).get(ws)!;

// ---- where the sealed frame can't start
/** A worker that isn't there yet: the page's own, once the person says so. It's asked at a run, and what's sent waits. */
class Asking {
  onmessage: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  inner: Worker | null = null;
  private waits: any[] = [];
  private state: "new" | "asked" | "over" = "new";
  constructor(private readonly ask: (yes: () => void, no: (why: string) => void) => void, private readonly make: () => Worker) {}
  postMessage(m: any) {
    if (this.inner) return this.inner.postMessage(m);
    if (this.state === "over") return;
    this.waits.push(m);
    if (this.state !== "new" || (m?.code === undefined && m?.interact === undefined)) return;
    this.state = "asked";
    this.ask(() => {
      if (this.state === "over") return;
      const w = (this.inner = this.make());
      w.onmessage = (e) => this.onmessage?.(e);
      w.onerror = (e) => this.onerror?.(e);
      for (const x of this.waits.splice(0)) w.postMessage(x);
    }, (why) => { if (this.state !== "over") this.onerror?.({ message: why }); });
  }
  terminate() { this.state = "over"; this.waits = []; this.inner?.terminate(); }
}
// (said yes to for as long as this page is open)
const trusted = new Set<string>();
/** Whether `w` runs in the page's own worker, not the sealed frame. */
const isPlain = (w: any) => !(w instanceof RunnerWorker) || !!w.inner;
/**
 * The worker a notebook's Python runs in here: in the sealed frame. Where that can't start, the page's own for the
 * person's own notebook (`own`, asked then); for another, only once they say so. `key`: the notebook's. The run that found it
 * out goes there too (handOver): the frame never had it.
 */
export function sealedWorker(o: { site: string; name?: string; key: string; title(): string; own(): boolean; shown(): boolean }): any {
  const plain = () => new Worker(new URL("sagebrush-worker.js", o.site), { type: "module", name: o.name ?? "" });
  const instead = (): any => {
    gaveUp = true;
    if (o.own() || trusted.has(o.key)) return plain();
    return new Asking((yes, no) => {
      // (whose it is may have been learned only since)
      if (o.own() || trusted.has(o.key)) return yes();
      const refuse = () => no("not run: this browser can't start the sealed frame its code runs in");
      if (!o.shown() || !question({
        ref: o.key, kernel: o, text: `This browser can't run "${short(o.title())}" safely.`,
        note: `Sagebrush runs a notebook's code in a sealed frame, without the network and apart from this page. That frame can't start ${navigator.onLine === false ? "without a network" : "in this browser"}. Run it in the page itself only if you trust who wrote it.`,
        buttons: [{ label: "Run it anyway", run: () => { trusted.add(o.key); yes(); } }, { label: "Don't run it", primary: true, run: refuse }],
        still: () => true, none: refuse,
      })) refuse();
    }, plain);
  };
  return RUNNER && !gaveUp ? new RunnerWorker(new URL("runner/", o.site).href, { name: o.name ?? "", fallback: instead, handOver: true }) : instead();
}

// ---- the site's package set, asked for once
let latest: Promise<string | null> | null = null;
const SET = /^[0-9a-f]{64}$/;
const latestSet = (site: string) => (latest ??= fetch(new URL("pkgset/latest.json", site), { cache: "no-store", redirect: "error" }).then(async (r) => { const j = r.ok ? await r.json() : null; return SET.test(j?.id) ? (j.id as string) : null; }).catch(() => null));

export function pageKernel(o: PageKernelOptions): PageKernel {
  const files = o.files ?? null, ref = files?.ref ?? "", hub = files ? sharedOf(files.ws) : null;
  const P = ref ? perms() : null;
  // (what isn't saved yet, noted for the next opening: of a notebook by its id, of the Console, which has none, as its own)
  const NOTED = ref || "console", whose = () => ({ of: files!.ws.filesOf ?? filesBound() ?? "", workspace: files!.ws.identity.workspace });
  const note = hub ? new SavingNote(NOTED, whose) : undefined;
  let gen = 0, epoch = 0, cap: Tree = P ? P.writeTrees(ref) : ["/"], sent: Tree = [], disposed = false, last: object | null = null;
  // (only one its entry says the person made here has the files at once: one from elsewhere, or whose entry doesn't say (come
  //  by sync, or from before it was kept), starts without, and may read those the person lets it. Asked anew at each start)
  let own = !ref;
  // (what the interpreter has of the files; what is on its way to it, by number; and what it was let read when that was sent:
  //  none before its start is over)
  let mine: Has = { all: own, given: [], made: new Map(), lacks: new Set() }, gives = 0, posted: Tree | null = null, giving: Promise<void> = Promise.resolve();
  const sending = new Map<number, Tree>();
  const gens = new WeakMap<object, number>(), ceilings = new Map<number, Tree>(), onceAt = new Map<string, number>();
  const unpinned = new WeakMap<object, string>();
  let ownGrant = false;
  const readTrees = (): Tree => { if (own || !P) return ["/"]; const r = P.grants(ref).read; return [...r.stored, ...r.once]; };
  const sees = (path: string) => !SCRATCH.test(path) && readTrees().some((t) => covers(t, path) || covers(path, t));
  const inView = () => !disposed && o.shown();

  /** Whether `w` may change `path` now: it's the interpreter, and both what it started with and what is allowed now say so. */
  const admit = (w: object, path: string) => {
    const g = gens.get(w);
    // (closed, its last interpreter's changes that wait are kept still)
    if (g === undefined || g !== gen || (disposed ? last : k.worker) !== w || files!.ws.others) return false;
    if (!P) return true;
    const now = P.writeTrees(ref);
    return (ceilings.get(g) ?? []).some((t) => covers(t, path)) && now.some((t) => covers(t, path));
  };

  // ---- the question at a change that isn't allowed
  function askChange(w: object, path: string, changed: boolean, what: unknown, wait: { key: string; live(): boolean; reply(p: object | null): void } | null) {
    const no = () => wait?.reply(null);
    if (!P || !inView() || asked) return no();
    const [doing, done] = typeof what === "string" && Object.hasOwn(DOING, what) ? DOING[what] : ["change", "make the change"];
    const now = P.writeTrees(ref), folder = folderOf(path), g = gens.get(w), name = short(fileOf(path));
    const tell = (text: string) => { no(); question({ ref, kernel: k, text, buttons: [{ label: "OK", primary: true, run() {} }], still: () => true, none() {} }); };
    if (changed) return tell("This notebook's permissions changed while it ran. Run the cell again.");
    // (allowed since this interpreter started: from the next Run on)
    if (now.some((t) => covers(t, path))) return tell(`This change to ${name} is allowed now. Run the cell again to ${done} (the notebook's variables are cleared).`);
    if (P.deniedWrite(ref, path)) return no(); // (said already: silent till this page is closed)
    const rev = revOf(ref), trees = now.join("\n");
    const still = () => !disposed && gens.get(w) === g && g === gen && k.worker === w && revOf(ref) === rev && P.writeTrees(ref).join("\n") === trees && (!wait || wait.live());
    const deny = () => { no(); P.deny(ref, "write", folder); };
    if (folder === "/") {
      question({ ref, kernel: k, text: `This notebook is trying to ${doing} ${name} at the top of ${where("/")}. To allow that, use File > Permissions….`, buttons: [{ label: "Don't allow", run: deny }, { label: "Permissions…", primary: true, run: () => { no(); permissions(); } }], still, none: no });
      return;
    }
    const allow = (once: boolean) => () => {
      ownGrant = true;
      let ok = false;
      try { ok = P.grant(ref, "write", folder, { once }).ok; } finally { ownGrant = false; }
      if (!ok) { no(); return o.say("This browser couldn't keep that choice"); }
      const pol = wait ? widen(w, folder, once) : null;
      wait?.reply(pol);
      if (!pol) o.say(`Allowed in ${folder}: run the cell again to ${done}`);
    };
    question({
      ref, kernel: k, text: `This notebook is trying to ${doing} ${name} in ${short(where(folder))}.${wait ? "" : ` If you allow it, run the cell again to ${done}.`}`,
      buttons: [{ label: "Don't allow", run: deny }, { label: "Allow once", run: allow(true) }, { label: `Allow in ${short(folder)}`, primary: true, run: allow(false) }],
      still, none: no,
    });
  }
  /** What an Allow gives to the interpreter whose change waits for it: that folder too, in this one. */
  function widen(w: object, folder: string, once: boolean) {
    const g = gens.get(w);
    if (!P || folder === "/" || g === undefined || g !== gen || k.worker !== w || !k.sharesEpoch || epoch >= EPOCH_MAX) return null;
    const now = P.writeTrees(ref);
    if (!now.some((t) => covers(t, folder))) return null;
    // (from what it may change now: nothing taken away since comes back with it)
    const wide = meetTrees([...meetTrees(ceilings.get(g) ?? [], now), folder], now), pol = { epoch: epoch + 1, state: stateOf(wide), trees: wide };
    if (JSON.stringify(pol).length > 64 * 1024) return null;
    epoch = pol.epoch;
    cap = sent = wide;
    ceilings.set(g, wide);
    if (once) onceAt.set(folder, g);
    return pol;
  }
  // ---- the question at a file it looked for, where it came from elsewhere
  const readDenied = () => { const d = P!.grants(ref).denied; return [...d.stored, ...d.session].some(([kind, s]) => kind === "read" && s === "/"); };
  /** What of `looked`, paths its code found nothing at, is there: a file's folder, or the folder it listed, and its words. */
  async function there(looked: string[]): Promise<{ folder: string; what: string } | null> {
    for (const path of looked) {
      if ((path !== "/" && !canon(path)) || SCRATCH.test(path) || sees(path) || mine.made.has(path)) continue;
      const e = path === "/" ? { kind: "folder" } : await files!.ws.stat(path).catch(() => null);
      if (e?.kind === "file") return { folder: folderOf(path), what: `${short(fileOf(path))} in ${short(where(folderOf(path)))}` };
      // (a folder: only if there is more in it than this notebook)
      if (e?.kind === "folder" && (await files!.ws.list(path).catch(() => [])).some((x) => x.kind === "file" || x.kind === "folder")) return { folder: path, what: `what is in ${short(where(path))}` };
    }
    return null;
  }
  async function askRead(w: any, looked: string[], doing: "read" | "write" | "move" = "read") {
    if (!P || !files || own || readDenied() || !inView() || asked) return;
    const rev = revOf(ref), it = await there(looked);
    // (only something that is there: else what its code was told is so)
    if (!it || k.worker !== w || revOf(ref) !== rev || !inView() || asked) return;
    const { folder, what } = it, all = folder === "/";
    const allow = (once: boolean) => () => {
      if (!P.grant(ref, "read", folder, { once }).ok) return o.say("This browser couldn't keep that choice");
      // (given by the change of the permissions, readsChanged)
      void giving.then(() => o.say(`${all ? "It can read this browser's files" : `It can read ${folder}`} now: run the cell again`));
    };
    question({
      ref, kernel: k, text: `This notebook is trying to ${doing} ${what}${doing === "write" ? ", which is there already" : doing === "move" ? ", which it can't read" : ""}.`,
      note: `It wasn't made by you in this browser, so its code runs without your files until you let it read them.${doing === "write" ? " What it can't read it doesn't write over." : ""}`,
      // (no: for every file, till this page is closed or File's Permissions say otherwise)
      buttons: [{ label: "Don't allow", run: () => void P.deny(ref, "read", "/") }, { label: "Allow once", run: allow(true) }, { label: all ? "Allow reading all files" : `Allow in ${short(folder)}`, primary: true, run: allow(false) }],
      still: () => !disposed && k.worker === w && revOf(ref) === rev, none() {},
    });
  }
  function give(w: any): Promise<void> {
    if (!hub) return Promise.resolve();
    const trees = (posted = readTrees()), its = mine;
    if (!trees.length) return Promise.resolve();
    return (giving = (async () => {
      // (what it made itself it has, and as it is now)
      await hub.settled();
      for (const [p, m] of [...its.made]) if (!same(m, await files!.ws.stat(p).catch(() => null))) its.made.delete(p);
      const after = hub.heard(its), all = await hub.all((p) => sees(p));
      if (disposed || w !== k.worker) return;
      sending.set(++gives, trees);
      w.postMessage({ ...all, after, files: all.files.filter(([p]) => !its.made.has(p)), given: gives });
    })());
  }
  /** What it may read changed, here or in another tab: more is given to it; less, and it starts anew (what it was given is in it). */
  function readsChanged(): boolean {
    if (!P || own || !k.worker || !posted) return false;
    const now = readTrees(), was = posted, within = (a: Tree, b: Tree) => a.every((t) => b.some((x) => covers(x, t)));
    if (!within(was, now)) { posted = null; k.restart(RESTARTED); return true; }
    if (!within(now, was)) void give(k.worker);
    return false;
  }

  // ---- the package set: the one the notebook names, else the site's, named in it once it's used
  async function pkgset(): Promise<{ id: string; pinned: boolean } | null> {
    const comp = o.comp?.(), pin = comp?.meta?.pkgset;
    if (pin !== undefined) {
      if (!SET.test(pin)) { o.say("This notebook's package set isn't a valid one: optional packages are off"); return null; }
      return { id: pin, pinned: true };
    }
    const id = await latestSet(o.site);
    return id ? { id, pinned: !comp } : null;
  }

  let savingNow = false;
  const interp: Interp = {
    touched: (path) => { for (const p of [...mine.made.keys()]) if (within(p, path)) { mine.made.delete(p); if (!interp.sees(p)) k.post({ fsStale: p }); } },
    post: (m) => k.post(m), has: () => mine, sees: (p) => !!k.worker && sees(p), changed: (paths) => { if (!disposed) o.changed?.(paths); },
    saving: (on) => { if (on !== savingNow) { savingNow = on; if (!disposed) try { o.saving?.(on); } catch {} } },
  };
  /** What an earlier opening left of each cell, as said under it. */
  const earlier = new Map<string, Missed>();
  const tellCell = (cell: string) => {
    const old = earlier.get(cell), now = unsavedOf.get(cell);
    o.unsaved?.(cell, [...(old ? linesOf(old) : []), ...(now?.said ? now.said.split("\n") : [])], old && (() => { earlier.delete(cell); forget(old); tellCell(cell); }));
  };
  /** Looks for it: as the notebook is opened, and after a cell of it has run again (`only`). */
  async function findEarlier(only?: string) {
    if (!hub || files!.ws.others) return;
    const all = await missed(NOTED, whose(), note!.saved);
    if (disposed) return;
    const cells = o.comp?.()?.cells();
    for (const m of all) {
      const { cell } = m;
      if (only !== undefined && cell !== only) continue;
      if (cell !== null && o.unsaved && cells?.some((c: any) => c.id === cell)) {
        earlier.set(cell, m);
        if (!unsavedOf.get(cell)?.going) tellCell(cell);
      } else o.missing?.(linesOf(m, false), () => forget(m));
    }
  }
  type Wrote = { cell: string; /** why each isn't saved, and whose Python has it */ files: Map<string, { why: string; has: Has; w: object }>; going: boolean; said: string };
  /** The run that what an interpreter writes now is of; and the last one of each cell. */
  let wrote: Wrote | null = null;
  const unsavedOf = new Map<string, Wrote>();
  function tellUnsaved(r: Wrote) {
    if (r.going || unsavedOf.get(r.cell) !== r) return;
    const by = new Map<string, string[]>();
    for (const [p, f] of r.files) {
      if (!hub!.only(f.has, p)) { r.files.delete(p); continue; }
      const key = `${f.why}.${f.w === k.worker ? "\0" : ""}`;
      by.set(key, [...(by.get(key) ?? []), p]);
    }
    const lines = [...by].map(([key, all]) => {
      const n = all.length, more = n > 4 ? n - 3 : 0, there = key.endsWith("\0");
      return all.slice(0, more ? 3 : 4).join(", ") + (more ? ` and ${more.toLocaleString("en-US")} more` : "") + `${n === 1 ? " isn't" : " aren't"} saved in this browser: ${there ? key.slice(0, -1) : key}` +
        (there ? ` ${n === 1 ? "It's" : "They're"} only in Python's memory: gone when Python stops or the page is loaded again.` : "");
    });
    if (lines.join("\n") === r.said) return;
    r.said = lines.join("\n");
    tellCell(r.cell);
  }
  /** What the hub tells of a change that `r` made. */
  const unsavedBy = (r: Wrote, has: Has, w: object) => ({
    unsaved: (path: string, why: string) => { r.files.set(path, { why, has, w }); },
    moved: (from: string, to: string) => { for (const { files } of unsavedOf.values()) { const f = files.get(from); if (f?.has === has) { files.delete(from); files.set(to, f); } } },
    // (one that a Python before this one had, and this one's code has saved now)
    over: (kept?: Set<string>) => { for (const x of unsavedOf.values()) { if (!x.files.size) continue; for (const p of kept ?? []) if (x.files.get(p) && x.files.get(p)!.has !== has) x.files.delete(p); tellUnsaved(x); } },
  });
  const k: any = new WorkerKernel({
    createWorker: () => {
      hub?.interps.add(interp);
      return sealedWorker({ site: o.site, name: o.name, key: ref, title: o.title, own: () => own, shown: inView });
    },
    onStart: async (w: any) => {
      gens.set(w, ++gen);
      closeMine();
      posted = null;
      sending.clear();
      const its: Has = (mine = { all: !ref, given: [], made: new Map(), lacks: new Set() });
      if (P) {
        // ("Allow once" is for the interpreter it took effect in: it ends with that one)
        const once = P.onceScopes(ref, "write");
        for (const s of [...onceAt.keys()]) if (!once.includes(s)) onceAt.delete(s);
        for (const s of once) { const at = onceAt.get(s); if (at !== undefined && at !== gen) { P.expireOnce(ref, "write", s); onceAt.delete(s); } }
        // (… a read's with the interpreter it was given in)
        for (const s of P.onceScopes(ref, "read")) P.expireOnce(ref, "read", s);
        // (first what it may change, before any file or run. Only the person's Run widens it (beforeRun))
        cap = meetTrees(cap, P.writeTrees(ref));
        for (const s of P.onceScopes(ref, "write")) if (!onceAt.has(s) && cap.some((t) => covers(t, s))) onceAt.set(s, gen);
      }
      ceilings.clear();
      ceilings.set(gen, cap);
      epoch = 1;
      sent = cap;
      w.postMessage({ fsWrite: { epoch, state: stateOf(cap), trees: cap } });
      if (files) w.postMessage({ fsFolders: true });
      if (files && ref) {
        w.postMessage({ fsAskable: true });
        const at = await files.ws.pathOf("notebook", ref).catch(() => undefined), entry = at ? await files.ws.stat(at).catch(() => null) : null;
        if (w !== k.worker) return;
        its.all = own = entry?.made === "person";
        if (!own) w.postMessage({ filesWithheld: true });
        w.postMessage({ startDir: at ? folderOf(at) : "/" });
      }
      const set = await pkgset();
      if (w !== k.worker) return;
      if (set) { if (!set.pinned) unpinned.set(w, set.id); w.postMessage({ pkgset: set.id }); }
      await give(w);
    },
    onMessage: (m: any, w: any) => {
      if (m.pkgsetUsed !== undefined) {
        const id = unpinned.get(w), comp = o.comp?.();
        if (w === k.worker && id !== undefined && m.pkgsetUsed === id && comp) {
          unpinned.delete(w);
          if (comp.meta?.pkgset === undefined) { comp.setMeta({ pkgset: id }); k.holdMessages(Promise.resolve(comp.saved()).catch(() => {})); }
        }
        return true;
      }
      if (!hub) return m.fsAsk !== undefined ? (k.answerAsk(m, w, null), true) : m.fsChanged !== undefined || m.fsRename !== undefined || m.fsFolder !== undefined || m.fsRefused !== undefined;
      if (m.done && w === k.worker) hub.ended(mine);
      if (m.done && Array.isArray(m.files?.looked) && w === k.worker && !own) void askRead(w, m.files.looked.filter((p: unknown) => typeof p === "string").slice(0, 1000));
      if (m.filesGiven !== undefined) {
        const t = w === k.worker ? sending.get(m.filesGiven) : undefined;
        if (t) { sending.delete(m.filesGiven); mine.given = t; }
        else if (w === k.worker) hub?.read(interp, m.filesGiven);
        return true;
      }
      if (m.fsAsk !== undefined) {
        const a = m.fsAsk, g = gens.get(w);
        let over = false;
        const reply = (p: object | null) => { if (!over) { over = true; k.answerAsk(m, w, p); } };
        const liveAsk = () => w === k.worker && g === gen && a.epoch === epoch && k.askLive(m);
        if (!liveAsk() || !canon(a.path) || SCRATCH.test(a.path)) reply(null);
        else if (a.what === "new") {
          // (a file it is about to make where it may: whether one is there that it can't read, once what it did before is kept)
          if (!admit(w, a.path)) reply(null);
          else void hub.settled().then(() => files!.ws.stat(a.path)).then((e) => {
            const free = !e && liveAsk() && k.sharesEpoch && epoch < EPOCH_MAX;
            reply(free ? { epoch: ++epoch, state: stateOf(sent), trees: sent } : null);
            if (e) void askRead(w, [a.path], "write");
          }).catch(() => reply(null));
        }
        else askChange(w, a.path, false, a.what, { key: a.key, live: liveAsk, reply });
        return true;
      }
      if (m.fsRefused !== undefined) {
        if (w === k.worker && canon(m.fsRefused)) askChange(w, m.fsRefused, m.why === "changed", m.what, null);
        return true;
      }
      if (m.fsChanged === undefined && m.fsRename === undefined && m.fsFolder === undefined) return false;
      // (what an interpreter says is checked here again: a path in its one form, bytes or nothing; a change it may not
      //  make now is kept nowhere)
      if (w !== k.worker) return true;
      hub.heard(mine, m.n);
      const keep = (did: Did, paths: string[]) => {
        const may = () => paths.every((p) => admit(w, p));
        const out = paths.find((p) => !admit(w, p));
        const refused = () => { const p = paths.find((x) => !admit(w, x)) ?? paths[0]; if (k.worker === w && !SCRATCH.test(p)) askChange(w, p, false, undefined, null); };
        const o2 = { has: mine, may, from: interp, reach: sees, refused, unread: (p: string, move: boolean) => void askRead(w, [p], move ? "move" : "write"), say: o.say, note, run: wrote?.cell, ...(o.unsaved && wrote ? unsavedBy(wrote, mine, w) : {}) };
        if (out !== undefined) hub.failed({ ...did, bytes: 0, ...o2 }, new NotAdmitted("not allowed"));
        else hub.keep(did, o2);
      };
      if (m.fsRename !== undefined) {
        const r = m.fsRename, ch = Array.isArray(r?.changes) ? r.changes : null, dirs = Array.isArray(r?.dirs) ? r.dirs : [];
        if (!ch || !(ch.length + dirs.length) || ch.length + dirs.length > RENAME_MAX || !canon(r.from) || !canon(r.to) || !dirs.every((d: any) => typeof d === "string" && canon(r.from + d) && canon(r.to + d) && (d === "" || d[0] === "/")) || !ch.every((x: any) => Array.isArray(x) && x.length === 2 && canon(x[0]) && isBytes(x[1]) && (dirs.length ? within(x[0], x[1] === null ? r.from : r.to) : x[0] === (x[1] === null ? r.from : r.to)))) return true;
        const real = ch.filter(([p]: [string]) => !SCRATCH.test(p));
        if (real.length || dirs.length) keep({ changes: real.map(([path, data]: [string, Uint8Array | null]) => ({ path, data })), rename: { from: r.from, to: r.to, dirs } }, [...[r.from, r.to].filter((p: string) => !SCRATCH.test(p)), ...real.map(([p]: [string]) => p)]);
        return true;
      }
      if (m.fsFolder !== undefined) {
        if (canon(m.fsFolder) && typeof m.present === "boolean" && !SCRATCH.test(m.fsFolder)) keep({ changes: [], folder: { path: m.fsFolder, present: m.present } }, [m.fsFolder]);
        return true;
      }
      if (canon(m.fsChanged) && isBytes(m.data) && !SCRATCH.test(m.fsChanged)) keep({ changes: [{ path: m.fsChanged, data: m.data }] }, [m.fsChanged]);
      return true;
    },
  });
  // ---- what a cell wrote that isn't saved: said under it once its run is over, till it runs again. A file saved after all, or
  //      deleted since, isn't named; one renamed is, by its name now
  if (o.unsaved && hub) {
    const cellOf = (id: string | undefined, iid?: string) => id ?? (iid === undefined ? undefined : o.comp?.()?.cells().find((c: any) => c.interactRun?.iid === iid)?.id);
    // (a control's run adds to what its cell said: the cell's own files are as they were)
    const follow = (cell: string | undefined, sink: any, anew: boolean) => {
      if (cell === undefined || !sink) { return !sink ? sink : { ...sink, start() { wrote = null; sink.start?.(); } }; }
      let r: Wrote | undefined;
      const over = () => {
        if (!r) return;
        r.going = false;
        tellUnsaved(r);
        // (what an earlier opening left of it: said again, but for what is saved by now)
        if (earlier.delete(cell)) void hub.settled().then(() => findEarlier(cell)).catch(() => {});
      };
      return {
        ...sink,
        start() {
          r = anew ? undefined : unsavedOf.get(cell);
          if (!r) unsavedOf.set(cell, (r = { cell, files: new Map(), going: true, said: "" }));
          r.going = true;
          if (anew) o.unsaved!(cell, []);
          wrote = r;
          sink.start?.();
        },
        done(...a: any[]) { const x = sink.done?.(...a); over(); return x; },
        stopped(...a: any[]) { const x = sink.stopped?.(...a); over(); return x; },
      };
    };
    const execute = k.execute.bind(k), interact = k.interact.bind(k);
    k.execute = (code: string, opts: any, sink: any) => execute(code, opts, follow(opts?.cell, sink, true));
    k.interact = (iid: string, values: unknown, sink: any, opts: unknown) => interact(iid, values, follow(cellOf(undefined, iid), sink, false), opts);
    k.on("restart", () => { for (const r of unsavedOf.values()) tellUnsaved(r); });
  }
  const closeMine = () => { if (asked?.kernel === k) asked.close(); };
  k.on("interrupt", closeMine);
  k.on("ask-retired", closeMine);

  // ---- a change of what it may do: less at once, more from the next Run on
  function policyChanged() {
    if (!P || !k.worker || readsChanged()) return;
    const now = P.writeTrees(ref), next = meetTrees(cap, now);
    if (ceilings.has(gen)) ceilings.set(gen, meetTrees(ceilings.get(gen)!, now));
    if (sameTrees(next, sent)) {
      // (the epoch goes on all the same: a change asked about before this is over; but not for the Allow that answers it)
      if (ownGrant || !k.sharesEpoch) return;
      if (epoch >= EPOCH_MAX) return k.restart(RESTARTED);
      epoch++;
      return k.setPolicy({ epoch, state: stateOf(sent), trees: sent });
    }
    cap = next;
    if ((stateOf(next) !== "on" && isPlain(k.worker)) || !k.sharesEpoch || epoch >= EPOCH_MAX) return k.restart(RESTARTED);
    epoch++;
    sent = next;
    k.setPolicy({ epoch, state: stateOf(next), trees: next });
  }
  const me: Live = { ref, policyChanged };
  if (P) live.add(me);

  // ---- File's Permissions…
  function permissions() {
    const d = document.createElement("dialog"), h = document.createElement("h3"), row = document.createElement("div");
    d.className = "nb-ask nb-perms";
    h.id = `nb-perms-${++askCount}`;
    h.textContent = "Permissions";
    d.setAttribute("aria-labelledby", h.id);
    const add = (cls = "") => { const p = document.createElement("p"); p.className = cls; d.append(p); return p; };
    d.append(h);
    add("muted").textContent = `For "${short(o.title())}".`;
    const reads = add(), writes = add();
    add("muted").textContent = "Kept in this browser, for you: never in the notebook, so anyone you send it to starts with nothing allowed.";
    row.className = "row";
    d.append(row);
    const button = (run: () => void) => { const b = document.createElement("button"); b.type = "button"; b.addEventListener("click", (e) => { if (e.isTrusted) run(); }); row.append(b); return b; };
    const kept = (ok: boolean) => { if (!ok) o.say("This browser couldn't keep that choice"); show(); };
    const read = button(() => {
      if (readTrees().length) {
        for (const s of P!.grants(ref).read.stored) P!.revoke(ref, "read", s);
        for (const s of P!.onceScopes(ref, "read")) P!.revoke(ref, "read", s);
        return show();
      }
      kept(P!.grant(ref, "read", "/").ok);
    });
    const write = button(() => kept(P!.set(ref, "files", !P!.may(ref, "files"))));
    button(() => d.close()).textContent = "Close";
    const show = () => {
      const r = readTrees(), w = P!.writeTrees(ref), all = P!.may(ref, "files");
      reads.textContent = r.includes("/") ? "Its code can read this browser's files." : r.length ? `Its code can read only ${r.join(", ")}.` : "Its code can't read this browser's files: it wasn't made by you in this browser.";
      writes.textContent = all ? "Its code may change your files." : w.length ? `Its code may change files only in ${w.join(", ")}.` : "Its code can't change your files. You are asked when it tries.";
      read.hidden = own;
      read.textContent = r.length ? "Don't allow reading" : "Allow reading all files";
      write.textContent = all ? "Don't allow file changes" : "Allow file changes anywhere";
    };
    // (till its entry is read, at its first Run, it isn't known whose it is)
    void (async () => { if (!k.worker) { const at = await files!.ws.pathOf("notebook", ref).catch(() => undefined), e = at ? await files!.ws.stat(at).catch(() => null) : null; own = e?.made === "person"; } show(); })();
    const off = P!.onChange((r: string) => { if (r === ref) show(); });
    d.addEventListener("close", () => { off(); d.remove(); }, { once: true });
    show();
    document.body.append(d);
    d.showModal();
  }

  return {
    kernel: k,
    beforeRun() {
      if (!P) return;
      const now = P.writeTrees(ref);
      // (none yet: it starts with this Run, and with what is allowed now)
      if (!k.worker) { cap = now; return; }
      if (sameTrees(meetTrees(cap, now), now)) return;
      cap = now;
      k.restart(ROTATED);
      o.say("Restarted so the new permission applies (variables are gone)");
    },
    settled: () => hub?.settled() ?? Promise.resolve(),
    opened: () => findEarlier().catch(() => {}),
    hidden: closeMine,
    permissions: P ? permissions : null,
    dispose() {
      if (disposed) return;
      closeMine();
      disposed = true;
      last = k.worker;
      k.close();
      hub?.interps.delete(interp);
      note?.end();
      void this.settled().then(() => { live.delete(me); if (![...live].some((l) => l.ref === ref)) P?.endSession(ref); });
    },
  };
}
