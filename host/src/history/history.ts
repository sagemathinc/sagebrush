// TimeTravel's versions of this host's files (design/timetravel-logs.md), for every browser paired with it: one central
// place, in the host's own folder (<host folder>/history), never in the person's folders and nothing written into their
// files. The layout is the one of the encrypted drive, by the same code (web/workspace/tt-logs.ts, tt-names.ts):
//   doc/ab/cd/<history>/     the versions of one file
//   snap/ab/cd/<history>/    what that file was at some of them, whole (tt-snap.ts): a browser makes them, so that a long
//                            history is shown without reading all of it. The host keeps and gives them, and needs none
//   names/{h,p,s}/ab/c/      which history a file has; names/moves: folders renamed
// and beside it, this host's own:
//   state.json               the name of its log, the number of the last thing said of names (a commit's, in a drive), and what
//                            is being said, until it is in names/ whole: a host that stopped on the way finishes it
//   last.jsonl               what each history's file last had (size, SHA-256): how one a program moved is found again
//   given.jsonl              the ids given with files that have no versions yet: a history belongs to a file, and its path only
//                            finds it, so a browser that was away says by the id which file its versions are of
//
// Only the host writes here, one thing at a time: a log for each paired browser, with the browser's name in its first line,
// and one of its own for names. What a browser sends are lines, each with its id: one that is here is left alone.
//   - A browser may let go of its own copy only of the lines this host answers, and those are the ones it read again from
//     its disk after writing them. Every file is written beside, flushed, and renamed in; the parts one file replaces are
//     removed only after it is there.
//   - A name is a file's real path, without its first "/". One that goes to the Trash is renamed there, and back.
//   - Programs on this host can read and change this folder, as they can the person's files. So nothing read here is taken
//     on trust: links are never followed, only files by the layout's names are read, each up to a size, unpacked up to a
//     size, and each line by its sum. A piece of the index that can't be read whole is an error, never "no history".
import { constants, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, appendFileSync, closeSync, fsyncSync, openSync } from "node:fs";
import { open, readdir, lstat } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { addTo, docFolder, HISTORY_FOLDER, isId, newId, parseName, readLogs, type Line, type LogFiles, type Read } from "../../../web/workspace/tt-logs.ts";
import { kindLine, whoLine, type Kind } from "../../../web/workspace/tt-store.ts";
import { give, isPath, isSaid, Names, numbered, placed, renameFolder, type Entry, type Move } from "../../../web/workspace/tt-names.ts";
import { checkSnap, parseSnap, snapFolder } from "../../../web/workspace/tt-snap.ts";
import { realish } from "../files/place.ts";
import { isThere, readState, writeFileAtomic, writeState, type StateFormat } from "../state-file.ts";

export const LIMITS = {
  /** one packed file here (none written here is as long) */
  file: 64 << 20,
  /** the files of one folder: how many */
  files: 50_000,
  /** what one piece of the index may be, unpacked; and one history, to know which lines it has */
  index: 64 << 20, doc: 256 << 20,
  /** what comes in one sending, unpacked */
  sent: 128 << 20,
  /** one snapshot, packed and unpacked; and a history's, how many and how long together: then every second older one goes */
  snap: 16 << 20, snapText: 64 << 20, snaps: 2000, snapsAll: 2 ** 31,
  /** a line's id, in characters */
  id: 64 << 10,
  /** a file longer than this isn't looked for by its contents */
  hashed: 64 << 20,
  /** pieces of the index, and histories' ids, kept in memory */
  pieces: 128, ids: 32,
  /** ids given with files without versions, kept: the last so many files opened */
  given: 5000,
};

export type Reason = "damaged" | "forgotten" | "newer" | "refused" | "too_large" | "not_found";
/** Why a history can't be read or written: `reason` for the page to act on. In each case the browser keeps what it has. */
export class HistoryError extends Error { constructor(readonly reason: Reason, message: string) { super(message); } }

