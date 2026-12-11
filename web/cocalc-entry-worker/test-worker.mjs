// ci: web-runner order=472
// ci: inline (cloud-entry.yml, before each deploy of this Worker)
// The p-<k> entry's Worker (worker.mjs): only a project origin is served, only GET and HEAD for the files, and what it
// serves is the assets binding's answer untouched (the build's _headers are the single source of the entry's headers).
// The page sessions' routes (B v4.7 §6, §7/§8, §9, §11; sha256 9582b17c..., 46342 bytes): POST
// /__sb/{exchange,renew,signout} against a stub
// bay (a fake fetch) and a fake Rate Limiting binding: the shared refusals, hostile bodies, the forwarded request
// (exactly SB_BAY_URL/api/sagebrush/<op>, exactly three headers, exactly the body fields), the __Host-sbr cookie's
// attributes, its clearing on a revoked renew and a sign-out's terminal 200 and never on an exchange, the allowlisted answers (no "cookie" key or
// cookie value in any body), and no console output at all.
// Then the no-secret scan (SEC (3)): the Worker's source, wrangler.jsonc and the built assets (web/dist-cocalc, when
// built; always in cloud-entry.yml's build job, which runs this after building it) hold no secret-shaped value.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { HOST_RE, ipKey, leaks } from "./worker.mjs";
import { PROD_CONNECT_PATTERNS, connectProblems } from "./entry-policy.mjs";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const K = "abcdefghijklmnopqrstuvwxyz".slice(0, 20) + "234567"; // (26 of base32's lower-case alphabet)
const asked = [];
const answer = new Response("<!doctype html>", { status: 200, headers: { "cross-origin-opener-policy": "same-origin", "content-security-policy": "frame-ancestors 'none'" } });
const env = { ASSETS: { fetch: async (req) => { asked.push(req); return answer; } } };
const answers = [];
// (every call of the Worker with the console spied on: whatever it prints is kept, and must stay empty. Calls may
// overlap: the spy goes on with the first and off with the last)
const printed = [], saved = {};
let inside = 0;
async function call(request, e = env) {
  if (inside++ === 0) for (const m of ["log", "error", "warn", "info", "debug", "trace"]) { saved[m] = console[m]; console[m] = (...a) => printed.push(a.map(String).join(" ")); }
  try { return await worker.fetch(request, e); } finally { if (--inside === 0) Object.assign(console, saved); }
}
const get = async (url, method = "GET", headers = {}) => { const x = await call(new Request(url, { method, headers })); answers.push(x); return x; };

const r = await get(`https://p-${K}.sagebrushusercontent.com/`);
ok(r === answer && asked.length === 1, "a project origin: the assets binding's own response, untouched (no header added or changed)");
ok((await get(`https://p-${K}.sagebrushusercontent.dev/engine/x/y.wasm`)) === answer, "the .dev root too, any path the build has (the binding answers 404 for the rest)");
ok((await get(`https://p-${K}.sagebrushusercontent.com/`, "HEAD")) === answer, "HEAD is served");
const n = asked.length;
for (const host of [`p-${K.slice(1)}.sagebrushusercontent.com`, `p-${K}x.sagebrushusercontent.com`, `p-${K.slice(0, 25)}1.sagebrushusercontent.com`,
  `q-${K}.sagebrushusercontent.com`, `x.p-${K}.sagebrushusercontent.com`, "sagebrushusercontent.com", "files.sagebrushusercontent.com", "run.sagebrushusercontent.com", `p-${K}.sagebrush.space`, "sagebrush.space", `p-${K}.sagebrushusercontent.com.evil.example`]) {
  const x = await get(`https://${host}/`);
  ok(x.status === 404 && x.headers.get("cache-control") === "no-store", `${host}: 404, never the build`, x.status);
}
ok((await get(`https://p-${K}.sagebrushusercontent.com:8443/`)).status === 404, "a non-default port: 404");
ok((await get(`http://p-${K}.sagebrushusercontent.com/`)).status === 404, "plain http: 404");
for (const m of ["POST", "PUT", "DELETE", "OPTIONS"]) ok((await get(`https://p-${K}.sagebrushusercontent.com/`, m)).status === 405, `${m}: 405`);
ok(asked.length === n, "no refused request reached the assets binding");
ok(HOST_RE.test(`p-${K}.sagebrushusercontent.com`) && !HOST_RE.test(`p-${K}.sagebrushusercontent.com.`), "HOST_RE: exact, anchored");

ok(answers.length >= 20 && answers.every((x) => !x.headers.has("set-cookie")), "sec2 U1: no answer here (served, 404 or 405) sets a cookie; the build's _headers refuse one (web/cocalc-entry.mts)", answers.length);

// ---- the app URL, no persistence, and no cookie past the Worker (B v4.7 §2, §6.5)
{
  const app = `https://p-${K}.sagebrushusercontent.com/?project=4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f&path=notes%2Fweek%201.ipynb`;
  ok((await get(app)) === answer && asked.at(-1).url === app, "the app URL, /?project=<id>&path=<file>: the assets binding's page, the query kept");
  const before = asked.length;
  for (const path of ["/sw.js", "/", "/__sb/renew"]) {
    const x = await get(`https://p-${K}.sagebrushusercontent.com${path}`, "GET", { "Service-Worker": "script" });
    ok(x.status === 403 && !x.headers.has("service-worker-allowed"), `Service-Worker: script for ${path}: 403 (register() fails on p-<k>)`, x.status);
  }
  ok(asked.length === before, "…and the assets binding never asked");
  await get(`https://p-${K}.sagebrushusercontent.com/`, "GET", { Cookie: "__Host-sbr=sbr1.b.x; other=1", "If-None-Match": '"e"' });
  const seen = asked.at(-1);
  ok(asked.length === before + 1 && !seen.headers.has("cookie") && seen.headers.get("if-none-match") === '"e"', "a file's GET: the Cookie header taken off before the assets binding, the other headers kept");
  ok(answers.every((x) => !x.headers.has("service-worker-allowed")), "no answer names Service-Worker-Allowed");
}

// ---- the page sessions' routes, on a stub bay
const SECRET = "proxy-" + [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
const BAY = "https://bay.example";
const ORIGIN = `https://p-${K}.sagebrushusercontent.com`;
const J = K.split("").reverse().join(""); // (another project)
const b64 = (n, c = "A") => c.repeat(n - 1) + "Q";
const CODE = `sbc1.bay-7.${b64(43)}`, VERIFIER = b64(43, "v"), VALUE = `sbr1.bay-7.${b64(43, "B")}`, TOKEN = "phat-page-v1.token-" + "t".repeat(40);
const PID = "4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const rateKeys = [];
const senv = (over = {}) => ({ ...env, SB_BAY_URL: BAY, SB_PROXY_SECRET: SECRET, SB_RATE: { limit: async ({ key }) => { rateKeys.push(key); return { success: true }; } }, ...over });
let bay = () => Response.json({});
const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init, headers: Object.fromEntries(new Headers(init.headers)), body: JSON.parse(init.body) }); return bay(calls.at(-1)); };
const sbAnswers = [];
async function sb(op, { method = "POST", origin = ORIGIN, x = "1", cookie, body = op === "exchange" ? { code: CODE, verifier: VERIFIER } : {}, headers = {}, host = ORIGIN, e = senv() } = {}) {
  const h = { ...headers };
  // (Cloudflare sets CF-Connecting-IP on every proxied request: a default here unless a test gives its own, or null)
  if (!Object.keys(h).some((k) => k.toLowerCase() === "cf-connecting-ip")) h["CF-Connecting-IP"] = "192.0.2.1";
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  if (origin !== null) h.Origin = origin;
  if (x !== null) h["X-Sagebrush"] = x;
  if (cookie !== undefined) h.Cookie = cookie;
  const req = new Request(`${host}/__sb/${op}`, { method, headers: h, ...(method === "POST" || method === "PUT" ? { body: typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body) } : {}) });
  const res = await call(req, e);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  const out = { op, sent: cookie, status: res.status, headers: res.headers, setCookie: res.headers.getSetCookie(), text, json };
  sbAnswers.push(out);
  return out;
}
const SET = (v) => `__Host-sbr=${v}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`;
const CLEAR = "__Host-sbr=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0";
const C = `__Host-sbr=${VALUE}`;
const exchanged = { token: TOKEN, exp: 1765500000, caps: ["run"], sid: "8c3e0a7e-1c55-4f7a-9d58-1b2d4b0e0c11", project_id: PID, cookie: VALUE, project: { id: PID, title: "Linear algebra" }, account: { name: "A. Person" }, host: { id: "h1", connect_url: "https://h1.example/connect" }, path: "a/b.ipynb" };
const renewed = { token: TOKEN, exp: 2, caps: ["run"], sid: "s2", project_id: PID };

