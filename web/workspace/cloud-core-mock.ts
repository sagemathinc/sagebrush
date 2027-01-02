// A stand-in for the browser core (cloud-core.ts), with the same calls and errors and none of the format: every object
// is plain JSON or raw bytes, nothing is encrypted, and a "pack" holds one 1 MiB chunk. What it does keep from the
// real core is everything the adapter and the fault rows rely on:
//   - every object is named by the SHA-256 of its bytes, and every fetched object is checked against its name; every
//     chunk is checked against its blob id too (CorruptBlob on a mismatch), so a corrupted, swapped or mis-indexed
//     object is never applied;
//   - a fetch that rejects with status 404 becomes MissingBlob, never an empty answer;
//   - malformed objects are CorruptBlob, never a raw SyntaxError or TypeError;
//   - edit() builds a new snapshot from a base plus changes and returns exactly the objects a push uploads, within the
//     commit validator's limits;
//   - each index file and snapshot says which of the volume's keys it is "under", and one that is under another than the
//     newest snapshot says is refused (OtherKey), as one that wouldn't open;
//   - key files carry KDF parameters, and weaker ones than MIN_KDF are refused when writing (WeakKey).
// NOT a security boundary: the "key check" below is a plain hash, for the demo's control flow only.
import { OLDER_DAMAGED, CoreError, MIN_KDF, MAX_FILE_BYTES, MAX_STAGED_PACKS, MAX_INDEX_FILES, otherKey, type Bytes, type Change, type Core,
  type DiffEntry, type Fetch, type HeadKey, type KeyPrint, type Node, type Repo, type Snapshot, type Staged, type StagedObject } from "./cloud-core.ts";