type State = { log: string; head: number; /** said of names, with their numbers, and not known to be in names/ yet */ say?: (Entry | Move)[] };
/** (numbers a host could really have reached: a line that says more isn't this host's) */
const HEAD_MAX = 2 ** 48;
const STATE: StateFormat<State | null> = {
  name: "history", version: 1, initial: () => null,
  check: (d) => {
    const s = d as State;
    if (!s || !isId(s.log) || !Number.isSafeInteger(s.head) || s.head < 0 || s.head > HEAD_MAX) throw new Error("not a log's name and a number");
    if (s.say !== undefined && !(Array.isArray(s.say) && s.say.every((x) => isSaid(x, s.head)))) throw new Error("not what is said of names");
    return { log: s.log, head: s.head, ...(s.say?.length ? { say: s.say } : {}) };
  },
};
type Last = { h: string; path: string; size: number; sha: string };
/** One file of a history, as a browser is told of it. */
export type Part = { name: string; size: number; etag: string };
type Listed = { parts: Part[]; /** things here that this app doesn't know */ unknown: number };
/** …and its snapshots, if they were asked for */
type Given = Listed & { snaps?: Part[] };

/** The name a file has in the index, or null: one that can't have a history. */
export const nameOf = (real: string): string | null => { const n = real.replace(/^\/+/, ""); return isPath(n) ? n : null; };

export class Histories {
  private readonly root: string;
  private state: State | null = null;
  private opened = false;
  private queue: Promise<unknown> = Promise.resolve();
  /** said of names and not written yet (a disk that was full): goes with the next */
  private mine: (Entry | Move)[] = [];
  private pieces = new Map<string, { sig: string; lines: Line[] }>();
  private ids = new Map<string, { sig: string; ids: Set<string> }>();
  private last = new Map<string, Last>();
  private paths = new Map<string, string>();
  private copies: { from: string; to: string }[] = [];
  private seen = new Map<string, string>();
  /** ids given with files without versions, both ways */
  private given = new Map<string, string>();
  private givenTo = new Map<string, string>();
  /** …more were given than are kept */
  private letGo = false;
  private listeners = new Set<(path: string, by?: string) => void>();
  constructor(private readonly o: { dir: string; log?: (s: string) => void }) { this.root = join(o.dir, "history"); }

  /** Told of a file whose history has new lines (`by`: the connection they came on). */
  onChange(f: (path: string, by?: string) => void): () => void { this.listeners.add(f); return () => this.listeners.delete(f); }

  /** One thing at a time, in the order asked. */
  private one<T>(f: () => Promise<T>): Promise<T> {
    const r = this.queue.then(async () => { await this.open(); return f(); });
    this.queue = r.catch(() => {});
    return r;
  }
  /** When all that was asked is done. */
  async idle(): Promise<void> { for (let q; q !== this.queue; ) { q = this.queue; await q; } }

