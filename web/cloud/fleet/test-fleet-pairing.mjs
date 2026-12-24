// ci: web-sync.1 order=17
// Tests for host pairing's service side (web/cloud/fleet/pairing.ts; the pairing service note d3, read with host d3r2):
// the Worker in Miniflare on a real D1 with every migration, the person's session given as the mounting Worker would
// (test-entry.ts takes it from x-test-account), the host's requests signed with a real Sagebrush-Sig, the approval and
// the certificate signed by the fleet's own native device, and the fleet built through the person's real chain route.
// The approve and the append are the signer origin's alone (signer-session-gate-d1.md §3): they are sent with the
// signer's deps (x-test-signer, as the site's SignerGate gives them), and G-0 holds the public path's refusal.
//   node web/cloud/fleet/test-fleet-pairing.mjs
import { execFileSync } from "node:child_process";
import { createHash, createHmac, hkdfSync } from "node:crypto";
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
const tmp = mkdtempSync(join(tmpdir(), "fleet-pairing-"));
for (const m of ["pairing"]) writeFileSync(join(tmp, `${m}.mjs`), execFileSync("bun", ["build", join(here, `${m}.ts`), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const P = await import(pathToFileURL(join(tmp, "pairing.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)); } };
const AUD = "https://dev.sagebrush.space", SITE = "https://fleet.test";
const NOW = Date.now();
const SEED = new Uint8Array(32).fill(7);
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++ & 255).map((x, i) => (i === 0 ? (seedN >> 8) & 255 : x)));
const text = (b) => new TextDecoder().decode(b);
const enc = (s) => new TextEncoder().encode(s);

const ISSUER = "https://api.workos.com/user_management/client_test";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"], bindings: { FLEET_AUD: AUD, LEASE_KEY_SEED: core.b64(SEED), WORKOS_ISSUER: ISSUER } }] }));
const db = await mf.getD1Database("FLEET_DB");
const MIGRATIONS = ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0006_fleet_pairings.sql", "0009_fleet_chain_entries_signed_max.sql", "0010_fleet_grants_signed_max.sql", "0011_fleet_transfers_signed_max.sql", "0012_fleet_host_certs_signed_max.sql", "0013_fleet_revocations_signed_max.sql", "0019_fleet_host_liveness.sql", "0020_fleet_pair_attestations.sql"];
for (const m of MIGRATIONS) for (const stmt of readFileSync(join(here, "migrations", m), "utf8").replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
const all = async (sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
const one = async (sql, ...v) => (await all(sql, ...v))[0] ?? null;

/** A request; `headers` adds test seams and the session. The signed writes (an approve, an append) go with the signer's
 * deps unless `publicPath`. */
async function call(path, { body, headers = {}, method = "POST", publicPath = false } = {}) {
  // (the Worker's clock is the test's NOW unless a row moves it; each call comes from its own source address unless a
  // row names one, so the per-source limits only bind where a row tests them)
  const signed = path === "/api/fleet/v1/pairings/approve" || path === "/api/fleet/v1/chain";
  headers = { "x-test-now": String(NOW), "cf-connecting-ip": `198.51.100.${++sourceN % 250}.${sourceN}`, ...(signed && !publicPath ? { "x-test-signer": "1" } : {}), ...headers };
  const r = await dispatch(mf, SITE + path, { method, headers, ...(body !== undefined ? { body } : {}) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  let json = null;
  try { json = bytes.length ? JSON.parse(text(bytes)) : null; } catch { /* (not JSON) */ }
  return { status: r.status, json, cache: r.headers.get("cache-control") };
}
const errorOf = (r) => r.json?.error ?? null;
let sourceN = 0;

// ---- the host: a fresh id and its two keys, and its signed requests
async function hostOf(name = "lab-box") {
  const h = { host: core.newId(), K: await key(), encRaw: core.random(32), name };
  h.fingerprint = core.b64(await core.hostFingerprint(h.host, h.K.raw, h.encRaw));
  h.body = () => ({ host: h.host, sign_key: core.b64(h.K.raw), enc_key: core.b64(h.encRaw), fingerprint: h.fingerprint, name: h.name });
  return h;
}
/** The Sagebrush-Sig over (method, target, body) with this key, as a host's broker writes it. */
async function sig(host, K, target, body, { ts = NOW, nonce = core.b64(core.random(16)), gen = "1", agent = "-", aud = AUD } = {}) {
  const f = { host, agent, cap: "-", gen, ts: String(ts), nonce, idem: "-", op: "-" };
  const bytes = core.requestBytes(aud, "POST", target, await core.sha256b64(enc(body)), f);
  return `v1 host=${f.host}; agent=${f.agent}; cap=${f.cap}; gen=${f.gen}; ts=${f.ts}; nonce=${f.nonce}; idem=${f.idem}; op=${f.op}; sig=${core.b64(await K.sign(bytes))}`;
}
async function ask(h, { body = JSON.stringify(h.body()), K = h.K, sigHost = h.host, now, seam = {}, sigOpts = {} } = {}) {
  const headers = { "sagebrush-sig": await sig(sigHost, K, "/api/fleet/v1/host/pair", body, { ts: now ?? NOW, ...sigOpts }), ...seam };
  if (now !== undefined) headers["x-test-now"] = String(now);
  return call("/api/fleet/v1/host/pair", { body, headers });
}
async function pollOf(h, pairing, { K = h.K, sigHost = h.host, now, sigOpts = {} } = {}) {
  const body = JSON.stringify({ pairing });
  const headers = { "sagebrush-sig": await sig(sigHost, K, "/api/fleet/v1/host/pair/result", body, { ts: now ?? NOW, ...sigOpts }) };
  if (now !== undefined) headers["x-test-now"] = String(now);
  return call("/api/fleet/v1/host/pair/result", { body, headers });
}

// ---- the person: a fleet made through the chain route, its native device signing the approval and the cert
async function fleetOf(account = "acct-" + core.newId().slice(0, 10)) {
  const f = { fleet: core.newId(), account, seq: 0, head: "" };
  f.N = await key(); f.nId = core.newId(); f.R = await key();
  f.sN = { kind: "device", id: f.nId, alg: "ed25519", key: f.N.key };
  f.body = (op, extra) => ({ fleet: f.fleet, aud: AUD, seq: f.seq, prev: f.head, op, at_ms: NOW, auth_time_ms: NOW, ...extra });
  const g = await core.seal("sb.device-chain.v1", f.sN, f.body("genesis", { device: { id: f.nId, alg: "ed25519", key: core.b64(f.N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(f.R.raw) } }), f.N);
  const r = await call("/api/fleet/v1/chain", { body: g, headers: { "x-test-account": account, "x-test-reauth-ms": String(NOW), "x-fleet-expect-account": account, "x-fleet-expect-reauth-ms": String(NOW) } });
  if (r.status !== 200) throw new Error(`genesis: ${JSON.stringify(r.json)}`);
  f.seq = 1;
  return f;
}
const subjectOf = (h) => ({ host: h.host, sign_key: core.b64(h.K.raw), enc_key: core.b64(h.encRaw), fingerprint: h.fingerprint, name: h.name });
const approvalOf = async (f, h, pairing, { approval = core.newId(), at = NOW, auth = NOW, subject = subjectOf(h), requester = { pairing } } = {}) =>
  text(await core.seal("sb.approval.v1", f.sN, { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, approval, kind: "host-pair", requester, subject,
    subject_hash: await core.sha256b64(enc(core.canonText(subject))), at_ms: at, not_after_ms: at + 600_000, auth_time_ms: auth }, f.N));
const certOf = async (f, h, extra = {}) => text(await core.seal("sb.host-cert.v1", f.sN, { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, host: h.host, sign_key: core.b64(h.K.raw),
  enc_key: core.b64(h.encRaw), fingerprint: h.fingerprint, name: h.name, at_ms: NOW, ...extra }, f.N));
/** `reauth`: the session's reauth_ms; by default the approval's own signed auth_time_ms, as the app signs it ("none": none). */
async function approveAs(f, body, { now, seam, advance, reauth, fresh, session } = {}) {
  const headers = { "x-test-account": f.account };
  let signed = NOW;
  try { signed = JSON.parse(body.approval).body.auth_time_ms; } catch { /* (not an approval: the row tests something else) */ }
  if (reauth !== "none") headers["x-test-reauth-ms"] = String(reauth ?? signed);
  // (the session's grant end, sessions.fresh_until; absent, the default 15 minutes from reauth_ms; "null": ended)
  if (fresh !== undefined) headers["x-test-fresh-until"] = String(fresh);
  if (session !== undefined) headers["x-test-session"] = session;
  if (now !== undefined) headers["x-test-now"] = String(now);
  if (advance !== undefined) headers["x-test-advance-before-claim"] = String(advance);
  if (seam) headers["x-test-pairing"] = seam;
  return call("/api/fleet/v1/pairings/approve", { body: JSON.stringify(body), headers });
}
const lookupAs = (account, code, headers = {}) => call("/api/fleet/v1/pairings/lookup", { body: JSON.stringify({ code }), headers: { "x-test-account": account, ...headers } });
/** A host that asked, and the pairing it got. */
async function asked(name) { const h = await hostOf(name); const r = await ask(h); if (r.status !== 200) throw new Error(`ask: ${JSON.stringify(r.json)}`); return { h, ...r.json }; }

// ---- K: the constants (TESTS P3: the host's horizon depends on the tombstone's retention)
ok(P.PAIRING_TOMBSTONE_MS === 30 * 24 * 3600_000, "K-1: PAIRING_TOMBSTONE_MS is 30 days");
ok(P.PAIRING_HOST_RESUME_MAX_MS === 7 * 24 * 3600_000 && P.PAIRING_HOST_RESUME_MAX_MS <= P.PAIRING_TOMBSTONE_MS / 2, "K-2: the host's 7-day resume horizon is at most half the tombstone's retention");
ok(P.PAIRING_LIFE_MS === 600_000 && P.PAIRING_CLAIM_MS === 60_000 && P.PAIRING_CLAIM_MS > 30_000, "K-3: a pairing lives 10 minutes; a claim's lease is 60 s (it keeps racers apart; the G rows show what keeps a host in one fleet)");
{
  // (the name rule is the schema's own $defs.name: every reserved name and the pattern's edges agree)
  const def = SCHEMAS["fleet.schema.json"].$defs.name, re = new RegExp(def.pattern);
  const names = ["a", "lab-box", "a".repeat(32), "a".repeat(33), "Lab", "-x", "x y", "é", "", ...def.not.enum, "con1", "own-box"];
  const disagree = names.filter((n) => P.isPairingName(n) !== (typeof n === "string" && re.test(n) && n.length >= def.minLength && n.length <= def.maxLength && !def.not.enum.includes(n)));
  ok(disagree.length === 0, "K-4: a pairing's name is exactly the schema's $defs.name (the approval and the certificate carry it)", disagree);
}

// ---- H: the happy path
let happy;
{
  const f = await fleetOf();
  const { h, pairing, code, expires_at_ms } = await asked("lab-box");
  ok(core.isId(pairing) && /^[a-z2-7]{8}$/.test(code) && expires_at_ms === NOW + 600_000, "H-1: the request gives a pairing id, an 8-character code and a 10-minute expiry", { pairing, code, expires_at_ms });
  ok(!JSON.stringify(await all("SELECT * FROM fleet_pairings")).includes(code), "H-2: the code itself is stored nowhere (only its hash)");
  {
    // (SEC N2: a plain SHA-256 of 40 bits is undone by trying them all, so the stored hash is keyed by the Worker)
    const stored = (await one("SELECT code_hash FROM fleet_pairings WHERE pairing = ?1", pairing))?.code_hash;
    const k = Buffer.from(hkdfSync("sha256", SEED, new Uint8Array(0), "sagebrush.fleet.pairing-code.v1", 32));
    ok(stored === createHmac("sha256", k).update(code).digest("base64url"), "H-12: the stored hash is HMAC-SHA-256 under the key HKDF'd from the lease seed", stored);
    ok(stored !== createHash("sha256").update(code).digest("base64url"), "H-13: not the code's plain SHA-256");
  }
  ok((await pollOf(h, pairing)).json?.state === "pending", "H-3: the poll answers pending before the approval");
  const look = await lookupAs(f.account, code.toUpperCase().slice(0, 4) + " - " + code.slice(4));
  ok(look.status === 200 && look.json.pairing === pairing && look.json.fingerprint === h.fingerprint && look.json.name === "lab-box" && look.json.host === h.host,
    "H-4: lookup by the code, in mixed case with spaces and a dash, gives the waiting host's public keys and name", look.json);
  const ap = await approveAs(f, { pairing, approval: await approvalOf(f, h, pairing), cert: await certOf(f, h) });
  ok(ap.status === 200 && ap.json.host === h.host && ap.json.fleet === f.fleet, "H-5: the approval certifies the host in the person's fleet", ap.json);
  const p = await pollOf(h, pairing);
  ok(p.json?.state === "approved" && p.json.fleet === f.fleet, "H-6: the poll answers approved, with the fleet", p.json);
  const certText = Buffer.from(p.json.cert, "base64url").toString("utf8");
  let verified = null;
  try {
    const { state } = await (async () => { const rows = await all("SELECT bytes FROM fleet_chain_entries WHERE fleet = ?1 ORDER BY seq", f.fleet); return { state: await core.replayChain(rows.map((r) => enc(r.bytes)), { aud: AUD, fleet: f.fleet }) }; })();
    verified = await core.verifyHostCert(enc(certText), { aud: AUD, fleet: f.fleet, chain: state });
  } catch (e) { verified = String(e); }
  ok(verified?.body?.host === h.host && verified.body.sign_key === core.b64(h.K.raw), "H-7: the polled cert is the stored certificate and verifies against the fleet's chain", verified);
  ok((await one("SELECT host FROM fleet_hosts WHERE host = ?1", h.host))?.host === h.host, "H-8: the host is now in fleet_hosts, so the existing chain read serves it");
  ok((await one("SELECT fleet, claim FROM fleet_pairings WHERE pairing = ?1", pairing))?.fleet === f.fleet, "H-9: the released claim recorded the fleet; no claim remains");
  ok(p.cache === "no-store", "H-10: no-store");
  ok(errorOf(await lookupAs(f.account, code)) === "not_found", "H-11: the code of an approved pairing finds nothing");
  happy = { f, h, pairing };
}

// ---- LV (migration 0019): a gpu-course host's own signed pairing requests refresh its liveness; a pair request for its
// id under another key (anyone can sign one with a key of their own) doesn't
{
  const { f, h, pairing } = happy;
  const old = NOW - 3_600_000;
  const seen = async () => (await one("SELECT seen_ms FROM fleet_host_liveness WHERE host = ?1", h.host))?.seen_ms;
  await db.prepare("INSERT INTO fleet_host_liveness (fleet, host, kind, seen_ms) VALUES (?1, ?2, 'gpu-course', ?3)").bind(f.fleet, h.host, old).run();
  ok((await pollOf(h, pairing)).json?.state === "approved" && (await seen()) > old, "LV-1: the host's poll of its approved pairing refreshes seen_ms");
  await db.prepare("UPDATE fleet_host_liveness SET seen_ms = ?1 WHERE host = ?2").bind(old, h.host).run();
  ok((await ask(h)).status === 200 && (await seen()) > old, "LV-2: its pair request again, under its paired key, refreshes seen_ms");
  await db.prepare("UPDATE fleet_host_liveness SET seen_ms = ?1 WHERE host = ?2").bind(old, h.host).run();
  const X = { ...h, K: await key() };
  X.fingerprint = core.b64(await core.hostFingerprint(h.host, X.K.raw, h.encRaw));
  X.body = () => ({ host: h.host, sign_key: core.b64(X.K.raw), enc_key: core.b64(h.encRaw), fingerprint: X.fingerprint, name: h.name });
  await ask(X);
  ok((await seen()) === old, "LV-3: a pair request for its id under another key refreshes nothing");
  // (its pairing revoked: its own key's poll refreshes nothing either; restored after, for the rows below that use it)
  await db.prepare("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1").bind(h.host).run();
  await pollOf(h, pairing);
  ok((await seen()) === old, "LV-4: a revoked pairing's own poll refreshes nothing");
  await db.prepare("UPDATE fleet_hosts SET revoked = 0 WHERE host = ?1").bind(h.host).run();
  await db.prepare("DELETE FROM fleet_host_liveness WHERE host = ?1").bind(h.host).run();
}

// ---- HC: a full fleet's approve says which cap it hit: its live hosts, or every row it has kept
{
  const f = await fleetOf();
  const fill = async (n, revoked) => { for (let i = 0; i < n; i++) await db.prepare("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?3, ?4)").bind(core.newId(), f.fleet, core.b64(core.random(32)), revoked).run(); };
  const approve = async () => { const { h, pairing } = await asked("lab-box"); return approveAs(f, { pairing, approval: await approvalOf(f, h, pairing), cert: await certOf(f, h) }); };
  await fill(64, 0);
  let r = await approve();
  ok(r.json?.error === "limit" && r.json.cap === "live_hosts" && r.json.max === 64, "HC-1: 64 live hosts: limit, cap live_hosts, max 64", r.json);
  await db.prepare("UPDATE fleet_hosts SET revoked = 1 WHERE fleet = ?1").bind(f.fleet).run();
  await fill(256 - 64, 1);
  r = await approve();
  ok(r.json?.error === "limit" && r.json.cap === "host_rows" && r.json.max === 256, "HC-2: 256 rows, none live: limit, cap host_rows, max 256", r.json);
}

// ---- AT (P1'): an attested approve. GPU control's attestation (its pair-attestation token, signed as control signs it)
// for exactly this pairing, environment and person: verified before anything is written, then recorded with the
// gpu-course marker in the pairing's own batch. Every refusal pairs nothing and leaves the pairing to be approved.
{
  const b64u = (b) => Buffer.from(b).toString("base64url");
  const CK = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]), XK = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pin = `k1 ${b64u(new Uint8Array(await crypto.subtle.exportKey("raw", CK.publicKey)))}`;
  const SUB = "user_01JPAIRTEST";
  const nowS = Math.floor(NOW / 1000);
  const token = async (h, code, over = {}, { key = CK, kid = "k1" } = {}) => {
    const c = { v: 1, kind: "pair-attestation", jti: b64u(crypto.getRandomValues(new Uint8Array(16))), iat: nowS - 10, exp: nowS + 590, mch: "m_gpu7", inc: 2,
      code: `${code.slice(0, 4)}-${code.slice(4)}`.toUpperCase(), hfp: core.showFingerprint(core.unb64(h.fingerprint, 32)), sub: SUB, aud: AUD, ...over };
    if (over.aud === null) delete c.aud;
    const hd = b64u(enc(JSON.stringify({ alg: "EdDSA", kid }))), pl = b64u(enc(JSON.stringify(c)));
    return { c, t: `${hd}.${pl}.${b64u(new Uint8Array(await crypto.subtle.sign("Ed25519", key.privateKey, enc(`${hd}.${pl}`))))}` };
  };
  const approveAtt = async (f, h, pairing, att, { identity = `${ISSUER} ${SUB}`, keyPin = pin, advance } = {}) => {
    const headers = { "x-test-account": f.account, "x-test-reauth-ms": String(NOW), "x-test-now": String(NOW), ...(advance !== undefined ? { "x-test-advance-before-claim": String(advance) } : {}), ...(identity ? { "x-test-identity": identity } : {}), ...(keyPin ? { "x-test-attest-key": keyPin } : {}) };
    const body = { pairing, approval: await approvalOf(f, h, pairing), cert: await certOf(f, h), ...(att === undefined ? {} : { attestation: att }) };
    return call("/api/fleet/v1/pairings/approve", { body: JSON.stringify(body), headers });
  };
  const paired = async (h) => !!(await one("SELECT host FROM fleet_hosts WHERE host = ?1", h.host));
  const f = await fleetOf();
  // AT-1: the attested approve pairs, records the attestation and marks the host gpu-course
  {
    const { h, pairing, code } = await asked("gpu-pod");
    const { c, t } = await token(h, code);
    const r = await approveAtt(f, h, pairing, t);
    ok(r.status === 200 && r.json?.attested === true && r.json.host === h.host, "AT-1: an attested approve pairs the host, attested", r.json);
    const rec = await one("SELECT jti, fleet, kid, mch, inc, exp_s FROM fleet_pair_attestations WHERE host = ?1", h.host);
    ok(rec?.jti === c.jti && rec.fleet === f.fleet && rec.kid === "k1" && rec.mch === "m_gpu7" && rec.inc === "2" && rec.exp_s === c.exp, "AT-1: its record: jti, kid, machine and incarnation", rec);
    const lv = await one("SELECT kind, seen_ms, expired_ms FROM fleet_host_liveness WHERE host = ?1", h.host);
    ok(lv?.kind === "gpu-course" && lv.seen_ms === NOW && lv.expired_ms === null, "AT-1: the host is marked gpu-course, seen at the approve", lv);
    // AT-2: the same attestation again, on another pairing: used, nothing paired
    // (its own code and fingerprint, but the spent jti: everything else checks, and the jti is refused)
    const second = await asked("gpu-pod");
    const r2 = await approveAtt(f, second.h, second.pairing, (await token(second.h, second.code, { jti: c.jti })).t);
    ok(r2.status === 409 && r2.json?.error === "attestation_used" && !(await paired(second.h)), "AT-2: a spent attestation on another pairing: attestation_used, nothing paired", r2.json);
  }
  // AT-3..: each refusal, before anything is written; then the pairing is still approvable
  const refused = async (what, build, opts, reason) => {
    const { h, pairing, code } = await asked("gpu-pod");
    const att = await build(h, code);
    const r = await approveAtt(f, h, pairing, att, opts);
    const want = reason === "bad_form" ? r.json?.error === "bad_form" : r.json?.error === "attestation_invalid" && r.json.reason === reason;
    ok(want && !(await paired(h)) && !(await one("SELECT host FROM fleet_host_liveness WHERE host = ?1", h.host)), `AT: ${what}: refused (${reason}), nothing written`, r.json);
    const again = await approveAtt(f, h, pairing, undefined);
    ok(again.status === 200 && again.json?.attested === undefined && (await paired(h)) && !(await one("SELECT host FROM fleet_host_liveness WHERE host = ?1", h.host)), `AT: ${what}: the pairing is still approvable, hand-typed (no marker)`, again.json);
  };
  await refused("another person (the token's sub isn't the session's)", async (h, code) => (await token(h, code, { sub: "user_02OTHER" })).t, {}, "sub");
  await refused("the session's identity under another issuer", async (h, code) => (await token(h, code)).t, { identity: `https://other.example ${SUB}` }, "session identity");
  await refused("a session with no identity", async (h, code) => (await token(h, code)).t, { identity: null }, "session identity");
  await refused("another pairing's code", async (h) => (await token(h, "abcdefgh")).t, {}, "code");
  await refused("another host's fingerprint", async (h, code) => (await token(h, code, { hfp: "AAAA-AAAA-AAAA-AAAA-AAAA" })).t, {}, "hfp");
  await refused("the full fingerprint instead of its shown form", async (h, code) => (await token(h, code, { hfp: h.fingerprint })).t, {}, "hfp");
  await refused("a key that isn't pinned", async (h, code) => (await token(h, code, {}, { key: XK })).t, {}, "signature");
  await refused("an unpinned kid", async (h, code) => (await token(h, code, {}, { kid: "k9" })).t, {}, "unknown kid");
  await refused("nothing pinned", async (h, code) => (await token(h, code)).t, { keyPin: null }, "unknown kid");
  await refused("another environment's aud", async (h, code) => (await token(h, code, { aud: "https://sagebrush.space" })).t, {}, "aud");
  await refused("no aud (required on DEV since control sends it)", async (h, code) => (await token(h, code, { aud: null })).t, {}, "aud");
  await refused("expired", async (h, code) => (await token(h, code, { iat: nowS - 700, exp: nowS - 100 })).t, {}, "expired");
  await refused("an attestation that isn't a string", async () => 42, {}, "bad_form");
  // AT-X: the attestation's life is checked again at the claim's fresh clock, as the approval's and the sign-in's are:
  // one valid when verified but run out (past exp + the skew) by the claim is refused, with nothing claimed or written
  {
    const { h, pairing, code } = await asked("gpu-pod");
    const state = async () => JSON.stringify([await one("SELECT claim, fleet FROM fleet_pairings WHERE pairing = ?1", pairing),
      await one("SELECT COUNT(*) AS n FROM fleet_pairing_approvals WHERE pairing = ?1", pairing),
      await one("SELECT host FROM fleet_hosts WHERE host = ?1", h.host), await one("SELECT host FROM fleet_host_certs WHERE host = ?1", h.host),
      await one("SELECT jti FROM fleet_pair_attestations WHERE host = ?1", h.host), await one("SELECT host FROM fleet_host_liveness WHERE host = ?1", h.host)]);
    const before = await state();
    const { t } = await token(h, code, { iat: nowS - 10, exp: nowS + 30 });
    const r = await approveAtt(f, h, pairing, t, { advance: (30 + 60 + 1) * 1000 });
    ok(r.json?.error === "attestation_invalid" && r.json.reason === "expired" && (await state()) === before,
      "AT-X: run out between the verify and the claim: attestation_invalid (expired); the pairing, its approvals, the host and the record unchanged", r.json);
    // (the inside-window control: the same token with the claim's clock still inside exp + the skew pairs)
    const r2 = await approveAtt(f, h, pairing, (await token(h, code, { iat: nowS - 10, exp: nowS + 30 })).t, { advance: (30 + 60 - 2) * 1000 });
    ok(r2.status === 200 && r2.json?.attested === true, "AT-X: still inside the window at the claim: paired, attested", r2.json);
  }
}

// ---- R: the request
{
  const h = await hostOf();
  const other = await key();
  ok(errorOf(await ask(h, { K: other })) === "bad_signature", "R-1: a header signed by another key: bad_signature");
  const h2 = await hostOf();
  ok(errorOf(await ask(h, { sigHost: h2.host })) === "bad_signature", "R-2: the header's host isn't the body's: bad_signature");
  ok(errorOf(await ask(h, { sigOpts: { aud: "https://sagebrush.space" } })) === "bad_signature", "R-3: signed for another audience: bad_signature (aud is in the signed bytes)");
  ok(errorOf(await ask(h, { sigOpts: { ts: NOW - 300_001 } })) === "clock_skew", "R-4: ts 5 minutes and 1 ms off: clock_skew");
  ok(errorOf(await ask(h, { sigOpts: { gen: "2" } })) === "bad_form", "R-5: gen other than 1: bad_form");
  ok(errorOf(await ask(h, { sigOpts: { agent: core.newId() } })) === "bad_form", "R-6: an agent in the header: bad_form");
  const nonce = core.b64(core.random(16));
  const first = await ask(h, { sigOpts: { nonce } });
  ok(first.status === 200, "R-7: (a first request)");
  ok(errorOf(await ask(h, { sigOpts: { nonce } })) === "replay", "R-8: the same nonce again: replay");
  const bad = await hostOf();
  const zeroFp = core.b64(await core.hostFingerprint(bad.host, bad.K.raw, new Uint8Array(32)));
  for (const [what, mut] of [
    ["a fingerprint that isn't the keys'", (b) => ({ ...b, fingerprint: core.b64(core.random(32)) })],
    ["an all-zero enc_key (its fingerprint recomputed, so only the zero check refuses it)", (b) => ({ ...b, enc_key: core.b64(new Uint8Array(32)), fingerprint: zeroFp })],
    ["a name with a space", (b) => ({ ...b, name: "lab box" })],
    ["a name of 33 characters", (b) => ({ ...b, name: "a".repeat(33) })],
    ["a reserved name", (b) => ({ ...b, name: "con" })],
    ["an extra field", (b) => ({ ...b, extra: 1 })],
    ["a missing field", ({ name, ...b }) => b],
    ["a host that isn't an id", (b) => ({ ...b, host: "X" })],
  ]) {
    const body = JSON.stringify(mut(bad.body()));
    ok(errorOf(await ask(bad, { body })) === "bad_form", `R-9: ${what}: bad_form`);
  }
  ok(errorOf(await ask(bad, { body: JSON.stringify({ ...bad.body(), name: "x".repeat(4096) }) })) === "limit", "R-10: a body over 4 KiB: limit");
  // (a host id already certified through no pairing: never rebound)
  const direct = await hostOf();
  await db.prepare("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)").bind(direct.host, happy.f.fleet, core.b64(direct.K.raw), direct.fingerprint).run();
  ok(errorOf(await ask(direct)) === "bad_form", "R-11: a host id already in fleet_hosts without a pairing: bad_form");
}

// ---- I: idempotent create (§0, P2)
{
  const { h, pairing, code } = await asked();
  const again = await ask(h);
  ok(again.status === 200 && again.json.pairing === pairing && again.json.code !== code && again.json.expires_at_ms === NOW + 600_000, "I-1: a re-POST: the same pairing and expiry, a new code", again.json);
  const f = await fleetOf();
  ok(errorOf(await lookupAs(f.account, code)) === "not_found", "I-2: the old code is dead at once");
  ok((await lookupAs(f.account, again.json.code)).json?.pairing === pairing, "I-3: the new code finds the pairing");
  ok((await all("SELECT * FROM fleet_pairings WHERE host = ?1", h.host)).length === 1, "I-4: still one row for the host id");
  const other = await key();
  ok(errorOf(await ask(h, { body: JSON.stringify({ ...h.body(), sign_key: core.b64(other.raw), fingerprint: core.b64(await core.hostFingerprint(h.host, other.raw, h.encRaw)) }), K: other })) === "bad_form",
    "I-5: the same host id with other keys: bad_form");
  const re = await ask(happy.h);
  ok(re.json?.state === "approved" && re.json.pairing === happy.pairing, "I-6: a re-POST after approval answers {pairing, state: approved}", re.json);
  // (an approval in flight across a code rotation still succeeds: approve goes by pairing, not by code)
  const g = await asked();
  const ap = await approvalOf(f, g.h, g.pairing), cert = await certOf(f, g.h);
  await ask(g.h);
  ok((await approveAs(f, { pairing: g.pairing, approval: ap, cert })).status === 200, "I-7: an approve in flight across a code rotation succeeds");
  // (two first requests racing for one host id: one row, both answers name it)
  const r = await hostOf();
  const [a, b] = await Promise.all([ask(r), ask(r)]);
  ok(a.status === 200 && b.status === 200 && a.json.pairing === b.json.pairing && (await all("SELECT * FROM fleet_pairings WHERE host = ?1", r.host)).length === 1,
    "I-8: two first requests racing: one row, both name it", { a: a.json, b: b.json });
}

// ---- X: expiry and tombstones (P2)
{
  const { h, pairing, code } = await asked();
  const later = NOW + 600_000;
  ok((await pollOf(h, pairing, { now: later })).json?.state === "expired", "X-1: the poll answers expired at expires_at_ms");
  const re = await ask(h, { now: later + 1 });
  ok(re.json?.state === "expired" && re.json.pairing === pairing && re.json.code === undefined, "X-2: a re-POST after expiry answers expired: no new pairing, no code", re.json);
  // (another request sweeps: the row becomes a tombstone, its code cleared)
  await ask(await hostOf(), { now: later + 2 });
  const row = await one("SELECT code_hash FROM fleet_pairings WHERE pairing = ?1", pairing);
  ok(row && row.code_hash === null, "X-3: the expired row is a tombstone: its code cleared", row);
  const f = await fleetOf();
  ok(errorOf(await lookupAs(f.account, code, { "x-test-now": String(later + 3) })) === "not_found", "X-4: the tombstone's code finds nothing");
  ok((await ask(h, { now: later + 3 })).json?.state === "expired" && (await pollOf(h, pairing, { now: later + 3 })).json?.state === "expired", "X-5: after the sweep, a re-POST and a poll still answer expired");
  const day30 = NOW + 600_000 + P.PAIRING_TOMBSTONE_MS;
  await ask(await hostOf(), { now: day30 + 10 });
  ok((await one("SELECT 1 AS x FROM fleet_pairings WHERE pairing = ?1", pairing)) === null, "X-6: the tombstone is deleted 30 days after the expiry");
  const fresh = await asked();
  ok(fresh.pairing !== pairing, "X-7: a NEW host id makes a new pairing");
  // (an approve after the expiry)
  const g = await asked();
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, { at: NOW + 600_000, auth: NOW + 600_000 }), cert: await certOf(f, g.h) }, { now: NOW + 600_000 })) === "not_found",
    "X-8: an approve at expires_at_ms: not_found");
}

// ---- L: limits
{
  const src = { "cf-connecting-ip": "203.0.113.9" };
  const hs = [];
  for (let i = 0; i < 6; i++) hs.push(await hostOf());
  const rs = [];
  for (const h of hs) rs.push(await ask(h, { seam: src }));
  ok(rs.slice(0, 5).every((r) => r.status === 200) && errorOf(rs[5]) === "limit", "L-1: the 6th live pairing from one source: limit", rs.map((r) => r.status));
  const src2 = { "cf-connecting-ip": "203.0.113.10" };
  let last;
  for (let i = 0; i < 11; i++) { const h = await hostOf(); last = await ask(h, { seam: src2, now: NOW + 600_001 + i }); }
  ok(errorOf(last) === "rate", "L-2: the 11th request in an hour from one source: rate", last.json);
  const lowered = await ask(await hostOf(), { seam: { "x-test-pairing-total": "1", "cf-connecting-ip": "203.0.113.11" } });
  ok(errorOf(lowered) === "limit", "L-3: the total cap of live pairings (lowered through a seam): limit");
  const g = await asked();
  let p;
  for (let i = 0; i < 31; i++) p = await pollOf(g.h, g.pairing);
  ok(errorOf(p) === "rate", "L-4: the 31st poll in a minute: rate");
  const f = await fleetOf();
  let l;
  for (let i = 0; i < 11; i++) l = await lookupAs(f.account, "aaaaaaaa");
  ok(errorOf(l) === "rate", "L-5: the 11th lookup in a minute from one account: rate");
  // (31 lookups from one source over 4 accounts, about 8 each: under the per-account 10, over the per-source 30)
  const oneSource = { "cf-connecting-ip": "203.0.113.77" };
  for (let i = 0; i < 31; i++) l = await lookupAs("acct-src" + (i % 4), "aaaaaaaa", oneSource);
  ok(errorOf(l) === "rate", "L-6: the 31st lookup in a minute from one source, over 4 accounts: rate");
}

// ---- the poll's nonce: a captured poll can't be replayed inside its window
{
  const h = await hostOf();
  const first = await ask(h);
  const nonce = core.b64(core.random(16));
  ok((await pollOf(h, first.json.pairing, { sigOpts: { nonce } })).status === 200, "R-12: a first poll");
  ok(errorOf(await pollOf(h, first.json.pairing, { sigOpts: { nonce } })) === "replay", "R-12: the same poll nonce again: replay");
}

// ---- Q: the poll's answers to the wrong asker
{
  const g = await asked(), other = await asked();
  ok(errorOf(await pollOf(g.h, g.pairing, { K: await key() })) === "not_found", "Q-1: a poll signed by another key: not_found");
  ok(errorOf(await pollOf(other.h, g.pairing)) === "not_found", "Q-2: the right key for ANOTHER pairing: not_found");
  ok(errorOf(await pollOf(g.h, core.newId())) === "not_found", "Q-3: an unknown pairing: not_found");
}

// ---- G-0: the write gate on the public path (d1 §3): an approve is 403 signer_required before its body, the session or
// any rate is read, so nothing is written; a lookup stays on the public path
{
  const f = await fleetOf();
  const g = await asked("gate-box");
  const cert = await certOf(f, g.h);
  const approval = await approvalOf(f, g.h, g.pairing);
  const state = async () => JSON.stringify([await all("SELECT * FROM fleet_pairings ORDER BY 1"), await all("SELECT * FROM fleet_pairing_approvals ORDER BY 1"), await all("SELECT * FROM fleet_host_certs ORDER BY 1"), await all("SELECT key FROM fleet_bucket_hits WHERE key LIKE 'pair-approve:%' ORDER BY 1")]);
  const before = await state();
  for (const [what, headers] of [["a fresh session", { "x-test-account": f.account, "x-test-reauth-ms": String(NOW) }], ["no session", {}], ["a session store that would fail", { "x-test-account": f.account, "x-test-session": "throw" }]]) {
    const r = await call("/api/fleet/v1/pairings/approve", { body: JSON.stringify({ pairing: g.pairing, approval, cert }), headers, publicPath: true });
    ok(r.status === 403 && errorOf(r) === "signer_required" && r.cache === "no-store", `G-0: a public approve with ${what}: 403 signer_required`, r);
  }
  ok(errorOf(await call("/api/fleet/v1/pairings/approve", { body: "x".repeat(P.APPROVE_BODY_MAX + 10), headers: { "x-test-account": f.account }, publicPath: true })) === "signer_required", "G-0: a public approve's body over APPROVE_BODY_MAX is never read (signer_required, not limit)");
  ok(errorOf(await call("/api/fleet/v1/chain", { body: "{}", headers: { "x-test-account": f.account, "x-test-reauth-ms": String(NOW) }, publicPath: true })) === "signer_required", "G-0: a public append: signer_required");
  ok((await state()) === before && (await pollOf(g.h, g.pairing)).json?.state === "pending", "G-0: nothing written: the pairing still pending, no approval spent, no certificate, no rate hit");
  const looked = await call("/api/fleet/v1/pairings/lookup", { body: JSON.stringify({ code: g.code }), headers: { "x-test-account": f.account }, publicPath: true });
  ok(looked.status === 200 && looked.json?.pairing === g.pairing, "G-0: a lookup on the public path stands", looked);
  const done = await approveAs(f, { pairing: g.pairing, approval, cert });
  ok(done.status === 200 && (await pollOf(g.h, g.pairing)).json?.state === "approved", "G-0 (control): the same approve with the signer's deps: approved", done);
}

// ---- A: approve
{
  const f = await fleetOf(), f2 = await fleetOf();
  const g = await asked();
  const cert = await certOf(f, g.h);
  ok(errorOf(await call("/api/fleet/v1/pairings/approve", { body: "{}" })) === "unauthenticated", "A-1: no session: unauthenticated");
  // (the approval's body cap at its edge: the body is read before the session, so a body of exactly APPROVE_BODY_MAX
  // reaches the session check, and one byte more is refused unread)
  const padTo = (n) => { const s = JSON.stringify({ pairing: g.pairing, approval: "{}", cert: "{}" }); return s + " ".repeat(n - s.length); };
  ok(P.APPROVE_BODY_MAX === 2 * 65536 + 1024, "A-1b: the approval's body cap is 132,096 bytes", P.APPROVE_BODY_MAX);
  ok(errorOf(await call("/api/fleet/v1/pairings/approve", { body: padTo(P.APPROVE_BODY_MAX) })) === "unauthenticated", "A-1b: a body of exactly APPROVE_BODY_MAX is read");
  ok(errorOf(await call("/api/fleet/v1/pairings/approve", { body: padTo(P.APPROVE_BODY_MAX + 1) })) === "limit", "A-1b: APPROVE_BODY_MAX + 1: limit");
  const full = await call("/api/fleet/v1/pairings/approve", { body: padTo(P.APPROVE_BODY_MAX), headers: { "x-test-account": "acct-nofleet", "x-test-reauth-ms": String(NOW) } });
  ok(errorOf(full) === "no_fleet", "A-1b: with a session, the full-size body is parsed (no_fleet)", full);
  ok(errorOf(await approveAs({ account: "acct-nofleet" }, { pairing: g.pairing, approval: "{}", cert: "{}" })) === "no_fleet", "A-2: an account with no fleet: no_fleet");
  ok(errorOf(await approveAs(f2, { pairing: g.pairing, approval: await approvalOf(f2, g.h, g.pairing), cert })) === "not_granted", "A-3: a cert for another account's fleet: not_granted");
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, core.newId()), cert })) === "approval_mismatch", "A-4: an approval for another pairing: approval_mismatch");
  const swapped = { ...subjectOf(g.h), name: "evil-box" };
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, { subject: swapped }), cert })) === "approval_mismatch", "A-5: an approval naming other than the stored host: approval_mismatch");
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, { auth: NOW - 900_001 }), cert })) === "fresh_auth_required", "A-6: a sign-in older than 15 minutes: fresh_auth_required");
  const otherH = await hostOf();
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing), cert: await certOf(f, otherH) })) === "approval_mismatch", "A-7: a cert naming other keys: approval_mismatch");
  // (an approval spent on a claim whose pairHost failed is never accepted again)
  const g2 = await asked();
  const used = await approvalOf(f, g2.h, g2.pairing);
  const fail = await approveAs(f, { pairing: g2.pairing, approval: used, cert: await certOf(f, g2.h, { chain_seq: 99 }) });
  ok(fail.status !== 200, "A-8: (a cert pairHost refuses, after the claim)", fail.json);
  ok(errorOf(await approveAs(f, { pairing: g2.pairing, approval: used, cert: await certOf(f, g2.h) })) === "approval_used", "A-9: that approval again: approval_used");
  ok((await pollOf(g2.h, g2.pairing)).json?.state === "pending", "A-10: the pairing is still pending, its claim released");
  ok((await approveAs(f, { pairing: g2.pairing, approval: await approvalOf(f, g2.h, g2.pairing), cert: await certOf(f, g2.h) })).status === 200, "A-11: a NEW approval then certifies it");
  ok(errorOf(await approveAs(f, { pairing: g2.pairing, approval: await approvalOf(f, g2.h, g2.pairing), cert: await certOf(f, g2.h) })) === "not_found", "A-12: approving an already-approved pairing: not_found");
}

