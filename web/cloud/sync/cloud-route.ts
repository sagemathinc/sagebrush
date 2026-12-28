// /api/cloud/v1: a cloud volume from the browser (plans/cloud-drive-interfaces.md §1–§3; the DEV subset of A1).  A device
// reaches R2 two ways: through this Worker (the staging PUT and the object GETs below), or directly with A2's presigned
// staging PUTs and read credentials (./r2-auth.mjs; 503 until the R2 values are set).  DEV only: every route answers 404 unless CLOUD_VOLUMES
// is "1" and the bucket and the volume objects are bound, and the account may sync (the sync allowlist).
//
// Every request (all of them, not only the first):
//   - is same-origin (Origin, or Sec-Fetch-Site for a GET that has none) and answers with no CORS headers;
//   - carries the session cookie AND, in Authorization, this session's own cloud token (GET /api/cloud/v1/token), so an
//     ambient cookie alone drives nothing;
//   - comes from a member device, asked of the account's key chain each time (memberOf). While the account has no
//     chain, a session is a device. Once it has one, only the chain's current devices are: such a token is given for a
//     device's signature (POST token), and a removed device's token stops working with its removal;
//   - names a volume its account owns (the volume's object checks, on every call);
//   - may say which account the page is for, in x-sagebrush-account (the account's hash): refused (403 "account") when
//     the session is another's, so a page left open while someone else signs in does nothing as them. A claim of the
//     account's own volume must say it.
// Object keys are built here from validated parts, never taken from the request.  There is no delete route.
//
// A command-line device has no session and none of this file's sign-in: its routes and its own token are cloud-cli.ts's,
// which hands on here only the volume routes it lists.
//
//   GET  /api/cloud/v1/token                                   {token, expires_ms}; or, for an account with a key
//                                                              chain, {challenge, expires_ms}, for a device to sign
//   GET  /api/cloud/v1/token?empty                             {empty: true} if nothing was ever stored for an account with a
//                                                              key chain; else, or where that can't be told, {}
//   POST /api/cloud/v1/token                                   {device, challenge, sig} -> {token, expires_ms}
//   POST /api/cloud/v1/volumes                                 {sealed_meta, config (base64), key_commitment, key? (base64)}
//                                                              -> {vid, generation, key?: the key file's id}
//                                                              (409 "limit" at VOLUME.perAccount of them)
//   GET  /api/cloud/v1/volumes/<vid>/head                      {snapshot, generation, etag, index, locator, sealed_meta}
//   GET  /api/cloud/v1/volumes/<vid>/usage                     {bytes, generation}: what it takes in storage, as stored
//   GET  /api/cloud/v1/volumes/<vid>/keys                      {keys: [key file ids]}
//   POST /api/cloud/v1/volumes/<vid>/pushes                    {base_generation, bytes?, deletes?} -> {push_id, lease_ms, stored, stored_max}, or 507 or
//                                                              429 {error: {code: "full", full}} (cloud-limits.ts)
//   POST /api/cloud/v1/volumes/<vid>/pushes/<push>/renew       {lease_ms}
//   PUT  /api/cloud/v1/volumes/<vid>/pushes/<push>/objects/<sha256>   the object's bytes (at most 64 MiB; the proxy path)
//   POST /api/cloud/v1/volumes/<vid>/pushes/<push>/upload-urls {objects: [{name, size}]} -> {urls: [{name, url, headers,
//                                                              expires_ms}]}: presigned single-part PUTs to staging (A2)
//   POST /api/cloud/v1/volumes/<vid>/read-urls                 {objects: [{kind, id?}]} -> {urls: [{kind, id, url,
//                                                              expires_ms}]}: presigned GETs, the browser's reads (A2)
//   POST /api/cloud/v1/volumes/<vid>/credentials               {mode: "read"} -> a read credential (A2; CLI and devices)
//   GET  /api/cloud/v1/volumes/<vid>/objects/<data|index|snapshots|keys>/<sha256>, .../objects/config,
//                                                              .../objects/locator/<object>/<shard>   (one Range at most)
//   POST /api/cloud/v1/volumes/<vid>/commit                    {push_id, base_generation, snapshot, index, packs, locator,
//                                                               declared_bytes, on_conflict, leave} -> {generation}; 409
//                                                              {head}; 400 "unnamed" if it leaves staged objects unnamed,
//                                                              unless leave is true.
//                                                              locator: "keep" (HEAD's; or left out), null, or this
//                                                              push's own set
//   POST /api/cloud/v1/volumes/<vid>/pushes/<push>/locator     {object, shards: [{shard, sha256}]} -> {stored, kept}: staged
//                                                              locator shards put in place (volume.ts, the locator)
//   POST /api/cloud/v1/volumes/<vid>/locator                   {push_id, locator: {set, p, covers}} -> {generation},
//                                                              unchanged; 409 {head}: a compaction
//   WS   /api/cloud/v1/volumes/<vid>/feed?since=<generation>   {type: "head", generation, snapshot, device, time_ms}: each
//                                                              new HEAD, and HEAD as it is if since is another (or absent).
//                                                              The token is the second subprotocol, after FEED_PROTOCOL
//   GET  /api/cloud/v1/own                                     {vid: the account's own volume ("My files"), or null,
//                                                              account: whose it is (the account's hash)}
//   POST /api/cloud/v1/own                                     {vid: one of the account's volumes} -> {vid, account}:
//                                                              claimed as its own if it has none, else the one it has
//                                                              (set once); x-sagebrush-account required.  With a key
//                                                              chain, only a volume whose key is in it is the account's
//                                                              own: another counts as none, and can't be claimed
//   GET  /api/cloud/v1/feed                                    a WebSocket told of each commit to a volume of the
//                                                              account (feed.ts). A browser can set no header on one, so
//                                                              the token and the account are offered as subprotocols,
//                                                              beside its own: "token.<token>", "account.<hash>", both
//                                                              required
import { sessionOf, type ShareEnv } from "../share/server.ts";
import { accountHash, hmacHex, same } from "../../sync-protocol/protocol.ts";
import { allowed, testMode } from "../../sync/env.ts";
import { LOC_SHARD, r2Config, readCredential, presignGet, presignPut } from "./r2-auth.mjs";
import { FEED_PROTOCOL, HEX64, VID, keys, randomId, type CloudBucket, type VolResult, type VolumeEnv, type SyncVolume } from "./volume.ts";
import type { Namespace } from "../../sync/env.ts";
import type { SyncAccount } from "./account.ts";
import type { CliEnv } from "./cli-on.ts";
import { handleCli, isCli } from "./cloud-cli.ts";
import { ACCOUNT_FEED, FEED_ACCOUNT, FEED_TOKEN } from "./feed.ts";

