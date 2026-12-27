// ci: web-sync.13 order=50
// The admin page's LTI tool section, /admin/lti (web/cloud/site/src/admin/lti.ts), in Miniflare: the site Worker (the
// admin page and the share API, as test-admin runs them) with a real D1, and the LTI tool's Worker (web/cloud/lti) with
// its D1s, R2 and objects, the site reaching the tool's LtiAdmin entrypoint over the LTI_ADMIN service binding only.
// Cases (W1-W6): who may (a listed admin's fresh real session; never a non-admin's, an old one, or DEV's test sign-in);
// unbound, inert; a write's checks (same-origin, a re-authentication within 5 minutes, a single-use form token of this
// account, session and form, unexpired); each operation, its success and a refusal; the audit rows on both sides, the
// site's written before the tool is asked (a failed write: nothing done); /lti/admin/* gone from the tool.
//   node web/cloud/site/src/admin/test-admin-lti.mjs           the cases, then every control
//   LTI_ADMIN_CONTROL=K3 node …/test-admin-lti.mjs             the cases, then that control only
//   LTI_ADMIN_CONTROL=none node …/test-admin-lti.mjs           the cases only
// Each control is a fixed set of text substitutions (each asserted to match exactly once) in the sources as bun bundles
// them; the cases that fail must EQUAL its closed set (W3.nothing and W3.reused count what a write that should have been
// refused issued, so every control that lets one through fails them too).
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { migrations as shareMigrations } from "../../../share/migrations.mjs";
import { dispatch } from "../../../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url)); // web/cloud/site/src/admin
const web = join(here, "..", "..", "..", "..");
const require = createRequire(join(web, "site", "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test", TOOL = "https://lti.vmtest";
const ADMIN = "ad000000-0000-4000-8000-0000000000a1", ADMIN2 = "ad000000-0000-4000-8000-0000000000a2", NOT_ADMIN = "be000000-0000-4000-8000-000000000001";
const sha = (b) => createHash("sha256").update(b).digest("hex");

// ---- bundling, with a control's substitutions (each must match exactly once) applied as bun loads the files
const tmp = mkdtempSync(join(tmpdir(), "admin-lti-"));
const BUILDER = join(tmp, "build.mjs");
writeFileSync(BUILDER, `import { readFileSync } from "node:fs";
const [entry, subsFile, external] = process.argv.slice(2);
const subs = JSON.parse(readFileSync(subsFile, "utf8"));
const files = [...new Set(subs.map((s) => s[0]))];
const esc = (s) => s.replace(/[.*+?^\${}()|[\\]\\\\/]/g, "\\\\$&");
const plugins = files.length ? [{ name: "subs", setup(b) { b.onLoad({ filter: new RegExp("(" + files.map(esc).join("|") + ")$") }, async (a) => {
  let t = await Bun.file(a.path).text();
  for (const [f, find, repl] of subs) if (a.path.endsWith(f)) {
    const n = t.split(find).length - 1;
    if (n !== 1) throw new Error("a control's substitution in " + f + " matched " + n + " times: " + find.slice(0, 80));
    t = t.replace(find, () => repl);
  }
  return { contents: t, loader: "ts" };
}); } }] : [];
const r = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", external: external ? [external] : [], plugins });
if (!r.success) { console.error(r.logs.map(String).join("\\n")); process.exit(1); }
process.stdout.write(await r.outputs[0].text());
`);
function bundle(entry, subs, external) {
  const f = join(tmp, `subs-${randomUUID()}.json`);
  writeFileSync(f, JSON.stringify(subs));
  return execFileSync("bun", [BUILDER, entry, f, external ?? ""], { encoding: "utf8", maxBuffer: 1 << 27 });
}
const SITE_ENTRY = join(web, "cloud/site/src/admin/test-entry.ts"), LTI_ENTRY = join(web, "cloud/lti/test-entry.ts");

function splitSql(sql) {
  const out = [];
  let cur = [], inTrigger = false;
  for (const line of sql.replace(/--.*$/gm, "").split("\n")) {
    if (/^\s*CREATE TRIGGER/i.test(line)) inTrigger = true;
    cur.push(line);
    if (!inTrigger ? /;\s*$/.test(line) : /^\s*END;\s*$/i.test(line)) {
      const s = cur.join("\n").replace(/;\s*$/, "").trim();
      if (s) out.push(s);
      cur = [];
      inTrigger = false;
    }
  }
  return out;
}
const migrateDir = async (db, dir) => { for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) for (const s of splitSql(readFileSync(join(dir, f), "utf8"))) await db.prepare(s).run(); };

const objects = { LTI_REG: { className: "LtiReg", useSQLite: true }, LTI_SHARD: { className: "LtiLaunchShard", useSQLite: true }, LTI_COURSE: { className: "LtiCourse", useSQLite: true }, LTI_FLEET: { className: "LtiFleet", useSQLite: true }, LTI_GATE: { className: "LtiContentGate", useSQLite: true } };
async function start(subs, { bound = true, ready = true, local = false } = {}) {
  const siteScript = bundle(SITE_ENTRY, subs.filter((s) => !s[0].startsWith("cloud/lti/")));
  const ltiScript = bundle(LTI_ENTRY, subs.filter((s) => s[0].startsWith("cloud/lti/")), "cloudflare:workers");
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [
      { name: "site", modules: true, script: siteScript, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], routes: ["sagebrush.test/*"],
        bindings: { SESSION_KEY: "session-key", FILES_ORIGIN: "https://files.test", ADMIN_ACCOUNTS: `${ADMIN},${ADMIN2}`, ...(local ? { AUTH_PROVIDER: "local", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 1 << 20, max_file_bytes: 1 << 20 }) } : { AUTH_PROVIDER: "workos", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" }) },
        ...(bound ? { serviceBindings: { LTI_ADMIN: { name: "lti", entrypoint: "LtiAdmin" } } } : {}) },
      { name: "lti", modules: true, script: ltiScript, compatibilityDate: "2026-10-01", routes: ["lti.vmtest/*"], bindings: { ENV: "vm-test", LTI_ORIGIN: TOOL, MAPPING_BACKUP_KEY: "backup-test-key" },
        d1Databases: ["LTI_DB", "LTI_AUDIT", "LTI_CONTENT"], r2Buckets: ["LTI_BUNDLES"], durableObjects: objects, ...(ready ? { ratelimits: { LTI_PREAUTH: { namespace_id: "2101", simple: { limit: 100000, period: 60 } } } } : {}) },
    ],
  }));
  const db = await mf.getD1Database("SHARE_DB", "site");
  for (const { path: m } of shareMigrations()) for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  const lti = await mf.getD1Database("LTI_DB", "lti"), audit = await mf.getD1Database("LTI_AUDIT", "lti"), content = await mf.getD1Database("LTI_CONTENT", "lti");
  await migrateDir(lti, join(web, "cloud/lti/migrations"));
  await migrateDir(audit, join(web, "cloud/lti/migrations/audit"));
  await migrateDir(content, join(web, "cloud/lti/migrations/content"));
  return { mf, db, lti, audit };
}

