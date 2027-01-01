// Cloud volumes' direct R2 access (plans/cloud-drive-interfaces.md §2, A2): what a device gets to read its volume and
// to upload a push's staged objects straight to R2, never through the Worker, all signed here from the parent token's
// S3 key (Worker secrets R2_ACCOUNT_ID, R2_PARENT_ACCESS_KEY_ID, R2_PARENT_SECRET_ACCESS_KEY; bucket-scoped, Object
// Read & Write on the site's own bucket only: DEV's sagebrush-cloud-dev, or the one CLOUD_BUCKET_NAME names).  The
// parent secret never leaves the Worker: no response carries it, and nothing derived from it outlives minutes.
//
// - A read credential (readCredential): R2's temporary credential, signed locally (Cloudflare's local signing of R2
//   temporary credentials: an HS256 JWT over the parent secret naming the bucket, the exact S3 actions and the exact
//   paths), for GetObject and HeadObject only, on one volume's canonical objects only (its data/, index/, snapshots/,
//   keys/, before/ and sbx/ prefixes, its config and its HEAD), at most 15 minutes.  No write, no delete, no list, no staging,
//   no other volume: R2 refuses anything else.  The same scheme as the GPU control plane's storage mints
//   (sagebrush-gpu packages/control/src/r2.ts).
// - A read URL (presignGet): one SigV4 presigned GET per canonical object of one volume, at most 10 minutes, only
//   host signed, so the browser may add one Range header.  Browsers read this way (no Authorization header, so the
//   bucket's CORS policy allows only content-type, range and x-amz-checksum-sha256); the read credential is for the
//   CLI and other devices, which don't go through CORS.
// - An upload URL (presignPut): one SigV4 presigned single-part PUT per staged object, to up/<vid>/<push>/<name> only,
//   at most 10 minutes, with content-length and x-amz-checksum-sha256 (the object's name, as base64) among the signed
//   headers, so a client can neither send other bytes under the name nor drop the checksum: R2 refuses the PUT.
//   Staging is the only place a device writes; the volume's object verifies and copies at commit (volume.ts).
//
// Rotation (the parent token expires; proposed Mar 13 2027): make a new bucket-scoped token, `wrangler secret put` the
// two R2_PARENT_* values on the site's Worker (sagebrush-site-dev; production's is sagebrush-site), confirm by
// `wrangler secret list` names only (values never in a log or chat), then on DEV give the DEV deploy owner the new live
// version id: the next DEV deploy must be dispatched with ack_version=<that id>.  Credentials and URLs already handed out stop working when the old token is revoked.

const ACCOUNT = /^[0-9a-f]{32}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
// (R2's S3 credentials: the access key id is the API token's id, 32 hex; the secret is the SHA-256 of the token's
// value, 64 hex.  Anything else is a misconfiguration, answered 503)
const KEY_ID = /^[0-9a-f]{32}$/;
const SECRET = /^[0-9a-f]{64}$/;
const VID = /^[a-z2-7]{26}$/;
const PUSH = /^[a-z2-7]{26}$/;
const HEX64 = /^[0-9a-f]{64}$/;
/** a locator shard's id, <object>/<name>: an index file's delta has two-digit names, a set's have two to four (the first
 *  digits of a keyed hash of the blob ids a shard holds) */
export const LOC_SHARD = /^(?:[0-9a-f]{64}\/[0-9a-f]{2}|set-[0-9a-f]{32}\/[0-9a-f]{2,4})$/;

export const R2_AUTH = {
  /** a read credential's life at most (condition 1: reads at most 15 minutes) */
  readMs: 15 * 60_000,
  /** an upload URL's life at most */
  putS: 600,
  /** a read URL's life at most */
  getS: 600,
  /** a delete batch's credential */
  deleteMs: 60_000,
};

/**
 * The R2 signing configuration from the Worker's env: `{ ok }` when every value is well formed, else `{ missing }`
 * naming the first variable that is absent or malformed (its name only, never a value), so the routes fail closed.
 * `bucket`: the one requests are signed for: DEV's own, and elsewhere the one the site's config names.
 */
export function r2Config(env, bucket = env?.SHARE_DEV === "1" ? "sagebrush-cloud-dev" : env?.CLOUD_BUCKET_NAME) {
  const checks = [
    ["R2_ACCOUNT_ID", ACCOUNT],
    ["R2_PARENT_ACCESS_KEY_ID", KEY_ID],
    ["R2_PARENT_SECRET_ACCESS_KEY", SECRET],
  ];
  for (const [name, re] of checks) if (typeof env?.[name] !== "string" || !re.test(env[name])) return { missing: name };
  if (typeof bucket !== "string" || !BUCKET.test(bucket)) return { missing: "CLOUD_BUCKET_NAME" };
  return { ok: { accountId: env.R2_ACCOUNT_ID, bucket, keyId: env.R2_PARENT_ACCESS_KEY_ID, secret: env.R2_PARENT_SECRET_ACCESS_KEY } };
}