export const CLOUD = {
  /** one object's bytes at most (packs are capped at 64 MiB on the page) */
  objectMax: 64 << 20,
  /** a request's JSON body at most */
  jsonMax: 256 * 1024,
  /** a proxied PUT's whole time (as an upload URL's life): a purge counts on it ending (VOLUME.settleMs) */
  putMs: 10 * 60_000,
  /** a cloud token's life */
  tokenMs: 15 * 60_000,
  /** how long a device has to sign its challenge */
  challengeMs: 2 * 60_000,
};
const PREFIX = "/api/cloud/v1/";
/** the account a page's request is for (its hash) */
const ACCOUNT_HEADER = "x-sagebrush-account";
// (an intersection, as server.ts's Env: SyncEnv and ShareEnv each type SYNC_ACCOUNT by the calls they make)
export type CloudEnv = VolumeEnv & ShareEnv & CliEnv & {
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
export const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { ...HEADERS, "content-type": "application/json" } });
// (errors name no key and no other volume: a code and a fixed sentence)
export const no = (status: number, code: string, message: string) => json(status, { error: { code, message } });
const fromVol = <T>(r: VolResult<T>, ok: (v: T) => Response): Response => {
  if ("ok" in r) return ok(r.ok);
  const e = r.error;
  return json(e.status, { error: { code: e.code, message: e.message, ...(e.full ? { full: e.full } : {}) }, ...(e.head ? { head: e.head } : {}) });
};

