// "This browser" as a FileLocation (locations.ts): this browser's own workspace (api.ts), the first location of the
// Files section. Its verbs are the workspace's own. Notebooks and boards are documents there: a location reads and
// writes them as their JSON (the bytes `read` gives are what `create` and `writeIfUnchanged` take back), and their size
// is that JSON's.
import { WorkspaceError, type Entry, type Workspace } from "./api";
import { bytesOut } from "./file-out";
import { kindOf, TRASH, within } from "./paths";
import type { ChangeBy, Expect, FileLocation, LocationEntry, WriteResult } from "./locations";
import { keepHere } from "../board/images";
import { sha256Bytes as sha256Hex } from "./sha256-bytes";

const enc = new TextEncoder(), dec = new TextDecoder();

/** A workspace entry's version as a location's: its identity (a data file's fid, a document's ref: one made again at
 * the same path is a new one) and its revision, else its time. Opaque; compared for equality only. */
const versionOf = (e: Entry) => `${e.fid ?? e.ref ?? e.path}:${e.rev ?? e.updated}`;
/** Which file a version is of: its identity; undefined: it has none. */
const fileOf = (version: string) => { const id = version.slice(0, version.lastIndexOf(":")); return id.startsWith("/") ? undefined : id; };
/** Which entry it is (LocationEntry.id): its kind, when it was made, its file id and its document, and, in the Trash,
 *  where it was, when it went, and that time's own id (one from another device, or from before those ids, has none). */
const idOf = (e: Entry) => JSON.stringify([e.kind, e.created, e.fid ?? "", e.ref ?? "", e.trashed ? { from: e.trashed.from, at: e.trashed.at, id: e.trashed.id } : ""]);
type Went = { from: string; at: number; id?: string } | "";
/** The same time put in the Trash: by its id where both have one, else by where it was and when it went. */
const sameTime = (a: unknown, b: unknown): boolean => {
  const x = a as Went, y = b as Went;
  if (!x || !y) return !x === !y;
  return x.id && y.id ? x.id === y.id : x.from === y.from && x.at === y.at;
};
/** Whether `e` is the entry `id` said. (An id the entry didn't have yet and was given since (the migrator's) is still
 *  that entry: its kind, its time and, a document, its document are the same.) */
function isStill(e: Entry, id: string): boolean {
  let was: unknown[];
  try { was = JSON.parse(id); } catch { return false; }
  if (!Array.isArray(was)) return false;
  const [kind, created, fid, ref, trashed] = was, now = JSON.parse(idOf(e)) as unknown[];
  return e.kind === kind && e.created === created && (!fid || fid === now[2]) && ref === now[3] && sameTime(trashed, now[4]);
}
// (a path as the workspace has it: no trailing "/", the top "/")
const norm = (p: string) => (p.length > 1 && p.endsWith("/") ? p.replace(/\/+$/, "") || "/" : p);