const enc = new TextEncoder();
export const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const sha256 = (s) => crypto.subtle.digest("SHA-256", typeof s === "string" ? enc.encode(s) : s);
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}
/** The bytes of a 64-hex SHA-256 as base64 (x-amz-checksum-sha256's form). */
export function checksumHeader(name) {
  if (!HEX64.test(name)) throw new RangeError("a checksum is 64 hex");
  const b = new Uint8Array(32);
  for (let i = 0; i < 32; i++) b[i] = parseInt(name.slice(2 * i, 2 * i + 2), 16);
  return btoa(String.fromCharCode(...b));
}

/** The paths a volume's read credential names: its canonical objects only (never up/, never another volume). */
export function readPaths(vid) {
  if (!VID.test(vid)) throw new RangeError("a volume id");
  const p = `v/${vid}/`;
  return { prefixPaths: ["data/", "index/", "snapshots/", "keys/", "before/", "sbx/"].map((d) => p + d), objectPaths: [p + "config", p + "HEAD"] };
}

/** The endpoint's host: <account>.r2.cloudflarestorage.com. */
export const r2Host = (c) => `${c.accountId}.r2.cloudflarestorage.com`;

/**
 * A read credential for volume `vid`, R2's temporary credential signed locally: `{endpoint, bucket, access_key_id,
 * secret_access_key, session_token, expires_ms}`.  It expires at the last whole second within `now + ttlMs`.
 */
export async function readCredential(c, vid, now = Date.now(), ttlMs = R2_AUTH.readMs) {
  if (!(ttlMs >= 1000 && ttlMs <= R2_AUTH.readMs)) throw new RangeError("a read credential lives 1 s to 15 minutes");
  return temporaryCredential(c, ["GetObject", "HeadObject"], readPaths(vid), now, ttlMs);
}

/**
 * The credential that deletes volume `vid`'s objects (./r2-delete.mjs, inside the Worker only: no route answers it):
 * DeleteObjects and nothing else, under v/<vid>/ and up/<vid>/ only, for `R2_AUTH.deleteMs`.  deleteBatch makes one per batch.
 */
export async function deleteCredential(c, vid, now = Date.now()) {
  if (!VID.test(vid)) throw new RangeError("a volume id");
  return temporaryCredential(c, ["DeleteObjects"], { prefixPaths: [`v/${vid}/`, `up/${vid}/`], objectPaths: [] }, now, R2_AUTH.deleteMs);
}

