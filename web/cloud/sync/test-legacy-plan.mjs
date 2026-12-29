// ci: web-sync.10 order=55
// A stored plan from a source that no longer exists (Codex #5161 r1, item 2): limits_source "cocalc", as CoCalc's limits
// fetch and plan notice stored it, or none at all, with the read-only clock its lapse started.  The current plan source
// decides, never that old plan's word (account.ts dropLegacyPlan):
//   - DEV (SHARE_DEV 1, WorkOS sign-in): an allowlisted account whose stored plan is an expired 512 MiB one, read-only,
//     its deadline ahead: enable answers active, status says DEV's fixed 1 GiB, the deadline is cleared, and the
//     retention step at the old deadline purges nothing; an account no request reaches is renewed by the retention step
//     itself;
//   - production's interim lists (no SHARE_DEV): such an account whose verified address is on SYNC_EMAILS is renewed at
//     the retention step, as an email plan is; the control, one whose address is no longer listed, is purged there (where SYNC_LAPSED_DELETES is "1");
//   - and without that switch, exactly "1", no clock deletes anything: an account long past its deadline keeps its data,
//     read-only, its alarm doesn't run again and again, and a plan with sync again brings it back.
// Each run checks first that the old state is in place (the controls of the setup).
//   node web/cloud/sync/test-legacy-plan.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};
const O = "https://legacy.test";
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const j = (x) => JSON.stringify(x).slice(0, 300);
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const WORKOS = { AUTH_PROVIDER: "workos", AUTH_ENV: "test", AUTH_ORIGIN: O, WORKOS_CLIENT_ID: "client_01TEST", WORKOS_ISSUER: "https://auth.example.test", WORKOS_API_KEY: "sk_test_x", REFRESH_KEYS: "v1:" + Buffer.alloc(32, 7).toString("base64") };
const base = { ...WORKOS, SYNC_TEST_PIN_MS: "1000", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SESSION_KEY: "session-key" };
const worker = (name, bindings) => new Miniflare(convertV4MiniflareOptions({ workers: [{
  modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], name, bindings,
  durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
  routes: ["legacy.test/*"],
  ratelimits: { SYNC_PREAUTH: { namespace_id: "1041", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81041", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91041", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "1042", simple: { limit: 100000, period: 60 } } },
}] }));
const migrate = async (db) => {
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
};
const DAY = 86_400_000;
// (the old state: an expired membership's 512 MiB plan without sync, from CoCalc, read-only since 10 days, its deadline 5
// days ahead; `source` null: no limits_source row at all)
const legacy = (source) => ({
  limits: JSON.stringify({ tier: "Member", storage_bytes: 512 << 20, max_file_bytes: 50_000, sync: { enabled: false, version_bytes: 1000, read_bytes_per_day: 1 << 20, retention_days: 15 } }),
  limits_source: source, limits_fetched: Date.now(), state: "readonly", readonly_since: Date.now() - 10 * DAY, readonly_received: Date.now() - 10 * DAY, purge_after: Date.now() + 5 * DAY,
});

