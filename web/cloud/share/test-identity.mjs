// ci: web-sync.1 order=18
// Sagebrush-owned identity with WorkOS AuthKit sign-in (AUTH_PROVIDER "workos"), in Miniflare with a real D1 and a
// fake WorkOS: the token check's rows in the Workers runtime; sign-in, the account mapping (never by email, never an
// orphaned account when two sign-ins race), state used once, the session's hour and absolute end, the sign-in counted
// active on its day; and in this mode no admin purge call, Sagebrush's own free plan, old 'legacy' sessions refused, and
// each mode (WorkOS, no sign-in provider, an unknown one) counting only its own sessions.
//
//   node web/cloud/share/test-identity.mjs
import { createHash, createHmac, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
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
const WORKOS = "https://api.workos.test";
const CLIENT = "client_01TESTCLIENT";
const ISSUER = `${WORKOS}/user_management/${CLIENT}`;
const API_KEY = "sk_test_identity_rows";

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const b64url = (b) => Buffer.from(b).toString("base64url");
const sha256b64url = (s) => b64url(createHash("sha256").update(s).digest());

// ---- a fake WorkOS: the client's JWKS, the code exchange (with PKCE), and session revocation
const k1 = generateKeyPairSync("rsa", { modulusLength: 2048 });
const k2 = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = (k, kid) => ({ ...k.publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" });
const fake = { keys: [jwk(k1, "k1")], jwksDown: false, jwksGate: null, jwksHuge: false, authStatus: 0, jwksFetches: 0, codes: new Map(), authDown: false, revoked: [], revokeAuthBad: 0, authCalls: 0,
  // (refresh tokens: live ones map to their user and session; a refresh rotates the token, and the old one is refused)
  rts: new Map(), refreshDown: false, refreshCalls: 0, refreshGate: null, refreshAs: null, revokeDown: false, revokeCalls: 0,
  // (an exact refresh answer, a revoke held at the fake or answered 404 like a route that doesn't exist)
  refreshStatus: null, revokeGate: null, revokeEntered: null, revoke404: false,
  // (a refresh answered without a usable refresh token, or with an access token signed by a key WorkOS doesn't publish)
  refreshNoRt: null, refreshSignWith: null,
  // (the user a refresh answers with: null, WorkOS's usual { id } of the session's own user; a function of that
  // session's { subject, sid } gives another, or undefined for an answer with no user at all)
  refreshUser: null,
  // (one session's refresh held after its answer is decided (the user as it is when asked), released by the test)
  refreshHold: null,
  // (the users deleted at WorkOS, and its deletion failing)
  deletedUsers: [], deleteDown: false };
const nowS = () => Math.floor(Date.now() / 1000);
function sign(claims, { kid = "k1", key = k1.privateKey, alg = "RS256" } = {}) {
  const h = b64url(JSON.stringify({ alg, kid, typ: "JWT" })), p = b64url(JSON.stringify(claims));
  const s = alg === "RS256" ? createSign("RSA-SHA256").update(`${h}.${p}`).sign(key).toString("base64url") : "";
  return `${h}.${p}.${s}`;
}
// (auth_time: AuthKit's time of the last active sign-in, on every access token it issues)
const claimsFor = (subject, sid, extra = {}) => ({ iss: ISSUER, sub: subject, sid, client_id: CLIENT, iat: nowS(), exp: nowS() + 300, auth_time: nowS(), ...extra });

async function outbound(req) {
  const u = new URL(req.url);
  if (u.origin !== WORKOS) return new Response("not found", { status: 404 });
  if (u.pathname === `/sso/jwks/${CLIENT}` || u.pathname.startsWith("/sso/jwks/")) {
    fake.jwksFetches++;
    if (fake.jwksGate) await fake.jwksGate;
    if (fake.jwksDown) return new Response("down", { status: 503 });
    // (a key set streamed in chunks, over 64 KiB in all, with no content-length to refuse it by)
    if (fake.jwksHuge) {
      const chunk = new TextEncoder().encode(" ".repeat(16 * 1024));
      let sent = 0;
      return new Response(new ReadableStream({ pull(c) { if (sent++ < 6) c.enqueue(chunk); else { c.enqueue(new TextEncoder().encode(JSON.stringify({ keys: fake.keys }))); c.close(); } } }), { headers: { "content-type": "application/json" } });
    }
    return Response.json({ keys: fake.keys });
  }
  if (u.pathname === "/user_management/authenticate" && req.method === "POST") {
    fake.authCalls++;
    if (fake.authDown) return new Response("down", { status: 500 });
    if (fake.authStatus) return new Response("answer", { status: fake.authStatus });
    const b = await req.json();
    const c = fake.codes.get(b.code);
    fake.codes.delete(b.code);
    if (b.grant_type === "refresh_token") {
      fake.refreshCalls++;
      if (b.client_id !== CLIENT || b.client_secret !== API_KEY) return Response.json({ error: "invalid_client" }, { status: 401 });
      const asked = fake.rts.get(b.refresh_token);
      const heldUser = asked && fake.refreshHold?.sid === asked.sid ? (fake.refreshUser ? fake.refreshUser(asked) : { id: asked.subject }) : undefined;
      if (heldUser !== undefined) {
        fake.refreshHold.entered();
        await fake.refreshHold.p;
      }
      if (fake.refreshGate) await fake.refreshGate;
      if (fake.refreshDown) return new Response("down", { status: 503 });
      if (fake.refreshStatus) return new Response(fake.refreshStatus.body ?? "", { status: fake.refreshStatus.status, headers: { "content-type": "application/json" } });
      const r = fake.rts.get(b.refresh_token);
      if (!r) return Response.json({ error: "invalid_grant" }, { status: 400 });
      fake.rts.delete(b.refresh_token);
      const next = "rt_" + randomBytes(9).toString("hex");
      fake.rts.set(next, r);
      const as = fake.refreshAs ?? r;
      const access = fake.refreshSignWith ? sign(claimsFor(as.subject, as.sid), { key: fake.refreshSignWith }) : sign(claimsFor(as.subject, as.sid));
      const user = heldUser !== undefined ? heldUser : fake.refreshUser ? fake.refreshUser(r) : { id: r.subject };
      if (fake.refreshNoRt === "missing") return Response.json({ access_token: access, user });
      if (fake.refreshNoRt === "empty") return Response.json({ access_token: access, refresh_token: "", user });
      return Response.json({ access_token: access, refresh_token: next, user });
    }
    // (held before answering at all, even a refusal)
    if (c?.gateFirst) await c.gate;
    // (no answer at all after the code was sent, past the exchange's own deadline: WorkOS may have made a session)
    if (c?.drop) await new Promise((r) => setTimeout(r, 7000));
    if (!c || b.client_id !== CLIENT || b.client_secret !== API_KEY || b.grant_type !== "authorization_code" || sha256b64url(b.code_verifier ?? "") !== c.challenge)
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    if (c.gate) await c.gate;
    // (an answer that can't be read: WorkOS may have made a session we can't name)
    if (c.garbage) return new Response("not json", { status: 200, headers: { "content-type": "application/json" } });
    // (WorkOS made the session, then a gateway answered with an error)
    if (c.failAfter) return new Response("bad gateway", { status: c.failAfter });
    const rt = "rt_" + randomBytes(9).toString("hex");
    fake.rts.set(rt, { subject: c.subject, sid: c.sid });
    return Response.json({ access_token: c.token ?? sign(claimsFor(c.subject, c.sid)), ...(c.noRefresh ? {} : { refresh_token: rt }), authentication_method: c.method ?? "MagicAuth", user: "user" in c ? c.user : { id: c.subject, email: "someone@example.test" } });
  }
  if (u.pathname === "/user_management/sessions/revoke" && req.method === "POST") {
    fake.revokeCalls++;
    if (fake.revokeGate) {
      const g = fake.revokeGate;
      fake.revokeEntered?.();
      await g;
    }
    if (fake.revokeDown) return new Response("down", { status: 503 });
    if (fake.revoke404) return new Response("<html>Not Found</html>", { status: 404, headers: { "content-type": "text/html" } });
    // (a session already ended at WorkOS: a second revoke of it is answered 404, as WorkOS does)
    if (fake.revokeRepeat404) {
      const id = (await req.clone().json()).session_id;
      if (fake.revoked.includes(id)) return new Response("not found", { status: 404 });
    }
    if (req.headers.get("authorization") !== `Bearer ${API_KEY}`) {
      fake.revokeAuthBad++;
      return new Response("no", { status: 401 });
    }
    fake.revoked.push((await req.json()).session_id);
    return Response.json({});
  }
  // (a user deleted: 204; again, or never there, WorkOS's own 404)
  const user = /^\/user_management\/users\/(user_\w+)$/.exec(u.pathname);
  if (user && req.method === "GET") return fake.deletedUsers.includes(user[1]) ? Response.json({ message: `User not found: '${user[1]}'.`, code: "entity_not_found", entity_id: user[1] }, { status: 404 }) : Response.json({ id: user[1] });
  if (user && req.method === "DELETE") {
    if (fake.deleteDown) return new Response("down", { status: 503 });
    if (req.headers.get("authorization") !== `Bearer ${API_KEY}`) return new Response("no", { status: 401 });
    if (fake.deletedUsers.includes(user[1])) return Response.json({ message: "User not found", code: "entity_not_found", entity_id: user[1] }, { status: 404 });
    fake.deletedUsers.push(user[1]);
    return new Response(null, { status: 204 });
  }
  return new Response("not found", { status: 404 });
}

const script = execFileSync("bun", ["build", join(here, "test-identity-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
const REFRESH_KEYS = `v1:${randomBytes(32).toString("base64")}`;
const bindings = { AUTH_PROVIDER: "workos", AUTH_ENV: "test", AUTH_ORIGIN: SITE, WORKOS_CLIENT_ID: CLIENT, WORKOS_ISSUER: ISSUER, WORKOS_API_KEY: API_KEY, WORKOS_API: WORKOS, REFRESH_KEYS, SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", CLOUD_DELETES: "1" };
const worker = (b) => new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "share", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings: b, outboundService: outbound }] }));
const without = (k) => Object.fromEntries(Object.entries(bindings).filter(([n]) => n !== k));
const mf = worker(bindings);
const db = await mf.getD1Database("SHARE_DB");
async function migrate(d) {
  for (const { path: m } of migrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await d.prepare(s).run();
}
await migrate(db);

const fetchSite = (m, path, init = {}) => dispatch(m, (path.startsWith("http") ? "" : SITE) + path, { redirect: "manual", ...init });
const cookieOf = (r, name) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "="));
const setCookieLine = (r, name) => (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith(name + "="));
const verify = async (token, extra = {}) => (await fetchSite(mf, "/__verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, ...extra }) })).json();

/** A sign-in up to the callback: login, a code at the fake, and the callback (unless `hold`). */
async function begin(m = mf, ret = "/x") {
  const r = await fetchSite(m, `/auth/login?return=${encodeURIComponent(ret)}`);
  const loc = r.headers.get("location");
  const to = loc ? new URL(loc) : null;
  return { r, to, oauth: cookieOf(r, "__Host-sb_oauth") };
}
async function finish(b, subject, sid, opts = {}) {
  const code = b64url(Buffer.from(Math.random().toString()));
  fake.codes.set(code, { subject, sid, challenge: b.to.searchParams.get("code_challenge"), ...opts });
  return fetchSite(mf, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
}
async function signIn(subject, sid, opts = {}) {
  const b = await begin(mf, opts.ret ?? "/x");
  const cb = await finish(b, subject, sid, opts);
  return { ...b, cb, session: cookieOf(cb, "__Host-sb_session") };
}
/** A sign-in confirmed anew (reauth=1); `cookie`: the session this browser holds, which it replaces. */
async function signInAnew(subject, sid, { cookie, ...opts } = {}) {
  const r = await fetchSite(mf, "/auth/login?return=%2Fx&reauth=1"), to = new URL(r.headers.get("location"));
  const code = b64url(Buffer.from(Math.random().toString())), oauth = cookieOf(r, "__Host-sb_oauth");
  fake.codes.set(code, { subject, sid, challenge: to.searchParams.get("code_challenge"), ...opts });
  const cb = await fetchSite(mf, `/auth/callback?code=${code}&state=${to.searchParams.get("state")}`, { headers: { cookie: cookie ? `${oauth}; ${cookie}` : oauth } });
  return { cb, session: cookieOf(cb, "__Host-sb_session") };
}
const me = (session) => fetchSite(mf, "/api/share/me", { headers: { cookie: session } });
const counts = async () => (await db.prepare("SELECT (SELECT COUNT(*) FROM accounts) a, (SELECT COUNT(*) FROM identities) i, (SELECT COUNT(*) FROM accounts WHERE account_id NOT IN (SELECT account_id FROM identities)) orphans").first());

// ---- 1. the token check, in workerd (the spike's rows, and the review's probes)
{
  const good = claimsFor("user_01GOOD", "session_01GOOD");
  const rows = [
    ["a valid token", sign(good), true],
    ["a tampered payload", (() => { const t = sign(good).split("."); t[1] = b64url(JSON.stringify({ ...good, sub: "user_01EVIL" })); return t.join("."); })(), "ERR_JWS_SIGNATURE_VERIFICATION_FAILED"],
    ["signed by another key under the same kid", sign(good, { key: stranger.privateKey }), "ERR_JWS_SIGNATURE_VERIFICATION_FAILED"],
    ["alg none", sign(good, { alg: "none" }), "ERR_JOSE_ALG_NOT_ALLOWED"],
    ["HS256 with the public key as its secret", (() => { const h = b64url(JSON.stringify({ alg: "HS256", kid: "k1" })), p = b64url(JSON.stringify(good)); return `${h}.${p}.${createHmac("sha256", k1.publicKey.export({ format: "pem", type: "spki" })).update(`${h}.${p}`).digest("base64url")}`; })(), "ERR_JOSE_ALG_NOT_ALLOWED"],
    ["expired", sign({ ...good, exp: nowS() - 120 }), "ERR_JWT_EXPIRED"],
    ["issued in the future", sign({ ...good, iat: nowS() + 600 }), "future"],
    ["a lookalike issuer (prefix of ours)", sign({ ...good, iss: "https://api.workos.test.attacker.invalid/user_management/" + CLIENT }), "ERR_JWT_CLAIM_VALIDATION_FAILED"],
    ["another client's issuer, client_id omitted", sign((({ client_id, ...r }) => r)({ ...good, iss: `${WORKOS}/user_management/client_OTHER` })), "ERR_JWT_CLAIM_VALIDATION_FAILED"],
    ["our issuer, client_id omitted", sign((({ client_id, ...r }) => r)(good)), "ERR_JWT_CLAIM_VALIDATION_FAILED"],
    ["another client's token", sign({ ...good, client_id: "client_OTHER" }), "client"],
    ["no iat", sign((({ iat, ...r }) => r)(good)), "ERR_JWT_CLAIM_VALIDATION_FAILED"],
    ["an empty sid", sign({ ...good, sid: "" }), "session"],
    ["a future nbf", sign({ ...good, nbf: nowS() + 600 }), "ERR_JWT_CLAIM_VALIDATION_FAILED"],
    ["a subject that isn't a WorkOS user id", sign({ ...good, sub: "admin" }), "subject"],
    ["not a JWT", "abc.def", "shape"],
    ["not a string", 42, "shape"],
    ["an unknown kid", sign(good, { kid: "k9" }), "ERR_JWKS_NO_MATCHING_KEY"],
  ];
  let first = true;
  for (const [name, tok, want] of rows) {
    const v = await verify(tok, first ? { fresh: true } : {});
    first = false;
    ok(want === true ? v.ok === true && v.subject === "user_01GOOD" && v.sid === "session_01GOOD" : v.ok === false && v.kind === "invalid" && v.why === want, `T1 token check: ${name} -> ${JSON.stringify(v.ok ? "accepted" : v)}`);
  }
  // (keys: cached per environment, client and issuer; an unknown kid refetches at most once a minute)
  const t0 = Date.now();
  fake.jwksFetches = 0;
  await verify(sign(good), { fresh: true, now: t0 });
  ok(fake.jwksFetches === 1, `T2 keys fetched once (${fake.jwksFetches})`);
  await verify(sign(good), { now: t0 + 1000 });
  ok(fake.jwksFetches === 1, `T2 then cached (${fake.jwksFetches})`);
  fake.keys = [jwk(k1, "k1"), jwk(k2, "k2")];
  const rotated = await verify(sign(claimsFor("user_01GOOD", "session_01GOOD", { iat: Math.floor((t0 + 61000) / 1000), exp: Math.floor((t0 + 61000) / 1000) + 300 }), { kid: "k2", key: k2.privateKey }), { now: t0 + 61000 });
  ok(rotated.ok === true && fake.jwksFetches === 2, `T3 a rotated key: one refetch, accepted (${JSON.stringify(rotated)}, fetches ${fake.jwksFetches})`);
  await verify(sign(claimsFor("user_01GOOD", "session_01GOOD"), { kid: "k9" }), { now: t0 + 70000 });
  ok(fake.jwksFetches === 2, `T3 an unknown kid within the minute: no refetch (${fake.jwksFetches})`);
  await verify(sign(good), { now: t0 + 1000, env: "other-env" });
  ok(fake.jwksFetches === 3, `T4 another environment has its own cache (${fake.jwksFetches})`);
  fake.jwksDown = true;
  const down = await verify(sign(good), { fresh: true });
  ok(down.ok === false && down.kind === "unavailable", `T5 JWKS down: unavailable, never invalid (${JSON.stringify(down)})`);
  fake.jwksDown = false;
  fake.keys = [jwk(k1, "k1")];
  await verify(sign(good), { fresh: true });
}

// ---- 1b. the key set: one fetch at a time per key, and a cooldown that counts failed attempts
{
  const good = claimsFor("user_01GOOD", "session_01GOOD");
  const t0 = Date.now();
  fake.keys = [jwk(k1, "k1")];
  fake.jwksFetches = 0;
  await verify(sign(good), { fresh: true, now: t0 });
  // (a key rotated in at WorkOS: 12 concurrent checks of a token signed with it share one refetch, and all wait for it)
  fake.keys = [jwk(k1, "k1"), jwk(k2, "k2")];
  const rotated = sign(good, { kid: "k2", key: k2.privateKey });
  const many = await Promise.all(Array.from({ length: 12 }, () => verify(rotated, { now: t0 + 61000 })));
  ok(fake.jwksFetches === 2 && many.every((v) => v.ok === true), `K1 12 concurrent checks of a newly rotated key: one refetch, all accepted (fetches ${fake.jwksFetches - 1} after the first; ${JSON.stringify(many.map((v) => v.ok ? "ok" : v.why))})`);
  const unknown = sign(good, { kid: "k7" });
  const again = await Promise.all(Array.from({ length: 12 }, () => verify(unknown, { now: t0 + 62000 })));
  ok(fake.jwksFetches === 2 && again.every((v) => v.ok === false && v.kind === "invalid"), `K1 then 12 concurrent unknown-kid checks within the minute: no fetch, all invalid (${fake.jwksFetches})`);
  fake.jwksDown = true;
  const seq = [];
  for (let i = 0; i < 4; i++) seq.push(await verify(unknown, { now: t0 + 130000 + i * 1000 }));
  ok(fake.jwksFetches === 3, `K2 4 sequential unknown-kid checks while WorkOS is down: one attempt (${fake.jwksFetches - 2})`);
  ok(seq.every((v) => v.ok === false && v.kind === "unavailable"), `K2 and each is "unavailable", never "invalid" (${JSON.stringify(seq.map((v) => v.kind))})`);
  const ok1 = await verify(sign(good), { now: t0 + 131000 });
  ok(ok1.ok === true, "K2 a known key still verifies from the cache meanwhile");
  fake.jwksFetches = 0;
  const cold = [];
  for (let i = 0; i < 4; i++) cold.push(await verify(sign(good), i === 0 ? { fresh: true, now: t0 } : { now: t0 + i * 1000 }));
  ok(fake.jwksFetches === 1 && cold.every((v) => v.kind === "unavailable"), `K3 no cache and WorkOS down: one attempt for 4 checks within the cooldown (${fake.jwksFetches})`);
  await verify(sign(good), { now: t0 + 6000 });
  ok(fake.jwksFetches === 2, `K3 after the cooldown, one new attempt (${fake.jwksFetches})`);
  fake.jwksDown = false;
  await verify(sign(good), { fresh: true });
}

// ---- 2. sign-in: the redirect, the callback, the account mapping, the session
{
  const b = await begin(mf, "/after?x=1");
  ok(b.r.status === 302 && b.to && b.to.origin === WORKOS && b.to.pathname === "/user_management/authorize", `S1 login goes to AuthKit (${b.r.status} ${b.to})`);
  ok(b.to?.searchParams.get("client_id") === CLIENT && b.to?.searchParams.get("redirect_uri") === `${SITE}/auth/callback` && b.to?.searchParams.get("code_challenge_method") === "S256" && b.to?.searchParams.get("provider") === "authkit", "S1 with our client, our pinned callback and PKCE S256");
  ok(b.r.headers.get("referrer-policy") === "no-referrer" && b.r.headers.get("cache-control") === "no-store", "S1 no referrer, no caching");
  ok(/HttpOnly/.test(setCookieLine(b.r, "__Host-sb_oauth") ?? "") && /Secure/.test(setCookieLine(b.r, "__Host-sb_oauth") ?? ""), "S1 the state cookie is __Host-, Secure, HttpOnly");
  const other = await fetchSite(mf, "https://other.test/auth/login");
  ok(other.status === 404 && !other.headers.get("location"), `S2 another origin: refused (${other.status})`);

  const cb = await finish(b, "user_01ALICE", "session_01A1");
  const s = cookieOf(cb, "__Host-sb_session");
  ok(cb.status === 302 && cb.headers.get("location") === "/after?x=1" && !!s, `S3 the callback signs in and returns (${cb.status} ${cb.headers.get("location")})`);
  ok(cb.headers.get("referrer-policy") === "no-referrer", "S3 the callback sends no referrer");
  const ma = Number(/Max-Age=(\d+)/.exec(setCookieLine(cb, "__Host-sb_session") ?? "")?.[1]);
  ok(ma > 30 * 86400 - 60 && ma <= 30 * 86400, `S3 the session cookie lasts to the session's absolute end (30 days), past every validation hour (${ma})`);
  const m = await (await me(s)).json();
  ok(/^[0-9a-f-]{36}$/.test(m.account_id ?? "") && m.account_id !== "user_01ALICE", `S4 the account id is ours, not WorkOS's (${m.account_id})`);
  ok(m.limits?.tier === "free" && m.limits?.storage_bytes === 256 * 1024 * 1024, `S4 Sagebrush's free plan (${JSON.stringify(m.limits)})`);
  ok(m.email == null, "S4 no email is stored");
  const row = await db.prepare("SELECT s.kind, s.provider_sid, s.expires - s.created AS life, s.abs_expires - s.created AS abs, i.issuer, i.subject, i.account_id FROM sessions s JOIN identities i ON i.identity_id = s.identity_id").first();
  ok(row?.kind === "workos" && row?.provider_sid === "session_01A1" && row?.life === 3600 && row?.abs === 30 * 86400 && row?.issuer === ISSUER && row?.subject === "user_01ALICE" && row?.account_id === m.account_id, `S5 the session row: kind, sid, hour, absolute end, identity (${JSON.stringify(row)})`);

  // (state once: the same callback again, with its own cookie, is refused)
  const code = b64url(Buffer.from("again"));
  fake.codes.set(code, { subject: "user_01ALICE", sid: "session_01A2", challenge: b.to.searchParams.get("code_challenge") });
  const replay = await fetchSite(mf, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
  ok(replay.status === 400 && !cookieOf(replay, "__Host-sb_session"), `S6 a replayed state: refused (${replay.status})`);

  const again = await signIn("user_01ALICE", "session_01A3");
  ok((await (await me(again.session)).json()).account_id === m.account_id, "S7 the same identity signs in to the same account");
  const bob = await signIn("user_01BOB", "session_01B1");
  const mb = await (await me(bob.session)).json();
  ok(mb.account_id && mb.account_id !== m.account_id, "S7 another identity has another account");

  // (active users AU-4: a WorkOS sign-in's callback counts its account active on its day; a fresh account is new, and
  // counted once: its second sign-in that day changes neither count)
  // (all of it on one UTC day: with less than 20 s of the day left, the next one is waited for)
  const left = 86_400_000 - Date.now() % 86_400_000;
  if (left < 20_000) await new Promise((r) => setTimeout(r, left + 100));
  const today = () => new Date().toISOString().slice(0, 10);
  const day = async () => (await db.prepare("SELECT new_accounts, first_day FROM activity_days WHERE day = ?1 AND population = 'account' AND client = 'all'").bind(today()).first()) ?? { new_accounts: 0, first_day: 0 };
  const d0 = await day();
  const fresh = await signIn("user_01AUFOUR", "session_01AU1");
  const d1 = await day();
  ok(!!fresh.session && d1.new_accounts === d0.new_accounts + 1 && d1.first_day === d0.first_day + 1, `S7b a fresh account's first WorkOS sign-in counts it new and active today (${JSON.stringify(d0)} -> ${JSON.stringify(d1)})`);
  const second = await signIn("user_01AUFOUR", "session_01AU2");
  const d2 = await day();
  ok(!!second.session && d2.new_accounts === d1.new_accounts && d2.first_day === d1.first_day, `S7b its second WorkOS sign-in that day changes neither (${JSON.stringify(d1)} -> ${JSON.stringify(d2)})`);

  const b2 = await begin();
  const wrong = await fetchSite(mf, `/auth/callback?code=x&state=nope`, { headers: { cookie: b2.oauth } });
  ok(wrong.status === 400, `S8 a state that doesn't match: refused (${wrong.status})`);
  const tampered = await fetchSite(mf, `/auth/callback?code=x&state=${b2.to.searchParams.get("state")}`, { headers: { cookie: b2.oauth.replace(/.$/, (c) => (c === "a" ? "b" : "a")) } });
  ok(tampered.status === 400, `S8 a tampered state cookie: refused (${tampered.status})`);
  const noCookie = await fetchSite(mf, `/auth/callback?code=x&state=${b2.to.searchParams.get("state")}`);
  ok(noCookie.status === 400, `S8 no state cookie: refused (${noCookie.status})`);
  const huge = await fetchSite(mf, `/auth/callback?code=x&state=y`, { headers: { cookie: "__Host-sb_oauth=" + "a".repeat(5000) + ".b" } });
  ok(huge.status === 400, `S8 an oversized state cookie: refused (${huge.status})`);
}

// ---- 2b. sign-in states: remembered until they can't be accepted, bounded, and not spent by a callback without a code
{
  const b = await begin();
  const before = (await db.prepare("SELECT COUNT(*) n FROM auth_states").first()).n;
  const noCode = await fetchSite(mf, `/auth/callback?state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
  ok(noCode.status === 400 && (await db.prepare("SELECT COUNT(*) n FROM auth_states").first()).n === before, `S9 a callback with neither code nor error: refused, its state not spent (${noCode.status})`);
  const calls = fake.authCalls;
  const badCode = await fetchSite(mf, `/auth/callback?code=not-a-code&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
  ok(badCode.status === 400 && fake.authCalls === calls + 1 && (await db.prepare("SELECT COUNT(*) n FROM auth_states").first()).n === before + 1, `S9 a bad code: WorkOS refuses it, and its state is spent (${badCode.status})`);
  await db.prepare("INSERT INTO auth_states (nonce_hash, expires) VALUES ('old', ?1), ('edge', ?2), ('live', ?3)").bind(nowS() - 3600, nowS() - 30, nowS() + 300).run();
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  const left = (await db.prepare("SELECT nonce_hash FROM auth_states WHERE nonce_hash IN ('old', 'edge', 'live') ORDER BY nonce_hash").all()).results.map((r) => r.nonce_hash);
  ok(left.join() === "edge,live", `S10 the scheduled job removes states past their exp plus the skew, keeps the rest (${left})`);
  const small = worker({ ...bindings, AUTH_STATES_MAX: "1" });
  const sdb = await small.getD1Database("SHARE_DB");
  await migrate(sdb);
  await sdb.prepare("INSERT INTO auth_states (nonce_hash, expires) VALUES ('held', ?1)").bind(nowS() + 300).run();
  const sb = await begin(small);
  const code = b64url(Buffer.from("full"));
  fake.codes.set(code, { subject: "user_01FULL", sid: "session_01F1", challenge: sb.to.searchParams.get("code_challenge") });
  const callsFull = fake.authCalls;
  const full = await fetchSite(small, `/auth/callback?code=${code}&state=${sb.to.searchParams.get("state")}`, { headers: { cookie: sb.oauth } });
  ok(full.status === 503 && fake.authCalls === callsFull, `S11 the state table full: refused before WorkOS is asked (${full.status})`);
  ok((await sdb.prepare("SELECT COUNT(*) n FROM auth_states WHERE nonce_hash = 'held'").first()).n === 1, "S11 and no unexpired record was removed to make room");
  await small.dispose();
}

// ---- 3. the mapping can't leave an orphaned account
{
  const before = await counts();
  // (two sign-ins of one new identity at once)
  const [x, y] = [await begin(), await begin()];
  const [cx, cy] = await Promise.all([finish(x, "user_01RACE", "session_01R1"), finish(y, "user_01RACE", "session_01R2")]);
  const sx = cookieOf(cx, "__Host-sb_session"), sy = cookieOf(cy, "__Host-sb_session");
  const ax = (await (await me(sx)).json()).account_id, ay = (await (await me(sy)).json()).account_id;
  const after = await counts();
  ok(!!sx && !!sy && ax === ay, `M1 two parallel sign-ins of one identity: one account (${ax} ${ay})`);
  ok(after.a - before.a === 1 && after.i - before.i === 1 && after.orphans === 0, `M1 exactly one account and one identity added, no orphan (${JSON.stringify(before)} -> ${JSON.stringify(after)})`);
  const sids = await db.prepare("SELECT COUNT(DISTINCT s.identity_id) n FROM sessions s JOIN identities i ON i.identity_id = s.identity_id WHERE i.subject = 'user_01RACE'").first();
  ok(sids?.n === 1, "M1 both sessions reference the winning identity");
  // (the loser's batch itself, exactly as the server writes it: its candidate account is rolled back with it)
  let threw = false;
  try {
    await db.batch([
      db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES ('99999999-9999-4999-8999-999999999999', 1, 1)"),
      db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, last_used) VALUES ('loser', ?1, 'user_01RACE', '99999999-9999-4999-8999-999999999999', 1, 1)").bind(ISSUER),
    ]);
  } catch {
    threw = true;
  }
  const loser = await db.prepare("SELECT COUNT(*) n FROM accounts WHERE account_id = '99999999-9999-4999-8999-999999999999'").first();
  ok(threw && loser?.n === 0, `M2 a losing batch fails on UNIQUE and leaves no candidate account (${threw} ${loser?.n})`);
}

// ---- 4. refusals: invalid tokens, WorkOS down, disabled accounts, sessions past their end
{
  const before = await counts();
  const b = await begin();
  const bad = await finish(b, "user_01MALLORY", "session_01M1", { token: sign(claimsFor("user_01MALLORY", "session_01M1", { client_id: "client_OTHER" })) });
  ok(bad.status === 401 && !cookieOf(bad, "__Host-sb_session"), `R1 another client's token at the callback: refused (${bad.status})`);
  const b2 = await begin();
  const none = await finish(b2, "user_01MALLORY", "session_01M2", { token: sign(claimsFor("user_01MALLORY", "session_01M2"), { alg: "none" }) });
  ok(none.status === 401, `R1 alg none at the callback: refused (${none.status})`);
  ok((await counts()).a === before.a, "R1 no account made for a refused token");

  fake.authDown = true;
  const b3 = await begin();
  const down = await finish(b3, "user_01ALICE", "session_01D1");
  ok(down.status === 503 && !down.headers.get("location"), `R2 WorkOS down at the exchange: unavailable, no redirect anywhere (${down.status})`);
  fake.authDown = false;

  const carol = await signIn("user_01CAROL", "session_01C1");
  const cid = (await (await me(carol.session)).json()).account_id;
  await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(cid).run();
  ok((await me(carol.session)).status === 401, "R3 a disabled account's session is refused");
  fake.revoked = [];
  const again = await signIn("user_01CAROL", "session_01C2");
  await new Promise((r) => setTimeout(r, 200));
  ok(again.cb.status === 403 && !again.session, `R3 a disabled account can't sign in (${again.cb.status})`);
  ok(fake.revoked.includes("session_01C2"), `R3 and WorkOS's new session for it is revoked (${fake.revoked})`);

  const dave = await signIn("user_01DAVE", "session_01DV");
  await db.prepare("UPDATE sessions SET abs_expires = ?1 WHERE provider_sid = 'session_01DV'").bind(nowS() - 1).run();
  ok((await me(dave.session)).status === 401, "R4 a session past its absolute end is refused");
  await db.prepare("UPDATE sessions SET abs_expires = ?1, expires = ?2, validated = ?3 WHERE provider_sid = 'session_01DV'").bind(nowS() + 86400, nowS() - 1, nowS() - 3700).run();
  const calls = fake.refreshCalls;
  ok((await me(dave.session)).status === 200 && fake.refreshCalls === calls + 1, "R4 a session past its validation hour is refreshed with WorkOS first, then served");
  const dv = await db.prepare("SELECT validated, expires FROM sessions WHERE provider_sid = 'session_01DV'").first();
  ok(dv.validated >= nowS() - 5 && dv.expires > nowS() + 3500, `R4 and its validation and hour start again (${JSON.stringify(dv)})`);
}

// ---- 5. with WorkOS: old 'legacy' sessions refused, no admin purge call, no sign-in without WorkOS's configuration
{
  const legacyToken = "legacy-token-123";
  const lh = createHash("sha256").update(legacyToken).digest("hex");
  await db.prepare("INSERT INTO accounts (account_id, created) VALUES ('33333333-3333-4333-8333-333333333333', 1)").run();
  await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires) VALUES (?1, '33333333-3333-4333-8333-333333333333', ?2, ?3)").bind(lh, nowS(), nowS() + 86400).run();
  ok((await me(`__Host-sb_session=${legacyToken}`)).status === 401, "C1 an old session of kind legacy is refused");
  const body = JSON.stringify({ account_id: "33333333-3333-4333-8333-333333333333", request_id: "11111111-2222-4333-8444-555555555555" });
  const purge = await fetchSite(mf, "/api/admin/purge", { method: "POST", headers: { "content-type": "application/json" }, body });
  ok(purge.status === 404, `C2 the signed admin purge call doesn't exist (it is gone in every mode) (${purge.status})`);
  const status = await fetchSite(mf, "/api/admin/purge/11111111-2222-4333-8444-555555555555");
  ok(status.status === 404, `C2 and its status (${status.status})`);

  // (WorkOS configuration missing: unavailable, no fallback)
  const half = worker(without("WORKOS_ISSUER"));
  const hdb = await half.getD1Database("SHARE_DB");
  await migrate(hdb);
  const hl = await fetchSite(half, "/auth/login");
  ok(hl.status === 503 && !hl.headers.get("location"), `C5 WorkOS not configured: sign-in unavailable, no redirect (${hl.status})`);
  const hc = await fetchSite(half, "/auth/callback?code=x&state=y");
  ok(hc.status === 503, `C5 and its callback (${hc.status})`);
  await half.dispose();
}

// ---- 6. sign-out and /auth/dev
{
  const erin = await signIn("user_01ERIN", "session_01E1");
  fake.revoked = [];
  const out = await fetchSite(mf, "/auth/logout", { method: "POST", headers: { cookie: erin.session, origin: SITE } });
  await new Promise((r) => setTimeout(r, 200));
  ok(out.status === 200 && /Max-Age=0/.test(setCookieLine(out, "__Host-sb_session") ?? ""), `O1 sign-out clears the cookie (${out.status})`);
  ok((await db.prepare("SELECT COUNT(*) n FROM sessions WHERE provider_sid = 'session_01E1'").first())?.n === 0, "O1 the session row is gone");
  ok(fake.revoked.includes("session_01E1") && fake.revokeAuthBad === 0, `O1 WorkOS asked to end its session, with our key (${fake.revoked})`);
  ok((await me(erin.session)).status === 401, "O1 the cookie no longer works");
  const xsite = await signIn("user_01ERIN", "session_01E2");
  const cross = await fetchSite(mf, "/auth/logout", { method: "POST", headers: { cookie: xsite.session, origin: "https://evil.test" } });
  ok(cross.status === 403 && (await me(xsite.session)).status === 200, `O2 a cross-site sign-out is refused (${cross.status})`);

  const dev = await fetchSite(mf, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: "44444444-4444-4444-8444-444444444444" }) });
  const ds = cookieOf(dev, "__Host-sb_session");
  ok(dev.status === 200 && !!ds && (await me(ds)).status === 200, `D1 /auth/dev still makes a DEV test session (${dev.status})`);
  ok((await db.prepare("SELECT kind FROM sessions WHERE account_id = '44444444-4444-4444-8444-444444444444'").first())?.kind === "dev", "D1 of kind dev");
  const noTok = await fetchSite(mf, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "nope", account_id: "44444444-4444-4444-8444-444444444444" }) });
  ok(noTok.status === 403, `D2 /auth/dev without its token: refused (${noTok.status})`);
  const prodLike = worker(without("SHARE_DEV"));
  await migrate(await prodLike.getD1Database("SHARE_DB"));
  const pd = await fetchSite(prodLike, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: "44444444-4444-4444-8444-444444444444" }) });
  ok(pd.status === 404, `D3 without SHARE_DEV, /auth/dev doesn't exist even with its token bound (${pd.status})`);
  await prodLike.dispose();
}

