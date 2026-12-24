// /api/cloud/v1: a cloud volume from the browser (plans/cloud-drive-interfaces.md §1–§3; the DEV subset of A1).  A device
// reaches R2 two ways: through this Worker (the staging PUT and the object GETs below), or directly with A2's presigned
// staging PUTs and read credentials (./r2-auth.mjs; 503 until the R2 values are set).  DEV only: every route answers 404 unless CLOUD_VOLUMES
// is "1" and the bucket and the volume objects are bound, and the account may sync (the sync allowlist).
//
// Every request (all of them, not only the first):
//   - is same-origin (Origin, or Sec-Fetch-Site for a GET that has none) and answers with no CORS headers;
//   - carries the session cookie AND, in Authorization, this session's own cloud token (GET /api/cloud/v1/token), so an
//     ambient cookie alone drives nothing;
//   - passes the device-membership hook (memberOf: DEV, the session; A1 adds the verified chain);
//   - names a volume its account owns (the volume's object checks, on every call);
//   - may say which account the page is for, in x-sagebrush-account (the account's hash): refused (403 "account") when
//     the session is another's, so a page left open while someone else signs in does nothing as them. A claim of the
//     account's own volume must say it.
// Object keys are built here from validated parts, never taken from the request.  There is no delete route.
//
//   GET  /api/cloud/v1/token                                   {token, expires_ms}
//   POST /api/cloud/v1/volumes                                 {sealed_meta, config (base64), key_commitment, key? (base64)}
//                                                              -> {vid, generation, key?: the key file's id}
//   GET  /api/cloud/v1/volumes/<vid>/head                      {snapshot, generation, etag, index, locator, sealed_meta}
//   GET  /api/cloud/v1/volumes/<vid>/keys                      {keys: [key file ids]}
//   POST /api/cloud/v1/volumes/<vid>/pushes                    {base_generation} -> {push_id, lease_ms}
//   POST /api/cloud/v1/volumes/<vid>/pushes/<push>/renew       {lease_ms}
//   PUT  /api/cloud/v1/volumes/<vid>/pushes/<push>/objects/<sha256>   the object's bytes (at most 64 MiB; the proxy path)
//   POST /api/cloud/v1/volumes/<vid>/pushes/<push>/upload-urls {objects: [{name, size}]} -> {urls: [{name, url, headers,
//                                                              expires_ms}]}: presigned single-part PUTs to staging (A2)
//   POST /api/cloud/v1/volumes/<vid>/read-urls                 {objects: [{kind, id?}]} -> {urls: [{kind, id, url,
//                                                              expires_ms}]}: presigned GETs, the browser's reads (A2)
//   POST /api/cloud/v1/volumes/<vid>/credentials               {mode: "read"} -> a read credential (A2; CLI and devices)
//   GET  /api/cloud/v1/volumes/<vid>/objects/<data|index|snapshots|keys>/<sha256>, .../objects/config   (one Range at most)
//   POST /api/cloud/v1/volumes/<vid>/commit                    {push_id, base_generation, snapshot, index, packs, locator,
//                                                               declared_bytes, on_conflict} -> {generation}; 409 {head}
//   GET  /api/cloud/v1/own                                     {vid: the account's own volume ("My files"), or null,
//                                                              account: whose it is (the account's hash)}
//   POST /api/cloud/v1/own                                     {vid: one of the account's volumes} -> {vid, account}:
//                                                              claimed as its own if it has none, else the one it has
//                                                              (set once); x-sagebrush-account required
import { sessionOf, type ShareEnv } from "../share/server.ts";
import { accountHash, hmacHex, same } from "../../sync-protocol/protocol.ts";
import { allowed, testMode } from "../../sync/env.ts";
import { r2Config, readCredential, presignGet, presignPut } from "./r2-auth.mjs";
import { HEX64, VID, keys, randomId, type CloudBucket, type VolResult, type VolumeEnv, type SyncVolume } from "./volume.ts";
import type { Namespace } from "../../sync/env.ts";

