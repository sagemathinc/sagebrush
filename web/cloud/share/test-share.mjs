// ci: web-sync.1 order=11
// Tests for the share API and the files Worker (web/cloud/share/), in Miniflare
// with a real D1 and R2 simulation; DEV's /auth/dev signs in, and the accounts' plans are the test's own (test-plans.ts).
//
//   node web/cloud/share/test-share.mjs
import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { migrations } from "./migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test";
const FILES = "https://files.test";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

let failures = 0;
let count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64url = (b) => Buffer.from(b).toString("base64url");

// (bundled with bun, which the web build uses too)
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
// (no AUTH_PROVIDER: no sign-in provider; DEV's /auth/dev signs in, and the accounts' plans are the test's own, through
// the test entry's plan seam: plan() below)
const bindings = { SESSION_KEY: "session-key", FILES_ORIGIN: FILES, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "share",
    modules: true,
    script,
    compatibilityDate: "2026-10-01",
    d1Databases: ["SHARE_DB"],
    r2Buckets: ["SHARE_BUCKET"],
    bindings,
  }],
}));
const db = await mf.getD1Database("SHARE_DB");
const bucket = await mf.getR2Bucket("SHARE_BUCKET");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
// (the accounts' plans, through the test entry's plan seam (web/cloud/share/test-plans.ts): plan(a, limits) sets one,
// plan(a, null) says the account has none (no uploads); held() holds every request at its account's plan lookup)
await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
const plan = (a, l) => db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2) ON CONFLICT(account_id) DO UPDATE SET plan = ?2").bind(a, l === null ? null : JSON.stringify(l)).run();
const held = (a, on) => db.prepare("UPDATE test_plans SET held = ?2 WHERE account_id = ?1").bind(a, on ? 1 : 0).run();

// ---- G-3a (security audit G-3): every response with a body that the product sends is typed and nosniff, so a
// same-origin <script src> can't run it.  Redirects carry no body (not checked: the MIME check applies to where one
// leads).  Counted by kind and status; each miss is listed (G3A-MISS kind status), so a control's set can be compared.
const sniff = { counts: new Map(), misses: new Set() };
// (and every one says it is never to be indexed, redirects too: a share is reached by its link only)
const robots = { n: 0, seen: [], misses: new Set() };
function sniffed(kind, r) {
  robots.n++;
  robots.seen.push(`${kind}:${r.status}`);
  if (r.headers.get("x-robots-tag") !== "noindex, nofollow") robots.misses.add(`${kind} ${r.status}`);
  if (r.status >= 300 && r.status < 400) return r;
  const k = `${kind} ${r.status}`;
  sniff.counts.set(k, (sniff.counts.get(k) ?? 0) + 1);
  if (r.headers.get("x-content-type-options") !== "nosniff") sniff.misses.add(k);
  return r;
}
function sniffReport(need) {
  for (const [kind, test, what] of need) {
    const n = [...sniff.counts].filter(([k]) => k.split(" ")[0] === kind && test(+k.split(" ")[1])).reduce((a, [, c]) => a + c, 0);
    ok(n >= 1, `G-3a: ${kind} ${what} responses checked for nosniff (${n})`);
  }
  for (const m of [...sniff.misses].sort()) console.log(`G3A-MISS ${m}`);
  console.log(`G3A-COUNTS ${[...sniff.counts].sort().map(([k, c]) => `${k.replace(" ", ":")}=${c}`).join(" ")}`);
  const total = [...sniff.counts.values()].reduce((a, b) => a + b, 0);
  ok(sniff.misses.size === 0, `G-3a: every product response with a body is nosniff (${total} checked; by kind and status: ${[...sniff.counts].sort().map(([k, c]) => `${k}=${c}`).join(", ")})`);
}
// (the share API's own paths; the test entry's /__preview/ seam and its "not the API" fallback aren't the product)
const shareApi = (path) => /^\/(auth|api\/share|api\/admin)\//.test(new URL(SITE + path).pathname);
const fetchSite = (path, init = {}) => {
  const p = dispatch(mf, SITE + path, { redirect: "manual", ...init });
  return shareApi(path) ? p.then((r) => sniffed("share", r)) : p;
};
const sessionOf = (r) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));

// (DEV's sign-in, /auth/dev: there is no other with no AUTH_PROVIDER)
async function signIn(account_id) {
  const r = await fetchSite("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id }) });
  return { r, session: sessionOf(r) };
}

function api(session) {
  const h = (extra = {}) => ({ cookie: session, origin: SITE, ...extra });
  return {
    get: (p) => fetchSite(p, { headers: h() }),
    post: (p, body, extra = {}) => fetchSite(p, { method: "POST", headers: h({ "content-type": "application/json", ...extra }), body: JSON.stringify(body) }),
    put: (p, bytes, extra = {}) => fetchSite(p, { method: "PUT", headers: h({ "content-type": "application/octet-stream", ...extra }), body: bytes }),
    del: (p) => fetchSite(p, { method: "DELETE", headers: h() }),
  };
}

async function upload(c, files, title = "T") {
  const col = await (await c.post("/api/share/collections", { title })).json();
  const blobs = files.map(([path, bytes]) => ({ path, sha256: sha(bytes), size: bytes.length, bytes }));
  const ck = await (await c.post("/api/share/check", { blobs: blobs.map(({ sha256, size }) => ({ sha256, size })) })).json();
  for (const b of blobs) if (ck.missing.includes(b.sha256)) await c.put(`/api/share/blob/${b.sha256}`, b.bytes);
  const v = await c.post(`/api/share/collections/${col.id}/versions`, { files: blobs.map(({ path, sha256, size }) => ({ path, sha256, size })), license: "CC-BY-4.0" });
  return { col: col.id, v, blobs };
}

// ---- sign-in: with no AUTH_PROVIDER there is no sign-in provider (/auth/login and /auth/callback 404); DEV's
// /auth/dev makes the session
{
  for (const p of ["/auth/login", "/auth/login?return=%2Fx", "/auth/callback?code=x&state=y"]) {
    const r = await fetchSite(p);
    ok(r.status === 404 && !r.headers.get("location") && !sessionOf(r), `${p} with no AUTH_PROVIDER: 404, no redirect, no session (${r.status})`);
  }
  const { r, session } = await signIn(A);
  ok(r.status === 200 && session, "/auth/dev starts a session");
  const setc = r.headers.getSetCookie().join("\n");
  ok(/HttpOnly/.test(setc) && /Secure/.test(setc) && /SameSite=Lax/.test(setc), "the session cookie is HttpOnly, Secure, SameSite=Lax");
  await plan(A, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const me = await (await api(session).get("/api/share/me")).json();
  ok(me.account_id === A && me.limits.storage_bytes === 10_000 && me.usage === 0, "me: account, limits from the account's plan, usage");
  // (an old 'legacy' session, as CoCalc's sign-in made them: never counted now)
  const lt = b64url(Buffer.alloc(32, 7));
  await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind) VALUES (?1, ?2, ?3, ?4, 'legacy')").bind(sha(lt), A, Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000) + 86400).run();
  ok((await fetchSite("/api/share/me", { headers: { cookie: `__Host-sb_session=${lt}` } })).status === 401, "a 'legacy' session (CoCalc's sign-in's, before) doesn't count: 401");
  await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(sha(lt)).run();
}
{
  const r = await fetchSite("/api/share/me");
  ok(r.status === 401, "no session: 401");
  const d = await fetchSite("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "wrong", account_id: A }) });
  ok(d.status === 403, "dev sign-in needs the dev token");
}
// ---- DEV's /auth/dev: a short session when asked (ttl, whole seconds 300 to 32400), else 30 days (plan-fuzz-F3b A1)
{
  const D = "33333333-3333-4333-8333-333333333333";
  const dev = (body, token = "dev-token") => fetchSite("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token, account_id: D, ...body }) });
  const rowOf = async (r) => {
    const c = sessionOf(r);
    return c ? db.prepare("SELECT created, expires FROM sessions WHERE token_hash = ?1").bind(sha(c.slice(c.indexOf("=") + 1))).first() : null;
  };
  const maxAge = (r) => Number((r.headers.getSetCookie().find((c) => c.startsWith("__Host-sb_session=")) ?? "").match(/Max-Age=(\d+)/)?.[1] ?? NaN);
  const sessionsOfD = async () => (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(D).first()).n;
  // (none asked: 30 days, as before)
  const t0 = Date.now();
  const r0 = await dev({});
  const j0 = await r0.json(), row0 = await rowOf(r0);
  const rm = (await db.prepare("SELECT reauth_ms FROM sessions WHERE token_hash = ?1").bind(sha(sessionOf(r0).slice(sessionOf(r0).indexOf("=") + 1))).first())?.reauth_ms;
  ok(Number.isSafeInteger(rm) && rm >= t0 - 1000 && rm <= Date.now() + 1000, "re-auth: /auth/dev's session (DEV only) is re-authenticated now", { t0, rm });
  ok(r0.status === 200 && row0 && row0.expires - row0.created === 30 * 86400 && j0.expires === row0.expires && maxAge(r0) === 30 * 86400, `dev sign-in without ttl: a 30-day session, as before (${row0?.expires - row0?.created} s, Max-Age ${maxAge(r0)}, answered expires ${j0.expires === row0?.expires})`);
  // (the bounds, and one between: the session ends exactly ttl after it starts, the cookie says so, the answer too)
  for (const ttl of [300, 2700, 32400]) {
    const r = await dev({ ttl });
    const j = await r.json(), row = await rowOf(r);
    ok(r.status === 200 && row && row.expires - row.created === ttl && j.expires === row.expires && maxAge(r) === ttl, `dev sign-in with ttl ${ttl}: the session ends ttl after it starts (${row?.expires - row?.created} s), Max-Age ${maxAge(r)}, answered expires ${j.expires === row?.expires}`);
  }
  // (anything else is refused, and makes no session)
  for (const ttl of [299, 32401, 0, -300, 300.5, "300", null, true, 1e20, [300], { s: 300 }]) {
    const n = await sessionsOfD();
    const r = await dev({ ttl });
    ok(r.status === 400 && !sessionOf(r) && (await sessionsOfD()) === n, `dev sign-in with ttl ${JSON.stringify(ttl)}: 400, no session (${r.status})`);
  }
  // (a ttl doesn't stand in for the token: still 403, no session)
  {
    const n = await sessionsOfD();
    const r = await dev({ ttl: 300 }, "wrong");
    ok(r.status === 403 && !sessionOf(r) && (await sessionsOfD()) === n, `dev sign-in with a ttl and the wrong token: 403, no session (${r.status})`);
  }
  // (a short session works, and once past its end is refused: share's check, and sync's sessionOf, read the same expires)
  {
    const r = await dev({ ttl: 300 });
    const c = sessionOf(r);
    const me = await fetchSite("/api/share/me", { headers: { cookie: c } });
    ok(me.status === 200 && (await me.json()).account_id === D, "a ttl session is signed in");
    await db.prepare("UPDATE sessions SET expires = ?2 WHERE token_hash = ?1").bind(sha(c.slice(c.indexOf("=") + 1)), Math.floor(Date.now() / 1000) - 1).run();
    ok((await fetchSite("/api/share/me", { headers: { cookie: c } })).status === 401, "a ttl session past its end: 401");
  }
  // (revoked by its own logout, as the harness's launcher does: 401 after)
  {
    const r = await dev({ ttl: 300 });
    const c = sessionOf(r);
    const out = await fetchSite("/auth/logout", { method: "POST", headers: { origin: SITE, cookie: c } });
    ok(out.status === 200 && (await fetchSite("/api/share/me", { headers: { cookie: c } })).status === 401 && !(await rowOf(r)), "a ttl session logged out: its row gone, 401 after");
  }
}
// ---- /auth/dev only where SHARE_DEV=1 and the DEV token are bound: production binds neither (the config test,
// web/site/test-no-test-accounts-in-prod.mjs); here, the same Worker without them answers 404 and makes no session
for (const [what, b] of [["neither bound (production)", { SHARE_DEV: undefined, DEV_AUTH_TOKEN: undefined }], ["the DEV token alone", { SHARE_DEV: undefined }], ["SHARE_DEV alone", { DEV_AUTH_TOKEN: undefined }]]) {
  const bound = Object.fromEntries(Object.entries({ ...bindings, ...b }).filter(([, v]) => v !== undefined));
  const other = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "share", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings: bound }] }));
  try {
    const r = await dispatch(other, SITE + "/auth/dev", { method: "POST", redirect: "manual", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: "44444444-4444-4444-8444-444444444444", ttl: 300 }) });
    ok(r.status === 404 && !sessionOf(r) && (await r.text()).includes("not found"), `/auth/dev with ${what}: 404, no session (${r.status})`);
  } finally {
    await other.dispose();
  }
}