// ---- 7. session kinds are exclusive across modes; /auth/dev's sessions count only while its gates are on
{
  // (no AUTH_PROVIDER: no sign-in provider at all, only /auth/dev's sessions under DEV's gates)
  const unsetBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test" };
  const seed = async (d, kind, opts = {}) => {
    // (a session token as the site makes it: 32 random bytes, base64url, 43 characters; any other shape is no session)
    const token = randomBytes(32).toString("base64url");
    const acct = crypto.randomUUID();
    await d.prepare("INSERT INTO accounts (account_id, created, disabled) VALUES (?1, 1, ?2)").bind(acct, opts.disabled ? 1 : null).run();
    await d.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?3)").bind(createHash("sha256").update(token).digest("hex"), acct, nowS(), nowS() + 3600, kind, opts.abs ?? (kind === "workos" ? nowS() + 30 * 86400 : null)).run();
    return `__Host-sb_session=${token}`;
  };
  const mine = (m, s) => fetchSite(m, "/api/share/mine", { headers: { cookie: s } });
  const unset = worker(unsetBindings);
  const ldb = await unset.getD1Database("SHARE_DB");
  await migrate(ldb);
  ok((await fetchSite(unset, "/auth/login")).status === 404, "K-M1 no sign-in provider: /auth/login doesn't exist");
  ok((await fetchSite(unset, "/auth/callback?code=x&state=y")).status === 404, "K-M1 no sign-in provider: nor /auth/callback");
  ok((await mine(unset, await seed(ldb, "legacy"))).status === 401, "K-M1 no sign-in provider: an old legacy session never counts");
  ok((await mine(unset, await seed(ldb, "workos"))).status === 401, "K-M1 no sign-in provider: a WorkOS session never counts");
  ok((await mine(unset, await seed(ldb, "dev", { disabled: true }))).status === 401, "K-M1 no sign-in provider: a disabled account's /auth/dev session is refused");
  ok((await mine(unset, await seed(ldb, "dev", { abs: nowS() - 1 }))).status === 401, "K-M1 no sign-in provider: a session past its absolute end is refused");
  ok((await mine(unset, await seed(ldb, "dev"))).status === 200, "K-M2 with DEV's gates on, a /auth/dev session counts");
  const ld = await fetchSite(unset, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: "55555555-5555-4555-8555-555555555555" }) });
  ok(ld.status === 200 && (await ldb.prepare("SELECT kind FROM sessions WHERE account_id = '55555555-5555-4555-8555-555555555555'").first())?.kind === "dev", "K-M2 /auth/dev with no sign-in provider makes a session of kind dev");
  await unset.dispose();
  // (an unknown AUTH_PROVIDER: no session of any kind counts, never a fallback to another mode's)
  const unknown = worker({ ...unsetBindings, AUTH_PROVIDER: "cocalc" }); // (the removed mode's name is now unknown too)
  const kdb = await unknown.getD1Database("SHARE_DB");
  await migrate(kdb);
  const counted = [];
  for (const kind of ["dev", "workos", "legacy", "local"]) if ((await mine(unknown, await seed(kdb, kind, { abs: nowS() + 86400 }))).status !== 401) counted.push(kind);
  ok(counted.length === 0, `K-M4 an unknown AUTH_PROVIDER: no session counts (${counted})`);
  await unknown.dispose();
  const ungated = worker({ ...unsetBindings, SHARE_DEV: "0" });
  const udb = await ungated.getD1Database("SHARE_DB");
  await migrate(udb);
  ok((await mine(ungated, await seed(udb, "dev"))).status === 401, "K-M3 DEV's gates off: a stale /auth/dev session no longer counts (no sign-in provider)");
  await ungated.dispose();
  // ("Sign out everywhere…" is offered only with its own switch, in DEV, where sign-in is WorkOS's: else /api/share/me says
  //  nothing of it)
  const offers = {};
  await Promise.all(Object.entries({ all: {}, "no switch": { SIGN_OUT_EVERYWHERE: "" }, "another value": { SIGN_OUT_EVERYWHERE: "true" }, "not DEV": { SHARE_DEV: "0" }, "no provider": { AUTH_PROVIDER: "" } }).map(async ([name, b]) => {
    const w = worker({ ...bindings, SIGN_OUT_EVERYWHERE: "1", ...b }), d = await w.getD1Database("SHARE_DB");
    await migrate(d);
    const r = await fetchSite(w, "/api/share/me", { headers: { cookie: await seed(d, name === "no provider" ? "dev" : "workos", { abs: nowS() + 86400 }) } }), body = await r.json();
    offers[name] = r.status === 200 && "sign_out_everywhere" in body ? body.sign_out_everywhere : r.status;
    await w.dispose();
  }));
  ok(JSON.stringify(Object.entries(offers).sort()) === JSON.stringify(Object.entries({ all: true, "no switch": 200, "another value": 200, "not DEV": 200, "no provider": 200 }).sort()), `K-M5 sign out everywhere is offered only with its switch, in DEV, with WorkOS's sign-in (${JSON.stringify(offers)})`);
  const wUngated = worker(without("DEV_AUTH_TOKEN"));
  const wdb = await wUngated.getD1Database("SHARE_DB");
  await migrate(wdb);
  ok((await mine(wUngated, await seed(wdb, "dev"))).status === 401, "K-M3 DEV's gates off: a stale /auth/dev session no longer counts (WorkOS mode)");
  ok((await mine(wUngated, await seed(wdb, "workos"))).status === 200, "K-M3 while a WorkOS session there does");
  await wUngated.dispose();
}

