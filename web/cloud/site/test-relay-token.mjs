// ci: web-sync.11 order=40 runner=bun
// POST /api/relay/token (web/cloud/site/src/relay-token.ts): who gets a token for the DEV network relay, and that its tokens
// are exactly what the relay accepts. The relay's check is written out here as the relay does it
// (account.expiry.signature; expiry at most 15 minutes ahead; HMAC-SHA256 over "account.expiry"), so a drift on either
// side fails here. The session comes from a stub (core's sessionOf is Miniflare's and D1's, covered by sharing's
// tests), and the verified email from a stub too (one row checks the D1 read); the static part checks that only the DEV entry (src/dev.ts) has the route, and that production's never imports it.
//   bun web/cloud/site/test-relay-token.mjs
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { handleRelayAccounts, handleRelayToken, inDomain, TTL_S } from "./src/relay-token.ts";
import { assetKey, ticket } from "../linux/src/ticket.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined && !c ? "  " + JSON.stringify(detail).slice(0, 200) : "")); if (!c) failures++; };

const SITE = "https://dev.sagebrush.test";
const ALICE = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a", BOB = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
const KEY = randomBytes(32);
// (example addresses only; the domain under test is example.com, as DEV's config names its own)
const env = { RELAY_HMAC: KEY.toString("base64"), RELAY_EMAIL_DOMAIN: " Example.COM " };
const NOW = 1795000000;
const as = (who, email = "someone@example.com") => ({ sessionOf: async () => (who ? { id: who, session: "s-" + who } : null), emailOf: async () => email, nowS: () => NOW });
const req = (init = {}, path = "/api/relay/token") => new Request(SITE + path, { method: "POST", headers: { origin: SITE, "sec-fetch-site": "same-origin" }, ...init });

// (the relay's own check: relay-node/server.mjs accountOf)
function relayAccepts(token, key, nowMs, relay = "") {
  const m = /^([A-Za-z0-9_-]{1,64})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!m) return null;
  const exp = Number(m[2]) * 1000;
  if (exp < nowMs || exp > nowMs + 15 * 60 * 1000 + 5000) return null;
  const want = createHmac("sha256", key).update(`${relay && relay + "\n"}${m[1]}.${m[2]}`).digest(), got = Buffer.from(m[3], "base64url");
  return got.length === want.length && timingSafeEqual(got, want) ? m[1] : null;
}

// ---- the route exists only where it's configured
ok((await handleRelayToken(req({}, "/api/other"), env, undefined, as(ALICE))) === null, "another path: not this route (null)");
ok((await handleRelayToken(req(), { ...env, RELAY_HMAC: undefined }, undefined, as(ALICE))) === null, "RELAY_HMAC unset: no route (null, the site's 404)");
ok((await handleRelayToken(req(), { ...env, RELAY_EMAIL_DOMAIN: undefined }, undefined, as(ALICE))) === null, "RELAY_EMAIL_DOMAIN unset: no route (null)");

