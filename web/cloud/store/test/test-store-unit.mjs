// ci: web-sync.13 order=58 runner=bun
// sb-store's handler alone (web/cloud/store/handler.ts on the disk backend, a fake clock), with its own small SigV4 signer
// (node:crypto, written from the AWS spec, not the store's code): SigV4 verified; expired, tampered, wrong-volume and
// wrong-bucket tokens refused; create-only PUTs; HEAD/TRASH/LAST_EDIT/init.lock by compare-and-swap; bases/ overwritten;
// DELETE only for prune (and only its keys); ro can't write; quotas, rate limits and the body cap with their own
// codes; owner-HMAC minting (time skew, a wrong key, a volume that doesn't exist); admin minting (bucket, prefixes,
// role, the session-token form); Range, ListObjectsV2 paging, DeleteObjects, the usage record.
//   bun web/cloud/store/test/test-store-unit.mjs
import { createHmac } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handle } from "../handler.ts";
import { DiskBackend } from "../backend-disk.ts";
import { R2Backend } from "../backend-r2.ts";
import { errorLine } from "../log.ts";
import { sha, signRequest } from "./store-sign.mjs";

let failures = 0, passes = 0;
const ok = (c, m, d) => { console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 400) : "")); if (c) passes++; else failures++; };
const T = mkdtempSync(join(tmpdir(), "sbstore-u-"));
const B = "http://store.test";
let clock = Date.UTC(2026, 11, 18, 12, 0, 0);
// (the disk backend's objects report an old LastModified here, so prune's age guard (48 h) stays out of the rows that
//  aren't about it; the age guard's own rows use the plain backend)
const aged = (be) => Object.assign(Object.create(be), { metaOf: async (p, k) => { const h = await be.metaOf(p, k); return h && { ...h, lastModified: new Date(0) }; } });
const mkEnv = (extra = {}) => ({
  STORE_KEY: Buffer.alloc(32, 7).toString("base64url"), ADMIN_KEY: Buffer.alloc(32, 9).toString("base64url"), OPEN_CREATE: "1", UNSIGNED_BODIES: "1",
  backend: aged(new DiskBackend(join(T, "data-" + Math.random().toString(36).slice(2)))), now: () => clock, ...extra,
});

// ---- the independent signer (web/cloud/store/test/store-sign.mjs) ----
function sign(cred, method, pathAndQuery, { tamperPath, at = clock, ...o } = {}) {
  const [, init] = signRequest(cred, method, B + pathAndQuery, { at, ...o });
  return new Request(B + (tamperPath ?? pathAndQuery), init);
}
const s3 = (env, cred, method, path, o) => handle(sign(cred, method, "/s3/sb/" + path, o), env);
const s3b = (env, cred, method, bucket, path, o) => handle(sign(cred, method, `/s3/${bucket}/` + path, o), env);
const code = async (r) => (await r.text()).match(/<Code>([^<]*)<\/Code>/)?.[1] ?? r.headers.get("x-sb-error");

// ---- the owner side ----
const ownerSig = (ownerKey, msg, asString = false) => createHmac("sha256", asString ? ownerKey : Buffer.from(ownerKey, "base64url")).update(msg).digest("base64url");
async function newVolume(env) { return (await handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}" }), env)).json(); }
async function mintRaw(env, vol, mode, { t = Math.floor(clock / 1000), key = vol.ownerKey, asString = false, extra = {}, signedBody } = {}) {
  const body = JSON.stringify({ volume: vol.volume, mode, ...extra });
  return handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "x-sb-time": String(t), authorization: "SBOwner " + ownerSig(key, `sb-mint\n${vol.volume}\n${mode}\n${t}\n${sha(signedBody ?? body)}`, asString) }, body }), env);
}
const mint = async (env, vol, mode, o) => (await mintRaw(env, vol, mode, o)).json();
async function adminMint(env, body, t = Math.floor(clock / 1000)) {
  const text = JSON.stringify(body);
  const sig = createHmac("sha256", Buffer.from(env.ADMIN_KEY, "base64url")).update(`sb-admin\n${t}\n${text}`).digest("base64url");
  return handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "x-sb-time": String(t), authorization: "SBAdmin " + sig }, body: text }), env);
}