  // ---- this folder's files
  private at(folder: string): string { return join(this.root, folder.slice(HISTORY_FOLDER.length + 1)); }
  /** Whether a folder here is where its name says: no link on the way (a program could have put one). */
  private plain(dir: string): boolean {
    try { return realpathSync(dir) === join(realpathSync(this.root), dir.slice(this.root.length + 1)); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return false; throw e; }
  }
  private async list(folder: string, known: (name: string) => unknown = parseName): Promise<Listed> {
    const dir = this.at(folder), out: Listed = { parts: [], unknown: 0 };
    if (!isThere(dir)) return out;
    if (!this.plain(dir)) throw new HistoryError("damaged", "a folder of this host's histories is a link");
    const names = (await readdir(dir)).filter((n) => !n.startsWith(".")).sort();
    if (names.length > LIMITS.files) throw new HistoryError("too_large", "this history has too many files");
    for (const name of names) {
      const st = await lstat(join(dir, name)).catch(() => null);
      if (!st) continue;
      if (!st.isFile() || !known(name)) out.unknown++;
      else out.parts.push({ name, size: st.size, etag: `${st.ino}-${st.size}-${st.mtimeMs}-${st.ctimeMs}` });
    }
    return out;
  }
  /** A slice of a file here; null: there's none. Never through a link, and nothing but a file. */
  private async bytes(folder: string, name: string, offset = 0, length = LIMITS.file): Promise<{ data: Uint8Array; size: number; etag: string } | null> {
    if (!(parseName(name) || parseSnap(name)) || !this.plain(this.at(folder))) return null;
    let f;
    try { f = await open(join(this.at(folder), name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); }
    catch (e) { const c = (e as NodeJS.ErrnoException).code; if (c === "ENOENT") return null; throw new HistoryError("damaged", `a file of this host's histories can't be read (${c ?? "error"})`); }
    try {
      const st = await f.stat();
      if (!st.isFile()) throw new HistoryError("damaged", "something in this host's histories isn't a file");
      if (st.size > LIMITS.file) throw new HistoryError("too_large", "a file of this host's histories is too long");
      const data = new Uint8Array(Math.max(0, Math.min(length, st.size - offset)));
      for (let at = 0; at < data.length; ) {
        const { bytesRead } = await f.read(data, at, data.length - at, offset + at);
        if (!bytesRead) throw new HistoryError("damaged", "a file of this host's histories changed while it was read");
        at += bytesRead;
      }
      return { data, size: st.size, etag: `${st.ino}-${st.size}-${st.mtimeMs}-${st.ctimeMs}` };
    } finally { await f.close(); }
  }
  private async files(folder: string, names: string[]): Promise<LogFiles> {
    const out: LogFiles = new Map();
    for (const n of names) { const b = await this.bytes(folder, n); if (b) out.set(n, b.data); }
    return out;
  }
  /** New files in, whole, and then the ones they replace out. */
  private async write(folder: string, write: LogFiles, remove: string[]) {
    const dir = this.at(folder);
    let up = dir;
    while (!isThere(up) && up !== this.root) up = dirname(up);
    if (up !== this.root && !this.plain(up)) throw new HistoryError("damaged", "a folder of this host's histories is a link");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!this.plain(dir)) throw new HistoryError("damaged", "a folder of this host's histories is a link");
    // (long texts first: a line that names one is never there without it)
    const last = (n: string) => Number("log" in (parseName(n) ?? {}));
    for (const [name, bytes] of [...write].sort(([a], [b]) => last(a) - last(b))) {
      const tmp = join(dir, `.${randomBytes(6).toString("hex")}.part`);
      const f = await open(tmp, "wx", 0o600);
      try { await f.writeFile(bytes); await f.sync(); } catch (e) { await f.close(); rmSync(tmp, { force: true }); throw e; }
      await f.close();
      try { renameSync(tmp, join(dir, name)); } catch (e) { rmSync(tmp, { force: true }); throw e; }
    }
    if (write.size) flushFolder(dir);
    for (const name of remove) if (parseName(name) || parseSnap(name)) rmSync(join(dir, name), { force: true });
  }
  /** Lines added to a log in a folder. `bigs`: the files of the long texts among them, which may be there. What was
   *  written, by its names. */
  private async add(folder: string, log: string, lines: Line[], bigs: string[] = []): Promise<{ wrote: string[]; tooLong: string[] }> {
    const names = (await this.list(folder)).parts.map((p) => p.name);
    const own = names.filter((n) => { const p = parseName(n)!; return "log" in p ? p.log === log : bigs.includes(n); });
    // (no `damaged`: the host keeps no other copy of what it wrote, so a damaged part is left as it is, and said)
    const plan = await addTo(await this.files(folder, own), log, lines);
    await this.write(folder, plan.write, plan.remove);
    return { wrote: [...plan.write.keys()], tooLong: plan.tooLong };
  }