// ---- refusals: method and origin (exact Origin required; Sec-Fetch-Site, where sent, must be same-origin)
let r = await handleRelayToken(req({ method: "PUT" }), env, undefined, as(ALICE));
ok(r?.status === 405 && r.headers.get("allow") === "POST", "PUT: 405");
// (GET: whether this account may, for the site's own page, which sends no Origin with it; never a token)
const may = async (headers, deps = as(ALICE), e = env) => { const x = await handleRelayToken(req({ method: "GET", headers }), e, undefined, deps); return x.status === 200 ? `${await x.text()} ${x.headers.get("cache-control")} ${[...x.headers.keys()].some((k) => k.startsWith("access-control-"))}` : x.status; };
const YES = `{"may":true} no-store false`, NO = `{"may":false} no-store false`;
ok(await may({ "sec-fetch-site": "same-origin" }) === YES && await may({ origin: SITE }) === YES, "GET from this site: {may: true} for an account that would get a token, and no token");
ok(await may({}, as(null)) === NO && await may({}, as(ALICE, null)) === NO && await may({}, as("proto")) === NO, "  ...{may: false} not signed in, with no verified address, or for the relay's own test account");
ok(await may({}, as(ALICE), { ...env, RELAY_EMAIL_DOMAIN: "not a domain" }) === 503, "  ...and with a malformed setting an error, which is no answer about the account");
for (const h of [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "none" }]) ok(await may(h) === 403, `GET with ${JSON.stringify(h)}: 403`);
ok(await may({ origin: "https://evil.example" }) === 405, "GET with another site's Origin: not answered");
r = await handleRelayToken(req({ headers: { "sec-fetch-site": "same-origin" } }), env, undefined, as(ALICE));
ok(r?.status === 403, "no Origin: 403");
r = await handleRelayToken(req({ headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } }), env, undefined, as(ALICE));
ok(r?.status === 403, "another site's Origin: 403");
r = await handleRelayToken(req({ headers: { origin: SITE + ".evil.example", "sec-fetch-site": "same-origin" } }), env, undefined, as(ALICE));
ok(r?.status === 403, "an Origin that only starts with ours: 403");
for (const site of ["cross-site", "same-site", "none"]) {
  r = await handleRelayToken(req({ headers: { origin: SITE, "sec-fetch-site": site } }), env, undefined, as(ALICE));
  ok(r?.status === 403, `Sec-Fetch-Site ${site} (with our exact Origin): 403`, r?.status);
}
r = await handleRelayToken(req({ headers: { origin: SITE } }), env, undefined, as(ALICE));
ok(r?.status === 200, "no Sec-Fetch-Site (an older browser), with our exact Origin: 200", r?.status);
r = await handleRelayToken(req(), env, undefined, as(null));
ok(r?.status === 401, "not signed in: 401");

// ---- refusals: the email rule (a verified address at exactly the domain; the part after the last @)
for (const [email, what] of [
  [null, "no verified email (unverified at WorkOS, or a DEV test sign-in)"],
  ["someone@example.org", "another domain"],
  ["someone@evil-example.com", "a look-alike: evil-example.com"],
  ["someone@example.com.evil", "a look-alike: example.com.evil"],
  ["someone@sub.example.com", "a subdomain"],
  ["someone@example.com@evil.test", "two @s, the last one elsewhere"],
  ["someone@else@example.com", "two @s, the last one at the domain"],
  ["example.com", "no @ at all"],
  ["@example.com", "nothing before the @"],
]) {
  r = await handleRelayToken(req(), env, undefined, as(ALICE, email));
  ok(r?.status === 403, `${what}: 403`, r?.status);
}
r = await handleRelayToken(req(), { ...env, RELAY_EMAIL_DOMAIN: "not a domain" }, undefined, as(ALICE));
ok(r?.status === 503, "a malformed RELAY_EMAIL_DOMAIN: 503 (misconfigured)", r?.status);
r = await handleRelayToken(req(), { ...env, RELAY_HMAC: Buffer.alloc(16).toString("base64") }, undefined, as(ALICE));
ok(r?.status === 503, "a key shorter than 32 bytes: 503 (misconfigured), never a weak token");
ok(r.headers.get("cache-control") === "no-store", "refusals are never cached");

// ---- a token, for a verified address at the domain
r = await handleRelayToken(req(), env, undefined, as(ALICE));
const body = r?.status === 200 ? await r.json() : null;
ok(r?.status === 200 && r.headers.get("cache-control") === "no-store", "a verified address at the domain: 200, not cached");
ok(body && body.expires === NOW + TTL_S && TTL_S === 600, "the token lives 10 minutes", body && { expires: body.expires });
ok(body && body.relay === "wss://relay-dev.sagebrush.cloud/", "the answer names the relay");
ok(body && relayAccepts(body.token, KEY, NOW * 1000) === ALICE, "the relay accepts it, for that account");
ok(body && relayAccepts(body.token, KEY, (NOW + TTL_S + 1) * 1000) === null, "the relay refuses it once expired");
ok(body && relayAccepts(body.token, randomBytes(32), NOW * 1000) === null, "a token signed with another key is refused");
ok(body && relayAccepts(body.token.replace(ALICE, BOB), KEY, NOW * 1000) === null, "a token with another account put in is refused");
r = await handleRelayToken(req(), env, undefined, as(BOB, "Someone.Else@EXAMPLE.COM"));
const upper = r?.status === 200 ? await r.json() : null;
ok(upper && relayAccepts(upper.token, KEY, NOW * 1000) === BOB, "upper case in the address and the setting: accepted, a token for that account", r?.status);
ok(inDomain(" someone@EXAMPLE.com ", "example.com") && !inDomain("someone@example.com.", "example.com"), "inDomain: case and spaces don't matter; a trailing dot does");

