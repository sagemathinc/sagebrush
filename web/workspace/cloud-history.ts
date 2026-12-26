// Looking back in a cloud volume (cloud-core.ts Repo): the versions a file had, and the files that were deleted. Every
// commit leaves a snapshot naming the one it was made on, so both are read here from the snapshots, by a device that has
// the volume's keys; the server keeps them as it keeps every object, and is asked for nothing it isn't asked for by a sync.
//
// Newest first, one commit at a time, each given as it is found: a volume can have thousands, and what is looked for is
// mostly near the end. What was read of a commit is kept, so a second look (another file, the deleted ones) starts at once.
// - A file moved or renamed in one commit is one file: its versions go on under the name it had. It is taken for moved only
//   when its bytes were read and are the same, never by its name or size alone.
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

type Step = { snap: Snapshot; changes?: DiffEntry[]; moves?: Map<string, string> };

/** Bytes read to tell moved files from others, in one commit, at most; what isn't compared isn't taken for moved. */
const COMPARE_BYTES = 32 << 20, COMPARE_FILES = 40;
/** Objects kept in memory: those of up to KEEP_ONE bytes (folders' lists mostly), KEEP_ALL in all. */
const KEEP_ONE = 1 << 20, KEEP_ALL = 24 << 20;

const folderOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const missing = (e: unknown) => e instanceof CoreError && e.kind === "MissingBlob";
const alike = (a: Bytes, b: Bytes) => a.length === b.length && a.every((x, i) => x === b[i]);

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
    await this.repo.loadIndex(h.index, this.fetch);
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
  /** The files the commit of `s` moved, new name to old: gone from one, made at the other, with the same bytes. */
  private async moves(s: Step): Promise<Map<string, string>> {
    if (s.moves) return s.moves;
    const out = new Map<string, string>(), changes = await this.changes(s);
    const gone = changes.filter((c) => c.kind === "removed").map((c) => c.path), made = changes.filter((c) => c.kind === "added");
    const on = gone.length && made.length && s.snap.parent ? (await this.step(s.snap.parent)).snap : null;
    if (on) {
      const sizes = new Map<string, number>();
      for (const dir of new Set(gone.map(folderOf))) for (const n of await this.repo.list(on, dir, this.fetch)) if (n.type === "file") sizes.set(dir ? `${dir}/${n.name}` : n.name, n.size);
      const left = new Set(gone);
      let bytes = 0, files = 0;
      for (const { path, node } of made) {
        // (the likeliest first: the same name elsewhere, then another name in the same folder)
        const near = (p: string) => (nameOf(p) === nameOf(path) ? 0 : folderOf(p) === folderOf(path) ? 1 : 2);
        const same = [...left].filter((p) => sizes.get(p) === node!.size).sort((a, b) => near(a) - near(b));
        let its: Bytes | null = null;
        for (const p of same) {
          if ((bytes += node!.size * (its ? 1 : 2)) > COMPARE_BYTES || ++files > COMPARE_FILES) break;
          its ??= await this.repo.read(s.snap, path, this.fetch);
          if (!alike(its, await this.repo.read(on, p, this.fetch))) continue;
          out.set(path, p);
          left.delete(p);
          break;
        }
      }
    }
    return (s.moves = out);
  }

  /** The versions of the file at `path` ("a/b.txt"), newest first; null after each commit looked at. */
  async *versions(path: string): AsyncGenerator<Version | null> {
    for await (const s of this.back()) {
      const c = (await this.changes(s)).find((x) => x.path === path && x.kind !== "removed");
      // (moved: no version of its own, the same bytes under another name)
      const old = c?.kind === "added" ? (await this.moves(s)).get(path) : undefined;
      if (c && old === undefined) yield { snapshot: s.snap.id, path, time: s.snap.time_ms, size: c.node!.size };
      path = old ?? path;
      yield null;
    }
  }

  /** The files that were deleted and are not there now, the last deleted first, each once; null after each commit looked at. */
  async *deleted(): AsyncGenerator<Deleted | null> {
    // (the newest word on a path says whether it is there)
    const told = new Set<string>();
    for await (const s of this.back()) {
      const changes = await this.changes(s), gone = changes.filter((c) => c.kind === "removed" && !told.has(c.path));
      for (const c of changes) told.add(c.path);
      const moved = gone.length ? new Set((await this.moves(s)).values()) : null;
      for (const c of gone) if (!moved!.has(c.path)) yield { snapshot: s.snap.parent!, path: c.path, time: s.snap.time_ms };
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
