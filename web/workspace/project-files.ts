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
// - Writes (milestone M2, S7's first set): New folder, Rename and Move, and Move to Trash, through the session's mkdir,
//   rename and trash, only when the session can write (caps.write) and gives those verbs (`can`). Rename and Trash carry
//   the version the browser's latest listing showed (ifVersion), so a file or folder changed elsewhere since is never
//   moved: the service refuses it (CONFLICT) and the browser says so and reads the folder again. Every refusal is said in
//   words (said). New file, Upload, Duplicate, Restore and Empty Trash stay refused, and the browser offers none of them.
import { WorkspaceError, type Entry } from "./api";
import { TRASH, nameOf, parentOf } from "./paths";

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
  rename(from: string, to: string, opts?: { ifVersion?: string }): Promise<void>;
  trash(path: string, opts?: { ifVersion?: string }): Promise<{ trashedAs: string }>;
  mkdir(path: string): Promise<void>;
  unlink(path: string): Promise<void>;
};
/** What the tree reads of them (M1), and the write verbs it uses where the session gives them (M2). */
export type FileSync = Pick<CocalcFiles, "list" | "read"> & Partial<Pick<CocalcFiles, "mkdir" | "rename" | "trash">>;
/** The writes the browser may offer on a project's files (S7's first set). */
export type ProjectWrite = "mkdir" | "rename" | "trash";
const WRITES: readonly ProjectWrite[] = ["mkdir", "rename", "trash"];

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
const notHere = () => new WorkspaceError("invalid", "Files in this project can't be changed here yet: open the project in CoCalc to change them");
const readOnly = () => Promise.reject(notHere());

/** A refusal from the project's file service (S2's codes) as the browser's error, in words, beginning with `what` (the
 * item, as the person knows it). A WorkspaceError passes as it is. */
export function said(e: unknown, what: string): WorkspaceError {
  if (e instanceof WorkspaceError) return e;
  const code = (e as { code?: string } | null)?.code, retry = (e as { retryMs?: number } | null)?.retryMs;
  const later = typeof retry === "number" && retry > 0 ? `try again in ${Math.max(1, Math.ceil(retry / 1000))} s` : "try again in a moment";
  switch (code) {
    case "CONFLICT": return new WorkspaceError("conflict", `${what} was changed elsewhere since this list was read: nothing was changed, and the list is read again`);
    case "EEXIST": return new WorkspaceError("exists", `${what}: that name is already taken there`);
    case "NOT_FOUND": return new WorkspaceError("missing", `${what} is no longer there: moved or deleted elsewhere`);
    case "OFFLINE": return new WorkspaceError("busy", `${what}: the project can't be reached (offline); try again once you're connected`);
    case "AUTH_LAPSED": return new WorkspaceError("busy", `${what}: your CoCalc sign-in has lapsed; sign in again, then try again`);
    case "PROJECT_MOVING": case "PROJECT_NOT_RESIDENT": return new WorkspaceError("busy", `${what}: the project is starting or moving; ${later}`);
    case "RATE_LIMITED": return new WorkspaceError("busy", `${what}: too many changes at once; ${later}`);
    case "ARCHIVED": return new WorkspaceError("busy", `${what}: the project is archived; open it in CoCalc to restore it`);
    case "DISK_FULL": return new WorkspaceError("storage", `${what}: the project's disk is full`);
    case "SYMLINK": return new WorkspaceError("invalid", `${what} is a link (symlink), which can't be changed here; change it in CoCalc`);
    case "BAD_PATH": return new WorkspaceError("invalid", `${what}: that name can't be used here`);
    case "TOO_LARGE": return new WorkspaceError("limit", `${what} is too large`);
    default: return new WorkspaceError("busy", `${what}: ${String((e as Error | null)?.message ?? e ?? "the project refused")}`);
  }
}
// (what a folder shows: no dot-names, what the service lets through under .local being Sagebrush's own, shown as Trash)
const shownOf = (got: Listed[]) => got.filter((x) => !x.name.startsWith(".") && !x.name.includes("/"));
const sigOf = (shown: Listed[]) => shown.map((x) => `${x.name}\0${x.isDir ? 1 : 0}\0${x.version}`).sort().join("\n");
// (a folder in the change check that couldn't be read last time: any read after it tells the watchers)
const UNREAD = "\0unread";
const joinProject = (where: string, name: string) => (where === "" ? name : where + "/" + name);
// (an entry's fid: its path and the version listed; versionIn reads the version back, only for that same path)
const fidOf = (path: string, version: string) => (version ? `${path}\n${version}` : path);
const versionIn = (fid: string | undefined, path: string): string | undefined => (fid?.startsWith(path + "\n") ? fid.slice(path.length + 1) : undefined);
const listedKind = (x: Listed, name: string): Entry["kind"] => (x.isDir ? "folder" : /\.ipynb$/i.test(name) ? "notebook" : "file");

