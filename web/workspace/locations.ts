// The Files section's locations (the left panel's Files section, with Cloud's optional verbs):
// each place files live (this browser, a machine, Cloud) is one FileLocation, registered here, and the file browser
// (browser.ts) draws each registered one as a top-level node of its Files section. "This browser" is the first
// (location-browser.ts); Cloud registers itself from web/cloud-volume/ behind CLOUD_VOLUMES; machines follow.
// Their folders open in place in the panel; a file opens where the page says (BrowserHost.openLocation: the Agents page
// shows it beside the chat); a page that doesn't say draws them without an open action.
import type { FolderExpect } from "./folder-expect";
import type { Author } from "./author";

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
  /** which file or folder it is, where the location can say: the same while it's edited or renamed, another for one
   *  made again at its path (and, in the Trash, for each time it went there). Opaque, compared for equality only, and
   *  given back as an `expect` (below) */
  id?: string;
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
/** `late` (S6): written, but the history it keeps of an agent's change missed a part of it (said to the agent). */
export type WriteResult = { ok: true; version: string; sha256: string; late?: string } | { conflict: true; current: { version: string; sha256: string } } | { missing: true };
/** Who a change is by (S6), given by the page for an agent's change: where the location keeps history (caps.history),
 *  the versions it keeps around the change say so. */
export type ChangeBy = { author: Author };

/** What isn't in a download of a folder: how many links, how many others, and the first of those others, each with why. */
export type LeftOut = { links: number; others: number; first: { path: string; why: string }[] };
/** A folder's files and folders (each before what's in it), and what was left out. */
export type FolderWalk = { files: { path: string; size: number; mtime_ms: number }[]; folders: string[]; bytes: number; left: LeftOut; /** whether that's a saved copy of it (its files are to be read from there too), where the place may have one */ saved?: boolean };

export type LocationStatus = "online" | "offline" | "locked";

/** The optional abilities a location may have; the browser offers each only where it's true. history: it keeps a
 *  version of a file before and after each change an agent makes, credited to the agent (an agent's write outside this
 *  browser is refused where it doesn't: no agent write without history). */
/** trashRead: a file in its Trash can be read where the Trash lists it. */
export type LocationCaps = { range?: boolean; pin?: boolean; restore?: boolean; history?: boolean; trashRead?: boolean };
/** What a change is meant for, when the caller saw it before: the entry of this `id`, holding these bytes (`sha256`,
 *  a file's, as `read` gives it). A location that keeps ids refuses (throws, nothing changed) when another file is at
 *  the path now, or its bytes are others. */
export type Expect = { id?: string; sha256?: string; folder?: FolderExpect };

