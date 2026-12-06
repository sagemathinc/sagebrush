// ci: web-sync.11 order=10
// The admin page's tests (admin-visibility-plan r1h §7, §7a), in Miniflare with a real D1 and a fake cocalc.ai.
//   node web/cloud/site/src/admin/test-admin.mjs            the tests, then every control (§7a)
//   ADMIN_MUTANT=C18 node …/test-admin.mjs            the tests, then that control only
//   ADMIN_MUTANT=none node …/test-admin.mjs           the tests only
// Each control is one fixed set of text substitutions (each asserted to happen exactly once) in a copy of the sources,
// built and started afresh; the groups its row names run, and the cases that fail must EQUAL its closed set.
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { migrations as shareMigrations } from "../../../share/migrations.mjs";
import { dispatch } from "../../../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url)); // web/cloud/site/src/admin
const web = join(here, "..", "..", "..", "..");
const require = createRequire(join(web, "site", "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test";
const COCALC = "https://cocalc.test";
const SECRET = "client-secret", SESSION_KEY = "session-key", PURGE_KEY = "purge-key";
const CONTRACT_SHA = "8bc526e3584946a8b8600883972845e39eff5c8cfb3be24d0925a52821c637d9";
const contractText = readFileSync(join(here, "cocalc-admin-contract.json"), "utf8");
const CONTRACT = JSON.parse(contractText);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64url = (b) => Buffer.from(b).toString("base64url");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the sources a run builds (the production modules, and this test's entry), copied so a control can change them
// (A, P: active users phase 1: the page's /admin/activity view, and the periods both it and cloud/share/server.ts import)
// (X, Y: core's web/cloud/remote, which cloud/share/server.ts imports for the purge, and its caps table)
// (I, K: core's web/share/identity, which cloud/share/server.ts imports for WorkOS sessions and sealed refresh tokens)
// (Z, U, T, W: core's web/cloud/mirror (the agent chat log mirror), which cloud/share/server.ts imports for the purge, and its format)
// (L: the relay token's inDomain, which the account browser's labels use)
// (G, C: the grant and class routes (sagebrush#2345, #4142), which cloud/share/server.ts imports)
// (V, B: the signer origin's share pieces, which cloud/share/server.ts imports (its cookies, kind sets and sign-in
// context), and the route table they read (web/cloud/keys/allow.ts))
const FILES = { G: "cloud/share/grants.ts", C: "cloud/share/classes.ts", V: "cloud/share/signer.ts", B: "cloud/keys/allow.ts", S: "cloud/site/src/admin/server.ts", Q: "cloud/site/src/admin/queries.ts", R: "cloud/site/src/admin/render.ts", E: "cloud/site/src/admin/test-entry.ts", H: "cloud/share/server.ts", A: "cloud/site/src/admin/activity.ts", P: "cloud/share/periods.ts", X: "cloud/remote/server.ts", Y: "cloud/remote/relay-caps.ts", I: "share/identity/workos.ts", K: "share/identity/seal.ts", Z: "cloud/mirror/server.ts", U: "cloud/mirror/crypto.ts", T: "cloud/mirror/account.ts", W: "workspace/agent-chat/mirror-format.ts", L: "cloud/site/src/relay-token.ts" };
function build(subs = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-admin-"));
  for (const f of Object.values(FILES)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); cpSync(join(web, f), join(dir, f)); }
  // (every relative import of a copied file is copied too, so the list can't go stale silently: a module that starts
  // importing another file fails here, by name, not as bun's unresolved import (the review's F1, CI 41300928357))
  const copied = new Set(Object.values(FILES)), missing = [];
  for (const f of copied) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+"(\.{1,2}\/[^"]+)"/gm)) {
    const t = relative(dir, resolve(dirname(join(dir, f)), m[1]));
    if (!copied.has(t)) missing.push(`${f} imports ${m[1]}`);
  }
  if (missing.length) throw new Error("FILES lacks what the copied sources import: " + missing.join("; "));
  // (and the packages they import, jose for WorkOS tokens, resolve from core's own node_modules, as in place; rmSync
  // removes the link, never what it points to)
  symlinkSync(join(web, "..", "node_modules"), join(dir, "node_modules"), "dir");
  for (const [k, find, repl] of subs) {
    const p = join(dir, FILES[k]), s = readFileSync(p, "utf8"), n = s.split(find).length - 1;
    if (n !== 1) throw new Error(`a control's substitution in ${FILES[k]} matched ${n} times: ${find.slice(0, 80)}`);
    writeFileSync(p, s.replace(find, () => repl));
  }
  const script = execFileSync("bun", ["build", join(dir, FILES.E), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 1 << 26 });
  return { dir, script };
}

// ---- the fake cocalc.ai: the authorize approval, the token exchange and the admin endpoint, per the contract;
// "enforcing" applies cocalc.ai's rules, "told" answers exactly what a case sets.  Its clock is the test's T.
const fake = {};
function fakeReset(opts = {}) {
  Object.assign(fake, { T: 0, mode: "enforcing", told: { endpoint: null, token: null }, accounts: new Map(), sessions: new Map(), grants: new Map(), codes: new Map(), endpointCalls: 0, tokenCalls: 0, contract: [], reuse: !!opts.reuse, hold: { endpoint: null, token: null } });
}
/** r2: the next endpoint or token response is produced, then held until the test releases it (`arrived` resolves
 * once it is held) */
function holdNext(kind) {
  const h = {};
  h.arrived = new Promise((r) => { h.arrive = r; });
  h.gate = new Promise((r) => { h.release = r; });
  fake.hold[kind] = h;
  return h;
}
async function held(kind, response) {
  const h = fake.hold[kind];
  if (!h) return response;
  fake.hold[kind] = null; h.arrive(); await h.gate;
  return response;
}
const basicOk = (req) => req.headers.get("authorization") === "Basic " + Buffer.from("sagebrush:" + SECRET).toString("base64");
function grantAnswer(account, grant) {
  const a = fake.accounts.get(account);
  if (!a || a.deleted || !a.admin) return { admin: false };
  if (!a.twofa) return { admin: true, two_factor: false };
  if (grant === null) return { admin: true, two_factor: true };
  const g = fake.grants.get(grant), s = g && fake.sessions.get(g.sid), T = fake.T;
  if (!g || g.account !== account || !s || s.revoked || !(s.expire > T) || s.factor !== g.factor || s.fresh == null || !(T < s.fresh) || !(g.factor <= T && T < g.factor + 600)) return { admin: true, two_factor: true };
  return { admin: true, two_factor: true, factor_verified_at: g.factor, expires_at: Math.min(Math.floor(Math.min(g.factor + 600, s.expire, s.fresh)), g.issued) };
}
async function cocalc(req) {
  const u = new URL(req.url);
  if (u.pathname === CONTRACT.endpoint.path && req.method === CONTRACT.endpoint.method) {
    fake.endpointCalls++;
    if (u.search) fake.contract.push("endpoint URL must not contain a query");
    if (req.headers.get("content-type") !== "application/json") fake.contract.push("endpoint content-type");
    const body = await req.json();
    for (const k of Object.keys(body)) if (k !== "account_id" && k !== "grant") fake.contract.push("endpoint body " + k);
    if (!basicOk(req)) return Response.json({ error: "invalid_client" }, { status: 401 });
    const t = fake.told.endpoint;
    if (t) {
      if (t.delay) await sleep(t.delay);
      return held("endpoint", new Response(t.raw ?? JSON.stringify(t.body), { status: t.status ?? 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
    }
    return Response.json(grantAnswer(body.account_id, body.grant ?? null), { headers: { "cache-control": "no-store" } });
  }
  if (u.pathname === CONTRACT.token.path && req.method === CONTRACT.token.method) {
    fake.tokenCalls++;
    if (!basicOk(req)) return Response.json({ error: "invalid_client" }, { status: 401 });
    const f = new URLSearchParams(await req.text());
    for (const k of f.keys()) if (!CONTRACT.token.form.includes(k)) fake.contract.push("token form " + k);
    const c = fake.codes.get(f.get("code"));
    if (!c || c.used || f.get("grant_type") !== "authorization_code" || f.get("redirect_uri") !== c.redirect_uri || b64url(createHash("sha256").update(f.get("code_verifier") ?? "").digest()) !== c.challenge)
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    if (!fake.reuse) c.used = true; // (the atomic single use; JS runs this check-and-set without interleaving)
    if (fake.told.token) return Response.json(fake.told.token);
    const s = fake.sessions.get(c.sid), a = fake.accounts.get(c.account), T = fake.T;
    if (!s || s.revoked || !(s.expire > T) || !a || a.deleted || !a.admin || !a.twofa || s.fresh == null || !(T < s.fresh) || !(s.factor <= T && T < s.factor + 600)) return Response.json({ account_id: c.account });
    const grant_id = b64url(randomBytes(18)), expires_at = Math.floor(Math.min(s.factor + 600, s.expire, s.fresh));
    fake.grants.set(grant_id, { account: c.account, sid: c.sid, factor: s.factor, issued: expires_at });
    return held("token", Response.json({ account_id: c.account, admin_grant: { grant_id, factor_verified_at: s.factor, expires_at } }));
  }
  if (u.pathname === "/api/v2/sagebrush/limits") return Response.json({ error: "no_account" }, { status: 404 });
  return new Response("not found", { status: 404 });
}
/** The authorize page's approval, for a fake browser session (the rules of the contract's approves_only_when). */
function approve(location, sid, account) {
  const u = new URL(location);
  if (u.origin !== COCALC || u.pathname !== CONTRACT.authorize.path) fake.contract.push("authorize at " + u.pathname);
  for (const k of u.searchParams.keys()) if (!CONTRACT.authorize.params.includes(k)) fake.contract.push("authorize param " + k);
  for (const [k, v] of Object.entries(CONTRACT.authorize.fixed)) if (u.searchParams.get(k) !== v) fake.contract.push(`authorize ${k}=${u.searchParams.get(k)}`);
  const s = fake.sessions.get(sid), acct = account ?? s?.account;
  const code = b64url(randomBytes(24));
  fake.codes.set(code, { account: acct, sid, challenge: u.searchParams.get("code_challenge"), redirect_uri: u.searchParams.get("redirect_uri"), used: false });
  return { code, state: u.searchParams.get("state") };
}

// (the account browser's labels: synthetic ids in this deployment's lists)
const L_TEST = "f0000000-0000-4000-8000-0000000000e1", L_SYNC = "f0000000-0000-4000-8000-0000000000e2", L_REMOTE = "f0000000-0000-4000-8000-0000000000e3";
const LISTS = { SYNC_TEST_ACCOUNTS: `${L_TEST}, f0000000-0000-4000-8000-0000000000ef`, SYNC_ACCOUNTS: L_SYNC, REMOTE_ACCOUNTS: `${L_REMOTE},${L_TEST}`, RELAY_EMAIL_DOMAIN: "relay.example" };

// ---- one run: a fresh Miniflare with the built script, the migrations applied to SHARE_DB and to an empty EMPTY_DB
async function start(script) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: "site", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB", "EMPTY_DB"], r2Buckets: ["SHARE_BUCKET"],
      bindings: { COCALC_ORIGIN: COCALC, COCALC_CLIENT_SECRET: SECRET, SESSION_KEY, PURGE_KEY, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", ...LISTS }, outboundService: cocalc }],
  }));
  const db = await mf.getD1Database("SHARE_DB"), empty = await mf.getD1Database("EMPTY_DB");
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) { await db.prepare(s).run(); await empty.prepare(s).run(); }
  return { mf, db, empty };
}

