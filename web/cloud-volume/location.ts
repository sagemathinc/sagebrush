// A Cloud volume as a FileLocation (web/workspace/locations.ts): the Files section's node for one volume, read through
// the CloudSource (source.ts). In slice 1 Cloud takes no writes here: drops,
// saves, removals and restores go through the sync's plan/execute engine, so this location is read-only
// (writable() is false and each write verb refuses). Registered only behind CLOUD_VOLUMES (registerCloudVolumes).
import { registerLocation, type FileLocation, type LocationEntry, type LocationStatus, type WriteResult } from "../workspace/locations";
import { CloudSourceError, CLOUD_ERROR_WORDS, type CloudEntry, type CloudSource, type CloudStatus } from "./source";

/** Where a Cloud volume's Trash is listed: outside the volume's own paths (which all start with "/"), so it never
 *  hides a folder the person named Trash. */
export const CLOUD_TRASH_DIR = "trash:";

/** What a Cloud location's write verbs say in slice 1. */
export const CLOUD_READ_ONLY = "Cloud takes changes through its sync, not here yet";

/** A Cloud location's kind (FileLocation.kind): the word as data, the only place it's written (the license fence,
 *  scripts/check-no-server-imports.mjs, lists this one line). */
export const CLOUD_KIND = "cloud";

/** Whether a volume's name can be its folder in agents' addresses: one clean folder name (not empty once trimmed, no
 *  "/", not "." or "..", no control characters). A volume named otherwise is drawn, but no address reaches it. */
export const addressableName = (name: string): boolean => typeof name === "string" && name.trim() !== "" && !name.includes("/") && name !== "." && name !== ".." && !/[\u0000-\u001f\u007f-\u009f]/.test(name);