/** `limit` entries of a folder from `offset` on, in the tree's order; `hidden`: dot files counted too; `find`: names to be placed. */
export type ListAsk = { offset: number; limit: number; hidden: boolean; find?: string[] };
/** `total` in all, in the same order for every page of one `version`; `found`: where the names in `find` are. `full`: all at once. */
export type ListedPage = { entries: LocationEntry[]; offset: number; total: number; version: string; found?: Record<string, number> } | { full: true; entries: LocationEntry[]; truncated?: boolean };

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
  /** The folder a thing listed there was in, where its path there has more in it than that. */
  trashedFrom?(path: string): string;
  /** Its place in agents' addresses (address.ts): "browser" for this browser; the Cloud place with the volume's folder as `dir`
   *  for a Cloud volume (cloud:/My files/x is the volume whose dir is "/My files"); a machine's place name. A location
   *  without one, with a dir that isn't a clean absolute path, or sharing its place with another, isn't reachable by
   *  address (it's still drawn in Files). */
  readonly place?: { name: string; dir?: string };
  /** Its top is its place's home folder (a machine's): "/x" here is the address "place:~/x". That folder's own path there,
   *  as the place last said it, then, where that is or goes through a link, its real one; none while it hasn't. A location
   *  without it: its paths are the place's own. */
  homes?(): readonly string[];
  /** …asked for where it isn't known yet; none: the place can't say now. Never throws. */
  homesSoon?(): Promise<readonly string[]>;
  writable(): boolean;
  /** Whether another account was signed in here since this page opened it, so that nothing is written there from it, nor
   *  kept for it (this browser's files). */
  others?(): boolean;
  status(): LocationStatus;
  /** The person asks for something of it (a file pressed, Reload): connected now if it isn't, also where the page no
   *  longer tries by itself. Whether it is. */
  reach?(): Promise<boolean>;
  /** its files come from a saved copy now, the place itself being out of reach (a host's folder saved in Cloud): when it
   *  was saved. Read only; `status` stays "offline". Of `path`: whether what was read of it last came from there */
  copied?(path?: string): { time: number } | null;
  /** …and why the one that's offered now isn't: it's "older" than one seen here before, or "unsaid" whose it is, since an older
   *  host wrote it, or its key "waits" to be sealed again since a browser was removed; or this browser is "barred", as it isn't one of the account's
   *  devices. Nothing is read from it. */
  notShown?(): false | "older" | "unsaid" | "waits" | "barred";
  /** …the "older" one: which, when it was saved, and when the newest one was that's known of here (ms; each where it's known) */
  older?(): { snapshot: string; time?: number; seen?: number; unsaid?: true } | null;
  /** …read all the same, that one alone, as the person said so; false: it isn't the one that's offered any more */
  openOlder?(snapshot: string): Promise<boolean>;
  /** Told when anything shown may have changed (its files, its status, a pending state); returns the unsubscribe.
   *  `path`: the file that's open, for a place that tells only of folders it has been asked about. */
  onChange(cb: () => void, path?: string): () => void;

  /** Include the entry at `wanted` (a full location path) even when the folder listing is cut short. */
  list(dir: string, wanted?: string): Promise<LocationEntry[]>;
  /** `list`, with whether it was cut short: more is in the folder than `entries` (absent: `list` is always whole). */
  listing?(dir: string, wanted?: string): Promise<{ entries: LocationEntry[]; truncated?: boolean }>;
  /** `listing`, or a page of it where it would be cut short, for the Files tree (files-tree.ts, PlaceIO.listPage). */
  listPage?(dir: string, o: ListAsk): Promise<ListedPage>;
  /** Every entry of the folder, or refused in words: never a part of it (absent: `list` is always whole). `live`: as the
   *  place has it now, never its saved copy's. `left`: how many links aren't among them, as they can't be followed. */
  listWhole?(dir: string, o?: { live?: boolean }): Promise<{ entries: LocationEntry[]; left: number; links?: Map<string, string> }>;
  /** `max`: a larger file is refused by its size ("too_large"), the rest of it not read; `signal`: nothing more is read.
   *  `live`: never fall back to a saved copy. `copied`: the bytes are its saved copy's, not the place's own. */
  read(path: string, o?: { max?: number; signal?: AbortSignal; live?: boolean }): Promise<{ bytes: Uint8Array; version: string; sha256: string; copied?: true }>;
  /** the file as this browser last read or wrote it there, kept here (file-cache.ts): shown at once, then compared with
   *  versions(); null: not kept. Never what the place has now. */
  recent?(path: string): Promise<{ bytes: Uint8Array; version: string; sha256: string } | null>;
  /** caps.range: bytes [start, end) of a file, without reading the rest */
  readRange?(path: string, start: number, end: number): Promise<Uint8Array>;
  /** a file of any size for a download: its bytes in order, a part at a time, with the size of the whole; rejects if it
   *  changed meanwhile. `saved`: from the place's saved copy (true), or from the place itself, however long it's away
   *  (false); else from whichever is there now */
  readInParts?(path: string, part: (bytes: Uint8Array, size: number) => void, o?: { signal?: AbortSignal; saved?: boolean }): Promise<void>;
  /** what's in a folder, all the way down, for a download (hidden files too, links not); rejects past `max` */
  walk?(dir: string, max: { files: number; folders: number; bytes: number }, o?: { signal?: AbortSignal; found?: (files: number) => void }): Promise<FolderWalk>;
  /** each path's version now, or missing */
  versions(paths: string[]): Promise<({ path: string; version: string } | { path: string; missing: true })[]>;
  /** `file` (where `fileOf` is): only that file, never another at its path now, with the same bytes even: `conflict` */
  writeIfUnchanged(path: string, bytes: Uint8Array, baseSha: string, by?: ChangeBy, file?: string): Promise<WriteResult>;
  /** Which file a version is of, whatever its path, where the place knows its files by that (undefined: not of this one)… */
  fileOf?(version: string): string | undefined;
  /** …and the path that file has now; null: it's gone, or in the Trash. */
  where?(file: string): Promise<string | null>;
  /** The file as another place keeps it, where that isn't what `read` gives (this browser's notebooks and boards: their
   *  .ipynb and .board.json, pictures in them; `missing`: how many couldn't be); absent, `read`'s bytes are the file's. */
  readOut?(path: string): Promise<{ bytes: Uint8Array; missing: number }>;
  /** a new file; refused if the name is taken */
  create(path: string, bytes: Uint8Array, by?: ChangeBy): Promise<LocationEntry>;
  /** create, made by the person in this site's own UI (the Files tree's New): where the location keeps who made a file
   *  (this browser: provenance "person", design/capabilities.md §6); absent, the tree uses create */
  createByPerson?(path: string, bytes: Uint8Array): Promise<LocationEntry>;
  rename(from: string, to: string, expect?: Expect): Promise<LocationEntry>;
  /** a copy of a file at a path that's free, by the location's own means (what the file is, who made it and the
   *  pictures it names kept); `left`: how many of its pictures couldn't be copied. Absent: read and create */
  copy?(from: string, to: string, expect?: Expect): Promise<LocationEntry & { left?: number }>;
  /** whether what's at `path` is still the entry of this `id` (absent: its folder is listed, and the ids compared) */
  still?(path: string, id: string): Promise<boolean>;
  /** to the location's Trash; where it went there */
  trash(path: string, expect?: Expect): Promise<LocationEntry>;
  /** caps.restore: back from Trash */
  restore?(path: string, expect?: Expect): Promise<LocationEntry>;
  /** `existed`: it was there already, where the place says so */
  mkdir(path: string): Promise<LocationEntry & { existed?: boolean }>;
  /** gone for good (only what's in Trash) */
  unlink(path: string): Promise<void>;
  /** caps.pin: keep on this device, or stop */
  pin?(path: string, on: boolean): Promise<void>;
}

/** Whether a place's refusal says that the file isn't there: each kind of place has a word of its own for it. */
export const isGone = (e: unknown) => ["missing", "not_found", "not_a_folder"].includes((e as { code?: string } | null)?.code ?? "");

// (one registry per page, whichever bundle asks: the page's own and a lazy chunk (sagebrush-cloud.js, built apart, with
//  its own copy of this module) register into, and the Files section reads from, the same one)
type Registry = { registered: Map<string, FileLocation>; watchers: Set<() => void> };
const KEY = Symbol.for("sagebrush.file-locations.v1");
const G = globalThis as unknown as Record<symbol, Registry | undefined>;
const { registered, watchers } = (G[KEY] ??= { registered: new Map(), watchers: new Set() });
const tell = () => { for (const f of [...watchers]) f(); };

/** Register a location: drawn as a node of the Files section until the returned unregister is called. An id already
 * registered is refused (a second Cloud volume of the same id is a bug, never a silent replacement). Two locations
 * claiming one place (name and folder) are both registered and drawn; neither is reachable by address while both are
 * (address.ts says so), so an address never means two places. */
export function registerLocation(loc: FileLocation): () => void {
  if (registered.has(loc.id)) throw new Error(`A location ${loc.id} is already registered`);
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
