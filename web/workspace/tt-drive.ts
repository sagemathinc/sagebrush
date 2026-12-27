// My files' histories, in the drive itself (tt-logs.ts: how they lie there; tt-names.ts: which file has which). Nothing here
// is asked of the server that a sync of files doesn't ask: encrypted objects, and a commit on top of what is there.
//
// - What browsers add goes along with the files' next push (`along`), in its commit. What is left after that, as a version
//   kept a moment after its file was sent, goes in a commit of its own once it has waited a while, or at once before a
//   sign-out (`now`).
// - It counts as there once it was read back from the drive (`confirm`), and only then is it noted, or said (`add`).
// - Which file a history is of is settled in the drive, for every browser: it is that of the file that was at a path from one
//   commit to another (tt-names.ts life), and the push that takes a file away, or puts another in its place, says so in its
//   own commit. This browser notes which of its documents is the drive's file at which path, as of the last sync
//   (tt-notes.ts FileNote): so one renamed, deleted and put back, or moved aside is known whatever was said of its path since.
//   How old a file is, or whether this browser ever sent a version of it, says nothing.
import { CloudError, type CloudClient } from "./cloud-client.ts";
import { MAX_INDEX_FILES, type Bytes, type Change, type Fetch, type Node, type Repo, type Snapshot } from "./cloud-core.ts";
import { holding, volumeFetch } from "./cloud-volume.ts";
import { addTo, bigName, docFolder, idsIn, newId, parseName, readLogs, sha256, unpack, type Line, type LogFiles } from "./tt-logs.ts";
import { snapFolder, type Listed, type Opened } from "./tt-snap.ts";
import { MOVES, Names, end, give, isPath, numbered, placed, renameFolder, type Ended, type Entry, type Move } from "./tt-names.ts";
import { Anew, Changed, NotNow, kindLine, whoLine, type Kind, type Moved, type Cut, type TtFile, type TtPlace } from "./tt-store.ts";
import type { Agreed, FileNote, Notes, Rename } from "./tt-notes.ts";
import type { Along } from "./tt-hidden.ts";

export const DRIVE = {
  /** what no push of files took along goes by itself this long after it came */
  aloneMs: 45_000,
  /** …and one that can't, again after twice as long each time, this long at most */
  mostMs: 30 * 60_000,
  /** a push of files waits this long at most for the versions of its last moment */
  gatherMs: 1_000,
  /** …and for all that goes along, while a large history is being read, say: what isn't ready goes later */
  alongMs: 8_000,
  /** …and for what must be said in its own commit, which asks nothing of Cloud */
  leastMs: 8_000,
  /** …read back this long after a sync */
  readMs: 3_000,
  /** no push of its own with this few places left in the drive's index: each takes one, and the next push of files, which makes
   *  many index files one (cloud-volume.ts fewer), must have its own */
  room: 50,
  /** how much goes in one commit (packed), and is held in memory of the packs read */
  bytes: 8 << 20, held: 16 << 20,
  /** what this browser's log there has already is looked for so far back from its end (packed bytes), and as far as was sent last:
   *  the rest is noted to be there, and a line twice is no harm */
  look: 256 << 10,
  /** one asked for now whose file isn't in the drive yet is looked at again this long after, this many times */
  soonMs: 1_500, soon: 12,
  /** so many of the commits this browser's files agreed with the drive at are kept, each with when that was: of versions older
   *  than all of them that wait still, it isn't said which file they are of where the one at their path changed */
  agreed: 500,
  /** so many of the times a document became another file are kept for its history here to be told of */
  cuts: 50,
};
/** A file of the signed-in account's here. */
export type Here = { path: string };
export type DriveOptions = {
  vid: string; client: CloudClient; device: string; notes: Notes;
  /** a repository of its own, with the histories in it (tt-hidden.ts whole) */
  open(): Promise<Repo>;
  /** the account's files here that go to the drive, by identity */
  files(): Promise<Map<string, Here>>;
  /** the last state of the drive this browser's files agreed with (cloud-volume.ts agreed) */
  agreed(): { generation: number; files: Record<string, string> } | null;
  /** the folders renamed here since the operation `after`, and the last one there is */
  renamed(after: number | null): Promise<{ last: number; l: Rename[] }>;
  /** whether the account is the one signed in here, the drive open; and whether this tab may send now */
  still(): boolean; sends(): boolean;
  /** once no sync runs */
  ended(): Promise<void>;
  /** the versions just kept here asked for (tt-sender.ts offered) */
  gather?(): Promise<unknown>;
};
/** The drive as it was at one commit. */
type At = { repo: Repo; snap: Snapshot | null; fetch: Fetch; generation: number; dirs: Map<string, Promise<Node[]>>; said: Map<string, Promise<Line[]>> };
type Item = { file: TtFile; lines: Map<string, Line>; all: boolean; /** TtPlace.add `cut` */ cut: number; left: Set<string>; done: { ids: string[]; ok(ids: Set<string>): void; no(e: unknown): void }[] };
/** What was tried last: by what waited for it, by the folders' renames, and by the documents that are files of other paths now
 *  (`is`: once that path has this history; `seq`: once this rename is there). */
type Tried = { files: Map<string, { h: string; /** null: of the file a document here was */ path: string | null; doc: string; bytes: number }>; said: { seq: number; folder: string; id: string }[]; moved: Map<string, { note: FileNote; is?: string; seq?: number; /** once it is said after this commit that the file there before is gone */ over?: number }>; /** the paths whose earlier file it says is gone, with the document there now */ over: Over };
type Over = [path: string, doc: string][];
type Mine = Entry | Move | Ended;
const none = (): Tried => ({ files: new Map(), said: [], moved: new Map(), over: [] });

const above = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const last = (p: string) => p.slice(p.lastIndexOf("/") + 1);

