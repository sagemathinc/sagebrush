// "This browser" as a FileLocation (locations.ts): this browser's own workspace (api.ts), the first location of the
// Files section. Its verbs are the workspace's own; nothing about the workspace changes.
import { WorkspaceError, type Entry, type Workspace } from "./api";
import type { FileLocation, LocationEntry, WriteResult } from "./locations";

const enc = new TextEncoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A workspace entry as a location's: a folder's size 0; its version its revision, else its time (opaque). */
export function locationEntry(e: Entry): LocationEntry {
  return { path: e.path, kind: e.kind === "folder" ? "folder" : "file", size: e.kind === "folder" ? 0 : e.size ?? 0, mtime_ms: e.updated, version: String(e.rev ?? e.updated) };
}

// (a read's content as bytes: a data file's are its bytes; a notebook's or board's, its document as JSON)
const asBytes = (content: unknown): Uint8Array => (content instanceof Uint8Array ? content : enc.encode(typeof content === "string" ? content : JSON.stringify(content)));

/** This browser's workspace as the Files section's first location. */
export function browserLocation(ws: Workspace, label = "This browser"): FileLocation {
  const loc: FileLocation = {
    id: "browser",
    label,
    kind: "browser",
    caps: { restore: true },
    writable: () => true,
    status: () => "online",
    onChange: (cb) => ws.watch(() => cb()),
    async list(dir) { return (await ws.list(dir)).filter((e) => !e.trashed).map(locationEntry); },
    async read(path) {
      const { entry, content } = await ws.read(path);
      const bytes = asBytes(content);
      return { bytes, version: locationEntry(entry).version, sha256: await sha256Hex(bytes) };
    },
    async versions(paths) {
      return Promise.all(paths.map(async (path) => { const e = await ws.stat(path); return e ? { path, version: locationEntry(e).version } : { path, missing: true as const }; }));
    },
    async writeIfUnchanged(path, bytes, baseSha): Promise<WriteResult> {
      // (the base the caller saw, checked, then the workspace's own conditional write at the revision just read: a
      //  write from another tab or the sync owner in between refuses it (conflict), nothing written)
      const got = await ws.read(path).catch((e) => { if (e instanceof WorkspaceError && e.code === "missing") return null; throw e; });
      if (!got) return { missing: true };
      const shaNow = await sha256Hex(asBytes(got.content));
      const current = async () => { const r = await loc.read(path).catch(() => null); return r ? { version: r.version, sha256: r.sha256 } : { version: "", sha256: "" }; };
      if (shaNow !== baseSha) return { conflict: true, current: { version: locationEntry(got.entry).version, sha256: shaNow } };
      try {
        const { entry } = await ws.write(path, bytes, { base: got.rev, fid: got.entry.fid });
        return { ok: true, version: locationEntry(entry).version, sha256: await sha256Hex(bytes) };
      } catch (e) {
        if (e instanceof WorkspaceError && e.code === "conflict") return { conflict: true, current: await current() };
        if (e instanceof WorkspaceError && e.code === "missing") return { missing: true };
        throw e;
      }
    },
    async create(path, bytes) {
      if (await ws.stat(path)) throw new WorkspaceError("exists", `${path} is already there`);
      return locationEntry(await ws.putFile(path, bytes));
    },
    async rename(from, to) { return locationEntry((await ws.rename(from, to))!); },
    async trash(path) { await ws.remove(path); },
    async restore(path) { return locationEntry(await ws.restore(path)); },
    async mkdir(path) { return locationEntry(await ws.mkdir(path)); },
    async unlink(path) { await ws.emptyTrash([path]); },
  };
  return loc;
}
