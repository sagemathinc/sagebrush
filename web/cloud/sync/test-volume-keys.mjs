// ci: web-sync.13 order=40
// A storage volume's wrapped master keys on the sync server (web/workspace/e2e/volume-key.mjs; the Cloud drive's
// interfaces, §7), in Miniflare with real Durable Objects: stored only with a signature by a device current in the
// account's key chain (made here with the E2E core, as a device makes it) and from a session whose sign-in was confirmed
// recently; a row for each epoch, inserted once and never replaced, all committing to one key; and the shared vector
// (vectors/volume-key.json) made again byte for byte, with Node's own crypto as the oracle.
//
//   node web/cloud/sync/test-volume-keys.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, hkdfSync } from "node:crypto";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrate } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed, verifyStrict } from "../../workspace/fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage, VOLUME_KEY_COMMIT_LABEL, VOLUME_KEY_PUT_DOMAIN } from "../../workspace/e2e/volume-key.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0;
function ok(cond, what) {
  console.log((cond ? "ok   " : "FAIL ") + what);
  if (!cond) failures++;
}
const hex = (s) => Uint8Array.from(Buffer.from(s, "hex"));
const text = (b) => new TextDecoder().decode(b);

// ---- the vector: made again by its generator (Node's HKDF and AES-GCM, the encodings written out there), and opened here
const VECTOR = readFileSync(join(here, "../../workspace/e2e/vectors/volume-key.json"), "utf8"), V = JSON.parse(VECTOR);
const field = (s) => { const b = Buffer.from(s, "utf8"); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
const open = (kWrap, w, aad) => {
  const d = createDecipheriv("aes-256-gcm", kWrap, w.subarray(1, 13));
  d.setAAD(aad);
  d.setAuthTag(w.subarray(w.length - 16));
  return Buffer.concat([d.update(w.subarray(13, w.length - 16)), d.final()]).toString("hex");
};
const kWrapOf = (secret, account, epoch) => Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), Buffer.concat([Buffer.from(V.epochWrapLabel), field(account), u64(epoch)]), 32));
// (the wrap context's encoding, host/src/protocol.ts's wrapAad, written out again; test-protocol.mjs checks that one)
const aadOf = (account, vid, epoch) => {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  return Buffer.concat(["sagebrush.wrap", Buffer.from([1]), "volume-key", u32(1), account, "volume", vid, u32(1), "account-epoch", String(epoch)].map((p) => { const b = Buffer.from(p), n = Buffer.alloc(2); n.writeUInt16BE(b.length); return Buffer.concat([n, b]); }));
};
const commitOf = (account, vid, mk) => createHash("sha256").update(Buffer.concat([Buffer.from(VOLUME_KEY_COMMIT_LABEL), field(account), field(vid), field("1"), Buffer.from(mk, "hex")])).digest("base64url");
{
  const labels = readFileSync(join(here, "../../workspace/e2e/labels.ts"), "utf8");
  ok(labels.includes(`volumeKeyRowPut: ${JSON.stringify(VOLUME_KEY_PUT_DOMAIN.trim())}`) && labels.includes(`volumeKeyCommit: ${JSON.stringify(VOLUME_KEY_COMMIT_LABEL)}`), "vector: the PUT's domain and the commitment's label are LABELS' own");
  ok(execFileSync("node", [join(here, "../../../test/e2e-vectors/gen-volume-key.mjs")], { encoding: "utf8" }) === VECTOR, "vector: its generator writes the same bytes");
  for (const c of V.cases)
    ok(open(kWrapOf(hex(c.epochSecret), c.account, c.epoch), hex(c.sealed), hex(c.aad)) === c.mk && aadOf(c.account, c.vid, c.epoch).toString("hex") === c.aad && commitOf(c.account, c.vid, c.mk) === c.commitment && hex(c.sealed).length === SEALED_VOLUME_KEY && c.sealed.startsWith("01" + c.nonce),
      `vector: ${c.vid} epoch ${c.epoch} opens to MK, under its context`);
}