// ---- C: the single-winner claim (P1)
{
  // (two accounts racing, both verified: exactly one certificate, in the winner's fleet; the loser's approval unspent)
  const fa = await fleetOf(), fb = await fleetOf();
  const g = await asked();
  const [ra, rb] = await Promise.all([
    approveAs(fa, { pairing: g.pairing, approval: await approvalOf(fa, g.h, g.pairing), cert: await certOf(fa, g.h) }, { seam: "wait-before-claim:50" }),
    approveAs(fb, { pairing: g.pairing, approval: await approvalOf(fb, g.h, g.pairing), cert: await certOf(fb, g.h) }, { seam: "wait-before-claim:50" }),
  ]);
  const wins = [ra, rb].filter((r) => r.status === 200);
  const certs = await all("SELECT fleet FROM fleet_host_certs WHERE host = ?1", g.h.host);
  ok(wins.length === 1 && certs.length === 1 && certs[0].fleet === wins[0].json.fleet, "C-1: two accounts racing: exactly one certificate, in the winner's fleet", { ra: ra.json, rb: rb.json, certs });
  const loser = ra.status === 200 ? rb : ra;
  ok(["in_progress", "not_found"].includes(errorOf(loser)), "C-2: the loser is refused in_progress (or not_found once certified)", loser.json);
  ok((await all("SELECT approval FROM fleet_pairing_approvals WHERE pairing = ?1", g.pairing)).length === 1, "C-3: only the winner's approval was spent");
  ok((await one("SELECT fleet FROM fleet_pairings WHERE pairing = ?1", g.pairing))?.fleet === wins[0].json.fleet, "C-4: the pairing's fleet is the winner's");
  // (ten racers)
  const g10 = await asked();
  const fs = [];
  for (let i = 0; i < 10; i++) fs.push(await fleetOf());
  const bodies = await Promise.all(fs.map(async (f) => ({ f, body: { pairing: g10.pairing, approval: await approvalOf(f, g10.h, g10.pairing), cert: await certOf(f, g10.h) } })));
  const rs = await Promise.all(bodies.map(({ f, body }) => approveAs(f, body)));
  ok(rs.filter((r) => r.status === 200).length === 1 && (await all("SELECT fleet FROM fleet_host_certs WHERE host = ?1", g10.h.host)).length === 1, "C-5: ten racers: one certificate", rs.map((r) => r.status));
  // (a holder that dies holding the claim: in_progress until the lease lapses, then a second approval certifies)
  const f = await fleetOf();
  const gd = await asked();
  const dead = await approveAs(f, { pairing: gd.pairing, approval: await approvalOf(f, gd.h, gd.pairing), cert: await certOf(f, gd.h) }, { seam: "die-after-claim" });
  ok(dead.status === 503, "C-6: (the holder dies after its claim)", dead);
  ok(errorOf(await approveAs(f, { pairing: gd.pairing, approval: await approvalOf(f, gd.h, gd.pairing), cert: await certOf(f, gd.h) })) === "in_progress", "C-7: a second approval within the lease: in_progress");
  const lapsed = NOW + 60_001;
  const second = await approveAs(f, { pairing: gd.pairing, approval: await approvalOf(f, gd.h, gd.pairing, { at: lapsed, auth: lapsed }), cert: await certOf(f, gd.h) }, { now: lapsed });
  ok(second.status === 200, "C-8: after the lease lapses, a second approval claims and certifies", second.json);
  // (a holder that dies AFTER pairHost: the cert stands; a later approval is not_found; the poll answers approved)
  const ga = await asked();
  const late = await approveAs(f, { pairing: ga.pairing, approval: await approvalOf(f, ga.h, ga.pairing), cert: await certOf(f, ga.h) }, { seam: "die-after-pair" });
  ok(late.status === 503, "C-9: (the holder dies after pairing)");
  ok(errorOf(await approveAs(f, { pairing: ga.pairing, approval: await approvalOf(f, ga.h, ga.pairing), cert: await certOf(f, ga.h) })) === "not_found", "C-10: a later approval: not_found (the cert stands)");
  ok((await pollOf(ga.h, ga.pairing)).json?.state === "approved", "C-11: the poll answers approved (derived from the cert)");
}

