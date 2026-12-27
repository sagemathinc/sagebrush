// My files' histories, in the drive itself (tt-logs.ts: how they lie there; tt-names.ts: which file has which). Nothing here
// is asked of the server that a sync of files doesn't ask: encrypted objects, and a commit on top of what is there.
//
// - What browsers add goes along with the files' next push (`along`), in its commit. What is left after that, as a version
//   kept a moment after its file was sent, goes in a commit of its own once it has waited a while, or at once before a
//   sign-out (`now`).
// - It counts as there once it was read back from the drive (`confirm`), and only then is it noted, or said (`add`).
// - Whose history a file here has is known by the file's identity (tt-notes.ts FileNote), and by what the index says of its
//   path. A path alone doesn't say it: the person may have made a new file at a deleted one's path.
import { CloudError, type CloudClient } from "./cloud-client.ts";
import { MAX_INDEX_FILES, type Bytes, type Change, type Fetch, type Node, type Repo, type Snapshot } from "./cloud-core.ts";
import { holding, volumeFetch } from "./cloud-volume.ts";
import { addTo, bigName, docFolder, idsIn, newId, parseName, readLogs, sha256, unpack, type Line, type LogFiles } from "./tt-logs.ts";
import { MOVES, Names, byHistory, give, isPath, numbered, placed, renameFolder, type Entry, type Move } from "./tt-names.ts";
import { Anew, NotNow, kindLine, whoLine, type Kind, type Moved, type TtFile, type TtPlace } from "./tt-store.ts";
import type { FileNote, Notes, Rename } from "./tt-notes.ts";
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
  /** …read back this long after a sync */
  readMs: 3_000,
  /** no push of its own with this few places left in the drive's index (each push takes one, and none is given back yet: a
   *  drive without any takes no more files); `spare`: nor, with this few, one that nobody waits for: these versions go along
   *  with files, or before a sign-out */
  room: 50, spare: 600,
  /** how much goes in one commit (packed), and is held in memory of the packs read */
  bytes: 8 << 20, held: 16 << 20,
};
/** A file of the signed-in account's here: where, and when it was made. */
export type Here = { path: string; created: number };
export type DriveOptions = {
  vid: string; client: CloudClient; device: string; notes: Notes;
  /** a repository of its own, with the histories in it (tt-hidden.ts whole) */
  open(): Promise<Repo>;
  /** the account's files here that go to the drive, by identity */
  files(): Promise<Map<string, Here>>;
  /** the files and folders renamed here since the operation `after`, and the last one there is */
  renamed(after: number | null): Promise<{ last: number; l: Rename[] }>;
  /** whether the account is the one signed in here, the drive open; and whether this tab may send now */
  still(): boolean; sends(): boolean;
  /** once no sync runs */
  ended(): Promise<void>;
  /** the versions just kept here asked for (tt-sender.ts offered) */
  gather?(): Promise<unknown>;
};
/** The drive as it was at one commit. */
type At = { repo: Repo; snap: Snapshot | null; fetch: Fetch; generation: number; dirs: Map<string, Promise<Node[]>> };
type Item = { file: TtFile; lines: Map<string, Line>; all: boolean; left: Set<string>; done: { ids: string[]; ok(ids: Set<string>): void; no(e: unknown): void }[] };
type Tried = { files: Map<string, { h: string; path: string; doc: string }>; said: { seq: number; folder: string; id: string }[] };

const above = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const last = (p: string) => p.slice(p.lastIndexOf("/") + 1);

