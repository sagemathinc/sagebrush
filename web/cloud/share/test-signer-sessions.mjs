// ci: web-sync.1 order=19
// The signer origin's sessions (signer-session-gate-d1.md §2, §7 G1-G8, §8 H1-H2, §9 H3-H4), in Miniflare with real
// D1s and a fake WorkOS: the site's real SignerGate, reached through a service binding to the named entrypoint (as the
// keys Worker reaches it; ./signer-harness.mjs), and the site's public fetch beside it. Its sign-in (always fresh, its
// redirect and every location from SIGNER_ORIGIN, its own state cookie, the state's kind and redirect_uri), the 'signer'
// session it makes (its cookie, its idle and absolute ends), kinds that never cross between the two origins (the kind
// sets of ./signer.ts, which the one session lookup requires), the state's HMAC on both callbacks (B3), the sign-out and
// the bulk ends, and SignerGate's own table and Origin check. The fleet's rows are
// web/cloud/fleet/test-fleet-signer.mjs's; the keys Worker's forwarding, web/cloud/keys/test-keys.mjs's.
//
//   node web/cloud/share/test-signer-sessions.mjs
import { createHash, createHmac, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { allowTable, APP_COOKIE, APP_OAUTH_COOKIE, APP_ORIGIN, nowS, SESSION_KEY, sha, SIGNER_COOKIE, SIGNER_OAUTH_COOKIE, SIGNER_ORIGIN, SIGNER_POST, signerRow, signerSite } from "./signer-harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (cond, what, detail) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)));
};