// ---- W: the state is the pairing's own key's certificate, not any certificate under its host id
{
  const g = await asked();
  const other = await key(), f = await fleetOf();
  await db.prepare("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?1, ?2, ?3, ?4, 0)").bind(g.h.host, f.fleet, core.b64(other.raw), core.b64(core.random(32))).run();
  await db.prepare("INSERT INTO fleet_host_certs (fleet, host, cert, bytes) VALUES (?1, ?2, ?3, '{}')").bind(f.fleet, g.h.host, core.b64(core.random(32))).run();
  ok((await pollOf(g.h, g.pairing)).json?.state === "pending", "W-1: a certificate for the host id under OTHER keys doesn't approve this pairing");
}

// ---- E: an approve for an expired pairing is not_found before any approval check
{
  const f = await fleetOf();
  const g = await asked();
  const late = NOW + 600_000;
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, core.newId(), { at: late, auth: late }), cert: await certOf(f, g.h) }, { now: late })) === "not_found",
    "E-1: an expired pairing with a mismatched approval: not_found (the pairing is checked first)");
}

// ---- U: a spent approval is refused even while another approve holds the claim
{
  const f = await fleetOf();
  const g = await asked();
  const spent = await approvalOf(f, g.h, g.pairing);
  await approveAs(f, { pairing: g.pairing, approval: spent, cert: await certOf(f, g.h, { chain_seq: 99 }) });
  await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing), cert: await certOf(f, g.h) }, { seam: "die-after-claim" });
  ok(errorOf(await approveAs(f, { pairing: g.pairing, approval: spent, cert: await certOf(f, g.h) })) === "approval_used", "U-1: a spent approval while another claim is live: approval_used, not in_progress");
}