export class TtDrive implements TtPlace {
  readonly id: string;
  private readonly queue = new Map<string, Item>();
  private tried: Tried = { files: new Map(), said: [] };
  private repo: Promise<Repo> | null = null;
  private readonly fetch: Fetch;
  private readonly forget: () => void;
  /** a file's bytes, and a part's ids, by its path, size and time: as one commit has it */
  private readonly bytes = new Map<string, Bytes>();
  private readonly ids = new Map<string, Map<string, string[]>>();
  private readonly bigs = new Set<string>();
  private readonly kept = new Map<string, Bytes>();
  private turns: Promise<unknown> = Promise.resolve();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly subs = new Set<(p: string | null) => void>();
  private closed = false;
  private log: string | null = null;
  /** histories went along with a push of files that hasn't ended well yet; how long the next push of its own waits after one
   *  that failed */
  private risked = false;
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
  add(file: TtFile, lines: Line[], o: { all?: boolean } = {}): Promise<Set<string>> {
    if (this.closed) return Promise.reject(new NotNow("gone"));
    const key = file.doc ?? "path:" + file.path, item = this.queue.get(key) ?? { file, lines: new Map(), all: false, left: new Set<string>(), done: [] };
    this.queue.set(key, item);
    item.all ||= !!o.all;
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
  synced(moved: boolean) {
    this.risked = false;
    if (moved) for (const f of [...this.subs]) f(null);
    if (this.tried.files.size || this.tried.said.length) this.later("read", DRIVE.readMs, () => this.turn(async () => this.confirm(await this.head())));
  }
  /** Goes along with a push of files by the sync's `repo` (tt-hidden.ts): the changes of the histories' folder. */
  along(repo: Repo): Along {
    return async (snap, _changes, fetch, { generation, time_ms }) => {
      if (this.closed || generation === undefined || !this.o.still()) return [];
      // (the last push with some of them came to nothing, the account's room being used up, say: the files go without them)
      if (this.risked) { this.risked = false; return []; }
      // (the versions just made too, if they're soon at hand)
      await Promise.race([this.o.gather?.(), new Promise((r) => setTimeout(r, DRIVE.gatherMs))]);
      const plan = this.turn(() => this.plan({ repo, snap, fetch, generation: generation - 1, dirs: new Map() }, time_ms));
      const more = await Promise.race([plan, new Promise<Change[]>((r) => setTimeout(() => r([]), DRIVE.alongMs))]);
      this.risked = more.length > 0;
      return more;
    };
  }
  /** What waits sent now, by itself, and read back. `any`: also by a tab that isn't the one that sends (each commit is made on
   *  the one it read, or not at all): what came from another volume is in this tab only. */
  now(any = false): Promise<void> { return this.alone(any, DRIVE.room); }
  /** …if so much of it waits that it's a push's worth, or `all`; and if there is room to spare. */
  async some(all = false): Promise<void> {
    let n = 0;
    for (const x of this.queue.values()) for (const l of x.lines.values()) n += JSON.stringify(l.at).length;
    // (nothing waits: Cloud isn't asked)
    if (n > (all ? 0 : DRIVE.bytes)) await this.alone();
  }

  private async alone(any = false, room = DRIVE.spare): Promise<void> {
    if (!any && !this.o.sends()) { this.later("alone", DRIVE.aloneMs, () => this.alone()); return; }
    await this.o.ended();
    // (what went is read back as the next round plans: one that finds nothing left to send is the last)
    for (let tries = 0; tries < 50 && !this.closed; tries++) if (!(await this.turn(() => this.push(room)))) { this.waits = DRIVE.aloneMs; return; }
  }
  /** One commit of its own; false: nothing to send. */
  private async push(room: number): Promise<boolean> {
    const { client, vid, device } = this.o, at = await this.head(), time_ms = Math.max(Date.now(), (at.snap?.time_ms ?? 0) + 1), changes = await this.plan(at, time_ms);
    if (!changes.length) return false;
    if (at.index + room > MAX_INDEX_FILES) throw new NotNow("later");
    this.check();
    const staged = await at.repo.edit(at.snap, changes, at.fetch, { device, time_ms });
    try {
      const { push_id } = await client.push(vid, at.generation);
      for (const x of staged.objects) await client.putObject(vid, push_id, x.sha256, x.bytes);
      this.check();
      await client.commit(vid, { push_id, base_generation: at.generation, snapshot: staged.snapshot, index: staged.index, packs: staged.packs, declared_bytes: staged.declared_bytes, on_conflict: "reject" });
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
    return { repo, snap, fetch: this.fetch, generation: h.generation, dirs: new Map(), index: h.index.length };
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
  /** The files of one folder of logs; `log`: only that log's. */
  private async folder(at: At, folder: string, log?: string): Promise<LogFiles> {
    const out: LogFiles = new Map();
    for (const n of await this.ls(at, folder)) {
      const x = parseName(n.name);
      if (n.type === "file" && (log === undefined || (x && "log" in x && x.log === log))) out.set(n.name, await this.bytesOf(at, folder, n));
    }
    return out;
  }
  private names(at: At, mine: readonly (Entry | Move)[] = []): Names {
    return new Names(async (folder) => {
      const r = await readLogs(await this.folder(at, folder));
      if (r.damaged.length || r.unread.length) throw new Error("the index of histories can't be read whole");
      return r.lines.values();
    }, at.generation, mine);
  }
  /** The lines of this browser's own log there, by id, each with the long texts it has: only what can be read. */
  private async own(at: At, folder: string, log: string): Promise<Set<string>> {
    const out = new Set<string>();
    for (const n of await this.ls(at, folder)) {
      const x = parseName(n.name);
      if (!x || !("log" in x) || x.log !== log) continue;
      const k = `${folder}/${n.name} ${n.size} ${n.mtime_ms}`;
      let ids = this.ids.get(k);
      if (!ids) this.ids.set(k, (ids = (await idsIn(await this.bytesOf(at, folder, n))).ids));
      for (const [id, bigs] of ids) if (await this.allOf(at, folder, bigs)) out.add(id);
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
  private note(doc: string) { return this.o.notes.get<FileNote>("file", this.id, doc); }
  /** To read it: the one the file had here, wherever it is now; else the one the drive has for its path. */
  private async historyOf(at: At, file: TtFile): Promise<string | null> {
    const here = file.doc ? (await this.o.files()).get(file.doc) : { path: file.path, created: 0 }, n = file.doc ? await this.note(file.doc) : undefined;
    if (!here) return null;
    const h = isPath(here.path) ? await this.names(at).at(here.path) : undefined;
    if (h && (!n || n.h === h || n.pulled || n.path === here.path) && (n || here.created <= (await this.began()))) return h;
    return n?.h ?? null;
  }
  /** Since when this browser notes which history its files have: a file from before has the one its path has. */
  async began(): Promise<number> {
    let t = await this.o.notes.get<number>("place", this.id, "began");
    if (t === undefined) await this.o.notes.put("place", this.id, "began", (t = Date.now()));
    return t;
  }
  private async mine(): Promise<string> {
    if (this.log) return this.log;
    const kept = await this.o.notes.get<string>("place", this.id, "log");
    if (!kept) await this.o.notes.put("place", this.id, "log", (this.log = newId()));
    return (this.log ??= kept!);
  }
  /** A file made here by a sync, from the drive's: its history is the drive's for its path. */
  async pulled(doc: string, path: string) { await this.o.notes.put("file", this.id, doc, { path, pulled: true }); }
  /** To write to it: the same, but a file has one of its own from its first version on, begun or said anew in `mine`. */
  private async toWrite(at: At, doc: string, here: Here, files: Map<string, Here>, mine: (Entry | Move)[], log: string): Promise<string> {
    const names = this.names(at, mine), n = await this.note(doc), said = await names.at(here.path);
    const say = async (h: string, from?: string) => { mine.push(await give(names, mine, log, h, here.path, from)); return h; };
    if (n?.h && n.path !== here.path) {
      if (said === n.h) return said;
      // (it went from there, and nothing of the drive's is there now: moved. Else the drive's file kept the name and the
      //  history, and this one, moved aside, begins its own)
      const other = [...files].find(([d, f]) => d !== doc && f.path === n.path);
      if (!other || !(await this.note(other[0]))?.pulled) return say(n.h);
      return say(newId(), n.h);
    }
    if (said && (n || here.created <= (await this.began()))) return said;
    // (none yet; or another file's of before, that this new one has the name of; or its own went elsewhere with a rename in
    //  another browser)
    return say(newId(), said ? undefined : n?.h);
  }

  // ---- writing
  /** What was tried last, as the drive has it now: what is there is said to those who wait for it, and noted. */
  private async confirm(at: At): Promise<void> {
    const { notes } = this.o, log = await this.mine(), { files, said } = this.tried;
    for (const s of [...said]) {
      if (!(await this.own(at, s.folder, log)).has(s.id)) continue;
      await notes.drop("rename", this.id, String(s.seq));
      said.splice(said.indexOf(s), 1);
    }
    for (const [key, { h, path, doc }] of [...files]) {
      const there = await this.own(at, docFolder(h), log), item = this.queue.get(key);
      this.check();
      if (!there.size || (await this.names(at).at(path)) !== h) continue;
      const was = await this.note(doc);
      await notes.put("file", this.id, doc, { h, path, ...(was?.pulled && was.path === path ? { pulled: true as const } : {}) });
      files.delete(key);
      if (!item) continue;
      for (const id of [...item.left]) if (there.has(id)) { item.left.delete(id); item.lines.delete(id); }
      item.done = item.done.filter((d) => { if (d.ids.some((id) => item.left.has(id))) return true; d.ok(new Set(d.ids)); return false; });
      if (!item.left.size) this.queue.delete(key);
    }
  }
  /** The changes that put what waits into the drive as it is at `at`, in the commit after it. */
  private async plan(at: At, time: number): Promise<Change[]> {
    const { notes, device } = this.o, log = await this.mine();
    await this.renames();
    await this.confirm(at);
    const files = await this.o.files(), mine: (Entry | Move)[] = [], out: Change[] = [], tried: Tried = { files: new Map(), said: [] }, seqs = new Map<Entry | Move, number>();
    const write = async (folder: string, lines: Line[]) => {
      const p = await addTo(await this.folder(at, folder, log), log, lines);
      let n = 0;
      for (const [name, bytes] of p.write) { out.push({ path: `${folder}/${name}`, bytes, mtime_ms: time }); n += bytes.length; }
      for (const name of p.remove) out.push({ path: `${folder}/${name}`, bytes: null, mtime_ms: time });
      return n;
    };
    for (const r of [...(await notes.all<Rename>("rename", this.id)).values()].sort((a, b) => a.seq - b.seq)) {
      const is = await this.renamed(at, r, files, mine, log);
      if (is) { mine.push(is); seqs.set(is, r.seq); } else await notes.drop("rename", this.id, String(r.seq));
    }
    let size = 0;
    for (const [key, item] of [...this.queue]) {
      if (size > DRIVE.bytes) break;
      const doc = key.startsWith("path:") ? [...files].find(([, f]) => f.path === item.file.path)?.[0] : key, here = doc ? files.get(doc) : undefined;
      // (not there (yet), another account's, in Trash: it waits)
      if (!doc || !here || !isPath(here.path)) continue;
      const was = (await this.note(doc))?.h, h = await this.toWrite(at, doc, here, files, mine, log);
      if (was !== h && !item.all && was) {
        this.queue.delete(key);
        for (const d of item.done) d.no(new Anew());
        continue;
      }
      const folder = docFolder(h), there = await this.own(at, folder, log), lines = [...item.lines.values()].filter((l) => !there.has(l.id));
      tried.files.set(key, { h, path: here.path, doc });
      if (lines.length) size += await write(folder, there.size ? lines : [whoLine({ log, name: device }), kindLine(item.file.kind as Kind), ...lines]);
    }
    const by = new Map<string, Line[]>();
    for (const [i, x] of numbered(mine, at.generation + 1, log).entries()) {
      for (const { folder, line } of await placed(x)) by.set(folder, [...(by.get(folder) ?? []), line]);
      const seq = seqs.get(mine[i]);
      if (seq !== undefined) tried.said.push({ seq, folder: "move" in x ? MOVES : byHistory((x as Entry).h), id: (await placed(x))[0].line.id });
    }
    for (const [folder, lines] of by) await write(folder, lines);
    this.tried = tried;
    return out;
  }
  /** The renames since they were last looked for, noted. */
  private async renames() {
    const { notes } = this.o, after = await notes.get<number>("place", this.id, "ops"), { last, l } = await this.o.renamed(after ?? null);
    if (after !== undefined) for (const r of l) await notes.put("rename", this.id, String(r.seq), r);
    if (last !== after) await notes.put("place", this.id, "ops", last);
  }
  /** What the index is to say of a rename; null: nothing (there already, or not a move of the drive's file). */
  private async renamed(at: At, r: Rename, files: Map<string, Here>, mine: readonly (Entry | Move)[], log: string): Promise<Entry | Move | null> {
    if (!isPath(r.path) || !isPath(r.to)) return null;
    // (each with its number here, so that one that is there already isn't said again)
    if (r.folder) {
      const there = [...(await readLogs(await this.folder(at, MOVES, log))).lines.values()].some((l) => (l.at as { seq?: number }).seq === r.seq);
      return there ? null : { ...renameFolder(mine, log, r.path, r.to), seq: r.seq } as Move;
    }
    // (moved aside by a sync, for the drive's own file of that name)
    const now = [...files].find(([, f]) => f.path === r.path);
    if (now && (await this.note(now[0]))?.pulled) return null;
    const names = this.names(at, mine), h = await names.at(r.path);
    return h && (await names.at(r.to)) !== h ? give(names, mine, log, h, r.to) : null;
  }
}
