// ci: web-sync.1 order=15
// Tests for the fleet Worker's candidate lists (PUT/GET /api/fleet/v1/host/candidates and the person's GET
// /api/fleet/v1/hosts/<id>/candidates; fleet reachability r2.2 §9 #2), mounted over a real D1 (FLEET_DB) in Miniflare
// with the migrations applied: the host's certificate re-verified from the stored chain, the newest list kept by ONE
// compare on rev (migration 0017), and every list served read back by the reader's own openHostCandidates.
// The handlers' own rules are the core's (candidates-service.mjs), tested upstream; these rows test the Worker's ctx.
//   node web/cloud/fleet/test-fleet-candidates.mjs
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
const tmp = mkdtempSync(join(tmpdir(), "fleet-candidates-"));
writeFileSync(join(tmp, "store.mjs"), execFileSync("bun", ["build", join(here, "store.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const S = await import(pathToFileURL(join(tmp, "store.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const AUD = "https://dev.sagebrush.space";
const SITE = "https://fleet.test";
const text = (b) => new TextDecoder().decode(b);
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++ & 255).map((x, i) => (i === 0 ? (seedN >> 8) & 255 : x)));
const nonce = () => core.b64(core.random(16));

// ---- the Worker in Miniflare, with the migrations the routes read
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"], bindings: { FLEET_AUD: AUD } }],
}));
const db = await mf.getD1Database("FLEET_DB");
for (const m of ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0009_fleet_chain_entries_signed_max.sql", "0010_fleet_grants_signed_max.sql", "0011_fleet_transfers_signed_max.sql", "0012_fleet_host_certs_signed_max.sql", "0013_fleet_revocations_signed_max.sql", "0017_fleet_host_candidates.sql", "0019_fleet_host_liveness.sql"])
  for (const stmt of readFileSync(join(here, "migrations", m), "utf8").replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
const exec = (sql, ...v) => db.prepare(sql).bind(...v).run();

/** A fleet with its genesis stored, owned by `account`; host() pairs a host in it as the writers leave the rows. */
async function fleetOf(account) {
  const fleet = core.newId(), N = await key(), nId = core.newId(), R = await key();
  const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
  const genesis = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: 1, auth_time_ms: 1,
    device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, N);
  const chain = (await core.applyChainEntry(null, genesis, { aud: AUD, fleet })).state;
  await exec("INSERT INTO fleet_chain_entries (fleet, seq, bytes) VALUES (?1, 0, ?2)", fleet, text(genesis));
  if (account) await exec("INSERT INTO fleet_accounts (fleet, account) VALUES (?1, ?2)", fleet, account);
  const host = async () => {
    const id = core.newId(), H = await key(), encKey = await core.deriveKeyPair(core.random(32));
    const fp = core.b64(await core.hostFingerprint(id, H.raw, encKey.raw));
    const bytes = await core.seal("sb.host-cert.v1", sN, { fleet, aud: AUD, chain_seq: 0, host: id, sign_key: core.b64(H.raw), enc_key: core.b64(encKey.raw), fingerprint: fp, name: "box", at_ms: 1 }, N);
    const cert = await core.verifyHostCert(bytes, { aud: AUD, fleet, chain });
    await exec("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)", id, fleet, core.b64(H.raw), fp);
    await exec("INSERT INTO fleet_host_certs (fleet, host, cert, bytes) VALUES (?1, ?2, ?3, ?4)", fleet, id, cert.hash, text(bytes));
    return { host: id, H, encKey, cert, fleet, signer: { kind: "host", id, alg: "ed25519", key: H.key } };
  };
  return { fleet, host };
}

const tunnel = { audience: "browser", kind: "tunnel", addr: "wss://h1.agents.sagebrush.dev", proto: "wss" };
const priv = { audience: "host", kind: "private", addr: "ws://10.128.0.5:7780", net: "gcp:projects/lab/networks/default", proto: "wss+noise" };
/** h's list at `rev`, sealed to `peers`. */
const listOf = (h, { rev = 1, peers = [], at_ms = Date.now() - 1_000, not_after_ms = Date.now() + 3_600_000 } = {}) =>
  core.sealHostCandidates({ fleet: h.fleet, aud: AUD, host: h.host, cert: h.cert.hash, rev, at_ms, not_after_ms }, [tunnel],
    peers.map((p) => ({ to: p.host, encRaw: p.encKey.raw, candidates: [priv] })), h.signer, h.H);

/** A host's signed request to the candidate route, as its sync would send it. */
async function call(h, { method = "PUT", target = core.CANDIDATES_ROUTE, body = new Uint8Array(0), headers = {} } = {}) {
  const f = { host: h.host, agent: "-", cap: "-", gen: "1", ts: String(Date.now()), nonce: nonce(), idem: "-", op: "-" };
  const sig = await h.H.sign(core.requestBytes(AUD, method, target, await core.sha256b64(body), f));
  const header = `v1 ${core.SIG_KEYS.map((k) => `${k}=${k === "sig" ? core.b64(sig) : f[k]}`).join("; ")}`;
  const r = await dispatch(mf, SITE + target, { method, headers: { "sagebrush-sig": header, ...headers }, ...(body.length ? { body } : {}) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  return { status: r.status, bytes, error: (() => { try { return JSON.parse(text(bytes)).error ?? null; } catch { return null; } })(), json: (() => { try { return JSON.parse(text(bytes)); } catch { return null; } })() };
}
const put = (h, body) => call(h, { body });
const get = (h, peer) => call(h, { method: "GET", target: core.candidatesTarget(peer.host) });
/** The person's read, under x-test-account's session. */
async function personGet(account, host, suffix = "") {
  const r = await dispatch(mf, `${SITE}/api/fleet/v1/hosts/${host}/candidates${suffix}`, { headers: account ? { "x-test-account": account } : {} });
  const t = await r.text();
  return { status: r.status, json: t ? JSON.parse(t) : null };
}

// ---- K-1: a host publishes; a peer reads exactly those bytes and opens its own section from them
{
  const F = await fleetOf("acct_k1"), A = await F.host(), C = await F.host();
  const l = await listOf(A, { rev: 2, peers: [C] });
  const r = await put(A, l);
  ok(r.status === 200 && r.json?.rev === 2 && r.json?.stored === "written", "K-1: the list is stored", r);
  const g = await get(C, A);
  ok(g.status === 200 && text(g.bytes) === text(l), "K-1: the peer reads the stored bytes exactly", g.status);
  const o = await core.openHostCandidates(g.bytes, { aud: AUD, fleet: F.fleet, cert: A.cert, hostRevoked: () => false, now: Date.now(), current: null, self: { host: C.host, encKey: C.encKey } });
  ok(o.host.length === 1 && o.host[0].addr === priv.addr && o.browser[0].addr === tunnel.addr, "K-1: the peer opens its sealed section", o);
  const p = await personGet("acct_k1", A.host);
  ok(p.status === 200 && p.json?.list === text(l), "K-1: the person reads the same list", p);
}

// ---- K-2: the newest by rev, in one statement: a re-delivery, an older list, a rival at the same rev
{
  const F = await fleetOf(), A = await F.host();
  const l3 = await listOf(A, { rev: 3 });
  ok((await put(A, l3)).json?.stored === "written", "K-2: rev 3 written");
  ok((await put(A, l3)).json?.stored === "same", "K-2: the same bytes again: a re-delivery");
  let r = await put(A, await listOf(A, { rev: 2 }));
  ok(r.status === 409 && r.error === "stale_generation", "K-2: an older list loses", r);
  r = await put(A, await listOf(A, { rev: 3, peers: [await F.host()] }));
  ok(r.status === 409 && r.error === "stale_generation", "K-2: another list at the held rev loses", r);
  ok((await put(A, await listOf(A, { rev: 4 }))).json?.stored === "written", "K-2: rev 4 replaces it");
  // (the store's statement directly: the compare is in the write itself, so a lower rev never lands)
  const held = await S.candidatesRow(db, F.fleet, A.host);
  ok(held.rev === 4, "K-2: rev 4 held", held);
  const cert = A.cert.hash;
  ok(held.cert === cert, "K-2: the list is held under A's certificate", held);
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert, rev: 3, bytes: text(l3), not_after_ms: 1 })) === "stale", "K-2: putCandidates: lower rev is stale");
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert, rev: 4, bytes: held.bytes, not_after_ms: held.not_after_ms })) === "same", "K-2: putCandidates: the held bytes are same");
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert, rev: 4, bytes: "{}", not_after_ms: 1 })) === "stale", "K-2: putCandidates: other bytes at the held rev are stale");
  ok((await S.candidatesRow(db, F.fleet, A.host)).bytes === held.bytes, "K-2: nothing replaced the held list");
  // (another certificate: its list replaces the held one whatever the revs; the old one's rev can't pin the slot)
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert: "B".repeat(43), rev: 1, bytes: "{}", not_after_ms: 1 })) === "stale", "K-2: putCandidates: a certificate the pairing doesn't hold writes nothing");
  // (A re-paired: the pairing now holds another certificate; its rev 1 replaces rev 4, and the old one can't write)
  await exec("UPDATE fleet_host_certs SET cert = ?1 WHERE host = ?2", "B".repeat(43), A.host);
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert, rev: 9, bytes: "{}", not_after_ms: 1 })) === "stale", "K-2: putCandidates: a delayed write under the old certificate is stale");
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert, rev: 4, bytes: held.bytes, not_after_ms: held.not_after_ms })) === "stale", "K-2: putCandidates: the old certificate's exact re-delivery after a re-pair is stale, not same");
  ok((await S.putCandidates(db, { fleet: F.fleet, host: A.host, cert: "B".repeat(43), rev: 1, bytes: "{}", not_after_ms: 1 })) === "written", "K-2: putCandidates: the new certificate's rev 1 replaces rev 4");
  ok((await get(A, A)).status === 404 && (await personGet(null, A.host)).status === 401, "K-2: a list under another certificate than the current one is not served");
}