export const CLOUD = {
  /** one object's bytes at most (packs are capped at 64 MiB on the page) */
  objectMax: 64 << 20,
  /** a request's JSON body at most */
  jsonMax: 256 * 1024,
  /** a proxied PUT's whole time (as an upload URL's life): a purge counts on it ending (VOLUME.settleMs) */
  putMs: 10 * 60_000,
  /** a cloud token's life */
  tokenMs: 15 * 60_000,
};
const PREFIX = "/api/cloud/v1/";
/** the account a page's request is for (its hash) */
const ACCOUNT_HEADER = "x-sagebrush-account";
// (an intersection, as server.ts's Env: SyncEnv and ShareEnv each type SYNC_ACCOUNT by the calls they make)
export type CloudEnv = VolumeEnv & ShareEnv & {
  SYNC_VOLUME?: Namespace<SyncVolume>;
  // (A2's direct R2 access, web/cloud/sync/r2-auth.mjs: set by hand on the Worker; without all three its two routes
  // answer 503 naming the missing variable, and the proxy path still works)
  R2_ACCOUNT_ID?: string;
  R2_PARENT_ACCESS_KEY_ID?: string;
  R2_PARENT_SECRET_ACCESS_KEY?: string;
  // (tests only, ignored outside test mode)
  TEST_CLOUD_PUT_MS?: string;
};
/** upload URLs one request may ask for at most */
export const UPLOAD_URLS_MAX = 200;

const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { ...HEADERS, "content-type": "application/json" } });
// (errors name no key and no other volume: a code and a fixed sentence)
const no = (status: number, code: string, message: string) => json(status, { error: { code, message } });
const fromVol = <T>(r: VolResult<T>, ok: (v: T) => Response): Response => {
  if ("ok" in r) return ok(r.ok);
  const e = r.error;
  return json(e.status, { error: { code: e.code, message: e.message }, ...(e.head ? { head: e.head } : {}) });
};

/** Whether the request comes from this site's own pages: Origin, or (a GET may carry none) Sec-Fetch-Site. */
function sameOrigin(req: Request, url: URL): boolean {
  const o = req.headers.get("origin");
  if (o !== null) return o === url.origin;
  return req.method === "GET" && req.headers.get("sec-fetch-site") === "same-origin";
}

/** This session's cloud token: `<expires_ms>.<hmac>`, bound to the session's hash (never to the cookie's value). */
async function tokenFor(key: string, session: string, expires: number): Promise<string> {
  return `${expires}.${await hmacHex(key, `cloud-v1\n${session}\n${expires}`)}`;
}
async function tokenOk(key: string, session: string, header: string | null): Promise<boolean> {
  const m = /^Bearer (\d{1,16})\.([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  const exp = Number(m[1]);
  if (!(exp > Date.now()) || exp > Date.now() + CLOUD.tokenMs + 60_000) return false;
  return same((await tokenFor(key, session, exp)).split(".")[1], m[2]);
}

/**
 * The device-membership hook (§3: every call re-checks live membership).  DEV: the session is the device, so a live
 * session is a member.  A1 replaces this with the verified chain's check (the device not removed); every route calls it.
 */
export async function memberOf(env: CloudEnv, who: { id: string; session: string }): Promise<{ device: string } | null> {
  return { device: (await hmacHex(env.SYNC_URL_KEY!, `cloud-device\n${who.session}`)).slice(0, 32) };
}

/**
 * One staged object written (the Worker proxy for the DEV week; A2's presigned single-part PUT replaces this one
 * function).  The key is the push's staging prefix and a 64-hex name, built here; R2 checks the bytes against the name
 * (put's sha256); the body must declare its length, at most CLOUD.objectMax, and is counted on its way to R2
 * (FixedLengthStream: more or fewer bytes than declared fail the write).  No chunked uploads, no multipart; a body
 * that hasn't all arrived in `ms` is dropped, and nothing is stored.
 */
export async function putStaged(bucket: CloudBucket, vid: string, push: string, name: string, req: Request, ms = CLOUD.putMs): Promise<Response> {
  if (!VID.test(vid) || !/^[a-z2-7]{26}$/.test(push) || !HEX64.test(name)) return no(400, "invalid", "an object's address");
  if (req.headers.get("transfer-encoding")) return no(411, "invalid", "a length is required (no chunked uploads)");
  const cl = req.headers.get("content-length");
  if (cl === null || !/^\d{1,9}$/.test(cl)) return no(411, "invalid", "a length is required");
  const len = Number(cl);
  if (len < 1 || len > CLOUD.objectMax) return no(413, "limit", "an object is at most 64 MiB");
  if (!req.body) return no(400, "invalid", "no body");
  const { readable, writable } = new FixedLengthStream(len);
  const late = AbortSignal.timeout(ms);
  const piping = req.body.pipeTo(writable, { signal: late }).catch(() => {});
  try {
    await bucket.put(`${keys.staging(vid, push)}${name}`, readable, { sha256: name });
  } catch {
    await piping;
    if (late.aborted) return no(408, "timeout", "the upload took too long: nothing was stored");
    return no(400, "invalid", "the bytes aren't the object their name says, or not the length declared");
  }
  await piping;
  return json(200, { ok: true });
}

/** One canonical object's bytes (single Range at most), as an attachment, never as anything a browser renders. */
async function getObject(bucket: CloudBucket, key: string, req: Request): Promise<Response> {
  const range = req.headers.get("range");
  const headers: Record<string, string> = { ...HEADERS, "content-type": "application/octet-stream", "content-disposition": "attachment" };
  if (range === null) {
    const o = await bucket.get(key);
    if (!o) return no(404, "missing", "no such object");
    return new Response(o.body, { status: 200, headers: { ...headers, "content-length": String(o.size) } });
  }
  // (one range, checked against the object's size before R2 reads it: R2 throws on a range it can't satisfy)
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/i.exec(range.trim());
  if (!m || (m[1] === "" && m[2] === "")) return no(416, "invalid", "one byte range, as bytes=a-b");
  const h = await bucket.head(key);
  if (!h) return no(404, "missing", "no such object");
  const size = h.size;
  let off: number, end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0 || size === 0) return unsatisfiable(size);
    [off, end] = [Math.max(0, size - n), size - 1];
  } else {
    off = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(size - 1, Number(m[2]));
    if (m[2] !== "" && Number(m[2]) < off) return no(416, "invalid", "one byte range, as bytes=a-b");
    if (off >= size) return unsatisfiable(size);
  }
  const o = await bucket.get(key, { range: { offset: off, length: end - off + 1 } });
  if (!o) return no(404, "missing", "no such object");
  return new Response(o.body, { status: 206, headers: { ...headers, "content-range": `bytes ${off}-${end}/${size}`, "content-length": String(end - off + 1) } });
}
const unsatisfiable = (size: number) =>
  new Response(JSON.stringify({ error: { code: "invalid", message: "the range is outside the object" } }), { status: 416, headers: { ...HEADERS, "content-type": "application/json", "content-range": `bytes */${size}` } });