// ---- a yes only where a token can be had: with a setting malformed that only a token needs, GET is an error too
for (const [what, e] of [["a relay key that isn't base64", { ...env, RELAY_HMAC: "!" }], ["a short relay key", { ...env, RELAY_HMAC: Buffer.alloc(16).toString("base64") }],
  ["a malformed Linux asset key", { ...env, LINUX_ORIGIN: "https://linux.example.com", LINUX_ASSET_HMAC: "!" }], ["no Linux asset key where there's a Linux origin", { ...env, LINUX_ORIGIN: "https://linux.example.com" }]])
  ok(await may({}, as(ALICE), e) === 503 && await may({}, as(BOB, null), e) === 503, `GET with ${what}: 503, as its POST, for whoever asks`, await may({}, as(ALICE), e));
ok(await may({}, as(ALICE), { ...env, LINUX_ORIGIN: "https://linux.example.com", LINUX_ASSET_HMAC: KEY.toString("base64") }) === YES, "  ...and with all of them right: yes");

// ---- the email comes from core's D1: the session's own WorkOS identity
const seen = [];
const db = (email) => ({ prepare: (sql) => ({ bind: (...v) => ({ first: async () => { seen.push({ sql, v }); return email === undefined ? null : { email }; } }) }) });
const real = (who) => ({ sessionOf: async () => (who ? { id: who, session: "hash-of-" + who } : null), nowS: () => NOW });
r = await handleRelayToken(req(), { ...env, SHARE_DB: db("someone@example.com") }, undefined, real(ALICE));
ok(r?.status === 200, "core's D1 row with a verified address at the domain: 200", r?.status);
const q = seen[0];
ok(q && /JOIN identities i ON i.identity_id = s.identity_id AND i.account_id = s.account_id/.test(q.sql) && /s.token_hash = \?1 AND s.account_id = \?2 AND s.kind = 'workos'/.test(q.sql) && q.v[0] === "hash-of-" + ALICE && q.v[1] === ALICE, "the D1 read is the session's own WorkOS identity (by token hash and account)", q);
r = await handleRelayToken(req(), { ...env, SHARE_DB: db(null) }, undefined, real(ALICE));
ok(r?.status === 403, "core's D1 row with no email (unverified): 403", r?.status);
r = await handleRelayToken(req(), { ...env, SHARE_DB: db(undefined) }, undefined, real(ALICE));
ok(r?.status === 403, "no WorkOS identity row for the session: 403", r?.status);
r = await handleRelayToken(req(), env, undefined, real(ALICE));
ok(r?.status === 403, "no D1 at all: 403", r?.status);

// ---- Only the exact Linux origin can read a credentialed response or get a pass.
const LINUX = "https://linux-dev.sagebrush.space", ASSET_KEY = randomBytes(32);
const dev = { ...env, LINUX_ORIGIN: LINUX, LINUX_ASSET_HMAC: ASSET_KEY.toString("base64") };
const cross = (origin, method = "POST", e = dev, deps = as(ALICE), site = "same-site") =>
  handleRelayToken(req({ method, headers: { ...(origin == null ? {} : { origin }), "sec-fetch-site": site } }), e, undefined, deps);
const cors = (r) => r.headers.get("access-control-allow-origin") === LINUX && r.headers.get("access-control-allow-credentials") === "true" && r.headers.get("vary") === "Origin";
const none = (r) => ![...r.headers.keys()].some((k) => k.startsWith("access-control-"));
for (const method of ["POST", "OPTIONS"]) {
  for (const origin of [LINUX + ".evil.tld", LINUX.replace("https:", "http:"), LINUX.replace("//", "//evil."), "null", null, "x" + LINUX, LINUX + "/", LINUX + ":443"]) {
    r = await cross(origin, method);
    ok(r.status === 403 && none(r), `${method}, ${origin ?? "missing Origin"}: refused without CORS`);
  }
  r = await cross(LINUX, method, env);
  ok(r.status === 403 && none(r), `${method} without LINUX_ORIGIN: no CORS`);
}
r = await cross(SITE, "OPTIONS");
ok(r.status === 403 && none(r), "own origin: no preflight");
r = await handleRelayToken(req(), dev, undefined, as(ALICE));
ok(r.status === 200 && none(r) && !("pass" in await r.json()), "own origin: unchanged, no CORS and no pass");
r = await cross(LINUX, "OPTIONS", dev, as(null));
ok(r.status === 204 && cors(r) && !r.body && r.headers.get("access-control-allow-methods") === "POST" &&
  r.headers.get("access-control-allow-headers") === "content-type" && r.headers.get("access-control-max-age") === "600", "Linux preflight: exact credentialed POST, no session needed");