// ---- uploading and reading
const keyOf = async (account, h) => (await db.prepare("SELECT key FROM holdings WHERE account_id = ?1 AND sha256 = ?2").bind(account, h).first())?.key ?? null;
const stored = async (key) => !!key && !!(await bucket.head(key));
const tick = async () => (await mf.getWorker()).scheduled({ cron: "17 3 * * *" });
const fileAt = (col, h, init) => dispatch(mf, `${FILES}/c/${col}/${h}`, { redirect: "manual", ...init }).then((r) => sniffed("files", r));
const a = api((await signIn(A)).session);
await plan(B, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
const b = api((await signIn(B)).session);
const data = Buffer.from("x,y\n1,2\n3,4\n");
const nb = Buffer.from('{"cells": []}');
let colA, keyA;
{
  const bad = await a.put(`/api/share/blob/${sha(data)}`, Buffer.from("not the data"));
  ok(bad.status === 400, "R2 refuses bytes that don't match the hash");
  ok(!(await keyOf(A, sha(data))) && (await bucket.list({ prefix: "a/" })).objects.length === 0, "nothing stored after a bad upload");
  const { col, v } = await upload(a, [["data/points.csv", data], ["paper.ipynb", nb]], "Paper");
  colA = col;
  // (the response read before anything else is awaited: Miniflare's bodies don't wait)
  const vj = await v.json();
  keyA = await keyOf(A, sha(data));
  ok(v.status === 201 && /^[0-9a-f]{64}$/.test(vj.version) && vj.url === `/s/${col}`, "a version is committed");
  const g = await (await fetchSite(`/api/share/c/${col}`)).json();
  ok(g.manifest.files.length === 2 && g.manifest.files[0].path === "data/points.csv" && g.manifest.collection === col && g.manifest.format === "sagebrush-collection" && g.manifest.license === "CC-BY-4.0", "anyone can read the manifest");
  const mk = (await db.prepare("SELECT manifest_key FROM versions WHERE hash = ?1").bind(vj.version).first()).manifest_key;
  ok(sha(await (await bucket.get(mk)).text()) === vj.version, "a version's name is the SHA-256 of its manifest's bytes");
  const at = await (await fetchSite(`/api/share/c/${col}?at=${vj.version.slice(0, 16)}`)).json();
  ok(at.version === vj.version, "a frozen link finds its version");
  ok(keyA.startsWith("a/") && !keyA.includes(sha(data)) && !keyA.includes(A), "stored under the account's prefix, a random name (not the hash, not the account id)");

  const f = await fileAt(col, sha(data));
  ok(f.status === 200 && Buffer.from(await f.arrayBuffer()).equals(data), "the files domain serves a file of the collection");
  ok(f.headers.get("content-type") === "application/octet-stream" && /^attachment/.test(f.headers.get("content-disposition")) && f.headers.get("x-content-type-options") === "nosniff" && /sandbox/.test(f.headers.get("content-security-policy")), "served as a sandboxed attachment, never a page");
  ok(f.headers.get("access-control-allow-origin") === "*" && f.headers.get("cross-origin-resource-policy") === "cross-origin", "readable with CORS from an isolated page");
  ok(/private/.test(f.headers.get("cache-control")), "kept by the browser only, never a shared cache");
  const part = await fileAt(col, sha(data), { headers: { range: "bytes=4-6" } });
  ok(part.status === 206 && (await part.text()) === "1,2" && part.headers.get("content-range") === `bytes 4-6/${data.length}`, "range requests");
  ok((await fileAt(col, sha(data), { headers: { range: "bytes=999-" } })).status === 416, "an unsatisfiable range is 416");
  ok((await dispatch(mf, `${FILES}/b/${sha(data)}`, { redirect: "manual" })).status === 404 && (await fileAt(col, sha(data), { method: "POST" })).status === 405, "nothing else on the files domain (no reading by hash alone)");
  const me = await (await a.get("/api/share/me")).json();
  ok(me.usage > data.length + nb.length && me.usage < data.length + nb.length + 1000, "usage counts the files and the manifest: " + me.usage);
}

// ---- isolation between accounts (SEC-243-5: a hash is not a capability)
{
  const ck = await (await b.post("/api/share/check", { blobs: [{ sha256: sha(data), size: data.length }] })).json();
  ok(ck.missing.includes(sha(data)), "another account can't learn that a file exists (dedup is per account)");
  const col = await (await b.post("/api/share/collections", { title: "B" })).json();
  const v = await b.post(`/api/share/collections/${col.id}/versions`, { files: [{ path: "stolen.csv", sha256: sha(data), size: data.length }] });
  ok(v.status === 409, "an account can't reference a file it hasn't uploaded");
  ok((await fileAt(col.id, sha(data))).status === 404, "nor read another collection's file through its own");
  const secret = Buffer.from("low entropy secret: yes");
  await a.put(`/api/share/blob/${sha(secret)}`, secret);
  ok(!!(await keyOf(A, sha(secret))) && (await fileAt(colA, sha(secret))).status === 404, "an upload not in any version is not served, even through its owner's collection");
  const v2 = await b.post(`/api/share/collections/${colA}/versions`, { files: [{ path: "x", sha256: sha(data), size: data.length }] });
  ok(v2.status === 404, "an account can't add versions to someone else's collection");
  ok((await b.del(`/api/share/collections/${colA}`)).status === 404, "or delete it");
  const x = await fetchSite("/api/share/collections", { method: "POST", headers: { cookie: (await signIn(B)).session, origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
  ok(x.status === 403, "a cross-site POST is refused");
  const y = await fetchSite("/api/share/collections", { method: "POST", headers: { cookie: (await signIn(B)).session, origin: SITE, "content-type": "text/plain" }, body: '{"title":"t"}' });
  ok(y.status === 415, "a form-encodable POST is refused");
}

// ---- the sign-in return path (SEC-243-7): returnPath, which WorkOS's sign-in keeps its return with, through the test
// entry's /__return (here no mode has a sign-in of its own to carry it)
// (and dot segments, which normalize to //host: SEC-SHARE-1)
const returnOf = async (ret) => (await (await dispatch(mf, `${SITE}/__return?p=${encodeURIComponent(ret)}`)).json()).ret;
for (const ret of ["/\t/evil.example/proof", "/\n/evil.example/", "/\r/evil.example/", " /x", "/\\evil.example", "//evil.example", "/%09/evil.example", "https://evil.example/", "/x\u0000", "/%2e%2e//evil.example/proof", "/%2E%2E//evil.example/", "/a/%2e%2e/%2e%2e//evil.example/", "/./..//evil.example/", "/a/..//evil.example/"]) {
  const loc = await returnOf(ret);
  ok(new URL(loc, SITE).origin === SITE && !/[\u0000-\u001f]/.test(loc), `return ${JSON.stringify(ret)} stays on the site: ${JSON.stringify(loc)}`);
}
ok((await returnOf("/s/abc?x=1#y")) === "/s/abc?x=1#y", "an ordinary return path is kept");
// (a quick link's cells, a z= or c= fragment, are never kept)
for (const [ret, want] of [["/?share#m=sage&z=abc-_123", "/?share"], ["/?share#c=eyJ4", "/?share"], ["/s/abcdefghijkl#k=abc-_123", "/s/abcdefghijkl"], ["/docs/storage#leaves", "/docs/storage#leaves"], ["/#m=sage", "/#m=sage"], ["/agents/#outside=a-bot&code=ab12", "/agents/"], ["/agents/#x=1&code=ab12", "/agents/"], ["/agents/?a=1#host=b&pair=CD34", "/agents/?a=1"]]) {
  const got = await returnOf(ret);
  ok(got === want, `the return ${ret}: ${want} (${got})`);
}

// ---- validation and limits
{
  const col = await (await b.post("/api/share/collections", { title: "V" })).json();
  for (const p of ["../x", "/abs", "a//b", "a/./b", "a\\b", "", "a\u0000b"]) {
    const v = await b.post(`/api/share/collections/${col.id}/versions`, { files: [{ path: p, sha256: sha(data), size: 1 }] });
    ok(v.status === 400, `path ${JSON.stringify(p)} is refused`);
  }
  const big = await b.post("/api/share/check", { blobs: [{ sha256: sha("big"), size: 6000 }] });
  ok(big.status === 413, "a file over max_file_bytes is refused");
  const over = await b.post("/api/share/check", { blobs: [{ sha256: sha("1"), size: 4000 }, { sha256: sha("2"), size: 4000 }, { sha256: sha("3"), size: 4000 }] });
  ok(over.status === 413, "uploads over the storage limit are refused");
  const lie = await b.put(`/api/share/blob/${sha("6000")}`, Buffer.alloc(6000));
  ok(lie.status === 413, "a PUT over max_file_bytes is refused without check");
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2, 3])); c.close(); } });
  const nolen = await fetchSite(`/api/share/blob/${sha(Buffer.from([1, 2, 3]))}`, { method: "PUT", headers: { cookie: (await signIn(B)).session, origin: SITE }, body: stream, duplex: "half" });
  ok(nolen.status === 411 || nolen.status === 200, "a PUT without a length is refused (or sized by the platform): " + nolen.status);
}
{
  // SEC-243-1: concurrent uploads can't all pass one quota check
  const Q = "55555555-5555-4555-8555-555555555555";
  await plan(Q, { tier: "member", storage_bytes: 10, max_file_bytes: 100, private_links: false });
  const q = api((await signIn(Q)).session);
  const files = Array.from({ length: 8 }, (_, i) => Buffer.from(`file ${i}!`));
  const rs = await Promise.all(files.map((f) => q.put(`/api/share/blob/${sha(f)}`, f)));
  const accepted = rs.filter((r) => r.status === 200).length;
  const used = (await (await q.get("/api/share/me")).json()).usage;
  ok(accepted === 1 && used <= 10, `eight concurrent 8-byte uploads under a 10-byte limit: ${accepted} accepted, ${used} bytes used`);
  // SEC-243-6: manifests are counted (a 0-byte file can't back unlimited metadata)
  const empty = Buffer.alloc(0);
  ok((await q.put(`/api/share/blob/${sha(empty)}`, empty)).status === 200, "a 0-byte file is uploaded");
  const col = await (await q.post("/api/share/collections", { title: "M" })).json();
  const many = Array.from({ length: 50 }, (_, i) => ({ path: `p${i}`, sha256: sha(empty), size: 0 }));
  ok((await q.post(`/api/share/collections/${col.id}/versions`, { files: many })).status === 413, "a manifest over the storage limit is refused");
  ok((await q.post(`/api/share/collections/${col.id}/versions`, { files: [{ path: "e", sha256: sha(empty), size: 0 }] })).status === 413, "even a small one, when the quota is used up");
}
// ---- deleting
{
  // B uploads the same bytes as A, for its own collection
  const shared = await upload(b, [["same.csv", data]], "B's copy");
  ok(shared.v.status === 201, "B uploads its own copy of the same file");
  const keyB = await keyOf(B, sha(data));
  ok(keyB && keyB !== keyA, "B's copy is its own object");
  // A starts another upload, not committed yet
  const pending = Buffer.from("pending upload");
  await a.put(`/api/share/blob/${sha(pending)}`, pending);
  const keyNb = await keyOf(A, sha(nb)), keyPending = await keyOf(A, sha(pending));
  const d = await a.del(`/api/share/collections/${colA}`);
  ok(d.status === 200, "the owner deletes a collection");
  ok((await fetchSite(`/api/share/c/${colA}`)).status === 404 && (await fileAt(colA, sha(data))).status === 404, "its link and files stop at once");
  await tick();
  ok(!(await stored(keyNb)) && !(await stored(keyA)), "its files are deleted from R2");
  ok(await stored(keyB), "B's copy of the same bytes stays");
  ok(await stored(keyPending), "A's upload for another collection is not touched");
  const vs = await db.prepare("SELECT COUNT(*) AS n FROM versions WHERE collection = ?").bind(colA).first();
  ok(vs.n === 0 && (await db.prepare("SELECT COUNT(*) AS n FROM r2_deletes").first()).n === 0, "its versions are gone from D1, and the outbox is empty");
}
{
  // SEC-243-4: an object written to R2 whose D1 write never happened is found and deleted
  const orphan = "a/0000000000000000000000000000orph/xyz";
  await bucket.put(orphan, "orphan");
  await db.prepare("INSERT INTO reservations (id, account_id, bytes, key, expires) VALUES ('r1', ?1, 6, ?2, 1)").bind(A, orphan).run();
  // and an outbox row survives a failed delete until R2 confirms it
  await db.prepare("INSERT INTO r2_deletes (key, created) VALUES ('a/0000000000000000000000000000orph/gone', 1)").run();
  await tick();
  ok(!(await stored(orphan)) && !(await db.prepare("SELECT 1 AS x FROM reservations WHERE id = 'r1'").first()), "an expired reservation's unreferenced object is deleted");
  ok(!(await db.prepare("SELECT 1 AS x FROM r2_deletes").first()), "the outbox drains");
}
// (an account deletion's purge, kind 'admin', as an older deployment recorded it from CoCalc's signed call, which is
// gone: a pending row, which the scheduled job still runs to its end; nothing can start a new one)
async function adminPurge(account_id, request_id) {
  await db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, 'admin', 'pending', ?4) ON CONFLICT(request_id) DO NOTHING").bind(request_id, sha("sagebrush-account\n" + account_id), account_id, Math.floor(Date.now() / 1000)).run();
  await tick();
  return true;
}
// (a purge's record, after one more scheduled run)
async function purgeStatus(rid) {
  await tick();
  return (await db.prepare("SELECT status, collections, bytes FROM purges WHERE request_id = ?1").bind(rid).first()) ?? {};
}
{
  // the signed purge's routes (CoCalc's, with PURGE_KEY) are gone in every mode: 404, nothing recorded
  const body = JSON.stringify({ account_id: "33333333-3333-4333-8333-333333333333", request_id: "9b2d6c1e-0000-4000-8000-0000000000fe" });
  const ts = Math.floor(Date.now() / 1000);
  const sig = "sha256=" + createHmac("sha256", "purge-key").update(`${ts}\nPOST\n/api/admin/purge\n${body}`).digest("hex");
  const r = await fetchSite("/api/admin/purge", { method: "POST", headers: { "content-type": "application/json", "x-sagebrush-timestamp": String(ts), "x-sagebrush-signature": sig }, body });
  const g = await fetchSite("/api/admin/purge/9b2d6c1e-0000-4000-8000-0000000000fe");
  ok(r.status === 404 && g.status === 404 && !(await db.prepare("SELECT 1 AS x FROM purges WHERE request_id = '9b2d6c1e-0000-4000-8000-0000000000fe'").first()), `the signed purge and its status route are gone: 404, nothing recorded (${r.status}, ${g.status})`);
}
{
  // an account deletion's purge recorded before (kind 'admin'): it still runs to its end
  const C = "33333333-3333-4333-8333-333333333333";
  await plan(C, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const c = api((await signIn(C)).session);
  const mine = Buffer.from("only C has this");
  const { col } = await upload(c, [["c.txt", mine], ["same.csv", data]], "C");
  const keyC = await keyOf(C, sha(mine));
  await adminPurge(C, "9b2d6c1e-0000-4000-8000-000000000001");
  let st;
  for (let i = 0; i < 50; i++) {
    st = await purgeStatus("9b2d6c1e-0000-4000-8000-000000000001");
    if (st.status === "done") break;
    await new Promise((res) => setTimeout(res, 50));
  }
  ok(st.status === "done" && st.collections === 1 && st.bytes > mine.length + data.length, "the purge finishes and says what it removed: " + JSON.stringify(st));
  ok((await fetchSite(`/api/share/c/${col}`)).status === 404 && !(await stored(keyC)) && (await bucket.list({ prefix: keyC.slice(0, keyC.lastIndexOf("/") + 1) })).objects.length === 0, "C's collection and its whole prefix are gone");
  ok(await stored(await keyOf(B, sha(data))), "B's copy of a file C also had stays");
  ok((await c.get("/api/share/me")).status === 401, "C's sessions are gone");
  const left = await db.prepare("SELECT (SELECT COUNT(*) FROM accounts WHERE account_id = ?1) + (SELECT COUNT(*) FROM purges WHERE account_id = ?1) AS n").bind(C).first();
  ok(left.n === 0, "no row names C's account id any more (the purge record keeps a hash)");
  const back = await signIn(C);
  ok(back.r.status === 403 && !back.session, "an account deleted by the admin purge can't sign in again (a tombstone, by hash)");
}
{
  // SEC-243-2: an account being deleted can't write, or sign in, until it is done
  const W = "66666666-6666-4666-8666-666666666666";
  await plan(W, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const sw = (await signIn(W)).session;
  const w = api(sw);
  const f = Buffer.from("w's file");
  await w.put(`/api/share/blob/${sha(f)}`, f);
  const col = await (await w.post("/api/share/collections", { title: "W" })).json();
  await db.prepare("UPDATE accounts SET deleting = 1 WHERE account_id = ?1").bind(W).run();
  ok((await w.get("/api/share/me")).status === 401, "its sessions stop at once");
  const { r: back } = await signIn(W);
  ok(back.status === 403, "it can't sign in while being deleted");
  const commit = await fetchSite(`/api/share/collections/${col.id}/versions`, { method: "POST", headers: { cookie: sw, origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ files: [{ path: "w", sha256: sha(f), size: f.length }] }) });
  ok(commit.status === 401, "nor commit");
}
{
  // SEC-6DA-1: a request authenticated before a purge can't write after it
  const D = "77777777-7777-4777-8777-777777777777";
  await plan(D, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const d = api((await signIn(D)).session);
  // (the request held at its plan lookup, past its authentication)
  await held(D, true);
  const creating = d.post("/api/share/collections", { title: "late" });
  await new Promise((r) => setTimeout(r, 200));
  ok(await adminPurge(D, "9b2d6c1e-0000-4000-8000-0000000000d1"), "(a purge runs while a request waits on its plan)");
  for (let i = 0; i < 50 && (await purgeStatus("9b2d6c1e-0000-4000-8000-0000000000d1")).status !== "done"; i++) await new Promise((r) => setTimeout(r, 50));
  await held(D, false);
  const late = await creating;
  const rows = await db.prepare("SELECT (SELECT COUNT(*) FROM collections WHERE owner = ?1) + (SELECT COUNT(*) FROM accounts WHERE account_id = ?1) AS n").bind(D).first();
  ok(late.status !== 201 && rows.n === 0, `the request that was waiting writes nothing afterwards: ${late.status}, ${rows.n} rows`);
}
{
  // SEC-6DA-2: an upload whose reservation was reclaimed while it ran is refused, and leaves nothing
  const E = "88888888-8888-4888-8888-888888888888";
  await plan(E, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const se = (await signIn(E)).session;
  const bytes = Buffer.from("slow upload bytes");
  let go;
  const gate = new Promise((r) => (go = r));
  const body = new ReadableStream({ async start(c) { c.enqueue(bytes.subarray(0, 4)); await gate; c.enqueue(bytes.subarray(4)); c.close(); } });
  const putting = fetchSite(`/api/share/blob/${sha(bytes)}`, { method: "PUT", headers: { cookie: se, origin: SITE, "content-length": String(bytes.length) }, body, duplex: "half" });
  let reserved = null;
  for (let i = 0; i < 50 && !reserved; i++) {
    reserved = await db.prepare("SELECT id, key FROM reservations WHERE account_id = ?1").bind(E).first();
    if (!reserved) await new Promise((r) => setTimeout(r, 20));
  }
  if (reserved) {
    await db.prepare("UPDATE reservations SET expires = 1 WHERE id = ?1").bind(reserved.id).run();
    await tick();
  }
  go();
  const r = await putting;
  const holding = await keyOf(E, sha(bytes));
  ok(!!reserved && r.status !== 200 && !holding && !(await stored(reserved.key)), `a reclaimed upload is refused and leaves no object: ${r.status}, reserved ${!!reserved}, holding ${!!holding}`);
  // and an object no row references is found by the inventory check, two days on
  const stray = "a/0000000000000000000000000000strv/late";
  await bucket.put(stray, "late");
  await tick();
  ok(await stored(stray), "a fresh unreferenced object is left alone (it may be an upload in progress)");
}
{
  // SEC-6DA-3: purges of one account coalesce; an admin deletion dominates
  // (only two recorded admin purges now: a self-purge racing a new admin request was the signed route's case, and nothing
  // can start an admin purge any more)
  for (const order of ["admin-admin"]) {
    const F = order === "admin-admin" ? "99999999-9999-4999-8999-999999999991" : "99999999-9999-4999-8999-999999999992";
    await plan(F, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
    const f = api((await signIn(F)).session);
    await upload(f, [["f.txt", Buffer.from("f " + order)]], "F");
    const ids = [`9b2d6c1e-0000-4000-8000-0000000f${order === "admin-admin" ? "01" : "11"}01`, `9b2d6c1e-0000-4000-8000-0000000f${order === "admin-admin" ? "01" : "11"}02`];
    if (order === "admin-admin") await Promise.all(ids.map((rid) => adminPurge(F, rid)));
    else await Promise.all([f.post("/api/share/delete-everything", { confirm: "delete" }), adminPurge(F, ids[1])]);
    for (let i = 0; i < 3; i++) await tick();
    const sts = await Promise.all(ids.slice(order === "admin-admin" ? 0 : 1).map(async (rid) => (await purgeStatus(rid)).status));
    const all = await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE account_hash = (SELECT account_hash FROM purges WHERE request_id = ?1) AND status <> 'done'").bind(ids[1]).first();
    const acct = await db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE account_id = ?1").bind(F).first();
    const back = await signIn(F);
    ok(sts.every((x) => x === "done") && all.n === 0 && acct.n === 0 && !back.session, `${order}: every purge finishes, and the account is gone for good: ${JSON.stringify(sts)}, ${all.n} unfinished, ${acct.n} account rows`);
  }
}
{
  // "Delete my shared data"
  const r = await b.post("/api/share/delete-everything", {});
  ok(r.status === 400, "delete-everything needs confirmation");
  const keyB = await keyOf(B, sha(data));
  const r2 = await b.post("/api/share/delete-everything", { confirm: "delete" });
  ok(r2.status === 200, "delete-everything");
  await tick();
  ok(!(await stored(keyB)), "B's files are deleted from R2");
  const left = await db.prepare("SELECT (SELECT COUNT(*) FROM collections WHERE owner = ?1) + (SELECT COUNT(*) FROM holdings WHERE account_id = ?1) + (SELECT COUNT(*) FROM sessions WHERE account_id = ?1) AS n").bind(B).first();
  ok(left.n === 0, "nothing of B's is left in D1");
  const again = await signIn(B);
  ok(!!again.session, "B can sign in and share again afterwards");
}
{
  // the daily job drops uploads nobody committed within a day
  const keyPending = await keyOf(A, sha(Buffer.from("pending upload")));
  await db.prepare("UPDATE holdings SET created = created - 2 * 86400").run();
  await tick();
  ok(!(await stored(keyPending)) && !(await keyOf(A, sha(Buffer.from("pending upload")))), "an upload never committed is dropped after a day");
}
{
  // HARD-SHARE-3: what a signed-in loop can pile up is bounded
  const S = "55555555-5555-4555-8555-555555555555";
  let last;
  for (let i = 0; i < 24; i++) last = (await signIn(S)).session;
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(S).first()).n;
  ok(n === 20 && (await api(last).get("/api/share/me")).status === 200, `at most 20 sessions per account, the newest kept: ${n}`);
  // (20 sessions made in this same second, with the lowest hashes: the new one is still kept, CORR-E55-1)
  const sec = Math.floor(Date.now() / 1000);
  await db.batch(Array.from({ length: 20 }, (_, i) => db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires) VALUES (?1, ?2, ?3, ?4)").bind(i.toString(16).padStart(64, "0"), S, sec, sec + 86400)));
  const tied = (await signIn(S)).session;
  ok((await api(tied).get("/api/share/me")).status === 200, "a session made in the same second as 20 others is the one kept");
  // records of deleted collections: at most 1000 per account, and 30 days
  const hA = sha("sagebrush-account\n" + A);
  const old = Math.floor(Date.now() / 1000) - 40 * 86400;
  const fill = [];
  for (let i = 0; i < 1005; i++) fill.push(db.prepare("INSERT INTO purges (request_id, account_hash, collection, kind, status, collections, bytes, created, finished) VALUES (?1, ?2, 'aaaaaaaaaaaa', 'collection', 'done', 1, 0, ?3, ?3)").bind(`fill-${i}`, hA, old + i));
  await db.batch(fill);
  const col = await (await a.post("/api/share/collections", { title: "gone" })).json();
  ok((await a.del(`/api/share/collections/${col.id}`)).status === 200, "a collection deleted");
  const kept = (await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE kind = 'collection' AND account_hash = ?1").bind(hA).first()).n;
  const newest = await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE kind = 'collection' AND account_hash = ?1 AND collection = ?2").bind(hA, col.id).first();
  ok(kept === 1000 && newest.n === 1, `at most 1000 records of deleted collections per account, the newest kept: ${kept}`);
  // (and finished self-deletions after 30 days, account deletions after a year, HARD-E55-2)
  await db.batch([
    db.prepare("INSERT INTO purges (request_id, account_hash, kind, status, created, finished) VALUES ('old-self', ?1, 'self', 'done', ?2, ?2)").bind(hA, old),
    db.prepare("INSERT INTO purges (request_id, account_hash, kind, status, created, finished) VALUES ('old-admin', ?1, 'admin', 'done', ?2, ?2)").bind(hA, old),
    db.prepare("INSERT INTO purges (request_id, account_hash, kind, status, created, finished) VALUES ('older-admin', ?1, 'admin', 'done', ?2, ?2)").bind(hA, old - 400 * 86400),
  ]);
  await tick();
  const kinds = (await db.prepare("SELECT request_id FROM purges WHERE request_id IN ('old-self', 'old-admin', 'older-admin')").all()).results.map((r) => r.request_id);
  ok(kinds.join() === "old-admin", `finished self-deletions go after 30 days, account deletions after a year: ${kinds.join()}`);
  const stale = (await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE kind = 'collection' AND finished < ?1").bind(Math.floor(Date.now() / 1000) - 30 * 86400).first()).n;
  const fresh = await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE kind = 'collection' AND collection = ?1").bind(col.id).first();
  ok(stale === 0 && fresh.n === 1, `records older than 30 days go with the daily job, newer ones stay: ${stale} old left`);
}
{
  // PRIV-SHARE-2: whether a purged account's row goes is decided with the
  // purge's last write (a tombstone written after its files were found
  // empty still counts)
  const G = "66666666-6666-4666-8666-666666666666";
  const hG = sha("sagebrush-account\n" + G);
  const t = Math.floor(Date.now() / 1000);
  await db.batch([
    db.prepare("INSERT OR REPLACE INTO accounts (account_id, created, last_login, deleting) VALUES (?1, ?2, ?2, ?2)").bind(G, t),
    db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('self-race', ?1, ?2, 'self', 'files', ?3)").bind(hG, G, t),
    db.prepare("INSERT INTO r2_deletes (key, prefix, account_id, created) VALUES (?1, 1, ?2, ?3)").bind(`a/${hG.slice(0, 32)}/`, G, t),
    db.prepare("INSERT INTO tombstones (account_hash, created) VALUES (?1, ?2)").bind(hG, t),
    db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('admin-race', ?1, ?2, 'admin', 'files', ?3)").bind(hG, G, t),
  ]);
  await tick();
  const row = await db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE account_id = ?1").bind(G).first();
  const sts = (await db.prepare("SELECT status FROM purges WHERE request_id IN ('self-race', 'admin-race')").all()).results.map((r) => r.status);
  ok(row.n === 0 && sts.length === 2 && sts.every((s) => s === "done"), `a purge finishing with a tombstone present removes the account row: ${row.n} rows, ${JSON.stringify(sts)}`);
}

{
  // a sharing-only purge finishing doesn't finish an account deletion of the same account that another run is still
  // running (its lease held): that one finishes itself, once its lease ends
  const K = "66666666-6666-4666-8666-66666666666b";
  const hK = sha("sagebrush-account\n" + K), t = Math.floor(Date.now() / 1000);
  await db.batch([
    db.prepare("INSERT INTO accounts (account_id, created, last_login, deleting) VALUES (?1, ?2, ?2, ?2)").bind(K, t),
    db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES ('self-beside', ?1, ?2, 'self', 'files', ?3)").bind(hK, K, t),
    db.prepare("INSERT INTO r2_deletes (key, prefix, account_id, created) VALUES (?1, 1, ?2, ?3)").bind(`a/${hK.slice(0, 32)}/`, K, t),
    db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created, lease) VALUES ('admin-beside', ?1, ?2, 'admin', 'running', ?3, ?4)").bind(hK, K, t, t + 300),
  ]);
  const both = async () => Object.fromEntries((await db.prepare("SELECT request_id, status FROM purges WHERE request_id IN ('self-beside', 'admin-beside')").all()).results.map((r) => [r.request_id, r.status]));
  await tick();
  const held = await both();
  await db.prepare("UPDATE purges SET lease = 1 WHERE request_id = 'admin-beside'").run();
  await tick();
  const after = await both();
  const tomb = await db.prepare("SELECT 1 AS x FROM tombstones WHERE account_hash = ?1").bind(hK).first();
  ok(held["self-beside"] === "done" && held["admin-beside"] === "running" && after["admin-beside"] === "done" && !!tomb,
    "a sharing-only purge finishing leaves a running account deletion to finish itself after its lease: " + JSON.stringify({ held, after, tomb: !!tomb }));
}
{
  // sync unbound (this Worker binds no SYNC_ACCOUNT), a row of sync's left in D1 from when it was bound: there is no
  // account object to wait for, so an account deletion still finishes
  const H = "66666666-6666-4666-8666-66666666666a";
  const hH = sha("sagebrush-account\n" + H);
  await db.prepare("INSERT INTO sync_accounts (account_hash, prefix, state, created, generation) VALUES (?1, substr(?1, 1, 32), 'active', 1, 1)").bind(hH).run();
  await adminPurge(H, "9b2d6c1e-0000-4000-8000-0000000000b1");
  const st = await purgeStatus("9b2d6c1e-0000-4000-8000-0000000000b1");
  ok(st.status === "done", "with sync unbound, an account deletion finishes, whatever sync's old row says: " + JSON.stringify(st));
}

// ---- link previews: sharePreview, D1 only (share-ux-plan r2 §6.1-6.2)
{
  const preview = async (id, at) => (await fetchSite(`/__preview/${id}${at ? "@" + at : ""}`)).json();
  const c = api((await signIn(A)).session);
  const u = await upload(c, [["p.ipynb", Buffer.from('{"cells":[]}')]], 'A "title" & <b>\u0007');
  const v1 = (await u.v.json()).version;
  let p = await preview(u.col);
  ok(p?.title === 'A "title" & <b>' && p?.version === v1, `the latest version's title, control characters stripped: ${JSON.stringify(p)}`);
  ok((await db.prepare("SELECT title FROM versions WHERE hash = ?1").bind(v1).first())?.title?.startsWith('A "title"'), "a new version stores its title in D1");
  // a second version, retitled: the latest shows it, a pinned link its own
  const v2r = await c.post(`/api/share/collections/${u.col}/versions`, { title: "Second", files: u.blobs.map(({ path, sha256, size }) => ({ path, sha256, size })), license: "CC-BY-4.0" });
  const v2 = (await v2r.json()).version;
  p = await preview(u.col);
  ok(p?.title === "Second" && p?.version === v2, "a retitled latest version: its title, at once (nothing cached)");
  p = await preview(u.col, v1.slice(0, 16));
  ok(p?.title === 'A "title" & <b>' && p?.version === v1, "a pinned link: that version's own title and full hash");
  ok((await preview(u.col, "ffffffff")) === null, "an unknown version prefix: null");
  ok((await preview(u.col, "abc")) === null && (await preview("not-an-id")) === null && (await preview("aaaaaaaaaaaa")) === null, "a malformed prefix, a malformed id, an unknown id: null");
  // a pre-migration old version: no title stored, so the generic page
  await db.prepare("UPDATE versions SET title = NULL WHERE hash = ?1").bind(v1).run();
  ok((await preview(u.col, v1.slice(0, 16))) === null, "a version without a stored title: null, never the manifest's");
  // the migration's backfill: a latest version without a title gets its collection's
  await db.prepare("UPDATE versions SET title = NULL WHERE hash = ?1").bind(v2).run();
  const backfill = readFileSync(migrations().find((x) => x.name === "0004_version_titles.sql").path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter((x) => x.startsWith("UPDATE"));
  ok(backfill.length === 1, "(0004 has one backfill statement)");
  await db.prepare(backfill[0]).run();
  ok((await db.prepare("SELECT title FROM versions WHERE hash = ?1").bind(v2).first())?.title === "Second" && (await db.prepare("SELECT title FROM versions WHERE hash = ?1").bind(v1).first())?.title === null, "the backfill titles the latest version only, from its collection");
  ok((await preview(u.col, "nodb")) === null && (await preview(u.col, "dberr")) === null, "no D1, or D1 failing: null (the generic page)");
  // deletion: both URLs, at once
  ok((await preview(u.col))?.title === "Second", "(live before the deletion)");
  ok((await c.del(`/api/share/collections/${u.col}`)).status === 200, "(the collection deleted)");
  ok((await preview(u.col)) === null && (await preview(u.col, v2.slice(0, 16))) === null, "after a deletion, latest and pinned: null at once");
  // a purge of the owner's account
  const bc = api((await signIn(B)).session);
  const ub = await upload(bc, [["q.ipynb", Buffer.from('{"cells":[1]}')]], "B's share");
  const vb = (await ub.v.json()).version;
  ok((await preview(ub.col))?.title === "B's share", "(B's share live)");
  ok(await adminPurge(B, "9b2d6c1e-0000-4000-8000-0000000000e1"), "(B purged by the admin purge)");
  await tick();
  ok((await preview(ub.col)) === null && (await preview(ub.col, vb.slice(0, 16))) === null, "after the owner's purge, latest and pinned: null");
}

// ---- first uploads (plan-upload-leak r3): a share's collection is made by its first version's own
// transaction, with its attempt's receipt; a failed upload leaves nothing, and a retry of the attempt
// gets that share back (never another), or a refusal
{
  const { randomBytes } = await import("node:crypto");
  // (accounts no block above uses)
  const owner = (n) => `c0ffee0${n}-0000-4000-8000-00000000000${n}`;
  const R = owner("1"), R2 = owner("2"), L = owner("3"), Q = owner("4"), D = owner("5"), P = owner("6");
  for (const a of [R, R2, L, D, P]) await plan(a, { tier: "member", storage_bytes: 1_000_000, max_file_bytes: 50_000, private_links: false });
  await plan(Q, { tier: "member", storage_bytes: 40, max_file_bytes: 50_000, private_links: false });
  const rows = async (o) => (await db.prepare("SELECT COUNT(*) AS n FROM collections WHERE owner = ?1").bind(o).first()).n;
  const receipts = async (o) => (await db.prepare("SELECT COUNT(*) AS n FROM upload_receipts WHERE owner = ?1").bind(o).first()).n;
  const versions = async (cid) => (await db.prepare("SELECT COUNT(*) AS n FROM versions WHERE collection = ?1").bind(cid).first()).n;
  const att = () => randomBytes(16).toString("hex");
  const blob = async (c, path, text) => { const b = Buffer.from(text); await c.put(`/api/share/blob/${sha(b)}`, b); return { path, sha256: sha(b), size: b.length }; };
  const first = (c, body) => c.post("/api/share/first-upload", body);
  // (requests really at once: each held at its plan lookup, then all let go together, so each passes its receipt
  // check before any commits; without this the worker finishes one first)
  const atOnce = async (who, reqs) => {
    await held(who, true);
    const out = reqs.map((f) => f());
    await new Promise((res) => setTimeout(res, 300));
    await held(who, false);
    return Promise.all(out);
  };
  const served = async (id, v) => { const r = await fetchSite(`/api/share/c/${id}${v ? `?at=${v}` : ""}`); return r.status === 200 ? (await r.json()).manifest.files.map((f) => f.path).sort().join() : r.status; };
  const r = api((await signIn(R)).session);
  const e1 = await blob(r, "a.txt", "first file"), e2 = await blob(r, "private.csv", "a private table"), e3 = await blob(r, "b.txt", "another file");

  // S1
  const a1 = att(), body1 = { title: "S1", license: "MIT", files: [e1, e2], attempt: a1 };
  const s1 = await first(r, body1), j1 = await s1.json();
  const rc1 = await db.prepare("SELECT state, version, collection FROM upload_receipts WHERE owner = ?1").bind(R).first();
  const latest1 = (await db.prepare("SELECT latest FROM collections WHERE id = ?1").bind(j1.collection).first())?.latest;
  ok(s1.status === 201 && j1.url === `/s/${j1.collection}` && latest1 === j1.version && (await rows(R)) === 1 && rc1?.state === "committed" && rc1.version === j1.version && rc1.collection === j1.collection && (await served(j1.collection)) === "a.txt,private.csv",
    "S1 a first upload in one request: 201, one collection whose latest is its version, one committed receipt naming both: " + s1.status);

  // S2: every failure leaves no collection and no receipt
  {
    const c = api((await signIn(R2)).session);
    const f = await blob(c, "x.txt", "R2's file");
    const codes = [];
    codes.push((await first(c, { title: "t", files: [{ ...f, path: "../x" }], attempt: att() })).status);
    codes.push((await first(c, { title: "t", files: [{ path: "y", sha256: sha("never uploaded"), size: 14 }], attempt: att() })).status);
    codes.push((await first(c, { title: "t", files: [f], attempt: "not-hex" })).status);
    codes.push((await first(c, { title: "t", files: [f] })).status);
    codes.push((await first(c, { title: " ", files: [f], attempt: att() })).status);
    codes.push((await first(c, { title: "t", files: [f], attempt: att(), license: "not a license!" })).status);
    const q = api((await signIn(Q)).session);
    const fq = await blob(q, "q.txt", "x".repeat(30));
    codes.push((await first(q, { title: "a title long enough to be over", files: [fq], attempt: att() })).status);
    await plan(R2, null);
    codes.push((await first(c, { title: "t", files: [f], attempt: att() })).status);
    await plan(R2, { tier: "member", storage_bytes: 1_000_000, max_file_bytes: 50_000, private_links: false });
    ok(codes.join() === "400,409,400,400,400,400,413,403" && (await rows(R2)) + (await receipts(R2)) + (await rows(Q)) + (await receipts(Q)) === 0,
      "S2 a bad entry, a file not uploaded, a bad or missing attempt, no title, a bad license, a manifest over quota, no limits: refused, leaving no collection and no receipt: " + codes.join());
  }

  // S3: the collection limit inside the transaction
  {
    const c = api((await signIn(L)).session);
    const f = await blob(c, "l.txt", "L's file");
    const t = Math.floor(Date.now() / 1000);
    await db.prepare("INSERT INTO collections (id, owner, title, created, updated) SELECT printf('l%011d', value), ?1, 'seed', ?2, ?2 FROM json_each(?3)").bind(L, t, JSON.stringify([...Array(999).keys()])).run();
    const both = await atOnce(L, [() => first(c, { title: "x", files: [f], attempt: att() }), () => first(c, { title: "y", files: [f], attempt: att() })]);
    const st = both.map((x) => x.status).sort().join();
    const after = await rows(L);
    const third = (await first(c, { title: "z", files: [f], attempt: att() })).status;
    ok(st === "201,403" && after === 1000 && third === 403 && (await rows(L)) === 1000 && (await receipts(L)) === 1, `S3 at 999 collections, two first uploads at once: one made, one refused (${st}), 1000 collections; at 1000, refused (${third})`);
  }

  // S4: replays
  {
    const v1 = j1.version, c1 = j1.collection;
    const again = await first(r, body1), ja = await again.json();
    ok(again.status === 200 && ja.version === v1 && ja.collection === c1 && (await rows(R)) === 1 && (await versions(c1)) === 1, "S4a a lost response, then the same request: 200 with the receipt's version, still one collection and one version: " + again.status);
    const changed = [{ ...body1, files: [e1] }, { ...body1, files: [e1, e2, e3] }, { ...body1, title: "S1 renamed" }, { ...body1, license: "CC0-1.0" }, { ...body1, license: undefined }];
    const res = [];
    for (const b of changed) { const x = await first(r, b); const j = await x.json(); res.push(x.status === 409 && j.error === "attempt_used" && j.collection === c1 && j.version === v1); }
    ok(res.every(Boolean) && (await rows(R)) === 1 && (await versions(c1)) === 1 && (await served(c1)) === "a.txt,private.csv", "S4b the same attempt with other files, title or license: 409 attempt_used naming the first share, nothing written, and the share still holds the first request's files: " + res.join());
    const a2 = att();
    const race = await atOnce(R, [() => first(r, { title: "S4c", files: [e1], attempt: a2 }), () => first(r, { title: "S4c", files: [e3], attempt: a2 })]);
    const rj = await Promise.all(race.map((x) => x.json()));
    const win = rj.find((_, i) => race[i].status === 201), lose = rj.find((_, i) => race[i].status === 409);
    ok(race.map((x) => x.status).sort().join() === "201,409" && lose?.error === "attempt_used" && lose.version === win?.version && (await served(win.collection)) === (race[0].status === 201 ? "a.txt" : "b.txt") && (await rows(R)) === 2,
      "S4c one attempt, two payloads at once: one 201, one 409 naming the winner's version, and the share holds the winner's files: " + race.map((x) => x.status).join());
    const a3 = att();
    const twins = await atOnce(R, [() => first(r, { title: "S4d", files: [e3], attempt: a3 }), () => first(r, { title: "S4d", files: [e3], attempt: a3 })]);
    const tj = await Promise.all(twins.map((x) => x.json()));
    ok(twins.map((x) => x.status).sort().join() === "200,201" && tj[0].version === tj[1].version && tj[0].collection === tj[1].collection && (await rows(R)) === 3, "S4d one attempt, the same payload at once: one 201 and one 200, naming the same version: " + twins.map((x) => x.status).join());
    const v2 = await r.post(`/api/share/collections/${c1}/versions`, { files: [e1, e3] });
    const v2j = await v2.json();
    const late = await first(r, body1), lj = await late.json();
    ok(v2.status === 201 && v2j.version !== v1 && late.status === 200 && lj.version === v1 && (await served(c1, lj.version)) === "a.txt,private.csv", "S4e a replay after another version became latest: 200 with the first version, not the latest");
    const o = api((await signIn(R2)).session);
    const eo = await blob(o, "a.txt", "first file");
    const other = await first(o, { ...body1, files: [eo, await blob(o, "private.csv", "a private table")] });
    const oj = await other.json();
    ok(other.status === 201 && oj.collection !== c1 && (await rows(R2)) === 1 && (await versions(c1)) === 2, "S4f the same attempt from another account: its own share, the first untouched");
    const extra = await first(r, { ...body1, unknown: "anything" });
    ok(extra.status === 200 && (await extra.json()).version === v1, "S5g the digest is the manifest's fields only: an unknown extra property changes nothing (200)");
  }

  // S5: deletion retires
  {
    const a4 = att(), b4 = { title: "S5", files: [e1], attempt: a4 };
    const j4 = await (await first(r, b4)).json();
    ok((await r.del(`/api/share/collections/${j4.collection}`)).status === 200, "(S5 the share is deleted)");
    const re = await first(r, b4);
    const st4 = (await db.prepare("SELECT state FROM upload_receipts WHERE owner = ?1 AND collection = ?2").bind(R, j4.collection).first())?.state;
    ok(re.status === 410 && (await re.json()).error === "attempt_retired" && (await served(j4.collection)) === 404 && st4 === "retired" && !(await db.prepare("SELECT 1 AS x FROM collections WHERE id = ?1").bind(j4.collection).first()),
      "S5a a lost response, a deletion, then the replay: 410 attempt_retired, the old link still 404, the receipt retired");
    let raced = 0;
    for (let i = 0; i < 20; i++) {
      const a = att(), b = { title: "race", files: [e1], attempt: a };
      const j = await (await first(r, b)).json();
      await Promise.all([first(r, b), r.del(`/api/share/collections/${j.collection}`)]);
      const after = await first(r, b);
      const gone = !(await db.prepare("SELECT 1 AS x FROM collections WHERE id = ?1").bind(j.collection).first()) && (await served(j.collection)) === 404;
      const st = (await db.prepare("SELECT state FROM upload_receipts WHERE owner = ?1 AND collection = ?2").bind(R, j.collection).first())?.state;
      if (gone && st === "retired" && after.status === 410) raced++;
    }
    ok(raced === 20, `S5b a replay racing the deletion (20 times): after both settle, no collection, the link 404 and the receipt retired; a replay started after it gets 410 (${raced}/20)`);
    const d = api((await signIn(D)).session);
    const ed = await blob(d, "d.txt", "D's file");
    const bd = { title: "D", files: [ed], attempt: att() };
    ok((await first(d, bd)).status === 201, "(S5c D shares)");
    const del = await d.post("/api/share/delete-everything", { confirm: "delete" });
    for (let i = 0; i < 50 && (await db.prepare("SELECT 1 AS x FROM accounts WHERE account_id = ?1 AND deleting IS NOT NULL").bind(D).first()); i++) { await tick(); await new Promise((res) => setTimeout(res, 50)); }
    const d2 = api((await signIn(D)).session);
    const ed2 = await blob(d2, "d.txt", "D's file");
    const rd = await first(d2, { ...bd, files: [ed2] });
    ok(del.status === 200 && rd.status === 410 && (await rows(D)) === 0, "S5c after deleting everything and signing in again, an old attempt gets 410, not a new share: " + rd.status);
    const p = api((await signIn(P)).session);
    const ep = await blob(p, "p.txt", "P's file");
    ok((await first(p, { title: "P", files: [ep], attempt: att() })).status === 201 && (await receipts(P)) === 1, "(S5d P shares)");
    ok(await adminPurge(P, "9b2d6c1e-0000-4000-8000-0000000000c5"), "(S5d the admin purge deletes P)");
    for (let i = 0; i < 50 && (await receipts(P)); i++) await new Promise((res) => setTimeout(res, 50));
    ok((await receipts(P)) === 0, "S5d an account deleted by the admin purge: its receipts go with it");
    await db.prepare("UPDATE upload_receipts SET retired = retired - 31 * 86400 WHERE owner = ?1 AND collection = ?2").bind(R, j4.collection).run();
    await tick();
    const left = await db.prepare("SELECT COUNT(*) AS n FROM upload_receipts WHERE owner = ?1 AND collection = ?2").bind(R, j4.collection).first();
    const anew = await first(r, b4), jn = await anew.json();
    ok(left.n === 0 && anew.status === 201 && jn.collection !== j4.collection && (await served(j4.collection)) === 404, "S5e a retired receipt goes after 30 days; a request carrying its attempt then makes a new share, with a new id, and the deleted link stays dead");
  }

  // S6: the older page's form still works, and still leaves an empty collection when its upload fails (the known leak, until it is removed)
  {
    const c = api((await signIn(R2)).session);
    const before = await rows(R2);
    const legacy = await (await c.post("/api/share/collections", { title: "legacy" })).json();
    const f = await blob(c, "l.txt", "legacy file");
    const v = await c.post(`/api/share/collections/${legacy.id}/versions`, { files: [f] });
    const failed = await (await c.post("/api/share/collections", { title: "legacy, failed" })).json();
    const empty = await db.prepare("SELECT latest FROM collections WHERE id = ?1").bind(failed.id).first();
    ok(v.status === 201 && (await rows(R2)) === before + 2 && empty && empty.latest === null, "S6 the older {title} form: create then commit works; one never committed stays an empty collection (the known leak)");
    // (the older form's path never takes a first upload's form for a {title}: no empty collection from it)
    const n = await rows(R2);
    const wrong = await c.post("/api/share/collections", { title: "t", files: [f], attempt: att() });
    ok(wrong.status === 400 && (await rows(R2)) === n, "S6 a first upload's form sent to the older path is refused (400), making no collection: " + wrong.status);
  }

  // S9 (the hardening review's S1): deleted shares' receipts are bounded per account, however fast shares are made and deleted
  {
    const X = owner("7");
    await plan(X, { tier: "member", storage_bytes: 1_000_000, max_file_bytes: 50_000, private_links: false });
    const c = api((await signIn(X)).session);
    const t = Math.floor(Date.now() / 1000);
    // (1200 older deletions, seeded: more than the account keeps)
    await db.prepare("INSERT INTO upload_receipts (owner, attempt_hash, request_digest, collection, version, state, created, retired) SELECT ?1, printf('h%06d', value), 'd', printf('x%011d', value), 'v', 'retired', ?2, ?2 + value FROM json_each(?3)").bind(X, t - 3600, JSON.stringify([...Array(1200).keys()])).run();
    const f = await blob(c, "x.txt", "X's file");
    const j = await (await first(c, { title: "X", files: [f], attempt: att() })).json();
    ok((await c.del(`/api/share/collections/${j.collection}`)).status === 200, "(S9 X deletes a share)");
    const kept = await db.prepare("SELECT COUNT(*) AS n, SUM(collection = ?2) AS mine, MIN(retired) AS oldest FROM upload_receipts WHERE owner = ?1 AND state = 'retired'").bind(X, j.collection).first();
    ok(kept.n === 1000 && kept.mine === 1 && kept.oldest === t - 3600 + 201, `S9 at most 1000 deleted shares' receipts per account, the newest (the one just deleted included): ${JSON.stringify(kept)}`);
  }
  // S10: a backlog past its days, larger than a page, drains over scheduled runs; younger receipts stay
  {
    const t = Math.floor(Date.now() / 1000);
    const ids = JSON.stringify([...Array(12_000).keys()]);
    await db.prepare("INSERT INTO upload_receipts (owner, attempt_hash, request_digest, collection, version, state, created, retired) SELECT 'old-' || (value % 3), printf('a%06d', value), 'd', printf('y%011d', value), 'v', 'retired', ?1, ?1 FROM json_each(?2)").bind(t - 31 * 86400, ids).run();
    await db.prepare("INSERT INTO upload_receipts (owner, attempt_hash, request_digest, collection, version, state, created, retired) SELECT 'old-0', printf('b%06d', value), 'd', printf('z%011d', value), 'v', 'retired', ?1, ?1 FROM json_each(?2)").bind(t - 86400, JSON.stringify([0, 1, 2, 3, 4])).run();
    const aged = async () => (await db.prepare("SELECT COUNT(*) AS n FROM upload_receipts WHERE owner LIKE 'old-%' AND retired < ?1").bind(t - 30 * 86400).first()).n;
    const a0 = await aged();
    await tick();
    const a1 = await aged();
    await tick();
    const a2 = await aged();
    const young = (await db.prepare("SELECT COUNT(*) AS n FROM upload_receipts WHERE owner = 'old-0' AND retired >= ?1").bind(t - 30 * 86400).first()).n;
    ok(a0 === 12_000 && a1 === 2000 && a2 === 0 && young === 5, `S10 12,000 receipts past their days: 10,000 removed by one run (20 pages of 500), the rest by the next; 5 younger ones stay (${a0} -> ${a1} -> ${a2}, young ${young})`);
  }
  // S12: the admin log's retention: a view past ADMIN_RECORD_DAYS (365) goes with its targets, in one run; a younger
  // view and its targets stay
  {
    const t = Math.floor(Date.now() / 1000), old = t - 366 * 86400, young = t - 364 * 86400;
    const view = async (at) => (await db.prepare("INSERT INTO admin_views (at, admin_id, view) VALUES (?1, 'adm', 'accounts') RETURNING id").bind(at).first()).id;
    const v1 = await view(old), v2 = await view(young);
    for (const [v, h] of [[v1, "h1"], [v1, "h2"], [v2, "h3"]]) await db.prepare("INSERT INTO admin_view_targets (view_id, target_hash) VALUES (?1, ?2)").bind(v, h).run();
    await tick();
    const views = (await db.prepare("SELECT id FROM admin_views WHERE id IN (?1, ?2) ORDER BY id").bind(v1, v2).all()).results.map((r) => r.id);
    const targets = (await db.prepare("SELECT target_hash FROM admin_view_targets WHERE view_id IN (?1, ?2) ORDER BY target_hash").bind(v1, v2).all()).results.map((r) => r.target_hash);
    ok(JSON.stringify(views) === JSON.stringify([v2]) && JSON.stringify(targets) === JSON.stringify(["h3"]), `S12 the admin log past 365 days goes with its targets; a younger view keeps its own (${JSON.stringify({ views, targets })})`);
  }

  // S11 (the hardening review's S2): a Worker rolled back to before this change (07b50cf5's share server, from git history),
  // and this change's page client (uploadCollection, bundled as the page is): the upload fails, and the old server
  // never makes an empty collection, as nothing reaches the path that would.  Without that history (a shallow
  // clone, as in CI) it is skipped, saying so; test-upload.mjs's U5 checks the same against the old routes' answers.
  {
    let dir = null;
    try {
      execFileSync("git", ["cat-file", "-e", "07b50cf5^{commit}"], { cwd: here, stdio: "ignore" });
      const { mkdtempSync, writeFileSync } = await import("node:fs");
      const { tmpdir } = await import("node:os");
      dir = mkdtempSync(join(tmpdir(), "share-old-"));
      for (const f of ["server.ts", "files.ts", "test-entry.ts"]) writeFileSync(join(dir, f), execFileSync("git", ["show", `07b50cf5:web/share/${f}`], { cwd: here }));
    } catch { dir = null; }
    // (and only with this change's page client: in a two-phase rollout's first phase, the page is still the older one)
    const newClient = readFileSync(join(here, "../../share-client/upload.ts"), "utf8").includes("/api/share/first-upload");
    if (!newClient) console.log("SKIP S11: the page client here predates /api/share/first-upload (the rollout's server-first phase)");
    else if (!dir) console.log("SKIP S11: no git history for 07b50cf5 here (a shallow clone); U5 in test-upload.mjs covers the client against the old routes");
    else {
      const oldScript = execFileSync("bun", ["build", join(dir, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
      const m3 = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "old-share", modules: true, script: oldScript, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings }] }));
      const d3 = await m3.getD1Database("SHARE_DB");
      for (const { name, path: m } of migrations()) if (name < "0005")
        for (const st of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await d3.prepare(st).run();
      const O = owner("8");
      const dev = await dispatch(m3, SITE + "/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: O }) });
      const cookie = (dev.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
      const clientSrc = execFileSync("bun", ["build", join(here, "../../share-client/upload.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
      const { uploadCollection } = await import("data:text/javascript;base64," + Buffer.from(clientSrc).toString("base64"));
      const realFetch = globalThis.fetch, realLocation = globalThis.location;
      const paths = [];
      globalThis.location = { href: SITE + "/" };
      globalThis.fetch = async (u, init = {}) => { const url = new URL(String(u), SITE); paths.push(`${init.method ?? "GET"} ${url.pathname}`); return dispatch(m3, url.href, { ...init, headers: { ...(init.headers ?? {}), cookie, origin: SITE } }); };
      let e = null;
      try { await uploadCollection({ id: null, attempt: "0".repeat(31) + "1", title: "rolled back", files: [{ path: "a.txt", size: 5, read: async () => new TextEncoder().encode("hello") }] }); } catch (x) { e = x; }
      globalThis.fetch = realFetch;
      globalThis.location = realLocation;
      const n = (await d3.prepare("SELECT COUNT(*) AS n FROM collections WHERE owner = ?1").bind(O).first()).n;
      await m3.dispose();
      ok(dev.status === 200 && !!cookie && e instanceof Error && n === 0 && !paths.includes("POST /api/share/collections") && paths.includes("POST /api/share/first-upload"), `S11 this page's client against 07b50cf5's server (a rolled-back Worker): the upload fails (${e?.message}), and no collection is made (${n}); requests: ${paths.join(", ")}`);
    }
  }

  // S7: migration 0005, as the post-check reads it
  {
    const objs = (await db.prepare("SELECT type, name, tbl_name FROM sqlite_master WHERE name IN ('upload_receipts', 'upload_receipts_collection', 'upload_receipts_retired', 'collections_empty') ORDER BY name").all()).results.map((o) => `${o.type} ${o.name} ${o.tbl_name}`);
    const cols = (await db.prepare("PRAGMA table_info(upload_receipts)").all()).results;
    const colsOk = cols.map((c) => c.name).join() === "owner,attempt_hash,request_digest,collection,version,state,created,retired" && cols.slice(0, 7).every((c) => c.notnull === 1) && cols[7].notnull === 0 && cols[0].pk === 1 && cols[1].pk === 2;
    const ix = (await db.prepare("PRAGMA index_list(upload_receipts)").all()).results.map((i) => `${i.name}:${i.origin}:${i.partial}`).sort();
    const cx = (await db.prepare("PRAGMA index_list(collections)").all()).results.map((i) => `${i.name}:${i.origin}`).sort();
    ok(objs.join() === "table upload_receipts upload_receipts,index upload_receipts_collection upload_receipts,index upload_receipts_retired upload_receipts" && colsOk && ix.join() === "sqlite_autoindex_upload_receipts_1:pk:0,upload_receipts_collection:c:0,upload_receipts_retired:c:1" && cx.join() === "collections_owner:c,collections_taken:c,sqlite_autoindex_collections_1:pk",
      "S7a 0005's post-check: the table and its 2 indexes, its columns and key, and collections' own indexes, 0030's with them: " + JSON.stringify({ objs, ix, cx }));
    const { Miniflare: M2 } = require("miniflare");
    const m2 = new M2(convertV4MiniflareOptions({ workers: [{ name: "m", modules: true, script: "export default { fetch() { return new Response(null, { status: 404 }); } }", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] }] }));
    const d2 = await m2.getD1Database("SHARE_DB");
    const run = async (m) => { for (const s of readFileSync(migrations().find((x) => x.name === m).path, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await d2.prepare(s).run(); };
    for (const { name: m } of migrations()) if (m < "0005") await run(m);
    await d2.prepare("INSERT INTO collections (id, owner, title, created, updated, latest) VALUES ('aaaaaaaaaaaa', 'o', 't', 1, 2, 'h'), ('bbbbbbbbbbbb', 'o', 'u', 3, 4, NULL)").run();
    const before = JSON.stringify((await d2.prepare("SELECT * FROM collections ORDER BY id").all()).results);
    await run("0005_upload_receipts.sql");
    const after = JSON.stringify((await d2.prepare("SELECT * FROM collections ORDER BY id").all()).results);
    await m2.dispose();
    ok(before === after && before.includes("bbbbbbbbbbbb"), "S7b a database at 0004 with collections, then 0005: the collections are unchanged");
  }
}

// ---- a version's byline: the publisher types any names, or none; it is stored in the version's
// manifest as typed (trimmed), never taken from or checked against an account; plain text on one line, a bounded length
{
  const nbA = Buffer.from('{"cells": [{"cell_type": "markdown", "source": "byline"}]}');
  const hA = sha(nbA);
  await a.post("/api/share/check", { blobs: [{ sha256: hA, size: nbA.length }] });
  await a.put(`/api/share/blob/${hA}`, nbA);
  const files = [{ path: "b.ipynb", sha256: hA, size: nbA.length }];
  const attempt = "b".repeat(32);
  const made = await a.post("/api/share/first-upload", { title: "Bylines", license: "MIT", author: "  Ada Lovelace and Alan Turing  ", files, attempt });
  const mj = await made.json();
  const id = mj.collection;
  const manifestOf = async (at) => (await (await fetchSite(`/api/share/c/${id}${at ? `?at=${at.slice(0, 16)}` : ""}`)).json()).manifest;
  ok(made.status === 201 && (await manifestOf()).author === "Ada Lovelace and Alan Turing", "a byline is stored in the version's manifest as typed, trimmed: " + JSON.stringify((await manifestOf()).author));
  // (a retry of the same attempt: the same byline is the same request; another byline is another)
  const again = await a.post("/api/share/first-upload", { title: "Bylines", license: "MIT", author: "Ada Lovelace and Alan Turing", files, attempt });
  const other = await a.post("/api/share/first-upload", { title: "Bylines", license: "MIT", author: "Someone else", files, attempt });
  ok(again.status === 200 && (await again.json()).version === mj.version && other.status === 409, `a retry with the same byline gets its share back (${again.status}); with another, it is refused (${other.status})`);
  // (each version has its own: none when left empty, or not sent)
  const v = (author) => a.post(`/api/share/collections/${id}/versions`, { files, license: "MIT", ...(author === undefined ? {} : { author }) });
  const empty = await (await v("   ")).json();
  ok(!("author" in (await manifestOf(empty.version))), "an empty byline is none: the version's manifest has no author");
  const named = await (await v("Ada")).json();
  const none = await (await v(undefined)).json();
  ok((await manifestOf(named.version)).author === "Ada" && !("author" in (await manifestOf(none.version))) && (await manifestOf(mj.version)).author === "Ada Lovelace and Alan Turing", "each version keeps its own byline; one sent without any has none");
  const nul = await v(null);
  ok(nul.status === 201 && !("author" in (await manifestOf((await nul.json()).version))), "a null byline is none");
  // (refused: too long, more than one line or with control characters, not text; nothing made)
  const count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM versions WHERE collection = ?1").bind(id).first()).n;
  const before = await count();
  const bad = [];
  for (const [what, author] of [["201 characters", "x".repeat(201)], ["a line break", "Ada\nAlan"], ["a tab", "Ada\tAlan"], ["a NUL", "Ada\u0000"], ["a number", 7], ["a list", ["Ada"]]]) {
    const r = await v(author);
    bad.push(`${what}: ${r.status} ${(await r.json()).error ?? ""}`);
  }
  ok(bad.every((x) => / 400 author: /.test(" " + x.split(": ").slice(1).join(": "))) && (await count()) === before, "a byline that is too long, not one line, or not text is refused (400), and makes no version: " + bad.join("; "));
  ok((await v("y".repeat(200))).status === 201, "...and one of exactly 200 characters is kept");
  // (never the account's: a version published with no byline says nothing of who published it)
  ok(!JSON.stringify(await manifestOf(none.version)).includes("a@example.com") && !JSON.stringify(await manifestOf(none.version)).includes("Test"), "a version with no byline names no one: no account name or email in its manifest");
}

// ---- what sharing is for (William, Nov 12): one person sends a link to another, or a tweet does to many. A share is
// never indexed by a search engine, publishing needs a signed-in account, and nothing lists shares: a share is reached
// by its link alone
{
  const N = "noindex, nofollow";
  const nbN = Buffer.from('{"cells": [{"cell_type": "code", "source": "1"}]}');
  const { col: idN, v: vN } = await upload(a, [["n.ipynb", nbN]], "Never indexed");
  const verN = (await vN.json()).version;
  const h = sha(nbN);
  // (anonymous reads: the manifest, an older version's, and its file, with no session at all)
  const g = await fetchSite(`/api/share/c/${idN}`);
  const gj = await g.json();
  const gat = await fetchSite(`/api/share/c/${idN}?at=${verN.slice(0, 16)}`);
  ok(g.status === 200 && gj.manifest.title === "Never indexed" && gat.status === 200 && (await gat.json()).version === verN, "anyone, signed out, reads a share's manifest and a pinned version's");
  ok(g.headers.get("x-robots-tag") === N && gat.headers.get("x-robots-tag") === N, "...and both say X-Robots-Tag: noindex, nofollow");
  // (the files Worker: every kind of answer it gives)
  const etag = `"${h}"`;
  const fr = {
    get: await fileAt(idN, h),
    head: await fileAt(idN, h, { method: "HEAD" }),
    range: await fileAt(idN, h, { headers: { range: "bytes=0-3" } }),
    notModified: await fileAt(idN, h, { headers: { "if-none-match": etag } }),
    badRange: await fileAt(idN, h, { headers: { range: "bytes=9999-" } }),
    post: await fileAt(idN, h, { method: "POST" }),
    options: await fileAt(idN, h, { method: "OPTIONS" }),
    unknown: await fileAt(idN, "0".repeat(64)),
    otherPath: await dispatch(mf, `${FILES}/robots.txt`, { redirect: "manual" }).then((r) => sniffed("files", r)),
  };
  const fs = Object.fromEntries(Object.entries(fr).map(([k, r]) => [k, [r.status, r.headers.get("x-robots-tag")]]));
  ok(JSON.stringify(fs) === JSON.stringify({ get: [200, N], head: [200, N], range: [206, N], notModified: [304, N], badRange: [416, N], post: [405, N], options: [204, N], unknown: [404, N], otherPath: [404, N] }), "the files Worker says noindex, nofollow on a file, HEAD, a range, a 304, a bad range, a POST, OPTIONS, an unknown file and any other path: " + JSON.stringify(fs));
  // (sign-in answers and errors too)
  const login = await fetchSite("/auth/login");
  const devIn = await signIn("9b2d6c1e-0000-4000-8000-0000000000ab");
  const unknownC = await fetchSite("/api/share/c/zzzzzzzzzzzz");
  ok(login.status === 404 && login.headers.get("x-robots-tag") === N && devIn.r.status === 200 && devIn.r.headers.get("x-robots-tag") === N && unknownC.status === 404 && unknownC.headers.get("x-robots-tag") === N, "a sign-in's answers (/auth/login's 404, /auth/dev's) and an unknown share's 404 say it too");

  // (publishing needs a signed-in account: every route that writes, signed out (no session, or a session that isn't
  // one), is refused with 401 and changes nothing, in D1 or in R2; the request otherwise as a page would send it)
  const TABLES = ["collections", "versions", "version_blobs", "holdings", "reservations", "upload_receipts", "r2_deletes", "accounts", "sessions"];
  const state = async () => {
    const t = {};
    for (const n of TABLES) t[n] = (await db.prepare(`SELECT * FROM ${n}`).all()).results;
    const keys = [];
    let c;
    do { const l = await bucket.list({ cursor: c }); keys.push(...l.objects.map((o) => o.key)); c = l.truncated ? l.cursor : undefined; } while (c);
    return JSON.stringify({ t, keys: keys.sort() });
  };
  const fresh = Buffer.from("never stored");
  const files = [{ path: "n.ipynb", sha256: h, size: nbN.length }];
  const writes = [
    ["POST", "/api/share/first-upload", { title: "x", license: "MIT", files, attempt: "a".repeat(32) }],
    ["POST", "/api/share/collections", { title: "x" }],
    ["POST", "/api/share/check", { blobs: [{ sha256: sha(fresh), size: fresh.length }] }],
    ["PUT", `/api/share/blob/${sha(fresh)}`, fresh],
    ["POST", `/api/share/collections/${idN}/versions`, { files, license: "MIT" }],
    ["DELETE", `/api/share/collections/${idN}`, null],
    ["POST", "/api/share/delete-everything", { confirm: "delete" }],
  ];
  const before = await state();
  const refused = [];
  for (const cookie of [null, "__Host-sb_session=" + "x".repeat(43)]) {
    for (const [method, path, body] of writes) {
      const headers = { origin: SITE, ...(cookie ? { cookie } : {}), "content-type": Buffer.isBuffer(body) ? "application/octet-stream" : "application/json" };
      const r = await fetchSite(path, { method, headers, ...(body === null ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }) });
      refused.push(`${cookie ? "bad session" : "no session"} ${method} ${path.replace(idN, "<id>")}: ${r.status}`);
    }
  }
  ok(refused.every((x) => x.endsWith(": 401")) && refused.length === 14, "signed out, every route that publishes, changes or deletes is refused with 401: " + refused.filter((x) => !x.endsWith(": 401")).join("; "));
  ok((await state()) === before, "...and changes nothing: every share table and every stored object as before");
  ok((await fetchSite(`/api/share/c/${idN}`)).status === 200 && (await fileAt(idN, h)).status === 200, "...and the share is still there for anyone with its link");

  // (no listing: Your shares is the signed-in person's own, and only theirs; signed out, nothing)
  // (another account, signed in now, of its own: the earlier cases' other accounts are signed out or deleted by now)
  const O = "9b2d6c1e-0000-4000-8000-0000000000aa";
  await plan(O, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const c = api((await signIn(O)).session);
  const mineA = await (await a.get("/api/share/mine")).json();
  const rC = await c.get("/api/share/mine");
  const mineB = rC.status === 200 ? await rC.json() : null;
  const ids = (m) => (m.collections ?? []).map((x) => x.id);
  ok(ids(mineA).includes(idN) && !!mineB && !ids(mineB).includes(idN), "Your shares lists the owner's share, never another account's: " + JSON.stringify({ a: ids(mineA).length, other: mineB && ids(mineB) }));
  ok((await fetchSite("/api/share/mine")).status === 401, "signed out, there is no list at all (401)");
  const bDel = await c.del(`/api/share/collections/${idN}`);
  const bVer = await c.post(`/api/share/collections/${idN}/versions`, { files, license: "MIT" });
  ok(bDel.status === 404 && bVer.status === 404 && (await fetchSite(`/api/share/c/${idN}`)).status === 200, `another account can't delete it or publish a version of it (${bDel.status}, ${bVer.status}); it is unchanged`);

  // (and every answer of this whole run, the share API's and the files Worker's, redirects too, said noindex, nofollow)
  const statuses = [...new Set(robots.seen)].sort();
  ok(robots.n > 200 && robots.misses.size === 0, `every answer in this run said X-Robots-Tag: noindex, nofollow (${robots.n} answers, ${statuses.join(" ")}): ` + [...robots.misses].slice(0, 5).join(", "));
}

// G-3a: the minimums (plan r4): share JSON 2xx and 4xx, files 200, 206 and 404
sniffReport([
  ["share", (s) => s >= 200 && s < 300, "2xx"],
  ["share", (s) => s >= 400 && s < 500, "4xx"],
  ["files", (s) => s === 200, "200"],
  ["files", (s) => s === 206, "206"],
  ["files", (s) => s === 404, "404"],
]);

// ---- a deletion past its first check, whose session ends before it commits: refused, nothing changed.  A purge
// admitted before its session ended goes on without it
{
  const control = (p, body) => dispatch(mf, SITE + p, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // (the request's write held at `match`; meanwhile the session signs out; then the write goes on)
  const signedOutDuring = async (c, match, request) => {
    await control("/__hold", { match });
    const pending = request();
    const held = await (await control("/__held")).json();
    if (!held.ok) throw new Error(`nothing held at ${match}`);
    const out = await c.post("/auth/logout", {});
    await control("/__release", {});
    return { r: await pending, out };
  };
  const D = "f1f1f1f1-0000-4000-8000-0000000000f1", E = "f2f2f2f2-0000-4000-8000-0000000000f2", P = "f3f3f3f3-0000-4000-8000-0000000000f3";
  for (const x of [D, E, P]) await plan(x, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });

  const d = api((await signIn(D)).session);
  const { col } = await upload(d, [["a.txt", Buffer.from("fence one")]], "Fenced");
  const del = await signedOutDuring(d, "DELETE FROM collections WHERE id", () => d.del(`/api/share/collections/${col}`));
  const kept = await db.prepare("SELECT (SELECT COUNT(*) FROM collections WHERE id = ?1) AS c, (SELECT COUNT(*) FROM versions WHERE collection = ?1) AS v, (SELECT COUNT(*) FROM holdings WHERE account_id = ?2) AS h").bind(col, D).first();
  ok(del.out.status === 200 && del.r.status === 401 && kept.c === 1 && kept.v === 1 && kept.h === 1, `F1 a collection delete whose session signed out before its commit: 401, the collection, its version and files kept (${del.r.status}, ${JSON.stringify(kept)})`);

  const e = api((await signIn(E)).session);
  await upload(e, [["b.txt", Buffer.from("fence two")]], "Kept");
  const purge = await signedOutDuring(e, "INSERT INTO purges (request_id, account_hash, account_id", () => e.post("/api/share/delete-everything", { confirm: "delete" }));
  const ep = await db.prepare("SELECT (SELECT COUNT(*) FROM purges WHERE account_id = ?1) AS p, (SELECT COUNT(*) FROM collections WHERE owner = ?1) AS c, (SELECT deleting FROM accounts WHERE account_id = ?1) AS deleting").bind(E).first();
  ok(purge.r.status === 401 && ep.p === 0 && ep.c === 1 && ep.deleting === null, `F2 a self-purge whose session signed out before it was admitted: 401, no purge recorded, nothing deleted (${purge.r.status}, ${JSON.stringify(ep)})`);

  // (a twin delete that finished while this one was held: this one finds the collection gone, 404, and changes nothing)
  const T = "f4f4f4f4-0000-4000-8000-0000000000f4";
  await plan(T, { tier: "member", storage_bytes: 10_000, max_file_bytes: 5_000, private_links: false });
  const tw = api((await signIn(T)).session);
  const { col: twin } = await upload(tw, [["t.txt", Buffer.from("fence twin")]], "Twin");
  await control("/__hold", { match: "DELETE FROM collections WHERE id" });
  const first = tw.del(`/api/share/collections/${twin}`);
  ok((await (await control("/__held")).json()).ok, "F4 (the first delete held at its commit)");
  const second = await tw.del(`/api/share/collections/${twin}`);
  await control("/__release", {});
  const firstR = await first;
  const recs = await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE kind = 'collection' AND collection = ?1").bind(twin).first();
  ok(second.status === 200 && firstR.status === 404 && recs.n === 1, `F4 two deletes of one collection: one deletes it, the other answers 404 and records nothing (${second.status}, ${firstR.status}, ${recs.n} records)`);

  // (admitted first: it runs to the end with its session gone, as the purge itself removes it)
  const pc = api((await signIn(P)).session);
  await upload(pc, [["c.txt", Buffer.from("fence three")]], "Purged");
  const go = await pc.post("/api/share/delete-everything", { confirm: "delete" });
  await pc.post("/auth/logout", {});
  let pp;
  for (let i = 0; i < 50; i++) {
    pp = await db.prepare("SELECT (SELECT status FROM purges WHERE account_id = ?1 OR account_hash IN (SELECT account_hash FROM purges WHERE account_id = ?1)) AS s, (SELECT COUNT(*) FROM collections WHERE owner = ?1) AS c").bind(P).first();
    if (pp.c === 0) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  ok(go.status === 200 && pp.c === 0, `F3 a self-purge admitted before its session signed out goes on and deletes the account's shares (${go.status}, ${JSON.stringify(pp)})`);
}

// ---- private links: files and title sealed in the page (web/workspace/e2e/link-seal.ts); only what a server may know is here
{
  const P = "7e11e000-7777-4777-8777-0000000000a1", c = api((await signIn(P)).session), t = Math.floor(Date.now() / 1000), attempt = () => randomBytes(16).toString("hex");
  const put = async (names) => { const files = []; for (const path of names) { const b = randomBytes(40), sha256 = sha(b); await c.put(`/api/share/blob/${sha256}`, b); files.push({ path, sha256, size: b.length }); } return files; };
  const first = (body) => c.post("/api/share/first-upload", body), me = async () => (await (await c.get("/api/share/me")).json()).private_link, n = async () => (await db.prepare("SELECT COUNT(*) AS n FROM collections WHERE owner = ?1").bind(P).first()).n;
  await plan(P, { tier: "member", storage_bytes: 100_000, max_file_bytes: 5_000, private_links: false });
  const files = await put(["m", "0", "1"]), a1 = attempt();
  const none = await first({ kind: "private", files, attempt: a1 }), noneBody = await none.json();
  ok(none.status === 403 && noneBody.error === "plan_required" && (await me()) === "no" && (await n()) === 0, `PL1 without a plan: no private link, and nothing is made public in its place (${none.status}, ${JSON.stringify(noneBody)})`);
  await db.prepare("ALTER TABLE grant_classes RENAME TO grant_classes_away").run();
  const dark = await first({ kind: "private", files, attempt: a1 }), darkBody = await dark.json(), darkMe = await me();
  await db.prepare("ALTER TABLE grant_classes_away RENAME TO grant_classes").run();
  ok(dark.status === 503 && darkBody.error === "plan_unknown" && darkMe === "unknown" && (await n()) === 0, `PL2 the plan can't be read: said as that, nothing is made (${dark.status}, ${JSON.stringify(darkBody)}, ${darkMe})`);
  await db.prepare("INSERT INTO grants (id, account_id, remote, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind("r".repeat(26), P, t - 100, t + 1e6).run();
  ok((await first({ kind: "private", files, attempt: a1 })).status === 403 && (await me()) === "no" && (await n()) === 0, "PL2b a grant for the Linux relay alone isn't a paid account: no private link");
  await db.prepare("INSERT INTO grants (id, account_id, private_links, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind("p".repeat(26), P, t - 100, t + 1e6).run();
  // (a page that sends what should have been sealed is refused)
  const F = files, bad = { title: { title: "My plans" }, "an empty title": { title: "" }, author: { author: "Ada" }, license: { license: "MIT" }, "a file's name": { files: [F[0], { ...F[1], path: "plans.txt" }, F[2]] }, "no list": { files: [{ ...F[0], path: "2" }, F[1], F[2]] }, "a gap": { files: [F[0], F[1], { ...F[2], path: "2" }] }, "the list alone": { files: [F[0]] }, kind: { kind: "secret" } };
  const taken = [];
  for (const [what, x] of Object.entries(bad)) if ((await first({ kind: "private", files, attempt: attempt(), ...x })).status !== 400) taken.push(what);
  ok(!taken.length && (await n()) === 0, `PL3 a title, a name, or a file's name isn't taken for a private link (${taken})`);
  const made = await first({ kind: "private", files, attempt: a1 }), m = await made.json(), again = await (await first({ kind: "private", files, attempt: a1 })).json();
  ok((await me()) === "yes" && made.status === 201 && m.kind === "private" && again.collection === m.collection && again.kind === "private" && (await n()) === 1, `PL4 with a plan: made, and a try again finds it (${made.status}, ${JSON.stringify(m)})`);
  const pub = await first({ title: "T", files, attempt: a1 }), pubBody = await pub.json();
  ok(pub.status === 409 && pubBody.error === "attempt_used" && pubBody.kind === "private" && (await n()) === 1, `PL5 the same try as a public link: refused, and told which kind it was (${pub.status}, ${JSON.stringify(pubBody)})`);
  const anon = await (await fetchSite(`/api/share/c/${m.collection}`)).json(), row = await db.prepare("SELECT title FROM versions WHERE collection = ?1").bind(m.collection).first(), listed = (await (await c.get("/api/share/mine")).json()).collections[0];
  ok(anon.kind === "private" && anon.manifest.title === "" && anon.manifest.kind === "private" && anon.manifest.author === undefined && row.title === "" && listed.kind === "private", `PL6 what is served, stored and listed of it: that it's private, and no title (${JSON.stringify(anon.manifest).slice(0, 200)})`);
  const more = await put(["m", "0"]), v = (cid, body) => c.post(`/api/share/collections/${cid}/versions`, body);
  const v2 = await v(m.collection, { kind: "private", files: more }), open1 = await v(m.collection, { title: "T", files: more }), other = await (await first({ title: "Open", files: more, attempt: attempt() })).json(), open2 = await v(other.collection, { kind: "private", files: more });
  const o1 = await open1.json(), o2 = await open2.json();
  ok(v2.status === 201 && open1.status === 409 && o1.error === "other_kind" && o1.kind === "private" && open2.status === 409 && o2.kind === "public" && other.kind === "public", `PL7 a new version of a private link is private; neither kind becomes the other (${v2.status} ${open1.status} ${open2.status})`);
  // (the plan ends between the check and the write: the write itself refuses it)
  const control = async (p, body) => (await dispatch(mf, SITE + p, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const paidUntil = (at) => db.prepare("UPDATE grants SET valid_until = ?2 WHERE account_id = ?1").bind(P, at).run(), had = await n();
  await control("/__hold", { match: "INSERT INTO collections" });
  const racing = first({ kind: "private", files, attempt: attempt() });
  const held = await control("/__held");
  await paidUntil(t - 1);
  await control("/__release", {});
  const raced = await racing, racedBody = await raced.json(), after0 = await n();
  await paidUntil(t + 1e6);
  ok(held.ok && raced.status === 403 && racedBody.error === "plan_required" && after0 === had, `PL7b a plan that ends while the link is being made: none is made (${held.ok} ${raced.status} ${JSON.stringify(racedBody)} ${had} ${after0})`);
  await paidUntil(t - 1);
  const late = await v(m.collection, { kind: "private", files: more }), still = await (await fetchSite(`/api/share/c/${m.collection}`)).json(), gone = await c.del(`/api/share/collections/${m.collection}`), after = await fetchSite(`/api/share/c/${m.collection}`);
  ok(late.status === 403 && still.kind === "private" && still.version === (await v2.json()).version && gone.status === 200 && after.status === 404, `PL8 once the plan ends: no new version, the link goes on, still private, and can be deleted (${late.status} ${still.kind} ${gone.status} ${after.status})`);
  // (what the code from before the column writes and reads: the site can go back to it, and on again)
  const was = "waybackaaaaa", row0 = await db.prepare("SELECT latest FROM collections WHERE id = ?1").bind(other.collection).first();
  await db.prepare("INSERT INTO collections (id, owner, title, created, updated, latest) VALUES (?1, ?2, ?3, ?4, ?4, NULL)").bind(was, P, "Before", t).run();
  const before = await db.prepare("SELECT owner, latest, title FROM collections WHERE id = ?1").bind(was).first(), next = await v(was, { title: "Before", files: more }), nextBody = await next.json(), shut = await v(was, { kind: "private", files: more }), seen = await (await fetchSite(`/api/share/c/${was}`)).json();
  ok(before.title === "Before" && next.status === 201 && nextBody.kind === "public" && shut.status !== 201 && seen.kind === "public" && seen.manifest.title === "Before" && !!row0.latest, `PL9 a share written by the code from before is a public one, and goes on (${next.status} ${shut.status} ${JSON.stringify(seen.manifest).slice(0, 120)})`);
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
// (web/cloud/remote's tests are suites of their own: their "// ci:" headers)
process.exit(failures ? 1 : 0);
