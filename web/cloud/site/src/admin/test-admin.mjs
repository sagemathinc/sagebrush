// ci: web-sync.11 order=10
// The admin page's tests (admin-visibility-plan r1h §7, §7a), in Miniflare with a real D1; admins are ADMIN_ACCOUNTS'.
//   node web/cloud/site/src/admin/test-admin.mjs            the tests, then every control (§7a)
//   ADMIN_MUTANT=C18 node …/test-admin.mjs            the tests, then that control only
//   ADMIN_MUTANT=none node …/test-admin.mjs           the tests only
// Each control is one fixed set of text substitutions (each asserted to happen exactly once) in a copy of the sources,
// built and started afresh; the groups its row names run, and the cases that fail must EQUAL its closed set.
import { createHash, randomUUID } from "node:crypto";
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
const SESSION_KEY = "session-key";
// (this deployment's admins: a fixed pool, one per admin() call; an entry with spaces round it; and an entry that holds
// a non-admin's id inside it (NOT_ADMIN_INSIDE), so only an exact entry admits)
const POOL = Array.from({ length: 48 }, (_, i) => `ad000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
const NOT_ADMIN_INSIDE = "be000000-0000-4000-8000-000000000001";
const ADMIN_ACCOUNTS = [...POOL.map((id, i) => (i === 1 ? `  ${id} ` : id)), `${NOT_ADMIN_INSIDE}-extra`].join(",");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64url = (b) => Buffer.from(b).toString("base64url");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the sources a run builds (the production modules, and this test's entry), copied so a control can change them
// (A, P: active users phase 1: the page's /admin/activity view, and the periods both it and cloud/share/server.ts import)
// (X: core's web/cloud/remote, which cloud/share/server.ts imports for the purge)
// (I, K: core's web/share/identity, which cloud/share/server.ts imports for WorkOS sessions and sealed refresh tokens)
// (L: the relay token's inDomain, which the account browser's labels use)
// (G, C: the grant and class routes (sagebrush#2345, #4142), which cloud/share/server.ts imports)
// (V, B: the signer origin's share pieces, which cloud/share/server.ts imports (its cookies, kind sets and sign-in
// context), and the route table they read (web/cloud/keys/allow.ts))
// (T, U, W, D: the relay for agent hosts, which cloud/share/server.ts imports for the purge, with its tokens, its wire format and sourceOf)
// (Z, F, M: hosts' folders saved in the cloud, imported there for the purge too, and the store's files it signs with)
// (SP, WP: cloud/hostdrive/server.ts takes accountHash from the first, which imports the second)
// (Y, FR, SF, SC: an account's deletion there: its fleet, the recent sign-in it needs, and which shares are shown)
// (PD, SH, OF: which accounts have paid, which versions of a share may be shown, and an owner's own files, for the share server)
// (../host/src/relay/wire.ts: outside web/, so the copy has web/ and host/ side by side, as the repository does)
const FILES = { G: "cloud/share/grants.ts", PD: "cloud/share/paid.ts", SH: "cloud/share/shown.ts", OF: "cloud/share/own-file.ts", BB: "cloud/billing/block.ts", BT: "cloud/billing/terms.ts", C: "cloud/share/classes.ts", V: "cloud/share/signer.ts", B: "cloud/keys/allow.ts", S: "cloud/site/src/admin/server.ts", Q: "cloud/site/src/admin/queries.ts", R: "cloud/site/src/admin/render.ts", E: "cloud/site/src/admin/test-entry.ts", H: "cloud/share/server.ts", A: "cloud/site/src/admin/activity.ts", P: "cloud/share/periods.ts", X: "cloud/remote/server.ts", I: "share/identity/workos.ts", K: "share/identity/seal.ts", T: "cloud/hostrelay/server.ts", U: "cloud/hostrelay/tokens.ts", W: "../host/src/relay/wire.ts", D: "cloud/share/source.ts", L: "cloud/site/src/relay-token.ts", N: "cloud/site/src/admin/lti.ts", J: "cloud/auth/fresh-grant.ts", O: "cloud/linux/src/ticket.ts", Z: "cloud/hostdrive/server.ts", F: "cloud/store/auth.ts", M: "cloud/store/backend.ts", Y: "cloud/fleet/purge.ts", FR: "cloud/auth/fresh.ts", SF: "share/files.ts", SC: "share/server.ts", BL: "cloud/site/src/admin/block.ts", VT: "cloud/site/src/admin/vat.ts", BV: "cloud/billing/vat.ts", BS: "cloud/billing/stripe.ts", BE: "cloud/billing/events.ts", MO: "cloud/mail/outbox.ts", MP: "cloud/mail/provider.ts", MT: "cloud/mail/texts.ts", SP: "sync-protocol/protocol.ts", WP: "workspace/paths.ts" };
function build(subs = []) {
  const root = mkdtempSync(join(tmpdir(), "sb-admin-")), dir = join(root, "web");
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
  symlinkSync(join(web, "..", "node_modules"), join(root, "node_modules"), "dir");
  for (const [k, find, repl] of subs) {
    const p = join(dir, FILES[k]), s = readFileSync(p, "utf8"), n = s.split(find).length - 1;
    if (n !== 1) throw new Error(`a control's substitution in ${FILES[k]} matched ${n} times: ${find.slice(0, 80)}`);
    writeFileSync(p, s.replace(find, () => repl));
  }
  const script = execFileSync("bun", ["build", join(dir, FILES.E), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 1 << 26 });
  return { dir, script };
}

