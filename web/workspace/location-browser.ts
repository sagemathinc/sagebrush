// "This browser" as a FileLocation (locations.ts): this browser's own workspace (api.ts), the first location of the
// Files section. Its verbs are the workspace's own. Notebooks and boards are documents there: a location reads and
// writes them as their JSON (the bytes `read` gives are what `create` and `writeIfUnchanged` take back), and their size
// is that JSON's.
import { WorkspaceError, type Entry, type Workspace } from "./api";
import { bytesOut } from "./file-out";
import { kindOf, TRASH } from "./paths";
import type { ChangeBy, FileLocation, LocationEntry, WriteResult } from "./locations";

const enc = new TextEncoder(), dec = new TextDecoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A workspace entry's version as a location's: its identity (a data file's fid, a document's ref: one made again at
 * the same path is a new one) and its revision, else its time. Opaque; compared for equality only. */
const versionOf = (e: Entry) => `${e.fid ?? e.ref ?? e.path}:${e.rev ?? e.updated}`;
// (a path as the workspace has it: no trailing "/", the top "/")
const norm = (p: string) => (p.length > 1 && p.endsWith("/") ? p.replace(/\/+$/, "") || "/" : p);

/** A workspace entry as a location's (a document's size given separately: the workspace doesn't keep it). */
export function locationEntry(e: Entry, size?: number): LocationEntry {
  return { path: e.path, kind: e.kind === "folder" ? "folder" : "file", size: e.kind === "folder" ? 0 : size ?? e.size ?? 0, mtime_ms: e.updated, version: versionOf(e) };
}

// (a read's content as bytes: a data file's are its bytes; a notebook's or board's, its document as JSON)
const asBytes = (content: unknown): Uint8Array => (content instanceof Uint8Array ? content : enc.encode(typeof content === "string" ? content : JSON.stringify(content)));
// (bytes as the workspace's content for `path`: a data file's, as they are; a notebook's or board's, its JSON parsed,
//  refused (invalid) if they aren't)
function asContent(path: string, bytes: Uint8Array): unknown {
  if (kindOf(path) === "file") return bytes;
  // (an empty .ipynb, as `touch` makes: an empty notebook)
  if (kindOf(path) === "notebook" && !bytes.length) return {};
  let v: any;
  try { v = JSON.parse(dec.decode(bytes)); } catch { throw new WorkspaceError("invalid", `${path} is a ${kindOf(path)}: its bytes must be its JSON`); }
  if (kindOf(path) !== "notebook" || !v || typeof v !== "object" || Array.isArray(v.cells)) return v;
  // (nbformat 3's worksheets, their cells in order, one list, which the workspace converts as it does nbformat 4's;
  //  JSON with neither isn't a notebook: refused, never made as an empty one)
  if (!Array.isArray(v.worksheets)) throw new WorkspaceError("invalid", `${path} isn't a notebook (it has no cells)`);
  const { worksheets, ...rest } = v;
  return { ...rest, cells: worksheets.flatMap((w: any) => w?.cells ?? []) };
}