{
  // exchange: one forwarded call, exactly
  calls.length = 0;
  bay = () => Response.json(exchanged);
  const x = await sb("exchange");
  ok(x.status === 200 && calls.length === 1, "exchange: 200, the bay called once", [x.status, calls.length]);
  const c = calls[0];
  ok(c?.url === `${BAY}/api/sagebrush/exchange` && c.init.method === "POST" && c.init.redirect === "manual", "…at exactly SB_BAY_URL/api/sagebrush/exchange, POST, no redirect followed", c?.url);
  ok(c && JSON.stringify(Object.keys(c.headers).sort()) === JSON.stringify(["content-type", "x-sagebrush-origin", "x-sagebrush-proxy"]) && c.headers["content-type"] === "application/json" && c.headers["x-sagebrush-origin"] === ORIGIN && c.headers["x-sagebrush-proxy"] === SECRET, "…with exactly content-type, X-Sagebrush-Origin (its own origin) and X-Sagebrush-Proxy (the secret)", c && Object.keys(c.headers));
  ok(c && JSON.stringify(c.body) === JSON.stringify({ code: CODE, verifier: VERIFIER }), "…and exactly {code, verifier} as its body");
  ok(x.setCookie.length === 1 && x.setCookie[0] === SET(VALUE), "exchange: Set-Cookie exactly __Host-sbr=<value>; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800", x.setCookie.length);
  ok(!/domain=/i.test(x.setCookie.join()), "…no Domain");
  const { cookie: _, ...page } = exchanged;
  ok(JSON.stringify(x.json) === JSON.stringify(page), "exchange: the body is {token, exp, caps, sid, project_id, project, account, host, path}, the cookie not in it", x.json && Object.keys(x.json));
  ok(x.headers.get("cache-control") === "no-store" && x.headers.get("content-type") === "application/json" && !x.headers.has("access-control-allow-origin"), "…no-store JSON, no CORS");
}
{
  // the forwarded-header allowlist: nothing the client sent reaches the bay (SEC (2), §6.3)
  calls.length = 0;
  bay = (c) => (c.url.endsWith("/renew") ? Response.json(renewed) : Response.json(exchanged));
  const client = { Authorization: "Bearer client", "X-Forwarded-For": "203.0.113.9", "X-Real-IP": "203.0.113.9", "User-Agent": "ua/1", Referer: `${ORIGIN}/`, "CF-Connecting-IP": "198.51.100.1",
    "X-Sagebrush-Origin": `https://p-${J}.sagebrushusercontent.com`, "X-Sagebrush-Proxy": "client-guess", "X-Sagebrush-Other": "1", "Content-Type": "text/plain", Forwarded: "for=x" };
  await sb("exchange", { headers: client, cookie: "other=1" });
  await sb("renew", { headers: client, cookie: `other=1; ${C}; third=3` });
  await sb("signout", { headers: client, cookie: `${C}; other=1` });
  ok(calls.length === 3 && calls.every((c) => JSON.stringify(Object.keys(c.headers).sort()) === JSON.stringify(["content-type", "x-sagebrush-origin", "x-sagebrush-proxy"])), "a client's Cookie, Authorization, X-Forwarded-For, Referer, its own X-Sagebrush-* (X-Sagebrush: 1 too): none reaches the bay (exchange, renew, sign-out)", calls.map((c) => Object.keys(c.headers)));
  ok(calls.length === 3 && calls.every((c) => c.headers["x-sagebrush-origin"] === ORIGIN && c.headers["x-sagebrush-proxy"] === SECRET && c.headers["content-type"] === "application/json"), "…X-Sagebrush-Origin the request's own checked origin, never the client's p-<j>; X-Sagebrush-Proxy the Worker's, never the client's");
  ok(calls.length === 3 && JSON.stringify(calls[1].body) === JSON.stringify({ cookie: VALUE }) && JSON.stringify(calls[2].body) === JSON.stringify({ cookie: VALUE }), "renew and sign-out forward exactly {cookie: <the value>}, from the __Host-sbr cookie alone");
  ok(calls.map((c) => c.url).join() === ["exchange", "renew", "signout"].map((op) => `${BAY}/api/sagebrush/${op}`).join() && calls.every((c) => !c.url.includes("sbr1") && !c.url.includes("?")), "…each at exactly SB_BAY_URL/api/sagebrush/<op>, the value never in a URL");
}
{
  // hostile bodies (§6.2, §11): extra keys ignored and never forwarded; a body cookie on renew or sign-out ignored
  calls.length = 0;
  bay = (c) => (c.url.endsWith("/exchange") ? Response.json(exchanged) : Response.json(renewed));
  await sb("exchange", { body: { code: CODE, verifier: VERIFIER, cookie: VALUE, project: "x", __proto__x: 1, extra: { a: 1 } } });
  ok(calls.length === 1 && JSON.stringify(calls[0].body) === JSON.stringify({ code: CODE, verifier: VERIFIER }), "exchange with extra keys (a cookie among them): only {code, verifier} forwarded");
  const other = `sbr1.bay-9.${b64(43, "Z")}`;
  await sb("renew", { cookie: C, body: { cookie: other, sid: "x" } });
  await sb("signout", { cookie: C, body: { cookie: other } });
  ok(calls.length === 3 && calls.slice(1).every((c) => JSON.stringify(c.body) === JSON.stringify({ cookie: VALUE })), "renew and sign-out with a cookie in the body: the body ignored, the Cookie header's value forwarded");
  const x = await sb("renew", { body: { cookie: other } });
  ok(x.status === 401 && calls.length === 3, "renew with a cookie only in the body: no session (401), nothing forwarded");
  const raw = await sb("renew", { cookie: C, body: "not json at all" });
  ok(raw.status === 200 && calls.length === 4, "renew with a body that isn't JSON: the body never read, the renewal goes ahead");
}
{
  // SEC (1), §6.4: no "cookie" key or cookie value in any body the page receives, on any path
  bay = () => Response.json({ ...exchanged, project: { id: "p1", title: "t", cookie: VALUE, notes: [`x ${VALUE}`, "kept"] }, debug: { cookie: VALUE }, Cookie: VALUE, set_cookie: VALUE });
  let x = await sb("exchange");
  ok(x.status === 200 && JSON.stringify(x.json?.project) === JSON.stringify({ id: "p1", title: "t", notes: ["kept"] }) && !("debug" in (x.json ?? {})), "exchange: a nested cookie key or value in a passed key dropped; an unlisted key dropped", x.status);
  for (const [what, status, body, want] of [["a 401 carrying a cookie", 401, { error: "x", code: "CODE_INVALID", revoked: true, reason: "code_invalid", cookie: VALUE }, 401], ["a 409 with a cookie value in its message", 409, { error: `held by ${VALUE}`, code: "CONFLICT" }, 409], ["a 503 not JSON", 503, `cookie=${VALUE}`, 503], ["a 500", 500, { cookie: VALUE, error: "boom" }, 503]]) {
    bay = () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
    x = await sb("exchange");
    ok(x.status === want && !x.text.includes("cookie") && !x.text.includes("sbr1.") && x.setCookie.length === 0, `exchange, ${what}: ${want}, no Set-Cookie, no cookie in the body`, x.status);
  }
  bay = () => Response.json({ ...exchanged, cookie: undefined });
  x = await sb("exchange");
  ok(x.status === 503 && x.setCookie.length === 0 && !("token" in (x.json ?? {})) && x.json?.revoked === undefined, "exchange: a 2xx without a cookie: 503 (an authority failure, not revoked), no token handed out, no Set-Cookie", x.status);
  for (const bad of [`${VALUE}; Domain=evil.example`, "sbr1..x", `sbr1.bay-7.${b64(43)}=`, `sbr1.bay-7.${b64(42)}`, `sbr1.Bay7.${b64(43)}`, `sbr1.${"b".repeat(41)}.${b64(43)}`, CODE, `sbr1.b é.${b64(43)}`]) {
    bay = () => Response.json({ ...exchanged, cookie: bad });
    x = await sb("exchange");
    ok(x.status === 503 && x.setCookie.length === 0, `exchange: a cookie from the bay not of §2's form (${bad.length} chars): 503, never set`, x.status);
  }
  bay = () => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } });
  x = await sb("exchange");
  ok(x.status === 503 && x.setCookie.length === 0, "exchange: a redirect from the bay: 503, not followed");
  bay = () => { throw new TypeError("network"); };
  x = await sb("exchange");
  ok(x.status === 503 && x.json?.code === "UNAVAILABLE" && x.json?.revoked === undefined, "exchange: no answer from the bay: 503 UNAVAILABLE, without revoked");
}
{
  // §6.4 (MUST A): a renew answer saying revoked: true clears the cookie; an exchange answer never does; nothing else does
  bay = () => Response.json(renewed);
  let x = await sb("renew", { cookie: C });
  ok(x.status === 200 && JSON.stringify(x.json) === JSON.stringify(renewed) && x.setCookie.length === 0, "renew: the bay's {token, exp, caps, sid, project_id}, no Set-Cookie", x.status);
  bay = () => Response.json({ ...renewed, cookie: VALUE, extra: 1 });
  x = await sb("renew", { cookie: C });
  ok(JSON.stringify(x.json) === JSON.stringify(renewed), "renew: nothing beyond those keys");
  for (const reason of ["ended", "weekly", "idle", "cocalc_session", "unshared", "moved", "evicted", "code_invalid", "unknown_bay"]) {
    bay = () => Response.json({ revoked: true, reason, error: "revoked", code: "SID_DEAD" }, { status: 401 });
    x = await sb("renew", { cookie: C });
    ok(x.status === 401 && x.json?.revoked === true && x.json?.reason === reason && x.json?.code === "REVOKED" && x.setCookie.join() === CLEAR, `renew: the bay's 401 {revoked: true, reason: ${reason}}: 401, Set-Cookie __Host-sbr=; ...; Max-Age=0 exactly`, x.setCookie);
    x = await sb("exchange", { cookie: C });
    ok(x.status === 401 && x.json?.revoked === true && x.json?.reason === reason && x.setCookie.length === 0, `exchange with a live cookie: the bay's 401 {revoked: true, reason: ${reason}}: 401, the cookie left intact (no Set-Cookie)`, x.setCookie);
  }
  // (SEC round 1, (3): only a DEFINITE answer ends a session, §1 MUST C: a 401 that isn't JSON saying revoked: true with
  // one of §8's reasons (a load balancer's, a WAF's, a bay's own odd one) is a 503, no revoked, the cookie kept)
  for (const [what, make] of [["a 401 {} ", () => Response.json({}, { status: 401 })], ["a 401 not JSON (an intermediary's page)", () => new Response("<html>401 Unauthorized</html>", { status: 401 })],
    ["a 401 JSON array", () => Response.json([{ revoked: true, reason: "ended" }], { status: 401 })], ["a 401 revoked without a reason", () => Response.json({ revoked: true }, { status: 401 })],
    ["a 401 revoked with an unknown reason", () => Response.json({ revoked: true, reason: "because" }, { status: 401 })], ["a 401 with a reason but revoked missing", () => Response.json({ reason: "ended" }, { status: 401 })],
    ["a 401 revoked: \"true\" (a string)", () => Response.json({ revoked: "true", reason: "ended" }, { status: 401 })], ["a 200 revoked with an unknown reason", () => Response.json({ revoked: true, reason: "x", token: TOKEN })]]) {
    for (const op of ["renew", "exchange", "signout"]) {
      bay = make;
      x = await sb(op, { cookie: C });
      const want = op === "signout" && /a 200/.test(what) ? 200 : 503;
      ok(x.status === want && x.json?.revoked === undefined && (want === 503 ? x.setCookie.length === 0 : true) && !x.text.includes(TOKEN), `${op}, ${what}: indefinite, ${want}${want === 503 ? ", no revoked, the cookie kept" : " (a sign-out's 2xx is terminal)"}`, [x.status, x.setCookie.length]);
    }
  }
  bay = () => Response.json({ revoked: true, token: TOKEN, reason: "ended" });
  x = await sb("renew", { cookie: C });
  ok(x.status === 401 && x.setCookie.join() === CLEAR && !x.text.includes(TOKEN), "renew: a 200 saying revoked: true: 401, Max-Age=0, no token", x.status);
  bay = () => Response.json({ revoked: true, token: TOKEN, reason: "ended" });
  x = await sb("exchange", { cookie: C });
  ok(x.status === 401 && x.setCookie.length === 0 && !x.text.includes(TOKEN), "exchange: a 200 saying revoked: true: 401, no token, the cookie neither set nor cleared", x.status);
  bay = () => Response.json({ revoked: true, error: "x", code: "ORIGIN_MISMATCH" }, { status: 403 });
  x = await sb("renew", { cookie: C });
  ok(x.status === 403 && x.json?.revoked === undefined && x.setCookie.length === 0, "a 403 saying revoked: true: only a 401 carries revoked, so 403 as it is, the cookie kept");
  for (const s of [500, 502, 504, 302]) {
    bay = () => new Response(JSON.stringify({ revoked: true, error: "x" }), { status: s, headers: s === 302 ? { location: "https://x.example/" } : {} });
    x = await sb("renew", { cookie: C });
    ok(x.status === 503 && x.json?.revoked === undefined && x.setCookie.length === 0, `renew: the bay's ${s}: 503 without revoked, the cookie kept`, x.status);
  }
  for (const [status, body] of [[403, { error: "x", code: "ORIGIN_MISMATCH" }], [403, { error: "x", code: "UNSHARED" }], [409, { error: "archived", code: "PROJECT_ARCHIVED" }], [503, { error: "off", code: "KILL_SWITCH" }], [429, { error: "slow", code: "RATE", retry_after_ms: 5000 }]]) {
    for (const op of ["renew", "exchange"]) {
      bay = () => Response.json(body, { status });
      x = await sb(op, { cookie: C });
      ok(x.status === status && JSON.stringify(x.json) === JSON.stringify(body) && x.setCookie.length === 0, `${op}: the bay's ${status} ${body.code} passed through, the cookie never cleared`, x.status);
    }
  }
  // (§6.2: the Worker's own answers for no cookie, a malformed one, or two)
  calls.length = 0;
  for (const cookie of [undefined, "other=1"]) {
    x = await sb("renew", { cookie });
    ok(x.status === 401 && x.json?.revoked === true && x.json?.reason === "no_cookie" && x.setCookie.length === 0, `renew with ${cookie ? "another cookie only" : "no cookie"}: 401 {revoked: true, reason: no_cookie}, nothing cleared`, x.status);
    x = await sb("signout", { cookie });
    ok(x.status === 200 && JSON.stringify(x.json) === '{"signed_out":true}' && x.setCookie.length === 0, `sign-out with ${cookie ? "another cookie only" : "no cookie"}: 200 {signed_out: true}, nothing to clear (no Set-Cookie)`, x.status);
  }
  for (const bad of ["__Host-sbr=", `__Host-sbr=${CODE}`, "__Host-sbr=sbr1.bay-7", `__Host-sbr=sbr1.BAY.${b64(43)}`, `__Host-sbr=${VALUE}x`, `${C}; __Host-sbr=sbr1.other.${b64(43)}`, `${C}; ${C}`]) {
    x = await sb("renew", { cookie: bad });
    ok(x.status === 401 && x.json?.revoked === true && x.json?.reason === "malformed_cookie" && x.setCookie.join() === CLEAR, `renew with ${bad.includes("; ") ? "two __Host-sbr" : "a malformed value"}: 401 {revoked: true, reason: malformed_cookie}, Max-Age=0`, x.status);
    x = await sb("signout", { cookie: bad });
    ok(x.status === 200 && JSON.stringify(x.json) === '{"signed_out":true}' && x.setCookie.join() === CLEAR, `sign-out with ${bad.includes("; ") ? "two __Host-sbr" : "a malformed value"}: 200 {signed_out: true}, Max-Age=0`, x.status);
  }
  ok(calls.length === 0, "…none forwarded");
  // (two overlapping renews on one cookie both succeed; each is forwarded, neither waits on the other)
  let n2 = 0;
  bay = async () => { const sid = `s${++n2}`; await new Promise((f) => setTimeout(f, 20)); return Response.json({ ...renewed, sid }); };
  const [a, b] = await Promise.all([sb("renew", { cookie: C }), sb("renew", { cookie: C })]);
  ok(a.status === 200 && b.status === 200 && new Set([a.json?.sid, b.json?.sid]).size === 2, "renew: two overlapping renews on one cookie both succeed (the page adopts the newer sid)");
  // (a cookie from p-<j> on p-<k>: the Worker forwards its own origin, and the bay's origin binding refuses)
  bay = (c) => (c.headers["x-sagebrush-origin"] === `https://p-${J}.sagebrushusercontent.com` ? Response.json(renewed) : Response.json({ error: "origin", code: "ORIGIN_MISMATCH" }, { status: 403 }));
  x = await sb("renew", { cookie: C, headers: { "X-Sagebrush-Origin": `https://p-${J}.sagebrushusercontent.com` } });
  ok(x.status === 403 && x.json?.code === "ORIGIN_MISMATCH" && x.setCookie.length === 0, "renew: p-<j>'s cookie on p-<k>: the bay sees p-<k>'s origin and refuses (403 ORIGIN_MISMATCH), the cookie kept", x.status);
}
{
  // sign-out (§6.4, §9): Max-Age=0 only on a terminal 200; every other answer keeps the cookie
  calls.length = 0;
  for (const [what, make, status, clears] of [["200", () => Response.json({ ok: true, cookie: VALUE }), 200, true], ["204", () => new Response(null, { status: 204 }), 200, true], ["200 saying revoked (an ended cookie, §9)", () => Response.json({ ok: true, revoked: true }), 200, true],
    ["401", () => Response.json({ revoked: true, reason: "ended" }, { status: 401 }), 401, false], ["403 ORIGIN_MISMATCH", () => Response.json({ error: "x", code: "ORIGIN_MISMATCH" }, { status: 403 }), 403, false],
    ["500", () => new Response("no", { status: 500 }), 503, false], ["302", () => new Response(null, { status: 302, headers: { location: "https://x.example/" } }), 503, false],
    ["no answer", () => { throw new TypeError("network"); }, 503, false], ["503", () => Response.json({ error: "off", code: "KILL_SWITCH" }, { status: 503 }), 503, false],
    ["429", () => Response.json({ retry_after_ms: 9 }, { status: 429 }), 429, false]]) {
    bay = make;
    const x = await sb("signout", { cookie: C });
    ok(x.status === status && x.setCookie.join() === (clears ? CLEAR : "") && !x.text.includes("sbr1.") && !x.text.includes("cookie"), `sign-out, the bay ${what}: ${status}, ${clears ? "Set-Cookie Max-Age=0" : "the cookie kept (no Set-Cookie)"}`, [x.status, x.setCookie.length]);
  }
  ok(calls.length === 10, "…each forwarded once");
  // (§9: the terminal 200 is {signed_out: true}, the ingress's unknown_bay among them; only its keys reach the page)
  for (const [what, b, want] of [["{signed_out: true}", { signed_out: true }, { signed_out: true }], ["unknown_bay", { signed_out: true, reason: "unknown_bay", cookie: VALUE, extra: 1 }, { signed_out: true, reason: "unknown_bay" }], ["an unknown cookie (§9: terminal, no inter-bay call)", { signed_out: true }, { signed_out: true }], ["an ended cookie", { signed_out: true }, { signed_out: true }], ["an empty 200", {}, { signed_out: true }]]) {
    bay = () => Response.json(b);
    const x = await sb("signout", { cookie: C });
    ok(x.status === 200 && JSON.stringify(x.json) === JSON.stringify(want) && x.setCookie.join() === CLEAR, `sign-out, the bay's 200 ${what}: ${JSON.stringify(want)}, Max-Age=0`, x.json);
  }
  for (const [what, opts, status] of [["no SB_PROXY_SECRET", { e: senv({ SB_PROXY_SECRET: undefined }) }, 503], ["no SB_RATE", { e: senv({ SB_RATE: undefined }) }, 503], ["a rate limit", { e: senv({ SB_RATE: { limit: async () => ({ success: false }) } }) }, 429]]) {
    const x = await sb("signout", { cookie: C, ...opts });
    ok(x.status === status && x.setCookie.length === 0, `sign-out refused by the Worker (${what}): ${status}, the cookie kept`, x.status);
  }
  const before = calls.length;
  const x = await sb("signout", { cookie: C, origin: `https://p-${J}.sagebrushusercontent.com` });
  ok(x.status === 403 && x.setCookie.length === 0 && calls.length === before, "sign-out from another origin: 403, nothing cleared, nothing forwarded");
}
{
  // the shared refusals, each on its own, nothing forwarded and no cookie set (§6.1, §11)
  calls.length = 0;
  bay = () => Response.json(exchanged);
  for (const op of ["exchange", "renew", "signout"]) {
    for (const [what, opts, status] of [
      ["a cross-origin POST (p-<j>)", { origin: `https://p-${J}.sagebrushusercontent.com` }, 403], ["an Origin of http:", { origin: `http://p-${K}.sagebrushusercontent.com` }, 403],
      ["an Origin with a trailing slash", { origin: ORIGIN + "/" }, 403], ["no Origin", { origin: null }, 403], ["Origin null", { origin: "null" }, 403],
      ["another site's Origin", { origin: "https://evil.example" }, 403], ["the .dev twin's Origin", { origin: `https://p-${K}.sagebrushusercontent.dev` }, 403],
      ["no X-Sagebrush", { x: null }, 403], ["X-Sagebrush: 0", { x: "0" }, 403], ["X-Sagebrush: true", { x: "true" }, 403],
      ["a GET", { method: "GET" }, 405], ["a PUT", { method: "PUT" }, 405], ["an OPTIONS", { method: "OPTIONS" }, 405],
    ]) {
      const x = await sb(op, { cookie: C, ...opts });
      ok(x.status === status && x.setCookie.length === 0 && x.headers.get("cache-control") === "no-store", `${op}, ${what}: ${status}`, [x.status, x.setCookie.length]);
    }
  }
  for (const [what, cookie] of [["two __Host-sbr cookies", `${C}; __Host-sbr=sbr1.other.${b64(43)}`], ["two identical __Host-sbr cookies", `${C}; ${C}`]]) {
    const x = await sb("exchange", { cookie });
    ok(x.status === 400 && x.setCookie.length === 0, `exchange, ${what}: 400, the cookie untouched`, x.status);
  }
  for (const path of ["/__sb/exchange/", "/__sb/Renew", "/__sb/other", "/__sb/", "/api/sagebrush/renew", "/__sb/renew/x"]) {
    const x = await call(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { Origin: ORIGIN, "X-Sagebrush": "1", Cookie: C }, body: "{}" }), senv());
    ok(x.status === 405, `POST ${path} (no such route): 405`, x.status);
  }
  const off = await sb("renew", { host: `https://p-${K}.sagebrushusercontent.com.evil.example`, origin: `https://p-${K}.sagebrushusercontent.com.evil.example`, cookie: C });
  ok(off.status === 404, "the routes on a host that isn't p-<k>: 404");
  ok(calls.length === 0, "none of these reached the bay", calls.length);
}
{
  // exchange's body: {code, verifier} of their forms, JSON, at most 1 KB; else 400, nothing forwarded (§6.2)
  calls.length = 0;
  const padded = { code: CODE, verifier: VERIFIER, pad: "" };
  padded.pad = "x".repeat(1025 - JSON.stringify(padded).length);
  for (const [what, body] of [["no body", ""], ["not JSON", "code=x"], ["an array", [CODE]], ["a string", JSON.stringify("x")], ["no code", { verifier: VERIFIER }], ["no verifier", { code: CODE }], ["an empty verifier", { code: CODE, verifier: "" }],
    ["a short verifier", { code: CODE, verifier: b64(42) }], ["a verifier with a dot", { code: CODE, verifier: b64(42) + "." }], ["a cookie value as the code", { code: VALUE, verifier: VERIFIER }],
    ["a code without its bay", { code: `sbc1..${b64(43)}`, verifier: VERIFIER }], ["a code with an upper-case bay", { code: `sbc1.Bay.${b64(43)}`, verifier: VERIFIER }], ["a bay id of 41", { code: `sbc1.${"b".repeat(41)}.${b64(43)}`, verifier: VERIFIER }],
    ["a code of 44", { code: `${CODE}A`, verifier: VERIFIER }], ["a numeric code", { code: 1, verifier: VERIFIER }], ["a body of 1025 bytes", padded],
    ["a body of 1025 bytes in fewer characters (é is two bytes)", { ...padded, pad: "é" + padded.pad.slice(2) }], ["bytes that aren't UTF-8", Buffer.from([0x7b, 0xff, 0x7d])]]) {
    const x = await sb("exchange", { body });
    ok(x.status === 400 && x.setCookie.length === 0, `exchange with ${what}: 400`, x.status);
  }
  padded.pad = padded.pad.slice(1);
  bay = () => Response.json(exchanged);
  ok((await sb("exchange", { body: padded })).status === 200 && calls.length === 1, "…and one of exactly 1 KB is taken");
  ok((await sb("exchange", { body: { code: `sbc1.${"b".repeat(40)}.${b64(43)}`, verifier: VERIFIER } })).status === 200 && calls.length === 2, "…a bay id of 40 too");
}
{
  // the secret, the bay's URL and the rate limit binding: missing or malformed, 503, nothing forwarded
  calls.length = 0;
  for (const [what, over] of [["no SB_PROXY_SECRET", { SB_PROXY_SECRET: undefined }], ["an empty SB_PROXY_SECRET", { SB_PROXY_SECRET: "" }], ["no SB_BAY_URL", { SB_BAY_URL: undefined }],
    ["SB_BAY_URL over http:", { SB_BAY_URL: "http://bay.example" }], ["SB_BAY_URL in upper case", { SB_BAY_URL: "https://Bay.example" }], ["SB_BAY_URL with a trailing dot", { SB_BAY_URL: "https://bay.example." }],
    ["SB_BAY_URL with a port", { SB_BAY_URL: "https://bay.example:8443" }], ["SB_BAY_URL with whitespace", { SB_BAY_URL: "https://bay.example " }], ["SB_BAY_URL an IDN", { SB_BAY_URL: "https://xn--by-via.example" }], ["SB_BAY_URL with a path", { SB_BAY_URL: "https://bay.example/x" }], ["SB_BAY_URL with a trailing slash", { SB_BAY_URL: "https://bay.example/" }], ["SB_BAY_URL with credentials", { SB_BAY_URL: "https://u:p@bay.example" }],
    ["no SB_RATE binding (fail closed)", { SB_RATE: undefined }], ["an SB_RATE without limit()", { SB_RATE: {} }]]) {
    for (const op of ["exchange", "renew"]) {
      const x = await sb(op, { cookie: C, e: senv(over) });
      ok(x.status === 503 && x.setCookie.length === 0, `${op} with ${what}: 503`, x.status);
    }
  }
  ok(calls.length === 0, "…none forwarded");
}
{
  // rate limits (§6.1): the binding asked per IP and per cookie hash, never the value; a refusal is 429, nothing forwarded
  calls.length = 0; rateKeys.length = 0;
  bay = () => Response.json(renewed);
  await sb("renew", { cookie: C, headers: { "CF-Connecting-IP": "192.0.2.7" } });
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(VALUE)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  ok(JSON.stringify(rateKeys) === JSON.stringify(["ip:192.0.2.7", `cookie:${digest}`]), "SB_RATE: asked per IP and per cookie, the cookie by its SHA-256, never its value", rateKeys.length);
  rateKeys.length = 0;
  await sb("exchange", { headers: { "CF-Connecting-IP": "192.0.2.8" } });
  ok(JSON.stringify(rateKeys) === JSON.stringify(["ip:192.0.2.8"]), "…an exchange without a cookie: per IP");
  for (const deny of ["ip:", "cookie:"]) {
    for (const op of ["renew", "exchange"]) {
      const x = await sb(op, { cookie: C, e: senv({ SB_RATE: { limit: async ({ key }) => ({ success: !key.startsWith(deny) }) } }) });
      ok(x.status === 429 && x.json?.code === "RATE_LIMITED" && x.setCookie.length === 0, `${op}, SB_RATE refusing the ${deny.slice(0, -1)}: 429, the cookie kept`, x.status);
    }
  }
  ok(calls.length === 2, "…nothing forwarded once limited", calls.length);
}

