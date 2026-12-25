// ci: web-sync.10 order=50
// DEV's fixed test plan once its guard is gone (CORR-CLOUD26-1): a synthetic account that turned sync on with
// SHARE_DEV 1 and the fixed plan, then the same storage under a deploy whose bindings no longer give it that plan.
// Three runs of one Worker on one persisted storage (Durable Objects, D1, R2), as three deploys would be.  Plans other
// than the fixed one come from the test entry's plan seam (share/test-plans.ts): the test_plans table, made in run 1
// and empty there, so the seam answers "no plan" for every account until run 3 writes one:
//   1. SHARE_DEV 1, G1 and G2 in SYNC_TEST_ACCOUNTS: both turn sync on with the fixed plan (a 60,000-byte file
//      uploads: the fixed plan's max_file_bytes; the plan seam has no plan for either);
//   2. no SHARE_DEV, G1 still in the test list: DEV's sign-in isn't a session there, nor an old 'legacy' row; with a
//      session that deploy accepts (AUTH_PROVIDER "local", the same row made a 'local' one), the test list admits
//      nobody without SHARE_DEV 1 (allowed(), a reviewer's PROD sync r1 ruling), so G1 is off the allowlist before any
//      plan is read: the stored fixed plan never used, status not allowlisted, enable and an upload 403; and the same
//      after the cache's time would have passed;
//   3. SHARE_DEV 1, G2 in both lists (a real account now, decision A: the plan source's plan): while the seam has no
//      plan for it, it has none (status unavailable, enable busy, an upload busy: the fixed plan is no fallback); with a
//      plan written, that plan replaces the fixed one (enable 200, status active, 60,000 bytes refused 413 by its
//      max_file_bytes, a small file uploads).
// And a claim release D1 missed, across the guard's loss (CORR-CLOUD26-2): G3 under the fixed plan gives its claim back
// with D1 failing (claim_dirty); then, the guard gone (no plan), the alarm still writes that release, with D1's
// sync_accounts away (a D1-only run between, as an outage) on the same backoff as ever, never at once again and again;
// and with it back, the write lands, dirty cleared, D1's claim the object's.
//   node web/cloud/sync/test-sync-guard.mjs
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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
const G1 = "6d6d6d6d-0011-4d6d-8d6d-6d6d6d6d6d11", G2 = "6d6d6d6d-0012-4d6d-8d6d-6d6d6d6d6d12";
const O = "https://guard.test";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const G3 = "6d6d6d6d-0013-4d6d-8d6d-6d6d6d6d6d13";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
// (SYNC_TEST_PIN_MS: the test entry's seams on, so the alarm gives back a claim's slack in 300 ms, not a minute)
const shareBindings = { SYNC_TEST_PIN_MS: "1000", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" };
const dir = mkdtempSync(join(tmpdir(), "sync-guard-"));
const worker = (bindings) =>
  new Miniflare(convertV4MiniflareOptions({
    // (one storage for all three runs: Durable Objects, D1 and R2 kept in this directory, as a deploy keeps them)
    resourcePersistencePath: dir,
    workers: [{
      modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
      name: "guard",
      bindings,
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["guard.test/*"],
      ratelimits: { SYNC_PREAUTH: { namespace_id: "1031", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81031", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91031", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "1032", simple: { limit: 100000, period: 60 } } },
    }],
  }));
// (D1 alone, on the same storage: no Durable Object runs, so nothing wakes while its table is moved)
const d1only = async (sql) => {
  const m = new Miniflare(convertV4MiniflareOptions({ resourcePersistencePath: dir, workers: [{ modules: true, script: "export default { fetch() { return new Response(null, { status: 204 }); } };", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], name: "guard" }] }));
  try { await (await m.getD1Database("SHARE_DB", "guard")).prepare(sql).run(); } finally { await m.dispose(); }
};
let mf;
const at = (session, path, init = {}) => dispatch(mf, O + path, { redirect: "manual", ...init, headers: { cookie: session, origin: O, ...(init.headers ?? {}) } });
const enable = async (s) => { const r = await at(s, "/api/sync/v1/enable", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const status = async (s) => (await at(s, "/api/sync/v1/status")).json();
let lastPut = null;
const put = async (s, bytes) => {
  const r = await at(s, `/api/sync/v1/blob/${sha(bytes)}`, { method: "PUT", headers: { "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes) }, body: bytes });
  lastPut = { status: r.status, body: (await r.text()).slice(0, 200) };
  return r.status;
};
const big = (n) => Buffer.alloc(60_000, n);
const j = (x) => JSON.stringify(x).slice(0, 300);
async function until(f, ms = 15_000) {
  const end = Date.now() + ms;
  let v = await f();
  while (!v && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    v = await f();
  }
  return v;
}
try {
  // ---- 1. the fixed plan, under its guard
  mf = worker({ ...shareBindings, SYNC_TEST_ACCOUNTS: `${G1},${G2}` });
  const db = await mf.getD1Database("SHARE_DB", "guard");
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  // (the plan seam's table, empty: "no plan" for every account until run 3 writes one; kept in the persisted D1)
  await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
  const signIn = async (account_id) => {
    const r = await dispatch(mf, O + "/auth/dev", { method: "POST", headers: { origin: O, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  };
  const s1 = await signIn(G1), s2 = await signIn(G2);
  ok(!!s1 && !!s2, "signed in through DEV's sign-in");
  for (const [id, s] of [[G1, s1], [G2, s2]]) {
    const e = await enable(s);
    ok(e.status === 200 && e.body.state === "active", `${id.slice(9, 13)}, run 1 (SHARE_DEV 1, test list): enable 200, active: ${j(e)}`);
    ok((await put(s, big(id === G1 ? 1 : 2))) === 201, `${id.slice(9, 13)}, run 1: a 60,000-byte file uploads (the fixed plan's max_file_bytes)`);
    // (and is read back: the fixed plan's daily read budget is 4 GiB, not 0)
    const rd = await at(s, `/api/sync/v1/blob/${sha(big(id === G1 ? 1 : 2))}`);
    ok(rd.status === 303, `${id.slice(9, 13)}, run 1: the file is read (303 to a signed URL), within the fixed plan's read budget: ${rd.status} ${(await rd.text()).slice(0, 120)}`);
  }
  await mf.dispose();

  // ---- 2. G1: SHARE_DEV gone, the id still in the test list
  const noDev = Object.fromEntries(Object.entries(shareBindings).filter(([k]) => k !== "SHARE_DEV"));
  const tokenHash = sha(decodeURIComponent(s1.split("=")[1]));
  mf = worker({ ...noDev, SYNC_TEST_ACCOUNTS: G1 });
  // (G1's session is /auth/dev's, which counts only while DEV's gates are on: here it is signed out; an old 'legacy'
  // row counts nowhere now)
  {
    const e = await enable(s1);
    ok(e.status === 401 && e.body.error === "sign in first", `G1, run 2: DEV's sign-in isn't a session without SHARE_DEV 1 (401): ${j(e)}`);
    const db2 = await mf.getD1Database("SHARE_DB", "guard");
    await db2.prepare("UPDATE sessions SET kind = 'legacy' WHERE token_hash = ?1").bind(tokenHash).run();
    const l = await enable(s1);
    ok(l.status === 401 && l.body.error === "sign in first", `G1, run 2: nor is an old 'legacy' row (401): ${j(l)}`);
  }
  await mf.dispose();
  // (the guard then checked with a session a deploy without SHARE_DEV accepts: AUTH_PROVIDER "local"'s, which the same
  // row becomes, whole: a bounded idle limit, its last activity and an absolute end)
  mf = worker({ ...noDev, AUTH_PROVIDER: "local", SYNC_TEST_ACCOUNTS: G1 });
  {
    const db2 = await mf.getD1Database("SHARE_DB", "guard");
    const t = Math.floor(Date.now() / 1000);
    await db2.prepare("UPDATE sessions SET kind = 'local', idle_s = 3600, last_used = ?2, expires = ?2 + 3600, abs_expires = ?2 + 86400 WHERE token_hash = ?1").bind(tokenHash, t).run();
    const me = await at(s1, "/api/share/me");
    ok(me.status === 200, `G1, run 2: (the row is a session there: /api/share/me ${me.status})`);
  }
  for (const round of ["at once", "after the cache's time"]) {
    if (round !== "at once") await new Promise((r) => setTimeout(r, 1500));
    const st = await status(s1);
    ok(st.available === false && st.reason === "not_allowlisted", `G1, run 2 (no SHARE_DEV) ${round}: status not allowlisted (the test list admits nobody without SHARE_DEV 1): ${j(st)}`);
    const e = await enable(s1);
    ok(e.status === 403 && e.body.error === "Sync isn't available yet", `G1, run 2 ${round}: enable 403, not the stored fixed plan: ${j(e)}`);
    const p = await put(s1, Buffer.from("after the guard " + round));
    ok(p === 403, `G1, run 2 ${round}: an upload is refused (403, off the allowlist): ${p}`);
  }
  await mf.dispose();

  // ---- 3. G2: in both lists now (a real account: the plan source's plan, here the seam's), SHARE_DEV 1
  mf = worker({ ...shareBindings, SYNC_ACCOUNTS: G2, SYNC_TEST_ACCOUNTS: G2 });
  const db3 = await mf.getD1Database("SHARE_DB", "guard");
  const setPlan = (a, l) => db3.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2) ON CONFLICT(account_id) DO UPDATE SET plan = ?2").bind(a, l === null ? null : JSON.stringify(l)).run();
  await setPlan(G2, null);
  {
    const st = await status(s2);
    ok(st.available === false, `G2, run 3, no plan from the plan source: status not available (the fixed plan isn't the fallback): ${j(st)}`);
    const e = await enable(s2);
    ok(e.status === 503 && e.body.error === "busy", `G2, run 3, no plan: enable 503 busy: ${j(e)}`);
    ok((await put(s2, Buffer.from("with no plan"))) === 503, "G2, run 3, no plan: an upload is refused");
  }
  await setPlan(G2, { storage_bytes: 1 << 20, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 20 } });
  {
    const e = await enable(s2);
    ok(e.status === 200 && e.body.state === "active", `G2, run 3, a plan written: enable 200, active, on that plan: ${j(e)}`);
    const st = await status(s2);
    ok(st.available === true && st.state === "active", `G2, run 3, a plan written: status available, active: ${j(st)}`);
    ok((await put(s2, big(3))) === 413, "G2, run 3: 60,000 bytes refused, 413: the plan's max_file_bytes (50,000) is the plan now, not the fixed one");
    // (the claim raised under the fixed plan's 1 GiB is above the plan's 1 MiB: refused storage_full until the alarm gives
    // the slack back, as for any lower plan, CORR-BDA-1; then the file uploads)
    const first = await put(s2, Buffer.from("a small file, on the plan"));
    const firstAnswer = lastPut;
    ok(first === 201 || (first === 507 && (await until(async () => (await put(s2, Buffer.from("a small file, on the plan"))) === 201))), "G2, run 3: a small file uploads, once the fixed plan's claim is given back: " + j({ first: firstAnswer, last: lastPut }));
  }
  await mf.dispose();

  // ---- 4. G3 under the fixed plan: its claim given back with D1 failing (the test seam): claim_dirty
  mf = worker({ ...shareBindings, SYNC_TEST_ACCOUNTS: G3 });
  const s3 = await (async () => {
    const r = await dispatch(mf, O + "/auth/dev", { method: "POST", headers: { origin: O, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: G3 }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  })();
  const stub = () => mf.getDurableObjectNamespace("SYNC_ACCOUNT", "guard").then((ns) => ns.get(ns.idFromName("acct:" + hashOf(G3))));
  {
    const e = await enable(s3);
    ok(e.status === 200 && (await put(s3, Buffer.from("G3's file"))) === 201, "G3, run 4 (fixed plan): on, a file uploaded (a claim taken in D1)");
    const a = await stub();
    // (its alarm held, so no retry is made here: run 5 sees them from the first)
    await a.testGateAlarm({ on: true });
    await a.setFailClaim({ on: true });
    const r = await a.releaseClaim({ account: G3 });
    const b = await a.budget();
    ok(r.released > 0 && b.dirty === true, `G3, run 4: the claim given back here, D1's write failed: dirty (${j({ released: r.released, budget: b })})`);
  }
  await mf.dispose();

  // ---- 5. the guard gone, D1's sync_accounts away (an outage): the release retried on its backoff, never at once
  await d1only("ALTER TABLE sync_accounts RENAME TO sync_accounts_away");
  mf = worker({ ...Object.fromEntries(Object.entries(shareBindings).filter(([k]) => k !== "SHARE_DEV")), SYNC_TEST_ACCOUNTS: G3 });
  {
    const a = await stub();
    const b0 = await a.budget();
    // (what the object decided, never how long an alarm took to come: a busy machine runs alarms late, so the times
    // between them needn't grow.  Five retries, the fifth at the 4 s cap, however long they take)
    const made = async () => (await a.testClaimRetries()).filter((t) => t.alarm !== null);
    await until(async () => (await made()).length >= 5, 90_000);
    // (both since this object started; the alarms first, so a retry made in between isn't missing its own)
    const n = (await a.inspect({})).alarms, tries = await made();
    const b1 = await a.budget();
    ok(b0?.dirty === true && b1?.dirty === true, `G3, run 5 (no plan, D1 failing): the release still owed (dirty) (${j({ before: b0?.dirty, after: b1?.dirty })})`);
    const wait = (t) => Math.min(4000, 200 * 2 ** t.tries);
    ok(tries.length >= 5 && n <= tries.length + 1, `G3, run 5: the alarm ran for the retries, not in a loop: ${n} alarm(s), ${tries.length} retries`);
    ok(tries.length >= 5 && tries.every((t, i) => t.tries === i + 1 && t.retryAt - t.before >= wait(t) && t.retryAt - t.after <= wait(t)), `G3, run 5: the first retry waits 400 ms, each after it twice as long, to 4 s: ${j(tries)}`);
    // (at the retry's time; later only if that had passed by the time the alarm was set)
    ok(tries.every((t) => t.alarm >= t.retryAt && t.alarm <= Math.max(t.retryAt, t.armed + 1)), `G3, run 5: the alarm is set for each retry's time: ${j(tries)}`);
    ok(tries.every((t, i) => i === 0 || t.after >= tries[i - 1].retryAt), `G3, run 5: no retry before the wait set by the last is over: ${j(tries)}`);
  }
  await mf.dispose();

  // ---- 6. D1 back: the release written, dirty cleared, D1's claim the object's
  await d1only("ALTER TABLE sync_accounts_away RENAME TO sync_accounts");
  mf = worker({ ...Object.fromEntries(Object.entries(shareBindings).filter(([k]) => k !== "SHARE_DEV")), SYNC_TEST_ACCOUNTS: G3 });
  {
    const a = await stub();
    const cleared = await until(async () => (await a.budget())?.dirty === false, 15_000);
    const b = await a.budget();
    const db = await mf.getD1Database("SHARE_DB", "guard");
    const row = await db.prepare("SELECT claim_bytes FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(G3)).first();
    ok(cleared && row && Number(row.claim_bytes) === b.claim, `G3, run 6 (no plan, D1 back): the owed release written: dirty cleared, D1's claim ${row?.claim_bytes} = the object's ${b?.claim}`);
  }
} finally {
  await mf?.dispose().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