async function body(req: Request, allowEmpty = false): Promise<Record<string, unknown> | Response> {
  const cl = req.headers.get("content-length");
  if (req.headers.get("transfer-encoding") || cl === null || !/^\d{1,9}$/.test(cl)) return no(411, "invalid", "a length is required");
  if (Number(cl) > CLOUD.jsonMax) return no(400, "invalid", "a JSON body");
  if (allowEmpty && Number(cl) === 0) return {};
  try {
    const t = await req.text();
    if (t.length <= CLOUD.jsonMax) {
      const v = JSON.parse(t);
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    }
  } catch {}
  return no(400, "invalid", "a JSON body");
}

/**
 * One request's authority, for every route that names a volume (this file's and A2's): same-origin, the session, this
 * session's cloud token, and the device-membership hook; the account's hash, which each volume call checks against the
 * volume's owner.  A Response when it fails.
 */
export async function authed(req: Request, env: CloudEnv, url: URL): Promise<{ who: { id: string; session: string }; owner: string; device: string } | Response> {
  if (!sameOrigin(req, url)) return no(403, "forbidden", "this site's pages only");
  const who = await sessionOf(req, env);
  if (!who) return no(401, "forbidden", "sign in");
  if (!allowed(env, who.id)) return no(404, "missing", "not found");
  if (!(await tokenOk(env.SYNC_URL_KEY!, who.session, req.headers.get("authorization")))) return no(401, "forbidden", "a cloud token is required");
  const member = await memberOf(env, who);
  if (!member) return no(403, "forbidden", "this device was removed");
  const owner = await accountHash(who.id), page = req.headers.get(ACCOUNT_HEADER);
  // (the account the page is for, when it says: never another one's session's)
  if (page !== null && page !== owner) return no(403, "account", "another account is signed in here now: reload this page");
  return { who, owner, device: member.device };
}

