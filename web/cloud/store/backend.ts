// sb-store's backend interface: what the handler needs from object storage. Web APIs only (the handler and the R2
// backend run in a Cloudflare Worker; the disk backend runs under Bun).
//
// Keys are full object keys within a bucket ("vols/<volume>/repo/config"). ETags are returned bare (no quotes);
// the handler quotes them on the wire.

export interface ObjMeta {
  key: string;
  size: number;
  etag: string;
  lastModified: Date;
  contentType?: string;
}

/** A byte range: `start`..`end` inclusive (end omitted: to the end), or the last `suffix` bytes. */
export type RangeReq = { start: number; end?: number } | { suffix: number };

/** A body of known length (a stream must have one the runtime can tell: an R2 body; Bun drops Content-Length from a
 *  JS stream that takes more than one pull, so the disk backend hands bytes or a Blob). */
export type Body = ReadableStream<Uint8Array> | Uint8Array | Blob;

export interface GetResult extends ObjMeta {
  /** null when the range can't be satisfied (the handler answers 416) */
  body: Body | null;
  /** the bytes actually returned, inclusive, when a range was asked for */
  range?: { start: number; end: number };
  unsatisfiable?: boolean;
}

export interface PutOpts {
  /** the body's length in bytes (Content-Length): the backend refuses a body that isn't exactly this long */
  size: number;
  /** create only: fail (precondition) if the key exists */
  ifNoneMatch?: boolean;
  /** replace only the object with this ETag: fail (precondition) if it is absent or different */
  ifMatch?: string;
  contentType?: string;
  /** the payload's SHA-256 (hex) as the client signed it: the backend refuses a body that doesn't hash to it */
  sha256?: string;
}

export type PutResult =
  | { ok: true; etag: string; size: number; prevSize: number | null }
  | { ok: false; reason: "precondition" };

export interface ListOpts {
  prefix: string;
  delimiter?: string;
  max: number;
  startAfter?: string;
  /** an opaque token from a previous page's `cursor` */
  cursor?: string;
}

export interface ListResult {
  objects: ObjMeta[];
  prefixes: string[];
  truncated: boolean;
  cursor?: string;
}

export interface Backend {
  head(bucket: string, key: string): Promise<ObjMeta | null>;
  get(bucket: string, key: string, range?: RangeReq): Promise<GetResult | null>;
  put(bucket: string, key: string, body: ReadableStream<Uint8Array> | Uint8Array | null, opts: PutOpts): Promise<PutResult>;
  /** the deleted object's size, or null if there was none (`size`: the object is there and this large, as just looked at) */
  delete(bucket: string, key: string, size?: number): Promise<number | null>;
  list(bucket: string, opts: ListOpts): Promise<ListResult>;
  /** whether this store serves the bucket (a backend that serves any valid name leaves this out) */
  hasBucket?(bucket: string): boolean;
}

/** Thrown by a backend for a body that isn't what the client declared (length or SHA-256): the handler answers 400. */
export class BadBody extends Error {
  // (written out: the site's Worker imports this file, and Node, which runs its suites, takes no parameter properties)
  code: string;
  constructor(code: string, msg: string) { super(msg); this.code = code; }
}

/** Resolve a range against an object's size: null if unsatisfiable. */
export function resolveRange(r: RangeReq, size: number): { start: number; end: number } | null {
  if ("suffix" in r) {
    if (r.suffix <= 0 || size === 0) return null;
    return { start: Math.max(0, size - r.suffix), end: size - 1 };
  }
  if (r.start >= size) return null;
  return { start: r.start, end: Math.min(r.end ?? size - 1, size - 1) };
}

/**
 * ListObjectsV2's paging and delimiter grouping over a sorted list of keys (for backends that can enumerate a
 * prefix themselves, like the disk). `keys` must be sorted and all start with opts.prefix. Returns the page's keys
 * (to fetch metadata for), its common prefixes, and the continuation cursor.
 */
export function pageKeys(keys: string[], opts: ListOpts): { keys: string[]; prefixes: string[]; truncated: boolean; cursor?: string } {
  let after = opts.startAfter ?? "";
  let skipPrefix: string | undefined;
  if (opts.cursor) {
    try {
      const c = JSON.parse(new TextDecoder().decode(b64uDecode(opts.cursor)));
      if (typeof c.a === "string" && utf8Cmp(c.a, after) > 0) after = c.a;
      if (typeof c.p === "string") skipPrefix = c.p;
    } catch { /* a bad cursor lists from the start */ }
  }
  const out: string[] = [], prefixes: string[] = [];
  let last: { a: string; p?: string } | undefined;
  for (const k of keys) {
    if (utf8Cmp(k, after) <= 0) continue;
    if (skipPrefix && k.startsWith(skipPrefix)) continue;
    let cp: string | undefined;
    if (opts.delimiter) {
      const i = k.indexOf(opts.delimiter, opts.prefix.length);
      if (i >= 0) cp = k.slice(0, i + opts.delimiter.length);
    }
    if (cp && prefixes[prefixes.length - 1] === cp) continue;
    if (out.length + prefixes.length >= opts.max) {
      return { keys: out, prefixes, truncated: true, cursor: b64uEncode(new TextEncoder().encode(JSON.stringify(last))) };
    }
    if (cp) { prefixes.push(cp); last = { a: k, p: cp }; skipPrefix = cp; } else { out.push(k); last = { a: k }; }
  }
  return { keys: out, prefixes, truncated: false };
}

/** Keys in S3's order: by their UTF-8 bytes (not JavaScript's UTF-16 code units, which differ outside the BMP). */
export function utf8Cmp(a: string, b: string): number {
  const x = te.encode(a), y = te.encode(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}
const te = new TextEncoder();

// ---------- small encoding helpers (shared) ----------

export function b64uEncode(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uDecode(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("not base64url");
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export function hex(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (const x of u) s += x.toString(16).padStart(2, "0");
  return s;
}

// ---------- text in the store's XML ----------
export const xmlEsc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
export const xmlUnesc = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, e) => {
  if (e[0] !== "#") return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as any)[e];
  const cp = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  if (!(cp >= 0 && cp <= 0x10ffff) || (cp >= 0xd800 && cp <= 0xdfff)) throw new BadBody("MalformedXML", "a character reference outside Unicode");
  return String.fromCodePoint(cp);
});