// ---- 8. sessions: refresh before use, fencing, the outage grace, local revocation, the barrier, the revoke outbox
{
  const sess = (sid, d = db) => d.prepare("SELECT * FROM sessions WHERE provider_sid = ?1").bind(sid).first();
  const queued = async (sid, d = db) => (await d.prepare("SELECT reason, sid_unknown, attempts, exhausted FROM revoke_outbox WHERE sid = ?1").bind(sid).all()).results;
  const age = (sid, by = 3700) => db.prepare("UPDATE sessions SET validated = ?2, expires = ?3, refresh_failed = NULL WHERE provider_sid = ?1").bind(sid, nowS() - by, nowS() - 1).run();
  const post = (m, path, session, body = {}) => fetchSite(m, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...(session ? { cookie: session } : {}) }, body: JSON.stringify(body) });
  const accountOf = async (sid) => (await sess(sid)).account_id;
  const settle = () => new Promise((r) => setTimeout(r, 250));
  const gate = () => {
    let open;
    const p = new Promise((r) => (open = r));
    return { p, open };
  };

  // the seal itself, in workerd
  const k = () => randomBytes(32).toString("base64");
  const sl = await (await fetchSite(mf, "/__seal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ old: `v1:${k()}`, next: `v2:${k()}` }) })).json();
  ok(sl.oldVersion === "v1" && sl.newVersion === "v2" && sl.rotatedOpensOld === "rt_one" && sl.rotatedOpensNew === "rt_two", `T1 a rotation seals with the new key and still opens the old (${JSON.stringify(sl)})`);
  ok(sl.retiredOpensOld === null, "T1 a retired key's seals no longer open");
  ok(sl.otherSession === null && sl.otherIdentity === null && sl.otherEnv === null && sl.versionSwapped === null, "T1 a seal moved to another session, identity, environment or key version doesn't open");
  ok(sl.freshNonce && sl.malformed.every(Boolean), "T1 every seal has a fresh nonce; a missing, short, colon-less or repeated key is refused");

  // refresh: concurrent requests share one refresh, the token rotates, the session is served
  const e = await signIn("user_01EZRA", "session_01EZ");
  await age("session_01EZ");
  const ct0 = (await sess("session_01EZ")).refresh_ct;
  let g = gate();
  fake.refreshGate = g.p;
  const c0 = fake.refreshCalls;
  const many = Array.from({ length: 6 }, () => me(e.session));
  await settle();
  g.open();
  fake.refreshGate = null;
  const st = (await Promise.all(many)).map((r) => r.status);
  ok(st.every((s) => s === 200) && fake.refreshCalls === c0 + 1, `T2 six concurrent requests past the hour share one refresh and are all served (${st}, ${fake.refreshCalls - c0} refreshes)`);
  const e1 = await sess("session_01EZ");
  const liveE = [...fake.rts.values()].filter((r) => r.sid === "session_01EZ").length;
  ok(e1.refresh_ct !== ct0 && e1.key_version === "v1" && liveE === 1, `T2 the rotated refresh token is stored (sealed), and WorkOS holds exactly one live token for it (${e1.refresh_ct !== ct0} ${e1.key_version} ${liveE})`);
  ok(!JSON.stringify(e1).includes("rt_"), "T2 the stored row holds no refresh token in the clear");

  // a stale refusal, after another refresh rotated the token, ends nothing
  const f = await signIn("user_01FINN", "session_01F1");
  await age("session_01F1");
  const fRow = await sess("session_01F1");
  const fRt = [...fake.rts.entries()].find(([, r]) => r.sid === "session_01F1")[0];
  g = gate();
  fake.refreshGate = g.p;
  const inFlight = me(f.session);
  await settle();
  // (another isolate's refresh wins meanwhile: a new sealed token and validation are in the row; WorkOS then refuses the old token)
  await db.prepare("UPDATE sessions SET refresh_ct = 'rotated-elsewhere', validated = ?2, expires = ?3 WHERE provider_sid = ?1").bind("session_01F1", nowS(), nowS() + 3600).run();
  fake.rts.delete(fRt);
  g.open();
  fake.refreshGate = null;
  const fs = (await inFlight).status;
  ok(fs === 200 && (await sess("session_01F1")) && (await queued("session_01F1")).length === 0, `T3 a stale refusal for a rotated-away token ends nothing; the request goes on with the winner's session (${fs})`);
  ok(fRow.refresh_ct !== "rotated-elsewhere", "T3 (the row really had changed under it)");

  // a refresh that finishes after each kind of local revocation changes nothing and can't bring the session back
  for (const kind of ["logout", "everywhere", "disable"]) {
    const subj = `user_01LATE${kind.toUpperCase()}`, sid = `session_01L${kind.slice(0, 3).toUpperCase()}`;
    const s = await signIn(subj, sid);
    const other = kind === "everywhere" ? await signIn(subj, sid + "B") : null;
    const acct = await accountOf(sid);
    await age(sid);
    g = gate();
    fake.refreshGate = g.p;
    const pending = me(s.session);
    await settle();
    if (kind === "logout") await post(mf, "/auth/logout", s.session);
    if (kind === "everywhere") await post(mf, "/auth/logout-everywhere", other.session);
    if (kind === "disable") await post(mf, "/__disable", null, { account: acct });
    g.open();
    fake.refreshGate = null;
    const r = (await pending).status;
    await settle();
    const left = await db.prepare("SELECT COUNT(*) n FROM sessions WHERE account_id = ?1").bind(acct).first();
    ok(r === 401 && left.n === 0, `T4 a refresh finishing after ${kind}: refused, and no session comes back (${r}, ${left.n})`);
    const q = [...(await queued(sid)), ...(fake.revoked.includes(sid) ? ["delivered"] : [])];
    ok(q.length >= 1, `T4 ${kind}: WorkOS's session is queued for revoking or already revoked (${JSON.stringify(q)})`);
    ok((await me(s.session)).status === 401, `T4 ${kind}: the old cookie stays refused`);
  }

  // the outage grace: from the last good validation, never from a failed attempt
  const h = await signIn("user_01HOPE", "session_01H1");
  await db.prepare("UPDATE sessions SET validated = ?2 WHERE provider_sid = ?1").bind("session_01H1", nowS() - 3590).run();
  let c1 = fake.refreshCalls;
  ok((await me(h.session)).status === 200 && fake.refreshCalls === c1, "T5 inside its hour: served without asking WorkOS");
  await age("session_01H1");
  const vBefore = (await sess("session_01H1")).validated;
  fake.refreshDown = true;
  c1 = fake.refreshCalls;
  ok((await me(h.session)).status === 200 && fake.refreshCalls === c1 + 1, "T5 WorkOS down, past the hour, inside the grace: served after one failed attempt");
  const h1 = await sess("session_01H1");
  ok(h1.validated === vBefore && h1.refresh_failed !== null && h1.expires === Math.min(vBefore + 24 * 3600, h1.abs_expires), `T5 a failed attempt never moves validated; expiry becomes its grace end (${JSON.stringify({ v: h1.validated, e: h1.expires })})`);
  c1 = fake.refreshCalls;
  ok((await me(h.session)).status === 200 && fake.refreshCalls === c1, "T5 within a minute of the failure: not asked again, still served");
  await db.prepare("UPDATE sessions SET validated = ?2, refresh_failed = NULL WHERE provider_sid = ?1").bind("session_01H1", nowS() - 24 * 3600 - 5).run();
  const past = await me(h.session);
  ok(past.status === 503 && (await sess("session_01H1")), `T5 past the grace with WorkOS down: 503 "retry", and the session is kept (${past.status})`);
  await db.prepare("UPDATE sessions SET abs_expires = ?2 WHERE provider_sid = ?1").bind("session_01H1", nowS() - 1).run();
  ok((await me(h.session)).status === 401, "T5 past its absolute end: refused, grace or not");
  await db.prepare("UPDATE sessions SET abs_expires = ?2, validated = ?3, refresh_failed = ?3, expires = ?4 WHERE provider_sid = ?1").bind("session_01H1", nowS() + 86400, nowS() - 3700, nowS() + 3600).run();
  await post(mf, "/auth/logout", h.session);
  ok((await me(h.session)).status === 401 && !(await sess("session_01H1")), "T5 a local sign-out ends it at once, grace or not");
  fake.refreshDown = false;

  // WorkOS refusing, or answering for another user or session, ends the session (its revocation queued)
  const i = await signIn("user_01IRIS", "session_01I1");
  await age("session_01I1");
  for (const [rt, r] of fake.rts) if (r.sid === "session_01I1") fake.rts.delete(rt);
  ok((await me(i.session)).status === 401 && !(await sess("session_01I1")), "T6 WorkOS refusing the refresh ends the session");
  ok((await queued("session_01I1"))[0]?.reason === "refused" || fake.revoked.includes("session_01I1"), "T6 and its WorkOS session is queued for revoking");
  const j = await signIn("user_01JUDE", "session_01J1");
  await age("session_01J1");
  fake.refreshAs = { subject: "user_01SOMEONE", sid: "session_01OTHER" };
  ok((await me(j.session)).status === 401 && !(await sess("session_01J1")), "T6 a refresh answering for another user or session ends it; it never moves the session");
  fake.refreshAs = null;
  const k1s = await signIn("user_01KAI", "session_01K1");
  const k2s = await signIn("user_01KIM", "session_01K2");
  await db.prepare("UPDATE sessions SET refresh_ct = (SELECT refresh_ct FROM sessions WHERE provider_sid = 'session_01K1') WHERE provider_sid = 'session_01K2'").run();
  await age("session_01K2");
  ok((await me(k2s.session)).status === 401 && (await me(k1s.session)).status === 200, "T6 a sealed token copied into another session doesn't open there: that session ends, the original is untouched");

  // sign-out everywhere is a barrier: a sign-in that started before it can't make a session, even finishing after
  const before = await begin(mf, "/x");
  const m1 = await signIn("user_01MAYA", "session_01M1");
  await post(mf, "/auth/logout-everywhere", m1.session);
  const late = await finish(before, "user_01MAYA", "session_01M0");
  await settle();
  ok(late.status === 403 && !cookieOf(late, "__Host-sb_session"), `T7 a sign-in started before sign-out everywhere is refused, though it finishes after (${late.status})`);
  ok((await queued("session_01M0")).length === 1 || fake.revoked.includes("session_01M0"), "T7 and the session WorkOS made for it is queued for revoking");
  const after = await signIn("user_01MAYA", "session_01M2");
  ok(after.session && (await me(after.session)).status === 200, "T7 a sign-in started after the barrier stands");

  // at most SESSIONS_MAX sessions: the evicted one's WorkOS session is queued
  fake.revokeDown = true;
  for (let n = 0; n < 21; n++) await signIn("user_01NOEL", `session_01N${String(n).padStart(2, "0")}`);
  ok((await db.prepare("SELECT COUNT(*) n FROM sessions WHERE provider_sid LIKE 'session_01N%'").first()).n === 20 && (await queued("session_01N00"))[0]?.reason === "evicted", "T8 a 21st session evicts the oldest, whose WorkOS session is queued in the same batch");

  // delivery: retried with backoff, then kept as exhausted, never dropped
  for (let n = 0; n < 8; n++) {
    await db.prepare("UPDATE revoke_outbox SET next_at = 0 WHERE sid = 'session_01N00'").run();
    await fetchSite(mf, "/__drain", { method: "POST" });
  }
  const ex = (await queued("session_01N00"))[0];
  ok(ex?.attempts === 8 && ex?.exhausted === 1, `T8 a revoke failing 8 times is kept as exhausted (${JSON.stringify(ex)})`);
  const counts0 = await (await fetchSite(mf, "/__outbox")).json();
  ok(counts0.exhausted >= 1, `T8 and counted for the admin page (${JSON.stringify(counts0)})`);
  const lo = await signIn("user_01OTTO", "session_01O1");
  ok((await post(mf, "/auth/logout", lo.session)).status === 200 && (await queued("session_01O1")).length === 1, "T8 a sign-out with WorkOS down still signs out; the revoke stays queued, never claimed done");
  fake.revokeDown = false;
  await db.prepare("UPDATE revoke_outbox SET next_at = 0 WHERE sid = 'session_01O1'").run();
  await fetchSite(mf, "/__drain", { method: "POST" });
  ok((await queued("session_01O1")).length === 0 && fake.revoked.includes("session_01O1"), "T8 once WorkOS answers, the revoke is delivered and its row (its slot) goes");

  // the sweep: a session past its absolute end keeps its slot until its revoke is queued; a pending exchange that
  // never finished becomes an outbox row whose sid is unknown
  const p1 = await signIn("user_01PIA", "session_01P1");
  await db.prepare("UPDATE sessions SET abs_expires = ?2 WHERE provider_sid = ?1").bind("session_01P1", nowS() - 10).run();
  const usedBefore = (await (await fetchSite(mf, "/__outbox")).json()).used;
  ok((await me(p1.session)).status === 401 && (await sess("session_01P1")), "T9 past its absolute end it can't be used, but its row (and slot) stays until the sweep");
  ok((await (await fetchSite(mf, "/__outbox")).json()).used === usedBefore, "T9 expiry alone frees no slot");
  await db.prepare("INSERT INTO pending_exchanges (id, started, expires) VALUES ('dead-exchange', ?1, ?2)").bind(nowS() - 600, nowS() - 400).run();
  const unknownBefore = (await (await fetchSite(mf, "/__outbox")).json()).unknown;
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  ok(!(await sess("session_01P1")) && fake.revoked.includes("session_01P1"), "T9 the sweep removes it, queuing (and here delivering) its revoke");
  const after9 = await (await fetchSite(mf, "/__outbox")).json();
  ok(after9.unknown === unknownBefore + 1 && !(await db.prepare("SELECT 1 FROM pending_exchanges WHERE id = 'dead-exchange'").first()), "T9 a pending exchange that never finished is kept as sid-unknown, never freed");

  // an exchange whose answer is lost after sending: a session may exist at WorkOS, so its slot is kept, sid unknown
  const u0 = (await (await fetchSite(mf, "/__outbox")).json()).unknown;
  const lost = await signIn("user_01QUIN", "session_01Q1", { garbage: true });
  ok(lost.cb.status === 503 && (await (await fetchSite(mf, "/__outbox")).json()).unknown === u0 + 1, `T10 an unreadable exchange answer: refused, its slot kept as sid-unknown (${lost.cb.status})`);
  const noRt = await signIn("user_01RAE", "session_01R1", { noRefresh: true });
  await settle();
  ok(noRt.cb.status === 401 && !noRt.session && ((await queued("session_01R1")).length === 1 || fake.revoked.includes("session_01R1")), "T10 a sign-in without a refresh token can't be kept valid: refused, its WorkOS session queued");
}

// ---- 9. capacity: no WorkOS session exists without room to revoke it
{
  const small = worker({ ...bindings, REVOKE_CAPACITY: "3" });
  const sdb = await small.getD1Database("SHARE_DB");
  await migrate(sdb);
  const used = async () => (await (await fetchSite(small, "/__outbox")).json()).used;
  const signInAt = async (subject, sid, opts = {}) => {
    const b = await begin(small, "/x");
    const code = b64url(Buffer.from(Math.random().toString()));
    fake.codes.set(code, { subject, sid, challenge: b.to.searchParams.get("code_challenge"), ...opts });
    const cb = await fetchSite(small, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
    return { cb, session: cookieOf(cb, "__Host-sb_session") };
  };
  const post = (path, session, body = {}) => fetchSite(small, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...(session ? { cookie: session } : {}) }, body: JSON.stringify(body) });
  fake.revokeDown = true;
  const a = await signInAt("user_01CAPA", "session_01CA");
  const b2 = await signInAt("user_01CAPB", "session_01CB");
  // (an account to disable, while it still has room)
  const c3 = await signInAt("user_01CAPC", "session_01CC");
  ok(a.session && b2.session && c3.session && (await used()) === 3, "C1 three sign-ins fill a capacity of three");
  const calls = fake.authCalls;
  const full = await signInAt("user_01CAPD", "session_01CD");
  ok(full.cb.status === 503 && fake.authCalls === calls, `C1 at capacity a sign-in is refused before WorkOS is asked (${full.cb.status})`);
  ok((await post("/auth/logout", a.session)).status === 200 && (await used()) === 3, "C2 at capacity a sign-out still signs out; its slot becomes its queued revoke");
  ok((await signInAt("user_01CAPE", "session_01CE")).cb.status === 503, "C2 so a new sign-in is still refused while the revoke is queued");
  ok((await post("/auth/logout-everywhere", b2.session)).status === 200 && (await used()) === 3, "C2 sign-out everywhere at capacity revokes locally and keeps its obligation");
  // (room for one: the reserved slot of a sign-in refused after the exchange holds its revoke)
  fake.revokeDown = false;
  await sdb.prepare("UPDATE revoke_outbox SET next_at = 0").run();
  await fetchSite(small, "/__drain", { method: "POST" });
  ok((await used()) === 1, `C3 delivered revokes free their slots (${await used()})`);
  const cAcct = (await sdb.prepare("SELECT account_id FROM sessions WHERE provider_sid = 'session_01CC'").first()).account_id;
  fake.revokeDown = true;
  await post("/__disable", null, { account: cAcct });
  const dis = await signInAt("user_01CAPC", "session_01CC2");
  ok(dis.cb.status === 403 && (await sdb.prepare("SELECT COUNT(*) n FROM revoke_outbox WHERE sid = 'session_01CC2'").first()).n === 1, `C3 a disabled account's sign-in, refused after the exchange, queues WorkOS's session in its reserved slot (${dis.cb.status})`);
  ok((await used()) <= 3, `C3 the sum never exceeds the capacity (${await used()})`);
  fake.revokeDown = false;
  await small.dispose();
}