export class TtDrive implements TtPlace {
  readonly id: string;
  private readonly queue = new Map<string, Item>();
  private tried: Tried = none();
  private repo: Promise<Repo> | null = null;
  private readonly fetch: Fetch;
  private readonly forget: () => void;
  /** a file's bytes, and a part's ids, by its path, size and time: as one commit has it */
  private readonly bytes = new Map<string, Bytes>();
  private readonly ids = new Map<string, Map<string, string[]>>();
  private readonly bigs = new Set<string>();
  /** snapshots to be put into the drive, by name, and of which history */
  private readonly snaps = new Map<string, { h: string; bytes: Bytes }>();
  /** which history was opened */
  private readonly of = new WeakMap<Opened, string>();
  private readonly kept = new Map<string, Bytes>();
  private turns: Promise<unknown> = Promise.resolve();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly subs = new Set<(p: string | null) => void>();
  private closed = false;
  private log: string | null = null;
  /** histories went along with a push of files that hasn't ended well yet (1: all that waited, 2: the least); how long the next
   *  push of its own waits after one that failed */
  private risked = 0;
  /** what was said in the push of files that is on its way, of paths whose earlier file is gone */
  private ended: Over = [];
  /** documents here that a sync wrote the drive's file into since the notes were last brought up to date, and at which path:
   *  each is that file as the commit that is being synced has it, whatever its note says. `ms`: when; `made`: it's
   *  a new one */
  private readonly fresh = new Map<string, Fresh>();
  private waits = DRIVE.aloneMs;
  constructor(private readonly o: DriveOptions) {
    this.id = `drive:${o.vid}`;
    const fetch = holding(volumeFetch(o.client, o.vid), DRIVE.held);
    this.forget = () => fetch.forget();
    this.fetch = async (key, range) => {
      if (range || !/^(index|snapshots)\//.test(key)) return fetch(key, range);
      const b = this.kept.get(key) ?? (await fetch(key));
      this.kept.set(key, b);
      return b.slice();
    };
  }

  // ---- the place (tt-store.ts)
  add(file: TtFile, lines: Line[], o: { all?: boolean; cut?: number } = {}): Promise<Set<string>> {
    if (this.closed) return Promise.reject(new NotNow("gone"));
    const key = file.h ? "h:" + file.h : file.doc ?? "path:" + file.path, item = this.queue.get(key) ?? { file, lines: new Map(), all: false, cut: Infinity, left: new Set<string>(), done: [] };
    this.queue.set(key, item);
    item.all ||= !!o.all;
    item.cut = Math.min(item.cut, o.cut ?? 0);
    for (const l of lines) { item.lines.set(l.id, l); item.left.add(l.id); }
    this.later("alone", DRIVE.aloneMs, () => this.alone());
    return new Promise((ok, no) => item.done.push({ ids: lines.map((l) => l.id), ok, no }));
  }
  async read(file: TtFile): Promise<LogFiles | null> {
    return this.turn(async () => {
      const at = await this.head(), h = await this.historyOf(at, file);
      const got = h && (await this.folder(at, docFolder(h)));
      this.check();
      return got && got.size ? got : null;
    });
  }
  async open(file: TtFile): Promise<Opened | null> {
    const l = await this.turn(async () => {
      const at = await this.head(), h = await this.historyOf(at, file), parts = h ? await this.listed(at, docFolder(h)) : [], snaps = h && parts.length ? await this.listed(at, snapFolder(h)) : [];
      this.check();
      return h && parts.length ? { h, parts, snaps } : null;
    });
    if (!l) return null;
    const { h, parts, snaps } = l, tags = new Map([...parts.map((f) => [f.name, { ...f, folder: docFolder(h) }] as const), ...snaps.map((f) => [f.name, { ...f, folder: snapFolder(h) }] as const)]);
    const opened: Opened = { parts, snaps, get: (names) => this.turn(async () => {
      const at = await this.head(), out: LogFiles = new Map();
      for (const name of names) {
        const f = tags.get(name), n = f && (await this.ls(at, f.folder)).find((x) => x.name === name);
        if (!f || !n || tagOf(n) !== f.tag) throw new Changed();
        out.set(name, await this.bytesOf(at, f.folder, n));
      }
      this.check();
      return out;
    }) };
    this.of.set(opened, h);
    return opened;
  }
  private async listed(at: At, folder: string): Promise<Listed[]> { return (await this.ls(at, folder)).filter((n) => n.type === "file").map((n) => ({ name: n.name, size: n.size ?? 0, tag: tagOf(n) })); }
  /** (it goes with the next push, or by itself after a while: nothing waits for it) */
  async snap(_file: TtFile, name: string, bytes: Bytes, of: Opened): Promise<boolean> {
    const h = this.of.get(of);
    if (!h || this.closed) return false;
    this.snaps.set(name, { h, bytes });
    this.later("alone", DRIVE.aloneMs, () => this.alone());
    return true;
  }
  /** The history this file has there; null: none. */
  idOf(file: TtFile): Promise<string | null> { return this.turn(async () => { const h = await this.historyOf(await this.head(), file); this.check(); return h; }); }
  /** What is in a history, by its name. */
  byId(h: string): Promise<LogFiles | null> { return this.turn(async () => { const got = await this.folder(await this.head(), docFolder(h)); this.check(); return got.size ? got : null; }); }
  /** (what the person renamed is read from the workspace's own record of it: DriveOptions.renamed) */
  async moved(_l: Moved[]) {}
  watch(f: (path: string | null) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  /** What was read of the drive is let go of, and what waits stays. */
  lock() {
    this.repo = null;
    for (const m of [this.bytes, this.ids, this.kept]) m.clear();
    this.forget();
  }
  close() {
    this.closed = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const x of this.queue.values()) for (const d of x.done) d.no(new NotNow("later"));
    this.queue.clear();
    this.snaps.clear();
    this.lock();
  }
  private check() { if (this.closed || !this.o.still()) throw new NotNow("gone"); }
  /** One at a time: a repository knows the index of one commit. */
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.turns.then(() => { this.check(); return f(); });
    this.turns = p.catch(() => {});
    return p;
  }
  private later(what: string, ms: number, f: () => Promise<unknown>) {
    if (this.closed || this.timers.has(what)) return;
    this.timers.set(what, setTimeout(() => { this.timers.delete(what); void f().catch((e) => { if (!(e instanceof NotNow)) console.warn("history:", e); this.waits = Math.min(this.waits * 2, DRIVE.mostMs); if (this.queue.size) this.later("alone", this.waits, () => this.alone()); }); }, ms));
  }