// ---- K-3: reads across fleets, revoked, missing and run-out lists, all not_found; the person's read is the account's fleet only
{
  const F = await fleetOf("acct_k3"), G = await fleetOf("acct_k3b"), A = await F.host(), C = await F.host(), B = await G.host();
  ok((await put(A, await listOf(A))).status === 200, "K-3: A's list stored");
  let r = await get(B, A);
  ok(r.status === 404 && r.error === "not_found", "K-3: another fleet's host can't read it", r);
  r = await get(A, C);
  ok(r.status === 404 && r.error === "not_found", "K-3: no list held", r);
  ok((await personGet("acct_k3b", A.host)).status === 404, "K-3: the person of another fleet can't read it");
  ok((await personGet(null, A.host)).status === 401, "K-3: no session: unauthenticated");
  ok((await personGet("acct_k3", A.host, "?x=1")).status === 400, "K-3: the person's read takes no query");
  await exec("UPDATE fleet_host_candidates SET not_after_ms = ?1 WHERE host = ?2", Date.now() - 1, A.host);
  ok((await get(C, A)).status === 404 && (await personGet("acct_k3", A.host)).status === 404, "K-3: a list run out is not served to a host or the person");
  await exec("UPDATE fleet_host_candidates SET not_after_ms = ?1 WHERE host = ?2", Date.now() + 3_600_000, A.host);
  await exec("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1", A.host);
  ok((await get(C, A)).status === 404, "K-3: a revoked peer's list is not served");
  ok((await personGet("acct_k3", A.host)).status === 404, "K-3: nor to the person");
  r = await put(A, await listOf(A, { rev: 9 }));
  ok(r.status === 403 && r.error === "host_revoked", "K-3: a revoked host can't publish", r);
}

