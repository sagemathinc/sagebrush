// Looking back in a cloud volume (cloud-core.ts Repo): the versions a file had, and the files that were deleted. Every
// commit leaves a snapshot naming the one it was made on, so both are read here from the snapshots, by a device that has
// the volume's keys; the server keeps them as it keeps every object, and is asked for nothing it isn't asked for by a sync.
//
// Newest first, one commit at a time, each given as it is found: a volume can have thousands, and what is looked for is
// mostly near the end. What was read of a commit is kept, so a second look (another file, the deleted ones) starts at once.
// - A file moved or renamed in one commit is one file: its versions go on under the name it had. It is taken for moved only
//   when its bytes were read and are the same, never by its name or size alone (of the two, one is read: Repo.holds), and
//   where it is certain which one it was: several with the same bytes are told apart by their names, or not at all. A file
//   looked back at is compared whatever else its commit moved; the list of the deleted ones compares COMPARE_* at most.
// - The repository is one of its own, never a sync's: which index it has loaded matters to a push.
import type { CloudClient } from "./cloud-client";
import { CoreError, type Bytes, type DiffEntry, type Fetch, type Repo, type Snapshot } from "./cloud-core";
import { volumeFetch } from "./cloud-volume";

export type Version = {
  snapshot: string;
  /** the file's path in that snapshot (another name than now, if it was renamed since), as the volume has it: "a/b.txt" */
  path: string;
  time: number;
  size: number;
};
/** A file that isn't there any more: its last version (`snapshot` has it still), and when it was deleted. */
export type Deleted = { snapshot: string; path: string; time: number };

type Step = { snap: Snapshot; changes?: DiffEntry[]; gone?: Promise<Gone | null>; from?: Map<string, Promise<string | undefined>>; moved?: Map<string, string[]> };
/** The files gone in a commit, with the size each had in the snapshot it was made on. */
type Gone = { on: Snapshot; sizes: Map<string, number> };

/** Bytes read to tell moved files from others, in one commit, at most; what isn't compared isn't taken for moved. */
const COMPARE_BYTES = 64 << 20, COMPARE_FILES = 2000, COMPARE_AT_ONCE = 8;
/** Objects kept in memory: those of up to KEEP_ONE bytes (folders' lists mostly), KEEP_ALL in all. */
const KEEP_ONE = 1 << 20, KEEP_ALL = 24 << 20;

const folderOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** How many names two paths end with alike: the file's own, its folder's, ... */
const tail = (p: string, q: string) => { const a = p.split("/"), b = q.split("/"); let n = 0; while (n < a.length && n < b.length && a.at(-1 - n) === b.at(-1 - n)) n++; return n; };
const missing = (e: unknown) => e instanceof CoreError && e.kind === "MissingBlob";

export class DriveHistory {
  private readonly fetch: Fetch;
  private readonly kept = new Map<string, Bytes>();
  private keptBytes = 0;
  private readonly steps = new Map<string, Step>();
  private head: Snapshot | null = null;

  /** `still`: whether the account this is read for is the one signed in here; once it isn't, nothing more is given. */
  constructor(private readonly repo: Repo, private readonly client: CloudClient, private readonly vid: string, private readonly still: () => boolean = () => true) {
    const cloud = volumeFetch(client, vid);
    const fetch: Fetch = async (key, range) => { this.check(); const b = await cloud(key, range); this.check(); return b; };
    this.fetch = async (key, range) => {
      this.check();
      if (range) return fetch(key, range);
      const had = this.kept.get(key);
      if (had) return had.slice();
      const b = await fetch(key);
      if (b.length <= KEEP_ONE && !this.kept.has(key)) {
        this.kept.set(key, b.slice());
        this.keptBytes += b.length;
        for (const [k, x] of this.kept) { if (this.keptBytes <= KEEP_ALL) break; this.kept.delete(k); this.keptBytes -= x.length; }
      }
      return b;
    };
  }