const CHUNK = 1024 * 1024;
const enc = new TextEncoder();
const dec = new TextDecoder();

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function sha256(bytes: Bytes): Promise<string> {
  // (copied into a fresh ArrayBuffer-backed array: Web Crypto takes no shared memory)
  return hex(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
}
const json = (v: unknown): Bytes => enc.encode(JSON.stringify(v));
/** A pack's key in restic's layout: data/<first two hex digits>/<id> (what the route stores and serves). */
export const packKey = (id: string) => `data/${id.slice(0, 2)}/${id}`;
/** A pack's bytes: a one-byte tag, then the chunk. The tag keeps a pack's name (the hash of its bytes) distinct from its
 *  blob id (the hash of the chunk) and from any JSON object's name, as real packs (header, encryption) are. */
const PACK_TAG = 0x44; // "D"

/** A file's entry in the mock's flat tree (a Map, never a plain object: names like __proto__ are ordinary files). */
interface Entry { size: number; mtime_ms: number; mode: number; blobs: string[] }
type Tree = Map<string, Entry>;
interface Loaded { time_ms: number; parent?: string; tree: Tree; key?: Under }
/** What a snapshot says of its key, and the list it names. */
interface Under { number: number; print: string; before: string }
interface Before { keys: KeyPrint[]; index: [string, number][]; snapshots: [string, number][] }

const corrupt = (what: string) => new CoreError("CorruptBlob", what);

/** Fetch `key` and check its bytes hash to the id in its name; 404 is MissingBlob, a mismatch CorruptBlob. */
async function fetchChecked(fetch: Fetch, key: string): Promise<Bytes> {
  let bytes: Bytes;
  try {
    bytes = await fetch(key);
  } catch (e) {
    if ((e as { status?: number })?.status === 404) throw new CoreError("MissingBlob", key);
    throw e;
  }
  const id = key.slice(key.lastIndexOf("/") + 1);
  if ((await sha256(bytes)) !== id) throw corrupt(`${key} doesn't hash to its name`);
  return bytes;
}

function parseJson(bytes: Bytes, what: string): unknown {
  try {
    return JSON.parse(dec.decode(bytes));
  } catch {
    throw corrupt(`${what} isn't JSON`);
  }
}

const isHex64 = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
const isCount = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
/** A time in ms the real core can store: an integer within the restic timestamp range (years -9999 to 9999). Negative
 *  times (before 1970) are valid. */
const MAX_TIME_MS = 253_402_207_200_000;
const isTime = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && Math.abs(n) <= MAX_TIME_MS;
/** Permission bits, with setuid, setgid and sticky (what restic keeps for a file). */
const isMode = (n: unknown): n is number => isCount(n) && n <= 0o7777;

/** A snapshot file's tree, checked entry by entry (sizes and chunk lists). */
function parseSnapshot(bytes: Bytes, id: string): Loaded {
  const s = parseJson(bytes, `snapshots/${id}`) as { v?: unknown; time_ms?: unknown; parent?: unknown; tree?: unknown; key?: Under } | null;
  if (s === null || typeof s !== "object" || s.v !== 1) throw corrupt(`snapshots/${id} isn't a snapshot (version)`);
  if (s.tree === null || typeof s.tree !== "object" || Array.isArray(s.tree)) throw corrupt(`snapshots/${id} isn't a snapshot (tree)`);
  if (!isTime(s.time_ms) || (s.parent !== undefined && !isHex64(s.parent))) throw corrupt(`snapshots/${id} has bad fields`);
  const tree: Tree = new Map();
  for (const [path, e] of Object.entries(s.tree as Record<string, unknown>)) {
    const x = e as Partial<Entry> | null;
    if (!validPath(path) || x === null || typeof x !== "object" || !isCount(x.size) || !isTime(x.mtime_ms) || !isMode(x.mode)
      || !Array.isArray(x.blobs) || !x.blobs.every(isHex64))
      throw corrupt(`snapshots/${id}: a bad entry for ${JSON.stringify(path)}`);
    tree.set(path, { size: x.size, mtime_ms: x.mtime_ms, mode: x.mode, blobs: x.blobs });
  }
  // (a path is a file or a directory, never both: an entry under another entry's path would list "f" as a file at the
  // root and as a directory holding "g" when listed; the real core's trees can't say both, #13580.  Each path with a
  // "/" appended, sorted: if p holds q then "p/" is a prefix of "q/", and everything sorted between them shares that
  // prefix, so comparing neighbours finds it.  O(n log n), whatever the depth: never one ancestor at a time)
  const ends = [...tree.keys()].map((p) => p + "/").sort();
  for (let i = 1; i < ends.length; i++) {
    if (ends[i].startsWith(ends[i - 1])) throw corrupt(`snapshots/${id}: ${JSON.stringify(ends[i - 1].slice(0, -1))} is a file and also holds ${JSON.stringify(ends[i].slice(0, -1))}`);
  }
  return { time_ms: s.time_ms, ...(typeof s.parent === "string" ? { parent: s.parent } : {}), ...(s.key ? { key: s.key } : {}), tree };
}

// (a trailing "/" splits into an empty last segment, so the segment check alone refuses it; endsWith is kept for clarity)
function validPath(p: string): boolean {
  return p.length > 0 && !p.startsWith("/") && !p.endsWith("/") && !p.split("/").some((s) => s === "" || s === "." || s === "..");
}

class MockRepo implements Repo {
  private index = new Map<string, string>(); // blob id -> pack id
  private indexIds: string[] = [];
  private snaps = new Map<string, Loaded>();
  /** the older keys, what is under them, and the list that says so: its name, and its bytes until a HEAD names it */
  private older: Before = { keys: [], index: [], snapshots: [] };
  private before: string | null = null;
  private made: Bytes | null = null;
  private now: KeyPrint;

  constructor(private readonly which: KeyPrint & { known?: (older: KeyPrint[], under: number) => Promise<void> } = { number: 1, print: "" }) { this.now = which; }
  get key(): number { return this.now.number; }
  private under(of: [string, number][], id: string): number { return of.find(([x]) => x === id)?.[1] ?? this.key; }

  async turn(next: KeyPrint & { key: Bytes }, was: string, newest: Snapshot | null, fetch: Fetch): Promise<void> {
    if (next.number <= this.key) throw new CoreError("BadKey", "not a later key");
    const snapshots = new Map(this.older.snapshots);
    for (let id = newest?.id; id && !snapshots.has(id); ) {
      snapshots.set(id, this.key);
      try { id = (await this.load(id, fetch)).parent; } catch (e) {
        if (e instanceof CoreError && e.kind === "MissingBlob") break;
        if (e instanceof CoreError && e.kind === "CorruptBlob") throw new CoreError("CorruptBlob", OLDER_DAMAGED);
        throw e;
      }
    }
    this.older = { keys: [...this.older.keys, { number: this.key, print: was }], index: [...this.older.index, ...this.indexIds.filter((id) => !this.older.index.some(([x]) => x === id)).map((id): [string, number] => [id, this.key])], snapshots: [...snapshots] };
    this.made = json(this.older);
    this.before = await sha256(this.made);
    this.now = { number: next.number, print: next.print };
  }

  async loadIndex(indexIds: string[], fetch: Fetch, head?: HeadKey): Promise<void> {
    if (head && (head.key_gen ?? 1) !== this.key) throw otherKey(head.key_gen ?? 1, this.key);
    if (head?.snapshot && this.key > 1) {
      const key = parseSnapshot(await fetchChecked(fetch, `snapshots/${head.snapshot}`), head.snapshot).key;
      if (key?.number !== this.key || key.print !== this.now.print) throw new CoreError("OtherKey", "the newest snapshot");
      if (key.before !== this.before) {
        this.older = parseJson(await fetchChecked(fetch, `before/${key.before}`), "before") as Before;
        this.before = key.before;
      }
      this.made = null;
      await this.which.known?.(this.older.keys, this.key);
    }
    this.index = await this.blobs(indexIds, fetch);
    this.indexIds = [...indexIds];
  }
  async mergeIndex(indexIds: string[], fetch: Fetch): Promise<Bytes> {
    return json({ blobs: Object.fromEntries(await this.blobs(indexIds, fetch)), ...(this.key > 1 ? { key: this.key } : {}) });
  }
  private async blobs(indexIds: string[], fetch: Fetch): Promise<Map<string, string>> {
    const next = new Map<string, string>();
    for (const id of indexIds) {
      const file = parseJson(await fetchChecked(fetch, `index/${id}`), `index/${id}`) as { blobs?: unknown; key?: number } | null;
      if (file === null || typeof file !== "object" || file.blobs === null || typeof file.blobs !== "object" || Array.isArray(file.blobs))
        throw corrupt(`index/${id} isn't an index`);
      if ((file.key ?? 1) !== this.under(this.older.index, id)) throw corrupt(`index/${id} is under another key`);
      for (const [blob, pack] of Object.entries(file.blobs as Record<string, unknown>)) {
        if (!isHex64(blob) || !isHex64(pack)) throw corrupt(`index/${id}: a bad entry`);
        next.set(blob, pack);
      }
    }
    return next;
  }

  private async load(id: string, fetch: Fetch): Promise<Loaded> {
    let s = this.snaps.get(id);
    if (!s) {
      s = parseSnapshot(await fetchChecked(fetch, `snapshots/${id}`), id);
      if ((s.key?.number ?? 1) !== this.under(this.older.snapshots, id)) throw corrupt(`snapshots/${id} is under another key`);
      this.snaps.set(id, s);
    }
    return s;
  }

  async snapshot(id: string, fetch: Fetch): Promise<Snapshot> {
    const s = await this.load(id, fetch);
    return { id, tree: id, time_ms: s.time_ms, ...(s.parent ? { parent: s.parent } : {}), ...(s.key ? { key: s.key.number } : {}) };
  }

  async list(snap: Snapshot, dir: string, fetch: Fetch): Promise<Node[]> {
    const { tree } = await this.load(snap.id, fetch);
    const prefix = dir === "" ? "" : dir.replace(/\/$/, "") + "/";
    const out = new Map<string, Node>();
    for (const [path, e] of tree) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash < 0) out.set(rest, { name: rest, type: "file", size: e.size, mtime_ms: e.mtime_ms, mode: e.mode });
      else if (!out.has(rest.slice(0, slash))) out.set(rest.slice(0, slash), { name: rest.slice(0, slash), type: "dir", size: 0, mtime_ms: 0, mode: 0o755 });
    }
    return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async read(snap: Snapshot, path: string, fetch: Fetch): Promise<Bytes> {
    const { tree } = await this.load(snap.id, fetch);
    const e = tree.get(path);
    if (!e) throw new CoreError("MissingBlob", `no file ${path} in snapshot ${snap.id}`);
    if (e.size > MAX_FILE_BYTES) throw new CoreError("TooLarge", `${path} is ${e.size} bytes`);
    const out = new Uint8Array(e.size);
    let at = 0;
    for (const blob of e.blobs) {
      const pack = await fetchChecked(fetch, packKey(this.index.get(blob) ?? blob));
      if (pack[0] !== PACK_TAG) throw corrupt(`the pack for ${blob} isn't a pack`);
      const chunk = pack.subarray(1);
      // (the chunk must be the blob the snapshot names, whatever the index said)
      if ((await sha256(chunk)) !== blob) throw corrupt(`${path}: a chunk isn't blob ${blob}`);
      if (at + chunk.length > e.size) throw corrupt(`${path}: more bytes than the node's ${e.size}`);
      out.set(chunk, at);
      at += chunk.length;
    }
    if (at !== e.size) throw corrupt(`${path}: ${at} bytes, the node says ${e.size}`);
    return out;
  }

  async holds(snap: Snapshot, path: string, bytes: Bytes, fetch: Fetch): Promise<boolean> {
    const e = (await this.load(snap.id, fetch)).tree.get(path);
    if (!e || e.size !== bytes.length) return false;
    for (const [i, blob] of e.blobs.entries()) if ((await sha256(bytes.subarray(i * CHUNK, (i + 1) * CHUNK))) !== blob) return false;
    return e.blobs.length === Math.ceil(e.size / CHUNK);
  }

  // (its index has no lengths: each pack is a tag and a chunk, all but the last of them whole)
  async packs(snap: Snapshot, path: string, fetch: Fetch): Promise<{ id: string; bytes: number }[] | null> {
    const e = (await this.load(snap.id, fetch)).tree.get(path);
    if (!e) return null;
    return e.blobs.map((blob, i) => {
      const id = this.index.get(blob);
      if (!id) throw new CoreError("MissingBlob", blob);
      return { id, bytes: 1 + Math.min(CHUNK, e.size - i * CHUNK) };
    });
  }

  async diff(base: Snapshot | null, head: Snapshot, fetch: Fetch): Promise<DiffEntry[]> {
    const a: Tree = base ? (await this.load(base.id, fetch)).tree : new Map();
    const b = (await this.load(head.id, fetch)).tree;
    const out: DiffEntry[] = [];
    const node = (path: string, e: Entry): Node => ({ name: path.slice(path.lastIndexOf("/") + 1), type: "file", size: e.size, mtime_ms: e.mtime_ms, mode: e.mode });
    for (const [path, e] of b) {
      const old = a.get(path);
      if (!old) out.push({ path, kind: "added", node: node(path, e) });
      else if (old.size !== e.size || old.mode !== e.mode || old.mtime_ms !== e.mtime_ms || old.blobs.join() !== e.blobs.join())
        out.push({ path, kind: "changed", node: node(path, e) });
    }
    for (const path of a.keys()) if (!b.has(path)) out.push({ path, kind: "removed" });
    return out.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  }

  async edit(base: Snapshot | null, changes: Change[], fetch: Fetch, opts: { device: string; time_ms: number }): Promise<Staged> {
    if (!isTime(opts.time_ms)) throw new CoreError("Unsupported", `time_ms ${opts.time_ms} isn't an integer time`);
    const tree: Tree = base ? new Map([...(await this.load(base.id, fetch)).tree].map(([p, e]) => [p, { ...e, blobs: [...e.blobs] }])) : new Map();
    // (one final change per path: a write followed by a delete in the same batch stages nothing for it)
    const last = new Map<string, Change>(), writes = (c: Change) => c.bytes !== null || c.from !== undefined;
    // (paths this batch wrote before its final change to them: a final delete of one undoes the batch's own file, #13581)
    const wroteBefore = new Set<string>();
    for (const c of changes) {
      if (!validPath(c.path)) throw new CoreError("Unsupported", `bad path ${JSON.stringify(c.path)}`);
      if (c.folder !== undefined) throw new CoreError("Unsupported", `${c.path}: this stand-in keeps files alone`);
      // (checked before anything is staged: a value the snapshot can't hold would make the committed snapshot unreadable)
      if (!isTime(c.mtime_ms)) throw new CoreError("Unsupported", `${c.path}: mtime_ms ${c.mtime_ms} isn't an integer time`);
      if (c.mode !== undefined && !isMode(c.mode)) throw new CoreError("Unsupported", `${c.path}: mode ${c.mode} isn't permission bits`);
      if (c.pieces || c.link !== undefined || c.dir !== undefined) throw new CoreError("Unsupported", `${c.path}: the stand-in has no pieces, no links and no rights of folders`);
      const prev = last.get(c.path);
      if (prev && writes(prev)) wroteBefore.add(c.path);
      last.delete(c.path);
      last.set(c.path, c);
    }
    // (what each `from` names, in the base: before anything is changed)
    const moved = new Map<string, Entry>();
    for (const c of last.values()) if (c.from !== undefined) {
      if (c.bytes !== null) throw new CoreError("Unsupported", `${c.path}: both bytes and another file's`);
      if (!validPath(c.from)) throw new CoreError("Unsupported", `no path ${c.from}`);
      const e = (c.of === undefined ? tree : (await this.load(c.of, fetch)).tree).get(c.from);
      if (!e) throw new CoreError("Unsupported", `${c.path}: no file ${c.from}`);
      // (an earlier snapshot's file, in packs only its own index names)
      if (e.blobs.some((b) => !this.index.has(b))) throw new CoreError("MissingBlob", `${c.path}: ${c.from}'s contents aren't in the index loaded here`);
      moved.set(c.path, { ...e, blobs: [...e.blobs] });
    }
    // (how many files each folder has, at any depth)
    const dirs = new Map<string, number>();
    const count = (p: string, n: number) => { for (let i = p.indexOf("/"); i >= 0; i = p.indexOf("/", i + 1)) dirs.set(p.slice(0, i), (dirs.get(p.slice(0, i)) ?? 0) + n); };
    for (const p of tree.keys()) count(p, 1);
    const isDir = (p: string) => !!dirs.get(p);
    const objects: StagedObject[] = [];
    const newBlobs = new Map<string, string>(); // blob id -> pack id
    const packs: string[] = [];
    // (every delete before every write, so distinct paths never depend on their order)
    for (const c of [...last.values()].sort((x, y) => Number(writes(x)) - Number(writes(y)))) {
      if (!writes(c)) {
        // (a directory is deleted file by file: deleting its path is refused, never a silent no-op.  Unless this batch
        //  wrote a file there first: then the delete only undoes that file, and the directory stays, #13581)
        if (isDir(c.path)) {
          if (wroteBefore.has(c.path)) continue;
          throw new CoreError("Unsupported", `${c.path} is a directory: delete its files`);
        }
        if (tree.delete(c.path)) count(c.path, -1);
        continue;
      }
      if (c.bytes && c.bytes.length > MAX_FILE_BYTES) throw new CoreError("TooLarge", `${c.path} is ${c.bytes.length} bytes`);
      if (isDir(c.path)) throw new CoreError("Unsupported", `${c.path} is a directory`);
      const segs = c.path.split("/");
      for (let i = 1; i < segs.length; i++) {
        if (tree.has(segs.slice(0, i).join("/"))) throw new CoreError("Unsupported", `${segs.slice(0, i).join("/")} is a file`);
      }
      const same = moved.get(c.path);
      if (same || !c.bytes) {
        if (!tree.has(c.path)) count(c.path, 1);
        tree.set(c.path, same!);
        continue;
      }
      const blobs: string[] = [];
      for (let at = 0; at < c.bytes.length; at += CHUNK) {
        const chunk = c.bytes.slice(at, at + CHUNK);
        const id = await sha256(chunk);
        blobs.push(id);
        if (!this.index.has(id) && !newBlobs.has(id)) {
          const bytes = new Uint8Array(chunk.length + 1);
          bytes[0] = PACK_TAG;
          bytes.set(chunk, 1);
          const pack = await sha256(bytes);
          newBlobs.set(id, pack);
          packs.push(pack);
          objects.push({ key: packKey(pack), bytes, sha256: pack, role: "data" });
        }
      }
      if (!tree.has(c.path)) count(c.path, 1);
      tree.set(c.path, { size: c.bytes.length, mtime_ms: c.mtime_ms, mode: c.mode ?? 0o644, blobs });
    }
    // (the commit validator's limits: a push past them is refused here, before anything is uploaded)
    if (packs.length > MAX_STAGED_PACKS) throw new CoreError("TooLarge", `${packs.length} packs in one push (at most ${MAX_STAGED_PACKS})`);
    let index = [...this.indexIds];
    if (packs.length) {
      const bytes = json({ blobs: Object.fromEntries(newBlobs), ...(this.key > 1 ? { key: this.key } : {}) });
      const id = await sha256(bytes);
      objects.push({ key: `index/${id}`, bytes, sha256: id, role: "index" });
      index = [...index, id];
    }
    if (index.length > MAX_INDEX_FILES) throw new CoreError("TooLarge", `${index.length} index files (at most ${MAX_INDEX_FILES}); the volume needs its index compacted`);
    const file = { v: 1, mock: true, time_ms: opts.time_ms, device: opts.device, ...(base ? { parent: base.id } : {}), ...(this.key > 1 ? { key: { number: this.key, print: this.now.print, before: this.before } } : {}), tree: Object.fromEntries(tree) };
    if (this.made) objects.push({ key: `before/${this.before}`, bytes: this.made, sha256: this.before!, role: "before" });
    const bytes = json(file);
    const snapshot = await sha256(bytes);
    objects.push({ key: `snapshots/${snapshot}`, bytes, sha256: snapshot, role: "snapshot" });
    const declared_bytes = [...tree.values()].reduce((n, e) => n + e.size, 0);
    // (the staged index counts as loaded: a next edit on this repo before a loadIndex keeps naming it and dedups against
    //  it, so two pushes in a row never drop the first one's index; loadIndex replaces the whole set as before)
    for (const [blob, pack] of newBlobs) this.index.set(blob, pack);
    this.indexIds = index;
    return { objects, snapshot, index, packs, declared_bytes, ...(this.key > 1 ? { key_gen: this.key, before: this.before! } : {}) };
  }
}