async function run(name, bindings, body) {
  const mf = worker(name, bindings);
  try {
    const db = await mf.getD1Database("SHARE_DB", name);
    await migrate(db);
    const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", name);
    const acct = (id) => ns.get(ns.idFromName("acct:" + hashOf(id)));
    const at = (session, path, init = {}) => dispatch(mf, O + path, { redirect: "manual", ...init, headers: { cookie: session, origin: O, ...(init.headers ?? {}) } });
    const enable = async (s) => { const r = await at(s, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
    const status = async (s) => (await at(s, "/api/sync/v1/status")).json();
    await body({ db, acct, at, enable, status });
  } finally {
    await mf.dispose();
  }
}

// ---- DEV: SHARE_DEV 1, WorkOS sign-in (DEV's own sign-in for the test), no plan seam: DEV's fixed plan is the source
const X = "1e9a1e9a-0001-4e9a-8e9a-1e9a1e9a0001", Y = "1e9a1e9a-0002-4e9a-8e9a-1e9a1e9a0002";
await run("dev", { ...base, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: `${X},${Y}` }, async ({ acct, at, enable, status }) => {
  const signIn = async (account_id) => {
    const r = await at("", "/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  };
  const sx = await signIn(X), sy = await signIn(Y);
  for (const s of [sx, sy]) ok((await enable(s)).body.state === "active", "(DEV: sync on, under DEV's fixed plan)");
  // X: the old state, then a request
  const oldX = legacy("cocalc");
  const mx = await acct(X).testPlanMeta({ set: oldX });
  ok(mx?.state === "readonly" && mx.limits_source === "cocalc" && JSON.parse(mx.limits).storage_bytes === 512 << 20 && Number(mx.purge_after) === oldX.purge_after, "DEV, control: X holds the old state: read-only, a 512 MiB plan from 'cocalc', its deadline ahead: " + j(mx));
  const e = await enable(sx);
  ok(e.status === 200 && e.body.state === "active", `DEV: enable before the old deadline: active, not read-only (${e.status} ${j(e.body)})`);
  const st = await status(sx);
  ok(st.available === true && st.state === "active" && st.limit_bytes === 1 << 30, "DEV: status says DEV's fixed plan, 1 GiB, not the old 512 MiB: " + j(st));
  const mx2 = await acct(X).testPlanMeta();
  ok(mx2.purge_after === null && mx2.readonly_since === null && mx2.limits_source === "plan" && JSON.parse(mx2.limits).storage_bytes === 1 << 30, "DEV: the deadline is cleared, and the stored plan is DEV's: " + j(mx2));
  const rx = await acct(X).retainAt({ at: oldX.purge_after + 2 * 3_600_000 });
  ok(rx !== "purge" && (await acct(X).testPlanMeta()).state === "active", `DEV: the retention step at the old deadline purges nothing (${rx})`);
  // Y: the old state with no limits_source at all, and no request: the retention step itself renews it
  const oldY = { ...legacy(null) };
  const my = await acct(Y).testPlanMeta({ set: oldY });
  ok(my?.state === "readonly" && my.limits_source === null && my.purge_after !== null, "DEV, control: Y holds the old state, with no limits_source: " + j(my));
  const ry = await acct(Y).retainAt({ at: oldY.purge_after + 2 * 3_600_000 });
  const my2 = await acct(Y).testPlanMeta();
  ok(ry === "renewed" && my2.state === "active" && my2.purge_after === null && JSON.parse(my2.limits).storage_bytes === 1 << 30, `DEV: no request before the old deadline: the retention step renews it under DEV's plan, no purge (${ry}): ` + j(my2));
});

/** A WorkOS session of an account made at `t`, whose verified address is `email`. */
const listedSession = (db, t) => async (id, email) => {
  const token = randomBytes(32).toString("base64url"), iid = "ident-" + id;
  await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(id, t).run();
  await db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at, email_obs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?5, 1)").bind(iid, WORKOS.WORKOS_ISSUER, "user_" + id, id, t, email).run();
  await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, identity_id, provider_sid, abs_expires, validated) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?6, ?4, ?3)").bind(sha(token), id, t, t + 3000, iid, "session_" + id.slice(0, 8)).run();
  return "__Host-sb_session=" + token;
};

// ---- production's interim lists: no SHARE_DEV, WorkOS sessions, SYNC_EMAILS
const Z = "1e9a1e9a-0003-4e9a-8e9a-1e9a1e9a0003", W = "1e9a1e9a-0004-4e9a-8e9a-1e9a1e9a0004";
await run("interim", { ...base, SYNC_LAPSED_DELETES: "1", SYNC_ACCOUNTS: `${Z},${W}`, SYNC_EMAILS: "z@example.test,w@example.test" }, async ({ db, acct, enable }) => {
  const t = Math.floor(Date.now() / 1000);
  const session = listedSession(db, t);
  const sz = await session(Z, "z@example.test"), sw = await session(W, "w@example.test");
  for (const s of [sz, sw]) ok((await enable(s)).body.state === "active", "(interim: sync on, under the list's plan)");
  // (W's address leaves the list: the control)
  await db.prepare("UPDATE identities SET email = 'gone@example.test' WHERE account_id = ?1").bind(W).run();
  const old = legacy("cocalc");
  for (const id of [Z, W]) {
    const m = await acct(id).testPlanMeta({ set: old });
    ok(m?.state === "readonly" && m.limits_source === "cocalc", `interim, control: ${id === Z ? "Z" : "W"} holds the old state: ` + j(m));
  }
  const rz = await acct(Z).retainAt({ at: old.purge_after + 2 * 3_600_000 });
  const mz = await acct(Z).testPlanMeta();
  ok(rz === "renewed" && mz.state === "active" && mz.limits_source === "email" && mz.purge_after === null, `interim: listed (a verified address on SYNC_EMAILS), it renews at the old deadline as an email plan does, no purge (${rz}): ` + j(mz));
  const rw = await acct(W).retainAt({ at: old.purge_after + 2 * 3_600_000 });
  ok(rw === "purge", `interim, control: its address no longer listed, it lapses as an email plan does, and is purged at the deadline (${rw})`);
});

// ---- no clock deletes anything unless SYNC_LAPSED_DELETES is exactly "1" (production's shape, as above; its settings have
// "0": site/test-no-test-accounts-in-prod.mjs).  Each account's plan ended long ago: its deadline passed 40 days ago
const V = "1e9a1e9a-0005-4e9a-8e9a-1e9a1e9a0005";
for (const v of [undefined, "0", "", "true", "yes", "1 ", "1"]) {
  const deletes = v === "1", what = `SYNC_LAPSED_DELETES ${v === undefined ? "unset" : j(v)}`;
  await run("clock", { ...base, ...(v === undefined ? {} : { SYNC_LAPSED_DELETES: v }), SYNC_ACCOUNTS: V, SYNC_EMAILS: "v@example.test" }, async ({ db, acct, at, enable, status }) => {
    const sv = await listedSession(db, Math.floor(Date.now() / 1000))(V, "v@example.test");
    ok((await enable(sv)).body.state === "active", `(${what}: sync on)`);
    await db.prepare("UPDATE identities SET email = 'gone@example.test' WHERE account_id = ?1").bind(V).run();
    const past = { ...legacy("email"), readonly_since: Date.now() - 130 * DAY, readonly_received: Date.now() - 130 * DAY, purge_after: Date.now() - 40 * DAY };
    await acct(V).testPlanMeta({ set: past });
    const row = async () => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(V)).first())?.state;
    const before = (await acct(V).testWake({ alarmIn: null, wake: 1 })).alarms;
    // (the alarm itself, as it would run today)
    const gone = await (async () => { for (const t = Date.now(); Date.now() - t < (deletes ? 15_000 : 2500); await new Promise((r) => setTimeout(r, 100))) if ((await acct(V).lifecycle()).state !== "readonly") return true; return false; })();
    if (deletes) return ok(gone && (await row()) !== "active", `${what}, control: the alarm past the deadline deletes the data (${await row()})`);
    const runs = (await acct(V).testWake({ alarmIn: 3_600_000, wake: 3_600_000 })).alarms - before;
    ok(!gone && (await row()) === "active" && runs >= 1 && runs <= 3, `${what}: 40 days past the deadline, the alarm ran and deleted nothing, and doesn't run again and again (${runs} runs, ${await row()})`);
    const far = await acct(V).retainAt({ at: Date.now() + 1000 * DAY });
    const m = await acct(V).testPlanMeta(), st = await status(sv);
    ok(far !== "purge" && m.state === "readonly" && Number(m.purge_after) === past.purge_after && st.state === "readonly", `${what}: nor 1000 days on; the account is read-only and its clock still says when it ran out (${far}, ${st.state}): ` + j(m));
    // (a plan with sync again, long after the deadline: nothing was deleted, so it takes writes again)
    await db.prepare("UPDATE identities SET email = 'v@example.test' WHERE account_id = ?1").bind(V).run();
    await acct(V).testPlanMeta({ set: { limits_fetched: 0 } });
    const back = await enable(sv), m2 = await acct(V).testPlanMeta();
    ok(back.body.state === "active" && m2.state === "active" && m2.purge_after === null, `${what}: renewed after the deadline, it is active again (${back.status} ${back.body.state}): ` + j(m2));
    // (as the version before this one left it: the plan came back after the deadline and was stored, and the account was still
    // read-only when this version arrived.  The same plan then, so nothing of it is new)
    await acct(V).testPlanMeta({ set: { ...past, limits: m2.limits, limits_source: "email", limits_fetched: 0 } });
    const held = await acct(V).testPlanMeta(), bytes = randomBytes(300);
    const put = async () => (await at(sv, `/api/sync/v1/blob/${sha(bytes)}`, { method: "PUT", headers: { "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes), "x-sb-size": String(bytes.length) }, body: bytes })).status;
    const taken = await put(), now = await status(sv), m3 = await acct(V).testPlanMeta();
    ok(held.state === "readonly" && taken === 201 && now.state === "active" && m3.state === "active" && m3.purge_after === null, `${what}: the same plan stored while still read-only: an upload is taken, and it is active (${taken}, ${now.state}): ` + j(m3));
  });
}

console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
