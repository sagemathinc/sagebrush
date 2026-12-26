// A file of a place saved to this device, or a folder of it as a .zip (Files' Download): read in parts and kept as Blobs,
// so a large one isn't in this page's memory whole, within bounds. The .zip is made here, its files as they are (STOREd:
// quick, and most large files don't shrink).
import type { FileLocation, LeftOut } from "./locations";
import { crc32Final, crc32Init, crc32Update } from "./export/crc32";
import { unsafeMember } from "./export/names";

/** what one download may be, however its folders are: a .zip without the 64-bit records holds 4 GB and 65,535 entries */
export const DOWNLOAD_MAX = { files: 20_000, folders: 20_000, bytes: 2 * 2 ** 30 };
/** parts are held until there's this much, then given to a Blob, which the browser keeps where it likes */
const HOLD = 4 << 20;

export type Moved = { done: number; total: number; bytes: number; size: number };
export type Download = { name: string; data: Blob; left: LeftOut };
type Options = { signal?: AbortSignal; moved?: (m: Moved) => void };
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;

// ---- what a folder's .zip is without: one entry that can't be had never ends the others, and is always said
const FIRST = 3;
export const nothingLeft = (): LeftOut => ({ links: 0, others: 0, first: [] });
export function leaveOut(l: LeftOut, path: string, why: string) { l.others++; if (l.first.length < FIRST) l.first.push({ path, why }); }
/** Why one file or folder of many is left out for `e`; null: that's no fault of this one (stopped, the host away, too
 *  much in all), and ends the download. */