// ---- 10. the security review's cases: a swept reservation, a stale drain, the cookie, the clock after awaits,
// local sign-out everywhere, and what counts as a refusal or a delivery
{
  const sess = (sid) => db.prepare("SELECT * FROM sessions WHERE provider_sid = ?1").bind(sid).first();
  const used = async () => (await (await fetchSite(mf, "/__outbox")).json()).used;
  const settle = () => new Promise((r) => setTimeout(r, 200));
  const post = (path, session) => fetchSite(mf, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...(session ? { cookie: session } : {}) }, body: "{}" });

  // SLOT1: a callback whose reservation the sweep took while WorkOS was answering makes no session and no second slot;
  // the exchange's sid-unknown row now names the WorkOS session, in the same slot
  fake.revokeDown = true;
  for (const outcome of ["success", "token-refused", "code-refused"]) {
    const sid = `session_01SW${outcome.slice(0, 4).toUpperCase()}`;
    let open;
    const hold = new Promise((r) => (open = r));
    const b = await begin(mf);
    const opts = outcome === "token-refused" ? { gate: hold, token: "not.a.token" } : outcome === "code-refused" ? { gate: hold, gateFirst: true } : { gate: hold };
    const code = b64url(Buffer.from(Math.random().toString()));
    if (outcome !== "code-refused") fake.codes.set(code, { subject: `user_01SW${outcome.length}`, sid, challenge: b.to.searchParams.get("code_challenge"), ...opts });
    else fake.codes.set(code, { subject: "user_01SWX", sid, challenge: "wrong-challenge", ...opts });
    const late = fetchSite(mf, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
    await settle();
    const pend = (await db.prepare("SELECT id FROM pending_exchanges").all()).results;
    const used0 = await used();
    await db.prepare("UPDATE pending_exchanges SET expires = 0").run();
    await fetchSite(mf, "/__scheduled", { method: "POST" });
    const used1 = await used();
    open();
    const r = await late;
    const used2 = await used();
    const row = await db.prepare("SELECT sid, sid_unknown, reason FROM revoke_outbox WHERE exchange_id = ?1").bind(pend[0]?.id ?? "").first();
    if (outcome === "success") {
      ok(r.status === 503 && !cookieOf(r, "__Host-sb_session") && !(await sess(sid)), `X1 a callback finishing after its reservation was swept makes no session (${r.status})`);
      ok(used1 === used0 && used2 === used1 && row?.sid === sid && row?.sid_unknown === 0, `X1 and the exchange's one slot now names its WorkOS session (${used0} ${used1} ${used2} ${JSON.stringify(row)})`);
    } else if (outcome === "token-refused") {
      ok(r.status === 401 && used2 === used1 && row?.sid_unknown === 1, `X1 a swept callback whose token fails keeps its one sid-unknown slot (${r.status} ${used1} ${used2} ${JSON.stringify(row)})`);
    } else {
      ok(r.status === 400 && used2 === used1 - 1 && !row, `X1 a swept callback whose code WorkOS refused frees its slot: no session was made (${r.status} ${used1} ${used2})`);
    }
  }
  fake.revokeDown = false;

  // DRAIN2: a drain claims each row before sending; a drain finishing late can't complete a newer obligation
  {
    const iso = worker(bindings);
    const idb = await iso.getD1Database("SHARE_DB");
    await migrate(idb);
    await idb.prepare("INSERT INTO revoke_outbox (sid, reason, created, next_at) VALUES ('session_01DROLD', 'test', 0, 0)").run();
    const oldId = (await idb.prepare("SELECT id FROM revoke_outbox").first()).id;
    let release, entered;
    const entry = new Promise((r) => (entered = r));
    fake.revokeEntered = entered;
    fake.revokeGate = new Promise((r) => (release = r));
    const slow = fetchSite(iso, "/__drain", { method: "POST" });
    await entry;
    fake.revokeGate = null;
    fake.revokeEntered = null;
    const second = await (await fetchSite(iso, "/__drain", { method: "POST" })).json();
    ok(second.delivered === 0 && second.failed === 0, `X2 a second drain skips a row another drain has claimed (${JSON.stringify(second)})`);
    // (the old obligation goes another way meanwhile, an admin resolving it, and a new one arrives)
    await idb.prepare("DELETE FROM revoke_outbox WHERE id = ?1").bind(oldId).run();
    await idb.prepare("INSERT INTO revoke_outbox (sid, reason, created, next_at) VALUES ('session_01DRNEW', 'test', 0, 0)").run();
    const newId = (await idb.prepare("SELECT id FROM revoke_outbox").first()).id;
    release();
    await slow;
    const rows = (await idb.prepare("SELECT sid FROM revoke_outbox").all()).results.map((x) => x.sid);
    ok(newId !== oldId && rows.join() === "session_01DRNEW", `X2 ids are never reused, and the late drain leaves the new obligation in place (${oldId} ${newId} ${rows})`);
    await iso.dispose();
  }

  // TIME4: a refresh that crosses the grace end while WorkOS is down is decided on the clock after it returns
  {
    const h = await signIn("user_01TIME", "session_01TM");
    await db.prepare("UPDATE sessions SET validated = ?2, expires = ?2 + 3600, refresh_failed = NULL WHERE provider_sid = ?1").bind("session_01TM", nowS() - 24 * 3600 + 2).run();
    let release;
    fake.refreshGate = new Promise((r) => (release = r));
    fake.refreshDown = true;
    const req = me(h.session);
    await new Promise((r) => setTimeout(r, 2300));
    release();
    const r = await req;
    fake.refreshGate = null;
    fake.refreshDown = false;
    ok(r.status === 503 && (await sess("session_01TM")), `X3 the grace ending during the refresh: 503, not served, the row kept (${r.status})`);
  }

  // LOCAL5: sign-out everywhere with the only cookie past its grace and WorkOS down: local, at once, no refresh
  {
    const q = await signIn("user_01LOCAL", "session_01LC");
    await db.prepare("UPDATE sessions SET validated = ?2, expires = ?2 + 3600, refresh_failed = NULL WHERE provider_sid = ?1").bind("session_01LC", nowS() - 24 * 3600 - 10).run();
    fake.refreshDown = true;
    const calls = fake.refreshCalls;
    const r = await post("/auth/logout-everywhere", q.session);
    fake.refreshDown = false;
    ok(r.status === 200 && !(await sess("session_01LC")) && fake.refreshCalls === calls, `X4 sign-out everywhere past the grace, WorkOS down: done locally without asking WorkOS (${r.status}, ${fake.refreshCalls - calls} refreshes)`);
  }

  // STATUS6: only WorkOS's invalid_grant ends a session; an uncertain exchange keeps its slot; a 404 isn't a delivery
  for (const [status, body, what] of [[408, "", "408"], [401, '{"error":"invalid_client"}', "401 (our client)"], [400, '{"error":"invalid_request"}', "400 other than invalid_grant"]]) {
    const sid = `session_01ST${status}${what.length}`;
    const s = await signIn(`user_01ST${status}${what.length}`, sid);
    await db.prepare("UPDATE sessions SET validated = ?2, expires = ?2 + 3600, refresh_failed = NULL WHERE provider_sid = ?1").bind(sid, nowS() - 3700).run();
    fake.refreshStatus = { status, body };
    const r = await me(s.session);
    fake.refreshStatus = null;
    ok(r.status === 200 && (await sess(sid))?.refresh_failed !== null, `X5 a refresh answered ${what}: treated as WorkOS unavailable, served in grace, the session kept (${r.status})`);
  }
  {
    const sid = "session_01STIG";
    const s = await signIn("user_01STIG", sid);
    await db.prepare("UPDATE sessions SET validated = ?2, expires = ?2 + 3600, refresh_failed = NULL WHERE provider_sid = ?1").bind(sid, nowS() - 3700).run();
    fake.refreshStatus = { status: 400, body: '{"error":"invalid_grant","error_description":"Session has already ended."}' };
    const r = await me(s.session);
    fake.refreshStatus = null;
    ok(r.status === 401 && !(await sess(sid)), `X5 WorkOS's invalid_grant ends the session (${r.status})`);
  }
  for (const st of [500, 429, 408]) {
    const u0 = (await (await fetchSite(mf, "/__outbox")).json()).unknown;
    const s = await signIn(`user_01EX${st}`, `session_01EX${st}`, { failAfter: st });
    ok(s.cb.status === 503 && (await (await fetchSite(mf, "/__outbox")).json()).unknown === u0 + 1, `X5 an exchange answered ${st} keeps its slot as sid-unknown: WorkOS may have made a session (${s.cb.status})`);
  }
  {
    const lo = await signIn("user_01R404", "session_01R4");
    fake.revoke404 = true;
    await post("/auth/logout", lo.session);
    await settle();
    await db.prepare("UPDATE revoke_outbox SET next_at = 0, claim = NULL WHERE sid = 'session_01R4'").run();
    await fetchSite(mf, "/__drain", { method: "POST" });
    fake.revoke404 = false;
    const q = (await db.prepare("SELECT attempts FROM revoke_outbox WHERE sid = 'session_01R4'").first());
    ok(q && q.attempts >= 1, `X5 a revoke answered 404 (a route that isn't there) stays queued, never counted as delivered (${JSON.stringify(q)})`);
  }
}

// ---- 11. guards a row must see on its own: the state compare, the callback's origin, unavailable never invalid, one
// shared key fetch, the streamed key-set cap, the state cleanup's paging
{
  const statesN = async () => (await db.prepare("SELECT COUNT(*) n FROM auth_states").first()).n;
  const codeFor = (b, subject, sid, opts = {}) => {
    const code = b64url(Buffer.from(Math.random().toString()));
    fake.codes.set(code, { subject, sid, challenge: b.to.searchParams.get("code_challenge"), ...opts });
    return code;
  };

  // the state compare: a code WorkOS would accept, with a state that isn't this sign-in's
  const b = await begin();
  const code = codeFor(b, "user_01GSTATE", "session_01GS");
  const calls = fake.authCalls, states = await statesN();
  const wrong = await fetchSite(mf, `/auth/callback?code=${code}&state=nope`, { headers: { cookie: b.oauth } });
  ok(wrong.status === 400 && fake.authCalls === calls && (await statesN()) === states && !cookieOf(wrong, "__Host-sb_session"), `G1 a valid code with another sign-in's state: refused before WorkOS is asked, its state not spent, no session (${wrong.status}, ${fake.authCalls - calls} exchanges)`);

  // the callback's origin: another origin is refused, and WorkOS isn't asked
  const b2 = await begin();
  const code2 = codeFor(b2, "user_01GORIG", "session_01GO");
  const calls2 = fake.authCalls;
  const other = await fetchSite(mf, `https://elsewhere.test/auth/callback?code=${code2}&state=${b2.to.searchParams.get("state")}`, { headers: { cookie: b2.oauth } });
  ok(other.status === 404 && fake.authCalls === calls2 && !cookieOf(other, "__Host-sb_session"), `G2 the callback on another origin: 404, WorkOS not asked (${other.status})`);

  // the token check unavailable at the callback: 503, never 401
  fake.jwksDown = true;
  await verify("a.b.c", { fresh: true });
  const down = await signIn("user_01GJWKS", "session_01GJ");
  fake.jwksDown = false;
  await verify("a.b.c", { fresh: true });
  ok(down.cb.status === 503 && !down.session, `G3 WorkOS's keys unreachable at the callback: 503 (unavailable), not 401 (${down.cb.status})`);

  // an exchange answered 429: unavailable (503), not a refused code (400)
  fake.authStatus = 429;
  const busy = await signIn("user_01G429", "session_01G4");
  fake.authStatus = 0;
  ok(busy.cb.status === 503 && !busy.session, `G4 the exchange answered 429: 503 (unavailable), not 400 (${busy.cb.status})`);

  // one key fetch shared: a fresh cache, a slow key set, eight concurrent checks
  const good = claimsFor("user_01GSHARE", "session_01GH");
  let open;
  fake.jwksGate = new Promise((r) => (open = r));
  fake.jwksFetches = 0;
  const first = verify(sign(good), { fresh: true });
  await new Promise((r) => setTimeout(r, 100));
  const rest = Array.from({ length: 7 }, () => verify(sign(good)));
  await new Promise((r) => setTimeout(r, 100));
  open();
  fake.jwksGate = null;
  const all = await Promise.all([first, ...rest]);
  ok(all.every((v) => v.ok) && fake.jwksFetches === 1, `G6 eight concurrent checks on a fresh cache share one key fetch (${fake.jwksFetches} fetches)`);

  // the streamed cap: a chunked key set over 64 KiB with no content-length is refused, as unavailable
  fake.jwksHuge = true;
  const huge = await verify(sign(good), { fresh: true });
  fake.jwksHuge = false;
  await verify("a.b.c", { fresh: true });
  ok(!huge.ok && huge.kind === "unavailable", `G7 a streamed key set over 64 KiB without content-length: refused, unavailable (${JSON.stringify(huge)})`);

  // the scheduled state cleanup pages through more than one page of expired states
  const old = nowS() - 3600;
  for (let i = 0; i < 1500; i += 250) await db.prepare(`INSERT INTO auth_states (nonce_hash, expires) VALUES ${Array.from({ length: 250 }, (_, j) => `('old-${i + j}', ${old})`).join(",")}`).run();
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  ok((await db.prepare("SELECT COUNT(*) n FROM auth_states WHERE nonce_hash LIKE 'old-%'").first()).n === 0, "G8 the scheduled cleanup removes 1,500 expired states, past its first page");
}

// ---- 12. the second test review's cases: refresh answers without a usable token or with an unverifiable one, a lost
// exchange connection, a short refresh-token key, a malformed session id
{
  const sess = (sid) => db.prepare("SELECT * FROM sessions WHERE provider_sid = ?1").bind(sid).first();
  const counts = async () => (await fetchSite(mf, "/__outbox")).json();
  const pastHour = (sid) => db.prepare("UPDATE sessions SET validated = ?2, expires = ?2 + 3600, refresh_failed = NULL WHERE provider_sid = ?1").bind(sid, nowS() - 3700).run();

  // a refresh answered with no, or an empty, refresh token: unavailable (served in grace), never resealed with nothing
  for (const how of ["missing", "empty"]) {
    const sid = `session_01NR${how.slice(0, 3).toUpperCase()}`;
    const s = await signIn(`user_01NR${how.slice(0, 3).toUpperCase()}`, sid);
    await pastHour(sid);
    const ct = (await sess(sid)).refresh_ct;
    fake.refreshNoRt = how;
    const r = await me(s.session);
    fake.refreshNoRt = null;
    const row = await sess(sid);
    ok(r.status === 200 && row.refresh_ct === ct && row.refresh_failed !== null, `Y1 a refresh answered with ${how} refresh token: unavailable, served in grace, the stored token kept (${r.status})`);
  }

  // a refreshed access token that doesn't verify (a key WorkOS doesn't publish): the session ends, its revoke queued
  {
    const s = await signIn("user_01BADSIG", "session_01BS");
    await pastHour("session_01BS");
    fake.refreshSignWith = stranger.privateKey;
    const r = await me(s.session);
    fake.refreshSignWith = null;
    const q = await db.prepare("SELECT reason FROM revoke_outbox WHERE sid = 'session_01BS'").first();
    ok(r.status === 401 && !(await sess("session_01BS")) && (q?.reason === "refresh-invalid" || fake.revoked.includes("session_01BS")), `Y2 a refreshed token that fails verification ends the session, its revoke queued (${r.status}, ${JSON.stringify(q)})`);
  }

  // no answer to the exchange within its deadline (the fetch fails): a session may exist, so the slot stays, sid unknown
  {
    const u0 = (await counts()).unknown;
    const s = await signIn("user_01DROP", "session_01DR", { drop: true });
    ok(s.cb.status === 503 && !s.session && (await counts()).unknown === u0 + 1, `Y3 the exchange answered nothing within its deadline: 503, its slot kept as sid-unknown (${s.cb.status})`);
  }

  // a refresh WorkOS answered, rotating the token, whose access token can't be verified (WorkOS's keys unreachable):
  // the replacement is kept, nothing else moves, and past the retry interval the session recovers with it.  The kept
  // token is still checked (another subject's answer ends the session), and only under the refresh fence
  {
    const keysDown = async (down) => {
      fake.jwksDown = down;
      await verify("a.b.c", { fresh: true });
    };
    const emailAt = async (row) => (await db.prepare("SELECT email_at FROM identities WHERE identity_id = ?1").bind(row.identity_id).first()).email_at;
    const outboxed = async (sid) => (await db.prepare("SELECT reason FROM revoke_outbox WHERE sid = ?1").bind(sid).all()).results.map((q) => q.reason);
    // (a session past its hour whose refresh is answered while the keys are down)
    const rotatedUnverified = async (subject, sid) => {
      const s = await signIn(subject, sid);
      await pastHour(sid);
      const before = await sess(sid);
      const e0 = await emailAt(before);
      await keysDown(true);
      const r = await me(s.session);
      const mid = await sess(sid);
      const e1 = await emailAt(before);
      await keysDown(false);
      return { s, before, mid, r, emailKept: e1 === e0 };
    };
    const pastRetry = (sid) => db.prepare("UPDATE sessions SET refresh_failed = ?2 WHERE provider_sid = ?1").bind(sid, nowS() - 61).run();

    const k = await rotatedUnverified("user_01KEYSDOWN", "session_01KD");
    const live = [...fake.rts.values()].filter((x) => x.sid === "session_01KD").length;
    ok(k.r.status === 200 && k.mid.refresh_ct !== k.before.refresh_ct && live === 1, `Y5 keys unreachable after WorkOS rotated the token: served in grace, the replacement kept (${k.r.status}, ${live} live)`);
    ok(k.mid.validated === k.before.validated && k.mid.refresh_failed !== null && k.mid.expires === Math.min(k.before.validated + 24 * 3600, k.mid.abs_expires) && k.emailKept, `Y5 and as an outage: validated and the email don't move, expiry is the grace end (${JSON.stringify({ v: k.mid.validated, e: k.mid.expires })})`);
    await pastRetry("session_01KD");
    const back = await me(k.s.session);
    const kr = await sess("session_01KD");
    ok(back.status === 200 && kr && kr.validated > k.before.validated && kr.refresh_failed === null && kr.refresh_ct !== k.mid.refresh_ct && (await outboxed("session_01KD")).length === 0, `Y5 past the retry interval with the keys back: the kept token refreshes, validated moves, nothing ends (${back.status})`);

    // the kept token's next answer is checked as any: another subject's ends the session
    const m = await rotatedUnverified("user_01KEYSMIS", "session_01KM");
    await pastRetry("session_01KM");
    fake.refreshAs = { subject: "user_01SOMEONE", sid: "session_01KM" };
    const mis = await me(m.s.session);
    fake.refreshAs = null;
    const mq = await outboxed("session_01KM");
    ok(m.r.status === 200 && mis.status === 401 && !(await sess("session_01KM")) && (mq.includes("refresh-mismatch") || fake.revoked.includes("session_01KM")), `Y6 the kept token's next refresh answered for another subject: the session ends, its revoke queued (${m.r.status}, ${mis.status})`);

    // another isolate's refresh wins while this one is in flight: the fence holds, the winner's token isn't overwritten
    const f = await signIn("user_01KEYSFEN", "session_01KF");
    await pastHour("session_01KF");
    let open;
    fake.refreshGate = new Promise((r) => (open = r));
    await keysDown(true);
    const inFlight = me(f.session);
    await new Promise((r) => setTimeout(r, 250));
    await db.prepare("UPDATE sessions SET refresh_ct = 'rotated-elsewhere', validated = ?2, expires = ?3 WHERE provider_sid = ?1").bind("session_01KF", nowS(), nowS() + 3600).run();
    open();
    fake.refreshGate = null;
    const fst = (await inFlight).status;
    await keysDown(false);
    const f1 = await sess("session_01KF");
    ok(fst === 200 && f1?.refresh_ct === "rotated-elsewhere" && f1.refresh_failed === null, `Y7 another refresh won while an unverifiable one was in flight: the fence holds, the winner's token stands (${fst}, ${JSON.stringify({ row: !!f1, ct: f1?.refresh_ct === "rotated-elsewhere", failed: f1?.refresh_failed })})`);
  }

  // a refresh-token key of 16 bytes (AES-128) is refused: no sealing possible, so sign-in is unavailable before WorkOS
  {
    const short = worker({ ...bindings, REFRESH_KEYS: `v1:${randomBytes(16).toString("base64")}` });
    await migrate(await short.getD1Database("SHARE_DB"));
    const calls = fake.authCalls;
    const r = await fetchSite(short, "/auth/login?return=/x");
    ok(r.status === 503 && !r.headers.get("location") && fake.authCalls === calls, `Y5 a 16-byte refresh-token key: sign-in unavailable (503) before WorkOS is asked (${r.status})`);
    await short.dispose();
  }
  // the callback too: a valid state and code arriving where REFRESH_KEYS can't be parsed get 503 before WorkOS is asked,
  // with no slot reserved and the state not spent (it then still finishes where the keys are usable)
  {
    const broken = worker({ ...bindings, REFRESH_KEYS: "nocolon" });
    const bdb = await broken.getD1Database("SHARE_DB");
    await migrate(bdb);
    const b = await begin(mf);
    const code = b64url(Buffer.from(Math.random().toString()));
    fake.codes.set(code, { subject: "user_01KEYSCB", sid: "session_01KEYSCB", challenge: b.to.searchParams.get("code_challenge") });
    const calls = fake.authCalls;
    const r = await fetchSite(broken, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
    const left = await bdb.prepare("SELECT (SELECT COUNT(*) FROM pending_exchanges) AS pending, (SELECT COUNT(*) FROM auth_states) AS states, (SELECT COUNT(*) FROM sessions) AS sessions").first();
    ok(r.status === 503 && fake.authCalls === calls && left.pending === 0 && left.states === 0 && left.sessions === 0, `Y5b a callback under an unparseable REFRESH_KEYS: 503 before WorkOS is asked, no slot, state not spent (${r.status}, calls ${fake.authCalls - calls}, ${JSON.stringify(left)})`);
    await broken.dispose();
    const done = await fetchSite(mf, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth } });
    ok(done.status === 302 && !!cookieOf(done, "__Host-sb_session"), `Y5b the same state and code then finish where the keys are usable (${done.status})`);
  }

  // a refused token whose session id is malformed: its slot holds sid-unknown, never that string
  {
    const h = b64url(JSON.stringify({ alg: "RS256", kid: "k1" })), pl = b64url(JSON.stringify({ ...claimsFor("user_01MALF", "x"), sid: "session_bad sid!" }));
    const u0 = (await counts()).unknown;
    const s = await signIn("user_01MALF", "session_01MF", { token: `${h}.${pl}.${b64url("nosig")}` });
    const bad = await db.prepare("SELECT COUNT(*) n FROM revoke_outbox WHERE sid = 'session_bad sid!'").first();
    ok(s.cb.status === 401 && bad.n === 0 && (await counts()).unknown === u0 + 1, `Y6 a refused token with a malformed session id queues sid-unknown, never the string (${s.cb.status}, ${bad.n})`);
  }
}