for (const [deps, status] of [[as(null), 401], [as(ALICE, null), 403], [as("proto"), 403]]) {
  r = await cross(LINUX, "POST", dev, deps);
  ok(r.status === status && cors(r) && !r.body, `Linux sees the gate's ${status}`);
}
r = await cross(LINUX, "POST", dev, as(ALICE), "cross-site");
ok(r.status === 403 && cors(r), "Linux with cross-site fetch metadata: 403");
for (const secret of [undefined, "!", randomBytes(31).toString("base64")]) {
  const e = { ...dev, LINUX_ASSET_HMAC: secret };
  r = await cross(LINUX, "POST", e);
  ok(r.status === 503 && cors(r) && !r.body, "missing or malformed asset key: Linux gets 503");
  r = await handleRelayToken(req(), e, undefined, as(ALICE));
  ok(r.status === 200 && none(r) && !("pass" in await r.json()), "the site's own relay token needs no asset key");
}
r = await cross(LINUX);
ok(r.status === 200 && cors(r) && r.headers.get("cache-control") === "no-store", "Linux POST: exact credentialed origin and Vary");
const t = await r.json();
const sig = createHmac("sha256", ASSET_KEY).update(`linux-pass-v1|${ALICE}|${NOW + 600}`).digest("base64url");
ok(t.expires === NOW + 600 && t.pass === `${ALICE}.${t.expires}.${sig}`, "pass: separate key, versioned context, same expiry");
ok(t.token === body.token && relayAccepts(t.token, KEY, NOW * 1000) === ALICE && !relayAccepts(t.pass, KEY, NOW * 1000), "the relay accepts the unchanged token alone");

// Follow a real response through the Linux Worker. Only the site knows the relay key.
{
  const { default: worker } = await import("../linux/src/dev.ts");
  const { DEPLOYMENTS: { dev: deployed } } = await import("../linux/deployments.ts");
  const token = await cross(LINUX, "POST", dev, { ...as(ALICE), nowS: () => Math.floor(Date.now() / 1000) });
  const { pass } = await token.json();
  const session = await worker.fetch(new Request(LINUX + "/linux/session", {
    method: "POST", headers: { origin: LINUX, "content-type": "application/json" }, body: JSON.stringify({ pass }),
  }), { LINUX_ASSET_HMAC: dev.LINUX_ASSET_HMAC, APP_ORIGIN: deployed.app, RELAY_ORIGIN: deployed.relay });
  const cookie = session.headers.get("set-cookie")?.split(";")[0].split("=")[1];
  ok(session.status === 204 && cookie && cookie !== pass && !relayAccepts(cookie, KEY, Date.now()), "site pass exchanges for a Linux cookie that the relay refuses");
}

