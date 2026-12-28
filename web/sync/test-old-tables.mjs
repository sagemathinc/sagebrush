// ci: web-sync.2 order=76 solo
// The sync server's account object: an alarm already due is never postponed, and the tables agents' old access left in an
// account rest unused until its synced data is deleted.  In Miniflare with real Durable Objects (SQLite).
//
//   node web/sync/test-old-tables.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dispatch } from "../miniflare-dispatch.mjs";

const J = JSON.stringify;
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what);
  if (!cond) failures++;
}
async function section(name, fn, ms = 120_000) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`didn't finish within ${ms / 1000} s`)), ms)))]);
  } catch (e) {
    ok(false, `${name}: ${e?.stack ?? e}`);
  } finally {
    clearTimeout(timer);
  }
}

const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const WK = "5ea1ed00-0008-4e2e-8e2e-e2e2e2e2e208";
const SITE = "https://sagebrush.test";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key" };
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const cocalc = async () => Response.json(plan);
const objects = { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } };
const ratelimits = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    { ...base, name: "on", bindings: { ...shareBindings, SYNC_ACCOUNTS: WK, SYNC_E2E: "1", SYNC_TIERED: "1", SYNC_TEST_PIN_MS: "1000" }, durableObjects: objects, routes: ["sagebrush.test/*"], outboundService: cocalc, ratelimits: ratelimits("4101") },
  ],
}));
const db = await mf.getD1Database("SHARE_DB", "on");
{
  const mig = join(here, "../share/migrations");
  for (const m of readdirSync(mig).filter((f) => f.endsWith(".sql")).sort())
    for (const s of readFileSync(join(mig, m), "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}
const at = (origin, path, init = {}) => dispatch(mf, origin + path, { redirect: "manual", ...init });
async function signIn(id, origin = SITE) {
  const r = await at(origin, "/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
}
const hdr = (s, id, origin, extra = {}) => ({ cookie: s, origin, "x-sync-account": hashOf(id), ...extra });
const post = (s, id, path, body, origin = SITE, extra = {}) => at(origin, path, { method: "POST", headers: { ...hdr(s, id, origin, extra), "content-type": "application/json" }, body: JSON.stringify(body) });
async function enabled(id, origin = SITE) {
  const s = await signIn(id, origin);
  const e = await at(origin, "/api/sync/v1/enable", { method: "POST", headers: { cookie: s, origin, "content-type": "application/json" }, body: "{}" });
  ok(e.status === 200, `enable ${id.slice(-2)} on ${origin}: ${e.status}`);
  return s;
}
const objectOf = async (id) => {
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "on");
  return ns.get(ns.idFromName("acct:" + hashOf(id)));
};
async function until(f, ms = 15_000) {
  for (const t = Date.now(); Date.now() - t < ms; ) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

await section("without SYNC_LAPSED_DELETES no clock deletes an account's data after its plan ends", async () => {
  await enabled(WK);
  const o = await objectOf(WK), t = Date.now(), lapsed = { ...plan, sync: { ...plan.sync, enabled: false, retention_days: 1 } };
  // (a day is a second in tests: the deadline passes, and the alarm with it)
  const a = await o.planAt({ limits: lapsed, issued: t, now: t });
  await o.testWake({ alarmIn: null, wake: 1500 });
  await new Promise((r) => setTimeout(r, 3000));
  const far = await o.retainAt({ at: t + 1e9 });
  ok(a.state === "readonly" && a.purge_after > t && far !== "purge" && (await o.lifecycle()).state === "readonly", `past the deadline: read-only, nothing deleted (${far})`);
  const b = await o.planAt({ limits: plan, issued: t + 1, now: t + 1e9 });
  ok(b.state === "active" && b.purge_after === null, "a plan with sync again, long after the deadline: active again: " + J(b));
});

await section("an alarm already due is never postponed by a later wake", async () => {
  await enabled(WK);
  const wake = async (v) => (await objectOf(WK)).testWake(v);
  const DAY = 86_400_000, NINETY = 90 * DAY;
  // (the alarm handler can't run inside the one call, so each row sees wakeBy's own decision)
  const late = await wake({ alarmIn: -5_000, wake: NINETY });
  ok(late.alarm !== null && late.alarm <= 1_000, "overdue (5 s past, not yet run), then a wake 90 days out: it stays due, not 90 days out: " + late.alarm);
  const exact = await wake({ alarmIn: 0, wake: NINETY });
  ok(exact.alarm !== null && exact.alarm <= 1_000, "exactly due, then a wake 90 days out: it stays due: " + exact.alarm);
  const soon = await wake({ alarmIn: -5_000, wake: 1 });
  ok(soon.alarm !== null && soon.alarm <= 1_000, "overdue, then a wake at once: due: " + soon.alarm);
  const keep = await wake({ alarmIn: 3_600_000, wake: NINETY });
  ok(keep.alarm === 3_600_000, "an alarm an hour out, then a wake 90 days out: the hour is kept: " + keep.alarm);
  const earlier = await wake({ alarmIn: 3_600_000, wake: 60_000 });
  ok(earlier.alarm === 60_000, "an alarm an hour out, then a wake in a minute: the minute: " + earlier.alarm);
  const none = await wake({ alarmIn: null, wake: 60_000 });
  ok(none.alarm === 60_000, "no alarm, then a wake in a minute: the minute: " + none.alarm);
});

// (agents' access through the site is gone: what it stored in an account stays, unused, until that account's data is deleted)
await section("an account with the agents' old tables, its index still building: the alarm does its other work and rests; deleting the synced data drops them", async () => {
  const s = await enabled(WK);
  const DAY = 86_400_000, now = Date.now(), o = await objectOf(WK), before = (await o.testOldAgents({})).alarms;
  await o.testOldAgents({ plant: { logged: [now - 8 * DAY, now - 9 * DAY, now - 6 * DAY] } });
  let r = null;
  ok(await until(async () => (r = await o.testOldAgents({})).alarms > before && r.alarm !== null && r.alarm > now + DAY / 2, 10_000), "the alarm runs through, and its next time is the log's (a day out), not at once: " + J(r));
  const ran = r.alarms;
  await new Promise((f) => setTimeout(f, 1_000));
  r = await o.testOldAgents({});
  ok(r.alarms === ran, "and it doesn't run again and again for the index: " + J({ ran, now: r.alarms }));
  ok(J(r.rows) === J({ grants: 60, access_log: 1, ix_entries: 1, ix_cursors: 1 }) && r.state === "building", "the old rows stay as they were; only the log's past 7 days are gone: " + J(r));
  for (const [m, path] of [["GET", "/api/sync/v1/grants"], ["POST", "/api/sync/v1/index/rebuild"]])
    ok((await at(SITE, path, { method: m, headers: { ...hdr(s, WK, SITE), "content-type": "application/json" }, ...(m === "POST" ? { body: "{}" } : {}) })).status === 404, "no such route: " + path);
  // (no handler of the server takes the agents' own address: the test's entry answers it, after all of them)
  const none = await at(SITE, "/api/agent/v1/stat", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  ok(none.status === 404 && (await none.text()) === "not the API", "nothing answers at /api/agent/v1: " + none.status);
  const { generation } = await (await at(SITE, "/api/sync/v1/status", { headers: hdr(s, WK, SITE) })).json();
  ok((await post(s, WK, "/api/sync/v1/delete", { confirm: "delete", generation })).status === 202, "the person deletes their synced data");
  ok(await until(async () => (r = await (await objectOf(WK)).testOldAgents({})) && J(r.rows) === "{}" && r.state === null, 15_000), "the old tables are gone with it: " + J(r));
});

await mf.dispose();
console.log(failures ? `\n${failures} of ${count} FAILED` : `\nall ${count} passed`);
process.exit(failures ? 1 : 0);
