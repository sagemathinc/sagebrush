// A CoCalc project's files as the file browser's tree (Sagebrush in a cocalc.ai project, plan v3.24 §3, S7): the page's
// file browser (browser.ts) on the project's own files, through the project's file-sync service (plan §2.6, the page
// token's only subject), never through this browser's workspace (IndexedDB). A notebook opens by its path: the page's
// document store reads and saves it itself (the annex's CocalcProjectStore), so nothing here holds a second copy.
// - Folders are read when shown: the top folder, and each folder open in the browser (list's `open`), one list() each;
//   a project with a large tree costs no more than the folders a person opens.
// - Changes made elsewhere (CoCalc, a terminal, another tab): the folders the browser shows are read again every 60 s
//   while the page is visible, every 5 min while hidden, and once when it shows again; a change tells the watchers.
//   (The open notebook's own change check is the store's, versions() every 10 s: plan §2.6. A listing changed
//   elsewhere is rarer and loses nothing if seen a minute late: at 1,500 visible tabs with two folders open, about
//   50 list() calls a second across the cluster, a third of the plan's versions() budget.)
// - Trash is the project's .local/share/sagebrush/trash/ (plan §3: delete is a move there), shown as /Trash.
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
/** How often the folders last read are read again: while the page is visible, and while it's hidden (ms). */
export const PROJECT_POLL = { visible: 60_000, hidden: 300_000 };

/** A workspace path ("/a/b") as the service's ("a/b"; "" the top), and back. */
export const toProject = (p: string) => (p === "/" ? "" : p.slice(1));
export const fromProject = (p: string) => "/" + p;

type Listed = Awaited<ReturnType<FileSync["list"]>>[number];
const readOnly = () => Promise.reject(new WorkspaceError("invalid", "Files in this project can't be changed here yet: open the project in CoCalc to change them"));

export class ProjectFiles {
  /** The browser's mark for a project's files (browser.ts). */
  readonly project = true;
  /** Who acts: the person at the page (agents come through the page, plan §3 S11). */
  readonly actor = "person";
  /** Whether the browser offers its write verbs (none yet: M2). */
  readonly writable = false;
  // (the folders the browser's latest listing read, by workspace path: their entries' signatures, for the change check)
  private seen = new Map<string, string>();
  private watchers = new Set<(c: unknown) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private onShow = () => { if (!document.hidden) this.poll(); };

  constructor(private fs: FileSync, private opts: { poll?: typeof PROJECT_POLL; limits?: typeof PROJECT_LIMITS } = {}) {}

  private entry(dir: string, x: Listed): Entry {
    const path = dir === "/" ? "/" + x.name : dir + "/" + x.name;
    const kind = x.isDir ? "folder" : /\.ipynb$/i.test(x.name) ? "notebook" : "file";
    // (a notebook's ref is its path: the page opens it by path; ids aren't kept by the project, so a path is all there is.
    //  No time: list() gives none, so the browser shows no times and no Recent)
    return { path, kind, ref: x.isDir ? null : path, size: x.isDir ? undefined : x.size, created: 0, updated: 0, fid: path, ident: path };
  }

  // (one folder's entries, its signature noted for the change check if `note`; a missing folder (Trash before anything
  //  went there) has none)
  private async read1(dir: string, note: boolean): Promise<Entry[]> {
    const where = dir === TRASH ? PROJECT_TRASH : toProject(dir);
    let got: Listed[];
    try { got = await this.fs.list(where); } catch (e) { if ((e as any)?.code === "NOT_FOUND") got = []; else throw e; }
    // (no dot-names: what the service lets through under .local is Sagebrush's own, shown as Trash)
    const shown = got.filter((x) => !x.name.startsWith(".") && !x.name.includes("/"));
    if (note) this.seen.set(dir, shown.map((x) => `${x.name}\0${x.isDir ? 1 : 0}\0${x.version}`).sort().join("\n"));
    return shown.map((x) => this.entry(dir, x));
  }

  /** A folder's entries; `recursive`: the folders in it too, within PROJECT_LIMITS. With `open` (the browser's own
   * listing: the folders it has open), only the folders in it, and those read become the ones the change check reads;
   * without, a walk read once (Move to…'s folders). */
  async list(folder = "/", opts: { recursive?: boolean; open?: ReadonlySet<string> } = {}): Promise<Entry[]> {
    const lim = this.opts.limits ?? PROJECT_LIMITS, out: Entry[] = [], queue = [folder], note = !!opts.open;
    if (note) this.seen = new Map();
    let folders = 0;
    while (queue.length && folders < lim.maxFolders && out.length < lim.maxEntries) {
      const dir = queue.shift()!;
      folders++;
      for (const e of await this.read1(dir, note)) {
        if (out.length >= lim.maxEntries) break;
        out.push(e);
        if (opts.recursive && e.kind === "folder" && (!opts.open || opts.open.has(e.path))) queue.push(e.path);
      }
    }
    return out;
  }

  async stat(p: string): Promise<Entry | undefined> {
    if (p === "/") return undefined;
    return (await this.read1(parentOf(p), false)).find((e) => e.path === p);
  }

  async read(p: string): Promise<{ entry: Entry; content: Uint8Array; rev: number }> {
    const got = await this.fs.read(toProject(p));
    const entry: Entry = { path: p, kind: /\.ipynb$/i.test(p) ? "notebook" : "file", ref: p, size: got.bytes.length, created: 0, updated: 0, fid: p, ident: p, sha256: got.sha256 };
    return { entry, content: got.bytes, rev: 0 };
  }

  async readUpTo(p: string, max: number): Promise<{ entry: Entry; content: Uint8Array }> {
    const { entry, content } = await this.read(p);
    return { entry, content: content.subarray(0, max) };
  }

  /** A document's path from its ref: its ref is its path. */
  async pathOf(_kind: string, ref: string): Promise<string | undefined> { return ref; }

  /** Documents whose content is in this browser: none (the project holds them). */
  async contentIds() { return { notebook: new Set<string>(), board: new Set<string>() }; }

  /** Told when a folder last read changes (read again on a timer, PROJECT_POLL); stops when the last watcher goes. */
  watch(f: (c: unknown) => void): () => void {
    this.watchers.add(f);
    if (this.watchers.size === 1) { document.addEventListener("visibilitychange", this.onShow); this.schedule(); }
    return () => {
      this.watchers.delete(f);
      if (this.watchers.size) return;
      document.removeEventListener("visibilitychange", this.onShow);
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    };
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    const poll = this.opts.poll ?? PROJECT_POLL;
    this.timer = setTimeout(() => this.poll(), document.hidden ? poll.hidden : poll.visible);
  }

  /** Read again each folder the browser last listed; any changed: the watchers told once (public for tests). */
  async poll(): Promise<boolean> {
    if (!this.watchers.size) return false;
    let changed = false;
    try {
      for (const [dir, sig] of [...this.seen]) {
        // (a folder gone since: forgotten, a change)
        try { await this.read1(dir, true); } catch { this.seen.delete(dir); changed = true; continue; }
        if (this.seen.get(dir) !== sig) changed = true;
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