  // ---- what is told to it by the sync
  /** A sync ended: what it took along is read back. `moved`: the drive has something new, another browser's perhaps. */
  async synced(moved: boolean): Promise<void> {
    const ms = Date.now();
    this.risked = 0;
    const waits = await this.turn(() => this.agree(ms));
    if (moved) for (const f of [...this.subs]) f(null);
    const { files, said, moved: docs } = this.tried;
    if (files.size || said.length || docs.size) this.later("read", DRIVE.readMs, () => this.turn(async () => this.confirm(await this.head())));
    if (this.queue.size || this.snaps.size) this.later("alone", DRIVE.aloneMs, () => this.alone());
    if (waits) this.later("moved", DRIVE.aloneMs, async () => { if (await this.turn(() => this.agree())) await this.alone(); });
  }
  /** Goes along with a push of files by the sync's `repo` (tt-hidden.ts): the changes of the histories' folder. */
  along(repo: Repo): Along {
    return async (snap, changes, fetch, { generation, time_ms }) => {
      if (this.closed || generation === undefined || !this.o.still()) return [];
      const at = (): At => ({ repo, snap, fetch, generation: generation - 1, dirs: new Map(), said: new Map() }), soon = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch((e) => { if (!(e instanceof NotNow)) console.warn("history:", e); return null; }), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
      // (the last push with some of them came to nothing, the account's room being used up, say: the files go without them)
      const without = this.risked;
      this.risked = 0;
      this.ended = [];
      if (without > 1) return [];
      if (!without) {
        // (the versions just made too, if they're soon at hand)
        await soon(this.o.gather?.() ?? Promise.resolve(), DRIVE.gatherMs);
        const more = await soon(this.turn(() => this.plan(at(), time_ms, changes)), DRIVE.alongMs);
        if (more) { this.risked = more.length ? 1 : 0; this.ended = this.tried.over; return more; }
      }
      const { out, over } = (await soon(this.least(at(), time_ms, changes), DRIVE.leastMs)) ?? { out: [], over: [] };
      this.risked = out.length ? 2 : 0;
      this.ended = over;
      return out;
    };
  }
  /** What must be said in the files' own commit, whatever else can't: that files went, or others came in their place. It needs
   *  nothing of the index read. */
  private async least(at: At, time: number, push: readonly Change[]): Promise<{ out: Change[]; over: Over }> {
    const files = await this.o.files(), known = await this.known(at.generation), said = new Map(await this.overs()), over: Over = [], docs = new Map([...files].map(([d, f]) => [f.path, d])), others = rivals(known, files), gone = push.filter((c) => !c.bytes && isPath(c.path)).map((c) => c.path);
    // (one with the same contents as the one before isn't in the push. And it is said once: said again, it would be of the
    //  file that is there now)
    for (const [path, d] of docs) if (known.get(d)?.path !== path && others.has(path) && isPath(path) && said.get(path) !== d) over.push([path, d]);
    gone.push(...over.map(([p]) => p));
    if (!gone.length) return { out: [], over };
    const log = newId(), out: Change[] = [];
    for (const [name, bytes] of (await addTo(new Map(), log, (await placed({ ...end([], log, gone, time), at: at.generation + 1, k: 0 })).map((x) => x.line))).write) out.push({ path: `${MOVES}/${name}`, bytes, mtime_ms: time });
    return { out, over };
  }
  /** What waits sent now, by itself, and read back. `any`: also by a tab that isn't the one that sends (each commit is made on
   *  the one it read, or not at all): what came from another volume is in this tab only. */
  async now(any = false, tries = DRIVE.soon): Promise<void> {
    await this.alone(any);
    // (a file made a moment ago isn't in the drive yet, and its versions come after it)
    if (any && this.queue.size && tries > 0) this.later("soon", DRIVE.soonMs, () => this.now(any, tries - 1));
  }
  /** …if so much of it waits that it's a push's worth, or `all`. */
  async some(all = false): Promise<void> {
    let n = 0;
    for (const x of this.queue.values()) for (const l of x.lines.values()) n += JSON.stringify(l.at).length;
    // (nothing waits: Cloud isn't asked)
    if (n > (all ? 0 : DRIVE.bytes)) await this.alone();
  }

  private async alone(any = false): Promise<void> {
    if (!any && !this.o.sends()) { this.later("alone", DRIVE.aloneMs, () => this.alone()); return; }
    await this.o.ended();
    // (what went is read back as the next round plans: one that finds nothing left to send is the last)
    for (let tries = 0; tries < 50 && !this.closed; tries++) if (!(await this.turn(() => this.push()))) { this.waits = DRIVE.aloneMs; return; }
  }
  /** One commit of its own; false: nothing to send. */
  private async push(): Promise<boolean> {
    const { client, vid, device } = this.o, at = await this.head(), time_ms = Math.max(Date.now(), (at.snap?.time_ms ?? 0) + 1), changes = await this.plan(at, time_ms);
    if (!changes.length) return false;
    if (at.index + DRIVE.room > MAX_INDEX_FILES) throw new NotNow("later");
    this.check();
    const staged = await at.repo.edit(at.snap, changes, at.fetch, { device, time_ms });
    try {
      const { push_id } = await client.push(vid, at.generation);
      for (const x of staged.objects) await client.putObject(vid, push_id, x.sha256, x.bytes);
      this.check();
      await client.commit(vid, { push_id, base_generation: at.generation, snapshot: staged.snapshot, index: staged.index, packs: staged.packs, declared_bytes: staged.declared_bytes, on_conflict: "reject" });
      await this.saidOver(this.tried.over);
    } catch (e) {
      // (the drive moved on, or this one's objects were let go of: made anew on what is there now)
      if (!(e instanceof CloudError && (e.status === 409 || (e.status === 410 && e.code === "gone")))) throw e;
    }
    return true;
  }