// ---- SEC round 1: (1) keys that are codes, cookie values or the secret; (4) a limiter that throws; (7) IPv6 by /64;
// the 429's retry_after_ms from the binding's period
{
  bay = () => Response.json({ ...exchanged, project: { id: PID, title: "t", [VALUE]: 1, [`x${SECRET}`]: 2, [CODE]: 3, kept: 4 } });
  let x = await sb("exchange");
  ok(x.status === 200 && JSON.stringify(x.json?.project) === JSON.stringify({ id: PID, title: "t", kept: 4 }) && !x.text.includes("sbr1.") && !x.text.includes(SECRET), "exchange: a key that is a cookie value, a code or holds the secret is dropped, at any depth", x.json?.project && Object.keys(x.json.project));
  bay = () => Response.json({ ...renewed, caps: ["run", { [VALUE]: true }, `${SECRET}`, { [`k${SECRET}k`]: 1, ok: 1 }] });
  x = await sb("renew", { cookie: C });
  ok(x.status === 200 && JSON.stringify(x.json?.caps) === JSON.stringify(["run", {}, { ok: 1 }]), "renew: the same inside caps", x.json?.caps);
  ok(leaks({ a: [{ [`sbr1.b.${b64(43)}`]: 1 }] }, SECRET) && leaks({ a: `..${SECRET}..` }, SECRET) && leaks({ [`sbc1.x`]: 1 }, "") && !leaks({ a: "fine" }, SECRET) && !leaks({ a: "fine" }, ""), "the backstop (leaks): a code, a cookie value or the secret anywhere in the answer, key or value; an empty secret matches nothing");
  for (const op of ["exchange", "renew", "signout"]) {
    const y = await sb(op, { cookie: C, e: senv({ SB_RATE: { limit: async () => { throw new Error("binding down"); } } }) });
    ok(y.status === 503 && y.json?.code === "UNAVAILABLE" && y.setCookie.length === 0, `${op}: a rate limiter that throws: the Worker's 503 UNAVAILABLE, the cookie kept`, y.status);
  }
  ok(JSON.stringify(["1.2.3.4", "2001:db8:1:2:3:4:5:6", "2001:db8:1:2::9", "2001:DB8:1:2:ffff::", "::1", "", " ", undefined].map(ipKey)) === JSON.stringify(["1.2.3.4", "2001:db8:1:2::/64", "2001:db8:1:2::/64", "2001:db8:1:2::/64", "0:0:0:0::/64", null, null, null]), "ipKey: IPv4 whole, IPv6 by its /64, none null");
  // (SEC final round, deferred (a): an IPv4-mapped IPv6 address is its IPv4 one, never a /64 shared by all of them)
  ok(JSON.stringify(["::ffff:198.51.100.7", "::FFFF:198.51.100.7", "0:0:0:0:0:ffff:198.51.100.7"].map(ipKey)) === JSON.stringify(["198.51.100.7", "198.51.100.7", "198.51.100.7"]), "ipKey: ::ffff:a.b.c.d is keyed as a.b.c.d");
  rateKeys.length = 0;
  await sb("exchange", { headers: { "CF-Connecting-IP": "::ffff:198.51.100.7" } });
  await sb("exchange", { headers: { "CF-Connecting-IP": "::ffff:198.51.100.8" } });
  ok(rateKeys.join() === "ip:198.51.100.7,ip:198.51.100.8", "…so two mapped addresses are two buckets", rateKeys);
  // (…and a request without CF-Connecting-IP: 400, nothing forwarded, nothing counted, the cookie untouched)
  calls.length = 0; rateKeys.length = 0;
  bay = () => Response.json(renewed);
  for (const op of ["exchange", "renew", "signout"]) {
    for (const ipv of [null, "", " "]) {
      const y = await sb(op, { cookie: C, headers: { "CF-Connecting-IP": ipv } });
      ok(y.status === 400 && y.json?.code === "BAD_REQUEST" && y.setCookie.length === 0, `${op} without CF-Connecting-IP (${JSON.stringify(ipv)}): 400, the cookie untouched`, y.status);
    }
  }
  ok(calls.length === 0 && rateKeys.length === 0, "…none forwarded, none counted");
  rateKeys.length = 0;
  await sb("exchange", { headers: { "CF-Connecting-IP": "2001:db8:aa:bb:1:2:3:4" } });
  await sb("exchange", { headers: { "CF-Connecting-IP": "2001:db8:aa:bb::77" } });
  ok(rateKeys.join() === "ip:2001:db8:aa:bb::/64,ip:2001:db8:aa:bb::/64", "two addresses of one IPv6 /64 count as one", rateKeys);
  for (const [period, want] of [["10", 10000], ["60", 60000], ["600", 60000], [undefined, 60000], ["x", 60000]]) {
    const y = await sb("renew", { cookie: C, e: senv({ SB_RATE_PERIOD: period, SB_RATE: { limit: async () => ({ success: false }) } }) });
    ok(y.status === 429 && y.json?.retry_after_ms === want, `the Worker's 429 with SB_RATE_PERIOD ${period}: retry_after_ms ${want}`, y.json);
  }
}
// ---- the app page's headers are the build's alone (D1r §1 D1.2 (5)): no variable or binding changes them at run time
{
  const policy = "default-src 'self'; connect-src 'self' https:; frame-ancestors 'none'";
  const assets = { fetch: async () => new Response("<!doctype html>", { headers: { "content-security-policy": policy } }) };
  for (const e of [{}, { SB_CONNECT_SRC: "'self' https://*.cocalc.ai wss://*.cocalc.ai" }, { SB_TARGET: "prod" }]) {
    const x = await call(new Request(`${ORIGIN}/`), { ...env, ASSETS: assets, ...e });
    ok(x.headers.get("content-security-policy") === policy, `the app page's policy exactly the build's, whatever the env (${Object.keys(e).join() || "none"})`);
  }
  ok(!/SB_CONNECT_SRC|content-security-policy/i.test(readFileSync(new URL("./worker.mjs", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")), "worker.mjs's code names no policy and no connect-src variable");
}
// ---- D1r §2 item 11: a sign-out with two __Host-sbr cookies: 200, the cookie cleared, no bay call
{
  calls.length = 0;
  bay = () => { throw new Error("the bay was called"); };
  const x = await sb("signout", { cookie: `${C}; __Host-sbr=sbr1.other.${b64(43)}` });
  ok(x.status === 200 && JSON.stringify(x.json) === '{"signed_out":true}' && x.setCookie.join() === CLEAR && calls.length === 0, "a sign-out with two __Host-sbr cookies: 200 {signed_out: true}, Set-Cookie Max-Age=0, no bay call (no inter-bay request)", [x.status, calls.length]);
}

// ---- TESTS lane: (1) clean()'s cookie-named key drop, with values that hold nothing secret (so only the key test can
// drop them); (2) the bay's 10 s timeout (AbortSignal.timeout): a bay that never answers is a 503, no revoked, no cookie
{
  bay = () => Response.json({ ...exchanged, project: { id: PID, title: "t", cookie: "x", Set_Cookie: "y" }, caps: [{ cookie_policy: "x", ok: 1 }, "run"], account: { name: "A", cookieJar: { a: 1 } } });
  let x = await sb("exchange");
  ok(x.status === 200 && JSON.stringify(x.json?.project) === JSON.stringify({ id: PID, title: "t" }) && JSON.stringify(x.json?.caps) === JSON.stringify([{ ok: 1 }, "run"]) && JSON.stringify(x.json?.account) === JSON.stringify({ name: "A" }), "exchange: keys naming a cookie dropped at any depth, though their values hold nothing secret", x.json && { project: x.json.project, caps: x.json.caps, account: x.json.account });
  bay = () => Response.json({ ...renewed, caps: [{ cookie_policy: "x", ok: 1 }, { nested: { COOKIE: "plain" } }, "run"] });
  x = await sb("renew", { cookie: C });
  ok(x.status === 200 && JSON.stringify(x.json?.caps) === JSON.stringify([{ ok: 1 }, { nested: {} }, "run"]), "renew: the same inside caps", x.json?.caps);
  const allKeys = (v) => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, y]) => [k, ...allKeys(y)]) : []);
  ok(!allKeys(x.json).some((k) => /cookie/i.test(k)), "…no key naming a cookie reaches the page");

  // (the timeout: AbortSignal.timeout stubbed to abort at once (as its 10 s would), the bay a stub that never answers
  //  but honours the signal; a guard fails the test, rather than hanging, if the Worker gave fetch no such signal)
  const realTimeout = AbortSignal.timeout, asked = [];
  AbortSignal.timeout = (ms) => { asked.push(ms); const c = new AbortController(); setTimeout(() => c.abort(new DOMException("timed out", "TimeoutError")), 5); return c.signal; };
  bay = (c) => new Promise((_, reject) => {
    const signal = c.init.signal;
    if (!signal) return; // (never answers)
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason));
  });
  try {
    for (const op of ["exchange", "renew", "signout"]) {
      const guard = new Promise((r) => setTimeout(() => r("hung"), 3000));
      const y = await Promise.race([sb(op, { cookie: C }), guard]);
      // (a hung call never takes the console spy off: taken off here, so the failure is seen)
      if (y === "hung" && inside > 0) { inside = 0; Object.assign(console, saved); }
      ok(y !== "hung" && y.status === 503 && y.json?.code === "UNAVAILABLE" && y.json?.revoked === undefined && y.setCookie.length === 0, `${op}: a bay that never answers: 503 after the timeout, no revoked, no Set-Cookie`, y === "hung" ? y : [y.status, y.setCookie.length]);
    }
    ok(asked.length === 3 && asked.every((ms) => ms === 10000), "…the bay call's signal is AbortSignal.timeout(10000)", asked);
  } finally { AbortSignal.timeout = realTimeout; }
}