/** R2's temporary credential, signed locally: `actions` on `paths` of the bucket, until `now + ttlMs`. */
async function temporaryCredential(c, actions, paths, now, ttlMs) {
  const iat = Math.floor(now / 1000), exp = Math.floor((now + ttlMs) / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = { bucket: c.bucket, actions, paths, sub: c.accountId, iss: c.keyId, aud: r2Host(c), iat, exp };
  const signing = `${b64url(enc.encode(JSON.stringify(header)))}.${b64url(enc.encode(JSON.stringify(payload)))}`;
  const jwt = `${signing}.${b64url(await hmac(c.secret, signing))}`;
  return {
    endpoint: `https://${r2Host(c)}`,
    bucket: c.bucket,
    access_key_id: c.keyId,
    secret_access_key: hex(await sha256(jwt)),
    session_token: btoa(`jwt/${jwt}`),
    expires_ms: exp * 1000,
  };
}

/** RFC 3986 encoding as SigV4 wants it: unreserved characters kept, everything else %XX (upper case). */
function uriEncode(s, keepSlash = false) {
  const e = encodeURIComponent(s).replace(/[!'()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
  return keepSlash ? e.replace(/%2F/g, "/") : e;
}
export const amzDateOf = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * A SigV4 query-string presigned URL (the general form, checked against AWS's published example): `method` on `path`
 * (already the bucket-qualified path, unencoded) at `host`, with `headers` (lower-case names; host is added) all
 * signed, valid `expires` seconds from `amzDate` (YYYYMMDDTHHMMSSZ).
 */
export async function presign({ method, host, path, region, service = "s3", headers = {}, expires, amzDate, keyId, secret }) {
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${region}/${service}/aws4_request`;
  const h = { ...headers, host };
  const names = Object.keys(h).map((n) => n.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const q = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${keyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": names.join(";"),
  };
  const query = Object.keys(q).sort().map((k) => `${uriEncode(k)}=${uriEncode(q[k])}`).join("&");
  const canonical = [method, uriEncode(path, true), query, names.map((n) => `${n}:${lower[n]}\n`).join(""), names.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hex(await sha256(canonical))].join("\n");
  let k = await hmac("AWS4" + secret, date);
  for (const part of [region, service, "aws4_request"]) k = await hmac(k, part);
  return `https://${host}${uriEncode(path, true)}?${query}&X-Amz-Signature=${hex(await hmac(k, toSign))}`;
}

/**
 * SigV4's Authorization header (the general form, checked against AWS's published example): `headers` (lower-case names,
 * host included) all signed; `query` already canonical; `payloadHash` the body's SHA-256 in hex.
 */
export async function authorization({ method, path, query = "", headers, payloadHash, region, service = "s3", amzDate, keyId, secret }) {
  const date = amzDate.slice(0, 8), scope = `${date}/${region}/${service}/aws4_request`;
  const names = Object.keys(headers).sort();
  const canonical = [method, uriEncode(path, true), query, names.map((n) => `${n}:${String(headers[n]).trim()}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hex(await sha256(canonical))].join("\n");
  let k = await hmac("AWS4" + secret, date);
  for (const part of [region, service, "aws4_request"]) k = await hmac(k, part);
  return `AWS4-HMAC-SHA256 Credential=${keyId}/${scope},SignedHeaders=${names.join(";")},Signature=${hex(await hmac(k, toSign))}`;
}

/**
 * One staged object's upload URL: a presigned single-part PUT to up/<vid>/<push>/<name>, `size` bytes whose SHA-256 is
 * `name`, valid `R2_AUTH.putS` seconds and never past `notAfterMs` (the push's lease end: a URL never outlives the lease
 * it was issued under).  Returns `{url, headers, expires_ms}`: the client sends exactly `headers` (its fetch sets
 * Content-Length from the body, which must be `size` bytes).  A RangeError when less than a second of lease is left.
 */
export async function presignPut(c, vid, push, name, size, now = Date.now(), notAfterMs = Infinity) {
  if (!VID.test(vid) || !PUSH.test(push) || !HEX64.test(name)) throw new RangeError("an object's address");
  if (!Number.isSafeInteger(size) || size < 1) throw new RangeError("a size");
  const signedAt = Math.floor(now / 1000) * 1000;
  const life = Math.min(R2_AUTH.putS, Math.floor((notAfterMs - signedAt) / 1000));
  if (!(life >= 1)) throw new RangeError("the lease ends too soon");
  const checksum = checksumHeader(name);
  const url = await presign({
    method: "PUT",
    host: r2Host(c),
    path: `/${c.bucket}/up/${vid}/${push}/${name}`,
    region: "auto",
    headers: { "content-length": String(size), "x-amz-checksum-sha256": checksum },
    expires: life,
    amzDate: amzDateOf(now),
    keyId: c.keyId,
    secret: c.secret,
  });
  return { url, headers: { "x-amz-checksum-sha256": checksum }, expires_ms: signedAt + life * 1000 };
}

/** The canonical keys a read URL may name: an object of the volume's data/, index/, snapshots/, keys/ or before/, a locator shard, or its config. */
export function readKey(vid, kind, id) {
  if (!VID.test(vid)) throw new RangeError("a volume id");
  if (kind === "config" && id === undefined) return `v/${vid}/config`;
  if (kind === "locator" && LOC_SHARD.test(id ?? "")) return `v/${vid}/sbx/loc/${id}`;
  if (!HEX64.test(id ?? "")) throw new RangeError("an object id");
  if (kind === "data") return `v/${vid}/data/${id.slice(0, 2)}/${id}`;
  if (kind === "index" || kind === "snapshots" || kind === "keys" || kind === "before") return `v/${vid}/${kind}/${id}`;
  throw new RangeError("an object kind");
}

/** One canonical object's read URL: a presigned GET of `readKey(vid, kind, id)`, valid `R2_AUTH.getS` seconds. */
export async function presignGet(c, vid, kind, id, now = Date.now()) {
  const key = readKey(vid, kind, id);
  const url = await presign({ method: "GET", host: r2Host(c), path: `/${c.bucket}/${key}`, region: "auto", expires: R2_AUTH.getS, amzDate: amzDateOf(now), keyId: c.keyId, secret: c.secret });
  return { url, expires_ms: Math.floor(now / 1000) * 1000 + R2_AUTH.getS * 1000 };
}