  // ---- reading the drive
  private async head(): Promise<At & { index: number }> {
    const h = await this.o.client.head(this.o.vid), opening = (this.repo ??= this.o.open()), repo = await opening.catch((e) => { this.repo = null; throw e; });
    // (the index files and the snapshot are kept while they're the drive's: each is what its name says, for good)
    const now = new Set([...h.index.map((id) => `index/${id}`), `snapshots/${h.snapshot}`]);
    for (const k of this.kept.keys()) if (!now.has(k)) this.kept.delete(k);
    await repo.loadIndex(h.index, this.fetch);
    const snap = h.snapshot ? await repo.snapshot(h.snapshot, this.fetch) : null;
    this.check();
    return { repo, snap, fetch: this.fetch, generation: h.generation, dirs: new Map(), said: new Map(), index: h.index.length };
  }
  /** What is in a folder of the drive: nothing only when the folders above it, read, don't have it. */
  private ls(at: At, dir: string): Promise<Node[]> {
    let l = at.dirs.get(dir);
    if (!l) at.dirs.set(dir, (l = (async () => {
      if (!at.snap || (dir && !(await this.ls(at, above(dir))).some((n) => n.type === "dir" && n.name === last(dir)))) return [];
      return at.repo.list(at.snap, dir, at.fetch);
    })()));
    return l;
  }
  private async has(at: At, path: string): Promise<boolean> { return (await this.ls(at, above(path))).some((n) => n.type !== "dir" && n.name === last(path)); }
  /** The files of a folder, and of those in it. */
  private async under(at: At, dir: string): Promise<string[]> {
    const l = (await this.ls(at, dir)).map(async (n) => (n.type === "dir" ? this.under(at, `${dir}/${n.name}`) : [`${dir}/${n.name}`]));
    return (await Promise.all(l)).flat();
  }
  private async bytesOf(at: At, folder: string, n: Node): Promise<Bytes> {
    const p = `${folder}/${n.name}`, k = `${p} ${n.size} ${n.mtime_ms}`;
    let b = this.bytes.get(k);
    if (!b) {
      b = await at.repo.read(at.snap!, p, at.fetch);
      // (what a file was before is of no use any more; nor is more kept than a few of the largest)
      for (const x of [...this.bytes.keys()]) if (x.startsWith(p + " ")) this.bytes.delete(x);
      this.bytes.set(k, b);
      let held = 0;
      for (const [x, y] of [...this.bytes].reverse()) if ((held += y.length) > DRIVE.held) this.bytes.delete(x);
    }
    return b;
  }
  /** The files of one folder of logs, each to be got as it's needed; `log`: only that log's, and the long texts. */
  private async files(at: At, folder: string, log: string) {
    const l = (await this.ls(at, folder)).filter((n) => { const x = parseName(n.name); return n.type === "file" && x && ("big" in x || x.log === log); });
    return { list: l.map((n) => ({ name: n.name, size: n.size ?? 0 })), get: (name: string) => this.bytesOf(at, folder, l.find((n) => n.name === name)!) };
  }
  /** The files of one folder of logs; `log`: only that log's. */
  private async folder(at: At, folder: string, log?: string): Promise<LogFiles> {
    const out: LogFiles = new Map();
    for (const n of await this.ls(at, folder)) {
      const x = parseName(n.name);
      if (n.type === "file" && (log === undefined || (x && "log" in x && x.log === log))) out.set(n.name, await this.bytesOf(at, folder, n));
    }
    return out;
  }
  private names(at: At, mine: readonly Mine[] = [], upTo = at.generation): Names {
    return new Names((folder) => {
      let l = at.said.get(folder);
      if (!l) at.said.set(folder, (l = (async () => {
        const r = await readLogs(await this.folder(at, folder));
        if (r.damaged.length || r.unread.length) throw new Error("the index of histories can't be read whole");
        return [...r.lines.values()];
      })()));
      return l;
    }, upTo, mine);
  }
  /** The parts of this browser's own log there, the last first. */
  private async parts(at: At, folder: string, log: string): Promise<Node[]> {
    return (await this.ls(at, folder)).flatMap((n) => { const x = parseName(n.name); return n.type === "file" && x && "log" in x && x.log === log ? [{ n, k: x.k }] : []; }).sort((a, b) => b.k - a.k).map((x) => x.n);
  }
  /** Which of these lines this browser's own log there has, each with the long texts it has: only what can be read. Looked for
   *  from its end, `look` bytes far. */
  private async own(at: At, folder: string, log: string, want: Iterable<string>, look = Infinity): Promise<Set<string>> {
    const out = new Set<string>(), left = new Set(want);
    for (const n of await this.parts(at, folder, log)) {
      if (!left.size || look <= 0) break;
      look -= n.size ?? 0;
      const k = `${folder}/${n.name} ${n.size} ${n.mtime_ms}`;
      let ids = this.ids.get(k);
      if (!ids) this.ids.set(k, (ids = (await idsIn(await this.bytesOf(at, folder, n))).ids));
      for (const [id, bigs] of ids) if (left.has(id) && (await this.allOf(at, folder, bigs))) { out.add(id); left.delete(id); }
    }
    return out;
  }
  private async allOf(at: At, folder: string, bigs: string[]): Promise<boolean> {
    for (const s of bigs) {
      const n = (await this.ls(at, folder)).find((x) => x.name === bigName(s)), k = `${folder} ${s}`;
      if (!n) return false;
      if (this.bigs.has(k)) continue;
      const { text } = await unpack(await this.bytesOf(at, folder, n));
      if (text === null || (await sha256(text)) !== s) return false;
      this.bigs.add(k);
    }
    return true;
  }

