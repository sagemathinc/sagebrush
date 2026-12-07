// A CoCalc project's files as the file browser's tree (Sagebrush in a cocalc.ai project, plan v3.24 §3, S7): the page's
// file browser (browser.ts) on the project's own files, through the project's file-sync service (plan §2.6, the page
// token's only subject), never through this browser's workspace (IndexedDB). A notebook opens by its path: the page's
// document store reads and saves it itself (the annex's CocalcProjectStore), so nothing here holds a second copy.
// - Folders are read when shown: the browser's listing reads the top folder and each folder open in it (list's
//   `open`); opening a folder reads that folder (and those open inside it) alone (openFolder), closing one forgets it
//   (closeFolder). A project with a large tree costs no more than the folders a person opens.
// - One record per folder: each folder's latest listing, kept here, is what the browser draws (tree), whatever order
//   the replies come back in. A read is numbered when it's asked; its reply is kept only if no newer read of that folder
//   was kept already, and only if it was asked after the folder (or one holding it) was last closed. So an older reply,
//   answering late, never replaces a newer one, nor brings back a folder closed since.
// - Changes made elsewhere (CoCalc, a terminal, another tab): the folders shown are read again every 60 s while the
//   page is visible, every 5 min while hidden, and once when it shows again; a reply that changes a folder's record
//   tells the watchers. A folder that couldn't be read (offline) keeps its record, marked unread, so the first read
//   after the outage tells them; one inside the tree that can't be read is passed over, so its siblings still list.
//   (The open notebook's own change check is the store's, versions() every 10 s: plan §2.6. A listing changed
//   elsewhere is rarer and loses nothing if seen a minute late: at 1,500 visible tabs with two folders open, about
//   50 list() calls a second across the cluster, a third of the plan's versions() budget.)
// - Trash is the project's .local/share/sagebrush/trash/ (plan §3: delete is a move there), listed as /Trash only when
//   /Trash itself is asked for (the browser's Trash); a folder of the project's own named Trash is an ordinary folder.
// - Write access is off until the write verbs land (milestone M2): every write is refused, and the browser offers none.
import { WorkspaceError, type Entry } from "./api";
import { TRASH, parentOf } from "./paths";

/** The project's files as the page's session gives them (S2's `files`, web/cocalc/session.js, over the file-sync
 * service `files.project-<id>`, plan §2.6): paths relative to the project's home, "" its top; `version` opaque, compared
 * for equality only; a refusal throws `{code, retryMs?, message}` (OFFLINE, AUTH_LAPSED, PROJECT_MOVING, NOT_FOUND,
 * CONFLICT, …). This is S2's contract, written out until session.js lands with its own. */
export type CocalcFiles = {
  read(path: string): Promise<{ bytes: Uint8Array; version: string; sha256: string }>;
  versions(paths: string[]): Promise<({ path: string; size: number; mtime_ns: number | string; ino: number } | { path: string; missing: true })[]>;
  writeIfUnchanged(path: string, bytes: Uint8Array, baseSha: string): Promise<{ version: string; sha256: string }>;
  create(path: string, bytes: Uint8Array): Promise<{ version: string; sha256: string }>;
  list(dir: string): Promise<{ name: string; isDir: boolean; size: number; version: string }[]>;
  rename(from: string, to: string): Promise<void>;
  trash(path: string): Promise<{ trashedAs: string }>;
  mkdir(path: string): Promise<void>;
  unlink(path: string): Promise<void>;
};
/** What the read-only tree reads of them (milestone M1). */
export type FileSync = Pick<CocalcFiles, "list" | "read">;

/** Where Trash is in the project (plan §3). */
export const PROJECT_TRASH = ".local/share/sagebrush/trash";
/** The bounds of one listing: entries, and folders read (a folder past them isn't read; the browser says nothing more
 * is there until it is opened again). */
export const PROJECT_LIMITS = { maxEntries: 10_000, maxFolders: 200 };
/** How often the folders shown are read again: while the page is visible, and while it's hidden (ms). */
export const PROJECT_POLL = { visible: 60_000, hidden: 300_000 };

/** A workspace path ("/a/b") as the service's ("a/b"; "" the top). */
export const toProject = (p: string) => (p === "/" ? "" : p.slice(1));