// ---- nothing printed, ever; no answer body carrying a cookie
ok(printed.length === 0, "the Worker printed nothing at all (console spied on through every call)", printed.length);
ok(!/\bconsole\./.test(readFileSync(new URL("./worker.mjs", import.meta.url), "utf8")), "worker.mjs has no console call");
const keys = (v) => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : []);
ok(sbAnswers.length > 150 && sbAnswers.every((a) => !keys(a.json).some((k) => /cookie/i.test(k)) && !a.text.includes("sbr1.") && !a.text.includes("sbc1.") && !a.text.includes(SECRET) && !a.text.includes(VERIFIER)), "no session answer's body, on any path, has a cookie key (at any depth), a cookie value, a code, the verifier or the secret", sbAnswers.length);
ok(sbAnswers.every((a) => a.headers.get("cache-control") === "no-store"), "every session answer: Cache-Control: no-store");
ok(sbAnswers.every((a) => a.setCookie.length <= 1 && a.setCookie.every((s) => s === CLEAR || s === SET(VALUE))), "every Set-Cookie is exactly the set line or the clear line, one at most");
ok(sbAnswers.every((a) => a.op !== "exchange" || a.setCookie.every((s) => s !== CLEAR)), "MUST A: no exchange answer, on any path, ever cleared the cookie");
ok(sbAnswers.every((a) => a.op !== "renew" || a.json?.revoked !== true || a.setCookie.join() === (a.json.reason === "no_cookie" ? "" : CLEAR)), "every renew answer carrying revoked: true cleared the cookie (but no_cookie, with none to clear)");
ok(sbAnswers.every((a) => a.op !== "renew" || a.json?.revoked === true || a.setCookie.length === 0), "…and no other renew answer touched it");
ok(sbAnswers.every((a) => a.op !== "signout" || a.setCookie.join() === (a.status === 200 && /__Host-sbr=/.test(a.sent ?? "") ? CLEAR : "")), "every sign-out answer: Max-Age=0 exactly when it is a 200 and a __Host-sbr was sent, never otherwise");
ok(sbAnswers.every((a) => a.status !== 401 || (a.json?.revoked === true && a.json.code === "REVOKED" && typeof a.json.reason === "string" && typeof a.json.error === "string" && JSON.stringify(Object.keys(a.json).sort()) === JSON.stringify(["code", "error", "reason", "revoked"]))), "every 401 is exactly {error, code: REVOKED, reason, revoked: true}");
ok(sbAnswers.every((a) => a.json?.revoked !== true || a.status === 401), "revoked: true only ever on a 401");

