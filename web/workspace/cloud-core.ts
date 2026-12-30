// The browser core's interface for cloud volumes (plans/browser-sync-core-interface.md, draft 3). The real core is
// WebAssembly built from the rustic fork; cloud-core-mock.ts implements the same calls in plain TypeScript, with
// plain JSON objects instead of encrypted packs, so the workspace adapter and the fault rows can run before it lands.
// Neither has network or storage: JavaScript fetches every byte (Fetch) and uploads what edit() returns (Staged).

export type Bytes = Uint8Array;

/** Fetch an object of the volume by its key relative to v/<vid>/, in restic's layout: "index/<id>", "snapshots/<id>",
 *  and packs at "data/<first two hex digits>/<id>".
 *  The range is INCLUSIVE (`end` is the last byte). A missing object must reject with an error whose `status` is 404. */
export type Fetch = (key: string, range?: { start: number; end: number }) => Promise<Bytes>;
/** A Fetch over whole objects, the part asked for cut from each: the core takes no other length. */
export const partsOf = (whole: (key: string) => Promise<Bytes>): Fetch => async (key, range) => {
  const b = await whole(key);
  return range ? b.slice(range.start, range.end + 1) : b;
};

export interface Node {
  name: string;
  type: "file" | "dir" | "symlink";
  size: number;
  mtime_ms: number;
  mode: number;
  target?: string;
}

/** One local change since the base snapshot. `bytes: null` deletes the FILE at path (a directory's path is refused:
 *  delete its files). Several changes to one path in a batch: the last one wins. */
export interface Change {
  path: string; // "/"-separated, relative to the volume root, no leading "/"
  bytes: Bytes | null;
  /** A file of the snapshot `of` (absent: the base, whatever this batch does to the file) whose contents, time and mode
   *  `path` is to have; `bytes` is null then. None of its data is fetched or sent. No such file there is Unsupported; no
   *  such snapshot, or one whose index isn't loaded here (loadIndex, with the base's), MissingBlob; nothing is staged then. */
  from?: string;
  of?: string;
  mtime_ms: number; // an integer (negative is before 1970); a fraction is Unsupported
  mode?: number;     // permission bits with setuid, setgid and sticky, at most 0o7777 (default 0o644)
}

export interface DiffEntry { path: string; kind: "added" | "changed" | "removed"; node?: Node }

export interface StagedObject { key: string; bytes: Bytes; sha256: string; role: "data" | "index" | "snapshot" }

/** What a push uploads to staging before its commit. Every object's id is the SHA-256 of its bytes. */
export interface Staged {
  objects: StagedObject[];
  snapshot: string;
  index: string[];
  packs: string[];
  declared_bytes: number;
}

export interface Snapshot { id: string; tree: string; time_ms: number; parent?: string }

export type CoreErrorKind = "BadKey" | "CorruptBlob" | "MissingBlob" | "TooLarge" | "Unsupported" | "WeakKey";

export class CoreError extends Error {
  readonly kind: CoreErrorKind;
  constructor(kind: CoreErrorKind, message: string) {
    super(`${kind}: ${message}`);
    this.kind = kind;
    this.name = "CoreError";
  }
}

/** The KDF floor for key files the core writes (the security and A1 reviews on #13507: rustic's default scrypt
 *  parameters or stronger). The fork's default is N = 2^17, r = 8, p = 1 (confirmed by the real core's tests), so that is the floor. */
export const MIN_KDF = { N: 2 ** 17, r: 8, p: 1 } as const;

/** The demo's per-file limit while whole files are read into memory. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;

/** The commit validator's limits (web/cloud/sync/volume.ts): packs one push may add, and index files HEAD may list.
 *  edit() refuses a result past either with TooLarge, before anything is uploaded. */
export const MAX_STAGED_PACKS = 1000;
export const MAX_INDEX_FILES = 1000;

export interface Repo {
  /** Replaces the loaded index with these files. A successful edit() adds its own new index file to the loaded set, so a
   *  next edit() on the same repo keeps naming it; call loadIndex with HEAD's list after any push that didn't commit. */
  loadIndex(indexIds: string[], fetch: Fetch): Promise<void>;
  /** One index file that says what all of these say, for HEAD to name in their place. What is loaded stays as it is. */
  mergeIndex(indexIds: string[], fetch: Fetch): Promise<Bytes>;
  snapshot(id: string, fetch: Fetch): Promise<Snapshot>;
  list(snap: Snapshot, dir: string, fetch: Fetch): Promise<Node[]>;
  read(snap: Snapshot, path: string, fetch: Fetch): Promise<Bytes>;
  /** Whether the snapshot has a file at `path` with exactly these bytes, by its list of chunks' SHA-256s: none of its data
   *  is fetched. No such file: false. */
  holds(snap: Snapshot, path: string, bytes: Bytes, fetch: Fetch): Promise<boolean>;
  /** The packs that hold the snapshot's file at `path`, each with its length as the index has it: its data's, and those of the
   *  folders down to it. None of its data is fetched. No such file: null. */
  packs(snap: Snapshot, path: string, fetch: Fetch): Promise<{ id: string; bytes: number }[] | null>;
  diff(base: Snapshot | null, head: Snapshot, fetch: Fetch): Promise<DiffEntry[]>;
  edit(base: Snapshot | null, changes: Change[], fetch: Fetch, opts: { device: string; time_ms: number }): Promise<Staged>;
}

export interface Core {
  /** A new volume's config bytes (once per volume, at creation). */
  createConfig(): Promise<Bytes>;
  /** A key file for `passphrase`, with KDF parameters at least MIN_KDF (else WeakKey; non-integer or non-power-of-two
   *  N is WeakKey too). The floor applies to key files the core WRITES: open() accepts existing key files with lower
   *  costs (a repository made elsewhere), within the core's own caps. */
  createKey(passphrase: string, kdf?: { N: number; r: number; p: number }): Promise<Bytes>;
  /** Open a volume. Throws BadKey for the wrong passphrase or a key file that doesn't open. */
  open(config: Bytes, keyFile: Bytes, passphrase: string): Promise<Repo>;
  /** A new volume with no key file: its config, and its key (64 bytes, restic's MasterKey), which the caller keeps, wrapped,
   *  and clears here. */
  newVolume(): Promise<{ config: Bytes; key: Bytes }>;
  /** Open a volume by its key. Throws BadKey for another volume's. */
  openWithKey(config: Bytes, key: Bytes): Promise<Repo>;
}
