// Two-way sync between a folder of this workspace and a cloud volume (DEV; plans/browser-sync-core-interface.md, draft
// 3). The core (cloud-core.ts: the WebAssembly one, or cloud-core-mock.ts until it lands) reads and writes the volume's
// objects; CloudClient (cloud-client.ts) moves them over /api/cloud/v1. Nothing here parses the format.
//
// One sync, from the volume's HEAD and this device's base (the snapshot it last agreed with, and each file's SHA-256
// then):
//   1. read HEAD; load its index files;
//   2. the remote changes: diff(base, head); the local ones: every file whose SHA-256 differs from the base's;
//   3. merge at file level: a path changed on one side only takes that side; changed on both, both are kept: the
//      remote's under the name, ours renamed "name (conflict, <device>).ext" and pushed (workspace-files §7.2);
//   4. edit(head, our changes) -> staged objects; upload them under a push's lease; commit at HEAD's generation;
//   5. a 409 (HEAD moved) starts again at 1; a 410 (a staged object gone) uploads the same objects again once.
//
// What it never does (the security review's ruling, A0 §1b): treat an error as an empty volume. On any error, no remote
// removal is applied, every local file is kept and the base doesn't move: a pull that fails partway may already have
// written some files, but each only once its own bytes were read and checked, and removals come after all of them (but
// one that makes way for a file or folder of the same name, unchanged here, to Trash: clearWay), so the next sync
// converges. A volume that answers 404 or 410 stops here as "volume-missing", every local
// file kept, and is recreated only when the person confirms (not this week). A remote removal moves the local file to
// Trash (Files.remove), never deletes it outright; a remote write over a file changed since it was listed keeps both. A
// file that isn't the volume's (Files.owned: held back, another account's) is never read for a push, written over or
// removed: where the volume writes its path, it is moved aside first, still not the volume's.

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
  /** `expect` (when given): the file's SHA-256 the sync last saw there, null for none; a Files that can check it refuses
   *  (throws) when the file changed since, so an edit made a moment before is never written over. "unread": these bytes
   *  can't be shown here (a document of a later format, say): nothing was written, and they stay the volume's only */
  write(path: string, bytes: Bytes, expect?: string | null): Promise<void | "unread">;
  /** the name `path` is listed under here, when a name typed in another form is the same one to this device */
  listed?(path: string): string;
  /** whether this device can hold no file at `path` (a name it doesn't allow): it stays the volume's only */
  refuses?(path: string): boolean;
  /** to Trash: recoverable. `expect`, as write's */
  remove(path: string, expect?: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** whatever a listing keeps between calls is read again by the next one */
  fresh?(): void;
  /** called after any change under the folder (to sync soon); returns its unsubscribe */
  watch?(f: () => void): () => void;
  /** whether the file at `path` is the volume's to receive (true when nothing is there): one that isn't (held back,
   *  another account's) is listed as skipped, never read for a push, never written over and never removed; a pull
   *  that meets one at a path the volume writes moves it aside, still not the volume's */
  owned?(path: string): Promise<boolean>;
  /** what is at `path` here: a file, a folder, or nothing (a pull meets a file where the volume has a folder, or the
   *  reverse) */
  kind?(path: string): Promise<"file" | "folder" | null>;
  /** removes the folder at `path`, which has no file left in it (to Trash) */
  rmdir?(path: string): Promise<void>;
  /** whether what differs at `path` here (written, made or removed) was done by someone else than the volume's account
   *  (another account signed in here then): not sent as its change; what was written is set aside, no longer the
   *  volume's (disown), and the volume's own is written back */
  foreign?(path: string): Promise<boolean>;
  /** the file at `path` is no longer the volume's to receive */
  disown?(path: string): Promise<void>;
}

/** Where a device keeps its base between page loads. */
export interface BaseStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export type SyncState =
  /** unread: files the volume has that this device can't take (Files.write, refuses): only there; too_large: files over the core's per-file limit, kept here and not pushed */
  | { state: "idle"; generation: number; snapshot: string | null; conflicts: string[]; too_large?: string[]; too_large_at?: Record<string, string>; unread?: string[] }
  | { state: "pulling" }
  | { state: "pushing"; staged: number; total: number }
  /** quota: this device's storage refused a write (full) */
  | { state: "error"; message: string; quota?: true }
  /** the volume has as many index files as a snapshot may name: nothing can be pushed until it's compacted; pulls
   *  still work, and no file is to blame */
  | { state: "needs-compaction"; index_files: number }
  /** the volume answered 404 or 410: nothing applied, every local file kept; recreate only on the person's word */
  | { state: "volume-missing"; status: number };

