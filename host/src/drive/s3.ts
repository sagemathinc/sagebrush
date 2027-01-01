// The store's few requests (web/cloud/store: an S3 subset, SigV4, path style), for a host's volume: read an object,
// write one once or by compare-and-swap, list the key files. An upload is sent evenly at the rate given, never in one
// burst: a big step would fill a slow line for everyone on it. The credentials are held in memory only, and no error
// here has any of them, or a URL.
import { createHash, createHmac } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

export type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; endpoint: string; bucket: string; region: string; /** seconds since 1970 */ expires: number;
  /** what may still be added with this access, in bytes, where the site gives an account's room in parts; and once that's 0,
   *  whose limit it is: the account's room, or the person's own for this computer */
  may_add?: number; full?: "account" | "computer" };

export class StoreError extends Error {
  /** status 0: no answer at all (no network, a stop) */
  /** ("QuotaExceeded", where the site gives room in parts: whose limit it is) */
  whose?: "account" | "computer";
  /** …and the size of what didn't fit */
  needs?: number;
  constructor(readonly status: number, readonly code: string, message?: string) { super(message ?? `the store answered ${status} ${code}`); }
}

const md5 = (b: Uint8Array) => createHash("md5").update(b).digest("hex"), bare = (etag: string) => etag.replace(/^W\/|"/g, "");
const sha = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex");
const mac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** A request's headers, signed for `url` (everything given is signed). */
export function sign(c: Pick<Creds, "accessKeyId" | "secretAccessKey" | "sessionToken" | "region">, method: string, url: string, o: { headers?: Record<string, string>; payload?: string; at?: number } = {}): Record<string, string> {
  const u = new URL(url), date = new Date(o.at ?? Date.now()).toISOString().replace(/[-:]|\.\d+/g, "");
  const h: Record<string, string> = { ...o.headers, host: u.host, "x-amz-date": date, "x-amz-content-sha256": o.payload ?? sha(""), ...(c.sessionToken ? { "x-amz-security-token": c.sessionToken } : {}) };
  const names = Object.keys(h).sort();
  const q = [...u.searchParams].map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join("&");
  const canon = [method, u.pathname, q, ...names.map((n) => `${n}:${h[n].trim()}`), "", names.join(";"), h["x-amz-content-sha256"]].join("\n");
  const day = date.slice(0, 8), scope = `${day}/${c.region}/s3/aws4_request`;
  const key = ["s3", "aws4_request"].reduce((k: Buffer, p) => mac(k, p), mac(mac("AWS4" + c.secretAccessKey, day), c.region));
  const sig = createHmac("sha256", key).update(["AWS4-HMAC-SHA256", date, scope, sha(canon)].join("\n")).digest("hex");
  const { host: _host, ...send } = h;
  return { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}` };
}

/** An even rate: `take(n)` resolves when n more bytes may go (0: no limit). */
export class Pace {
  private free = 0;
  constructor(public rate: number) {}
  async take(n: number): Promise<void> {
    if (!(this.rate > 0)) return;
    const now = Date.now();
    this.free = Math.max(this.free, now) + (n / this.rate) * 1000;
    const wait = this.free - (n / this.rate) * 1000 - now;
    if (wait > 1) await new Promise((r) => setTimeout(r, wait));
  }
}

/** A version as the store gives it: its hash. */
const ETAG = /^(W\/)?"?[0-9a-f]{32,64}"?$/;
const SLICE = 16 << 10, IDLE_MS = 60_000, REPLY_MAX = 80 << 20;
type Reply = { status: number; etag: string; body: Uint8Array };

function send(method: string, url: string, headers: Record<string, string>, body: Uint8Array | null, pace: Pace, signal?: AbortSignal, inPace?: Pace): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const down = (e: unknown) => reject(new StoreError(0, "Unreachable", signal?.aborted ? "stopped" : `the store can't be reached (${(e as { code?: string })?.code ?? "no answer"})`));
    if (signal?.aborted) return down(null);
    const req = (url.startsWith("https:") ? httpsRequest : httpRequest)(url, { method, headers: { ...headers, "content-length": String(body?.length ?? 0) }, signal }, (res) => {
      const parts: Buffer[] = []; let n = 0, due = Promise.resolve();
      res.on("data", (d: Buffer) => { n += d.length; if (n > REPLY_MAX) { req.destroy(); reject(new StoreError(0, "TooLarge", "the store's answer is too long")); } else { parts.push(d); if (inPace) { res.pause(); due = inPace.take(d.length).then(() => void res.resume()); } } });
      // (what came in one piece is all there at once, paused or not: it waits for its turn here)
      res.on("end", () => void due.then(() => resolve({ status: res.statusCode ?? 0, etag: String(res.headers.etag ?? ""), body: new Uint8Array(Buffer.concat(parts)) })));
      res.on("error", down);
    });
    req.on("error", down);
    // (nothing sent or received for a minute: the line is gone, whatever the socket thinks)
    req.setTimeout(IDLE_MS, () => req.destroy(Object.assign(new Error("idle"), { code: "ETIMEDOUT" })));
    void (async () => {
      for (let at = 0; body && at < body.length && !req.destroyed; at += SLICE) {
        const part = body.subarray(at, at + SLICE);
        await pace.take(part.length);
        if (!req.write(part)) await new Promise<void>((r) => { const go = () => { req.off("drain", go); req.off("close", go); r(); }; req.on("drain", go); req.on("close", go); });
      }
      req.end();
    })().catch(down);
  });
}