/** This browser's workspace as the Files section's first location. */
export function browserLocation(ws: Workspace, label = "This browser"): FileLocation {
  // (a document's size: its JSON's, read; a data file's, as listed)
  const sized = async (e: Entry): Promise<LocationEntry> => {
    if (e.kind === "folder" || e.kind === "file") return locationEntry(e);
    const r = await ws.read(e.path).catch(() => null);
    return locationEntry(e, r ? asBytes(r.content).length : 0);
  };
  const readNow = async (path: string) => {
    const r = await ws.read(path).catch((e) => { if (e instanceof WorkspaceError && e.code === "missing") return null; throw e; });
    if (!r) return null;
    const bytes = asBytes(r.content);
    return { r, bytes, version: versionOf(r.entry), sha256: await sha256Hex(bytes) };
  };
  const loc: FileLocation = {
    id: "browser",
    label,
    kind: "browser",
    // (its place in agents' addresses: browser:/…, address.ts)
    place: { name: "browser" },
    // (history: an agent's change (`by` given) keeps the version before it and its result, credited to it: a data
    //  file's in its write's own transaction, a notebook's in its TimeTravel (api.ts write, S6))
    caps: { restore: true, history: true },
    trashDir: TRASH,
    // (a workspace in quarantine takes no writes)
    writable: () => !ws.quarantined,
    status: () => "online",
    onChange: (cb) => ws.watch(() => cb()),
    // (Trash is listed as itself; elsewhere, what's in Trash is left out)
    // (each notebook and board is read to size it: a listing reads every document in the folder once)
    async list(dir) { dir = norm(dir); const got = await ws.list(dir); return Promise.all((dir === TRASH ? got : got.filter((e) => !e.trashed)).map(sized)); },
    async read(path) {
      path = norm(path);
      const n = await readNow(path);
      if (!n) throw new WorkspaceError("missing", `${path} isn't there`);
      return { bytes: n.bytes, version: n.version, sha256: n.sha256 };
    },
    readOut: (path) => bytesOut(ws, norm(path)),
    async duplicate(from, to) { const e = await ws.duplicate(norm(from), norm(to)); return { ...(await sized(e)), ...(e.picturesLeft ? { missing: e.picturesLeft } : {}) }; },
    async versions(paths) {
      return Promise.all(paths.map(async (path) => { const e = await ws.stat(path); return e ? { path, version: versionOf(e) } : { path, missing: true as const }; }));
    },
    async writeIfUnchanged(path, bytes, baseSha, by?: ChangeBy): Promise<WriteResult> {
      path = norm(path);
      // (an agent's change: made as that agent, its versions kept with its author)
      const w = by ? ws.asAgent(by.author) : ws;
      // (the bytes as given at the call: a caller's change to them afterwards is never written, nor hashed)
      const mine = bytes.slice(), mineSha = await sha256Hex(mine), content = asContent(path, mine);
      // (the base the caller saw, checked, then the workspace's own conditional write at the revision just read: a
      //  write from another tab or the sync owner in between refuses it (conflict), nothing written)
      const now = await readNow(path);
      if (!now) return { missing: true };
      if (now.sha256 !== baseSha) return { conflict: true, current: { version: now.version, sha256: now.sha256 } };
      try {
        // (only that entry, at that revision: a document has no fid, so its identity (kind, ref, creation) is checked
        //  too; one trashed and made again at the path meanwhile is refused, never written over)
        const e0 = now.r.entry;
        const { entry, rev, late } = await w.write(path, content, { base: now.r.rev, fid: e0.fid, expect: { kind: e0.kind, ref: e0.ref, fid: e0.fid, created: e0.created } });
        // (the digest of what's stored now, as `read` gives it: a document is stored as the workspace has it, which
        //  can differ from the JSON given; the next save from this answer then matches. Read back as this write left
        //  it (the same entry, at this write's revision); if another write came after it already, the digest given)
        const after = await readNow(path);
        const same = after && after.r.rev === rev && (after.r.entry.fid ?? after.r.entry.ref) === (e0.fid ?? e0.ref);
        // (the version and digest as read gives them, so a later read of the unchanged file matches this answer)
        return { ok: true, version: same ? after.version : versionOf({ ...entry, rev }), sha256: same ? after.sha256 : mineSha, ...(late ? { late } : {}) };
      } catch (e) {
        if (!(e instanceof WorkspaceError) || (e.code !== "conflict" && e.code !== "missing")) throw e;
        // (what's there now; gone meanwhile: missing)
        const after = await readNow(path);
        return after ? { conflict: true, current: { version: after.version, sha256: after.sha256 } } : { missing: true };
      }
    },
    // (the workspace's own create: one name, one file, whoever asks at once (the other is refused, exists))
    // (an agent's new file: made as that agent (the operation log credits it); nothing is replaced, so no version)
    async create(path, bytes, by?: ChangeBy) { path = norm(path); const mine = bytes.slice(); return sized(await (by ? ws.asAgent(by.author) : ws).create(path, { content: asContent(path, mine) })); },
    // (the person's own New, as the file browser's: provenance "person")
    async createByPerson(path, bytes) { path = norm(path); const mine = bytes.slice(); return sized(await ws.createByPerson(path, { content: asContent(path, mine) })); },
    async rename(from, to) { return sized((await ws.rename(from, to))!); },
    async trash(path) { return sized(await ws.remove(path)); },
    async restore(path) { return sized(await ws.restore(path)); },
    async mkdir(path) { return locationEntry(await ws.mkdir(path)); },
    async unlink(path) { await ws.emptyTrash([path]); },
  };
  return loc;
}