// ---- Z: a slow holder's late release never clears a newer holder's claim
{
  const fa = await fleetOf(), fb = await fleetOf();
  const g = await asked();
  const lapsed = NOW + 60_001;
  // (A claims, waits past its lease, then fails in pairHost and releases; meanwhile B claims after the lapse and waits)
  const a = approveAs(fa, { pairing: g.pairing, approval: await approvalOf(fa, g.h, g.pairing), cert: await certOf(fa, g.h, { chain_seq: 99 }) }, { seam: "wait-after-claim:400" });
  await new Promise((r) => setTimeout(r, 150));
  const bBody = { pairing: g.pairing, approval: await approvalOf(fb, g.h, g.pairing, { at: lapsed, auth: lapsed }), cert: await certOf(fb, g.h) };
  const b = approveAs(fb, bBody, { now: lapsed, seam: "wait-after-claim:900" });
  await a;
  await new Promise((r) => setTimeout(r, 200));
  const mid = await one("SELECT claim_account FROM fleet_pairings WHERE pairing = ?1", g.pairing);
  ok(mid?.claim_account === fb.account, "Z-1: after A's late release, B's claim still stands", mid);
  ok((await b).status === 200, "Z-2: B then certifies");
}

// ---- V: a revoked host
{
  const { h, pairing } = happy;
  await db.prepare("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1").bind(h.host).run();
  ok((await pollOf(h, pairing)).json?.state === "expired", "V-1: a revoked host's poll answers expired");
  ok((await ask(h)).json?.state === "expired", "V-2: and its re-POST answers expired");
}