// ---- the run's helpers
let R; // { mf, db, empty, dir }
const results = new Map();
let group = "";
const responses = [];
function c(id, cond, what) {
  const key = `${group}.${id}`;
  if (!results.has(key)) results.set(key, true);
  if (!cond) { results.set(key, false); if (process.env.SHOW_FAILS) console.log(`  fail ${key}: ${what}`); }
}
async function site(path, { method = "GET", cookie = "", headers = {}, body } = {}) {
  const r = await dispatch(R.mf, SITE + path, { method, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), origin: SITE, ...headers }, body });
  const text = await r.text();
  const out = { status: r.status, headers: r.headers, text, setCookie: r.headers.getSetCookie?.() ?? [] };
  if (path.startsWith("/admin")) responses.push(out);
  return out;
}
let T0 = 0;
async function setT(t) { fake.T = t; await site(`/__test/clock?t=${t}`); }
async function signIn(account) {
  const r = await dispatch(R.mf, SITE + "/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: account }) });
  const sc = r.headers.getSetCookie().find((x) => x.startsWith("__Host-sb_session="));
  const token = sc.split(";")[0].split("=")[1];
  return { cookie: `__Host-sb_session=${token}`, hash: sha(token), account };
}
/** a cocalc.ai admin with 2FA and one fake browser session (factor F, fresh_auth_until, expire), plus a Sagebrush sign-in */
async function admin(o = {}) {
  const account = randomUUID(), sid = "s-" + randomUUID();
  fake.accounts.set(account, { admin: true, deleted: false, twofa: true });
  fake.sessions.set(sid, { account, factor: o.F ?? fake.T - 60, fresh: o.fresh === undefined ? fake.T + 600 : o.fresh, expire: o.expire ?? fake.T + 86400, revoked: false });
  const sb = await signIn(account);
  return { account, sid, ...sb };
}
const oauthOf = (r) => (r.setCookie.find((x) => x.startsWith("__Host-sb_admin_oauth=")) ?? "").split(";")[0];
/** the handoff, as a browser does it: /admin/auth/start, the approval at cocalc.ai, the callback */
async function handoff(u, o = {}) {
  const s = await site("/admin/auth/start", { cookie: u.cookie });
  const oauth = oauthOf(s);
  const { code, state } = approve(s.headers.get("location"), o.sid ?? u.sid, o.account);
  const cb = await site(`/admin/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(o.state ?? state)}`, { cookie: [o.sessionCookie ?? u.cookie, o.noOauth ? null : oauth].filter(Boolean).join("; ") });
  return { start: s, oauth, code, state, cb };
}
const grantRow = (hash) => R.db.prepare("SELECT grant_id, factor_at, expires_at FROM admin_grants WHERE session = ?1").bind(hash).first();
const seedGrant = (u, F, exp, id = b64url(randomBytes(12))) => R.db.prepare("INSERT INTO admin_grants (session, account_id, grant_id, factor_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(session) DO UPDATE SET account_id = ?2, grant_id = ?3, factor_at = ?4, expires_at = ?5").bind(u.hash, u.account, id, F, exp).run().then(() => id);
const admitted = (r) => r.status === 200 && /<h1>/.test(r.text);
/** the account browser's search, as its form sends it (a same-origin POST, urlencoded) */
const search = (u, q, { page = 0, headers = {}, body } = {}) => site("/admin/accounts/search", { method: "POST", cookie: u.cookie,
  headers: { "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": "same-origin", ...headers }, body: body ?? new URLSearchParams({ q, page: String(page) }).toString() });
const hashOfId = (id) => sha("sagebrush-account\n" + id);
const targetsOf = async (u) => {
  const v = await R.db.prepare("SELECT id, view, detail FROM admin_views WHERE admin_id = ?1 ORDER BY id DESC").bind(u.account).first();
  const t = v ? (await R.db.prepare("SELECT target_hash FROM admin_view_targets WHERE view_id = ?1 ORDER BY target_hash").bind(v.id).all()).results.map((r) => r.target_hash) : [];
  return { view: v?.view, detail: v?.detail, targets: t };
};
const identity = (id, account, email, created, issuer = "https://api.workos.com/user_management/client") =>
  R.db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(id, issuer, "subj-" + id, account, created, email).run();
const V = (F, exp) => ({ body: { admin: true, two_factor: true, factor_verified_at: F, expires_at: exp } });

// ---- T1: auth
async function T1() {
  await setT(T0);
  let r = await site("/admin");
  c("nocookie", r.status === 302 && r.headers.get("location") === "/auth/login?return=%2Fadmin", `no cookie: ${r.status} ${r.headers.get("location")}`);
  const u = await admin();
  const h = await handoff(u);
  c("ok", h.cb.status === 302, "the enforcing handoff: " + h.cb.status);
  const g = await grantRow(u.hash);
  fake.mode = "told";
  // each stub case on a fresh grant (C2's cache is keyed by grant, so cases don't mask each other)
  const stub = async (id, told, expectStatus) => {
    const gid = await seedGrant(u, g.factor_at, g.expires_at);
    fake.told.endpoint = told;
    const r = await site("/admin", { cookie: u.cookie });
    c(id, !admitted(r) && (expectStatus ? expectStatus.includes(r.status) : true) && !/Overview|<h1>/.test(r.text), `${id}: ${r.status} ${r.text.slice(0, 80)}`);
    return gid;
  };
  fake.told.endpoint = V(g.factor_at, g.expires_at);
  await seedGrant(u, g.factor_at, g.expires_at);
  r = await site("/admin", { cookie: u.cookie });
  c("ok", admitted(r), "V admits: " + r.status);
  await stub("stub-false", { body: { ...V(g.factor_at, g.expires_at).body, admin: false } }, [403]);
  await stub("stub-adminstr", { body: { ...V(g.factor_at, g.expires_at).body, admin: "true" } }, [403]);
  await stub("stub-500", { status: 500, body: V(g.factor_at, g.expires_at).body }, [503]);
  await stub("stub-timeout", { delay: 6000, body: V(g.factor_at, g.expires_at).body }, [503]);
  await stub("stub-json", { raw: "{not json" }, [503]);
  await stub("stub-str", { raw: '"true"' }, [503]);
  await stub("stub-1", { raw: "1" }, [503]);
  await stub("stub-empty", { body: {} }, [403]);
  // flip: an admitted view, then the stub's admin false: the second is refused (no cache)
  await seedGrant(u, g.factor_at, g.expires_at);
  fake.told.endpoint = V(g.factor_at, g.expires_at);
  const f1 = await site("/admin", { cookie: u.cookie });
  fake.told.endpoint = { body: { ...V(g.factor_at, g.expires_at).body, admin: false } };
  const f2 = await site("/admin", { cookie: u.cookie });
  c("flip", admitted(f1) && !admitted(f2), `flip: ${f1.status} then ${f2.status}`);
  // count: every admitted view called the endpoint
  await seedGrant(u, g.factor_at, g.expires_at);
  fake.told.endpoint = V(g.factor_at, g.expires_at);
  const before = fake.endpointCalls;
  let n = 0;
  for (let i = 0; i < 3; i++) if (admitted(await site("/admin", { cookie: u.cookie }))) n++;
  c("count", n === 3 && fake.endpointCalls - before === 3, `count: ${n} admitted, ${fake.endpointCalls - before} calls`);
  // an old session (made over 12 h ago) signs in again
  await R.db.prepare("UPDATE sessions SET created = ?1 WHERE token_hash = ?2").bind(T0 - 12 * 3600 - 1, u.hash).run();
  r = await site("/admin", { cookie: u.cookie });
  c("old", r.status === 302 && /^\/auth\/login/.test(r.headers.get("location") ?? ""), "an old session: " + r.status);
  r = await site("/admin", { method: "POST", cookie: u.cookie });
  c("post", r.status === 405, "POST: " + r.status);
  fake.mode = "enforcing"; fake.told.endpoint = null;
  const want = { "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", "x-robots-tag": "noindex", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
  const bad = responses.filter((x) => Object.entries(want).some(([k, v]) => x.headers.get(k) !== v));
  c("headers", responses.length > 10 && bad.length === 0, `${bad.length} of ${responses.length} /admin responses lack a header`);
}

// ---- T2: queries
async function T2() {
  await setT(T0);
  const u = await admin();
  await handoff(u);
  const ids = ["a0000000-0000-4000-8000-000000000001", "a0000000-0000-4000-8000-000000000002", "a0000000-0000-4000-8000-000000000003", "a0000000-0000-4000-8000-000000000004"];
  // (four accounts whose four orders differ: last_active, created, sharing bytes and id each rank them differently)
  const rows = [[ids[0], T0 - 400, T0 - 3600 * 5, 10], [ids[1], T0 - 100, T0 - 3600 * 50, 300], [ids[2], T0 - 300, null, 200], [ids[3], T0 - 200, T0 - 3600 * 2, 0]];
  for (const [id, created, active, bytes] of rows) {
    await R.db.prepare("INSERT INTO accounts (account_id, email, name, created, last_login, last_active) VALUES (?1, 'sentinel-email@example.com', 'Sentinel Name', ?2, ?2, ?3)").bind(id, created, active).run();
    if (bytes) await R.db.prepare("INSERT INTO holdings (account_id, sha256, size, key, created) VALUES (?1, ?2, ?3, 'sentinel-r2-key', ?4)").bind(id, sha(id), bytes, T0).run();
  }
  await R.db.prepare("INSERT INTO collections (id, owner, title, created, updated) VALUES ('sentinelshareid', ?1, 'Sentinel Title', ?2, ?2)").bind(ids[1], T0).run();
  await R.db.prepare("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES (?1, 'sentinelshareid', ?2, ?3, 5, 'sentinel-manifest-key', 7)").bind(sha("v1"), ids[1], T0).run();
  const ov = await site("/admin", { cookie: u.cookie });
  const total = await R.db.prepare("SELECT COUNT(*) AS n FROM accounts").first();
  c("overview", admitted(ov) && ov.text.includes(`<td class="l">accounts</td><td>${total.n}</td>`) && ov.text.includes("<td>510 B</td>"), "overview numbers");
  const order = async (sort) => {
    const r = await site(`/admin/accounts?sort=${sort}`, { cookie: u.cookie });
    return [...r.text.matchAll(/\/admin\/account\/([0-9a-f-]{36})"/g)].map((m) => m[1]).filter((x) => ids.includes(x)).map((x) => ids.indexOf(x)).join("");
  };
  const got = { active: await order("active"), created: await order("created"), shared: await order("shared"), id: await order("id") };
  c("order", got.active === "3012" && got.created === "1320" && got.shared === "1203" && got.id === "0123", "orders: " + JSON.stringify(got));
  c("badsort", (await site("/admin/accounts?sort=email", { cookie: u.cookie })).status === 400, "a bad sort");
  c("badpage", (await site("/admin/accounts?page=-1", { cookie: u.cookie })).status === 400 && (await site("/admin/accounts?page=10001", { cookie: u.cookie })).status === 400, "a bad page");
  for (let i = 0; i < 52; i++) await R.db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, ?2)").bind(`b0000000-0000-4000-8000-${String(i).padStart(12, "0")}`, T0).run();
  const p0 = await site("/admin/accounts?sort=id", { cookie: u.cookie }), p1 = await site("/admin/accounts?sort=id&page=1", { cookie: u.cookie });
  c("pages", /page=1">next/.test(p0.text) && /page=0">previous/.test(p1.text) && (p0.text.match(/\/admin\/account\/[0-9a-f]/g) ?? []).length === 50, "pagination");
  // an empty database renders 0s (Q-O1's and Q-O2's COALESCE): the overview's own queries on EMPTY_DB
  const { SQL } = await import(pathToFileURL(join(R.dir, FILES.Q)).href);
  const o1 = await R.empty.prepare(SQL.O1).bind(T0 - 86400, T0 - 7 * 86400, T0 - 30 * 86400).first();
  const o2 = await R.empty.prepare(SQL.O2).first();
  c("empty", Object.values({ ...o1, ...o2 }).every((v) => v === 0), "the empty database's overview: " + JSON.stringify({ ...o1, ...o2 }));
}

// ---- T3: one account
async function T3() {
  await setT(T0);
  const u = await admin();
  await handoff(u);
  const id = "c0000000-0000-4000-8000-000000000001";
  await R.db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, ?2)").bind(id, T0).run();
  const h = sha("sagebrush-account\n" + id);
  await R.db.prepare("INSERT INTO sync_accounts (account_hash, prefix, generation, state, created, claim_bytes) VALUES (?1, ?2, 2, 'active', ?3, 4096)").bind(h, h.slice(0, 32), T0).run();
  const r = await site(`/admin/account/${id}`, { cookie: u.cookie });
  c("syncrow", admitted(r) && r.text.includes("active (gen 2)") && r.text.includes("4.0 KiB"), "the hash-keyed sync row");
  c("unbound", r.text.includes("Sync isn&#39;t bound on this deployment."), "no DO call where sync isn't bound");
  c("unknown", (await site("/admin/account/c0000000-0000-4000-8000-000000000999", { cookie: u.cookie })).status === 404 && (await site("/admin/account/not-a-uuid", { cookie: u.cookie })).status === 404, "unknown and malformed ids");
}

// ---- T4: the audit
async function T4() {
  await setT(T0);
  const u = await admin();
  await handoff(u);
  const n0 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1").bind(u.account).first()).n;
  await site("/__test/reset");
  await site("/admin/health", { cookie: u.cookie });
  const n1 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1").bind(u.account).first()).n;
  c("one-row", n1 - n0 === 1, `a view wrote ${n1 - n0} rows`);
  const st = await (await dispatch(R.mf, SITE + "/__test/stats")).json();
  c("before-render", st.beforeRender?.view === "health" && st.beforeRender.rows >= 1, "the row was there before rendering: " + JSON.stringify(st.beforeRender));
  const t = "d0000000-0000-4000-8000-000000000001";
  await R.db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, ?2)").bind(t, T0).run();
  await site(`/admin/account/${t}`, { cookie: u.cookie });
  const row = await R.db.prepare("SELECT target_hash FROM admin_views WHERE admin_id = ?1 AND view = 'account' ORDER BY id DESC").bind(u.account).first();
  c("target-hash", row?.target_hash === sha("sagebrush-account\n" + t) && !JSON.stringify(await R.db.prepare("SELECT * FROM admin_views").all()).includes(t), "the target is its hash");
  await R.db.prepare("ALTER TABLE admin_views RENAME TO admin_views_away").run();
  const r = await site(`/admin/account/${t}`, { cookie: u.cookie });
  // (and a view that records no accounts: the account view's own targets write would refuse it anyway)
  const rh = await site("/admin/health", { cookie: u.cookie });
  await R.db.prepare("ALTER TABLE admin_views_away RENAME TO admin_views").run();
  c("insert-fail", r.status === 503 && !r.text.includes(t.slice(0, 8)) && !/<h1>/.test(r.text) && rh.status === 503 && !/<h1>/.test(rh.text), "a failed audit insert shows nothing: " + r.status + " " + rh.status);
  // a signed-in non-admin's denials: about one row an hour
  const na = randomUUID();
  fake.accounts.set(na, { admin: false, deleted: false, twofa: true });
  const s = await signIn(na);
  await site("/admin", { cookie: s.cookie }); await site("/admin", { cookie: s.cookie });
  const d1 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1 AND view = 'denied'").bind(na).first()).n;
  await setT(T0 + 3601);
  await site("/admin", { cookie: s.cookie });
  const d2 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1 AND view = 'denied'").bind(na).first()).n;
  c("denied-hourly", d1 === 1 && d2 === 2, `denials: ${d1} then ${d2}`);
  await setT(T0);
  const real = Math.floor(Date.now() / 1000);
  await R.db.prepare("INSERT INTO admin_views (at, admin_id, view) VALUES (?1, 'old', 'accounts'), (?2, 'recent', 'accounts')").bind(real - 366 * 86400, real - 364 * 86400).run();
  await R.db.prepare("INSERT INTO admin_view_targets (view_id, target_hash) SELECT id, 'pt-' || admin_id FROM admin_views WHERE admin_id IN ('old', 'recent')").run();
  await site("/__test/scheduled");
  const left = (await R.db.prepare("SELECT admin_id FROM admin_views WHERE admin_id IN ('old', 'recent')").all()).results.map((x) => x.admin_id);
  const tleft = (await R.db.prepare("SELECT target_hash FROM admin_view_targets WHERE target_hash LIKE 'pt-%'").all()).results.map((x) => x.target_hash);
  c("prune", left.length === 1 && left[0] === "recent" && tleft.join() === "pt-recent", "the scheduled job prunes rows past 365 days, with their targets: " + left + " / " + tleft);
}

// ---- T5: no forbidden data
const FORBIDDEN = ["email", "name", "title", "key", "manifest_key", "sha256", "token_hash", "attempt_hash", "request_digest", "prefix", "subject", "issuer"];
// (the account browser's statements, EMAIL_SQL: an email only as identities' own (i.email, from identities i), an
// identity's provider only in IDS; never accounts.email or a name, never the subject)
function sqlOk(q, allow = []) {
  const s = q.toLowerCase();
  if (/\bselect\s+\*/.test(s) || /[a-z0-9_]\.\*/.test(s)) return false;
  if (allow.includes("email") && (/\b(?:a|accounts)\.email\b/.test(s) || !/\bfrom identities i\b/.test(s) || /(?<![a-z0-9_.])email\b/.test(s.replace(/\bi\.email\b|\bas email\b|\bselect account_id, email\b/g, "")))) return false;
  return !s.split(/[^a-z0-9_.*$]+/).map((t) => t.slice(t.lastIndexOf(".") + 1)).some((t) => FORBIDDEN.includes(t) && !allow.includes(t));
}
async function T5() {
  await setT(T0);
  const u = await admin();
  await handoff(u);
  const id = "e0000000-0000-4000-8000-000000000001";
  await R.db.prepare("INSERT INTO accounts (account_id, email, name, created) VALUES (?1, 'sentinel-email@example.com', 'Sentinel Name', ?2)").bind(id, T0).run();
  await R.db.prepare("INSERT INTO holdings (account_id, sha256, size, key, created) VALUES (?1, 'sentinelsha256value', 9, 'sentinel-r2-key', ?2)").bind(id, T0).run();
  await R.db.prepare("INSERT INTO collections (id, owner, title, created, updated) VALUES ('sentinelshareid5', ?1, 'Sentinel Title', ?2, ?2)").bind(id, T0).run();
  await R.db.prepare("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES ('sentinelversionhash', 'sentinelshareid5', ?1, ?2, 5, 'sentinel-manifest-key', 7)").bind(id, T0).run();
  await R.db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email) VALUES ('sentinel-identity', 'https://api.workos.com/user_management/client', 'sentinel-subject', ?1, ?2, 'verified-sentinel@example.org')").bind(id, T0).run();
  const sentinels = ["sentinel-email", "Sentinel Name", "Sentinel Title", "sentinel-r2-key", "sentinel-manifest-key", "sentinelshareid", "sentinelsha256value", "sentinel-subject", "sentinel-identity", u.hash];
  let hit = [];
  const pages = ["/admin", "/admin/health", "/admin/activity", "/admin/log", `/admin/log?account=${id}`, `/admin/account/${id}`, ...["active", "created", "shared", "id"].map((s) => `/admin/accounts?sort=${s}`)];
  for (const p of pages) {
    const r = await site(p, { cookie: u.cookie });
    for (const x of sentinels) if (r.text.includes(x)) hit.push(`${p}: ${x}`);
    // (the verified email: exactly where the account browser shows that account)
    if (r.text.includes("verified-sentinel") !== (p === `/admin/account/${id}` || (p.startsWith("/admin/accounts?") && r.text.includes(`/admin/account/${id}"`)))) hit.push(`${p}: the verified email ${r.text.includes("verified-sentinel") ? "shown" : "missing"}`);
  }
  for (const q of ["sentinel", "example.org", "verified-sentinel@example.org"]) {
    const r = await search(u, q);
    for (const x of sentinels) if (r.text.includes(x)) hit.push(`search ${q}: ${x}`);
    if (!r.text.includes("verified-sentinel@example.org")) hit.push(`search ${q}: the verified email missing`);
  }
  c("body", hit.length === 0, "forbidden data in a body: " + hit.join("; "));
  const { SQL, ORDER, EMAIL_SQL } = await import(pathToFileURL(join(R.dir, FILES.Q)).href);
  const ALLOW = { A1E: ["email"], IDS: ["email", "issuer"], SEARCH: ["email"] };
  const badSql = [...Object.entries(SQL), ...Object.entries(ORDER)].filter(([, q]) => !sqlOk(q)).map(([k]) => k)
    .concat(Object.entries(EMAIL_SQL).filter(([k, q]) => !ALLOW[k] || !sqlOk(q, ALLOW[k])).map(([k]) => k));
  c("sql", badSql.length === 0, "SQL outside the grammar: " + badSql);
  const srcBad = [];
  for (const f of readdirSync(join(R.dir, "cloud/site/src/admin")).filter((f) => f.endsWith(".ts") && f !== "test-entry.ts")) {
    const s = readFileSync(join(R.dir, "cloud/site/src/admin", f), "utf8");
    for (const m of s.matchAll(/\.prepare\(\s*([^)]{0,10})/g)) if (!/^(?:EMAIL_)?SQL\./.test(m[1])) srcBad.push(`${f}: ${m[0]}`);
    // (nothing an admin types, or reads, is written to the Worker's logs)
    if (/\bconsole\./.test(s)) srcBad.push(`${f}: console`);
  }
  c("source", srcBad.length === 0, "a prepare not taking SQL.: " + srcBad);
  c("grammar", !sqlOk("SELECT a.email FROM accounts a") && !sqlOk("SELECT json_extract(limits, '$.email') FROM limits_cache") && sqlOk("SELECT account_id FROM accounts -- not a string") && sqlOk("SELECT 1 AS keyed")
    && sqlOk("SELECT i.email FROM identities i", ["email"]) && !sqlOk("SELECT i.email, a.email FROM identities i JOIN accounts a", ["email"]) && !sqlOk("SELECT email FROM accounts", ["email"])
    && !sqlOk("SELECT i.subject, i.email FROM identities i", ["email"]) && !sqlOk("SELECT i.name, i.email FROM identities i", ["email"]) && !sqlOk("SELECT i.issuer FROM identities i", ["email"]), "the grammar's own controls");
}

