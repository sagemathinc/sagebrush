// Two-way sync between a folder of this workspace and a cloud volume (DEV; plans/browser-sync-core-interface.md, draft
// 3). The core (cloud-core.ts: the WebAssembly one, or cloud-core-mock.ts until it lands) reads and writes the volume's
// objects; CloudClient (cloud-client.ts) moves them over /api/cloud/v1. Nothing here parses the format.
//
// One sync, from the volume's HEAD and this device's base (the snapshot it last agreed with, and each file's SHA-256
// then):
//   1. read HEAD; load its index files;
//   2. the remote changes: diff(base, head); the local ones: every file whose SHA-256 differs from the base's;
//   3. merge at file level: a path changed on one side only takes that side; changed on both, both are kept: the
//      remote's under the name, ours renamed "name (conflict, <device>).ext" and pushed (workspace-files §7.2). So too
//      where one side has a file and the other a folder of that name;
//   4. edit(head, our changes) -> staged objects; upload them under a push's lease; commit at HEAD's generation;
//   5. a 409 (HEAD moved) starts again at 1; a 410 (a staged object gone) uploads the same objects again once.
//
// What it never does (the security review's ruling, A0 §1b): treat an error as an empty volume. On any error in a pull, no
// remote removal is applied, every local file is kept and the base doesn't move (it moves once a pull is whole, and
// again after a commit): a pull that fails partway may already have
// written some files, but each only once its own bytes were read and checked, and removals come after all of them, so
// the next sync converges. A volume that answers 404 or 410 stops here as "volume-missing", every local
// file kept, and is recreated only when the person confirms (not this week). A remote removal moves the local file to
// Trash (Files.remove), never deletes it outright; a remote write over a file changed since it was listed keeps both.

import { CloudClient, CloudError } from "./cloud-client.ts";
import { MAX_NAME, PathError } from "./paths.ts";
import { CoreError, MAX_FILE_BYTES, MAX_INDEX_FILES, type Bytes, type Change, type Core, type Fetch, type Repo, type Snapshot, type Staged } from "./cloud-core.ts";

/** The folder being synced, by paths relative to it ("a/b.txt", no leading "/"). */
export interface Files {
  /** which folder on this device the base belongs to */
  readonly scope?: string;
  /** every file under the folder, with its SHA-256 (hex); paths still awaiting a hash go in skipped */
  list(skipped?: Set<string>): Promise<Map<string, string>>;
  /** one file's SHA-256 now, or null if it isn't there */
  sha(path: string): Promise<string | null>;
  read(path: string): Promise<Bytes>;
  // (write, remove and rename take the SHA-256 the file must still have, null for no file there: it is checked in the
  // change itself, so an edit landing after the caller's last look is never written over or moved away. Not as
  // expected: nothing changed, and they say so. Without `expect`, write and remove change whatever is there.)
  /** false if what's there isn't `expect` */
  write(path: string, bytes: Bytes, expect?: string | null): Promise<boolean>;
  /** to Trash: recoverable; false if what's there isn't `expect` */
  remove(path: string, expect?: string): Promise<boolean>;
  /** "changed" if `from` isn't `expect`, "taken" if something is at `to` */
  rename(from: string, to: string, expect: string): Promise<"done" | "changed" | "taken">;
  /** called after any change under the folder (to sync soon); returns its unsubscribe */
  watch?(f: () => void): () => void;
}

/** Where a device keeps its base between page loads. */
export interface BaseStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

// (the page's localStorage when it can be had, and this instance's last agreed base in memory beside it: a page that
// denies storage, or storage cleared under a running sync, still keeps a deletion a deletion while the instance lives.
// A save that storage refuses (a full quota) is an error, as it always was: the sync reports it, the next save
// tries storage again, and a reopened page never meets a base older than the one it last reported as synced)
function defaultBaseStore(): BaseStore {
  const memory = new Map<string, string>();
  let storage: Storage | undefined;
  try { storage = globalThis.localStorage ?? undefined; } catch {}
  return {
    get(key) {
      let t: string | null = null;
      try { t = storage ? storage.getItem(key) : null; } catch {}
      if (t !== null) memory.set(key, t);
      return t ?? memory.get(key) ?? null;
    },
    set(key, value) {
      memory.set(key, value);
      storage?.setItem(key, value);
    },
  };
}