// ---- production's rule: a list of accounts, off until every setting is there
{
  const WSS = "wss://relay.example.com", calls = [];
  const on = { RELAY_HMAC: KEY.toString("base64"), RELAY_URL: WSS, RELAY_ACCOUNTS: ` ${ALICE} , ${BOB}`, RELAY_LIMIT: { limit: async (o) => { calls.push(o.key); return { success: true }; } } };
  const CAROL = "0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c";
  const watched = (who) => { const d = as(who); d.looked = 0; const f = d.sessionOf; d.sessionOf = async () => { d.looked++; return f(); }; return d; };
  const p = (method, e = on, deps = as(ALICE), headers = {}) => handleRelayAccounts(req({ method, headers: { ...(method === "GET" ? {} : { origin: SITE }), "sec-fetch-site": "same-origin", ...headers } }), e, undefined, deps);
  const json = async (x) => (x.status === 200 ? x.json() : x.status);
  ok((await handleRelayAccounts(req({}, "/api/other"), on, undefined, as(ALICE))) === null, "production: another path isn't this route");
  for (const [what, e] of Object.entries({
    "nothing bound": {}, "no account listed (the off switch)": { ...on, RELAY_ACCOUNTS: "" }, "only commas listed": { ...on, RELAY_ACCOUNTS: " , ," }, "a star listed": { ...on, RELAY_ACCOUNTS: "*" },
    "no key": { ...on, RELAY_HMAC: undefined }, "a short key": { ...on, RELAY_HMAC: Buffer.alloc(16).toString("base64") }, "a key that isn't base64": { ...on, RELAY_HMAC: "!" },
    "no URL": { ...on, RELAY_URL: undefined }, "a ws: URL": { ...on, RELAY_URL: "ws://relay.example.com" }, "a URL with a path": { ...on, RELAY_URL: WSS + "/x" }, "no rate limit bound": { ...on, RELAY_LIMIT: undefined }, "a rate limit that is an object only": { ...on, RELAY_LIMIT: {} }, "a rate limit that is text": { ...on, RELAY_LIMIT: "60" },
    "a star beside a good account": { ...on, RELAY_ACCOUNTS: `${ALICE},*` }, "a bad id beside a good account": { ...on, RELAY_ACCOUNTS: `${ALICE},bad id` }, "the prototype beside a good account": { ...on, RELAY_ACCOUNTS: `${ALICE},proto` },
    "a number for a host": { ...on, RELAY_URL: "wss://999.0.0.1" }, "a plain address": { ...on, RELAY_URL: "wss://10.0.0.1" }, "a name of 254 letters": { ...on, RELAY_URL: `wss://${["a", "b", "c"].map((c) => c.repeat(63)).join(".")}.${"d".repeat(62)}` }, "a port": { ...on, RELAY_URL: WSS + ":443" }, "a slash at the end": { ...on, RELAY_URL: WSS + "/" }, "a label that ends with a hyphen": { ...on, RELAY_URL: "wss://relay-.example.com" },
    "DEV's setting alone": { RELAY_HMAC: on.RELAY_HMAC, RELAY_EMAIL_DOMAIN: "example.com" },
  })) {
    const d = watched(ALICE), g = await json(await p("GET", e, d)), t = await json(await p("POST", e, d));
    // (off: {may: false}. Settings that are all there with one of them malformed: an error, which is no answer about the account)
    const off = /^(nothing|no |only commas|DEV)/.test(what);
    ok((off ? g.may === false : g === 503) && t.relay === null && !("token" in t) && d.looked === 0, `production, ${what}: no relay, and no session is looked at; GET ${off ? "says no" : "is an error"}`, { g, t });
  }
  ok((await json(await p("GET"))).may === true && (await json(await p("GET", on, as(CAROL)))).may === false && (await json(await p("GET", on, as(null)))).may === false, "GET: true for a listed account, false for another and signed out");
  ok(calls.length === 0 && !("token" in (await json(await p("GET")))), "  ...and it makes no token");
  const whole = async (...a) => JSON.stringify(await json(await p("GET", ...a)));
  ok((await whole(on, as(CAROL))) === '{"may":false,"invitation":true}' && (await whole(on, as(null))) === '{"may":false}' && (await whole({ ...on, RELAY_ACCOUNTS: "" }, as(CAROL))) === '{"may":false}' && (await whole({}, as(CAROL))) === '{"may":false}' && (await whole(on, as(ALICE))) === '{"may":true}', "  ...a no for want of an invitation says so: only to somebody signed in, and never where nobody is listed or there is no relay", await whole(on, as(CAROL)));
  let t = await json(await p("POST"));
  ok(t.relay === WSS + "/" && t.expires === NOW + TTL_S && relayAccepts(t.token, KEY, NOW * 1000, "relay.example.com") === ALICE && relayAccepts(t.token, KEY, NOW * 1000, "other.example.com") === null && relayAccepts(t.token, KEY, NOW * 1000) === null && calls.join() === "relay:" + ALICE, "POST, a listed account: a token that this relay accepts and no other, its address, and one count against the limit", t);
  ok((await p("POST", on, as(CAROL))).status === 403 && (await p("POST", on, as(null))).status === 401, "POST: 403 for an account not listed, 401 signed out");
  ok((await p("POST", { ...on, RELAY_LIMIT: { limit: async () => ({ success: false }) } })).status === 429, "POST past the rate limit: 429");
  ok((await p("POST", { ...on, RELAY_ACCOUNTS: "proto" }, as("proto"))).status === 200 && (await json(await p("POST", { ...on, RELAY_ACCOUNTS: "proto" }, as("proto")))).relay === null, "the prototype's account can't be listed");
  for (const [h, what] of [[{ origin: "https://evil.example" }, "another Origin"], [{ "sec-fetch-site": "cross-site" }, "a cross-site fetch"], [{ "sec-fetch-site": "same-site" }, "a same-site fetch"]])
    for (const method of ["GET", "POST"]) ok((await p(method, on, as(ALICE), h)).status === 403, `${method}, ${what}: 403`);
  ok((await handleRelayAccounts(req({ headers: {} }), on, undefined, as(ALICE))).status === 403, "POST with no Origin: 403");
  ok((await p("DELETE")).status === 405, "another method: 405");
  const lin = { ...on, LINUX_ORIGIN: "https://linux.example.com", LINUX_ASSET_HMAC: ASSET_KEY.toString("base64") }, from = { origin: lin.LINUX_ORIGIN, "sec-fetch-site": "same-site" };
  for (const method of ["GET", "POST"]) { r = await p(method, lin, as(ALICE), from); ok(r.status === 200 && r.headers.get("access-control-allow-origin") === lin.LINUX_ORIGIN && r.headers.get("vary") === "Origin", `the Linux origin, ${method}: answered, with CORS for exactly it`); }
  for (const [what, key] of [["malformed", "!"], ["short", randomBytes(31).toString("base64")], ["missing", undefined]]) ok((await p("GET", { ...lin, LINUX_ASSET_HMAC: key })).status === 503, `production, a ${what} Linux asset key: GET is an error, as the frame's POST, never a yes`);
  const { pass } = await r.json();
  ok(typeof pass === "string" && pass === (await ticket(await assetKey(lin.LINUX_ASSET_HMAC), "linux-pass-v1", ALICE, NOW + TTL_S)) && relayAccepts(pass, KEY, NOW * 1000) === null, "  ...with the pass for the Linux origin, which the relay refuses");
  ok((await p("POST", { ...lin, LINUX_ASSET_HMAC: undefined }, as(ALICE), from)).status === 503, "the Linux origin without the asset key: 503");
  ok((await p("GET", {}, as(ALICE), { origin: lin.LINUX_ORIGIN, "sec-fetch-site": "same-site" })).status === 403, "an unconfigured Linux origin: 403");

  // "plan": the accounts with a plan, asked of the grants
  const plan = (rows, saw = []) => ({ ...on, RELAY_ACCOUNTS: " plan ", SHARE_DB: { prepare: () => ({ bind: (...a) => ({ first: async () => { saw.push(a); if (rows === "down") throw new Error("D1"); return rows === "none" ? null : { open: 1, plan: rows.includes(a[0]) ? NOW + 86400 : null, given: null, seen: null, room: null, class_room: null, remote: 0 }; } }) }) } });
  const saw = [];
  ok((await json(await p("GET", plan([ALICE], saw)))).may === true && (await json(await p("GET", plan([BOB])))).may === false && (await json(await p("GET", plan([ALICE]), as(null)))).may === false, "plan, GET: true with a plan, false without and signed out");
  ok(saw.length === 1 && saw[0].slice(0, 2).join() === `${ALICE},${NOW}`, "  ...asked once, of this account, now", saw);
  ok((await whole(plan([BOB]), as(ALICE))) === '{"may":false}', "  ...and a no by that rule says nothing of an invitation");
  t = await json(await p("POST", plan([ALICE])));
  ok(relayAccepts(t.token, KEY, NOW * 1000, "relay.example.com") === ALICE && (await p("POST", plan([BOB]))).status === 403 && (await p("POST", plan([ALICE]), as(null))).status === 401, "plan, POST: a token with a plan, 403 without, 401 signed out");
  for (const [what, e] of [["fails", plan("down")], ["has no row", plan("none")], ["isn't bound", { ...on, RELAY_ACCOUNTS: "plan" }]]) ok((await p("GET", e)).status === 503 && (await p("POST", e)).status === 503, `plan, and the database ${what}: 503, never a yes or a no`);
  // a site licence: its domains go to the question, and its yes counts as a plan's
  const site = (list) => ({ ...on, RELAY_ACCOUNTS: "plan", SITE_LICENCE_DOMAINS: list, PLAN_BYTES: "50000000000", SHARE_DB: { prepare: () => ({ bind: (_a, _t, _f, domains) => ({ first: async () => ({ open: 1, plan: null, given: null, seen: JSON.parse(domains).includes("example.edu") ? NOW : null, room: null, class_room: null, remote: 0 }) }) }) } });
  ok((await json(await p("GET", site(" Example.edu ")))).may === true && relayAccepts((await json(await p("POST", site("example.edu")))).token, KEY, NOW * 1000, "relay.example.com") === ALICE, "plan, an address with a site licence: true, and a token");
  ok((await json(await p("GET", site("nonsense,example.edu")))).may === true, "  ...also with a bad entry beside it");
  for (const list of [undefined, "example.org", "nonsense"]) ok((await json(await p("GET", site(list)))).may === false && (await p("POST", site(list))).status === 403, "  ...and not without its domain on the list", list);
  // (the session itself can't be read: the site's own lookup, with a session's cookie and without)
  const own = { nowS: () => NOW }, signedIn = { cookie: "__Host-sb_session=" + "a".repeat(43) }, down = { prepare: () => { throw new Error("D1"); } };
  for (const accounts of ["plan", ALICE]) {
    for (const [what, e] of [["fails", { ...on, RELAY_ACCOUNTS: accounts, SHARE_DB: down }], ["isn't bound", { ...on, RELAY_ACCOUNTS: accounts }]])
      ok((await p("GET", e, own, signedIn)).status === 503 && (await p("POST", e, own, signedIn)).status === 503, `${accounts === "plan" ? "plan" : "a list"}, signed in, and the database ${what} for the session: 503`);
    const e = { ...on, RELAY_ACCOUNTS: accounts, SHARE_DB: down };
    ok((await json(await p("GET", e, own))).may === false && (await p("POST", e, own)).status === 401, "  ...and without a session's cookie there's nothing to read: signed out");
  }
  for (const word of [`plan,${ALICE}`, "Plan", "plans"]) ok((await json(await p("GET", { ...plan([ALICE, BOB]), RELAY_ACCOUNTS: word }, as(BOB)))).may === false, `"${word}" is a list, not the word plan`);

  // the relay's own question
  const ASKS = randomBytes(32).toString("base64");
  const asks = (e, account = ALICE, { key = ASKS, method = "POST", body = JSON.stringify({ account }), headers = {} } = {}) =>
    handleRelayAccounts(new Request(SITE + "/api/relay/may", { method, headers: { "content-type": "application/json", ...(key === null ? {} : { authorization: "Bearer " + key }), ...(method === "POST" ? { "content-length": String(body.length) } : {}), ...headers }, body: method === "POST" ? body : undefined }), e, undefined, as(null));
  const both = { ...plan([ALICE]), RELAY_ASK_KEY: ASKS };
  ok((await json(await asks(both))).may === true && (await json(await asks(both, BOB))).may === false, "the relay asks: yes with a plan, no without");
  ok((await json(await asks({ ...on, RELAY_ASK_KEY: ASKS }))).may === true && (await json(await asks({ ...on, RELAY_ASK_KEY: ASKS }, CAROL))).may === false, "  ...with a list, by the list");
  ok((await json(await asks({ RELAY_ASK_KEY: ASKS }))).may === false, "  ...with nobody listed, no");
  for (const e of [plan([ALICE]), { ...both, RELAY_ASK_KEY: "short" }, { ...both, RELAY_ASK_KEY: on.RELAY_HMAC }]) ok((await asks(e, ALICE, { key: e.RELAY_ASK_KEY ?? ASKS })) === null, "no key, a short one, or the tokens' own: no such route");
  for (const key of [null, "", "x", randomBytes(32).toString("base64"), on.RELAY_HMAC]) ok((await asks(both, ALICE, { key })).status === 401, "another key, the tokens' too: 401");
  for (const [n, want] of [[32, true], [150, true], [151, true], [1024, true], [1025, false]]) {
    const key = randomBytes(n).toString("base64"), r = await asks({ ...both, RELAY_ASK_KEY: key }, ALICE, { key });
    ok(want ? r?.status === 200 && (await r.json()).may === true : r === null, `a key of ${n} bytes: ${want ? "answered" : "no such route"}`);
  }
  ok((await asks({ ...plan("down"), RELAY_ASK_KEY: ASKS })).status === 503, "the database fails: 503");
  for (const body of ["", "null", "[]", "{}", '{"account":1}', '{"account":"a b"}']) ok((await asks(both, ALICE, { body })).status === 400, `a body of ${body || "nothing"}: 400`);
  ok((await asks(both, ALICE, { body: " ".repeat(201) })).status === 413, "a long body: 413");
  ok((await asks(both, ALICE, { method: "GET" })).status === 405 && (await asks(both, ALICE, { headers: { "sec-fetch-site": "same-origin" } })).status === 403 && (await asks(both, ALICE, { headers: { origin: SITE } })).status === 403, "never from a page, and by POST only");

  ok((await handleRelayAccounts(req({}, "/api/relay/stay"), on, undefined, as(ALICE))) === null, "no other relay route");
}

