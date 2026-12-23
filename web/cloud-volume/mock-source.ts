// An in-memory Cloud source (source.ts's CloudSource) for the Files panel and its tests, until the real one lands
// (the CloudSource interface, source.ts). It keeps every generation of each volume, so `at` reads what was there then. Its
// controls (not part of the interface) are the ones the Files panel's fault tests need: move HEAD
// (a commit), go offline, lock, damage or lose a file, run a credential out mid-read (renewed, or not), fill this
// device's space, and show a transfer on an entry.
import { CloudSourceError, type CloudEntry, type CloudSource, type CloudStatus, type CloudTrashEntry } from "./source.ts";

type File = { bytes: Uint8Array; mtime_ms: number; version: number };
type Snapshot = { generation: number; time_ms: number; device: string; files: Map<string, File> };
type Volume = {
  vid: string; name: string; snapshots: Snapshot[]; state: CloudStatus["state"];
  trash: CloudTrashEntry[]; pinned: Set<string>; cached: Map<string, "partial" | "all">;
  transfers: Map<string, NonNullable<CloudEntry["transfer"]>>; damaged: Map<string, "corrupt" | "missing">;
  heads: Set<(h: { generation: number; snapshot: string; device: string }) => void>;
  expiry: { afterBytes: number; renew: boolean } | null;
};

/** The size of one piece of a read's stream. */
export const MOCK_CHUNK = 64 * 1024;

const enc = new TextEncoder();
// (bytes as given, copied: a caller's later change to its buffer never reaches a stored generation)
// (a copy into a plain Uint8Array: a Buffer's slice shares its storage, so a caller's later change would reach history)
const bytesOf = (v: string | Uint8Array) => (typeof v === "string" ? enc.encode(v) : new Uint8Array(v));
const norm = (p: string) => "/" + p.split("/").filter(Boolean).join("/");
const snapId = (vid: string, g: number) => `${vid}-${String(g).padStart(8, "0")}`;
const under = (p: string, dir: string) => (dir === "/" ? p !== "/" : p.startsWith(dir + "/"));

/**
 * A mock source. o.volumes: [{ vid, name, files: { "/a.txt": "text" | bytes } }]; o.now: a clock (ms).
 * Returns { source, ...controls }.
 */