export type SyncState =
  /** too_large: files over the core's per-file limit, kept here and not pushed */
  | { state: "idle"; generation: number; snapshot: string | null; conflicts: string[]; too_large?: string[] }
  | { state: "pulling" }
  | { state: "pushing"; staged: number; total: number }
  | { state: "error"; message: string }
  /** the volume has as many index files as a snapshot may name: nothing can be pushed until it's compacted; pulls
   *  still work, and no file is to blame */
  | { state: "needs-compaction"; index_files: number }
  /** the volume answered 404 or 410: nothing applied, every local file kept; recreate only on the person's word */
  | { state: "volume-missing"; status: number };

/** `owed`: files removed on the volume while their bytes were still to come here, with the SHA-256 each had: to Trash
 *  once they're here, if they're still those bytes. */
type Base = { generation: number; snapshot: string | null; files: Record<string, string>; owed?: Record<string, string> };

/** Attempts at one file of a pull while it keeps changing here. */
const FILE_TRIES = 20;

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (bytes: Bytes) => hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
const b64 = (bytes: Bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** A push's changes in an order that can be cut anywhere between units: each written file with the removals its name needs
 *  (a file where its folder goes, or the files of a folder where it goes), before the other writes that need them; the
 *  other removals last, so a renamed file's new name is never pushed after its old one is gone. */
function inOrder(changes: Change[]): Change[][] {
  const above = (p: string) => p.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"));
  const writes = new Map<string, Change[]>(), removals = new Map<string, Change>();
  for (const c of changes) if (c.bytes !== null) writes.set(c.path, [c]); else removals.set(c.path, c);
  for (const [p, c] of removals) {
    const at = above(p).find((f) => writes.has(f));
    if (at === undefined) continue;
    writes.get(at)!.unshift(c);
    removals.delete(p);
  }
  for (const [p, unit] of writes) {
    for (const f of above(p)) {
      const c = removals.get(f);
      if (!c) continue;
      unit.unshift(c);
      removals.delete(f);
    }
  }
  return [...writes.values(), ...[...removals.values()].map((c) => [c])];
}

/** "dir/name (conflict, device).ext": the extension kept last; a dotfile's leading dot is part of its name. */
export function conflictName(path: string, device: string, taken: (p: string) => boolean): string {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1), name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  const enc = new TextEncoder();
  for (let n = 1; ; n++) {
    const tail = ` (conflict, ${device}${n > 1 ? ` ${n}` : ""})${ext}`;
    const room = MAX_NAME - enc.encode(tail).length;
    if (room < 0) throw new PathError("the conflict suffix and extension are too long for a file name");
    // (encodeInto reads only whole characters that fit, including when the number gets longer)
    const { read } = enc.encodeInto(stem, new Uint8Array(room));
    const p = dir + stem.slice(0, read) + tail;
    if (!taken(p)) return p;
  }
}

/** A Fetch for the core over one volume's objects (keys relative to v/<vid>/). CloudError keeps its status, so a 404
 *  reaches the core as MissingBlob. A pack may be named in restic's layout, data/<first two hex digits>/<id>: the
 *  route serves it by its id alone (the fan-out is only how the bucket stores it), so the id is the last segment. */
export function volumeFetch(client: CloudClient, vid: string): Fetch {
  return (key, range) => {
    const parts = key.split("/");
    const kind = parts[0], id = parts[parts.length - 1];
    const shaped =
      kind === "data" ? parts.length === 2 || (parts.length === 3 && parts[1] === id.slice(0, 2)) : (kind === "index" || kind === "snapshots" || kind === "keys") && parts.length === 2;
    if (!shaped) return Promise.reject(new CoreError("Unsupported", key));
    return client.read(vid, kind as "data" | "index" | "snapshots" | "keys", id, range ? [range.start, range.end] : undefined);
  };
}

export type VolumeOptions = {
  vid: string;
  client: CloudClient;
  repo: Repo;
  /** this device's name in conflict copies and snapshots */
  device: string;
  store?: BaseStore;
  now?: () => number;
  /** for tests: called after every staged object is uploaded, before the commit (a crash point) */
  hooks?: { beforeCommit?: (staged: number) => Promise<void> };
  /** attempts at one sync when HEAD keeps moving under it */
  attempts?: number;
};