// ---- G: a holder whose lease lapsed can still be running (a Worker's 30 s limit is CPU time), so two holders can both
// reach pairHost; the host still lands in exactly one fleet, because fleet_hosts.host is a global key (SEC N1)
for (const order of ["B-first", "A-first"]) {
  const fa = await fleetOf(), fb = await fleetOf();
  const g = await asked();
  const lapsed = NOW + P.PAIRING_CLAIM_MS + 1;
  // (A claims first and holds past its lease; B claims after the lapse. B-first: B's pairHost runs before A's; A-first:
  // A's runs before B's)
  const aWait = order === "B-first" ? 700 : 300, bWait = order === "B-first" ? 0 : 900;
  const a = approveAs(fa, { pairing: g.pairing, approval: await approvalOf(fa, g.h, g.pairing), cert: await certOf(fa, g.h) }, { seam: `wait-after-claim:${aWait}` });
  await new Promise((r) => setTimeout(r, 150));
  const b = approveAs(fb, { pairing: g.pairing, approval: await approvalOf(fb, g.h, g.pairing, { at: lapsed, auth: lapsed }), cert: await certOf(fb, g.h) },
    bWait ? { now: lapsed, seam: `wait-after-claim:${bWait}` } : { now: lapsed });
  const [ra, rb] = await Promise.all([a, b]);
  const winner = order === "B-first" ? fb : fa, [win, lose] = order === "B-first" ? [rb, ra] : [ra, rb];
  const hosts = await all("SELECT fleet FROM fleet_hosts WHERE host = ?1", g.h.host), certs = await all("SELECT fleet FROM fleet_host_certs WHERE host = ?1", g.h.host);
  ok(hosts.length === 1 && certs.length === 1 && hosts[0].fleet === winner.fleet && certs[0].fleet === winner.fleet, `G-${order}-1: the host is in exactly one fleet, the first pairHost's`, { hosts, certs });
  ok(win.status === 200 && lose.status !== 200, `G-${order}-2: the first pairHost succeeds and the late one is refused`, { ra, rb });
  ok((await one("SELECT claim FROM fleet_pairings WHERE pairing = ?1", g.pairing))?.claim === null, `G-${order}-3: no claim is left behind`);
  const st = (await pollOf(g.h, g.pairing, { now: lapsed + 10 })).json;
  ok(st?.state === "approved" && st?.fleet === winner.fleet, `G-${order}-4: the poll names that fleet`, st);
}