  // ---- the index
  private async open() {
    if (this.opened) return;
    const file = join(this.root, "state.json");
    let s: State | null;
    try { s = readState(file, STATE); }
    catch (e) { throw new HistoryError(/newer host/.test((e as Error).message) ? "newer" : "damaged", `this host's histories can't be opened: ${(e as Error).message.replace(/^.*?: /, "")}`); }
    if (!s) {
      // (none, or its file was lost: then a new log, numbered after all that was said)
      s = { log: newId(), head: await this.highest() };
      mkdirSync(this.root, { recursive: true, mode: 0o700 });
      writeState(file, STATE, s);
    }
    this.state = s;
    await this.readLast();
    await this.readGiven();
    this.opened = true;
  }
  private async highest(): Promise<number> {
    let head = 0;
    const names = join(this.root, "names");
    if (!isThere(names)) return 0;
    const under = async (dir: string, depth: number) => {
      if (depth) {
        for (const e of await readdir(dir, { withFileTypes: true })) if (e.isDirectory()) await under(join(dir, e.name), depth - 1);
        return;
      }
      const { lines } = await this.piece(`${HISTORY_FOLDER}/${dir.slice(this.root.length + 1)}`);
      for (const l of lines.values()) { const at = (l.at as { at?: unknown } | null)?.at; if (Number.isSafeInteger(at) && (at as number) <= HEAD_MAX) head = Math.max(head, at as number); }
    };
    for (const [d, depth] of [["h", 2], ["moves", 0]] as const) if (isThere(join(names, d))) await under(join(names, d), depth);
    return head;
  }
  private async piece(folder: string): Promise<Read> {
    const l = await this.list(folder), r = await readLogs(await this.files(folder, l.parts.map((p) => p.name)), { unpacked: LIMITS.index });
    return l.unknown ? { ...r, unread: [...r.unread, "?"] } : r;
  }
  private lines = async (folder: string): Promise<Line[]> => {
    const l = await this.list(folder), sig = sigOf(l), was = this.pieces.get(folder);
    if (was?.sig === sig) { this.pieces.delete(folder); this.pieces.set(folder, was); return was.lines; }
    const r = await this.piece(folder);
    if (r.damaged.length || r.unread.length) throw new HistoryError("damaged", "a part of this host's list of histories can't be read");
    const lines = [...r.lines.values()];
    keep(this.pieces, folder, { sig, lines }, LIMITS.pieces);
    return lines;
  };
  private names(): Names { return new Names(this.lines, this.state!.head, [...(this.state!.say ?? []), ...this.mine]); }
  /** What was said of names, written: numbered after all that was said before. First all of it with its number, in one file,
   *  as each line goes to more than one place: what a full disk or a stop leaves undone is known from there, and done next. */
  private async say() {
    await this.saying();
    if (!this.mine.length) return;
    const head = this.state!.head + 1, now: State = { log: this.state!.log, head, say: numbered(this.mine, head, this.state!.log) };
    writeState(join(this.root, "state.json"), STATE, now);
    this.state = now;
    this.mine = [];
    await this.saying();
  }
  private async saying() {
    if (!this.state!.say) return;
    const by = new Map<string, Line[]>(), { log, head } = this.state!;
    for (const x of this.state!.say) for (const { folder, line } of await placed(x)) by.set(folder, [...(by.get(folder) ?? []), line]);
    for (const [folder, lines] of by) {
      const there = new Set((await this.lines(folder).catch(() => [])).map((l) => l.id)), more = lines.filter((l) => !there.has(l.id));
      if (more.length) await this.add(folder, log, more);
    }
    this.state = { log, head };
    // (not written: done again after a restart, which changes nothing)
    try { writeState(join(this.root, "state.json"), STATE, this.state); } catch {}
  }