// ---- 13. an identity's verified email: only WorkOS's own answer for the token's subject, only when verified, exact
// (trimmed, lowercased), written in the sign-in's batch and at each refresh, cleared by anything else; nothing else sets it
{
  const emailOf = async (subject) => await db.prepare("SELECT email, email_at FROM identities WHERE subject = ?1").bind(subject).first();
  const pastHour = (sid) => db.prepare("UPDATE sessions SET validated = ?2, expires = ?2 + 3600, refresh_failed = NULL WHERE provider_sid = ?1").bind(sid, nowS() - 3700).run();
  const refreshNow = async (sid, session) => {
    await pastHour(sid);
    return me(session);
  };
  const u = (id, email, email_verified) => ({ id, ...(email === undefined ? {} : { email }), ...(email_verified === undefined ? {} : { email_verified }) });

  const a = await signIn("user_01EMAIL1", "session_01EM1", { user: u("user_01EMAIL1", "  Alice.Smith@Example.TEST ", true) });
  const ea = await emailOf("user_01EMAIL1");
  ok(a.cb.status === 302 && ea?.email === "alice.smith@example.test" && Number.isSafeInteger(ea.email_at) && Math.abs(ea.email_at - nowS()) < 30, `E1 a verified address at sign-in: stored trimmed and lowercased, with its time (${a.cb.status}, ${JSON.stringify(ea)})`);
  for (const [k, user, what] of [
    ["E2", u("user_01EMAIL2", "bob@example.test", false), "email_verified false"],
    ["E3", u("user_01EMAIL3", "carl@example.test"), "email_verified missing"],
    ["E4", u("user_01EMAIL4", "dora@example.test", "true"), "email_verified the string \"true\""],
    ["E5", u("user_01SOMEONEELSE", "eve@example.test", true), "another user's verified address (user.id isn't the token's subject)"],
    ["E6", null, "no user in WorkOS's answer"],
  ]) {
    const subject = k === "E5" ? "user_01EMAIL5" : k === "E6" ? "user_01EMAIL6" : user.id;
    const r = await signIn(subject, `session_${k}`, { user });
    const e = await emailOf(subject);
    ok(r.cb.status === 302 && e && e.email === null, `${k} ${what}: the sign-in stands, no address stored (${r.cb.status}, ${JSON.stringify(e)})`);
  }
  for (const [i, bad] of ["a b@example.test", "no-at.example.test", "a@b@example.test", "@example.test", "a@", "tab\t@example.test", "x".repeat(310) + "@example.test"].entries()) {
    const subject = `user_01BADEMAIL${i}`;
    await signIn(subject, `session_01BE${i}`, { user: u(subject, bad, true) });
    ok((await emailOf(subject))?.email === null, `E7 a malformed verified address is never stored (${JSON.stringify(bad.slice(0, 24))})`);
  }

  // a later sign-in replaces it, a later unverified one clears it
  const a2 = await signIn("user_01EMAIL1", "session_01EM1b", { user: u("user_01EMAIL1", "alice.new@example.test", true) });
  ok(a2.cb.status === 302 && (await emailOf("user_01EMAIL1")).email === "alice.new@example.test", "E8 a later sign-in with another verified address replaces it");
  // (the account menu: /api/share/me says who is signed in, from the identity's verified address)
  const meA2 = await (await me(a2.session)).json();
  ok(meA2.email === "alice.new@example.test", `E8 /api/share/me names the signed-in account by its verified address (${JSON.stringify(meA2.email)})`);
  const a3 = await signIn("user_01EMAIL1", "session_01EM1c", { user: u("user_01EMAIL1", "alice.new@example.test", false) });
  ok(a3.cb.status === 302 && (await emailOf("user_01EMAIL1")).email === null, "E8 a later sign-in whose address is no longer verified clears it");
  ok((await (await me(a3.session)).json()).email == null, "E8 ...and /api/share/me then names no address: never an unverified one");

  // a refresh: WorkOS's answer for the same user sets, changes or clears it; an outage changes nothing
  const r = await signIn("user_01EMAILR", "session_01EMR", { user: u("user_01EMAILR", "rita@example.test", true) });
  const t0 = (await emailOf("user_01EMAILR")).email_at;
  await db.prepare("UPDATE identities SET email_at = email_at - 100 WHERE subject = 'user_01EMAILR'").run();
  fake.refreshUser = (x) => u(x.subject, "Rita.Changed@Example.TEST", true);
  const r1 = await refreshNow("session_01EMR", r.session);
  const e1 = await emailOf("user_01EMAILR");
  ok(r1.status === 200 && e1.email === "rita.changed@example.test" && e1.email_at >= t0, `E9 a refresh with a changed verified address: stored, its time moved (${r1.status}, ${JSON.stringify(e1)})`);
  for (const [k, f, what] of [
    ["E10", (x) => u(x.subject, "rita.changed@example.test", false), "no longer verified"],
    ["E11", (x) => u("user_01SOMEONEELSE", "rita.changed@example.test", true), "another user's"],
    ["E12", () => undefined, "no user in the answer"],
  ]) {
    await db.prepare("UPDATE identities SET email = 'rita.changed@example.test' WHERE subject = 'user_01EMAILR'").run();
    fake.refreshUser = f;
    const rr = await refreshNow("session_01EMR", r.session);
    ok(rr.status === 200 && (await emailOf("user_01EMAILR")).email === null, `${k} a refresh whose answer is ${what}: the stored address is cleared (${rr.status})`);
  }
  await db.prepare("UPDATE identities SET email = 'rita.changed@example.test', email_at = 7 WHERE subject = 'user_01EMAILR'").run();
  fake.refreshUser = (x) => u(x.subject, "someone.else@example.test", true);
  fake.refreshDown = true;
  const rd = await refreshNow("session_01EMR", r.session);
  fake.refreshDown = false;
  const ed = await emailOf("user_01EMAILR");
  ok(rd.status === 200 && ed.email === "rita.changed@example.test" && ed.email_at === 7, `E13 a refresh WorkOS can't answer (the session in its grace): the address and its time unchanged (${rd.status}, ${JSON.stringify(ed)})`);
  fake.refreshUser = null;

  // a refused sign-in writes nothing: the account disabled, a new verified address in WorkOS's answer
  await db.prepare("UPDATE identities SET email = 'before@example.test' WHERE subject = 'user_01EMAIL1'").run();
  const acct = (await db.prepare("SELECT account_id FROM identities WHERE subject = 'user_01EMAIL1'").first()).account_id;
  await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(acct).run();
  const refused = await signIn("user_01EMAIL1", "session_01EM1d", { user: u("user_01EMAIL1", "after@example.test", true) });
  await db.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1").bind(acct).run();
  ok(refused.cb.status === 403 && (await emailOf("user_01EMAIL1")).email === "before@example.test", `E14 a refused sign-in (account disabled) writes no address: the batch that would have rolled back (${refused.cb.status})`);

  // nothing but WorkOS's answer sets it: /auth/dev, /api/share/me and a session of the account change no identity
  const snap = async () => JSON.stringify((await db.prepare("SELECT identity_id, email, email_at FROM identities ORDER BY identity_id").all()).results);
  const s0 = await snap();
  const dev = await fetchSite(mf, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: acct }) });
  const devCookie = cookieOf(dev, "__Host-sb_session");
  await me(devCookie);
  await me(a2.session);
  ok(dev.status === 200 && (await snap()) === s0, `E15 /auth/dev on an account with an identity, and /api/share/me with dev and WorkOS sessions: no identity's address or time changed (${dev.status})`);

  // a successful WorkOS answer for a refresh that lost its session's fence meanwhile (another refresh rotated the
  // session first) writes no address: the identity keeps what the winner wrote
  {
    const subject = "user_01LOSTFENCE", sid = "session_01LOSTFENCE";
    const s = await signIn(subject, sid, { user: u(subject, "before@example.test", true) });
    await pastHour(sid);
    let release;
    fake.refreshGate = new Promise((r) => (release = r));
    fake.refreshUser = () => u(subject, "stale@example.test", true);
    const calls = fake.refreshCalls;
    const pending = me(s.session);
    for (let i = 0; i < 100 && fake.refreshCalls === calls; i++) await new Promise((r) => setTimeout(r, 10));
    ok(fake.refreshCalls === calls + 1, "E16 the refresh is held at WorkOS");
    const t = nowS();
    await db.batch([
      db.prepare("UPDATE sessions SET refresh_ct = 'winner-elsewhere', validated = ?2, expires = ?2 + 3600 WHERE provider_sid = ?1").bind(sid, t),
      db.prepare("UPDATE identities SET email = 'winner@example.test', email_at = 17 WHERE subject = ?1").bind(subject),
    ]);
    release();
    fake.refreshGate = null;
    const response = await pending;
    fake.refreshUser = null;
    const e = await emailOf(subject);
    ok(response.status === 200 && e.email === "winner@example.test" && e.email_at === 17, `E17 a successful answer after the session's fence was lost leaves the winner's address untouched (${response.status}, ${JSON.stringify(e)})`);
  }

  // ---- the answers' order: an older answer still in flight never overwrites a newer one written meanwhile
  const obsOf = async (subject) => await db.prepare("SELECT email, email_at, email_obs FROM identities WHERE subject = ?1").bind(subject).first();
  const gate = () => {
    let open;
    const p = new Promise((r) => (open = r));
    return { p, open };
  };
  const hold = (sid) => {
    let open, entered;
    const p = new Promise((r) => (open = r)), e = new Promise((r) => (entered = r));
    fake.refreshHold = { sid, p, entered };
    return { open, entered: e };
  };
  // F1: two sessions of one identity; A (session 1's refresh, verified old address) held, B (session 2's, no longer
  // verified) written, A released
  {
    const s1 = await signIn("user_01FENCE1", "session_01F1a", { user: u("user_01FENCE1", "old@example.test", true) });
    const s2 = await signIn("user_01FENCE1", "session_01F1b", { user: u("user_01FENCE1", "old@example.test", true) });
    await pastHour("session_01F1a");
    await pastHour("session_01F1b");
    fake.refreshUser = (x) => u(x.subject, "old@example.test", true);
    const h = hold("session_01F1a");
    const pa = me(s1.session);
    await h.entered;
    fake.refreshUser = (x) => u(x.subject, "old@example.test", false);
    const rb = await me(s2.session);
    const afterB = await obsOf("user_01FENCE1");
    h.open();
    const ra = await pa;
    fake.refreshHold = null;
    fake.refreshUser = null;
    const afterA = await obsOf("user_01FENCE1");
    ok(rb.status === 200 && afterB.email === null && ra.status === 200 && JSON.stringify(afterA) === JSON.stringify(afterB), `F1 two sessions: the older verified answer, released after the newer unverified one was written, restores nothing and moves nothing (B ${rb.status} ${JSON.stringify(afterB)}, A ${ra.status} ${JSON.stringify(afterA)})`);
  }
  // F2: a sign-in's answer A (verified old address) held at the exchange; a refresh's B (a changed address) written; A
  // released: its session stands, B's address stays
  {
    const s = await signIn("user_01FENCE2", "session_01F2a", { user: u("user_01FENCE2", "old2@example.test", true) });
    await pastHour("session_01F2a");
    const g = gate();
    const calls = fake.authCalls;
    const b = await begin();
    const pa = finish(b, "user_01FENCE2", "session_01F2b", { user: u("user_01FENCE2", "old2@example.test", true), gate: g.p });
    while (fake.authCalls === calls) await new Promise((r) => setTimeout(r, 20));
    fake.refreshUser = (x) => u(x.subject, "new2@example.test", true);
    const rb = await me(s.session);
    fake.refreshUser = null;
    const afterB = await obsOf("user_01FENCE2");
    g.open();
    const ra = await pa;
    const afterA = await obsOf("user_01FENCE2");
    ok(rb.status === 200 && afterB.email === "new2@example.test" && ra.status === 302 && JSON.stringify(afterA) === JSON.stringify(afterB), `F2 a sign-in's older answer released after a refresh wrote a newer one: the sign-in stands, the newer address stays (${ra.status}, ${JSON.stringify(afterA)})`);
  }
  // F3: a refresh's answer A (verified old address) held; a new sign-in's B (no longer verified) written; A released
  {
    const s = await signIn("user_01FENCE3", "session_01F3a", { user: u("user_01FENCE3", "old3@example.test", true) });
    await pastHour("session_01F3a");
    fake.refreshUser = (x) => u(x.subject, "old3@example.test", true);
    const h = hold("session_01F3a");
    const pa = me(s.session);
    await h.entered;
    const sb = await signIn("user_01FENCE3", "session_01F3b", { user: u("user_01FENCE3", "old3@example.test", false) });
    const afterB = await obsOf("user_01FENCE3");
    h.open();
    const ra = await pa;
    fake.refreshHold = null;
    fake.refreshUser = null;
    const afterA = await obsOf("user_01FENCE3");
    ok(sb.cb.status === 302 && afterB.email === null && ra.status === 200 && JSON.stringify(afterA) === JSON.stringify(afterB), `F3 a refresh's older answer released after a sign-in wrote a newer one: nothing restored or moved (${ra.status}, ${JSON.stringify(afterA)})`);
  }
  // F4: no ticket to be had (the clock's row gone): a sign-in is refused before WorkOS is asked; a refresh is an outage,
  // its session in its grace and the stored address unchanged
  {
    const s = await signIn("user_01FENCE4", "session_01F4a", { user: u("user_01FENCE4", "four@example.test", true) });
    await pastHour("session_01F4a");
    const before = await obsOf("user_01FENCE4");
    await db.prepare("DELETE FROM identity_email_clock").run();
    const calls = fake.authCalls;
    const sb = await signIn("user_01FENCE4", "session_01F4b", { user: u("user_01FENCE4", "other@example.test", true) });
    const asked = fake.authCalls - calls;
    fake.refreshUser = (x) => u(x.subject, "other@example.test", true);
    const rr = await me(s.session);
    fake.refreshUser = null;
    const row = await db.prepare("SELECT refresh_failed FROM sessions WHERE provider_sid = 'session_01F4a'").first();
    const after = await obsOf("user_01FENCE4");
    await db.prepare("INSERT INTO identity_email_clock (id, n) VALUES (1, 1000000)").run();
    ok(sb.cb.status === 503 && asked === 0 && rr.status === 200 && row.refresh_failed !== null && JSON.stringify(after) === JSON.stringify(before), `F4 without a ticket: sign-in 503 before WorkOS is asked (${sb.cb.status}, ${asked} asks), a refresh an outage (${rr.status}, refresh_failed set), the address unchanged (${JSON.stringify(after)})`);
  }
}