export class ProjectFiles {
  /** The browser's mark for a project's files (browser.ts). */
  readonly project = true;
  /** Who acts: the person at the page (agents come through the page, plan §3 S11). */
  readonly actor = "person";
  /** The writes the browser may offer: those the session gives, when it can write (opts.write, the session's caps.write). */
  readonly can: ReadonlySet<ProjectWrite>;
  /** Whether the browser offers any write at all (then only those in `can`). */
  get writable(): boolean { return this.can.size > 0; }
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

  constructor(private fs: FileSync, private opts: { poll?: typeof PROJECT_POLL; limits?: typeof PROJECT_LIMITS; write?: boolean } = {}) {
    this.can = new Set(opts.write === true ? WRITES.filter((v) => typeof fs[v] === "function") : []);
  }

  private entry(dir: string, x: Listed): Entry {
    const path = dir === "/" ? "/" + x.name : dir + "/" + x.name;
    const kind = x.isDir ? "folder" : /\.ipynb$/i.test(x.name) ? "notebook" : "file";
    // (a notebook's ref is its path: the page opens it by path; ids aren't kept by the project, so a path is all there is.
    //  No time: list() gives none, so the browser shows no times and no Recent)
    // (fid: the path and the version this listing showed, so a write on this row acts only on what the person saw:
    //  versionIn; a file replaced or changed elsewhere since is a new fid)
    return { path, kind, ref: x.isDir ? null : path, size: x.isDir ? undefined : x.size, created: 0, updated: 0, fid: fidOf(path, x.version), ident: path };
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
    if (!opts.open) return this.walk(folder, where, opts, false).catch((e) => { throw said(e, "The project's folders"); });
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
    const got = shownOf(await this.fs.list(toProject(dir)).catch((e) => { if ((e as any)?.code === "NOT_FOUND") return []; throw said(e, `\u201c${nameOf(p)}\u201d`); }));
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

  // (a folder's entries as the service lists them now, dot-names hidden; a folder that isn't there has none)
  private async listedNow(folder: string): Promise<Listed[]> {
    try { return shownOf(await this.fs.list(toProject(folder))); } catch (e) { if ((e as any)?.code === "NOT_FOUND") return []; throw e; }
  }

  // (the version of `p` the person acted on: the row's own (its fid, from the listing that drew it), else the browser's
  //  latest listing of its folder if that read succeeded; never a fresh read, which would be whatever is there now.
  //  Not known: refused, nothing changed)
  private seen(p: string, fid?: string): { version: string; kind?: Entry["kind"] } {
    const fromRow = versionIn(fid, p);
    if (fromRow !== undefined) return { version: fromRow };
    const name = nameOf(p), rec = this.records.get(toProject(parentOf(p)));
    const x = rec && rec.sig !== UNREAD ? rec.shown.find((y) => y.name === name) : undefined;
    if (!x) throw new WorkspaceError("conflict", `\u201c${name}\u201d isn't in the list as last read: read the list again`);
    return { version: x.version, kind: listedKind(x, name) };
  }

  // (a page's veto on a Trash (the open document, TrashGate): asked just before the move, as the workspace asks it)
  private static async gate(g: { still?: () => boolean | Promise<boolean>; recheck?: () => boolean } | undefined) {
    if (g?.still && !(await g.still())) throw new WorkspaceError("conflict", "the page changed meanwhile (a document in it was opened), so it wasn't moved to Trash");
    if (g?.recheck && !g.recheck()) throw new WorkspaceError("conflict", "the page changed meanwhile (a document in it was opened), so it wasn't moved to Trash");
  }

  private need(v: ProjectWrite) { if (!this.can.has(v)) throw notHere(); }

  /** A new folder at `p` (New folder): refused if anything has that name there already (the service's mkdir accepts an
   * existing folder, so the name is checked first). */
  async mkdir(p: string): Promise<Entry> {
    this.need("mkdir");
    const name = nameOf(p), what = `Folder \u201c${name}\u201d`;
    try {
      // (the folder it goes in: there (mkdir would make it again, recursively), and the name free in it)
      let here: Listed[];
      try { here = parentOf(p) === "/" ? shownOf(await this.fs.list("")) : shownOf(await this.fs.list(toProject(parentOf(p)))); }
      catch (e) { if ((e as any)?.code === "NOT_FOUND") throw new WorkspaceError("missing", `${what}: the folder it was to go in is no longer there`); throw e; }
      if (here.some((x) => x.name === name)) throw new WorkspaceError("exists", `${what}: that name is already taken there`);
      await this.fs.mkdir!(toProject(p));
    } catch (e) { throw said(e, what); }
    // (mkdir accepts a folder that's already there: one made elsewhere in between, with something in it, isn't taken
    //  as ours. Made but not checkable now (offline): made, as it is)
    const inside = await this.fs.list(toProject(p)).then(shownOf, () => [] as Listed[]);
    if (inside.length) throw new WorkspaceError("exists", `${what}: a folder of that name was made elsewhere just now; it's left as it is`);
    return (await this.stat(p).catch(() => undefined)) ?? this.entry(parentOf(p), { name, isDir: true, size: 0, version: "" });
  }

  /** Rename or move `from` to `to` (Rename, Move to…, a drag): only the version the person saw (ifVersion); a name
   * already taken at `to` is refused, never written over. */
  async rename(from: string, to: string, opts?: { expect?: { kind?: Entry["kind"]; fid?: string } }): Promise<Entry> {
    this.need("rename");
    const what = `\u201c${nameOf(from)}\u201d`;
    let kind: Entry["kind"] | undefined = opts?.expect?.kind, seenVersion = "";
    try {
      const seen = this.seen(from, opts?.expect?.fid);
      seenVersion = seen.version;
      kind ??= seen.kind;
      if ((await this.listedNow(parentOf(to))).some((x) => x.name === nameOf(to))) throw new WorkspaceError("exists", `${what}: \u201c${nameOf(to)}\u201d is already taken there`);
      await this.fs.rename!(toProject(from), toProject(to), { ifVersion: seen.version });
    } catch (e) { throw said(e, what); }
    // (the entry where it went, carrying the version that moved (never the read-back's: a replacement there since
    //  would read as ours, and an Undo would move it); its kind as read back, else as it was, never a guess)
    const back = await this.stat(to).catch(() => undefined);
    const k = back?.kind ?? kind ?? "file";
    return { ...(back ?? { path: to, kind: k, ref: k === "folder" ? null : to, created: 0, updated: 0, ident: to }), fid: fidOf(to, seenVersion) };
  }

  /** Move `p` to the project's Trash (only the version the person saw); the entry as it is in Trash now. */
  async remove(p: string, expect?: { kind?: Entry["kind"]; fid?: string }, _signal?: unknown, gate?: { still?: () => boolean | Promise<boolean>; recheck?: () => boolean }): Promise<Entry> {
    this.need("trash");
    const what = `\u201c${nameOf(p)}\u201d`;
    let trashedAs: string, kind: Entry["kind"] | undefined = expect?.kind;
    try {
      const seen = this.seen(p, expect?.fid);
      kind ??= seen.kind;
      await ProjectFiles.gate(gate);
      ({ trashedAs } = await this.fs.trash!(toProject(p), { ifVersion: seen.version }));
    } catch (e) { throw said(e, what); }
    // (where it went, as the project's Trash lists it (never through a project folder of its own named Trash))
    const rest = trashedAs.startsWith(PROJECT_TRASH + "/") ? trashedAs.slice(PROJECT_TRASH.length + 1) : nameOf("/" + trashedAs);
    const x = await this.fs.list(PROJECT_TRASH).then((l) => l.find((y) => y.name === rest), () => undefined);
    return x ? this.entry(TRASH, x) : { path: TRASH + "/" + rest, kind: kind ?? "file", ref: null, created: 0, updated: 0, fid: TRASH + "/" + rest, ident: TRASH + "/" + rest };
  }

  // (the writes not offered on a project's files yet (M2b): refused, and the browser offers none of them)
  createByPerson(..._: unknown[]): Promise<Entry> { return readOnly(); }
  putFile(..._: unknown[]): Promise<Entry> { return readOnly(); }
  duplicate(..._: unknown[]): Promise<Entry & { picturesLeft?: number }> { return readOnly(); }
  restore(..._: unknown[]): Promise<Entry> { return readOnly(); }
  discard(..._: unknown[]): Promise<void> { return readOnly(); }
  emptyTrash(..._: unknown[]): Promise<number> { return readOnly(); }
}
