// The browser core's interface for cloud volumes (plans/browser-sync-core-interface.md, draft 3). The real core is
// WebAssembly built from the rustic fork; cloud-core-mock.ts implements the same calls in plain TypeScript, with
// plain JSON objects instead of encrypted packs, so the workspace adapter and the fault rows can run before it lands.
// Neither has network or storage: JavaScript fetches every byte (Fetch) and uploads what edit() returns (Staged).

export type Bytes = Uint8Array;

/** Fetch an object of the volume by its key relative to v/<vid>/, in restic's layout: "index/<id>", "snapshots/<id>",
 *  "before/<id>", and packs at "data/<first two hex digits>/<id>".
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
  /** Change.mark, where the file has one */
  mark?: string;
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
  /** The path is a folder's: true, it's there, with nothing in it unless the base or another change puts something in; false,
   *  it goes, if nothing is in it (else nothing is done). `bytes` is null then, and there's no mode. What a folder has for
   *  itself counts beside a file's of the same path: one can go and the other come in one batch.
   *  Not with `link` or `dir`, nor in a volume that has them: Unsupported. */
  folder?: boolean;
  mtime_ms: number; // an integer (negative is before 1970); a fraction is Unsupported
  /** The file is these pieces (Parts.add), all of them in the index that is loaded; `bytes` is null then. One that the index
   *  doesn't know is MissingBlob; not a file of that size, BadPieces. */
  pieces?: { ids: string[]; size: number };
  /** The path is a symbolic link to this: any text without a NUL, wherever it leads and whether or not anything is there.
   *  `bytes` is null then. */
  link?: string;
  /** The path is a folder; `bytes` is null then. true: it has this `mode` (default 0o755) and `mtime_ms`, is there also with
   *  nothing in it, and stays when the same batch empties it; "" is the volume itself. Without this a folder has neither, and
   *  goes with the last thing in it: so it is said again whenever something in it came or went. false: it goes; Unsupported if
   *  something is left in it (a batch's order: files go, folders go, files and links come, and last what folders are).
   *  With the first `link`, or `dir: true`, the volume is one of a folder with all of these (Snapshot.whole), and stays so. */
  dir?: boolean;
  /** A file's mark by which macOS knows that it was downloaded (com.apple.quarantine), 1 KB at most; "": none. Left out, a `from`'s
   *  is the source's, and any other file has none. */
  mark?: string;
  mode?: number;     // permission bits with setuid, setgid and sticky, at most 0o7777 (default 0o644)
}

export interface DiffEntry { path: string; kind: "added" | "changed" | "removed"; node?: Node }

export interface StagedObject { key: string; bytes: Bytes; sha256: string; role: "data" | "index" | "snapshot" | "before" }

/** What a push uploads to staging before its commit. Every object's id is the SHA-256 of its bytes. */
export interface Staged {
  objects: StagedObject[];
  snapshot: string;
  index: string[];
  packs: string[];
  declared_bytes: number;
  /** the number of the key it is under, and the list of what was before it: neither with the volume's first key */
  key_gen?: number;
  before?: string;
}

/** `key`: the number of the key it is under, if that isn't the volume's first. `whole`: links, and rights and times of folders, are
 *  in it (Change.link, Change.dir): whoever brings it back does so with them, or says which not. A core from before these
 *  refuses such a snapshot (Unsupported), to read it and to add to it. `oldest`: the oldest version that was left when those before it were
 *  taken out of the volume (trim): one missing before that one is no fault. */
export interface Snapshot { id: string; tree: string; time_ms: number; parent?: string; key?: number; whole?: true; oldest?: string }

/** One of the volume's packs: how long it is, how much of it is contents, and how much of that is needed. */
export interface PackRoom { id: string; bytes: number; blobs: number; used: number }
/** Files, and links, that only versions that are to go have: how many, in the topmost folder that is gone with them, or the one they were in. */
export interface Lost { place: string; files: number; bytes: number }
/** How much is in a version, and how much of that another one hasn't got under any name. */
export interface Less { files: number; bytes: number; less_files: number; less_bytes: number }
/** The volume without its older versions, to be stored as any push. `gone`: the packs that it doesn't name any more, which stay
 *  where they are until somebody deletes them; `oldest`: as in Snapshot, if there were any before it. A file's pieces that were
 *  stored (Parts.step), and that no version names yet, count as gone too. */
export interface Trimmed extends Staged { gone: PackRoom[]; oldest?: string }

/** Said where an earlier version comes damaged as the volume takes a new key (Repo.turn). */
export const OLDER_DAMAGED = "an earlier version of My files came damaged from Cloud, so nothing went up. It is tried again, and what you changed stays here";