  // ---- which history a file has
  /** The commit all the notes here are of that name none. */
  private async noted(at: number): Promise<number> { return (await this.o.notes.get<number>("place", this.id, "at")) ?? at; }
  /** Which of the drive's files each document here is, or was. */
  private async known(head: number): Promise<Map<string, FileNote>> {
    const l = await this.o.notes.all<FileNote>("file", this.id), since = this.fresh.size ? await this.noted(0) : 0;
    for (const [doc, f] of this.fresh) { const n = l.get(doc); l.set(doc, anew(n, f, since, head)); if (left(n, f)) l.set(...former(doc, n, since)); }
    return l;
  }
  /** To read it: that of the drive's file this document is, or was. */
  private async historyOf(at: At, file: TtFile): Promise<string | null> {
    const names = this.names(at);
    if (!file.doc) return isPath(file.path) ? (await names.at(file.path)) ?? null : null;
    const files = await this.o.files(), path = files.get(file.doc)?.path;
    if (path === undefined || !isPath(path)) return null;
    const known = await this.known(at.generation), n = known.get(file.doc), since = await this.noted(at.generation), agreed = this.o.agreed();
    if (n && (n.at !== undefined || n.path !== path)) return (n.path === path && agreed && Object.hasOwn(agreed.files, path) ? await names.at(path) : undefined) ?? (await names.life(n.path, this.fresh.get(file.doc)?.path === n.path ? n.at ?? at.generation : asOf(n, since), n)).h ?? null;
    if (!agreed || !Object.hasOwn(agreed.files, path)) return null;
    // (not the file that was at this path, which this one takes the place of: a history of its own, once there is one)
    if (!n) for (const [, x] of rivals(known, files).get(path) ?? []) { const l = await names.life(path, asOf(x, since), x); if (l.h && !l.over) return null; }
    return (await names.life(path, agreed.generation)).h ?? null;
  }
  /** A sync wrote the drive's file at `path` here, into this document; `made`: a new one. */
  async pulled(path: string, doc: string, made: boolean) {
    this.fresh.set(doc, { path, ms: Date.now(), made: made || !!this.fresh.get(doc)?.made });
    // (what it was before is of no use to what waits to be noted of it)
    this.tried.moved.delete(doc);
    if (made) await this.o.notes.put("file", this.id, doc, { path });
  }
  /** The notes as of what this browser's files and the drive last agreed on. Whether there is something to be said in the
   *  drive that wasn't yet. */
  private async agree(ms = Date.now()): Promise<boolean> {
    const { notes } = this.o, agreed = this.o.agreed();
    if (!agreed) return false;
    const files = await this.o.files(), known = await notes.all<FileNote>("file", this.id), since = await this.noted(agreed.generation), put = new Map<string, FileNote>(), gone = new Set<string>();
    for (const doc of new Set([...known.keys(), ...this.fresh.keys()])) {
      const was = known.get(doc), f = this.fresh.get(doc), now = f ? anew(was, f, since, agreed.generation) : was!, not = now.at === undefined && (files.get(doc)?.path !== now.path || !Object.hasOwn(agreed.files, now.path));
      if (f && left(was, f)) { put.set(...former(doc, was, since)); gone.add(was.path); }
      if (f || not) put.set(doc, not ? { ...now, at: f ? agreed.generation : asOf(now, since) } : now);
      if (not || now.at !== undefined) gone.add(now.path);
    }
    let waits = (await notes.all("rename", this.id)).size > 0;
    for (const [doc, { path }] of files) {
      if (!Object.hasOwn(agreed.files, path) || !isPath(path)) continue;
      const n = put.get(doc) ?? known.get(doc);
      // (where another document was: whose history that is has to be said first)
      if (!n && !gone.has(path)) put.set(doc, { is: [agreed.generation, ms], path }); else if (!n || n.at !== undefined) waits = true;
      // (moved here as it was in the drive, and not noted yet: if it goes now, it was the file here all the same)
      if (n && n.path !== path) put.set(...former(doc, { is: [agreed.generation, ms], path }, agreed.generation));
    }
    // (before the notes are of that commit: a file may be another since, with not a byte changed here (cuts))
    const l = await this.agreements();
    if (agreed.generation > (l.at(-1)?.[0] ?? 0)) await notes.put("place", this.id, "agreed", [...l, [agreed.generation, ms] as [number, number]].slice(-DRIVE.agreed));
    if (put.size) await notes.putAll("file", this.id, put);
    if (since !== agreed.generation || (await notes.get("place", this.id, "at")) === undefined) await notes.put("place", this.id, "at", agreed.generation);
    this.fresh.clear();
    await this.saidOver(this.ended);
    this.ended = [];
    return waits;
  }
  /** It was said in the drive that the file that was at each of these paths is gone: kept until the one there now is noted. */
  private async saidOver(l: Over): Promise<void> {
    const { notes } = this.o, had = await this.overs();
    if (!had.length && !l.length) return;
    const files = await this.o.files(), known = await notes.all<FileNote>("file", this.id);
    await notes.put("place", this.id, "over", [...had, ...l].filter(([p, d]) => files.get(d)?.path === p && known.get(d)?.path !== p));
  }
  private async overs(): Promise<Over> { return (await this.o.notes.get<Over>("place", this.id, "over")) ?? []; }
  private async agreements(): Promise<Agreed> { return (await this.o.notes.get<Agreed>("place", this.id, "agreed")) ?? []; }
  /** Which files the document `doc` was, by its note, before it became the one it is, and until when: what is typed belongs to
   *  the file that was at its path in the commit last agreed on by then, whichever is there now. (Two files with the same
   *  contents that change places have not a byte written here.) `now`: as of which commit and time it is the file it is; `same`:
   *  that was known; `wait`: the drive has another there by now, which no sync here has agreed on yet. `h`: the history it is
   *  to have. */
  private async cuts(at: At, doc: string, n: FileNote, path: string | undefined, h?: string): Promise<{ l: Cut[]; now?: [number, number]; same: boolean; wait: boolean }> {
    const since = await this.noted(at.generation), rows = await this.agreements(), when = new Map(rows), here = n.at === undefined && (n.path === path || this.fresh.has(doc));
    for (const [g, ms] of n.got?.all ?? []) when.set(g, ms);
    const upTo = here ? at.generation : asOf(n, since), from = n.is?.[0] ?? n.got?.seen ?? since, names = this.names(at), of = (g: number) => this.names(at, [], g);
    const said = (await names.when(n.path)).filter((c) => c > from && c <= upTo), l: Cut[] = [...(n.cut ?? [])], had = l.length;
    let old = n.h ?? n.old, was = await of(from).at(n.path), its = n.got?.else ? n.old : was ?? old, last = from;
    /** whether another file is at the path after these commits than after `last` */
    const other = async (l: number[], any = false) => {
      let is = was;
      for (const c of l) {
        is = await of(c).at(n.path);
        if (was) { if (any && is !== was) break; continue; }
        const over = await of(c).endedAt(n.path);
        // (a history of its own begun since, or its own back, is no other file's)
        if (over && over.at > last ? !is || is !== old : is && is !== old && (old !== undefined || !(await names.begunAt(is, n.path)))) return true;
        if (is) was = its = is;
      }
      return !!was && is !== was;
    };
    for (const g of [...when.keys()].filter((g) => g > from && g <= upTo).sort((a, b) => a - b)) {
      const between = said.filter((c) => c > last && c <= g);
      if (between.length) {
        // (from before what is kept of the agreements: any change in between, and it isn't known whose they are)
        const lost = last < (rows[0]?.[0] ?? 0);
        if (await other(between, lost)) { l.push({ ms: when.get(g)!, ...(its && !lost ? { h: its } : {}) }); old = undefined; its = await of(g).at(n.path); }
        was = await of(g).at(n.path);
      }
      last = g;
    }
    if (l.length === had && n.got && n.old && (h ? h !== n.old : n.got.else)) l.push({ ms: n.got.all.at(-1)![1], h: n.old });
    const same = l.length === had;
    return { l, same, now: same ? n.is : [last, l.at(-1)!.ms], wait: here && (await other(said.filter((c) => c > last))) };
  }
  private async mine(): Promise<string> {
    if (this.log) return this.log;
    const kept = await this.o.notes.get<string>("place", this.id, "log");
    if (!kept) await this.o.notes.put("place", this.id, "log", (this.log = newId()));
    return (this.log ??= kept!);
  }