export function mockCloud(o: { volumes?: { vid: string; name: string; files?: Record<string, string | Uint8Array> }[]; now?: () => number } = {}) {
  const now = o.now ?? (() => Date.now());
  const vols = new Map<string, Volume>();
  let opfsFull = false, renewals = 0;
  for (const v of o.volumes ?? []) {
    const t = now(), files = new Map<string, File>();
    for (const [p, b] of Object.entries(v.files ?? {})) files.set(norm(p), { bytes: bytesOf(b), mtime_ms: t, version: 0 });
    vols.set(v.vid, { vid: v.vid, name: v.name, snapshots: [{ generation: 0, time_ms: t, device: "mock", files }], state: "ok", trash: [], pinned: new Set(), cached: new Map(), transfers: new Map(), damaged: new Map(), heads: new Set(), expiry: null });
  }
  const vol = (vid: string) => { const v = vols.get(vid); if (!v) throw new CloudSourceError("missing", `No volume ${vid}`); return v; };
  // (the volume readable now: offline and locked refuse, each in its words)
  const ready = (v: Volume) => { if (v.state === "offline") throw new CloudSourceError("offline"); if (v.state === "locked") throw new CloudSourceError("locked"); };
  const snap = (v: Volume, at?: number) => {
    const s = at === undefined ? v.snapshots[v.snapshots.length - 1] : v.snapshots.find((x) => x.generation === at);
    if (!s) throw new CloudSourceError("missing", `No generation ${at} in this volume`);
    return s;
  };
  const isPinned = (v: Volume, p: string) => [...v.pinned].some((k) => p === k || under(p, k));
  const folders = (s: Snapshot) => { const out = new Set<string>(["/"]); for (const p of s.files.keys()) for (let d = p.slice(0, p.lastIndexOf("/")) || "/"; d !== "/"; d = d.slice(0, d.lastIndexOf("/")) || "/") out.add(d); return out; };
  const fileEntry = (v: Volume, p: string, f: File): CloudEntry => {
    const transfer = v.transfers.get(p), error = v.damaged.get(p);
    // (what's here is what was fetched and checked (setCached): keeping a file asks for it, it doesn't make it so)
    return { path: p, kind: "file", size: f.bytes.length, mtime_ms: f.mtime_ms, version: f.version, cache: v.cached.get(p) ?? "none", pinned: isPinned(v, p), ...(transfer ? { transfer } : {}), ...(error ? { error } : {}) };
  };
  // (a folder's version: the last generation, up to `s`, whose commit changed anything under it (a file added, changed or
  //  removed), so it never goes back when something is removed)
  const folderVersion = (v: Volume, s: Snapshot, d: string) => {
    let version = 0, prev: Snapshot | null = null;
    for (const x of v.snapshots) {
      if (x.generation > s.generation) break;
      if (prev) {
        const changed = [...new Set([...prev.files.keys(), ...x.files.keys()])].some((p) => under(p, d) && prev!.files.get(p) !== x.files.get(p));
        if (changed) version = x.generation;
      }
      prev = x;
    }
    return version;
  };
  const folderEntry = (v: Volume, s: Snapshot, d: string): CloudEntry => {
    let size = 0, mtime = 0, n = 0, all = true, any = false;
    for (const [p, f] of s.files) if (under(p, d)) {
      n++; size += f.bytes.length; mtime = Math.max(mtime, f.mtime_ms);
      const c = v.cached.get(p) ?? "none";
      if (c !== "all") all = false; if (c !== "none") any = true;
    }
    // (all: every file under it here, empty ones too; partial: some; none: nothing here, or nothing in it)
    return { path: d, kind: "folder", size, mtime_ms: mtime, version: folderVersion(v, s, d), cache: n > 0 && all ? "all" : any ? "partial" : "none", pinned: isPinned(v, d), ...(v.transfers.get(d) ? { transfer: v.transfers.get(d)! } : {}) };
  };

  const source: CloudSource = {
    async volumes() { return [...vols.values()].map((v) => ({ vid: v.vid, name: v.name })); },
    async status(vid) { const v = vol(vid); return v.state === "ok" ? { state: "ok", generation: snap(v).generation } : { state: v.state }; },
    async head(vid) { const v = vol(vid); ready(v); const s = snap(v); return { generation: s.generation, snapshot: snapId(vid, s.generation) }; },
    onHead(vid, cb) { const v = vol(vid); v.heads.add(cb); return () => void v.heads.delete(cb); },
    async list(vid, path, at) {
      const v = vol(vid); ready(v);
      const s = snap(v, at), dir = norm(path), fs = folders(s);
      if (!fs.has(dir)) throw new CloudSourceError("missing", `${dir} isn't in this volume`);
      const out: CloudEntry[] = [];
      for (const d of fs) if (d !== dir && under(d, dir) && !d.slice(dir === "/" ? 1 : dir.length + 1).includes("/")) out.push(folderEntry(v, s, d));
      for (const [p, f] of s.files) if (under(p, dir) && !p.slice(dir === "/" ? 1 : dir.length + 1).includes("/")) out.push(fileEntry(v, p, f));
      return out.sort((a, b) => (a.kind === b.kind ? (a.path < b.path ? -1 : 1) : a.kind === "folder" ? -1 : 1));
    },
    async stat(vid, path, at) {
      const v = vol(vid); ready(v);
      const s = snap(v, at), p = norm(path), f = s.files.get(p);
      if (f) return fileEntry(v, p, f);
      return folders(s).has(p) ? folderEntry(v, s, p) : null;
    },
    read(vid, path, opts = {}) {
      let pos = 0, bytes: Uint8Array, end = 0, sent = 0, failure: CloudSourceError | null = null, v: Volume;
      try {
        v = vol(vid);
        const p = norm(path);
        // (a file all here (fetched and checked) opens offline, as the version that's here: HEAD's (a change to it clears
        //  what's here), so asked at another generation it opens only if that generation has the same version of it;
        //  anything else needs the volume)
        const here = v.state === "offline" && v.cached.get(p) === "all" && (opts.at === undefined || snap(v, opts.at).files.get(p)?.version === snap(v).files.get(p)?.version);
        if (!here) ready(v);
        const f = snap(v, opts.at).files.get(p);
        if (!f) throw new CloudSourceError("missing", `${p} isn't in this volume`);
        bytes = f.bytes;
        // (a range in whole bytes within the file: a fractional end rounds up, a start down; one that isn't a number
        //  is the file's own end)
        const whole = (x: number | undefined, dflt: number, round: (n: number) => number) => (typeof x === "number" && Number.isFinite(x) ? round(x) : dflt);
        pos = Math.min(bytes.length, Math.max(0, whole(opts.start, 0, Math.floor)));
        end = Math.max(pos, Math.min(bytes.length, whole(opts.end, bytes.length, Math.ceil)));
        const damage = v.damaged.get(p);
        // (a damaged file: its first piece read, then the stream fails, so a reader that shows only a complete stream
        //  shows nothing of it)
        if (damage) failure = new CloudSourceError(damage);
      } catch (e) { failure = e as CloudSourceError; }
      return new ReadableStream<Uint8Array>({
        pull(c) {
          if (failure && (sent > 0 || !bytes)) return c.error(failure);
          const ex = v?.expiry;
          if (ex && sent >= ex.afterBytes) {
            if (!ex.renew) return c.error(new CloudSourceError("credential_expired"));
            renewals++; v.expiry = null;
          }
          if (pos >= end) return failure ? c.error(failure) : c.close();
          // (a credential that runs out after N bytes gives exactly N: the piece stops there)
          const room = v?.expiry ? Math.max(0, v.expiry.afterBytes - sent) : MOCK_CHUNK;
          const piece = bytes.slice(pos, Math.min(end, pos + Math.min(MOCK_CHUNK, room || MOCK_CHUNK)));
          pos += piece.length; sent += piece.length;
          // (a copy: a reader's change to a piece never reaches the stored generation)
          c.enqueue(new Uint8Array(piece));
        },
      });
    },
    async versions(vid, path) {
      const v = vol(vid); ready(v);
      const p = norm(path), out: { generation: number; time_ms: number; size: number }[] = [];
      let last: File | undefined;
      for (const s of v.snapshots) { const f = s.files.get(p); if (f && f !== last) out.push({ generation: f.version, time_ms: f.mtime_ms, size: f.bytes.length }); last = f; }
      return out;
    },
    async trash(vid) { const v = vol(vid); ready(v); return v.trash.slice(); },
    async keepOnDevice(vid, path, on) {
      const v = vol(vid); ready(v);
      const p = norm(path);
      if (!on) { v.pinned.delete(p); return; }
      if (opfsFull) throw new CloudSourceError("quota");
      v.pinned.add(p);
    },
  };

  return {
    source,
    /** A commit to `vid`: each path set to its bytes (null: removed; to Trash if `trash`), as `device`. HEAD moves and
     *  onHead's listeners are told. Returns the new generation. */
    commit(vid: string, changes: Record<string, string | Uint8Array | null>, o2: { device?: string; trash?: boolean } = {}) {
      const v = vol(vid), prev = snap(v), g = prev.generation + 1, t = now(), files = new Map(prev.files);
      for (const [raw, b] of Object.entries(changes)) {
        const p = norm(raw);
        if (b === null) {
          const f = files.get(p);
          if (f && o2.trash) v.trash.push({ ...fileEntry(v, p, f), path: "/" + p.split("/").pop(), from_path: p, trashed_ms: t });
          files.delete(p);
        } else files.set(p, { bytes: bytesOf(b), mtime_ms: t, version: g });
        // (a file changed or removed: what was here of it is the old file's, not this one's)
        v.cached.delete(p);
      }
      const s: Snapshot = { generation: g, time_ms: t, device: o2.device ?? "mock", files };
      v.snapshots.push(s);
      for (const cb of [...v.heads]) cb({ generation: g, snapshot: snapId(vid, g), device: s.device });
      return g;
    },
    /** The volume reachable ("ok"), not ("offline"), or without a key on this device ("locked"). */
    setState(vid: string, state: CloudStatus["state"]) { vol(vid).state = state; },
    /** A file damaged (its blobs fail their check) or missing (a pack gone); null: whole again. */
    damage(vid: string, path: string, kind: "corrupt" | "missing" | null) { const v = vol(vid); if (kind) v.damaged.set(norm(path), kind); else v.damaged.delete(norm(path)); },
    /** The credential runs out after `afterBytes` of the next reads: renewed inside the source (counted), or not. */
    /** `afterBytes` in whole bytes (a fraction rounds up); one that isn't a finite number of 0 or more is refused. */
    expireCredential(vid: string, afterBytes: number, renew = true) {
      if (!Number.isFinite(afterBytes) || afterBytes < 0) throw new RangeError(`expireCredential: afterBytes must be a finite number of 0 or more, not ${afterBytes}`);
      vol(vid).expiry = { afterBytes: Math.ceil(afterBytes), renew };
    },
    /** How many renewals the reads made. */
    get renewals() { return renewals; },
    /** This device's space for Cloud full (keepOnDevice refuses with "quota"), or not. */
    fillDevice(full: boolean) { opfsFull = full; },
    /** How much of a file is on this device. */
    setCached(vid: string, path: string, c: "none" | "partial" | "all") { const v = vol(vid); if (c === "none") v.cached.delete(norm(path)); else v.cached.set(norm(path), c); },
    /** A transfer shown on an entry (null: none). */
    setTransfer(vid: string, path: string, t: NonNullable<CloudEntry["transfer"]> | null) { const v = vol(vid); if (t) v.transfers.set(norm(path), t); else v.transfers.delete(norm(path)); },
  };
}

/** Everything a stream gives, or its error: a reader that keeps nothing of a stream that failed (the panel's rule). */
export async function readAll(s: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const r = s.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