type Listed = Awaited<ReturnType<FileSync["list"]>>[number];
const readOnly = () => Promise.reject(new WorkspaceError("invalid", "Files in this project can't be changed here yet: open the project in CoCalc to change them"));
// (what a folder shows: no dot-names, what the service lets through under .local being Sagebrush's own, shown as Trash)
const shownOf = (got: Listed[]) => got.filter((x) => !x.name.startsWith(".") && !x.name.includes("/"));
const sigOf = (shown: Listed[]) => shown.map((x) => `${x.name}\0${x.isDir ? 1 : 0}\0${x.version}`).sort().join("\n");
// (a folder in the change check that couldn't be read last time: any read after it tells the watchers)
const UNREAD = "\0unread";
const joinProject = (where: string, name: string) => (where === "" ? name : where + "/" + name);

export class ProjectFiles {
  /** The browser's mark for a project's files (browser.ts). */
  readonly project = true;
  /** Who acts: the person at the page (agents come through the page, plan §3 S11). */
  readonly actor = "person";
  /** Whether the browser offers its write verbs (none yet: M2). */
  readonly writable = false;
  // (each folder's record, by the service's path: the number of the read it came from, its signature (UNREAD if that
  //  read failed) and what it shows; the folders shown, which the change check reads; when each folder was last closed;
  //  the counter reads and closes are numbered on)
  private records = new Map<string, { seq: number; sig: string; shown: Listed[] }>();
  private shownFolders = new Set<string>();
  private closedAt = new Map<string, number>();
  private tick = 0;
  private watchers = new Set<(c: unknown) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  // (hidden: the next check at the hidden pace; shown again: a check at once)
  private onVisibility = () => { if (document.hidden) this.schedule(); else void this.poll(); };

  constructor(private fs: FileSync, private opts: { poll?: typeof PROJECT_POLL; limits?: typeof PROJECT_LIMITS } = {}) {}

  private entry(dir: string, x: Listed): Entry {
    const path = dir === "/" ? "/" + x.name : dir + "/" + x.name;
    const kind = x.isDir ? "folder" : /\.ipynb$/i.test(x.name) ? "notebook" : "file";
    // (a notebook's ref is its path: the page opens it by path; ids aren't kept by the project, so a path is all there is.
    //  No time: list() gives none, so the browser shows no times and no Recent)
    return { path, kind, ref: x.isDir ? null : path, size: x.isDir ? undefined : x.size, created: 0, updated: 0, fid: path, ident: path };
  }

  // (whether a read asked at `seq` may still be kept for `where`: neither it nor a folder holding it closed since)
  private current(where: string, seq: number): boolean {
    for (const [c, t] of this.closedAt) if (t > seq && (where === c || where.startsWith(c + "/"))) return false;
    return true;
  }

  // (one folder read: kept as its record if it's the newest asked and still current; a missing folder (Trash before
  //  anything went there, one removed elsewhere) is empty; a failure marks the record unread, then throws. True if the
  //  record's signature changed (an unread one never counts: it tells nothing until it's read again))
  private async fetch(where: string): Promise<boolean> {
    const seq = ++this.tick;
    let shown: Listed[] | null = null, failure: unknown = null;
    try { shown = shownOf(await this.fs.list(where)); } catch (e) { if ((e as any)?.code === "NOT_FOUND") shown = []; else failure = e ?? new Error("list failed"); }
    const had = this.records.get(where);
    if ((!had || seq > had.seq) && this.current(where, seq)) {
      const sig = shown ? sigOf(shown) : UNREAD;
      // (a folder that couldn't be read shows nothing (never what it held before), until a read of it answers)
      this.records.set(where, { seq, sig, shown: shown ?? [] });
      if (failure) throw failure;
      return !had || (had.sig !== sig && sig !== UNREAD);
    }
    if (failure) throw failure;
    return false;
  }

