// ci: web-sync.1 order=16
// Tests for the person's own fleet routes (web/cloud/fleet/person.ts; the reads scope r4): the Worker in Miniflare on a
// real D1 with every migration, the person's session given as the mounting Worker would (test-entry.ts takes it from
// x-test-account / x-test-session) or, in P-1r, through the fleet Worker's own entry (worker.ts), which resolves the
// cookie with the site's resolver over a real SHARE_DB (person.ts shareSession; the reads scope r4 §2), and the fleet built through the real writers (writers.ts, bundled with bun). Every
// signed object a route returns is checked with the mirrored core's own verifiers, as the page checks it. The append is
// the signer origin's alone (signer-session-gate-d1.md §3): every append here is sent with the signer's deps (x-test-signer,
// as the site's SignerGate gives them), and P-0 holds the public path's refusal; the real SignerGate's rows are
// test-fleet-signer.mjs's.
//   node web/cloud/fleet/test-fleet-person.mjs
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import * as core from "../../workspace/fleet/core/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/fleet.schema.json"), "utf8")), "reasons.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/reasons.json"), "utf8")) };
core.useSchemas((n) => SCHEMAS[n]);
const tmp = mkdtempSync(join(tmpdir(), "fleet-person-"));
for (const m of ["writers", "store"]) writeFileSync(join(tmp, `${m}.mjs`), execFileSync("bun", ["build", join(here, `${m}.ts`), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const W = await import(pathToFileURL(join(tmp, "writers.mjs")).href);
const S = await import(pathToFileURL(join(tmp, "store.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 500)); } };
const AUD = "https://dev.sagebrush.space", SITE = "https://fleet.test";
const NOW = Date.now();
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++ & 255).map((x, i) => (i === 0 ? (seedN >> 8) & 255 : x)));
const text = (b) => new TextDecoder().decode(b);
const rand = (n) => core.b64(core.random(n));

const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
// (AUTH_PROVIDER "local": the site's sessions of kind 'local', written straight into SHARE_DB as a deployment's own
// sign-in would, as share/test-local-sessions.mjs does)
const worker = (d1, bindings = { FLEET_AUD: AUD }, src = script) => new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "fleet", modules: true, script: src, compatibilityDate: "2026-10-01", d1Databases: d1, bindings }] }));
// (the fleet Worker's own entry, as a deployment would run it: no test header reaches the session)
const entry = execFileSync("bun", ["build", join(here, "worker.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
const deployed = (d1, bindings = { FLEET_AUD: AUD, AUTH_PROVIDER: "local" }) => worker(d1, bindings, entry);
const run = async (d, files) => { for (const f of files) for (const stmt of readFileSync(f, "utf8").replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean)) await d.prepare(stmt).run(); };
const FLEET_MIGRATIONS = ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0009_fleet_chain_entries_signed_max.sql", "0010_fleet_grants_signed_max.sql", "0011_fleet_transfers_signed_max.sql", "0012_fleet_host_certs_signed_max.sql", "0013_fleet_revocations_signed_max.sql", "0018_fleet_host_self_revocations.sql", "0019_fleet_host_liveness.sql"].map((m) => join(here, "migrations", m));
const mf = worker(["FLEET_DB"]);
const db = await mf.getD1Database("FLEET_DB");
await run(db, FLEET_MIGRATIONS);
const all = async (sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
const exec = (sql, ...v) => db.prepare(sql).bind(...v).run();
const snapshot = async () => JSON.stringify(await Promise.all(["fleet_accounts", "fleet_chain_entries", "fleet_chain_hashes", "fleet_hosts", "fleet_host_certs"].map((t) => all(`SELECT * FROM ${t} ORDER BY 1, 2`))));

/** A request as the account (null: no session; "none" / "unavailable" / "throw": the session's own answer; `reauth`:
 * the session's re-authentication time, as x-test-reauth-ms; `publicPath`: an append without the signer's deps). */
// (person.ts's LINEAGE_PAGE_BYTES, read from its source; the browser's CAPS.grants (web/agents/fleet/client.ts) must be the same)
const LINEAGE_PAGE_BYTES = (() => {
  const m = /export const LINEAGE_PAGE_BYTES = 2 \* 1_000_000 \+ 2 \+ 64;/.exec(readFileSync(join(here, "person.ts"), "utf8"));
  if (!m) throw new Error("person.ts's LINEAGE_PAGE_BYTES changed: update this test");
  return 2 * 1_000_000 + 2 + 64;
})();
{
  const caps = /grants: ([0-9_]+),/.exec(readFileSync(join(here, "../../agents/fleet/client.ts"), "utf8"));
  if (!caps || Number(caps[1].replaceAll("_", "")) !== LINEAGE_PAGE_BYTES) throw new Error("client.ts CAPS.grants isn't LINEAGE_PAGE_BYTES");
}

async function as(account, path, { method = "GET", body, session, reauth, fresh, expect, publicPath = false } = {}) {
  const headers = {};
  // (an append goes with the signer's deps unless a row is the public path's: the write gate, d1 §3)
  const signedWrite = method === "POST" && (path === "/api/fleet/v1/chain" || /^\/api\/fleet\/v1\/hosts\/[^/]+\/grants$/.test(path));
  if (signedWrite && !publicPath) headers["x-test-signer"] = "1";
  if (account) headers["x-test-account"] = account;
  if (session) headers["x-test-session"] = session;
  if (reauth !== undefined) headers["x-test-reauth-ms"] = String(reauth);
  // (the session's grant end, sessions.fresh_until; absent, the default 15 minutes from reauth_ms)
  if (fresh !== undefined) headers["x-test-fresh-until"] = String(fresh);
  // (a chain POST names the session the page signed for, as the page does: by default this request's own account and
  //  reauth_ms; `expect` overrides them, and expect: null sends neither)
  if (signedWrite && expect !== null) {
    const e = { account, reauth, ...(expect ?? {}) };
    if (e.account !== undefined && e.account !== null) headers["x-fleet-expect-account"] = String(e.account);
    if (e.reauth !== undefined && e.reauth !== null && e.reauth !== "null") headers["x-fleet-expect-reauth-ms"] = String(e.reauth);
  }
  const r = await dispatch(mf, SITE + path, { method, headers, ...(body ? { body } : {}) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  let json = null;
  try { json = bytes.length ? JSON.parse(text(bytes)) : null; } catch { /* (not JSON) */ }
  return { status: r.status, bytes, json, cache: r.headers.get("cache-control") };
}
const errorOf = (r) => r.json?.error ?? null;

/** A person's fleet in the making: its native device N, a browser device B, and the entries their app signs. */
function fleetOf(account = core.newId()) {
  const f = { fleet: core.newId(), account, seq: 0, head: "", keys: [] };
  f.init = async () => {
    f.N = await key(); f.nId = core.newId(); f.R = await key();
    f.sN = { kind: "device", id: f.nId, alg: "ed25519", key: f.N.key };
    f.by = { s: f.sN, k: f.N };
    return f;
  };
  f.body = (op, extra) => ({ fleet: f.fleet, aud: AUD, seq: f.seq, prev: f.head, op, at_ms: NOW, auth_time_ms: NOW, ...extra });
  f.entry = (op, extra, by = f.by) => core.seal("sb.device-chain.v1", by.s, f.body(op, extra), by.k);
  f.genesisBytes = () => f.entry("genesis", { device: { id: f.nId, alg: "ed25519", key: core.b64(f.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(f.R.raw) } });
  /** Append through the person's route; on ok, track the head. */
  f.post = async (bytes, account = f.account, reauth = NOW) => {
    const r = await as(account, "/api/fleet/v1/chain", { method: "POST", body: bytes, reauth });
    if (r.status === 200) { const st = await W.loadChain(db, core, f.fleet, AUD); f.seq = st.head.seq + 1; f.head = st.head.hash; }
    return r;
  };
  return f;
}
/** A fleet created through the route, with a browser device and the native policy. */
async function created(account) {
  const f = await fleetOf(account).init();
  const g = await f.post(await f.genesisBytes());
  if (g.status !== 200) throw new Error(`genesis: ${JSON.stringify(g.json)}`);
  f.B = await key(); f.bId = core.newId();
  await f.post(await core.sealAdd(f.sN, f.body("add", { device: { id: f.bId, alg: "ed25519", key: core.b64(f.B.raw), name: "browser", tier: "browser" } }), f.N, f.B));
  f.browser = { s: { kind: "device", id: f.bId, alg: "ed25519", key: f.B.key }, k: f.B };
  await f.post(await f.entry("policy", { policy: { require_native_for_widening: true } }));
  return f;
}
async function pairOf(f) {
  const host = core.newId(), H = await key(), encRaw = core.random(32);
  const fingerprint = core.b64(await core.hostFingerprint(host, H.raw, encRaw));
  const bytes = await core.seal("sb.host-cert.v1", f.sN, { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, host, sign_key: core.b64(H.raw), enc_key: core.b64(encRaw), fingerprint, name: "box", at_ms: NOW }, f.N);
  const r = await W.pairHost(db, core, { fleet: f.fleet, aud: AUD, bytes });
  return { host, H, fingerprint, bytes, r, cert: (await all("SELECT cert FROM fleet_host_certs WHERE fleet = ?1 AND host = ?2", f.fleet, host))[0]?.cert };
}
const revocationOf = (f, what, id) => core.seal("sb.revocation.v1", f.sN, { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, what, id, host: id, gen: 1, at_ms: NOW }, f.N);
const agentEntry = (agent, extra = {}) => ({ agent, name: "worker", client: "claude", root: false, tags: [], workspace: [{ path: "/Algebra", access: "write" }], broker: ["messages"],
  spend_cap_cents: 0, config_schema: 1, config: {}, ...extra });
const grantOf = (f, h, gen, agents, { by = f.by, ...extra } = {}) => core.seal("sb.host-grant.v1", by.s, { fleet: f.fleet, aud: AUD, host: h.host, gen, cert: h.cert, chain_seq: f.seq - 1,
  at_ms: NOW - 1000, not_before_ms: NOW - 1000, not_after_ms: NOW + 3_600_000, auth_time_ms: NOW, agents, tags: [], subscriptions: [], offline: { revocation_check_s: 900, horizon_s: 3600 }, ...extra }, by.k);
const grant = (f, bytes, now = NOW) => W.applyGrant(db, core, { fleet: f.fleet, aud: AUD, grant: bytes, transfers: [], now, serviceKeys: [] });

// ---- P-0: the write gate (signer-session-gate-d1.md §3): on the public path an append is 403 signer_required before the
// session, the rate or the body is read, so nothing is written, whatever the request carries
{
  const f = await fleetOf().init();
  const before = await snapshot();
  const bytes = await f.genesisBytes();
  for (const [what, o] of [["a fresh session", { reauth: NOW }], ["no session", {}], ["an ended session", { session: "none" }], ["a session store that would fail", { session: "throw" }], ["one that can't be checked", { session: "unavailable" }]]) {
    const r = await as(o.session || o.reauth ? f.account : null, "/api/fleet/v1/chain", { method: "POST", body: bytes, publicPath: true, ...o });
    ok(r.status === 403 && errorOf(r) === "signer_required" && r.cache === "no-store", `P-0: a public append with ${what}: 403 signer_required`, r);
  }
  ok(errorOf(await as(f.account, "/api/fleet/v1/chain", { method: "POST", body: "x".repeat(200_000), reauth: NOW, publicPath: true })) === "signer_required", "P-0: a public append's body over its bound is never read (signer_required, not limit)");
  ok(errorOf(await as(f.account, "/api/fleet/v1/chain", { method: "POST", body: "not json", reauth: NOW, publicPath: true })) === "signer_required", "P-0: nor is one that isn't JSON (signer_required, not bad_form)");
  ok((await snapshot()) === before && (await all("SELECT COUNT(*) AS n FROM fleet_bucket_hits")).at(0)?.n === 0, "P-0: nothing written, no rate hit taken");
  const signed = await as(f.account, "/api/fleet/v1/chain", { method: "POST", body: bytes, reauth: NOW });
  ok(signed.status === 200, "P-0 (control): the same append with the signer's deps: appended", signed);
  for (const path of ["/api/fleet/v1/fleet", "/api/fleet/v1/chain", "/api/fleet/v1/hosts", "/api/fleet/v1/session"]) ok((await as(f.account, path)).status === 200, `P-0: the public path's read ${path} stands`);
}

// ---- P-1: the session
{
  for (const path of ["/api/fleet/v1/fleet", "/api/fleet/v1/chain", "/api/fleet/v1/hosts", `/api/fleet/v1/hosts/${core.newId()}/grants`, "/api/fleet/v1/session"]) {
    const none = await as(null, path);
    ok(none.status === 401 && errorOf(none) === "unauthenticated" && none.cache === "no-store", `P-1: ${path} with no session: 401`, none);
    ok((await as("acct", path, { session: "none" })).status === 401, `P-1: ${path} with an ended session: 401`);
    ok((await as("acct", path, { session: "unavailable" })).status === 503, `P-1: ${path} with a session that can't be checked: 503`);
    ok((await as("acct", path, { session: "throw" })).status === 503, `P-1: ${path} with a failing session store: 503`);
  }
  ok((await as("acct", "/api/fleet/v1/chain", { method: "POST", body: "{}", session: "none" })).status === 401, "P-1: an append with no session: 401");
  ok((await as("acct", "/api/fleet/v1/hosts", { method: "POST", body: "{}" })).status === 405, "P-1: a POST to a read route: 405");
  for (const method of ["POST", "PUT", "DELETE"]) ok((await as("acct", "/api/fleet/v1/session", { method, body: "{}" })).status === 405, `P-1: a ${method} to /session: 405`);
  ok((await as("bad account!", "/api/fleet/v1/fleet")).status === 500, "P-1: a session account outside the id grammar: 500, nothing read");
}

// ---- P-1r: the session resolved for real, through the fleet Worker's entry: the site's own resolver (the cookie, then
// the SHARE_DB primary; r4 §2), on two D1s, FLEET_DB and SHARE_DB
{
  const live2 = deployed(["FLEET_DB", "SHARE_DB"]);
  const fdb = await live2.getD1Database("FLEET_DB");
  await run(fdb, FLEET_MIGRATIONS);
  const shareDb = await live2.getD1Database("SHARE_DB");
  await run(shareDb, shareMigrations().map((m) => m.path));
  const nowS = Math.floor(Date.now() / 1000);
  const sha = (x) => createHash("sha256").update(x).digest("hex");
  /** A session row as a sign-in writes it (kind 'local' unless given), for a new account unless one is named. */
  const sessionRow = async (opts = {}) => {
    const account = opts.account ?? crypto.randomUUID(), token = randomBytes(32).toString("base64url");
    await shareDb.prepare("INSERT OR IGNORE INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, nowS).run();
    const kind = opts.kind ?? "local", abs = nowS + 30 * 86400;
    const expires = opts.expires ?? nowS + 86400;
    await shareDb.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated, idle_s, last_used) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)")
      .bind(sha(token), account, nowS, expires, kind, kind === "local" ? abs : null, kind === "local" ? 86400 : null, kind === "local" ? nowS : null).run();
    return { account, token };
  };
  const real = async (m, cookie, path, { method = "GET", body, expect } = {}) => {
    const headers = cookie === null ? {} : { cookie: `__Host-sb_session=${cookie}` };
    if (expect) { headers["x-fleet-expect-account"] = expect.account; headers["x-fleet-expect-reauth-ms"] = String(expect.reauth); }
    const r = await dispatch(m, SITE + path, { method, headers, ...(body ? { body } : {}) });
    const bytes = new Uint8Array(await r.arrayBuffer());
    let json = null;
    try { json = bytes.length ? JSON.parse(text(bytes)) : null; } catch { /* (not JSON) */ }
    return { status: r.status, json };
  };
  const live = await sessionRow();
  // (/session reads the row's own reauth_ms: NULL is null, a value is that value, and a new session never inherits one)
  const s0 = await real(live2, live.token, "/api/fleet/v1/session");
  ok(s0.status === 200 && s0.json?.account === live.account && s0.json?.reauth_ms === null, "P-1r: /session for a session never re-authenticated: reauth_ms null", s0);
  const reMs = Date.now() - 1234;
  await shareDb.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(sha(live.token), reMs).run();
  const s1 = await real(live2, live.token, "/api/fleet/v1/session");
  ok(s1.status === 200 && s1.json?.reauth_ms === reMs, "P-1r: /session gives the row's reauth_ms", s1);
  const other = await sessionRow({ account: live.account });
  ok((await real(live2, other.token, "/api/fleet/v1/session")).json?.reauth_ms === null, "P-1r: another session of the same account doesn't share it (per session, not per account)");
  ok((await real(live2, null, "/api/fleet/v1/session")).status === 401, "P-1r: /session with no cookie: 401");
  const r0 = await real(live2, live.token, "/api/fleet/v1/fleet");
  ok(r0.status === 404 && r0.json?.error === "no_fleet", "P-1r: a live session, read for real: authenticated (no_fleet), not 401", r0);
  // (its account is the session row's own: a genesis through the cookie binds THAT account, and the injected seam for the
  // same id then sees the same fleet)
  const f = await fleetOf(live.account).init();
  // (R5: the append is bound to ITS session's reauth_ms: the account's other session, never re-authenticated, can't
  // append an entry signed with the live session's re-authentication time, nor can the live one claim a later time)
  const signedAt = async (t) => core.seal("sb.device-chain.v1", f.sN, { ...f.body("genesis", { device: { id: f.nId, alg: "ed25519", key: core.b64(f.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(f.R.raw) } }), auth_time_ms: t }, f.N);
  const fleetRows = async () => (await fdb.prepare("SELECT COUNT(*) AS n FROM fleet_accounts WHERE fleet = ?1").bind(f.fleet).first()).n;
  // (the fleet Worker's own entry is the public path: a genesis through the real, re-authenticated session is
  // signer_required, nothing bound. R5, the same rows through the signer's real session, is test-fleet-signer.mjs's)
  const pubG = await real(live2, live.token, "/api/fleet/v1/chain", { method: "POST", body: await signedAt(reMs), expect: { account: live.account, reauth: reMs } });
  ok(pubG.status === 403 && pubG.json?.error === "signer_required" && (await fleetRows()) === 0, "P-1r: a genesis through the real session on the public path: signer_required, nothing bound", pubG);
  // (bound here as the signer's append binds it, by the writers themselves, for the reads below)
  const g = await W.appendChainEntry(fdb, core, { fleet: f.fleet, aud: AUD, bytes: await signedAt(reMs), now: Date.now(), account: live.account });
  ok("ok" in g, "P-1r: the genesis, appended by the writers for the session row's account", g);
  const bound = (await fdb.prepare("SELECT account FROM fleet_accounts WHERE fleet = ?1").bind(f.fleet).all()).results;
  ok(bound.length === 1 && bound[0].account === live.account, "P-1r: the fleet is bound to the session row's account", bound);
  const seen = await real(live2, live.token, "/api/fleet/v1/fleet");
  ok(seen.status === 200 && seen.json?.fleet === f.fleet, "P-1r: /fleet through the real session shows it", seen);
  ok((await real(live2, null, "/api/fleet/v1/fleet")).status === 401 && (await real(live2, (await sessionRow()).token, "/api/fleet/v1/fleet")).status === 404, "P-1r: the fleet is that account's alone: no cookie is 401, another live account has none");
  for (const path of ["/api/fleet/v1/fleet", "/api/fleet/v1/chain", "/api/fleet/v1/hosts", `/api/fleet/v1/hosts/${core.newId()}/grants`]) {
    ok((await real(live2, null, path)).status === 401, `P-1r: ${path} with no cookie: 401`);
    ok((await real(live2, "not-a-token", path)).status === 401, `P-1r: ${path} with a malformed token: 401`);
    ok((await real(live2, randomBytes(32).toString("base64url"), path)).status === 401, `P-1r: ${path} with a token no row has: 401`);
  }
  const expired = await sessionRow({ expires: nowS - 1 });
  ok((await real(live2, expired.token, "/api/fleet/v1/fleet")).status === 401, "P-1r: an expired session row: 401");
  // (and a session with no idle limit, whose end only the primary's own read checks, as no idle touch re-reads it: a
  // DEV /auth/dev ('dev') session, counted where no provider is set while DEV's gates are bound)
  {
    const leg = deployed(["FLEET_DB", "SHARE_DB"], { FLEET_AUD: AUD, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" });
    await run(await leg.getD1Database("FLEET_DB"), FLEET_MIGRATIONS);
    const ldb = await leg.getD1Database("SHARE_DB");
    await run(ldb, shareMigrations().map((m) => m.path));
    const devRow = async (expires) => {
      const account = crypto.randomUUID(), token = randomBytes(32).toString("base64url");
      await ldb.prepare("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, nowS).run();
      await ldb.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind) VALUES (?1, ?2, ?3, ?4, 'dev')").bind(sha(token), account, nowS, expires).run();
      return token;
    };
    ok((await real(leg, await devRow(nowS - 1), "/api/fleet/v1/fleet")).status === 401, "P-1r: an expired session with no idle limit: 401");
    const fresh = await real(leg, await devRow(nowS + 86400), "/api/fleet/v1/fleet");
    ok(fresh.status === 404 && fresh.json?.error === "no_fleet", "P-1r: control, the same session unexpired: authenticated", fresh);
    await leg.dispose();
  }
  const leaving = await sessionRow();
  await shareDb.prepare("UPDATE accounts SET deleting = ?2 WHERE account_id = ?1").bind(leaving.account, nowS).run();
  ok((await real(live2, leaving.token, "/api/fleet/v1/fleet")).status === 401, "P-1r: an account being deleted: 401");
  const legacy = await sessionRow({ kind: "legacy" });
  ok((await real(live2, legacy.token, "/api/fleet/v1/fleet")).status === 401, "P-1r: a session of a kind this deployment's provider doesn't count: 401");
  const gated = await real(live2, live.token, "/api/fleet/v1/chain", { method: "POST", body: "{}" });
  ok(gated.status === 403 && gated.json?.error === "signer_required", "P-1r: an append with the live session on the public path: signer_required (the gate is before the session)", gated);
  // (no SHARE_DB binding: the session can't be checked, 503, never signed out)
  const noShare = deployed(["FLEET_DB"]);
  ok((await real(noShare, live.token, "/api/fleet/v1/fleet")).status === 503, "P-1r: no SHARE_DB binding: 503");
  await noShare.dispose();
  // (a SHARE_DB whose read fails: 503, and nothing of the fleet is read)
  const broken = deployed(["FLEET_DB", "SHARE_DB"]);
  ok((await real(broken, live.token, "/api/fleet/v1/fleet")).status === 503, "P-1r: a failing SHARE_DB read: 503");
  await broken.dispose();
  // (the primary's own "unavailable": a WorkOS session past its grace whose last refresh just failed, so WorkOS can't be
  // asked again yet. 503, never signed out. Its control, the same row inside the grace, is served)
  const wos = deployed(["FLEET_DB", "SHARE_DB"], { FLEET_AUD: AUD, AUTH_PROVIDER: "workos" });
  await run(await wos.getD1Database("FLEET_DB"), FLEET_MIGRATIONS);
  const wdb = await wos.getD1Database("SHARE_DB");
  await run(wdb, shareMigrations().map((m) => m.path));
  const workosRow = async (validatedAgo) => {
    const account = crypto.randomUUID(), token = randomBytes(32).toString("base64url");
    await wdb.prepare("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, nowS).run();
    await wdb.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated, refresh_failed) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?6, ?7)")
      .bind(sha(token), account, nowS - validatedAgo, nowS - validatedAgo + 3600, nowS + 30 * 86400, nowS - validatedAgo, nowS - 10).run();
    return token;
  };
  ok((await real(wos, await workosRow(2 * 86400), "/api/fleet/v1/fleet")).status === 503, "P-1r: the primary says unavailable (WorkOS past its grace, its refresh just failed): 503");
  const inGrace = await real(wos, await workosRow(2 * 3600), "/api/fleet/v1/fleet");
  ok(inGrace.status === 404 && inGrace.json?.error === "no_fleet", "P-1r: control, the same inside its grace: authenticated", inGrace);
  await wos.dispose();
  await live2.dispose();
}

// ---- P-2 and P-3: /fleet, and the genesis binding (SEC H1, H2)
{
  const A = core.newId(), B = core.newId();
  let r = await as(A, "/api/fleet/v1/fleet");
  ok(r.status === 404 && errorOf(r) === "no_fleet", "P-2: no fleet yet: 404 no_fleet", r.json);
  ok(errorOf(await as(A, "/api/fleet/v1/hosts")) === "no_fleet" && errorOf(await as(A, "/api/fleet/v1/chain")) === "no_fleet", "P-2: and the other reads say so too");
  const fa = await fleetOf(A).init();
  r = await fa.post(await fa.genesisBytes());
  ok(r.status === 200 && r.json.seq === 0, "P-3: A's genesis: ok, seq 0", r.json);
  r = await as(A, "/api/fleet/v1/fleet");
  ok(r.status === 200 && r.json.fleet === fa.fleet && r.json.aud === AUD, "P-2: /fleet is A's fleet and the Worker's audience", r.json);
  // A's second fleet
  let before = await snapshot();
  const fa2 = await fleetOf(A).init();
  r = await fa2.post(await fa2.genesisBytes());
  ok(r.status === 403 && errorOf(r) === "not_granted" && (await snapshot()) === before, "P-3: A's genesis for a new fleet: not_granted, no binding, no entry", r.json);
  // B on A's fleet: not_found, the same bytes as for a fleet nobody owns
  const fb = await fleetOf(B).init();
  fb.fleet = fa.fleet;
  const onA = await fb.post(await fb.genesisBytes());
  const ghost = await fleetOf(B).init();
  ghost.seq = 1; ghost.head = rand(32);
  const onNothing = await ghost.post(await ghost.entry("policy", { policy: { require_native_for_widening: true } }));
  ok(onA.status === 404 && errorOf(onA) === "not_found" && text(onA.bytes) === text(onNothing.bytes) && (await snapshot()) === before,
    "P-3: B's genesis for A's fleet id: not_found, byte-identical to B's append to a fleet nobody owns, nothing written", [onA.json, onNothing.json]);
  const fbx = await fleetOf(B).init();
  fbx.fleet = fa.fleet; fbx.seq = 1; fbx.head = rand(32);
  ok(errorOf(await fbx.post(await fbx.entry("policy", { policy: { require_native_for_widening: true } }))) === "not_found" && (await snapshot()) === before, "P-3: B's append to A's fleet: not_found");
  // A's own second genesis
  const again = await fleetOf(A).init();
  again.fleet = fa.fleet;
  ok(errorOf(await again.post(await again.genesisBytes())) === "chain_fork" && (await snapshot()) === before, "P-3: A's own second genesis on its fleet: chain_fork");
  // refused geneses bind nothing
  const C = core.newId();
  const bad = await fleetOf(C).init();
  const g = JSON.parse(text(await bad.genesisBytes()));
  g.sig = g.sig.slice(0, -2) + (g.sig.endsWith("AA") ? "BA" : "AA");
  ok((await bad.post(core.enc(core.canonText(g)))).status !== 200 && (await snapshot()) === before, "P-3: a genesis with a bad signature: refused, no binding");
  const stale = await fleetOf(C).init();
  r = await stale.post(await core.seal("sb.device-chain.v1", stale.sN, { ...stale.body("genesis", { device: { id: stale.nId, alg: "ed25519", key: core.b64(stale.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(stale.R.raw) } }), auth_time_ms: NOW - 300_001 }, stale.N));
  ok(errorOf(r) === "fresh_auth_required" && (await snapshot()) === before, "P-3: a genesis with a stale sign-in: fresh_auth_required, no binding", r.json);
  ok(errorOf(await as(C, "/api/fleet/v1/chain", { method: "POST", body: "not json", reauth: NOW })) === "bad_form", "P-3: a body that isn't canonical JSON: bad_form");
  // a failure at each statement of the genesis batch writes neither the binding nor the entry
  const failing = (i) => ({ prepare: (s) => db.prepare(s), batch: (stmts) => { const b = [...stmts]; b[i] = db.prepare("SELECT json_extract('broken', '$')"); return db.batch(b); } });
  for (let i = 0; i < 4; i++) {
    const f = await fleetOf(core.newId()).init();
    before = await snapshot();
    let threw = false;
    try { await W.appendChainEntry(failing(i), core, { fleet: f.fleet, aud: AUD, bytes: await f.genesisBytes(), now: NOW, account: f.account }); } catch { threw = true; }
    ok(threw && (await snapshot()) === before, `P-3: the genesis batch's statement ${i + 1} failing: no binding, no entry`);
  }
  // races: one account and two new fleets; two accounts and one fleet id
  const D = core.newId();
  const d1 = await fleetOf(D).init(), d2 = await fleetOf(D).init();
  const rs = await Promise.all([d1.post(await d1.genesisBytes()), d2.post(await d2.genesisBytes())]);
  const won = rs.filter((x) => x.status === 200).length, lost = rs.find((x) => x.status !== 200);
  const bound = await all("SELECT fleet FROM fleet_accounts WHERE account = ?1", D);
  const orphan = await all("SELECT fleet FROM fleet_chain_entries WHERE fleet IN (?1, ?2) AND fleet NOT IN (SELECT fleet FROM fleet_accounts)", d1.fleet, d2.fleet);
  ok(won === 1 && errorOf(lost) === "not_granted" && bound.length === 1 && orphan.length === 0, "P-3: one account racing two new fleets: one bound, the other not_granted, no orphan entry", { won, lost: lost?.json, bound, orphan });
  const E1 = core.newId(), E2 = core.newId();
  const e1 = await fleetOf(E1).init(), e2 = await fleetOf(E2).init();
  e2.fleet = e1.fleet;
  const es = await Promise.all([e1.post(await e1.genesisBytes()), e2.post(await e2.genesisBytes())]);
  const owners = await all("SELECT account FROM fleet_accounts WHERE fleet = ?1", e1.fleet);
  ok(es.filter((x) => x.status === 200).length === 1 && es.some((x) => errorOf(x) === "not_found") && owners.length === 1
    && (await all("SELECT COUNT(*) AS n FROM fleet_chain_entries WHERE fleet = ?1", e1.fleet))[0].n === 1, "P-3: two accounts racing one fleet id: one owner and one genesis, the other not_found", es.map((x) => x.json));
  // (the same race, decided by the batch itself: another account's genesis lands between this one's checks and its batch)
  const F1 = core.newId(), F2 = core.newId();
  const f1 = await fleetOf(F1).init(), f2 = await fleetOf(F2).init();
  f2.fleet = f1.fleet;
  const theirs = await f2.genesisBytes();
  const mine = await W.appendChainEntry(db, core, { fleet: f1.fleet, aud: AUD, bytes: await f1.genesisBytes(), now: NOW, account: F1 },
    { beforeBatch: async () => { await W.appendChainEntry(db, core, { fleet: f1.fleet, aud: AUD, bytes: theirs, now: NOW, account: F2 }); } });
  const owner = await all("SELECT account FROM fleet_accounts WHERE fleet = ?1", f1.fleet);
  ok(mine.refused === "not_found" && owner.length === 1 && owner[0].account === F2, "P-3: another account's genesis between this one's checks and its batch: the batch answers not_found", mine);
}

// ---- P-4: /chain is the host route's page, byte for byte
{
  const f = await created(core.newId());
  const h = await pairOf(f);
  for (const after of [null, 0, 1, 2, 9]) {
    const q = after === null ? "" : `?after=${after}`;
    const mine = await as(f.account, `/api/fleet/v1/chain${q}`);
    const target = core.chainTarget(after);
    const fields = { host: h.host, agent: "-", cap: "-", gen: "1", ts: String(Date.now()), nonce: rand(16), idem: "-", op: "-" };
    const sig = await h.H.sign(core.requestBytes(AUD, "GET", target, await core.sha256b64(new Uint8Array(0)), fields));
    const header = `v1 ${core.SIG_KEYS.map((k) => `${k}=${k === "sig" ? core.b64(sig) : fields[k]}`).join("; ")}`;
    const theirs = await dispatch(mf, SITE + target, { headers: { "sagebrush-sig": header } });
    const tb = new Uint8Array(await theirs.arrayBuffer());
    ok(mine.status === 200 && theirs.status === 200 && text(mine.bytes) === text(tb), `P-4: after ${after}: the person's page equals the host's byte for byte`, [mine.status, theirs.status]);
  }
  const p = core.parseChainPage((await as(f.account, "/api/fleet/v1/chain")).bytes, -1);
  let st = null;
  for (const e of p.entries) st = (await core.applyChainEntry(st, e, { aud: AUD, fleet: f.fleet })).state;
  ok(st && st.head === f.head, "P-4: the page replays to the stored head");
  ok(errorOf(await as(f.account, "/api/fleet/v1/chain?after=01")) === "bad_form", "P-4: the target grammar is the host route's");
  await exec("DELETE FROM fleet_chain_entries WHERE fleet = ?1 AND seq = 1", f.fleet);
  const gap = await as(f.account, "/api/fleet/v1/chain");
  ok(gap.status === 500 && gap.bytes.length === 0, "P-4: a gap in the stored chain: 500, nothing served");
}

// ---- P-5: /hosts
{
  const f = await created(core.newId());
  const h1 = await pairOf(f), h2 = await pairOf(f);
  ok(h1.r.ok && h2.r.ok, "P-5: two hosts paired");
  // h1 revoked twice (the first stays); an agent's revocation with h2's id string is not h2's
  const rev1 = await revocationOf(f, "host", h1.host);
  await W.revoke(db, core, { fleet: f.fleet, aud: AUD, bytes: rev1 });
  await W.revoke(db, core, { fleet: f.fleet, aud: AUD, bytes: await core.seal("sb.revocation.v1", f.sN, { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, what: "host", id: h1.host, host: h1.host, gen: 1, at_ms: NOW + 1 }, f.N) });
  await W.revoke(db, core, { fleet: f.fleet, aud: AUD, bytes: await revocationOf(f, "agent", h2.host) });
  ok((await grant(f, await grantOf(f, h2, 1, [agentEntry(core.newId())]))).ok, "P-5: a grant at gen 1 on h2");
  ok((await grant(f, await grantOf(f, h2, 2, [agentEntry(core.newId())]))).ok, "P-5: and at gen 2");
  const r = await as(f.account, "/api/fleet/v1/hosts");
  const byHost = Object.fromEntries((r.json?.hosts ?? []).map((x) => [x.host, x]));
  ok(r.status === 200 && r.cache === "no-store" && r.json.hosts.length === 2 && JSON.stringify(Object.keys(byHost)) === JSON.stringify([h1.host, h2.host].sort()), "P-5: both hosts, ordered by id", r.json);
  ok(byHost[h1.host].cert === text(h1.bytes) && byHost[h2.host].cert === text(h2.bytes), "P-5: each certificate byte-equal to what was paired");
  ok(byHost[h1.host].revocation === text(rev1), "P-5: h1's FIRST revocation, byte-equal");
  ok(byHost[h2.host].revocation === null, "P-5: an agent's revocation with h2's id string is never h2's");
  ok(byHost[h1.host].grant_gen === null && byHost[h2.host].grant_gen === 2 && byHost[h1.host].ack === null, "P-5: grant_gen is the max (null with none); ack null", byHost);
  const st = (await W.loadChain(db, core, f.fleet, AUD)).state;
  const cert = await core.verifyHostCert(core.enc(byHost[h2.host].cert), { aud: AUD, fleet: f.fleet, chain: st });
  const rv = await core.verifyRevocation(core.enc(byHost[h1.host].revocation), { aud: AUD, fleet: f.fleet, chain: st });
  ok(cert.body.host === h2.host && rv.id === h1.host && rv.what === "host", "P-5: the page's own verifiers accept them");
  // the snapshot: each read is the state at its statement, before, between and after two separate commits
  const g3 = await grantOf(f, h2, 3, [agentEntry(core.newId())]);
  const rev2 = await revocationOf(f, "host", h2.host);
  const state = async () => { const x = (await as(f.account, "/api/fleet/v1/hosts")).json.hosts.find((y) => y.host === h2.host); return [x.revocation !== null, x.grant_gen]; };
  const s0 = await state();
  await W.revoke(db, core, { fleet: f.fleet, aud: AUD, bytes: rev2 });
  const s1 = await state();
  await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, 3, ?3, ?4)", f.fleet, h2.host, rand(32), text(g3));
  const s2 = await state();
  ok(JSON.stringify([s0, s1, s2]) === JSON.stringify([[false, 2], [true, 2], [true, 3]]), "P-5: before, between and after the two commits: exactly each state", [s0, s1, s2]);
}

// ---- P-6: the encoded cap on /hosts, at the exact byte
{
  const f = await created(core.newId());
  const cap = 1_048_576;
  // (escape-heavy and multibyte certificate text stored directly: a store fault, never a valid certificate)
  const filler = (n) => `"é`.repeat(Math.floor(n / 3)) + "a".repeat(n % 3);
  const hostIds = Array.from({ length: 14 }, () => core.newId()).sort();
  for (const h of hostIds) {
    await exec("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)", h, f.fleet, rand(32), rand(32));
    await exec("INSERT INTO fleet_host_certs (fleet, host, cert, bytes) VALUES (?1, ?2, ?3, ?4)", f.fleet, h, rand(32), filler(50000));
  }
  const size = async () => { const r = await as(f.account, "/api/fleet/v1/hosts"); return [r.status, r.bytes.length]; };
  let [st, n] = await size();
  ok(st === 200 && n < cap, "P-6: 14 escape-heavy, multibyte certificates fit", [st, n]);
  // (grow them with ASCII, one encoded byte per stored byte, within each certificate's 64 KiB, to exactly the cap)
  let room = cap - n;
  for (const h of hostIds) {
    if (room === 0) break;
    const take = Math.min(room, 65536 - 50000);
    await exec("UPDATE fleet_host_certs SET bytes = bytes || ?2 WHERE host = ?1", h, "a".repeat(take));
    room -= take;
  }
  ok(room === 0, "P-6: (the growth fitted)", room);
  [st, n] = await size();
  ok(st === 200 && n === cap, "P-6: a body of exactly FLEET_HOSTS_BYTES is served", [st, n]);
  const spare = (await all("SELECT host FROM fleet_host_certs WHERE fleet = ?1 AND length(CAST(bytes AS BLOB)) < 65536 LIMIT 1", f.fleet))[0].host;
  await exec("UPDATE fleet_host_certs SET bytes = bytes || 'a' WHERE host = ?1", spare);
  [st, n] = await size();
  ok(st === 500 && n === 0, "P-6: one byte more is a 500, nothing served", [st, n]);
}

// ---- P-7: the 64-host bound, inside the pairing batch
{
  const f = await created(core.newId());
  for (let i = 0; i < 62; i++) await exec("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)", core.newId(), f.fleet, rand(32), rand(32));
  const h63 = await pairOf(f);
  ok(h63.r.ok, "P-7: the 63rd host pairs", h63.r);
  const x = await pairOf(f);
  ok(x.r.ok, "P-7: the 64th host pairs", x.r);
  const over = await pairOf(f);
  ok(over.r.refused === "limit" && (await all("SELECT COUNT(*) AS n FROM fleet_hosts WHERE fleet = ?1", f.fleet))[0].n === 64, "P-7: the 65th: limit, nothing written", over.r);
  // two pairings racing for the last slot
  const g = await created(core.newId());
  for (let i = 0; i < 63; i++) await exec("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)", core.newId(), g.fleet, rand(32), rand(32));
  const race = await Promise.all([pairOf(g), pairOf(g)]);
  ok(race.filter((p) => p.r.ok).length === 1 && race.filter((p) => p.r.refused === "limit").length === 1
    && (await all("SELECT COUNT(*) AS n FROM fleet_hosts WHERE fleet = ?1", g.fleet))[0].n === 64, "P-7: two pairings racing for the 64th slot: exactly one", race.map((p) => p.r));
}

// ---- P-7b: HOST_ROWS_MAX rows, each as large as a valid row can be, fit under FLEET_HOSTS_BYTES: the schema bounds a
// certificate's text (fixed fields, a 32-byte name, the longest audience, the largest counts) and a revocation's (its
// reason, 200 characters, each a control character, the costliest once escaped twice); the grant generation and the
// self-revocation receipt at their largest. So a full fleet's host list is served, never a store fault.
{
  const f = await created(core.newId());
  const MAX = Number.MAX_SAFE_INTEGER, LONG_AUD = "https://dev.sagebrush.space";
  ok(AUD.length <= LONG_AUD.length, "P-7b: (no audience is longer than the one used here)");
  for (let i = 0; i < W.HOST_ROWS_MAX; i++) {
    const host = core.newId(), K = rand(32);
    const cert = await core.seal("sb.host-cert.v1", f.sN, { fleet: f.fleet, aud: LONG_AUD, chain_seq: MAX, host, sign_key: K, enc_key: K, fingerprint: K, name: "a".repeat(32), at_ms: MAX }, f.N);
    const rev = await core.seal("sb.revocation.v1", f.sN, { fleet: f.fleet, aud: LONG_AUD, chain_seq: MAX, what: "host", id: host, host, gen: MAX, at_ms: MAX, reason: "\u0001".repeat(200) }, f.N);
    await exec("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?3, 1)", host, f.fleet, K);
    await exec("INSERT INTO fleet_host_certs (fleet, host, cert, bytes) VALUES (?1, ?2, ?3, ?4)", f.fleet, host, rand(32), text(cert));
    await exec("INSERT INTO fleet_revocations (fleet, kind, id, bytes) VALUES (?1, 'host', ?2, ?3)", f.fleet, host, text(rev));
    await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, ?3, ?4, '{}')", f.fleet, host, MAX, rand(32));
    await exec("INSERT INTO fleet_host_self_revocations (fleet, host, sign_key, gen, at_ms) VALUES (?1, ?2, ?3, ?4, ?4)", f.fleet, host, K, MAX);
  }
  const r = await as(f.account, "/api/fleet/v1/hosts");
  ok(r.status === 200 && r.json?.hosts?.length === W.HOST_ROWS_MAX && r.bytes.length < 1_048_576, `P-7b: ${W.HOST_ROWS_MAX} rows of the largest valid size: served (${r.bytes.length} bytes of 1048576)`, [r.status, r.bytes.length]);
}

// ---- P-8: /hosts/<id>/grants: the lineage, its cursors, and an in-order verification on the page's side
{
  const f = await created(core.newId());
  const h = await pairOf(f);
  // a lineage: G1 native, then two browser narrowings (verified by the writer against each predecessor)
  const a = core.newId();
  const g1 = await grantOf(f, h, 1, [agentEntry(a)]);
  const g2 = await grantOf(f, h, 2, [agentEntry(a, { workspace: [{ path: "/Algebra", access: "read" }] })], { by: f.browser });
  const g3 = await grantOf(f, h, 3, [agentEntry(a, { workspace: [{ path: "/Algebra", access: "read" }] })], { by: f.browser, not_after_ms: NOW + 1_800_000 });
  for (const g of [g1, g2, g3]) ok((await grant(f, g)).ok, "P-8: a grant of the lineage is accepted");
  const r = await as(f.account, `/api/fleet/v1/hosts/${h.host}/grants`);
  ok(r.status === 200 && r.json.head === 3 && JSON.stringify(r.json.grants) === JSON.stringify([g1, g2, g3].map(text)), "P-8: no cursor: the whole short lineage, ascending, byte-equal", r.json);
  const st = (await W.loadChain(db, core, f.fleet, AUD)).state;
  const certR = { body: { host: h.host }, hash: h.cert };
  let current = null, verified = 0;
  for (const t of r.json.grants) {
    const v = await core.verifyGrant(core.enc(t), { aud: AUD, fleet: f.fleet, chain: st, cert: certR, current, now: NOW });
    current = { gen: v.body.gen, bytes: core.enc(t), body: v.body };
    verified++;
  }
  ok(verified === 3, "P-8: verified in order, each against the previous verified grant (two browser narrowings included)");
  let threw = null;
  try { await core.verifyGrant(core.enc(text(g3)), { aud: AUD, fleet: f.fleet, chain: st, cert: certR, current: null, now: NOW }); } catch (e) { threw = e.code; }
  ok(threw === "device_tier", "P-8: the last narrowing on its own is a widening (device_tier): the walk needs its predecessors", threw);
  // 40 generations, paged both ways (rows stored directly: the cursors are the route's, not the writer's)
  const k = await pairOf(f);
  for (let gen = 1; gen <= 40; gen++) await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, ?3, ?4, ?5)", f.fleet, k.host, gen, rand(32), `g${gen}`);
  const page = async (q) => { const x = await as(f.account, `/api/fleet/v1/hosts/${k.host}/grants${q}`); return x.status === 200 ? x.json.grants.map((s) => Number(s.slice(1))) : errorOf(x); };
  const p1 = await page(""), p2 = await page("?before=25"), p3 = await page("?before=9");
  ok(JSON.stringify(p1) === JSON.stringify(Array.from({ length: 16 }, (_, i) => 25 + i)), "P-8: no cursor: 25-40, head included", p1);
  ok(JSON.stringify(p2) === JSON.stringify(Array.from({ length: 16 }, (_, i) => 9 + i)) && JSON.stringify(p3) === JSON.stringify(Array.from({ length: 8 }, (_, i) => 1 + i)), "P-8: before 25 then before 9", [p2, p3]);
  ok(JSON.stringify([...p3, ...p2, ...p1]) === JSON.stringify(Array.from({ length: 40 }, (_, i) => i + 1)), "P-8: the union is exactly 1-40, no duplicate, nothing omitted");
  ok(JSON.stringify(await page("?after=0")) === JSON.stringify(Array.from({ length: 16 }, (_, i) => 1 + i)) && JSON.stringify(await page("?after=16")) === JSON.stringify(Array.from({ length: 16 }, (_, i) => 17 + i)), "P-8: after 0, then after 16");
  for (const q of ["?before=1&after=1", "?before=0", "?before=01", "?after=9007199254740992", "?x=1", "?before="]) ok((await page(q)) === "bad_form", `P-8: ${q}: bad_form`);
  ok(JSON.stringify(await page("?before=1")) === "[]", "P-8: before the first: an empty page");
  const top = Number.MAX_SAFE_INTEGER;
  await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, ?3, ?4, 'gtop')", f.fleet, k.host, top, rand(32));
  const tp = await as(f.account, `/api/fleet/v1/hosts/${k.host}/grants`);
  ok(tp.json.head === top && tp.json.grants.at(-1) === "gtop", "P-8: head at 2^53 - 1 is on the no-cursor page, with no arithmetic", tp.json?.head);
  ok(errorOf(await as(f.account, `/api/fleet/v1/hosts/${core.newId()}/grants`)) === "not_found" && errorOf(await as(f.account, "/api/fleet/v1/hosts/nope/grants")) === "not_found", "P-8: a host not in the fleet, or not an id: not_found");
  // (SEC H1, #2517: a lineage page has its own bound, LINEAGE_PAGE_BYTES, and is cut by bytes in SQL)
  // a grant at the store's bound, every byte a quote (each escapes to 2): served alone, where the 1 MiB chain bound 500s
  const m = await pairOf(f);
  await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, 1, ?3, ?4)", f.fleet, m.host, rand(32), '"'.repeat(1000000));
  const dense = await as(f.account, `/api/fleet/v1/hosts/${m.host}/grants`);
  ok(dense.status === 200 && dense.json.grants.length === 1 && dense.json.grants[0].length === 1000000 && dense.bytes.length <= LINEAGE_PAGE_BYTES, "P-8: a 1,000,000-byte all-quote grant is served alone, within LINEAGE_PAGE_BYTES", [dense.status, dense.bytes?.length]);
  // 16 grants at the store's bound: each page holds the two that fit, the cursors walk them all, and nothing is lost
  const n = await pairOf(f);
  for (let gen = 1; gen <= 16; gen++) await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, ?3, ?4, ?5)", f.fleet, n.host, gen, rand(32), String.fromCharCode(96 + gen).repeat(1000000));
  const big = async (q) => { const x = await as(f.account, `/api/fleet/v1/hosts/${n.host}/grants${q}`); return x.status === 200 && x.bytes.length <= LINEAGE_PAGE_BYTES ? x.json.grants.map((g) => g.charCodeAt(0) - 96) : `status ${x.status}`; };
  const seen = [];
  let cursor = "";
  for (let i = 0; i < 16; i++) {
    const p = await big(cursor);
    if (!Array.isArray(p) || p.length === 0) break;
    ok(p.length <= 2, "P-8: a page of maximal grants holds at most the two that fit", p);
    seen.unshift(...p);
    if (p[0] === 1) break;
    cursor = `?before=${p[0]}`;
  }
  ok(JSON.stringify(seen) === JSON.stringify(Array.from({ length: 16 }, (_, i) => i + 1)), "P-8: 16 maximal grants paged newest first: exactly 1-16, none lost or repeated", seen);
}

// ---- P-9: isolation between two accounts' fleets
{
  const fa = await created(core.newId()), fb = await created(core.newId());
  const ha = await pairOf(fa), hb = await pairOf(fb);
  await grant(fb, await grantOf(fb, hb, 1, [agentEntry(core.newId())]));
  const ra = await as(fa.account, "/api/fleet/v1/hosts");
  ok(ra.json.hosts.length === 1 && ra.json.hosts[0].host === ha.host, "P-9: A's hosts are A's only");
  ok(errorOf(await as(fa.account, `/api/fleet/v1/hosts/${hb.host}/grants`)) === "not_found", "P-9: B's host through A's session: not_found");
  const ca = core.parseChainPage((await as(fa.account, "/api/fleet/v1/chain")).bytes, -1).entries.map(text);
  ok(ca.every((e) => JSON.parse(e).body.fleet === fa.fleet), "P-9: A's chain is A's entries only");
}

// ---- P-10: the rate, per account, before any fleet data is read
{
  const f = await created(core.newId());
  for (let i = 0; i < 120 - 3; i++) await as(f.account, "/api/fleet/v1/fleet");
  const r = await as(f.account, "/api/fleet/v1/hosts");
  ok(r.status === 429 && JSON.stringify(r.json) === JSON.stringify({ error: "rate", retry_after_s: 60 }), "P-10: request 121 in a minute: rate, retry_after_s 60", r.json);
  ok((await as(core.newId(), "/api/fleet/v1/fleet")).status === 404, "P-10: another account is unaffected");
}

// ---- P-11: /session, the page's re-authentication state (re-auth d2 §2, T6)
{
  const a = core.newId();
  const t0 = Date.now();
  const r = await as(a, "/api/fleet/v1/session", { reauth: t0 - 5000 });
  const t1 = Date.now();
  ok(r.status === 200 && r.cache === "no-store", "P-11: 200, no-store", r);
  ok(JSON.stringify(Object.keys(r.json ?? {}).sort()) === JSON.stringify(["account", "fresh_ms", "fresh_until", "now_ms", "reauth_ms"]), "P-11: exactly account, reauth_ms, now_ms, fresh_ms, fresh_until", r.json);
  ok(r.json?.account === a && r.json?.reauth_ms === t0 - 5000, "P-11: the session's account and its reauth_ms", r.json);
  ok(Number.isSafeInteger(r.json?.now_ms) && r.json.now_ms >= t0 && r.json.now_ms <= t1, "P-11: now_ms is the Worker's clock, an integer", { t0, t1, now: r.json?.now_ms });
  for (const v of [undefined, "null"]) {
    const n = await as(a, "/api/fleet/v1/session", v === undefined ? {} : { reauth: v });
    ok(n.status === 200 && n.json?.reauth_ms === null, `P-11: a session never re-authenticated (${v ?? "absent"}): reauth_ms null`, n.json);
  }
  ok((await as(a, "/api/fleet/v1/session", { reauth: 0 })).json?.reauth_ms === 0, "P-11: reauth_ms 0 is 0, not null");
  for (const v of ["-1", "1.5", "abc"]) ok((await as(a, "/api/fleet/v1/session", { reauth: v })).status === 500, `P-11: a session store giving reauth_ms ${v}: 500, never served`);
  // (fresh_ms is the core's own freshness: an entry signed in exactly fresh_ms ago is accepted by the core's chain rule,
  // one signed in a millisecond earlier is fresh_auth_required)
  const fresh = r.json?.fresh_ms;
  ok(fresh === 900_000, "P-11: fresh_ms 900000 (15 minutes)", fresh);
  const f = await fleetOf().init();
  const g = await core.seal("sb.device-chain.v1", f.sN, f.body("genesis", { device: { id: f.nId, alg: "ed25519", key: core.b64(f.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(f.R.raw) } }), f.N);
  const apply = (now) => core.applyChainEntry(null, g, { aud: AUD, fleet: f.fleet, now, checkAuthTime: true }).then(() => "ok", (e) => e.code);
  const edge = await apply(NOW + fresh), past = await apply(NOW + fresh + 1);
  ok(edge === "ok" && past === "stale_auth", "P-11: the core accepts a sign-in fresh_ms old and refuses one a millisecond older", { edge, past });
}

// ---- R: an append's signed sign-in is the session's own re-authentication (person.ts reauthCovers): the session has a
// reauth_ms, it is fresh, and the entry's auth_time_ms is no later than it. Each refusal is fresh_auth_required with nothing written.
{
  const f = await fleetOf().init();
  const now = Date.now();
  const genesisAt = (t) => core.seal("sb.device-chain.v1", f.sN, { ...f.body("genesis", { device: { id: f.nId, alg: "ed25519", key: core.b64(f.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(f.R.raw) } }), auth_time_ms: t }, f.N);
  const tryAt = async (authTime, reauth) => {
    const before = await snapshot();
    const r = await as(f.account, "/api/fleet/v1/chain", { method: "POST", body: await genesisAt(authTime), ...(reauth === undefined ? {} : { reauth }) });
    return { r, unchanged: (await snapshot()) === before };
  };
  let t = await tryAt(now, undefined);
  ok(t.r.status === 401 && errorOf(t.r) === "fresh_auth_required" && t.unchanged, "R1: a session never re-authenticated (reauth_ms null): fresh_auth_required, nothing written", t.r.json);
  t = await tryAt(now, "null");
  ok(t.r.status === 401 && errorOf(t.r) === "fresh_auth_required" && t.unchanged, "R1: reauth_ms given as null: the same", t.r.json);
  const old = now - W.AUTH_MAX_AGE_MS - 60_000;
  t = await tryAt(old, old);
  ok(t.r.status === 401 && errorOf(t.r) === "fresh_auth_required" && t.unchanged, "R2: a re-authentication older than AUTH_MAX_AGE_MS, the entry signed at it: fresh_auth_required", t.r.json);
  t = await tryAt(now, old);
  ok(t.r.status === 401 && errorOf(t.r) === "fresh_auth_required" && t.unchanged, "R2: a stale re-authentication under an entry claiming a fresh sign-in now: fresh_auth_required (the core's check of the signed value alone would pass it)", t.r.json);
  t = await tryAt(now - 1000, now - 999);
  ok(t.r.status === 401 && errorOf(t.r) === "fresh_auth_required" && t.unchanged, "R3: auth_time_ms 1 ms before the session's re-authentication (an entry made for an earlier sign-in, the session signed in again since): fresh_auth_required, nothing written", t.r.json);
  // (R10: the page names the session it signed for, and it must be this request's own: a wrong account, a reauth_ms
  // other than the session's (the session signed in again since the page read it), or no names at all, is
  // session_changed before anything is read or written)
  {
    const x = await fleetOf().init();
    const at = now - 700;
    const g10 = () => core.seal("sb.device-chain.v1", x.sN, { ...x.body("genesis", { device: { id: x.nId, alg: "ed25519", key: core.b64(x.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(x.R.raw) } }), auth_time_ms: at }, x.N);
    for (const [why, expect] of [["another account named", { account: core.newId(), reauth: at }], ["an older reauth_ms named (the session signed in again since)", { account: x.account, reauth: at - 1 }], ["no names sent", null]]) {
      const b10 = await snapshot();
      const r10 = await as(x.account, "/api/fleet/v1/chain", { method: "POST", body: await g10(), reauth: at, expect });
      ok(r10.status === 409 && errorOf(r10) === "session_changed" && (await snapshot()) === b10, `R10: ${why}: session_changed, nothing written`, r10.json);
    }
    const ok10 = await as(x.account, "/api/fleet/v1/chain", { method: "POST", body: await g10(), reauth: at });
    ok(ok10.status === 200, "R10: the request's own account and reauth_ms named: appended", ok10.json);
  }
  // (R9: an entry made under account A's sign-in, posted under account B's session that re-authenticated later)
  {
    const a9 = await fleetOf().init(), b9 = core.newId();
    const before9 = await snapshot();
    const r9 = await as(b9, "/api/fleet/v1/chain", { method: "POST", body: await core.seal("sb.device-chain.v1", a9.sN, { ...a9.body("genesis", { device: { id: a9.nId, alg: "ed25519", key: core.b64(a9.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(a9.R.raw) } }), auth_time_ms: now - 2000 }, a9.N), reauth: now - 1500 });
    ok(r9.status === 401 && errorOf(r9) === "fresh_auth_required" && (await snapshot()) === before9 && (await all("SELECT account FROM fleet_accounts WHERE fleet = ?1", a9.fleet)).length === 0, "R9: a genesis made for account A's sign-in, posted under account B's session with a later re-authentication: fresh_auth_required, no fleet bound to B", r9.json);
  }
  const g = await fleetOf().init();
  const atBoundary = await as(g.account, "/api/fleet/v1/chain", { method: "POST", body: await core.seal("sb.device-chain.v1", g.sN, { ...g.body("genesis", { device: { id: g.nId, alg: "ed25519", key: core.b64(g.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(g.R.raw) } }), auth_time_ms: now - 500 }, g.N), reauth: now - 500 });
  ok(atBoundary.status === 200, "R3: auth_time_ms exactly the session's reauth_ms (the boundary): appended", atBoundary.json);
  // ---- fresh auth 1a (the security review's rulings): the session's own grant, as stored, is the window. A long grant
  // (a passkey's 8 hours) lets an entry signed at a sign-in 2 hours old in, past the core's fixed 15 minutes, because
  // the service checks it against this session's own grant (reauthCovers) and turns the core's age check off on this
  // path only; the grant's end, End now (NULL), more than 72 hours, or another sign-in time refuse it
  {
    const genesisOf = async (x, at) => core.seal("sb.device-chain.v1", x.sN, { ...x.body("genesis", { device: { id: x.nId, alg: "ed25519", key: core.b64(x.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(x.R.raw) } }), auth_time_ms: at }, x.N);
    const H = 3600_000, re = now - 2 * H;
    const cases = [
      ["an 8-hour grant, the sign-in 2 hours old", re, re + 8 * H, 200, null],
      ["the grant ended a second ago", re, now - 1000, 401, "fresh_auth_required"],
      ["the grant ended by End now (fresh_until NULL)", re, "null", 401, "fresh_auth_required"],
      ["a grant past 72 hours", re, re + 72 * H + 1, 401, "fresh_auth_required"],
      ["an 8-hour grant, the entry signed for another sign-in time", re + 1, re + 8 * H, 401, "fresh_auth_required"],
    ];
    for (const [why, at, fresh, status, err] of cases) {
      const x = await fleetOf().init();
      const before = await snapshot();
      const r = await as(x.account, "/api/fleet/v1/chain", { method: "POST", body: await genesisOf(x, at), reauth: re, fresh });
      ok(r.status === status && errorOf(r) === err && (status === 200 || (await snapshot()) === before), `FA: ${why}: ${status === 200 ? "appended" : "fresh_auth_required, nothing written"}`, r.json);
    }
    const sess = await as(core.newId(), "/api/fleet/v1/session", { reauth: re, fresh: re + 8 * H });
    ok(sess.json?.fresh_ms === 8 * H && sess.json?.fresh_until === re + 8 * H, "FA: /session serves the session's own grant: fresh_ms 8 hours, its fresh_until", sess.json);
    const noGrant = await as(core.newId(), "/api/fleet/v1/session", { reauth: now - 60_000, fresh: "null" });
    ok(noGrant.json?.fresh_ms === 0 && noGrant.json?.fresh_until === null, "FA: a re-authentication without a grant (from before 0022, or End now): fresh_ms 0, so the page asks for a sign-in", noGrant.json);
  }
  const h = await fleetOf().init();
  const before = await snapshot();
  const plusOne = await as(h.account, "/api/fleet/v1/chain", { method: "POST", body: await core.seal("sb.device-chain.v1", h.sN, { ...h.body("genesis", { device: { id: h.nId, alg: "ed25519", key: core.b64(h.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(h.R.raw) } }), auth_time_ms: now - 499 }, h.N), reauth: now - 500 });
  ok(plusOne.status === 401 && errorOf(plusOne) === "fresh_auth_required" && (await snapshot()) === before, "R4: auth_time_ms = reauth_ms + 1: fresh_auth_required, nothing written", plusOne.json);
  // (R6: not only a genesis: an append to an initialized fleet, under a session never re-authenticated or a stale one)
  const k = await fleetOf().init();
  ok((await k.post(await k.genesisBytes())).status === 200, "R6 setup: a fleet with its genesis");
  const policy = async () => k.entry("policy", { policy: { require_native_for_widening: true } });
  for (const [why, reauth] of [["never re-authenticated", "null"], ["re-authenticated more than AUTH_MAX_AGE_MS ago", now - W.AUTH_MAX_AGE_MS - 60_000]]) {
    const b6 = await snapshot();
    const r6 = await k.post(await policy(), k.account, reauth);
    ok(r6.status === 401 && errorOf(r6) === "fresh_auth_required" && (await snapshot()) === b6, `R6: a policy entry appended to an initialized fleet by a session ${why}: fresh_auth_required, nothing written`, r6.json);
  }
  ok((await k.post(await policy())).status === 200, "R6: the same policy entry under a fresh re-authentication: appended");
  // (R7: an entry with no auth_time_ms is bad_form, not a fresh_auth_required from comparing undefined)
  const m = await fleetOf().init();
  const noTime = { ...m.body("genesis", { device: { id: m.nId, alg: "ed25519", key: core.b64(m.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(m.R.raw) } }) };
  delete noTime.auth_time_ms;
  let bytes7;
  try { bytes7 = await core.seal("sb.device-chain.v1", m.sN, noTime, m.N); } catch { bytes7 = core.enc(core.canonText({ v: 1, type: "sb.device-chain.v1", signer: m.sN, body: noTime, sig: "AAAA" })); }
  const b7 = await snapshot();
  const r7 = await as(m.account, "/api/fleet/v1/chain", { method: "POST", body: bytes7, reauth: now });
  ok(r7.status === 400 && errorOf(r7) === "bad_form" && (await snapshot()) === b7, "R7: an entry without auth_time_ms: bad_form, nothing written", r7.json);
}

// ---- G: POST /hosts/<id>/grants (the Dec 11 path: the keys page grants a host it paired). The signer origin only, the
// session the page signed under, the grant's auth_time_ms exactly that session's fresh re-authentication, the account's
// own host, and for now host_engine only; then applyGrant's full verification. Every refusal writes no grant.
{
  const grantsOf = async (f, host) => (await all("SELECT gen FROM fleet_grants WHERE fleet = ?1 AND host = ?2 ORDER BY gen", f.fleet, host)).map((r) => r.gen);
  // (a fleet whose genesis device is BROWSER tier, as the keys page's createFleet makes it, and the default policy)
  const f = await fleetOf().init();
  f.genesisBytes = () => f.entry("genesis", { device: { id: f.nId, alg: "ed25519", key: core.b64(f.N.raw), name: "keys", tier: "browser" }, recovery_key: { alg: "ed25519", key: core.b64(f.R.raw) } });
  const gen0 = await f.post(await f.genesisBytes());
  ok(gen0.status === 200, "G0: a browser-tier genesis (the keys page's)", gen0.json);
  const h = await pairOf(f);
  ok(h.r?.ok === true, "G0: the host paired", h.r);
  const t = Date.now();
  const body = (gen, extra = {}) => ({ fleet: f.fleet, aud: AUD, host: h.host, gen, cert: h.cert, chain_seq: f.seq - 1, at_ms: t - 1000, not_before_ms: t - 61_000,
    not_after_ms: t + 30 * 86_400_000, auth_time_ms: t, agents: [], tags: [], subscriptions: [], offline: { revocation_check_s: 900, horizon_s: 3600 }, host_engine: true, ...extra });
  const sealed = (b, by = f.by) => core.seal("sb.host-grant.v1", by.s, b, by.k);
  const path = `/api/fleet/v1/hosts/${h.host}/grants`;
  const postG = (bytes, o = {}) => as(f.account, o.path ?? path, { method: "POST", body: bytes, reauth: t, ...o });
  const g1 = await sealed(body(1));

  let r = await postG(g1, { publicPath: true });
  ok(r.status === 403 && errorOf(r) === "signer_required" && (await grantsOf(f, h.host)).length === 0, "G1: the public path: signer_required, nothing written", r.json);
  r = await postG(g1, { reauth: undefined });
  ok(r.status === 401 && errorOf(r) === "fresh_auth_required" && (await grantsOf(f, h.host)).length === 0, "G2: a session never re-authenticated: fresh_auth_required", r.json);
  r = await postG(g1, { expect: { reauth: t - 1 } });
  ok(r.status === 409 && errorOf(r) === "session_changed", "G2: the page names another sign-in than this session's: session_changed", r.json);
  r = await postG(g1, { reauth: t + 1, expect: { reauth: t + 1 } });
  ok(r.status === 401 && errorOf(r) === "fresh_auth_required" && (await grantsOf(f, h.host)).length === 0, "G2: auth_time_ms not exactly the session's re-authentication: fresh_auth_required", r.json);
  const old = t - W.AUTH_MAX_AGE_MS - 60_000;
  r = await postG(await sealed(body(1, { auth_time_ms: old })), { reauth: old });
  ok(r.status === 401 && errorOf(r) === "fresh_auth_required" && (await grantsOf(f, h.host)).length === 0, "G2: a stale re-authentication: fresh_auth_required", r.json);

  // (the narrowing: host_engine only)
  r = await postG(await sealed(body(1, { agents: [agentEntry(core.newId())] })));
  ok(r.status === 403 && errorOf(r) === "not_granted" && (await grantsOf(f, h.host)).length === 0, "G3: a grant naming an agent: not_granted (agents come only with the app's transfers)", r.json);
  const noEngine = body(1); delete noEngine.host_engine;
  r = await postG(await sealed(noEngine));
  ok(r.status === 403 && errorOf(r) === "not_granted", "G3: a grant without host_engine: not_granted", r.json);
  r = await postG(await sealed(body(1, { host_engine: false })));
  ok(r.status === 403 && errorOf(r) === "not_granted", "G3: host_engine false: not_granted", r.json);
  r = await postG(await sealed(body(1, { tags: [{ tag: core.newId(), name: "t" }] })));
  ok(r.status === 403 && errorOf(r) === "not_granted", "G3: a grant with a tag: not_granted", r.json);

  // (the account's own host, and exactly the host of the path)
  const other = await pairOf(f);
  r = await postG(g1, { path: `/api/fleet/v1/hosts/${other.host}/grants` });
  ok(r.status === 404 && errorOf(r) === "not_found" && (await grantsOf(f, other.host)).length === 0, "G4: a grant for another host than the path's: not_found", r.json);
  const stranger = await fleetOf().init();
  await stranger.post(await stranger.genesisBytes());
  r = await as(stranger.account, path, { method: "POST", body: g1, reauth: t });
  ok(r.status === 404 && errorOf(r) === "not_found" && (await grantsOf(f, h.host)).length === 0, "G4: another account posting this fleet's grant: not_found", r.json);
  r = await postG(core.enc("{}"));
  ok(r.status === 400 && errorOf(r) === "bad_form", "G5: not a grant: bad_form", r.json);
  r = await postG(new Uint8Array(70_000).fill(32));
  ok(r.status === 413 && errorOf(r) === "limit", "G5: a body over GRANT_POST_MAX: limit", r.json);

  // (the grant itself: accepted, and the host's grant_gen; the same bytes again; gen order)
  r = await postG(g1);
  ok(r.status === 200 && r.json?.gen === 1 && r.json?.reapply === false && JSON.stringify(await grantsOf(f, h.host)) === "[1]", "G6: a host_engine grant by a browser-tier device: 200, gen 1, stored", r.json);
  const hosts = await as(f.account, "/api/fleet/v1/hosts");
  ok(hosts.json?.hosts?.find((x) => x.host === h.host)?.grant_gen === 1, "G6: /hosts shows grant_gen 1", hosts.json);
  r = await postG(g1);
  ok(r.status === 200 && r.json?.reapply === true && JSON.stringify(await grantsOf(f, h.host)) === "[1]", "G7: the same bytes again: 200, reapply, nothing new", r.json);
  r = await postG(await sealed(body(1, { at_ms: t - 2000 })));
  ok(r.status === 409 && errorOf(r) === "stale_generation", "G7: gen 1 again with other bytes: stale_generation", r.json);
  r = await postG(await sealed(body(2)));
  ok(r.status === 200 && r.json?.gen === 2 && JSON.stringify(await grantsOf(f, h.host)) === "[1,2]", "G8: gen 2: 200", r.json);
  r = await postG(await sealed(body(1, { at_ms: t - 3000 })));
  ok(r.status === 409 && errorOf(r) === "stale_generation" && JSON.stringify(await grantsOf(f, h.host)) === "[1,2]", "G8: a lower gen after it: stale_generation", r.json);
  // (a signer that isn't the fleet's device: refused by applyGrant's verification)
  const X = await key();
  r = await postG(await sealed(body(3), { s: { kind: "device", id: core.newId(), alg: "ed25519", key: X.key }, k: X }));
  ok(r.status >= 400 && r.status < 500 && JSON.stringify(await grantsOf(f, h.host)) === "[1,2]", "G9: a grant signed by a key that isn't the fleet's device: refused, nothing written", { status: r.status, json: r.json });
  // (Codex #7863 round 1, #1: an engine-only grant never replaces a grant that lists agents, which it would retire)
  const ha = await pairOf(f);
  const appGrant = await core.seal("sb.host-grant.v1", f.by.s, { ...body(1), host: ha.host, cert: ha.cert, agents: [agentEntry(core.newId())], host_engine: undefined }, f.by.k).catch(() => null)
    ?? await core.seal("sb.host-grant.v1", f.by.s, (() => { const b = { ...body(1), host: ha.host, cert: ha.cert, agents: [agentEntry(core.newId())] }; delete b.host_engine; return b; })(), f.by.k);
  // (applied at t, the time it was made for: NOW, the suite's start, is before its not_before_ms on a slow host)
  ok((await grant(f, appGrant, t)).ok, "G10: (an app grant listing one agent, gen 1, applied as the app's own route applies it)");
  const engineOnly = await core.seal("sb.host-grant.v1", f.by.s, { ...body(2), host: ha.host, cert: ha.cert }, f.by.k);
  r = await postG(engineOnly, { path: `/api/fleet/v1/hosts/${ha.host}/grants` });
  ok(r.status === 403 && errorOf(r) === "not_granted" && JSON.stringify(await grantsOf(f, ha.host)) === "[1]", "G10: an engine-only grant over a grant that lists agents: refused, the agents' grant kept (nothing retired)", r.json);
}

await mf.dispose();
// ---- U: a Worker without FLEET_AUD: the person routes' 503 names it, by name only
{
  const un = worker(["FLEET_DB"], {});
  await run(await un.getD1Database("FLEET_DB"), FLEET_MIGRATIONS);
  const r = await dispatch(un, SITE + "/api/fleet/v1/fleet", { headers: { "x-test-account": "acct" } });
  ok(r.status === 503 && r.headers.get("fleet-unconfigured") === "FLEET_AUD" && (await r.text()) === "", "U-1: no FLEET_AUD: the person route's 503 names FLEET_AUD, nothing else, with an empty body", [r.status, r.headers.get("fleet-unconfigured")]);
  await un.dispose();
}

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