/** BadPieces: a list of pieces that isn't the file it is said to be, or a pack of them still open (Parts.step).
 *  OtherIndex: HEAD names other index files than those loaded here (Parts.step).
 *  OtherKey: under another of the volume's keys than it should be, or than is known here. Nothing is to be deleted for it. */
export type CoreErrorKind = "BadKey" | "BadPieces" | "CorruptBlob" | "MissingBlob" | "OtherIndex" | "OtherKey" | "TooLarge" | "Unsupported" | "WeakKey";

export class CoreError extends Error {
  readonly kind: CoreErrorKind;
  constructor(kind: CoreErrorKind, message: string) {
    super(`${kind}: ${message}`);
    this.kind = kind;
    this.name = "CoreError";
  }
}

/** What is under a key of the volume that isn't this repository's. */
export const otherKey = (there: number, here: number) => new CoreError("OtherKey", `these files are under key ${there} in Cloud, and this page has key ${here}. Nothing here was changed. Reload this page`);

/** The KDF floor for key files the core writes (the security and A1 reviews on #13507: rustic's default scrypt
 *  parameters or stronger). The fork's default is N = 2^17, r = 8, p = 1 (confirmed by the real core's tests), so that is the floor. */
export const MIN_KDF = { N: 2 ** 17, r: 8, p: 1 } as const;

/** The demo's per-file limit while whole files are read into memory. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;

/** The commit validator's limits (web/cloud/sync/volume.ts): packs one push may add, and index files HEAD may list.
 *  edit() refuses a result past either with TooLarge, before anything is uploaded. */
export const MAX_STAGED_PACKS = 1000;
export const MAX_INDEX_FILES = 1000;

/** What HEAD says of the volume's key: its newest snapshot, and the number of the key that it is under (none said: 1). */
export type HeadKey = { snapshot: string | null; key_gen?: number };
/** One of a volume's keys: its number, and what it is known by (e2e/volume-wrap.ts volumeKeyCommitment). */
export type KeyPrint = { number: number; print: string };

/** A file of any size, a part at a time: never more of it in memory than about a pack. Its pieces are stored in several steps,
 *  and a version names it only when all of them are there (Change.pieces). */
export interface Parts {
  /** The next part of a file, 16 MiB at most: whole pieces of 1 MiB, but at the file's end. The names of its pieces, and the
   *  packs that are full by now, to be stored. A piece that the index knows isn't stored again. TooLarge, with nothing taken: a
   *  part that is too long, or a step has to come first, or the volume has as many index files as it may. */
  add(part: Bytes): Promise<{ ids: string[]; objects: StagedObject[] }>;
  /** What was added since the last step, for another process to find: the last pack, one index file, and which index files HEAD
   *  is to name. No version (`snapshot` is ""); nothing added: no objects, the same list. `head`: the index files that HEAD names,
   *  as it was read for this very store. They have to be the ones loaded here, or HEAD would lose one by this, or have one back that
   *  was taken out: OtherIndex otherwise, and what was added stays open. Then letGo(), loadIndex() with HEAD's, missing() of ALL
   *  pieces so far, and those are added again. The same after every loadIndex(): a piece known to the index before may be gone. */
  step(head: string[]): Promise<Staged>;
  /** What was added since the last step let go of. Until this or a step, edit(), turn() and loadIndex() are refused (BadPieces). */
  letGo(): Promise<void>;
  /** The places in this list of all pieces that the index doesn't know. */
  missing(ids: string[]): Promise<number[]>;
  /** The pieces of a snapshot's file, in their order. `pack`: the one that holds it, and how long that is, said where it's
   *  another than the piece before has (a core from before this says none). */
  pieces(snap: Snapshot, path: string, fetch: Fetch): Promise<{ id: string; bytes: number; pack?: { id: string; bytes: number } }[]>;
  /** The bytes of these, 16 at most, one after the other: each was compared with its name. */
  part(ids: string[], fetch: Fetch): Promise<Bytes>;
}