export class VolumeSync {
  readonly vid: string;
  private readonly o: VolumeOptions;
  private readonly fetch: Fetch;
  private readonly store: BaseStore;
  private readonly now: () => number;
  private subs = new Set<(s: SyncState) => void>();
  private last: SyncState = { state: "pulling" };
  private running: Promise<SyncState> | null = null;
  private again = false;
  /** what a pull that hasn't ended yet did here, by path (null: the file went): a pull that fails leaves the base where it
   *  was, and the next one must not take these for the person's changes */
  private pulled = new Map<string, string | null>();
  /** the conflict copies made since a sync last ended in sync: a push split or retried, or an error, forgets none */
  private conflicts: string[] = [];
  private unwatch: (() => void) | null = null;

  constructor(readonly files: Files, o: VolumeOptions) {
    this.o = o;
    this.vid = o.vid;
    this.fetch = volumeFetch(o.client, o.vid);
    this.store = o.store ?? defaultBaseStore();
    this.now = o.now ?? Date.now;
  }

  // ---- making and opening a volume
  /** A new volume for `passphrase`: its config and its one key file (at the core's KDF floor or above). */
  static async create(client: CloudClient, core: Core, passphrase: string): Promise<string> {
    const config = await core.createConfig(), key = await core.createKey(passphrase);
    const made = await client.createVolume({ sealed_meta: "", config: b64(config), key_commitment: await sha256(key), key: b64(key) });
    return made.vid;
  }

  /** The volume's repository, unlocked by `passphrase` with one of its key files; CoreError BadKey if none opens. */
  static async open(client: CloudClient, core: Core, vid: string, passphrase: string): Promise<Repo> {
    const config = await client.read(vid, "config");
    const ids = await client.keys(vid);
    if (ids.length === 0) throw new CoreError("BadKey", "this volume has no key file");
    let last: unknown;
    for (const id of ids) {
      try {
        return await core.open(config, await client.read(vid, "keys", id), passphrase);
      } catch (e) {
        if (!(e instanceof CoreError && e.kind === "BadKey")) throw e;
        last = e;
      }
    }
    throw last;
  }

  // ---- state
  onState(f: (s: SyncState) => void): () => void {
    this.subs.add(f);
    f(this.last);
    return () => this.subs.delete(f);
  }
  get state(): SyncState {
    return this.last;
  }
  private tell(s: SyncState): SyncState {
    this.last = s;
    for (const f of this.subs) f(s);
    return s;
  }

  /** Whether this device has synced this folder with this volume before. */
  hasBase(): boolean {
    return this.loadBase() !== null;
  }

  private baseKey() {
    const key = `sagebrush-cloud-volume:${this.vid}:${this.o.device}`;
    return this.files.scope === undefined ? key : `sagebrush-cloud-folder:${JSON.stringify([this.vid, this.o.device, this.files.scope])}`;
  }
  private loadBase(): Base | null {
    const t = this.store.get(this.baseKey());
    if (!t) return null;
    try {
      const b = JSON.parse(t) as Base;
      if (typeof b.generation !== "number" || !b.files || typeof b.files !== "object") return null;
      // (JSON gives the table a prototype again: every path, even "__proto__", is just a file)
      b.files = Object.assign(Object.create(null), b.files);
      b.owed = Object.assign(Object.create(null), b.owed);
      return b;
    } catch {
      return null;
    }
  }
  private saveBase(b: Base) {
    this.store.set(this.baseKey(), JSON.stringify(b));
    this.pulled.clear();
  }

  /** Sync now, and again after every local change (Files.watch). The page also calls sync() on the account
   *  socket's volume_head notice. */
  start(): Promise<SyncState> {
    this.unwatch ??= this.files.watch?.(() => void this.sync()) ?? null;
    return this.sync();
  }
  stop() {
    this.unwatch?.();
    this.unwatch = null;
  }