// ---- T: the claim reads the clock afresh: an approve's checks await reads, so time passes before its claim. The claim
// re-checks the pairing's expiry inside its own SQL at that sample, and the approval's window and sign-in age; the lease
// and the loser's answer run from it too. Each row has a twin one millisecond short of the edge, which certifies.
{
  const certs = async (h) => (await all("SELECT host FROM fleet_host_certs WHERE host = ?1", h.host)).length;
  const go = async (o, advance, seam) => {
    const f = await fleetOf(), g = await asked();
    const r = await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, o), cert: await certOf(f, g.h) }, { now: NOW, advance, ...(seam ? { seam } : {}) });
    return { r, g, f };
  };
  // (an approval at NOW + 5 min, fresh enough at NOW and still at NOW + 10 min: only the pairing's expiry decides)
  const late = { at: NOW + 300_000, auth: NOW + 300_000 };
  const x = await go(late, 600_000);
  ok(x.r.status === 404 && x.r.json?.error === "not_found" && (await certs(x.g.h)) === 0, "T-1: the pairing expires between the checks and the claim: not_found, no certificate", x.r.json);
  const xt = await go(late, 599_999);
  ok(xt.r.status === 200 && (await certs(xt.g.h)) === 1, "T-1: its twin, 1 ms before the expiry: certified", xt.r.json);
  const spent = (await all("SELECT at_ms FROM fleet_pairing_approvals WHERE pairing = ?1", xt.g.pairing))[0];
  ok(spent?.at_ms === NOW + 599_999, "T-2: the approval is spent at the claim's own sample", spent);
  const w = await go({ at: NOW - 300_000, auth: NOW }, 300_000);
  ok(w.r.status === 403 && w.r.json?.error === "approval_stale" && (await certs(w.g.h)) === 0, "T-3: the approval's window ends before the claim: approval_stale", w.r.json);
  const wt = await go({ at: NOW - 300_000, auth: NOW }, 299_999);
  ok(wt.r.status === 200, "T-3: its twin: certified", wt.r.json);
  const a = await go({ at: NOW, auth: NOW - 899_999 }, 2);
  ok(a.r.status === 401 && a.r.json?.error === "fresh_auth_required" && (await certs(a.g.h)) === 0, "T-4: the sign-in passes 15 minutes old before the claim: fresh_auth_required", a.r.json);
  const at = await go({ at: NOW, auth: NOW - 899_999 }, 1);
  ok(at.r.status === 200, "T-4: its twin: certified", at.r.json);
  // (the checks' own sample still decides first: a sign-in time more than the 5-minute skew ahead at the checks is refused
  // there, though it would be within it at the later claim)
  const ahead = await go({ at: NOW, auth: NOW + 300_001 }, 2);
  ok(ahead.r.status === 401 && ahead.r.json?.error === "fresh_auth_required" && (await certs(ahead.g.h)) === 0, "T-4: a sign-in time 5 min + 1 ms ahead at the checks (the skew, not the 15-minute age): fresh_auth_required, before the claim", ahead.r.json);
  // (fresh auth 1a, the security review's pairing rulings: the approving session's own grant, as stored, at the claim;
  //  and an approval is claimed promptly, whatever the grant. A long grant (8 h) doesn't stretch an approval's life)
  {
    const H = 3600_000;
    const goF = async (o, advance, opts) => {
      const f = await fleetOf(), g = await asked();
      const r = await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, o), cert: await certOf(f, g.h) }, { now: NOW, advance, ...opts });
      return { r, g };
    };
    const long = await goF({ at: NOW, auth: NOW - 2 * H }, 1, { reauth: NOW - 2 * H, fresh: NOW + 6 * H });
    ok(long.r.status === 200 && (await certs(long.g.h)) === 1, "FA-P1: an 8-hour grant, the sign-in 2 hours old: certified (the session's own grant, not 15 minutes)", long.r.json);
    const late = await goF({ at: NOW, auth: NOW }, 15 * 60_000 + 1, { fresh: NOW + 8 * H });
    ok(late.r.status === 403 && late.r.json?.error === "approval_stale" && (await certs(late.g.h)) === 0, "FA-P2: claimed more than 15 minutes after the approval, under an 8-hour grant: approval_stale, no certificate", late.r.json);
    const ended = await goF({ at: NOW, auth: NOW }, 1, { fresh: "null" });
    ok(ended.r.status === 401 && ended.r.json?.error === "fresh_auth_required" && (await certs(ended.g.h)) === 0, "FA-P3: the approving session's grant ended (End now: fresh_until NULL): fresh_auth_required, no certificate", ended.r.json);
    const gone = await goF({ at: NOW, auth: NOW }, 1, { session: "none" });
    ok(gone.r.status === 401 && (await certs(gone.g.h)) === 0, "FA-P4: the approving session signed out: refused, no certificate", gone.r.json);
    const past = await goF({ at: NOW, auth: NOW - 2 * H }, 1, { reauth: NOW - 2 * H, fresh: NOW - 1 });
    ok(past.r.status === 401 && past.r.json?.error === "fresh_auth_required" && (await certs(past.g.h)) === 0, "FA-P5: the grant ended a millisecond before the checks: fresh_auth_required, no certificate", past.r.json);
  }
  const d = await go({}, 1000, "die-after-claim");
  const held = (await all("SELECT claim_until_ms FROM fleet_pairings WHERE pairing = ?1", d.g.pairing))[0];
  ok(held?.claim_until_ms === NOW + 1000 + P.PAIRING_CLAIM_MS, "T-5: the lease runs from the claim's sample", held);
  // (a second approve whose checks ran inside the first's lease, and whose claim comes after it: it claims)
  const f2 = await fleetOf();
  const next = await approveAs(f2, { pairing: d.g.pairing, approval: await approvalOf(f2, d.g.h, d.g.pairing), cert: await certOf(f2, d.g.h) }, { now: NOW + 59_000, advance: 1_001 + 60_000 - 59_000 });
  ok(next.status === 200 && (await certs(d.g.h)) === 1, "T-6: checks inside another's lease, the claim after it: claims and certifies", next.json);
  const g3 = await go({}, 1000, "die-after-claim"), f3 = await fleetOf();
  const busy = await approveAs(f3, { pairing: g3.g.pairing, approval: await approvalOf(f3, g3.g.h, g3.g.pairing), cert: await certOf(f3, g3.g.h) }, { now: NOW + 59_000, advance: 1_999 });
  ok(busy.status === 409 && busy.json?.error === "in_progress", "T-6: its twin, claiming 1 ms before the lease ends: in_progress", busy.json);
}