  // ---- writing
  /** What was tried last, as the drive has it now: what is there is said to those who wait for it, and noted. */
  private async confirm(at: At): Promise<void> {
    const { notes } = this.o, log = await this.mine(), { files, said, moved } = this.tried, names = this.names(at);
    for (const s of [...said]) {
      if (!(await this.own(at, s.folder, log, [s.id])).has(s.id)) continue;
      await notes.drop("rename", this.id, String(s.seq));
      said.splice(said.indexOf(s), 1);
    }
    const now = new Map<string, FileNote>();
    for (const [doc, { note, is, seq, over }] of [...moved]) {
      if (over !== undefined && !(((await names.endedAt(note.path))?.at ?? 0) > over)) continue;
      if (!(await this.has(at, note.path)) || (is !== undefined && (await names.at(note.path)) !== is) || said.some((x) => x.seq === seq)) continue;
      now.set(doc, { ...note, is: [at.generation, Date.now()] });
      moved.delete(doc);
    }
    this.check();
    if (now.size) await notes.putAll("file", this.id, now);
    for (const [key, { h, path, doc, bytes }] of [...files]) {
      const item = this.queue.get(key), there = await this.own(at, docFolder(h), log, item?.left ?? [], Math.max(DRIVE.look, 2 * bytes));
      this.check();
      if (!(await this.parts(at, docFolder(h), log)).length || (path !== null && (await names.at(path)) !== h)) continue;
      if (path !== null) { const n = await notes.get<FileNote>("file", this.id, doc); await notes.put("file", this.id, doc, { h, is: n?.path === path && n.is ? n.is : [at.generation, Date.now()], path }); }
      files.delete(key);
      if (!item) continue;
      for (const id of [...item.left]) if (there.has(id)) { item.left.delete(id); item.lines.delete(id); }
      item.done = item.done.filter((d) => { if (d.ids.some((id) => item.left.has(id))) return true; d.ok(new Set(d.ids)); return false; });
      if (!item.left.size) this.queue.delete(key);
    }
  }
  /** The changes that put what waits into the drive as it is at `at`, in the commit after it. `push`: the files' that go in
   *  that commit too. */
  private async plan(at: At, time: number, push?: readonly Change[]): Promise<Change[]> {
    const { notes, device } = this.o, log = await this.mine();
    await this.renames();
    await this.confirm(at);
    const files = await this.o.files(), known = await this.known(at.generation), since = await this.noted(at.generation), agreed = this.o.agreed(), docs = new Map([...files].map(([d, f]) => [f.path, d]));
    const comes = new Set<string>(), goes = new Set<string>();
    for (const c of push ?? []) if (isPath(c.path)) (c.bytes ? comes : goes).add(c.path);
    /** whether the drive has a file at this path once this commit is made */
    const after = async (path: string) => comes.has(path) || (!goes.has(path) && (await this.has(at, path)));
    /** …and it is the one that is here */
    const landed = async (path: string) => (push || !!(agreed && Object.hasOwn(agreed.files, path))) && (await after(path));
    const g = (doc: string, n: FileNote) => (this.fresh.get(doc)?.path === n.path ? n.at ?? at.generation : asOf(n, since));
    const mine: Mine[] = [], out: Change[] = [], tried = none(), seqs = new Map<Mine, number>(), others = rivals(known, files);
    let made = this.names(at, mine), of = 0;
    const names = () => (mine.length === of ? made : ((of = mine.length), (made = this.names(at, [...mine]))));
    /** the history the document had, as the drive's file it was (by what the drive has: this commit may give it to another) */
    const before = this.names(at), its = async (doc: string, n: FileNote) => (await before.life(n.path, g(doc, n), n)).h;
    /** what is noted of one that is at another path from now on, with the history `h` */
    const kept = async (doc: string, n: FileNote, h?: string) => { const { l } = await this.cuts(at, doc, n, files.get(doc)?.path, h), old = h || l.length ? undefined : n.h ?? n.old; return { ...(h ? { h } : {}), ...(old ? { old } : {}), ...(l.length ? { cut: l.slice(-DRIVE.cuts) } : {}) }; };
    const write = async (folder: string, lines: Line[]) => {
      const p = await addTo(await this.files(at, folder, log), log, lines);
      let n = 0;
      for (const [name, bytes] of p.write) { out.push({ path: `${folder}/${name}`, bytes, mtime_ms: time }); n += bytes.length; }
      for (const name of p.remove) out.push({ path: `${folder}/${name}`, bytes: null, mtime_ms: time });
      return n;
    };

    // ---- the folders renamed: one line for all that was in one, if nothing here is in it any more
    const cur = new Map([...known].map(([d, n]) => [d, { path: n.path, seq: undefined as number | undefined }])), moves: string[] = [];
    for (const r of [...(await notes.all<Rename>("rename", this.id)).values()].sort((a, b) => a.seq - b.seq)) {
      const inside = [...files].filter(([d, f]) => { const c = cur.get(d); return c && c.path !== f.path && c.path.startsWith(r.path + "/"); });
      const now = await Promise.all(inside.map(([, f]) => landed(f.path)));
      if (inside.length && isPath(r.path) && isPath(r.to)) {
        if (!now.some(Boolean)) break; // (not in the drive yet)
        const there = [...(await readLogs(await this.folder(at, MOVES, log))).lines.values()].some((l) => (l.at as { seq?: number }).seq === r.seq);
        if (there || !(await this.under(at, r.path)).some((p) => docs.has(p))) {
          if (!there) { const m = { ...renameFolder(mine, log, r.path, r.to), seq: r.seq } as Move; mine.push(m); seqs.set(m, r.seq); moves.push(r.path + "/"); }
          for (const [d] of inside) { const c = cur.get(d)!; c.path = r.to + c.path.slice(r.path.length); c.seq = r.seq; }
          if (!there) continue;
        }
      }
      await notes.drop("rename", this.id, String(r.seq));
    }

    // ---- other files at the paths of some that are gone
    const over: string[] = [], was: string[] = [], stay = new Set<string>();
    for (const path of new Set([...comes, ...[...files].filter(([d, f]) => known.get(d)?.path !== f.path).map(([, f]) => f.path)])) {
      const d = docs.get(path), n = d === undefined ? undefined : known.get(d), c = d === undefined ? undefined : cur.get(d);
      if (c?.path === path && c.seq !== undefined) continue; // (moved with its folder)
      // (one of ours was here, and its history still is)
      let other = false, bare = false;
      if (n?.path !== path) for (const [e, x] of others.get(path) ?? []) { const l = await names().life(path, g(e, x), x); if (!l.over) if (l.h) other = true; else bare = true; }
      if (n?.path !== path && !other && !bare && others.has(path)) was.push(path); // (said before)
      // (as long as the drive has that one: this one's versions wait for the push of files that puts it there)
      if (other && !(push ? comes.has(path) : others.get(path)!.every(([, x]) => x.at !== undefined) && (await landed(path)))) { stay.add(path); continue; }
      // (…or it had none: other browsers may have versions of it that wait)
      if (other || (bare && (await landed(path)))) { over.push(path); continue; }
      if (comes.has(path) && !(await this.has(at, path))) { const h = await names().at(path); if (h && (!n || (await its(d!, n)) !== h)) over.push(path); }
      else if (d && !n && !push && (await landed(path))) tried.moved.set(d, { note: { path } });
    }
    if (over.length) mine.push(end(mine, log, over, time));

    // ---- the documents that are files of other paths now, or are the drive's again
    const from = new Map<string, string>(), later = new Set<string>(), all = [...known];
    for (const [doc, n] of all) {
      const path = files.get(doc)?.path, again = path === n.path && comes.has(path) && !(await this.has(at, path));
      if (path === undefined || !isPath(path) || !(n.at !== undefined || n.path !== path || again) || stay.has(path) || !(await landed(path))) continue;
      const c = cur.get(doc)!, now = names();
      if (c.path === path && c.seq !== undefined && !(await now.life(n.path, g(doc, n))).over) { tried.moved.set(doc, { note: { ...(await kept(doc, n, n.h)), path }, seq: c.seq }); continue; }
      const h = await its(doc, n), is = await now.at(path), e = h === undefined ? undefined : await now.entry(h);
      // (the one there now is another's here, that goes elsewhere in this very commit: after that)
      if (h && is && is !== h && !later.has(doc)) {
        later.add(doc);
        let goes = false;
        for (const [d, x] of known) if (!goes && d !== doc && files.has(d) && files.get(d)!.path !== x.path) goes = (await its(d, x)) === is;
        if (goes) { all.push([doc, n]); continue; }
      }
      // (it had none; or the path has one, its own or that of the file it was changed to since)
      if (!h || is || !e || !("path" in e)) { tried.moved.set(doc, { note: { ...(await kept(doc, n, h && is === h ? h : undefined)), path }, ...(is ? { is } : {}) }); continue; }
      // (the drive's file kept the name and the history, and this one was moved aside: it begins its own with its next version)
      const there = docs.get(e.path), x = there === undefined ? undefined : known.get(there);
      if (!e.gone && e.path !== path && (there === undefined ? e.path !== n.path : x?.path === e.path && !(await now.life(e.path, g(there, x), x)).over) && (await after(e.path))) { from.set(doc, h); tried.moved.set(doc, { note: { ...(await kept(doc, n, h)), path } }); continue; }
      mine.push(await give(now, mine, log, h, path));
      tried.moved.set(doc, { note: { ...(await kept(doc, n, h)), path }, is: h });
    }

    // ---- those that go
    const gone: string[] = [];
    for (const path of goes) if (!moves.some((m) => path.startsWith(m)) && (await names().at(path))) gone.push(path);
    if (gone.length) mine.push(end(mine, log, gone, time));

    // ---- the versions
    let size = 0;
    const send = async (key: string, item: Item, h: string, path: string | null, doc: string) => {
      const folder = docFolder(h), begun = (await this.parts(at, folder, log)).length > 0, there = await this.own(at, folder, log, item.lines.keys(), item.all ? Infinity : DRIVE.look), lines = [...item.lines.values()].filter((l) => !there.has(l.id));
      const bytes = lines.length ? await write(folder, begun ? lines : [whoLine({ log, name: device }), kindLine(item.file.kind as Kind), ...lines]) : 0;
      tried.files.set(key, { h, path, doc, bytes });
      size += bytes;
    };
    for (const [key, item] of [...this.queue]) {
      if (size > DRIVE.bytes) break;
      // (those of the file a document here was: to its history, wherever that file is)
      if (item.file.h) { const e = await names().entry(item.file.h); if (e && "path" in e) await send(key, item, item.file.h, null, ""); continue; }
      const doc = key.startsWith("path:") ? docs.get(item.file.path) : key, path = doc && files.get(doc)?.path;
      // (not there (yet), another account's, in Trash: it waits)
      if (!doc || !path || !isPath(path) || stay.has(path) || !(await landed(path))) continue;
      // (the file here is one from before what the drive has there now, till the next sync)
      const later = !push && agreed ? (await names().life(path, agreed.generation)).over : undefined;
      if (later && later.by !== log) continue;
      let n = known.get(doc), h = await names().at(path);
      const c = n && (await this.cuts(at, doc, n, path, h));
      if (c?.wait) continue;
      if (n && c?.l.length) {
        const { h: to, path: p, at: gone } = n, t = tried.moved.get(doc), told = c.l.every((x) => x.ms <= item.cut);
        n = { ...(to && c.same ? { h: to } : {}), ...(c.now ? { is: c.now } : {}), path: p, ...(gone !== undefined ? { at: gone } : {}) };
        // (kept until what waits comes with that seen to: a page closed in between is told again)
        await notes.put("file", this.id, doc, told ? n : { ...n, cut: c.l.slice(-DRIVE.cuts) });
        if (told) { if (t) delete t.note.cut; } else {
          const f = this.fresh.get(doc);
          if (f) f.made = true; // (said: what is made from here on is the file's)
          this.queue.delete(key);
          for (const d of item.done) d.no(new Anew(c.l));
          continue;
        }
      }
      const was = n?.h ?? n?.old ?? from.get(doc);
      if (was && h !== was && !from.has(doc)) {
        const e = h ? await names().entry(h) : undefined, over = await names().endedAt(path);
        // (a copy's history has all this browser has of it; another file that took this one's place, none of what was before)
        if (over && !(e && "path" in e && e.from === was)) {
          await notes.put("file", this.id, doc, { is: [asOf(n!, since), over.ms], path: n!.path, ...(n!.at !== undefined ? { at: n!.at } : {}), cut: [{ ms: over.ms, h: was }] });
          tried.moved.delete(doc);
          this.queue.delete(key);
          for (const d of item.done) d.no(new Anew([{ ms: over.ms, h: was }]));
          continue;
        }
      }
      if (h !== was && !item.all && was) {
        this.queue.delete(key);
        for (const d of item.done) d.no(new Anew());
        continue;
      }
      if (!h) mine.push(await give(names(), mine, log, (h = newId()), path, from.get(doc)));
      await send(key, item, h, path, doc);
    }
    const by = new Map<string, Line[]>();
    for (const [i, x] of numbered(mine, at.generation + 1, log).entries()) {
      const l = await placed(x), seq = seqs.get(mine[i]);
      for (const { folder, line } of l) by.set(folder, [...(by.get(folder) ?? []), line]);
      if (seq !== undefined) tried.said.push({ seq, folder: l[0].folder, id: l[0].line.id });
    }
    for (const [folder, lines] of by) await write(folder, lines);
    // ---- the snapshots, once their history is there; one that is there has gone
    for (const [name, x] of [...this.snaps]) {
      const path = `${snapFolder(x.h)}/${name}`;
      if (!(await this.ls(at, docFolder(x.h))).length || (await this.has(at, path))) this.snaps.delete(name); else out.push({ path, bytes: x.bytes, mtime_ms: time });
    }
    for (const m of tried.moved.values()) if (over.includes(m.note.path)) m.over = at.generation;
    tried.over = [...over, ...was].flatMap((p) => { const d = docs.get(p); return d === undefined ? [] : [[p, d] as [string, string]]; });
    this.tried = tried;
    return out;
  }
  /** The folders renamed since they were last looked for, noted. */
  private async renames() {
    const { notes } = this.o, after = await notes.get<number>("place", this.id, "ops"), { last, l } = await this.o.renamed(after ?? null);
    if (after !== undefined) for (const r of l) await notes.put("rename", this.id, String(r.seq), r);
    if (last !== after) await notes.put("place", this.id, "ops", last);
  }
}
type Fresh = { path: string; ms: number; made: boolean };
/** A note of a document that a sync wrote the drive's file into (`f`), as commit `at` has it: that file's history is the
 *  path's, whichever this one had. `since`: as of which commit it was the file it was. */