// ---- 9. re-authentication (sessions.reauth_ms; re-auth d2 §1, §3; T4, T5, C1-C3)
{
  const tok = (c) => c.slice(c.indexOf("=") + 1);
  const rowOf = (c) => db.prepare("SELECT reauth_ms, validated, created FROM sessions WHERE token_hash = ?1").bind(createHash("sha256").update(tok(c)).digest("hex")).first();
  const stateOf = (b) => JSON.parse(Buffer.from(tok(b.oauth).split(".")[0], "base64url").toString());
  /** a sign-in state signed as workosLogin signs one (the test holds SESSION_KEY), as the OAuth cookie */
  const signed = (st) => {
    const payload = b64url(JSON.stringify(st));
    return `__Host-sb_oauth=${payload}.${createHmac("sha256", "session-key").update("workos-oauth\n" + payload).digest("hex")}`;
  };
  /** a sign-in's start, /auth/login?return=/x plus `q` */
  const login = async (q) => {
    const r = await fetchSite(mf, `/auth/login?return=%2Fx${q}`);
    const loc = r.headers.get("location");
    return { r, to: loc ? new URL(loc) : null, oauth: cookieOf(r, "__Host-sb_oauth") };
  };
  /** the callback for `b`, with its own cookie (or `oauth`), the code's options, an extra cookie and query */
  const callback = (b, subject, sid, { oauth = b.oauth, cookie, query = "", ...opts } = {}) => {
    const code = b64url(Buffer.from(Math.random().toString()));
    fake.codes.set(code, { subject, sid, challenge: b.to.searchParams.get("code_challenge"), ...opts });
    return fetchSite(mf, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}${query}`, { headers: { cookie: cookie ? `${oauth}; ${cookie}` : oauth } });
  };
  const within = (v, t0, t1) => Number.isSafeInteger(v) && v >= t0 - 1000 && v <= t1 + 1000;

  // T5: the authorize URL with reauth=1 is the default's plus max_age=0, once; the signed state carries reauth: true
  const params = (b) => [...b.to.searchParams].filter(([k]) => k !== "state" && k !== "code_challenge").map(([k, v]) => `${k}=${v}`).sort();
  const dflt = await login(""), re = await login("&reauth=1");
  const extra = params(re).filter((p) => !params(dflt).includes(p));
  ok(re.r.status === 302 && JSON.stringify(extra) === JSON.stringify(["max_age=0"]) && params(dflt).every((p) => params(re).includes(p)), `RA1 reauth=1 adds exactly max_age=0 to the authorize URL (${extra})`);
  ok(re.to.searchParams.getAll("max_age").length === 1 && re.to.searchParams.getAll("provider").join() === "authkit" && dflt.to.searchParams.getAll("provider").join() === "authkit", "RA1 max_age once; provider=authkit once, in both");
  ok(re.to.searchParams.get("state")?.length === dflt.to.searchParams.get("state")?.length && re.to.searchParams.get("code_challenge_method") === "S256" && re.to.searchParams.get("redirect_uri") === `${SITE}/auth/callback`, "RA1 state, PKCE and redirect_uri as the default's");
  ok(stateOf(re).reauth === true && !("reauth" in stateOf(dflt)), "RA1 the signed state carries reauth: true only for reauth=1");
  for (const q of ["&reauth=0", "&reauth=", "&reauth=true", "&reauth=11", ""]) {
    const b = await login(q);
    ok(!b.to.searchParams.has("max_age") && !("reauth" in stateOf(b)), `RA2 ${q || "no reauth"}: the default login`);
  }
  for (const ret of ["//evil.test/x", "https://evil.test/x"]) {
    const r = await fetchSite(mf, `/auth/login?return=${encodeURIComponent(ret)}&reauth=1`);
    const st = JSON.parse(Buffer.from(tok(cookieOf(r, "__Host-sb_oauth")).split(".")[0], "base64url").toString());
    ok(r.status === 302 && st.reauth === true && st.ret === "/", `RA3 reauth=1 keeps the return check: ${ret} becomes / (${st.ret})`);
  }

  // T4: only a callback whose SIGNED state carries reauth sets reauth_ms; it is D1's clock when the session is made
  const t0 = Date.now();
  const ra = await callback(await login("&reauth=1"), "user_01REAUTH", "session_01RA1");
  const t1 = Date.now();
  const sa = cookieOf(ra, "__Host-sb_session");
  const rowA = await rowOf(sa);
  ok(ra.status === 302 && within(rowA?.reauth_ms, t0, t1), `RA4 a re-authentication's session: reauth_ms now (${rowA?.reauth_ms}, ${t0}..${t1})`);
  const plain = cookieOf(await callback(await login(""), "user_01REAUTH", "session_01RA2"), "__Host-sb_session");
  ok((await rowOf(plain))?.reauth_ms === null, "RA4 an ordinary sign-in's session: NULL");
  const viaUrl = cookieOf(await callback(await login(""), "user_01REAUTH", "session_01RA3", { query: "&reauth=1&max_age=0" }), "__Host-sb_session");
  ok(viaUrl && (await rowOf(viaUrl))?.reauth_ms === null, "RA4 reauth=1 on the callback URL with a state without it: NULL");
  // (a refresh moves validated and never reauth_ms)
  await db.prepare("UPDATE sessions SET validated = ?2, expires = ?3, refresh_failed = NULL WHERE provider_sid = ?1").bind("session_01RA1", nowS() - 3700, nowS() - 1).run();
  const calls = fake.refreshCalls;
  ok((await me(sa)).status === 200 && fake.refreshCalls === calls + 1, "RA5 the re-authenticated session is refreshed past its hour");
  const rowA2 = await rowOf(sa);
  ok(rowA2.validated > rowA.validated - 3700 + 1 && rowA2.reauth_ms === rowA.reauth_ms, `RA5 the refresh moved validated, not reauth_ms (${rowA2.reauth_ms})`);
  // (the session a re-authentication replaces is ended, its WorkOS session queued; an ordinary sign-in replaces nothing)
  const outbox = (sid) => db.prepare("SELECT COUNT(*) n FROM revoke_outbox WHERE sid = ?1 AND reason = 'replaced'").bind(sid).first().then((r) => r.n);
  const prior = cookieOf(await callback(await login(""), "user_01REAUTH", "session_01RA4"), "__Host-sb_session");
  const kept = await callback(await login(""), "user_01REAUTH", "session_01RA5", { cookie: prior });
  ok(kept.status === 302 && (await me(prior)).status === 200 && (await outbox("session_01RA4")) === 0, "RA6 an ordinary sign-in leaves the browser's earlier session as it was");
  const rb = await callback(await login("&reauth=1"), "user_01REAUTH", "session_01RA6", { cookie: prior });
  const sb = cookieOf(rb, "__Host-sb_session");
  const parts = { status: rb.status, me: (await me(prior)).status, row: !!(await rowOf(prior)), outbox: await outbox("session_01RA4"), revoked: fake.revoked.includes("session_01RA4") };
  ok(parts.status === 302 && parts.me === 401 && !parts.row && (parts.outbox === 1 || parts.revoked), `RA6 a re-authentication ends the session it replaces (401 after), its WorkOS session queued or already revoked (${JSON.stringify(parts)})`);
  ok((await me(sb)).status === 200 && (await rowOf(sb))?.reauth_ms !== null, "RA6 and its own session stands, re-authenticated");
  const same = cookieOf(await callback(await login(""), "user_01REAUTH", "session_01RA7"), "__Host-sb_session");
  const rs = await callback(await login("&reauth=1"), "user_01REAUTH", "session_01RA7", { cookie: same });
  await fetchSite(mf, "/__drain", { method: "POST" });
  ok(rs.status === 302 && !(await rowOf(same)) && (await outbox("session_01RA7")) === 0 && !fake.revoked.includes("session_01RA7") && (await me(cookieOf(rs, "__Host-sb_session"))).status === 200, "RA6 a replaced session sharing the new session's WorkOS sid: ended, that sid never queued nor revoked, the new session stands");

  // C1: the state's life, its signature, its single use
  const base = await login("");
  const st0 = stateOf(base);
  const life = async (startedAgo, label, want) => {
    const b = await login("");
    const st = { ...stateOf(b), reauth: true, started: Date.now() - startedAgo };
    const r = await callback(b, "user_01REAUTH", `session_01C1${label}`, { oauth: signed(st) });
    const v = (await rowOf(cookieOf(r, "__Host-sb_session") ?? "x=x"))?.reauth_ms;
    ok(r.status === 302 && (want ? v !== null : v === null), `C1 a re-authentication state that started ${startedAgo} ms ago: ${want ? "set" : "NULL"} (${v})`);
  };
  await life(600_000 + 500, "a", false);
  await life(600_000 - 30_000, "b", true);
  const until = 1_800_000_000_000;
  const at = async (now, u) => (await (await fetchSite(mf, "/__reauthAt", { method: "POST", body: JSON.stringify({ now, until: u }) })).json()).v;
  const edge = [await at(until, until), await at(until + 1, until), await at(until - 1, until), await at(until, null)];
  ok(JSON.stringify(edge) === JSON.stringify([until, null, until - 1, null]), `C1 the window at the millisecond: its last moment set, one past NULL, none without a state's (${edge})`);
  const forged = { ...st0, reauth: true };
  const bad = signed(forged).replace(/.$/, (c) => (c === "a" ? "b" : "a"));
  const nBefore = (await db.prepare("SELECT COUNT(*) n FROM sessions").first()).n;
  const rbad = await callback(base, "user_01REAUTH", "session_01C1c", { oauth: bad });
  ok(rbad.status === 400 && !cookieOf(rbad, "__Host-sb_session") && (await db.prepare("SELECT COUNT(*) n FROM sessions").first()).n === nBefore, `C1 a state claiming reauth under a bad signature: refused, no session (${rbad.status})`);
  const used = await login("&reauth=1");
  await callback(used, "user_01REAUTH", "session_01C1d");
  const again = await callback(used, "user_01REAUTH", "session_01C1e");
  ok(again.status === 400 && !cookieOf(again, "__Host-sb_session"), `C1 a re-authentication state used again: refused, nothing set again (${again.status})`);

  // C2: the sign-in's time is the access token's auth_time, against the state's started; iat (this exchange's own) proves none
  const timed = async (claims, label) => {
    const b = await login("&reauth=1");
    const S = Math.floor(stateOf(b).started / 1000);
    const c = claimsFor("user_01REAUTH", `session_01C2${label}`, claims(S));
    for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k];
    const r = await callback(b, "user_01REAUTH", `session_01C2${label}`, { token: sign(c) });
    return { status: r.status, v: (await rowOf(cookieOf(r, "__Host-sb_session") ?? "x=x"))?.reauth_ms };
  };
  const c2 = {
    iatNow: await timed(() => ({ auth_time: undefined }), "a"),
    iatSame: await timed((S) => ({ auth_time: undefined, iat: S }), "b"),
    authBefore: await timed((S) => ({ auth_time: S - 1 }), "c"),
    authSame: await timed((S) => ({ auth_time: S, iat: S - 1 }), "d"),
    authFraction: await timed((S) => ({ auth_time: S + 0.5 }), "e"),
    authText: await timed((S) => ({ auth_time: String(S) }), "f"),
  };
  ok(c2.iatNow.status === 302 && c2.iatNow.v === null, `C2 a token without auth_time, its iat now: NULL (${JSON.stringify(c2.iatNow)})`);
  ok(c2.iatSame.status === 302 && c2.iatSame.v === null, `C2 a token without auth_time, its iat in the attempt's second: NULL (${JSON.stringify(c2.iatSame)})`);
  ok(c2.authBefore.status === 302 && c2.authBefore.v === null, `C2 auth_time before the attempt started, iat now: NULL (${JSON.stringify(c2.authBefore)})`);
  ok(c2.authSame.status === 302 && c2.authSame.v !== null, `C2 auth_time in that second, iat before it: set, auth_time is the one read (${JSON.stringify(c2.authSame)})`);
  ok(c2.authFraction.status === 302 && c2.authFraction.v === null && c2.authText.status === 302 && c2.authText.v === null, `C2 an auth_time that isn't whole seconds, or isn't a number: NULL (${JSON.stringify([c2.authFraction, c2.authText])})`);

  // C3: the migration: rows from before it read NULL; the CHECK; the column
  const m2 = worker(bindings);
  const d2 = await m2.getD1Database("SHARE_DB");
  for (const { name, path: m } of migrations()) {
    if (name === "0018_session_reauth.sql") await d2.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES ('a', 1, 1)").run().then(() => d2.prepare("INSERT INTO sessions (token_hash, account_id, created, expires) VALUES ('h', 'a', 1, 2)").run());
    for (const q of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await d2.prepare(q).run();
  }
  ok((await d2.prepare("SELECT reauth_ms FROM sessions WHERE token_hash = 'h'").first()).reauth_ms === null, "C3 a session from before the migration reads NULL");
  const col = (await d2.prepare("PRAGMA table_info(sessions)").all()).results.find((c) => c.name === "reauth_ms");
  ok(col && col.type === "INTEGER" && col.notnull === 0 && col.dflt_value === null, `C3 the column: INTEGER, nullable, no default (${JSON.stringify(col)})`);
  const put = (v) => d2.prepare("UPDATE sessions SET reauth_ms = ?1 WHERE token_hash = 'h'").bind(v).run().then(() => "ok", () => "refused");
  const ck = [await put(0), await put(9007199254740991), await put(-1), await put(9007199254740992), await put(null)];
  ok(JSON.stringify(ck) === JSON.stringify(["ok", "ok", "refused", "refused", "ok"]), `C3 the CHECK: 0 to 2^53 - 1, or NULL (${ck})`);
  await m2.dispose();

  // /auth/dev (DEV only) sets it to now; D3 above refuses /auth/dev where DEV's gates aren't bound
  const d0 = Date.now();
  const dv = await fetchSite(mf, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: "55555555-5555-4555-8555-555555555555" }) });
  ok(dv.status === 200 && within((await rowOf(cookieOf(dv, "__Host-sb_session")))?.reauth_ms, d0, Date.now()), "RA7 /auth/dev's session is re-authenticated now");

  // ---- fresh auth's grant (fresh-auth r1.2 §2, §3; PR 1a): sessions.fresh_until, fresh_ms, fresh_factor, fresh_ua
  const grantOf = (c) => db.prepare("SELECT reauth_ms, fresh_until, fresh_ms, fresh_factor, fresh_ua FROM sessions WHERE token_hash = ?1").bind(createHash("sha256").update(tok(c)).digest("hex")).first();
  const H = 3600_000, M15 = 15 * 60_000;
  const granted = async (q, method, sid) => {
    const b = await login(q);
    if (b.r.status !== 302) return { status: b.r.status };
    const r = await callback(b, "user_01REAUTH", sid, { method });
    const c = cookieOf(r, "__Host-sb_session");
    return { status: r.status, st: stateOf(b), row: c ? await grantOf(c) : null };
  };
  // the pin (the coordinator, Dec 12): no fresh= asked, today's 15 minutes exactly, whatever the sign-in
  for (const method of ["Passkey", "GoogleOAuth", "Password", "MagicAuth", "SSO", undefined]) {
    const g = await granted("&reauth=1", method, "session_01FA" + (method ?? "none"));
    ok(g.status === 302 && !("fresh" in g.st) && g.row?.fresh_ms === M15 && g.row.fresh_until === g.row.reauth_ms + M15, `FA1 no fresh= asked, ${method ?? "no method"}: the grant is 15 minutes exactly (${g.row?.fresh_ms}, ${g.row && g.row.fresh_until - g.row.reauth_ms})`);
  }
  // a longer grant only with a passkey or Google sign-in
  const want = { Passkey: 24 * H, GoogleOAuth: 24 * H, Password: M15, MagicAuth: M15, SSO: M15, Other: M15 };
  for (const [method, ms] of Object.entries(want)) {
    const g = await granted("&reauth=1&fresh=24h", method, "session_01FB" + method);
    ok(g.status === 302 && g.st.fresh === "24h" && g.row?.fresh_ms === ms && g.row.fresh_until === g.row.reauth_ms + ms, `FA2 fresh=24h with ${method}: ${ms / 60_000} minutes (${g.row?.fresh_ms})`);
  }
  const g72 = await granted("&reauth=1&fresh=72h", "Passkey", "session_01FC72");
  const g8 = await granted("&reauth=1&fresh=8h", "GoogleOAuth", "session_01FC8");
  ok(g72.row?.fresh_ms === 72 * H && g72.row.fresh_factor === "passkey" && g8.row?.fresh_ms === 8 * H && g8.row.fresh_factor === "google", `FA3 72h with a passkey, 8h with Google (${g72.row?.fresh_ms}, ${g8.row?.fresh_ms})`);
  const gp = await granted("&reauth=1", "Password", "session_01FCpw");
  ok(gp.row?.fresh_factor === "password", `FA3 the factor is recorded: password (${gp.row?.fresh_factor})`);
  // a duration that isn't a choice is refused before WorkOS is asked; an ask without a re-authentication is ignored
  for (const q of ["&reauth=1&fresh=48h", "&reauth=1&fresh=", "&reauth=1&fresh=default", "&reauth=1&fresh=default2", "&reauth=1&fresh=__proto__", "&reauth=1&fresh=toString"]) {
    const b = await login(q);
    ok(b.r.status === 400 && !b.oauth, `FA4 ${q}: refused, no sign-in started (${b.r.status})`);
  }
  const plainAsk = await login("&fresh=24h");
  ok(plainAsk.r.status === 302 && !("fresh" in stateOf(plainAsk)) && !("reauth" in stateOf(plainAsk)), "FA4 fresh=24h without reauth=1: an ordinary sign-in, nothing asked");
  const plainRow = cookieOf(await callback(plainAsk, "user_01REAUTH", "session_01FD1", { method: "Passkey" }), "__Host-sb_session");
  const pr = plainRow && (await grantOf(plainRow));
  ok(pr && pr.reauth_ms === null && pr.fresh_until === null && pr.fresh_ms === null && pr.fresh_factor === null && pr.fresh_ua === null, "FA4 an ordinary sign-in's session: no grant at all");
  // the state is signed: a forged ask is refused with the state
  const st1 = stateOf(await login("&reauth=1"));
  const forgedFresh = await fetchSite(mf, `/auth/callback?code=x&state=${st1.state}`, { headers: { cookie: signed({ ...st1, fresh: "72h" }).replace(/\.[0-9a-f]+$/, ".00") } });
  ok(forgedFresh.status === 400 && !cookieOf(forgedFresh, "__Host-sb_session"), `FA5 a state claiming 72h under a bad signature: refused, no session (${forgedFresh.status})`);
  // the user agent at the grant, cut to 80 characters
  {
    const b = await login("&reauth=1");
    const code = b64url(Buffer.from(Math.random().toString()));
    fake.codes.set(code, { subject: "user_01REAUTH", sid: "session_01FUA", challenge: b.to.searchParams.get("code_challenge"), method: "Passkey" });
    const r = await fetchSite(mf, `/auth/callback?code=${code}&state=${b.to.searchParams.get("state")}`, { headers: { cookie: b.oauth, "user-agent": "U".repeat(200) } });
    const row = await grantOf(cookieOf(r, "__Host-sb_session"));
    ok(row?.fresh_ua === "U".repeat(80), `FA6 the grant's user agent, at most 80 characters (${row?.fresh_ua?.length})`);
  }
  // /auth/dev: 15 minutes
  const dv2 = await fetchSite(mf, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: "5ea1ed00-0000-4000-8000-00000000fa07" }) });
  const dr = await grantOf(cookieOf(dv2, "__Host-sb_session"));
  ok(dr && dr.fresh_ms === M15 && dr.fresh_until === dr.reauth_ms + M15 && dr.fresh_factor === "other", `FA7 /auth/dev's session: a 15-minute grant (${dr?.fresh_ms})`);
  // (and never past its own end: a 300-second session's grant ends with it)
  const dv3 = await fetchSite(mf, "/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: "5ea1ed00-0000-4000-8000-00000000fa08", ttl: 300 }) });
  const dr3 = await db.prepare("SELECT fresh_until, expires FROM sessions WHERE token_hash = ?1").bind(createHash("sha256").update(tok(cookieOf(dv3, "__Host-sb_session"))).digest("hex")).first();
  ok(dv3.status === 200 && dr3 && dr3.fresh_until <= dr3.expires * 1000, `FA7 a 300-second /auth/dev session's grant ends with it (${dr3?.fresh_until} <= ${dr3 && dr3.expires * 1000})`);
  // the CHECKs
  const tokRow = createHash("sha256").update(tok(cookieOf(dv2, "__Host-sb_session"))).digest("hex");
  const setCol = (col, v) => db.prepare(`UPDATE sessions SET ${col} = ?2 WHERE token_hash = ?1`).bind(tokRow, v).run().then(() => "ok", () => "refused");
  const checks = [await setCol("fresh_factor", "totp"), await setCol("fresh_ms", 72 * H + 1), await setCol("fresh_until", -1), await setCol("fresh_ua", "x".repeat(321)), await setCol("fresh_factor", "google"), await setCol("fresh_ms", 72 * H)];
  ok(JSON.stringify(checks) === JSON.stringify(["refused", "refused", "refused", "refused", "ok", "ok"]), `FA8 the columns' CHECKs (${checks})`);
}

