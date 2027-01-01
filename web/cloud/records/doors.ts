// The second copy's programs and the stores they work on, over S3 (../portable/r2-s3.ts): each gets only the calls its key
// may make (copier.ts, counting.ts, putback.ts say which).  The provider's key is what really holds it to them.
//
// `hide` is S3's delete by name.  In a bucket that keeps versions it puts a marker on top and every byte stays; in one that
// doesn't, it deletes.  So each night the copier first asks whether this bucket keeps versions (`keepsVersions`: tried, on a
// name of its own), and a door that hasn't just heard yes hides nothing.

import { PortableS3Bucket, type S3Config } from "../portable/r2-s3.ts";
import type { Copy, Nights } from "./copier.ts";
import type { Shelf } from "./counting.ts";
import { listed, type Bucket } from "./files.ts";
import { NightError, type Store } from "./night.ts";
import type { Files } from "./putback.ts";

const bytesOf = async (b: Bucket, name: string, most: number): Promise<Uint8Array | null> => {
  const f = (await b.get(name)) as { size: number; body?: { cancel(): Promise<void> }; arrayBuffer(): Promise<ArrayBuffer> } | null;
  if (!f) return null;
  if (f.size > most) { await f.body?.cancel(); throw new NightError(`${name} is larger than it may be`); }
  return new Uint8Array(await f.arrayBuffer());
};
type Seen = { key: string; size: number; etag: string; uploaded: Date };
async function* namesOf(b: Bucket, prefix: string): AsyncGenerator<{ name: string; size: number; at: Date }> {
  for await (const f of listed(b, prefix)) yield { name: f.key, size: f.size, at: (f as Seen).uploaded };
}
const all = async (b: Bucket, prefix: string) => { const out: string[] = []; for await (const f of listed(b, prefix)) out.push(f.key); return out; };

/** The site's own buckets, and its nights, for the copier: only read */
export const siteBucket = (c: S3Config): Bucket => { const b = new PortableS3Bucket(c); return { list: (o) => b.list(o), get: (k) => b.get(k) }; };
export const siteNights = (c: S3Config): Nights => { const b = siteBucket(c); return { names: (p) => all(b, p), get: (n, most) => bytesOf(b, n, most) }; };

/** The copy, for the copier */
export function copyDoor(c: S3Config, mayHide: boolean): Copy {
  const b = new PortableS3Bucket(c);
  let sure = false;
  return {
    names: (p) => namesOf(b, p),
    // (a lost answer is asked again by the next run: the same bytes under the same name, and the store keeps both)
    add: async (n, bytes) => void (await b.put(n, bytes, { httpMetadata: { contentType: "application/octet-stream" } })),
    hide: async (n) => { if (!mayHide) throw new NightError("nothing may be hidden here"); if (!sure) throw new NightError("it isn't known that this bucket keeps versions: hiding could delete, so nothing is hidden"); await b.delete(n); },
    keeps: async () => { sure = false; return (sure = await keepsVersions(c)); },
  };
}
/** Whether the bucket keeps what is under a name when it is written again: two more are
 * written, and both must be there beside those of before (which a bucket that stopped keeping them still has).  (Asked with the right to list: S3's ListObjectVersions) */
export async function keepsVersions(c: S3Config): Promise<boolean> {
  const b = new PortableS3Bucket(c), name = "try/versions";
  const before = (await b.versions(name)).length;
  for (const t of ["one", "two"]) await b.put(name, t);
  return (await b.versions(name)).length === before + 2;
}
/** The records' bucket, for the counting program */
export function shelfDoor(c: S3Config): Shelf {
  const b = new PortableS3Bucket(c);
  return {
    names: (p) => namesOf(b, p), get: (n, most) => bytesOf(b, n, most),
    async remove(n) {
      const vs = await b.versions(n);
      // (every name there is written once: two versions, or a marker, are somebody else's doing, and a person looks)
      if (vs.length !== 1 || vs[0].marker) throw new NightError(`${n} has ${vs.length} versions: a person must look`);
      await b.deleteVersion(n, vs[0].id);
    },
  };
}
/** Both, for a restore: only read */
export const filesDoor = (c: S3Config): Files => { const b = siteBucket(c); return { names: (p) => namesOf(b, p), get: (n, most) => bytesOf(b, n, most) }; };
export function recordsDoor(c: S3Config): Store {
  const b = siteBucket(c);
  return {
    add: async () => { throw new NightError("a restore writes nothing into the copy"); },
    get: (n, most) => bytesOf(b, n, most), names: (p) => all(b, p),
    uploaded: async (n) => { for await (const f of namesOf(b, n)) if (f.name === n) return f.at; throw new NightError(`${n} isn't there`); },
  };
}
