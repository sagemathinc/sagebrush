// ci: web-sync.1 order=16
// Tests for the gpu-course liveness expiry (migration 0019; Open in Sagebrush, W3's backstop), over a real D1 (FLEET_DB)
// in Miniflare with the migrations applied. A host the service marked gpu-course (store.ts markHostLiveness, which P1''s
// approval calls) and unseen for MORE than 24 h is revoked by the sweep that runs before every fleet request (server.ts
// handleFleet, store.ts expireQuietHosts); its liveness moves only with a host-signed request whose nonce is spent now
// (store.ts spendRequestNonce). Hosts are paired through writers.ts, as the pairing route pairs them.
//   node web/cloud/fleet/test-fleet-liveness.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import * as core from "../../workspace/fleet/core/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/fleet.schema.json"), "utf8")), "reasons.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/reasons.json"), "utf8")) };
core.useSchemas((n) => SCHEMAS[n]);
const tmp = mkdtempSync(join(tmpdir(), "fleet-liveness-"));
for (const m of ["store", "writers"]) writeFileSync(join(tmp, `${m}.mjs`), execFileSync("bun", ["build", join(here, `${m}.ts`), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const S = await import(pathToFileURL(join(tmp, "store.mjs")).href);
const W = await import(pathToFileURL(join(tmp, "writers.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const AUD = "https://dev.sagebrush.space";
const SITE = "https://fleet.test";
const NOW = Date.now();
const DAY = S.LIVENESS_MS;
const text = (b) => new TextDecoder().decode(b);
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++ & 255).map((x, i) => (i === 0 ? (seedN >> 8) & 255 : x)));
const nonce = () => core.b64(core.random(16));

// ---- the Worker in Miniflare, with every fleet migration the routes read
const MIGRATIONS = ["0001_fleet_leases.sql", "0002_fleet_writers_chain_hosts.sql", "0003_fleet_writers_grants_transfers.sql", "0004_fleet_request_nonces.sql", "0005_fleet_accounts_and_bytes.sql", "0009_fleet_chain_entries_signed_max.sql", "0010_fleet_grants_signed_max.sql", "0011_fleet_transfers_signed_max.sql", "0012_fleet_host_certs_signed_max.sql", "0013_fleet_revocations_signed_max.sql", "0017_fleet_host_candidates.sql", "0018_fleet_host_self_revocations.sql", "0019_fleet_host_liveness.sql"];
const statements = MIGRATIONS.flatMap((m) => readFileSync(join(here, "migrations", m), "utf8").replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean));
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "fleet", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FLEET_DB"], bindings: { FLEET_AUD: AUD } }],
}));
const db = await mf.getD1Database("FLEET_DB");
for (const s of statements) await db.prepare(s).run();
const exec = (sql, ...v) => db.prepare(sql).bind(...v).run();
const revokedOf = async (id) => (await db.prepare("SELECT revoked FROM fleet_hosts WHERE host = ?1").bind(id).first())?.revoked;
const seen = (id, ms) => exec("UPDATE fleet_host_liveness SET seen_ms = ?1 WHERE host = ?2", ms, id);

/** A fleet owned by `account`, its genesis appended by the writers; host() pairs a host through pairHost. */
async function fleetOf(account = core.newId()) {
  const fleet = core.newId(), N = await key(), nId = core.newId(), R = await key();
  const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
  const genesis = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: NOW, auth_time_ms: NOW,
    device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, N);
  const g = await W.appendChainEntry(db, core, { fleet, aud: AUD, bytes: genesis, now: NOW, account });
  if (!g.ok) throw new Error(`genesis: ${JSON.stringify(g)}`);
  const pair = async (id = core.newId()) => {
    const H = await key(), encKey = await core.deriveKeyPair(core.random(32));
    const fp = core.b64(await core.hostFingerprint(id, H.raw, encKey.raw));
    const bytes = await core.seal("sb.host-cert.v1", sN, { fleet, aud: AUD, chain_seq: 0, host: id, sign_key: core.b64(H.raw), enc_key: core.b64(encKey.raw), fingerprint: fp, name: "box", at_ms: NOW }, N);
    let paired; try { paired = await W.pairHost(db, core, { fleet, aud: AUD, bytes }); } catch (e) { paired = { refused: e instanceof core.FleetError ? e.code : String(e) }; }
    const chain = (await W.loadChain(db, core, fleet, AUD)).state;
    return { host: id, H, fleet, paired, cert: await core.verifyHostCert(bytes, { aud: AUD, fleet, chain }), signer: { kind: "host", id, alg: "ed25519", key: H.key } };
  };
  const host = async () => { const h = await pair(); if (!h.paired.ok) throw new Error(`pair: ${JSON.stringify(h.paired)}`); return h; };
  /** A host paired and marked gpu-course, as P1''s approval leaves it. */
  const course = async (at_ms = Date.now()) => { const h = await host(); if (!(await S.markHostLiveness(db, { fleet, host: h.host, at_ms }))) throw new Error("mark"); return h; };
  return { fleet, account, host, pair, course };
}

