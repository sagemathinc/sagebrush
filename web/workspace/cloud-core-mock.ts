// A stand-in for the browser core (cloud-core.ts), with the same calls and errors and none of the format: every object
// is plain JSON or raw bytes, nothing is encrypted, and a "pack" holds one 1 MiB chunk. What it does keep from the
// real core is everything the adapter and the fault rows rely on:
//   - every object is named by the SHA-256 of its bytes, and every fetched object is checked against its name
//     (CorruptBlob on a mismatch), so a corrupted or swapped object is never applied;
//   - a fetch that rejects with status 404 becomes MissingBlob, never an empty answer;
//   - edit() builds a new snapshot from a base plus changes and returns exactly the objects a push uploads;
//   - key files carry KDF parameters, and weaker ones than MIN_KDF are refused (WeakKey).
// NOT a security boundary: the "key check" below is a plain hash, for the demo's control flow only.
import { CoreError, MIN_KDF, MAX_FILE_BYTES, type Bytes, type Change, type Core, type DiffEntry, type Fetch, type Node,
  type Repo, type Snapshot, type Staged, type StagedObject } from "./cloud-core.ts";

const CHUNK = 1024 * 1024;
const enc = new TextEncoder();
const dec = new TextDecoder();

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function sha256(bytes: Bytes): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}
const json = (v: unknown): Bytes => enc.encode(JSON.stringify(v));
/** A pack's key in restic's layout: data/<first two hex digits>/<id> (what the route stores and serves). */
export const packKey = (id: string) => `data/${id.slice(0, 2)}/${id}`;

/** A file's entry in the mock's flat tree. */
interface Entry { size: number; mtime_ms: number; mode: number; blobs: string[] }
type Tree = Record<string, Entry>;
interface SnapshotFile { v: 1; mock: true; time_ms: number; device: string; parent?: string; tree: Tree }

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
  if ((await sha256(bytes)) !== id) throw new CoreError("CorruptBlob", `${key} doesn't hash to its name`);
  return bytes;
}

// (a trailing "/" splits into an empty last segment, so the segment check alone refuses it; endsWith is kept for clarity)
function validPath(p: string): boolean {
  return p.length > 0 && !p.startsWith("/") && !p.endsWith("/") && !p.split("/").some((s) => s === "" || s === "." || s === "..");
}

class MockRepo implements Repo {
  private index = new Map<string, string>(); // blob id -> pack id (the same object in the mock)
  private indexIds: string[] = [];
  private snaps = new Map<string, SnapshotFile>();

  async loadIndex(indexIds: string[], fetch: Fetch): Promise<void> {
    const next = new Map<string, string>();
    for (const id of indexIds) {
      const file = JSON.parse(dec.decode(await fetchChecked(fetch, `index/${id}`))) as { blobs: Record<string, string> };
      for (const [blob, pack] of Object.entries(file.blobs)) next.set(blob, pack);
    }
    this.index = next;
    this.indexIds = [...indexIds];
  }

  private async load(id: string, fetch: Fetch): Promise<SnapshotFile> {
    let s = this.snaps.get(id);
    if (!s) {
      s = JSON.parse(dec.decode(await fetchChecked(fetch, `snapshots/${id}`))) as SnapshotFile;
      if (s?.v !== 1 || typeof s.tree !== "object") throw new CoreError("CorruptBlob", `snapshots/${id} isn't a snapshot`);
      this.snaps.set(id, s);
    }
    return s;
  }

  async snapshot(id: string, fetch: Fetch): Promise<Snapshot> {
    const s = await this.load(id, fetch);
    return { id, tree: id, time_ms: s.time_ms, ...(s.parent ? { parent: s.parent } : {}) };
  }