/** Whether the request comes from this site's own pages: Origin, or (a GET may carry none) Sec-Fetch-Site. */
function sameOrigin(req: Request, url: URL): boolean {
  const o = req.headers.get("origin");
  if (o !== null) return o === url.origin;
  return req.method === "GET" && req.headers.get("sec-fetch-site") === "same-origin";
}

/** `<expires_ms>.<hmac>`: a value of one kind the server made for one session (its hash, never the cookie's value). */
const sealFor = async (key: string, kind: string, session: string, expires: number) => `${expires}.${await hmacHex(key, `${kind}\n${session}\n${expires}`)}`;
/** Whether `v` is one of that kind, for that session, made to last at most `life` and not lapsed. */
async function sealOk(key: string, kind: string, session: string, v: string, life: number): Promise<boolean> {
  const m = /^(\d{1,16})\.([0-9a-f]{64})$/.exec(v);
  if (!m) return false;
  const exp = Number(m[1]);
  if (!(exp > Date.now()) || exp > Date.now() + life + 60_000) return false;
  return same((await sealFor(key, kind, session, exp)).split(".")[1], m[2]);
}
/** A cloud token's kind: a session's (device null) or, `<device>.` before it, one of the account's devices'. */
const tokenKind = (device: string | null) => (device === null ? "cloud-v1" : `cloud-device-v1\n${device}`);
const tokenFor = async (key: string, session: string, device: string | null, expires: number) => (device === null ? "" : device + ".") + (await sealFor(key, tokenKind(device), session, expires));
/** The device a request's cloud token names (null: a session's own token) and when it lapses, or false when it isn't
 *  this session's. */