try {
  const env = mkEnv();
  // ---------- volumes and minting ----------
  const vol = await newVolume(env);
  ok(/^v_[a-z2-7]{22}$/.test(vol.volume) && Buffer.from(vol.ownerKey, "base64url").length === 32 && vol.endpoint === B + "/s3" && vol.bucket === "sb" && vol.region === "auto", "POST /v1/volumes: a v_<22 base32> volume, a 32-byte owner key, endpoint S/s3, bucket sb, region auto", vol);
  const rw = await mint(env, vol, "rw", { extra: { host: "laptop.example.org" } });
  ok(rw.accessKeyId.startsWith("SBT1") && rw.accessKeyId.length <= 128 && !rw.sessionToken && rw.prefix === `vols/${vol.volume}/` && rw.bucket === "sb" && rw.expires === Math.floor(clock / 1000) + 3600, "an rw token: SBT1, at most 128 characters, no session token, prefix vols/<volume>/, 1 h by default", rw);
  const ro = await mint(env, vol, "ro"), pr = await mint(env, vol, "prune");
  ok(!!ro.accessKeyId && !!pr.accessKeyId, "ro and prune tokens minted");
  ok((await mintRaw(env, vol, "rw", { asString: true })).status === 200, "minting also accepts the owner key string's own bytes as the HMAC key");
  let r = await mintRaw(env, vol, "rw", { t: Math.floor(clock / 1000) - 301 });
  ok(r.status === 403 && (await r.json()).error === "AccessDenied", "minting with X-SB-Time 301 s off: refused");
  ok((await mintRaw(env, vol, "rw", { t: Math.floor(clock / 1000) + 299 })).status === 200, "…299 s off: accepted");
  const other = await newVolume(env);
  ok((await mintRaw(env, vol, "rw", { key: other.ownerKey })).status === 403, "minting with another volume's owner key: refused");
  ok((await mintRaw(env, { volume: "v_nosuchvolumexxxxxxxxxxx", ownerKey: vol.ownerKey }, "rw")).status === 403, "minting for a volume the key isn't for: refused");
  ok((await mintRaw(env, vol, "admin")).status === 400, "an unknown mode: refused");
  ok((await mint(env, vol, "rw", { extra: { ttlSec: 999999 } })).expires === Math.floor(clock / 1000) + 6 * 3600, "ttlSec is capped at 6 h");
  ok((await mintRaw(env, vol, "rw", { extra: { bucket: "other", prefixes: ["x/"] } }).then((x) => x.json())).bucket === "sb", "an owner can't choose the bucket or prefixes (ignored)");

  // ---------- SigV4 ----------
  const V = `vols/${vol.volume}`;
  {
    const root = join(T, "upgrade"), dir = join(root, "buckets", "sb", V);
    mkdirSync(dir, { recursive: true });
    const header = ("SBO1" + JSON.stringify({ etag: sha("abc") })).padEnd(256);
    writeFileSync(join(dir, "HEAD~"), header + "abc");
    const upgraded = mkEnv({ backend: new DiskBackend(root) });
    const get = await s3(upgraded, rw, "GET", V + "/HEAD");
    const put = await s3(upgraded, rw, "PUT", V + "/HEAD", { body: "xyz", headers: { "if-none-match": "*" } });
    ok(get.status === 200 && await get.text() === "abc" && put.status === 412, "pre-upgrade HEAD is readable and still protected by create-only");
    if (upgraded.backend.encSeg("A") === "A") {
      const long = await s3(upgraded, rw, "PUT", V + "/" + "A".repeat(85), { body: "long" });
      ok(long.status === 200, "an 85-letter uppercase segment still fits on a case-sensitive disk");
    }
    const lower = await s3(upgraded, rw, "PUT", V + "/head", { body: "lower" });
    ok(lower.status === 200 && await (await s3(upgraded, rw, "GET", V + "/HEAD")).text() === "abc", "case-distinct keys remain independent");
  }
  if (process.getuid?.() !== 0) {
    // (a folder of names that can't be read: an error, never a list without them)
    const dir = join(T, "shut"), b = new DiskBackend(dir), at = join(dir, "buckets", "sb", "vols", "v", "repo");
    await b.put("sb", "vols/v/repo/x", new Uint8Array(1), { size: 1 });
    chmodSync(at, 0o000);
    const shut = await b.list("sb", { prefix: "vols/v/", max: 10 }).then((l) => l.objects.length, () => "error"); chmodSync(at, 0o700);
    const open = await b.list("sb", { prefix: "vols/v/", max: 10 }), none = await b.list("sb", { prefix: "vols/none/", max: 10 });
    ok(shut === "error" && open.objects.length === 1 && none.objects.length === 0, "a list of what can't be read is an error; of what isn't there, empty", [shut, open.objects.length]);
  }
  r = await s3(env, rw, "GET", `${V}/nothing`);
  ok(r.status === 404 && (await code(r)) === "NoSuchKey", "a signed GET of a missing key: 404 NoSuchKey");
  r = await s3(env, rw, "PUT", `${V}/repo/config`, { body: "cfg" });
  ok(r.status === 200 && r.headers.get("etag") === `"${sha("cfg")}"` && !!r.headers.get("date"), "a signed PUT: 200, ETag = the body's SHA-256, a Date header");
  r = await s3(env, { ...rw, secretAccessKey: rw.secretAccessKey.replace(/^./, (c) => (c === "A" ? "B" : "A")) }, "GET", `${V}/repo/config`);
  ok(r.status === 403 && (await code(r)) === "SignatureDoesNotMatch", "a wrong secret: SignatureDoesNotMatch");
  r = await handle(sign(rw, "GET", `/s3/sb/${V}/repo/config`, { tamperPath: `/s3/sb/${V}/repo/keys` }), env);
  ok(r.status === 403 && (await code(r)) === "SignatureDoesNotMatch", "a path changed after signing: SignatureDoesNotMatch");
  r = await handle(sign(rw, "GET", `/s3/sb/${V}/repo/config`, { host: "elsewhere.test" }), env);
  ok(r.status === 403 && (await code(r)) === "SignatureDoesNotMatch", "signed for another Host: SignatureDoesNotMatch");
  const [cl, mac] = rw.accessKeyId.slice(4).split(".");
  const claims = JSON.parse(Buffer.from(cl, "base64url"));
  const forged = "SBT1" + Buffer.from(JSON.stringify({ ...claims, v: other.volume })).toString("base64url") + "." + mac;
  r = await s3(env, { accessKeyId: forged, secretAccessKey: rw.secretAccessKey }, "GET", `vols/${other.volume}/HEAD`);
  ok(r.status === 403 && (await code(r)) === "InvalidAccessKeyId", "claims edited to another volume (the MAC no longer holds): InvalidAccessKeyId");
  const upgraded = "SBT1" + Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(ro.accessKeyId.slice(4).split(".")[0], "base64url")), m: "prune" })).toString("base64url") + "." + ro.accessKeyId.split(".")[1];
  r = await s3(env, { accessKeyId: upgraded, secretAccessKey: ro.secretAccessKey }, "DELETE", `${V}/repo/config`);
  ok(r.status === 403 && (await code(r)) === "InvalidAccessKeyId", "a ro token edited to prune: InvalidAccessKeyId");
  r = await s3(env, rw, "GET", `vols/${other.volume}/HEAD`);
  ok(r.status === 403 && (await code(r)) === "AccessDenied", "a valid token on another volume's key: AccessDenied");
  r = await s3(env, rw, "GET", `vols/${vol.volume}x/HEAD`);
  ok(r.status === 403, "…or a volume whose name only starts with ours: AccessDenied");
  r = await s3(env, rw, "GET", `_sb/volumes/${vol.volume}.json`);
  ok(r.status === 403, "the store's own records (_sb/): AccessDenied");
  r = await s3b(env, rw, "GET", "other", `${V}/repo/config`);
  ok(r.status === 403 && (await code(r)) === "AccessDenied", "the right key in another bucket: AccessDenied");
  r = await s3(env, rw, "GET", `${V}/repo/config`, { at: clock - 16 * 60 * 1000 });
  ok(r.status === 403 && (await code(r)) === "RequestTimeTooSkewed", "signed 16 minutes ago: RequestTimeTooSkewed");
  r = await s3(env, rw, "PUT", `${V}/repo/data/aa/x1`, { body: "abc", payload: sha("abd") });
  ok(r.status === 400 && (await code(r)) === "XAmzContentSHA256Mismatch", "a body that doesn't match its signed SHA-256: refused, nothing stored");
  ok((await s3(env, rw, "HEAD", `${V}/repo/data/aa/x1`)).status === 404, "…and nothing was stored");
  ok((await s3(env, rw, "PUT", `${V}/repo/data/aa/x2`, { body: "abc", payload: "UNSIGNED-PAYLOAD" })).status === 200, "UNSIGNED-PAYLOAD: accepted (the body is stored as sent)");
  r = await s3({ ...env, UNSIGNED_BODIES: undefined }, rw, "PUT", `${V}/repo/data/aa/x3`, { body: "abc", payload: "UNSIGNED-PAYLOAD" });
  ok(r.status === 400 && (await code(r)) === "InvalidArgument" && (await s3(env, rw, "HEAD", `${V}/repo/data/aa/x3`)).status === 404, "…and refused where the store isn't told to take such, with nothing stored");
  r = await handle(new Request(B + "/s3/sb", { method: "HEAD" }), env);
  ok(r.status === 200 && !!r.headers.get("date") && (await r.text()) === "", "an unsigned HEAD of the bucket: 200 with a Date header and no body (prune's server clock)");
  r = await handle(new Request(B + `/s3/sb/${V}/repo/config`), env);
  ok(r.status === 403 && (await code(r)) === "AccessDenied" && !!r.headers.get("date"), "any other unsigned request: AccessDenied (with a Date)");
  ok((await handle(new Request(B + `/s3/sb/${V}/repo/config`, { method: "HEAD" }), env)).status === 403, "…an unsigned HEAD of an object too");
  {
    const saved = clock;
    clock += 3601 * 1000;
    r = await s3(env, rw, "GET", `${V}/repo/config`);
    ok(r.status === 403 && (await code(r)) === "ExpiredToken", "an expired token (its own valid signature): ExpiredToken");
    clock = saved;
  }

  // ---------- create-only, CAS, bases, deletes ----------
  r = await s3(env, rw, "PUT", `${V}/repo/config`, { body: "cfg2" });
  ok(r.status === 412 && (await code(r)) === "PreconditionFailed", "PUT over an existing repo key with no condition: 412 (create-only)");
  r = await s3(env, rw, "PUT", `${V}/repo/config`, { body: "cfg2", headers: { "if-none-match": "*" } });
  ok(r.status === 412, "…with If-None-Match: *: 412");
  r = await s3(env, rw, "PUT", `${V}/repo/config`, { body: "cfg2", headers: { "if-match": `"${sha("cfg")}"` } });
  ok(r.status === 403 && (await code(r)) === "AccessDenied", "…with the right If-Match: AccessDenied (repo keys are write-once)");
  ok((await (await s3(env, rw, "GET", `${V}/repo/config`)).text()) === "cfg", "…and it still holds the first body");
  r = await s3(env, rw, "PUT", `${V}/HEAD`, { body: "h1", headers: { "if-none-match": "*" } });
  const e1 = r.headers.get("etag");
  ok(r.status === 200 && !!e1, "HEAD created with If-None-Match: *");
  ok((await s3(env, rw, "PUT", `${V}/HEAD`, { body: "h1b", headers: { "if-none-match": "*" } })).status === 412, "HEAD created again: 412");
  ok((await s3(env, rw, "PUT", `${V}/HEAD`, { body: "h1c" })).status === 412, "HEAD written with no condition: 412 (never a blind overwrite)");
  r = await s3(env, rw, "PUT", `${V}/HEAD`, { body: "h2", headers: { "if-match": e1 } });
  const e2 = r.headers.get("etag");
  ok(r.status === 200 && e2 !== e1, "HEAD moved by If-Match (compare-and-swap)");
  r = await s3(env, rw, "PUT", `${V}/HEAD`, { body: "h3", headers: { "if-match": e1 } });
  ok(r.status === 412 && (await code(r)) === "PreconditionFailed", "HEAD moved with a stale If-Match: 412");
  ok((await s3(env, rw, "GET", `${V}/HEAD`, { headers: { "if-match": e1 } })).status === 412, "GET HEAD with a stale If-Match: 412");
  r = await s3(env, rw, "GET", `${V}/HEAD`, { headers: { "if-match": e2 } });
  ok(r.status === 200 && (await r.text()) === "h2", "GET HEAD with the current If-Match: its body");
  r = await s3(env, rw, "HEAD", `${V}/HEAD`);
  ok(r.status === 200 && r.headers.get("etag") === e2 && r.headers.get("content-length") === "2" && !!r.headers.get("last-modified"), "HEAD (stat): ETag, Content-Length, Last-Modified");
  ok((await s3(env, rw, "PUT", `${V}/missing-cas`, { body: "x", headers: { "if-match": e2 } })).status === 403, "If-Match on a key that isn't a CAS key: AccessDenied");
  for (const k of ["TRASH", "LAST_EDIT", "init.lock"]) {
    const a = await s3(env, rw, "PUT", `${V}/${k}`, { body: "1", headers: { "if-none-match": "*" } });
    const b = await s3(env, rw, "PUT", `${V}/${k}`, { body: "2", headers: { "if-match": a.headers.get("etag") } });
    ok(a.status === 200 && b.status === 200, `${k}: created, then replaced by If-Match`);
    const c = await s3(env, rw, "PUT", `${V}/${k}`, { body: "3", headers: { "if-match": a.headers.get("etag") } }), d = await s3(env, rw, "PUT", `${V}/${k}`, { body: "3" });
    const e = await s3(env, ro, "PUT", `${V}/${k}`, { body: "3", headers: { "if-match": b.headers.get("etag") } }), g = await s3(env, rw, "GET", `${V}/${k}`);
    ok(c.status === 412 && d.status === 412 && e.status === 403 && (await g.text()) === "2", `${k}: …not with a stale If-Match (412), no condition (412) or a ro token (403)`, [c.status, d.status, e.status]);
  }
  for (const k of ["forgotten.json", "prune.lock"]) {
    r = await s3(env, rw, "PUT", `${V}/${k}`, { body: "1", headers: { "if-none-match": "*" } });
    ok(r.status === 403 && (await code(r)) === "AccessDenied", `${k}: an rw token can't write it (the hub's)`);
  }
  ok((await s3(env, rw, "PUT", `${V}/bases/abc.json`, { body: "1" })).status === 200 && (await s3(env, rw, "PUT", `${V}/bases/abc.json`, { body: "22" })).status === 200, "bases/<client>.json: overwritten unconditionally by rw");
  ok((await s3(env, rw, "PUT", `${V}/bases/sub/abc.json`, { body: "1" })).status === 200 && (await s3(env, rw, "PUT", `${V}/bases/sub/abc.json`, { body: "2" })).status === 412, "…but only directly under bases/ (deeper: create-only)");
  r = await s3(env, rw, "DELETE", `${V}/repo/data/aa/x2`);
  ok(r.status === 403 && (await code(r)) === "AccessDenied", "DELETE with an rw token: AccessDenied");
  ok((await s3(env, rw, "HEAD", `${V}/repo/data/aa/x2`)).status === 200, "…and the object is still there");
  ok((await s3(env, ro, "PUT", `${V}/repo/data/bb/y`, { body: "x" })).status === 403, "PUT with a ro token: AccessDenied");
  ok((await s3(env, ro, "PUT", `${V}/HEAD`, { body: "x", headers: { "if-match": e2 } })).status === 403, "…even a CAS of HEAD");
  ok((await s3(env, ro, "GET", `${V}/HEAD`)).status === 200, "GET with a ro token: allowed");
  ok((await s3(env, pr, "DELETE", `${V}/repo/data/aa/x2`)).status === 204 && (await s3(env, rw, "HEAD", `${V}/repo/data/aa/x2`)).status === 404, "DELETE of a pack with a prune token: done");
  ok((await s3(env, pr, "DELETE", `${V}/HEAD`)).status === 403, "prune can't DELETE HEAD");
  ok((await s3(env, pr, "DELETE", `vols/${other.volume}/repo/data/aa/x`)).status === 403, "prune can't DELETE outside its volume");
  r = await s3(env, pr, "PUT", `${V}/prune.lock`, { body: "lease", headers: { "if-none-match": "*" } });
  ok(r.status === 200 && (await s3(env, pr, "PUT", `${V}/prune.lock`, { body: "lease2", headers: { "if-match": r.headers.get("etag") } })).status === 200 && (await s3(env, pr, "DELETE", `${V}/prune.lock`)).status === 204, "prune.lock: created, renewed by If-Match, deleted, by a prune token");
  ok((await s3(env, pr, "PUT", `${V}/forgotten.json`, { body: "[]", headers: { "if-none-match": "*" } })).status === 200, "forgotten.json: written by a prune token");
  for (const p of ["index/i1", "snapshots/s1", "data/cc/p1", "data/cc/p2"]) await s3(env, rw, "PUT", `${V}/repo/${p}`, { body: p });
  const del = `<Delete><Object><Key>${V}/repo/data/cc/p1</Key></Object><Object><Key>${V}/repo/keys/k</Key></Object><Object><Key>vols/${other.volume}/repo/data/cc/p1</Key></Object></Delete>`;
  r = await handle(sign(pr, "POST", "/s3/sb?delete", { body: del }), env);
  const dx = await r.text();
  ok(r.status === 200 && dx.includes(`<Deleted><Key>${V}/repo/data/cc/p1</Key>`) && (dx.match(/<Code>AccessDenied<\/Code>/g) ?? []).length === 2, "DeleteObjects (prune): a pack deleted; a key file and another volume's pack refused", dx);
  r = await handle(sign(rw, "POST", "/s3/sb?delete", { body: `<Delete><Object><Key>${V}/repo/data/cc/p2</Key></Object></Delete>` }), env);
  ok((await r.text()).includes("AccessDenied") && (await s3(env, rw, "HEAD", `${V}/repo/data/cc/p2`)).status === 200, "DeleteObjects with an rw token: every key refused");
  ok((await s3(env, rw, "PUT", `${V}/repo/data/cc/p3?uploads`, { body: "" })).status === 501, "multipart uploads: NotImplemented");
  ok((await s3(env, rw, "PUT", `${V}/repo/data/cc/p4`, { body: "", headers: { "x-amz-copy-source": `sb/${V}/HEAD` } })).status === 501, "server-side copy: NotImplemented");
  ok((await s3(env, rw, "PUT", `${V}/a/../HEAD`, { body: "x" })).status !== 200, "a key with .. : refused");

  // ---------- a ranged read costs one R2 read; a log line names nothing ----------
  {
    let calls = [];
    const obj = (size, o) => ({ key: "k", size, etag: "e" + size, uploaded: new Date(0), body: new ReadableStream({ start(c) { c.close(); } }), range: o });
    const r2 = { async head() { calls.push("head"); return obj(10); }, async get(_, o) { calls.push("get"); if (o?.range?.offset >= 10) throw new Error("get: The requested range is not satisfiable (10039)");
      return obj(10, o?.range); } };
    const be = new R2Backend(() => r2);
    let g = await be.get("sb", "k", { start: 2, end: 5 });
    ok(calls.join() === "get" && g.range.start === 2 && g.range.end === 5, "R2: a satisfiable range is one get, no head", calls);
    calls = []; g = await be.get("sb", "k", { start: 20 });
    ok(calls.join() === "get,head" && g.unsatisfiable && g.body === null && g.size === 10, "R2: a refused range reads the size once, for the 416", calls);
    {
      // the first get fails, and the object is replaced between the head and the next get
      const old = "0123456789", next = "0123456789ABCD", log = []; let now2 = old;
      const at = (v, o) => { const off = o?.suffix !== undefined ? v.length - o.suffix : o?.offset ?? 0; return { key: "k", size: v.length, etag: "e" + v.length, uploaded: new Date(0), body: v.slice(off, o?.length === undefined ? undefined : off + o.length) }; };
      const r3 = { async head() { log.push("head"); const h = at(now2); delete h.body; now2 = next; return h; },
        async get(_, o) { log.push("get"); if (log.length === 1) throw new Error("get: Network connection lost."); const x = at(now2, o.range); if (o.onlyIf && o.onlyIf.etagMatches !== x.etag) delete x.body; return x; } };
      const g = await new R2Backend(() => r3).get("sb", "k", { suffix: 3 });
      ok(log.join() === "get,head,get,head,get" && g.body === "BCD" && g.size === 14 && g.range.start === 11 && g.range.end === 13, "R2: a failed ranged get is tried again, and one replaced meanwhile gives the new object's own range", [log, g]);
    }
    const e = new Error("_sb/usage/sb/v_abcdefghijklmnopqrstuv/total.json: kept changing; no R2 binding for bucket private-name; /home/someone/x.ts; SBT1.1." + "k".repeat(60));
    e.stack = "Error: x\n    at async R2Backend.put (file:///home/someone/store/script-0.mjs:1590:11)\n    at /home/someone/y.mjs:1:1";
    const l = errorLine(e);
    ok(/kept changing/.test(l) && /in R2Backend\.put\)/.test(l) && !/someone|v_abc|private-name|kkkk|_sb|script-0|\/home/.test(l), "a log line keeps the reason and the function, not a path, key, volume, bucket or token", l);
    const t0 = performance.now(), sp = errorLine(new Error("ENOENT: no such file, open '/srv/My Secret Project/a b'")), huge = errorLine(new Error("a/".repeat(100_000) + " " + "b".repeat(100_000)));
    ok(!/Secret|Project|srv/.test(sp) && /ENOENT/.test(sp) && huge.length < 400 && performance.now() - t0 < 500, "…nor a path with spaces; and a very long message costs nothing", [sp, huge.length]);
  }
  {
    const l = errorLine(new Error("volume vm-prod is over; host web-1 gone; get vols%2Fvm-prod%2Frepo%2Fx failed"));
    const q = [errorLine(new Error("open 'it's my secret plan' failed: EIO")), errorLine(new Error("open 'Alice Smith tax return " + "x ".repeat(900) + "'")), errorLine(new Error("rename 'source' to 'Private Project " + "x ".repeat(600) + "'"))];
    ok(!/secret|plan|Smith|tax|source|Private|Project/.test(q.join()) && /EIO|open/.test(q[0]), "a log line leaves out a name with a quote in it, or cut short", q);
    ok(/is over/.test(l) && /failed/.test(l) && !/prod|web-1/.test(l), "a log line leaves out a short volume or host name, and an encoded key", l);
  }
  {
    // reads reach the ledger by themselves, in a runner with no waitUntil too (Bun)
    const { FileLedgers } = await import("../ledger-disk.ts"), ledgers = new FileLedgers(null, () => clock), handed = [];
    const e = { ...env, ledger: (b, v) => { const L = ledgers.for(b, v); return new Proxy(L, { get: (o, k) => (k === "count" ? async (d) => { handed.push(d); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) }); } };
    const at = clock;
    for (let i = 0; i < 3; i++) { await s3(e, rw, "GET", `${V}/repo/config`); clock += 6000; }
    await new Promise((f) => setTimeout(f, 0));
    ok(handed.length >= 1 && Object.values(handed[0])[0].B >= 1, "reads are handed to the ledger every few seconds with no waitUntil", handed);
    clock = at;
  }
  // ---------- reads: Range, list ----------
  await s3(env, rw, "PUT", `${V}/repo/data/dd/r`, { body: "0123456789" });
  r = await s3(env, rw, "GET", `${V}/repo/data/dd/r`, { headers: { range: "bytes=2-5" } });
  ok(r.status === 206 && (await r.text()) === "2345" && r.headers.get("content-range") === "bytes 2-5/10" && r.headers.get("content-length") === "4", "Range bytes=2-5: 206, the bytes, Content-Range and Content-Length");
  r = await s3(env, rw, "GET", `${V}/repo/data/dd/r`, { headers: { range: "bytes=-3" } });
  ok(r.status === 206 && (await r.text()) === "789", "Range bytes=-3 (suffix)");
  r = await s3(env, rw, "GET", `${V}/repo/data/dd/r`, { headers: { range: "bytes=7-" } });
  ok(r.status === 206 && (await r.text()) === "789", "Range bytes=7- (open-ended)");
  ok((await s3(env, rw, "GET", `${V}/repo/data/dd/r`, { headers: { range: "bytes=20-" } })).status === 416, "a range past the end: 416");
  for (let i = 0; i < 5; i++) await s3(env, rw, "PUT", `${V}/repo/snapshots/z${i}`, { body: String(i) });
  const listQ = (qs) => s3(env, rw, "GET", `?${qs}`).then((x) => x.text());
  let x = await listQ(`list-type=2&prefix=${encodeURIComponent(V + "/repo/snapshots/")}&max-keys=2`);
  const keys = [...x.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]);
  const tok = x.match(/<NextContinuationToken>([^<]*)</)?.[1];
  ok(keys.length === 2 && x.includes("<IsTruncated>true</IsTruncated>") && !!tok && x.includes("<LastModified>") && x.includes("<ETag>"), "ListObjectsV2: a page of 2, truncated, a continuation token, LastModified and ETag", x);
  const all = [...keys];
  for (let t = tok; t;) {
    x = await listQ(`list-type=2&prefix=${encodeURIComponent(V + "/repo/snapshots/")}&max-keys=2&continuation-token=${encodeURIComponent(t)}`);
    all.push(...[...x.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]));
    t = x.match(/<NextContinuationToken>([^<]*)</)?.[1];
  }
  ok(all.length === 6 && new Set(all).size === 6 && all.join() === [...all].sort().join(), "…every key once, in order, across pages (s1, z0..z4)", all);
  x = await listQ(`list-type=2&prefix=${encodeURIComponent(V + "/repo/")}&delimiter=%2F`);
  const cps = [...x.matchAll(/<Prefix>([^<]*)<\/Prefix>/g)].map((m) => m[1]).slice(1);
  ok(cps.join() === ["data/", "index/", "snapshots/"].map((p) => `${V}/repo/${p}`).join() && x.includes(`<Key>${V}/repo/config</Key>`), "a delimiter: common prefixes (data/, index/, snapshots/) and the keys at that level", x);
  r = await s3(env, rw, "GET", `?list-type=2&prefix=${encodeURIComponent(`vols/${other.volume}/`)}`);
  ok(r.status === 403, "listing another volume: AccessDenied");
  ok((await s3(env, rw, "GET", `?list-type=2&prefix=vols%2F`)).status === 403, "listing all volumes: AccessDenied");

  // ---------- usage ----------
  const usageReq = (v, ownerKey, day) => {
    const t = Math.floor(clock / 1000);
    return handle(new Request(B + `/v1/usage?volume=${v}${day ? "&day=" + day : ""}`, { headers: { "x-sb-time": String(t), authorization: "SBOwner " + ownerSig(ownerKey, `sb-usage\n${v}\n${t}`) } }), env);
  };
  r = await usageReq(vol.volume, vol.ownerKey);
  const u = await r.json();
  ok(r.status === 200 && u.day === "2026-12-18" && u.A > 20 && u.B > 5 && u.bytesAdded > 0 && u.bytesRemoved > 0 && u.stored.objects > 10 && u.stored.bytes > 0, "GET /v1/usage: the day's class A and B counts, bytes added and removed, what the volume stores", u);
  ok((await usageReq(vol.volume, other.ownerKey)).status === 403, "usage with another volume's owner key: refused");

  // ---------- quotas, rate limits, the body cap ----------
  {
    const e = mkEnv({ QUOTA_BYTES: 100, QUOTA_OBJECTS: 3 });
    const v = await newVolume(e), t = await mint(e, v, "rw"), P = `vols/${v.volume}`;
    ok((await s3(e, t, "PUT", `${P}/repo/data/aa/1`, { body: "x".repeat(60) })).status === 200, "quota: 60 of 100 bytes stored");
    r = await s3(e, t, "PUT", `${P}/repo/data/aa/2`, { body: "x".repeat(50) });
    ok(r.status === 403 && (await code(r)) === "QuotaExceeded", "quota: 50 more bytes refused with QuotaExceeded (not AccessDenied)");
    await s3(e, t, "PUT", `${P}/repo/data/aa/3`, { body: "y" });
    await s3(e, t, "PUT", `${P}/repo/data/aa/4`, { body: "z" });
    r = await s3(e, t, "PUT", `${P}/repo/data/aa/5`, { body: "w" });
    ok(r.status === 403 && (await code(r)) === "QuotaExceeded", "quota: a 4th object refused (3 objects)");
    const p2 = await mint(e, v, "prune");
    await s3(e, p2, "DELETE", `${P}/repo/data/aa/1`);
    ok((await s3(e, t, "PUT", `${P}/repo/data/aa/5`, { body: "w" })).status === 200, "quota: room again after prune deleted one");
  }
  {
    const e = mkEnv({ RATE_RPS: 1, RATE_BURST: 3 });
    const v = await newVolume(e), t = await mint(e, v, "rw"), P = `vols/${v.volume}`;
    const st = [];
    for (let i = 0; i < 5; i++) st.push((await s3(e, t, "GET", `${P}/HEAD`)).status);
    r = await s3(e, t, "GET", `${P}/HEAD`);
    ok(st.slice(0, 3).every((s) => s === 404) && r.status === 503 && (await code(r)) === "SlowDown" && r.headers.get("retry-after") === "1", "rate limit: a burst of 3, then 503 SlowDown with Retry-After", st);
    clock += 2000;
    ok((await s3(e, t, "GET", `${P}/HEAD`)).status === 404, "rate limit: requests again after a pause");
  }
  {
    const e = mkEnv({ MAX_BODY_BYTES: 10 });
    const v = await newVolume(e), t = await mint(e, v, "rw");
    r = await s3(e, t, "PUT", `vols/${v.volume}/repo/data/aa/big`, { body: "x".repeat(11) });
    ok(r.status === 400 && (await code(r)) === "EntityTooLarge", "a body over the cap: EntityTooLarge");
  }
  {
    const e = mkEnv({ CREATE_PER_MIN: 2 });
    const st = [];
    for (let i = 0; i < 3; i++) st.push((await handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}" }), e, { clientIp: "10.0.0.1" })).status);
    const other = (await handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}" }), e, { clientIp: "10.0.0.2" })).status;
    ok(st.join() === "200,200,429" && other === 200, "volume creation: rate-limited per IP", st);
  }

  // ---------- behind a front proxy at <public>/sb-store ----------
  {
    const e = mkEnv({ PUBLIC_URL: "http://localhost:41959/sb-store" });
    const v = await (await handle(new Request("http://127.0.0.1:41981/v1/volumes", { method: "POST", body: "{}" }), e)).json();
    ok(v.endpoint === "http://localhost:41959/sb-store/s3", "with PUBLIC_URL: the endpoint handed out is the public one", v);
    const t = await (await handle(new Request("http://127.0.0.1:41981/sb-store/v1/tokens", (() => { const ts = Math.floor(clock / 1000); return { method: "POST", headers: { "x-sb-time": String(ts), authorization: "SBOwner " + ownerSig(v.ownerKey, `sb-mint\n${v.volume}\nrw\n${ts}\n${sha(JSON.stringify({ volume: v.volume, mode: "rw" }))}`) }, body: JSON.stringify({ volume: v.volume, mode: "rw" }) }; })()), e)).json();
    const pub = `http://localhost:41959/sb-store/s3/sb/vols/${v.volume}/HEAD`;
    for (const [label, sendUrl] of [["the prefix kept, Host rewritten", `http://127.0.0.1:41981/sb-store/s3/sb/vols/${v.volume}/HEAD`], ["the prefix stripped, Host rewritten", `http://127.0.0.1:41981/s3/sb/vols/${v.volume}/HEAD`]]) {
      const [, init] = signRequest(t, "PUT", pub, { at: clock, body: "h", headers: { "if-none-match": "*" } });
      r = await handle(new Request(sendUrl, init), e);
      ok(r.status === 200 || r.status === 412, `signed for the public URL, arriving through a proxy (${label}): verified`, r.status);
    }
    const [, init] = signRequest(t, "GET", pub.replace("/HEAD", "/TRASH"), { at: clock });
    r = await handle(new Request(`http://127.0.0.1:41981/s3/sb/vols/${v.volume}/HEAD`, init), e);
    ok(r.status === 403 && (await code(r)) === "SignatureDoesNotMatch", "…but not when the proxy changed the object key");
  }

  // ---------- admin minting: bucket, prefixes, role (CoCalc) ----------
  {
    const id = "6f1c2a9e-1111-4c4c-9d9d-0123456789ab";
    r = await adminMint(env, { volume: id, mode: "rw", role: "home", bucket: "region-a", prefixes: [`vols/${id}/`, `lock/vols/${id}/`], ttlSec: 7200 });
    const t = await r.json();
    ok(r.status === 200 && t.accessKeyId.startsWith("SBT2") && t.accessKeyId.length <= 128 && !!t.sessionToken && t.bucket === "region-a" && t.prefixes.length === 2 && t.role === "home", "admin mint: SBT2 (claims in the session token), its bucket, two prefixes, a role", t);
    ok((await s3b(env, t, "PUT", "region-a", `vols/${id}/x`, { body: "1" })).status === 200, "…writes under its volume prefix in its own bucket");
    ok((await s3b(env, t, "PUT", "region-a", `lock/vols/${id}/y`, { body: "1" })).status === 403, "…but the legacy prefix (lock/vols/) is read-only");
    // (cleanup: a deleted volume's every key, both prefixes; the hub's only; no writes)
    const cl = await (await adminMint(env, { volume: id, mode: "cleanup", bucket: "region-a", prefixes: [`vols/${id}/`, `lock/vols/${id}/`] })).json();
    ok(!!cl.accessKeyId && (await s3b(env, cl, "DELETE", "region-a", `vols/${id}/x`)).status === 204, "cleanup (hub-minted): deletes a key that isn't repo data");
    ok((await s3b(env, cl, "PUT", "region-a", `vols/${id}/z`, { body: "1" })).status === 403, "…and writes nothing");
    { const ov = await newVolume(env); ok((await mintRaw(env, ov, "cleanup")).status === 403, "an owner can't mint a cleanup token"); }
    ok((await s3b(env, t, "GET", "sb", `vols/${id}/x`)).status === 403, "…but not in the sb bucket");
    const noTok = { accessKeyId: t.accessKeyId, secretAccessKey: t.secretAccessKey };
    r = await s3b(env, noTok, "GET", "region-a", `lock/vols/${id}/x`);
    ok(r.status === 403 && (await code(r)) === "InvalidToken", "…and without its session token: InvalidToken");
    const fake = { ...t, sessionToken: Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(t.sessionToken, "base64url")), m: "prune" })).toString("base64url") };
    ok((await s3b(env, fake, "DELETE", "region-a", `vols/${id}/repo/data/aa/x`)).status === 403, "…a session token edited to prune: refused");
    const t2 = await adminMint(env, { volume: id, mode: "rw" }, Math.floor(clock / 1000) - 400);
    ok(t2.status === 403, "admin mint with a skewed time: refused");
    const bad = await handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "x-sb-time": String(Math.floor(clock / 1000)), authorization: "SBAdmin " + "A".repeat(43) }, body: JSON.stringify({ volume: id, mode: "rw" }) }), env);
    ok(bad.status === 403, "admin mint with a wrong signature: refused");
    const t3 = await (await adminMint(env, { volume: id, mode: "ro", role: "ckpt", bucket: "region-a", prefixes: [`vols/${id}/`] })).json();
    await s3b(env, t3, "GET", "region-a", `vols/${id}/HEAD`);
    const ts = Math.floor(clock / 1000);
    const asig = createHmac("sha256", Buffer.from(env.ADMIN_KEY, "base64url")).update(`sb-admin-usage\n${id}\n${ts}`).digest("base64url");
    const au = await (await handle(new Request(B + `/v1/usage?volume=${id}&bucket=region-a&day=2026-12-18`, { headers: { "x-sb-time": String(ts), authorization: "SBAdmin " + asig } }), env)).json();
    ok(au.roles?.home?.A >= 1 && au.roles?.ckpt?.B >= 1, "usage by role (home, ckpt), read by the admin", au);
  }
  // ---------- the pre-review's findings, each as a row ----------
  {
    const { FileLedgers } = await import("../ledger-disk.ts");
    const { usageKey } = await import("../usage.ts");
    const { ipKey } = await import("../handler.ts");
    const ledgers = new FileLedgers(null, () => clock), env = mkEnv({ ledger: (b, v) => ledgers.for(b, v) });
    const vol = await newVolume(env);
    const rw = await mint(env, vol, "rw"), pr = await mint(env, vol, "prune");
    const P = `vols/${vol.volume}/`;
    const total = async () => JSON.parse(await new Response((await env.backend.get("sb", `_sb/usage/sb/${vol.volume}/total.json`)).body).text());
    const usageNow = async () => {
      const ts = Math.floor(clock / 1000);
      return (await handle(new Request(B + `/v1/usage?volume=${vol.volume}`, { headers: { "x-sb-time": String(ts), authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-usage\n${vol.volume}\n${ts}`) } }), env)).json();
    };
    const disk = env.backend;
    const read = async (b, v, name) => { const g = await disk.get("sb", usageKey(b, v, name)); return g ? JSON.parse(await new Response(g.body).text()) : null; };
    let writes = 0, fail = false;
    const copy = () => ledgers.copyUsageAll(read, async (b, v, name, x) => {
      writes++;
      if (fail) throw new Error("transient");
      const body = new TextEncoder().encode(JSON.stringify(x));
      await disk.put("sb", usageKey(b, v, name), body, { size: body.length });
    });
    // (1) copies follow the ledger; one with nothing changed writes nothing
    await s3(env, rw, "PUT", P + "repo/data/aa/u1", { body: "x".repeat(100), headers: { "if-none-match": "*" } });
    await copy(); await copy();
    ok(writes === 2, "usage: the day and the total are copied once, and not again while nothing changes", writes);
    await s3(env, rw, "PUT", P + "repo/data/aa/u2", { body: "y".repeat(200), headers: { "if-none-match": "*" } });
    await copy();
    ok((await total()).bytes === 300, "usage: the next copy has both writes", await total());

    // (2) 32 uploads at once: exact, and the meta bucket's records are not rewritten for each (R2: one write a second per key)
    {
      const v = await newVolume(env), t = await mint(env, v, "rw", { extra: { role: "home" } });
      let puts = 0;
      const put = disk.put;
      disk.put = function (b, k, ...a) { if (k.startsWith("_sb/usage/")) puts++; return put.call(this, b, k, ...a); };
      const st = await Promise.all(Array.from({ length: 32 }, (_, i) => s3(env, t, "PUT", `vols/${v.volume}/repo/data/bb/${i}`, { body: "z".repeat(10 + i), headers: { "if-none-match": "*" } })));
      const again = await s3(env, t, "PUT", `vols/${v.volume}/repo/data/bb/0`, { body: "z", headers: { "if-none-match": "*" } });
      await new Promise((r) => setTimeout(r, 100));
      await copy();
      delete disk.put;
      if (disk.put !== put) disk.put = put;
      const bytes = 32 * 10 + (31 * 32) / 2, d = await read("sb", v.volume, "2026-12-18"), tot = await read("sb", v.volume, "total");
      ok(st.every((r) => r.status === 200) && again.status === 412 && puts <= 2, "usage: 32 uploads at once write each usage record once, not once per upload", puts);
      ok(tot.bytes === bytes && tot.objects === 32 && d.bytesAdded === bytes && d.A === 33 && d.roles.home.A === 33 && d.roles.home.bytesAdded === bytes && !("seeded" in d),
        "usage: …and count them exactly, the refused one as a request only", { d, tot });
      // (reads: in memory until handed over, no ledger call for each)
      let calls = 0;
      const e2 = { ...env, ledger: (b, x) => { const l = ledgers.for(b, x); return { ...l, count: (days) => { calls++; return l.count(days); } }; } };
      for (let i = 0; i < 20; i++) await s3(e2, t, "GET", `vols/${v.volume}/repo/data/bb/1`);
      const ts = String(Math.floor(clock / 1000));
      const u = await (await handle(new Request(B + `/v1/usage?volume=${v.volume}`, { headers: { "x-sb-time": ts, authorization: "SBOwner " + ownerSig(v.ownerKey, `sb-usage\n${v.volume}\n${ts}`) } }), e2)).json();
      ok(u.B === 20 && u.roles.home.B === 20 && calls === 1 && !("seeded" in u), "usage: 20 reads reach the ledger in one call, and GET /v1/usage has them", { u, calls });
    }

    // (3) a copy that fails is late, never wrong
    {
      fail = true;
      await s3(env, pr, "DELETE", P + "repo/data/aa/u2");
      await copy();
      ok((await total()).bytes === 300, "usage: a copy that fails leaves the last one", await total());
      fail = false;
      await copy(); await copy();
      const d = await read("sb", vol.volume, "2026-12-18");
      ok((await total()).bytes === 100 && (await total()).objects === 1 && d.bytesAdded === 300 && d.bytesRemoved === 200 && d.A === 3, "usage: …and the next is exact, nothing counted twice", { t: await total(), d });
      ok((await usageNow()).bytesAdded === 300, "usage: GET /v1/usage answers the same from the ledger");
    }

    // (4) a long Content-Type doesn't break the object or its listing
    let r = await s3(env, rw, "PUT", P + "junk", { body: "j", headers: { "if-none-match": "*", "content-type": '"'.repeat(150) } });
    ok(r.status === 200, "a PUT with a 150-quote Content-Type is stored", r.status);
    ok((await s3(env, rw, "GET", P + "junk")).status === 200, "…and reads back", null);
    r = await handle(sign(rw, "GET", `/s3/sb/?list-type=2&prefix=${encodeURIComponent(P)}`), env);
    ok(r.status === 200, "…and the volume still lists", r.status);

    // (5) the object quota counts bases/ records too
    {
      const e2 = mkEnv({ QUOTA_OBJECTS: 2 });
      const v2 = await newVolume(e2), t2 = await mint(e2, v2, "rw", { extra: { host: "laptop" } });
      const st = [];
      for (let i = 0; i < 4; i++) st.push((await s3(e2, t2, "PUT", `vols/${v2.volume}/bases/${i}.json`, { body: "" })).status);
      ok(st[0] === 200 && st[1] === 200 && st[2] === 403 && st[3] === 403, "the object quota applies to new bases/ records", st);
    }

    // (6) a reversed range is ignored (the whole object), as S3 does
    r = await s3(env, rw, "GET", P + "repo/data/aa/u1", { headers: { range: "bytes=5-2" } });
    ok(r.status === 200 && (await r.text()).length === 100, "Range: bytes=5-2: 200, the whole object", r.status);
    // (6c) a character reference outside Unicode in DeleteObjects: 400, not 500
    {
      const xml = `<Delete><Object><Key>&#x110000;</Key></Object></Delete>`;
      r = await handle(sign(pr, "POST", "/s3/sb/?delete", { body: xml }), env);
      ok(r.status === 400 && (await code(r)) === "MalformedXML", "DeleteObjects with &#x110000;: 400 MalformedXML", r.status);
    }

    // (7) object subresources are refused
    r = await s3(env, rw, "PUT", P + "bases/c.json?tagging", { body: "<Tagging/>" });
    ok(r.status === 501, "PUT …?tagging: 501, the object untouched", r.status);
    r = await s3(env, rw, "GET", P + "repo/data/aa/u1?versionId=x");
    ok(r.status === 501, "GET …?versionId: 501", r.status);
    r = await s3(env, rw, "GET", P + "repo/data/aa/u1?x-id=GetObject");
    ok(r.status === 200, "…while ?x-id (sent by AWS SDKs) is fine", r.status);

    // (8) rate-limit keys: IPv6 by /64; behind a trusted proxy, its X-Forwarded-For
    ok(ipKey("2001:db8:1:2:aaaa::1") === ipKey("2001:db8:1:2:bbbb:cccc:dddd:eeee") && ipKey("2001:db8:1:3::1") !== ipKey("2001:db8:1:2::1"), "IPv6 addresses share a key within a /64, not across", [ipKey("2001:db8:1:2:aaaa::1"), ipKey("2001:db8:1:3::1")]);
    ok(ipKey("198.51.100.7") === "198.51.100.7", "IPv4 as it is");
    {
      const e3 = mkEnv({ TRUST_FORWARDED: "1", CREATE_PER_MIN: 1 });
      const mk = (xff) => handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}", headers: { "x-forwarded-for": xff } }), e3, { clientIp: "10.0.0.1" });
      const a = (await mk("203.0.113.1")).status, b = (await mk("203.0.113.2")).status, c = (await mk("203.0.113.1")).status;
      ok(a === 200 && b === 200 && c === 429, "behind a trusted proxy, each client has its own volume-creation limit", [a, b, c]);
    }

    // (9) a mint body declared too large is refused before it's read
    r = await handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "content-length": "100000" }, body: "x".repeat(100000) }), env);
    ok(r.status === 400, "POST /v1/tokens with a 100 KB body: 400 before any signature check", r.status);

    // (10) one failing key in DeleteObjects is that key's error; the others are deleted
    {
      const e4 = mkEnv();
      const v4 = await newVolume(e4), w4 = await mint(e4, v4, "rw"), p4 = await mint(e4, v4, "prune");
      for (const n of ["a", "b"]) await s3(e4, w4, "PUT", `vols/${v4.volume}/repo/data/aa/${n}`, { body: n, headers: { "if-none-match": "*" } });
      const disk = e4.backend, del = disk.delete.bind(disk);
      disk.delete = (b, k) => (k.endsWith("/a") ? Promise.reject(new Error("transient")) : del(b, k));
      const xml = `<Delete><Object><Key>vols/${v4.volume}/repo/data/aa/a</Key></Object><Object><Key>vols/${v4.volume}/repo/data/aa/b</Key></Object></Delete>`;
      r = await handle(sign(p4, "POST", "/s3/sb/?delete", { body: xml }), e4);
      const t = await r.text();
      ok(r.status === 200 && /<Error><Key>[^<]*\/a<\/Key><Code>InternalError/.test(t) && /<Deleted><Key>[^<]*\/b<\/Key>/.test(t), "DeleteObjects: a failing key is its own <Error>, the rest deleted", t.slice(0, 300));
      // (its delete was sent, and may still land: a write on it now could be the one deleted)
      disk.delete = del;
      const put = () => s3(e4, w4, "PUT", `vols/${v4.volume}/repo/data/aa/a`, { body: "a", headers: { "if-none-match": "*" } });
      r = await put();
      ok(r.status === 503 && (await code(r)) === "SlowDown", "…and a write on that key is told to come back, while the delete may still land", r.status);
      ok((await s3(e4, w4, "PUT", `vols/${v4.volume}/repo/data/aa/b`, { body: "b", headers: { "if-none-match": "*" } })).status === 200, "…while a key whose delete was answered is written again at once");
    }

    // (11) the owner's mint signature binds the body
    r = await mintRaw(env, vol, "rw", { extra: { ttlSec: 21600 }, signedBody: JSON.stringify({ volume: vol.volume, mode: "rw" }) });
    ok(r.status === 403, "a mint signature made for one body doesn't mint another (a longer ttl)", r.status);

    // (12) conditional headers must be signed when sent
    {
      const h = await s3(env, rw, "PUT", P + "HEAD", { body: "h1", headers: { "if-none-match": "*" } });
      const [u, init] = signRequest(rw, "PUT", B + "/s3/sb/" + P + "HEAD", { body: "h0", at: clock });
      init.headers["if-match"] = h.headers.get("etag");
      r = await handle(new Request(u, init), env);
      ok(r.status === 403, "an If-Match that isn't signed: refused", r.status);
    }

    // (13) a key segment too long for a file name: 400; keys outside the BMP page in S3's order
    r = await s3(env, rw, "PUT", P + "repo/data/aa/" + "z".repeat(300), { body: "1", headers: { "if-none-match": "*" } });
    ok(r.status === 400 && (await code(r)) === "KeyTooLongError", "a 300-byte key segment: 400 KeyTooLongError", r.status);
    {
      const names = ["\u{1F600}", "｡", "a"];
      for (const n of names) await s3(env, rw, "PUT", P + "p/" + n, { body: "1", headers: { "if-none-match": "*" } });
      const seen = [];
      let tok = "";
      for (let i = 0; i < 5; i++) {
        const t = await (await handle(sign(rw, "GET", `/s3/sb/?list-type=2&max-keys=1&prefix=${encodeURIComponent(P + "p/")}${tok ? "&continuation-token=" + encodeURIComponent(tok) : ""}`), env)).text();
        seen.push(...[...t.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]));
        tok = t.match(/<NextContinuationToken>([^<]*)</)?.[1] ?? "";
        if (!tok) break;
      }
      ok(seen.length === 3 && new Set(seen).size === 3, "keys outside the BMP: each listed once across pages", seen);
    }
  }
  // ---------- volume creation, admin keys, key rotation, prefixes ----------
  {
    const { configProblem } = await import("../worker-config.ts");
    const J = { BUCKET_JURISDICTIONS: { sb: "none" } }, jp = (t, x = {}) => configProblem({ BUCKET_JURISDICTIONS: t, ...x });
    const K1 = Buffer.alloc(32, 7).toString("base64url"), K2 = Buffer.alloc(32, 8).toString("base64url");
    const AK = Buffer.alloc(32, 9).toString("base64url"), BK = Buffer.alloc(32, 10).toString("base64url");
    const adminSig = (key, what, body, t = Math.floor(clock / 1000)) => createHmac("sha256", Buffer.from(key, "base64url")).update(`${what}\n${t}\n${sha(body)}`).digest("base64url");
    const createReq = (body, auth, t = Math.floor(clock / 1000)) => new Request(B + "/v1/volumes", { method: "POST", headers: { "x-sb-time": String(t), ...(auth ? { authorization: auth } : {}) }, body });
    const closed = mkEnv({ OPEN_CREATE: undefined, ADMIN_KEY: AK, ADMIN_KEYS: "b1:" + BK });

    let r = await handle(createReq("{}"), closed);
    ok(r.status === 403, "volume creation without the admin's signature: 403 (no OPEN_CREATE)", r.status);
    r = await handle(createReq("{}", "SBAdmin " + adminSig(AK, "sb-admin-volume", "{}")), closed);
    let j = await r.json();
    ok(r.status === 200 && /^v_/.test(j.volume) && j.ownerKey === undefined, "the admin creates a volume: no owner key handed out", j);
    const body = JSON.stringify({ ownerKey: true });
    j = await (await handle(createReq(body, "SBAdmin " + adminSig(AK, "sb-admin-volume", body)), closed)).json();
    ok(typeof j.ownerKey === "string", "…unless it asks for one", j);
    r = await handle(createReq("{}", "SBAdmin b1:" + adminSig(BK, "sb-admin-volume", "{}")), closed);
    ok(r.status === 200, "a second admin key, by its id (SBAdmin b1:…)", r.status);
    r = await handle(createReq("{}", "SBAdmin b2:" + adminSig(BK, "sb-admin-volume", "{}")), closed);
    ok(r.status === 403, "…an id that isn't configured: 403", r.status);
    r = await handle(createReq("{}", "SBAdmin " + adminSig(AK, "sb-admin-volume", "{}", Math.floor(clock / 1000) - 400)), closed);
    ok(r.status === 403, "…a signature 400 s old: 403", r.status);

    // the Worker refuses to serve with TRUST_FORWARDED set
    ok(/TRUST/.test(configProblem({ ...J, TRUST_FORWARDED: "1" })) && configProblem(J) === null, "the Worker's config check: TRUST_FORWARDED is a problem");
    ok(/GRACE/.test(configProblem({ ...J, LEDGER_TEST_GRACE_MS: "1500" })), "…and so is the ledger's test-only grace (LEDGER_TEST_GRACE_MS)");

    // every bucket's jurisdiction is stated, or the Worker doesn't serve
    ok(jp({ sb: "eu", "region-a": "eu" }) === null && jp('{"sb":"none"}') === null && jp('{ "sb" : "none",\n "region-a": "eu" }') === null && jp({ sb: "eu", "region-a": "none" }) === null, "jurisdictions: a full table, as an object or its text");
    {
      const bad = [undefined, "", "{", "[]", [], null, { "region-a": "none" }, { sb: "uk" }, { sb: "" }, { sb: null }, { sb: "EU" }, { sb: "none", "Region A": "none" }, { sb: "none", "a-b": "none", "a.b": "none" }, '{"sb":"eu","sb":"none"}', '{"sb":"eu", "sb" : "eu"}'];
      const passed = bad.filter((t) => jp(t) === null);
      ok(passed.length === 0, `jurisdictions: ${bad.length} tables that are missing, malformed, unknown, without the default bucket or ambiguous: refused`, passed);
      ok(jp({ sb: "none", "region-a": "eu" }) === null && jp({ sb: "us", "region-a": "eu" }) === null, "jurisdictions: buckets in different ones: served");
      ok(jp({ sb: "eu", m: "eu" }, { META_BUCKET: "other" }) !== null && jp({ sb: "eu", "region-m": "none" }, { META_BUCKET: "region-m" }) !== null && jp({ sb: "eu", "region-m": "us" }, { META_BUCKET: "region-m" }) !== null && jp({ sb: "eu", "region-m": "eu", "region-a": "us" }, { META_BUCKET: "region-m" }) === null
        && ["eu", "us", "fedramp"].every((j) => jp({ sb: "none", "region-m": j }, { META_BUCKET: "region-m" }) !== null) && jp({ sb: "none", "region-m": "none" }, { META_BUCKET: "region-m" }) === null, "jurisdictions: …but the records of the volumes made here are in the default bucket's, in a listed bucket");
      const said = bad.map((t) => jp(t)).join(" ") + jp({ sb: "none", "region-a": "eu" });
      ok(!/region-a|Region A|a-b/.test(said), "jurisdictions: a refusal's reason names no bucket", said);
    }
    // (two first requests at once under two tables, as during a deploy: one record stands, the other is refused)
    {
      const { checkPlace } = await import("../jurisdiction.ts");
      const backend = new DiskBackend(join(T, "places"));
      const at = (j) => ({ backend, jurisdictionOf: () => j });
      const rs = await Promise.all([checkPlace(at("eu"), "sb", "v1", true), checkPlace(at("us"), "sb", "v1", true)]);
      ok(rs.filter((x) => x === null).length === 1, "jurisdictions: two first requests under two tables: exactly one stands", rs);
      ok((await checkPlace(at("eu"), "sb", "v2", false)) !== null && (await checkPlace(at("eu"), "sb", "v2", false)) !== null, "jurisdictions: a volume with no record isn't given one by an ordinary request");
      ok((await checkPlace({ backend }, "sb", "v2", false)) === null, "jurisdictions: a store with no table (the Bun entry) has none");
      const used = { ...at("eu"), strayLedger: async () => ["jurisdiction us, used"] };
      ok((await checkPlace(used, "sb", "v3", true)) !== null && (await checkPlace(used, "sb", "v3", true)) !== null && !(await backend.head("sb", "_sb/places/v3.json")), "jurisdictions: a volume with a used ledger and no record isn't given one");
      // (the record is written by hand while a first request looks for other ledgers: before the claim, and after it)
      const told = [];
      for (const [i, v] of ["v4", "v5"].entries()) {
        let looks = 0; const said = [], body = new TextEncoder().encode(JSON.stringify({ volume: v, bucket: "sb", jurisdiction: "eu" }));
        const why = await checkPlace({ ...at("eu"), claimLedger: async (b, w, recorded = false) => { said.push(`${b}/${w}:${recorded}`); }, strayLedger: async () => {
          if (looks++ < i) return [];
          await backend.put("sb", `_sb/places/${v}.json`, body, { size: body.length, ifNoneMatch: true }); return ["jurisdiction us, never used"];
        } }, "sb", v, true);
        told.push(why, said.join());
      }
      ok(told.join() === [null, "sb/v4:true", null, "sb/v5:false,sb/v5:true"].join(), "jurisdictions: a record written by hand during the first request: the ledger is told all the same", told);
    }

    // key rotation: tokens and owner keys from the previous key keep working during the window, and stop after it
    const e1 = mkEnv({ STORE_KEY: K1 });
    const v1 = await newVolume(e1);
    const old = await mint(e1, v1, "rw");
    const e2 = { ...mkEnv({ STORE_KEY: K2, STORE_KEY_ID: "2", STORE_KEY_PREV: K1, STORE_KEY_PREV_ID: "1" }), backend: e1.backend };
    ok((await s3(e2, old, "GET", `vols/${v1.volume}/nothing`)).status === 404, "rotation: a token from key 1 still verifies under key 2 (404, not 403)");
    const fresh = await mint(e2, v1, "rw");
    ok(fresh.accessKeyId && JSON.parse(Buffer.from(fresh.accessKeyId.slice(4).split(".")[0], "base64url")).k === "2", "rotation: the owner key from key 1 still mints, now under key 2 (k: 2)", fresh);
    const t = Math.floor(clock / 1000), rb = JSON.stringify({ volume: v1.volume });
    j = await (await handle(new Request(B + "/v1/owner-key", { method: "POST", headers: { "x-sb-time": String(t), authorization: "SBAdmin " + adminSig(e2.ADMIN_KEY, "sb-admin-owner", rb) }, body: rb }), e2)).json();
    ok(j.keyId === "2" && j.ownerKey && j.ownerKey !== v1.ownerKey, "the admin re-issues the owner key under key 2", j);
    const e3 = { ...mkEnv({ STORE_KEY: K2, STORE_KEY_ID: "2" }), backend: e1.backend };
    r = await s3(e3, old, "GET", `vols/${v1.volume}/nothing`);
    ok(r.status === 403 && (await code(r)) === "InvalidAccessKeyId", "after the window: key 1's token is refused", r.status);
    ok((await mintRaw(e3, v1, "rw")).status === 403, "…and so is key 1's owner key");
    ok((await mintRaw(e3, { ...v1, ownerKey: j.ownerKey }, "rw")).status === 200, "…while the re-issued owner key mints");

    // admin prefixes: the volume's own two only
    const vid = "v_prefixcheck";
    r = await adminMint(e1, { volume: vid, mode: "ro", prefixes: [`vols/${vid}/`, `lock/vols/${vid}/`] });
    ok(r.status === 200, "admin prefixes: vols/<v>/ and lock/vols/<v>/", r.status);
    r = await adminMint(e1, { volume: vid, mode: "ro", prefixes: [`vols/other/`] });
    ok(r.status === 400, "…another volume's prefix: 400", r.status);
    r = await adminMint(e1, { volume: vid, mode: "ro", prefixes: [`home/`] });
    ok(r.status === 400, "…any other prefix: 400", r.status);
  }
  // ---------- exact lengths (the ledger's reservation is released when the body isn't what it declared) ----------
  {
    const env = mkEnv();
    const vol = await newVolume(env), rw = await mint(env, vol, "rw");
    const P = `vols/${vol.volume}/`;
    const streamOf = (n) => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(n).fill(65)); c.close(); } });
    for (const [label, sent, declared] of [["longer", 100, 50], ["shorter", 30, 50]]) {
      const [u, init] = signRequest(rw, "PUT", B + "/s3/sb/" + P + "repo/data/ee/" + label, { payload: "UNSIGNED-PAYLOAD", headers: { "if-none-match": "*" }, at: clock });
      init.headers["content-length"] = String(declared);
      const r = await handle(new Request(u, { ...init, body: streamOf(sent), duplex: "half" }), env);
      ok(r.status === 400 && (await code(r)) === "IncompleteBody", `a body ${label} than its Content-Length: 400 IncompleteBody`, r.status);
      ok((await s3(env, rw, "HEAD", P + "repo/data/ee/" + label)).status === 404, `…nothing stored (${label})`);
    }
    const ts = Math.floor(clock / 1000);
    const u = await (await handle(new Request(B + `/v1/usage?volume=${vol.volume}`, { headers: { "x-sb-time": String(ts), authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-usage\n${vol.volume}\n${ts}`) } }), env)).json();
    ok(u.stored?.outstanding === 0 && u.stored?.bytes === 0, "…and the ledger holds nothing for them (released, not left outstanding)", u.stored);
  }
  // ---------- part 3: prune's age guard, records bound to their writer, budgets ----------
  {
    {
      const { RateLimiter } = await import("../usage.ts");
      let t = 1_000_000;
      const rl = new RateLimiter(() => t);
      rl.take("k", 1, 1);
      t -= 10_000;
      rl.take("k", 1, 1);
      t += 1000;
      ok(rl.take("k", 1, 1), "a rate limit after the clock stepped back: refills from where it stands (never below zero)");
    }
    let offset = 0;
    const realNow = () => Date.now() + offset;
    const env = mkEnv({ backend: new DiskBackend(join(T, "age-" + Math.random().toString(36).slice(2))), now: realNow });
    const at = () => realNow();
    const mintAt = async (vol, mode, extra = {}) => {
      const t = Math.floor(at() / 1000), body = JSON.stringify({ volume: vol.volume, mode, ...extra });
      return (await handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "x-sb-time": String(t), authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-mint\n${vol.volume}\n${mode}\n${t}\n${sha(body)}`) }, body }), env)).json();
    };
    const s3at = (cred, method, path, o = {}) => handle(sign(cred, method, "/s3/sb/" + path, { at: at(), ...o }), env);
    const vol = await (await handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}" }), env)).json();
    const P = `vols/${vol.volume}/`;
    let rw = await mintAt(vol, "rw", { host: "laptop" }), pr = await mintAt(vol, "prune", { ttlSec: 21600 });
    ok(pr.expires <= Math.floor(at() / 1000) + 3600, "a prune token lives at most 1 h (a longer ttl is cut)", pr.expires - Math.floor(at() / 1000));
    await s3at(rw, "PUT", P + "repo/data/aa/fresh", { body: "f", headers: { "if-none-match": "*" } });
    let r = await s3at(pr, "DELETE", P + "repo/data/aa/fresh");
    ok(r.status === 403 && /younger than 48 h/.test(await r.text()), "prune: a repository object younger than 48 h isn't deleted", r.status);
    r = await handle(sign(pr, "POST", "/s3/sb/?delete", { at: at(), body: `<Delete><Object><Key>${P}repo/data/aa/fresh</Key></Object></Delete>` }), env);
    ok(/<Error><Key>[^<]*fresh<\/Key><Code>AccessDenied<\/Code><Message>prune deletes no repository object younger/.test(await r.text()), "…nor through DeleteObjects");
    // (a write between prune's look at an old object and its delete: told to retry, so the delete can't take the new one)
    for (const how of ["DELETE", "DeleteObjects"]) {
      const k = P + "repo/data/aa/again-" + how, put = () => s3at(rw, "PUT", k, { body: "new", headers: { "if-none-match": "*" } });
      await s3at(rw, "PUT", k, { body: "old", headers: { "if-none-match": "*" } });
      const head = env.backend.head.bind(env.backend);
      let mid;
      env.backend.head = async (b, key) => {
        const h = await head(b, key);
        if (key !== k || mid) return h;
        mid = 1; mid = (await put()).status;
        return { ...h, lastModified: new Date(0) };
      };
      const d = how === "DELETE" ? await s3at(pr, "DELETE", k) : await handle(sign(pr, "POST", "/s3/sb/?delete", { at: at(), body: `<Delete><Object><Key>${k}</Key></Object></Delete>` }), env);
      env.backend.head = head;
      const after = (await put()).status, twice = await s3at(pr, "DELETE", k);
      ok(d.status < 300 && mid === 503 && after === 200 && twice.status === 403 && (await (await s3at(rw, "GET", k)).text()) === "new",
        `prune (${how}): a write on the key meanwhile is told to retry, and what it then stores stays`, [d.status, mid, after, twice.status]);
    }
    await s3at(pr, "PUT", P + "prune.lock", { body: "{}", headers: { "if-none-match": "*" } });
    ok((await s3at(pr, "DELETE", P + "prune.lock")).status === 204, "…while prune.lock, fresh, is released as before");
    offset = 49 * 3600_000;
    pr = await mintAt(vol, "prune");
    ok((await s3at(pr, "DELETE", P + "repo/data/aa/fresh")).status === 204, "…and 49 h later the object is deleted");
    offset = 0;
    rw = await mintAt(vol, "rw", { host: "laptop" });

    // bases/<client>.json: bound to the host that first wrote it
    const other = await mintAt(vol, "rw", { host: "desktop" }), anon = await mintAt(vol, "rw");
    r = await s3at(rw, "PUT", P + "bases/c1.json", { body: "{\"a\":1}" });
    ok(r.status === 200, "bases/c1.json written by its first host (laptop)", r.status);
    r = await s3at(other, "PUT", P + "bases/c1.json", { body: "{\"b\":2}" });
    ok(r.status === 403 && /another host/.test(await r.text()), "…another host can't overwrite it", r.status);
    r = await s3at(anon, "PUT", P + "bases/c1.json", { body: "{}" });
    ok(r.status === 403, "…nor a token with no host", r.status);
    r = await s3at(anon, "PUT", P + "bases/c3.json", { body: "{}" });
    ok(r.status === 403 && /another host/.test(await r.text()) && (await s3at(rw, "GET", P + "bases/c3.json")).status === 404,
      "a token with no host can't write a new bases/ record either: refused, nothing stored", r.status);
    ok((await s3at(other, "PUT", P + "bases/c3.json", { body: "{\"c\":3}" })).status === 200 && (await s3at(rw, "PUT", P + "bases/c3.json", { body: "{}" })).status === 403,
      "…and it's still unbound: the first write with a host (desktop) claims it");
    r = await s3at(rw, "PUT", P + "bases/c1.json", { body: "{\"a\":2}" });
    ok(r.status === 200, "…while its own host overwrites it", r.status);
    ok((await s3at(rw, "GET", P + "bases/c1.json").then((x) => x.text())) === "{\"a\":2}", "…and the record is its host's");
    const [x, y] = await Promise.all([
      s3at(rw, "PUT", P + "bases/c2.json", { body: "{}" }),
      s3at(other, "PUT", P + "bases/c2.json", { body: "{}" }),
    ]);
    ok([x.status, y.status].sort().join() === "200,403", "two hosts writing a new bases/ record at once: one owns it, the other is refused", [x.status, y.status]);

    // budgets: B admits; null clears; the usage answer shows them
    const adminSig = (what, body) => createHmac("sha256", Buffer.from(env.ADMIN_KEY, "base64url")).update(`${what}\n${Math.floor(at() / 1000)}\n${sha(body)}`).digest("base64url");
    const budget = (obj) => { const body = JSON.stringify(obj); return handle(new Request(B + "/v1/budget", { method: "POST", headers: { "x-sb-time": String(Math.floor(at() / 1000)), authorization: "SBAdmin " + adminSig("sb-admin-budget", body) }, body }), env); };
    const bv = await (await handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}" }), env)).json();
    const brw = await mintAt(bv, "rw");
    let j = await (await budget({ volume: bv.volume, b: 500, q: 100, l: 90, snapshot: "abcdef0123" })).json();
    ok(j.ceiling === 500 && j.budget.q === 100 && j.budget.l === 90, "the admin sets a volume's B (and Q, L, the snapshot)", j);
    r = await handle(sign(brw, "PUT", `/s3/sb/vols/${bv.volume}/big`, { at: at(), body: "x".repeat(600), headers: { "if-none-match": "*" } }), env);
    ok(r.status === 403 && (await code(r)) === "QuotaExceeded", "a 600-byte write over B = 500: refused", r.status);
    r = await handle(sign(brw, "PUT", `/s3/sb/vols/${bv.volume}/small`, { at: at(), body: "x".repeat(400), headers: { "if-none-match": "*" } }), env);
    ok(r.status === 200, "…a 400-byte one fits", r.status);
    j = await (await budget({ volume: bv.volume, b: null })).json();
    ok(j.ceiling === 4 * 100 + 64 * 2 ** 20 && j.budget.b === undefined, "B cleared: the ceiling is 4 Q plus the allowance", j);
    j = await (await budget({ volume: bv.volume, q: -1 })).json();
    ok(j.error === "InvalidArgument", "a negative size is refused", j);
    const owner = JSON.stringify({ volume: bv.volume, b: 1 });
    r = await handle(new Request(B + "/v1/budget", { method: "POST", headers: { "x-sb-time": String(Math.floor(at() / 1000)), authorization: "SBOwner " + ownerSig(bv.ownerKey, "x") }, body: owner }), env);
    ok(r.status === 403, "an owner can't set a budget (admin only)", r.status);
  }
  // ---------- part 3's pre-review: the epoch before the age guard; one key's failed look in DeleteObjects ----------
  {
    const env = mkEnv({ backend: new DiskBackend(join(T, "pr3-" + Math.random().toString(36).slice(2))), now: () => Date.now() });
    const t = () => Math.floor(Date.now() / 1000);
    const mintNow = async (vol, mode, extra = {}) => { const tt = t(), body = JSON.stringify({ volume: vol.volume, mode, ...extra }); return (await handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "x-sb-time": String(tt), authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-mint\n${vol.volume}\n${mode}\n${tt}\n${sha(body)}`) }, body }), env)).json(); };
    const vol = await (await handle(new Request(B + "/v1/volumes", { method: "POST", body: "{}" }), env)).json();
    const P = `vols/${vol.volume}/`;
    const rw = await mintNow(vol, "rw", { host: "h1" }), pr = await mintNow(vol, "prune");
    const sNow = (cred, method, path, o = {}) => handle(sign(cred, method, path, { at: Date.now(), ...o }), env);
    await sNow(rw, "PUT", "/s3/sb/" + P + "repo/data/aa/f", { body: "f", headers: { "if-none-match": "*" } });
    const adminBody = JSON.stringify({ volume: vol.volume }), tt = t();
    const eb = await handle(new Request(B + "/v1/epoch", { method: "POST", headers: { "x-sb-time": String(tt), authorization: "SBAdmin " + createHmac("sha256", Buffer.from(env.ADMIN_KEY, "base64url")).update(`sb-admin-epoch\n${tt}\n${sha(adminBody)}`).digest("base64url") }, body: adminBody }), env);
    ok(eb.status === 200, "(the admin starts a new epoch)", eb.status);
    const r = await sNow(pr, "DELETE", "/s3/sb/" + P + "repo/data/aa/f");
    ok(r.status === 403 && /predates the volume/.test(await r.text()), "a pre-epoch prune token is told about the epoch, not the object's age");
    {
      const { MemLedgers } = await import("../ledger.ts");
      const ledgers = new MemLedgers(() => clock);
      const batch = mkEnv({ ledger: (b, v) => ledgers.for(b, v) });
      const v = await newVolume(batch), token = await mint(batch, v, "prune");
      const key = `vols/${v.volume}/repo/data/aa/`;
      const disk = batch.backend, del = disk.delete.bind(disk);
      disk.delete = async (...args) => {
        const size = await del(...args);
        await ledgers.for("sb", v.volume).fence();
        return size;
      };
      disk.head = async (_, k) => k.endsWith("/b") ? { lastModified: new Date(clock) } : null;
      const body = `<Delete><Object><Key>${key}a</Key></Object><Object><Key>${key}b</Key></Object></Delete>`;
      const resp = await handle(sign(token, "POST", "/s3/sb/?delete", { body }), batch);
      ok(/predates the volume/.test(await resp.text()), "a mid-batch fence takes priority over age on the next key");
    }
    // (DeleteObjects: a look that fails for one key is that key's error)
    // (an upgrade of a disk store that can't be finished renames nothing)
    {
      const { upgradeNames } = await import("../backend-disk.ts");
      const { mkdirSync, writeFileSync, readdirSync } = await import("node:fs");
      const dir = join(T, "fold"), long = "Q".repeat(100) + "~";
      mkdirSync(dir); writeFileSync(join(dir, "HEAD~"), "h"); writeFileSync(join(dir, long), "q");
      let why = "";
      try { for (const check of [true, false]) upgradeNames(dir, check); } catch (e) { why = e.message; }
      ok(/too long/.test(why) && readdirSync(dir).sort().join() === ["HEAD~", long].join(), "disk upgrade: a name that can't be converted stops it before anything is renamed", [why, readdirSync(dir)]);
      rmSync(join(dir, long)); for (const check of [true, false]) upgradeNames(dir, check);
      ok(readdirSync(dir).join() === "%48%45%41%44~", "…and without it the names are converted", readdirSync(dir));
    }
    // (forgetting snapshots is what frees space: prune may write that list over the ceiling)
    {
      const e = mkEnv({ QUOTA_BYTES: 100 }), v = await newVolume(e), w = await mint(e, v, "rw"), p = await mint(e, v, "prune");
      await s3(e, w, "PUT", `vols/${v.volume}/repo/data/aa/x`, { body: "x".repeat(100), headers: { "if-none-match": "*" } });
      const f = await s3(e, p, "PUT", `vols/${v.volume}/forgotten.json`, { body: "[1,2,3]", headers: { "if-none-match": "*" } });
      ok(f.status === 200, "prune writes forgotten.json on a volume that is full", f.status);
    }
    const env2 = mkEnv();
    const v2 = await newVolume(env2), w2 = await mint(env2, v2, "rw"), p2 = await mint(env2, v2, "prune");
    for (const n of ["a", "b", "c"]) await s3(env2, w2, "PUT", `vols/${v2.volume}/repo/data/aa/${n}`, { body: n, headers: { "if-none-match": "*" } });
    const be = env2.backend, head = be.head.bind(be);
    be.head = (b, k) => (k.endsWith("/b") ? Promise.reject(new Error("look failed")) : head(b, k));
    const xml = `<Delete>${["a", "b", "c"].map((n) => `<Object><Key>vols/${v2.volume}/repo/data/aa/${n}</Key></Object>`).join("")}</Delete>`;
    const d = await handle(sign(p2, "POST", "/s3/sb/?delete", { body: xml }), env2);
    const txt = await d.text();
    ok(d.status === 200 && /<Error><Key>[^<]*\/b<\/Key><Code>InternalError/.test(txt) && /<Deleted><Key>[^<]*\/a</.test(txt) && /<Deleted><Key>[^<]*\/c</.test(txt), "DeleteObjects: a key whose look fails is its own error; the others are deleted", txt.slice(0, 300));
  }
  // ---------- the ledger's mechanisms at the handler: the deadline, an unknown outcome, the length check ----------
  {
    const { MemLedgers } = await import("../ledger.ts");
    const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r("timed out"), ms))]);
    // (the deadline: a grace of 60.05 s less the 60 s margin leaves a write 50 ms to arrive)
    {
      const led = new MemLedgers(() => Date.now(), 60_050);
      const env = mkEnv({ now: () => Date.now(), ledger: (b, v) => led.for(b, v) });
      const t = () => Math.floor(Date.now() / 1000);
      const vol = await newVolume(env);
      const mintBody = JSON.stringify({ volume: vol.volume, mode: "rw" }), tt = t();
      const rw = await (await handle(new Request(B + "/v1/tokens", { method: "POST", headers: { "x-sb-time": String(tt), authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-mint\n${vol.volume}\nrw\n${tt}\n${sha(mintBody)}`) }, body: mintBody }), env)).json();
      const [u, init] = signRequest(rw, "PUT", B + `/s3/sb/vols/${vol.volume}/repo/data/aa/slow`, { payload: "UNSIGNED-PAYLOAD", headers: { "if-none-match": "*" }, at: Date.now() });
      init.headers["content-length"] = "100";
      const stalled = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); } });
      const r = await withTimeout(handle(new Request(u, { ...init, body: stalled, duplex: "half" }), env), 3000);
      ok(r !== "timed out" && r.status === 400 && (await code(r)) === "RequestTimeout", "a write still arriving at its reservation's deadline is cut off: 400 RequestTimeout", r === "timed out" ? r : r.status);
      const st = await led.for("sb", vol.volume).state();
      const h = await env.backend.head("sb", `vols/${vol.volume}/repo/data/aa/slow`);
      ok(!h && st.open === 0 && st.bytes === 0, "…nothing stored, and its reservation released", { h, st });
    }
    // (an unknown outcome: the backend fails with something that isn't a bad body)
    {
      const env = mkEnv({ QUOTA_BYTES: 1000 });
      const vol = await newVolume(env), rw = await mint(env, vol, "rw");
      const be = env.backend, put = be.put.bind(be);
      let fail = true;
      be.put = (...a) => (fail && a[1].endsWith("/lost") ? (fail = false, Promise.reject(new Error("connection reset"))) : put(...a));
      let r = await s3(env, rw, "PUT", `vols/${vol.volume}/repo/data/aa/lost`, { body: "L".repeat(700), headers: { "if-none-match": "*" } });
      ok(r.status === 500, "a write whose outcome is unknown (the store's call failed): 500", r.status);
      r = await s3(env, rw, "PUT", `vols/${vol.volume}/repo/data/aa/next`, { body: "N".repeat(400), headers: { "if-none-match": "*" } });
      ok(r.status === 403 && (await code(r)) === "QuotaExceeded", "…its 700 bytes still count: a 400-byte write that fits only without them is refused", r.status);
      r = await s3(env, rw, "PUT", `vols/${vol.volume}/repo/data/aa/fits`, { body: "F".repeat(300), headers: { "if-none-match": "*" } });
      ok(r.status === 200, "…a 300-byte one fits", r.status);
    }
    // (the length check is the handler's own: a backend that doesn't check lengths still gets nothing too long)
    {
      const env = mkEnv();
      const vol = await newVolume(env), rw = await mint(env, vol, "rw");
      const be = env.backend;
      let stored = null, received = 0;
      be.put = async (_b, _k, body) => { const r = body.getReader(); let n = 0; for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; received = n; } stored = n; return { ok: true, etag: "e", size: n, prevSize: null }; };
      const [u, init] = signRequest(rw, "PUT", B + `/s3/sb/vols/${vol.volume}/repo/data/aa/long`, { payload: "UNSIGNED-PAYLOAD", headers: { "if-none-match": "*" }, at: clock });
      init.headers["content-length"] = "50";
      const r = await handle(new Request(u, { ...init, body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(40)); c.enqueue(new Uint8Array(60)); c.close(); } }), duplex: "half" }), env);
      ok(r.status === 400 && (await code(r)) === "IncompleteBody" && stored === null && received <= 50, "a body longer than its Content-Length, to a backend that doesn't check: cut off at its length (nothing past it passed on), 400, nothing stored", { status: r.status, stored, received });
    }
  }
  // ---------- the inventory: objects written before the ledger existed are counted once ----------
  {
    const env = mkEnv();
    const vol = await newVolume(env);
    const P = `vols/${vol.volume}/`;
    for (let i = 0; i < 1003; i++) await env.backend.put("sb", `${P}old/${String(i).padStart(4, "0")}`, new Uint8Array(10), { size: 10, ifNoneMatch: true });
    const inv = async (cursor) => {
      const t = Math.floor(clock / 1000), body = JSON.stringify({ volume: vol.volume, ...(cursor ? { cursor } : {}) });
      return (await handle(new Request(B + "/v1/inventory", { method: "POST", headers: { "x-sb-time": String(t), authorization: "SBAdmin " + createHmac("sha256", Buffer.from(env.ADMIN_KEY, "base64url")).update(`sb-admin-inventory\n${t}\n${sha(body)}`).digest("base64url") }, body }), env)).json();
    };
    const a = await inv();
    const b = await inv(a.cursor);
    const usage = async () => { const t = Math.floor(clock / 1000); return (await handle(new Request(B + `/v1/usage?volume=${vol.volume}`, { headers: { "x-sb-time": String(t), authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-usage\n${vol.volume}\n${t}`) } }), env)).json(); };
    let u = await usage();
    ok(a.seen === 1000 && a.adopted === 1000 && a.cursor && b.seen === 3 && b.adopted === 3 && !b.cursor && u.stored.bytes === 10030 && u.stored.objects === 1003,
      "the admin's inventory counts the 1003 objects written before the ledger, a page of 1000 at a time", { a: { ...a, cursor: !!a.cursor }, b, stored: u.stored });
    const again = await inv();
    u = await usage();
    ok(again.adopted === 0 && u.stored.bytes === 10030, "…and run again, counts nothing twice", { again, stored: u.stored });
    const t = Math.floor(clock / 1000), body = JSON.stringify({ volume: vol.volume });
    const r = await handle(new Request(B + "/v1/inventory", { method: "POST", headers: { "x-sb-time": String(t), authorization: "SBOwner " + ownerSig(vol.ownerKey, "x") }, body }), env);
    ok(r.status === 403, "the inventory is the admin's only", r.status);
  }
} finally {
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