  // ---- what each file last had
  private async readLast() {
    const f = join(this.root, "last.jsonl"), rows = await this.rows("last.jsonl") as Last[];
    for (const x of rows) if (isId(x?.h) && isPath(x.path) && Number.isSafeInteger(x.size) && x.size > 0 && /^[0-9a-f]{64}$/.test(x.sha)) this.has({ h: x.h, path: x.path, size: x.size, sha: x.sha });
    if (rows.length > 1000 + 4 * this.last.size) try { writeFileAtomic(f, [...this.last.values()].map((x) => JSON.stringify(x) + "\n").join("")); } catch {}
  }
  // ---- the ids given with files
  private async rows(name: string): Promise<unknown[]> {
    const f = join(this.root, name);
    try { if (!lstatSync(f).isFile() || lstatSync(f).size > LIMITS.file) return []; const h = await open(f, "r"); try { return (await h.readFile("utf8")).split("\n").filter(Boolean).flatMap((r) => { try { return [JSON.parse(r)]; } catch { return []; } }); } finally { await h.close(); } } catch { return []; }
  }
  private async readGiven() {
    const rows = await this.rows("given.jsonl") as { h?: unknown; path?: unknown }[];
    this.letGo = rows.some((x) => x?.h === null);
    for (const x of rows) if (isId(x?.h)) this.gives(x.h, isPath(x.path) ? x.path : null);
    if (rows.length > 1000 + 4 * this.given.size) try { writeFileAtomic(join(this.root, "given.jsonl"), [...this.given.entries(), ...(this.letGo ? [[null, null]] : [])].map(([path, h]) => JSON.stringify({ h, path }) + "\n").join("")); } catch {}
  }
  /** `h` is the id of the file at `path` now; null: of none any more. */
  private gives(h: string, path: string | null) {
    const was = this.givenTo.get(h), other = path === null ? undefined : this.given.get(path);
    if (was !== undefined) this.given.delete(was);
    if (other !== undefined) this.givenTo.delete(other);
    this.givenTo.delete(h);
    if (path === null) return;
    this.given.set(path, h); this.givenTo.set(h, path);
    if (this.given.size > LIMITS.given) { const [p, first] = this.given.entries().next().value!; this.given.delete(p); this.givenTo.delete(first); if (!this.letGo) { this.letGo = true; this.giveRow({ h: null, path: null }); } }
  }
  private giveId(h: string, path: string | null) {
    this.gives(h, path);
    this.giveRow({ h, path });
  }
  private giveRow(x: { h: string | null; path: string | null }) { try { appendFileSync(join(this.root, "given.jsonl"), JSON.stringify(x) + "\n", { mode: 0o600 }); } catch {} }
  /** What was given with the files at `from`, and in it, is theirs at `to`. */
  private givenMoved(from: string, to: string) {
    for (const [p, h] of [...this.given]) if (p === from || p.startsWith(from + "/")) this.giveId(h, to + p.slice(from.length));
  }
  /** …which are gone, and something else is there now: a first version of theirs that comes later is still theirs. */
  private givenGone(path: string) { this.givenMoved(path, `${GONE}/${newId()}`); }
  private has(x: Last) { const was = this.last.get(x.h); if (was && this.paths.get(was.path) === x.h) this.paths.delete(was.path); this.last.set(x.h, x); this.paths.set(x.path, x.h); }
  private async look(path: string): Promise<{ size: number; sha: string; etag: string } | null> {
    let f;
    try { f = await open("/" + path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); } catch { return null; }
    try {
      const st = await f.stat();
      if (!st.isFile() || !st.size || st.size > LIMITS.hashed) return null;
      const etag = `${st.ino}-${st.size}-${st.mtimeMs}-${st.ctimeMs}`;
      if (this.seen.get(path) === etag) return { size: st.size, sha: "", etag };
      const b = await f.readFile();
      return b.length === st.size ? { size: b.length, sha: createHash("sha256").update(b).digest("hex"), etag } : null;
    } catch { return null; } finally { await f.close(); }
  }
  /** What the file of a history has now, written down if it's new. (It's only for finding it again: a failure is no harm.) */
  private async note(h: string, path: string) {
    const was = this.last.get(h);
    if (was?.path !== path) this.seen.delete(path);
    const x = await this.look(path);
    if (!x?.sha) return;
    keep(this.seen, path, x.etag, 2000);
    if (was?.path === path && was.sha === x.sha) return;
    const l: Last = { h, path, size: x.size, sha: x.sha };
    this.has(l);
    try { appendFileSync(join(this.root, "last.jsonl"), JSON.stringify(l) + "\n", { mode: 0o600 }); } catch {}
  }
  /** The history of a file that has none by its name: one whose file is gone, and last had exactly these bytes. Two such, and
   *  nothing is guessed. */
  private async found(path: string): Promise<string | undefined> {
    let size = 0;
    try { const st = lstatSync("/" + path); size = st.isFile() ? st.size : 0; } catch {}
    const like = size ? [...this.last.values()].filter((x) => x.size === size && x.path !== path) : [];
    if (!like.length) return;
    this.seen.delete(path);
    const now = await this.look(path), names = this.names(), out: string[] = [];
    for (const x of like) {
      if (x.sha !== now?.sha) continue;
      const e = await names.entry(x.h);
      if (e && "path" in e && e.path === x.path && !isThere("/" + e.path) && (await names.at(e.path)) === x.h) out.push(x.h);
    }
    if (out.length !== 1) return;
    this.mine.push(await give(names, this.mine, this.state!.log, out[0], path));
    await this.say();
    this.o.log?.(`[history] found the history of ${basename(path)} by its contents`);
    return out[0];
  }

