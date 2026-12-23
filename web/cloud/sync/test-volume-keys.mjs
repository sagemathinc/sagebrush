// ci: web-sync.13 order=40
// A storage volume's wrapped master keys on the sync server (web/workspace/e2e/volume-key.mjs; sb cloud's keyring), in
// Miniflare with real Durable Objects: stored only with a signature by a device current in the account's key chain
// (made here with the E2E core, as a device makes it) and from a session whose sign-in was confirmed recently; the first
// wrap kept, the same PUT answered as stored, a replacement only under a newer epoch or a new chain generation; and the
// sb cloud vectors (sagebrush-agent cloud/vectors), pinned byte for byte, with Node's own crypto as the oracle.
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
import { volumeKeyPutMessage, VOLUME_KEY_COMMIT_LABEL, VOLUME_KEY_PUT_DOMAIN, VOLUME_KEY_WRAP_LABEL, WRAPPED_VOLUME_KEY } from "../../workspace/e2e/volume-key.mjs";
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

// ---- the vectors: the wrap as the CLI makes it, with Node's HKDF and AES-GCM as the oracle
const V = JSON.parse(readFileSync(join(here, "../../workspace/e2e/vectors/volume-key-wrap.json"), "utf8"));
const field = (s) => { const b = Buffer.from(s, "utf8"); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
const open = (kWrap, w, aad) => {
  const d = createDecipheriv("aes-256-gcm", kWrap, w.subarray(0, 12));
  d.setAAD(aad);
  d.setAuthTag(w.subarray(w.length - 16));
  return Buffer.concat([d.update(w.subarray(12, w.length - 16)), d.final()]).toString("hex");
};
const commitOf = (c) => createHash("sha256").update(Buffer.concat([Buffer.from(VOLUME_KEY_COMMIT_LABEL), field(c.account), field(c.volume), field(c.keyId), Buffer.from(c.mk, "hex")])).digest("base64url");
const wrapKey = (secret, account, epoch) => Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), Buffer.concat([Buffer.from(V.epochWrapLabel), field(account), u64(epoch)]), 32));
const wrapAad = (account, volume, keyId, epoch) => Buffer.concat([Buffer.from(V.label), field(account), field(volume), field(keyId), u64(epoch)]);
{
  const labels = readFileSync(join(here, "../../workspace/e2e/labels.ts"), "utf8");
  ok(V.label === VOLUME_KEY_WRAP_LABEL && labels.includes(`volumeKeyWrap: ${JSON.stringify(VOLUME_KEY_WRAP_LABEL)}`) && labels.includes(`volumeKeyPut: ${JSON.stringify(VOLUME_KEY_PUT_DOMAIN.trim())}`), "vectors: the wrap's label and the PUT's domain are LABELS' own");
  for (const c of V.cases) {
    const kWrap = wrapKey(hex(c.epochSecret), c.account, c.epoch).toString("hex");
    const aad = wrapAad(c.account, c.volume, c.keyId, c.epoch).toString("hex");
    let mk = null;
    try { mk = open(hex(c.kWrap), hex(c.wrapped), hex(c.aad)); } catch { /* (a FAIL below) */ }
    ok(kWrap === c.kWrap && aad === c.aad && mk === c.mk && c.mk === c.mkEncrypt + c.mkMacK + c.mkMacR && c.wrapped.length === 2 * WRAPPED_VOLUME_KEY && c.wrapped.startsWith(c.nonce),
      `vectors: ${c.volume} ${c.keyId} epoch ${c.epoch}: K_wrap, the AAD and the wrap open to MK = encrypt || mac.k || mac.r`);
  }
  for (const n of V.negatives) {
    let opened = true;
    try { open(hex(n.kWrap), hex(n.wrapped), hex(n.aad)); } catch { opened = false; }
    ok(!opened && n.expect === "fail", `vectors: a wrap doesn't open when ${n.note}`);
  }
  // the PUT's signed bytes, as the CLI signs them
  const P = JSON.parse(readFileSync(join(here, "../../workspace/e2e/vectors/volume-key-put.json"), "utf8"));
  // (each commitment from its MK, with Node's SHA-256 as the oracle)
  ok(P.commitLabel === VOLUME_KEY_COMMIT_LABEL && labels.includes(`volumeKeyCommit: ${JSON.stringify(VOLUME_KEY_COMMIT_LABEL)}`) && P.commits.length === V.cases.length && P.commits.every((c, i) => c.mk === V.cases[i].mk && c.commit === commitOf(c)) && P.input.commit === commitOf({ ...V.cases[0], account: P.input.account }),
    "vectors: each MK's commitment (volume-key-put.json commits), and the PUT's");
  const msg = await volumeKeyPutMessage({ ...P.input, wrapped: hex(P.input.wrapped) });
  const key = await keyFromSeed(hex(P.signSeed));
  ok(Buffer.from(msg).toString("hex") === P.message && text(msg) === P.messageText && P.domain === VOLUME_KEY_PUT_DOMAIN && b64(key.raw) === P.signPublic && (await verifyStrict(key.raw, msg, Buffer.from(P.sig, "base64url"))),
    "vectors: the PUT's signed bytes and their signature (volume-key-put.json)");
}