  // (a walk from one folder: each folder read, the folders in it too if `recursive` (those in `open` only where it's
  //  given, and still open when their turn comes), within the limits. `show` (the browser's listing, or a folder it
  //  opened): each folder read is kept as its record and joins the folders shown, unless it (or one holding it) was
  //  closed since the walk began; else (a walk read once) the records aren't touched. Only the first folder failing
  //  fails the walk)
  private async walk(folder: string, where: string, opts: { recursive?: boolean; open?: ReadonlySet<string> }, show: boolean): Promise<Entry[]> {
    const lim = this.opts.limits ?? PROJECT_LIMITS, out: Entry[] = [], queue: [string, string][] = [[folder, where]];
    const start = ++this.tick;
    let folders = 0;
    while (queue.length && folders < lim.maxFolders && out.length < lim.maxEntries) {
      const [dir, w] = queue.shift()!;
      if (dir !== folder && opts.open && !opts.open.has(dir)) continue;
      if (show && !this.current(w, start)) continue;
      folders++;
      let listed: Listed[];
      if (show) {
        this.shownFolders.add(w);
        // (a read that failed, when a newer read of the folder was kept meanwhile: the folder is readable, its record
        //  stands, and the walk goes on through it)
        try { await this.fetch(w); } catch (e) { const r = this.records.get(w); if (!r || r.sig === UNREAD) { if (dir === folder) throw e; continue; } }
        listed = this.records.get(w)?.shown ?? [];
      } else {
        try { listed = shownOf(await this.fs.list(w)); } catch (e) { if ((e as any)?.code === "NOT_FOUND") listed = []; else if (dir === folder) throw e; else continue; }
      }
      for (const x of listed) {
        if (out.length >= lim.maxEntries) break;
        const e = this.entry(dir, x);
        out.push(e);
        if (opts.recursive && x.isDir && (!opts.open || opts.open.has(e.path))) queue.push([e.path, joinProject(w, x.name)]);
      }
    }
    return out;
  }

  /** A folder's entries; `recursive`: the folders in it too, within PROJECT_LIMITS. With `open` (the browser's own
   * listing: the folders it has open), only the folders in it; those read become the folders shown, and the answer is
   * the tree as recorded (tree); without, a walk read once (Move to…'s folders). /Trash itself is the project's Trash. */
  async list(folder = "/", opts: { recursive?: boolean; open?: ReadonlySet<string> } = {}): Promise<Entry[]> {
    const where = folder === TRASH ? PROJECT_TRASH : toProject(folder);
    if (!opts.open) return this.walk(folder, where, opts, false);
    this.shownFolders = new Set();
    await this.walk(folder, where, opts, true);
    // (a record of a folder this listing didn't reach goes: it isn't shown, nor checked, until it's read again)
    for (const w of [...this.records.keys()]) if (!this.shownFolders.has(w)) this.records.delete(w);
    return this.tree(folder, opts.open);
  }

  /** A folder just opened in the browser (never Trash): it and the folders in `open` inside it read, and shown. */
  async openFolder(folder: string, open: ReadonlySet<string>): Promise<void> {
    await this.walk(folder, toProject(folder), { recursive: true, open }, true);
  }

  /** A folder closed in the browser: it and the folders inside it are no longer shown, their records go, and a read of
   * them asked before now is never kept. */
  closeFolder(folder: string): void {
    const where = toProject(folder), under = (w: string) => w === where || w.startsWith(where + "/");
    for (const w of [...this.shownFolders]) if (under(w)) this.shownFolders.delete(w);
    for (const w of [...this.records.keys()]) if (under(w)) this.records.delete(w);
    this.closedAt.set(where, ++this.tick);
    // (bounded: the oldest closes forgotten; a read that old has long answered)
    if (this.closedAt.size > 500) this.closedAt.delete(this.closedAt.keys().next().value!);
  }

  /** The tree as recorded, from `folder`: each folder's latest kept listing, and those of the folders in `open` inside
   * it, each only while it's among the folders shown (one the latest listing didn't reach, past the limits, shows
   * nothing rather than what it held); within PROJECT_LIMITS' entries. Reads nothing. */
  tree(folder: string, open: ReadonlySet<string>): Entry[] {
    const lim = this.opts.limits ?? PROJECT_LIMITS, out: Entry[] = [];
    const queue: [string, string][] = [[folder, folder === TRASH ? PROJECT_TRASH : toProject(folder)]];
    while (queue.length && out.length < lim.maxEntries) {
      const [dir, w] = queue.shift()!;
      if (!this.shownFolders.has(w)) continue;
      for (const x of this.records.get(w)?.shown ?? []) {
        if (out.length >= lim.maxEntries) break;
        const e = this.entry(dir, x);
        out.push(e);
        if (x.isDir && open.has(e.path)) queue.push([e.path, joinProject(w, x.name)]);
      }
    }
    return out;
  }