  // ---- what happens to files here (files/place.ts tells it, after it's done)
  /** Renamed or moved, to the Trash and back too: real paths. */
  moved(from: string, to: string): void {
    // (looked at now: by the time it's written down it may have another name again)
    const f = nameOf(from), t = nameOf(to), st = lstatSync(to, { throwIfNoEntry: false });
    void this.quiet(async () => {
      if (!f || !t) return;
      const names = this.names(), h = st?.isDirectory() ? undefined : await names.at(f);
      const folder = st ? st.isDirectory() : !h;
      this.givenGone(t);
      this.givenMoved(f, t);
      if (!this.state!.head) return;
      await this.vacant(t, folder);
      if (folder) this.mine.push(renameFolder(this.mine, this.state!.log, f, t));
      else if (h && (!st || st.isFile())) this.mine.push(await give(names, this.mine, this.state!.log, h, t));
      this.lastMoved(f, t);
      await this.say();
    });
  }
  /** Copied, to where nothing was: the copy has no history until its first version, which says whose copy it is. One that a
   *  file had there before, which another program took away, stays that file's, as one that is gone. */
  copied(from: string, to: string): void {
    const f = nameOf(from), t = nameOf(to), folder = !!lstatSync(to, { throwIfNoEntry: false })?.isDirectory();
    if (!f || !t) return;
    this.copies.push({ from: f, to: t }); if (this.copies.length > 200) this.copies.shift();
    void this.quiet(async () => {
      this.givenGone(t);
      if (!this.state!.head) return;
      await this.vacant(t, folder);
      await this.say();
    });
  }
  /** Made through this host, where nothing was: a file of its own, whatever a file had there that another program took away.
   *  That is how it's told from a save: an editor that writes a new file and renames it over the old one never leaves the name
   *  free, nor does a write of this host's to a file that is there (wrote); one that takes the old file away first and writes
   *  the new one itself isn't seen here, and its history goes on by its name. */
  made(path: string): void {
    const p = nameOf(path);
    if (!p) return;
    void this.quiet(async () => {
      this.givenGone(p);
      if (!this.state!.head) return;
      await this.vacant(p, false);
      await this.say();
    });
  }
  /** Something came to `path`, where nothing was: a history that is still said to be there is of a file that is gone. */
  private async vacant(path: string, folder: boolean) {
    if (!folder && !(await this.names().at(path))) return;
    const to = `${GONE}/${newId()}`;
    this.mine.push(renameFolder(this.mine, this.state!.log, path, to));
    this.lastMoved(path, to);
  }
  private lastMoved(from: string, to: string) {
    const l = [...this.last.values()].filter((x) => x.path === from || x.path.startsWith(from + "/")).map((x) => ({ ...x, path: to + x.path.slice(from.length) }));
    for (const x of l) this.has(x);
    if (l.length) try { appendFileSync(join(this.root, "last.jsonl"), l.map((x) => JSON.stringify(x) + "\n").join(""), { mode: 0o600 }); } catch {}
  }
  /** Written through this host: what it has now, if it has a history. */
  wrote(path: string): void {
    const p = nameOf(path);
    if (p && this.paths.has(p)) void this.quiet(async () => { const h = this.paths.get(p); if (h) await this.note(h, p); });
  }
  private async quiet(f: () => Promise<void>) {
    // (a host with no history yet has nothing to say of names, and makes no folder for it)
    if (!this.opened && !isThere(join(this.root, "state.json"))) return;
    try { await this.one(f); } catch (e) { this.o.log?.(`[history] ${(e as Error)?.message ?? e}`); }
  }

  // ---- for the person's browsers
  /** The history of a file, by its name. Of one that isn't there any more: the history that had this name last, wherever its
   *  file is now, for a browser may not know yet that it was moved. */
  private async of(path: string): Promise<{ h: string; path: string } | null> {
    const names = this.names(), h = await names.at(path);
    if (h) return { h, path };
    const f = await this.found(path);
    if (f) return { h: f, path };
    if (isThere("/" + path)) return null;
    return (await names.was(path)) ?? null;
  }
  /** Of these files, those that have a history by their names. */
  which(paths: string[]): Promise<string[]> {
    return this.one(async () => { const names = this.names(), out: string[] = []; for (const p of paths) if (await names.at(p)) out.push(p); return out; });
  }
  /** The files of a file's history, and what it is called now; `as`: it has none, and the id one will have. `snaps`: its
   *  snapshots too, by their names and sizes. */
  read(path: string, snaps = false): Promise<({ h: string; path: string } & Given) | { as: string } | null> {
    return this.one(async () => {
      const it = await this.of(path);
      if (!it) {
        if (!lstatSync("/" + path, { throwIfNoEntry: false })?.isFile()) return null;
        const as = this.given.get(path) ?? newId();
        if (!this.given.has(path)) this.giveId(as, path);
        return { as };
      }
      if (it.path === path) await this.note(it.h, path);
      return { h: it.h, path: "/" + it.path, ...(await this.list(docFolder(it.h))), ...(snaps ? { snaps: await this.snaps(it.h) } : {}) };
    });
  }
  /** …of a history by its name; null: there is none. */
  readOf(h: string, snaps = false): Promise<Given | null> { return this.one(async () => { const l = await this.list(docFolder(h)); return l.parts.length || l.unknown ? { ...l, ...(snaps ? { snaps: await this.snaps(h) } : {}) } : null; }); }
  /** A history's snapshots. (It is read without them too: where they can't be listed there are none.) */
  private async snaps(h: string): Promise<Part[]> {
    try { return (await this.list(snapFolder(h), parseSnap)).parts.filter((p) => p.size <= LIMITS.snap); }
    catch (e) { this.o.log?.(`[history] snapshots: ${(e as Error).message}`); return []; }
  }
  /** A snapshot a browser made, kept beside the history it is of: whether it's there, read again from this disk. False: this
   *  host has no such history (any more). One that is there is never written again. Where there are too many, every second of
   *  the older ones makes room, never the two newest: nothing is lost with one, a history is read from its versions. */
  async snap(h: string, name: string, data: Uint8Array): Promise<boolean> {
    if (data.length > LIMITS.snap) throw new HistoryError("too_large", "this snapshot is too long");
    if (!parseSnap(name) || !(await checkSnap(name, data, LIMITS.snapText))) throw new HistoryError("refused", "what came isn't a snapshot: nothing was written");
    return this.one(async () => {
      const e = await this.names().entry(h), folder = snapFolder(h);
      if ((e && !("path" in e)) || !(await this.list(docFolder(h))).parts.length) return false;
      const back = async () => { const b = await this.bytes(folder, name); return b && Buffer.compare(b.data, data) === 0; }, there = await back();
      if (there === false) throw new HistoryError("refused", "another snapshot has this name");
      if (there) return true;
      const { parts } = await this.list(folder, parseSnap);
      await this.write(folder, new Map([[name, data]]), tooMany(parts, data.length));
      return (await back()) === true;
    });
  }
  /** A slice of one file of a history; null: it isn't there any more (its lines are in another one: read again). */
  get(h: string, name: string, offset: number, length: number) { return this.bytes(parseSnap(name) ? snapFolder(h) : docFolder(h), name, offset, length); }