  async list(snap: Snapshot, dir: string, fetch: Fetch): Promise<Node[]> {
    const { tree } = await this.load(snap.id, fetch);
    const prefix = dir === "" ? "" : dir.replace(/\/$/, "") + "/";
    const out = new Map<string, Node>();
    for (const [path, e] of Object.entries(tree)) {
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
    const e = tree[path];
    if (!e) throw new CoreError("MissingBlob", `no file ${path} in snapshot ${snap.id}`);
    const parts: Bytes[] = [];
    for (const blob of e.blobs) parts.push(await fetchChecked(fetch, packKey(this.index.get(blob) ?? blob)));
    const out = new Uint8Array(e.size);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    if (at !== e.size) throw new CoreError("CorruptBlob", `${path}: ${at} bytes, the node says ${e.size}`);
    return out;
  }

  async diff(base: Snapshot | null, head: Snapshot, fetch: Fetch): Promise<DiffEntry[]> {
    const a = base ? (await this.load(base.id, fetch)).tree : {};
    const b = (await this.load(head.id, fetch)).tree;
    const out: DiffEntry[] = [];
    const node = (path: string, e: Entry): Node => ({ name: path.slice(path.lastIndexOf("/") + 1), type: "file", size: e.size, mtime_ms: e.mtime_ms, mode: e.mode });
    for (const [path, e] of Object.entries(b)) {
      const old = a[path];
      if (!old) out.push({ path, kind: "added", node: node(path, e) });
      else if (old.size !== e.size || old.mode !== e.mode || old.mtime_ms !== e.mtime_ms || old.blobs.join() !== e.blobs.join())
        out.push({ path, kind: "changed", node: node(path, e) });
    }
    for (const path of Object.keys(a)) if (!(path in b)) out.push({ path, kind: "removed" });
    return out.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  }

  async edit(base: Snapshot | null, changes: Change[], fetch: Fetch, opts: { device: string; time_ms: number }): Promise<Staged> {
    const tree: Tree = base ? structuredClone((await this.load(base.id, fetch)).tree) : {};
    const objects: StagedObject[] = [];
    const newBlobs: Record<string, string> = {};
    const packs: string[] = [];
    for (const c of changes) {
      if (!validPath(c.path)) throw new CoreError("Unsupported", `bad path ${JSON.stringify(c.path)}`);
      if (c.bytes === null) { delete tree[c.path]; continue; }
      if (c.bytes.length > MAX_FILE_BYTES) throw new CoreError("TooLarge", `${c.path} is ${c.bytes.length} bytes`);
      // (a file and a directory of the same name can't both exist)
      for (const p of Object.keys(tree)) {
        if (p.startsWith(c.path + "/")) throw new CoreError("Unsupported", `${c.path} is a directory`);
      }
      const segs = c.path.split("/");
      for (let i = 1; i < segs.length; i++) {
        if (segs.slice(0, i).join("/") in tree) throw new CoreError("Unsupported", `${segs.slice(0, i).join("/")} is a file`);
      }
      const blobs: string[] = [];
      for (let at = 0; at < c.bytes.length; at += CHUNK) {
        const chunk = c.bytes.slice(at, at + CHUNK);
        const id = await sha256(chunk);
        blobs.push(id);
        if (!this.index.has(id) && !(id in newBlobs)) {
          newBlobs[id] = id;
          packs.push(id);
          objects.push({ key: packKey(id), bytes: chunk, sha256: id, role: "data" });
        }
      }
      tree[c.path] = { size: c.bytes.length, mtime_ms: c.mtime_ms, mode: c.mode ?? 0o644, blobs };
    }
    let index = [...this.indexIds];
    if (packs.length) {
      const bytes = json({ blobs: newBlobs });
      const id = await sha256(bytes);
      objects.push({ key: `index/${id}`, bytes, sha256: id, role: "index" });
      index = [...index, id];
    }
    const file: SnapshotFile = { v: 1, mock: true, time_ms: opts.time_ms, device: opts.device, ...(base ? { parent: base.id } : {}), tree };
    const bytes = json(file);
    const snapshot = await sha256(bytes);
    objects.push({ key: `snapshots/${snapshot}`, bytes, sha256: snapshot, role: "snapshot" });
    const declared_bytes = Object.values(tree).reduce((n, e) => n + e.size, 0);
    return { objects, snapshot, index, packs, declared_bytes };
  }
}

export const mockCore: Core = {
  async createConfig() {
    return json({ v: 2, mock: true, chunker: "fixed-1MiB", id: hex(crypto.getRandomValues(new Uint8Array(16))) });
  },
  async createKey(passphrase, kdf = MIN_KDF) {
    if (kdf.N < MIN_KDF.N || kdf.r < MIN_KDF.r || kdf.p < MIN_KDF.p) throw new CoreError("WeakKey", `scrypt N=${kdf.N} r=${kdf.r} p=${kdf.p} is below the floor`);
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    return json({ kdf: "scrypt", N: kdf.N, r: kdf.r, p: kdf.p, salt, check: await sha256(enc.encode(salt + passphrase)), mock: true });
  },
  async open(config, keyFile, passphrase) {
    let key: { kdf?: string; N?: number; salt?: string; check?: string };
    try {
      if (JSON.parse(dec.decode(config))?.v !== 2) throw new Error("config");
      key = JSON.parse(dec.decode(keyFile));
    } catch {
      throw new CoreError("BadKey", "the config or key file doesn't parse");
    }
    if (key.kdf !== "scrypt" || typeof key.salt !== "string" || key.check !== (await sha256(enc.encode(key.salt + passphrase))))
      throw new CoreError("BadKey", "the passphrase doesn't open this key file");
    return new MockRepo();
  },
};