/** scrypt parameters the real core can hold: N a power of two from 2 to 2^31, r and p integers from 1 to 2^32 - 1. */
const validKdf = (k: { N: number; r: number; p: number }) =>
  [k.N, k.r, k.p].every((x) => Number.isSafeInteger(x) && x > 0 && x <= 0xffffffff)
  && k.N >= 2 && k.N <= 2 ** 31 && Number.isInteger(Math.log2(k.N));
/** The real core's scrypt memory and work budgets (the fork's), checked before deriving. */
const kdfTooLarge = (k: { N: number; r: number; p: number }) => 128 * k.r * (k.N + k.p) > 2 ** 30 || 128 * k.r * k.N * k.p > 2 ** 32;

/** (the volume's key is in its config, in the clear: the stand-in encrypts nothing) */
const mockKey = (config: Bytes): string => {
  let c: { v?: unknown; key?: unknown } | null = null;
  try { c = JSON.parse(dec.decode(config)); } catch { /* (not one) */ }
  if (c?.v !== 2 || typeof c.key !== "string") throw new CoreError("BadKey", "the config doesn't open");
  return c.key;
};
export const mockCore: Core = {
  async createConfig() {
    return (await mockCore.newVolume()).config;
  },
  async newVolume() {
    const key = crypto.getRandomValues(new Uint8Array(64));
    return { config: json({ v: 2, mock: true, chunker: "fixed-1MiB", id: hex(crypto.getRandomValues(new Uint8Array(16))), key: hex(key) }), key };
  },
  olderKeys: true,
  async openWithKey(config, key, which) {
    if (which && which.number > 1) return new MockRepo(which);
    if (mockKey(config) !== hex(key)) throw new CoreError("BadKey", "not this volume's key");
    return new MockRepo(which);
  },
  async createKey(passphrase, kdf = MIN_KDF) {
    if (!validKdf(kdf) || kdf.N < MIN_KDF.N || kdf.r < MIN_KDF.r || kdf.p < MIN_KDF.p)
      throw new CoreError("WeakKey", `scrypt N=${kdf.N} r=${kdf.r} p=${kdf.p} is invalid or below the floor`);
    if (kdfTooLarge(kdf)) throw new CoreError("TooLarge", `scrypt N=${kdf.N} r=${kdf.r} p=${kdf.p} needs too much memory or work`);
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    return json({ kdf: "scrypt", N: kdf.N, r: kdf.r, p: kdf.p, salt, check: await sha256(enc.encode(salt + passphrase)), mock: true });
  },
  async open(config, keyFile, passphrase) {
    let key: { kdf?: unknown; N?: unknown; r?: unknown; p?: unknown; salt?: unknown; check?: unknown } | null;
    try {
      const c = JSON.parse(dec.decode(config));
      if (c === null || typeof c !== "object" || c.v !== 2) throw new Error("config");
      key = JSON.parse(dec.decode(keyFile));
    } catch {
      throw new CoreError("BadKey", "the config or key file doesn't parse");
    }
    if (key !== null && typeof key === "object" && validKdf({ N: key.N as number, r: key.r as number, p: key.p as number })
      && kdfTooLarge({ N: key.N as number, r: key.r as number, p: key.p as number }))
      throw new CoreError("TooLarge", "the key file's scrypt cost is over the budget");
    if (key === null || typeof key !== "object" || key.kdf !== "scrypt" || typeof key.salt !== "string"
      || !validKdf({ N: key.N as number, r: key.r as number, p: key.p as number })
      || key.check !== (await sha256(enc.encode(key.salt + passphrase))))
      throw new CoreError("BadKey", "the passphrase doesn't open this key file");
    return new MockRepo();
  },
};