// ---- K-5: the person's read checks the certificate itself: a re-paired host's old list and a certificate that no longer
// verifies against the chain are both not_found
{
  const F = await fleetOf("acct_k5"), A = await F.host(), C = await F.host();
  ok((await put(A, await listOf(A))).status === 200 && (await personGet("acct_k5", A.host)).status === 200, "K-5: the list is served to the person");
  // (A re-paired: the pairing now holds C's certificate bytes and hash, a valid certificate that isn't the list's)
  const c = await db.prepare("SELECT cert, bytes FROM fleet_host_certs WHERE host = ?1").bind(C.host).first();
  const a = await db.prepare("SELECT cert, bytes FROM fleet_host_certs WHERE host = ?1").bind(A.host).first();
  await exec("UPDATE fleet_host_certs SET cert = ?1, bytes = ?2 WHERE host = ?3", c.cert, c.bytes, A.host);
  ok((await personGet("acct_k5", A.host)).status === 404, "K-5: another certificate than the list's: not served");
  // (a certificate whose bytes no longer verify: not served, though the row's hash is unchanged)
  await exec("UPDATE fleet_host_certs SET cert = ?1, bytes = ?2 WHERE host = ?3", a.cert, "{}", A.host);
  ok((await personGet("acct_k5", A.host)).status === 404, "K-5: a certificate that doesn't verify: not served");
  await exec("UPDATE fleet_host_certs SET bytes = ?1 WHERE host = ?2", a.bytes, A.host);
  ok((await personGet("acct_k5", A.host)).status === 200, "K-5: restored, served again");
}

// ---- K-4: the Worker's body cap: a PUT over the list's bound (a GET can't carry a body through fetch; the core refuses one)
{
  const F = await fleetOf(), A = await F.host();
  const big = new Uint8Array(core.HOST_CANDIDATES_MAX + 1).fill(32);
  let r = await put(A, big);
  ok(r.status === 413 && r.error === "limit", "K-4: a PUT over the bound is refused", r);
  const before = (await db.prepare("SELECT COUNT(*) AS n FROM fleet_host_candidates WHERE host = ?1").bind(A.host).first()).n;
  ok(before === 0, "K-4: nothing stored");
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