// ---- SEC (4), on the built entry (web/dist-cocalc): the app page's script-src, its inline scripts' hashes recomputed
// from the built HTML (every one listed; no hash listed but theirs and the output shell's, web/dist-output-shell),
// object-src, base-uri and form-action, frame-ancestors 'none', Referrer-Policy no-referrer; and no service worker
function builtPageProblems(dist, shell) {
  const html = readFileSync(join(dist, "index.html"), "utf8"), headers = readFileSync(join(dist, "_headers"), "utf8");
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter((m) => !/\bsrc\s*=/i.test(m[1]) && ["", "module", "text/javascript", "application/javascript"].includes((/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1] ?? "").toLowerCase()))
    .map((m) => `'sha256-${createHash("sha256").update(m[2]).digest("base64")}'`);
  const rules = {};
  let rule = null;
  for (const line of headers.split("\n")) {
    if (line.startsWith("#") || !line.trim()) continue;
    if (!/^\s/.test(line)) { rule = line.trim(); rules[rule] ??= []; } else if (rule) rules[rule].push(line.trim());
  }
  const p = [];
  for (const path of ["/", "/index.html"]) {
    const hs = rules[path] ?? [];
    const csp = hs.filter((h) => /^content-security-policy:/i.test(h));
    if (csp.length !== 1) { p.push(`${path}: ${csp.length} policies`); continue; }
    const dirs = Object.fromEntries(csp[0].replace(/^[^:]*:\s*/, "").split(";").map((d) => d.trim().split(/\s+/)).map(([n, ...v]) => [n.toLowerCase(), v]));
    const script = dirs["script-src"] ?? [];
    if (!script.includes("'self'") || !script.every((x) => /^(?:'self'|'wasm-unsafe-eval'|'sha256-[A-Za-z0-9+/]{43}=')$/.test(x))) p.push(`${path}: script-src ${script.filter((x) => !x.startsWith("'sha256-")).join(" ")}`);
    for (const h of inline) if (!script.includes(h)) p.push(`${path}: an inline script without its hash ${h}`);
    for (const h of script) if (h.startsWith("'sha256-") && !inline.includes(h) && !shell.includes(h)) p.push(`${path}: a hash no inline script has ${h}`);
    const is = (d, ...v) => v.includes((dirs[d] ?? []).join(" ")) || p.push(`${path}: ${d} ${(dirs[d] ?? ["(none)"]).join(" ")}`);
    is("object-src", "'none'"); is("base-uri", "'none'"); is("frame-ancestors", "'none'"); is("form-action", "'self'", "'none'"); is("worker-src", "'self' blob:");
    if (hs.filter((h) => /^referrer-policy:/i.test(h)).join() !== "Referrer-Policy: no-referrer") p.push(`${path}: Referrer-Policy`);
  }
  if (existsSync(join(dist, "sw.js")) || /service-worker-allowed/i.test(headers)) p.push("a service worker");
  return p;
}
// (the output shell's listed hashes, D1r §1 D1.1's single exception as amended by D1r-a: each a runnable inline script
// of the shell's built HTML, or the built output-shell-math.js of the same build, or a problem; no list, no exception)
function shellHashes(dir, math) {
  const list = join(dir, "shell-script-hash");
  if (!existsSync(list)) return { shell: [], p: [] };
  const shell = readFileSync(list, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  const html = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? html(join(d, e.name)) : e.name.endsWith(".html") ? [join(d, e.name)] : []));
  const inline = new Set(html(dir).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter((m) => !/\bsrc\s*=/i.test(m[1]) && ["", "module", "text/javascript", "application/javascript"].includes((/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1] ?? "").toLowerCase()))
    .map((m) => `'sha256-${createHash("sha256").update(m[2]).digest("base64")}'`)));
  if (math && existsSync(math)) inline.add(`'sha256-${createHash("sha256").update(readFileSync(math)).digest("base64")}'`);
  return { shell, p: shell.filter((h) => !inline.has(h)).map((h) => `the output shell's listed ${h} is neither an inline script of its built HTML nor the built output-shell-math.js`) };
}
function builtPage(dist) {
  const { shell, p: sp } = shellHashes(join(dist, "..", "dist-output-shell"), join(dist, "output-shell-math.js"));
  const p = [...sp, ...builtPageProblems(dist, shell)];
  // (D1r-a: the entry's output-shell-math.js byte-identical to the pinned katex's dist/katex.min.js)
  const katexMin = join(dist, "..", "..", "node_modules", "katex", "dist", "katex.min.js"), mathJs = join(dist, "output-shell-math.js");
  if (existsSync(mathJs) && !(existsSync(katexMin) && readFileSync(mathJs).equals(readFileSync(katexMin)))) p.push("output-shell-math.js isn't byte-identical to node_modules/katex/dist/katex.min.js");
  // (the variant: PROD's exact connect-src unless this build was told dev, D1r §1 D1.2 (5))
  if (process.env.SB_ENTRY_TARGET !== "dev") p.push(...connectProblems(readFileSync(join(dist, "_headers"), "utf8"), "prod", PROD_CONNECT_PATTERNS, readdirSync(dist, { recursive: true }).map(String).filter((f) => f.endsWith(".html")).map((f) => f.split("\\").join("/"))));
  ok(p.length === 0, `built web/dist-cocalc: the app page's inline scripts' hashes, recomputed from the built HTML, exactly its script-src (with the output shell's ${shell.length}); script-src only 'self', 'wasm-unsafe-eval' and hashes; object-src, base-uri, frame-ancestors 'none'; form-action 'self' or 'none'; worker-src 'self' blob:; no Referer; no service worker`, p.slice(0, 5));
}
{
  // (the check itself, on a small built page)
  const sha = (t) => `'sha256-${createHash("sha256").update(t).digest("base64")}'`;
  const tmp = mkdtempSync(join(tmpdir(), "entry-page-"));
  const write = (html, script, extra = "") => {
    writeFileSync(join(tmp, "index.html"), html);
    const csp = `default-src 'self'; script-src ${script}; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
    writeFileSync(join(tmp, "_headers"), ["/", `  Content-Security-Policy: ${csp}`, "  Referrer-Policy: no-referrer", "/index.html", `  Content-Security-Policy: ${csp}`, "  Referrer-Policy: no-referrer", extra].join("\n"));
  };
  const page = '<head><script>a()</script><script src="/x.js"></script><script type="application/json">{}</script></head>';
  try {
    write(page, `'self' 'wasm-unsafe-eval' ${sha("a()")} ${sha("shell()")}`);
    ok(builtPageProblems(tmp, [sha("shell()")]).length === 0, "the built-page check: a page whose inline scripts match its policy passes");
    for (const [what, html, script, shell, extra] of [
      ["an inline script without its hash", page.replace("</head>", "<script>b()</script></head>"), `'self' ${sha("a()")}`, []],
      ["a hash no inline script (nor the shell) has", page, `'self' ${sha("a()")} ${sha("shell()")}`, []],
      ["'unsafe-inline'", page, `'self' 'unsafe-inline' ${sha("a()")}`, []], ["'unsafe-eval'", page, `'self' 'unsafe-eval' ${sha("a()")}`, []],
      ["data:", page, `'self' data: ${sha("a()")}`, []], ["blob:", page, `'self' blob: ${sha("a()")}`, []], ["another site", page, `'self' https://cdn.example ${sha("a()")}`, []],
      ["a Service-Worker-Allowed", page, `'self' ${sha("a()")}`, [], "/sw.js\n  Service-Worker-Allowed: /"],
    ]) {
      write(html, script, extra);
      ok(builtPageProblems(tmp, shell).length > 0, `the built-page check refuses ${what}`);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  const sd = mkdtempSync(join(tmpdir(), "entry-shell-"));
  try {
    ok(shellHashes(sd).shell.length === 0 && shellHashes(sd).p.length === 0, "the shell's exception: none without its list");
    mkdirSync(join(sd, "production"));
    writeFileSync(join(sd, "production", "index.html"), "<body><script>shell()</script></body>");
    writeFileSync(join(sd, "shell-script-hash"), `${sha("shell()")}\n`);
    ok(shellHashes(sd).p.length === 0, "…a listed hash that is the shell's inline script: the exception");
    writeFileSync(join(sd, "shell-script-hash"), `${sha("shell()")}\n${sha("other()")}\n`);
    ok(shellHashes(sd).p.length === 1, "…one that is no inline script of the shell's HTML: a problem");
    writeFileSync(join(sd, "output-shell-math.js"), "other()");
    ok(shellHashes(sd, join(sd, "output-shell-math.js")).p.length === 0, "…unless it is the built output-shell-math.js (D1r-a)");
    writeFileSync(join(sd, "output-shell-math.js"), "other();");
    ok(shellHashes(sd, join(sd, "output-shell-math.js")).p.length === 1, "…and a byte changed in that file: a problem again");
  } finally { rmSync(sd, { recursive: true, force: true }); }
}

