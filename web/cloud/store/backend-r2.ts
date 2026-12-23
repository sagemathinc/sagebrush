// sb-store's R2 backend: a Workers R2 binding per bucket. Conditional writes are R2's own (onlyIf), so a create-only
// or compare-and-swap PUT is atomic in R2 itself. ETags are R2's (MD5 hex, unquoted). Web APIs only.

import { BadBody, resolveRange, type Backend, type GetResult, type ListOpts, type ListResult, type ObjMeta, type PutOpts, type PutResult, type RangeReq } from "./backend.ts";

// (the few R2 types used here, so this file needs no @cloudflare/workers-types)
interface R2Object { key: string; size: number; etag: string; uploaded: Date; httpMetadata?: { contentType?: string }; range?: { offset?: number; length?: number } }
interface R2ObjectBody extends R2Object { body: ReadableStream<Uint8Array> }
export interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(key: string, o?: { range?: { offset: number; length?: number } | { suffix: number }; onlyIf?: { etagMatches?: string } }): Promise<R2ObjectBody | null>;
  put(key: string, body: ReadableStream | ArrayBuffer | Uint8Array | string | null, o?: {
    onlyIf?: { etagMatches?: string } | Headers; httpMetadata?: { contentType?: string }; sha256?: string;
  }): Promise<R2Object | null>;
  delete(key: string): Promise<void>;
  list(o: { prefix?: string; delimiter?: string; cursor?: string; startAfter?: string; limit?: number }): Promise<{
    objects: R2Object[]; delimitedPrefixes: string[]; truncated: boolean; cursor?: string;
  }>;
}

const meta = (o: R2Object): ObjMeta => ({ key: o.key, size: o.size, etag: o.etag, lastModified: o.uploaded, contentType: o.httpMetadata?.contentType });

export class R2Backend implements Backend {
  /** `bucket(name)`: the binding that serves the S3 bucket `name`, or null (no such bucket here). */
  constructor(private bucket: (name: string) => R2Bucket | null) {}

  hasBucket(name: string): boolean { return this.bucket(name) !== null; }

  private b(name: string): R2Bucket {
    const b = this.bucket(name);
    if (!b) throw new Error(`no R2 binding for bucket ${name}`);
    return b;
  }

  async head(bucket: string, key: string) {
    const o = await this.b(bucket).head(key);
    return o ? meta(o) : null;
  }

  async get(bucket: string, key: string, range?: RangeReq): Promise<GetResult | null> {
    const b = this.b(bucket);
    if (range) {
      // (the range is asked for directly: the answer carries the object's size. R2 refuses one it can't satisfy with an
      //  error, so only then, or on any other failure, is the size read first)
      let o: R2ObjectBody | null | undefined;
      try {
        o = await b.get(key, { range: "suffix" in range ? { suffix: range.suffix } : { offset: range.start, ...(range.end === undefined ? {} : { length: range.end - range.start + 1 }) } });
      } catch { /* o stays undefined */ }
      if (o === null) return null;
      const r = o && resolveRange(range, o.size);
      if (o && r) return { ...meta(o), body: o.body, range: r };
      if (o) await o.body?.cancel().catch(() => {});
      return this.rangeAfterHead(b, key, range);
    }
    const o = await b.get(key);
    return o ? { ...meta(o), body: o.body } : null;
  }

  private async rangeAfterHead(b: R2Bucket, key: string, range: RangeReq): Promise<GetResult | null> {
    // (the get is of the object the head saw: one replaced in between has another size, so perhaps another range)
    for (let i = 0; ; i++) {
      const h = await b.head(key);
      if (!h) return null;
      const r = resolveRange(range, h.size);
      if (!r) return { ...meta(h), body: null, unsatisfiable: true };
      const o = await b.get(key, { range: { offset: r.start, length: r.end - r.start + 1 }, onlyIf: { etagMatches: h.etag } });
      if (!o) return null;
      if (o.body) return { ...meta(o), body: o.body, range: r };
      if (i === 2) throw new Error("get: the object was replaced three times while a range of it was read");
    }
  }

  async put(bucket: string, key: string, body: ReadableStream<Uint8Array> | Uint8Array | null, o: PutOpts): Promise<PutResult> {
    const b = this.b(bucket);
    // (the size it replaces, for usage: read before, so approximate under a concurrent write; R2 has no "previous")
    const prev = o.ifNoneMatch ? null : await b.head(key);
    if (o.ifMatch && (!prev || prev.etag !== o.ifMatch)) {
      if (body instanceof ReadableStream) await body.cancel().catch(() => {});
      return { ok: false, reason: "precondition" };
    }
    const onlyIf = o.ifNoneMatch ? new Headers({ "if-none-match": "*" }) : o.ifMatch ? { etagMatches: o.ifMatch } : undefined;
    let r;
    try {
      r = await b.put(key, body ?? new Uint8Array(0), {
        ...(onlyIf ? { onlyIf } : {}),
        ...(o.contentType ? { httpMetadata: { contentType: o.contentType } } : {}),
        ...(o.sha256 ? { sha256: o.sha256 } : {}),
      });
    } catch (e) {
      // (R2 refuses a body that doesn't match its SHA-256: the request's error, as on the disk backend)
      if (o.sha256 && /checksum|sha-?256/i.test((e as Error)?.message ?? "")) throw new BadBody("XAmzContentSHA256Mismatch", "the body doesn't match x-amz-content-sha256");
      throw e;
    }
    if (!r) return { ok: false, reason: "precondition" };
    return { ok: true, etag: r.etag, size: r.size, prevSize: prev ? prev.size : null };
  }

  async delete(bucket: string, key: string, size?: number): Promise<number | null> {
    const b = this.b(bucket);
    if (size !== undefined) { await b.delete(key); return size; }
    const h = await b.head(key);
    if (!h) return null;
    await b.delete(key);
    return h.size;
  }

  async list(bucket: string, o: ListOpts): Promise<ListResult> {
    const r = await this.b(bucket).list({
      prefix: o.prefix, limit: o.max,
      ...(o.delimiter ? { delimiter: o.delimiter } : {}),
      ...(o.cursor ? { cursor: o.cursor } : o.startAfter ? { startAfter: o.startAfter } : {}),
    });
    return { objects: r.objects.map(meta), prefixes: r.delimitedPrefixes, truncated: r.truncated, cursor: r.truncated ? r.cursor : undefined };
  }
}