  private check() { if (!this.still()) throw new Error("My files isn't open here any more"); }
  /** The volume as it is now: what is looked at from here on starts there. */
  private async refresh(): Promise<void> {
    this.check();
    const h = await this.client.head(this.vid);
    if (h.snapshot === (this.head?.id ?? null)) return;
    await this.repo.loadIndex(h.index, this.fetch, h);
    this.head = h.snapshot ? (await this.step(h.snapshot)).snap : null;
  }
  /** The snapshot My files is at now (null: nothing in it yet). */
  async newest(): Promise<string | null> { await this.refresh(); return this.head?.id ?? null; }
  private async step(id: string): Promise<Step> {
    this.check();
    let s = this.steps.get(id);
    if (!s) this.steps.set(id, (s = { snap: await this.repo.snapshot(id, this.fetch) }));
    return s;
  }
  /** What the commit of `s` changed. (On a snapshot that isn't kept any more: everything there was then.) */
  private async changes(s: Step): Promise<DiffEntry[]> {
    if (s.changes) return s.changes;
    let on: Snapshot | null = null;
    if (s.snap.parent) try { on = (await this.step(s.snap.parent)).snap; } catch (e) { if (!missing(e)) throw e; }
    return (s.changes = (await this.repo.diff(on, s.snap, this.fetch)).filter((c) => c.kind === "removed" || c.node?.type === "file"));
  }
  /** The commits, newest first, up to the oldest that is kept. */
  private async *back(): AsyncGenerator<Step> {
    await this.refresh();
    for (let id = this.head?.id; id; ) {
      let s: Step;
      try { s = await this.step(id); } catch (e) { if (missing(e)) return; throw e; }
      yield s;
      id = s.snap.parent;
    }
  }
  private gone(s: Step): Promise<Gone | null> {
    return (s.gone ??= (async () => {
      const gone = (await this.changes(s)).filter((c) => c.kind === "removed").map((c) => c.path);
      if (!gone.length || !s.snap.parent) return null;
      const on = (await this.step(s.snap.parent)).snap, was = new Set(gone), sizes = new Map<string, number>();
      for (const dir of new Set(gone.map(folderOf))) for (const n of await this.repo.list(on, dir, this.fetch)) {
        const p = dir ? `${dir}/${n.name}` : n.name;
        if (n.type === "file" && was.has(p)) sizes.set(p, n.size);
      }
      return { on, sizes };
    })().catch((e) => { s.gone = undefined; throw e; }));
  }
  /** The file the commit of `s` moved to `made`: gone from its name, and made at that one, with the same bytes. Where more
   *  than one that had them is gone, the one whose name and folders go on in this one's and in no other's as far; if that
   *  doesn't tell, none is taken for it: this one begins there, and those that are gone are told as deleted. */
  private movedFrom(s: Step, made: DiffEntry): Promise<string | undefined> {
    const path = made.path, all = (s.from ??= new Map());
    let from = all.get(path);
    if (!from) all.set(path, (from = this.origin(s, made).catch((e) => { all.delete(path); throw e; })));
    return from;
  }
  private async origin(s: Step, made: DiffEntry): Promise<string | undefined> {
    const path = made.path, size = made.node!.size, g = await this.gone(s), same = g ? [...g.sizes].filter(([, n]) => n === size).map(([p]) => p) : [];
    if (!same.length) return undefined;
    const its = await this.repo.read(s.snap, path, this.fetch), had: string[] = [];
    // (the likeliest first: usually the one name and folder that is the same is enough)
    const near = [...new Set(same.map((p) => tail(p, path)))].sort((a, b) => b - a);
    for (const n of near) {
      for (const p of same) if (tail(p, path) === n && (await this.repo.holds(g!.on, p, its, this.fetch))) had.push(p);
      if (!had.length) continue;
      if (n === 0 || had.length > 1) break;
      const p = had[0];
      let other = false;
      for (const c of await this.changes(s)) if (!other && c.kind === "added" && c.path !== path && c.node!.size === size && tail(p, c.path) >= n) other = await this.repo.holds(s.snap, c.path, its, this.fetch);
      if (!other) return p;
    }
    return had.length === 1 ? had[0] : undefined;
  }
  /** The files gone in the commit of `s` that were only moved by it: from where to where (more than one: there it was copied too). */
  private async moved(s: Step): Promise<Map<string, string[]>> {
    if (s.moved) return s.moved;
    const moved = new Map<string, string[]>(), g = await this.gone(s), sizes = new Set(g?.sizes.values()), made = g ? (await this.changes(s)).filter((c) => c.kind === "added" && sizes.has(c.node!.size)) : [];
    let next = 0, bytes = 0;
    await Promise.all(Array.from({ length: COMPARE_AT_ONCE }, async () => {
      while (next < Math.min(made.length, COMPARE_FILES)) {
        const c = made[next++];
        if (bytes + c.node!.size > COMPARE_BYTES) continue;
        bytes += c.node!.size;
        const from = await this.movedFrom(s, c);
        if (from !== undefined) moved.set(from, [...(moved.get(from) ?? []), c.path]);
      }
    }));
    return (s.moved = moved);
  }

  /** The versions of the file at `path` ("a/b.txt"), newest first; null after each commit looked at. */
  async *versions(path: string): AsyncGenerator<Version | null> {
    for await (const s of this.back()) {
      const c = (await this.changes(s)).find((x) => x.path === path && x.kind !== "removed");
      // (moved: no version of its own, the same bytes under another name)
      const old = c?.kind === "added" ? await this.movedFrom(s, c) : undefined;
      if (c && old === undefined) yield { snapshot: s.snap.id, path, time: s.snap.time_ms, size: c.node!.size };
      path = old ?? path;
      yield null;
    }
  }

  /** The files that were deleted, the last deleted first: each one no file that is there now leads back to by its versions (a file
   *  deleted and made again at its name is one of that name's versions; one whose name another file was moved to, or that was
   *  deleted again since, isn't); null after each commit looked at. */
  async *deleted(): AsyncGenerator<Deleted | null> {
    // (`now`: the names, at the commit looked at, of the files that are there now. The newest word on a name says whether it's one)
    const told = new Set<string>(), now = new Set<string>();
    for await (const s of this.back()) {
      const changes = await this.changes(s);
      for (const c of changes) { if (c.kind !== "removed" && !told.has(c.path)) now.add(c.path); told.add(c.path); }
      const moved = changes.some((c) => c.kind === "removed") ? await this.moved(s) : new Map<string, string[]>();
      for (const c of changes) if (c.kind === "removed" && !now.has(c.path) && !moved.has(c.path)) yield { snapshot: s.snap.parent!, path: c.path, time: s.snap.time_ms };
      for (const [from, to] of moved) if (to.filter((p) => now.delete(p)).length) now.add(from);
      yield null;
    }
  }

  /** The bytes a file had in a snapshot. */
  async read(v: { snapshot: string; path: string }): Promise<Bytes> {
    if (!this.head) await this.refresh();
    return this.repo.read((await this.step(v.snapshot)).snap, v.path, this.fetch);
  }
  /** …and its size. */
  async size(v: { snapshot: string; path: string }): Promise<number | null> {
    if (!this.head) await this.refresh();
    const n = (await this.repo.list((await this.step(v.snapshot)).snap, folderOf(v.path), this.fetch)).find((x) => x.name === nameOf(v.path));
    return n?.type === "file" ? n.size : null;
  }
}