  /** One sync, or the one running (and one more after it, if this was asked for while it ran). */
  sync(): Promise<SyncState> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      let s: SyncState;
      do {
        this.again = false;
        s = await this.once();
      } while (this.again && (s.state === "idle"));
      if (s.state === "idle") this.conflicts = [];
      return s;
    })().finally(() => (this.running = null));
    return this.running;
  }

  private async once(): Promise<SyncState> {
    const attempts = this.o.attempts ?? 5;
    try {
      for (let i = 0; i < attempts; ) {
        const r = await this.attempt();
        // (a push split because the core refused it whole: the rest is pushed next, not counted as a retry)
        if (r === "more") continue;
        if (r !== "moved") return r;
        i++;
      }
      return this.tell({ state: "error", message: "the volume kept changing during the sync; it will be tried again" });
    } catch (e) {
      if (e instanceof CloudError && (e.status === 404 || e.status === 410) && e.code !== "gone")
        return this.tell({ state: "volume-missing", status: e.status });
      return this.tell({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  /** One pass: pull and merge, then push. "moved" when HEAD moved under the commit (start again); "more" when only
   *  part of our changes fit one push (the core's TooLarge: over its packs or index files per snapshot). */
  private async attempt(): Promise<SyncState | "moved" | "more"> {
    const { client, repo, device } = this.o;
    this.tell({ state: "pulling" });
    // (any error from here on removes nothing and leaves the base where it was: it propagates to once())
    const head = await client.head(this.vid);
    if (head.generation > 0 && !head.snapshot) throw new CoreError("CorruptBlob", "the volume HEAD has no snapshot");
    await repo.loadIndex(head.index, this.fetch);
    const headSnap: Snapshot | null = head.snapshot ? await repo.snapshot(head.snapshot, this.fetch) : null;
    const base = this.loadBase();
    const baseFiles: Record<string, string> = base?.files ?? Object.create(null);
    const owed: Record<string, string> = Object.assign(Object.create(null), base?.owed);
    const pulled = this.pulled;
    // (what p had when this device last took the volume's side of it)
    const before = (p: string): string | null => (pulled.has(p) ? pulled.get(p)! : baseFiles[p] ?? owed[p] ?? null);
    const skipped = new Set<string>();
    const local = await this.files.list(skipped);

    // (our changes since the base: written, made or removed)
    const ours = new Map<string, string | null>();
    for (const [p, sha] of local) if (before(p) !== sha) ours.set(p, sha);
    for (const p of [...Object.keys(baseFiles), ...pulled.keys()]) if (!local.has(p) && !skipped.has(p) && before(p) !== null) ours.set(p, null);

    // (a file removed there, to Trash here: only the bytes listed. An edit made since stays, and is pushed again as any
    // other)
    const trash = async (p: string) => {
      if (await this.files.remove(p, local.get(p)!)) {
        pulled.set(p, null);
        return;
      }
      const now = await this.files.sha(p);
      if (now !== null) ours.set(p, now);
    };

    // (theirs, applied: what HEAD has that the base didn't)
    const agreed: Record<string, string> = Object.assign(Object.create(null), baseFiles);
    if (headSnap && base?.snapshot !== head.snapshot) {
      const baseSnap = base?.snapshot ? await repo.snapshot(base.snapshot, this.fetch) : null;
      const diff = await repo.diff(baseSnap, headSnap, this.fetch);
      // (what an unfinished pull did, and HEAD has since undone: to be undone here too)
      const told = new Set(diff.map((d) => d.path));
      for (const p of pulled.keys()) if (!told.has(p)) diff.push({ path: p, kind: p in baseFiles ? "changed" : "removed" });
      // (names no conflict copy may take: any here, any the volume has or is sending, any found taken as one was moved)
      const used = new Set(diff.filter((d) => d.kind !== "removed").map((d) => d.path));
      const folders = new Set<string>();
      const above = (p: string) => { const out: string[] = []; for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) out.push(p.slice(0, i)); return out; };
      const listed = (p: string, sha: string) => { local.set(p, sha); for (const f of above(p)) folders.add(f); };
      for (const [p, sha] of local) listed(p, sha);
      const taken = (p: string) => local.has(p) || folders.has(p) || skipped.has(p) || ours.has(p) || p in agreed || used.has(p);
      // (our file moved to `copy`, to be pushed under that name; false if it wasn't: it changed, or the name was taken)
      const aside = async (p: string, copy: string, sha: string) => {
        const moved = await this.files.rename(p, copy, sha);
        // (its folders too: one with nothing in it, which no listing shows, may be what has the name)
        if (moved === "taken") for (const f of [copy, ...above(copy)]) used.add(f);
        if (moved !== "done") return false;
        pulled.set(p, null);
        local.delete(p);
        ours.delete(p);
        listed(copy, sha);
        ours.set(copy, sha);
        this.conflicts.push(copy);
        return true;
      };
      // (a name is a file or a folder, never both: what stands here in the way of the volume's p, a file at a folder it
      // needs or files under it, goes first: to Trash if it's as agreed (the volume can't have it any more), and
      // otherwise aside as a conflict copy, a folder's files together. False if any of it changed meanwhile)
      const clear = async (p: string) => {
        const file = above(p).find((f) => local.has(f));
        const inside = folders.has(p) ? [...local.keys()].filter((q) => q.startsWith(p + "/")) : [];
        let copy: string | null = null;
        for (const q of file !== undefined ? [file] : inside) {
          const now = await this.files.sha(q);
          if (now === null) local.delete(q);
          else if (now === before(q)) {
            if (!(await this.files.remove(q, now))) return false;
            pulled.set(q, null);
            local.delete(q);
            ours.delete(q);
          } else {
            copy ??= conflictName(file ?? p, device, taken);
            if (!(await aside(q, file !== undefined ? copy : copy + q.slice(p.length), now))) return false;
          }
        }
        return true;
      };
      // (written and changed files first, each once its own bytes are read and checked; removals only after all of
      // them: a pull that fails partway has written only correct files, removed nothing, and not moved the base. The one
      // removal that can't wait, of what stands in the way of a file, comes once that file's bytes are checked)
      const ordered = [...diff.filter((d) => d.kind !== "removed"), ...diff.filter((d) => d.kind === "removed")];
      for (const d of ordered) {
        const p = d.path;
        if (d.kind === "removed") {
          delete agreed[p];
          if (ours.has(p)) continue; // (changed here, removed there: ours is pushed again)
          if (local.has(p)) await trash(p);
          else if (skipped.has(p) && before(p) !== null) owed[p] = before(p)!; // (its bytes aren't here to compare yet)
          continue;
        }
        const bytes = await repo.read(headSnap, p, this.fetch);
        const sha = await sha256(bytes);
        agreed[p] = sha;
        if (sha === before(p) && !(p in owed)) continue; // (not changed there since: whatever changed here stands)
        // (each step only if the file is still what was just read here: an edit landing in between starts the file again)
        for (let tries = 0; ; tries++) {
          if (tries === FILE_TRIES) throw new Error(`${p} couldn't be written: it kept changing here, or something that isn't synced has its name`);
          const now = await this.files.sha(p);
          if (now === sha) {
            pulled.set(p, sha);
            break;
          }
          // (changed on both sides, or here since it was listed: both kept, ours under a new name)
          if (now !== null && now !== before(p)) {
            await aside(p, conflictName(p, device, taken), now);
            continue;
          }
          if (now === null && !(await clear(p))) continue;
          if (await this.files.write(p, bytes, now)) {
            pulled.set(p, sha);
            break;
          }
          // (something new here, perhaps in its way: listed again, and ours as any other, but for what this pull wrote)
          if (now === null) {
            for (const [q, was] of await this.files.list(skipped)) {
              if (local.has(q)) continue;
              listed(q, was);
              if (was !== before(q)) ours.set(q, was);
            }
          }
        }
        ours.delete(p);
      }
    }

    // (removals owed from before: the volume has the file again, or it is here now, or gone, or still to come)
    for (const p of Object.keys(owed)) {
      if (!(p in agreed)) {
        if (skipped.has(p)) continue;
        if (local.get(p) === owed[p]) await trash(p);
      }
      delete owed[p];
    }

    // (the pull is done: agreed before anything is pushed. If HEAD moves before our commit, what was just pulled is
    // compared with this, so a file removed there meanwhile is removed here, never taken for a new one of ours. A store
    // that refuses it, as a full one, doesn't keep our changes from going up: the error is said when nothing is left to push)
    let refused: { error: unknown } | null = null;
    try {
      this.saveBase({ generation: head.generation, snapshot: head.snapshot, files: agreed, owed });
    } catch (error) {
      refused = { error };
    }
    const settled = (s: SyncState) => {
      if (refused) throw refused.error;
      return this.tell(s);
    };

    if (ours.size === 0) return settled({ state: "idle", generation: head.generation, snapshot: head.snapshot, conflicts: [...this.conflicts] });

    // (every push adds one index file: a volume at the limit takes none until its index is compacted, whatever we
    // send; that's the volume's state, not any file's)
    if (head.index.length + 1 > MAX_INDEX_FILES) return settled({ state: "needs-compaction", index_files: head.index.length });

    // (ours, pushed on HEAD; a file over the core's per-file limit is kept here and named, never sent)
    const changes: Change[] = [];
    const pushed: Record<string, string | null> = Object.create(null);
    const tooLarge: string[] = [];
    for (const [p] of ours) {
      const sha = await this.files.sha(p);
      if (sha === null) {
        if (p in agreed) changes.push({ path: p, bytes: null, mtime_ms: this.now() });
        pushed[p] = null;
        continue;
      }
      const bytes = await this.files.read(p);
      if (bytes.length > MAX_FILE_BYTES) {
        tooLarge.push(p);
        continue;
      }
      const now = await sha256(bytes);
      if (now === agreed[p]) continue; // (as the volume has it already)
      changes.push({ path: p, bytes, mtime_ms: this.now() });
      pushed[p] = now;
    }
    if (changes.length === 0)
      return settled({ state: "idle", generation: head.generation, snapshot: head.snapshot, conflicts: [...this.conflicts], ...(tooLarge.length ? { too_large: tooLarge } : {}) });
    // (too large for one push: half of it, then half again, until it fits; the rest goes in the next push)
    let units = inOrder(changes), batch = changes, staged: Staged;
    for (;;) {
      try {
        staged = await repo.edit(headSnap, batch, this.fetch, { device, time_ms: this.now() });
        break;
      } catch (e) {
        if (!(e instanceof CoreError && e.kind === "TooLarge" && units.length > 1)) throw e;
        units = units.slice(0, Math.ceil(units.length / 2));
        batch = units.flat();
      }
    }
    const generation = await this.push(head.generation, staged);
    if (generation === "moved") return "moved";
    const inBatch = new Set(batch.map((c) => c.path));
    const deferred = new Set(changes.filter((c) => !inBatch.has(c.path)).map((c) => c.path));
    for (const [p, sha] of Object.entries(pushed)) {
      if (deferred.has(p)) continue;
      if (sha === null) delete agreed[p];
      else agreed[p] = sha;
    }
    this.saveBase({ generation, snapshot: staged.snapshot, files: agreed, owed });
    if (deferred.size > 0) return "more";
    return this.tell({ state: "idle", generation, snapshot: staged.snapshot, conflicts: [...this.conflicts], ...(tooLarge.length ? { too_large: tooLarge } : {}) });
  }

  /** Upload `staged` under a push's lease and commit it at `base`: the new generation, or "moved" on a 409. A 410
   *  (a staged object gone, or the lease ended) uploads it all again once, under a new push. */
  private async push(base: number, staged: Staged): Promise<number | "moved"> {
    const { client } = this.o;
    for (let round = 0; ; round++) {
      let push_id: string;
      try {
        push_id = (await client.push(this.vid, base)).push_id;
      } catch (e) {
        if (e instanceof CloudError && e.status === 409) return "moved";
        throw e;
      }
      const total = staged.objects.length;
      this.tell({ state: "pushing", staged: 0, total });
      let n = 0;
      for (const obj of staged.objects) {
        await client.putObject(this.vid, push_id, obj.sha256, obj.bytes);
        this.tell({ state: "pushing", staged: ++n, total });
      }
      await this.o.hooks?.beforeCommit?.(n);
      try {
        const r = await client.commit(this.vid, { push_id, base_generation: base, snapshot: staged.snapshot, index: staged.index, packs: staged.packs, declared_bytes: staged.declared_bytes, on_conflict: "reject" });
        return r.generation;
      } catch (e) {
        if (e instanceof CloudError && e.status === 409) return "moved";
        if (e instanceof CloudError && e.status === 410 && e.code === "gone" && round === 0) continue;
        throw e;
      }
    }
  }
}