export interface Repo {
  /** Files larger than MAX_FILE_BYTES (the stand-in has none of it). */
  readonly parts?: Parts;
  /** The number of the key that what is written is under (none: 1). */
  readonly key?: number;
  /** From the next edit() on, what is written is under `next`: that edit's Staged has the list of what was before, which is
   *  the only way to it from then on. `was`: what the key until now is known by; `newest`: HEAD's snapshot, whose index files
   *  are loaded. (`next.key` is the caller's to clear.) */
  turn?(next: KeyPrint & { key: Bytes }, was: string, newest: Snapshot | null, fetch: Fetch): Promise<void>;
  /** Before an edit(): the volume's next key taken, if its account asks for one by now (true: it was, by turn()). Throws KeyWaits
   *  where it can't be yet. And before that edit's commit: whether a newer one is asked for since. */
  toWrite?(newest: Snapshot | null, fetch: Fetch): Promise<boolean>;
  overtaken?(): Promise<boolean>;
  /** Whether it is one that changes its key so (with a new epoch). */
  readonly turns?: boolean;
  /** Replaces the loaded index with these files. A successful edit() adds its own new index file to the loaded set, so a
   *  next edit() on the same repo keeps naming it; call loadIndex with HEAD's list after any push that didn't commit.
   *  `head`: HEAD itself, whose list this is: one under another key than this repository's is OtherKey, and its snapshot says
   *  which files are under older ones. (Without it: more of the HEAD that was given last) */
  loadIndex(indexIds: string[], fetch: Fetch, head?: HeadKey): Promise<void>;
  /** One index file that says what all of these say, for HEAD to name in their place. What is loaded stays as it is. */
  mergeIndex(indexIds: string[], fetch: Fetch): Promise<Bytes>;
  snapshot(id: string, fetch: Fetch): Promise<Snapshot>;
  list(snap: Snapshot, dir: string, fetch: Fetch): Promise<Node[]>;
  /** What is at `path`, as list() has it; at "", the volume itself. Nothing there: null. (The stand-in has none of it) */
  node?(snap: Snapshot, path: string, fetch: Fetch): Promise<Node | null>;
  read(snap: Snapshot, path: string, fetch: Fetch): Promise<Bytes>;
  /** Whether the snapshot has a file at `path` with exactly these bytes, by its list of chunks' SHA-256s: none of its data
   *  is fetched. No such file: false. */
  holds(snap: Snapshot, path: string, bytes: Bytes, fetch: Fetch): Promise<boolean>;
  /** The packs that hold the snapshot's file at `path`, each with its length as the index has it: its data's, and those of the
   *  folders down to it. None of its data is fetched. No such file: null. */
  packs(snap: Snapshot, path: string, fetch: Fetch): Promise<{ id: string; bytes: number }[] | null>;
  /** Files and links. (Of a folder's own rights and time it says nothing: list() and node() have them) */
  diff(base: Snapshot | null, head: Snapshot, fetch: Fetch): Promise<DiffEntry[]>;
  /** The index held against the packs themselves: each ends with a sealed table of what is in it and where, made with it. Where
   *  those lie, of every pack that the loaded index files name (they're read anew): bytes `from` to `bytes` - 1 of the pack, a few
   *  KB, for the caller to fetch, as many at once as it likes. That a pack is no longer than `bytes` is for the store's list to say. */
  tables?(fetch: Fetch): Promise<{ id: string; from: number; bytes: number }[]>;
  /** After tables(): which of these packs don't say of themselves exactly what the index says of them, or can't be opened. Any
   *  number at once; one that isn't in tables(), or has agreed already, is MissingBlob. All is proved once each of them has agreed. */
  ends?(packs: { id: string; end: Bytes }[]): Promise<string[]>;
  /** Every pack that the index names, with what is needed of it by the versions looked through so far, these among them. One
   *  that can't be read whole is an error; asked again, it goes on where it was. (The stand-in has neither this nor trim) */
  look?(ids: string[], fetch: Fetch): Promise<PackRoom[]>;
  /** How much of the version `of` the other hasn't got under any name: what was changed, and what was deleted. */
  less?(of: string, other: string, fetch: Fetch): Promise<Less>;
  /** The files that only the versions of `go` have, of all that were looked through: no version that stays has their contents, and
   *  neither `newest` nor `oldest`, the two ends of those that stay, a file of that name. By the topmost folder gone with them. */
  lost?(go: string[], newest: string, oldest: string, fetch: Fetch): Promise<Lost[]>;
  /** The newest version (`stays[0]`) saved once more, with `stays` alone before it: each looked through, each the one before the
   *  last. Of the packs in `rewrite` only what is needed goes on, in new ones. Nothing is deleted. */
  trim?(stays: string[], fetch: Fetch, opts: { device: string; time_ms: number; rewrite?: string[] }): Promise<Trimmed>;
  /** One at a time on a repository: another that begins before this one has ended may be refused (MissingBlob), or refuse this. */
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
  /** `openWithKey` takes `which`, and what a volume holds under its older keys is read too: a core without this has one key a volume. */
  readonly olderKeys: true;
  /** Open a volume by its key. Throws BadKey for another volume's. `which`: one of its later keys, which the config says nothing
   *  of; `known` is asked of the older ones that a HEAD's snapshot names, and throws if one isn't the volume's. */
  openWithKey(config: Bytes, key: Bytes, which?: KeyPrint & { known?: (older: KeyPrint[], under: number) => Promise<void> }): Promise<Repo>;
}