/** A path that isn't in the volume (or not in its Trash): `read` and `readRange` throw this. */
export class CloudNotFound extends Error {
  readonly code = "not_found";
  constructor(public path: string) { super(`${path} isn't in this Cloud volume`); }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A stream's bytes, whole, or its error: never a part of the file as the whole of it. */
async function whole(s: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  const r = s.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value); n += value.length;
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// (a path as the volume has it: "/" first, no trailing "/")
const norm = (p: string) => "/" + p.split("/").filter(Boolean).join("/");

/** A Cloud entry as a location's. Its version is the generation that last changed it (a file replaced at the same
 *  path is a later one); a transfer going up is shown as uploading; an error is said in the panel's words. */
export function cloudEntry(e: CloudEntry, path = e.path): LocationEntry {
  return {
    path,
    kind: e.kind,
    size: e.size,
    mtime_ms: e.mtime_ms,
    version: String(e.version),
    pinned: e.pinned,
    cached: e.cache,
    ...(e.transfer?.dir === "up" ? { pending: "uploading" as const } : {}),
    ...(e.error ? { error: CLOUD_ERROR_WORDS[e.error] } : {}),
  };
}

const asStatus = (s: CloudStatus["state"]): LocationStatus => (s === "ok" ? "online" : s);

/** Volume `vid` of `src` as a location. Its status is read first, then kept as the source last said: a read or a
 *  listing refused as offline or locked moves it there, and HEAD moving (the feed) reads it again. */
export async function cloudLocation(src: CloudSource, vol: { vid: string; name: string }): Promise<FileLocation> {
  const { vid } = vol;
  let state: LocationStatus = asStatus((await src.status(vid)).state);
  const told = new Set<() => void>();
  const tell = () => { for (const f of [...told]) f(); };
  // (each change of status numbered: a status read answering after a newer change (a refusal, or a later read) is
  //  dropped, so a late "online" never undoes a "locked" said since)
  let said = 0;
  const setState = (s: LocationStatus) => { said++; if (s !== state) { state = s; tell(); } };
  const refresh = async () => {
    const asked = ++said;
    try { const s = asStatus((await src.status(vid)).state); if (asked === said) setState(s); } catch { /* the next call says */ }
  };
  // (a refusal that says where the volume is moves the status there; every error goes on to the caller)
  const noted = async <T>(p: Promise<T>): Promise<T> => {
    try {
      const v = await p;
      if (state !== "online") void refresh();
      return v;
    } catch (e) {
      if (e instanceof CloudSourceError && (e.code === "offline" || e.code === "locked")) setState(e.code);
      throw e;
    }
  };
  // (each file as last listed, read or versioned: offline, one that was all on this device then is read from the source
  //  at the generation seen then, so its bytes are that version's and never a later file's under an older version; the
  //  source itself refuses it if that generation isn't all here)
  const seen = new Map<string, CloudEntry>();
  const saw = (e: CloudEntry) => { seen.set(e.path, e); return e; };
  const offlineCopy = (p: string, e: unknown): CloudEntry => {
    const k = seen.get(p);
    if (e instanceof CloudSourceError && e.code === "offline" && k && k.kind === "file" && k.cache === "all") return k;
    throw e;
  };
  // (a Trash entry's path is the Trash's own, never a live path: reads and Keep refuse it)
  const inTrash = (path: string) => path.startsWith(CLOUD_TRASH_DIR);
  // (one feed subscription, while anyone listens)
  let off: (() => void) | null = null;
  const refuse = async (): Promise<never> => { throw new Error(CLOUD_READ_ONLY); };

  const loc: FileLocation = {
    id: `cloud:${vid}`,
    label: vol.name,
    kind: CLOUD_KIND,
    // (its place in agents' addresses: the Cloud place, at the volume's folder: cloud:/My files/x is this volume's /x;
    //  only for a name that is one clean folder name, else it's drawn in Files but no address reaches it)
    ...(addressableName(vol.name) ? { place: { name: CLOUD_KIND, dir: "/" + vol.name } } : {}),
    caps: { range: true, pin: true },
    trashDir: CLOUD_TRASH_DIR,
    writable: () => false,
    status: () => state,
    onChange(cb) {
      told.add(cb);
      if (!off) off = src.onHead(vid, () => { tell(); void refresh(); });
      return () => {
        told.delete(cb);
        if (!told.size && off) { off(); off = null; }
      };
    },
    async list(dir) {
      // (a path inside Trash isn't a folder of the volume: never listed as one)
      if (dir !== CLOUD_TRASH_DIR && inTrash(dir)) throw new CloudNotFound(dir);
      if (dir === CLOUD_TRASH_DIR) {
        // (Trash: each entry under the Trash's own path, named by when it went and where it was, so two of one name
        //  from different folders stay apart and neither is ever taken for a live file)
        return (await noted(src.trash(vid))).map((t) => cloudEntry(t, `${CLOUD_TRASH_DIR}${t.trashed_ms}${norm(t.from_path)}`));
      }
      return (await noted(src.list(vid, norm(dir)))).map((e) => cloudEntry(saw(e)));
    },
    async read(path) {
      if (inTrash(path)) throw new CloudNotFound(path);
      const p = norm(path);
      // (one generation for all of it: the entry and its bytes as of the same HEAD, so the version given is the
      //  version read, even when HEAD moves meanwhile)
      let e: CloudEntry | null, at: number;
      try {
        const { generation } = await noted(src.head(vid));
        e = await noted(src.stat(vid, p, generation));
        at = generation;
      } catch (err) { e = offlineCopy(p, err); at = e.version; }
      if (!e || e.kind !== "file") throw new CloudNotFound(p);
      saw(e);
      const bytes = await noted(whole(src.read(vid, p, { at })));
      return { bytes, version: String(e.version), sha256: await sha256Hex(bytes) };
    },
    async readRange(path, start, end) {
      if (inTrash(path)) throw new CloudNotFound(path);
      const p = norm(path);
      let e: CloudEntry | null;
      try { e = await noted(src.stat(vid, p)); } catch (err) { e = offlineCopy(p, err); }
      if (!e || e.kind !== "file") throw new CloudNotFound(p);
      saw(e);
      return noted(whole(src.read(vid, p, { at: e.version, start, end })));
    },
    async versions(paths) {
      const { generation } = await noted(src.head(vid));
      return Promise.all(paths.map(async (path) => {
        const e = inTrash(path) ? null : await noted(src.stat(vid, norm(path), generation));
        if (e) saw(e);
        return e ? { path, version: String(e.version) } : { path, missing: true as const };
      }));
    },
    writeIfUnchanged: refuse as (path: string, bytes: Uint8Array, baseSha: string) => Promise<WriteResult>,
    create: refuse,
    rename: refuse,
    trash: refuse,
    mkdir: refuse,
    unlink: refuse,
    async pin(path, on) {
      if (inTrash(path)) throw new Error("What's in Trash can't be kept on this device");
      await noted(src.keepOnDevice(vid, norm(path), on));
      tell();
    },
  };
  return loc;
}

/** Each of `src`'s volumes registered as a Files location (CLOUD_VOLUMES only); the returned call unregisters them.
 *  A volume whose status can't be read isn't registered (and is said through `failed`); the others still are. */
export async function registerCloudVolumes(src: CloudSource, failed: (vid: string, e: unknown) => void = () => {}): Promise<() => void> {
  const offs: (() => void)[] = [];
  for (const v of await src.volumes()) {
    try { offs.push(registerLocation(await cloudLocation(src, v))); } catch (e) { failed(v.vid, e); }
  }
  return () => { for (const off of offs.splice(0)) off(); };
}