// ---- the server
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));
const A = "5ea1ed00-0101-4e2e-8e2e-e2e2e2e2e201"; // the main account
const N = "5ea1ed00-0102-4e2e-8e2e-e2e2e2e2e202"; // no key chain
const SITE = "https://sagebrush.test";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" });
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const ratelimits = { SYNC_PREAUTH: { namespace_id: "4301", simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "84301", simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "94301", simple: { limit: 1_000_000, period: 60 } }, SYNC_AGENT_FAIL: { namespace_id: "43019", simple: { limit: 1_000_000, period: 60 } } };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ ...base, name: "on", bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: [A, N].join(","), SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" }, durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } }, routes: ["sagebrush.test/*"], ratelimits }],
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
  const age = (s, ms) => db.prepare("UPDATE sessions SET reauth_ms = reauth_ms - ?2, fresh_until = fresh_until - ?2 WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex"), ms).run();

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
    state = await append(await pack(state, await E.sealEntry(lap.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, lap.sign, { device: phone.sign }), lap, [{ kind: "device", id: phone.id }], secrets.get(0), 0));
  }

  // a PUT as a device makes it: the wrap's bytes (opaque to the server) and the signature
  const WRAP = (fill) => new Uint8Array(WRAPPED_VOLUME_KEY).fill(fill);
  const V0 = V.cases[0];
  const COMMIT = (volume, keyId) => commitOf({ account: ctx.account, volume, keyId, mk: V0.mk });
  // Wrap the vector's master key under this account's own epochs for the deletion test.
  const wrap = (n) => {
    const nonce = random(12);
    const c = createCipheriv("aes-256-gcm", wrapKey(secrets.get(n), ctx.account, n), nonce);
    c.setAAD(wrapAad(ctx.account, V0.volume, V0.keyId, n));
    return Buffer.concat([nonce, c.update(hex(V0.mk)), c.final(), c.getAuthTag()]);
  };
  const put = async (by, volume, keyId, ep, wrapped, o = {}) => {
    const commit = o.commit ?? COMMIT(volume, keyId);
    const msg = await volumeKeyPutMessage({ account: ctx.account, chainGeneration: o.generation ?? state.generation, volume: o.signedVolume ?? volume, keyId, epoch: ep, wrapped: o.signedWrap ?? wrapped, commit: o.signedCommit ?? commit, signer: by.id });
    const body = { key_id: keyId, epoch: ep, wrapped: b64(wrapped), commit, signer: o.signer ?? by.id, sig: b64(await by.sign.sign(msg)), ...(o.body ?? {}) };
    return call(o.session ?? s, A, "PUT", "/api/sync/v1/e2e/volume-key/" + volume, body);
  };
  const keys = async (volume) => call(s, A, "GET", "/api/sync/v1/e2e/volume-key/" + volume);

  // the vectors' wrap, stored and read back byte for byte
  const vecWrap = hex(V0.wrapped);
  const p1 = await put(lap, V0.volume, V0.keyId, 0, vecWrap);
  const g1 = await keys(V0.volume);
  ok(p1.status === 201 && p1.stored === "new" && p1.epoch === 0 && p1.generation === state.generation, `a current device's signed wrap is stored (${p1.status} ${p1.error ?? ""} ${p1.message ?? ""})`);
  ok(g1.status === 200 && g1.keys.length === 1 && g1.keys[0].commit === COMMIT(V0.volume, V0.keyId) && g1.keys[0].wrapped === b64(vecWrap) && g1.keys[0].key_id === V0.keyId && g1.keys[0].epoch === 0 && g1.keys[0].signer === lap.id, "it reads back byte for byte, with its epoch, generation and signer");
  const p2 = await put(lap, V0.volume, V0.keyId, 0, vecWrap);
  ok(p2.status === 200 && p2.stored === "same", `the same PUT again is answered as stored (${p2.status})`);
  const p3 = await put(phone, V0.volume, V0.keyId, 0, WRAP(7));
  ok(p3.status === 409 && p3.error === "conflict" && p3.reason === "key_exists" && (await keys(V0.volume)).keys[0].wrapped === b64(vecWrap), `another wrap at the same epoch is refused, the first kept (${p3.status} ${p3.reason})`);

  // the signature: by a current device, over exactly this volume, wrap and signer
  const stranger = await device("stranger");
  const bad = [
    ["a device not in the chain", await put(stranger, "vol-s", "k1", 0, WRAP(1))],
    ["a signature for another volume", await put(lap, "vol-s", "k1", 0, WRAP(1), { signedVolume: "vol-t" })],
    ["a signature for another wrap", await put(lap, "vol-s", "k1", 0, WRAP(1), { signedWrap: WRAP(2) })],
    ["a signature by one device naming another", await put(lap, "vol-s", "k1", 0, WRAP(1), { signer: phone.id })],
    ["a signature under another chain generation", await put(lap, "vol-s", "k1", 0, WRAP(1), { generation: newId() })],
    ["a signature for another commitment", await put(lap, "vol-s", "k1", 0, WRAP(1), { signedCommit: COMMIT("x", "y") })],
  ];
  for (const [what, r] of bad) ok(r.status === 403 && r.error === "forbidden", `${what} is refused (${r.status} ${r.error})`);
  ok((await keys("vol-s")).keys.length === 0, "and none of them stored anything");

  // the form
  const forms = [
    ["an epoch the chain hasn't started", await put(lap, "vol-f", "k1", 1, WRAP(1)), 400],
    ["a wrap of 91 bytes", await put(lap, "vol-f", "k1", 0, new Uint8Array(91)), 400],
    ["a key id with a slash", await put(lap, "vol-f", "k/1", 0, WRAP(1)), 400],
    ["an empty key id", await put(lap, "vol-f", "", 0, WRAP(1)), 400],
    ["a volume of only dots", await put(lap, "...", "k1", 0, WRAP(1)), 400],
    ["a volume of 129 characters", await put(lap, "v".repeat(129), "k1", 0, WRAP(1)), 404],
    ["an unknown field", await put(lap, "vol-f", "k1", 0, WRAP(1), { body: { extra: 1 } }), 400],
    ["no commitment", await put(lap, "vol-f", "k1", 0, WRAP(1), { body: { commit: undefined } }), 400],
    ["a commitment of 31 bytes", await put(lap, "vol-f", "k1", 0, WRAP(1), { body: { commit: b64(new Uint8Array(31)) } }), 400],
    ["a wrap whose base64url has a length of 1 mod 4", await put(lap, "vol-f", "k1", 0, WRAP(1), { body: { wrapped: "A".repeat(121) } }), 400],
    ["a signature whose base64url has a length of 1 mod 4", await put(lap, "vol-f", "k1", 0, WRAP(1), { body: { sig: "A".repeat(85) } }), 400],
  ];
  for (const [what, r, want] of forms) ok(r.status === want, `${what} is refused (${r.status})`);
  ok((await keys("vol-f")).keys.length === 0, "and none of them stored anything");

  // fresh auth: a session whose sign-in was confirmed more than 15 minutes ago can read but not store
  const before = await seam(A);
  await age(s, 16 * 60_000);
  const stale = await put(lap, "vol-fresh", "k1", 0, WRAP(3));
  ok(stale.status === 401 && stale.error === "fresh_auth_required" && stale.max_age_ms === 15 * 60_000 && stale.action === "e2e.volume_key_put" && stale.reauth === "/auth/login?reauth=1", `a stale session's PUT gets fresh_auth_required (${stale.status} ${stale.error})`);
  ok((await keys(V0.volume)).status === 200, "a stale session still reads");
  ok(JSON.stringify(await seam(A)) === JSON.stringify(before) && (await keys("vol-fresh")).keys.length === 0, "a refused PUT left nothing behind (the object's E2E tables unchanged)");
  await age(s, -16 * 60_000);
  const fresh = await put(lap, "vol-fresh", "k1", 0, WRAP(3));
  ok(fresh.status === 201, `(its control) confirmed again, the same PUT is stored (${fresh.status})`);
  await db.prepare("UPDATE sessions SET reauth_ms = NULL WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex")).run();
  ok((await put(lap, "vol-never", "k1", 0, WRAP(3))).status === 401, "a session never confirmed gets fresh_auth_required");
  await db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = NULL WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex"), Date.now()).run();
  ok((await put(lap, "vol-ended", "k1", 0, WRAP(3))).error === "fresh_auth_required" && (await keys("vol-ended")).keys.length === 0, "a session confirmed just now whose grant was ended (End now) gets fresh_auth_required, nothing stored");
  await db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex"), Date.now()).run();

  // a removal starts epoch 1: a removed device's PUT is refused; a rewrap under the new epoch replaces the old one
  {
    const ep = await epoch(state);
    state = await append(await pack(state, await E.sealEntry(lap.signer, E.nextBody(state, ctx, "remove", { remove: phone.id, epoch: ep.epoch }), lap.sign), lap, [{ kind: "device", id: lap.id }, { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring));
  }
  // the same PUT again after the chain moved on (the removal above): answered as stored, with the stored record's own
  // chain position, as GET gives it, not the head's now
  const retry = await put(lap, V0.volume, V0.keyId, 0, vecWrap, { generation: g1.keys[0].generation });
  const g1b = await keys(V0.volume);
  ok(retry.status === 200 && retry.stored === "same" && retry.seq === g1.keys[0].seq && g1b.keys[0].seq === g1.keys[0].seq && retry.seq < state.seq, `the same PUT after the chain moved: "same", with the stored seq ${g1.keys[0].seq}, not the head's ${state.seq} (${retry.seq})`);
  const gone = await put(phone, "vol-r", "k1", 1, WRAP(4));
  ok(gone.status === 403, `a removed device's PUT is refused (${gone.status})`);
  const rw = await put(lap, V0.volume, V0.keyId, 1, WRAP(5));
  const g2 = await keys(V0.volume);
  ok(rw.status === 200 && rw.stored === "rewrap" && g2.keys.length === 1 && g2.keys[0].epoch === 1 && g2.keys[0].wrapped === b64(WRAP(5)), `a rewrap under the newer epoch replaces the stored one (${rw.status} ${rw.stored})`);
  ok(g2.keys[0].previous?.epoch === 0 && g2.keys[0].previous.wrapped === b64(vecWrap) && g2.keys[0].previous.signer === lap.id && g1.keys[0].previous === null, "the replaced wrap is kept as the previous one (a rewrap never loses the only copy)");
  const again1 = await put(lap, V0.volume, V0.keyId, 1, WRAP(5));
  const g2b = await keys(V0.volume);
  ok(again1.status === 200 && again1.stored === "same" && JSON.stringify(g2b.keys[0]) === JSON.stringify(g2.keys[0]), `the same rewrap again changes nothing: the previous wrap is still epoch 0's (${again1.stored}, ${g2b.keys[0].previous?.epoch})`);
  const other = await put(lap, V0.volume, V0.keyId, 1, WRAP(11), { commit: COMMIT("another", "key") });
  ok(other.status === 409 && other.reason === "commit_mismatch" && (await keys(V0.volume)).keys[0].wrapped === b64(WRAP(5)), `a rewrap committing to another key is refused, whatever its epoch (${other.status} ${other.reason})`);
  const back = await put(lap, V0.volume, V0.keyId, 0, vecWrap);
  ok(back.status === 409 && back.reason === "key_exists", `an older epoch's wrap can't come back (${back.status})`);

  // a stale PUT: a chain change between the PUT's checks and its transaction refuses it
  // (covered by storedSeq in the transaction; a reset then lets a new generation's wrap replace the old one)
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
    const old = await put(lap, "vol-g", "k1", state.epoch.n, WRAP(6));
    ok(old.status === 403, `after a reset, a device of the old generation can't store (${old.status})`);
    const previous = wrap(state.epoch.n);
    const rg = await put(nd, V0.volume, V0.keyId, state.epoch.n, previous);
    const g3 = await keys(V0.volume);
    ok(g3.keys[0].previous?.epoch === 1 && g3.keys[0].previous.wrapped === b64(WRAP(5)), `after a second rewrap, the previous one is the epoch-1 wrap, and only the two newest are kept (${JSON.stringify(g3.keys[0].previous?.epoch)})`);
    ok(rg.status === 200 && rg.stored === "rewrap" && g3.keys[0].generation === generation && g3.keys[0].wrapped === b64(previous), `after a reset, the new generation's wrap replaces the old one (${rg.status} ${rg.stored})`);
    // a chain change between a PUT's checks and its transaction (held there) makes the PUT stale: refused, nothing stored
    const hold = (ms) => at("/__test/e2e?account=" + A, { method: "POST", body: JSON.stringify({ hold: ms }) });
    await hold(1500);
    const racing = put(nd, "vol-race", "k1", state.epoch.n, WRAP(10)).catch((e) => ({ status: -1, error: String(e?.cause?.message ?? e) }));
    await new Promise((r) => setTimeout(r, 300));
    await hold(0);
    {
      const ep = await epoch(state);
      state = await append(await pack(state, await E.sealEntry(nd.signer, E.nextBody(state, ctx, "epoch", { epoch: ep.epoch }), nd.sign), nd, [{ kind: "device", id: nd.id }, { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring));
    }
    const raced = await racing;
    ok(raced.status === 409 && raced.reason === "chain_fork" && (await keys("vol-race")).keys.length === 0, `a PUT whose chain moved during its checks is refused, nothing stored (${raced.status} ${raced.reason})`);
    const again = await put(nd, "vol-race", "k1", state.epoch.n, WRAP(10));
    ok(again.status === 201, `(its control) made again at the new head, it is stored (${again.status})`);
    // bounds: key ids per volume
    const ids = [];
    for (let i = 0; i < 16; i++) ids.push((await put(nd, "vol-many", "k" + i, state.epoch.n, WRAP(9))).status);
    const over = await put(nd, "vol-many", "k16", state.epoch.n, WRAP(9));
    ok(ids.every((x) => x === 201) && over.status === 413 && over.limit === "volume_key_ids", `a volume's 17th key id is refused (${over.status} ${over.limit})`);
    // a rewrap at a NEWER epoch than the stored one, committing to another key: refused all the same
    const stored = (await keys(V0.volume)).keys[0];
    const current = wrap(state.epoch.n);
    const newer = await put(nd, V0.volume, V0.keyId, state.epoch.n, current, { commit: COMMIT("another", "key") });
    const after = (await keys(V0.volume)).keys[0];
    ok(state.epoch.n > stored.epoch && newer.status === 409 && newer.reason === "commit_mismatch" && JSON.stringify(after) === JSON.stringify(stored), `a rewrap at a newer epoch (${state.epoch.n} > ${stored.epoch}) committing to another key is refused, nothing changed (${newer.status} ${newer.reason})`);
    // (its control) at that newer epoch with the key's own commitment, the rewrap goes in
    ok((await put(nd, V0.volume, V0.keyId, state.epoch.n, current)).stored === "rewrap", "(its control) the same newer-epoch rewrap with the key's own commitment is stored");

    // "Delete my synced data" keeps the volume keys (E2E_KEEP), as it keeps the chain they are wrapped under
    const before = (await keys(V0.volume)).keys;
    ok(before.length === 1 && before[0].key_id === V0.keyId && before[0].wrapped === b64(current) && before[0].commit === COMMIT(V0.volume, V0.keyId) && before[0].previous?.wrapped === b64(previous),
      "before deletion the volume has its current wrap, commitment and previous wrap");
    const n = state.epoch.n;
    const ring = (session) => call(session, A, "GET", "/api/sync/v1/e2e/keyring/" + n);
    const opens = (row, secret) => {
      if (!row) return false;
      try {
        const aad = wrapAad(ctx.account, V0.volume, V0.keyId, row.epoch);
        return open(wrapKey(secret, ctx.account, row.epoch), Buffer.from(row.wrapped, "base64url"), aad) === V0.mk;
      } catch { return false; }
    };
    // Recover the previous wrap's secret from the served keyring, even though the device also has it cached.
    const opensPrevious = async (S, { status, epoch, generation, suite, prev, prev_ring, keyring }, wrap) => {
      if (!S || status !== 200 || epoch !== n || wrap?.epoch !== n - 1) return false;
      const row = { epoch, generation, suite, prev, prev_ring, bytes: Buffer.from(keyring, "base64url") };
      const { secret } = await E.openKeyring({ S, account: ctx.account, row, expect: state.epoch.keyring.hash });
      return opens(wrap, secret);
    };
    const original = await ring(s);
    ok(await opensPrevious(secrets.get(n), original, before[0].previous), "before deletion the current keyring opens the previous volume wrap");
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
    const kept = await call(s2, A, "GET", "/api/sync/v1/e2e/volume-key/" + V0.volume);
    ok(del.status === 202 && done && kept.status === 200 && kept.volume === V0.volume && JSON.stringify(kept.keys) === JSON.stringify(before), `deleting the synced data keeps the volume keys, unchanged (${del.status}, ${done}, ${kept.keys?.length})`);
    const key = kept.keys?.[0];
    const deviceWrap = await call(s2, A, "GET", "/api/sync/v1/e2e/wrapper?kind=device&id=" + nd.id);
    const got = deviceWrap.status === 200 ? await E.openWrapper({
      hpke, state, ctx, bytes: new TextEncoder().encode(deviceWrap.wrapper), me: { kind: "device", id: nd.id, recipient: nd.kem }, seen: () => false,
    }) : null;
    ok(got?.n === n && opens(key, got.S), `after re-enabling sync the device opens the current wrap to the original volume master key (wrapper ${deviceWrap.status})`);
    const retained = await ring(s2);
    ok(retained.status === 200 && retained.keyring === original.keyring, `after re-enabling sync the current keyring is unchanged byte for byte (${retained.status})`);
    ok(await opensPrevious(got?.S, retained, key?.previous), "the retained keyring opens the previous wrap to that same master key");

    // A cold store has to verify the chain for a signed PUT. The reset replaced genesis, so it needs the checkpoint.
    await acct.crash().catch(() => {});
    const chain = await call(s2, A, "GET", "/api/sync/v1/e2e/chain");
    ok(chain.status === 200 && chain.base === next.seq && chain.entries[0] === text(entry) && chain.head?.hash === state.head, "the retained chain starts at the reset and reaches the same head");
    const retryPut = () => put(nd, V0.volume, V0.keyId, n, current, { session: s2 });
    const verified = await retryPut();
    const replay = await seam(A);
    ok(verified.status === 200 && verified.stored === "same" && replay.replays === 1 && replay.e2e_checkpoint === 1,
      `after a restart the signed PUT verifies against the retained checkpoint (${verified.status} ${verified.stored ?? verified.error})`);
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
  const none = await call(sn, N, "PUT", "/api/sync/v1/e2e/volume-key/vol-n", { key_id: "k1", epoch: 0, wrapped: b64(WRAP(1)), commit: COMMIT("vol-n", "k1"), signer: lap.id, sig: b64(new Uint8Array(64)) });
  ok(none.status === 404 && none.error === "missing", `an account with no key chain can't store a volume key (${none.status})`);
  ok((await call(sn, N, "GET", "/api/sync/v1/e2e/volume-key/vol-n")).keys?.length === 0, "and reads none");
  // another account reads nothing of A's
  ok((await call(sn, N, "GET", "/api/sync/v1/e2e/volume-key/" + V0.volume)).keys?.length === 0, "another account reads none of this account's volume keys");
} finally {
  await mf.dispose();
}
console.log(failures ? `${failures} failed` : "every check passed");
process.exit(failures ? 1 : 0);