// ---- a fake WorkOS: its JWKS, the code exchange (with PKCE) and session revocation (as test-identity.mjs's)
const WORKOS = "https://api.workos.test", CLIENT = "client_01TESTCLIENT", ISSUER = `${WORKOS}/user_management/${CLIENT}`, API_KEY = "sk_test_signer_rows";
const k1 = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64url = (b) => Buffer.from(b).toString("base64url");
const fake = { codes: new Map(), authCalls: 0, revoked: [] };
function sign(claims) {
  const h = b64url(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })), p = b64url(JSON.stringify(claims));
  return `${h}.${p}.${createSign("RSA-SHA256").update(`${h}.${p}`).sign(k1.privateKey).toString("base64url")}`;
}
async function outbound(req) {
  const u = new URL(req.url);
  if (u.origin !== WORKOS) return new Response("not found", { status: 404 });
  if (u.pathname.startsWith("/sso/jwks/")) return Response.json({ keys: [{ ...k1.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
  if (u.pathname === "/user_management/authenticate" && req.method === "POST") {
    fake.authCalls++;
    const b = await req.json();
    const c = fake.codes.get(b.code);
    fake.codes.delete(b.code);
    if (!c || b.client_id !== CLIENT || b.client_secret !== API_KEY || b.grant_type !== "authorization_code" || b64url(createHash("sha256").update(b.code_verifier ?? "").digest()) !== c.challenge)
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    const t = nowS();
    const access = sign({ iss: ISSUER, sub: c.subject, sid: c.sid, client_id: CLIENT, iat: t, exp: t + 300, auth_time: c.authTime ?? t });
    return Response.json({ access_token: access, refresh_token: "rt_" + randomBytes(9).toString("hex"), authentication_method: c.method ?? "MagicAuth", user: { id: c.subject, email: "someone@example.test" } });
  }
  if (u.pathname === "/user_management/sessions/revoke" && req.method === "POST") {
    fake.revoked.push((await req.json()).session_id);
    return Response.json({});
  }
  return new Response("not found", { status: 404 });
}

const site = await signerSite({ outbound });
const { gate, pub, shareDb: db } = site;
const setCookies = (r) => r.headers.getSetCookie?.() ?? [];
const cookieLine = (r, name) => setCookies(r).find((c) => c.startsWith(name + "="));
const cookieOf = (r, name) => cookieLine(r, name)?.split(";")[0];
const tokenOf = (pair) => pair?.slice(pair.indexOf("=") + 1);
const stateOf = (pair) => JSON.parse(Buffer.from(tokenOf(pair).split(".")[0], "base64url").toString());
const jsonOf = async (r) => { try { return JSON.parse(await r.text()); } catch { return null; } };
const sessions = async (where = "1", ...v) => (await db.prepare(`SELECT * FROM sessions WHERE ${where}`).bind(...v).all()).results;
const sessionCount = async () => (await db.prepare("SELECT COUNT(*) AS n FROM sessions").first()).n;

/** A sign-in's first half, at the signer origin through SignerGate (or the app's public fetch with `app`). */
async function login(query = "", { app = false, url } = {}) {
  const r = app ? await pub(url ?? `/auth/login${query}`) : await gate(url ?? `/auth/login${query}`);
  const loc = r.headers.get("location");
  return { r, to: loc ? new URL(loc) : null, oauth: cookieOf(r, app ? APP_OAUTH_COOKIE : SIGNER_OAUTH_COOKIE) };
}
/** An account for `subject`'s identity, as an app sign-in makes one (a signer sign-in makes none: §2's no-account rows). */
async function accountFor(subject) {
  const got = await db.prepare("SELECT account_id FROM identities WHERE issuer = ?1 AND subject = ?2").bind(ISSUER, subject).first();
  if (got) return got.account_id;
  const account = crypto.randomUUID(), t = nowS();
  await db.batch([
    db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(account, t),
    db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, last_used) VALUES (?1, ?2, ?3, ?4, ?5, ?5)").bind(crypto.randomUUID(), ISSUER, subject, account, t),
  ]);
  return account;
}
/** Its second half: a code at the fake WorkOS for `subject`, and the callback, with the state cookie (or `cookie`). At
 * the signer origin the person has an account already (as after an app sign-up) unless `noAccount`. */
async function callback(l, subject, sid, { app = false, cookie = l.oauth, query, authTime, noAccount = false, method } = {}) {
  if (!app && !noAccount) await accountFor(subject);
  const code = b64url(randomBytes(12));
  fake.codes.set(code, { subject, sid, challenge: l.to.searchParams.get("code_challenge"), authTime, method });
  const path = `/auth/callback${query ?? `?code=${code}&state=${l.to.searchParams.get("state")}`}`;
  return (app ? pub : gate)(path, { headers: cookie ? { cookie } : {} });
}
async function signerSignIn(subject, sid = `session_${randomBytes(6).toString("hex")}`, opts = {}) {
  const l = await login(opts.login ?? "");
  const cb = await callback(l, subject, sid, opts);
  return { l, cb, sid, cookie: cookieOf(cb, SIGNER_COOKIE) };
}
async function appSignIn(subject, sid = `session_${randomBytes(6).toString("hex")}`) {
  const l = await login("", { app: true });
  const cb = await callback(l, subject, sid, { app: true });
  return { l, cb, sid, cookie: cookieOf(cb, APP_COOKIE) };
}
const fleetSession = (cookie, extra = {}) => gate("/api/fleet/v1/session", { headers: { ...(cookie ? { cookie } : {}), ...extra } });

// ---- H4: the cookies' names, pinned by literal (the harness's constants are the only ones the tests use)
ok(SIGNER_COOKIE === "__Host-sb_signer" && SIGNER_OAUTH_COOKIE === "__Host-sb_signer_oauth", "H4: the signer's cookies are __Host-sb_signer and __Host-sb_signer_oauth");
{
  const src = readFileSync(join(here, "signer.ts"), "utf8");
  ok(src.includes('export const SIGNER = "__Host-sb_signer";') && src.includes('export const SIGNER_OAUTH = "__Host-sb_signer_oauth";'), "H4: signer.ts names the same two");
  ok(!/__Host-sb_signer/.test(readFileSync(join(here, "server.ts"), "utf8").replace(/^\s*(\/\/|\*).*$/gm, "")), "H4: and server.ts's code names neither (only signer.ts does)");
}

// ---- 1. sign-in at the signer origin (d1 §2; G4, G7, H2)
const t0 = Date.now();
{
  const l = await login("");
  const q = l.to?.searchParams;
  ok(l.r.status === 302 && l.to?.origin === WORKOS && l.to?.pathname === "/user_management/authorize", "S1: SignerGate's /auth/login redirects to WorkOS's authorize", l.r.status);
  ok(q?.get("redirect_uri") === `${SIGNER_ORIGIN}/auth/callback` && q?.getAll("redirect_uri").length === 1, "S1: its redirect_uri is SIGNER_ORIGIN/auth/callback", q?.get("redirect_uri"));
  ok(q?.get("max_age") === "0" && q?.getAll("max_age").length === 1 && !q?.has("screen_hint"), "S1: always a fresh sign-in (max_age=0), never a sign-up screen");
  const line = cookieLine(l.r, SIGNER_OAUTH_COOKIE) ?? "";
  ok(/; Path=\/;/.test(line) && /; Secure;/.test(line) && /; HttpOnly;/.test(line) && /SameSite=Lax/.test(line) && !/domain/i.test(line) && /Max-Age=600$/.test(line), "G7: the state cookie is __Host-sb_signer_oauth: Secure, HttpOnly, Path=/, no Domain, Lax (WorkOS's redirect back is cross-site), 10 minutes", line);
  ok(!cookieLine(l.r, APP_OAUTH_COOKIE), "G7: the app's state cookie isn't set at the signer origin");
  const st = stateOf(l.oauth);
  ok(st.kind === "signer" && st.redirect_uri === `${SIGNER_ORIGIN}/auth/callback` && st.reauth === true && st.ret === "/", "H2: the signed state names kind signer, the exact redirect_uri, and a re-authentication", st);
  // (the app's sign-in: kind app, its own redirect_uri; unchanged otherwise)
  const a = await login("", { app: true });
  const ast = stateOf(a.oauth);
  ok(a.r.status === 302 && ast.kind === "app" && ast.redirect_uri === `${APP_ORIGIN}/auth/callback` && a.to.searchParams.get("redirect_uri") === `${APP_ORIGIN}/auth/callback` && !a.to.searchParams.has("max_age"), "H2: the app's state names kind app and AUTH_ORIGIN's redirect_uri", ast);
  // (a sign-in in a window of its own: the dialog's id in the signed state, and the callback answers with the page to close)
  const pop = "p".repeat(22), lp = await login(`?reauth=1&popup=${pop}`);
  const cp = await callback(lp, "user_popup", "session_popup1");
  ok(stateOf(lp.oauth).popup === pop && cp.status === 200 && !!cookieOf(cp, SIGNER_COOKIE) && /You can close this window/.test(await cp.text()), "S1: a sign-in for the keys page's dialog ends on the page to close, signed in", cp.status);
  ok((await gate("/auth/login?reauth=1&popup=short")).status === 404, "H3: login with an id that isn't a dialog's: 404");
  // (H3's login keys: reauth=1 accepted and ignored, return accepted; reauth=0, screen or anything else is 404)
  ok((await login("?reauth=1")).to?.searchParams.get("max_age") === "0", "H3: login with reauth=1: accepted (and fresh, as always)");
  for (const q2 of ["?reauth=0", "?screen=sign-up", "?return=/x&x=1", "?return=/a&return=/b", "?reauth=1&reauth=1", "?Return=/x"]) {
    const r = await gate(`/auth/login${q2}`);
    ok(r.status === 404 && !cookieLine(r, SIGNER_OAUTH_COOKIE), `H3: login ${q2}: 404, no state`, r.status);
  }
  ok((await gate(`/auth/login?return=/${"a".repeat(512)}`)).status === 404 && (await gate(`/auth/login?return=/${"a".repeat(511)}`)).status === 302, "H3: a return of 513 bytes is 404; 512 is accepted");
  // (fresh auth 1a: a longer grant may be asked for at the signer origin too; any other value is 404, no state)
  for (const f of ["8h", "24h", "72h"]) {
    const lf = await login(`?reauth=1&fresh=${f}`);
    ok(lf.r.status === 302 && stateOf(lf.oauth).fresh === f, `H3: login fresh=${f}: accepted, carried in the signed state`, lf.r.status);
  }
  for (const f of ["12h", "default", "", "8H"]) {
    const r = await gate(`/auth/login?reauth=1&fresh=${f}`);
    ok(r.status === 404 && !cookieLine(r, SIGNER_OAUTH_COOKIE), `H3: login fresh=${JSON.stringify(f)}: 404, no state`, r.status);
  }
  // (a signer session's grant ends with the session: 72 hours asked with a passkey, at most SIGNER_ABS_S)
  const lg = await login("?reauth=1&fresh=72h");
  const cg = await callback(lg, "user_FRESH72", `session_${randomBytes(6).toString("hex")}`, { method: "Passkey" });
  const rowG = (await sessions("token_hash = ?1", createHash("sha256").update(tokenOf(cookieOf(cg, SIGNER_COOKIE))).digest("hex")))[0];
  ok(rowG && rowG.fresh_factor === "passkey" && rowG.fresh_ms === 72 * 3600_000 && rowG.fresh_until === rowG.abs_expires * 1000 && rowG.abs_expires * 1000 - rowG.reauth_ms <= 8 * 3600_000 + 1000, `F-S1: a signer session's 72-hour passkey grant stops at the session's end, 8 hours (${rowG?.fresh_until} vs ${rowG && rowG.abs_expires * 1000})`, rowG);
}

// G4: a request whose URL host is the app's (or carries X-Forwarded-Host) still redirects only to SIGNER_ORIGIN
{
  for (const [what, url, headers] of [["URL host dev.sagebrush.space", `${APP_ORIGIN}/auth/login?return=/fleet`, {}], ["X-Forwarded-Host and Host", `${SIGNER_ORIGIN}/auth/login?return=/fleet`, { "x-forwarded-host": "dev.sagebrush.space", host: "dev.sagebrush.space" }], ["another host entirely", "https://evil.example/auth/login?return=/fleet", {}]]) {
    const r = await gate(url, { headers });
    const to = new URL(r.headers.get("location") ?? "about:blank");
    const pair = cookieOf(r, SIGNER_OAUTH_COOKIE);
    const st = pair ? stateOf(pair) : {};
    ok(r.status === 302 && to.searchParams.get("redirect_uri") === `${SIGNER_ORIGIN}/auth/callback` && st.redirect_uri === `${SIGNER_ORIGIN}/auth/callback` && st.ret === "/fleet", `G4: ${what}: the redirect_uri is SIGNER_ORIGIN/auth/callback`, { status: r.status, st });
    const cb = await callback({ to, oauth: pair }, "user_01G4", `session_g4${count}`, {});
    ok(cb.status === 302 && cb.headers.get("location") === `${SIGNER_ORIGIN}/fleet`, `G4: ${what}: the callback's location is on SIGNER_ORIGIN`, cb.headers.get("location"));
  }
  // (the public fetch has no way into the signer's context: a request for the signer's host there is the app's sign-in,
  // refused for another origin, and never sets the signer's state)
  const r = await pub(`${SIGNER_ORIGIN}/auth/login`);
  ok(r.status === 404 && !cookieLine(r, SIGNER_OAUTH_COOKIE) && !cookieLine(r, APP_OAUTH_COOKIE), "§6: the public fetch, asked for the signer's host, is no signer sign-in (404, no state)", r.status);
}

// G4 (T2): a request reaching SignerGate for another host and scheme, with X-Forwarded-Host, is served at SIGNER_ORIGIN:
// its login's every absolute URL names it; and the share and fleet handlers, under the signer context, serve nothing for
// any other origin (so SignerGate's rebuilding of the request is what lets these through)
{
  const r = await gate("http://evil.example/auth/login?return=/fleet", { headers: { "x-forwarded-host": "evil.example", host: "evil.example" } });
  const loc = r.headers.get("location") ?? "";
  const to = loc ? new URL(loc) : null;
  const absolute = [...decodeURIComponent(loc).matchAll(/https?:\/\/[^/?&#\s]+/g)].map((m) => m[0]).filter((o) => o !== WORKOS);
  ok(r.status === 302 && to?.origin === WORKOS && to.searchParams.get("redirect_uri") === `${SIGNER_ORIGIN}/auth/callback` && absolute.length >= 1 && absolute.every((o) => o === SIGNER_ORIGIN), "T2: http://evil.example/auth/login through SignerGate: its redirect_uri, and every absolute URL but WorkOS's own, is SIGNER_ORIGIN", { s: r.status, absolute });
  const st = stateOf(cookieOf(r, SIGNER_OAUTH_COOKIE));
  ok(st.redirect_uri === `${SIGNER_ORIGIN}/auth/callback` && st.ret === "/fleet", "T2: and its signed state names SIGNER_ORIGIN's callback");
  const s = await signerRow(db, {});
  ok((await gate("http://evil.example/api/fleet/v1/session", { headers: { cookie: s.cookie, "x-forwarded-host": "evil.example" } })).status === 200, "T2: a fleet read for another host through SignerGate is served (at SIGNER_ORIGIN)");
  // (and without SignerGate's rebuilding, the handlers themselves refuse another origin: the direct seam, its URL left
  // as it came, never reaches a session)
  ok((await gate("http://evil.example/auth/callback?error=access_denied&state=x")).status !== 404, "T2 (control): a callback through SignerGate for another host reaches the handler");
}
// N4: a signer login asked for WorkOS's sign-up screen (called past SignerGate's table, which would 404 the key) still
// asks for no sign-up screen, and is still a fresh sign-in
{
  const r = await pub("/__signer-direct/auth/login?screen=sign-up");
  const to = r.headers.get("location") ? new URL(r.headers.get("location")) : null;
  ok(r.status === 302 && to && !to.searchParams.has("screen_hint") && to.searchParams.get("max_age") === "0", "N4: a signer login asked for sign-up: no screen_hint, max_age=0", r.status);
  const a = await pub("/auth/login?screen=sign-up");
  ok(new URL(a.headers.get("location")).searchParams.get("screen_hint") === "sign-up", "N4 (control): the app's login asked for it: screen_hint=sign-up");
}

// the callback makes a 'signer' row: an idle limit of an hour, 8 hours absolute, reauth_ms now; its cookie __Host-sb_signer
let alice;
{
  const before = fake.authCalls;
  alice = await signerSignIn("user_01ALICE", "session_alice1", { login: "?return=/fleet" });
  const t1 = Date.now();
  const cb = alice.cb;
  ok(cb.status === 302 && cb.headers.get("location") === `${SIGNER_ORIGIN}/fleet` && fake.authCalls === before + 1, "S2: the callback exchanges the code and returns to SIGNER_ORIGIN/fleet", { s: cb.status, l: cb.headers.get("location") });
  const line = cookieLine(cb, SIGNER_COOKIE) ?? "";
  ok(/^__Host-sb_signer=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800$/.test(line), "G6: the session cookie is __Host-sb_signer: Secure, HttpOnly, SameSite=Strict, Path=/, no Domain, 8 hours", line);
  ok(!cookieLine(cb, APP_COOKIE), "G6: no app session cookie is set at the signer origin");
  ok(/^__Host-sb_signer_oauth=; .*Max-Age=0$/.test(cookieLine(cb, SIGNER_OAUTH_COOKIE) ?? ""), "G7: the state cookie is cleared");
  const [row] = await sessions("token_hash = ?1", sha(tokenOf(alice.cookie)));
  ok(row?.kind === "signer" && row.idle_s === 3600 && row.last_used === row.created && row.abs_expires === row.created + 28800 && row.expires === row.created + 3600, "S2: a 'signer' row: idle 1 hour from its last use, absolute end 8 hours", row);
  ok(row && row.reauth_ms >= t0 - 1000 && row.reauth_ms <= t1 + 1000 && row.provider_sid === "session_alice1" && row.refresh_ct === null, "S2: reauth_ms is now (a fresh sign-in), it holds its WorkOS sid, and no refresh token", row);
  const s = await fleetSession(alice.cookie);
  const sj = await jsonOf(s);
  ok(s.status === 200 && sj?.account === row?.account_id && sj?.reauth_ms === row?.reauth_ms, "S2: the signer session is a session through SignerGate (GET /session)", sj);
  alice.account = row?.account_id;
  alice.reauth = row?.reauth_ms;
  // (the same person's identity and account as the app's: one account, two sessions of different kinds)
  const app = await appSignIn("user_01ALICE", "session_aliceapp");
  const [arow] = await sessions("token_hash = ?1", sha(tokenOf(app.cookie)));
  ok(arow?.kind === "workos" && arow.account_id === alice.account, "S2: the app's sign-in of the same person is the same account, a 'workos' row");
  alice.app = app.cookie;
}

// the return location: only a plain path on SIGNER_ORIGIN; everything else ends at SIGNER_ORIGIN/ (§9)
{
  for (const ret of ["//evil.example", "/\\evil.example", "/%2F%2Fevil.example", "https://dev.sagebrush.space/x", "/x\ny", "/x\r\nLocation: https://evil.example", "/a?b=c", "/a#b", "https://keys-dev.sagebrush.space/x"]) {
    const l = await gate(`/auth/login?return=${encodeURIComponent(ret)}`);
    if (l.status !== 302) {
      ok(l.status === 404, `§9: return ${JSON.stringify(ret)}: refused at login`, l.status);
      continue;
    }
    const to = new URL(l.headers.get("location"));
    const cb = await callback({ to, oauth: cookieOf(l, SIGNER_OAUTH_COOKIE) }, "user_01RET", `session_ret${count}`);
    ok(cb.status === 302 && cb.headers.get("location") === `${SIGNER_ORIGIN}/`, `§9: return ${JSON.stringify(ret)}: ends at SIGNER_ORIGIN/`, cb.headers.get("location"));
  }
  // N3: the dot rule: no segment may start with a dot ("/.x", "/a/.b", "/..x"), anything else of the plain alphabet is kept
  for (const [ret, want] of [["/.x", "/"], ["/a/.b", "/"], ["/..x", "/"], ["/a.b", "/a.b"], ["/a/b./c", "/a/b./c"], ["/a/", "/a/"]]) {
    const lr = await gate(`/auth/login?return=${encodeURIComponent(ret)}`);
    const cb = await callback({ to: new URL(lr.headers.get("location")), oauth: cookieOf(lr, SIGNER_OAUTH_COOKIE) }, "user_01RET", `session_dot${count}`);
    ok(cb.headers.get("location") === `${SIGNER_ORIGIN}${want}`, `N3: return ${ret}: ends at SIGNER_ORIGIN${want}`, cb.headers.get("location"));
  }
  const l = await gate(`/auth/login?return=${encodeURIComponent("/fleet/hosts")}`);
  const cb = await callback({ to: new URL(l.headers.get("location")), oauth: cookieOf(l, SIGNER_OAUTH_COOKIE) }, "user_01RET", "session_retok");
  ok(cb.headers.get("location") === `${SIGNER_ORIGIN}/fleet/hosts`, "§9 (control): a plain path is kept, on SIGNER_ORIGIN", cb.headers.get("location"));
}

// §2: a signer sign-in for a person with no account here makes no account and no session: a plain page sends them to
// sign up on the app (AUTH_ORIGIN, as configured), and their WorkOS session is revoked
{
  const tables = async () => JSON.stringify(await db.prepare("SELECT (SELECT COUNT(*) FROM accounts) a, (SELECT COUNT(*) FROM identities) i, (SELECT COUNT(*) FROM sessions) s").first());
  for (const [what, url, headers] of [["at SIGNER_ORIGIN", null, {}], ["for another host, with X-Forwarded-Host", "https://evil.example/auth/login", { "x-forwarded-host": "evil.example" }]]) {
    const l = url ? await (async () => { const r = await gate(url, { headers }); return { r, to: new URL(r.headers.get("location")), oauth: cookieOf(r, SIGNER_OAUTH_COOKIE) }; })() : await login("");
    const before = await tables(), calls = fake.authCalls;
    fake.revoked = [];
    const sid = `session_noacct${count}`;
    const r = await callback(l, `user_01NOACCT${count}`, sid, { noAccount: true });
    const body = await r.text();
    const links = [...body.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    ok(r.status === 403 && /^text\/html/.test(r.headers.get("content-type") ?? "") && !cookieLine(r, SIGNER_COOKIE) && /^__Host-sb_signer_oauth=; .*Max-Age=0$/.test(cookieLine(r, SIGNER_OAUTH_COOKIE) ?? ""), `N1 (${what}): no account: a 403 page, no session cookie, the state cleared`, r.status);
    ok(JSON.stringify(links) === JSON.stringify([`${APP_ORIGIN}/`]) && /sign up/i.test(body) && !/<script/i.test(body) && !body.includes("evil.example") && !body.includes(SIGNER_ORIGIN), `N1 (${what}): the page links the app (AUTH_ORIGIN) and nothing else, never the request's host`, links);
    ok((await tables()) === before && fake.authCalls === calls + 1, `N1 (${what}): no account, no identity, no session made (one token call, WorkOS's own)`);
    await pub("/__drain", { method: "POST" });
    ok(fake.revoked.includes(sid), `N1 (${what}): the WorkOS session it made is revoked`, fake.revoked);
  }
  // (once the person has an account, by an app sign-up, the same sign-in makes the signer session)
  const l = await login("");
  const app = await appSignIn("user_01NOACCTLATER");
  const r = await callback(l, "user_01NOACCTLATER", "session_noacctlater", { noAccount: true });
  ok(app.cookie && r.status === 302 && cookieOf(r, SIGNER_COOKIE), "N1 (control): after an app sign-up, the signer sign-in makes its session");
}

// H2: each context's callback refuses the other's state, under either cookie name: no exchange, no session
{
  const sl = await login("");
  const al = await login("", { app: true });
  for (const [what, l, app, cookie] of [
    ["a public callback, a signer state under the app's cookie name", sl, true, `${APP_OAUTH_COOKIE}=${tokenOf(sl.oauth)}`],
    ["a public callback, a signer state under its own name", sl, true, sl.oauth],
    ["a SignerGate callback, an app state under __Host-sb_signer_oauth", al, false, `${SIGNER_OAUTH_COOKIE}=${tokenOf(al.oauth)}`],
    ["a SignerGate callback, an app state under the app's name", al, false, al.oauth],
  ]) {
    const n = await sessionCount(), calls = fake.authCalls;
    const r = await callback(l, "user_01H2", `session_h2${count}`, { app, cookie });
    ok(r.status === 400 && fake.authCalls === calls && (await sessionCount()) === n && !cookieLine(r, SIGNER_COOKIE) && !cookieLine(r, APP_COOKIE), `H2: ${what}: refused, no exchange, no session`, r.status);
  }
  // (and the state itself wasn't spent: its own context's callback still completes)
  const r = await callback(sl, "user_01H2", "session_h2own");
  ok(r.status === 302 && cookieOf(r, SIGNER_COOKIE), "H2 (control): the signer state, at its own callback, completes");
}

// G7: a callback with a code but no matching state cookie makes no session
{
  const l = await login("");
  const other = await login("");
  for (const [what, cookie] of [["no state cookie", null], ["another sign-in's state cookie", other.oauth], ["two state cookies", `${l.oauth}; ${l.oauth}`], ["a tampered state cookie", `${SIGNER_OAUTH_COOKIE}=${tokenOf(l.oauth).slice(0, -1)}${tokenOf(l.oauth).endsWith("a") ? "b" : "a"}`]]) {
    const n = await sessionCount(), calls = fake.authCalls;
    const r = await callback(l, "user_01G7", `session_g7${count}`, { cookie });
    ok(r.status === 400 && fake.authCalls === calls && (await sessionCount()) === n && !cookieLine(r, SIGNER_COOKIE), `G7: a callback with ${what}: no exchange, no session`, r.status);
  }
}

// B3: the state's HMAC, on both callbacks: a bad MAC, a missing MAC, an expired state, and a state used once already are
// refused before any WorkOS exchange (the fake counts every token call: none)
{
  const LABELS = { app: "workos-oauth", signer: "workos-signer-oauth" };
  for (const app of [true, false]) {
    const where = app ? "public" : "signer";
    const mac = (payload, label = app ? LABELS.app : LABELS.signer) => createHmac("sha256", SESSION_KEY).update(label + "\n" + payload).digest("hex");
    const name = app ? APP_OAUTH_COOKIE : SIGNER_OAUTH_COOKIE;
    const l = await login("", { app });
    const [payload, sig] = tokenOf(l.oauth).split(".");
    const st = stateOf(l.oauth);
    // (a forged state past its exp, under a valid MAC: only the expiry refuses it)
    const expired = Buffer.from(JSON.stringify({ ...st, exp: nowS() - 1 })).toString("base64url");
    // (the other context's kind and redirect_uri, under THIS context's own label: only H2's check refuses it)
    const crossed = Buffer.from(JSON.stringify({ ...st, kind: app ? "signer" : "app", redirect_uri: app ? `${SIGNER_ORIGIN}/auth/callback` : `${APP_ORIGIN}/auth/callback` })).toString("base64url");
    const kindOnly = Buffer.from(JSON.stringify({ ...st, kind: app ? "signer" : "app" })).toString("base64url");
    const uriOnly = Buffer.from(JSON.stringify({ ...st, redirect_uri: app ? `${SIGNER_ORIGIN}/auth/callback` : `${APP_ORIGIN}/auth/callback` })).toString("base64url");
    for (const [what, cookie] of [
      ["a bad MAC", `${name}=${payload}.${sig.slice(0, -1)}${sig.endsWith("0") ? "1" : "0"}`],
      ["a MAC under another key", `${name}=${payload}.${createHmac("sha256", "another-key").update("workos-oauth\n" + payload).digest("hex")}`],
      ["a MAC for another label", `${name}=${payload}.${createHmac("sha256", SESSION_KEY).update("oauth\n" + payload).digest("hex")}`],
      // (domain separation: this context's own state, MAC'd under the other context's label)
      [`its own state under the ${app ? "signer's" : "app's"} label`, `${name}=${payload}.${mac(payload, app ? LABELS.signer : LABELS.app)}`],
      ["a missing MAC", `${name}=${payload}`], ["an empty MAC", `${name}=${payload}.`],
      ["an expired state (valid MAC)", `${name}=${expired}.${mac(expired)}`],
      ["the other context's kind and redirect_uri under this context's own label (H2)", `${name}=${crossed}.${mac(crossed)}`],
      // (one field at a time, each under the label this callback accepts, so only that field's check can refuse it)
      [`kind "${app ? "signer" : "app"}" with this context's own redirect_uri, validly signed (H2, the kind alone)`, `${name}=${kindOnly}.${mac(kindOnly)}`],
      [`this context's kind with the ${app ? "signer's" : "app's"} redirect_uri, validly signed (H2, the redirect_uri alone)`, `${name}=${uriOnly}.${mac(uriOnly)}`],
    ]) {
      const n = await sessionCount(), calls = fake.authCalls;
      const r = await callback(l, "user_01B3", `session_b3${count}`, { app, cookie });
      ok(r.status === 400 && fake.authCalls === calls && (await sessionCount()) === n, `B3: the ${where} callback with ${what}: refused, no token call, no session`, { s: r.status, calls: fake.authCalls - calls });
    }
    // (the control, with the forged path's own MAC: the expired state's twin, unexpired, is accepted)
    const fresh = Buffer.from(JSON.stringify({ ...st, exp: nowS() + 300 })).toString("base64url");
    const calls0 = fake.authCalls;
    const good = await callback(l, "user_01B3", `session_b3ok${app ? 1 : 2}`, { app, cookie: `${name}=${fresh}.${mac(fresh)}` });
    ok(good.status === 302 && fake.authCalls === calls0 + 1, `B3 (control): the ${where} callback with a validly signed state: one token call, signed in`, good.status);
    // (replayed: the same state cookie and state again, with a new code WorkOS would accept)
    const n = await sessionCount(), calls = fake.authCalls;
    const again = await callback(l, "user_01B3", `session_b3re${app ? 1 : 2}`, { app, cookie: `${name}=${fresh}.${mac(fresh)}` });
    ok(again.status === 400 && fake.authCalls === calls && (await sessionCount()) === n, `B3: the ${where} callback with a state used once already: refused, no token call, no session`, again.status);
  }
}

// H3: the callback's query; its error answer echoes nothing
{
  const l = await login("");
  const state = l.to.searchParams.get("state");
  for (const [what, q] of [
    ["a duplicate state", `?code=abc&state=${state}&state=${state}`], ["a missing state", "?code=abc"], ["an extra key", `?code=abc&state=${state}&x=1`],
    ["an over-long code", `?code=${"a".repeat(513)}&state=${state}`], ["both code and error", `?code=abc&error=access_denied&state=${state}`], ["an error outside [a-z_]", `?error=Access-Denied&state=${state}`],
    ["an empty code", `?code=&state=${state}`], ["an over-long state", `?code=abc&state=${"s".repeat(257)}`], ["an over-long error_description", `?error=access_denied&state=${state}&error_description=${"d".repeat(1025)}`],
    ["error_description beside a code", `?code=abc&state=${state}&error_description=x`],
    ["an error of 65 bytes", `?error=${"e".repeat(65)}&state=${state}`], ["an error with a space", `?error=access%20denied&state=${state}`], ["an error with a +", `?error=access+denied&state=${state}`],
  ]) {
    const calls = fake.authCalls;
    const r = await gate(`/auth/callback${q}`, { headers: { cookie: l.oauth } });
    ok(r.status === 404 && fake.authCalls === calls && !setCookies(r).length, `H3: callback with ${what}: 404 from SignerGate`, r.status);
  }
  // (success reaches the handler: above, every sign-in. The error form does too: the state spent, back to SIGNER_ORIGIN, and
  // neither error nor error_description is echoed in any header or the body)
  const MARK = "zq_marker_err", DMARK = "ZQ-description-marker-7731";
  const r = await gate(`/auth/callback?error=${MARK}&state=${state}&error_description=${encodeURIComponent(`${DMARK} <script>`)}`, { headers: { cookie: l.oauth } });
  const body = await r.text();
  const all = [...r.headers].map(([k, v]) => `${k}: ${v}`).join("\n") + "\n" + body;
  ok(r.status === 302 && r.headers.get("location") === `${SIGNER_ORIGIN}/`, "H3: a callback with an error reaches the handler: back to SIGNER_ORIGIN/", { s: r.status, l: r.headers.get("location") });
  ok(!all.includes(MARK) && !all.includes(DMARK) && !all.includes("zq_") && !all.toLowerCase().includes("zq-description"), "§9: the error and error_description are echoed nowhere (no header, no body)", all);
  const again = await callback(l, "user_01H3", "session_h3");
  ok(again.status === 400, "H3: the state an error answer spent can't be used again");
}

// ---- 2. the kinds never cross (G1, G6)
{
  const none = await fleetSession(null);
  ok(none.status === 401 && (await jsonOf(none))?.error === "unauthenticated", "G1: SignerGate with no session: 401");
  ok((await fleetSession(alice.app)).status === 401, "G1: SignerGate with an app session (its own cookie): 401");
  ok((await fleetSession(`${SIGNER_COOKIE}=${tokenOf(alice.app)}`)).status === 401, "G1: an app token placed in __Host-sb_signer: 401");
  ok((await fleetSession(`${alice.app}; ${alice.cookie}`)).status === 200, "G1 (control): the signer cookie beside the app's: the signer session, read alone");
  ok((await pub("/api/share/me", { headers: { cookie: alice.cookie } })).status === 401, "G6: the app origin ignores __Host-sb_signer (/api/share/me: 401)");
  ok((await pub("/api/fleet/v1/session", { headers: { cookie: alice.cookie } })).status === 401, "G6: the app origin's fleet routes ignore it too (401)");
  ok((await pub("/api/share/me", { headers: { cookie: `${APP_COOKIE}=${tokenOf(alice.cookie)}` } })).status === 401, "G6: a signer token replayed in the app's own cookie: 401");
  ok((await pub("/api/share/me", { headers: { cookie: alice.app } })).status === 200, "G6 (control): the app session on the app origin: 200");
  const out = await pub("/auth/logout-everywhere", { method: "POST", headers: { cookie: `${APP_COOKIE}=${tokenOf(alice.cookie)}`, origin: APP_ORIGIN } });
  ok(out.status === 401 && (await fleetSession(alice.cookie)).status === 200, "G6: a signer token can't sign the account out everywhere from the app origin");
}

// S2: two __Host-sb_signer cookies are refused; a tossed cookie of a similar name is ignored
{
  const junk = `${SIGNER_COOKIE}=${randomBytes(32).toString("base64url")}`;
  ok((await fleetSession(`${alice.cookie}; ${junk}`)).status === 401 && (await fleetSession(`${junk}; ${alice.cookie}`)).status === 401, "S2: two __Host-sb_signer cookies (either order): 401");
  ok((await fleetSession(`${alice.cookie}; ${alice.cookie}`)).status === 401, "S2: the same cookie twice: 401");
  for (const name of ["sb_signer", "__Secure-sb_signer", "__host-sb_signer", "__Host-sb_signer2", " __Host-sb_signer_x"]) {
    const tossed = `${name.trim()}=${tokenOf(alice.cookie)}`;
    ok((await fleetSession(tossed)).status === 401 && (await fleetSession(`${tossed}; ${alice.cookie}`)).status === 200, `S2: a tossed ${name.trim()} is ignored (alone: 401; beside the real one: 200)`);
  }
}

// ---- 3. SignerGate's table (G2, H1, H3) and the Origin check (G3)
const allow = await allowTable();
{
  ok(allow.SIGNER_ROUTES.length === 11 && JSON.stringify(allow.SIGNER_ROUTES.map((r) => `${r.method} ${r.path}`)) === JSON.stringify(["GET /auth/login", "GET /auth/callback", "POST /auth/logout", "GET /api/fleet/v1/session", "GET /api/fleet/v1/fleet", "GET /api/fleet/v1/chain", "GET /api/fleet/v1/hosts", "POST /api/fleet/v1/chain", "POST /api/fleet/v1/pairings/lookup", "POST /api/fleet/v1/pairings/approve", "POST /api/fleet/v1/hosts/{host}/grants"]), "G2: the table is exactly G2's ten routes and the host grant's");
  const notFound = async (r) => r.status === 404 && (await jsonOf(r))?.error === "not found";
  const valid = { "/auth/login": "", "/auth/callback": "?error=access_denied&state=s", "/api/fleet/v1/chain": "" };
  const HOST = "rwpehpiivqhr3i2qqz45o4gqx4";
  for (const r0 of allow.SIGNER_ROUTES) {
    const route = { ...r0, path: r0.path.replace("{host}", HOST) };
    const q = route.method === "GET" ? (valid[route.path] ?? "") : "";
    const init = (method) => ({ method, headers: { cookie: alice.cookie, ...SIGNER_POST, "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
    ok(!(await notFound(await gate(route.path + q, init(route.method)))), `H1: ${route.method} ${route.path}${q}: accepted by SignerGate`);
    // (wrong methods: PUT and DELETE always, and the other of GET and POST where the table hasn't that pair too)
    const other = route.method === "GET" ? "POST" : "GET";
    for (const method of ["PUT", "DELETE", ...(allow.SIGNER_ROUTES.some((x) => x.path === route.path && x.method === other) ? [] : [other])]) {
      ok(await notFound(await gate(route.path + q, init(method))), `H1: ${method} ${route.path}: 404`);
    }
    ok(await notFound(await gate(route.path + "/" + q, init(route.method))), `H1: ${route.method} ${route.path}/ (trailing slash): 404`);
    ok(await notFound(await gate(route.path + (q ? q + "&zz=1" : "?zz=1"), init(route.method))), `H1: ${route.method} ${route.path} with an extra query key: 404`);
    ok(await notFound(await gate(route.path.toUpperCase() + q, init(route.method))), `H1: ${route.method} ${route.path.toUpperCase()}: 404`);
  }
  // (the "{host}" segment is exactly a fleet id at SignerGate too)
  for (const seg of ["x", HOST.toUpperCase(), HOST + "a", `${HOST}/x`]) ok(await notFound(await gate(`/api/fleet/v1/hosts/${seg}/grants`, { method: "POST", headers: { cookie: alice.cookie, ...SIGNER_POST, "content-type": "application/json" }, body: "{}" })), `H1: POST /api/fleet/v1/hosts/${seg}/grants: 404`);
  for (const q of ["?after=0", "?after=7", "?after=123456789012345"]) ok(!(await notFound(await gate(`/api/fleet/v1/chain${q}`, { headers: { cookie: alice.cookie } }))), `H3: GET /chain${q}: accepted`);
  for (const q of ["?after=1234567890123456", "?after=", "?after=-1", "?after=1&after=2", "?after=1&x=1", "?before=1", "?after=1e3", "?after=%31"]) ok(await notFound(await gate(`/api/fleet/v1/chain${q}`, { headers: { cookie: alice.cookie } })), `H3: GET /chain${q}: 404`);
  // (QUERY_MAX: an error callback whose every key and value is at its bound, sent fully percent-encoded, is 4,118 bytes;
  // the same keys and values sent plainly are well under it)
  const pct = (x) => [...Buffer.from(x)].map((b) => "%" + b.toString(16).padStart(2, "0")).join("");
  const big = { error: "e".repeat(64), state: "s".repeat(256), error_description: "d".repeat(1024) };
  const enc = (f) => "?" + Object.entries(big).map(([k, v]) => `${f(k)}=${f(v)}`).join("&");
  ok(enc(pct).length - 1 > 4096 && enc((x) => x).length - 1 < 4096, "H3: the query bound's two probes are on either side of it");
  ok(await notFound(await gate(`/auth/callback${enc(pct)}`)), "H3: a callback query over 4096 bytes: 404");
  ok(!(await notFound(await gate(`/auth/callback${enc((x) => x)}`))), "H3 (control): the same keys and values, under 4096 bytes: accepted");
  for (const path of ["/api/sync/v1/chain", "/api/admin/x", "/api/share/me", "/auth/dev", "/auth/logout-everywhere", "/api/fleet/v1/host/lease", "/api/fleet/v1/host/pair", `/api/fleet/v1/hosts/x/grants`, "/", "/healthz"]) {
    for (const method of ["GET", "POST"]) ok(await notFound(await gate(path, { method, headers: { cookie: alice.cookie, ...SIGNER_POST }, ...(method === "POST" ? { body: "{}" } : {}) })), `G2: SignerGate ${method} ${path}: 404, even called directly`);
  }
  // (unconfigured, SignerGate answers nothing: 404 everywhere, never served under a guessed origin)
  for (const [what, origin] of [["no SIGNER_ORIGIN", undefined], ["SIGNER_ORIGIN with a trailing slash", `${SIGNER_ORIGIN}/`], ["SIGNER_ORIGIN with a path (N2)", `${SIGNER_ORIGIN}/x`], ["an http SIGNER_ORIGIN", "http://keys-dev.sagebrush.space"]]) {
    const bare = await signerSite({ bindings: { SIGNER_ORIGIN: origin }, outbound });
    try {
      const s = await signerRow(bare.shareDb, {});
      ok(await notFound(await bare.gate("/auth/login")) && await notFound(await bare.gate("/api/fleet/v1/session", { headers: { cookie: s.cookie } })) && await notFound(await bare.gate("/auth/logout", { method: "POST", headers: { cookie: s.cookie, ...SIGNER_POST } })) && (await bare.pub("/api/share/me")).status === 401, `SignerGate with ${what}: 404 to everything (the public fetch unchanged)`);
    } finally { await bare.dispose(); }
  }
}

// G3: every signer POST needs Origin === SIGNER_ORIGIN exactly and Sec-Fetch-Site: same-origin; the sign-out included
{
  const bob = await signerSignIn("user_01BOB", "session_bob1");
  const bobHash = sha(tokenOf(bob.cookie));
  const live = async () => (await sessions("token_hash = ?1", bobHash)).length === 1;
  for (const [what, h] of [
    ["no Origin", { "sec-fetch-site": "same-origin" }], ["the app's Origin", { origin: APP_ORIGIN, "sec-fetch-site": "same-origin" }], ["Origin null", { origin: "null", "sec-fetch-site": "same-origin" }],
    ["Origin with a trailing slash", { origin: `${SIGNER_ORIGIN}/`, "sec-fetch-site": "same-origin" }], ["an http Origin", { origin: "http://keys-dev.sagebrush.space", "sec-fetch-site": "same-origin" }],
    ["Sec-Fetch-Site same-site", { origin: SIGNER_ORIGIN, "sec-fetch-site": "same-site" }], ["Sec-Fetch-Site cross-site", { origin: SIGNER_ORIGIN, "sec-fetch-site": "cross-site" }], ["no Sec-Fetch-Site", { origin: SIGNER_ORIGIN }],
  ]) {
    const r = await gate("/auth/logout", { method: "POST", headers: { cookie: bob.cookie, ...h } });
    ok(r.status === 403 && (await jsonOf(r))?.error === "origin" && (await live()) && !cookieLine(r, SIGNER_COOKIE), `G3: a signer sign-out with ${what}: 403 origin, the session stands`, r.status);
  }
  ok((await gate("/auth/logout", { method: "POST", headers: { ...SIGNER_POST, "content-length": String(200_000) }, body: "x".repeat(200_000) })).status === 413, "H1: a signer POST over the body bound: 413");
  // (S2 at sign-out: two cookies end nothing)
  const two = await gate("/auth/logout", { method: "POST", headers: { cookie: `${bob.cookie}; ${bob.cookie}`, ...SIGNER_POST } });
  ok(two.status === 400 && (await live()), "S2: a sign-out with two signer cookies: refused, nothing ended");
  // (T5: share's own sign-out, called directly with a signer context past SignerGate, holds the Origin check itself)
  for (const [what, h] of [["the app's Origin", { origin: APP_ORIGIN, "sec-fetch-site": "same-origin" }], ["no Origin", { "sec-fetch-site": "same-origin" }], ["Sec-Fetch-Site cross-site", { origin: SIGNER_ORIGIN, "sec-fetch-site": "cross-site" }]]) {
    const r = await pub("/__signer-direct/auth/logout", { method: "POST", headers: { cookie: bob.cookie, ...h } });
    ok(r.status === 403 && (await jsonOf(r))?.error === "origin" && (await live()) && (await fleetSession(bob.cookie)).status === 200, `T5: share's signer sign-out called directly with ${what}: 403 origin, the session still live`, r.status);
  }
  // (an app token in the signer cookie ends nothing of the app's)
  const appRows = (await sessions("token_hash = ?1", sha(tokenOf(alice.app)))).length;
  await gate("/auth/logout", { method: "POST", headers: { cookie: `${SIGNER_COOKIE}=${tokenOf(alice.app)}`, ...SIGNER_POST } });
  ok(appRows === 1 && (await sessions("token_hash = ?1", sha(tokenOf(alice.app)))).length === 1, "G1: a signer sign-out naming an app token ends no app session");
  fake.revoked = [];
  const out = await gate("/auth/logout", { method: "POST", headers: { cookie: bob.cookie, ...SIGNER_POST } });
  ok(out.status === 200 && !(await live()) && /^__Host-sb_signer=; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=0$/.test(cookieLine(out, SIGNER_COOKIE) ?? ""), "S3: the signer sign-out ends that session and clears its cookie", cookieLine(out, SIGNER_COOKIE));
  await pub("/__drain", { method: "POST" });
  ok(fake.revoked.includes("session_bob1"), "S3: its WorkOS session is revoked", fake.revoked);
  ok((await fleetSession(bob.cookie)).status === 401, "S3: after it, the cookie is no session");
}

// ---- 4. a signer session's idle and absolute ends (d1 §2)
{
  const t = nowS();
  const fresh = await signerRow(db, { at: t - 100 });
  ok((await fleetSession(fresh.cookie)).status === 200, "E0 (control): a signer row written as the callback writes it is a session");
  const idle = await signerRow(db, { at: t - 3700, lastUsed: t - 3601 });
  ok((await fleetSession(idle.cookie)).status === 401, "E1: unused for an hour and a second: 401 (idle end)");
  const touched = await signerRow(db, { at: t - 2000, lastUsed: t - 1900 });
  ok((await fleetSession(touched.cookie)).status === 200, "E1: used 1,900 s ago: still a session");
  const [tr] = await sessions("token_hash = ?1", touched.hash);
  ok(tr.last_used >= t && tr.expires === Math.min(tr.abs_expires, tr.last_used + 3600), "E1: and the use moved its idle end (last_used now, expires an hour on)", tr);
  const old = await signerRow(db, { at: t - 8 * 3600 - 5, lastUsed: t - 60, set: { expires: t - 5 } });
  ok((await fleetSession(old.cookie)).status === 401, "E2: past 8 hours from its start, however recently used: 401 (absolute end)");
  const almost = await signerRow(db, { at: t - 8 * 3600 + 120, lastUsed: t - 60 });
  ok((await fleetSession(almost.cookie)).status === 200, "E2 (control): 2 minutes before its absolute end, used a minute ago: a session");
  const [ar] = await sessions("token_hash = ?1", almost.hash);
  ok(ar.expires <= ar.abs_expires, "E2: a touch never moves it past its absolute end", ar);
  for (const [what, set] of [["an absolute end past 8 hours", { abs_expires: t + 9 * 3600, expires: t + 3000 }], ["an idle limit of 2 hours", { idle_s: 7200 }], ["no last use", { last_used: null }],
    ["expires past its idle end", { last_used: t - 100, expires: t + 3600 }], ["no absolute end", { abs_expires: null }]]) {
    const bad = await signerRow(db, { at: t - 10, set });
    ok((await fleetSession(bad.cookie)).status === 401, `E3: a signer row with ${what}: no session (only a whole row counts)`);
  }
  const disabled = await signerRow(db, { at: t - 10 });
  await db.prepare("UPDATE accounts SET disabled = ?2 WHERE account_id = ?1").bind(disabled.account, t).run();
  ok((await fleetSession(disabled.cookie)).status === 401, "E3: a signer row of a disabled account: 401");
  // (the sweep: an ended signer row goes, its WorkOS session's revocation queued, as a WorkOS session's)
  await db.prepare("DELETE FROM revoke_outbox").run();
  await pub("/__scheduled", { method: "POST" });
  ok((await sessions("token_hash = ?1", idle.hash)).length === 0 && (await sessions("token_hash = ?1", touched.hash)).length === 1, "E4: the scheduled sweep removes the idle-ended signer row, and keeps the live one");
  ok(fake.revoked.includes(idle.row.provider_sid) || (await db.prepare("SELECT COUNT(*) AS n FROM revoke_outbox WHERE sid = ?1").bind(idle.row.provider_sid).first()).n === 1, "E4: its WorkOS session is revoked (or queued)");
}

// ---- 5. the bulk ends end signer rows in the same batch (G8)
{
  const carol = await signerSignIn("user_01CAROL", "session_carol1");
  const carolApp = await appSignIn("user_01CAROL", "session_carolapp");
  const [crow] = await sessions("token_hash = ?1", sha(tokenOf(carol.cookie)));
  const chain = (cookie) => gate("/api/fleet/v1/chain", { method: "POST", headers: { cookie, ...SIGNER_POST, "x-fleet-expect-account": crow.account_id, "x-fleet-expect-reauth-ms": String(crow.reauth_ms) }, body: "{}" });
  const before = await chain(carol.cookie);
  ok(before.status === 400 && (await jsonOf(before))?.error === "bad_form", "G8 (control): before, the signer POST is past the session check (bad_form)", before.status);
  const all = await pub("/auth/logout-everywhere", { method: "POST", headers: { cookie: carolApp.cookie, origin: APP_ORIGIN } });
  ok(all.status === 200 && (await sessions("account_id = ?1", crow.account_id)).length === 0, "G8: sign-out everywhere from the app origin deletes the account's signer rows with the rest");
  const after = await chain(carol.cookie);
  ok(after.status === 401 && (await jsonOf(after))?.error === "unauthenticated", "G8: after sign-out everywhere, a signer POST is 401", after.status);
  // (disable, and a self-purge: the same)
  const dave = await signerSignIn("user_01DAVE", "session_dave1");
  const [drow] = await sessions("token_hash = ?1", sha(tokenOf(dave.cookie)));
  await pub("/__disable", { method: "POST", body: JSON.stringify({ account: drow.account_id }) });
  ok((await fleetSession(dave.cookie)).status === 401 && (await sessions("account_id = ?1", drow.account_id)).length === 0, "G8: disable ends the signer session");
  const erin = await signerSignIn("user_01ERIN", "session_erin1");
  const erinApp = await appSignIn("user_01ERIN", "session_erinapp");
  const [erow] = await sessions("token_hash = ?1", sha(tokenOf(erin.cookie)));
  const purging = () => pub("/api/share/delete-everything", { method: "POST", headers: { cookie: erinApp.cookie, origin: APP_ORIGIN, "content-type": "application/json", "x-sagebrush-account": erow.account_id }, body: JSON.stringify({ confirm: "delete" }) });
  const unconfirmed = await purging();
  ok(unconfirmed.status === 401 && (await jsonOf(unconfirmed))?.action === "share.delete_everything" && (await fleetSession(erin.cookie)).status === 200 && (await sessions("account_id = ?1", erow.account_id)).length === 2, "G8: with an ordinary sign-in, deleting everything asks for a new one and ends nothing", unconfirmed.status);
  await db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(sha(tokenOf(erinApp.cookie)), Date.now()).run();
  const purge = await purging();
  ok(purge.status === 200 && (await fleetSession(erin.cookie)).status === 401 && (await sessions("account_id = ?1", erow.account_id)).length === 0, "G8: deleting everything (purge) ends the signer session", purge.status);
  // (a sign-in that started before the sign-out everywhere makes no signer session: the barrier, as for the app's)
  const frank = await signerSignIn("user_01FRANK", "session_frank1");
  const [frow] = await sessions("token_hash = ?1", sha(tokenOf(frank.cookie)));
  const pending = await login("");
  const frankApp = await appSignIn("user_01FRANK", "session_frankapp");
  await new Promise((r) => setTimeout(r, 20));
  await pub("/auth/logout-everywhere", { method: "POST", headers: { cookie: frankApp.cookie, origin: APP_ORIGIN } });
  const late = await callback(pending, "user_01FRANK", "session_frank2");
  ok(late.status === 403 && !cookieLine(late, SIGNER_COOKIE) && (await sessions("account_id = ?1", frow.account_id)).length === 0, "G8: a signer sign-in started before sign-out everywhere makes no session", late.status);
}

// ---- 5b. "End all" at the app's origin ends the keys page's confirmed sign-in too (cloud/auth/active-grants.ts)
{
  const hana = await signerSignIn("user_01HANA", "session_hana1"), hanaApp = await appSignIn("user_01HANA", "session_hanaapp");
  const app = async (path, body) => jsonOf(await pub(path, { method: body ? "POST" : "GET", headers: { cookie: hanaApp.cookie, origin: APP_ORIGIN, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  // (a signed write that names its session, and is no entry: the gate judges it before its body is read)
  const [hrow] = await sessions("token_hash = ?1", sha(tokenOf(hana.cookie)));
  const write = async () => { const r = await gate("/api/fleet/v1/chain", { method: "POST", headers: { cookie: hana.cookie, origin: SIGNER_ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json", "x-fleet-expect-account": hrow.account_id, "x-fleet-expect-reauth-ms": String(hrow.reauth_ms) }, body: "{}" }); return { status: r.status, error: (await jsonOf(r))?.error }; };
  const before = await write(), seen = await app("/api/share/fresh");
  ok(before.status === 400 && before.error === "bad_form", "AG8 (control): the keys page's write passes the sign-in gate", before);
  ok(seen.grants.length === 1 && seen.grants[0].keys === true && seen.grants[0].current === false, "AG8: the app lists the keys page's confirmed sign-in", seen);
  const ended = await app("/api/share/fresh/end", { all: true }), after = await write();
  ok(ended.ended === 1 && after.status === 401 && after.error === "fresh_auth_required", "AG8: End all at the app's origin: the keys page's write then asks for a sign-in", { ended, after });
  ok((await fleetSession(hana.cookie)).status === 200, "AG8: and it stays signed in");
}

// ---- 6. a new signer sign-in replaces the signer session it held, and nothing of the app's
{
  const g = await signerSignIn("user_01GRACE", "session_grace1");
  const gApp = await appSignIn("user_01GRACE", "session_graceapp");
  const l = await login("");
  const r = await callback(l, "user_01GRACE", "session_grace2", { cookie: `${l.oauth}; ${g.cookie}; ${gApp.cookie}` });
  const now2 = cookieOf(r, SIGNER_COOKIE);
  ok(r.status === 302 && now2 && (await fleetSession(g.cookie)).status === 401 && (await fleetSession(now2)).status === 200, "S4: a new signer sign-in ends the signer session the browser held");
  ok((await pub("/api/share/me", { headers: { cookie: gApp.cookie } })).status === 200, "S4: and the app session stands");
}

await site.dispose();

// N5: a deployment that isn't WorkOS's (AUTH_PROVIDER "local") holding a 'signer' row: no session, on either path
{
  const local = await signerSite({ bindings: { AUTH_PROVIDER: "local" } });
  try {
    const s = await signerRow(local.shareDb, {});
    ok((await local.gate("/api/fleet/v1/session", { headers: { cookie: s.cookie } })).status === 401, "N5: local mode, a 'signer' row through SignerGate: no session (401)");
    ok((await local.pub("/api/fleet/v1/session", { headers: { cookie: `${APP_COOKIE}=${s.token}` } })).status === 401, "N5: and as the app's cookie on the public path: no session (401)");
    const lo = await signerRow(local.shareDb, { kind: "local" });
    ok((await local.pub("/api/fleet/v1/session", { headers: { cookie: `${APP_COOKIE}=${lo.token}` } })).status === 200, "N5 (control): a whole 'local' row on the public path is a session");
  } finally { await local.dispose(); }
}
console.log(`${count - failures}/${count} signer session checks passed`);
process.exit(failures ? 1 : 0);