const anew = (n: FileNote | undefined, f: Fresh, since: number, at: number): FileNote => {
  if (f.made) return { is: [at, f.ms], ...(n?.cut ? { cut: n.cut } : {}), path: f.path };
  const same = n?.path === f.path, old = n?.h ?? n?.old, other = same ? n.got?.else : true;
  return { ...(old ? { old } : {}), is: (same && n.is) || [since, 0], got: { seen: (same && n.got?.seen) || since, all: [...((same && n.got?.all) || []), [at, f.ms] as [number, number]].slice(-20), ...(other ? { else: true as const } : {}) }, ...(n?.cut ? { cut: n.cut } : {}), path: f.path };
};
/** Another file was written into a document that had left its note's path: that its history was there is still to be said, and
 *  is noted beside it. */
const left = (n: FileNote | undefined, f: Fresh): n is FileNote => !!n && !f.made && n.path !== f.path;
/** …a note of where a document was, beside its own: by the document and that path. */
const former = (doc: string, n: FileNote, since: number): [string, FileNote] => [`${doc} ${n.path}`, { ...n, at: asOf(n, since) }];
/** The last commit that a document is known to have been the drive's file at its note's path in: the one all notes are of
 *  (`since`), or a later one it was noted in by itself. */
const asOf = (n: FileNote, since: number) => n.at ?? Math.max(since, n.is?.[0] ?? 0);
const tagOf = (n: Node) => `${n.size}-${n.mtime_ms}`;
/** The documents noted as the drive's file at a path that aren't there (any more), by that path, with their notes. */
function rivals(known: Map<string, FileNote>, files: Map<string, Here>): Map<string, [doc: string, n: FileNote][]> {
  const out = new Map<string, [string, FileNote][]>();
  for (const [d, n] of known) if (files.get(d.split(" ")[0])?.path !== n.path) out.set(n.path, [...(out.get(n.path) ?? []), [d, n]]);
  return out;
}