// ---- helpers
let R;
const results = new Map();
const notes = [];
function c(id, cond, what) {
  if (!results.has(id)) results.set(id, true);
  if (!cond) { results.set(id, false); notes.push(`${id}: ${what}`); }
}
async function site(path, { method = "GET", cookie = "", headers = {}, body } = {}) {
  const r = await dispatch(R.mf, SITE + path, { method, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...headers }, body });
  return { status: r.status, headers: r.headers, text: await r.text() };
}
/** a session for `account`, made a validated WorkOS one (the deployment's real sign-in); `reauth`: re-authenticated now */
async function signIn(account, { real = true, reauth = true } = {}) {
  const r = await dispatch(R.mf, SITE + "/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: account }) });
  const token = r.headers.getSetCookie().find((x) => x.startsWith("__Host-sb_session=")).split(";")[0].split("=")[1];
  const hash = sha(token), t = Math.floor(Date.now() / 1000);
  if (real) await R.db.prepare("UPDATE sessions SET kind = 'workos', validated = ?2, abs_expires = ?3 WHERE token_hash = ?1").bind(hash, t, t + 30 * 86400).run();
  await R.db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(hash, reauth ? Date.now() : null).run();
  return { cookie: `__Host-sb_session=${token}`, hash, account };
}
/** a session of AUTH_PROVIDER "local" (a deployment's own password sign-in), made `ago` seconds ago, as that sign-in
 * writes it (web/cloud/portable/auth/store.ts: kind 'local', an idle limit, no reauth_ms) */
async function localSession(account, ago = 0) {
  const token = Buffer.from(randomUUID() + randomUUID()).toString("base64url").slice(0, 43), t = Math.floor(Date.now() / 1000), c0 = t - ago;
  await R.db.prepare("INSERT OR IGNORE INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(account, c0).run();
  await R.db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, idle_s, last_used) VALUES (?1, ?2, ?3, ?4, 'local', ?5, 86400, ?6)").bind(sha(token), account, c0, t + 86400, c0 + 30 * 86400, t).run();
  return { cookie: `__Host-sb_session=${token}`, hash: sha(token), account };
}
/** the tokens of `page`'s forms: { op: [token, ...] } */
async function tokens(u, page = "/admin/lti") {
  const r = await site(page, { cookie: u.cookie });
  const out = {};
  for (const m of r.text.matchAll(/<form method="post" action="\/admin\/lti\/([a-z-]+)"[^>]*>([\s\S]*?)<\/form>/g)) {
    const t = /name="form_token" value="([0-9a-f]{64})"/.exec(m[2])?.[1];
    if (t) (out[m[1]] ??= []).push(t);
  }
  return { status: r.status, text: r.text, out };
}
const SAME = { "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" };
const post = (u, op, fields, headers = SAME) => site(`/admin/lti/${op}`, { method: "POST", cookie: u.cookie, headers, body: new URLSearchParams(fields).toString() });
/** one operation from a fresh page: its token, then the POST */
async function act(u, op, fields, page = "/admin/lti") {
  const t = (await tokens(u, page)).out[op]?.[0];
  return post(u, op, { ...fields, form_token: t ?? "" });
}
const answer = (r) => {
  const m = /<pre>([\s\S]*)<\/pre>/.exec(r.text);
  try { return JSON.parse((m?.[1] ?? "null").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")); } catch { return null; }
};
const ltiAudit = async (action) => (await R.audit.prepare("SELECT actor_ref, owner_ref, rid FROM audit WHERE action = ?1 ORDER BY id DESC").bind(action).first()) ?? null;
const siteAudits = async () => Number((await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE view = 'lti'").first()).n);
const POLICY = (n) => JSON.stringify({ issuer: `https://lms.vmtest/${n}`, auth_endpoint: "https://lms.vmtest/auth", jwks_uri: "https://lms.vmtest/jwks", token_endpoint: "https://lms.vmtest/token", service_origins: ["https://lms.vmtest"], framing_origins: ["https://lms.vmtest"], token_deployment_claim: "none", services: { ags: false, nrps: false } });

// ---- the cases
async function cases() {
  let a = await signIn(ADMIN);
  // W1: who may
  {
    const r = await site("/admin/lti", { cookie: a.cookie });
    c("W1.admin", r.status === 200 && /<form method="post" action="\/admin\/lti\/codes"/.test(r.text), `a listed admin's fresh session: ${r.status}`);
    const n = await signIn(NOT_ADMIN);
    const rn = await site("/admin/lti", { cookie: n.cookie });
    const pn = await post(n, "codes", { owner_ref: "o", form_token: "0".repeat(64) });
    c("W1.not-admin", rn.status === 403 && pn.status === 403, `a non-admin: ${rn.status}, its POST ${pn.status}`);
    // (a stale non-admin too: the pages' own gate comes first, so that the attempt is recorded (one row an hour
    // for an account, so the one from above goes first); it says no more than opening /admin does)
    await R.db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(n.hash, Date.now() - 6 * 60_000).run();
    const denied = async () => Number((await R.db.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE admin_id = ?1 AND detail = 'not-admin'").bind(NOT_ADMIN).first()).n);
    await R.db.prepare("DELETE FROM admin_views WHERE admin_id = ?1 AND view = 'denied'").bind(NOT_ADMIN).run();
    const ps = await post(n, "codes", { owner_ref: "o", form_token: "0".repeat(64) });
    c("W1.not-admin", ps.status === 403 && /not an admin/.test(ps.text) && (await denied()) === 1, `a non-admin whose sign-in is 6 minutes old: ${ps.status}, recorded ${await denied()}`);
    const d = await signIn(ADMIN2, { real: false });
    const rd = await site("/admin/lti", { cookie: d.cookie });
    c("W1.dev-session", rd.status === 403, `DEV's test sign-in, of a listed account: ${rd.status}`);
    const old = await signIn(ADMIN2);
    await R.db.prepare("UPDATE sessions SET created = created - 13 * 3600 WHERE token_hash = ?1").bind(old.hash).run();
    const ro = await site("/admin/lti", { cookie: old.cookie });
    c("W1.old-session", ro.status === 302, `a session older than 12 h signs in again: ${ro.status}`);
    const rx = await site("/admin/lti");
    c("W1.no-session", rx.status === 302, `no session: ${rx.status}`);
  }
  // W3: a write's checks (each refused before the tool, and nothing issued)
  {
    const codesBefore = Number((await R.lti.prepare("SELECT COUNT(*) AS n FROM codes").first()).n);
    const f = { owner_ref: "ownerW3", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest" };
    const t1 = (await tokens(a)).out.codes[0];
    let r = await post(a, "codes", { ...f, form_token: t1 }, { ...SAME, "sec-fetch-site": "cross-site", origin: "https://evil.example" });
    c("W3.cross-site", r.status === 403, `a cross-site POST: ${r.status}`);
    const noReauth = await signIn(ADMIN, { reauth: false });
    const t2 = (await tokens(noReauth)).out.codes[0];
    r = await post(noReauth, "codes", { ...f, form_token: t2 });
    c("W3.reauth", r.status === 401 && /sign in again/.test(r.text), `no re-authentication within 5 minutes: ${r.status}`);
    const staleReauth = await signIn(ADMIN);
    await R.db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(staleReauth.hash, Date.now() - 6 * 60_000).run();
    const t2b = (await tokens(staleReauth)).out.codes[0];
    r = await post(staleReauth, "codes", { ...f, form_token: t2b });
    c("W3.reauth", r.status === 401 && /reauth=1/.test(r.text), `a re-authentication 6 minutes old: ${r.status}`);
    r = await post(a, "codes", { ...f });
    c("W3.no-token", r.status === 403, `no form token: ${r.status}`);
    // (a form that names another account than the session's: said as that, with no sign-in asked for)
    r = await post(a, "codes", { ...f }, { ...SAME, "x-sagebrush-account": "another" });
    c("W3.account", r.status === 409 && /another account/.test(r.text) && !/sign in again/.test(r.text), `another account named: ${r.status}`);
    const other = await signIn(ADMIN);
    const t3 = (await tokens(other)).out.codes[0];
    r = await post(a, "codes", { ...f, form_token: t3 });
    c("W3.other-session", r.status === 403, `another session's token: ${r.status}`);
    const t4 = (await tokens(a)).out.manual[0];
    r = await post(a, "codes", { ...f, form_token: t4 });
    c("W3.other-form", r.status === 403, `another form's token: ${r.status}`);
    const t5 = (await tokens(a)).out.codes[0];
    await R.db.prepare("UPDATE admin_form_tokens SET expires = 1 WHERE form_id = ?1").bind(sha(t5)).run();
    r = await post(a, "codes", { ...f, form_token: t5 });
    c("W3.expired", r.status === 403, `an expired token: ${r.status}`);
    // (the wrong content type: a same-origin write with a fresh token as text/plain or JSON, and the bundle form as
    // urlencoded, are 415, ask the tool nothing, and leave the token unspent)
    const tc = (await tokens(a)).out.codes;
    const tb = (await tokens(a)).out.bundle[0];
    const raw = (path, ctype, body) => site(path, { method: "POST", cookie: a.cookie, headers: { "sec-fetch-site": "same-origin", "content-type": ctype, "content-length": String(Buffer.byteLength(body)) }, body });
    const asText = await raw("/admin/lti/codes", "text/plain", new URLSearchParams({ ...f, form_token: tc[0] }).toString());
    const asJson = await raw("/admin/lti/codes", "application/json", JSON.stringify({ ...f, form_token: tc[0] }));
    const bundleUrl = await raw("/admin/lti/bundle", "application/x-www-form-urlencoded", new URLSearchParams({ owner_ref: "ownerW3", form_token: tb }).toString());
    const unspent = async (t) => !!(await R.db.prepare("SELECT 1 AS x FROM admin_form_tokens WHERE form_id = ?1").bind(sha(t)).first());
    c("W3.ctype", asText.status === 415 && asJson.status === 415 && bundleUrl.status === 415 && (await unspent(tc[0])) && (await unspent(tb)),
      `the wrong content type: text/plain ${asText.status}, JSON ${asJson.status}, the bundle form urlencoded ${bundleUrl.status}; tokens unspent ${await unspent(tc[0])} ${await unspent(tb)}`);
    const codesAfter = Number((await R.lti.prepare("SELECT COUNT(*) AS n FROM codes").first()).n);
    c("W3.nothing", codesAfter === codesBefore, `nothing issued by any refused write (${codesBefore} -> ${codesAfter})`);
    // (and a token used once is spent: the same form again is refused, the tool asked once)
    const t6 = (await tokens(a)).out.codes[0];
    const r1 = await post(a, "codes", { ...f, form_token: t6 }), r2 = await post(a, "codes", { ...f, form_token: t6 });
    const codesOnce = Number((await R.lti.prepare("SELECT COUNT(*) AS n FROM codes").first()).n);
    c("W3.reused", r1.status === 200 && r2.status === 403 && codesOnce === codesBefore + 1, `a token used twice: ${r1.status}, then ${r2.status}; codes ${codesBefore} -> ${codesOnce}`);
    c("W3.no-route", (await dispatch(R.mf, TOOL + "/lti/admin/codes", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status === 404, "the tool has no /lti/admin route");
  }
  // W4: each operation, its success and a refusal
  {
    const ok = (r) => r.status === 200;
    let r = await act(a, "codes", { owner_ref: "ownerA", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest" });
    c("W4.codes", ok(r) && /^[0-9a-f]{64}$/.test(answer(r)?.code ?? ""), `codes: ${r.status} ${r.text.slice(0, 200)}`);
    r = await act(a, "codes", { owner_ref: "ownerA", owner_kind: "license", preset: "nope", bootstrap_hosts: "lms.vmtest" });
    c("W4.codes", r.status === 400 && answer(r)?.error === "preset", `codes, a bad preset: ${r.status}`);
    r = await act(a, "manual", { owner_ref: "ownerA", owner_kind: "organization", client_id: "client-1", deployments: "dep-1\ndep-2", policy: POLICY("a") });
    const rid = answer(r)?.rid;
    c("W4.manual", ok(r) && /^[0-9a-f]{32}$/.test(rid ?? ""), `manual: ${r.status} ${r.text.slice(0, 200)}`);
    r = await act(a, "manual", { owner_ref: "ownerA", owner_kind: "organization", client_id: "client-2", deployments: "dep-1", policy: "{}" });
    c("W4.manual", r.status === 400, `manual, a bad policy: ${r.status}`);
    // W7.verbatim: every value reaches the tool as typed, never trimmed (the tool validates and stores it itself)
    r = await act(a, "manual", { owner_ref: "ownerV", owner_kind: "organization", client_id: " client v ", deployments: " dep-1 \n\tdep-2", policy: POLICY("v") });
    const ridV = answer(r)?.rid;
    const depsV = ridV ? (await R.lti.prepare("SELECT deployment_id FROM deployments WHERE rid = ?1 ORDER BY deployment_id").bind(ridV).all()).results.map((x) => x.deployment_id) : [];
    const clientV = ridV ? (await R.lti.prepare("SELECT client_id FROM registrations WHERE rid = ?1").bind(ridV).first())?.client_id : null;
    c("W7.verbatim", r.status === 200 && JSON.stringify(depsV) === JSON.stringify(["\tdep-2", " dep-1 "]) && clientV === " client v ", `deployments and client id stored verbatim: ${JSON.stringify({ status: r.status, depsV, clientV })}`);
    r = await act(a, "codes", { owner_ref: "ownerV", owner_kind: "license", preset: "moodle", bootstrap_hosts: " lms.vmtest" });
    c("W7.verbatim", r.status === 400 && ["bootstrap_hosts", "bad_url"].includes(answer(r)?.error), `a host with a space reaches the tool as typed, which refuses it: ${r.status}`);
    const regsPage = `/admin/lti/registrations?owner=ownerA`;
    let pg = await tokens(a, regsPage);
    c("W4.registrations", pg.status === 200 && pg.text.includes(rid) && /approved/.test(pg.text), `the owner's registrations: ${pg.status}`);
    // W7.policy-shown: the whole policy staff approve, next to its digest (every field, escaped)
    c("W7.policy-shown", ["auth_endpoint", "https://lms.vmtest/auth", "framing_origins", "jwks_uri", "token_deployment_claim"].every((x) => pg.text.includes(x)) && pg.text.includes("&quot;issuer&quot;"), "the registrations page shows the policy itself");
    // (and an audience on another origin than the token endpoint is flagged, not left inside the policy dump)
    r = await act(a, "manual", { owner_ref: "ownerW", owner_kind: "organization", client_id: "client-w", deployments: "dep-1", policy: JSON.stringify({ ...JSON.parse(POLICY("w")), token_aud: "https://other.vmtest/" }) });
    const wpg = await tokens(a, `/admin/lti/registrations?owner=ownerW`);
    c("W7.policy-shown", r.status === 200 && /Audience on another origin: https:\/\/other\.vmtest\//.test(wpg.text) && !/Audience on another origin/.test(pg.text), `an audience on another origin is flagged on the registrations page (${r.status})`);
    const none = await tokens(a, `/admin/lti/registrations?owner=nobody`);
    c("W4.registrations", none.status === 200 && /0 registration/.test(none.text), `another owner's: none (${none.status})`);
    // policy: a new version, pending again
    r = await post(a, "policy", { owner_ref: "ownerA", rid, policy: POLICY("b"), form_token: pg.out.policy[0] });
    const pv = answer(r);
    c("W4.policy", ok(r) && pv?.state === "pending" && pv.policy_version === 2, `policy: ${r.status} ${JSON.stringify(pv)}`);
    pg = await tokens(a, regsPage);
    // (and on the pending row, the one staff approve: the new version's whole policy, inside that row (up to its </tr>),
    // beside its approve forms; the policy shown parses back to exactly POLICY("b"), every field)
    const row = /<tr><td class="l">([0-9a-f]{32})<\/td>([\s\S]*?)<\/tr>/g, sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
    const mine = [...pg.text.matchAll(row)].find((m) => m[1] === rid)?.[2] ?? "";
    const shown = answer({ text: mine });
    c("W7.policy-shown", /<td class="l">pending<\/td>/.test(mine) && /action="\/admin\/lti\/staff-approve"/.test(mine) && /action="\/admin\/lti\/approve"/.test(mine)
      && JSON.stringify(sorted(shown)) === JSON.stringify(sorted(JSON.parse(POLICY("b")))),
      `the pending row shows the whole policy it asks staff to approve: ${JSON.stringify(shown)} in ${mine.slice(0, 300)}`);
    r = await post(a, "policy", { owner_ref: "ownerA", rid, policy: "{\"issuer\":1}", form_token: pg.out.policy[0] });
    c("W4.policy", r.status === 400, `policy, a bad one: ${r.status}`);
    // staff approval of the pending digest, then approval of that version
    pg = await tokens(a, regsPage);
    r = await post(a, "staff-approve", { rid, policy_digest: "0".repeat(64), form_token: pg.out["staff-approve"][0] });
    c("W4.staff-approve", r.status === 409, `staff-approve, another digest: ${r.status}`);
    pg = await tokens(a, regsPage);
    const st = (await R.lti.prepare("SELECT policy_version, policy_digest FROM registrations WHERE rid = ?1").bind(rid).first());
    r = await post(a, "staff-approve", { rid, policy_digest: st.policy_digest, form_token: pg.out["staff-approve"][0] });
    c("W4.staff-approve", ok(r), `staff-approve: ${r.status} ${r.text.slice(0, 200)}`);
    pg = await tokens(a, regsPage);
    r = await post(a, "approve", { owner_ref: "ownerA", rid, policy_version: "1", policy_digest: st.policy_digest, form_token: pg.out.approve[0] });
    c("W4.approve", r.status === 409, `approve, an old version: ${r.status}`);
    pg = await tokens(a, regsPage);
    r = await post(a, "approve", { owner_ref: "ownerA", rid, policy_version: String(st.policy_version), policy_digest: st.policy_digest, form_token: pg.out.approve[0] });
    c("W4.approve", ok(r) && answer(r)?.state === "approved", `approve: ${r.status} ${r.text.slice(0, 200)}`);
    // erase: a person with no handles here completes; another owner's registration is missing
    r = await act(a, "erase", { owner_ref: "ownerA", rid, sub: "person-1" });
    c("W4.erase", ok(r), `erase: ${r.status} ${r.text.slice(0, 200)}`);
    r = await act(a, "erase", { owner_ref: "ownerB", rid, sub: "person-1" });
    c("W4.erase", r.status === 404, `erase, another owner's registration: ${r.status}`);
    // the restore runbook: hold, a lost handle (as an older version's reconciliation left it) retired, release
    r = await act(a, "mapping-hold", { rid: "f".repeat(32) });
    c("W4.mapping-hold", r.status === 404, `mapping-hold, no such registration: ${r.status}`);
    r = await act(a, "mapping-hold", { rid });
    c("W4.mapping-hold", ok(r), `mapping-hold: ${r.status} ${r.text.slice(0, 200)}`);
    const handle = "ab".repeat(16);
    await dispatch(R.mf, TOOL + `/__test/reconcile?rid=${rid}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handles: [{ seq: 7, handle, kind: "person" }] }) });
    r = await act(a, "lost-handle", { rid, seq: "8", handle, kind: "person", decision: "retire" });
    c("W4.lost-handle", r.status === 409, `lost-handle, the wrong seq: ${r.status}`);
    r = await act(a, "lost-handle", { rid, seq: "7", handle, kind: "person", decision: "retire" });
    c("W4.lost-handle", ok(r), `lost-handle: ${r.status} ${r.text.slice(0, 200)}`);
    const reg = await (await dispatch(R.mf, TOOL + `/__test/reg?rid=${rid}`)).json().catch(() => null);
    const epoch = reg?.mapping?.epoch_id;
    r = await act(a, "mapping-release", { rid, epoch_id: "0".repeat(32), reported_seq: "7" });
    c("W4.mapping-release", r.status >= 400 && r.status < 500, `mapping-release, another epoch: ${r.status}`);
    r = await act(a, "mapping-release", { rid, epoch_id: epoch ?? "", reported_seq: "7" });
    c("W4.mapping-release", ok(r), `mapping-release (epoch ${epoch}): ${r.status} ${r.text.slice(0, 200)}`);
    // a bundle, then an assignment from it (the public catalog only with the staff confirmation)
    const bytes = Buffer.from("synthetic bundle " + randomUUID());
    const upload = async (owner) => {
      const t = (await tokens(a)).out.bundle[0];
      const fd = new FormData();
      fd.set("owner_ref", owner);
      fd.set("form_token", t);
      fd.set("file", new Blob([bytes]), "b.zip");
      const req = new Request(SITE + "/admin/lti/bundle", { method: "POST", body: fd });
      const body = Buffer.from(await req.arrayBuffer());
      return site("/admin/lti/bundle", { method: "POST", cookie: a.cookie, headers: { "sec-fetch-site": "same-origin", "content-type": req.headers.get("content-type"), "content-length": String(body.length) }, body });
    };
    for (let i = 0; i < 6; i++) {
      r = await upload("ownerA");
      if (r.status !== 429) break;
      await new Promise((res) => setTimeout(res, 1000));
    }
    c("W4.bundle", ok(r) && answer(r)?.sha256 === sha(bytes), `bundle: ${r.status} ${r.text.slice(0, 200)}`);
    r = await upload("not a ref!");
    c("W4.bundle", r.status === 400 && answer(r)?.error === "meta", `bundle, a bad owner: ${r.status}`);
    const asg = { owner_ref: "ownerA", title: "T1", runtime_policy: "browser", max_points: "10", bundle_sha: sha(bytes) };
    r = await act(a, "assignment", { ...asg, visibility: "public" });
    c("W4.assignment", r.status === 403 && answer(r)?.error === "staff_required", `assignment, public without the staff confirmation: ${r.status}`);
    // (the content gate paces its tickets: a 429 asks to come again, a fresh form each time)
    for (let i = 0; i < 6; i++) {
      r = await act(a, "assignment", { ...asg, visibility: "public", public_ok: "yes" });
      if (r.status !== 429) break;
      await new Promise((res) => setTimeout(res, 1000));
    }
    c("W4.assignment", ok(r) && answer(r)?.rev === 1, `assignment, public with it: ${r.status} ${r.text.slice(0, 200)}`);
    // W7.fraction: a number field is a JSON number, fractions too (max_points 7.5, as the tool's API takes it)
    for (let i = 0; i < 6; i++) {
      r = await act(a, "assignment", { ...asg, title: "T frac", max_points: "7.5", visibility: "institution" });
      if (r.status !== 429) break;
      await new Promise((res) => setTimeout(res, 1000));
    }
    const aidF = answer(r)?.aid;
    const mp = aidF ? (await (await R.mf.getD1Database("LTI_CONTENT", "lti")).prepare("SELECT max_points FROM assignments WHERE aid = ?1").bind(aidF).first())?.max_points : null;
    c("W7.fraction", r.status === 200 && mp === 7.5, `max_points 7.5: ${r.status}, stored ${mp}`);
    r = await act(a, "content-gate", { op: "nope" });
    c("W4.content-gate", r.status === 400, `content-gate, no such op: ${r.status}`);
    r = await act(a, "content-gate", { op: "status" });
    c("W4.content-gate", ok(r) && answer(r)?.recovery !== undefined, `content-gate status: ${r.status} ${r.text.slice(0, 200)}`);
    // revoke: only confirmed
    pg = await tokens(a, regsPage);
    r = await post(a, "revoke", { owner_ref: "ownerA", rid, form_token: pg.out.revoke[0] });
    c("W4.revoke", r.status === 400, `revoke, unconfirmed: ${r.status}`);
    pg = await tokens(a, regsPage);
    r = await post(a, "revoke", { owner_ref: "ownerA", rid, confirm: "yes", form_token: pg.out.revoke[0] });
    c("W4.revoke", ok(r) && answer(r)?.state === "revoked", `revoke: ${r.status}`);
  }
  // W5: the audit rows, both sides; the site's first (a failed write: the tool never asked)
  {
    const before = await siteAudits();
    const r = await act(a, "codes", { owner_ref: "ownerW5", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest" });
    const row = await R.db.prepare("SELECT admin_id, detail, factor_at, fresh_until FROM admin_views WHERE view = 'lti' ORDER BY id DESC").first();
    c("W5.site", r.status === 200 && (await siteAudits()) === before + 2 && row?.admin_id === ADMIN && /^op=codes&request=[0-9a-f]{32}$/.test(row?.detail ?? ""), `the site's rows (the page, the operation): ${JSON.stringify(row)}`);
    // (factor_at and fresh_until: NULL in every 'lti' row, the pages' as well as the operations')
    const rows = (await R.db.prepare("SELECT detail, factor_at, fresh_until FROM admin_views WHERE view = 'lti'").all()).results;
    const factored = rows.filter((x) => x.factor_at !== null || x.fresh_until !== null);
    c("W5.no-factor", rows.some((x) => /^op=(index|registrations)$/.test(x.detail)) && factored.length === 0, `the 'lti' rows with factor_at or fresh_until set: ${JSON.stringify(factored.slice(0, 5))}`);
    const l = await ltiAudit("code.issue");
    c("W5.tool", l?.actor_ref === ADMIN && l.owner_ref === "ownerW5", `the tool's row names the admin: ${JSON.stringify(l)}`);
    const er = await ltiAudit("person.erase");
    c("W5.tool", er?.actor_ref === ADMIN, `the tool's erase row names the admin: ${JSON.stringify(er)}`);
    // (admin_views unwritable: the operation is refused, nothing issued)
    const t = (await tokens(a)).out.codes[0];
    const n0 = Number((await R.lti.prepare("SELECT COUNT(*) AS n FROM codes").first()).n);
    await R.db.prepare("CREATE TRIGGER no_lti_audit BEFORE INSERT ON admin_views WHEN NEW.view = 'lti' BEGIN SELECT RAISE(ABORT, 'no'); END").run();
    const rf = await post(a, "codes", { owner_ref: "ownerW5", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest", form_token: t });
    await R.db.prepare("DROP TRIGGER no_lti_audit").run();
    const n1 = Number((await R.lti.prepare("SELECT COUNT(*) AS n FROM codes").first()).n);
    c("W5.audit-first", rf.status === 503 && n1 === n0, `the site's audit row can't be written: ${rf.status}, codes ${n0} -> ${n1}`);
  }
  // W8: the registry's limits (100 registrations, at most 20 pending): an owner's page at that size renders 20 x 4 + the
  // rest x 2 forms, and every one can act (its token kept)
  {
    const have = Number((await R.lti.prepare("SELECT COUNT(*) AS n FROM registrations").first()).n);
    for (let i = have; i < 100; i++) {
      const r = await act(a, "manual", { owner_ref: "ownerBig", owner_kind: "organization", client_id: `big-${i}`, deployments: "d", policy: POLICY(`big${i}`) });
      if (r.status !== 200) { c("W8.many", false, `filling the registry: ${r.status} ${r.text.slice(0, 200)}`); break; }
    }
    await R.lti.prepare("UPDATE registrations SET state = 'pending' WHERE rid IN (SELECT rid FROM registrations WHERE owner_ref = 'ownerBig' ORDER BY created LIMIT 20)").run();
    const counts = await R.lti.prepare("SELECT SUM(state = 'pending') AS p, SUM(state = 'approved') AS ap FROM registrations WHERE owner_ref = 'ownerBig'").first();
    const pg = await tokens(a, "/admin/lti/registrations?owner=ownerBig");
    const all = Object.values(pg.out).flat();
    const kept = Number((await R.db.prepare(`SELECT COUNT(*) AS n FROM admin_form_tokens WHERE form_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(all.map((t) => sha(t)))).first()).n);
    const want = counts.p * 4 + counts.ap * 2;
    // (and the page's first and last forms act: the site takes their tokens, whatever the tool then answers)
    const first = all[0], last = all.at(-1);
    const fop = Object.keys(pg.out).find((k) => pg.out[k].includes(first)), lop = Object.keys(pg.out).find((k) => pg.out[k].includes(last));
    const rf = await post(a, fop, { owner_ref: "ownerBig", rid: "0".repeat(32), policy_version: "1", policy_digest: "0".repeat(64), policy: POLICY("x"), form_token: first });
    const rl = await post(a, lop, { owner_ref: "ownerBig", rid: "0".repeat(32), policy_version: "1", policy_digest: "0".repeat(64), policy: POLICY("x"), confirm: "yes", form_token: last });
    c("W8.many", counts.p === 20 && all.length === want && want >= 200 && kept === all.length && !/no longer valid/.test(rf.text) && !/no longer valid/.test(rl.text),
      `at the registry's limits: ${JSON.stringify(counts)}, ${all.length} forms (want ${want}), ${kept} tokens kept; first ${rf.status}, last ${rl.status}`);
  }
  // W9: a tool that isn't ready (its bindings missing: every call 404): its 4xx passed through, on reads and writes
  {
    const subs = R.subs;
    await R.mf.dispose();
    R = await start(subs, { ready: false });
    R.subs = subs;
    const u = await signIn(ADMIN);
    const rr = await site("/admin/lti/registrations?owner=ownerA", { cookie: u.cookie });
    const rw = await act(u, "codes", { owner_ref: "o", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest" });
    c("W9.passthrough", rr.status === 404 && rw.status === 404, `an unready tool's 404: the read ${rr.status}, a write ${rw.status}`);
  }
  // W10: re-authentication's way back: WorkOS's /auth/login?reauth=1; with AUTH_PROVIDER "local", the deployment's own
  // sign-in page (/auth/login), whose fresh session is the re-authentication
  {
    const wk = await tokens(a = await signIn(ADMIN), "/admin/lti");
    c("W10.workos", /href="\/auth\/login\?reauth=1&amp;return=%2Fadmin%2Flti"/.test(wk.text), "WorkOS: the page links /auth/login?reauth=1");
    const subs = R.subs;
    await R.mf.dispose();
    R = await start(subs, { local: true });
    R.subs = subs;
    const fresh = await localSession(ADMIN, 30);
    const pg = await tokens(fresh, "/admin/lti");
    c("W10.local", pg.status === 200 && /href="\/auth\/login\?return=%2Fadmin%2Flti"/.test(pg.text) && !/reauth=1/.test(pg.text), `local: the page links local sign-in's /auth/login (${pg.status})`);
    const rf = await post(fresh, "codes", { owner_ref: "ownerL", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest", form_token: pg.out.codes?.[0] ?? "" });
    c("W10.local", rf.status === 200, `local: a session signed in 30 s ago writes (${rf.status} ${rf.text.slice(0, 160)})`);
    const old = await localSession(ADMIN, 6 * 60);
    const po = await tokens(old, "/admin/lti");
    const ro = await post(old, "codes", { owner_ref: "ownerL", owner_kind: "license", preset: "moodle", bootstrap_hosts: "lms.vmtest", form_token: po.out.codes?.[0] ?? "" });
    c("W10.local", ro.status === 401 && ro.text.includes("/auth/login?return=%2Fadmin%2Flti") && !ro.text.includes("reauth=1"), `local: one signed in 6 minutes ago is sent to local sign-in (${ro.status} ${ro.text.slice(0, 160)})`);
  }
  // W6: unbound, inert
  {
    const subs = R.subs;
    await R.mf.dispose();
    R = await start(subs, { bound: false });
    R.subs = subs;
    const u = await signIn(ADMIN);
    const p = await tokens(u);
    c("W6.unbound", p.status === 200 && /isn&#39;t bound|isn't bound/.test(p.text) && Object.keys(p.out).length === 0, `unbound: the page says so and offers no form (${p.status})`);
    const r = await post(u, "codes", { owner_ref: "o", form_token: "0".repeat(64) });
    c("W6.unbound", r.status === 403 || r.status === 404, `unbound: a POST acts nowhere (${r.status})`);
  }
}

// ---- the controls: [name, substitutions ([file under web/, find, replace]...), the closed set of cases that fail]
const L = "cloud/site/src/admin/lti.ts", S = "cloud/site/src/admin/server.ts", Q = "cloud/site/src/admin/queries.ts";
const CONTROLS = [
  ["K1", [[L, '  if (!g.sameOrigin) return g.refuse(403, "only from this page");\n', ""]], ["W3.cross-site", "W3.nothing", "W3.reused"]],
  // (the PR 3 Codex round's: the values trimmed again; numbers integer-only again; the policy not shown; the token cap
  // back at 200; reads that answer 200 around the tool's error; local sessions' re-authentication read from reauth_ms)
  ["K13", [[L, '.split(/\\r?\\n/).filter((s) => s !== "");', '.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);']], ["W7.verbatim"]],
  ["K14", [[L, "/^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/", "/^-?[0-9]{1,15}$/"]], ["W7.fraction"]],
  ["K15", [[L, "${esc(r.policy_digest)}${policy}", "${esc(r.policy_digest)}"]], ["W7.policy-shown"]],
  // (#5636: the policy hidden only on a pending row, the one staff approve)
  ["K19", [[L, "${esc(r.policy_digest)}${policy}", "${esc(r.policy_digest)}${r.state === \"pending\" ? \"\" : policy}"]], ["W7.policy-shown"]],
  // (#10014's review: a field left out of the policy shown; the policy moved out of its row, after the </tr>)
  ["K20", [[L, "esc(JSON.stringify(r.policy ?? null, null, 2))", "esc(JSON.stringify(r.policy ?? null, (k, v) => (k === \"token_endpoint\" ? undefined : v), 2))"]], ["W7.policy-shown"]],
  ["K21", [[L, "${esc(r.policy_digest)}${policy}", "${esc(r.policy_digest)}"], [L, "</td></tr>`);", "</td></tr>${policy}`);"]], ["W7.policy-shown"]],
  ["K16", [[L, "export const FORM_TOKENS_MAX = 1000;", "export const FORM_TOKENS_MAX = 200;"]], ["W8.many"]],
  ["K17", [[L, "a.status >= 500 ? 502 : a.status >= 400 ? a.status : 502, req.method", "200, req.method"]], ["W9.passthrough"]],
  ["K18", [[L, 'who.kind === "local" ? { reauthMs: who.created * 1000, freshUntil: who.created * 1000 + FRESH_DEFAULT_MS } : who', "who"]], ["W10.local"]],
  ["K12", [[L, '  if (bundle ? ctype !== "multipart/form-data" : ctype !== "application/x-www-form-urlencoded") return g.refuse(415, "unsupported form");\n', ""]], ["W3.ctype"]],
  ["K2", [[L, "requireFresh(req, url.pathname, {", 'requireFresh({ method: "GET", headers: req.headers }, url.pathname, {']], ["W3.reauth", "W3.account", "W3.nothing", "W3.reused", "W10.local"]],
  ["K2b", [[L, "  if (stale) return", "  if (false) return"]], ["W3.reauth", "W3.nothing", "W3.reused", "W10.local"]],
  ["K2c", [[L, "  if (stale?.status === 409) return", "  if (false) return"]], ["W3.account"]],
  ["K3", [[Q, " AND session = ?3 AND form = ?4", " AND ?3 IS NOT NULL AND form = ?4"]], ["W3.other-session", "W3.nothing", "W3.reused"]],
  ["K4", [[Q, " AND form = ?4 AND expires >= ?5", " AND ?4 IS NOT NULL AND expires >= ?5"]], ["W3.other-form", "W3.nothing", "W3.reused"]],
  ["K5", [[Q, " AND expires >= ?5 RETURNING form_id", " AND ?5 IS NOT NULL RETURNING form_id"]], ["W3.expired", "W3.nothing", "W3.reused"]],
  ["K6", [[Q, "FT_TAKE: `DELETE FROM admin_form_tokens WHERE", "FT_TAKE: `SELECT form_id FROM admin_form_tokens WHERE"], [Q, " AND expires >= ?5 RETURNING form_id`", " AND expires >= ?5`"]], ["W3.reused"]],
  ["K7", [[L, '  if (!(await audit(`op=${op}&request=${request_id}${rid}`))) return g.refuse(503, "the operation couldn\'t be recorded, so nothing was done");\n', ""]], ["W5.site", "W5.audit-first"]],
  ["K8", [[S, "who.kind !== adminKind(env) || ", ""]], ["W1.dev-session"]],
  ["K9", [[L, "  if (!taken) return g.refuse(403, \"this form is no longer valid: open the page again\");\n", ""]], ["W3.no-token", "W3.other-session", "W3.other-form", "W3.expired", "W3.reused", "W3.nothing"]],
  ["K10", [[L, "body: (f, a) => ({ owner_ref: f.owner_ref, owner_kind: f.owner_kind, preset: f.preset, bootstrap_hosts: lines(f.bootstrap_hosts), ...opt(\"expected_issuer\", f.expected_issuer), actor_ref: a })", "body: (f, a) => ({ owner_ref: f.owner_ref, owner_kind: f.owner_kind, preset: f.preset, bootstrap_hosts: lines(f.bootstrap_hosts), ...opt(\"expected_issuer\", f.expected_issuer), actor_ref: \"someone\" })"]], ["W5.tool"]],
  // (factor_at or fresh_until set on the pages' rows only, or on the operations' rows only)
  ["K19", [[L, '"lti", null, detail, null, null)', '"lti", null, detail, /^op=(index|registrations)$/.test(detail) ? 0 : null, null)']], ["W5.no-factor"]],
  ["K20", [[L, '"lti", null, detail, null, null)', '"lti", null, detail, null, /^op=(index|registrations)$/.test(detail) ? null : 0)']], ["W5.no-factor"]],
  ["K11", [[L, " : a.status >= 500 ? 502 : a.status", " : a.status >= 500 ? 502 : 200"]], ["W4.codes", "W4.bundle", "W4.manual", "W4.policy", "W4.staff-approve", "W4.approve", "W4.erase", "W4.mapping-hold", "W4.lost-handle", "W4.mapping-release", "W4.assignment", "W4.content-gate", "W7.verbatim", "W9.passthrough"]],
];

async function runWith(subs) {
  R = await start(subs);
  R.subs = subs;
  results.clear();
  notes.length = 0;
  try { await cases(); } catch (e) { c("threw", false, String(e?.stack ?? e).slice(0, 600)); }
  await R.mf.dispose();
  return [...results].filter(([, v]) => !v).map(([k]) => k).sort();
}
let bad = 0;
const base = await runWith([]);
console.log(`${base.length ? "FAIL" : "ok  "} the cases: ${results.size}${base.length ? "; failed: " + base.join(", ") : ""}`);
if (base.length) for (const n of notes) console.log("  " + n.slice(0, 400));
bad += base.length;
const which = process.env.LTI_ADMIN_CONTROL;
if (which !== "none" && !base.length) {
  for (const [name, subs, want] of CONTROLS) {
    if (which && which !== name) continue;
    let f;
    try { f = await runWith(subs); } catch (e) { console.log(`FAIL ${name}: ${String(e.message).slice(0, 300)}`); bad++; continue; }
    const w = [...want].sort();
    const same = f.join() === w.join();
    if (!same && process.env.SHOW_FAILS) for (const n of notes) console.log("  " + n.slice(0, 300));
    console.log(`${same ? "ok  " : "FAIL"} ${name}: ${same ? "exactly its set" : "NOT its set"}: failed {${f.join(", ")}}, wanted {${w.join(", ")}}`);
    if (!same) bad++;
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `${bad} problems` : "every case passed and every control failed exactly its set");
process.exit(bad ? 1 : 0);