/** /api/cloud/v1/*, or null for any other path. */
export async function handleCloud(req: Request, env: CloudEnv): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith(PREFIX)) return null;
  if (env.CLOUD_VOLUMES !== "1" || !env.CLOUD_BUCKET || !env.SYNC_VOLUME || !env.SHARE_DB || !env.SYNC_URL_KEY) return no(404, "missing", "not found");
  const path = url.pathname.slice(PREFIX.length).split("/");

  // (the token: the one route the cookie alone opens, same-origin only)
  if (req.method === "GET" && path.length === 1 && path[0] === "token") {
    if (!sameOrigin(req, url)) return no(403, "forbidden", "this site's pages only");
    const who = await sessionOf(req, env);
    if (!who) return no(401, "forbidden", "sign in");
    if (!allowed(env, who.id)) return no(404, "missing", "not found");
    const expires = Date.now() + CLOUD.tokenMs;
    return json(200, { token: await tokenFor(env.SYNC_URL_KEY, who.session, expires), expires_ms: expires });
  }
  const a = await authed(req, env, url);
  if (a instanceof Response) return a;
  const { owner } = a, member = { device: a.device };
  const vol = (vid: string) => env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName("vol:" + vid));
  const mine = () => env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName("own:" + owner));

  // (the account's own volume, its My files: one object per account keeps it; a claim names a volume the account owns,
  //  checked here first, and the first claim stays)
  if (path.length === 1 && path[0] === "own") {
    const reg = mine();
    if (req.method === "GET") return json(200, { ...(await reg.ownVolume({ owner })), account: owner });
    if (req.method !== "POST") return no(405, "invalid", "method");
    // (set once and for good, so only for the account the page names: authed has checked it is this session's)
    if (req.headers.get(ACCOUNT_HEADER) === null) return no(400, "invalid", ACCOUNT_HEADER + ": the account this volume is claimed for");
    const b = await body(req);
    if (b instanceof Response) return b;
    if (typeof b.vid !== "string" || !VID.test(b.vid)) return no(400, "invalid", "vid");
    const h = await vol(b.vid).head({ owner });
    if ("error" in h) return fromVol(h, () => json(200, {}));
    return fromVol(await reg.claimOwnVolume({ owner, vid: b.vid }), (v) => json(200, { ...v, account: owner }));
  }
  if (path[0] !== "volumes") return no(404, "missing", "not found");
  if (path.length === 1) {
    if (req.method !== "POST") return no(405, "invalid", "method");
    const b = await body(req);
    if (b instanceof Response) return b;
    const vid = randomId(), reg = mine();
    // (its row first, so a creation that dies anywhere below is still found by its id)
    await reg.volumeIntent({ owner, vid });
    const made = await vol(vid).create({ owner, vid, device: member.device, sealed_meta: b.sealed_meta as string, config: b.config as string, key_commitment: b.key_commitment as string, key: b.key === undefined ? undefined : (b.key as string) });
    // (the volume is made, or refused, whatever becomes of its row: one left "creating" is settled by the sweep, which
    // asks the volume itself)
    const settle = "ok" in made ? reg.volumeLive({ owner, vid }) : made.error.status === 400 ? reg.volumeRefused({ owner, vid }) : null;
    await settle?.catch(() => {});
    return fromVol(made, (v) => json(201, v));
  }
  const vid = path[1];
  if (!VID.test(vid)) return no(404, "missing", "not found");
  const rest = path.slice(2).join("/");
  if (req.method === "GET" && rest === "head") return fromVol(await vol(vid).head({ owner }), (v) => json(200, v));
  if (req.method === "GET" && rest === "keys") return fromVol(await vol(vid).keyIds({ owner }), (v) => json(200, v));
  if (req.method === "POST" && rest === "pushes") {
    const b = await body(req);
    if (b instanceof Response) return b;
    return fromVol(await vol(vid).push({ owner, device: member.device, base_generation: b.base_generation as number }), (v) => json(201, v));
  }
  if (req.method === "POST" && path.length === 5 && path[2] === "pushes" && path[4] === "renew") {
    const b = await body(req, true);
    if (b instanceof Response) return b;
    return fromVol(await vol(vid).renew({ owner, device: member.device, push_id: path[3] }), (v) => json(200, v));
  }
  if (req.method === "PUT" && path.length === 6 && path[2] === "pushes" && path[4] === "objects") {
    // (the lease first: live, this device's, on this account's volume; then the bytes)
    const lease = await vol(vid).lease({ owner, device: member.device, push_id: path[3] });
    if ("error" in lease) return fromVol(lease, () => json(200, {}));
    return putStaged(env.CLOUD_BUCKET, vid, path[3], path[5], req, testMode(env) && env.TEST_CLOUD_PUT_MS ? Number(env.TEST_CLOUD_PUT_MS) : CLOUD.putMs);
  }
  // (A2: direct R2 access, signed here from the parent token; 503 naming the variable while it isn't configured)
  if (req.method === "POST" && rest === "credentials") {
    const b = await body(req);
    if (b instanceof Response) return b;
    if (b.mode !== "read") return no(400, "invalid", "mode: only read");
    const c = r2Config(env);
    if ("missing" in c) return no(503, "unavailable", `direct storage access isn't configured (${c.missing})`);
    // (ownership first, as for reads through the Worker)
    const h = await vol(vid).head({ owner });
    if ("error" in h) return fromVol(h, () => json(200, {}));
    return json(200, await readCredential(c.ok, vid));
  }
  if (req.method === "POST" && rest === "read-urls") {
    const b = await body(req);
    if (b instanceof Response) return b;
    const objects = b.objects;
    if (!Array.isArray(objects) || objects.length < 1 || objects.length > UPLOAD_URLS_MAX) return no(400, "invalid", `objects: 1 to ${UPLOAD_URLS_MAX}`);
    for (const o of objects as { kind?: unknown; id?: unknown }[]) {
      const good = o && typeof o === "object" && (o.kind === "config" ? o.id === undefined : ["data", "index", "snapshots", "keys"].includes(o.kind as string) && typeof o.id === "string" && HEX64.test(o.id));
      if (!good) return no(400, "invalid", "an object: {kind: data|index|snapshots|keys, id: 64 hex} or {kind: config}");
    }
    const c = r2Config(env);
    if ("missing" in c) return no(503, "unavailable", `direct storage access isn't configured (${c.missing})`);
    const h = await vol(vid).head({ owner });
    if ("error" in h) return fromVol(h, () => json(200, {}));
    const urls = [];
    for (const o of objects as { kind: string; id?: string }[]) urls.push({ kind: o.kind, ...(o.id === undefined ? {} : { id: o.id }), ...(await presignGet(c.ok, vid, o.kind, o.id)) });
    return json(200, { urls });
  }
  if (req.method === "POST" && path.length === 5 && path[2] === "pushes" && path[4] === "upload-urls") {
    const b = await body(req);
    if (b instanceof Response) return b;
    const objects = b.objects;
    if (!Array.isArray(objects) || objects.length < 1 || objects.length > UPLOAD_URLS_MAX) return no(400, "invalid", `objects: 1 to ${UPLOAD_URLS_MAX}`);
    const seen = new Set<string>();
    for (const o of objects as { name?: unknown; size?: unknown }[]) {
      if (!o || typeof o !== "object" || typeof o.name !== "string" || !HEX64.test(o.name) || seen.has(o.name)) return no(400, "invalid", "an object's name: 64 hex, each once");
      if (!Number.isSafeInteger(o.size) || (o.size as number) < 1 || (o.size as number) > CLOUD.objectMax) return no(413, "limit", "an object is 1 byte to 64 MiB");
      seen.add(o.name);
    }
    const c = r2Config(env);
    if ("missing" in c) return no(503, "unavailable", `direct storage access isn't configured (${c.missing})`);
    // (the lease: live, this device's, on this account's volume, as for the proxy PUT)
    const lease = await vol(vid).lease({ owner, device: member.device, push_id: path[3] });
    if ("error" in lease) return fromVol(lease, () => json(200, {}));
    // (each URL expires by the lease's end as it stands now: renew the lease, then ask again)
    const now = Date.now();
    if (lease.ok.until_ms - now < 1000) return no(410, "gone", "this push's lease ends too soon: renew it first");
    const urls = [];
    for (const o of objects as { name: string; size: number }[]) urls.push({ name: o.name, ...(await presignPut(c.ok, vid, path[3], o.name, o.size, now, lease.ok.until_ms)) });
    return json(200, { urls });
  }
  if (req.method === "GET" && path[2] === "objects") {
    // (ownership first: the head call answers 403/404 for a volume that isn't this account's)
    const h = await vol(vid).head({ owner });
    if ("error" in h) return fromVol(h, () => json(200, {}));
    const [kind, id] = [path[3], path[4]];
    if (path.length === 4 && kind === "config") return getObject(env.CLOUD_BUCKET, keys.config(vid), req);
    if (path.length !== 5 || !HEX64.test(id ?? "")) return no(404, "missing", "not found");
    const key = kind === "data" ? keys.data(vid, id) : kind === "index" ? keys.index(vid, id) : kind === "snapshots" ? keys.snapshot(vid, id) : kind === "keys" ? keys.key(vid, id) : null;
    if (!key) return no(404, "missing", "not found");
    return getObject(env.CLOUD_BUCKET, key, req);
  }
  if (req.method === "POST" && rest === "commit") {
    const b = await body(req);
    if (b instanceof Response) return b;
    return fromVol(
      await vol(vid).commit({ owner, device: member.device, push_id: b.push_id as string, base_generation: b.base_generation as number, snapshot: b.snapshot as string, index: b.index as string[], packs: b.packs as string[], locator: b.locator, declared_bytes: b.declared_bytes as number, on_conflict: b.on_conflict as string | undefined }),
      (v) => json(200, v),
    );
  }
  return no(404, "missing", "not found");
}