/** A workspace entry as a location's (a document's size given separately: the workspace doesn't keep it). */
export function locationEntry(e: Entry, size?: number): LocationEntry {
  return { path: e.path, kind: e.kind === "folder" ? "folder" : "file", size: e.kind === "folder" ? 0 : size ?? e.size ?? 0, mtime_ms: e.updated, version: versionOf(e), id: idOf(e) };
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

/** This browser's workspace as the Files section's first location. `recent`: whether it holds an account's recent files
 *  only, so that some are kept on this device (My files, my-files-room.ts). */
export function browserLocation(ws: Workspace, label = "This browser", recent: () => boolean = () => false): FileLocation {
  // (a document's size: its JSON's, read; a data file's, as listed; so that of one that is in Cloud, never fetched for it)
  const sized = async (e: Entry): Promise<LocationEntry> => {
    if (e.kind === "folder" || e.kind === "file" || e.remote) return locationEntry(e);
    const r = await ws.read(e.path).catch(() => null);
    return locationEntry(e, r ? asBytes(r.content).length : 0);
  };
  const readNow = async (path: string) => {
    const r = await ws.read(path).catch((e) => { if (e instanceof WorkspaceError && e.code === "missing") return null; throw e; });
    if (!r) return null;
    const bytes = asBytes(r.content);
    return { r, bytes, version: versionOf(r.entry), sha256: await sha256Hex(bytes) };
  };
  /** What's at `path`, if it's still what `expect` says (else a conflict), as the workspace's own expectation: checked
   *  again there, holding its lock, so nothing changed or replaced in between is touched. */
  const expected = async (path: string, expect?: Expect): Promise<{ entry: Entry; rev?: number }> => {
    let entry = await ws.stat(path), rev: number | undefined;
    if (!entry) throw new WorkspaceError("missing", `${path} isn't there any more`);
    if (expect?.id !== undefined && !isStill(entry, expect.id)) throw new WorkspaceError("conflict", `${path} was moved or replaced meanwhile`);
    if (expect?.sha256 !== undefined) {
      const now = await readNow(path);
      if (!now || now.sha256 !== expect.sha256) throw new WorkspaceError("conflict", `${path} was changed meanwhile`);
      entry = now.r.entry; rev = now.r.rev;
    }
    return { entry, rev };
  };
  const asExpect = ({ entry: e, rev }: { entry: Entry; rev?: number }) => ({ kind: e.kind, created: e.created, fid: e.fid, ref: e.ref, ...(rev !== undefined ? { rev } : {}) });
  const loc: FileLocation = {
    id: "browser",
    label,
    kind: "browser",
    // (its place in agents' addresses: browser:/…, address.ts)
    place: { name: "browser" },
    // (history: an agent's change (`by` given) keeps the version before it and its result, credited to it: a data
    //  file's in its write's own transaction, a notebook's in its TimeTravel (api.ts write, S6))
    get caps() { return { restore: true, history: true, trashRead: true, ...(recent() ? { pin: true } : {}) }; },
    trashDir: TRASH,
    // (a workspace in quarantine takes no writes)
    writable: () => !ws.quarantined,
    others: () => ws.others,
    status: () => "online",
    onChange: (cb) => ws.watch(() => cb()),
    // (Trash is listed as itself; elsewhere, what's in Trash is left out)
    // (each notebook and board is read to size it: a listing reads every document in the folder once)
    async list(dir) {
      dir = norm(dir);
      const got = await ws.list(dir), out = await Promise.all((dir === TRASH ? got : got.filter((e) => !e.trashed)).map(sized));
      if (!recent() || within(dir, TRASH)) return out;
      // (kept on this device, and whether all of it is here; of what is in a folder that is, the folder says so)
      const at = new Map(got.map((e) => [e.path, e]));
      return Promise.all(out.map(async (x) => {
        const e = at.get(x.path)!;
        if (!e.keep) return x;
        const away = e.kind === "folder" ? (await ws.list(e.path, { recursive: true })).some((y) => y.remote) : e.remote;
        return { ...x, pinned: true, cached: away ? "partial" as const : "all" as const };
      }));
    },
    async pin(path, on) { path = norm(path); await (await ws.cloudFiles()).keep(ws, path, on); },
    async read(path, o) {
      path = norm(path);
      if (o?.max !== undefined && ((await ws.stat(path))?.size ?? 0) > o.max) throw Object.assign(new Error(`${path} is too large`), { code: "too_large" });
      const n = await readNow(path);
      if (!n) throw new WorkspaceError("missing", `${path} isn't there`);
      return { bytes: n.bytes, version: n.version, sha256: n.sha256 };
    },
    readOut: (path) => bytesOut(ws, norm(path)),
    fileOf,
    async where(file) { const p = await ws.pathOfFile(file); return p.ok ? p.path : null; },
    async versions(paths) {
      return Promise.all(paths.map(async (path) => { const e = await ws.stat(path); return e ? { path, version: versionOf(e) } : { path, missing: true as const }; }));
    },
    async writeIfUnchanged(path, bytes, baseSha, by?: ChangeBy, file?: string): Promise<WriteResult> {
      path = norm(path);
      // (an agent's change: made as that agent, its versions kept with its author)
      const w = by ? ws.asAgent(by.author) : ws;
      // (the bytes as given at the call: a caller's change to them afterwards is never written, nor hashed)
      const mine = bytes.slice(), mineSha = await sha256Hex(mine), content = asContent(path, mine);
      // (the base the caller saw, checked, then the workspace's own conditional write at the revision just read: a
      //  write from another tab or the sync owner in between refuses it (conflict), nothing written)
      const now = await readNow(path);
      if (!now) return { missing: true };
      if (now.sha256 !== baseSha || (file !== undefined && fileOf(now.version) !== file)) return { conflict: true, current: { version: now.version, sha256: now.sha256 } };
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
    async rename(from, to, expect) {
      // (a notebook, a board and a data file are kept differently: a name of another kind would leave it one its name
      //  isn't, which nothing could save or copy)
      const was = await ws.stat(norm(from)), kind = kindOf(norm(to));
      if (was && was.kind !== "folder" && kind !== was.kind && kind !== kindOf(was.path)) throw new WorkspaceError("invalid", `${was.path.slice(was.path.lastIndexOf("/") + 1)} is a ${was.kind === "file" ? "file" : was.kind}, and that's the name of a ${kind}: keep its extension, or make a new one and copy what's in it`);
      return sized((await ws.rename(from, to, expect ? { expect: asExpect(await expected(norm(from), expect)) } : {}))!);
    },
    // (the workspace's own Duplicate: a notebook's pictures embedded, a board's copied to its folder, the copy's
    //  provenance its source's)
    async copy(from, to, expect) {
      const x = expect ? asExpect(await expected(norm(from), expect)) : undefined;
      const e = await ws.duplicate(norm(from), norm(to), { pictures: { keep: keepHere }, ...(x ? { expect: x } : {}) });
      return { ...(await sized(e)), ...(e.picturesLeft ? { left: e.picturesLeft } : {}) };
    },
    async still(path, id) { const e = await ws.stat(norm(path)); return !!e && isStill(e, id); },
    async trash(path, expect) { path = norm(path); return sized(await ws.remove(path, expect ? asExpect(await expected(path, expect)) : undefined)); },
    // (put back only if it's what went there that time: one put back since, another now under its name in the Trash, is
    //  left as it is)
    async restore(path, expect) {
      if (!expect) return sized(await ws.restore(path));
      const e = await ws.stat(path);
      if (!e || (expect.id !== undefined && !isStill(e, expect.id))) throw new WorkspaceError("missing", `${path.slice(path.lastIndexOf("/") + 1)} was already restored or deleted`);
      // (the workspace checks it again, holding its lock, by that time's own id, where it has one)
      return sized(await ws.restore(path, e.trashed?.id ? e : undefined));
    },
    async mkdir(path) { return locationEntry(await ws.mkdir(path)); },
    async unlink(path) { await ws.emptyTrash([path]); },
  };
  return loc;
}