// ---- the bulk-end hooks (onSessionsEnded): the sessions each bulk end deleted go to `ended`, exactly; a disable runs
// `ending` first, and refuses with nothing changed when it fails; a failing `ended` never fails the sign-out
{
  const hooks = async (b) => (await fetchSite(mf, "/__hooks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
  const postJ = (path, session, body = {}) => fetchSite(mf, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...(session ? { cookie: session } : {}) }, body: JSON.stringify(body) });
  const hashOf = (cookie) => createHash("sha256").update(cookie.split("=")[1]).digest("hex");
  const acctOf = async (sid) => (await db.prepare("SELECT account_id FROM sessions WHERE provider_sid = ?1").bind(sid).first())?.account_id;
  const ends = (rows) => Object.fromEntries(rows.map((r) => [r.token_hash, Math.max(r.expires, r.abs_expires ?? 0)]));

  // sign-out everywhere: two signed-in sessions, plus one made just before the delete (as a sign-in finishing between
  // the sync service's last read and this delete would): all three, with their ends
  const a = await signIn("user_01HOOKA", "session_01HA1");
  await signIn("user_01HOOKA", "session_01HA2");
  const acct = await acctOf("session_01HA1");
  await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated) VALUES ('late-session-hash', ?1, ?2, ?3, 'workos', ?4, ?2)").bind(acct, nowS(), nowS() + 3600, nowS() + 86400).run();
  const before = ends((await db.prepare("SELECT token_hash, expires, abs_expires FROM sessions WHERE account_id = ?1").bind(acct).all()).results);
  await hooks({ on: true });
  const r = await postJ("/auth/logout-everywhere", a.session);
  const { calls } = await hooks({});
  const got = calls.find((c) => c.hook === "ended");
  const gotEnds = Object.fromEntries((got?.sessions ?? []).map((s) => [s.session, s.ends]));
  ok(r.status === 200 && calls.length === 2 && calls[0].hook === "ending" && calls[0].live === 3 && got.before === calls[0].mark && got.account === acct && Object.keys(before).length === 3 && JSON.stringify(Object.keys(gotEnds).sort()) === JSON.stringify(Object.keys(before).sort()) && Object.keys(before).every((h) => gotEnds[h] === before[h]) && "late-session-hash" in gotEnds && hashOf(a.session) in gotEnds, `H1 sign-out everywhere runs the ending hook first (all three sessions there), then hands exactly the sessions it deleted to ended, each with its latest end, the one made just before included, and with ending's own value (${r.status}, ${JSON.stringify(calls.map((c) => [c.hook, c.sessions?.length]))})`);

  // (naming its account: another's is refused with nothing ended and no hook run; its own goes through)
  {
    const n1 = await signIn("user_01HOOKN", "session_01HN1"), nAcct = await acctOf("session_01HN1");
    const ask = (account) => fetchSite(mf, "/auth/logout-everywhere", { method: "POST", headers: { cookie: n1.session, origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ account }) });
    const left = async () => (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(nAcct).first()).n;
    await hooks({ on: true });
    const other = [(await ask(acct)).status, (await ask(null)).status], kept = await left(), ran = (await hooks({})).calls.length;
    const own = (await ask(nAcct)).status;
    ok(JSON.stringify(other) === "[409,409]" && kept === 1 && ran === 0 && own === 200 && (await left()) === 0, `H7 a sign-out everywhere that names another account: refused, nothing ended; its own goes through (${other}, ${kept}, ${ran}, ${own})`);
  }

  // a failing ended hook: the sign-out still answers 200 and every session is gone
  const f = await signIn("user_01HOOKF", "session_01HF1");
  const fAcct = await acctOf("session_01HF1");
  await hooks({ on: true, failEnded: true });
  const fr = await postJ("/auth/logout-everywhere", f.session);
  await hooks({});
  const fLeft = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(fAcct).first()).n;
  ok(fr.status === 200 && fLeft === 0, `H2 an ended hook that throws doesn't fail sign-out everywhere: 200, every session gone (${fr.status}, ${fLeft} left)`);

  // a disable: ending runs first, with every session still there; then ended gets them all
  await signIn("user_01HOOKD", "session_01HD1");
  await signIn("user_01HOOKD", "session_01HD2");
  const dAcct = await acctOf("session_01HD1");
  await hooks({ on: true });
  const dr = await postJ("/__disable", null, { account: dAcct });
  const dc = (await hooks({})).calls;
  ok(dr.status === 200 && dc.length === 2 && dc[0].hook === "ending" && dc[0].live === 2 && dc[1].hook === "ended" && dc[1].sessions.length === 2 && dc[1].before === dc[0].mark, `H3 a disable runs the ending hook first (both sessions still there), then hands both deleted sessions to ended (${JSON.stringify(dc.map((c) => [c.hook, c.live ?? c.sessions?.length]))})`);

  // sign-out everywhere whose ending hook fails: 503, nothing changed (every session kept), no ended call
  {
    const e1 = await signIn("user_01HOOKE", "session_01HE1");
    await signIn("user_01HOOKE", "session_01HE2");
    const eAcct = await acctOf("session_01HE1");
    await hooks({ on: true, failEnding: true });
    const er = await postJ("/auth/logout-everywhere", e1.session);
    const ec = (await hooks({})).calls;
    const eLeft = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(eAcct).first()).n;
    ok(er.status === 503 && ec.length === 1 && ec[0].hook === "ending" && eLeft === 2, `H5 sign-out everywhere whose ending hook fails: 503, both sessions kept, no ended call (${er.status}, ${eLeft}, ${JSON.stringify(ec.map((c) => c.hook))})`);
  }

  // two bulk ends at once, for two accounts: each ended call gets its own ending's value, never the other's
  {
    const p1 = await signIn("user_01HOOKP", "session_01HP1"), q1 = await signIn("user_01HOOKQ", "session_01HQ1");
    await hooks({ on: true });
    const [pr, qr] = await Promise.all([postJ("/auth/logout-everywhere", p1.session), postJ("/auth/logout-everywhere", q1.session)]);
    const pc = (await hooks({})).calls;
    const marks = Object.fromEntries(pc.filter((c) => c.hook === "ending").map((c) => [c.account, c.mark]));
    const ended2 = pc.filter((c) => c.hook === "ended");
    ok(pr.status === 200 && qr.status === 200 && ended2.length === 2 && ended2.every((c) => c.before === marks[c.account]) && new Set(ended2.map((c) => c.before)).size === 2, `H6 two sign-outs everywhere at once: each ended call gets its own request's ending value (${JSON.stringify(pc.map((c) => [c.hook, c.mark ?? c.before]))})`);
  }

  // a disable whose ending hook fails still happens: disabled, every session gone, ended still called (with no value)
  await signIn("user_01HOOKX", "session_01HX1");
  const xAcct = await acctOf("session_01HX1");
  const x0 = await db.prepare("SELECT generation FROM accounts WHERE account_id = ?1").bind(xAcct).first();
  await hooks({ on: true, failEnding: true });
  const xr = await postJ("/__disable", null, { account: xAcct });
  const xc = (await hooks({})).calls;
  const x1 = await db.prepare("SELECT generation, disabled, (SELECT COUNT(*) FROM sessions WHERE account_id = ?1) AS n FROM accounts WHERE account_id = ?1").bind(xAcct).first();
  ok(xr.status === 200 && xc.length === 2 && xc[0].hook === "ending" && xc[1].hook === "ended" && xc[1].sessions.length === 1 && xc[1].before === undefined && x1.n === 0 && x1.disabled !== null && x1.generation === x0.generation + 1, `H4 a disable whose ending hook fails still happens: disabled, its session gone, ended still called (${xr.status}, ${JSON.stringify(x1)}, ${JSON.stringify(xc.map((c) => c.hook))})`);
}

// ---- signing out the others ("/auth/logout-others"): every session of the account but the one that asks, and an answer
// that says so only when it was done.  The one that asks has to come from a sign-in confirmed just now
{
  const hooks = async (b) => (await fetchSite(mf, "/__hooks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
  const others = async (session, body = {}, origin = SITE) => {
    const r = await fetchSite(mf, "/auth/logout-others", { method: "POST", headers: { "content-type": "application/json", origin, cookie: session }, body: JSON.stringify(body) });
    return { status: r.status, cookies: (r.headers.getSetCookie?.() ?? []).length, body: await r.json().catch(() => null) };
  };
  const hashOf = (cookie) => createHash("sha256").update(cookie.split("=")[1]).digest("hex");
  const acctOf = async (sid) => (await db.prepare("SELECT account_id FROM sessions WHERE provider_sid = ?1").bind(sid).first())?.account_id;
  const left = async (acct) => (await db.prepare("SELECT token_hash FROM sessions WHERE account_id = ?1 ORDER BY token_hash").bind(acct).all()).results.map((x) => x.token_hash);
  const queued = async (sid) => (await db.prepare("SELECT COUNT(*) AS n FROM revoke_outbox WHERE sid = ?1").bind(sid).first()).n;
  const age = (sid) => db.prepare("UPDATE sessions SET validated = ?2, expires = ?3, refresh_failed = NULL WHERE provider_sid = ?1").bind(sid, nowS() - 3700, nowS() - 1).run();
  const J = JSON.stringify;

  const setWays = (l) => fetchSite(mf, "/__ways", { method: "POST", headers: { "content-type": "application/json" }, body: J(l) });

  // as it ships no way of signing in counts as tried: nobody can, whatever they signed in with, and nobody is asked to sign in for it
  {
    const said = [];
    for (const method of ["Password", "MagicAuth", "Passkey", "GoogleOAuth", "SSO", "SomethingNew"]) {
      const n = said.length, one = await signInAnew("user_01OTHERM", `session_01OM${n}`, { method });
      said.push(await others(one.session));
    }
    said.push(await others((await signIn("user_01OTHERM", "session_01OM9")).session));
    const acct = await acctOf("session_01OM9");
    ok(said.every((o) => o.status === 403 && J(o.body) === J({ error: "way_not_ready", ways: [] }) && o.cookies === 0) && (await left(acct)).length === 7, `O13 no way tried yet: refused for every one, nothing ended (${J(said.map((o) => [o.status, o.body]))})`);
  }
  await setWays(["password", "magic"]);

  // three sessions, one asks; another account beside them
  const a = await signInAnew("user_01OTHERA", "session_01OA1"), a2 = await signIn("user_01OTHERA", "session_01OA2"), a3 = await signIn("user_01OTHERA", "session_01OA3");
  const z = await signIn("user_01OTHERZ", "session_01OZ1"), acct = await acctOf("session_01OA1");
  const began = await begin(mf, "/x");
  await hooks({ on: true });
  const r = await others(a.session, { account: acct }), { calls } = await hooks({});
  ok(r.status === 200 && J(r.body) === J({ ok: true, ended: "others", sessions: 2 }) && r.cookies === 0, `O1 the others signed out: the answer says so, with how many, and leaves this browser's cookie (${J(r)})`);
  ok((await me(a.session)).status === 200 && (await me(a2.session)).status === 401 && (await me(a3.session)).status === 401 && J(await left(acct)) === J([hashOf(a.session)]), "O1 the session that asked is still signed in, the two others aren't");
  ok((await me(z.session)).status === 200, "O1 another account's session stays");
  const gone = calls.find((c) => c.hook === "ended")?.sessions.map((x) => x.session).sort();
  ok(calls.length === 2 && calls[0].hook === "ending" && calls[0].keep === hashOf(a.session) && J(gone) === J([hashOf(a2.session), hashOf(a3.session)].sort()), `O1 the hooks: the first is told which session stays, the second gets the two that ended (${J(calls.map((c) => c.hook))})`);

  // a sign-in under way when the others were signed out makes no session; one begun after does
  const late = await finish(began, "user_01OTHERA", "session_01OA4");
  ok(late.status === 403 && !cookieOf(late, "__Host-sb_session"), `O2 a sign-in begun before is refused, though it finishes after (${late.status})`);
  ok((await me((await signIn("user_01OTHERA", "session_01OA5")).session)).status === 200, "O2 a sign-in begun after stands");

  // with nobody else signed in: nothing to end, and it says that
  {
    const b = await signInAnew("user_01OTHERB", "session_01OB1"), one = await others(b.session);
    ok(one.status === 200 && J(one.body) === J({ ok: true, ended: "others", sessions: 0 }) && (await me(b.session)).status === 200, `O3 no other session: none ended, this one stays (${J(one)})`);
  }

  // this session's refresh is under way meanwhile: its new token is kept, so the session goes on past its next hour too
  {
    const c = await signInAnew("user_01OTHERC", "session_01OC1");
    await signIn("user_01OTHERC", "session_01OC2");
    await age("session_01OC1");
    let open, entered;
    const p = new Promise((x) => (open = x)), e = new Promise((x) => (entered = x));
    fake.refreshHold = { sid: "session_01OC1", p, entered };
    const pending = me(c.session);
    await e;
    const o = await others(c.session);
    open();
    const during = (await pending).status;
    fake.refreshHold = null;
    await age("session_01OC1");
    const next = (await me(c.session)).status;
    ok(o.status === 200 && o.body.sessions === 1 && during === 200 && next === 200, `O4 a refresh of this session under way: it is written, and the next one works (${o.status}, ${during}, ${next})`);
  }

  // another session's refresh under way: it can't bring that session back
  {
    const d = await signInAnew("user_01OTHERD", "session_01OD1"), d2 = await signIn("user_01OTHERD", "session_01OD2"), dAcct = await acctOf("session_01OD1");
    await age("session_01OD2");
    let open, entered;
    const p = new Promise((x) => (open = x)), e = new Promise((x) => (entered = x));
    fake.refreshHold = { sid: "session_01OD2", p, entered };
    const pending = me(d2.session);
    await e;
    const o = await others(d.session);
    open();
    const during = (await pending).status;
    fake.refreshHold = null;
    ok(o.status === 200 && during === 401 && J(await left(dAcct)) === J([hashOf(d.session)]), `O5 another session's refresh finishing after: refused, and it doesn't come back (${o.status}, ${during})`);
  }

  // the store fails while the sessions are being ended: nothing is ended, and it isn't said to be
  {
    const e1 = await signInAnew("user_01OTHERE", "session_01OE1"), e2 = await signIn("user_01OTHERE", "session_01OE2"), eAcct = await acctOf("session_01OE1");
    await db.prepare(`CREATE TRIGGER others_fail BEFORE DELETE ON sessions WHEN OLD.account_id = '${eAcct}' BEGIN SELECT RAISE(ABORT, 'the store failed (test)'); END`).run();
    await hooks({ on: true });
    const o = await others(e1.session), c = (await hooks({})).calls;
    await db.prepare("DROP TRIGGER others_fail").run();
    ok(o.status === 503 && !o.body?.ok && o.body?.ended === undefined && o.cookies === 0, `O6 the store failing in between: 503, and not said to be done (${J(o)})`);
    ok((await left(eAcct)).length === 2 && (await queued("session_01OE2")) === 0 && !c.some((x) => x.hook === "ended") && (await me(e1.session)).status === 200 && (await me(e2.session)).status === 200, "O6 both sessions are still there, and nothing is queued or handed on");
    const again = await others(e1.session);
    ok(again.status === 200 && again.body.sessions === 1 && (await me(e2.session)).status === 401, `O6 asked again, it is done (${J(again)})`);
  }

  // the first hook fails: the same
  {
    const f = await signInAnew("user_01OTHERF", "session_01OF1");
    await signIn("user_01OTHERF", "session_01OF2");
    const fAcct = await acctOf("session_01OF1");
    await hooks({ on: true, failEnding: true });
    const o = await others(f.session);
    await hooks({});
    ok(o.status === 503 && !o.body?.ok && (await left(fAcct)).length === 2, `O7 a hook that fails first: 503, both sessions stay (${J(o)})`);
  }

  // who may ask: a session at its end, another account's page and another site end nothing
  {
    const g = await signInAnew("user_01OTHERG", "session_01OG1");
    await signIn("user_01OTHERG", "session_01OG2");
    const gAcct = await acctOf("session_01OG1");
    await hooks({ on: true });
    const wrong = await others(g.session, { account: acct }), cross = await others(g.session, {}, "https://elsewhere.test");
    await db.prepare("UPDATE sessions SET abs_expires = ?2 WHERE provider_sid = ?1").bind("session_01OG1", nowS() - 1).run();
    const ended = await others(g.session), nobody = await others("__Host-sb_session=nobody"), ran = (await hooks({})).calls.length;
    ok(J([wrong.status, cross.status, ended.status, nobody.status]) === "[409,403,401,401]" && ran === 0 && (await left(gAcct)).length === 2, `O8 another account named, another site, a session at its end, no session: refused, nothing ended (${J([wrong.status, cross.status, ended.status, nobody.status, ran])})`);
  }

  // past its hour and WorkOS down, the others are signed out all the same; two local sessions of one WorkOS session: the
  // one that stays keeps it
  {
    const h = await signInAnew("user_01OTHERH", "session_01OH1");
    await signIn("user_01OTHERH", "session_01OH1");
    const hAcct = await acctOf("session_01OH1");
    await age("session_01OH1");
    fake.revoked = [];
    fake.refreshDown = true;
    const o = await others(h.session);
    fake.refreshDown = false;
    await fetchSite(mf, "/__drain", { method: "POST" });
    await age("session_01OH1");
    ok(o.status === 200 && o.body.sessions === 1 && J(await left(hAcct)) === J([hashOf(h.session)]), `O9 past its hour, with WorkOS down: done all the same (${J(o)})`);
    ok(!fake.revoked.includes("session_01OH1") && (await me(h.session)).status === 200, `O9 the WorkOS session this one shares with an ended one isn't revoked (${fake.revoked})`);
  }

  // a copy of the cookie, held by somebody else: the person confirms the sign-in, which gives this browser another token,
  // and the copy is out, also when the old session was still there (its replacing isn't what ends it)
  for (const replaced of [true, false]) {
    const n = replaced ? "1" : "2", subj = `user_01OTHERK${n}`;
    const old = await signIn(subj, `session_01OK${n}a`), copy = old.session;
    const anew = await signInAnew(subj, `session_01OK${n}b`, replaced ? { cookie: old.session } : {});
    const was = (await me(copy)).status, o = await others(anew.session), acct = await acctOf(`session_01OK${n}b`);
    ok(was === (replaced ? 401 : 200) && o.status === 200 && o.body.sessions === (replaced ? 0 : 1) && (await me(copy)).status === 401 && J(await left(acct)) === J([hashOf(anew.session)]), `O10 a copy of the cookie from before (${replaced ? "replaced" : "still there"}): out afterwards (${was}, ${J(o)})`);
    await age(`session_01OK${n}b`);
    ok((await me(anew.session)).status === 200 && (await others(anew.session)).status === 200, "O10 the new session goes on, past its hour too");
  }

  // not from a sign-in confirmed just now: refused, with where to confirm it, and nothing is ended
  {
    const subj = "user_01OTHERL", l1 = await signIn(subj, "session_01OL1"), acct = await acctOf("session_01OL1");
    const l2 = await signInAnew(subj, "session_01OL2"), l3 = await signInAnew(subj, "session_01OL3", { token: sign(claimsFor(subj, "session_01OL3", { auth_time: nowS() - 60 })) });
    const none = claimsFor(subj, "session_01OL4");
    delete none.auth_time;
    const l4 = await signInAnew(subj, "session_01OL4", { token: sign(none) });
    await db.prepare("UPDATE sessions SET reauth_ms = ?1 WHERE provider_sid = 'session_01OL2'").bind(Date.now() - 16 * 60_000).run();
    await hooks({ on: true });
    const said = [];
    for (const [what, x] of [["an ordinary sign-in", l1], ["confirmed 16 minutes ago", l2], ["auth_time from before", l3], ["no auth_time", l4]]) said.push([what, await others(x.session)]);
    const ran = (await hooks({})).calls.length;
    ok(said.every(([, o]) => o.status === 401 && o.body?.error === "fresh_auth_required" && o.body.reauth === "/auth/login?reauth=1" && !o.body.ok && o.cookies === 0), `O11 not confirmed just now: refused, with where to confirm it (${J(said)})`);
    ok(ran === 0 && (await left(acct)).length === 4 && (await queued("session_01OL2")) === 0, `O11 and nothing is ended (${ran}, ${(await left(acct)).length})`);

    // (signing out everywhere asks for no such sign-in, and needs no answer from WorkOS)
    fake.refreshDown = fake.authDown = fake.revokeDown = true;
    await age("session_01OL1");
    const all = await fetchSite(mf, "/auth/logout-everywhere", { method: "POST", headers: { "content-type": "application/json", origin: SITE, cookie: l1.session }, body: "{}" });
    fake.refreshDown = fake.authDown = fake.revokeDown = false;
    ok(all.status === 200 && (await left(acct)).length === 0, `O12 signing out everywhere, this browser too, from an ordinary sign-in with WorkOS down: done (${all.status})`);
  }
}

// (…and only by a way that was tried: an account that has only another one is refused, with the ways that would do, and can
// sign out everywhere as before)
{
  const J = JSON.stringify, subj = "user_01OTHERW", acctOf = async () => (await db.prepare("SELECT account_id AS a FROM identities WHERE subject = ?1").bind(subj).first()).a;
  const post = async (path, session) => { const r = await fetchSite(mf, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, cookie: session }, body: "{}" }); return { status: r.status, body: await r.json() }; };
  const n = async () => (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(await acctOf()).first()).n;
  await signIn(subj, "session_01OW0");
  const plain = await signIn(subj, "session_01OW1", { method: "GoogleOAuth" }), first = await post("/auth/logout-others", plain.session);
  const google = await signInAnew(subj, "session_01OW2", { method: "GoogleOAuth" }), no = await post("/auth/logout-others", google.session);
  ok(first.status === 401 && first.body.error === "fresh_auth_required" && no.status === 403 && J(no.body) === J({ error: "way_not_ready", ways: ["password", "magic"] }) && (await n()) === 3, `O14 confirmed just now by a way that wasn't tried: refused, with those that were, nothing ended (${J([first, no])})`);
  const can = async () => (await (await fetchSite(mf, "/api/share/me", { headers: { cookie: google.session } })).json()).sign_out_others;
  const ways = (l) => fetchSite(mf, "/__ways", { method: "POST", headers: { "content-type": "application/json" }, body: J(l) });
  const tried = await can(); await ways([]); const none = await can(); await ways(["password", "magic"]);
  ok(tried === true && none === false, `O14 whoever is signed in is told whether the others can be signed out here: only once a way was tried (${J([tried, none])})`);
  const pass = await signInAnew(subj, "session_01OW3", { method: "Password" }), yes = await post("/auth/logout-others", pass.session);
  ok(yes.status === 200 && yes.body.sessions === 3 && (await n()) === 1, `O14 the same account by one that was: done (${J(yes)})`);
  const again = await signInAnew(subj, "session_01OW4", { method: "GoogleOAuth" }), all = await post("/auth/logout-everywhere", again.session);
  ok(all.status === 200 && (await n()) === 0, `O14 signing out everywhere takes any way (${all.status})`);
}