export function whyLeft(e: unknown): string | null {
  switch (codeOf(e)) {
    case undefined: case "stopped": case "offline": case "too_large": return null;
    case "not_saved": return "not in the saved copy";
    case "not_found": return "gone meanwhile";
    case "conflict": case "is_a_folder": case "not_a_folder": return "changed meanwhile";
    default: return "can't be read";
  }
}
/** "a/no.txt (can't be read), 4 more and 2 links"; "" when nothing was left out. */
export function leftWords(l: LeftOut): string {
  const more = l.others - l.first.length;
  const all = [...l.first.map((x) => `${x.path} (${x.why})`), ...(more ? [`${more.toLocaleString("en")} more`] : []), ...(l.links ? [`${l.links.toLocaleString("en")} ${l.links === 1 ? "link" : "links"}`] : [])];
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

class Kept {
  readonly blobs: Blob[] = [];
  size = 0;
  crc = crc32Init();
  private held: Uint8Array[] = [];
  private n = 0;
  add(b: Uint8Array) { this.crc = crc32Update(this.crc, b); this.held.push(b); this.n += b.length; this.size += b.length; if (this.n >= HOLD) this.flush(); }
  flush() { if (this.n) this.blobs.push(new Blob(this.held as BlobPart[])); this.held = []; this.n = 0; return this; }
}
const tooLarge = () => Object.assign(new Error(`more than ${DOWNLOAD_MAX.bytes / 2 ** 30} GB, too large to download here`), { code: "too_large" });

<<<<<<< HEAD
async function file(loc: FileLocation, path: string, o: { signal?: AbortSignal; saved?: boolean; part?: (n: number, size: number) => void }): Promise<Kept> {
||||||| 7e6bfe98db0
async function file(loc: FileLocation, path: string, o: { signal?: AbortSignal; part?: (n: number, size: number) => void }): Promise<Kept> {
=======
async function file(loc: Pick<FileLocation, "readInParts">, path: string, o: { signal?: AbortSignal; part?: (n: number, size: number) => void }): Promise<Kept> {
>>>>>>> refs/f2sim/keysafter-now2
  const k = new Kept();
  await loc.readInParts!(path, (b, size) => { if (size > DOWNLOAD_MAX.bytes) throw tooLarge(); k.add(b); o.part?.(b.length, size); }, { signal: o.signal, saved: o.saved });
  return k.flush();
}

/** `path` of `loc`, read to be saved: a folder as a .zip. Rejects when stopped (`signal`), too large, or not read. */
export async function download(loc: Pick<FileLocation, "label" | "readInParts" | "walk">, path: string, folder: boolean, o: Options = {}): Promise<Download> {
  if (!folder) {
    let bytes = 0;
    const k = await file(loc, path, { signal: o.signal, part: (n, size) => o.moved?.({ done: 0, total: 1, bytes: (bytes += n), size }) });
    return { name: nameOf(path), data: new Blob(k.blobs, { type: "application/octet-stream" }), left: nothingLeft() };
  }
  const w = await loc.walk!(path, DOWNLOAD_MAX, { signal: o.signal, found: (n) => o.moved?.({ done: 0, total: n, bytes: 0, size: 0 }) });
  const top = nameOf(path) || loc.label.replace(/\//g, "_"), zip = new Zip(), base = path === "/" ? 0 : path.length;
  const left = w.left, inside = (p: string) => p.slice(base + 1);
  for (const x of left.first) x.path = inside(x.path);
  let bytes = 0, done = 0, failed: unknown;
  const said = () => o.moved?.({ done, total: w.files.length, bytes, size: Math.max(w.bytes, bytes) });
  zip.add(`${top}/`, 0, null);
  for (const d of w.folders) zip.add(`${top}${d.slice(base)}/`, 0, null);
  for (const f of w.files) {
    const had = bytes;
    try {
      const k = await file(loc, f.path, { signal: o.signal, saved: w.saved, part: (n) => { bytes += n; if (bytes > DOWNLOAD_MAX.bytes) throw tooLarge(); said(); } });
      zip.add(`${top}${f.path.slice(base)}`, f.mtime_ms, k);
      done++;
    } catch (e) {
      const why = whyLeft(e);
      if (why === null) throw e;
      failed = e;
      bytes = had;
      leaveOut(left, inside(f.path), why);
    }
    said();
  }
  // (none of them could be read: no .zip of nothing)
  if (w.files.length && !done) throw failed;
  return { name: `${top}.zip`, data: zip.end(), left };
}

/** A .zip of files as they are: local headers with their sizes, then the central directory. */
class Zip {
  private parts: BlobPart[] = [];
  private central: Uint8Array[] = [];
  private at = 0;
  private names = new Set<string>();
  /** each folder's name here, by its own: what's in it goes there, whatever that had to be changed to */
  private folders = new Map<string, string>();
  /** (a name this device could take for something else (a \\ in it, a device's) is changed, each still its own; a folder
   *  is added before what's in it) */
  private name(n: string): string {
    const folder = n.endsWith("/"), p = folder ? n.slice(0, -1) : n, at = p.lastIndexOf("/");
    const y = p.slice(at + 1).replace(/[\\:<>"|?*\x00-\x1f\x7f]/g, "_").replace(/[. ]$/, "_");
    const b = (at < 0 ? "" : `${this.folders.get(p.slice(0, at))!}/`) + (unsafeMember(y, false) ? `_${y}` : y);
    let s = b;
    for (let i = 2; this.names.has(s); i++) s = `${b} (${i})`;
    this.names.add(s);
    if (folder) this.folders.set(p, s);
    return folder ? `${s}/` : s;
  }
  add(path: string, mtime: number, k: Kept | null) {
    const name = new TextEncoder().encode(this.name(path)), d = new Date(mtime), y = d.getFullYear();
    const time = y >= 1980 && y < 2108 ? (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1) : 0;
    const date = y >= 1980 && y < 2108 ? ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() : 0x21;
    const crc = k ? crc32Final(k.crc) : 0, size = k?.size ?? 0;
    // (both records have these fields, one after another: version, flags (UTF-8 names), STORE, time, date, crc, sizes)
    const fields = (v: DataView, at: number) => { v.setUint16(at, 20, true); v.setUint16(at + 2, 0x800, true); v.setUint16(at + 6, time, true); v.setUint16(at + 8, date, true); v.setUint32(at + 10, crc, true); v.setUint32(at + 14, size, true); v.setUint32(at + 18, size, true); v.setUint16(at + 22, name.length, true); };
    const local = new Uint8Array(30 + name.length), l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true); fields(l, 4); local.set(name, 30);
    const entry = new Uint8Array(46 + name.length), c = new DataView(entry.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); fields(c, 6); c.setUint32(38, k ? 0 : 0x10, true); c.setUint32(42, this.at, true); entry.set(name, 46);
    this.parts.push(local, ...(k?.blobs ?? []));
    this.central.push(entry);
    this.at += local.length + size;
  }
  end(): Blob {
    const size = this.central.reduce((a, b) => a + b.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, this.central.length, true); v.setUint16(10, this.central.length, true); v.setUint32(12, size, true); v.setUint32(16, this.at, true);
    return new Blob([...this.parts, ...(this.central as BlobPart[]), end], { type: "application/zip" });
  }
}

/** Handed to the browser as a download. */
export function saveBlob(d: { name: string; data: Blob }) {
  const url = URL.createObjectURL(d.data);
  const a = Object.assign(document.createElement("a"), { href: url, download: d.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