  async stat(p: string): Promise<Entry | undefined> {
    if (p === "/") return undefined;
    const dir = parentOf(p);
    const got = shownOf(await this.fs.list(toProject(dir)).catch((e) => { if ((e as any)?.code === "NOT_FOUND") return []; throw e; }));
    const x = got.find((y) => y.name === p.slice(p.lastIndexOf("/") + 1));
    return x && this.entry(dir, x);
  }

  async read(p: string): Promise<{ entry: Entry; content: Uint8Array; rev: number }> {
    const got = await this.fs.read(toProject(p));
    const entry: Entry = { path: p, kind: /\.ipynb$/i.test(p) ? "notebook" : "file", ref: p, size: got.bytes.length, created: 0, updated: 0, fid: p, ident: p, sha256: got.sha256 };
    return { entry, content: got.bytes, rev: 0 };
  }

  /** A data file's contents if it's at most `max` bytes; larger, refused (`limit`) before it's read, as the workspace's. */
  async readUpTo(p: string, max: number): Promise<{ entry: Entry; content: Uint8Array }> {
    const e = await this.stat(p);
    if (!e) throw new WorkspaceError("missing", `${p} isn't there`);
    if (e.kind !== "file") throw new WorkspaceError("invalid", `${p} isn't a data file`);
    if ((e.size ?? 0) > max) throw new WorkspaceError("limit", `${p} is larger than ${max} bytes`);
    const { entry, content } = await this.read(p);
    // (grown since it was listed: refused all the same, never cut short)
    if (content.byteLength > max) throw new WorkspaceError("limit", `${p} is larger than ${max} bytes`);
    return { entry, content };
  }

  /** A document's path from its ref: its ref is its path. */
  async pathOf(_kind: string, ref: string): Promise<string | undefined> { return ref; }

  /** Documents whose content is in this browser: none (the project holds them). */
  async contentIds() { return { notebook: new Set<string>(), board: new Set<string>() }; }

  /** Told when a folder shown changes (read again on a timer, PROJECT_POLL); stops when the last watcher goes. */
  watch(f: (c: unknown) => void): () => void {
    this.watchers.add(f);
    if (this.watchers.size === 1) { document.addEventListener("visibilitychange", this.onVisibility); this.schedule(); }
    return () => {
      this.watchers.delete(f);
      if (this.watchers.size) return;
      document.removeEventListener("visibilitychange", this.onVisibility);
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    };
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    const poll = this.opts.poll ?? PROJECT_POLL;
    this.timer = setTimeout(() => void this.poll(), document.hidden ? poll.hidden : poll.visible);
  }

  /** Read again each folder shown; a reply that changes a folder's record (or the first read after one couldn't be):
   * the watchers told once. A folder that can't be read now keeps its record, unread, and tells nothing yet. (Public for
   * tests.) */
  async poll(): Promise<boolean> {
    if (!this.watchers.size) return false;
    let changed = false;
    try {
      for (const where of [...this.shownFolders]) {
        // (closed meanwhile: not read)
        if (!this.shownFolders.has(where)) continue;
        try { if (await this.fetch(where)) changed = true; } catch {}
      }
    } finally { if (this.watchers.size) this.schedule(); }
    if (changed) for (const f of [...this.watchers]) f({});
    return changed;
  }

  // (the write verbs: refused until write access lands, M2; the browser offers none while `writable` is false)
  rename(..._: unknown[]): Promise<Entry> { return readOnly(); }
  mkdir(..._: unknown[]): Promise<Entry> { return readOnly(); }
  createByPerson(..._: unknown[]): Promise<Entry> { return readOnly(); }
  putFile(..._: unknown[]): Promise<Entry> { return readOnly(); }
  duplicate(..._: unknown[]): Promise<Entry & { picturesLeft?: number }> { return readOnly(); }
  remove(..._: unknown[]): Promise<Entry> { return readOnly(); }
  restore(..._: unknown[]): Promise<Entry> { return readOnly(); }
  discard(..._: unknown[]): Promise<void> { return readOnly(); }
  emptyTrash(..._: unknown[]): Promise<number> { return readOnly(); }
}