// ---- the server
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));
const A = "5ea1ed00-0101-4e2e-8e2e-e2e2e2e2e201"; // the main account
const N = "5ea1ed00-0102-4e2e-8e2e-e2e2e2e2e202"; // no key chain
const SITE = "https://sagebrush.test";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET", "CLOUD_BUCKET"] };
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const ratelimits = { SYNC_PREAUTH: { namespace_id: "4301", simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "84301", simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "94301", simple: { limit: 1_000_000, period: 60 } }, DRIVE_LIMIT: { namespace_id: "94302", simple: { limit: 1_000_000, period: 60 } }, DRIVE_HOST_LIMIT: { namespace_id: "84399", simple: { limit: 1000000, period: 60 } } };
// (R2's DeleteObjects, for the volumes deleted below: refused, or done on the test's bucket; test-cloud-delete.mjs checks the request itself)
let bucket = null;
const r2 = async (req) => {
  if (!bucket) return new Response("", { status: 503 });
  await bucket.delete([...(await req.text()).matchAll(/<Key>([^<]*)<\/Key>/g)].map((x) => x[1]));
  return new Response("<DeleteResult></DeleteResult>");
};
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [["on", { CLOUD_VOLUMES: "1", DRIVE_STORE: "-", DRIVE_STORE_URL: "https://store.test", DRIVE_STORE_ADMIN: "-", DRIVE_ACCOUNTS: "*", DRIVE_OLD_HOSTS: "1" }, "sagebrush.test/*"], ["unset", {}, "unset.test/*"], ["zero", { CLOUD_VOLUMES: "0" }, "zero.test/*"]].map(([name, cloud, route]) => ({ ...base, name, bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: [A, N].join(","), SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000", ...cloud, R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) }, outboundService: async (req) => r2(req), durableObjects: { SYNC_VOLUME: { className: "SyncVolume", useSQLite: true }, SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } }, routes: [route], ratelimits })),
}));
try {
  const db = await mf.getD1Database("SHARE_DB", "on");
  await migrate(db);
  await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
  for (const a of [A, N]) await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, JSON.stringify(plan)).run();
  const at = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
  async function enabled(id) {
    const r = await at("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
    const s = r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    const e = await at("/api/sync/v1/enable", { method: "POST", headers: { cookie: s, origin: SITE, "content-type": "application/json" }, body: "{}" });
    ok(e.status === 200, `enable ${id.slice(-2)}: ${e.status}`);
    return s;
  }
  const hdr = (s, id) => ({ cookie: s, origin: SITE, "x-sync-account": hashOf(id) });
  const answer = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });
  const call = async (s, id, method, path, body) => answer(await at(path, { method, headers: { ...hdr(s, id), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }));
  const seam = async (id) => (await at("/__test/e2e?account=" + id, { method: "POST", body: "{}" })).json();
  // (a session's confirmed sign-in moved into the past, as time passing would leave it)
  const age = (s, ms) => db.prepare("UPDATE sessions SET reauth_ms = reauth_ms - ?2 WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex"), ms).run();

  // ---- a device's side, with the E2E core (test-sealed-ops.mjs's)
  const ctx = { aud: "https://dev.sagebrush.space", account: e2eIdOf(A) };
  const secrets = new Map();
  const device = async (name) => {
    const did = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem();
    return { id: did, sign, kem, rec: { id: did, name, kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(did, sign) };
  };
  const epoch = async (state, generation) => {
    const n = state ? state.epoch.n + 1 : 0, S = E.newEpochSecret();
    let keyring = null, ring = null;
    if (n > 0) {
      ring = await E.sealKeyring({ S, account: ctx.account, meta: { epoch: n, generation: generation ?? state.generation, suite: 1, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: secrets.get(n - 1) });
      keyring = { hash: ring.hash };
    }
    return { n, S, ring, epoch: { n, suite: 1, commit: await E.epochCommit(S, ctx.account, n), keyring } };
  };
  const pack = async (state, entry, by, who, S, n, ring = null) => {
    const next = (await E.applyChainEntry(state, entry, ctx)).state;
    const wrappers = [];
    for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: by, recipient: r, n, S })));
    secrets.set(n, S);
    return { body: { entry: text(entry), keyring: ring ? b64(ring.bytes) : null, wrappers }, next };
  };
  const s = await enabled(A);
  const append = async (p) => { const r = await call(s, A, "POST", "/api/sync/v1/e2e/chain", p.body); ok(r.status === 201, `chain append: ${r.status} ${r.error ?? ""} ${r.reason ?? ""}`); return p.next; };
  // genesis by the laptop; the phone added
  const lap = await device("laptop");
  let rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
  const ep0 = await epoch(null);
  let state = await append(await pack(null, await E.sealEntry(lap.signer, E.nextBody(null, ctx, "genesis", { device: lap.rec, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: ep0.epoch }), lap.sign, { recovery: rk.sign }), lap, [{ kind: "device", id: lap.id }, { kind: "recovery", id: ctx.account }], ep0.S, 0));
  const phone = await device("phone");
  {
    const draft = E.nextBody(state, ctx, "add", { device: phone.rec, pop: null });
    const pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, phone.kem.publicRaw, pre);
    const mac = await E.respond(hpke, phone.kem, ch.enc, pre);
    const p = await pack(state, await E.sealEntry(lap.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, lap.sign, { device: phone.sign }), lap, [{ kind: "device", id: phone.id }], secrets.get(0), 0);
    const with_ = await call(s, A, "POST", "/api/sync/v1/e2e/chain", { ...p.body, volume_keys: [] });
    ok(with_.status === 400 && with_.error === "invalid", `an entry that begins no epoch brings no volume's keys: refused (${with_.status} ${with_.error})`);
    state = await append(p);
  }

  // a PUT as a device makes it: the sealed bytes (opaque to the server) and the signature
  const SEALED = (fill) => { const b = new Uint8Array(SEALED_VOLUME_KEY).fill(fill); b[0] = 1; return b; };
  const V0 = V.cases[0], VOL = V0.vid;
  // (volume ids for the cases below: a letter, repeated)
  const vol = (c) => c.repeat(26);
  // (the volumes the rows are for: a key is stored only for a volume of the account's own)
  const volumes = await mf.getDurableObjectNamespace("SYNC_VOLUME", "on"), volume = (vid) => volumes.get(volumes.idFromName("vol:" + vid));
  const make = async (vid, id) => { const r = await volume(vid).create({ vid, owner: hashOf(id), device: "one", sealed_meta: "m", config: b64("config"), key_commitment: "kc" }); ok(r.ok?.generation === 0, `(a volume ${vid.slice(0, 3)}…)`); };
  await Promise.all([VOL, ..."sfergab".split("").map(vol)].map((v) => make(v, A)).concat(make(vol("n"), N)));
  const COMMIT = (vid) => commitOf(ctx.account, vid, V0.mk);
  // The vector's master key sealed under this account's own epochs, for the rows that are opened below.
  const seal = (n) => {
    const nonce = random(12);
    const c = createCipheriv("aes-256-gcm", kWrapOf(secrets.get(n), ctx.account, n), nonce);
    c.setAAD(aadOf(ctx.account, VOL, n));
    return new Uint8Array(Buffer.concat([Buffer.from([1]), nonce, c.update(hex(V0.mk)), c.final(), c.getAuthTag()]));
  };
  const rowOf = async (by, vid, ep, sealed, o = {}) => {
    const row = { key_gen: 1, recipient_kind: "account-epoch", recipient_id: String(ep), alg: 1, commitment: o.commitment ?? COMMIT(vid), signer: by.id, ...(o.row ?? {}) };
    const msg = await volumeKeyPutMessage({
      account: ctx.account, chainGeneration: state.generation, vid, keyGen: row.key_gen, recipientKind: row.recipient_kind, recipientId: row.recipient_id, alg: row.alg, sealed, commitment: row.commitment, signer: row.signer, ...(o.signed ?? {}),
    });
    return { ...row, sealed: b64(sealed), sig: b64(await by.sign.sign(msg)), ...(o.body ?? {}) };
  };
  const put = async (by, vid, ep, sealed, o = {}) => call(o.session ?? s, A, "PUT", "/api/sync/v1/e2e/volume-key/" + vid, await rowOf(by, vid, ep, sealed, o));
  const keys = async (vid) => call(s, A, "GET", "/api/sync/v1/e2e/volume-key/" + vid);

  // a row, stored and read back byte for byte
  const row0 = seal(0);
  const p1 = await put(lap, VOL, 0, row0);
  const g1 = await keys(VOL);
  ok(p1.status === 201 && p1.stored === "new" && p1.key_gen === 1 && p1.recipient_kind === "account-epoch" && p1.recipient_id === "0" && p1.generation === state.generation, `a current device's signed row is stored (${p1.status} ${p1.error ?? ""} ${p1.message ?? ""})`);
  ok(g1.status === 200 && g1.keys.length === 1 && JSON.stringify({ ...g1.keys[0], sig: undefined }) === JSON.stringify({ key_gen: 1, before_gen: null, recipient_kind: "account-epoch", recipient_id: "0", alg: 1, commitment: COMMIT(VOL), sealed: b64(row0), signer: lap.id, generation: state.generation, seq: state.seq }), "it reads back byte for byte, every column, with its signer, generation and chain position");
  {
    const k = g1.keys[0], msg = await volumeKeyPutMessage({ account: ctx.account, chainGeneration: k.generation, vid: VOL, keyGen: k.key_gen, recipientKind: k.recipient_kind, recipientId: k.recipient_id, alg: k.alg, sealed: new Uint8Array(Buffer.from(k.sealed, "base64url")), commitment: k.commitment, signer: k.signer });
    ok(await verifyStrict(lap.sign.raw, msg, new Uint8Array(Buffer.from(k.sig ?? "", "base64url"))), "and with its signature, which verifies over the row as given, by the device it names");
  }
  const p2 = await put(lap, VOL, 0, row0);
  ok(p2.status === 200 && p2.stored === "same", `the same PUT again is answered as stored (${p2.status})`);
  const p3 = await put(phone, VOL, 0, seal(0));
  ok(p3.status === 409 && p3.error === "conflict" && p3.reason === "key_exists" && JSON.stringify(await keys(VOL)) === JSON.stringify(g1), `a second, different row for the same epoch is refused, the first kept (${p3.status} ${p3.reason})`);
  const p4 = await put(phone, VOL, 0, row0, { commitment: COMMIT(vol("x")) });
  ok(p4.status === 409 && p4.reason === "commit_mismatch" && JSON.stringify(await keys(VOL)) === JSON.stringify(g1), `the same wrap under another commitment is refused (${p4.status} ${p4.reason})`);

  // (the same wrap and commitment, signed by another current device: another row, and the first signer's is kept)
  const p5 = await put(phone, VOL, 0, row0);
  ok(p5.status === 409 && p5.reason === "key_exists" && JSON.stringify(await keys(VOL)) === JSON.stringify(g1), `the same wrap signed by another device is refused, the first signer kept (${p5.status} ${p5.reason})`);

  // the volume: the account's own, or nothing is stored, whoever signed
  {
    const had = JSON.stringify(await seam(A));
    const theirs = await put(lap, vol("n"), 0, SEALED(1)), none = await put(lap, vol("m"), 0, SEALED(1));
    ok(theirs.status === 404 && theirs.error === "missing" && JSON.stringify(theirs) === JSON.stringify(none), `another account's volume and none at all: refused alike (${JSON.stringify(theirs)} ${JSON.stringify(none)})`);
    await make(vol("d"), A);
    ok((await put(lap, vol("d"), 0, SEALED(1))).status === 201 && (await keys(vol("d"))).keys.length === 1, "(its control) a volume of the account's: stored");
    ok(JSON.parse(had).e2e_volume_wraps === 1 && (await seam(A)).e2e_volume_wraps === 2, "and nothing was stored for the two refused");
    // (a delete that began, whatever R2 answers it: no key for the volume from then on)
    const del = await volume(vol("d")).purge({ vid: vol("d"), owner: hashOf(A) });
    const dead = await put(lap, vol("d"), 0, SEALED(1));
    ok(dead.status === 410 && dead.error === "deleted" && (await keys(vol("d"))).keys.length === 1, `a deleted volume: refused (${dead.status} ${dead.error}; ${JSON.stringify(del)})`);

    // (deleted for good, by a purge and by the orphan sweep, while a key's PUT that had found the volume is held before
    //  its transaction: the PUT is refused, no row appears, and rows the volume had are gone)
    bucket = await mf.getR2Bucket("CLOUD_BUCKET", "on");
    const YEAR = 366 * 86400_000, hold = (ms) => at("/__test/e2e?account=" + A, { method: "POST", body: JSON.stringify({ hold: ms }) });
    const has = async (v) => (await keys(v)).keys.length;
    for (const [c, how] of [["p", "purge"], ["w", "sweep"]]) {
      const v = vol(c), t0 = Date.now();
      await make(v, A);
      await hold(1800);
      const held = put(lap, v, 0, SEALED(1));
      await new Promise((r) => setTimeout(r, 400));
      const go = () => (how === "purge" ? volume(v).purge({ vid: v, owner: hashOf(A) }) : volume(v).sweep({ vid: v, owner: hashOf(A), created_ms: t0 - YEAR }));
      if (how === "purge") await go();
      await volume(v).testAhead({ ms: YEAR });
      const done = await go(), at1 = Date.now() - t0;
      ok(done.ok?.state === "deleted" && at1 < 1700, `the ${how} finishes while the PUT is held: ${JSON.stringify(done)} after ${at1} ms`);
      const r = await held;
      ok(r.status === 410 && r.error === "deleted" && (await has(v)) === 0, `a PUT under way when the ${how} finished: refused, nothing stored (${r.status} ${r.error}, ${await has(v)} rows)`);
    }
    await hold(0);
    ok((await has(vol("d"))) === 1, "(a volume whose deletion hasn't finished still has its row)");
    await volume(vol("d")).testAhead({ ms: YEAR });
    const over = await volume(vol("d")).purge({ vid: vol("d"), owner: hashOf(A) });
    ok(over.ok?.state === "deleted" && (await has(vol("d"))) === 0 && (await keys(VOL)).keys.length === 1, `deleted: its keys went with it, no other volume's did (${JSON.stringify(over)})`);
  }

  // a host's saved copy (web/cloud/hostdrive): its key is taken for the account's own copy only, until that's being deleted
  {
    const hv = (c) => "v_" + c.repeat(22), row = (v, a, del = null) => db.prepare("INSERT INTO host_drives (account_id, host, volume, created, deleting) VALUES (?1, ?2, ?3, 1, ?4)").bind(a, v.slice(2) + "aaaa", v, del).run();
    await row(hv("a"), A); await row(hv("b"), N); await row(hv("c"), A, 1);
    const got = [];
    for (const v of ["a", "b", "c", "d"]) got.push(await put(lap, hv(v), 0, SEALED(1)));
    ok(got.map((r) => r.status).join() === "201,404,404,404" && JSON.stringify(got[1]) === JSON.stringify(got[3]) && (await keys(hv("a"))).keys.length === 1 && (await keys(hv("b"))).keys.length === 0, `a host's copy: stored for the account's own, not another's, one being deleted, or none (${got.map((r) => r.status)})`);
    ok((await put(lap, "v_" + "a".repeat(21), 0, SEALED(1))).status === 404 && (await put(lap, "w_" + "a".repeat(22), 0, SEALED(1))).status === 404, "and no other name of that kind");
  }

  // cloud volumes off (unset, or "0"): every signed-in PUT is a 404, whatever it is and however old the sign-in
  for (const site of ["https://unset.test", "https://zero.test"]) {
    const to = (o) => dispatch(mf, site + "/api/sync/v1/e2e/volume-key/" + VOL, { method: "PUT", redirect: "manual", ...o }).then(answer);
    const h = { cookie: s, origin: site, "x-sync-account": hashOf(A) }, js = { "content-type": "application/json" };
    const got = [await to({ headers: { ...h, ...js }, body: "{}" }), await to({ headers: { ...h, ...js }, body: "not json" }), await to({ headers: h, body: "x" }), await to({ headers: { ...h, ...js }, body: "x".repeat(5000) })];
    await age(s, 3600_000);
    got.push(await to({ headers: { ...h, ...js }, body: "{}" }));
    await age(s, -3600_000);
    ok(got.every((r) => r.status === 404 && r.error === "missing"), `${site}: 404 each time (${got.map((r) => r.status + " " + r.error)})`);
    ok((await to({ headers: { origin: site, ...js }, body: "{}" })).status === 401, `${site}: signed out, 401`);
  }

  // the signature: by a current device, over every column it sends of exactly this row
  const stranger = await device("stranger");
  const S1 = vol("s");
  const bad = [
    ["a device not in the chain", await put(stranger, S1, 0, SEALED(1))],
    ["a signature for another account", await put(lap, S1, 0, SEALED(1), { signed: { account: e2eIdOf(N) } })],
    ["a signature under another chain generation", await put(lap, S1, 0, SEALED(1), { signed: { chainGeneration: newId() } })],
    ["a signature for another volume", await put(lap, S1, 0, SEALED(1), { signed: { vid: vol("t") } })],
    ["a signature for another key generation", await put(lap, S1, 0, SEALED(1), { signed: { keyGen: 2 } })],
    ["a signature for another kind of recipient", await put(lap, S1, 0, SEALED(1), { signed: { recipientKind: "device" } })],
    ["a signature for another epoch", await put(lap, S1, 0, SEALED(1), { signed: { recipientId: "1" } })],
    ["a signature for another format", await put(lap, S1, 0, SEALED(1), { signed: { alg: 2 } })],
    ["a signature for another wrap", await put(lap, S1, 0, SEALED(1), { signed: { sealed: SEALED(2) } })],
    ["a signature for another commitment", await put(lap, S1, 0, SEALED(1), { signed: { commitment: COMMIT(vol("x")) } })],
    ["a signature by one device naming another", await put(lap, S1, 0, SEALED(1), { row: { signer: phone.id } })],
  ];
  for (const [what, r] of bad) ok(r.status === 403 && r.error === "forbidden", `${what} is refused (${r.status} ${r.error})`);
  ok((await keys(S1)).keys.length === 0, "and none of them stored anything");

  // the form (each signed as sent, so it's the form that is refused)
  const F = vol("f"), sent = (row) => put(lap, F, 0, SEALED(1), { row }), body = (b) => put(lap, F, 0, SEALED(1), { body: b });
  const older = new Uint8Array(hex(V.negatives.find((n) => n.sealed.length === 2 * 92).sealed));
  const forms = [
    ["key generation 2", await sent({ key_gen: 2 }), 400],
    ["key generation 0", await sent({ key_gen: 0 }), 400],
    ["a key generation as text", await sent({ key_gen: "1" }), 400],
    ["a device as the recipient", await sent({ recipient_kind: "device", recipient_id: phone.id }), 400],
    ["a recipient of an unknown kind", await sent({ recipient_kind: "own" }), 400],
    ["an epoch the chain hasn't started", await put(lap, F, 1, SEALED(1)), 400],
    ["an epoch written 00", await sent({ recipient_id: "00" }), 400],
    ["an epoch as a number", await sent({ recipient_id: 0 }), 400],
    ["an epoch below 0", await sent({ recipient_id: "-1" }), 400],
    ["another format", await sent({ alg: 2 }), 400],
    ["a wrap whose first byte isn't its format", await put(lap, F, 0, new Uint8Array(SEALED_VOLUME_KEY).fill(2)), 400],
    ["a wrap in the encoding before this one", await put(lap, F, 0, older), 400],
    ["the PUT before this one ({key_id, epoch, wrapped, commit, signer, sig})", await call(s, A, "PUT", "/api/sync/v1/e2e/volume-key/" + F, { key_id: "k1", epoch: 0, wrapped: b64(older), commit: COMMIT(F), signer: lap.id, sig: b64(new Uint8Array(64)) }), 400],
    ["a wrap of 94 bytes", await put(lap, F, 0, new Uint8Array(94).fill(1)), 400],
    ["a volume of 25 characters", await put(lap, "f".repeat(25), 0, SEALED(1)), 404],
    ["a volume in capitals", await put(lap, "F".repeat(26), 0, SEALED(1)), 404],
    ["an unknown field", await body({ extra: 1 }), 400],
    ["no commitment", await body({ commitment: undefined }), 400],
    ["a commitment of 31 bytes", await sent({ commitment: b64(new Uint8Array(31)) }), 400],
    ["a wrap whose base64url has a length of 1 mod 4", await body({ sealed: "A".repeat(125) }), 400],
    ["a signature whose base64url has a length of 1 mod 4", await body({ sig: "A".repeat(85) }), 400],
  ];
  for (const [what, r, want] of forms) ok(r.status === want, `${what} is refused (${r.status})`);
  ok((await keys(F)).keys.length === 0, "and none of them stored anything");

  // fresh auth: a session whose sign-in was confirmed more than 15 minutes ago can read but not store
  const before = await seam(A);
  await age(s, 16 * 60_000);
  const stale = await put(lap, vol("e"), 0, SEALED(3));
  ok(stale.status === 401 && stale.error === "fresh_auth_required" && stale.max_age_ms === 15 * 60_000 && stale.reauth === "/auth/login?reauth=1", `a stale session's PUT gets fresh_auth_required (${stale.status} ${stale.error})`);
  ok((await keys(VOL)).status === 200, "a stale session still reads");
  ok(JSON.stringify(await seam(A)) === JSON.stringify(before) && (await keys(vol("e"))).keys.length === 0, "a refused PUT left nothing behind (the object's E2E tables unchanged)");
  await age(s, -16 * 60_000);
  const fresh = await put(lap, vol("e"), 0, SEALED(3));
  ok(fresh.status === 201, `(its control) confirmed again, the same PUT is stored (${fresh.status})`);
  await db.prepare("UPDATE sessions SET reauth_ms = NULL WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex")).run();
  ok((await put(lap, vol("n"), 0, SEALED(3))).status === 401, "a session never confirmed gets fresh_auth_required");
  await db.prepare("UPDATE sessions SET reauth_ms = ?2 WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex"), Date.now()).run();

  // a removal starts epoch 1: a removed device's PUT is refused; the key sealed again for the new epoch is a row of its own
  {
    const ep = await epoch(state);
    const p = await pack(state, await E.sealEntry(lap.signer, E.nextBody(state, ctx, "remove", { remove: phone.id, epoch: ep.epoch }), lap.sign), lap, [{ kind: "device", id: lap.id }, { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring);
    // (the volumes' keys it brings, sealed for that epoch: all of it is stored, or nothing)
    const e = vol("e"), of = async (by, vid, n, o) => ({ vid, ...(await rowOf(by, vid, n, SEALED(12), o)) }), good = await of(lap, e, 1);
    // (all but the counts of entries checked and read again, which go up)
    const now = async () => JSON.stringify([{ ...(await seam(A)), transitions: 0, replays: 0 }, await keys(e)]), was = await now(), chainOf = async () => (await call(s, A, "GET", "/api/sync/v1/e2e/chain?from=0")).entries.length, len = await chainOf();
    const bad = [
      ["for the epoch before", [await of(lap, e, 0)], 400],
      ["one key of a volume twice", [good, good], 400],
      ["a key of an epoch that hasn't begun", [await of(lap, e, 1, { row: { key_gen: 3 } })], 400],
      ["a host's saved folder with a second key", [await of(lap, "v_" + "a".repeat(22), 1, { row: { key_gen: 2 } })], 400],
      ["signed by the device it removes", [good, await of(phone, VOL, 1)], 403],
      ["with another signature", [{ ...good, sig: b64(new Uint8Array(64)) }], 403],
      ["not a list", { 0: good }, 400],
      ["more than 256", Array(257).fill(good), 400],
      ["one that is another than the volume's", [good, await of(lap, VOL, 1, { commitment: COMMIT(vol("x")) })], 400],
    ];
    for (const [what, volume_keys, want] of bad) {
      const r = await call(s, A, "POST", "/api/sync/v1/e2e/chain", { ...p.body, volume_keys });
      ok(r.status === want && await chainOf() === len && await now() === was, `a removal with volumes' keys, ${what}: refused, nothing is stored and nobody is removed (${r.status} ${r.error})`);
    }
    const silent = await call(s, A, "POST", "/api/sync/v1/e2e/chain", p.body);
    ok(silent.status === 409 && silent.error === "conflict" && silent.reason === "volume_keys" && await chainOf() === len && await now() === was, `a removal that doesn't say which volumes' keys it brings: refused, nothing is stored and nobody is removed (${silent.status} ${silent.error} ${silent.reason})`);
    state = await append({ ...p, body: { ...p.body, volume_keys: [good, await of(lap, vol("r"), 1)] } });
    const k = (await keys(e)).keys;
    ok(await chainOf() === len + 1 && k.length === 2 && k[1].recipient_id === "1" && k[1].sealed === good.sealed && k[1].sig === good.sig && k[1].signer === lap.id && k[1].seq === state.seq && k[1].generation === state.generation, "a removal brings a volume's key for the epoch it begins: stored with it, as a PUT's is");
    ok((await keys(vol("r"))).keys.length === 0 && JSON.stringify(await keys(VOL)) === JSON.stringify(g1), "a volume that has no key here: left out, and the removal goes through");
    const same = await put(lap, e, 1, SEALED(12), { body: { sig: good.sig } });
    ok(same.status === 200 && same.stored === "same", `the same key by a PUT afterwards: it is there already (${same.status} ${same.stored})`);
  }
  // the same PUT again after the chain moved on (the removal above): answered as stored, with the stored record's own
  // chain position, as GET gives it, not the head's now
  const retry = await put(lap, VOL, 0, row0);
  ok(retry.status === 200 && retry.stored === "same" && retry.seq === g1.keys[0].seq && retry.seq < state.seq && JSON.stringify(await keys(VOL)) === JSON.stringify(g1), `the same PUT after the chain moved: "same", with the stored seq ${g1.keys[0].seq}, not the head's ${state.seq} (${retry.seq})`);
  const gone = await put(phone, vol("r"), 1, SEALED(4));
  ok(gone.status === 403, `a removed device's PUT is refused (${gone.status})`);
  const late = await put(lap, vol("r"), 0, SEALED(4));
  ok(late.status === 409 && late.reason === "epoch_over" && late.epoch === 1 && (await keys(vol("r"))).keys.length === 0, `a new row for the epoch that is over is refused, naming the current one (${late.status} ${late.reason} ${late.epoch})`);
  const wrongKey = await put(lap, VOL, 1, SEALED(11), { commitment: COMMIT(vol("x")) });
  ok(wrongKey.status === 409 && wrongKey.reason === "commit_mismatch" && JSON.stringify(await keys(VOL)) === JSON.stringify(g1), `sealed again for the new epoch with another key's commitment: refused, nothing changed (${wrongKey.status} ${wrongKey.reason})`);
  const row1 = seal(1);
  const again = await put(lap, VOL, 1, row1);
  const g2 = await keys(VOL);
  ok(again.status === 201 && again.stored === "new" && g2.keys.length === 2 && g2.keys[1].recipient_id === "1" && g2.keys[1].sealed === b64(row1) && g2.keys[1].commitment === COMMIT(VOL), `(its control) with the key's own commitment it is stored, a row of its own (${again.status} ${again.stored})`);
  ok(JSON.stringify(g2.keys[0]) === JSON.stringify(g1.keys[0]), "the epoch before keeps its row, unchanged");
  const back = await put(lap, VOL, 0, seal(0));
  ok(back.status === 409 && back.reason === "key_exists" && JSON.stringify(await keys(VOL)) === JSON.stringify(g2), `and that row can't be replaced now either (${back.status} ${back.reason})`);

  // a stale PUT: a chain change between the PUT's checks and its transaction refuses it
  // (covered by storedSeq in the transaction; after a reset, the new generation's epoch gets its own row too)
  {
    const nd = await device("recovered");
    const rk2 = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const generation = newId();
    const ep = await epoch(state, generation);
    const entry = await E.sealEntry(E.recoverySigner(ctx.account, rk.sign), E.nextBody(state, ctx, "reset", { generation, device: nd.rec, recovery: { sign: b64(rk2.sign.raw), kem: b64(rk2.kem.publicRaw) }, epoch: ep.epoch, min_suite: 1 }), rk.sign, { device: nd.sign, recovery: rk2.sign });
    const next = (await E.applyChainEntry(state, entry, ctx)).state;
    const wrappers = [];
    for (const r of [{ kind: "device", id: nd.id }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: nd, recipient: r, n: ep.n, S: ep.S })));
    state = await append({ body: { entry: text(entry), keyring: b64(ep.ring.bytes), wrappers }, next });
    secrets.set(ep.n, ep.S);
    rk = rk2;
    const old = await put(lap, vol("g"), state.epoch.n, SEALED(6));
    ok(old.status === 403, `after a reset, a device of the old generation can't store (${old.status})`);
    const row2 = seal(state.epoch.n);
    const rg = await put(nd, VOL, state.epoch.n, row2);
    const g3 = await keys(VOL);
    ok(rg.status === 201 && g3.keys.length === 3 && g3.keys[2].generation === generation && g3.keys[2].sealed === b64(row2) && JSON.stringify(g3.keys.slice(0, 2)) === JSON.stringify(g2.keys), `after a reset, the new generation's epoch gets its row, the two before it unchanged (${rg.status} ${g3.keys.length})`);
    // a chain change between a PUT's checks and its transaction (held there) makes the PUT stale: refused, nothing stored
    const hold = (ms) => at("/__test/e2e?account=" + A, { method: "POST", body: JSON.stringify({ hold: ms }) });
    await hold(1500);
    const racing = put(nd, vol("a"), state.epoch.n, SEALED(10)).catch((e) => ({ status: -1, error: String(e?.cause?.message ?? e) }));
    await new Promise((r) => setTimeout(r, 300));
    await hold(0);
    {
      const ep = await epoch(state);
      state = await append(await pack(state, await E.sealEntry(nd.signer, E.nextBody(state, ctx, "epoch", { epoch: ep.epoch }), nd.sign), nd, [{ kind: "device", id: nd.id }, { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring));
    }
    const raced = await racing;
    ok(raced.status === 409 && raced.reason === "chain_fork" && (await keys(vol("a"))).keys.length === 0, `a PUT whose chain moved during its checks is refused, nothing stored (${raced.status} ${raced.reason})`);
    const again = await put(nd, vol("a"), state.epoch.n, SEALED(10));
    ok(again.status === 201, `(its control) made again at the new head, it is stored (${again.status})`);
    // the bound: volumes with keys. A volume past it is refused; one that has a row still gets the next epoch's
    const newest = seal(state.epoch.n);
    {
      const bounds = (b) => at("/__test/e2e?account=" + A, { method: "POST", body: JSON.stringify({ bounds: b }) });
      const have = [VOL, vol("e"), vol("a")];
      await bounds({ volumeKeys: have.length });
      const over = await put(nd, vol("b"), state.epoch.n, SEALED(9));
      ok(over.status === 413 && over.limit === "volume_keys" && over.max === have.length && (await keys(vol("b"))).keys.length === 0, `a volume past the bound is refused (${over.status} ${over.limit})`);
      const next = await put(nd, VOL, state.epoch.n, newest);
      ok(next.status === 201, `at the bound, a volume that has a key is still sealed for the new epoch (${next.status})`);
      await bounds({ volumeKeys: 4096 });
      ok((await put(nd, vol("b"), state.epoch.n, SEALED(9))).status === 201, "(its control) with the bound back, the other volume is stored");
    }

    // "Delete my synced data" keeps the volume keys (E2E_KEEP), as it keeps the chain they are wrapped under
    const before = (await keys(VOL)).keys;
    ok(before.length === 4 && before.map((k) => k.recipient_id).join() === "0,1,2,3" && before[3].sealed === b64(newest) && before.every((k) => k.commitment === COMMIT(VOL)),
      "before deletion the volume has a row for each epoch, all of one key");
    const n = state.epoch.n;
    const ring = (session) => call(session, A, "GET", "/api/sync/v1/e2e/keyring/" + n);
    const opens = (row, secret) => {
      if (!row) return false;
      try {
        const e = Number(row.recipient_id);
        return open(kWrapOf(secret, ctx.account, e), Buffer.from(row.sealed, "base64url"), aadOf(ctx.account, VOL, e)) === V0.mk;
      } catch { return false; }
    };
    // Recover the secret of the epoch before from the served keyring, even though the device also has it cached.
    const opensPrevious = async (S, { status, epoch, generation, suite, prev, prev_ring, keyring }, wrap) => {
      if (!S || status !== 200 || epoch !== n || wrap?.recipient_id !== String(n - 1)) return false;
      const row = { epoch, generation, suite, prev, prev_ring, bytes: Buffer.from(keyring, "base64url") };
      const { secret } = await E.openKeyring({ S, account: ctx.account, row, expect: state.epoch.keyring.hash });
      return opens(wrap, secret);
    };
    const original = await ring(s);
    ok(await opensPrevious(secrets.get(n), original, before[2]), "before deletion the current keyring opens the row of the epoch before");
    const gen = (await db.prepare("SELECT generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(A)).first())?.generation;
    const del = await at("/api/sync/v1/delete", { method: "POST", headers: { cookie: s, origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete", generation: gen }) });
    const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "on");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(A)));
    let done = false;
    for (const t = Date.now(); Date.now() - t < 30_000 && !done; await new Promise((r) => setTimeout(r, 100))) {
      await acct.wakeNow().catch(() => {});
      done = (await acct.lifecycle())?.state === null;
    }
    const s2 = await enabled(A);
    const kept = await call(s2, A, "GET", "/api/sync/v1/e2e/volume-key/" + VOL);
    ok(del.status === 202 && done && kept.status === 200 && kept.vid === VOL && JSON.stringify(kept.keys) === JSON.stringify(before), `deleting the synced data keeps the volume keys, unchanged (${del.status}, ${done}, ${kept.keys?.length})`);
    const key = kept.keys?.[3];
    const deviceWrap = await call(s2, A, "GET", "/api/sync/v1/e2e/wrapper?kind=device&id=" + nd.id);
    const got = deviceWrap.status === 200 ? await E.openWrapper({
      hpke, state, ctx, bytes: new TextEncoder().encode(deviceWrap.wrapper), me: { kind: "device", id: nd.id, recipient: nd.kem }, seen: () => false,
    }) : null;
    ok(got?.n === n && opens(key, got.S), `after re-enabling sync the device opens the current row to the original volume master key (wrapper ${deviceWrap.status})`);
    const retained = await ring(s2);
    ok(retained.status === 200 && retained.keyring === original.keyring, `after re-enabling sync the current keyring is unchanged byte for byte (${retained.status})`);
    ok(await opensPrevious(got?.S, retained, kept.keys?.[2]), "the retained keyring opens the row of the epoch before to that same master key");

    // A cold store has to verify the chain for a signed PUT. The reset replaced genesis, so it needs the checkpoint.
    await acct.crash().catch(() => {});
    const chain = await call(s2, A, "GET", "/api/sync/v1/e2e/chain");
    ok(chain.status === 200 && chain.base === next.seq && chain.entries[0] === text(entry) && chain.head?.hash === state.head, "the retained chain starts at the reset and reaches the same head");
    const retryPut = () => put(nd, VOL, n, newest, { session: s2 });
    const verified = await retryPut();
    const replay = await seam(A);
    ok(verified.status === 200 && verified.stored === "same" && replay.replays === 1 && replay.e2e_checkpoint === 1,
      `after a restart the signed PUT verifies against the retained checkpoint (${verified.status} ${verified.stored ?? verified.error})`);
    // a volume with two keys: an entry that begins an epoch brings both, or neither
    {
      const v = vol("a"), two = { row: { key_gen: n + 1 }, commitment: COMMIT(vol("b")), session: s2 }, second = await put(nd, v, n, SEALED(13), two), ep = await epoch(state);
      const p = await pack(state, await E.sealEntry(nd.signer, E.nextBody(state, ctx, "epoch", { epoch: ep.epoch }), nd.sign), nd, [{ kind: "device", id: nd.id }, { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring);
      const of = async (seed, o) => ({ vid: v, ...(await rowOf(nd, v, ep.n, SEALED(seed), o)) }), first = await of(14), other = await of(15, two);
      const r = await call(s2, A, "POST", "/api/sync/v1/e2e/chain", { ...p.body, volume_keys: [first, other] });
      const its = (await call(s2, A, "GET", "/api/sync/v1/e2e/volume-key/" + v)).keys.filter((k) => k.recipient_id === String(ep.n));
      ok(second.status === 201 && its.length === 2 && its[0].sealed === first.sealed && its[1].sealed === other.sealed && its[1].key_gen === n + 1, `a volume's two keys are brought by one entry (${second.status} ${r.status} ${its.length})`);
    }
    if (replay.e2e_checkpoint === 1) {
      const restarted = ns.get(ns.idFromName("acct:" + hashOf(A)));
      await restarted.testE2E({ corrupt: "state_hash" });
      await restarted.crash().catch(() => {});
      const refused = await retryPut();
      ok(refused.status >= 400 && refused.error === "unavailable", `with the checkpoint state hash corrupted the same PUT is refused after a restart (${refused.status} ${refused.error})`);
    }
  }
  // an account without a key chain
  const sn = await enabled(N);
  const none = await call(sn, N, "PUT", "/api/sync/v1/e2e/volume-key/" + vol("n"), { key_gen: 1, recipient_kind: "account-epoch", recipient_id: "0", alg: 1, sealed: b64(SEALED(1)), commitment: COMMIT(vol("n")), signer: lap.id, sig: b64(new Uint8Array(64)) });
  ok(none.status === 404 && none.error === "missing", `an account with no key chain can't store a volume key (${none.status})`);
  ok((await call(sn, N, "GET", "/api/sync/v1/e2e/volume-key/" + vol("n"))).keys?.length === 0, "and reads none");
  // another account reads nothing of A's
  ok((await call(sn, N, "GET", "/api/sync/v1/e2e/volume-key/" + VOL)).keys?.length === 0, "another account reads none of this account's volume keys");
} finally {
  await mf.dispose();
}
console.log(failures ? `${failures} failed` : "every check passed");
process.exit(failures ? 1 : 0);
