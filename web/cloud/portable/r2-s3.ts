// The R2 bucket API over any S3-compatible object store, as plain S3 REST
// calls signed with AWS Signature Version 4: PutObject, GetObject (Range and
// If-* preconditions), HeadObject, DeleteObject, DeleteObjects and
// ListObjectsV2, path-style.  No vendor extension is used.
//
// Integrity: a put's body is hashed here; a put given `sha256` that doesn't
// match is refused before anything is sent (as R2 refuses it), and every put
// signs its payload's SHA-256 (x-amz-content-sha256), which the service
// checks against the bytes it receives.
//
// Known differences from R2, by S3 itself:
// - custom metadata keys come back lowercased (S3 user metadata is
//   case-insensitive);
// - a conditional put accepts etagMatches / etagDoesNotMatch only (S3 has no
//   time-based preconditions for writes): uploadedBefore/After on a put throw;
// - a list never includes metadata (R2's `include` option isn't provided), nor checksums.
//
// An object's `checksums.sha256` is what its put was given, kept as user metadata of its own (SHA_META), as not every
// service keeps S3's own checksums; it isn't among the object's customMetadata.  The name ends in 128
// random bits, so that no object has a custom key of that name; a put that brings one is refused.

import { createHash, createHmac } from "node:crypto";
import {
  PortableR2Object,
  PortableR2ObjectBody,
  R2ChecksumError,
  bodyBytes,
  type PortableR2Bucket,
  type PortableR2Objects,
  type R2Conditional,
  type R2GetOptions,
  type R2HttpMetadata,
  type R2ListOptions,
  type R2PutOptions,
} from "./r2";

export interface S3Config {
  /** e.g. https://s3.example.org (path-style requests: <endpoint>/<bucket>/<key>) */
  endpoint: string;
  bucket: string;
  region?: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** ms: a request whose answer hasn't come after so long, or has stopped coming for so long, is given up with an error (one that sends
   * bytes has longer, by their number).  Without it there's no limit */
  quiet?: number;
}

const META = "x-amz-meta-", SHA_META = META + "sagebrush-sha256-941aa9e57cccaa112633951ccea94f85";
const shaOf = (v: string | null) => (/^[0-9a-f]{64}$/.test(v ?? "") ? v! : undefined);
const EMPTY_SHA = createHash("sha256").update("").digest("hex");
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (p: string) => p.split("/").map(enc).join("/");
const sha256hex = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const amzDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m));
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tags = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const tag = (xml: string, t: string) => tags(xml, t)[0];
const unquote = (e: string | null) => (e ?? "").replace(/^W\//, "").replace(/^"|"$/g, "");

export class S3Error extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(`S3 ${status} ${code}: ${message}`);
  }
}

export class PortableS3Bucket implements PortableR2Bucket {
  private readonly base: URL;
  private readonly region: string;
  constructor(private readonly cfg: S3Config) {
    this.base = new URL(cfg.endpoint);
    this.region = cfg.region ?? "us-east-1";
  }

  // ---- signing