// (the account browser's labels: synthetic ids in this deployment's lists)
const L_TEST = "f0000000-0000-4000-8000-0000000000e1", L_SYNC = "f0000000-0000-4000-8000-0000000000e2", L_REMOTE = "f0000000-0000-4000-8000-0000000000e3";
const LISTS = { SYNC_TEST_ACCOUNTS: `${L_TEST}, f0000000-0000-4000-8000-0000000000ef`, SYNC_ACCOUNTS: L_SYNC, REMOTE_ACCOUNTS: `${L_REMOTE},${L_TEST}`, RELAY_EMAIL_DOMAIN: "relay.example",
  SITE_LICENCE_DOMAINS: "Example.edu,example.org", PLAN_BYTES: "50000000000" };

// ---- one run: a fresh Miniflare with the built script, the migrations applied to SHARE_DB and to an empty EMPTY_DB
async function start(script, { admins = ADMIN_ACCOUNTS, unset = false } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: "site", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB", "EMPTY_DB"], r2Buckets: ["SHARE_BUCKET"],
      bindings: { SESSION_KEY, AUTH_PROVIDER: "workos", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", ...(unset ? {} : { ADMIN_ACCOUNTS: admins }), ...LISTS } }],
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
async function setT(t) { await site(`/__test/clock?t=${t}`); }
async function signIn(account) {
  const r = await dispatch(R.mf, SITE + "/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: account }) });
  const sc = r.headers.getSetCookie().find((x) => x.startsWith("__Host-sb_session="));
  const token = sc.split(";")[0].split("=")[1];
  return { cookie: `__Host-sb_session=${token}`, hash: sha(token), account };
}
/** a real sign-in's session for `account`: /auth/dev's session, made a validated WorkOS one (this deployment's real
 * sign-in, AUTH_PROVIDER "workos"), as no sign-in but /auth/dev runs here; /admin never takes 'dev' */
async function realSignIn(account) {
  const u = await signIn(account);
  const t = Math.floor(Date.now() / 1000);
  await R.db.prepare("UPDATE sessions SET kind = 'workos', validated = ?2, abs_expires = ?3 WHERE token_hash = ?1").bind(u.hash, t, t + 30 * 86400).run();
  return u;
}
/** the next admin of the pool, signed in */
let nextAdmin = 0;
async function admin() {
  return realSignIn(POOL[nextAdmin++ % POOL.length]);
}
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
// ---- T1: auth
async function T1() {
  await setT(T0);
  let r = await site("/admin");
  c("nocookie", r.status === 302 && r.headers.get("location") === "/auth/login?return=%2Fadmin", `no cookie: ${r.status} ${r.headers.get("location")}`);
  const u = await admin();
  r = await site("/admin", { cookie: u.cookie });
  c("ok", admitted(r), "a listed admin: " + r.status);
  // (the entry with spaces round it, trimmed)
  r = await site("/admin", { cookie: (await realSignIn(POOL[1])).cookie });
  c("trimmed", admitted(r), "an entry with spaces: " + r.status);
  // not on the list: refused, nothing shown, the refusal recorded; every view asks the list again
  const na = await realSignIn(randomUUID());
  r = await site("/admin", { cookie: na.cookie });
  const denied = await R.db.prepare("SELECT detail FROM admin_views WHERE admin_id = ?1 AND view = 'denied'").bind(na.account).first();
  c("notlisted", r.status === 403 && !/<h1>/.test(r.text) && denied?.detail === "not-admin", `not listed: ${r.status} ${JSON.stringify(denied)}`);
  // an id inside an entry, not the entry itself, isn't one
  r = await site("/admin", { cookie: (await realSignIn(NOT_ADMIN_INSIDE)).cookie });
  c("substring", r.status === 403 && !admitted(r), "an id inside another entry: " + r.status);
  // DEV's test sign-in, for an account on the list: refused, the refusal recorded (its token mints any account)
  const dv = await signIn(POOL[2]);
  r = await site("/admin", { cookie: dv.cookie });
  const dvDenied = await R.db.prepare("SELECT detail FROM admin_views WHERE admin_id = ?1 AND view = 'denied'").bind(POOL[2]).first();
  c("dev-session", r.status === 403 && !admitted(r) && dvDenied?.detail === "not-admin", `a dev session of a listed account: ${r.status} ${JSON.stringify(dvDenied)}`);
  r = await site("/admin", { cookie: (await realSignIn(POOL[2])).cookie });
  c("ok", admitted(r), "the same account's real sign-in: " + r.status);
  // the cocalc.ai handoff is gone: its paths are no page, and nothing redirects off the site
  const gone = [await site("/admin/auth/start", { cookie: u.cookie }), await site("/admin/auth/callback?code=x&state=y", { cookie: u.cookie })];
  c("no-handoff", gone.every((x) => x.status === 404 && !x.headers.get("location")), "the handoff's paths: " + gone.map((x) => x.status));
  // an old session (made over 12 h ago) signs in again
  await R.db.prepare("UPDATE sessions SET created = ?1 WHERE token_hash = ?2").bind(T0 - 12 * 3600 - 1, u.hash).run();
  r = await site("/admin", { cookie: u.cookie });
  c("old", r.status === 302 && /^\/auth\/login/.test(r.headers.get("location") ?? ""), "an old session: " + r.status);
  r = await site("/admin", { method: "POST", cookie: u.cookie });
  c("post", r.status === 405, "POST: " + r.status);
  const want = { "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", "x-robots-tag": "noindex", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
  const bad = responses.filter((x) => Object.entries(want).some(([k, v]) => x.headers.get(k) !== v));
  c("headers", responses.length >= 8 && bad.length === 0, `${bad.length} of ${responses.length} /admin responses lack a header`);
}

// ---- T2: queries
async function T2() {
  await setT(T0);
  const u = await admin();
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
  const n0 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1").bind(u.account).first()).n;
  await site("/__test/reset");
  await site("/admin/health", { cookie: u.cookie });
  const n1 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1").bind(u.account).first()).n;
  c("one-row", n1 - n0 === 1, `a view wrote ${n1 - n0} rows`);
  // (factor_at and fresh_until: NULL, admission being the ADMIN_ACCOUNTS list; never a zero or any other value)
  const fr = await R.db.prepare("SELECT factor_at, fresh_until FROM admin_views WHERE admin_id = ?1 ORDER BY id DESC").bind(u.account).first();
  c("no-factor", fr != null && fr.factor_at === null && fr.fresh_until === null, "the row's factor_at and fresh_until are NULL: " + JSON.stringify(fr));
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
  // (the retired tier cache, limits_cache, CoCalc's tiers: a year-old row is never shown, in the account list, a search
  // or the account's own page, and no admin query reads the table)
  await R.db.prepare("INSERT INTO limits_cache (account_id, limits, fetched) VALUES (?1, ?2, ?3)").bind(id, JSON.stringify({ tier: "sentinel-retired-tier", storage_bytes: 1, max_file_bytes: 1, private_links: false }), T0 - 365 * 86400).run();
  const tierHit = [];
  for (const p of [`/admin/account/${id}`, ...["active", "created", "shared", "id"].map((s) => `/admin/accounts?sort=${s}`)]) {
    const r = await site(p, { cookie: u.cookie });
    if (r.status !== 200 || r.text.includes("sentinel-retired-tier") || /tier \(cached\)/.test(r.text)) tierHit.push(`${p}: ${r.status}`);
  }
  const rs = await search(u, "verified-sentinel@example.org");
  if (rs.text.includes("sentinel-retired-tier") || /tier \(cached\)/.test(rs.text)) tierHit.push("search");
  c("tier", tierHit.length === 0, "the retired tier cache shown: " + tierHit.join("; "));
  const { SQL, ORDER, EMAIL_SQL } = await import(pathToFileURL(join(R.dir, FILES.Q)).href);
  const ALLOW = { A1E: ["email"], IDS: ["email", "issuer"], SEARCH: ["email"] };
  const badSql = [...Object.entries(SQL), ...Object.entries(ORDER)].filter(([, q]) => !sqlOk(q)).map(([k]) => k)
    .concat(Object.entries(EMAIL_SQL).filter(([k, q]) => !ALLOW[k] || !sqlOk(q, ALLOW[k])).map(([k]) => k));
  c("sql", badSql.length === 0, "SQL outside the grammar: " + badSql);
  c("tiersql", ![...Object.values(SQL), ...Object.values(ORDER), ...Object.values(EMAIL_SQL)].some((q) => /limits_cache/.test(q)), "an admin query reads the retired limits_cache");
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

// ---- T9: the account browser (admin-account-browse r2): verified emails, labels, the search, the access log
async function T9() {
  await setT(T0);
  const u = await admin();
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
  // what makes an account paid (paid.ts), and the site licences' setting on the health page: never a listed domain itself
  const S = "90000000-0000-4000-8000-0000000000d1", P = "90000000-0000-4000-8000-0000000000d2", G = "90000000-0000-4000-8000-0000000000d3", D31 = 31 * 86400;
  for (const id of [S, P, G]) await R.db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, ?2)").bind(id, T0 - 900).run();
  for (const [k, id, at] of [["is1", S, T0 - 60], ["is2", P, T0 - 60], ["is3", G, T0 - D31]]) await R.db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at) VALUES (?1, 'https://api.workos.com/x', ?1, ?2, ?3, 'p@example.edu', ?4)").bind(k, id, T0 - 900, at).run();
  for (const [k, id, source, until] of [["p", P, "stripe", T0 + 3 * 86400], ["g", G, "admin", T0 + 50 * 86400]]) await R.db.prepare("INSERT INTO grants (id, account_id, storage_bytes, private_links, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, 1000, 1, ?3, ?4, ?5, ?1, 1, 'x')").bind(k.repeat(26), id, T0 - 900, until, source).run();
  const by = async (id) => { const x = await lab(id), of = (k) => x.split(`<td class="l">${k}</td><td>`)[1]?.split("</td>")[0]; return `${of("paid by now")}; ${of("paid until (UTC)")}`; }, on = (t) => { const d = new Date(t * 1000); return `${"January February March April May June July August September October November December".split(" ")[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
  const paidBy = [await by(S), await by(P), await by(G), await by(A)];
  // (P: its plan has 3 days, but its address counts for longer: the date is of being paid, never said to be the plan's)
  c("paid", paidBy.join("|") === [`a site licence; ${on(T0 - 60 + D31)}`, `its own plan or trial; ${on(T0 - 60 + D31)}`, `a grant from an admin; ${on(T0 + 50 * 86400)}`, "nothing: not a paid account; undefined"].join("|"), "what each account is paid by: " + paidBy.join(" | "));
  const hp = await site("/admin/health", { cookie: u.cookie }), { health } = await import(pathToFileURL(join(R.dir, FILES.R)).href);
  const line = (sites, why, off = false) => /<td class="l">site licences<\/td><td>(.*?)<\/td>/.exec(health("b", null, { sites: { domains: sites, storage_bytes: 1 }, why, off }))?.[1];
  c("sites", admitted(hp) && hp.text.includes("2 domains") && !/example\.(edu|org)/i.test(hp.text) && line([], null) === "none" && line(["example.edu"], null) === "1 domain" && line([], "a <wrong> list", true) === "<b>off: a &lt;wrong&gt; list</b>" && line(["a", "b"], "entry 3 isn't a domain") === "<b>2 domains; entry 3 isn&#39;t a domain</b>" && line([], "entry 1 isn't a domain") === "<b>0 domains; entry 1 isn&#39;t a domain</b>" && !health("b", null, null).includes("licences"), "the health page's line on the site licences");
  for (const id of [S, P, G]) for (const x of ["grants", "identities", "accounts"]) await R.db.prepare(`DELETE FROM ${x} WHERE account_id = ?1`).bind(id).run();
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
  // factor_at and fresh_until: NULL in every row (views, searches, denials), admission being the ADMIN_ACCOUNTS list
  const factored = rows9.filter((v) => v.factor_at !== null || v.fresh_until !== null).map((v) => ({ view: v.view, factor_at: v.factor_at, fresh_until: v.fresh_until }));
  c("no-factor", rows9.length > 0 && factored.length === 0, "rows with factor_at or fresh_until set: " + JSON.stringify(factored.slice(0, 5)));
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
  // the gate, unchanged, before the search reads anything: not an admin, or a session too old
  const n0 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_view_targets").first()).n;
  const notAdmin = await search(await signIn(randomUUID()), "ada");
  const old = await admin();
  await R.db.prepare("UPDATE sessions SET created = ?1 WHERE token_hash = ?2").bind(T0 - 12 * 3600 - 1, old.hash).run();
  const tooOld = await search(old, "ada");
  const n1 = (await R.db.prepare("SELECT COUNT(*) AS n FROM admin_view_targets").first()).n;
  c("search-gate", !admitted(tooOld) && !admitted(notAdmin) && ![tooOld, notAdmin].some((r) => r.text.includes("lovelace")) && n1 === n0, `the gate: ${tooOld.status} ${notAdmin.status}`);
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

// ---- T10: no list, or an empty one (production binds none yet): nobody is an admin, the refusal recorded
async function T10() {
  const saved = R;
  try {
    for (const [id, admins] of [["unset", undefined], ["empty", ""]]) {
      const { mf, db, empty } = await start(R.script, admins === undefined ? { unset: true } : { admins });
      R = { ...saved, mf, db, empty };
      try {
        await setT(T0);
        const u = await realSignIn(POOL[0]);
        const r = await site("/admin", { cookie: u.cookie });
        const d = await R.db.prepare("SELECT detail FROM admin_views WHERE admin_id = ?1 AND view = 'denied'").bind(POOL[0]).first();
        c(id, r.status === 403 && !admitted(r) && d?.detail === "not-admin", `ADMIN_ACCOUNTS ${admins === undefined ? "unset" : "empty"}: ${r.status} ${JSON.stringify(d)}`);
      } finally { await mf.dispose(); }
    }
  } finally { R = saved; }
}

const GROUPS = { T1, T2, T3, T4, T5, T6, T7, T9, T10 };
async function run(subs, groups) {
  const b = build(subs);
  const { mf, db, empty } = await start(b.script);
  R = { mf, db, empty, dir: b.dir, script: b.script };
  results.clear(); responses.length = 0;
  T0 = Math.floor(Date.now() / 1000);
  for (const g of groups) {
    group = g;
    try { await GROUPS[g](); } catch (e) { c("threw", false, String(e?.stack ?? e)); }
  }
  await mf.dispose();
  rmSync(dirname(b.dir), { recursive: true, force: true });
  return new Map(results);
}

// ---- the controls (§7a): name → [groups, substitutions [file, find, replace], the closed FAIL set (case ids)]
const S_AUDIT_TRY = `  try {\n    viewId = Number((await db.prepare(SQL.AUDIT).bind(t, who.id, v.view, target, detail, null, null).first<{ id: number }>())!.id);\n  } catch {\n    return refuse(503, \"the view couldn't be recorded, so nothing is shown\");\n  }\n`;
const MUTANTS = {
  C4: [["T1"], [["S", "who.created < now() - FRESH_SECONDS", "false"]], ["T1.old"]],
  C5: [["T1"], [["S", `  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",\n`, ""]], ["T1.headers"]],
  C6: [["T4"], [["S", S_AUDIT_TRY, ""], ["S", "  await opts.hooks?.beforeRender?.(v.view);\n", "  await opts.hooks?.beforeRender?.(v.view);\n" + S_AUDIT_TRY]], ["T4.before-render", "T4.target-hash"]],
  C7: [["T4"], [["S", `  } catch {\n    return refuse(503, "the view couldn't be recorded, so nothing is shown");\n  }\n`, "  } catch {\n  }\n"]], ["T4.insert-fail"]],
  C8: [["T5"], [["Q", "GROUP BY account_id)\nSELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting, a.disabled,\n       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,\n       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions\nFROM accounts a\nLEFT JOIN hb ON hb.account_id = a.account_id\nLEFT JOIN vb ON vb.owner = a.account_id\nLEFT JOIN cn ON cn.owner = a.account_id\nLEFT JOIN sn ON sn.account_id = a.account_id\nORDER BY", "GROUP BY account_id)\nSELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting, a.disabled, a.email,\n       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,\n       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions\nFROM accounts a\nLEFT JOIN hb ON hb.account_id = a.account_id\nLEFT JOIN vb ON vb.owner = a.account_id\nLEFT JOIN cn ON cn.owner = a.account_id\nLEFT JOIN sn ON sn.account_id = a.account_id\nORDER BY"]], ["T5.sql"]],
  C9: [["T5"], [["Q", "  DENIED: `INSERT INTO admin_views", "  BAD: `SELECT * FROM accounts`,\n  DENIED: `INSERT INTO admin_views"]], ["T5.sql"]],
  C11: [["T6"], [["H", "AND (last_active IS NULL OR last_active < ?3) AND EXISTS", "AND EXISTS"]], ["T6.simul"]],
  C12: [["T6"], [["H", " AND EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)\";", " AND ?2 IS NOT NULL AND ?4 IS NOT NULL\";"]], ["T6.selfpurge-share", "T6.selfpurge-sync"]],
  C13: [["T6"], [["H", "WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)\";", "WHERE ?2 IS NOT NULL AND s.account_id = ?1 AND s.expires > ?4)\";"]], ["T6.selfpurge-share", "T6.selfpurge-sync"]],
  C14: [["T6"], [["H", "const ms = touchClock(), h = hourOf(ms);", "const ms = touchClock(), h = Math.floor(ms / 1000);"], ["H", "  const h = hourOf(ms), p = periods(", "  const h = Math.floor(ms / 1000), p = periods("]], ["T6.bucket-share", "T6.bucket-sync"]],
  C15: [["T2"], [["Q", `  active: "a.last_active IS NULL, a.last_active DESC, a.account_id",\n  created: "a.created DESC, a.account_id",`, `  active: "a.created DESC, a.account_id",\n  created: "a.last_active IS NULL, a.last_active DESC, a.account_id",`]], ["T2.order"]],
  C16: [["T2"], [["Q", "COALESCE(SUM(last_active >= ?1), 0) AS active_1d", "SUM(last_active >= ?1) AS active_1d"]], ["T2.empty"]],
  // (ADMIN_ACCOUNTS: the list read every view, exactly; a refusal recorded through SQL.)
  C1: [["T1"], [["S", '.some((e) => e === id);', '.some(() => true) || (env.ADMIN_ACCOUNTS ?? "").includes(id);']], ["T1.notlisted", "T1.substring"]],
  C2: [["T1"], [["S", '.some((e) => e === id);', '.some((e) => e === id) || (env.ADMIN_ACCOUNTS ?? "").includes(id);']], ["T1.substring"]],
  C3: [["T1"], [["S", '.split(",").map((s) => s.trim()).some(', '.split(",").some(']], ["T1.trimmed"]],
  C4b: [["T1"], [["S", "who.kind !== adminKind(env) || ", ""]], ["T1.dev-session"]],
  C4c: [["T1"], [["S", 'workosMode(env) ? "workos" :', 'workosMode(env) ? "dev" :']], ["T1.ok", "T1.trimmed", "T1.dev-session", "T1.no-handoff"]],
  C10: [["T1"], [["S", 'await db.prepare(SQL.DENIED).bind(t, who.id, "not-admin").run().catch(() => {});', ""]], ["T1.notlisted", "T1.dev-session"]],
  C18: [["T10"], [["S", '(env.ADMIN_ACCOUNTS ?? "")', "(env.ADMIN_ACCOUNTS ?? id)"]], ["T10.unset"]],
  C19: [["T10"], [["S", '(env.ADMIN_ACCOUNTS ?? "")', '(env.ADMIN_ACCOUNTS || id)']], ["T10.unset", "T10.empty"]],
  C17: [["T5"], [["S", "await db.prepare(SQL.DENIED)", "await db.prepare(\"INSERT INTO admin_views (at, admin_id, view, detail) VALUES (?1, ?2, 'denied', ?3)\")"]], ["T5.source"]],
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
  // (factor_at and fresh_until written as zeros, not NULL)
  C50: [["T4", "T9"], [["S", "detail, null, null).first<{ id: number }>()", "detail, 0, 0).first<{ id: number }>()"]], ["T4.no-factor", "T9.no-factor"]],
  // (a denial's row with factor_at set: only the denial's own SQL; T1 writes the denials T9 reads)
  C51: [["T1", "T9"], [["Q", "  DENIED: `INSERT INTO admin_views (at, admin_id, view, detail)", "  DENIED: `INSERT INTO admin_views (at, admin_id, view, detail, factor_at)"], ["Q", "SELECT ?1, ?2, 'denied', ?3\n", "SELECT ?1, ?2, 'denied', ?3, 0\n"]], ["T9.no-factor"]],
  // (the account's page without the site licences; the health page naming the domains)
  C52: [["T9"], [["S", "paidNow(db, v.id, t, siteSetting(env).sites)", "paidNow(db, v.id, t, { domains: [], storage_bytes: 0 })"]], ["T9.paid"]],
  C53: [["T9"], [["R", "`${num(n)} domains`;", "esc(sites.sites.domains.join());"]], ["T9.sites"]],
  C49: [["T1"], [["S", "posts ? req.method !== \"POST\" : req.method !== \"GET\" && req.method !== \"HEAD\")", "posts ? req.method !== \"POST\" : req.method !== \"GET\" && req.method !== \"HEAD\" && req.method !== \"POST\")"]], ["T1.post"]],
};

// ---- main
let bad = 0;
const base = await run([], Object.keys(GROUPS));
const failed = [...base].filter(([, v]) => !v).map(([k]) => k);
console.log(`${failed.length ? "FAIL" : "ok  "} the tests: ${base.size} cases${failed.length ? "; failed: " + failed.join(", ") : ""}`);
bad += failed.length;
const which = process.env.ADMIN_MUTANT;
if (which !== "none" && !failed.length) {
  for (const [name, [groups, subs, want]] of Object.entries(MUTANTS)) {
    if (which && which !== name) continue;
    const t = Date.now();
    const res = await run(subs, groups);
    const f = [...res].filter(([, v]) => !v).map(([k]) => k).sort(), w = [...want].sort();
    const ok = f.length > 0 && f.join() === w.join();
    console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${ok ? "exactly its set" : `failed {${f.join(", ")}}, wanted {${w.join(", ")}}`} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    if (!ok) bad++;
  }
}
console.log(bad ? `${bad} problems` : "every test passed and every control failed exactly its set");
process.exit(bad ? 1 : 0);