  /** Of these lines, those a history has, whole, on this disk. `bigs`: the files of the long texts among them. */
  private async held(folder: string, sent: Iterable<string>, bigs: string[]): Promise<Set<string>> {
    const l = await this.list(folder), sig = sigOf(l), there = l.parts.map((p) => p.name), parts = there.filter((n) => "log" in parseName(n)!);
    let was = this.ids.get(folder);
    if (was?.sig !== sig) {
      // (without the long texts: a line that has one isn't in it)
      was = { sig, ids: await this.idsIn(folder, parts) };
      keep(this.ids, folder, was, LIMITS.ids);
    }
    const its = there.filter((n) => bigs.includes(n)), { ids } = was;
    if (its.length && [...sent].some((id) => !ids.has(id))) for (const id of await this.idsIn(folder, [...parts, ...its])) ids.add(id);
    return ids;
  }
  private async idsIn(folder: string, names: string[]): Promise<Set<string>> {
    try { return new Set((await readLogs(await this.files(folder, names), { unpacked: LIMITS.doc })).lines.keys()); }
    // (a line twice is no harm, one not taken would be)
    catch (e) { this.o.log?.(`[history] ${(e as Error).message}: lines are added without a look for those there`); return new Set(); }
  }
  /** Lines of a file's versions, added to its history, which is begun if it has none. `sent`: as a browser packs them, a
   *  folder of a log. `who`: the paired browser. The ids that are in this host's files, read again: the browser keeps the
   *  others. `all`: false if they aren't all it has of the file. Then a history without a log of its isn't the one it sent
   *  the others to (this folder was lost, or another file has the name): null, and it's to send them all. `h`: the file they
   *  are of, by its id, as this host gave it: then they go to its history, wherever it is by now, and never to that of
   *  another one that has its name. */
  async append(path: string, kind: Kind, sent: LogFiles, who: { key: string; name: string }, o: { by?: string; all?: boolean; h?: string } = {}): Promise<{ h: string; path: string; kept: string[]; tooLong: string[] } | null> {
    let got: Read;
    try { got = await readLogs(sent, { unpacked: LIMITS.sent }); } catch (e) { throw new HistoryError("too_large", (e as Error).message); }
    if (got.damaged.length || got.unread.length) throw new HistoryError("refused", "what came isn't as it was sent: nothing was written");
    // (whose a log is, this host says)
    const tooLong: string[] = [], ids: string[] = [];
    for (const id of [...got.lines.keys()]) if (id.length > LIMITS.id || id.startsWith("w ")) { tooLong.push(id); got.lines.delete(id); } else ids.push(id);
    return this.one(async () => {
      const log = createHash("sha256").update(`${this.state!.log} ${who.key}`).digest("hex").slice(0, 32), known = o.h === undefined ? null : await this.its(o.h);
      // (an id this host never gave: its folder was lost, so by the name, as for a browser that knows none. One it may have
      //  let go of, as it gave so many since: never into the history of whatever has that name now)
      const other = o.h !== undefined && !known && this.letGo, had = known ?? (other ? null : await this.of(path));
      if (o.all === false && !(had && (await this.list(docFolder(had.h))).parts.some((p) => p.name.startsWith(log + ".")))) return null;
      const it = had ?? (other ? { h: o.h!, path: `${GONE}/${newId()}`, begun: true } : { h: this.given.get(path) ?? newId(), path, begun: true });
      if ("begun" in it) this.mine.push(await give(this.names(), this.mine, this.state!.log, it.h, it.path, await this.copyOf(it.path)));
      await this.say();
      if (this.givenTo.has(it.h)) this.giveId(it.h, null);
      const folder = docFolder(it.h);
      const bigs = [...sent.keys()].filter((n) => "big" in parseName(n)!), its = [kindLine(kind), whoLine({ log, name: who.name })];
      const held = await this.held(folder, ids, bigs), fresh = [...got.lines.values()].filter((l) => !held.has(l.id));
      const kept = new Set(ids.filter((id) => held.has(id)));
      if (fresh.length) {
        const did = await this.add(folder, log, [...its.filter((l) => !held.has(l.id)), ...fresh], bigs);
        tooLong.push(...did.tooLong);
        const now = await this.list(folder), back = await this.idsIn(folder, now.parts.map((p) => p.name).filter((n) => did.wrote.includes(n) || bigs.includes(n)));
        for (const { id } of fresh) if (back.has(id)) kept.add(id);
        // (known from here on without reading all of it again, as long as nobody else writes there)
        keep(this.ids, folder, { sig: sigOf(now), ids: held }, LIMITS.ids);
        for (const id of back) held.add(id);
      }
      await this.note(it.h, it.path);
      if (fresh.length) for (const f of this.listeners) try { f("/" + it.path, o.by); } catch {}
      return { h: it.h, path: "/" + it.path, kept: [...kept], tooLong };
    });
  }
  /** The history with this id, or that a file given it is to have; null: this host doesn't know it. */
  private async its(h: string): Promise<{ h: string; path: string; begun?: true } | null> {
    const e = await this.names().entry(h), path = this.givenTo.get(h);
    if (e && !("path" in e)) throw new HistoryError("forgotten", "this file's history was deleted");
    return e ? { h, path: e.path } : path !== undefined ? { h, path, begun: true } : null;
  }
  private async copyOf(path: string): Promise<string | undefined> {
    for (const c of this.copies.toReversed()) {
      const from = path === c.to ? c.from : path.startsWith(c.to + "/") ? c.from + path.slice(c.to.length) : null;
      if (from !== null) return this.names().at(from);
    }
  }
}