/** `unread`: the volume's files this device couldn't take, by path, at the SHA-256 they have there ("" when not read):
 *  never agreed on, so what is here at such a path (an older version, another file) is never sent over them. */
type Base = { generation: number; snapshot: string | null; files: Record<string, string>; unread?: Record<string, string> };

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (bytes: Bytes) => hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
const b64 = (bytes: Bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** "dir/name (conflict, device).ext": the extension kept last; a dotfile's leading dot is part of its name; a board's
 *  ".board.json" is its extension whole, so its copy is a board too. */
export function conflictName(path: string, device: string, taken: (p: string) => boolean): string {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1), name = path.slice(slash + 1);
  const board = /\.board\.json$/i.exec(name);
  const dot = board && board.index > 0 ? board.index : name.lastIndexOf(".");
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
  /** the volume's repository, unlocked; absent (locked) every sync fails as "locked" until setRepo, while pending() and
   *  hasBase() still answer */
  repo?: Repo;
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
  private readonly store: BaseStore | null;
  private readonly now: () => number;
  private subs = new Set<(s: SyncState) => void>();
  private last: SyncState = { state: "pulling" };
  private running: Promise<SyncState> | null = null;
  private again = false;
  private unwatch: (() => void) | null = null;
  private repo: Repo | null;
  private kept = new Map<string, Bytes>();
  /** the files left only in the volume tried again: once by this page (a newer one may take them) */
  private retried = false;
  /** conflict copies made by an attempt that started again (a file and a folder met): said with the sync's end */
  private carried: string[] = [];

  constructor(readonly files: Files, o: VolumeOptions) {
    this.o = o;
    this.repo = o.repo ?? null;
    this.vid = o.vid;
    // (the index files and snapshots read are kept while HEAD names them: each is what its name says, for good, and a
    //  look at a volume nothing changed in asks for its HEAD only, however many pushes it has had)
    const fetch = volumeFetch(o.client, o.vid);
    this.fetch = async (key, range) => {
      if (range || !/^(index|snapshots)\//.test(key)) return fetch(key, range);
      const b = this.kept.get(key) ?? (await fetch(key));
      this.kept.set(key, b);
      return b.slice();
    };
    // (the page's localStorage by default: its own get and set are getItem and setItem)
    this.store = o.store ?? (typeof localStorage === "undefined" ? null : { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) });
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
    if (s.state === "idle") this.retried = true;
    for (const f of this.subs) f(s);
    return s;
  }

  /** The volume's repository, unlocked (a sync waits for it until then), or null: locked again. */
  setRepo(repo: Repo | null) {
    this.repo = repo;
  }
  /** A sync is running. */
  get busy(): boolean {
    return this.running !== null;
  }
  get unlocked(): boolean {
    return this.repo !== null;
  }

  /** Whether this device has synced this folder with this volume before. */
  hasBase(): boolean {
    return this.loadBase() !== null;
  }

  /** This device's changes the volume doesn't have yet, as far as this device knows (no request): every file written,
   *  made or removed here since the last sync agreed. Files over the core's per-file limit count (they never go up). */
  async pending(): Promise<{ count: number; paths: string[]; shas: Record<string, string | null> }> {
    const base = this.loadBase();
    const baseFiles: Record<string, string> = base?.files ?? Object.create(null);
    const skipped = new Set<string>();
    const local = await this.files.list(skipped);
    const paths: string[] = [];
    for (const [p, sha] of local) if (baseFiles[p] !== sha) paths.push(p);
    for (const p of Object.keys(baseFiles)) if (!local.has(p) && !skipped.has(p)) paths.push(p);
    const shas: Record<string, string | null> = Object.create(null);
    for (const p of paths) shas[p] = local.get(p) ?? null;
    return { count: paths.length, paths: paths.sort(), shas };
  }

  private baseKey() {
    const key = `sagebrush-cloud-volume:${this.vid}:${this.o.device}`;
    return this.files.scope === undefined ? key : `sagebrush-cloud-folder:${JSON.stringify([this.vid, this.o.device, this.files.scope])}`;
  }
  private loadBase(): Base | null {
    const t = this.store?.get(this.baseKey());
    if (!t) return null;
    try {
      const b = JSON.parse(t) as Base;
      if (typeof b.generation !== "number" || !b.files || typeof b.files !== "object") return null;
      // (JSON gives the table a prototype again: every path, even "__proto__", is just a file)
      b.files = Object.assign(Object.create(null), b.files);
      return b;
    } catch {
      return null;
    }
  }
  private saveBase(b: Base) {
    this.store?.set(this.baseKey(), JSON.stringify(b));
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
      const quota = (e as { name?: string })?.name === "QuotaExceededError" || /quota/i.test(String((e as Error)?.message ?? ""));
      return this.tell({ state: "error", message: e instanceof Error ? e.message : String(e), ...(quota ? { quota: true as const } : {}) });
    }
  }

  /** One pass: pull and merge, then push. "moved" when HEAD moved under the commit (start again); "more" when only
   *  part of our changes fit one push (the core's TooLarge: over its packs or index files per snapshot). */
  private async attempt(): Promise<SyncState | "moved" | "more"> {
    const { client, device } = this.o;
    const repo = this.repo;
    if (!repo) throw new CoreError("BadKey", "this volume isn't unlocked here yet");
    this.tell({ state: "pulling" });
    // (any error from here on removes nothing and leaves the base where it was: it propagates to once())
    const head = await client.head(this.vid);
    if (head.generation > 0 && !head.snapshot) throw new CoreError("CorruptBlob", "the volume HEAD has no snapshot");
    await repo.loadIndex(head.index, this.fetch);
    const headSnap: Snapshot | null = head.snapshot ? await repo.snapshot(head.snapshot, this.fetch) : null;
    const base = this.loadBase();
    const named = new Set([...head.index.map((id) => `index/${id}`), `snapshots/${head.snapshot}`]);
    for (const k of this.kept.keys()) if (!named.has(k)) this.kept.delete(k);
    const baseFiles: Record<string, string> = base?.files ?? Object.create(null);
    const skipped = new Set<string>();
    const local = await this.files.list(skipped);

    // (our changes since the base: written, made or removed)
    const ours = new Map<string, string | null>();
    for (const [p, sha] of local) if (baseFiles[p] !== sha) ours.set(p, sha);
    for (const p of Object.keys(baseFiles)) if (!local.has(p) && !skipped.has(p)) ours.set(p, null);

    // (theirs, applied: what HEAD has that the base didn't)
    const conflicts: string[] = [];
    const agreed: Record<string, string> = Object.assign(Object.create(null), baseFiles);
    const unread: Record<string, string> = Object.assign(Object.create(null), base?.unread);
    const keep = (generation: number, snapshot: string | null) => this.saveBase({ generation, snapshot, files: agreed, ...(Object.keys(unread).length ? { unread } : {}) });
    // (an older version removed here of a file whose newer one was never shown here: that one stays in the volume)
    for (const [p, sha] of [...ours]) if (sha === null && p in unread) { ours.delete(p); delete agreed[p]; }
    const taken = (p: string) => local.has(p) || skipped.has(p) || ours.has(p);
    // (what someone else than the volume's account did here isn't its change: set aside, held back; the volume's own
    //  file is written again below, as if it had changed there. Disowned first: stopped in between, it's never sent)
    const again: string[] = [];
    for (const [p, sha] of [...ours]) {
      if (!this.files.foreign || !(await this.files.foreign(p))) continue;
      if (sha !== null) {
        await this.files.disown?.(p);
        const aside = p in baseFiles ? conflictName(p, device, taken) : p;
        if (aside !== p) { await this.files.rename(p, aside); conflicts.push(aside); }
        local.delete(p);
        skipped.add(aside);
      }
      ours.delete(p);
      if (p in baseFiles) again.push(p);
    }
    if (headSnap && !this.retried) again.push(...Object.keys(unread).filter((p) => !again.includes(p)));
    if (headSnap && (base?.snapshot !== head.snapshot || again.length)) {
      const baseSnap = base?.snapshot ? await repo.snapshot(base.snapshot, this.fetch) : null;
      let diff: { path: string; kind: string }[] = base?.snapshot === head.snapshot ? [] : await repo.diff(baseSnap, headSnap, this.fetch);
      const changed = new Set(diff.map((d) => d.path));
      for (const p of again) if (!changed.has(p)) diff.push({ path: p, kind: "changed" });
      // (a name this device doesn't allow: only in the volume, and the rest goes on)
      diff = diff.filter((d) => {
        if (d.kind === "removed" || !this.files.refuses?.(d.path)) return true;
        unread[d.path] = "";
        return false;
      });
      // (a path the volume now has as a file where this device has a folder, or under what is a file here: made room
      //  for first, with nothing lost (clearWay); started again when a whole folder had to move aside)
      if (await this.clearWay(diff, { local, skipped, ours, baseFiles, conflicts, taken })) return "moved";
      // (written and changed files first, each once its own bytes are read and checked; removals only after all of
      // them: a pull that fails partway has written only correct files, removed nothing but what made way (to Trash,
      // unchanged here), and not moved the base)
      const ordered = [...diff.filter((d) => d.kind !== "removed"), ...diff.filter((d) => d.kind === "removed")];
      for (const d of ordered) {
        const p = d.path;
        if (d.kind === "removed") {
          delete agreed[p];
          delete unread[p];
          if (ours.has(p)) continue; // (changed here, removed there: ours is pushed again)
          if (local.has(p) && (await this.files.sha(p)) === local.get(p)) await this.files.remove(p, local.get(p));
          continue;
        }
        const bytes = await repo.read(headSnap, p, this.fetch);
        const sha = await sha256(bytes);
        agreed[p] = sha;
        delete unread[p];
        // (not taken here: only in the volume, and what this device had there is still what it agreed on)
        const put = async (expect: string | null) => {
          if ((await this.files.write(p, bytes, expect)) !== "unread") return;
          unread[p] = sha;
          if (expect === null) delete agreed[p];
          else agreed[p] = expect;
        };
        const now = await this.files.sha(p);
        if (now === sha) {
          ours.delete(p);
          continue;
        }
        // (a file here that isn't the volume's (held back, another account's) where the volume has one: moved aside, still
        //  not the volume's (never sent), and the volume's written at its name; nothing of it goes up)
        if (now !== null && this.files.owned && !(await this.files.owned(p))) {
          const aside = conflictName(p, device, taken);
          await this.files.rename(p, aside);
          skipped.delete(p);
          skipped.add(aside);
          await put(null);
          ours.delete(p);
          continue;
        }
        // (changed on both sides, or changed here since it was listed: both kept, ours under a new name. Removed here
        //  when listed but there again now (made again since): changed here too, never written over)
        const changedHere = now !== null && ((ours.has(p) && ours.get(p) !== null) || now !== (baseFiles[p] ?? null));
        let expect: string | null = now;
        if (now !== null && changedHere) {
          const copy = conflictName(p, device, taken);
          await this.files.rename(p, copy);
          local.set(copy, now);
          ours.set(copy, now);
          conflicts.push(copy);
          expect = null;
        }
        // (written only over what was just checked: a change made here since is refused, kept, and met next time)
        await put(expect);
        ours.delete(p);
      }
    }

    // (the volume has a file at this path that this device couldn't take: what was made or changed here is kept beside
    //  it, never sent over it)
    for (const [p, sha] of [...ours]) {
      if (sha === null || !(p in unread)) continue;
      const copy = conflictName(p, device, taken);
      await this.files.rename(p, copy);
      ours.delete(p);
      delete agreed[p];
      ours.set(copy, sha);
      conflicts.push(copy);
    }

    conflicts.push(...this.carried.splice(0));
    const onlyThere = Object.keys(unread).length ? { unread: Object.keys(unread).sort() } : {};
    if (ours.size === 0) {
      keep(head.generation, head.snapshot);
      return this.tell({ state: "idle", generation: head.generation, snapshot: head.snapshot, conflicts, ...onlyThere });
    }

    // (every push adds one index file: a volume at the limit takes none until its index is compacted, whatever we
    // send; that's the volume's state, not any file's)
    if (head.index.length + 1 > MAX_INDEX_FILES) {
      keep(head.generation, head.snapshot);
      return this.tell({ state: "needs-compaction", index_files: head.index.length });
    }

    // (ours, pushed on HEAD; a file over the core's per-file limit is kept here and named, never sent)
    const changes: Change[] = [];
    const pushed: Record<string, string | null> = Object.create(null);
    const tooLarge: string[] = [], tooLargeAt: Record<string, string> = Object.create(null);
    for (const [p] of ours) {
      // (a name in another form than this device lists: gone, its file sent under the name it has here)
      const sha = (this.files.listed?.(p) ?? p) === p ? await this.files.sha(p) : null;
      // (asked again right before it's read: a file that isn't the volume's is never sent, whatever path brought it here)
      if (sha !== null && this.files.owned && !(await this.files.owned(p))) continue;
      if (sha === null) {
        if (p in agreed) changes.push({ path: p, bytes: null, mtime_ms: this.now() });
        pushed[p] = null;
        continue;
      }
      const bytes = await this.files.read(p);
      if (bytes.length > MAX_FILE_BYTES) {
        tooLarge.push(p);
        tooLargeAt[p] = sha;
        continue;
      }
      changes.push({ path: p, bytes, mtime_ms: this.now() });
      pushed[p] = await sha256(bytes);
    }
    if (changes.length === 0) {
      keep(head.generation, head.snapshot);
      return this.tell({ state: "idle", generation: head.generation, snapshot: head.snapshot, conflicts, ...onlyThere, ...(tooLarge.length ? { too_large: tooLarge, too_large_at: tooLargeAt } : {}) });
    }
    // (too large for one push: half of it, then half again, until it fits; the rest goes in the next push)
    let batch = changes, staged: Staged;
    for (;;) {
      try {
        staged = await repo.edit(headSnap, batch, this.fetch, { device, time_ms: this.now() });
        break;
      } catch (e) {
        if (!(e instanceof CoreError && e.kind === "TooLarge" && batch.length > 1)) throw e;
        batch = batch.slice(0, Math.ceil(batch.length / 2));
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
    keep(generation, staged.snapshot);
    if (deferred.size > 0) return "more";
    return this.tell({ state: "idle", generation, snapshot: staged.snapshot, conflicts, ...onlyThere, ...(tooLarge.length ? { too_large: tooLarge, too_large_at: tooLargeAt } : {}) });
  }

  /** Where the volume has a file at a path that is a folder here, or a folder (a file under it) at a path that is a file
   *  here: room made first, nothing lost. A file in the way that the volume removed and that is unchanged here goes to
   *  Trash (as that removal would); any other (changed here, made here, not the volume's) is renamed aside, as a
   *  conflict copy. A folder in the way left with no file in it goes; one still holding files is renamed aside, and the
   *  attempt starts again (true): its files are listed again where they are now. */
  private async clearWay(diff: { path: string; kind: string }[], m: { local: Map<string, string>; skipped: Set<string>; ours: Map<string, string | null>; baseFiles: Record<string, string>; conflicts: string[]; taken: (p: string) => boolean }): Promise<boolean> {
    const files = this.files, { local, skipped, ours, baseFiles, conflicts, taken } = m, { device } = this.o;
    if (!files.kind) return false;
    const removing = new Set(diff.filter((d) => d.kind === "removed").map((d) => d.path));
    const kinds = new Map<string, "file" | "folder" | null>();
    const kindOf = async (p: string) => { if (!kinds.has(p)) kinds.set(p, await files.kind!(p)); return kinds.get(p)!; };
    // (unchanged here, the volume's, and removed there: it goes to Trash, as its removal would)
    const removable = async (p: string) => removing.has(p) && !ours.has(p) && local.has(p) && (!files.owned || (await files.owned(p))) && (await files.sha(p)) === local.get(p);
    for (const d of diff) {
      if (d.kind === "removed") continue;
      const parts = d.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        const a = parts.slice(0, i).join("/");
        if ((await kindOf(a)) !== "file") continue;
        if (await removable(a)) await files.remove(a, local.get(a));
        else {
          const aside = conflictName(a, device, taken);
          await files.rename(a, aside);
          const s = local.get(a);
          if (s !== undefined) { local.set(aside, s); ours.set(aside, s); conflicts.push(aside); }
          if (skipped.delete(a)) skipped.add(aside);
          if (a in baseFiles && !removing.has(a)) ours.set(a, null);
          else ours.delete(a);
        }
        local.delete(a);
        kinds.set(a, null);
      }
      if ((await kindOf(d.path)) !== "folder") continue;
      const under = (q: string) => q.startsWith(d.path + "/");
      for (const q of [...local.keys()].filter(under)) if (await removable(q)) { await files.remove(q, local.get(q)); local.delete(q); }
      if (![...local.keys(), ...skipped].some(under) && files.rmdir) {
        await files.rmdir(d.path);
        kinds.set(d.path, null);
        continue;
      }
      const aside = conflictName(d.path, device, taken);
      await files.rename(d.path, aside);
      this.carried.push(aside);
      return true;
    }
    return false;
  }

  /** Upload `staged` under a push's lease and commit it at `base`: the new generation, or "moved" on a 409. A 410
   *  (a staged object gone, or the lease ended) uploads it all again once, under a new push. */
  private async push(base: number, staged: Staged): Promise<number | "moved"> {
    const { client } = this.o;
    for (let round = 0; ; round++) {
      let push_id: string, renew: number;
      try {
        const lease = await client.push(this.vid, base);
        push_id = lease.push_id;
        renew = this.now() + lease.lease_ms / 3;
      } catch (e) {
        if (e instanceof CloudError && e.status === 409) return "moved";
        throw e;
      }
      const total = staged.objects.length;
      this.tell({ state: "pushing", staged: 0, total });
      let n = 0;
      for (const obj of staged.objects) {
        // (the lease kept while it uploads: a push slower than one lease would otherwise never be committed)
        if (this.now() >= renew) renew = this.now() + (await client.renew(this.vid, push_id)).lease_ms / 3;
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