// ---- S: the session and the method
{
  ok((await call("/api/fleet/v1/pairings/lookup", { body: "{}", headers: { "x-test-account": "a", "x-test-session": "unavailable" } })).status === 503, "S-1: a session that can't be checked: 503");
  ok((await call("/api/fleet/v1/host/pair", { method: "GET" })).status === 405, "S-2: GET: 405");
  ok(errorOf(await lookupAs("acct-x", "abc")) === "bad_form", "S-3: a code that isn't 8 characters of a-z2-7: bad_form");
}

// ---- N: without the lease seed there is no code key, so the routes are unavailable
{
  const bare = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"], bindings: { FLEET_AUD: AUD } }] }));
  // (its database migrated as the main one, so the 503 can only be the missing seed)
  const bareDb = await bare.getD1Database("FLEET_DB");
  for (const m of MIGRATIONS) for (const stmt of readFileSync(join(here, "migrations", m), "utf8").replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean)) await bareDb.prepare(stmt).run();
  const h = await hostOf();
  const body = JSON.stringify(h.body()), headers = { "x-test-now": String(NOW), "sagebrush-sig": await sig(h.host, h.K, "/api/fleet/v1/host/pair", body) };
  const r = await dispatch(bare, SITE + "/api/fleet/v1/host/pair", { method: "POST", headers, body });
  ok(r.status === 503, "N-1: a well-signed request to a Worker without LEASE_KEY_SEED: 503", r.status);
  // (the 503 names what is missing, by name only: never a value, and nothing that is set)
  ok(r.headers.get("fleet-unconfigured") === "LEASE_KEY_SEED" && (await r.text()) === "", "N-1: its fleet-unconfigured header names LEASE_KEY_SEED, and only that; the body stays empty", r.headers.get("fleet-unconfigured"));
  const lk = await dispatch(bare, SITE + "/api/fleet/v1/pairings/lookup", { method: "POST", headers: { "x-test-account": "a" }, body: "{}" });
  ok(lk.status === 503 && lk.headers.get("fleet-unconfigured") === "LEASE_KEY_SEED", "N-1: lookup without the seed: 503 naming LEASE_KEY_SEED", lk.headers.get("fleet-unconfigured"));
  await bare.dispose();
}

// ---- A-C: the approval is judged against the chain state the pairing's batch binds (a policy change or the approval
// signer's removal while an approval is in flight refuses, though the certificate's signer stays valid)
{
  /** append one chain entry to f, signed by its native device N (or `add` with the new device's countersignature) */
  const appendAs = async (f, op, extra, add) => {
    const prev = (await one("SELECT hash FROM fleet_chain_hashes WHERE fleet = ?1 AND seq = ?2", f.fleet, f.seq - 1)).hash;
    const body = { ...f.body(op, extra), seq: f.seq, prev };
    const bytes = add ? await core.sealAdd(f.sN, body, f.N, add) : await core.seal("sb.device-chain.v1", f.sN, body, f.N);
    const r = await call("/api/fleet/v1/chain", { body: text(bytes), headers: { "x-test-account": f.account, "x-test-reauth-ms": String(NOW), "x-fleet-expect-account": f.account, "x-fleet-expect-reauth-ms": String(NOW) } });
    if (r.status !== 200) throw new Error(`${op}: ${JSON.stringify(r.json)}`);
    f.seq++;
  };
  /** a fleet with a second device D2 of `tier`, a waiting host, an approval signed by D2 and a certificate signed by N */
  const setup = async (name, tier) => {
    const f = await fleetOf();
    const D2 = await key(), d2Id = core.newId();
    await appendAs(f, "add", { device: { id: d2Id, alg: "ed25519", key: core.b64(D2.raw), name: "laptop", tier } }, D2);
    const g = await asked(name);
    const sD2 = { kind: "device", id: d2Id, alg: "ed25519", key: D2.key }, subject = subjectOf(g.h);
    const approval = text(await core.seal("sb.approval.v1", sD2, { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, approval: core.newId(), kind: "host-pair",
      requester: { pairing: g.pairing }, subject, subject_hash: await core.sha256b64(enc(core.canonText(subject))), at_ms: NOW, not_after_ms: NOW + 600_000, auth_time_ms: NOW }, D2));
    return { f, g, d2Id, body: { pairing: g.pairing, approval, cert: await certOf(f, g.h) } };
  };
  const settle = async (s) => ({ host: await one("SELECT host FROM fleet_hosts WHERE host = ?1", s.g.h.host), claim: (await one("SELECT claim FROM fleet_pairings WHERE pairing = ?1", s.g.pairing))?.claim ?? null });
  // (control: the same, with nothing changing in flight, pairs)
  const c = await setup("ac-control", "native");
  const rc = await approveAs(c.f, c.body, { seam: "wait-after-claim:600" });
  ok(rc.status === 200 && (await settle(c)).host?.host === c.g.h.host, "A-C1: control, an approval by a second native device pairs", rc.json);
  // (the approval's signer removed while the approval is in flight, after the claim and before the pairing's batch)
  const r = await setup("ac-removed", "native");
  const pr = approveAs(r.f, r.body, { seam: "wait-after-claim:1200" });
  await new Promise((res) => setTimeout(res, 300));
  await appendAs(r.f, "remove", { remove: r.d2Id, regrants: [] });
  const rr = await pr, sr = await settle(r);
  ok(rr.status >= 400 && sr.host === null && sr.claim === null, `A-C2: the approval's signer removed in flight: refused (${errorOf(rr)}), no host row, the claim released`, { rr: rr.json, sr });
  // (the policy turned native-only while a browser device's approval is in flight)
  const p = await setup("ac-policy", "browser");
  const pp = approveAs(p.f, p.body, { seam: "wait-after-claim:1200" });
  await new Promise((res) => setTimeout(res, 300));
  await appendAs(p.f, "policy", { policy: { require_native_for_widening: true } });
  const rp = await pp, sp = await settle(p);
  ok(rp.status >= 400 && errorOf(rp) === "device_tier" && sp.host === null && sp.claim === null, `A-C3: the policy turned native-only in flight: device_tier (${errorOf(rp)}), no host row, the claim released`, { rp: rp.json, sp });
}

// ---- RA: the approval's signed sign-in is the request session's own re-authentication (person.ts reauthCovers, at the
// claim's sample): a session never re-authenticated, a stale one, or one whose re-authentication is earlier than the
// signed time is fresh_auth_required, with no certificate and the approval not spent; the boundary is certified
{
  const spentOf = async (g) => (await all("SELECT approval FROM fleet_pairing_approvals WHERE pairing = ?1", g.pairing)).length;
  const certsOf = async (g) => (await all("SELECT host FROM fleet_host_certs WHERE host = ?1", g.h.host)).length;
  const tryWith = async (auth, reauth) => {
    const f = await fleetOf(), g = await asked();
    const r = await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, { auth }), cert: await certOf(f, g.h) }, { reauth });
    const claimed = (await all("SELECT claim FROM fleet_pairings WHERE pairing = ?1", g.pairing))[0]?.claim ?? null;
    const hosts = (await all("SELECT host FROM fleet_hosts WHERE host = ?1", g.h.host)).length;
    return { r, certs: await certsOf(g), spent: await spentOf(g), none: (await certsOf(g)) === 0 && (await spentOf(g)) === 0 && claimed === null && hosts === 0 };
  };
  let t = await tryWith(NOW, "none");
  ok(t.r.status === 401 && t.r.json?.error === "fresh_auth_required" && t.none, "RA-1: a session never re-authenticated (another session of the account, say): fresh_auth_required, and no approval, claim, certificate or host written", t.r.json);
  t = await tryWith(NOW, NOW - 1_000_000);
  ok(t.r.status === 401 && t.r.json?.error === "fresh_auth_required" && t.none, "RA-2: a re-authentication older than 15 minutes under an approval signed now: fresh_auth_required", t.r.json);
  t = await tryWith(NOW - 1000, NOW - 1001);
  ok(t.r.status === 401 && t.r.json?.error === "fresh_auth_required" && t.none, "RA-3: auth_time_ms = reauth_ms + 1: fresh_auth_required", t.r.json);
  // (another session of the same account: the approving request carries its OWN session's value, here never
  // re-authenticated, while the account's other session re-authenticated at the signed time; it is the request's that counts)
  {
    const f = await fleetOf(), g = await asked();
    await approveAs(f, { pairing: core.newId(), approval: "{}", cert: "{}" }, { reauth: NOW });
    const r = await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing, { auth: NOW }), cert: await certOf(f, g.h) }, { reauth: "none" });
    ok(r.status === 401 && r.json?.error === "fresh_auth_required" && (await certsOf(g)) === 0 && (await spentOf(g)) === 0, "RA-1b: the account's other session re-authenticated, this request's session didn't: fresh_auth_required", r.json);
  }
  t = await tryWith(NOW - 1000, NOW - 1000);
  ok(t.r.status === 200 && t.certs === 1 && t.spent === 1, "RA-4: auth_time_ms exactly the session's reauth_ms: certified", t.r.json);
}