  private async request(method: string, key: string | null, opts: { query?: Record<string, string>; headers?: Record<string, string>; body?: Uint8Array; payloadHash?: string } = {}): Promise<Response> {
    const path = "/" + enc(this.cfg.bucket) + (key === null ? "" : "/" + encPath(key));
    const query = opts.query ?? {};
    const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join("&");
    const now = new Date();
    const date = amzDate(now);
    const day = date.slice(0, 8);
    const payload = opts.payloadHash ?? (opts.body ? sha256hex(opts.body) : EMPTY_SHA);
    const headers: Record<string, string> = { ...(opts.headers ?? {}), host: this.base.host, "x-amz-date": date, "x-amz-content-sha256": payload };
    const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
    const lower: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = String(v).trim().replace(/\s+/g, " ");
    const canonical = [method, path, qs, names.map((n) => `${n}:${lower[n]}\n`).join(""), names.join(";"), payload].join("\n");
    const scope = `${day}/${this.region}/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", date, scope, sha256hex(canonical)].join("\n");
    let k: Buffer = createHmac("sha256", "AWS4" + this.cfg.secretAccessKey).update(day).digest();
    for (const part of [this.region, "s3", "aws4_request"]) k = createHmac("sha256", k).update(part).digest();
    const signature = createHmac("sha256", k).update(toSign).digest("hex");
    const auth = `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
    const url = `${this.base.origin}${path}${qs ? "?" + qs : ""}`;
    // (Accept-Encoding: identity, sent but not signed: the object as stored, with its Content-Length.  A client's
    // default gzip/deflate/br let R2 behind Cloudflare compress a JSON object on the fly and drop the length (core's
    // engine-publish, Nov 22 2026, core #1647); unsigned, as something between may rewrite it)
    const send: Record<string, string> = { "accept-encoding": "identity", ...headers, authorization: auth };
    delete send.host;
    if (!this.cfg.quiet) return fetch(url, { method, headers: send, body: opts.body, redirect: "manual" });
    const c = new AbortController(), r = await this.within(c, fetch(url, { method, headers: send, body: opts.body, redirect: "manual", signal: c.signal }), (opts.body?.byteLength ?? 0) / 100);
    if (!r.body) return r;
    const from = r.body.getReader();
    return new Response(new ReadableStream<Uint8Array>({
      pull: async (to) => { const { done, value } = await this.within(c, from.read()); if (done) to.close(); else to.enqueue(value); },
      cancel: (why) => from.cancel(why),
    }, { highWaterMark: 0 }), { status: r.status, statusText: r.statusText, headers: r.headers });
  }
  /** `p`, if it comes in time; else what `c` holds is ended */
  private async within<T>(c: AbortController, p: Promise<T>, more = 0): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => { no(new S3Error(0, "NoAnswer", "nothing came from the store for too long")); c.abort(); }, this.cfg.quiet! + more); })]); }
    finally { clearTimeout(timer); }
  }

  /** An answer's Content-Length, which head() and a whole get() report as the object's size: one without it (or not a
   * decimal), or one with a Content-Encoding other than identity (the length of the encoded bytes, not the object's),
   * is an error, never a size (web/cloud/sync/server.ts serves a blob with its size, backup/store.ts bounds a record by
   * it).  So an object stored with a content encoding can't be sized here: nothing stores one (Nov 22 2026). */
  private async lengthOf(r: Response, op: string, key: string): Promise<number> {
    const v = r.headers.get("content-length");
    const ce = (r.headers.get("content-encoding") ?? "").trim().toLowerCase();
    if (v !== null && /^\d+$/.test(v) && (ce === "" || ce === "identity")) return Number(v);
    await r.body?.cancel().catch(() => {});
    throw new S3Error(r.status, "NoContentLength", `${op}: ${key} answered without its length (or an encoded one; content-encoding ${r.headers.get("content-encoding") ?? "none"})`);
  }

  private async fail(r: Response): Promise<never> {
    const text = await r.text().catch(() => "");
    throw new S3Error(r.status, tag(text, "Code") ?? r.statusText, unxml(tag(text, "Message") ?? text.slice(0, 200)));
  }

  /** Create the bucket (operator setup and tests); an existing one of ours is fine. */
  async createBucket(): Promise<void> {
    const r = await this.request("PUT", null);
    if (r.ok) return void (await r.arrayBuffer());
    const text = await r.text();
    if (r.status === 409 && /BucketAlreadyOwnedByYou|BucketAlreadyExists/.test(text)) return;
    throw new S3Error(r.status, tag(text, "Code") ?? "", text.slice(0, 200));
  }

  // ---- objects

  private objectFrom(key: string, r: Response, size: number, range?: { offset: number; length: number }): PortableR2Object {
    const h = r.headers;
    const http: R2HttpMetadata = {};
    if (h.get("content-type")) http.contentType = h.get("content-type")!;
    if (h.get("content-language")) http.contentLanguage = h.get("content-language")!;
    if (h.get("content-disposition")) http.contentDisposition = h.get("content-disposition")!;
    if (h.get("content-encoding")) http.contentEncoding = h.get("content-encoding")!;
    if (h.get("cache-control")) http.cacheControl = h.get("cache-control")!;
    const custom: Record<string, string> = {};
    h.forEach((v, k) => {
      if (k.startsWith(META) && k !== SHA_META) custom[k.slice(META.length)] = v;
    });
    const uploaded = h.get("last-modified") ? new Date(h.get("last-modified")!) : new Date();
    return new PortableR2Object(key, size, unquote(h.get("etag")), uploaded, http, custom, range, shaOf(h.get(SHA_META)));
  }

  private conditions(c: R2Conditional | undefined, write: boolean): Record<string, string> {
    const h: Record<string, string> = {};
    if (!c) return h;
    if (c.etagMatches) h["if-match"] = c.etagMatches === "*" ? "*" : `"${unquote(c.etagMatches)}"`;
    if (c.etagDoesNotMatch) h["if-none-match"] = c.etagDoesNotMatch === "*" ? "*" : `"${unquote(c.etagDoesNotMatch)}"`;
    if (write && (c.uploadedBefore || c.uploadedAfter)) throw new Error("put: onlyIf uploadedBefore/uploadedAfter has no S3 equivalent for writes");
    if (c.uploadedBefore) h["if-unmodified-since"] = c.uploadedBefore.toUTCString();
    if (c.uploadedAfter) h["if-modified-since"] = c.uploadedAfter.toUTCString();
    return h;
  }

  async put(key: string, body: Parameters<PortableR2Bucket["put"]>[1], opts: R2PutOptions = {}): Promise<PortableR2Object | null> {
    const bytes = await bodyBytes(body);
    const actual = sha256hex(bytes);
    if (opts.sha256 !== undefined && opts.sha256.toLowerCase() !== actual) throw new R2ChecksumError(key);
    const md5 = createHash("md5").update(bytes).digest();
    if (opts.md5 !== undefined && opts.md5.toLowerCase() !== md5.toString("hex")) throw new R2ChecksumError(key);
    const headers: Record<string, string> = { "content-length": String(bytes.byteLength), "content-md5": md5.toString("base64"), ...this.conditions(opts.onlyIf, true) };
    const m = opts.httpMetadata ?? {};
    if (m.contentType) headers["content-type"] = m.contentType;
    if (m.contentLanguage) headers["content-language"] = m.contentLanguage;
    if (m.contentDisposition) headers["content-disposition"] = m.contentDisposition;
    if (m.contentEncoding) headers["content-encoding"] = m.contentEncoding;
    if (m.cacheControl) headers["cache-control"] = m.cacheControl;
    for (const [k, v] of Object.entries(opts.customMetadata ?? {})) {
      const h = META + k.toLowerCase();
      if (h === SHA_META) throw new Error(`put: the custom metadata key ${k} is the store's own`);
      headers[h] = v;
    }
    if (opts.sha256 !== undefined) headers[SHA_META] = actual;
    const r = await this.request("PUT", key, { headers, body: bytes, payloadHash: actual });
    if (r.status === 412) return void (await r.arrayBuffer()) ?? null;
    if (!r.ok) return this.fail(r);
    await r.arrayBuffer();
    const etag = unquote(r.headers.get("etag")) || md5.toString("hex");
    return new PortableR2Object(key, bytes.byteLength, etag, new Date(r.headers.get("date") ?? Date.now()), { ...m }, { ...(opts.customMetadata ?? {}) }, undefined, opts.sha256 === undefined ? undefined : actual);
  }

  async get(key: string, opts: R2GetOptions = {}): Promise<PortableR2ObjectBody | PortableR2Object | null> {
    const headers = this.conditions(opts.onlyIf, false);
    const rg = opts.range;
    if (rg) {
      if (rg.suffix !== undefined) headers.range = `bytes=-${rg.suffix}`;
      else {
        const from = rg.offset ?? 0;
        headers.range = rg.length !== undefined ? `bytes=${from}-${from + rg.length - 1}` : `bytes=${from}-`;
      }
      if (rg.length === 0) {
        // (an empty range: R2 answers an empty body; S3 has no empty byte range)
        const h = await this.head(key);
        return h ? new PortableR2ObjectBody(new PortableR2Object(h.key, h.size, h.etag, h.uploaded, h.httpMetadata, h.customMetadata, { offset: rg.offset ?? 0, length: 0 }, h.sha256), new Response(new Uint8Array(0)).body!) : null;
      }
    }
    const r = await this.request("GET", key, { headers });
    if (r.status === 404) return void (await r.arrayBuffer()) ?? null;
    // (a failed precondition: R2 answers the object without its body)
    if (r.status === 412 || r.status === 304) {
      await r.arrayBuffer();
      return this.head(key);
    }
    if (r.status === 416) {
      await r.arrayBuffer();
      throw new S3Error(416, "InvalidRange", `get: range outside ${key}`);
    }
    if (!r.ok) return this.fail(r);
    let size: number;
    let range: { offset: number; length: number } | undefined;
    const cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get("content-range") ?? "");
    if (cr) {
      range = { offset: Number(cr[1]), length: Number(cr[2]) - Number(cr[1]) + 1 };
      size = Number(cr[3]);
    } else {
      size = await this.lengthOf(r, "get", key);
      if (rg) range = { offset: 0, length: size };
    }
    return new PortableR2ObjectBody(this.objectFrom(key, r, size, range), r.body ?? new Response(new Uint8Array(0)).body!);
  }

  async head(key: string): Promise<PortableR2Object | null> {
    const r = await this.request("HEAD", key);
    if (r.status === 404) return null;
    if (!r.ok) return this.fail(r);
    return this.objectFrom(key, r, await this.lengthOf(r, "head", key));
  }

  async delete(keys: string | string[]): Promise<void> {
    if (typeof keys === "string") {
      const r = await this.request("DELETE", keys);
      if (!r.ok && r.status !== 404) return this.fail(r);
      await r.arrayBuffer();
      return;
    }
    for (let i = 0; i < keys.length; i += 1000) {
      const part = keys.slice(i, i + 1000);
      const xml = `<?xml version="1.0" encoding="UTF-8"?><Delete><Quiet>true</Quiet>${part.map((k) => `<Object><Key>${xmlEsc(k)}</Key></Object>`).join("")}</Delete>`;
      const body = new TextEncoder().encode(xml);
      const r = await this.request("POST", null, { query: { delete: "" }, headers: { "content-type": "application/xml", "content-md5": createHash("md5").update(body).digest("base64"), "content-length": String(body.byteLength) }, body });
      if (!r.ok) return this.fail(r);
      const text = await r.text();
      const errors = tags(text, "Error");
      if (errors.length) throw new S3Error(500, tag(errors[0], "Code") ?? "DeleteError", `delete: ${errors.length} of ${part.length} keys failed (${unxml(tag(errors[0], "Key") ?? "")})`);
    }
  }

  async list(opts: R2ListOptions = {}): Promise<PortableR2Objects> {
    const limit = Math.min(1000, Math.max(1, opts.limit ?? 1000));
    const query: Record<string, string> = { "list-type": "2", "max-keys": String(limit) };
    if (opts.prefix) query.prefix = opts.prefix;
    if (opts.cursor) query["continuation-token"] = opts.cursor;
    if (opts.startAfter) query["start-after"] = opts.startAfter;
    if (opts.delimiter) query.delimiter = opts.delimiter;
    const r = await this.request("GET", null, { query });
    if (!r.ok) return this.fail(r);
    const xml = await r.text();
    const objects = tags(xml, "Contents").map((c) => new PortableR2Object(unxml(tag(c, "Key") ?? ""), Number(tag(c, "Size") ?? 0), unquote(unxml(tag(c, "ETag") ?? "")), new Date(tag(c, "LastModified") ?? 0), {}, {}));
    const truncated = tag(xml, "IsTruncated") === "true";
    const next = tag(xml, "NextContinuationToken");
    const delimitedPrefixes = tags(xml, "CommonPrefixes").map((p) => unxml(tag(p, "Prefix") ?? ""));
    return { objects, truncated, ...(truncated && next ? { cursor: unxml(next) } : {}), delimitedPrefixes };
  }

  // ---- versions, of one name (the second copy, ../records/doors.ts): the newest first; `marker`: it was deleted by name

  async versions(key: string): Promise<{ id: string; marker: boolean }[]> {
    const out: { id: string; marker: boolean }[] = [];
    for (let at: Record<string, string> = {}; ; ) {
      const r = await this.request("GET", null, { query: { versions: "", prefix: key, "max-keys": "1000", ...at } });
      if (!r.ok) return this.fail(r);
      const xml = await r.text();
      for (const m of xml.matchAll(/<(Version|DeleteMarker)>([\s\S]*?)<\/\1>/g)) if (unxml(tag(m[2], "Key") ?? "") === key) out.push({ id: unxml(tag(m[2], "VersionId") ?? ""), marker: m[1] === "DeleteMarker" });
      const next = tag(xml, "NextKeyMarker"), id = tag(xml, "NextVersionIdMarker");
      // (names come in order: past this one, none of its versions follow)
      if (tag(xml, "IsTruncated") !== "true" || next === undefined || unxml(next) !== key) return out;
      at = { "key-marker": key, ...(id ? { "version-id-marker": unxml(id) } : {}) };
    }
  }
  /** One version, for good */
  async deleteVersion(key: string, id: string): Promise<void> {
    if (!id) throw new Error("deleteVersion: no version named");
    const r = await this.request("DELETE", key, { query: { versionId: id } });
    if (!r.ok) return this.fail(r);
    await r.arrayBuffer();
  }

  // ---- multipart upload (the backup's one large object): each part's payload sha256 signed, as a put's is

  async createMultipart(key: string): Promise<string> {
    const r = await this.request("POST", key, { query: { uploads: "" } });
    if (!r.ok) return this.fail(r);
    const id = tag(await r.text(), "UploadId");
    if (!id) throw new S3Error(500, "NoUploadId", `createMultipart: no UploadId for ${key}`);
    return unxml(id);
  }

  /** One part (1-based number); its ETag */
  async uploadPart(key: string, uploadId: string, n: number, bytes: Uint8Array): Promise<string> {
    const md5 = createHash("md5").update(bytes).digest();
    const r = await this.request("PUT", key, { query: { partNumber: String(n), uploadId }, headers: { "content-length": String(bytes.byteLength), "content-md5": md5.toString("base64") }, body: bytes });
    if (!r.ok) return this.fail(r);
    await r.arrayBuffer();
    return unquote(r.headers.get("etag")) || md5.toString("hex");
  }

  async completeMultipart(key: string, uploadId: string, etags: string[]): Promise<void> {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>"${xmlEsc(e)}"</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
    const body = new TextEncoder().encode(xml);
    const r = await this.request("POST", key, { query: { uploadId }, headers: { "content-type": "application/xml", "content-length": String(body.byteLength) }, body });
    // (S3 can answer 200 with an error in the body)
    const text = await r.text();
    if (!r.ok || /<Error>/.test(text)) throw new S3Error(r.status, tag(text, "Code") ?? "CompleteFailed", unxml(tag(text, "Message") ?? text.slice(0, 200)));
  }

  async abortMultipart(key: string, uploadId: string): Promise<void> {
    const r = await this.request("DELETE", key, { query: { uploadId } });
    if (!r.ok && r.status !== 404) return this.fail(r);
    await r.arrayBuffer();
  }
}

/** The S3 configuration from the environment (credentials never from argv or a file in the repository). */
export function s3ConfigFromEnv(env: Record<string, string | undefined> = process.env): S3Config {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`${k} is not set`);
    return v;
  };
  return { endpoint: need("SAGEBRUSH_S3_ENDPOINT"), bucket: need("SAGEBRUSH_S3_BUCKET"), region: env.SAGEBRUSH_S3_REGION, accessKeyId: need("SAGEBRUSH_S3_ACCESS_KEY_ID"), secretAccessKey: need("SAGEBRUSH_S3_SECRET_ACCESS_KEY") };
}
