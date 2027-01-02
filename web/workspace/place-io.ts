// A Files location (locations.ts) as the Files tree's place (files-tree.ts's PlaceIO): the tree, Paste across places and
// the uploads run on any registered location (This browser, a Cloud volume, a machine) through this one adapter.
//
//   PlaceIO                 FileLocation
//   list                    listing, or list (each entry's name its path's last; its Trash folder left out)
//   listWhole               listWhole (where a list may be cut short)
//   read → etag             read → sha256 (what writeIfUnchanged takes as its base)
//   write(etag)             writeIfUnchanged(base = etag), with the author given (an agent's change)
//   write(create)           create; `person` (the person's own New: made here, not brought in): createByPerson
//   readOut, copy           readOut, copy (where the location has them; copy for the person only)
//   exists, versions        versions
//   trash → undo            trash → restore (where the location can put back)
//   rename, mkdir           rename, mkdir
//   download                readInParts, walk (place-download.ts)
//   trashList               list(trashDir), each put back by restore
//   address                 address.ts's addressOf
//
// A change to something seen before says what it was (`expect`: its id, as listed; a move's, the bytes read too): one
// replaced or changed since is refused, never touched.
//
// An agent's change (`by` given) outside this browser goes only where the place keeps history of agents' changes
// (caps.history) and the person allowed it (`allow`), and never to a hidden file or folder (a name starting with "."):
// the same gate as the agents' own file tools (web/agents/om/file-tools.ts). The person's own changes (no `by`) go
// wherever the location is writable.
import { addressOf } from "./address";
import type { ChangeBy, FileLocation, ListAsk, LocationEntry } from "./locations";
import type { Entry, PlaceIO, TrashItem } from "./files-tree";
import { download } from "./place-download";

const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const parentOf = (p: string) => p.slice(0, Math.max(1, p.lastIndexOf("/")));
const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);
// (a name a location says is taken: its own words, or the workspace's code)
const taken = (e: unknown) => { const code = (e as { code?: unknown })?.code; return typeof code === "string" ? /^e?exists?$/i.test(code) : /exists|already|taken/i.test(String((e as Error)?.message ?? e)); };

/** A location's entry as the tree's. */
export function treeEntry(e: LocationEntry): Entry {
  return { name: nameOf(e.path), kind: e.kind === "folder" ? "dir" : "file", size: e.size, mtime: e.mtime_ms, version: e.version,
    ...(e.id !== undefined ? { id: e.id } : {}), ...(e.pinned !== undefined ? { pinned: e.pinned } : {}), ...(e.cached !== undefined ? { cached: e.cached } : {}), ...(e.pending !== undefined ? { sending: e.pending } : {}), ...(e.error !== undefined ? { error: e.error } : {}) };
}

export type PlaceIOOptions = {
  /** whose change it is: an agent's (its author, kept with the versions where the location keeps history); absent, the person's */
  by?: ChangeBy;
  /** an agent's change outside this browser: whether the person allowed it (Model settings) */
  allow?: () => boolean;
  /** the largest file written from here */
  maxBytes?: number;
};

/** Why an agent's change at `path` isn't made (null: it may be): the machine-write gate. */
export function agentWriteRefusal(loc: FileLocation, path: string, o: PlaceIOOptions): string | null {
  if (!o.by || loc.kind === "browser") return null;
  if (loc.caps?.history !== true) return `${loc.label} doesn't keep history yet (a version of a file before and after each change, credited to the agent), so files there aren't changed by agents`;
  if (!o.allow?.()) return `${loc.label}: changes outside this browser aren't allowed (the person can allow them in Model settings)`;
  if (path.split("/").some((x) => x.startsWith("."))) return `${path}: hidden files and folders (a name starting with ".") are never changed outside this browser`;
  return null;
}