// ---- T6: last_active
async function T6() {
  const H0 = Math.floor(T0 / 3600) * 3600 + 7200;
  const la = async (a) => (await R.db.prepare("SELECT last_active FROM accounts WHERE account_id = ?1").bind(a).first())?.last_active ?? null;
  const stats = async () => (await dispatch(R.mf, SITE + "/__test/stats")).json();
  const settle = () => sleep(150);
  for (const [pathName, path] of [["share", "/api/share/me"], ["sync", "/__test/sessionOf"]]) {
    await setT(H0 + 1234);
    const s = await signIn(randomUUID());
    await site("/__test/reset");
    await site(path, { cookie: s.cookie }); await settle();
    const v1 = await la(s.account);
    await site(path, { cookie: s.cookie }); await settle();
    const st1 = await stats();
    await setT(H0 + 3600 + 5);
    await site(path, { cookie: s.cookie }); await settle();
    const v2 = await la(s.account);
    c(`bucket-${pathName}`, v1 === H0 && v1 % 3600 === 0 && v2 === H0 + 3600, `the hour: ${v1} then ${v2} (H0 ${H0})`);
    c("same-hour", st1.changes === 1, `two requests in one hour changed ${st1.changes}`);
  }
  // simultaneous requests, released together, change one row
  await setT(H0 + 1234);
  const s = await signIn(randomUUID());
  await site("/__test/reset");
  await site("/__test/hold?on=1");
  await Promise.all([site("/api/share/me", { cookie: s.cookie }), site("/api/share/me", { cookie: s.cookie }), site("/__test/sessionOf", { cookie: s.cookie })]);
  await site("/__test/hold?on=0"); await sleep(400);
  c("simul", (await stats()).changes === 1, "simultaneous requests changed " + (await stats()).changes);
  // signing out isn't activity
  const so = await signIn(randomUUID());
  await site("/auth/logout", { method: "POST", cookie: so.cookie }); await settle();
  c("signout", (await la(so.account)) === null, "a sign-out wrote last_active");
  // the self-purge interleaving (a reviewer r1b): S1's held write, a self-purge to its end, a new session S2, S1 released
  for (const [pathName, path] of [["share", "/api/share/me"], ["sync", "/__test/sessionOf"]]) {
    const a = randomUUID();
    const s1 = await signIn(a);
    await site("/__test/hold?on=1");
    await site(path, { cookie: s1.cookie });
    await site("/api/share/delete-everything", { method: "POST", cookie: s1.cookie, headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete" }) });
    const ah = sha("sagebrush-account\n" + a);
    for (let i = 0; i < 200; i++) { const p = await R.db.prepare("SELECT status FROM purges WHERE account_hash = ?1 AND kind = 'self'").bind(ah).first(); const r = await R.db.prepare("SELECT deleting FROM accounts WHERE account_id = ?1").bind(a).first(); if (p?.status === "done" && r && r.deleting === null) break; await sleep(50); }
    const s2 = await signIn(a);
    await site("/__test/hold?on=0"); await sleep(400);
    const after = await la(a);
    await site(path, { cookie: s2.cookie }); await settle();
    // (S2's own request writes again; its exact hour is the bucket cases' check)
    c(`selfpurge-${pathName}`, s2 && after === null && (await la(a)) !== null, `after the self-purge: ${after}, then S2's own: ${await la(a)}`);
  }
}

// ---- T7: escaping
async function T7() {
  const { esc } = await import(pathToFileURL(join(R.dir, FILES.R)).href);
  c("esc", esc(`<a href="x" onclick='y'>&</a>`) === "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;", "esc");
}

// ---- T8: fresh 2FA (named cases; "told" cases seed the grant and set the endpoint's answer)
async function T8() {
  const at = async (t) => setT(T0 + t);
  const told = (body) => { fake.mode = "told"; fake.told.endpoint = { body }; };
  const enforcing = () => { fake.mode = "enforcing"; fake.told.endpoint = null; fake.told.token = null; };
  const viewAt = async (u, t) => { await at(t); return site("/admin", { cookie: u.cookie }); };
  // ab: one account, two Sagebrush sessions A and B (two fake cocalc.ai sessions)
  await at(0); enforcing();
  const A = await admin();
  const sB = "s-" + randomUUID();
  fake.sessions.set(sB, { account: A.account, factor: fake.T - 60, fresh: fake.T + 600, expire: fake.T + 86400, revoked: false });
  const B = { ...(await signIn(A.account)), sid: sB };
  const hb = await handoff(B);
  c("ab1", hb.cb.status === 302 && admitted(await site("/admin", { cookie: B.cookie })) && !admitted(await site("/admin", { cookie: A.cookie })), "B's grant doesn't admit A");
  const ha = await handoff(A);
  c("ab2", ha.cb.status === 302 && admitted(await site("/admin", { cookie: A.cookie })), "A's own handoff admits A");
  {
    const X = await admin();
    const Y = { ...(await signIn(X.account)), sid: X.sid };
    const before = await grantRow(Y.hash);
    const h = await handoff(X, { sessionCookie: Y.cookie });
    c("ab3", h.cb.status === 403 && !before && !(await grantRow(Y.hash)), "A's oauth cookie with B's session: " + h.cb.status);
  }
  { const u = await admin(); const h = await handoff(u, { noOauth: true }); c("cb1", h.cb.status === 403 && !(await grantRow(u.hash)), "no oauth cookie: " + h.cb.status); }
  { const u = await admin(); const h = await handoff(u, { state: "x" + "y".repeat(20) }); c("cb2", h.cb.status === 403 && !(await grantRow(u.hash)), "another state: " + h.cb.status); }
  {
    const u = await admin();
    const other = randomUUID(); fake.accounts.set(other, { admin: true, deleted: false, twofa: true });
    const h = await handoff(u, { account: other });
    c("cb3", h.cb.status === 403 && !(await grantRow(u.hash)), "the token's account differs: " + h.cb.status);
  }
  {
    const u = await admin();
    const h = await handoff(u);
    const g1 = await grantRow(u.hash);
    const again = await site(`/admin/auth/callback?code=${encodeURIComponent(h.code)}&state=${encodeURIComponent(h.state)}`, { cookie: u.cookie });
    const g2 = await grantRow(u.hash);
    c("cb4", h.cb.status === 302 && again.status === 403 && g2?.grant_id === g1?.grant_id, "the callback again, the cookie cleared: " + again.status);
  }
  // cb5/cb6: the late callbacks, the token step told to answer a fresh grant
  for (const [id, late, tamper] of [["cb5", 600, false], ["cb6", 700, true]]) {
    await at(0);
    const u = await admin();
    const s = await site("/admin/auth/start", { cookie: u.cookie });
    let oauth = oauthOf(s);
    if (tamper) {
      const [name, val] = oauth.split("="); const [p, sig] = val.split(".");
      const st = JSON.parse(Buffer.from(p, "base64url").toString()); st.exp = T0 + 1200;
      oauth = `${name}=${b64url(JSON.stringify(st))}.${sig}`;
    }
    const { code, state } = approve(s.headers.get("location"), u.sid);
    await at(late);
    fake.told.token = { account_id: u.account, admin_grant: { grant_id: b64url(randomBytes(12)), factor_verified_at: T0 + late - 60, expires_at: T0 + late + 540 } };
    const cb = await site(`/admin/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, { cookie: `${u.cookie}; ${oauth}` });
    fake.told.token = null;
    c(id, cb.status === 403 && !(await grantRow(u.hash)), `${id}: a late callback: ${cb.status}`);
  }
  await at(0);
  {
    const u = await admin();
    const s = await site("/admin/auth/start", { cookie: u.cookie });
    const sc = s.setCookie.find((x) => x.startsWith("__Host-sb_admin_oauth=")) ?? "";
    const attrs = sc.split(";").map((x) => x.trim()).slice(1);
    c("cb7", ["HttpOnly", "Secure", "Path=/", "SameSite=Lax", "Max-Age=600"].every((a) => attrs.includes(a)), "the oauth cookie's attributes: " + attrs);
  }
  {
    const u = await admin();
    const s = await site("/admin/auth/start", { cookie: u.cookie });
    const { code, state } = approve(s.headers.get("location"), u.sid);
    fake.told.token = { account_id: u.account, admin_grant: { grant_id: b64url(randomBytes(12)), factor_verified_at: T0 - 60, expires_at: T0 - 60 + 601 } };
    const cb = await site(`/admin/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, { cookie: `${u.cookie}; ${oauthOf(s)}` });
    fake.told.token = null;
    c("cb8", cb.status === 403 && !(await grantRow(u.hash)), "a grant past F + 600: " + cb.status);
  }
  {
    const u = await admin();
    const s = await site("/admin/auth/start", { cookie: u.cookie });
    const { code, state } = approve(s.headers.get("location"), u.sid);
    const url = `/admin/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, ck = `${u.cookie}; ${oauthOf(s)}`;
    const [x, y] = await Promise.all([site(url, { cookie: ck }), site(url, { cookie: ck })]);
    const n = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_grants WHERE session = ?1").bind(u.hash).first()).n;
    c("r1", [x.status, y.status].sort().join() === "302,403" && n === 1, `two callbacks at once: ${x.status} ${y.status}`);
    const g1 = await grantRow(u.hash);
    const z = await site(url, { cookie: ck });
    const g2 = await grantRow(u.hash);
    c("r2", z.status === 403 && g2?.grant_id === g1?.grant_id, "the original Cookie header and code again: " + z.status);
  }
  // window cases, as told (stored = answer)
  const win = async (id, F, exp, viewT, expect) => {
    await at(0); enforcing();
    const u = await admin();
    await seedGrant(u, T0 + F, T0 + exp);
    told(V(T0 + F, T0 + exp).body);
    const r = await viewAt(u, viewT);
    c(id, admitted(r) === expect, `${id}: ${r.status}`);
    enforcing();
  };
  await win("w1", -599, 1, 0, true);
  await win("w2", -600, 0, 0, false);
  await win("w3", -601, -1, 0, false);
  await win("w4", 10, 300, 0, false);
  await win("w5", -100, 600, 0, false);
  const malformed = async (id, body) => {
    await at(0); enforcing();
    const u = await admin();
    await seedGrant(u, T0 - 60, T0 + 540);
    told(body);
    const r = await site("/admin", { cookie: u.cookie });
    c(id, !admitted(r) && !(await grantRow(u.hash)), `${id}: ${r.status}`);
    enforcing();
  };
  await malformed("m1", { admin: true, two_factor: true, expires_at: T0 + 540 });
  await malformed("m2", { admin: true, two_factor: true, factor_verified_at: null, expires_at: T0 + 540 });
  await malformed("m3", { admin: true, two_factor: true, factor_verified_at: String(T0 - 60), expires_at: T0 + 540 });
  await malformed("m4", { admin: true, two_factor: true, factor_verified_at: T0 - 60.5, expires_at: T0 + 540 });
  await malformed("m5", { admin: true, two_factor: true, factor_verified_at: T0 - 60 });
  {
    await at(0); enforcing();
    const u = await admin(); await seedGrant(u, T0 - 60, T0 + 540);
    told({ admin: true, two_factor: "true", factor_verified_at: T0 - 60, expires_at: T0 + 540 });
    c("m6", !admitted(await site("/admin", { cookie: u.cookie })), "two_factor \"true\"");
    enforcing();
  }
  await malformed("d1", { admin: true, two_factor: true, factor_verified_at: T0 - 59, expires_at: T0 + 540 });
  // fresh_auth_until
  {
    await at(0); enforcing();
    const u = await admin({ F: T0 - 60, fresh: T0 + 120 });
    await handoff(u);
    c("f1", (await grantRow(u.hash))?.expires_at === T0 + 120, "stored expires = fresh_auth_until");
  }
  {
    await at(0); enforcing();
    const u = await admin(); await seedGrant(u, T0 - 60, T0 + 120); told(V(T0 - 60, T0 + 120).body);
    const a = await viewAt(u, 119), b = await viewAt(u, 120);
    c("f2", admitted(a) && !admitted(b), `+119 ${a.status}, +120 ${b.status}`);
    enforcing();
  }
  await at(10);
  {
    const u = await admin(); await seedGrant(u, T0 - 60, T0 + 120); told(V(T0 - 60, T0 + 30).body);
    const r = await site("/admin", { cookie: u.cookie });
    c("f3", !admitted(r) && !(await grantRow(u.hash)), "fresh_auth_until moved earlier: " + r.status);
    enforcing();
  }
  {
    const u = await admin(); await seedGrant(u, T0 - 60, T0 + 120); told({ admin: true, two_factor: true });
    const r = await site("/admin", { cookie: u.cookie });
    c("f4", !admitted(r) && !(await grantRow(u.hash)), "the refused form: " + r.status);
    enforcing();
  }
  {
    await at(0); enforcing();
    const u = await admin({ F: T0 - 60, fresh: T0 + 120 });
    await handoff(u);
    fake.sessions.get(u.sid).fresh = T0 + 900; // (a password-only step: fresh_auth_until later, the factor unchanged)
    c("f5", !admitted(await viewAt(u, 121)), "a later fresh_auth_until doesn't extend the grant");
  }
  {
    await at(0); enforcing();
    const u = await admin({ F: T0 - 60 });
    await handoff(u);
    let ok = true;
    for (const t of [10, 100, 300]) { ok = ok && admitted(await viewAt(u, t)); fake.sessions.get(u.sid).fresh = T0 + t + 900; }
    c("s1", ok && !admitted(await viewAt(u, 540)) && fake.sessions.get(u.sid).factor === T0 - 60, "no sliding: refused at F + 600");
  }
  const upstream = async (id, change, check) => {
    await at(0); enforcing();
    const u = await admin();
    await handoff(u);
    const a = await site("/admin", { cookie: u.cookie });
    change(u);
    const b = await site("/admin", { cookie: u.cookie });
    c(id, admitted(a) && !admitted(b) && check(b, u), `${id}: ${a.status} then ${b.status}`);
  };
  await upstream("u1", (u) => { fake.sessions.get(u.sid).revoked = true; }, () => true);
  await upstream("u2", (u) => { fake.sessions.get(u.sid).expire = fake.T - 1; }, () => true);
  await upstream("u3", (u) => { fake.accounts.get(u.account).twofa = false; }, (b) => /Turn on two-factor/.test(b.text) && !b.text.includes("/admin/auth/start"));
  await upstream("u4", (u) => { fake.accounts.get(u.account).admin = false; }, () => true);
  await upstream("u5", (u) => { fake.accounts.get(u.account).deleted = true; }, () => true);
  {
    await at(0); enforcing();
    const u = await admin();
    const h = await handoff(u);
    const g = await grantRow(u.hash);
    await site("/admin", { cookie: u.cookie });
    const row = await R.db.prepare("SELECT factor_at, fresh_until FROM admin_views WHERE admin_id = ?1 ORDER BY id DESC").bind(u.account).first();
    c("a1", row?.factor_at === g.factor_at && row?.fresh_until === g.expires_at, "the audit row's grant times");
    const all = JSON.stringify((await R.db.prepare("SELECT * FROM admin_views").all()).results);
    c("a2", ![h.code, u.cookie.split("=")[1], g.grant_id, u.hash].some((x) => all.includes(x)), "no credential in the audit log");
  }
  {
    await at(0); enforcing();
    const u = await admin(); await handoff(u);
    await site("/auth/logout", { method: "POST", cookie: u.cookie });
    c("e1", !(await grantRow(u.hash)), "sign-out drops the grant");
  }
  {
    await at(0); enforcing();
    const u = await admin(); await handoff(u);
    const body = JSON.stringify({ account_id: u.account, request_id: randomUUID() });
    const ts = Math.floor(Date.now() / 1000);
    const sig = "sha256=" + createHmac("sha256", PURGE_KEY).update(`${ts}\nPOST\n/api/admin/purge\n${body}`).digest("hex");
    await dispatch(R.mf, SITE + "/api/admin/purge", { method: "POST", headers: { "content-type": "application/json", "x-sagebrush-timestamp": String(ts), "x-sagebrush-signature": sig }, body });
    for (let i = 0; i < 100 && (await grantRow(u.hash)); i++) await sleep(50);
    c("e2", !(await grantRow(u.hash)), "purgeAccount drops the grants");
  }
  {
    const u = await admin(); const real = Math.floor(Date.now() / 1000);
    await seedGrant(u, real - 700, real - 100);
    await site("/__test/scheduled");
    c("e3", !(await grantRow(u.hash)), "the scheduled job drops an expired grant");
  }
  // r2 (ADM-C1): an answer valid when produced, held across its expiry, then received: refused, no audit row
  {
    await at(0); enforcing();
    const u = await admin(); await seedGrant(u, T0 - 60, T0 + 540); told(V(T0 - 60, T0 + 540).body);
    await at(539);
    const h = holdNext("endpoint");
    const view = site("/admin", { cookie: u.cookie });
    await h.arrived; await at(541); h.release();
    const r = await view;
    const rows = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1 AND view != 'denied'").bind(u.account).first()).n;
    c("h1", !admitted(r) && r.status === 403 && rows === 0, `held across its expiry: ${r.status}, ${rows} audit rows`);
    enforcing();
  }
  // r2 (ADM-C2): the token response held across a sign-out, a purge or the session's expiry: no grant row, refused
  const heldToken = async (id, during) => {
    await at(0); enforcing();
    const u = await admin();
    const s = await site("/admin/auth/start", { cookie: u.cookie });
    const { code, state } = approve(s.headers.get("location"), u.sid);
    const h = holdNext("token");
    const cb = site(`/admin/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, { cookie: `${u.cookie}; ${oauthOf(s)}` });
    await h.arrived; await during(u); h.release();
    const r = await cb;
    const n = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_grants WHERE session = ?1 OR account_id = ?2").bind(u.hash, u.account).first()).n;
    c(id, r.status === 403 && n === 0, `${id}: the callback ${r.status}, ${n} grant rows`);
  };
  await heldToken("h2", async (u) => { await site("/auth/logout", { method: "POST", cookie: u.cookie }); });
  await heldToken("h3", async (u) => {
    const body = JSON.stringify({ account_id: u.account, request_id: randomUUID() });
    const ts = Math.floor(Date.now() / 1000);
    const sig = "sha256=" + createHmac("sha256", PURGE_KEY).update(`${ts}\nPOST\n/api/admin/purge\n${body}`).digest("hex");
    await dispatch(R.mf, SITE + "/api/admin/purge", { method: "POST", headers: { "content-type": "application/json", "x-sagebrush-timestamp": String(ts), "x-sagebrush-signature": sig }, body });
    for (let i = 0; i < 100 && (await R.db.prepare("SELECT 1 AS x FROM sessions WHERE token_hash = ?1").bind(u.hash).first()); i++) await sleep(50);
  });
  await heldToken("h4", async (u) => { await R.db.prepare("UPDATE sessions SET expires = ?2 WHERE token_hash = ?1").bind(u.hash, T0 + 100).run(); await at(150); });
  enforcing();
}

// ---- T9: the account browser (admin-account-browse r2): verified emails, labels, the search, the access log
async function T9() {
  await setT(T0);
  const u = await admin();
  await handoff(u);
  const A = "90000000-0000-4000-8000-00000000000a", B = "90000000-0000-4000-8000-00000000000b", N = "90000000-0000-4000-8000-00000000000c";
  // (newer than every other group's accounts: the first page sorted by created is these)
  for (const [id, t] of [[A, T0 + 970], [B, T0 + 980], [N, T0 + 990], [L_TEST, T0 + 960], [L_SYNC, T0 + 959], [L_REMOTE, T0 + 958]])
    await R.db.prepare("INSERT INTO accounts (account_id, email, name, created) VALUES (?1, 'cocalc-era@example.com', 'CoCalc Name', ?2)").bind(id, t).run();
  // (A: two identities, both matching "ada"; B: an address with the wildcard characters; N: no verified email)
  await identity("ia1", A, "ada@lovelace.example", T0 - 30);
  await identity("ia2", A, "ada.two@lovelace.example", T0 - 29);
  await identity("ib1", B, "b_100%@wild.example", T0 - 20);
  await identity("in1", N, null, T0 - 10);
  await identity("it1", L_TEST, "tester@relay.example", T0 - 40, "dev");
  const list = await site("/admin/accounts?sort=created", { cookie: u.cookie });
  c("list-emails", admitted(list) && list.text.includes("ada@lovelace.example<br>ada.two@lovelace.example") && list.text.includes("b_100%@wild.example") && !list.text.includes("cocalc-era") && !list.text.includes("CoCalc Name"), "the list's verified emails, in full, and no CoCalc-era one");
  const lt = await targetsOf(u);
  c("list-targets", lt.view === "accounts" && [A, B, N, L_TEST].every((x) => lt.targets.includes(hashOfId(x))) && lt.targets.length === new Set(lt.targets).size, "the list's shown accounts, by hash: " + lt.targets.length);
  const one = await site(`/admin/account/${A}`, { cookie: u.cookie });
  c("account", admitted(one) && /<td[^>]*>WorkOS<\/td><td[^>]*>ada@lovelace\.example<\/td>/.test(one.text) && one.text.includes("ada.two@lovelace.example") && !one.text.includes("subj-") && !one.text.includes("cocalc-era"), "an account's sign-in methods, never the subject");
  const ot = await targetsOf(u);
  c("account-target", ot.view === "account" && ot.targets.join() === hashOfId(A), "the account page's one target");
  // labels: from this deployment's lists, the lists themselves never shown
  const lab = async (id) => (await site(`/admin/account/${id}`, { cookie: u.cookie })).text;
  const [lTest, lSync, lRemote, lA] = [await lab(L_TEST), await lab(L_SYNC), await lab(L_REMOTE), await lab(A)];
  c("labels", lTest.includes("DEV test account (sync)") && lTest.includes("Remotes: may enroll") && lTest.includes("Relay: email domain eligible") && !lTest.includes("Sync: on the allow-list")
    && lSync.includes("Sync: on the allow-list") && !lSync.includes("DEV test account") && !lSync.includes("Remotes:") && lRemote.includes("Remotes: may enroll") && !lRemote.includes("Relay:")
    && !/DEV test|Sync: on|Remotes:|Relay:/.test(lA) && ![lTest, lSync, lRemote, list.text].some((x) => x.includes("0000000000ef")), "labels exactly from the lists");
  // the search: any part of a verified email, a domain included; each account once; newest first
  const ids = (r) => [...r.text.matchAll(/\/admin\/account\/([0-9a-f-]{36})"/g)].map((m) => m[1]);
  const s1 = await search(u, "ADA");
  c("search-substring", admitted(s1) && ids(s1).join() === A && (await search(u, "two@love")).text.includes(A) && ids(await search(u, "@lovelace.example")).join() === A && ids(await search(u, ".example")).join() === [B, A, L_TEST].join(), "substrings, a domain, each account once, newest first");
  c("search-wildcards", ids(await search(u, "%")).join() === B && ids(await search(u, "_")).join() === B && ids(await search(u, "b_1")).join() === B && ids(await search(u, "a%")).length === 0, "% and _ are themselves");
  const st = await targetsOf(u);
  const s2 = await search(u, ".example");
  const st2 = await targetsOf(u);
  c("search-targets", st.view === "search" && st2.targets.join() === [A, B, L_TEST].map(hashOfId).sort().join() && st2.detail === "len=8&page=0", "a search's shown accounts, and its row's detail: " + JSON.stringify(st2));
  const xss = await search(u, '<b>"x\'');
  c("search-escaped", admitted(xss) && xss.text.includes("&lt;b&gt;&quot;x&#39;") && !xss.text.includes('<b>"x'), "what was typed, escaped");
  // never stored: no query in any row, in admin_views or admin_view_targets
  // (a sentinel query no id or hash can hold, searched like the others; then each stored field by its own shape: the
  // hashes and ids are hex, which may hold a short query such as "ada" by chance)
  await search(u, "zq7sentinel");
  const typed = ["zq7sentinel", "two@love", "@lovelace.example", "lovelace", "b_1", "a%"];
  const rows9 = (await R.db.prepare("SELECT id, at, admin_id, view, target_hash, detail, factor_at, fresh_until FROM admin_views").all()).results;
  const free = JSON.stringify(rows9.map((v) => [v.view, v.detail])).toLowerCase();
  const hashes = (await R.db.prepare("SELECT target_hash AS h FROM admin_view_targets").all()).results.map((r) => r.h).concat(rows9.map((v) => v.target_hash).filter((h) => h != null));
  const shapes = rows9.every((v) => Number.isInteger(v.id) && Number.isInteger(v.at) && (/^[0-9a-f-]{36}$/.test(v.admin_id) || ["old", "recent"].includes(v.admin_id)) && (v.view !== "search" || /^len=[0-9]{1,3}&page=[0-9]{1,5}$/.test(v.detail)));
  c("search-nostore", !typed.some((q) => free.includes(q.toLowerCase())) && shapes && hashes.every((h) => /^[0-9a-f]{64}$|^pt-/.test(h)) && s2.status === 200, "a query in the log");
  // refusals: a GET, another site, no origin, another form, too large, empty or too long, a bad page; nothing shown
  const refused = [
    await site("/admin/accounts/search?q=ada", { cookie: u.cookie }),
    await search(u, "ada", { headers: { "sec-fetch-site": "cross-site" } }),
    await search(u, "ada", { headers: { "sec-fetch-site": "same-site" } }),
    await dispatch(R.mf, SITE + "/admin/accounts/search", { method: "POST", redirect: "manual", headers: { cookie: u.cookie, origin: "https://evil.test", "content-type": "application/x-www-form-urlencoded" }, body: "q=ada&page=0" }).then(async (r) => ({ status: r.status, text: await r.text() })),
    await dispatch(R.mf, SITE + "/admin/accounts/search", { method: "POST", redirect: "manual", headers: { cookie: u.cookie, "content-type": "application/x-www-form-urlencoded" }, body: "q=ada&page=0" }).then(async (r) => ({ status: r.status, text: await r.text() })),
    await search(u, "ada", { headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "ada", page: "0" }) }),
    await search(u, "ada", { body: "q=" + "a".repeat(3000) + "&page=0" }),
    await search(u, ""),
    await search(u, "a".repeat(255)),
    await search(u, "ada", { body: "q=ada&page=0&q=x" }),
    await search(u, "ada", { body: "q=ada&page=-1" }),
    await search(u, "ada", { body: "q=ada&page=0&extra=1" }),
  ];
  c("search-refused", refused.map((r) => r.status).join() === "405,403,403,403,403,400,413,400,400,400,400,400" && refused.every((r) => !r.text.includes("lovelace")), "refusals: " + refused.map((r) => r.status));
  // the gate, unchanged, before the search reads anything: no grant, or not an admin
  const n0 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_view_targets").first()).n;
  const g = await grantRow(u.hash);
  await R.db.prepare("DELETE FROM admin_grants WHERE session = ?1").bind(u.hash).run();
  const nogrant = await search(u, "ada");
  await seedGrant(u, g.factor_at, g.expires_at, g.grant_id);
  const na = randomUUID(); fake.accounts.set(na, { admin: false, deleted: false, twofa: true });
  const notAdmin = await search(await signIn(na), "ada");
  const n1 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_view_targets").first()).n;
  c("search-gate", !admitted(nogrant) && !admitted(notAdmin) && ![nogrant, notAdmin].some((r) => r.text.includes("lovelace")) && n1 === n0, `the gate: ${nogrant.status} ${notAdmin.status}`);
  // paging: 51 matching accounts (one of them with two matching identities): 50, then 1, all distinct
  for (let i = 0; i < 51; i++) {
    const id = `91000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    await R.db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, ?2)").bind(id, T0 - 1000 - i).run();
    await identity(`ip${i}`, id, `pager${i}@pages.example`, T0 - 1000);
    if (i === 3) await identity(`ip${i}b`, id, `pager${i}.b@pages.example`, T0 - 999);
  }
  const p0 = await search(u, "@pages.example"), t0 = await targetsOf(u), p1 = await search(u, "@pages.example", { page: 1 }), t1 = await targetsOf(u);
  const both = [...ids(p0), ...ids(p1)];
  c("search-pages", ids(p0).length === 50 && ids(p1).length === 1 && new Set(both).size === 51 && p0.text.includes('name="page" value="1"') && t0.targets.length === 50 && t1.targets.length === 1 && t1.detail === "len=14&page=1", `pages: ${ids(p0).length} + ${ids(p1).length}, ${new Set(both).size} distinct`);
  // both audit writes fail closed: the view's row, then its targets
  await R.db.prepare("ALTER TABLE admin_view_targets RENAME TO admin_view_targets_away").run();
  const f1 = [await site("/admin/accounts?sort=created", { cookie: u.cookie }), await site(`/admin/account/${A}`, { cookie: u.cookie }), await search(u, "ada")];
  await R.db.prepare("ALTER TABLE admin_view_targets_away RENAME TO admin_view_targets").run();
  c("targets-fail", f1.every((r) => r.status === 503 && !r.text.includes("lovelace") && !/<h1>/.test(r.text)), "a failed targets write shows nothing: " + f1.map((r) => r.status));
  await R.db.prepare("ALTER TABLE admin_views RENAME TO admin_views_away").run();
  const f2 = [await site("/admin/accounts?sort=created", { cookie: u.cookie }), await search(u, "ada")];
  await R.db.prepare("ALTER TABLE admin_views_away RENAME TO admin_views").run();
  c("view-fail", f2.every((r) => r.status === 503 && !r.text.includes("lovelace")), "a failed view row shows nothing: " + f2.map((r) => r.status));
  // the access log: views with how many accounts each showed; one account's views; itself logged; no email, no query
  const lg = await site("/admin/log", { cookie: u.cookie });
  const lgRow = await targetsOf(u);
  const la = await site(`/admin/log?account=${A}`, { cookie: u.cookie });
  const laRow = await R.db.prepare("SELECT view, target_hash FROM admin_views WHERE admin_id = ?1 ORDER BY id DESC").bind(u.account).first();
  const views = (la.text.match(/<td class="l">[^<]*<\/td><td[^>]*>[^<]*<\/td><td[^>]*>(?:account|accounts|search)<\/td>/g) ?? []).length;
  c("log", admitted(lg) && lg.text.includes("len=14&amp;page=1") && lgRow.view === "log" && admitted(la) && laRow?.view === "log" && laRow.target_hash === hashOfId(A) && views >= 5
    && ![lg.text, la.text].some((x) => /lovelace|pages\.example|ADA|two@love/.test(x)), `the access log (${views} views of A)`);
  c("log-bad", (await site("/admin/log?account=nope", { cookie: u.cookie })).status === 400 && (await site("/admin/log?page=-1", { cookie: u.cookie })).status === 400, "a bad log query");
}

const GROUPS = { T1, T2, T3, T4, T5, T6, T7, T8, T9 };
async function run(subs, groups, fakeOpts) {
  const b = build(subs);
  const { mf, db, empty } = await start(b.script);
  R = { mf, db, empty, dir: b.dir };
  results.clear(); responses.length = 0;
  T0 = Math.floor(Date.now() / 1000);
  for (const g of groups) {
    group = g;
    fakeReset(fakeOpts);
    fake.T = T0;
    try { await GROUPS[g](); } catch (e) { c("threw", false, String(e?.stack ?? e)); }
  }
  await mf.dispose();
  rmSync(b.dir, { recursive: true, force: true });
  return new Map(results);
}

// ---- the controls (§7a): name → [groups, substitutions [file, find, replace], the closed FAIL set (case ids)]
const S_ANSWER = "const answer = await check(env, who.id, held ? held.grant_id : null);";
const S_AUDIT_TRY = `  try {\n    viewId = Number((await db.prepare(SQL.AUDIT).bind(t, who.id, v.view, target, detail, held.factor_at, held.expires_at).first<{ id: number }>())!.id);\n  } catch {\n    return refuse(503, "the view couldn't be recorded, so nothing is shown");\n  }\n`;
const MUTANTS = {
  C1: [["T1"], [["S", S_ANSWER, "const answer = held ? { body: { admin: true, two_factor: true, factor_verified_at: held.factor_at, expires_at: held.expires_at } as Record<string, unknown> } : await check(env, who.id, null);"]], ["T1.stub-false", "T1.stub-500", "T1.stub-timeout", "T1.stub-json", "T1.stub-str", "T1.stub-1", "T1.stub-empty", "T1.stub-adminstr", "T1.flip", "T1.count"]],
  C2: [["T1"], [["S", S_ANSWER, "const answer = await cachedCheck(check, env, who.id, held ? held.grant_id : null, t0);"], ["S", "/** The admin page's response to req, or null if req isn't for it. */", "const cache = new Map<string, { at: number; a: AdminAnswer }>();\nasync function cachedCheck(f: AdminCheck, env: AdminEnv, id: string, g: string | null, t: number): Promise<AdminAnswer> { const k = id + \" \" + g, h = cache.get(k); if (h && t - h.at < 60) return h.a; const a = await f(env, id, g); cache.set(k, { at: t, a }); return a; }\n/** The admin page's response to req, or null if req isn't for it. */"]], ["T1.flip", "T1.count"]],
  C3: [["T1"], [["S", "b.admin === true && b.two_factor === true && fresh(b as Grant, t)", "!!b.admin && b.two_factor === true && fresh(b as Grant, t)"], ["S", "if (b.admin !== true) {", "if (!b.admin) {"]], ["T1.stub-adminstr"]],
  C4: [["T1"], [["S", "who.created < now() - FRESH_SECONDS", "false"]], ["T1.old"]],
  C5: [["T1"], [["S", `  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",\n`, ""]], ["T1.headers"]],
  C6: [["T4"], [["S", S_AUDIT_TRY, ""], ["S", "  await opts.hooks?.beforeRender?.(v.view);\n", "  await opts.hooks?.beforeRender?.(v.view);\n" + S_AUDIT_TRY]], ["T4.before-render", "T4.target-hash"]],
  C7: [["T4"], [["S", `  } catch {\n    return refuse(503, "the view couldn't be recorded, so nothing is shown");\n  }\n`, "  } catch {\n  }\n"]], ["T4.insert-fail"]],
  C8: [["T5"], [["Q", "GROUP BY account_id)\nSELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting,\n       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,\n       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions\nFROM accounts a\nLEFT JOIN hb ON hb.account_id = a.account_id\nLEFT JOIN vb ON vb.owner = a.account_id\nLEFT JOIN cn ON cn.owner = a.account_id\nLEFT JOIN sn ON sn.account_id = a.account_id\nORDER BY", "GROUP BY account_id)\nSELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting, a.email,\n       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,\n       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions\nFROM accounts a\nLEFT JOIN hb ON hb.account_id = a.account_id\nLEFT JOIN vb ON vb.owner = a.account_id\nLEFT JOIN cn ON cn.owner = a.account_id\nLEFT JOIN sn ON sn.account_id = a.account_id\nORDER BY"]], ["T5.sql"]],
  C9: [["T5"], [["Q", "  DENIED: `INSERT INTO admin_views", "  BAD: `SELECT * FROM accounts`,\n  DENIED: `INSERT INTO admin_views"]], ["T5.sql"]],
  C10: [["T5"], [["S", "const drop = () => db.prepare(SQL.GRANT_DROP)", "const drop = () => db.prepare(\"DELETE FROM admin_grants WHERE session = ?1\")"]], ["T5.source"]],
  C11: [["T6"], [["H", "AND (last_active IS NULL OR last_active < ?3) AND EXISTS", "AND EXISTS"]], ["T6.simul"]],
  C12: [["T6"], [["H", " AND EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)\";", " AND ?2 IS NOT NULL AND ?4 IS NOT NULL\";"]], ["T6.selfpurge-share", "T6.selfpurge-sync"]],
  C13: [["T6"], [["H", "WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)\";", "WHERE ?2 IS NOT NULL AND s.account_id = ?1 AND s.expires > ?4)\";"]], ["T6.selfpurge-share", "T6.selfpurge-sync"]],
  C14: [["T6"], [["H", "const ms = touchClock(), h = hourOf(ms);", "const ms = touchClock(), h = Math.floor(ms / 1000);"], ["H", "  const h = hourOf(ms), p = periods(", "  const h = Math.floor(ms / 1000), p = periods("]], ["T6.bucket-share", "T6.bucket-sync"]],
  C15: [["T2"], [["Q", `  active: "a.last_active IS NULL, a.last_active DESC, a.account_id",\n  created: "a.created DESC, a.account_id",`, `  active: "a.created DESC, a.account_id",\n  created: "a.last_active IS NULL, a.last_active DESC, a.account_id",`]], ["T2.order"]],
  C16: [["T2"], [["Q", "COALESCE(SUM(last_active >= ?1), 0) AS active_1d", "SUM(last_active >= ?1) AS active_1d"]], ["T2.empty"]],
  C17: [["T8"], [["Q", "FROM admin_grants WHERE session = ?1 AND account_id = ?2", "FROM admin_grants WHERE ?1 IS NOT NULL AND account_id = ?2"]], ["T8.ab1"]],
  C18: [["T8"], [["S", "b.admin === true && b.two_factor === true && fresh(b as Grant, t);", "b.admin === true && b.two_factor === true;"], ["S", "=> b.factor_verified_at === s.factor_at && b.expires_at === s.expires_at;", "=> true;"]], ["T8.w4", "T8.w5", "T8.m1", "T8.m2", "T8.m3", "T8.m4", "T8.m5", "T8.d1", "T8.f3", "T8.f4", "T8.u1", "T8.u2", "T8.h1"]],
  C19: [["T8"], [["S", "t < s.expires_at;", "t <= s.expires_at;"], ["S", "t < (e as number) &&", "t <= (e as number) &&"]], ["T8.w2", "T8.f2"]],
  C20: [["T8"], [["S", `  if (typeof st.state !== "string" || !same(st.state, url.searchParams.get("state") ?? "")) return no();\n`, ""]], ["T8.cb2"]],
  C20s: [["T8"], [["S", `  if (typeof st.s !== "string" || !same(st.s, who.session)) return no();\n`, ""]], ["T8.ab3"]],
  C21: [["T8"], [["S", "(f as number) <= t && ", ""]], ["T8.w4"]],
  C22: [["T1", "T8"], [["S", S_ANSWER, "const answer = held && seen.has(held.grant_id) ? seen.get(held.grant_id)! : await check(env, who.id, held ? held.grant_id : null);"], ["S", "  const v: View | number = searching ?", "  seen.set(held.grant_id, answer);\n  const v: View | number = searching ?"], ["S", "/** The admin page's response to req, or null if req isn't for it. */", "const seen = new Map<string, AdminAnswer>();\n/** The admin page's response to req, or null if req isn't for it. */"]], ["T1.flip", "T1.count", "T8.u1", "T8.u2", "T8.u3", "T8.u4", "T8.u5"]],
  C23: [["T8"], [["S", "=> b.factor_verified_at === s.factor_at && b.expires_at === s.expires_at;", "=> true;"]], ["T8.d1", "T8.f3"]],
  C24: [["T8"], [], ["T8.r1", "T8.r2"], { reuse: true }],
  C25: [["T8"], [["S", "  if (tok.account_id !== who.id) return no();\n", ""]], ["T8.cb3"]],
  C26: [["T8"], [["H", `db.prepare("DELETE FROM admin_grants WHERE session = ?1").bind(h)`, `db.prepare("SELECT ?1").bind(h)`]], ["T8.e1"]],
  C26p: [["T8"], [["H", `db.prepare("DELETE FROM admin_grants WHERE account_id = ?1").bind(account),`, `db.prepare("SELECT ?1").bind(account),`]], ["T8.e2"]],
  C27: [["T8"], [["S", "detail, held.factor_at, held.expires_at", "held.grant_id, held.factor_at, held.expires_at"]], ["T8.a2"]],
  C28: [["T8"], [["S", "  if (!Number.isInteger(st.exp) || !(now() < (st.exp as number))) return no();\n", ""]], ["T8.cb5"]],
  C29: [["T8"], [["S", `if (!payload || !sig || !same(sig, await hmac(env.SESSION_KEY, "admin-oauth\\n" + payload))) return no();`, "if (!payload) return no();"]], ["T8.cb6"]],
  C30: [["T8"], [["S", "=${value}; HttpOnly; Secure;", "=${value}; Secure;"]], ["T8.cb7"]],
  C31: [["T8"], [["S", "if (!checkI(g, now())) return no();", "if (!g) return no();"]], ["T8.cb8"]],
  C32: [["T8"], [["H", `  await db.prepare("DELETE FROM admin_grants WHERE expires_at < ?1").bind(t).run();\n`, ""]], ["T8.e3"]],
  C33: [["T8"], [["S", "b.admin === true && b.two_factor === true && fresh(b as Grant, t)", "b.admin === true && !!b.two_factor && fresh(b as Grant, t)"]], ["T8.m6"]],
  // (the review's N-3 and N-4 at the r1h code review: the audit row's fresh_until from the grant; the status-200 rule)
  C34: [["T8"], [["S", "held.factor_at, held.expires_at).first<", "held.factor_at, t + 600).first<"]], ["T8.a1"]],
  C35: [["T1"], [["S", '    if (r.status !== 200) return "failed";\n', ""]], ["T1.stub-500"]],
  // (r2: a reviewer's ADM-C1 and ADM-C2; sets frozen in admin-r2-frozen-cases.md)
  C36: [["T8"], [["S", "  const t = now();\n  if (answer", "  const t = t0;\n  if (answer"]], ["T8.h1"]],
  C37: [["T8"], [["H", "WHERE EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?1 AND s.account_id = ?2 AND s.expires > ?6 AND a.deleting IS NULL)\n", "WHERE ?6 IS NOT NULL\n"]], ["T8.h2", "T8.h3", "T8.h4"]],
  C38: [["T8"], [["S", "  if (changes === 0) return no();\n", ""]], ["T8.h2", "T8.h3", "T8.h4"]],
  // (the account browser, admin-account-browse r2)
  C39: [["T9"], [["S", `    } catch {\n      return refuse(503, "the accounts shown couldn't be recorded, so nothing is shown");\n    }\n`, "    } catch {\n    }\n"]], ["T9.targets-fail"]],
  C40: [["T9"], [["S", `  if (searching && !sameOrigin(req, url)) return refuse(403, "the search is only from this page");\n`, ""]], ["T9.search-refused"]],
  C41: [["T9"], [["Q", "instr(i.email, ?4) > 0", "i.email LIKE '%' || ?4 || '%'"]], ["T9.search-wildcards"]],
  C42: [["T9"], [["S", "`len=${v.q.length}&page=${v.page}`", "`q=${v.q}&page=${v.page}`"]], ["T9.log", "T9.search-nostore", "T9.search-pages", "T9.search-targets"]],
  C43: [["T9"], [["S", "    if (n > SEARCH_BODY_MAX) { await r.cancel().catch(() => {}); return \"large\"; }\n", ""], ["S", "  if (len !== null && !(/^[0-9]{1,6}$/.test(len) && Number(len) <= SEARCH_BODY_MAX)) return \"large\";\n", ""]], ["T9.search-refused"]],
  C44: [["T5", "T9"], [["Q", "SELECT i.issuer, i.email, i.created", "SELECT i.issuer, (SELECT a.email FROM accounts a WHERE a.account_id = i.account_id) AS email, i.created"]], ["T5.body", "T5.sql", "T9.account", "T9.labels"]],
  C45: [["T9"], [["Q", "WHERE EXISTS (SELECT 1 FROM identities i WHERE i.account_id = a.account_id AND i.email IS NOT NULL AND instr(i.email, ?4) > 0)", "JOIN identities i ON i.account_id = a.account_id WHERE i.email IS NOT NULL AND instr(i.email, ?4) > 0"]], ["T9.search-pages", "T9.search-substring", "T9.search-targets"]],
  C46: [["T9"], [["S", "      title = \"Search\";\n      shownTargets = hashes;\n", "      title = \"Search\";\n"]], ["T9.log", "T9.search-pages", "T9.search-targets", "T9.targets-fail"]],
  C47: [["T5", "T9"], [["Q", "SELECT i.issuer, i.email, i.created", "SELECT i.issuer, i.subject AS email, i.created"]], ["T5.body", "T5.sql", "T9.account", "T9.labels"]],
  C48: [["T9"], [["S", "  if (listed(env.REMOTE_ACCOUNTS)) out.push(\"Remotes: may enroll\");\n", "  if (listed(env.REMOTE_ACCOUNTS) || listed(env.SYNC_ACCOUNTS)) out.push(\"Remotes: may enroll\");\n"]], ["T9.labels"]],
  C49: [["T1"], [["S", "searching ? req.method !== \"POST\" : req.method !== \"GET\" && req.method !== \"HEAD\")", "searching ? req.method !== \"POST\" : req.method !== \"GET\" && req.method !== \"HEAD\" && req.method !== \"POST\")"]], ["T1.post"]],
};

// ---- main
let bad = 0;
const got = createHash("sha256").update(contractText).digest("hex");
if (got !== CONTRACT_SHA) { console.log(`FAIL the contract fixture's sha256 is ${got}, pinned ${CONTRACT_SHA}`); bad++; }
const base = await run([], Object.keys(GROUPS));
const failed = [...base].filter(([, v]) => !v).map(([k]) => k);
if (fake.contract.length) { console.log("FAIL requests outside the contract: " + [...new Set(fake.contract)].join("; ")); bad++; }
console.log(`${failed.length ? "FAIL" : "ok  "} the tests: ${base.size} cases${failed.length ? "; failed: " + failed.join(", ") : ""}`);
bad += failed.length;
const which = process.env.ADMIN_MUTANT;
if (which !== "none" && !failed.length) {
  for (const [name, [groups, subs, want, fakeOpts]] of Object.entries(MUTANTS)) {
    if (which && which !== name) continue;
    const t = Date.now();
    const res = await run(subs, groups, fakeOpts);
    const f = [...res].filter(([, v]) => !v).map(([k]) => k).sort(), w = [...want].sort();
    const ok = f.length > 0 && f.join() === w.join();
    console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${ok ? "exactly its set" : `failed {${f.join(", ")}}, wanted {${w.join(", ")}}`} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    if (!ok) bad++;
  }
}
console.log(bad ? `${bad} problems` : "every test passed and every control failed exactly its set");
process.exit(bad ? 1 : 0);
