// The R2 bucket API as the server code uses it, for the portable backends
// (r2-s3.ts for any S3-compatible service, r2-disk.ts for development):
// put (with sha256 verification and HTTP metadata), get (whole, a range, or
// conditional), head, delete (one key or many) and list (prefix, limit,
// cursor, startAfter, delimiter).  Multipart uploads are not used by the
// server code and not provided.

export interface R2Range {
  offset?: number;
  length?: number;
  suffix?: number;
}

export interface R2Conditional {
  etagMatches?: string;
  etagDoesNotMatch?: string;
  uploadedBefore?: Date;
  uploadedAfter?: Date;
}

export interface R2HttpMetadata {
  contentType?: string;
  contentLanguage?: string;
  contentDisposition?: string;
  contentEncoding?: string;
  cacheControl?: string;
}

export interface R2PutOptions {
  sha256?: string;
  md5?: string;
  httpMetadata?: R2HttpMetadata;
  customMetadata?: Record<string, string>;
  onlyIf?: R2Conditional;
}

export interface R2GetOptions {
  range?: R2Range;
  onlyIf?: R2Conditional;
}

export interface R2ListOptions {
  prefix?: string;
  limit?: number;
  cursor?: string;
  startAfter?: string;
  delimiter?: string;
}

export class PortableR2Object {
  constructor(
    readonly key: string,
    readonly size: number,
    readonly etag: string,
    readonly uploaded: Date,
    readonly httpMetadata: R2HttpMetadata,
    readonly customMetadata: Record<string, string>,
    readonly range?: { offset: number; length: number },
    /** the SHA-256 the put was given and its bytes were checked against, hex; none: it was given none */
    readonly sha256?: string,
  ) {}
  /** As R2's: the SHA-256 only where the put was given one. (Not of a listed object on an S3 store: r2-s3.ts) */
  get checksums(): { sha256?: ArrayBuffer } {
    return this.sha256 === undefined ? {} : { sha256: new Uint8Array(this.sha256.match(/../g)!.map((x) => parseInt(x, 16))).buffer };
  }
  get httpEtag(): string {
    return `"${this.etag}"`;
  }
  writeHttpMetadata(headers: Headers): void {
    const m = this.httpMetadata;
    if (m.contentType) headers.set("content-type", m.contentType);
    if (m.contentLanguage) headers.set("content-language", m.contentLanguage);
    if (m.contentDisposition) headers.set("content-disposition", m.contentDisposition);
    if (m.contentEncoding) headers.set("content-encoding", m.contentEncoding);
    if (m.cacheControl) headers.set("cache-control", m.cacheControl);
  }
}

export class PortableR2ObjectBody extends PortableR2Object {
  private used = false;
  constructor(
    base: PortableR2Object,
    private readonly stream: ReadableStream<Uint8Array>,
  ) {
    super(base.key, base.size, base.etag, base.uploaded, base.httpMetadata, base.customMetadata, base.range, base.sha256);
  }
  get body(): ReadableStream<Uint8Array> {
    return this.stream;
  }
  get bodyUsed(): boolean {
    return this.used;
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    this.used = true;
    return new Response(this.stream).arrayBuffer();
  }
  async text(): Promise<string> {
    this.used = true;
    return new Response(this.stream).text();
  }
  async json<T>(): Promise<T> {
    return JSON.parse(await this.text()) as T;
  }
}

export interface PortableR2Objects {
  objects: PortableR2Object[];
  truncated: boolean;
  cursor?: string;
  delimitedPrefixes: string[];
}

export interface PortableR2Bucket {
  put(key: string, body: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null, opts?: R2PutOptions): Promise<PortableR2Object | null>;
  get(key: string, opts?: R2GetOptions): Promise<PortableR2ObjectBody | PortableR2Object | null>;
  head(key: string): Promise<PortableR2Object | null>;
  delete(keys: string | string[]): Promise<void>;
  list(opts?: R2ListOptions): Promise<PortableR2Objects>;
}

/** A put's body as bytes (the server code's puts are at most its upload limit). */
export async function bodyBytes(body: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null): Promise<Uint8Array> {
  if (body === null) return new Uint8Array(0);
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  return new Uint8Array(await new Response(body as ReadableStream | Blob).arrayBuffer());
}

export async function sha256HexOf(bytes: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** R2's error for a put whose bytes don't hash to the sha256 it was given. */
export class R2ChecksumError extends Error {
  constructor(key: string) {
    super(`put: the SHA-256 checksum you specified did not match what we received (${key})`);
  }
}

/** A range resolved against an object's size, as R2 does (offset/length, or the last `suffix` bytes). */
export function resolveRange(r: R2Range, size: number): { offset: number; length: number } {
  if (r.suffix !== undefined) {
    const length = Math.min(r.suffix, size);
    return { offset: size - length, length };
  }
  const offset = Math.min(r.offset ?? 0, size);
  const length = Math.min(r.length ?? size - offset, size - offset);
  return { offset, length };
}

/** A bucket as one object sees it: every call is outbound, so `before` (the object's output gate) runs first. */
export function gatedBucket(b: PortableR2Bucket, gate: { beforeOutbound(what: string): void; afterOutbound(what: string): void }): PortableR2Bucket {
  const wrap = <A extends unknown[], R>(name: string, f: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
    const what = `r2.${name} ${typeof a[0] === "string" ? a[0] : ""}`;
    gate.beforeOutbound(what);
    const out = await f(...a);
    gate.afterOutbound(what);
    return out;
  };
  return {
    put: wrap("put", b.put.bind(b)),
    get: wrap("get", b.get.bind(b)),
    head: wrap("head", b.head.bind(b)),
    delete: wrap("delete", b.delete.bind(b)),
    list: wrap("list", b.list.bind(b)),
  };
}
