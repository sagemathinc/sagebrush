// A file of a place saved to this device, or a folder of it as a .zip (Files' Download): read in parts and kept as Blobs,
// so a large one isn't in this page's memory whole, within bounds. The .zip is made here, its files as they are (STOREd:
// quick, and most large files don't shrink).
import type { FileLocation } from "./locations";
import { crc32Final, crc32Init, crc32Update } from "./export/crc32";
import { unsafeMember } from "./export/names";

/** what one download may be: a .zip without the 64-bit records holds 4 GB and 65,535 entries */
export const DOWNLOAD_MAX = { files: 20_000, bytes: 2 * 2 ** 30 };
/** parts are held until there's this much, then given to a Blob, which the browser keeps where it likes */
const HOLD = 4 << 20;

export type Moved = { done: number; total: number; bytes: number; size: number };
export type Download = { name: string; blob: Blob; /** what couldn't be read, or is a link */ left: number };
type Options = { signal?: AbortSignal; moved?: (m: Moved) => void };
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;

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

async function file(loc: FileLocation, path: string, o: { signal?: AbortSignal; part?: (n: number, size: number) => void }): Promise<Kept> {
  const k = new Kept();
  await loc.readInParts!(path, (b, size) => { if (size > DOWNLOAD_MAX.bytes) throw tooLarge(); k.add(b); o.part?.(b.length, size); }, { signal: o.signal });
  return k.flush();
}

/** `path` of `loc`, read to be saved: a folder as a .zip. Rejects when stopped (`signal`), too large, or not read. */
export async function download(loc: FileLocation, path: string, folder: boolean, o: Options = {}): Promise<Download> {
  if (!folder) {
    let bytes = 0;
    const k = await file(loc, path, { signal: o.signal, part: (n, size) => o.moved?.({ done: 0, total: 1, bytes: (bytes += n), size }) });
    return { name: nameOf(path), blob: new Blob(k.blobs, { type: "application/octet-stream" }), left: 0 };
  }
  const w = await loc.walk!(path, DOWNLOAD_MAX, { signal: o.signal, found: (n) => o.moved?.({ done: 0, total: n, bytes: 0, size: 0 }) });
  const top = nameOf(path) || loc.label, zip = new Zip(), base = path === "/" ? 0 : path.length;
  let left = w.left, bytes = 0, done = 0;
  const said = () => o.moved?.({ done, total: w.files.length, bytes, size: Math.max(w.bytes, bytes) });
  zip.add(`${top}/`, 0, null);
  for (const d of w.folders) zip.add(`${top}${d.slice(base)}/`, 0, null);
  for (const f of w.files) {
    const had = bytes;
    try {
      const k = await file(loc, f.path, { signal: o.signal, part: (n) => { bytes += n; if (bytes > DOWNLOAD_MAX.bytes) throw tooLarge(); said(); } });
      zip.add(`${top}${f.path.slice(base)}`, f.mtime_ms, k);
      done++;
    } catch (e) {
      // (one that can't be read, or is gone since, or is written to all the time: the rest without it)
      if (!["denied", "refused", "not_found", "conflict"].includes(codeOf(e) ?? "")) throw e;
      bytes = had;
      left++;
    }
    said();
  }
  return { name: `${top}.zip`, blob: zip.end(), left };
}

/** A .zip of files as they are: local headers with their sizes, then the central directory. */
class Zip {
  private parts: BlobPart[] = [];
  private central: Uint8Array[] = [];
  private at = 0;
  private names = new Set<string>();
  /** (a name this device could take for something else (a \\ in it, a device's) is changed, each still its own) */
  private name(n: string): string {
    const folder = n.endsWith("/");
    let s = n.replace(/\/$/, "").split("/").map((x) => {
      const y = x.replace(/[\\:<>"|?*\x00-\x1f\x7f]/g, "_").replace(/[. ]$/, "_");
      return unsafeMember(y, false) ? `_${y}` : y;
    }).join("/");
    for (let i = 2, b = s; this.names.has(s); i++) s = `${b} (${i})`;
    this.names.add(s);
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
export function saveBlob(d: { name: string; blob: Blob }) {
  const url = URL.createObjectURL(d.blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: d.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
