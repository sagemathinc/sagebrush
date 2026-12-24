// ci: web-sync.1 order=13
// Tests for the fleet Worker (web/cloud/fleet/): the execution-lease endpoint mounted over a real D1 (FLEET_DB) in
// Miniflare, the six-statement batch through D1's own transaction, and every lease checked by the host's verifier. The
// first-lease gate's NULL traps are run against SQLite tables WITHOUT the migration's constraints (node:sqlite), since
// the migration itself refuses the NULLs they need. store.ts is bundled with bun (as the Worker is) to test its units.
//   node web/cloud/fleet/test-fleet.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import * as fleetMirror from "../../workspace/fleet/core/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
// (the mirrored core, with WebCrypto and its bundled schemas, as fleet/install.ts installs them for the Worker)
const core = fleetMirror;
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/fleet.schema.json"), "utf8")), "reasons.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/reasons.json"), "utf8")) };
core.useSchemas((n) => SCHEMAS[n]);
// (store.ts's units, bundled as the Worker bundles them)
const tmp = mkdtempSync(join(tmpdir(), "fleet-store-"));
writeFileSync(join(tmp, "store.mjs"), execFileSync("bun", ["build", join(here, "store.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const { DECISIONS, GATE_MARGIN_MS, GATE_OPEN_SQL, ISSUE_SQL, LEASE_NONCE_KEEP_MS, LEASE_NONCE_SWEEP, LEASE_NONCE_GUARD_MS, LEASE_ISSUE_DEADLINE_MS, LEASE_CLOCK_MARGIN_MS, issueLease, readDecision, bucket, peekBucket, grantedAgentCount, sourceOf, chainPage, CHAIN_READ_BYTES } = await import(pathToFileURL(join(tmp, "store.mjs")).href);
rmSync(tmp, { recursive: true, force: true });
const AUD = "https://dev.sagebrush.space";
const SITE = "https://fleet.test";
const BOOT = "0f6c2b5e-8d3a-4c1e-9b7f-2a4d6e8f0a1c";
/** A migration's statements: split on ";", except inside a trigger's BEGIN ... END (migration 0015 has one). */
function statementsOfSql(src) {
  const out = []; let cur = "", depth = 0;
  for (const part of src.replace(/--[^\n]*/g, "").split(";")) {
    cur = cur ? `${cur};${part}` : part;
    depth += (part.match(/\bBEGIN\b/gi) ?? []).length;
    if (/^\s*END\s*$/i.test(part)) depth--;
    if (depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; }
  }
  return out;
}
const MIGRATION = readFileSync(join(here, "migrations/0001_fleet_leases.sql"), "utf8");
const TTL = core.LEASE_TTL_MS, MARGIN = core.LEASE_GATE_MARGIN_MS;
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++));

// ---- the fleet: a native device, its chain with a pinned lease key, two hosts, one agent bound to host A
const fleet = core.newId(), agent = core.newId(), hostA = core.newId(), hostB = core.newId(), nId = core.newId(), lId = core.newId();
const N = await key(), R = await key(), L = await key();
const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
const entries = [];
let chain = null;
const push = async (op, extra) => {
  const body = { fleet, aud: AUD, seq: chain ? chain.seq + 1 : 0, prev: chain ? chain.head : "", op, at_ms: 1, auth_time_ms: 1, ...extra };
  const bytes = await core.seal("sb.device-chain.v1", sN, body, N);
  chain = (await core.applyChainEntry(chain, bytes, { aud: AUD, fleet })).state;
  entries.push(new TextDecoder().decode(bytes));
};
await push("genesis", { device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } });
await push("lease-key", { lease_key: { id: lId, alg: "ed25519", key: core.b64(L.raw) } });
const hosts = {};
for (const h of [hostA, hostB]) {
  const H = await key();
  hosts[h] = { H, fingerprint: core.b64(await core.hostFingerprint(h, H.raw, new Uint8Array(32).fill(seedN++))) };
}

// ---- the Worker in Miniflare, with the migration applied
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"],
    bindings: { FLEET_AUD: AUD, LEASE_KEY_ID: lId, LEASE_KEY_SEED: core.b64(new Uint8Array(32).fill(3)) } }],
}));
const db = await mf.getD1Database("FLEET_DB");
// (comments stripped first: a comment may hold a ";")
for (const stmt of MIGRATION.replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
// (and the lease nonces' floor, which the lease batch reads, #2539 SEC hold)
for (const stmt of statementsOfSql(readFileSync(join(here, "migrations/0015_fleet_lease_nonce_floor.sql"), "utf8"))) await db.prepare(stmt).run();
// (and the gpu-course liveness table, which the sweep before every fleet route reads)
for (const stmt of statementsOfSql(readFileSync(join(here, "migrations/0019_fleet_host_liveness.sql"), "utf8"))) await db.prepare(stmt).run();
const exec = (sql, ...v) => db.prepare(sql).bind(...v).run();
const all = async (sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
const reset = async () => {
  for (const t of ["fleet_hosts", "fleet_agents", "fleet_chain_entries", "lease_pending", "lease_nonces", "lease_clock", "fleet_bucket_hits"]) await exec(`DELETE FROM ${t}`);
  await exec("UPDATE lease_nonce_floor SET cut = 0");
  for (const [i, e] of entries.entries()) await exec("INSERT INTO fleet_chain_entries (fleet, seq, bytes) VALUES (?1, ?2, ?3)", fleet, i, e);
  for (const h of [hostA, hostB]) await exec("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)", h, fleet, core.b64(hosts[h].H.raw), hosts[h].fingerprint);
  await exec("INSERT INTO fleet_agents (agent, fleet, host, entry_gen, revoked) VALUES (?1, ?2, ?3, 3, 0)", agent, fleet, hostA);
};
// (the lease key's seed is fill(3): the third key made above is R's... so derive the Worker's from its own seed)
const LK = await core.keyFromSeed(new Uint8Array(32).fill(3));
if (core.b64(LK.raw) !== core.b64(L.raw)) {
  // pin the chain's lease key to the Worker's: rebuild the lease-key entry with LK
  entries.length = 1; chain = (await core.replayChain([core.enc(entries[0])], { aud: AUD, fleet }));
  await push("lease-key", { lease_key: { id: lId, alg: "ed25519", key: core.b64(LK.raw) } });
}

/** A host's request: its bytes and the outstanding entry it keeps (the hash computed the host's way). */
let nonceN = 0;
const request = async (h = hostA, extra = {}) => {
  const hs = { kind: "host", id: h, alg: "ed25519", key: hosts[h].H.key };
  const body = { fleet, aud: AUD, agent, host: h, gen: 3, nonce: core.b64(new Uint8Array(16).fill(++nonceN & 255).map((x, i) => (i === 0 ? nonceN >> 8 : x))), boot_id: BOOT, at_ms: Date.now(), ...extra };
  const bytes = await core.seal("sb.lease-request.v1", hs, body, hosts[h].H);
  return { bytes, body, outstanding: { request: await core.sha256b64(core.signedBytes("sb.lease-request.v1", hs, body)), agent, gen: body.gen, nonce: body.nonce, boot_id: BOOT } };
};
const send = (bytes, change) => dispatch(mf, SITE + "/api/fleet/v1/host/lease", { method: "POST", body: bytes,
  headers: { "cf-connecting-ip": "198.51.100.7", ...(change ? { "x-test-before-issue": change } : {}) } });
const errorOf = async (r) => { const t = await r.text(); try { return JSON.parse(t).error; } catch { return `status ${r.status} ${t.slice(0, 80)}`; } };
const hostAccepts = async (r, q, h = hostA) => {
  if (r.status !== 200) return `status ${r.status} ${await r.text()}`;
  try { await core.verifyExecutionLease(new Uint8Array(await r.arrayBuffer()), { aud: AUD, fleet, chain, host: h, hostKey: hosts[h].fingerprint, outstanding: q.outstanding }); return "ok"; }
  catch (e) { return e.code ?? String(e); }
};
const rows = async () => ({ nonces: (await all("SELECT COUNT(*) n FROM lease_nonces"))[0].n, clock: await all("SELECT agent, host, expires_at, gen FROM lease_clock ORDER BY host"), pending: (await all("SELECT COUNT(*) n FROM lease_pending"))[0].n });

// ---- F-0: the Worker reaches the fleet core only through its installer, from server.ts; nothing else here names it
{
  const { readdirSync } = await import("node:fs");
  const named = readdirSync(here).filter((f) => /\.(?:ts|mjs)$/.test(f) && !/^test-/.test(f))
    .filter((f) => /fleet\/(?:core|install)/.test(readFileSync(join(here, f), "utf8").replace(/\/\/[^\n]*/g, "")));
  ok(JSON.stringify(named) === '["server.ts"]', "F-0: only server.ts imports the fleet core, and only through fleet/install.ts", named);
  ok(/import \{ fleetCore \} from "\.\.\/\.\.\/workspace\/fleet\/install\.ts";/.test(readFileSync(join(here, "server.ts"), "utf8")) && !/fleet\/core/.test(readFileSync(join(here, "server.ts"), "utf8")), "F-0: server.ts's one core import is the installer");
}

// ---- F-1: a renewal, verified by the host; the clock is the decision's time + ttl
await reset();
{
  const q = await request(), before = Date.now();
  ok((await hostAccepts(await send(q.bytes), q)) === "ok", "F-1: a renewal through the real batch: the host's own verifier accepts the lease");
  const r = await rows();
  ok(r.nonces === 1 && r.clock.length === 1 && r.clock[0].expires_at >= before + TTL && r.clock[0].expires_at <= Date.now() + TTL, "F-1: one nonce spent, the grant clock at the issue time + ttl", r);
  // a copy of the same request: the ordinary replay, nothing else written
  ok((await errorOf(await send(q.bytes))) === "replay", "F-2: the same request again is replay");
  ok(JSON.stringify(await rows()) === JSON.stringify(r), "F-2: and writes nothing", await rows());
}

// ---- F-3: two concurrent copies: one lease, one replay, one clock update
await reset();
{
  const q = await request();
  const rs = await Promise.all([send(q.bytes), send(q.bytes)]);
  ok(rs.map((r) => r.status).sort().join() === "200,409", "F-3: two concurrent copies: one 200, one 409", rs.map((r) => r.status));
  ok((await rows()).clock.length === 1, "F-3: one clock row");
}

// ---- F-4: the transaction's refusals: each leaves only its nonce (SEC H1, H2; revocation, generation)
const refusals = [
  ["H1: no agent row", async () => exec("DELETE FROM fleet_agents"), "not_granted"],
  ["H2: the host now in another fleet", async () => exec("UPDATE fleet_hosts SET fleet = ?1 WHERE host = ?2", core.newId(), hostA), "unknown_host"],
  ["H2: the agent of another fleet", async () => exec("UPDATE fleet_agents SET fleet = ?1", core.newId()), "not_granted"],
  ["the agent revoked", async () => exec("UPDATE fleet_agents SET revoked = 1"), "agent_revoked"],
  ["the agent bound elsewhere", async () => exec("UPDATE fleet_agents SET host = ?1", hostB), "not_granted"],
  ["a stale generation", async () => exec("UPDATE fleet_agents SET entry_gen = 4"), "stale_generation"],
];
for (const [name, set, code] of refusals) {
  await reset();
  await set();
  const q = await request();
  const got = await errorOf(await send(q.bytes));
  // (a host in another fleet is refused before the batch too, by the handler's own read: no nonce then)
  const r = await rows();
  ok(got === code, `F-4 ${name}: ${code}`, got);
  ok(r.clock.length === 0 && r.pending === 0 && r.nonces <= 1, `F-4 ${name}: only the nonce row, if any`, r);
}

// ---- F-5: the first-lease gate after a move, strict, through the real batch
// (through the Worker its own clock decides, so the boundary is approached by seconds here; the exact -1 / 0 / +1 ms
// boundary is F-9's, on the very fragment the batch runs)
for (const [dt, want] of [[-5000, "not_granted"], [5000, "ok"]]) {
  await reset();
  const q0 = await request();
  await send(q0.bytes);
  const [{ expires_at: e }] = await all("SELECT expires_at FROM lease_clock");
  // the move A -> B, applied (its own batch, by the transfer writer; written directly here)
  await exec("UPDATE fleet_agents SET host = ?1, entry_gen = 7", hostB);
  await exec("INSERT INTO lease_pending (agent, from_host, to_host, transfer, acked) VALUES (?1, ?2, ?3, ?4, 0)", agent, hostA, hostB, core.b64(new Uint8Array(32).fill(5)));
  // (the clock row is moved so that the batch's now is about expires_at + MARGIN + dt)
  await exec("UPDATE lease_clock SET expires_at = ?1 WHERE host = ?2", Date.now() - MARGIN - dt, hostA);
  const q = await request(hostB, { gen: 7 });
  const r = await send(q.bytes);
  const got = r.status === 200 ? await hostAccepts(r, q, hostB) : await errorOf(r);
  ok(got === want, `F-5 the gate at expires_at + 5 min ${dt > 0 ? "+" : ""}${dt} ms: ${want}`, got);
  if (want === "ok") ok((await rows()).pending === 0, "F-5: the first lease ends the pending gate");
}

// ---- F-6: step 5's strict reading (SEC H4)
const L1 = core.newId(), L2 = core.newId();
ok(JSON.stringify(readDecision([{ lease_id: L1, decided: "ok" }], L1)) === '{"ok":true}', "F-6: our row, ok");
ok(JSON.stringify(readDecision([{ lease_id: L2, decided: "ok" }], L1)) === '{"refused":"replay"}', "F-6: another lease_id is the ordinary replay");
ok(JSON.stringify(readDecision([{ lease_id: L1, decided: "stale_generation" }], L1)) === '{"refused":"stale_generation"}', "F-6: our row, refused");
for (const [name, rs] of [["no row", []], ["two rows", [{ lease_id: L1, decided: "ok" }, { lease_id: L1, decided: "ok" }]], ["a NULL decision", [{ lease_id: L1, decided: null }]],
  ["an unknown decision", [{ lease_id: L1, decided: "maybe" }]], ["a malformed lease_id", [{ lease_id: "x", decided: "ok" }]], ["not an array", null]]) {
  let threw = false;
  try { readDecision(rs, L1); } catch { threw = true; }
  ok(threw, `F-6: ${name} throws (the handler answers 503, unsigned)`);
}
ok(JSON.stringify(DECISIONS) === JSON.stringify(["ok", "unknown_host", "host_revoked", "agent_revoked", "not_granted", "stale_generation"]), "F-6: the closed decision set");

// ---- F-7: the safe-integer bound, checked before any batch, without a rounded sum
{
  let batches = 0;
  const fake = { prepare: () => ({ bind: () => ({}) }), batch: async () => { batches++; return []; } };
  const d = (now, ttl_ms) => ({ fleet, agent, host: hostA, host_key: "x", gen: 3, nonce: "n", request: "r", lease_id: L1, ttl_ms, now });
  let threw = false;
  try { await issueLease(fake, d(Number.MAX_SAFE_INTEGER - TTL + 1, TTL)); } catch { threw = true; }
  ok(threw && batches === 0, "F-7: now = MAX_SAFE - ttl + 1 is refused before the batch");
  try { await issueLease(fake, d(Number.MAX_SAFE_INTEGER - TTL, TTL)); } catch { /* (the fake's empty result: step 5 throws) */ }
  ok(batches === 1, "F-7: now = MAX_SAFE - ttl reaches the batch");
}

// ---- F-8: the migration refuses NULLs, coerced types and out-of-range values
await reset();
for (const [name, sql, v] of [
  ["acked NULL", "INSERT INTO lease_pending (agent, from_host, to_host, transfer, acked) VALUES (?1, ?2, ?3, ?4, NULL)", [agent, hostA, hostB, core.b64(new Uint8Array(32))]],
  ["acked 2", "INSERT INTO lease_pending (agent, from_host, to_host, transfer, acked) VALUES (?1, ?2, ?3, ?4, 2)", [agent, hostA, hostB, core.b64(new Uint8Array(32))]],
  ["expires_at NULL", "INSERT INTO lease_clock (agent, host, expires_at, lease_id, gen, request) VALUES (?1, ?2, NULL, ?3, 1, ?4)", [agent, hostA, L1, core.b64(new Uint8Array(32))]],
  // (STRICT converts a text like '5' losslessly to the integer 5, which is not corruption; a non-number is refused)
  ["expires_at as a non-numeric text", "INSERT INTO lease_clock (agent, host, expires_at, lease_id, gen, request) VALUES (?1, ?2, 'soon', ?3, 1, ?4)", [agent, hostA, L1, core.b64(new Uint8Array(32))]],
  ["expires_at past 2^53 - 1", "INSERT INTO lease_clock (agent, host, expires_at, lease_id, gen, request) VALUES (?1, ?2, 9007199254740992, ?3, 1, ?4)", [agent, hostA, L1, core.b64(new Uint8Array(32))]],
  ["revoked NULL", "UPDATE fleet_hosts SET revoked = NULL", []],
  ["a decision outside the set", "INSERT INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) VALUES (?1, ?2, ?3, 'maybe', 1, 2)", [hostA, core.b64(new Uint8Array(16)), L1]],
]) {
  let threw = false;
  try { await exec(sql, ...v); } catch { threw = true; }
  ok(threw, `F-8: the migration refuses ${name}`);
}

// ---- F-9: the gate is one fragment, in the decision verbatim, and closed by construction on NULLs
ok(ISSUE_SQL.decide.includes(GATE_OPEN_SQL), "F-9: the decision uses GATE_OPEN_SQL verbatim");
ok(GATE_MARGIN_MS === core.LEASE_GATE_MARGIN_MS, "F-9: the store's margin is the core's");
{
  // (tables WITHOUT the migration's constraints, so the NULL traps can be set up at all)
  const s = new DatabaseSync(":memory:");
  s.run = (sql) => s.exec(sql);
  s.run("CREATE TABLE lease_pending (agent, from_host, to_host, transfer, acked)");
  s.run("CREATE TABLE lease_clock (agent, host, expires_at, lease_id, gen, request)");
  const gate = (now) => s.prepare(`SELECT ${GATE_OPEN_SQL.replaceAll("?8", "?1")} AS open FROM lease_pending p`).get(now)?.open;
  s.run("INSERT INTO lease_pending VALUES ('a', 'A', 'B', 't', NULL)");
  s.run("INSERT INTO lease_clock VALUES ('a', 'A', 1000, 'l', 1, 'r')");
  ok(gate(1000 + MARGIN - 1) === 0, "F-9: acked NULL, a clock row, now = expires_at + margin - 1: closed");
  ok(gate(1000 + MARGIN) === 0, "F-9: at exactly expires_at + margin: closed (strict, never NULL)", gate(1000 + MARGIN));
  ok(gate(1000 + MARGIN + 1) === 1, "F-9: and open 1 ms after the margin");
  s.run("UPDATE lease_clock SET expires_at = NULL");
  ok(gate(1e15) === 0, "F-9: expires_at NULL: closed, at any time", gate(1e15));
  s.run("UPDATE lease_pending SET acked = 1");
  ok(gate(0) === 1, "F-9: a recorded ack opens it");
  s.run("DELETE FROM lease_clock"); s.run("UPDATE lease_pending SET acked = 0");
  ok(gate(0) === 1, "F-9: no clock row (the old host never held a lease): open");
  // the naive form, for contrast: UNKNOWN (NULL) where the fragment says 0
  s.run("INSERT INTO lease_clock VALUES ('a', 'A', 1000, 'l', 1, 'r')"); s.run("UPDATE lease_pending SET acked = NULL");
  const naive = s.prepare("SELECT NOT (p.acked OR (SELECT expires_at FROM lease_clock c WHERE c.agent = p.agent) IS NULL OR ?1 > (SELECT expires_at FROM lease_clock c WHERE c.agent = p.agent) + 300000) AS closed FROM lease_pending p").get(1000)?.closed;
  ok(naive === null, "F-9: (control) the naive NOT(...) form is NULL here, which a WHERE would read as not closed", naive);
}

// ---- F-11: the grant clock keeps the max through the real upsert: a later grant ending earlier never pulls it back
await reset();
{
  const q0 = await request();
  await send(q0.bytes);
  const far = Date.now() + 10 * TTL;
  await exec("UPDATE lease_clock SET expires_at = ?1", far);
  const q = await request();
  ok((await hostAccepts(await send(q.bytes), q)) === "ok", "F-11: a renewal under a longer standing expiry");
  ok((await all("SELECT expires_at FROM lease_clock"))[0].expires_at === far, "F-11: the expiry stays the max", await all("SELECT expires_at FROM lease_clock"));
}

// ---- F-12: state moved AFTER the handler's own reads and BEFORE the batch: the batch's re-reads decide (TESTS),
// each leaving only the nonce
for (const [change, code] of [["host-fleet", "unknown_host"], ["host-revoked", "host_revoked"], ["host-repaired", "not_granted"], ["agent-gone", "not_granted"], ["agent-moved", "not_granted"]]) {
  await reset();
  const q = await request();
  const r = await send(q.bytes, change);
  const got = await errorOf(r);
  const after = await rows();
  ok(got === code, `F-12 ${change} between the handler's read and the batch: ${code}`, got);
  ok(after.nonces === 1 && after.clock.length === 0 && after.pending === 0, `F-12 ${change}: the nonce row only`, after);
}

// ---- F-13: the other order: the batch first, then the change: the lease stands, recorded, and the next renewal is refused
// (a re-pairing replaces the host's signing key with its fingerprint: the old key's requests no longer verify)
const repair = await key();
for (const [sql, code] of [["UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1", "host_revoked"],
  [`UPDATE fleet_hosts SET sign_key = '${core.b64(repair.raw)}', fingerprint = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' WHERE host = ?1`, "bad_signature"]]) {
  await reset();
  const q = await request();
  ok((await hostAccepts(await send(q.bytes), q)) === "ok", "F-13: the renewal before the change is granted");
  await exec(sql, hostA);
  ok((await rows()).clock.length === 1, "F-13: and its grant clock stands");
  const got = await errorOf(await send((await request()).bytes));
  ok(got === code, `F-13: the next renewal after the change: ${code}`, String(got));
}

// ---- F-14: a failure at each statement of the batch rolls the whole batch back: 503, unsigned, nothing written
for (const [name, trigger, setup] of [
  ["the nonce reservation", "CREATE TRIGGER t_fail BEFORE INSERT ON lease_nonces BEGIN SELECT RAISE(ABORT, 'injected'); END", null],
  ["the decision", "CREATE TRIGGER t_fail BEFORE UPDATE ON lease_nonces BEGIN SELECT RAISE(ABORT, 'injected'); END", null],
  ["the clock's insert", "CREATE TRIGGER t_fail BEFORE INSERT ON lease_clock BEGIN SELECT RAISE(ABORT, 'injected'); END", null],
  ["the clock's update", "CREATE TRIGGER t_fail BEFORE UPDATE ON lease_clock BEGIN SELECT RAISE(ABORT, 'injected'); END", "renewed"],
  ["the pending gate's settle", "CREATE TRIGGER t_fail BEFORE DELETE ON lease_pending BEGIN SELECT RAISE(ABORT, 'injected'); END", "moved"],
  ["the nonce sweep", "CREATE TRIGGER t_fail BEFORE DELETE ON lease_nonces BEGIN SELECT RAISE(ABORT, 'injected'); END", "expired"],
  ["the nonce floor", "CREATE TRIGGER t_fail BEFORE UPDATE ON lease_nonce_floor BEGIN SELECT RAISE(ABORT, 'injected'); END", "expired"],
]) {
  await reset();
  let q = await request();
  if (setup === "renewed") await send((await request()).bytes);
  if (setup === "moved") {
    await exec("UPDATE fleet_agents SET host = ?1, entry_gen = 7", hostB);
    await exec("INSERT INTO lease_pending (agent, from_host, to_host, transfer, acked) VALUES (?1, ?2, ?3, ?4, 1)", agent, hostA, hostB, core.b64(new Uint8Array(32).fill(5)));
    q = await request(hostB, { gen: 7 });
  }
  if (setup === "expired") await exec("INSERT INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) VALUES (?1, ?2, ?3, 'ok', 1, 2)", hostA, core.b64(new Uint8Array(16).fill(9)), core.newId());
  const before = await rows();
  await exec(trigger);
  const r = await send(q.bytes);
  ok(r.status === 503 && (await r.arrayBuffer()).byteLength === 0, `F-14 a failure at ${name}: 503, unsigned`, r.status);
  await exec("DROP TRIGGER t_fail");
  ok(JSON.stringify(await rows()) === JSON.stringify(before), `F-14 a failure at ${name}: the batch rolled back whole`, { before, after: await rows() });
}

// ---- F-15: any one of the seven statements failing, the read, the sweep and the floor included, rolls back nonce, clock,
// pending and floor: the store throws (the handler's 503) and nothing changed. (A statement is swapped for one that fails at
// run time; an expired nonce is present, so the sweep and the floor would change something.)
const floorNow = async () => (await all("SELECT cut FROM lease_nonce_floor WHERE id = 1"))[0].cut;
ok(ISSUE_SQL && Object.keys(ISSUE_SQL).length === 7, "F-15: the batch has seven statements", Object.keys(ISSUE_SQL));
for (let failAt = 0; failAt < 7; failAt++) {
  await reset();
  await exec("INSERT INTO lease_pending (agent, from_host, to_host, transfer, acked) VALUES (?1, ?2, ?3, ?4, 1)", agent, hostB, hostA, core.b64(new Uint8Array(32)));
  await exec("INSERT INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) VALUES (?1, ?2, ?3, 'ok', 1, 2)", hostB, core.b64(new Uint8Array(16).fill(13)), core.newId());
  const q = await request();
  const d = { fleet, agent, host: hostA, host_key: hosts[hostA].fingerprint, gen: 3, nonce: q.body.nonce, request: q.outstanding.request, lease_id: core.newId(), ttl_ms: TTL, now: Date.now() };
  const before = JSON.stringify({ ...(await rows()), floor: await floorNow() });
  const injected = { prepare: (s) => db.prepare(s), batch: (stmts) => { const broken = [...stmts]; broken[failAt] = db.prepare("SELECT json_extract('broken', '$')"); return db.batch(broken); } };
  let threw = false;
  try { await issueLease(injected, d); } catch { threw = true; }
  ok(threw && JSON.stringify({ ...(await rows()), floor: await floorNow() }) === before, `F-15: statement ${failAt + 1} failing rolls back nonce, clock, pending and floor`, await rows());
}

// ---- F-16 (B08 F1): the batch deletes expired lease nonces: a row older than LEASE_NONCE_KEEP_MS goes, one exactly that
// old stays, at most LEASE_NONCE_SWEEP go in one decision (the oldest first), and a nonce inside the window is still a replay
await reset();
{
  ok(LEASE_NONCE_KEEP_MS === core.NONCE_KEEP_MS && LEASE_NONCE_KEEP_MS === 1_200_000, "F-16: the store's nonce retention is the core's NONCE_KEEP_MS", LEASE_NONCE_KEEP_MS);
  ok(LEASE_NONCE_SWEEP === 16, "F-16: one decision sweeps at most 16 expired rows", LEASE_NONCE_SWEEP);
  const now = Date.now(), cut = now - LEASE_NONCE_KEEP_MS;
  const put = (i, created) => exec("INSERT INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) VALUES (?1, ?2, ?3, 'ok', ?4, 2)", hostB, core.b64(new Uint8Array(16).fill(7).map((x, k) => (k === 0 ? i : x))), core.newId(), created);
  for (let i = 0; i < 20; i++) await put(i, cut - 100 + i); // (20 expired: created_ms from cut - 100 to cut - 81)
  await put(200, cut); // (exactly LEASE_NONCE_KEEP_MS old: kept)
  const left = async () => (await all("SELECT created_ms FROM lease_nonces WHERE host = ?1 ORDER BY created_ms", hostB)).map((r) => r.created_ms);
  // (the store's batch with a fixed now, as the handler calls it)
  const decide = async (nonce, leaseId = core.newId()) => issueLease(db, { fleet, agent, host: hostA, host_key: hosts[hostA].fingerprint, gen: 3, nonce, request: core.b64(new Uint8Array(32).fill(1)), lease_id: leaseId, ttl_ms: TTL, now });
  const n1 = core.b64(new Uint8Array(16).fill(41)), n2 = core.b64(new Uint8Array(16).fill(42));
  ok((await decide(n1)).ok === true, "F-16: a decision with expired rows present is granted");
  const after = await left();
  ok(after.length === 5 && after[0] === cut - 100 + 16 && after.at(-1) === cut, "F-16: the 16 oldest expired rows went; the other 4 and the row exactly at the cut stayed", after);
  ok((await all("SELECT COUNT(*) n FROM lease_nonces WHERE host = ?1 AND nonce = ?2", hostA, n1))[0].n === 1, "F-16: the decision's own nonce is kept");
  ok((await decide(n2)).ok === true && JSON.stringify(await left()) === JSON.stringify([cut]), "F-16: the next decision takes the last 4; the row at the cut stays", await left());
  ok((await decide(n1)).refused === "replay", "F-16: a nonce inside the window is still refused as a replay");
  // (and through the handler: a resent request inside the window is a replay)
  const q = await request();
  ok((await hostAccepts(await send(q.bytes), q)) === "ok" && (await errorOf(await send(q.bytes))) === "replay", "F-16: through the endpoint, a resent request is refused as a replay");
}

// ---- F-17 (#2539 SEC hold): a copy of a decided request that reaches its batch after another decision swept the original
// nonce row writes nothing and gets no lease: the floor (the newest sweep cut) refuses its reserve. Two ways there: a batch
// queued in D1 (its `now` is old when it runs), and a request stalled past the issue deadline (refused before its batch)
await reset();
{
  ok(LEASE_ISSUE_DEADLINE_MS === 60_000 && LEASE_CLOCK_MARGIN_MS === 60_000 && LEASE_NONCE_GUARD_MS === 2 * core.LEASE_SKEW_MS + LEASE_ISSUE_DEADLINE_MS + LEASE_CLOCK_MARGIN_MS, "F-17: the guard is 2 x the core's skew plus the issue deadline plus the clock margin", { LEASE_NONCE_GUARD_MS });
  ok(LEASE_NONCE_GUARD_MS < LEASE_NONCE_KEEP_MS, "F-17: the guard is inside the retention window, so a timely batch always passes the floor");
  const MIN = 60_000, T = Date.now() + 30 * 24 * 60 * MIN; // (a clock of its own, well past every other row's)
  const floor = async () => (await all("SELECT cut FROM lease_nonce_floor WHERE id = 1"))[0].cut;
  const clockRow = async () => (await all("SELECT lease_id, expires_at FROM lease_clock WHERE agent = ?1 AND host = ?2", agent, hostA))[0] ?? null;
  const at = (now, nonce, leaseId = core.newId()) => issueLease(db, { fleet, agent, host: hostA, host_key: hosts[hostA].fingerprint, gen: 3, nonce, request: core.b64(new Uint8Array(32).fill(2)), lease_id: leaseId, ttl_ms: TTL, now });
  const N = core.b64(new Uint8Array(16).fill(61)), other = (i) => core.b64(new Uint8Array(16).fill(70 + i));
  ok((await at(T, N)).ok === true, "F-17: the original request is granted at T");
  ok(await floor() === T - LEASE_NONCE_KEEP_MS, "F-17: its sweep raised the floor to its cut", await floor());
  // (a copy whose batch runs while the original row is still there: the replay)
  ok((await at(T + 11 * MIN, N)).refused === "replay", "F-17: a copy at T + 11 min with the row still there: replay");
  // (another decision at T + 21 min: its sweep takes the original row, and the floor rises to T + 1 min)
  ok((await at(T + 21 * MIN, other(1))).ok === true, "F-17: another decision at T + 21 min");
  ok((await all("SELECT COUNT(*) n FROM lease_nonces WHERE host = ?1 AND nonce = ?2", hostA, N))[0].n === 0 && await floor() === T + MIN, "F-17: its sweep took the original row; the floor is T + 1 min", await floor());
  const before = await clockRow();
  // (the D1-queued copy: sampled its now at T + 11 min, the latest a timely copy can, but its batch runs only now)
  let threw = null;
  try { await at(T + 11 * MIN, N); } catch (e) { threw = String(e?.message ?? e); }
  ok(threw !== null && /not exactly one row/.test(threw), "F-17: the queued copy's batch writes no nonce, so the handler answers 503 unsigned", threw);
  ok((await all("SELECT COUNT(*) n FROM lease_nonces WHERE host = ?1 AND nonce = ?2", hostA, N))[0].n === 0 && JSON.stringify(await clockRow()) === JSON.stringify(before), "F-17: nothing written: no nonce row, the grant clock unchanged");
  // (the floor's edge: a batch whose now is exactly the guard above the floor is refused; one ms later it reserves)
  const edge = T + MIN + LEASE_NONCE_GUARD_MS;
  let edgeThrew = false;
  try { await at(edge, other(2)); } catch { edgeThrew = true; }
  ok(edgeThrew, "F-17: now - guard equal to the floor: refused (strict <)");
  ok((await at(edge + 1, other(3))).ok === true, "F-17: one ms later: granted");
  // (the floor never goes down: a granted decision whose own cut is below it leaves it where it is)
  const f0 = await floor();
  ok((await at(f0 + 15 * MIN, other(4))).ok === true && await floor() === f0, "F-17: a decision whose cut is below the floor is granted and leaves the floor", { f0, now: await floor() });
}

// ---- F-19 (#2688 SEC hold): an older Worker's reserve can never recreate a swept nonce: after migration 0015, the prior
// batch (its reserve verbatim, with no floor and no v = 2) fails whole, whether its request was in flight, served by
// a version still propagating, or rolled back to; nothing is written and no lease is decided
await reset();
{
  const MIN = 60_000, T = Date.now() + 40 * 24 * 60 * MIN;
  const at = (now, nonce) => issueLease(db, { fleet, agent, host: hostA, host_key: hosts[hostA].fingerprint, gen: 3, nonce, request: core.b64(new Uint8Array(32).fill(2)), lease_id: core.newId(), ttl_ms: TTL, now });
  const N = core.b64(new Uint8Array(16).fill(91));
  ok((await at(T, N)).ok === true, "F-19: the original is granted at T (new SQL)");
  ok((await at(T + 21 * MIN, core.b64(new Uint8Array(16).fill(92)))).ok === true, "F-19: a later decision sweeps the original row and raises the floor");
  const count = async () => (await all("SELECT COUNT(*) n FROM lease_nonces WHERE host = ?1 AND nonce = ?2", hostA, N))[0].n;
  ok(await count() === 0, "F-19: the original row is gone");
  // (the reserve of the Worker before this change, verbatim, then its whole batch as it ran it)
  const PRIOR_RESERVE = "INSERT OR IGNORE INTO lease_nonces (host, nonce, lease_id, decided, created_ms) VALUES (?1, ?2, ?3, NULL, ?4)";
  let refused = null;
  try { await exec(PRIOR_RESERVE, hostA, N, core.newId(), T + 22 * MIN); } catch (e) { refused = String(e?.message ?? e); }
  ok(refused !== null && /only the floor-gated reserve/.test(refused) && await count() === 0, "F-19: the prior reserve is refused by the trigger and recreates nothing", refused);
  const before = JSON.stringify(await rows());
  const L = core.newId(), now = T + 22 * MIN;
  let batchRefused = false;
  try {
    await db.batch([
      db.prepare(PRIOR_RESERVE).bind(hostA, N, L, now),
      db.prepare(ISSUE_SQL.decide).bind(hostA, N, L, fleet, agent, hosts[hostA].fingerprint, 3, now),
      db.prepare(ISSUE_SQL.clock).bind(hostA, N, L, null, agent, null, 3, now, TTL, core.b64(new Uint8Array(32).fill(3))),
      db.prepare(ISSUE_SQL.settle).bind(hostA, N, L, null, agent),
      db.prepare(ISSUE_SQL.read).bind(hostA, N),
    ]);
  } catch { batchRefused = true; }
  ok(batchRefused && JSON.stringify(await rows()) === before && await count() === 0, "F-19: the prior Worker's whole batch fails: no nonce, no clock, nothing written (503 unsigned)");
  // (and with v given but not 2, or NULL explicitly: refused too)
  for (const v of [null, 1, 3]) {
    let r = false;
    try { await exec("INSERT INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) VALUES (?1, ?2, ?3, NULL, ?4, ?5)", hostA, N, core.newId(), now, v); } catch { r = true; }
    ok(r && await count() === 0, `F-19: an insert with v = ${v} is refused`);
  }
}

// ---- F-18 (#2539 SEC hold): the issue deadline through the endpoint: a request that took longer than the deadline from
// its arrival to its batch is answered 503 unsigned, with nothing written; one within it is granted
await reset();
{
  const sendWith = (bytes, headers) => dispatch(mf, SITE + "/api/fleet/v1/host/lease", { method: "POST", body: bytes, headers: { "cf-connecting-ip": "198.51.100.7", ...headers } });
  const q = await request();
  const r = await sendWith(q.bytes, { "x-test-issue-deadline": "50", "x-test-before-issue": "stall-200" });
  ok(r.status === 503 && (await r.arrayBuffer()).byteLength === 0, "F-18: past the deadline: 503, unsigned", r.status);
  ok((await rows()).nonces === 0 && (await rows()).clock.length === 0, "F-18: past the deadline: nothing written", await rows());
  const q2 = await request();
  ok((await hostAccepts(await sendWith(q2.bytes, { "x-test-issue-deadline": "5000" }), q2)) === "ok", "F-18: within the deadline: granted");
  // (a stall long before the batch, in the handler's chain read: the deadline runs from the request's arrival, so it counts)
  await reset();
  const q3 = await request();
  const r3 = await sendWith(q3.bytes, { "x-test-issue-deadline": "50", "x-test-stall-chain": "200" });
  ok(r3.status === 503 && (await r3.arrayBuffer()).byteLength === 0, "F-18: a stall in the chain read past the deadline: 503, unsigned", r3.status);
  ok((await rows()).nonces === 0 && (await rows()).clock.length === 0, "F-18: a stall in the chain read: nothing written", await rows());
}

// ---- F-20 (migration 0019): a gpu-course host's lease refreshes its liveness (only this request's fresh nonce), and the
// liveness sweep before every fleet request counts against the issue deadline
await reset();
{
  const seenOf = async () => (await all("SELECT seen_ms FROM fleet_host_liveness WHERE host = ?1", hostA))[0]?.seen_ms;
  const old = Date.now() - 3_600_000;
  await exec("INSERT INTO fleet_host_liveness (fleet, host, kind, seen_ms) VALUES (?1, ?2, 'gpu-course', ?3)", fleet, hostA, old);
  const q = await request(), before = Date.now();
  ok((await hostAccepts(await send(q.bytes), q)) === "ok", "F-20: a marked host's lease: granted");
  const s = await seenOf();
  ok(s >= before && s <= Date.now(), "F-20: its lease refreshes seen_ms", s);
  await exec("UPDATE fleet_host_liveness SET seen_ms = ?1 WHERE host = ?2", old, hostA);
  ok((await errorOf(await send(q.bytes))) === "replay" && (await seenOf()) === old, "F-20: the same request again: replay, nothing refreshed");
  // (another host's lease, refused after its signature verified: it refreshes nothing of A's)
  const q2 = await request(hostB);
  ok((await errorOf(await send(q2.bytes))) === "not_granted" && (await seenOf()) === old, "F-20: another host's lease refreshes nothing of A's");
  // (the sweep stalls 200 ms, with a 50 ms deadline: the deadline runs from the arrival, before the sweep)
  const q3 = await request();
  const r = await dispatch(mf, SITE + "/api/fleet/v1/host/lease", { method: "POST", body: q3.bytes, headers: { "cf-connecting-ip": "198.51.100.7", "x-test-issue-deadline": "50", "x-test-sweep": "stall-200" } });
  ok(r.status === 503 && (await r.arrayBuffer()).byteLength === 0, "F-20: a sweep past the deadline: 503, unsigned", r.status);
  ok((await all("SELECT COUNT(*) n FROM lease_nonces WHERE nonce = ?1", q3.body.nonce))[0].n === 0 && (await seenOf()) === old, "F-20: nothing written, nothing refreshed");
  await exec("DELETE FROM fleet_host_liveness");
}

// ---- F-10: the rate buckets: exactly the limit in a window, across calls
await reset();
{
  const d1 = await mf.getD1Database("FLEET_DB");
  const got = [];
  for (let i = 0; i < 5; i++) got.push(await bucket(d1, "k", 3, 60_000, 1_000_000 + i, core.newId()));
  ok(JSON.stringify(got) === "[true,true,true,false,false]", "F-10: at most 3 in the window", got);
  ok((await bucket(d1, "k", 3, 60_000, 1_000_000 + 60_000, core.newId())) === true, "F-10: the window slides: the first hit has left it");
}

// ---- the failure-charged source bound and the per-host lease budget (sagebrush-agent #212): peek, the granted count, the source key
await reset();
{
  const d1 = await mf.getD1Database("FLEET_DB");
  const n = async (k) => (await d1.prepare("SELECT COUNT(*) AS n FROM fleet_bucket_hits WHERE key = ?1").bind(k).first()).n;
  ok((await peekBucket(d1, "p", 2, 60_000, 1_000_000)) === true && (await n("p")) === 0, "peek: under the limit, and it writes nothing");
  await bucket(d1, "p", 2, 60_000, 1_000_000, core.newId()); await bucket(d1, "p", 2, 60_000, 1_000_001, core.newId());
  ok((await peekBucket(d1, "p", 2, 60_000, 1_000_002)) === false && (await n("p")) === 2, "peek: at the limit, false; it reads the rows bucket() counts");
  ok((await peekBucket(d1, "p", 2, 60_000, 1_000_000 + 60_000)) === true, "peek: the window slides as bucket()'s does");
  const f = core.newId(), h = core.newId(), other = core.newId();
  for (const [host, revoked] of [[h, 0], [h, 0], [h, 0], [h, 1], [other, 0]]) {
    await d1.prepare("INSERT INTO fleet_agents (agent, fleet, host, entry_gen, revoked) VALUES (?1, ?2, ?3, 1, ?4)").bind(core.newId(), f, host, revoked).run();
  }
  ok((await grantedAgentCount(d1, f, h)) === 3, "the granted count: the host's bound agents, revoked ones not counted");
  ok((await grantedAgentCount(d1, f, core.newId())) === 0, "the granted count: 0 for a host with none");
  // (this file's D1 has migration 0001 only: 0008 applies on top of it, as its CREATE INDEX IF NOT EXISTS allows)
  const M8 = readFileSync(join(here, "migrations/0008_fleet_agents_by_host.sql"), "utf8");
  for (const stmt of M8.replace(/--[^\n]*/g, "").split(";").map((x) => x.trim()).filter(Boolean)) await d1.prepare(stmt).run();
  ok((await grantedAgentCount(d1, f, h)) === 3, "the granted count is unchanged with the index in place");
  const idx = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fleet_agents_by_host'").first();
  ok(idx?.name === "fleet_agents_by_host", "migration 0008: the index on fleet_agents (fleet, host) exists");
  const cases = [
    ["198.51.100.7", "198.51.100.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::1", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::ffff:198.51.100.7", "198.51.100.7"],
    ["fe80::1%eth0", "fe80:0:0:0::/64"],
    [null, "unknown"], ["", "unknown"], ["not an address", "unknown"], ["1:2:3:4:5:6:7:8:9", "unknown"], ["1::2::3", "unknown"],
    // a mapped address is its IPv4 address in every written form (Codex), never one shared ::/64 or "unknown"
    ["::ffff:c633:6407", "198.51.100.7"], ["0:0:0:0:0:ffff:198.51.100.7", "198.51.100.7"],
    ["0000:0000:0000:0000:0000:FFFF:C633:6407", "198.51.100.7"], ["::FFFF:198.51.100.7", "198.51.100.7"],
    ["::", "0:0:0:0::/64"], ["::0.0.0.0", "0:0:0:0::/64"], ["FE80::1%ETH0", "fe80:0:0:0::/64"],
    // one strict parse: a "::" standing for no group, a stray colon, an IPv4 tail anywhere but the end, leading-zero
    // or out-of-range octets, an empty zone id, or surrounding space: "unknown"
    ...["1:2:3:4::5:6:7:8", "::1:2:3:4:5:6:7:8", "1:2:3:4:5:6:7:8::", ":1:2:3:4:5:6:7", "1:2:3:4:5:6:7:", "1.2.3.4::",
      "::1.2.3.4:5", "01.2.3.4", "1.2.3.256", "::ffff:01.2.3.4", "::ffff:1.2.3", "12345::", "fe80::1%", "%eth0", "fe80::1%one%two", "fe80::1%%", ":::",
      "1.2.3.4%eth0", " 1.2.3.4", "1.2.3.4 ", `fe80::1%${"z".repeat(60)}`].map((ip) => [ip, "unknown"]), // (the last: past 64 characters)
  ];
  for (const [ip, want] of cases) ok(sourceOf(ip) === want, `sourceOf(${JSON.stringify(ip)}) is ${want}`, sourceOf(ip));
  ok(sourceOf("2001:db8:1:2::a") === sourceOf("2001:db8:1:2:dead:beef:0:1"), "two addresses in one /64 share one source (SEC W1)");
}

// ---- S-1: each route keys its per-source bucket by sourceOf, through the real handler (TESTS): one /64 is one source,
// a mapped address counts with its IPv4, and at the limit a second address of the /64 is refused as the same source.
// Each request fails before authentication (a malformed body, or no header), which both the mirrored core (it charges
// every request) and #212's (it charges a failure) count against the source.
{
  const hits = async (key) => (await all("SELECT COUNT(*) n FROM fleet_bucket_hits WHERE key = ?1", key))[0].n;
  const LIMIT = 600; // (LEASE_RATE_SOURCE, CHAIN_RATE_SOURCE and GRANT_RATE_SOURCE: 600 a minute each)
  for (const [method, path, pfx] of [["POST", "/api/fleet/v1/host/lease", "lease"], ["GET", "/api/fleet/v1/host/chain", "chain"], ["GET", "/api/fleet/v1/host/grant", "grant"]]) {
    await db.prepare("DELETE FROM fleet_bucket_hits WHERE key LIKE ?1").bind(`${pfx}-src:%`).run();
    const from = (ip) => dispatch(mf, SITE + path, { method, ...(method === "POST" ? { body: "x" } : {}), headers: { "cf-connecting-ip": ip } });
    for (const ip of ["2001:db8:1:2::a", "2001:DB8:1:2:dead:beef:0:1", "::ffff:198.51.100.9", "198.51.100.9", "2001:db8:1:3::a"]) await (await from(ip)).arrayBuffer();
    ok((await hits(`${pfx}-src:2001:db8:1:2::/64`)) === 2, `S-1 ${pfx}: two addresses in one /64 are one source`, await all("SELECT key, COUNT(*) n FROM fleet_bucket_hits WHERE key LIKE ?1 GROUP BY key", `${pfx}-src:%`));
    ok((await hits(`${pfx}-src:198.51.100.9`)) === 2, `S-1 ${pfx}: a mapped address counts with its IPv4`);
    ok((await hits(`${pfx}-src:2001:db8:1:3::/64`)) === 1, `S-1 ${pfx}: another /64 is another source`);
    // fill the /64 to its limit: the next address in it is refused as the same source; another /64 isn't
    const now = Date.now(), room = LIMIT - (await hits(`${pfx}-src:2001:db8:1:2::/64`));
    for (let i = 0; i < room; i++) await db.prepare("INSERT INTO fleet_bucket_hits (key, t, id) VALUES (?1, ?2, ?3)").bind(`${pfx}-src:2001:db8:1:2::/64`, now - i, core.newId()).run();
    const r = await from("2001:db8:1:2:ffff::9");
    ok(r.status === 429, `S-1 ${pfx}: at the limit, a new address in the same /64 is refused`, `${r.status} ${await r.text()}`);
    const o = await from("2001:db8:1:3::b");
    ok(o.status !== 429, `S-1 ${pfx}: an address in another /64 isn't`, `${o.status}`);
    await o.arrayBuffer();
  }
}

// ---- I-1 (the mirror at sagebrush-agent 5d5fbdae with the Worker's peek and granted-count hooks): successful lease
// traffic at fleet scale through the real handler and D1. 500, then 4,096 agents spread over 50 hosts, every host behind
// ONE address (as many hosts behind one NAT or relay are), each agent leased once: every request is a lease, and the
// source is never charged, though 4,096 is far above the source's failure bound (600 a minute). A charge per request
// (the old core, or a Worker without peek) would refuse the 601st.
{
  const HOSTS = 50, rnd = () => crypto.getRandomValues(new Uint8Array(32));
  for (const AGENTS of [500, 4096]) {
    await reset();
    const many = [];
    for (let i = 0; i < HOSTS; i++) {
      const h = core.newId(), H = await core.keyFromSeed(rnd());
      hosts[h] = { H, fingerprint: core.b64(await core.hostFingerprint(h, H.raw, rnd())) };
      many.push(h);
    }
    await db.batch(many.map((h) => db.prepare("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)").bind(h, fleet, core.b64(hosts[h].H.raw), hosts[h].fingerprint)));
    const granted = Array.from({ length: AGENTS }, (_, i) => [core.newId(), many[i % HOSTS]]);
    for (let i = 0; i < granted.length; i += 500) await db.batch(granted.slice(i, i + 500).map(([a, h]) => db.prepare("INSERT INTO fleet_agents (agent, fleet, host, entry_gen, revoked) VALUES (?1, ?2, ?3, 3, 0)").bind(a, fleet, h)));
    const leaseFor = async (a, h) => {
      const hs = { kind: "host", id: h, alg: "ed25519", key: hosts[h].H.key };
      const body = { fleet, aud: AUD, agent: a, host: h, gen: 3, nonce: core.b64(crypto.getRandomValues(new Uint8Array(16))), boot_id: BOOT, at_ms: Date.now() };
      const bytes = await core.seal("sb.lease-request.v1", hs, body, hosts[h].H);
      return { bytes, outstanding: { request: await core.sha256b64(core.signedBytes("sb.lease-request.v1", hs, body)), agent: a, gen: 3, nonce: body.nonce, boot_id: BOOT } };
    };
    const statuses = {}, verified = [];
    for (let i = 0; i < granted.length; i += 32) {
      await Promise.all(granted.slice(i, i + 32).map(async ([a, h], j) => {
        const q = await leaseFor(a, h), r = await send(q.bytes);
        statuses[r.status] = (statuses[r.status] ?? 0) + 1;
        // (every 64th lease is verified as its host would; the rest are counted by status)
        if ((i + j) % 64 === 0) verified.push(await hostAccepts(r, q, h)); else await r.arrayBuffer();
      }));
    }
    const src = (await all("SELECT COUNT(*) n FROM fleet_bucket_hits WHERE key LIKE 'lease-src:%'"))[0].n;
    const clock = (await all("SELECT COUNT(*) n FROM lease_clock"))[0].n;
    ok(statuses[200] === AGENTS && Object.keys(statuses).length === 1, `I-1 ${AGENTS} agents x ${HOSTS} hosts behind one address: every lease issued`, statuses);
    ok(src === 0, `I-1 ${AGENTS} agents: the source is charged nothing for successful traffic`, src);
    ok(clock === AGENTS && verified.length > 0 && verified.every((v) => v === "ok"), `I-1 ${AGENTS} agents: one clock row per agent, and the sampled leases verify as their hosts would`, { clock, verified: verified.filter((v) => v !== "ok").slice(0, 3) });
  }
}

// ---- P-1: a chain page is cut by bytes inside D1 (migration 0009's bytes_len and a window sum), so a read never
// loads more than its byte budget plus one entry, whatever the entry count
{
  const d1 = await mf.getD1Database("FLEET_DB");
  const M9 = readFileSync(join(here, "migrations/0009_fleet_chain_entries_signed_max.sql"), "utf8");
  for (const stmt of M9.replace(/--[^\n]*/g, "").split(";").map((x) => x.trim()).filter(Boolean)) await d1.prepare(stmt).run();
  const f = core.newId();
  for (let seq = 0; seq < 5; seq++) await d1.prepare("INSERT INTO fleet_chain_entries (fleet, seq, bytes) VALUES (?1, ?2, ?3)").bind(f, seq, String(seq).repeat(6000)).run();
  const lens = await d1.prepare("SELECT bytes_len FROM fleet_chain_entries WHERE fleet = ?1 ORDER BY seq").bind(f).all();
  ok(lens.results.every((r) => r.bytes_len === 6000), "P-1: bytes_len is each entry's stored UTF-8 bytes", lens.results);
  const p = await chainPage(d1, f, -1, 256, 10000);
  ok(p.head === 4 && JSON.stringify(p.entries.map((e) => e.seq)) === "[0,1]", "P-1: with a 10,000-byte budget, the entries starting under it are read (0 and 1), not all five", p.entries.map((e) => e.seq));
  const q = await chainPage(d1, f, 1, 256, 10000);
  ok(JSON.stringify(q.entries.map((e) => e.seq)) === "[2,3]", "P-1: the next page continues after the last served seq", q.entries.map((e) => e.seq));
  const one = await chainPage(d1, f, -1, 256, 1);
  ok(one.entries.length === 1, "P-1: the first entry is always read, even past the budget", one.entries.length);
  const all5 = await chainPage(d1, f, -1, 256);
  ok(all5.entries.length === Math.min(5, Math.floor(CHAIN_READ_BYTES / 6000) + 1), "P-1: the default budget (CHAIN_READ_BYTES)", all5.entries.length);
  ok(JSON.stringify((await chainPage(d1, f, -1, 1, 1e9)).entries.map((e) => e.seq)) === "[0]", "P-1: the count bound still applies");
}

// ---- M-1 (SEC C1, #2517): a rebuild whose count proof fails changes nothing. Applied as ONE D1 batch, the
// transactional unit D1 gives a file; the same file through wrangler's own apply path is in the PR body (it rolls back
// the same way: the table, its rows and d1_migrations unchanged, no leftover table).
{
  const d1 = await mf.getD1Database("FLEET_DB");
  const f = core.newId();
  for (let seq = 0; seq < 3; seq++) await d1.prepare("INSERT INTO fleet_chain_entries (fleet, seq, bytes) VALUES (?1, ?2, ?3)").bind(f, seq, `{"s":${seq}}`).run();
  const before = (await d1.prepare("SELECT COUNT(*) AS n FROM fleet_chain_entries").first()).n;
  // (0009 again, as a fresh rebuild whose copy leaves one row out: its count proof must abort the whole file)
  const src = readFileSync(join(here, "migrations/0009_fleet_chain_entries_signed_max.sql"), "utf8")
    .replace("SELECT fleet, seq, bytes FROM fleet_chain_entries;", "SELECT fleet, seq, bytes FROM fleet_chain_entries WHERE seq > 0;")
    .replace("CREATE INDEX fleet_chain_entries_by_len", "CREATE INDEX fleet_chain_entries_by_len_probe");
  const stmts = src.replace(/--[^\n]*/g, "").split(";").map((x) => x.trim()).filter(Boolean);
  let failed = null;
  try { await d1.batch(stmts.map((x) => d1.prepare(x))); } catch (e) { failed = String(e?.message ?? e); }
  ok(failed !== null && /CHECK constraint failed/.test(failed), "M-1: the broken copy's count proof aborts the file", failed);
  const after = (await d1.prepare("SELECT COUNT(*) AS n FROM fleet_chain_entries").first()).n;
  const left = (await d1.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('fleet_chain_entries_new', 'fleet_migration_count_check', 'fleet_chain_entries_by_len_probe')").first()).n;
  ok(after === before && left === 0, "M-1: nothing changed: every row kept, no table or index left behind", { before, after, left });
}

// ---- M-2 (TESTS, #2517): each of the five rebuilds (0009-0013), in order after 0001-0008, on a database holding rows in every table:
// a copy that drops one row aborts its file with nothing changed, and the file itself keeps every row and every column
{
  const mf2 = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "m2", modules: true, script: "export default { fetch() { return new Response(null); } }", compatibilityDate: "2026-10-01", d1Databases: ["DB"] }] }));
  const d1 = await mf2.getD1Database("DB");
  const stmtsOf = (src) => src.replace(/--[^\n]*/g, "").split(";").map((x) => x.trim()).filter(Boolean);
  for (const m of ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0006_fleet_pairings.sql", "0008_fleet_agents_by_host.sql"])
    for (const x of stmtsOf(readFileSync(join(here, "migrations", m), "utf8"))) await d1.prepare(x).run();
  const REBUILDS = [["0009_fleet_chain_entries_signed_max.sql", "fleet_chain_entries"], ["0010_fleet_grants_signed_max.sql", "fleet_grants"],
    ["0011_fleet_transfers_signed_max.sql", "fleet_transfers"], ["0012_fleet_host_certs_signed_max.sql", "fleet_host_certs"], ["0013_fleet_revocations_signed_max.sql", "fleet_revocations"]];
  // (a value for each column, by its name: ids, hashes and nonces of their exact shapes, distinct per row)
  const id = (i, c) => core.newId(), h43 = (i, c) => (c + i).padEnd(43, "A").slice(0, 43).replace(/[^A-Za-z0-9_-]/g, "A");
  const valueOf = (c, i) => ({ fleet: id, host: id, agent: id, id, from_host: id, to_host: id, hash: h43, cert: h43, transfer: h43,
    nonce: () => `n${i}`.padEnd(22, "B"), seq: () => i, gen: () => i + 1, from_gen: () => i + 1, applied_ms: () => 1000 + i,
    kind: () => (i % 2 ? "agent" : "host"), bytes: () => `{"row":${i},"t":"${"é".repeat(i + 1)}"}`, receipt: () => `{"r":${i}}` })[c]?.(i, c);
  const colsOf = async (t) => (await d1.prepare(`PRAGMA table_info(${t})`).all()).results.map((r) => r.name);
  const snapshot = async (t, cols) => JSON.stringify((await d1.prepare(`SELECT ${cols.join(", ")} FROM ${t} ORDER BY ${cols.join(", ")}`).all()).results);
  for (const [, t] of REBUILDS) {
    const cols = await colsOf(t);
    for (let i = 0; i < 3; i++) {
      const vals = cols.map((c) => valueOf(c, i));
      ok(vals.every((v) => v !== undefined), `M-2: a value for every column of ${t}`, cols);
      await d1.prepare(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map((_, k) => `?${k + 1}`).join(", ")})`).bind(...vals).run();
    }
  }
  const leftover = async (t) => (await d1.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN (?1, 'fleet_migration_count_check')").bind(`${t}_new`).first()).n;
  for (const [file, t] of REBUILDS) {
    const src = readFileSync(join(here, "migrations", file), "utf8"), cols = await colsOf(t), before = await snapshot(t, cols);
    // (the one-row-dropping copy: the same LIMIT form as the mutant)
    const copy = new RegExp(`(INSERT INTO ${t}_new \\([^)]*\\) SELECT [^;]* FROM ${t});`);
    ok(copy.test(src), `M-2: ${file} copies ${t} in one statement`);
    const broken = src.replace(copy, `$1 LIMIT (SELECT MAX(COUNT(*) - 1, 0) FROM ${t});`);
    let failed = null;
    try { await d1.batch(stmtsOf(broken).map((x) => d1.prepare(x))); } catch (e) { failed = String(e?.message ?? e); }
    ok(failed !== null && /CHECK constraint failed/.test(failed), `M-2: ${file}: a copy dropping one row aborts the file`, failed);
    ok((await snapshot(t, cols)) === before && (await leftover(t)) === 0 && JSON.stringify(await colsOf(t)) === JSON.stringify(cols), `M-2: ${file}: after the abort, nothing changed`);
    await d1.batch(stmtsOf(src).map((x) => d1.prepare(x)));
    const after = await snapshot(t, cols);
    ok(after === before && JSON.parse(after).length === 3 && (await leftover(t)) === 0, `M-2: ${file}: every row and every column carried`, { before: before.slice(0, 200), after: after.slice(0, 200) });
  }
  await mf2.dispose();
}

// ---- U: a Worker missing its lease secrets: the lease route's 503 names them, by name only
{
  const un = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"], bindings: { FLEET_AUD: AUD } }] }));
  const udb = await un.getD1Database("FLEET_DB");
  for (const stmt of statementsOfSql(readFileSync(join(here, "migrations/0019_fleet_host_liveness.sql"), "utf8"))) await udb.prepare(stmt).run();
  const r = await dispatch(un, SITE + "/api/fleet/v1/host/lease", { method: "POST", body: "x", headers: { "cf-connecting-ip": "198.51.100.7" } });
  ok(r.status === 503 && r.headers.get("fleet-unconfigured") === "LEASE_KEY_ID,LEASE_KEY_SEED" && (await r.text()) === "", "U-1: no LEASE_KEY_ID or LEASE_KEY_SEED: the lease route's 503 names both, nothing else, with an empty body", r.headers.get("fleet-unconfigured"));
  await un.dispose();
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