/** The Files tree's place for `loc`. */
export function placeIOOf(loc: FileLocation, o: PlaceIOOptions = {}): PlaceIO {
  const gate = (path: string) => { const why = agentWriteRefusal(loc, path, o); if (why) throw new Error(`${why}. Nothing was written.`); };
  const make = (path: string, bytes: Uint8Array, person = false) => (person && !o.by && loc.createByPerson ? loc.createByPerson(path, bytes) : loc.create(path, bytes, o.by));
  const trashDir = loc.trashDir;
  const io: PlaceIO = {
    place: loc.id,
    label: loc.label,
    live: () => loc.status() === "online" || !!loc.copied?.(),
    saved: () => !!loc.copied?.(),
    ...(loc.reach ? { reach: () => loc.reach!() } : {}),
    ...(loc.recent ? { kept: async (path: string) => !!(await loc.recent!(path)) } : {}),
    writable: () => loc.writable(),
    ...(o.maxBytes ? { maxBytes: o.maxBytes } : {}),
    async list(path) {
      const l = loc.listing ? await loc.listing(path) : { entries: await loc.list(path) };
      return { entries: l.entries.filter((e) => e.path !== trashDir).map(treeEntry), ...(l.truncated ? { truncated: true } : {}) };
    },
    ...(loc.listPage ? { listPage: async (path: string, x: ListAsk) => { const l = await loc.listPage!(path, x); return "full" in l ? { ...l, entries: l.entries.filter((e) => e.path !== trashDir).map(treeEntry) } : { ...l, entries: l.entries.map(treeEntry) }; } } : {}),
    ...(loc.listWhole ? { listWhole: async (path: string, x?: { live?: boolean }) => { const l = await loc.listWhole!(path, x); return { entries: l.entries.filter((e) => e.path !== trashDir).map(treeEntry), left: l.left, links: l.links }; } } : {}),
    async read(path, x) {
      const r = await loc.read(path, x);
      return { bytes: r.bytes, etag: r.sha256 };
    },
    ...(loc.readOut ? { readOut: (path: string) => loc.readOut!(path) } : {}),
    ...(loc.readInParts && loc.walk ? { download: (path: string, folder: boolean, x) => download(loc, path, folder, x) } : {}),
    async write(path, bytes, w = {}) {
      gate(path);
      if (w.create) {
        let made: LocationEntry;
        try { made = await make(path, bytes, w.person); } catch (e) { if (taken(e)) return { conflict: true }; throw e; }
        w.queued?.();
        return { version: made.version };
      }
      // (no base given: the file as it is now is the base; not there: made)
      let base = w.etag;
      if (base === undefined) {
        try { base = (await loc.read(path)).sha256; } catch (e) {
          if (await io.exists(path)) throw e;
          await make(path, bytes); w.queued?.(); return {};
        }
      }
      const r = await loc.writeIfUnchanged(path, bytes, base, o.by);
      if ("ok" in r) { w.queued?.(); return { etag: r.sha256 }; }
      if ("conflict" in r) return { conflict: true, etag: r.current.sha256 };
      throw new Error(`${nameOf(path)} isn't there any more`);
    },
    async exists(path) {
      if (path === "/") return true;
      const [v] = await loc.versions([path]);
      return !!v && !("missing" in v);
    },
    async versions(paths) { return (await loc.versions(paths)).map((v) => ("missing" in v ? null : v.version)); },
    async mkdir(path) { gate(path); return { existed: (await loc.mkdir(path)).existed }; },
    async trash(path, expect) {
      gate(path);
      // (the bytes compared here too: a location may not check them itself)
      if (expect?.sha256 !== undefined && (await loc.read(path)).sha256 !== expect.sha256) throw new Error(`${nameOf(path)} was changed meanwhile`);
      const went = await loc.trash(path, expect);
      return async () => {
        if (!loc.restore || !loc.caps.restore) throw new Error(`${loc.label} can't put it back from here`);
        return loc.restore(went.path, went.id !== undefined ? { id: went.id } : undefined);
      };
    },
    async rename(from, to, expect) { gate(from); gate(to); return { id: (await loc.rename(from, to, expect)).id }; },
    // (the person's own copy only: an agent's is a read and a write, credited to it)
    ...(loc.copy && !o.by ? { async copy(from: string, to: string, expect?: { id?: string }) { const e = await loc.copy!(from, to, expect); return { files: 1, bytes: e.size, left: e.left }; } } : {}),
    async still(path, id) { return loc.still ? loc.still(path, id) : (await loc.list(parentOf(path))).some((e) => e.path === path && e.id === id); },
    // (asked each time: this browser's files can be kept once My files is on)
    get pin() { return loc.pin && loc.caps.pin ? (path: string, on: boolean) => loc.pin!(path, on) : undefined; },
    address: (path) => addressOf(loc, path),
    onChange: (cb) => loc.onChange(cb),
    ...(trashDir !== undefined ? {
      async trashList(): Promise<TrashItem[]> {
        const es = await loc.list(trashDir);
        const can = !!loc.restore && !!loc.caps.restore && loc.writable() && !o.by;
        return es.map((e) => ({
          name: nameOf(e.path),
          path: e.path,
          // (where it was isn't said by every location: its folder in the Trash, when that's a path)
          from: loc.trashedFrom ? loc.trashedFrom(e.path) : e.path.startsWith(trashDir + "/") && parentOf(e.path) !== trashDir ? parentOf(e.path).slice(trashDir.length) : "",
          time: e.mtime_ms,
          size: async () => (e.kind === "folder" ? "folder" : sizeText(e.size)),
          restore: can ? async () => { const back = await loc.restore!(e.path, e.id !== undefined ? { id: e.id } : undefined); return `Put back ${nameOf(e.path)}${nameOf(back.path) !== nameOf(e.path) ? ` as ${nameOf(back.path)}` : ""}`; } : null,
          ...(e.kind === "file" && loc.caps.trashRead ? { read: async () => (await loc.read(e.path)).bytes } : {}),
        }));
      },
    } : {}),
  };
  return io;
}