// ---- SEC (3): no secret-shaped value in the Worker's source, its config or the built assets
// (a value assigned to a secret-ish name that is long and high-entropy; the proxy secret's name with any literal; a
// renewal cookie or open code of its full form; the proxy header's name, which no served file has any use for)
const entropy = (s) => { const f = {}; for (const ch of s) f[ch] = (f[ch] ?? 0) + 1; return Object.values(f).reduce((h, c) => h - (c / s.length) * Math.log2(c / s.length), 0); };
function secretShaped(text) {
  const found = [];
  if (/SB_PROXY_SECRET["'`]?\s*[:=]\s*["'`][^"'`\s]+/.test(text)) found.push("SB_PROXY_SECRET given a literal");
  for (const m of text.matchAll(/(?:secret|passw(?:or)?d|private[_-]?key|api[_-]?key|proxy[_-]?(?:key|token))[\w-]*["'`]?\s*[:=]\s*["'`]([A-Za-z0-9+/_=.-]{32,})["'`]/gi)) if (entropy(m[1]) >= 3.5) found.push(`a ${m[1].length}-character high-entropy value given to ${m[0].split(/[:=]/)[0].trim()}`);
  if (/\bsb[rc]1\.[a-z0-9-]{1,40}\.[A-Za-z0-9_-]{43}/.test(text)) found.push("a renewal cookie or open code");
  if (/x-sagebrush-proxy/i.test(text)) found.push("the proxy header's name");
  return found;
}
{
  const here = fileURLToPath(new URL(".", import.meta.url));
  const src = readFileSync(join(here, "worker.mjs"), "utf8");
  ok(secretShaped(src).filter((f) => f !== "the proxy header's name").length === 0, "worker.mjs: no secret-shaped value (only the proxy header's name, which it sends)", secretShaped(src));
  const wr = readFileSync(join(here, "wrangler.jsonc"), "utf8");
  ok(!/SB_PROXY_SECRET"\s*:/.test(wr) && secretShaped(wr).length === 0, "wrangler.jsonc: no SB_PROXY_SECRET key, no secret-shaped value", secretShaped(wr));
  // (the scan itself finds what it is for)
  const planted = [`const SB_PROXY_SECRET = "x";`, `secret: "${SECRET}"`, `{"proxySecret":"q8Zr2LmN0vX7pW3kT9yB4cH6jD1sF5gA"}`, `fetch(u, {headers: {"X-Sagebrush-Proxy": k}})`, `c="${VALUE}"`, `"${CODE}"`];
  ok(planted.every((p) => secretShaped(p).length === 1), "the scan finds a planted secret of each kind", planted.map((p) => secretShaped(p).length));
  ok(secretShaped(`const sha256 = "${"ab12".repeat(16)}"; token: "${TOKEN}"; label: "${SECRET}"`).length === 0, "…and not a digest, a token field or a long label");
  // (the built assets: web/dist-cocalc. cloud-entry.yml's build job runs this right after building them, so there
  // they must be here; elsewhere the scan runs when they are)
  const dist = join(here, "..", "dist-cocalc");
  const files = (d) => readdirSync(d).flatMap((e) => (statSync(join(d, e)).isDirectory() ? files(join(d, e)) : [join(d, e)]));
  const scan = (d) => files(d).filter((f) => !/\.(?:wasm|png|woff2|bin|tzif)$/.test(f)).flatMap((f) => secretShaped(readFileSync(f, "utf8")).map((x) => `${f.slice(d.length + 1)}: ${x}`));
  const tmp = mkdtempSync(join(tmpdir(), "entry-scan-"));
  try {
    mkdirSync(join(tmp, "a"));
    writeFileSync(join(tmp, "index.html"), "<head>");
    writeFileSync(join(tmp, "a", "app.js"), `const x={apiKey:"q8Zr2LmN0vX7pW3kT9yB4cH6jD1sF5gA"}`);
    ok(scan(tmp).join() === "a/app.js: a 32-character high-entropy value given to apiKey", "the assets scan names a planted file", scan(tmp));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  if (existsSync(join(dist, "index.html"))) {
    const found = scan(dist);
    ok(found.length === 0, `web/dist-cocalc (${files(dist).length} files): no secret-shaped value`, found.slice(0, 5));
    builtPage(dist);
  } else {
    ok(process.env.GITHUB_WORKFLOW !== "cloud-entry", "web/dist-cocalc isn't built: its scan skipped (never in cloud-entry, which builds it first)");
    console.log("note: no web/dist-cocalc (bun web/cocalc-entry.mts): the built assets aren't scanned here");
  }
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