/** A signed host request; `key` signs (default h's own). */
async function signed(h, { method = "PUT", target = core.CANDIDATES_ROUTE, body, as = h.host, by = h.H } = {}) {
  const f = { host: as, agent: "-", cap: "-", gen: "1", ts: String(Date.now()), nonce: nonce(), idem: "-", op: "-" };
  const sig = await by.sign(core.requestBytes(AUD, method, target, await core.sha256b64(body), f));
  return { method, target, body, header: `v1 ${core.SIG_KEYS.map((k) => `${k}=${k === "sig" ? core.b64(sig) : f[k]}`).join("; ")}` };
}
async function send({ method, target, body, header }, headers = {}) {
  const r = await dispatch(mf, SITE + target, { method, headers: { "sagebrush-sig": header, ...headers }, ...(body.length ? { body } : {}) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  const json = (() => { try { return JSON.parse(text(bytes)); } catch { return null; } })();
  return { status: r.status, error: json?.error ?? null, json };
}
let revN = 1;
/** h's candidate list (a fresh rev each call unless given), signed and PUT: the host's own request. */
const listOf = (h, rev = revN++) => core.sealHostCandidates({ fleet: h.fleet, aud: AUD, host: h.host, cert: h.cert.hash, rev, at_ms: Date.now() - 1_000, not_after_ms: Date.now() + 3_600_000 },
  [{ audience: "browser", kind: "tunnel", addr: "wss://h1.agents.sagebrush.dev", proto: "wss" }], [], h.signer, h.H);
const publish = async (h, o = {}) => send(await signed(h, { body: o.body ?? await listOf(h, o.rev) }), o.headers);
/** The person's read of a host's candidates (a reader of the host's revocation other than the host's own routes). */
const personRead = async (F, h) => (await dispatch(mf, `${SITE}/api/fleet/v1/hosts/${h.host}/candidates`, { headers: { "x-test-account": F.account } })).status;
/** Any fleet request at all: the person's fleet read, which touches no host. */
const anyRequest = async (headers = {}) => (await dispatch(mf, `${SITE}/api/fleet/v1/fleet`, { headers })).status;

// ---- L-1: the marker: only a paired, unrevoked host of that fleet, once; a host without one is never expired
{
  const F = await fleetOf(), G = await fleetOf(), A = await F.host(), B = await F.host(), P = await F.host();
  ok((await S.markHostLiveness(db, { fleet: F.fleet, host: A.host, at_ms: 5 })) === true, "L-1: a paired host is marked");
  const row = await S.livenessRow(db, A.host);
  ok(row?.fleet === F.fleet && row.kind === "gpu-course" && row.seen_ms === 5 && row.expired_ms === null, "L-1: its row starts at the approval", row);
  ok((await S.markHostLiveness(db, { fleet: F.fleet, host: A.host, at_ms: 9 })) === false && (await S.livenessRow(db, A.host)).seen_ms === 5, "L-1: marked again: the row is kept");
  ok((await S.markHostLiveness(db, { fleet: G.fleet, host: B.host, at_ms: 5 })) === false, "L-1: another fleet's host: not marked");
  ok((await S.markHostLiveness(db, { fleet: F.fleet, host: core.newId(), at_ms: 5 })) === false, "L-1: an unpaired host: not marked");
  await exec("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1", B.host);
  ok((await S.markHostLiveness(db, { fleet: F.fleet, host: B.host, at_ms: 5 })) === false && (await S.livenessRow(db, B.host)) === null, "L-1: a revoked host: not marked");
  // (A, marked at 5 ms, is long overdue; P, a personal machine with no marker, is never expired)
  ok((await anyRequest()) !== 503, "L-1: a fleet request");
  ok((await revokedOf(A.host)) === 1 && (await revokedOf(P.host)) === 0, "L-1: the overdue marked host is revoked, the unmarked one isn't");
}

// ---- L-2: the bound is strict: exactly 24 h unseen is live, 24 h + 1 ms is revoked (the store's sweep at a fixed now)
{
  const T = Date.now() + 10 * DAY;
  await S.expireQuietHosts(db, T); // (every earlier block's row is expired first, so the count below is A and B alone)
  const F = await fleetOf(), A = await F.course(), B = await F.course();
  await seen(A.host, T - DAY);
  await seen(B.host, T - DAY - 1);
  ok((await S.expireQuietHosts(db, T)) === 1, "L-2: the sweep at T expires exactly one row");
  ok((await revokedOf(A.host)) === 0 && (await S.livenessRow(db, A.host)).expired_ms === null, "L-2: unseen exactly 24 h: live");
  const b = await S.livenessRow(db, B.host);
  ok((await revokedOf(B.host)) === 1 && b.expired_ms === T, "L-2: unseen 24 h + 1 ms: revoked, expired_ms is the sweep's time", b);
  ok((await S.expireQuietHosts(db, T)) === 0 && (await S.expireQuietHosts(db, T + 1)) === 1 && (await revokedOf(A.host)) === 1, "L-2: one ms later A is due too; nothing is expired twice");
}

// ---- L-8: a host already revoked another way (its own stop, the person) is never recorded as expired: when its row comes
// due, the sweep drops it, so expired_ms never claims a revocation it didn't make, and the check doesn't find it again
{
  const T = Date.now() + 20 * DAY;
  await S.expireQuietHosts(db, T); // (every earlier block's row first)
  const F = await fleetOf(), A = await F.course(), P = await F.course(), Q = await F.course();
  ok((await S.revokeHostSelf(db, { fleet: F.fleet, host: A.host, sign_key: core.b64(A.H.raw), gen: 1, at_ms: 7 })) === "revoked", "L-8: A revoked itself");
  await exec("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1", P.host);
  for (const h of [A, P, Q]) await seen(h.host, T - DAY - 1);
  ok((await S.expireQuietHosts(db, T)) === 1, "L-8: the sweep expires only Q");
  ok((await S.livenessRow(db, A.host)) === null && (await S.livenessRow(db, P.host)) === null, "L-8: A's and P's rows are dropped, not marked expired");
  ok((await S.selfRevocationRow(db, F.fleet, A.host))?.at_ms === 7, "L-8: A's own stop's receipt stays the reason");
  ok((await S.livenessRow(db, Q.host))?.expired_ms === T && (await revokedOf(Q.host)) === 1, "L-8: Q: revoked, expired_ms recorded");
  ok((await db.prepare(S.LIVENESS_DUE_SQL).bind(T - DAY).first()) === null, "L-8: nothing is left due at T");
}

// ---- L-3: a switched-off pod (quiet over 24 h, a weekend) comes back revoked; its first request finds itself revoked
{
  const F = await fleetOf(), A = await F.course(), C = await F.course();
  ok((await publish(A)).status === 200 && (await personRead(F, A)) === 200, "L-3: A publishes; the person reads its list");
  await seen(A.host, Date.now() - DAY - 60_000);
  await seen(C.host, Date.now() - DAY + 3_600_000);
  // (no request of A's in between: the person's read is the first fleet request, and it already sees A revoked)
  ok((await personRead(F, A)) === 404, "L-3: the person's read of the overdue host: not served");
  ok((await revokedOf(A.host)) === 1 && (await revokedOf(C.host)) === 0, "L-3: A revoked; C, seen within 24 h, live");
  const list = await (await dispatch(mf, `${SITE}/api/fleet/v1/hosts`, { headers: { "x-test-account": F.account } })).json();
  const by = Object.fromEntries(list.hosts.map((h) => [h.host, h]));
  ok(by[A.host]?.revoked === true && by[A.host].self_revocation === null && Number.isSafeInteger(by[A.host].expired_ms) && by[C.host]?.revoked === false && by[C.host].expired_ms === null,
    "L-3: the person's host list shows A revoked by the expiry (expired_ms, not its own stop), C live", list);
  const exp = (await S.livenessRow(db, A.host)).expired_ms;
  ok(by[A.host].expired_ms === exp, "L-3: the list's expired_ms is the row's", [by[A.host].expired_ms, exp]);
  ok(Number.isSafeInteger(exp) && exp > NOW, "L-3: expired_ms records when", exp);
  const r = await publish(A);
  ok(r.status === 403 && r.error === "host_revoked", "L-3: the pod comes back: host_revoked", r);
  const row = await S.livenessRow(db, A.host);
  ok(row.expired_ms === exp && row.seen_ms < Date.now() - DAY, "L-3: its request neither refreshes nor re-dates the row", row);
  ok((await F.pair(A.host)).paired.refused === "bad_form", "L-3: a re-pair under the same id: refused (pairHost never rebinds)");
  const A2 = await F.course();
  ok((await publish(A2)).status === 200, "L-3: coming back is a new pairing, under a new id");
}

// ---- L-4: liveness only from the host's key: a newly spent nonce refreshes; a replay, a bad signature or an unknown key don't
{
  const F = await fleetOf(), A = await F.course(), B = await F.host();
  const old = Date.now() - 3_600_000;
  await seen(A.host, old);
  const t0 = Date.now();
  const q = await signed(A, { body: await listOf(A) });
  ok((await send(q)).status === 200, "L-4: A publishes");
  const s1 = (await S.livenessRow(db, A.host)).seen_ms;
  ok(s1 >= t0 && s1 <= Date.now(), "L-4: its signed request refreshes seen_ms", s1);
  await seen(A.host, old);
  const rep = await send(q);
  ok(rep.status === 409 && rep.error === "replay" && (await S.livenessRow(db, A.host)).seen_ms === old, "L-4: a replay of it: refused, nothing refreshed", rep);
  let r = await send(await signed(A, { body: await listOf(A), by: B.H }));
  ok(r.status === 401 && (await S.livenessRow(db, A.host)).seen_ms === old, "L-4: another key signing as A: refused, nothing refreshed", r);
  r = await send(await signed(A, { body: await listOf(A), by: await key() }));
  ok(r.status === 401 && (await S.livenessRow(db, A.host)).seen_ms === old, "L-4: an unknown key signing as A: refused, nothing refreshed", r);
  // (refused AFTER its signature verified and its nonce was spent, an older rev: the host's own key made it, so it counts)
  r = await publish(A, { rev: 1 });
  ok(r.status === 409 && (await S.livenessRow(db, A.host)).seen_ms > old, "L-4: a host-signed request refused after authentication (a stale rev) still refreshes", r);
  await seen(A.host, old);
  // (B, unmarked: its requests write no row)
  ok((await publish(B)).status === 200 && (await S.livenessRow(db, B.host)) === null, "L-4: an unmarked host's request marks nothing");
  // (the store directly: an earlier spend's nonce, an expired row, another fleet)
  const n = nonce(), now = Date.now();
  ok((await S.spendRequestNonce(db, { fleet: F.fleet, host: A.host, nonce: n, now }, core.CHAIN_NONCE_KEEP_MS)) === true && (await S.livenessRow(db, A.host)).seen_ms === now, "L-4: spendRequestNonce: a new nonce refreshes");
  await seen(A.host, old);
  ok((await S.spendRequestNonce(db, { fleet: F.fleet, host: A.host, nonce: n, now: now + 5 }, core.CHAIN_NONCE_KEEP_MS)) === false && (await S.livenessRow(db, A.host)).seen_ms === old, "L-4: spendRequestNonce: a spent nonce doesn't");
  ok((await S.spendRequestNonce(db, { fleet: core.newId(), host: A.host, nonce: nonce(), now }, core.CHAIN_NONCE_KEEP_MS)) === true && (await S.livenessRow(db, A.host)).seen_ms === old, "L-4: spendRequestNonce: another fleet's spend doesn't");
  await exec("UPDATE fleet_host_liveness SET expired_ms = 1 WHERE host = ?1", A.host);
  ok((await S.spendRequestNonce(db, { fleet: F.fleet, host: A.host, nonce: nonce(), now }, core.CHAIN_NONCE_KEEP_MS)) === true && (await S.livenessRow(db, A.host)).seen_ms === old, "L-4: spendRequestNonce: an expired row is never refreshed");
}

// ---- L-5: fail closed: a sweep whose store fails answers 503, and a sweep's batch is all or nothing
{
  const F = await fleetOf(), A = await F.course();
  ok((await anyRequest({ "x-test-sweep": "fail" })) === 503, "L-5: the sweep's store fails: 503");
  const before = await db.prepare("SELECT COUNT(*) AS n FROM fleet_host_candidates WHERE host = ?1").bind(A.host).first();
  const r = await publish(A, { headers: { "x-test-sweep": "fail" } });
  const after = await db.prepare("SELECT COUNT(*) AS n FROM fleet_host_candidates WHERE host = ?1").bind(A.host).first();
  ok(r.status === 503 && after.n === before.n, "L-5: a host request behind a failed sweep: 503, nothing written", r);
  ok((await dispatch(mf, `${SITE}/not-the-fleet`, { headers: { "x-test-sweep": "fail" } })).status === 404, "L-5: the sweep runs only on /api/fleet/ paths");
  // (the batch's second statement fails: the first, the revocation, rolls back with it, and the request answers 503)
  await seen(A.host, Date.now() - DAY - 60_000);
  await exec("CREATE TRIGGER liveness_fails BEFORE UPDATE OF expired_ms ON fleet_host_liveness BEGIN SELECT RAISE(ABORT, 'test'); END");
  ok((await anyRequest()) === 503, "L-5: the batch fails: 503");
  ok((await revokedOf(A.host)) === 0 && (await S.livenessRow(db, A.host)).expired_ms === null, "L-5: neither the revocation nor expired_ms was written");
  await exec("DROP TRIGGER liveness_fails");
  ok((await anyRequest()) !== 503 && (await revokedOf(A.host)) === 1 && (await S.livenessRow(db, A.host)).expired_ms !== null, "L-5: the next request's sweep writes both");
}

// ---- L-6: the sweep's check is one search of 0019's index, never a scan; the revocation reaches hosts by primary key
{
  const lite = new DatabaseSync(":memory:");
  for (const s of statements) lite.exec(s);
  const plan = (sql) => lite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(0).map((r) => r.detail).join(" | ");
  const due = plan(S.LIVENESS_DUE_SQL);
  ok(/SEARCH fleet_host_liveness USING (COVERING )?INDEX fleet_host_liveness_due \(kind=\? AND seen_ms<\?\)/.test(due) && !/SCAN/.test(due), "L-6: the check searches the index", due);
  const rev = plan("UPDATE fleet_hosts SET revoked = 1 WHERE revoked = 0 AND host IN (SELECT host FROM fleet_host_liveness WHERE kind = 'gpu-course' AND expired_ms IS NULL AND seen_ms < ?1)");
  ok(!/SCAN fleet_hosts/.test(rev) && /fleet_host_liveness_due/.test(rev), "L-6: the revocation: hosts by key, the due rows by the index", rev);
  const src = readFileSync(join(here, "store.ts"), "utf8");
  ok(src.includes("UPDATE fleet_hosts SET revoked = 1 WHERE revoked = 0 AND host IN (SELECT host FROM fleet_host_liveness WHERE ${DUE})"), "L-6: (the plan above is the store's own statement)");
}

// ---- L-7: every reader of a host's revocation is behind the sweep, and only P1''s approval may mark a host
{
  const files = execFileSync("git", ["-C", here, "ls-files", "--full-name", "--", "../.."], { encoding: "utf8" }).split("\n").filter((f) => /\.(ts|mjs|js|tsx)$/.test(f));
  const root = execFileSync("git", ["-C", here, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const read = (f) => readFileSync(join(root, f), "utf8");
  const fleetDir = "web/cloud/fleet/";
  const isTest = (f) => /(^|\/)test[-/]|\/test-[^/]*$|harness/.test(f);
  // (the fleet tables' SQL lives only in the fleet Worker's own files)
  // (two places outside name them and read nothing: the night's list of what is kept, by the tables' names alone, and the
  //  put-back's one statement, which revokes every computer. Each in exactly these words, once; anything else there counts)
  const SAID = { "web/cloud/records/marks.ts": [" fleet_hosts: true,", " fleet_host_liveness: true,"], "web/cloud/records/putback.ts": ['  fleet.run("UPDATE fleet_hosts SET revoked = 1");\n'] };
  const names = (f, t) => { for (const x of SAID[f] ?? []) t = t.replace(x, () => ""); return /\bfleet_(hosts|host_liveness)\b/.test(t); };
  const sqlOutside = files.filter((f) => !f.startsWith(fleetDir) && !isTest(f) && names(f, read(f)));
  ok(sqlOutside.length === 0, "L-7: no code outside web/cloud/fleet reads the fleet tables", sqlOutside);
  const more = ['"SELECT revoked FROM fleet_hosts WHERE host = ?"', '"SELECT 1 FROM fleet_host_liveness"', "fleet_hosts: true,", 'fleet.run("UPDATE fleet_hosts SET revoked = 1");'];
  ok(Object.entries(SAID).every(([f, l]) => l.every((x) => read(f).split(x).length === 2) && more.every((x) => names(f, `${read(f)}\n${x}\n`))) && names("web/cloud/records/night.ts", SAID["web/cloud/records/marks.ts"][0]),
    "L-7: (control) a read of them there, or the same words once more or elsewhere, is refused");
  // (and outside it, only server.ts's handleFleet is reached, whose first step is the sweep)
  //  (person.ts's shareSession is the one exception: the session resolver the mounts pass in, which never reads FLEET_DB)
  const named = (f) => [...read(f).matchAll(/import\s*(type\s*)?\{([^}]*)\}\s*from\s*"[^"]*fleet\/(store|writers|person|pairing)(\.ts)?"/g)]
    .flatMap((m) => m[1] ? [] : m[2].split(",").map((x) => x.trim()).filter((x) => x && !x.startsWith("type ")));
  const imports = files.filter((f) => !f.startsWith(fleetDir) && !isTest(f)).flatMap((f) => named(f).filter((n) => n !== "shareSession").map((n) => `${f}: ${n}`));
  ok(imports.length === 0, "L-7: outside web/cloud/fleet, nothing of the fleet store or its routes is imported but shareSession", imports);
  const person = read(`${fleetDir}person.ts`);
  const share = person.slice(person.indexOf("export function shareSession"), person.indexOf("\n}\n", person.indexOf("export function shareSession")));
  // (its one read, the session's own identity for an attested approve, is of share's sessions and identities)
  ok(share.length > 0 && !/FLEET_DB|\bfleet_[a-z_]+/.test(share), "L-7: shareSession reads no fleet table");
  const server = read(`${fleetDir}server.ts`);
  const body = server.slice(server.indexOf("export async function handleFleet"));
  ok(body.indexOf("expireQuietHosts") > 0 && body.indexOf("expireQuietHosts") < body.indexOf("handlePerson(") && body.indexOf("handlePerson(") < body.indexOf("handlePairing("), "L-7: handleFleet sweeps before its first route");
  // (the marker: one INSERT statement, MARK_LIVENESS_SQL, used by markHostLiveness and attestedPairStmts; and the only
  //  route that marks a host is P1''s attested approve, through attestedPairStmts)
  const inserts = files.filter((f) => !isTest(f) && /INSERT[^"`]*INTO fleet_host_liveness/.test(read(f)));
  const st = read(`${fleetDir}store.ts`);
  ok(JSON.stringify(inserts) === JSON.stringify([`${fleetDir}store.ts`]) && (st.match(/INTO fleet_host_liveness/g) ?? []).length === 1 && (st.match(/\bMARK_LIVENESS_SQL\b/g) ?? []).length === 3,
    "L-7: the marker's only statement is MARK_LIVENESS_SQL, used by markHostLiveness and attestedPairStmts", inserts);
  const callers = files.filter((f) => !isTest(f) && f !== `${fleetDir}store.ts` && /\bmarkHostLiveness\b/.test(read(f)));
  ok(callers.length === 0, "L-7: no route calls markHostLiveness", callers);
  const attested = files.filter((f) => !isTest(f) && f !== `${fleetDir}store.ts` && /\battestedPairStmts\b/.test(read(f)));
  ok(JSON.stringify(attested) === JSON.stringify([`${fleetDir}pairing.ts`]) && /if \(typeof b\.attestation === "string"\)/.test(read(`${fleetDir}pairing.ts`)),
    "L-7: only pairing.ts's attested approve marks a host (attestedPairStmts)", attested);
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