/** Where the index says the files are whose place was taken while they were gone: no folder of this host's. */
const GONE = ".gone";
/** Which of a history's snapshots make room for one of this size. */
function tooMany(parts: Part[], size: number): string[] {
  let stay = parts.map((p) => ({ ...p, at: parseSnap(p.name)! })).sort((a, b) => a.at.lines - b.at.lines || (a.at.time < b.at.time ? -1 : 1));
  while (stay.length > 2 && (stay.length >= LIMITS.snaps || stay.reduce((n, p) => n + p.size, size) > LIMITS.snapsAll)) { const old = stay.length - 2; stay = stay.filter((_, i) => i >= old || i % 2); }
  const its = new Set(stay.map((p) => p.name));
  return parts.map((p) => p.name).filter((n) => !its.has(n));
}
const sigOf = (l: Listed) => l.parts.map((p) => `${p.name} ${p.etag}`).join("\n") + `\n${l.unknown}`;
function keep<K, V>(m: Map<K, V>, k: K, v: V, most: number) { m.delete(k); m.set(k, v); if (m.size > most) m.delete(m.keys().next().value!); }
function flushFolder(dir: string) { try { const d = openSync(dir, "r"); try { fsyncSync(d); } finally { closeSync(d); } } catch {} }
/** A person's path as the index names it: its real path, a file that is gone too. Throws what `realish` does. */
export const realName = (abs: string): string | null => nameOf(realish(abs));