// ---- why a session ended: told to the browser that had it, by its own whole token, and to nobody else (a deleted
// account's: with its deletion, below)
{
  const hashOf = (cookie) => createHash("sha256").update(cookie.split("=")[1]).digest("hex");
  const plain = async (r) => ({ status: r.status, body: await r.text(), headers: JSON.stringify([...r.headers].filter(([k]) => k !== "date").sort()) });
  const asks = async (session, path = "/api/share/me") => plain(await fetchSite(mf, path, { headers: { cookie: session, origin: SITE } }));
  const out = async (path, session) => (await fetchSite(mf, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, cookie: session }, body: "{}" })).status;
  const rowOf = (session) => db.prepare("SELECT * FROM ended_sessions WHERE token_hash = ?1").bind(hashOf(session)).first();
  const madeUp = `__Host-sb_session=${randomBytes(32).toString("base64url")}`;
  const PLAIN = await asks(madeUp), J = JSON.stringify;
  const TOLD = J({ error: "sign in first", ended: "everywhere" });
  ok(PLAIN.status === 401 && PLAIN.body === J({ error: "sign in first" }), `W1 a made-up token: 401 without a reason (${J(PLAIN)})`);

  const a = await signIn("user_01WHYA", "session_01WA1"), a2 = await signIn("user_01WHYA", "session_01WA2");
  const life = await db.prepare("SELECT MAX(expires, abs_expires) AS ends FROM sessions WHERE provider_sid = 'session_01WA2'").first();
  ok((await out("/auth/logout-everywhere", a.session)) === 200, "(W2 signed out everywhere)");
  const t1 = await asks(a.session), t2 = await asks(a2.session);
  ok(t1.status === 401 && t1.body === TOLD && t2.status === 401 && t2.body === TOLD, `W2 signed out everywhere: each browser that had a session is told, by one word (${t2.body})`);
  const row = await rowOf(a2.session);
  ok(row?.why === "everywhere" && row.ends === life.ends && J(Object.keys(row).sort()) === J(["account_id", "ends", "token_hash", "why"]), `W2 what is kept: the token's hash, the word, the account, and when that session would have ended; no address (${J(Object.keys(row ?? {}))})`);

  // (only the whole token: not its hash, a part of it, or one letter changed)
  const tok = a2.session.split("=")[1], other = tok.slice(0, -2) + (tok.at(-2) === "A" ? "B" : "A") + tok.at(-1);
  const near = [];
  for (const t of [hashOf(a2.session), tok.slice(0, -1), tok + "A", other]) near.push(await asks(`__Host-sb_session=${t}`));
  ok(near.every((x) => J(x) === J(PLAIN)), `W3 its hash, a part of it, or a letter changed: the plain answer (${near.map((x) => x.body)})`);

  // (it signs nobody in, anywhere)
  const elsewhere = [await asks(a2.session, "/api/share/mine")], posts = [await out("/auth/logout-others", a2.session), await out("/auth/logout-everywhere", a2.session)];
  ok(elsewhere.every((x) => J(x) === J(PLAIN)) && J(posts) === "[401,401]" && (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?1").bind(hashOf(a2.session)).first()).n === 0, `W4 the ended session opens nothing, and other addresses don't say why (${J(posts)}, ${elsewhere[0].body})`);

  // (a session that ran out, one signed out by itself: exactly what a made-up token gets)
  const b = await signIn("user_01WHYB", "session_01WB1"), b2 = await signIn("user_01WHYB", "session_01WB2");
  await db.prepare("UPDATE sessions SET abs_expires = ?1, expires = ?1 WHERE provider_sid = 'session_01WB1'").bind(nowS() - 1).run();
  await out("/auth/logout", b2.session);
  const ran = await asks(b.session), self = await asks(b2.session);
  ok(J(ran) === J(PLAIN) && J(self) === J(PLAIN), `W5 a session that ran out, and one signed out by itself: the same answer as a made-up token's, to the byte (${ran.body}, ${self.body})`);

  // (the others signed out: they are told, and the one that asked isn't noted)
  const c = await signInAnew("user_01WHYC", "session_01WC1"), c2 = await signIn("user_01WHYC", "session_01WC2");
  ok((await out("/auth/logout-others", c.session)) === 200 && (await asks(c2.session)).body === TOLD && !(await rowOf(c.session)) && (await me(c.session)).status === 200, "W6 the others signed out: the other browser is told, and nothing is noted of the one that stays");

  // (its time over: not told any more, though its row is still there; the daily job takes it away, and no other)
  await db.prepare("UPDATE ended_sessions SET ends = ?2 WHERE token_hash = ?1").bind(hashOf(a2.session), nowS() - 1).run();
  const over = await asks(a2.session);
  ok(J(over) === J(PLAIN) && !!(await rowOf(a2.session)), `W7 past the time that session would have ended: the plain answer (${over.body})`);
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  ok(!(await rowOf(a2.session)) && !!(await rowOf(a.session)), "W7 the daily job removes that row, and leaves the ones whose time isn't over");

  // (a sign-out that fails notes nothing; a table that isn't there stops no sign-out)
  const e = await signIn("user_01WHYE", "session_01WE1"), eAcct = (await db.prepare("SELECT account_id FROM sessions WHERE provider_sid = 'session_01WE1'").first()).account_id;
  await db.prepare(`CREATE TRIGGER why_fail BEFORE DELETE ON sessions WHEN OLD.account_id = '${eAcct}' BEGIN SELECT RAISE(ABORT, 'the store failed (test)'); END`).run();
  const failed = await fetchSite(mf, "/auth/logout-everywhere", { method: "POST", headers: { "content-type": "application/json", origin: SITE, cookie: e.session }, body: "{}" }).then((r) => r.status, () => "threw");
  await db.prepare("DROP TRIGGER why_fail").run();
  ok(failed !== 200 && !(await rowOf(e.session)) && (await me(e.session)).status === 200, `W8 a sign-out that failed: nothing noted, still signed in (${failed})`);
  await db.prepare("ALTER TABLE ended_sessions RENAME TO ended_sessions_away").run();
  const without = await out("/auth/logout-everywhere", e.session), after = await asks(e.session);
  await db.prepare("ALTER TABLE ended_sessions_away RENAME TO ended_sessions").run();
  ok(without === 200 && J(after) === J(PLAIN), `W8 on a database without the table: signed out all the same, without a reason (${without}, ${after.body})`);
}

// ---- one WorkOS session held by several local sessions: ending one of them (sign-out, cap eviction) doesn't revoke the
// WorkOS session the others still hold; the last one to end does
{
  const post = (path, session) => fetchSite(mf, path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...(session ? { cookie: session } : {}) }, body: "{}" });
  const drain = async () => (await post("/__drain")).json();
  const queuedFor = async (sid) => (await db.prepare("SELECT COUNT(*) AS n FROM revoke_outbox WHERE sid = ?1").bind(sid).first()).n;
  const rowsFor = async (sid) => (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE provider_sid = ?1").bind(sid).first()).n;
  await drain();

  const a = await signIn("user_01SHAREA", "session_01SHAREDA");
  const b = await signIn("user_01SHAREA", "session_01SHAREDA");
  fake.revoked = [];
  const lo = await post("/auth/logout", a.session);
  const d1 = await drain();
  ok(lo.status === 200 && (await me(b.session)).status === 200 && (await rowsFor("session_01SHAREDA")) === 1 && !fake.revoked.includes("session_01SHAREDA") && (await queuedFor("session_01SHAREDA")) === 0, `V1 signing out one of two local sessions sharing a WorkOS session doesn't revoke it: the other is still served, nothing stays queued (${JSON.stringify(d1)}, ${fake.revoked})`);
  await post("/auth/logout", b.session);
  await drain();
  ok(fake.revoked.includes("session_01SHAREDA") && (await rowsFor("session_01SHAREDA")) === 0, `V1 the last one's sign-out revokes it (${fake.revoked})`);

  // the 21st sign-in with one WorkOS session evicts the oldest local row; the 20 left still hold it, so it isn't revoked
  fake.revoked = [];
  let last;
  for (let i = 0; i < 21; i++) last = await signIn("user_01SHAREC", "session_01SHAREDC");
  const d2 = await drain();
  ok((await rowsFor("session_01SHAREDC")) === 20 && (await me(last.session)).status === 200 && !fake.revoked.includes("session_01SHAREDC") && (await queuedFor("session_01SHAREDC")) === 0, `V2 a cap eviction of one of 21 local sessions sharing a WorkOS session doesn't revoke it (${JSON.stringify(d2)}, ${fake.revoked})`);

  // sign-out everywhere with two local sessions sharing one sid queues it twice; one delivery meets both, so nothing
  // is left to be answered 404 and retried until exhausted
  {
    const e1 = await signIn("user_01SHAREE", "session_01SHAREDE");
    await signIn("user_01SHAREE", "session_01SHAREDE");
    fake.revoked = [];
    fake.revokeRepeat404 = true;
    const all = await post("/auth/logout-everywhere", e1.session);
    await drain();
    await drain();
    fake.revokeRepeat404 = false;
    const left = await db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(attempts), 0) AS attempts FROM revoke_outbox WHERE sid = 'session_01SHAREDE'").first();
    ok(all.status === 200 && fake.revoked.filter((x) => x === "session_01SHAREDE").length === 1 && left.n === 0, `V4 sign-out everywhere of two local sessions sharing a sid revokes it once, and no duplicate is left queued or retried (${JSON.stringify(left)}, ${fake.revoked})`);
  }

  // and it queues one row, not one per local session (seen with WorkOS down, so nothing is delivered meanwhile)
  {
    const h1 = await signIn("user_01SHAREH", "session_01SHAREDH");
    await signIn("user_01SHAREH", "session_01SHAREDH");
    fake.revokeDown = true;
    await post("/auth/logout-everywhere", h1.session);
    await drain();
    fake.revokeDown = false;
    const queuedH = (await db.prepare("SELECT COUNT(*) AS n FROM revoke_outbox WHERE sid = 'session_01SHAREDH'").first()).n;
    ok(queuedH === 1, `V4b sign-out everywhere of two local sessions sharing a sid queues it once (${queuedH} rows)`);
    await db.prepare("UPDATE revoke_outbox SET next_at = 0 WHERE sid = 'session_01SHAREDH'").run();
    await drain();
  }

  // a row queued earlier and still waiting to be retried (WorkOS was down), then the same sid queued again by a later
  // end: the delivery of the later one retires the earlier, which would otherwise be answered 404 and retried to
  // exhaustion
  {
    const f1 = await signIn("user_01SHAREF", "session_01SHAREDF");
    fake.revokeDown = true;
    await post("/auth/logout", f1.session);
    await drain();
    fake.revokeDown = false;
    const waiting = await db.prepare("SELECT COUNT(*) AS n, MAX(attempts) AS a FROM revoke_outbox WHERE sid = 'session_01SHAREDF'").first();
    const f2 = await signIn("user_01SHAREF", "session_01SHAREDF");
    fake.revoked = [];
    fake.revokeRepeat404 = true;
    await post("/auth/logout-everywhere", f2.session);
    await drain();
    fake.revokeRepeat404 = false;
    const left = (await db.prepare("SELECT COUNT(*) AS n FROM revoke_outbox WHERE sid = 'session_01SHAREDF'").first()).n;
    ok(waiting.n === 1 && waiting.a >= 1 && fake.revoked.filter((x) => x === "session_01SHAREDF").length === 1 && left === 0, `V5 an earlier queued revoke of a sid, still waiting to be retried, is retired by the later delivery of the same sid (${JSON.stringify(waiting)}, ${left} left)`);
  }

  // two drains at once, with two rows due for one account's sid: one drain owns the sid, so it's sent once, and its
  // delivery retires the other row; nothing is answered 404 and left retrying
  {
    const g = await signIn("user_01SHAREG", "session_01SHAREDG");
    const gAcct = (await db.prepare("SELECT account_id FROM sessions WHERE provider_sid = 'session_01SHAREDG'").first()).account_id;
    await post("/auth/logout", g.session);
    await drain();
    for (let i = 0; i < 2; i++) await db.prepare("INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) VALUES ('session_01SHAREDG', ?1, 'test', 0, 0)").bind(gAcct).run();
    fake.revoked = [];
    fake.revokeRepeat404 = true;
    let release, entered;
    const entry = new Promise((r) => (entered = r));
    fake.revokeEntered = entered;
    fake.revokeGate = new Promise((r) => (release = r));
    const first = drain();
    await entry;
    const second = drain();
    await new Promise((r) => setTimeout(r, 300));
    fake.revokeGate = null;
    fake.revokeEntered = null;
    release();
    await Promise.all([first, second]);
    await drain();
    fake.revokeRepeat404 = false;
    const left = (await db.prepare("SELECT COUNT(*) AS n FROM revoke_outbox WHERE sid = 'session_01SHAREDG'").first()).n;
    ok(fake.revoked.filter((x) => x === "session_01SHAREDG").length === 1 && left === 0, `V6 two drains at once with two rows for one sid: it's sent once, and nothing is left retrying (${fake.revoked}, ${left} left)`);
  }

  // a sid no local session holds is still revoked as before
  const c = await signIn("user_01SHARED", "session_01SHAREDD");
  fake.revoked = [];
  await post("/auth/logout", c.session);
  await drain();
  ok(fake.revoked.includes("session_01SHAREDD"), `V3 a sign-out of the only local session holding a WorkOS session revokes it (${fake.revoked})`);
}

// ---- a person deletes their account (test-account-delete.mjs has every step breaking, over SQLite; here it is D1's own
// batches and foreign keys, and a real sign-in on both sides of it)
{
  const reauth = async (subject, sid) => {
    const r = await fetchSite(mf, "/auth/login?return=%2F&reauth=1");
    return cookieOf(await finish({ to: new URL(r.headers.get("location")), oauth: cookieOf(r, "__Host-sb_oauth") }, subject, sid), "__Host-sb_session");
  };
  const post = (path, session, body) => fetchSite(mf, path, { method: "POST", headers: { cookie: session, origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
  const idOf = async (session) => (await (await me(session)).json()).account_id;
  const phrase = "delete my account", del = (session, account) => post("/api/share/delete-account", session, { confirm: phrase, account });
  const other = (await signIn("user_01STAYS", "session_01STAYS")).session, otherId = await idOf(other);
  const plain = (await signIn("user_01LEAVES", "session_01LEAVES0")).session, id = await idOf(plain);
  const outBefore = (await signIn("user_01LEAVES", "session_01LEAVES4")).session;
  await db.prepare("INSERT INTO ended_sessions (token_hash, why, account_id, ends) SELECT token_hash, 'everywhere', account_id, abs_expires FROM sessions WHERE provider_sid = 'session_01LEAVES4'").run();
  await db.prepare("DELETE FROM sessions WHERE provider_sid = 'session_01LEAVES4'").run();
  const shares = (await signInAnew("user_01SHARESONLY", "session_01SHARESONLY")).session;
  const old = await del(plain, id), said = await old.json();
  ok(old.status === 401 && said.error === "fresh_auth_required", `DA1 a session that never confirmed its sign-in is asked to (${old.status} ${JSON.stringify(said)})`);
  const fresh = await reauth("user_01LEAVES", "session_01LEAVES1");
  ok((await del(fresh, otherId)).status === 409 && (await idOf(fresh)) === id, "DA2 another account than the one signed in: 409, and nothing is deleted");
  fake.deleteDown = true;
  // (the purge that follows takes the account out of these rows once more, so what the deletion itself writes is seen here)
  await db.prepare("CREATE TABLE test_ended_written (why TEXT, account_id TEXT)").run();
  await db.prepare("CREATE TRIGGER test_ended_seen AFTER INSERT ON ended_sessions BEGIN INSERT INTO test_ended_written (why, account_id) VALUES (NEW.why, NEW.account_id); END").run();
  const r = await del(fresh, id);
  const written = (await db.prepare("SELECT why, account_id FROM test_ended_written").all()).results;
  await db.prepare("DROP TRIGGER test_ended_seen").run();
  await db.prepare("DROP TABLE test_ended_written").run();
  ok(r.status === 200 && (await me(fresh)).status === 401 && (await me(plain)).status === 401 && (await me(other)).status === 200, `DA3 confirmed: 200, and every session of it is over, no other's (${r.status})`);
  // (each of its browsers is told by the word "closed", one signed out everywhere before too, and nothing kept for it leads
  // to the account; who deletes only what they shared has closed nothing, and is told nothing)
  const words = [], CLOSED = JSON.stringify({ error: "sign in first", ended: "closed" });
  for (const s of [fresh, plain, outBefore]) words.push(await (await me(s)).text());
  const kept = (await db.prepare("SELECT why, account_id FROM ended_sessions WHERE why = 'closed' OR account_id = ?1").bind(id).all()).results;
  ok(words.every((w) => w === CLOSED) && kept.length === 3 && kept.every((k) => k.why === "closed" && k.account_id === null), `DA3 its browsers are told that the account is closed, and what is kept for that doesn't name it (${words}, ${JSON.stringify(kept)})`);
  ok(written.length === 2 && written.every((k) => k.why === "closed" && k.account_id === null), `DA3 from the first moment on: neither of the two rows it writes ever names the account (${JSON.stringify(written)})`);
  const unsure = await post("/api/share/delete-everything", other, { confirm: "delete" }), unsureSaid = await unsure.json();
  ok(unsure.status === 401 && unsureSaid.error === "fresh_auth_required" && (await me(other)).status === 200, `DA3 deleting what was shared too wants the sign-in confirmed first, and until then nothing goes (${unsure.status} ${JSON.stringify(unsureSaid)})`);
  const only = await post("/api/share/delete-everything", shares, { confirm: "delete" }), after = await (await me(shares)).text();
  ok(only.status === 200 && !after.includes("ended") && !(await db.prepare("SELECT 1 AS x FROM ended_sessions WHERE token_hash = ?1").bind(createHash("sha256").update(shares.split("=")[1]).digest("hex")).first()), `DA3 only what was shared deleted: no word (${only.status}, ${after})`);
  const purge = () => db.prepare("SELECT status FROM purges WHERE kind = 'admin' AND account_hash = ?1").bind(createHash("sha256").update("sagebrush-account\n" + id).digest("hex")).first();
  for (let i = 0; i < 100 && (await purge())?.status !== "files"; i++) await new Promise((r) => setTimeout(r, 50));
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  const back = await signIn("user_01LEAVES", "session_01LEAVES2");
  ok((await purge())?.status === "files" && back.cb.status === 403 && !back.session, `DA4 WorkOS can't delete its user: the deletion waits, and the account can't sign in (${back.cb.status}, ${JSON.stringify(await purge())})`);
  fake.deleteDown = false;
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  const rows = (await db.prepare("SELECT (SELECT COUNT(*) FROM accounts WHERE account_id = ?1) + (SELECT COUNT(*) FROM identities WHERE account_id = ?1) + (SELECT COUNT(*) FROM sessions WHERE account_id = ?1) + (SELECT COUNT(*) FROM revoke_outbox WHERE account_id = ?1) AS n").bind(id).first()).n;
  ok((await purge())?.status === "done" && rows === 0 && fake.deletedUsers.join() === "user_01LEAVES", `DA5 WorkOS back: the next scheduled job ends it, the person's user there too (${JSON.stringify(await purge())}, ${rows} rows, ${fake.deletedUsers})`);
  ok((await (await me(fresh)).text()) === CLOSED, "DA5 and its browser is still told, once the account itself is gone");
  await db.prepare("UPDATE ended_sessions SET ends = ?1 WHERE why = 'closed'").bind(nowS() - 1).run();
  await fetchSite(mf, "/__scheduled", { method: "POST" });
  ok((await db.prepare("SELECT COUNT(*) AS n FROM ended_sessions WHERE why = 'closed'").first()).n === 0 && !(await (await me(fresh)).text()).includes("ended"), "DA5 past the time those sessions would have ended, the daily job has removed them, and nothing is told");
  const anew = (await signIn("user_01LEAVESNEW", "session_01LEAVES3")).session;
  ok(anew && (await idOf(anew)) !== id && (await me(other)).status === 200, "DA6 a sign-up after it makes a new account; the other person's is as it was");
}

await mf.dispose();
console.log(`${count - failures}/${count} identity checks passed`);
process.exit(failures ? 1 : 0);