async function tokenOf(key: string, session: string, header: string | null): Promise<{ device: string | null; expires: number } | false> {
  const m = /^Bearer (?:([a-z2-7]{26})\.)?(\d{1,16}\.[0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  const device = m[1] ?? null;
  return (await sealOk(key, tokenKind(device), session, m[2], CLOUD.tokenMs)) ? { device, expires: Number(m[2].split(".")[0]) } : false;
}

/** The account couldn't say what a device is to it: nothing is decided, and the same request may be sent again. */
export const unsaid = () => no(503, "unavailable", "this device's membership couldn't be checked; try again");
export const accountOf = (env: CloudEnv, owner: string) => {
  const ns = env.SYNC_ACCOUNT as unknown as Namespace<SyncAccount>;
  return ns.get(ns.idFromName("acct:" + owner));
};
/**
 * The device a request comes from (§3: every call re-checks live membership), by what its token names and what the
 * account's key chain says now.  No chain: the session is the device, under an id made from it.  A chain: a current
 * device, under its own id; one the chain doesn't have now is "removed".  "stale": a token from the other side of the
 * chain's beginning (or of the account's deletion), for which another is to be fetched.  "unknown": the account can't say.  A member device may reach every
 * volume of its account; one granted some volumes only (§1b) comes with the first such grant.
 */
export async function memberOf(env: CloudEnv, who: { session: string; owner: string; device: string | null }): Promise<{ device: string } | "removed" | "stale" | "unknown"> {
  const is = await accountOf(env, who.owner).cloudDevice({ device: who.device }).catch(() => null);
  if (is === null) return "unknown";
  if (is === "session") return who.device === null ? { device: (await hmacHex(env.SYNC_URL_KEY!, `cloud-device\n${who.session}`)).slice(0, 32) } : "stale";
  if (who.device === null) return "stale";
  return is === "current" ? { device: who.device } : "removed";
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

export async function body(req: Request, allowEmpty = false, max = CLOUD.jsonMax): Promise<Record<string, unknown> | Response> {
  const cl = req.headers.get("content-length");
  if (req.headers.get("transfer-encoding") || cl === null || !/^\d{1,9}$/.test(cl)) return no(411, "invalid", "a length is required");
  if (Number(cl) > max) return no(400, "invalid", "a JSON body");
  if (allowEmpty && Number(cl) === 0) return {};
  try {
    const t = await req.text();
    if (t.length <= max) {
      const v = JSON.parse(t);
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    }
  } catch {}
  return no(400, "invalid", "a JSON body");
}

/** The cloud token (as "Bearer <token>") and the page's account, as a request gives them. */
type Said = { token: string | null; account: string | null };
function saidBy(req: Request): Said {
  const account = req.headers.get(ACCOUNT_HEADER);
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return { token: req.headers.get("authorization"), account };
  // (a browser's WebSocket can't send Authorization: its token is offered as a subprotocol, and only there)
  const offered = offeredBy(req);
  return { token: offered.length === 2 && offered[0] === FEED_PROTOCOL ? "Bearer " + offered[1] : null, account };
}
/** …and as the account's feed's upgrade does, both in its subprotocols; null when it isn't one of ours. */
function saidByFeed(req: Request): Said | null {
  const offered = offeredBy(req);
  const one = (start: string) => offered.find((x) => x.startsWith(start))?.slice(start.length);
  const token = one(FEED_TOKEN), account = one(FEED_ACCOUNT);
  return offered.includes(ACCOUNT_FEED) && token && account ? { token: "Bearer " + token, account } : null;
}
const offeredBy = (req: Request) => (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((x) => x.trim());

/**
 * One request's authority, for every route that names a volume (this file's and A2's): same-origin, the session, this
 * session's cloud token, and the device-membership hook; the account's hash, which each volume call checks against the
 * volume's owner.  A Response when it fails.
 */
export async function authed(req: Request, env: CloudEnv, url: URL, said: Said = saidBy(req)): Promise<{ who: { id: string; session: string; expires: number }; owner: string; device: string; tokenDevice: string | null; until: number } | Response> {
  if (!sameOrigin(req, url)) return no(403, "forbidden", "this site's pages only");
  const who = await sessionOf(req, env);
  if (!who) return no(401, "forbidden", "sign in");
  if (!allowed(env, who.id)) return no(404, "missing", "not found");
  const token = await tokenOf(env.SYNC_URL_KEY!, who.session, said.token);
  if (token === false) return no(401, "forbidden", "a cloud token is required");
  const owner = await accountHash(who.id), page = said.account;
  // (the account the page is for, when it says: never another one's session's)
  if (page !== null && page !== owner) return no(403, "account", "another account is signed in here now: reload this page");
  const member = await memberOf(env, { session: who.session, owner, device: token.device });
  if (member === "stale") return no(401, "forbidden", "a new cloud token is required");
  if (member === "unknown") return unsaid();
  if (member === "removed") return no(403, "removed", "this browser was removed from the account's devices: set it up again from another of them (Storage panel)");
  return { who, owner, device: member.device, tokenDevice: token.device, until: Math.min(token.expires, who.expires * 1000) };
}

/** Whether a volume may be the account's own: with a key chain, its key is in it. Null: the account can't say. (Only a
 *  device of the chain gets this far once there is one, so a session's own token says there is none.) */
async function inChain(env: CloudEnv, a: Exclude<Awaited<ReturnType<typeof authed>> | Awaited<ReturnType<typeof handleCli>>, Response>, vid: string): Promise<boolean | null> {
  if (a.who && a.tokenDevice === null) return true;
  const r = await accountOf(env, a.owner).e2eVolumeKeys({ account: a.who ? a.who.id : a.account, volume: vid }).catch(() => null);
  return r === null || "error" in r ? null : r.ok.keys.length > 0;
}

/** /api/cloud/v1/*, or null for any other path. */
export async function handleCloud(req: Request, env: CloudEnv): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith(PREFIX)) return null;
  if (env.CLOUD_VOLUMES !== "1" || !env.CLOUD_BUCKET || !env.SYNC_VOLUME || !env.SYNC_ACCOUNT || !env.SHARE_DB || !env.SYNC_URL_KEY) return no(404, "missing", "not found");
  const path = url.pathname.slice(PREFIX.length).split("/");

  // (the token: the one route the cookie alone opens, same-origin only)
  if (!isCli(req, path.join("/")) && (req.method === "GET" || req.method === "POST") && path.length === 1 && path[0] === "token") {
    if (!sameOrigin(req, url)) return no(403, "forbidden", "this site's pages only");
    const who = await sessionOf(req, env);
    if (!who) return no(401, "forbidden", "sign in");
    if (!allowed(env, who.id)) return no(404, "missing", "not found");
    const key = env.SYNC_URL_KEY, account = accountOf(env, await accountHash(who.id));
    const expires = Date.now() + CLOUD.tokenMs;
    if (req.method === "GET") {
      const is = await account.cloudDevice({ device: null }).catch(() => null);
      if (is === null) return unsaid();
      if (is === "session") return json(200, { token: await tokenFor(key, who.session, null, expires), expires_ms: expires });
      // (a browser with no keys of this account asks whether there is anything yet that it can't open. It hides a question,
      //  no more: keys and volumes are decided as ever. What can't be told is left out)
      if (url.searchParams.has("empty")) {
        const none = await Promise.all([account.cloudNever(), env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName("own:" + (await accountHash(who.id)))).neverStored({ owner: await accountHash(who.id) })]).then((x) => x.every((y) => y === true), () => false);
        return json(200, none ? { empty: true } : {});
      }
      const until = Date.now() + CLOUD.challengeMs;
      return json(200, { challenge: await sealFor(key, "cloud-challenge-v1", who.session, until), expires_ms: until });
    }
    const b = await body(req);
    if (b instanceof Response) return b;
    // (the challenge first: this session's and not lapsed, so a signature made for another session is never even checked)
    if (typeof b.challenge !== "string" || !(await sealOk(key, "cloud-challenge-v1", who.session, b.challenge, CLOUD.challengeMs))) return no(401, "forbidden", "a new challenge is required");
    const proved = await account.cloudProof({ account: who.id, device: b.device, challenge: b.challenge, sig: b.sig }).catch(() => null);
    if (proved === null) return unsaid();
    if ("error" in proved) {
      const c = proved.error.code;
      return c === "invalid" ? no(400, "invalid", "send {device, challenge, sig}") : c === "rate" ? no(429, "rate", "too many cloud tokens; wait") : c === "forbidden" ? no(403, "forbidden", "sync is off for this account") : no(503, "unavailable", "this device couldn't be checked; try again");
    }
    if (!proved.ok) return no(403, "device", "this browser isn't one of this account's devices: set it up from another of them (Storage panel)");
    return json(200, { token: await tokenFor(key, who.session, b.device as string, expires), expires_ms: expires });
  }
  // (the account's own object holds the feed. It trusts only these headers, and only this Worker reaches it: none of the
  //  client's own go on)
  // (a command-line device's request goes on to handleCli, which refuses it: the feed is a session's, and ends with it)
  if (path.length === 1 && path[0] === "feed" && !isCli(req, "feed")) {
    if (req.method !== "GET") return no(405, "invalid", "method");
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return no(426, "invalid", "a WebSocket upgrade");
    // (a browser always says where a socket comes from)
    if (req.headers.get("origin") === null) return no(403, "forbidden", "this site's pages only");
    const said = saidByFeed(req);
    if (!said) return no(400, "invalid", "the feed's subprotocols: its own, the token's and the account's");
    const a = await authed(req, env, url, said);
    if (a instanceof Response) return a;
    return env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName("own:" + a.owner)).fetch(new Request(url.origin + url.pathname, { headers: { upgrade: "websocket", "x-feed-account": a.who.id, "x-feed-owner": a.owner, "x-feed-session": a.who.session, "x-feed-expires": String(a.who.expires * 1000), ...(a.tokenDevice === null ? {} : { "x-feed-device": a.tokenDevice }) } }));
  }
  const a = isCli(req, path.join("/")) ? await handleCli(req, env, url, path) : await authed(req, env, url);
  if (a instanceof Response) return a;
  const { owner } = a, member = { device: a.device };
  const vol = (vid: string) => env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName("vol:" + vid));
  const mine = () => env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName("own:" + owner));

  // (the account's own volume, its My files: one object per account keeps it; a claim names a volume the account owns,
  //  checked here first, and the first claim stays)
  if (path.length === 1 && path[0] === "own") {
    const reg = mine(), had = (await reg.ownVolume({ owner })).vid;
    const keyed = had === null ? false : await inChain(env, a, had);
    if (keyed === null) return unsaid();
    if (req.method === "GET") return json(200, { vid: keyed ? had : null, account: owner });
    if (req.method !== "POST") return no(405, "invalid", "method");
    // (set once and for good, so only for the account the page names: authed has checked it is this session's)
    if (req.headers.get(ACCOUNT_HEADER) === null) return no(400, "invalid", ACCOUNT_HEADER + ": the account this volume is claimed for");
    const b = await body(req);
    if (b instanceof Response) return b;
    if (typeof b.vid !== "string" || !VID.test(b.vid)) return no(400, "invalid", "vid");
    const h = await vol(b.vid).head({ owner });
    if ("error" in h) return fromVol(h, () => json(200, {}));
    const kept = await inChain(env, a, b.vid);
    if (kept === null) return unsaid();
    if (!kept) return no(409, "conflict", "this volume's key isn't in the account's key chain");
    return fromVol(await reg.claimOwnVolume({ owner, vid: b.vid, ...(had !== null && !keyed ? { over: had } : {}) }), (v) => json(200, { ...v, account: owner }));
  }
  if (path[0] !== "volumes") return no(404, "missing", "not found");
  if (path.length === 1) {
    if (req.method !== "POST") return no(405, "invalid", "method");
    const b = await body(req);
    if (b instanceof Response) return b;
    const vid = randomId(), reg = mine();
    // (its row first, so a creation that dies anywhere below is still found by its id)
    const intent = await reg.volumeIntent({ owner, vid });
    if ("error" in intent) return fromVol(intent, () => json(200, {}));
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
  if (req.method === "GET" && rest === "feed") {
    // (a session's only: CLI_ROUTES doesn't list the feed, and a command-line device has no session for it to end with)
    if (!a.who) return no(403, "forbidden", "this isn't open to a command-line device");
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return no(426, "invalid", "a WebSocket upgrade");
    const since = url.searchParams.get("since");
    if (since !== null && !/^\d{1,15}$/.test(since)) return no(400, "invalid", "since: a generation");
    // (whose the socket is, checked above; the volume trusts only these, which only this Worker can send it)
    const h = { upgrade: "websocket", "x-cloud-owner": owner, "x-cloud-account": a.who.id, "x-cloud-session": a.who.session, "x-cloud-device": member.device, "x-cloud-until": String(a.until), "x-cloud-since": since ?? "-1" };
    return vol(vid).fetch(new Request("https://volume/feed", { headers: h }));
  }
  if (req.method === "GET" && rest === "head") return fromVol(await vol(vid).head({ owner }), (v) => json(200, v));
  if (req.method === "GET" && rest === "usage") return fromVol(await vol(vid).usage({ owner }), (v) => json(200, v));
  if (req.method === "GET" && rest === "keys") return fromVol(await vol(vid).keyIds({ owner }), (v) => json(200, v));
  if (req.method === "POST" && rest === "pushes") {
    const b = await body(req);
    if (b instanceof Response) return b;
    return fromVol(await vol(vid).push({ owner, device: member.device, base_generation: b.base_generation as number, bytes: b.bytes as number | undefined, deletes: b.deletes === true }), (v) => json(201, v));
  }
  if (req.method === "POST" && path.length === 5 && path[2] === "pushes" && path[4] === "renew") {
    const b = await body(req, true);
    if (b instanceof Response) return b;
    return fromVol(await vol(vid).renew({ owner, device: member.device, push_id: path[3] }), (v) => json(200, v));
  }
  if (req.method === "PUT" && path.length === 6 && path[2] === "pushes" && path[4] === "objects") {
    // (the lease first: live, this device's, on this account's volume; then the bytes)
    const size = Number(req.headers.get("content-length"));
    // (one of no length, or too long, is refused below)
    const counts = HEX64.test(path[5]) && Number.isSafeInteger(size) && size > 0 && size <= CLOUD.objectMax;
    const lease = await vol(vid).lease({ owner, device: member.device, push_id: path[3], ...(counts ? { objects: [{ name: path[5], size }] } : {}) });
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
      const good = o && typeof o === "object" && (o.kind === "config" ? o.id === undefined : typeof o.id === "string" && (o.kind === "locator" ? LOC_SHARD : HEX64).test(o.id) && ["data", "index", "snapshots", "keys", "locator"].includes(o.kind as string));
      if (!good) return no(400, "invalid", "an object: {kind: data|index|snapshots|keys, id: 64 hex}, {kind: locator, id: <object>/<shard>} or {kind: config}");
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
    const lease = await vol(vid).lease({ owner, device: member.device, push_id: path[3], objects: (objects as { name: string; size: number }[]).map(({ name, size }) => ({ name, size })) });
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
    const shard = path.slice(4).join("/");
    if (kind === "locator" && LOC_SHARD.test(shard)) return getObject(env.CLOUD_BUCKET, keys.locator(vid) + shard, req);
    if (path.length !== 5 || !HEX64.test(id ?? "")) return no(404, "missing", "not found");
    const key = kind === "data" ? keys.data(vid, id) : kind === "index" ? keys.index(vid, id) : kind === "snapshots" ? keys.snapshot(vid, id) : kind === "keys" ? keys.key(vid, id) : null;
    if (!key) return no(404, "missing", "not found");
    return getObject(env.CLOUD_BUCKET, key, req);
  }
  if (req.method === "POST" && path.length === 5 && path[2] === "pushes" && path[4] === "locator") {
    const b = await body(req);
    if (b instanceof Response) return b;
    return fromVol(await vol(vid).locatorShards({ owner, device: member.device, push_id: path[3], object: b.object, shards: b.shards }), (v) => json(200, v));
  }
  if (req.method === "POST" && rest === "locator") {
    const b = await body(req);
    if (b instanceof Response) return b;
    return fromVol(await vol(vid).setLocator({ owner, device: member.device, push_id: b.push_id as string, locator: b.locator }), (v) => json(200, v));
  }
  if (req.method === "POST" && rest === "commit") {
    const b = await body(req);
    if (b instanceof Response) return b;
    return fromVol(
      await vol(vid).commit({ owner, device: member.device, push_id: b.push_id as string, base_generation: b.base_generation as number, snapshot: b.snapshot as string, index: b.index as string[], packs: b.packs as string[], locator: b.locator, declared_bytes: b.declared_bytes as number, on_conflict: b.on_conflict as string | undefined, leave: b.leave }),
      (v) => json(200, v),
    );
  }
  return no(404, "missing", "not found");
}