// ---- DEV's route is DEV's; production has its own
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
ok(/handleRelayToken/.test(src("./src/dev.ts")), "the DEV entry (src/dev.ts) answers the route");
ok(!/relay-token/.test(src("./src/index.ts")), "index.ts never imports it");
ok(!/handleRelayToken/.test(src("./src/prod.ts")) && /handleRelayAccounts/.test(src("./src/prod.ts")), "prod.ts has the list's rule, never DEV's email rule");
ok(/\n    const relay = await handleRelayAccounts\(request, env [^\n]*, ctx\);\n    if \(relay\) return relay;\n/.test(src("./src/prod.ts")), "prod.ts asks it and answers with what it says");
const config = src("./cloudflare.config.ts");
// (production's bindings: the other arm of the config's `dev ? {...} : {...}`, the line that starts with ": {")
const prodAt = config.search(/\n\s+: \{\n/), devPart = config.slice(0, prodAt), prodPart = config.slice(prodAt);
ok(prodAt > config.indexOf("RELAY_EMAIL_DOMAIN"), "the production arm is found after the DEV one");
ok(/^\s+RELAY_HMAC: bindings\.secret\(\)/m.test(devPart) && /^\s+RELAY_EMAIL_DOMAIN: bindings\.text\(/m.test(devPart), "the DEV config binds RELAY_HMAC (a secret) and RELAY_EMAIL_DOMAIN (reviewed text)");
ok(!/\bRELAY_EMAIL_DOMAIN\b|relay-dev|linux-dev/.test(prodPart), "production has nothing of DEV's rule, relay or Linux origin");
ok(!/\bRELAY_ASK_KEY\b/.test(prodPart), "production doesn't bind the key that its relay would ask with: that route is off, and RELAY_ACCOUNTS stays a list");
for (const line of ['RELAY_URL: bindings.text("wss://relay.sagebrush.space")', "RELAY_HMAC: bindings.secret()", "RELAY_ACCOUNTS: bindings.secret()", 'LINUX_ORIGIN: bindings.text("https://linux.sagebrush.space")', "LINUX_ASSET_HMAC: bindings.secret()"]) ok(prodPart.split(line).length === 2, "production binds, once: " + line);
const spaces = [...config.matchAll(/namespace: "(\d+)"/g)].map((m) => m[1]);
ok(prodPart.split('RELAY_LIMIT: bindings.rateLimit({ namespace: "4212", simple: { limit: 10, period: 60 } })').length === 2, "production binds, once, the token limit: 10 a minute for one account, namespace 4212");
ok(new Set(spaces).size === spaces.length, "no two limits here share a namespace", spaces.join());

ok(devPart.includes(`LINUX_ORIGIN: bindings.text("${LINUX}")`) && /^\s+LINUX_ASSET_HMAC: bindings\.secret\(\)/m.test(devPart), "DEV binds the exact Linux origin and the asset secret");

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
