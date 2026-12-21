// The Files section's locations (the left panel's Files section, with Cloud's optional verbs):
// each place files live (this browser, a machine, Cloud) is one FileLocation, registered here, and the file browser
// (browser.ts) draws each registered one as a top-level node of its Files section. "This browser" is the first
// (location-browser.ts); Cloud registers itself from web/cloud-volume/ behind CLOUD_VOLUMES; machines follow.
// Their folders open in place in the panel; a file opens where the page says (BrowserHost.openLocation: the Agents page
// shows it beside the chat); a page that doesn't say draws them without an open action.

/** One entry of a location's folder. size and mtime are required: the size step, Keep on this device and the rows'
 * times read them without a read. `version` is opaque, compared for equality only: a file replaced at the same path
 * is a new version. A location's Trash, where it has one, is listed at its `trashDir`. */
export type LocationEntry = {
  /** "/"-separated, from the location's top ("/a/b.txt") */
  path: string;
  kind: "file" | "folder";
  size: number;
  mtime_ms: number;
  version: string;
  /** kept on this device / how much of it is here (caps.pin only) */
  pinned?: boolean;
  cached?: "none" | "partial" | "all";
  /** a write on its way (uploading), waiting, or failed: shown on the row, told through onChange */
  pending?: "uploading" | "pending" | "error";
  /** what's wrong with it, in the panel's words (a Cloud file damaged or missing in Cloud): shown on the row */
  error?: string;
};

/** What writeIfUnchanged answers, never thrown: written; refused because the file changed since `baseSha` (with what's
 * there now); or refused because there's no file at that path (nothing written: a new file is `create`'s). */
export type WriteResult = { ok: true; version: string; sha256: string } | { conflict: true; current: { version: string; sha256: string } } | { missing: true };

export type LocationStatus = "online" | "offline" | "locked";

/** The optional abilities a location may have; the browser offers each only where it's true. */
export type LocationCaps = { range?: boolean; pin?: boolean; restore?: boolean };

export interface FileLocation {
  /** unique among the registered: "browser", "cloud:<vid>", "machine:<id>" */
  readonly id: string;
  /** the node's heading: "This browser", a volume's name, a machine's name */
  readonly label: string;
  readonly kind: "browser" | "machine" | "cloud";
  readonly caps: LocationCaps;
  /** Where its Trash is listed (`list(trashDir)`), if it has one: "/Trash" for this browser; Cloud's is outside the
   *  volume's own paths, so it never hides a folder of that name. */
  readonly trashDir?: string;
  /** Its place in agents' addresses (address.ts): "browser" for this browser; the Cloud place with the volume's folder as `dir`
   *  for a Cloud volume (cloud:/My files/x is the volume whose dir is "/My files"); a machine's place name. A location
   *  without one isn't reachable by address. */
  readonly place?: { name: string; dir?: string };
  writable(): boolean;
  status(): LocationStatus;
  /** Told when anything shown may have changed (its files, its status, a pending state); returns the unsubscribe. */
  onChange(cb: () => void): () => void;

  list(dir: string): Promise<LocationEntry[]>;
  read(path: string): Promise<{ bytes: Uint8Array; version: string; sha256: string }>;
  /** caps.range: bytes [start, end) of a file, without reading the rest */
  readRange?(path: string, start: number, end: number): Promise<Uint8Array>;
  /** each path's version now, or missing */
  versions(paths: string[]): Promise<({ path: string; version: string } | { path: string; missing: true })[]>;
  writeIfUnchanged(path: string, bytes: Uint8Array, baseSha: string): Promise<WriteResult>;
  /** a new file; refused if the name is taken */
  create(path: string, bytes: Uint8Array): Promise<LocationEntry>;
  rename(from: string, to: string): Promise<LocationEntry>;
  /** to the location's Trash; where it went there */
  trash(path: string): Promise<LocationEntry>;
  /** caps.restore: back from Trash */
  restore?(path: string): Promise<LocationEntry>;
  mkdir(path: string): Promise<LocationEntry>;
  /** gone for good (only what's in Trash) */
  unlink(path: string): Promise<void>;
  /** caps.pin: keep on this device, or stop */
  pin?(path: string, on: boolean): Promise<void>;
}

// (one registry per page, whichever bundle asks: the page's own and a lazy chunk (sagebrush-cloud.js, built apart, with
//  its own copy of this module) register into, and the Files section reads from, the same one)
type Registry = { registered: Map<string, FileLocation>; watchers: Set<() => void> };
const KEY = Symbol.for("sagebrush.file-locations.v1");
const G = globalThis as unknown as Record<symbol, Registry | undefined>;
const { registered, watchers } = (G[KEY] ??= { registered: new Map(), watchers: new Set() });
const tell = () => { for (const f of [...watchers]) f(); };

// (a place's key: its name and its dir, "/" and none being the same)
const placeKey = (p: { name: string; dir?: string }) => `${p.name}\u0000${p.dir && p.dir !== "/" ? p.dir.replace(/\/+$/, "") : ""}`;

/** Register a location: drawn as a node of the Files section until the returned unregister is called. An id already
 * registered is refused (a second Cloud volume of the same id is a bug, never a silent replacement), and so is a second
 * location claiming the same place (name and dir): an address must never mean two places. */
export function registerLocation(loc: FileLocation): () => void {
  if (registered.has(loc.id)) throw new Error(`A location ${loc.id} is already registered`);
  if (loc.place) {
    const k = placeKey(loc.place);
    for (const o of registered.values()) if (o.place && placeKey(o.place) === k) throw new Error(`A location for ${loc.place.name}:${loc.place.dir ?? "/"} is already registered (${o.id})`);
  }
  registered.set(loc.id, loc);
  tell();
  let done = false;
  return () => {
    if (done || registered.get(loc.id) !== loc) return;
    done = true;
    registered.delete(loc.id);
    tell();
  };
}

/** The registered locations, in the order they were registered. */
export function locations(): FileLocation[] { return [...registered.values()]; }

/** Told when a location is registered or unregistered; returns the unsubscribe. */
export function onLocations(cb: () => void): () => void {
  watchers.add(cb);
  return () => void watchers.delete(cb);
}