// ---- CS: an approval never names a chain ahead of the fleet's head (SEC, #6740), and a bound key never approves or
// certifies (SEC B6: a bound signer counts only for sb.browser-session.v1 records)
{
  const f = await fleetOf(), g = await asked("cs");
  const certs = async (h) => (await all("SELECT host FROM fleet_host_certs WHERE host = ?1", h.host)).length;
  const subject = subjectOf(g.h);
  const ahead = text(await core.seal("sb.approval.v1", f.sN, { fleet: f.fleet, aud: AUD, chain_seq: f.seq, approval: core.newId(), kind: "host-pair", requester: { pairing: g.pairing }, subject,
    subject_hash: await core.sha256b64(enc(core.canonText(subject))), at_ms: NOW, not_after_ms: NOW + 600_000, auth_time_ms: NOW }, f.N));
  const r1 = await approveAs(f, { pairing: g.pairing, approval: ahead, cert: await certOf(f, g.h) });
  // (the core already refuses it, the signer having no state at a seq that doesn't exist yet: device_unknown; the route's own
  //  chain_seq <= head is the second wall, for a core that ever answered otherwise)
  ok(r1.status === 403 && ["device_unknown", "approval_stale"].includes(r1.json?.error) && (await certs(g.h)) === 0, "CS-1: an approval naming a chain_seq past the head: refused, nothing certified", r1.json);
  const B = await key();
  const sBound = { kind: "bound", id: core.newId(), alg: "ed25519", key: B.key };
  // (core.seal refuses a bound signer for these types outright; the envelope is built by hand, as a hostile client would)
  const forged = async (type, body) => text(enc(core.canonText({ v: 1, type, signer: sBound, body, sig: core.b64(await B.sign(core.signedBytes(type, sBound, body))) })));
  const boundApproval = await forged("sb.approval.v1", { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, approval: core.newId(), kind: "host-pair", requester: { pairing: g.pairing }, subject,
    subject_hash: await core.sha256b64(enc(core.canonText(subject))), at_ms: NOW, not_after_ms: NOW + 600_000, auth_time_ms: NOW });
  const r2 = await approveAs(f, { pairing: g.pairing, approval: boundApproval, cert: await certOf(f, g.h) });
  ok(r2.status >= 400 && r2.status < 500 && ["bad_signature", "device_unknown"].includes(r2.json?.error) && (await certs(g.h)) === 0, "CS-2 (B6): an approval signed by a bound key: refused (bad_signature), nothing certified", r2.json);
  const boundCert = await forged("sb.host-cert.v1", { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, host: g.h.host, sign_key: core.b64(g.h.K.raw), enc_key: core.b64(g.h.encRaw), fingerprint: g.h.fingerprint, name: g.h.name, at_ms: NOW });
  const r3 = await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing), cert: boundCert });
  ok(r3.status >= 400 && r3.json?.error !== undefined && (await certs(g.h)) === 0, "CS-3 (B6): a host certificate signed by a bound key: refused, nothing certified", r3.json);
  // (and a key the chain has really bound: a device's bind entry enrols B for channel-sign under binding `binding`,
  //  appended through the person's chain route; the approval and the cert name that binding at the new head)
  const binding = core.newId();
  const prev = (await one("SELECT hash FROM fleet_chain_hashes WHERE fleet = ?1 AND seq = ?2", f.fleet, f.seq - 1)).hash;
  const bind = await core.seal("sb.device-chain.v1", f.sN, { ...f.body("bind", { binding, device: f.nId, bound: [{ purpose: "channel-sign", alg: "ed25519", key: core.b64(B.raw) }],
    request: core.b64(core.random(32)), not_after_ms: NOW + 7 * 24 * 3600_000 }), prev }, f.N);
  const rb = await call("/api/fleet/v1/chain", { body: bind, headers: { "x-test-account": f.account, "x-test-reauth-ms": String(NOW), "x-fleet-expect-account": f.account, "x-fleet-expect-reauth-ms": String(NOW) } });
  ok(rb.status === 200, "CS-B: the bind entry enrolling B is appended", rb.json);
  f.seq++;
  sBound.id = binding;
  const enrolledApproval = await forged("sb.approval.v1", { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, approval: core.newId(), kind: "host-pair", requester: { pairing: g.pairing }, subject,
    subject_hash: await core.sha256b64(enc(core.canonText(subject))), at_ms: NOW, not_after_ms: NOW + 600_000, auth_time_ms: NOW });
  const r4 = await approveAs(f, { pairing: g.pairing, approval: enrolledApproval, cert: await certOf(f, g.h) });
  ok(r4.status === 401 && r4.json?.error === "bad_signature" && (await certs(g.h)) === 0, "CS-2b (B6): an approval signed by a key the chain has bound: 401 bad_signature, nothing certified", r4.json);
  const enrolledCert = await forged("sb.host-cert.v1", { fleet: f.fleet, aud: AUD, chain_seq: f.seq - 1, host: g.h.host, sign_key: core.b64(g.h.K.raw), enc_key: core.b64(g.h.encRaw), fingerprint: g.h.fingerprint, name: g.h.name, at_ms: NOW });
  const r5 = await approveAs(f, { pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing), cert: enrolledCert });
  ok(r5.status === 401 && r5.json?.error === "bad_signature" && (await certs(g.h)) === 0, "CS-3b (B6): a host certificate signed by a key the chain has bound: 401 bad_signature, nothing certified", r5.json);
}
// (CS-G: the route's own chain_seq <= head, the second wall behind the core: the real core refuses an approval past the
//  head first (CS-1, device_unknown), so these rows run the approve route in this process over the same D1, with a core
//  whose verifyApproval passes a real approval at the head through and then names another chain_seq)
{
  const f = await fleetOf();
  const certs = async (h) => (await all("SELECT host FROM fleet_host_certs WHERE host = ?1", h.host)).length;
  const spent = async (g) => (await all("SELECT approval FROM fleet_pairing_approvals WHERE pairing = ?1", g.pairing)).length;
  const head = f.seq - 1;
  const direct = async (f, g, seqOf) => {
    const stub = { ...core, verifyApproval: async (bytes, ctx) => { const a = await core.verifyApproval(bytes, ctx); return { ...a, chain_seq: seqOf(a.chain_seq) }; } };
    const deps = { signedWrites: true, session: async () => ({ kind: "ok", account: f.account, reauthMs: NOW, freshUntil: NOW + 15 * 60_000, identity: async () => null }) };
    const body = JSON.stringify({ pairing: g.pairing, approval: await approvalOf(f, g.h, g.pairing), cert: await certOf(f, g.h) });
    const req = new Request(SITE + "/api/fleet/v1/pairings/approve", { method: "POST", body, headers: { "cf-connecting-ip": "198.51.100.250" } });
    const r = await P.handlePairing(req, new URL(req.url), { FLEET_DB: db, FLEET_AUD: AUD, LEASE_KEY_SEED: core.b64(SEED) }, () => stub, deps, { now: () => NOW });
    const bytes = await r.arrayBuffer();
    return { status: r.status, json: bytes.byteLength ? JSON.parse(text(new Uint8Array(bytes))) : null };
  };
  const g = await asked("cs-guard");
  for (const [what, seqOf] of [["head + 1", (s) => s + 1], ["head + 1000", (s) => s + 1000], ["head + 0.5", (s) => s + 0.5], ["NaN", () => NaN], ["the head as a string", (s) => String(s)]]) {
    const r = await direct(f, g, seqOf);
    ok(r.status === 403 && r.json?.error === "approval_stale" && (await certs(g.h)) === 0 && (await spent(g)) === 0, `CS-G: an approval the core passes with chain_seq ${what}: the route's own 403 approval_stale, nothing certified or spent`, r.json);
  }
  const r = await direct(f, g, (s) => s);
  ok(head === 0 && r.status === 200 && (await certs(g.h)) === 1 && (await spent(g)) === 1, "CS-G: the same seam with chain_seq exactly the head: certified (so the refusals above are the guard's)", r.json);
  // (below the head: an approval and a certificate signed at seq 0, then a policy entry moves the head to 1 while the
  //  native signer stays authorized; the real route certifies it, and the seam's 0.5, below the head but no integer, is
  //  still the guard's approval_stale)
  const f2 = await fleetOf(), g2 = await asked("cs-below"), g3 = await asked("cs-frac");
  const early = { pairing: g2.pairing, approval: await approvalOf(f2, g2.h, g2.pairing), cert: await certOf(f2, g2.h) };
  const prev = (await one("SELECT hash FROM fleet_chain_hashes WHERE fleet = ?1 AND seq = ?2", f2.fleet, f2.seq - 1)).hash;
  const policy = await core.seal("sb.device-chain.v1", f2.sN, { ...f2.body("policy", { policy: { require_native_for_widening: true } }), prev }, f2.N);
  const rp = await call("/api/fleet/v1/chain", { body: policy, headers: { "x-test-account": f2.account, "x-test-reauth-ms": String(NOW), "x-fleet-expect-account": f2.account, "x-fleet-expect-reauth-ms": String(NOW) } });
  ok(rp.status === 200, "CS-G: the policy entry moving the head to 1 is appended", rp.json);
  f2.seq++;
  const rf = await direct(f2, g3, () => 0.5);
  ok(rf.status === 403 && rf.json?.error === "approval_stale" && (await certs(g3.h)) === 0 && (await spent(g3)) === 0, "CS-G: at head 1, an approval the core passes with chain_seq 0.5: approval_stale, nothing certified or spent", rf.json);
  const re = await approveAs(f2, early);
  ok(re.status === 200 && (await certs(g2.h)) === 1 && (await spent(g2)) === 1, "CS-G: an approval and certificate signed at seq 0, approved through the real route at head 1: certified, the approval spent", re.json);
}

console.log(`${count - failures}/${count} passed`);
await mf.dispose();
process.exit(failures ? 1 : 0);
