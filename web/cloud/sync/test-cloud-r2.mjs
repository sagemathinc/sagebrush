// ci: web-sync.10 order=46
// A2, a cloud volume's direct R2 access (web/cloud/sync/r2-auth.mjs; plans/cloud-drive-interfaces.md §2): the SigV4
// presigner against AWS's published example; an upload URL's signed headers (content-length and the checksum, which is
// the object's name), path (the push's staging only) and life (10 minutes); a read credential's locally signed JWT
// (verified here with Node's HMAC: GetObject and HeadObject only, one volume's canonical paths only, 15 minutes at
// most); and the two routes (same authority as every other route, ownership, the push's live lease of this device,
// the request's limits, 503 naming the variable while the R2 values aren't set).  The live checks against R2 itself
// (a PUT to HEAD refused, a mismatched checksum refused) run on DEV once the parent token is set.
//
//   node web/cloud/sync/test-cloud-r2.mjs
import { createHash, createHmac } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { checksumHeader, presign, presignGet, presignPut, r2Config, readCredential, readKey, readPaths, R2_AUTH } from "./r2-auth.mjs";

let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64 = (s) => Buffer.from(s).toString("base64");
const throws = async (f) => { try { await f(); return false; } catch { return true; } };
// (R2's formats: the access key id is the API token's id, 32 hex; the secret is a SHA-256, 64 hex)
const R2 = { R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", R2_PARENT_ACCESS_KEY_ID: "fedcba9876543210fedcba9876543210", R2_PARENT_SECRET_ACCESS_KEY: sha("parent token value") };
const cfg = r2Config({ SHARE_DEV: "1", ...R2 }).ok;
const VID = "abcdefghijklmnopqrstuvwxyz", PUSH = "zyxwvutsrqponmlkjihgfedcba", NAME = sha("pack bytes");

// ---- the presigner: AWS's published query-string example, byte for byte
{
  const u = await presign({ method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", region: "us-east-1", expires: 86400, amzDate: "20130524T000000Z", keyId: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" });
  ok(u.endsWith("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"), "AWS's presigned GET example: " + u);
}

// ---- configuration: every value or a 503 naming the first missing one (never a value)
ok(r2Config({}).missing === "R2_ACCOUNT_ID", "no values: R2_ACCOUNT_ID named");
ok(r2Config({ ...R2, R2_PARENT_ACCESS_KEY_ID: undefined }).missing === "R2_PARENT_ACCESS_KEY_ID", "no key id: named");
ok(r2Config({ ...R2, R2_PARENT_SECRET_ACCESS_KEY: "" }).missing === "R2_PARENT_SECRET_ACCESS_KEY", "an empty secret: named");
ok(r2Config({ ...R2, R2_ACCOUNT_ID: "NOT-HEX" }).missing === "R2_ACCOUNT_ID", "a malformed account id: named");
ok(r2Config({ ...R2, R2_PARENT_ACCESS_KEY_ID: R2.R2_PARENT_ACCESS_KEY_ID + "0" }).missing === "R2_PARENT_ACCESS_KEY_ID", "a 33-character key id: named");
ok(r2Config({ ...R2, R2_PARENT_ACCESS_KEY_ID: R2.R2_PARENT_ACCESS_KEY_ID.toUpperCase() }).missing === "R2_PARENT_ACCESS_KEY_ID", "an upper-case key id: named");
ok(r2Config({ ...R2, R2_PARENT_SECRET_ACCESS_KEY: R2.R2_PARENT_SECRET_ACCESS_KEY.slice(1) }).missing === "R2_PARENT_SECRET_ACCESS_KEY", "a 63-character secret: named");
ok(r2Config({ ...R2, R2_PARENT_SECRET_ACCESS_KEY: "parent-secret-value" }).missing === "R2_PARENT_SECRET_ACCESS_KEY", "a secret not 64 hex: named");
ok(cfg && cfg.bucket === "sagebrush-cloud-dev", "the DEV bucket");
ok(r2Config({ ...R2, CLOUD_BUCKET_NAME: "sagebrush-cloud" }).ok?.bucket === "sagebrush-cloud", "elsewhere: the bucket the site's config names");
ok(r2Config(R2).missing === "CLOUD_BUCKET_NAME" && r2Config({ ...R2, CLOUD_BUCKET_NAME: "No Such" }).missing === "CLOUD_BUCKET_NAME", "elsewhere with no name, or no bucket's: named, and nothing is signed");

// ---- an upload URL: the push's staging only, the length and the checksum signed, 10 minutes
{
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const p = await presignPut(cfg, VID, PUSH, NAME, 1234, now);
  const u = new URL(p.url);
  ok(u.host === `${R2.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, "R2's endpoint");
  ok(u.pathname === `/sagebrush-cloud-dev/up/${VID}/${PUSH}/${NAME}`, "the push's staging key only: " + u.pathname);
  ok(u.searchParams.get("X-Amz-SignedHeaders") === "content-length;host;x-amz-checksum-sha256", "length and checksum signed: " + u.searchParams.get("X-Amz-SignedHeaders"));
  ok(u.searchParams.get("X-Amz-Expires") === String(R2_AUTH.putS) && R2_AUTH.putS <= 600, "at most 10 minutes");
  ok(p.expires_ms === now + 600_000, "expires_ms");
  ok(p.headers["x-amz-checksum-sha256"] === Buffer.from(NAME, "hex").toString("base64"), "the checksum is the name's bytes, base64");
  ok(checksumHeader(NAME) === p.headers["x-amz-checksum-sha256"], "checksumHeader");
  ok(!p.url.includes(R2.R2_PARENT_SECRET_ACCESS_KEY), "the URL carries no secret");
  // (another length or checksum changes the signature: a client can't reuse a URL for other bytes)
  const q = await presignPut(cfg, VID, PUSH, NAME, 1235, now);
  ok(new URL(q.url).searchParams.get("X-Amz-Signature") !== u.searchParams.get("X-Amz-Signature"), "the length is in the signature");
  ok(await throws(() => presignPut(cfg, VID, PUSH, "../HEAD", 1, now)), "a name not 64 hex: refused");
  ok(await throws(() => presignPut(cfg, "v/x", PUSH, NAME, 1, now)), "a bad vid: refused");
  ok(await throws(() => presignPut(cfg, VID, PUSH, NAME, 0, now)), "size 0: refused");
  // (never past the lease's end: 60 s left gives a 60 s URL; under a second left, none)
  const near = await presignPut(cfg, VID, PUSH, NAME, 10, now, now + 60_000);
  ok(new URL(near.url).searchParams.get("X-Amz-Expires") === "60" && near.expires_ms === now + 60_000, "60 s of lease left: a 60 s URL");
  ok(await throws(() => presignPut(cfg, VID, PUSH, NAME, 10, now, now + 999)), "under a second of lease: refused");
  ok(new URL((await presignPut(cfg, VID, PUSH, NAME, 10, now, now + 3_600_000)).url).searchParams.get("X-Amz-Expires") === "600", "a long lease: still 10 minutes at most");
}

// ---- a read URL: one canonical key, host only signed (so a Range may be added), 10 minutes
{
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const g = await presignGet(cfg, VID, "data", NAME, now);
  const u = new URL(g.url);
  ok(u.pathname === `/sagebrush-cloud-dev/v/${VID}/data/${NAME.slice(0, 2)}/${NAME}`, "a data key: " + u.pathname);
  ok(u.searchParams.get("X-Amz-SignedHeaders") === "host" && u.searchParams.get("X-Amz-Expires") === "600", "host signed, 10 minutes");
  ok(new URL((await presignGet(cfg, VID, "config", undefined, now)).url).pathname === `/sagebrush-cloud-dev/v/${VID}/config`, "config");
  ok(readKey(VID, "keys", NAME) === `v/${VID}/keys/${NAME}`, "a key file");
  ok(readKey(VID, "locator", NAME + "/0a") === `v/${VID}/sbx/loc/${NAME}/0a`, "a locator shard");
  for (const id of [NAME, NAME + "/0", NAME + "/0ab", NAME + "/0a/b", "set-1/0a", NAME + "/../0a"]) ok(await throws(() => presignGet(cfg, VID, "locator", id, now)), "no locator shard: " + id);
  for (const [k, id] of [["HEAD", undefined], ["up", NAME], ["data", "../x"], ["config", NAME], ["data", undefined]]) ok(await throws(() => presignGet(cfg, VID, k, id, now)), `kind ${k} id ${id}: refused`);
}

// ---- a read credential: HS256 over the parent secret; Get/Head only; this volume's canonical paths only
{
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const c = await readCredential(cfg, VID, now);
  const jwt = Buffer.from(c.session_token, "base64").toString().replace(/^jwt\//, "");
  const [h64, p64, s64] = jwt.split(".");
  const want = createHmac("sha256", R2.R2_PARENT_SECRET_ACCESS_KEY).update(`${h64}.${p64}`).digest("base64url");
  ok(s64 === want, "the JWT is HS256 over the parent secret");
  ok(c.secret_access_key === sha(jwt), "the secret is the JWT's SHA-256");
  ok(c.access_key_id === R2.R2_PARENT_ACCESS_KEY_ID && c.endpoint === `https://${R2.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, "key id, endpoint");
  const p = JSON.parse(Buffer.from(p64, "base64url").toString());
  ok(JSON.stringify(p.actions) === '["GetObject","HeadObject"]', "Get and Head only: " + JSON.stringify(p.actions));
  ok(JSON.stringify(p.paths) === JSON.stringify(readPaths(VID)), "the volume's paths");
  ok(p.paths.prefixPaths.every((x) => x.startsWith(`v/${VID}/`) && x.endsWith("/")) && p.paths.objectPaths.every((x) => x.startsWith(`v/${VID}/`)), "under v/<vid>/ only");
  ok(!JSON.stringify(p.paths).includes("up/") && !p.paths.prefixPaths.includes(`v/${VID}/`), "never staging, never the bare prefix");
  ok(p.bucket === "sagebrush-cloud-dev" && p.sub === R2.R2_ACCOUNT_ID && p.iss === R2.R2_PARENT_ACCESS_KEY_ID && p.aud === `${R2.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, "claims");
  ok(p.exp - p.iat === 900 && c.expires_ms === p.exp * 1000, "15 minutes");
  ok(await throws(() => readCredential(cfg, VID, now, 16 * 60_000)), "longer than 15 minutes: refused");
  ok(!JSON.stringify(c).includes(R2.R2_PARENT_SECRET_ACCESS_KEY), "the parent secret appears nowhere in the credential");
}

// ---- the routes
const A = "c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101", B = "c1c1c1c1-0002-4c1c-8c1c-c1c1c1c1c102";
// (the route variants: nothing set, a 33-character key id, a 63-character secret, then all well formed)
const variants = [
  ["R2_ACCOUNT_ID", {}],
  ["R2_PARENT_ACCESS_KEY_ID", { ...R2, R2_PARENT_ACCESS_KEY_ID: R2.R2_PARENT_ACCESS_KEY_ID + "0" }],
  ["R2_PARENT_SECRET_ACCESS_KEY", { ...R2, R2_PARENT_SECRET_ACCESS_KEY: R2.R2_PARENT_SECRET_ACCESS_KEY.slice(1) }],
  [null, R2],
];
for (const [missing, bindings] of variants) {
  const configured = missing === null;
  const h = await startCloud({ accounts: [A, B], cloud: true, bindings });
  try {
    const cA1 = await h.signIn(A), cA2 = await h.signIn(A), cB = await h.signIn(B);
    const tokenOf = async (cookie) => (await (await h.fetchAt(h.url, "/api/cloud/v1/token", { headers: { cookie, origin: h.url } })).json()).token;
    const tA1 = await tokenOf(cA1), tA2 = await tokenOf(cA2), tB = await tokenOf(cB);
    const call = (cookie, token, method, path, o = {}) => {
      const headers = { cookie, origin: h.url, ...(token ? { authorization: "Bearer " + token } : {}), ...(o.headers ?? {}) };
      const body = o.json !== undefined ? JSON.stringify(o.json) : undefined;
      if (body !== undefined) Object.assign(headers, { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) });
      return h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers, ...(body !== undefined ? { body } : {}) });
    };
    const A1 = (m, p, o) => call(cA1, tA1, m, p, o), A2 = (m, p, o) => call(cA2, tA2, m, p, o), Bc = (m, p, o) => call(cB, tB, m, p, o);
    const made = await (await A1("POST", "volumes", { json: { sealed_meta: "m", config: b64("config"), key_commitment: "kc" } })).json();
    const vid = made.vid;
    const push = (await (await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 0 } })).json()).push_id;
    const urls = (o, as = A1, p = push) => as("POST", `volumes/${vid}/pushes/${p}/upload-urls`, { json: o });
    const creds = (o, as = A1) => as("POST", `volumes/${vid}/credentials`, { json: o });
    ok(typeof vid === "string" && typeof push === "string", "a volume and a push");

    if (!configured) {
      const named = async (r, what) => {
        const body = await r.text();
        ok(r.status === 503 && body.includes(missing) && !Object.values(bindings).some((v) => body.includes(v)), `${what} with ${missing} unset or malformed: 503 naming it, no value: ${r.status}`);
      };
      await named(await creds({ mode: "read" }), "credentials");
      await named(await A1("POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind: "config" }] } }), "read-urls");
      await named(await urls({ objects: [{ name: NAME, size: 10 }] }), "upload-urls");
      // (the proxy path still works)
      const bytes = Buffer.from("pack bytes");
      const put = await h.fetchAt(h.url, `/api/cloud/v1/volumes/${vid}/pushes/${push}/objects/${NAME}`, { method: "PUT", headers: { cookie: cA1, origin: h.url, authorization: "Bearer " + tA1, "content-length": String(bytes.length) }, body: bytes });
      ok(put.status === 200, "the proxy PUT still works: " + put.status);
      continue;
    }

    // credentials
    const r = await creds({ mode: "read" });
    const c = await r.json();
    ok(r.status === 200 && typeof c.session_token === "string" && c.bucket === "sagebrush-cloud-dev", "a read credential: " + r.status);
    ok(!JSON.stringify(c).includes(R2.R2_PARENT_SECRET_ACCESS_KEY), "the response carries no parent secret");
    ok(r.headers.get("cache-control") === "no-store", "no-store");
    ok((await creds({ mode: "write" })).status === 400, "mode write: 400");
    ok((await creds({})).status === 400, "no mode: 400");
    ok((await creds({ mode: "read" }, Bc)).status === 403, "another account's volume: 403");
    ok((await call(cA1, null, "POST", `volumes/${vid}/credentials`, { json: { mode: "read" } })).status === 401, "no token: 401");
    ok((await call(cA1, tA1, "POST", `volumes/${vid}/credentials`, { json: { mode: "read" }, headers: { origin: "https://elsewhere.example" } })).status === 403, "another origin: 403");
    ok((await A1("POST", `volumes/${"q".repeat(26)}/credentials`, { json: { mode: "read" } })).status === 404, "no such volume: 404");

    // read URLs (the browser's reads)
    const g = await A1("POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind: "config" }, { kind: "data", id: NAME }] } });
    const gb = await g.json();
    ok(g.status === 200 && gb.urls.length === 2 && new URL(gb.urls[0].url).pathname === `/sagebrush-cloud-dev/v/${vid}/config`, "read URLs: " + g.status);
    ok((await Bc("POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind: "config" }] } })).status === 403, "read URLs, another account: 403");
    ok((await A1("POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind: "HEAD" }] } })).status === 400, "read URL for HEAD: 400 (HEAD comes through the route)");
    ok((await A1("POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind: "up", id: NAME }] } })).status === 400, "read URL for staging: 400");
    ok((await A1("POST", `volumes/${vid}/read-urls`, { json: { objects: [] } })).status === 400, "no objects: 400");
    // (SEC's rows: a foreign or unlisted key is refused, whatever its spelling; the answer never holds a credential)
    for (const [kind, id] of [["data", "../" + NAME.slice(3)], ["data", NAME.slice(0, 60) + "%2F.."], ["data", NAME.slice(0, 62) + "/x"], ["data", NAME.toUpperCase()], ["index", `${NAME}/../../${"q".repeat(26)}`], ["sbx", NAME], ["up", NAME], ["config", NAME], ["../v", NAME]])
      ok((await A1("POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind, id }] } })).status === 400, `read URL for ${kind}/${id}: 400`);
    const otherVid = (await (await Bc("POST", "volumes", { json: { sealed_meta: "m", config: b64("config"), key_commitment: "kc" } })).json()).vid;
    ok((await A1("POST", `volumes/${otherVid}/read-urls`, { json: { objects: [{ kind: "config" }] } })).status === 403, "read URLs for another account's volume: 403");
    ok(gb.urls.every((x) => new URL(x.url).pathname.startsWith(`/sagebrush-cloud-dev/v/${vid}/`)), "every URL under this volume's prefix");
    ok(!/session_token|secret_access_key|access_key_id/.test(JSON.stringify(gb)) && !JSON.stringify(gb).includes(R2.R2_PARENT_SECRET_ACCESS_KEY), "no credential in the read-urls answer");
    // (expiry: each URL names its signing time and 600 s; R2 refuses it after that, checked live on DEV)
    for (const x of gb.urls) {
      const q = new URL(x.url).searchParams;
      const signed = Date.parse(q.get("X-Amz-Date").replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
      ok(q.get("X-Amz-Expires") === "600" && x.expires_ms === signed + 600_000 && Math.abs(signed - Date.now()) < 60_000, "a read URL expires 10 minutes after it was signed");
    }

    // upload URLs
    const u = await urls({ objects: [{ name: NAME, size: 10 }, { name: sha("index"), size: 3 }] });
    const ub = await u.json();
    ok(u.status === 200 && ub.urls.length === 2 && ub.urls[0].name === NAME, "two upload URLs: " + u.status);
    ok(ub.urls.every((x) => new URL(x.url).pathname === `/sagebrush-cloud-dev/up/${vid}/${push}/${x.name}`), "each to this push's staging");
    const other = (await urls({ objects: [{ name: NAME, size: 10 }] }, A2)).status;
    ok(other === 410, "another device's push (same account): 410: " + other);
    ok((await urls({ objects: [{ name: NAME, size: 10 }] }, Bc)).status === 403, "another account: 403");
    ok((await urls({ objects: [{ name: NAME, size: 10 }] }, A1, "q".repeat(26))).status === 410, "no such push: 410");
    ok((await urls({ objects: [] })).status === 400, "no objects: 400");
    ok((await urls({ objects: Array.from({ length: 201 }, (_, i) => ({ name: sha("o" + i), size: 1 })) })).status === 400, "201 objects: 400");
    ok((await urls({ objects: [{ name: NAME, size: 1 }, { name: NAME, size: 1 }] })).status === 400, "a name twice: 400");
    ok((await urls({ objects: [{ name: "HEAD", size: 1 }] })).status === 400, "a name not 64 hex: 400");
    ok((await urls({ objects: [{ name: NAME, size: (64 << 20) + 1 }] })).status === 413, "over 64 MiB: 413");
    ok((await urls({ objects: [{ name: NAME, size: 0 }] })).status === 413, "size 0: 413");
    ok((await urls({ objects: [{ name: NAME, size: 1.5 }] })).status === 413, "a fractional size: 413");
    // (an upload URL never outlives its push's lease, nor the lease's 24-hour cap)
    const volume = (await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"));
    const v = volume.get(volume.idFromName("vol:" + vid));
    const t0 = Date.now();
    await v.testLeaseUntil({ push_id: push, expires: t0 + 60_000 });
    const n1 = (await (await urls({ objects: [{ name: NAME, size: 10 }] })).json()).urls[0];
    ok(Number(new URL(n1.url).searchParams.get("X-Amz-Expires")) <= 60 && n1.expires_ms <= t0 + 60_000, "60 s of lease left: the URL expires by the lease's end: " + new URL(n1.url).searchParams.get("X-Amz-Expires"));
    await v.testLeaseUntil({ push_id: push, expires: t0 + 3_600_000, started: t0 - 24 * 3600_000 + 60_000 });
    const n2 = (await (await urls({ objects: [{ name: NAME, size: 10 }] })).json()).urls[0];
    ok(Number(new URL(n2.url).searchParams.get("X-Amz-Expires")) <= 60 && n2.expires_ms <= t0 + 60_000, "60 s before the 24-hour cap: the URL expires by the cap: " + new URL(n2.url).searchParams.get("X-Amz-Expires"));
    await v.testLeaseUntil({ push_id: push, expires: Date.now() + 500, started: Date.now() });
    const n3 = await urls({ objects: [{ name: NAME, size: 10 }] });
    ok(n3.status === 410, "under a second of lease left: 410, renew first: " + n3.status);
  } finally {
    await h.stop();
  }
}

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