/** The keys a listing names; null when it isn't a whole one: what's cut short or damaged says nothing of what's there. */
function listed(body: Uint8Array): string[] | null {
  const text = new TextDecoder().decode(body), keys = [...text.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]), count = /<KeyCount>(\d+)<\/KeyCount>/.exec(text)?.[1];
  return /<ListBucketResult[\s>]/.test(text) && /<\/ListBucketResult>\s*$/.test(text) && text.split(/<\/?Key\b/).length - 1 === 2 * keys.length && (count === undefined || Number(count) === keys.length) ? keys : null;
}

export type StoreOptions = {
  volume: string;
  /** credentials good for a few minutes more; `fresh`: the last ones were refused */
  creds: (fresh: boolean) => Promise<Creds>;
  pace: Pace;
  signal?: AbortSignal;
  /** what comes in, held to a rate too (a copy put back); else as fast as it comes */
  inPace?: Pace;
  /** bytes that went out, and came in */
  sent?: (n: number) => void; got?: (n: number) => void;
};

/** Paths here are from the volume's own prefix, vols/<volume>/. */
export class VolumeStore {
  constructor(private o: StoreOptions) {}

  private async call(method: string, path: string, body: Uint8Array | null, cond: Record<string, string> = {}, query = ""): Promise<Reply> {
    const payload = sha(body ?? "");
    for (let tries = 0, fresh = false, parts = 0; ; tries++) {
      const c = await this.o.creds(fresh);
      fresh = false;
      const url = `${c.endpoint}/${c.bucket}${path}${query}`;
      let r: Reply;
      try { r = await send(method, url, sign(c, method, url, { headers: cond, payload }), body, this.o.pace, this.o.signal, this.o.inPace); }
      catch (e) {
        // (a write that got no answer may have landed. Sent again, a write-once object is there already, which is what
        //  was wanted; a compare-and-swap is the caller's to look into)
        if (tries >= 3 || this.o.signal?.aborted || "if-match" in cond || (cond["if-none-match"] && path.endsWith("/HEAD"))) throw e;
        await this.nap(1000 * 2 ** tries);
        continue;
      }
      this.o.sent?.(body?.length ?? 0); this.o.got?.(r.body.length);
      // (what was read or stored comes with its version, and a list is a whole one: a "200 OK" without that, a sign-in
      //  page's, stored nothing. A page may have a version of its own: one that isn't the hash of what was sent is
      //  believed only when what was sent is read back)
      const text = new TextDecoder().decode(r.body.subarray(0, 2000));
      if (r.status < 300 && (query ? listed(r.body) : ETAG.test(r.etag)) && (method !== "PUT" || bare(r.etag) === payload || bare(r.etag) === md5(body!) || (await this.has(path, body!)))) return r;
      const code = /<Code>([A-Za-z0-9]{1,60})<\/Code>/.exec(text)?.[1] ?? "Error";
      // (only the store's own word that there's none: another program's 404 at its address says nothing of what's there.
      //  And only of what was read: a write that's answered so stored nothing, and a list has no such answer)
      if ((r.status === 404 && code === "NoSuchKey" && method === "GET" && !query) || (r.status === 412 && code === "PreconditionFailed" && method === "PUT")) return r;
      if (tries < 3 && (r.status >= 500 || r.status < 300)) { await this.nap(1000 * 2 ** tries); continue; }
      if (tries < 1 && r.status === 403 && code !== "QuotaExceeded") { fresh = true; continue; }
      const e = new StoreError(r.status, code, r.status < 300 ? "something else answers in the store's place" : undefined);
      // (this part of the room is used up: the next one is asked for at once, and the same object sent again if it fits.
      //  Twice at most: others may take what's left meanwhile)
      if (code === "QuotaExceeded" && c.may_add !== undefined) {
        const next = await this.o.creds(true), size = body?.length ?? 0;
        if (parts++ < 2 && (next.may_add ?? 0) >= size && size > 0) { tries = -1; continue; }
        e.whose = next.full ?? "account"; e.needs = size;
      }
      throw e;
    }
  }
  private async has(path: string, body: Uint8Array): Promise<boolean> {
    const r = await this.call("GET", path, null);
    return r.status === 200 && Buffer.compare(r.body, body) === 0;
  }
  private nap(ms: number) { return new Promise<void>((r) => { const t = setTimeout(r, ms); this.o.signal?.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); }); }
  private at(path: string) { return `/vols/${this.o.volume}/${path}`; }

  /** The object's bytes and version; null: there's none. */
  async get(path: string): Promise<{ body: Uint8Array; etag: string } | null> {
    const r = await this.call("GET", this.at(path), null);
    return r.status === 404 ? null : { body: r.body, etag: r.etag };
  }
  /** Write an object that isn't there yet; one that is stays as it is (false). */
  async create(path: string, body: Uint8Array): Promise<boolean> {
    return (await this.call("PUT", this.at(path), body, { "if-none-match": "*" })).status !== 412;
  }
  /** Replace an object whose version is `etag` (null: there's none yet): its new version, or null when it was another. */
  async swap(path: string, body: Uint8Array, etag: string | null): Promise<string | null> {
    const r = await this.call("PUT", this.at(path), body, etag === null ? { "if-none-match": "*" } : { "if-match": etag });
    return r.status === 412 ? null : r.etag;
  }
  /** Every object under `path`, by the last part of its name, with its size and the time the store got it (ms). A listing that
   *  isn't whole is an error. */
  async list(path: string): Promise<Map<string, { bytes: number; at: number }>> {
    const prefix = this.at(path).slice(1), all = new Map<string, { bytes: number; at: number }>(), odd = () => new StoreError(0, "Listing", "the store's list isn't whole");
    for (let next: string | null = "", last = ""; next !== null; ) {
      const r = await this.call("GET", "", null, {}, `?list-type=2&max-keys=1000&prefix=${enc(prefix)}${next && `&continuation-token=${enc(next)}`}`), text = new TextDecoder().decode(r.body);
      const rows = [...text.matchAll(/<Contents>(.*?)<\/Contents>/gs)].map(([, x]) => ({ key: /<Key>([^<]*)<\/Key>/.exec(x)?.[1] ?? "", bytes: Number(/<Size>(\d+)<\/Size>/.exec(x)?.[1] ?? NaN), at: Date.parse(/<LastModified>([^<]*)<\/LastModified>/.exec(x)?.[1] ?? "") }));
      const more = /<IsTruncated>(true|false)<\/IsTruncated>/.exec(text)?.[1], token = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(text)?.[1];
      if (rows.length !== listed(r.body)!.length || more === undefined || (more === "true" && (!token || !rows.length))) throw odd();
      for (const x of rows) {
        // (in their order, each once: a page that comes again, or one left out, isn't a list)
        if (!x.key.startsWith(prefix) || !Number.isSafeInteger(x.bytes) || !Number.isFinite(x.at) || !(x.key > last)) throw odd();
        last = x.key;
        all.set(x.key.slice(x.key.lastIndexOf("/") + 1), { bytes: x.bytes, at: x.at });
      }
      next = more === "true" ? token! : null;
    }
    return all;
  }
  /** The names directly under `path` (a folder's, at most 1000). */
  async names(path: string): Promise<string[]> {
    const prefix = this.at(path).slice(1);
    const r = await this.call("GET", "", null, {}, `?list-type=2&max-keys=1000&prefix=${enc(prefix)}`);
    return listed(r.body)!.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  }
}
