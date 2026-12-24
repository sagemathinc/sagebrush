// ci: web-sync.1 order=16
// Tests for the fleet Worker's host self-revoke (POST /api/fleet/v1/host/revoke; core host-revoke-service.mjs), mounted
// over a real D1 (FLEET_DB) in Miniflare with the migrations applied: the pairing revoked in ONE batch conditioned on the
// key that authenticated (store.ts revokeHostSelf), the receipt of migration 0018, and the pairing that write names
// pinned: a host id's keys never change, revoked or not (writers.ts pairHost never rebinds an id), so a key revokes only
// its own pairing. Hosts are paired through writers.ts, as the pairing route pairs them. The handler's own rules are the
// core's, tested upstream; these rows test the Worker's ctx and store.
//   node web/cloud/fleet/test-fleet-self-revoke.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import * as core from "../../workspace/fleet/core/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/fleet.schema.json"), "utf8")), "reasons.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/reasons.json"), "utf8")) };
core.useSchemas((n) => SCHEMAS[n]);
const tmp = mkdtempSync(join(tmpdir(), "fleet-self-revoke-"));
for (const m of ["store", "writers"]) writeFileSync(join(tmp, `${m}.mjs`), execFileSync("bun", ["build", join(here, `${m}.ts`), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const S = await import(pathToFileURL(join(tmp, "store.mjs")).href);
const W = await import(pathToFileURL(join(tmp, "writers.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const AUD = "https://dev.sagebrush.space";
const SITE = "https://fleet.test";
const NOW = Date.now();
const text = (b) => new TextDecoder().decode(b);
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++ & 255).map((x, i) => (i === 0 ? (seedN >> 8) & 255 : x)));
const nonce = () => core.b64(core.random(16));

// ---- the Worker in Miniflare, with the migrations the route and the writers read
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"], bindings: { FLEET_AUD: AUD } }],
}));
const db = await mf.getD1Database("FLEET_DB");
for (const m of ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0009_fleet_chain_entries_signed_max.sql", "0010_fleet_grants_signed_max.sql", "0011_fleet_transfers_signed_max.sql", "0012_fleet_host_certs_signed_max.sql", "0013_fleet_revocations_signed_max.sql", "0017_fleet_host_candidates.sql", "0018_fleet_host_self_revocations.sql", "0019_fleet_host_liveness.sql"])
  for (const stmt of readFileSync(join(here, "migrations", m), "utf8").replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
const exec = (sql, ...v) => db.prepare(sql).bind(...v).run();
const hostOf = (id) => db.prepare("SELECT fleet, sign_key, fingerprint, revoked FROM fleet_hosts WHERE host = ?1").bind(id).first();

/** A fleet with its genesis appended by the writers; host() pairs a host in it through pairHost, as the pairing route does. */
async function fleetOf(account = core.newId()) {
  const fleet = core.newId(), N = await key(), nId = core.newId(), R = await key();
  const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
  const genesis = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: NOW, auth_time_ms: NOW,
    device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, N);
  const g = await W.appendChainEntry(db, core, { fleet, aud: AUD, bytes: genesis, now: NOW, account });
  if (!g.ok) throw new Error(`genesis: ${JSON.stringify(g)}`);
  /** A certificate for `id` (new by default) under a new key, and its pairing's answer. */
  const pair = async (id = core.newId()) => {
    const H = await key(), encKey = await core.deriveKeyPair(core.random(32));
    const fp = core.b64(await core.hostFingerprint(id, H.raw, encKey.raw));
    const bytes = await core.seal("sb.host-cert.v1", sN, { fleet, aud: AUD, chain_seq: 0, host: id, sign_key: core.b64(H.raw), enc_key: core.b64(encKey.raw), fingerprint: fp, name: "box", at_ms: NOW }, N);
    let paired; try { paired = await W.pairHost(db, core, { fleet, aud: AUD, bytes }); } catch (e) { paired = { refused: e instanceof core.FleetError ? e.code : String(e) }; }
    const chain = (await W.loadChain(db, core, fleet, AUD)).state;
    return { host: id, H, encKey, fleet, bytes, paired, cert: await core.verifyHostCert(bytes, { aud: AUD, fleet, chain }), signer: { kind: "host", id, alg: "ed25519", key: H.key } };
  };
  const host = async () => { const h = await pair(); if (!h.paired.ok) throw new Error(`pair: ${JSON.stringify(h.paired)}`); return h; };
  return { fleet, account, host, pair };
}

/** A signed request as a host would send it: `as` names the header's host (default h's own), signed with h's key. */
async function signed(h, { method = "POST", target = core.HOST_REVOKE_ROUTE, body = core.hostRevokeBody(h.host), as = h.host, gen = "1" } = {}) {
  const f = { host: as, agent: "-", cap: "-", gen, ts: String(Date.now()), nonce: nonce(), idem: "-", op: "-" };
  const sig = await h.H.sign(core.requestBytes(AUD, method, target, await core.sha256b64(body), f));
  return { method, target, body, header: `v1 ${core.SIG_KEYS.map((k) => `${k}=${k === "sig" ? core.b64(sig) : f[k]}`).join("; ")}` };
}
async function send({ method, target, body, header }) {
  const r = await dispatch(mf, SITE + target, { method, headers: { "sagebrush-sig": header }, ...(body.length && method !== "GET" ? { body } : {}) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  const json = (() => { try { return JSON.parse(text(bytes)); } catch { return null; } })();
  return { status: r.status, error: json?.error ?? null, json };
}
const revoke = async (h, o) => send(await signed(h, o));

// ---- V-1: a host revokes itself: the pairing is revoked and the receipt names its key and generation
{
  const F = await fleetOf(), A = await F.host();
  const t0 = Date.now();
  const r = await revoke(A);
  ok(r.status === 200 && r.json?.revoked === true && r.json?.already === false, "V-1: revoked", r);
  ok((await hostOf(A.host)).revoked === 1, "V-1: the pairing's row is revoked");
  const rc = await S.selfRevocationRow(db, F.fleet, A.host);
  ok(rc?.sign_key === core.b64(A.H.raw) && rc.gen === 1 && rc.at_ms >= t0 && rc.at_ms <= Date.now(), "V-1: the receipt: the key that signed, its generation, the time", rc);
  // (a host whose grants are at generation 2: the request signs at 2, and the receipt keeps it)
  const B = await F.host();
  await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, 2, ?3, '{}')", F.fleet, B.host, "A".repeat(42) + "w");
  ok((await revoke(B, { gen: "2" })).json?.revoked === true && (await S.selfRevocationRow(db, F.fleet, B.host))?.gen === 2, "V-1: at generation 2, the receipt's gen is 2");
  // (a stopped host keeps the generation of the last grant it applied: an older one of its pairing revokes, and is
  //  what the receipt records; one above the current is refused)
  const C = await F.host();
  await exec("INSERT INTO fleet_grants (fleet, host, gen, hash, bytes) VALUES (?1, ?2, 3, ?3, '{}')", F.fleet, C.host, "A".repeat(42) + "w");
  const above = await revoke(C, { gen: "4" });
  ok(above.status === 409 && above.error === "stale_generation" && (await hostOf(C.host)).revoked === 0, "V-1: above the current generation: stale_generation, not revoked", above);
  ok((await revoke(C, { gen: "1" })).json?.revoked === true && (await S.selfRevocationRow(db, F.fleet, C.host))?.gen === 1, "V-1: at generation 1 of 3: revoked, the receipt's gen is 1");
}

// ---- V-2: idempotent: a retry with a fresh nonce is already, the receipt keeps the first request; a replay is refused
{
  const F = await fleetOf(), A = await F.host();
  const q = await signed(A);
  ok((await send(q)).json?.already === false, "V-2: the first request revokes");
  const first = await S.selfRevocationRow(db, F.fleet, A.host);
  const r = await revoke(A);
  ok(r.status === 200 && r.json?.revoked === true && r.json?.already === true, "V-2: a retry: already", r);
  ok(JSON.stringify(await S.selfRevocationRow(db, F.fleet, A.host)) === JSON.stringify(first), "V-2: the receipt is the first request's");
  const again = await send(q);
  ok(again.status === 409 && again.error === "replay", "V-2: the same request again: replay", again);
  // (revoked by the person first: the host's own stop still succeeds, as already)
  const B = await F.host();
  await exec("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1", B.host);
  const rb = await revoke(B);
  ok(rb.status === 200 && rb.json?.already === true, "V-2: a host the person revoked: already", rb);
}

// ---- V-3: the store's write names the pairing by its key: another key, fleet or host is stale and writes nothing
{
  const F = await fleetOf(), G = await fleetOf(), A = await F.host(), B = await F.host();
  const before = JSON.stringify([await hostOf(A.host), await hostOf(B.host)]);
  const d = { fleet: F.fleet, host: A.host, sign_key: core.b64(A.H.raw), gen: 1, at_ms: NOW };
  ok((await S.revokeHostSelf(db, { ...d, sign_key: core.b64(B.H.raw) })) === "stale", "V-3: another host's key: stale");
  ok((await S.revokeHostSelf(db, { ...d, fleet: G.fleet })) === "stale", "V-3: another fleet: stale");
  ok((await S.revokeHostSelf(db, { ...d, host: core.newId() })) === "stale", "V-3: an unknown host: stale");
  ok(JSON.stringify([await hostOf(A.host), await hostOf(B.host)]) === before, "V-3: no row changed");
  ok((await S.selfRevocationRow(db, F.fleet, A.host)) === null && (await S.selfRevocationRow(db, G.fleet, A.host)) === null, "V-3: no receipt");
  ok((await S.revokeHostSelf(db, d)) === "revoked" && (await S.revokeHostSelf(db, d)) === "already", "V-3: its own key: revoked, then already");
  ok((await hostOf(B.host)).revoked === 0, "V-3: the other host is untouched");
}

// ---- V-4: the pairing the key names is pinned: a host id's keys never change, revoked or not
{
  const F = await fleetOf(), A = await F.host();
  ok((await revoke(A)).json?.revoked === true, "V-4: A revoked itself");
  const held = await hostOf(A.host);
  // (a new certificate for A's id, under a new key: never paired over the revoked row)
  const A2 = await F.pair(A.host);
  ok(A2.paired.refused === "bad_form", "V-4: a re-pair under the same id with another key: refused", A2.paired);
  ok(JSON.stringify(await hostOf(A.host)) === JSON.stringify(held) && held.sign_key === core.b64(A.H.raw), "V-4: the row keeps A's key, revoked");
  // (so the new key can't reach the row, nor the old key any other pairing)
  ok((await S.revokeHostSelf(db, { fleet: F.fleet, host: A.host, sign_key: core.b64(A2.H.raw), gen: 1, at_ms: NOW })) === "stale", "V-4: the new key's write: stale");
  const r = await revoke(A2);
  ok(r.status === 401 && r.error === "bad_signature", "V-4: the new key's request: bad_signature", r);
  ok((await revoke(A)).json?.already === true, "V-4: the old key: already");
}

// ---- V-5: the route's refusals, none of which revokes anything
{
  const F = await fleetOf(), A = await F.host(), B = await F.host();
  let r = await revoke(B, { as: A.host, body: core.hostRevokeBody(A.host) });
  ok(r.status === 401 && r.error === "bad_signature", "V-5: B signs as A: bad_signature", r);
  r = await revoke(B, { body: core.hostRevokeBody(A.host) });
  ok(r.status === 400 && r.error === "bad_form", "V-5: B's body names A: bad_form", r);
  r = await revoke(A, { body: new Uint8Array(core.REVOKE_BODY_MAX + 1).fill(32) });
  ok(r.status === 413 && r.error === "limit", "V-5: a body over the cap: limit", r);
  r = await revoke(A, { method: "GET", body: new Uint8Array(0) });
  ok(r.status === 405, "V-5: GET: 405", r);
  r = await revoke(A, { target: `${core.HOST_REVOKE_ROUTE}?x=1` });
  ok(r.status === 404, "V-5: a query: 404", r);
  r = await revoke(A, { target: `${core.HOST_REVOKE_ROUTE}?` });
  ok(r.status === 404, "V-5: an empty query (a bare \"?\"): 404, the target is the request's own", r);
  const U = { host: core.newId(), H: await key() };
  r = await revoke(U);
  ok(r.status === 401 && r.error === "unknown_host", "V-5: an unpaired host: unknown_host", r);
  r = await revoke(A, { gen: "2" });
  ok(r.status === 409 && r.error === "stale_generation", "V-5: a generation past the current one: stale_generation", r);
  ok((await hostOf(A.host)).revoked === 0 && (await hostOf(B.host)).revoked === 0, "V-5: nothing revoked");
  ok((await S.selfRevocationRow(db, F.fleet, A.host)) === null, "V-5: no receipt");
}

// ---- V-6: once revoked, the service treats the host as any revoked host: it can't publish its candidates
{
  const F = await fleetOf(), A = await F.host();
  ok((await revoke(A)).json?.revoked === true, "V-6: A revoked itself");
  const list = await core.sealHostCandidates({ fleet: A.fleet, aud: AUD, host: A.host, cert: A.cert.hash, rev: 1, at_ms: Date.now() - 1_000, not_after_ms: Date.now() + 3_600_000 },
    [{ audience: "browser", kind: "tunnel", addr: "wss://h1.agents.sagebrush.dev", proto: "wss" }], [], A.signer, A.H);
  const r = await send(await signed(A, { method: "PUT", target: core.CANDIDATES_ROUTE, body: list }));
  ok(r.status === 403 && r.error === "host_revoked", "V-6: its candidate list: host_revoked", r);
}

// ---- V-8: the person's host list shows the service's view: a self-revoked host as revoked, with its receipt
{
  const F = await fleetOf(), A = await F.host(), B = await F.host(), C = await F.host();
  ok((await revoke(A)).json?.revoked === true, "V-8: A revoked itself");
  await exec("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1", B.host);
  const r = await dispatch(mf, `${SITE}/api/fleet/v1/hosts`, { headers: { "x-test-account": F.account } });
  const rows = r.status === 200 ? Object.fromEntries((await r.json()).hosts.map((h) => [h.host, h])) : {};
  const rc = await S.selfRevocationRow(db, F.fleet, A.host);
  ok(rows[A.host]?.revoked === true && rows[A.host].self_revocation?.gen === 1 && rows[A.host].self_revocation.at_ms === rc.at_ms && rows[A.host].revocation === null,
    "V-8: A: revoked, its own stop's receipt (no signed revocation)", rows[A.host]);
  ok(rows[B.host]?.revoked === true && rows[B.host].self_revocation === null, "V-8: B, revoked otherwise: revoked, no receipt", rows[B.host]);
  ok(rows[C.host]?.revoked === false && rows[C.host].self_revocation === null, "V-8: C: live", rows[C.host]);
}

// ---- V-7: the per-host rate: a stop retried past HOST_REVOKE_RATE is refused rate
{
  const F = await fleetOf(), A = await F.host();
  const codes = [];
  for (let i = 0; i <= core.HOST_REVOKE_RATE.limit; i++) codes.push((await revoke(A)).status);
  ok(codes.slice(0, -1).every((s) => s === 200) && codes.at(-1) === 429, "V-7: the limit's requests pass, the next is rate", codes);
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
