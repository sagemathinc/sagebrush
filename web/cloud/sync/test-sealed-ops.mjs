// ci: web-sync.10 order=110
// Sealed ops on the sync server (design/e2e-encryption.md §4, §4.1; e2e PR 5b), in Miniflare with real Durable
// Objects (SQLite): an index op the server can't read, decided in its device's order, sealed under the key chain's
// current head and signed by a device current in that chain (both made here with the E2E core, as a device makes
// them), and counted only by the blob references it adds and releases.  Behind SYNC_E2E, DEV only.
//
//   node web/cloud/sync/test-sealed-ops.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrate } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed, verifyStrict } from "../../workspace/fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random, unb64 } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { sealedOpMessage } from "../../workspace/e2e/sealed-op.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
const J = JSON.stringify;
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what + (!cond && detail !== undefined ? "  " + J(detail)?.slice(0, 700) : ""));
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
const e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));
const text = (b) => new TextDecoder().decode(b);
const A = "5ea1ed00-0001-4e2e-8e2e-e2e2e2e2e201"; // the main account
const N = "5ea1ed00-0002-4e2e-8e2e-e2e2e2e2e202"; // no key chain yet
const R = "5ea1ed00-0003-4e2e-8e2e-e2e2e2e2e203"; // read-only
const P = "5ea1ed00-0004-4e2e-8e2e-e2e2e2e2e204"; // the sync generation: deleting the synced data, and after
const S = "5ea1ed00-0005-4e2e-8e2e-e2e2e2e2e205"; // what a device that pulls needs: the signed fields, acks, a refusal's end
const X = "5ea1ed00-0006-4e2e-8e2e-e2e2e2e2e206"; // an account whose log begins in the clear
const Y = "5ea1ed00-0007-4e2e-8e2e-e2e2e2e2e207"; // an account encrypted before its first grant
const WK = "5ea1ed00-0008-4e2e-8e2e-e2e2e2e2e208"; // its alarm, and what agents' old access left in it
const K = "5ea1ed00-0009-4e2e-8e2e-e2e2e2e2e209"; // releases keyed to the add they end
const L = "5ea1ed00-000a-4e2e-8e2e-e2e2e2e2e20a"; // an object made before the index's references
const F = "5ea1ed00-000b-4e2e-8e2e-e2e2e2e2e20b"; // a sealed op held across a release floor's rise
const FS = "5ea1ed00-0014-4e2e-8e2e-e2e2e2e2e214"; // a sealed op in flight when its session signs out (S07)
const G = "5ea1ed00-000c-4e2e-8e2e-e2e2e2e2e20c"; // a plaintext op raced against genesis
const D = "5ea1ed00-000d-4e2e-8e2e-e2e2e2e2e20d"; // an end-to-end account's notebooks and blobs: sealed only
const NB = "5ea1ed00-000e-4e2e-8e2e-e2e2e2e2e20e"; // a notebook in the clear, then genesis
const BH = "5ea1ed00-000f-4e2e-8e2e-e2e2e2e2e20f"; // a blob held at a bare SHA-256, then genesis
const BR = "5ea1ed00-0010-4e2e-8e2e-e2e2e2e2e210"; // an upload in progress at a bare SHA-256, then genesis
const BM = "5ea1ed00-0011-4e2e-8e2e-e2e2e2e2e211"; // a chunked file's manifest, then genesis
const RR = "5ea1ed00-0012-4e2e-8e2e-e2e2e2e2e212"; // a bare upload held past its first check while genesis lands
const MR = "5ea1ed00-0013-4e2e-8e2e-e2e2e2e2e213"; // a manifest held past its first check while genesis lands
const ND = "5ea1ed00-0016-4e2e-8e2e-e2e2e2e2e216"; // notebooks in the clear, some deleted, then genesis
const BV = "5ea1ed00-0017-4e2e-8e2e-e2e2e2e2e217"; // a chunked file being checked as genesis lands
const NC = "5ea1ed00-0018-4e2e-8e2e-e2e2e2e2e218"; // sync encrypted here, and no key chain yet
const BF = "5ea1ed00-0015-4e2e-8e2e-e2e2e2e2e215"; // an upload that ends after genesis
const FO = "5ea1ed00-0019-4e2e-8e2e-e2e2e2e2e219"; // each op names the one it follows
const OP = "5ea1ed00-001a-4e2e-8e2e-e2e2e2e2e21a"; // files in the clear, then sync encrypted here: read, and deleted when asked
const SO = "5ea1ed00-001b-4e2e-8e2e-e2e2e2e2e21b"; // encrypted, then the site's switch off and on
const SITE = "https://sagebrush.test";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_TEST_CLEAR_HISTORY: "on" };
// (every account's plan, from the test entry's plan seam: the test_plans table, written below)
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const objects = { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } };
const ratelimits = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } } });
const listed = [A, N, R, P, S, X, Y, WK, K, L, F, FS, G, D, NB, BH, BR, BM, RR, MR, BF, ND, BV, NC, FO, OP, SO].join(",");
const site = (e2e) => convertV4MiniflareOptions({
  workers: [
    { ...base, name: "on", bindings: { ...shareBindings, SYNC_ACCOUNTS: listed, ...(e2e ? { SYNC_E2E: "1" } : {}), SYNC_TIERED: "1", SYNC_TEST_PIN_MS: "1000", SYNC_TEST_RECHECK_MS: "1000", SYNC_TEST_LEASE_MS: "60000", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test" }, durableObjects: objects, routes: ["sagebrush.test/*", "files.test/*"], ratelimits: { ...ratelimits("4101"), SYNC_FILES_LIMIT: { namespace_id: "7774101", simple: { limit: 1_000_000, period: 60 } } } },
    { ...base, name: "off", bindings: { ...shareBindings, SYNC_ACCOUNTS: listed, SYNC_TEST_PIN_MS: "1000" }, durableObjects: objects, routes: ["off.test/*"], ratelimits: ratelimits("4102") },
  ],
});
const mf = new Miniflare(site(true));
const db = await mf.getD1Database("SHARE_DB", "on");
// (this repository's copy: sharing's migrations as every suite here applies them, both directories, test-harness.mjs)
await migrate(db);
await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
const setPlan = (a, l) => db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2) ON CONFLICT(account_id) DO UPDATE SET plan = ?2").bind(a, JSON.stringify(l)).run();
for (const a of listed.split(",")) await setPlan(a, plan);
const at = (origin, path, init = {}) => dispatch(mf, origin + path, { redirect: "manual", ...init });
async function signIn(id, origin = SITE) {
  const r = await at(origin, "/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
}
const hdr = (s, id, origin, extra = {}) => ({ cookie: s, origin, "x-sync-account": hashOf(id), ...extra });
const post = (s, id, path, body, origin = SITE, extra = {}) => at(origin, path, { method: "POST", headers: { ...hdr(s, id, origin, extra), "content-type": "application/json" }, body: JSON.stringify(body) });
/** a stored file's bytes, as a browser reads them: a signed address on the files' domain, or the refusal's status */
const readBlob = async (s, id, address) => {
  const r = await at(SITE, "/api/sync/v1/blob/" + address, { headers: hdr(s, id, SITE) });
  if (r.status !== 303) return r.status;
  const got = await dispatch(mf, r.headers.get("location"));
  return got.status === 200 ? Buffer.from(await got.arrayBuffer()).toString() : "files " + got.status;
};
const get = (s, id, path, origin = SITE, extra = {}) => at(origin, path, { headers: hdr(s, id, origin, extra) });
const answer = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });
async function enabled(id, origin = SITE, plain = true) {
  const s = await signIn(id, origin);
  const e = await at(origin, "/api/sync/v1/enable", { method: "POST", headers: { cookie: s, origin, "content-type": "application/json" }, body: "{}" });
  ok(e.status === 200, `enable ${id.slice(-2)} on ${origin}: ${e.status}`);
  // (taking changes in the clear, as an account did before sync was encrypted here: what most of these start from)
  if (plain) await seamAll(id, { plain: true });
  return s;
}
const objectOf = async (id) => {
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "on");
  return ns.get(ns.idFromName("acct:" + hashOf(id)));
};
const seamAll = async (id, v) => (await at(SITE, "/__test/e2e?account=" + id, { method: "POST", body: JSON.stringify(v) })).json();
// (the E2E tables' row counts only; seamAll also has the store's work counters)
const seam = async (id, v) => { const r = await seamAll(id, v); return r && Object.fromEntries(Object.entries(r).filter(([k]) => k.startsWith("e2e_"))); };
async function until(f, ms = 15_000) {
  for (const t = Date.now(); Date.now() - t < ms; ) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

// ---- a device's side, with the E2E core
const AUD = "https://dev.sagebrush.space";
function account(id) {
  const ctx = { aud: AUD, account: e2eIdOf(id) };
  const W = { ctx, state: null, secrets: new Map(), devices: [] };
  W.device = async (name) => {
    const did = newId();
    const sign = await keyFromSeed(random(32));
    const kem = await E.newKem();
    return { id: did, sign, kem, rec: { id: did, name, kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(did, sign) };
  };
  W.epoch = async (state) => {
    const n = state ? state.epoch.n + 1 : 0;
    const S = E.newEpochSecret();
    let keyring = null, ring = null;
    if (n > 0) {
      ring = await E.sealKeyring({ S, account: ctx.account, meta: { epoch: n, generation: W.nextGeneration ?? state.generation, suite: 1, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: W.secrets.get(n - 1) });
      keyring = { hash: ring.hash };
    }
    return { n, S, ring, epoch: { n, suite: 1, commit: await E.epochCommit(S, ctx.account, n), keyring } };
  };
  /** An append's body for `entry` after `state`, with wrappers of S to `who` made by `by` at the new head. */
  W.pack = async (state, entry, by, who, S, n, ring = null) => {
    const next = (await E.applyChainEntry(state, entry, ctx)).state;
    const wrappers = [];
    for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: by, recipient: r, n, S })));
    return { body: { entry: text(entry), keyring: ring ? b64(ring.bytes) : null, wrappers }, next };
  };
  W.genesis = async () => {
    const d = await W.device("laptop");
    const rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const ep = await W.epoch(null);
    const entry = await E.sealEntry(d.signer, E.nextBody(null, ctx, "genesis", { device: d.rec, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: ep.epoch }), d.sign, { recovery: rk.sign });
    const p = await W.pack(null, entry, d, [{ kind: "device", id: d.id }, { kind: "recovery", id: ctx.account }], ep.S, 0);
    W.secrets.set(0, ep.S);
    W.devices.push(d);
    W.rk = rk;
    return { ...p, d, ep };
  };
  W.add = async (state, by) => {
    const nd = await W.device("phone");
    const draft = E.nextBody(state, ctx, "add", { device: nd.rec, pop: null });
    const pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, nd.kem.publicRaw, pre);
    const mac = await E.respond(hpke, nd.kem, ch.enc, pre);
    await E.checkResponse(ch.secret, ch.enc, pre, mac);
    const entry = await E.sealEntry(by.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, by.sign, { device: nd.sign });
    const n = state.epoch.n;
    return { ...(await W.pack(state, entry, by, [{ kind: "device", id: nd.id }], W.secrets.get(n), n)), nd };
  };
  W.remove = async (state, by, gone) => {
    const ep = await W.epoch(state);
    const entry = await E.sealEntry(by.signer, E.nextBody(state, ctx, "remove", { remove: gone.id, epoch: ep.epoch }), by.sign);
    const left = W.devices.filter((d) => d.id !== gone.id);
    const p = await W.pack(state, entry, by, [...left.map((d) => ({ kind: "device", id: d.id })), { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring);
    return { ...p, ep, left };
  };
  W.recover = async (state) => {
    const nd = await W.device("new laptop");
    const rk2 = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const ep = await W.epoch(state);
    const body = E.nextBody(state, ctx, "recover", { device: nd.rec, recovery: { sign: b64(rk2.sign.raw), kem: b64(rk2.kem.publicRaw) }, epoch: ep.epoch });
    const entry = await E.sealEntry(E.recoverySigner(ctx.account, W.rk.sign), body, W.rk.sign, { device: nd.sign, recovery: rk2.sign });
    const next = (await E.applyChainEntry(state, entry, ctx)).state;
    const who = [...[...next.devices.values()].filter((d) => d.removed === null).map((d) => ({ kind: "device", id: d.id })), { kind: "recovery", id: ctx.account }];
    const wrappers = [];
    for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: nd, recipient: r, n: ep.n, S: ep.S })));
    return { body: { entry: text(entry), keyring: b64(ep.ring.bytes), wrappers }, next, nd, rk2, ep };
  };
  /** The person's reset: under the current recovery key, a new device and recovery key, a fresh generation, the next
   * epoch; wrappers to the new device and the new recovery key, made by the new device. */
  W.reset = async (state, opts = {}) => {
    const nd = await W.device("recovered");
    const rk2 = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const generation = newId();
    W.nextGeneration = generation;
    const ep = await W.epoch(state);
    W.nextGeneration = null;
    const body = E.nextBody(state, ctx, "reset", { generation, device: nd.rec, recovery: { sign: b64(rk2.sign.raw), kem: b64(rk2.kem.publicRaw) }, epoch: ep.epoch, min_suite: 1, ...(opts.body ?? {}) });
    const key = opts.signWith ?? W.rk.sign;
    const signer = opts.signer ?? E.recoverySigner(ctx.account, key);
    const entry = await E.sealEntry(signer, body, key, { device: nd.sign, recovery: rk2.sign });
    let next = null;
    try { next = (await E.applyChainEntry(state, entry, ctx)).state; } catch { /* (refused ones are posted anyway) */ }
    const wrappers = [];
    if (next) for (const r of [{ kind: "device", id: nd.id }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: nd, recipient: r, n: ep.n, S: ep.S })));
    return { body: { entry: text(entry), keyring: b64(ep.ring.bytes), wrappers }, next, nd, rk2, ep, generation };
  };
  return W;
}

// ---- the account socket, as test-sync.mjs speaks it
async function socket(session, origin = SITE) {
  const r = await at(origin, "/api/sync/v1/account", { headers: { cookie: session, origin, upgrade: "websocket" } });
  if (r.status !== 101) return { status: r.status };
  const ws = r.webSocket;
  ws.accept();
  const queue = [], waiting = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    const w = waiting.findIndex((x) => x.match(m));
    if (w >= 0) waiting.splice(w, 1)[0].resolve(m);
    else queue.push(m);
  });
  let req = 0;
  const s = {
    status: 101, ws,
    send: (m) => ws.send(JSON.stringify(m)),
    next(match = () => true) {
      const i = queue.findIndex(match);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve) => {
        const w = { match, resolve };
        waiting.push(w);
        setTimeout(() => { const j = waiting.indexOf(w); if (j >= 0) waiting.splice(j, 1), resolve(null); }, 5000);
      });
    },
    async ask(m) { const n = ++req; s.send({ ...m, req: n }); const a = await s.next((x) => x.req === n); if (m.t === "sops") answered(m.ops, a); return a; },
  };
  return s;
}
async function hello(s, device) {
  s.send({ t: "hello", v: 3, device, name: "test", index_after: 0 });
  const w = await s.next((m) => m.t === "welcome" || m.t === "error");
  await s.next((m) => m.t === "index");
  return w;
}
/** A document's own connection, by a ticket: its status, and when it ends. */
async function docSocket(session, doc, ticket) {
  const r = await at(SITE, `/api/sync/v1/doc/${hashOf(NB)}/${doc}?ticket=${ticket}`, { headers: { cookie: session, origin: SITE, upgrade: "websocket" } });
  if (r.status !== 101) return { status: r.status };
  const ws = r.webSocket, closed = new Promise((done) => ws.addEventListener("close", (e) => done({ code: e.code })));
  ws.accept();
  return { status: 101, ws, closed, doc };
}
/** A batch's patches with one patch of a sealed slice's form (or `body`), and its fence generations. */
const sealedPatch = (client, cseq = 1, body = Buffer.concat([Buffer.from([1, 0, 0, 0, 32]), Buffer.from("a".repeat(32)), Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), randomBytes(68)])) =>
  ({ patches: [{ cseq, id: pidOf(client, cseq), parents: [], size: body.length }], body: body.toString("base64"), fgen: { [client]: 0 } });
const pidOf = (client, cseq) => cseq.toString(36).padStart(11, "0") + "_" + client;
/** What a client can ask of a document it has: every message that names one. */
const everyPath = (doc, seq) => {
  const { fgen, ...root } = sealedPatch("clientE001", 2), { fgen: _, ...plain } = sealedPatch("clientE001", 2, Buffer.from('{"patch":"plain"}'));
  return Object.entries({
    "a push in the clear": { t: "batch", doc, epoch: 1, kind: "notebook", ...plain, fgen }, "a clear in the clear": { t: "clear", doc, expect_head: { epoch: 1, seq }, root: plain, fgen },
    "a pull": { t: "pull", doc, epoch: 1, after: 0 }, "a ticket": { t: "ticket", doc }, "a claim": { t: "doc_claim", doc, epoch: 1, client: "clientE002" },
    "a fence": { t: "doc_fence", doc, epoch: 1, clients: [{ client: "clientE001", target: 1 }] }, "a push": { t: "batch", doc, epoch: 1, kind: "notebook", ...root, fgen }, "a clear": { t: "clear", doc, expect_head: { epoch: 1, seq }, root, fgen },
    "a snapshot": { t: "snapshot", doc, at_seq: 1, sha256: "a".repeat(64), bytes: 10 }, "a checkpoint": { t: "snapshot", doc, at_seq: 1, sha256: "a".repeat(64), bytes: 10, cut_patch: pidOf("clientE001", 1), chain: "a".repeat(64) },
  });
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
/** A blob's keyed address, as an end-to-end device names it (e2e PR 3b): every account this test seals is one. */
const kaddr = (b) => "a1:" + sha(b);
const putBlob = (s, bytes, address = kaddr(bytes)) => at(SITE, `/api/sync/v1/blob/${address}`, { method: "PUT", headers: { cookie: s, origin: SITE, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes) }, body: bytes });
/** A sealed op as a device makes it: an envelope (random bytes: the server never reads it), signed by E2E device `d`
 * of `W` under chain state `st` (and its generation, unless `extra.chainGen` says another), for sync device `sdev` at
 * `dseq`, in sync generation `extra.gen` (1 unless said). */
const places = new Map(), byEnv = new Map(); // (each device's dseqs: the envelope made last for it, and how it was decided)
const after = (dev, dseq) => { for (let k = dseq - 1; k > 0; k--) { const p = dev.get(k); if (p && !p.refused) return p.hash; } return ""; };
function answered(ops, a) {
  for (const [i, o] of (Array.isArray(a?.ops) ? a.ops : []).entries()) {
    const p = byEnv.get(ops[i]?.env);
    if (p && o.dseq === ops[i].dseq && !o.undecided) p.dev.set(o.dseq, o.code ? { refused: true } : { hash: o.env_sha256 });
  }
}
async function signed(W, d, st, sdev, dseq, extra = {}) {
  const env = random(48), adds = extra.adds ?? [], releases = extra.releases ?? [], chainGen = extra.chainGen ?? st.generation;
  const at = W.ctx.account + "|" + sdev, dev = places.get(at) ?? places.set(at, new Map()).get(at);
  const follows = { after: extra.after ?? after(dev, dseq) };
  const msg = await sealedOpMessage({ account: W.ctx.account, syncGeneration: extra.gen ?? 1, chainGeneration: chainGen, head: st.head, device: sdev, dseq, env, adds, releases, signer: d.id, ...follows });
  const op = { dseq, head: st.head, chain_gen: chainGen, env: Buffer.from(env).toString("base64"), adds, releases, signer: d.id, sig: b64(await d.sign.sign(msg)), ...follows };
  byEnv.set(op.env, { dev });
  dev.set(dseq, { hash: envHash(op.env) });
  return op;
}
/** An envelope's hash as an ack names it: SHA-256, unpadded base64url (worked out here independently of the server). */
const envHash = (envB64) => createHash("sha256").update(Buffer.from(envB64, "base64")).digest("base64url");
const noSig = (op) => ({ ...op, sig: "A".repeat(86) });

await section("what a device signs: a fixed vector, written out by hand", async () => {
  // (independent of the encoder: the domain and the canonical body are literal text here, keys in order, and the
  // envelope's hash and the whole message's hash are pinned; only sealedOpMessage itself is under test)
  const op = { account: "acct-fixture", syncGeneration: 3, chainGeneration: "gen-fixture", head: "A".repeat(43), device: "sync-device-fixture", dseq: 7, env: new Uint8Array([1, 2, 3]), adds: ["a".repeat(64)], releases: [{ address: "b".repeat(64), add: 5 }], signer: "a".repeat(26), after: "C".repeat(43) };
  const body = '{"account":"acct-fixture","adds":["' + "a".repeat(64) + '"],"after":"' + "C".repeat(43) + '","chain_generation":"gen-fixture","device":"sync-device-fixture","dseq":7,"env":"A5BYxvLAy0ksUzsKTRTvd8wPeKvMztUofYShogEc-4E","head":"' + "A".repeat(43) + '","releases":[{"add":5,"address":"' + "b".repeat(64) + '"}],"signer":"' + "a".repeat(26) + '","sync_generation":3}';
  const want = Buffer.from("sagebrush.e2e.sealed-op.v2\n" + body, "utf8");
  const got = Buffer.from(await sealedOpMessage(op));
  ok(got.equals(want), "the signed bytes are exactly the domain, a newline and the canonical body: " + got.toString("utf8").slice(0, 120));
  ok(createHash("sha256").update(got).digest("hex") === "f4cafdafc222a3ac4a3185ba065922a9b78cbdf53de5ce017fd0e2a818cd995c", "and their SHA-256 is the pinned one");
  ok(Buffer.from(await sealedOpMessage({ ...op, after: "" })).equals(Buffer.from("sagebrush.e2e.sealed-op.v2\n" + body.replace("C".repeat(43), ""), "utf8")), "a device's first: it follows none, and says so");
  const { after: _, ...none } = op;
  ok(await sealedOpMessage(none).then(() => false, (e) => e instanceof TypeError), "one that names none has no signed form");
});

await section("no key chain: sealed ops are refused for the whole message", async () => {
  const s = await enabled(N);
  const ws = await socket(s);
  const w = await hello(ws, "sealed-dev-n001");
  const op = { dseq: w.next_dseq, head: "A".repeat(43), env: "AAAA", signer: "a".repeat(26), sig: "A".repeat(86) };
  const a = await ws.ask({ t: "sops", ops: [op] });
  ok(a?.code === "conflict" && a.detail?.reason === "no_chain", "before the chain's genesis: conflict, no_chain: " + JSON.stringify(a));
  const again = await ws.ask({ t: "sops", ops: [op] });
  ok(again?.code === "conflict", "and no dseq was spent (the same one is refused the same way)");
  ws.ws.close();
});

await section("sealed ops: signed by a current device, under the current head", async () => {
  const s = await enabled(A);
  const W = account(A);
  const g = await W.genesis();
  ok((await post(s, A, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const d = g.d;
  let st = g.next;
  const ws = await socket(s);
  const dev = "sealed-dev-a001";
  const w = await hello(ws, dev);
  let n = w.next_dseq;
  const acct = await objectOf(A);
  const logRows = async () => (await ws.ask({ t: "pull_index", after: 0 }))?.ops?.length ?? -1;

  const one = await signed(W, d, st, dev, n), two = await signed(W, d, st, dev, n + 1);
  const a = await ws.ask({ t: "sops", ops: [one, two] });
  ok(a?.t === "ack" && a.ops?.length === 2 && a.ops.every((o) => Number.isInteger(o.seq)), "two signed ops under the current head: accepted: " + JSON.stringify(a));
  const resend = await ws.ask({ t: "sops", ops: [one] });
  ok(resend?.ops?.[0]?.seq === a.ops[0].seq, "a resend is answered with its seq, once");
  const ix = await ws.ask({ t: "pull_index", after: 0 });
  const mine = ix?.ops?.filter((o) => o.device === dev);
  ok(mine?.length === 2 && mine[0].env === one.env && mine[0].head === st.head && JSON.stringify(mine[0].adds) === "[]" && mine[0].op === undefined && mine[0].path === undefined,
    "the log serves each as it came: its envelope, head and references, and nothing the server can read: " + JSON.stringify(mine?.[0]));
  n += 2;

  // (signatures: refused for the whole message, spending no dseq and changing nothing)
  const before = await logRows();
  const good = await signed(W, d, st, dev, n);
  const forged = async (op, what) => {
    const r = await ws.ask({ t: "sops", ops: [op] });
    ok(r?.code === "forbidden" && (await logRows()) === before, `${what}: forbidden, nothing stored: ` + JSON.stringify(r));
  };
  await forged(noSig(good), "a signature that isn't one");
  await forged({ ...good, signer: newId() }, "a signer that isn't a device of the chain");
  await forged({ ...good, env: Buffer.from(random(48)).toString("base64") }, "another envelope under the signature");
  await forged({ ...good, adds: ["0".repeat(64)] }, "references added that weren't signed");
  await forged({ ...good, releases: [{ address: "0".repeat(64), add: 1 }] }, "references released that weren't signed");
  await forged(await (async () => { const o = await signed(W, d, st, dev, n + 5); return { ...o, dseq: n }; })(), "a signature made for another dseq");
  await forged(await signed(W, d, st, "sealed-dev-other1", n), "a signature made for another sync device");
  const second = await ws.ask({ t: "sops", ops: [good, noSig(await signed(W, d, st, dev, n + 1))] });
  ok(second?.code === "forbidden" && second.detail?.dseq === n + 1 && (await logRows()) === before, "a signed op, then a forged one: the whole message forbidden, naming the forged dseq; nothing stored: " + JSON.stringify(second));
  const ok1 = await ws.ask({ t: "sops", ops: [good] });
  ok(Number.isInteger(ok1?.ops?.[0]?.seq), "the untampered op, the same dseq: accepted (none was spent)");
  n += 1;

  // (the mixed message: a current-head op followed by a stale-head one is refused whole)
  const ad = await W.add(st, d);
  ok((await post(s, A, "/api/sync/v1/e2e/chain", ad.body)).status === 201, "(a device added: the head moves)");
  const old = st;
  st = ad.next;
  const rowsMixed = await logRows();
  const mixed = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n), await signed(W, d, old, dev, n + 1)] });
  ok(mixed?.code === "conflict" && mixed.detail?.reason === "stale_head" && (await logRows()) === rowsMixed, "[current head, stale head]: the whole message refused, stale_head, nothing stored: " + JSON.stringify(mixed));
  const staleAlone = await ws.ask({ t: "sops", ops: [await signed(W, d, old, dev, n)] });
  ok(staleAlone?.code === "conflict" && staleAlone.detail?.reason === "stale_head" && staleAlone.detail.head?.hash === st.head && staleAlone.detail.next_dseq === n, "an op under the old head: stale_head, naming the current one, and up to where this device's ops are decided");
  const lostAck = await ws.ask({ t: "sops", ops: [{ ...good, sig: "" }, await signed(W, d, old, dev, n)] });
  ok(lostAck?.detail?.reason === "stale_head" && lostAck.detail.next_dseq === n && (await logRows()) === rowsMixed, "an accepted op sent again with one under the old head: stale_head, only the new one to be sealed again: " + JSON.stringify(lostAck));
  // (and the head moved while a message's checks ran: refused at its commit, the same way)
  await seam(A, { sealedHold: 1500 });
  const heldOp = ws.ask({ t: "sops", ops: [good, await signed(W, d, st, dev, n)] });
  await new Promise((r) => setTimeout(r, 300));
  const ad2 = await W.add(st, d);
  ok((await post(s, A, "/api/sync/v1/e2e/chain", ad2.body)).status === 201, "(another device added meanwhile)");
  const atCommit = await heldOp;
  await seam(A, { sealedHold: 0 });
  st = ad2.next;
  W.devices.push(ad2.nd);
  ok(atCommit?.code === "conflict" && /moved/.test(atCommit.detail?.message ?? "") && atCommit.detail.reason === "stale_head" && atCommit.detail.head?.hash === st.head && atCommit.detail.next_dseq === n && (await logRows()) === rowsMixed,
    "the head moved during the checks: refused at the commit, stale_head, from the same dseq on, nothing stored: " + JSON.stringify(atCommit));
  const reused = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n)] });
  ok(Number.isInteger(reused?.ops?.[0]?.seq), "re-sealed under the current head, the same dseq: accepted");
  n += 1;

  // (another current device may release a reference the first one added)
  const blob = Buffer.from("sealed ops' blob");
  ok((await putBlob(s, blob)).status === 201, "(a blob held)");
  const refs = async () => (await acct.inspect({ sha256: kaddr(blob) }))?.refs;
  const r1 = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n, { adds: [kaddr(blob)] })] });
  ok(Number.isInteger(r1?.ops?.[0]?.seq) && (await refs()) === 1, "an op adding a held blob: accepted, one reference");
  const missing = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n + 1, { adds: ["e".repeat(64)] })] });
  ok(missing?.ops?.[0]?.code === "missing", "an op adding a blob not held: refused, missing");
  const phone = ad.nd;
  const r2 = await ws.ask({ t: "sops", ops: [await signed(W, phone, st, dev, n + 2, { releases: [{ address: kaddr(blob), add: r1.ops[0].seq }] })] });
  ok(Number.isInteger(r2?.ops?.[0]?.seq) && (await refs()) === 1, "another current device releases it: accepted, and the blob still held (held until the account is purged)");
  const r3 = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n + 3, { releases: [{ address: kaddr(blob), add: r1.ops[0].seq }] })] });
  ok(r3?.ops?.[0]?.code === "invalid" && (await refs()) === 1, "releasing it again, its add already ended: refused, and nothing changes");
  n += 4;

  // (e2e PR 3b-1: a versioned keyed address, "a1:" and 64 hex, as an end-to-end device sends it: added and released
  // like any address; another version or a malformed one is no address, refused)
  const kb = Buffer.from("sealed ops' keyed blob"), ka = "a1:" + sha(Buffer.from("sealed ops' keyed address"));
  ok((await putBlob(s, kb, ka)).status === 201, "(a blob held at an a1: address)");
  const krefs = async () => (await acct.inspect({ sha256: ka }))?.refs;
  const k1 = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n, { adds: [ka] })] });
  ok(Number.isInteger(k1?.ops?.[0]?.seq) && (await krefs()) === 1, "an op adding a blob at an a1: address: accepted, one reference");
  const k2 = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n + 1, { releases: [{ address: ka, add: k1.ops[0].seq }] })] });
  ok(Number.isInteger(k2?.ops?.[0]?.seq), "…and its release: accepted");
  const kBad = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n + 2, { adds: ["a2:" + ka.slice(3)] })] });
  ok(kBad?.ops?.[0]?.code === "invalid", "an op adding \"a2:\" and 64 hex (no version this server knows): refused, invalid");
  const kBadRel = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n + 3, { releases: [{ address: "a1:" + ka.slice(4), add: k1.ops[0].seq }] })] });
  ok(kBadRel?.ops?.[0]?.code === "invalid", "a release of \"a1:\" and 63 hex: refused, invalid");
  n += 4;

  // (a removed device: the head is public, so it can seal under the new one, but its signature no longer counts)
  const rm = await W.remove(st, d, phone);
  ok((await post(s, A, "/api/sync/v1/e2e/chain", rm.body)).status === 201, "(the phone removed: the head moves again)");
  st = rm.next;
  const rowsRm = await logRows();
  const gone = await ws.ask({ t: "sops", ops: [await signed(W, phone, st, dev, n)] });
  ok(gone?.code === "forbidden" && (await logRows()) === rowsRm, "the removed device, signing under the new head: forbidden, nothing stored: " + JSON.stringify(gone));
  const prior = await ws.ask({ t: "sops", ops: [await signed(W, d, old, dev, n)] });
  ok(prior?.code === "conflict" && prior.detail?.reason === "stale_head", "an op sealed before the removal: refused, stale_head");

  // (form: each refused, its dseq spent as a refusal (one per message: a refusal ends its message), the next decided)
  const h = st.head, cg = st.generation;
  const malformed = [
    { head: h, chain_gen: cg, env: "", adds: [], releases: [], signer: d.id, sig: "A".repeat(86) },
    { head: h, chain_gen: cg, env: Buffer.alloc((64 << 10) + 1).toString("base64"), signer: d.id, sig: "A".repeat(86) },
    { head: h, chain_gen: cg, env: "AAAA", adds: ["0".repeat(64), "0".repeat(64)], signer: d.id, sig: "A".repeat(86) },
    { head: "not a head", chain_gen: cg, env: "AAAA", signer: d.id, sig: "A".repeat(86) },
    { head: h, chain_gen: cg, env: "AAAA", path: "/plain.txt", signer: d.id, sig: "A".repeat(86) },
    { head: h, chain_gen: cg, env: "AAAA", adds: Array.from({ length: 65 }, (_, i) => i.toString(16).padStart(64, "0")), signer: d.id, sig: "A".repeat(86) },
    { head: h, chain_gen: cg, env: "AAAA" },
    { head: h, env: "AAAA", signer: d.id, sig: "A".repeat(86) },
    { head: h, chain_gen: "not a generation", env: "AAAA", signer: d.id, sig: "A".repeat(86) },
  ];
  const codes = [];
  for (const [i, m] of malformed.entries()) codes.push((await ws.ask({ t: "sops", ops: [{ dseq: n + i, after: "", ...m }] }))?.ops?.[0]?.code ?? "ok");
  codes.push((await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n + malformed.length, { after: after(places.get(W.ctx.account + "|" + dev), n) })] }))?.ops?.[0]?.seq !== undefined ? "ok" : "refused");
  ok(JSON.stringify(codes) === JSON.stringify(["invalid", "limit", "invalid", "invalid", "invalid", "limit", "invalid", "invalid", "invalid", "ok"]),
    "an empty envelope, one over 64 KiB, an address twice, a malformed head, a plaintext field, 65 references, no signer, no chain generation, a malformed one: each refused; the next accepted: " + JSON.stringify(codes));
  n += malformed.length + 1;

  // (the log's cap counts new ops only: a lost ack's retry at a full log is still answered with its seq)
  const kept = (await ws.ask({ t: "pull_index", after: 0 }))?.ops?.filter((o) => o.env !== undefined).length;
  await seam(A, { sealedCap: kept + 1 });
  const fill = await signed(W, d, st, dev, n);
  const filled = await ws.ask({ t: "sops", ops: [fill] });
  ok(Number.isInteger(filled?.ops?.[0]?.seq), "(the last place in the log taken)");
  const retry = await ws.ask({ t: "sops", ops: [fill] });
  ok(retry?.ops?.[0]?.seq === filled.ops[0].seq, "at exactly the cap, the lost ack's retry: its seq, not limit: " + JSON.stringify(retry));
  const over = await signed(W, d, st, dev, n + 1);
  const full = await ws.ask({ t: "sops", ops: [fill, over] });
  ok(full?.code === "limit" && full.detail?.limit === "sealed_log", "a retry with one new op past the cap: refused whole, limit sealed_log: " + JSON.stringify(full));
  await seam(A, { sealedCap: kept + 2 });
  const mixedRetry = await ws.ask({ t: "sops", ops: [fill, over] });
  ok(mixedRetry?.ops?.[0]?.seq === filled.ops[0].seq && Number.isInteger(mixedRetry?.ops?.[1]?.seq), "with room for the new one: the old one answered with its seq, the new one accepted, the same dseq");
  // (one new dseq named twice at the last free place: one row, so accepted, the second answered as its resend; the cap
  // counts distinct new dseqs, not envelopes)
  const kept2 = (await ws.ask({ t: "pull_index", after: 0 }))?.ops?.filter((o) => o.env !== undefined).length;
  await seam(A, { sealedCap: kept2 + 1 });
  const d1 = await signed(W, d, st, dev, n + 2), d2 = await signed(W, d, st, dev, n + 2);
  const dup = await ws.ask({ t: "sops", ops: [d1, d2] });
  ok(dup?.ops?.length === 2 && Number.isInteger(dup.ops[0].seq) && dup.ops[1].seq === dup.ops[0].seq, "one new dseq twice with one place left in the log: accepted once, the second answered as its resend, not limit: " + JSON.stringify(dup));
  await seam(A, { sealedCap: 1_000_000 });
  n += 3;

  // (an account with a key chain is encrypted (e2e PR 5d): its log takes no plaintext op (an index log is plaintext or
  // sealed, never both): refused for the whole message, nothing applied, this device's next dseq unchanged)
  const rows0 = await logRows();
  const plain = await ws.ask({ t: "ops", ops: [{ dseq: n, t: Date.now(), by: "person", op: "mkdir", path: "/after-sealed", kind: "folder", fid: "00000000000005b1" }] });
  ok(plain?.t === "error" && plain.code === "conflict" && plain.detail?.reason === "sealed_account" && (await logRows()) === rows0, "a plaintext op after the sealed ones: refused (conflict, sealed_account), nothing applied: " + J(plain));
  const still = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n)] });
  ok(Number.isInteger(still?.ops?.[0]?.seq), "…and the same dseq goes on as a sealed op: accepted");
  n += 1;
  ws.ws.close();
});

/** An index add accepted in another account (S): its blob and seq, for a release that names it from K. */
let otherAdd = null;

await section("what a device that pulls needs: every signed value served, the envelope's hash in each ack, and a refusal ending its message", async () => {
  const s = await enabled(S);
  const W = account(S);
  const g = await W.genesis();
  ok((await post(s, S, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const d = g.d, st = g.next;
  const ws = await socket(s);
  const dev = "sealed-dev-s001";
  let n = (await hello(ws, dev)).next_dseq;
  const acct = await objectOf(S);
  const logOf = async () => (await ws.ask({ t: "pull_index", after: 0 }))?.ops ?? [];

  // (the ack names the hash of the envelope the log holds, the first time and on a resend)
  const one = await signed(W, d, st, dev, n);
  const a = await ws.ask({ t: "sops", ops: [one] });
  ok(a?.ops?.[0]?.env_sha256 === envHash(one.env) && /^[A-Za-z0-9_-]{43}$/.test(a.ops[0].env_sha256), "an accepted op's ack: its seq and its envelope's SHA-256 (unpadded base64url, 43 characters): " + JSON.stringify(a?.ops?.[0]));
  const again = await ws.ask({ t: "sops", ops: [one] });
  ok(again?.ops?.[0]?.seq === a.ops[0].seq && again.ops[0].env_sha256 === envHash(one.env), "a resend (a lost ack): the same seq and the same hash");
  const other = { ...(await signed(W, d, st, dev, n)) };
  const resealed = await ws.ask({ t: "sops", ops: [other] });
  ok(resealed?.ops?.[0]?.seq === a.ops[0].seq && resealed.ops[0].env_sha256 === envHash(one.env) && envHash(other.env) !== envHash(one.env),
    "the same dseq sealed again with other bytes: answered with the log's seq and the hash of the bytes the log holds, not the new ones");
  n += 1;
  // (one message naming one new dseq twice, with two validly signed envelopes: the first is decided; the second is
  // answered as its resend, with the hash of the bytes the log holds; the row, every answer and a later resend agree)
  const x = await signed(W, d, st, dev, n), y = await signed(W, d, st, dev, n);
  const twice = await ws.ask({ t: "sops", ops: [x, y] });
  ok(twice?.ops?.length === 2 && twice.ops[0].seq === twice.ops[1].seq && twice.ops.every((o) => o.env_sha256 === envHash(x.env)),
    "one message, one new dseq twice: both answered with its seq and the first envelope's hash: " + JSON.stringify(twice?.ops));
  const xRow = (await logOf()).find((o) => o.device === dev && o.dseq === n);
  ok(xRow?.env === x.env && xRow.sig === x.sig, "…the log holds the first envelope and its signature");
  const yLater = await ws.ask({ t: "sops", ops: [y] });
  ok(yLater?.ops?.[0]?.seq === twice.ops[0].seq && yLater.ops[0].env_sha256 === envHash(x.env), "…and the second sent again later: the same seq and the first envelope's hash");
  n += 1;

  // (every signed value is served as it was signed: the signed bytes rebuilt from the served row verify, and no field can change alone)
  const row = (await logOf()).find((o) => o.device === dev && o.dseq === one.dseq);
  const rebuild = (r) => sealedOpMessage({ account: W.ctx.account, syncGeneration: 1, chainGeneration: r.chain_gen, head: r.head, device: r.device, dseq: r.dseq,
    env: new Uint8Array(Buffer.from(r.env, "base64")), adds: r.adds ?? [], releases: r.releases ?? [], signer: r.signer, after: r.after });
  const verifies = async (r) => verifyStrict(d.sign.raw, await rebuild(r), unb64(r.sig, 64));
  const signedBytes = await sealedOpMessage({ account: W.ctx.account, syncGeneration: 1, chainGeneration: one.chain_gen, head: one.head, device: dev, dseq: one.dseq,
    env: new Uint8Array(Buffer.from(one.env, "base64")), adds: one.adds, releases: one.releases, signer: one.signer, after: one.after });
  ok(row && row.after === one.after && Buffer.from(await rebuild(row)).equals(Buffer.from(signedBytes)) && row.signer === d.id && row.sig === one.sig && row.chain_gen === st.generation && (await verifies(row)),
    "the served row rebuilds the signed bytes exactly, and its signature verifies: " + JSON.stringify(row && { signer: row.signer, chain_gen: row.chain_gen, head: row.head }));
  const tampered = {
    device: "sealed-dev-s002", dseq: row.dseq + 1, head: "B".repeat(43), chain_gen: newId(), env: Buffer.from(random(48)).toString("base64"),
    adds: ["0".repeat(64)], releases: [{ address: "1".repeat(64), add: 1 }], signer: newId(), sig: b64(random(64)), after: b64(random(32)),
  };
  const held = {};
  for (const [k, v] of Object.entries(tampered)) held[k] = await verifies({ ...row, [k]: v });
  ok(Object.values(held).every((x) => x === false) && Object.keys(held).length === 10, "each served signed value changed alone (device, dseq, head, chain generation, envelope, adds, releases, signer, signature, the envelope it follows): the signature fails: " + JSON.stringify(held));

  // (a chain generation that isn't the chain's current one: the whole message, as a stale head)
  const rows0 = (await logOf()).length;
  const wrongGen = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n, { chainGen: newId() })] });
  ok(wrongGen?.code === "conflict" && wrongGen.detail?.reason === "stale_head" && (await logOf()).length === rows0, "an op naming another chain generation: refused whole, stale_head, nothing stored: " + JSON.stringify(wrongGen));

  // (the first refusal ends the message: the ops after it decide nothing, and are new when they come again)
  const blob = Buffer.from("sealed ops' undecided blob");
  ok((await putBlob(s, blob)).status === 201, "(a blob held)");
  const refs = async () => (await acct.inspect({ sha256: kaddr(blob) }))?.refs;
  const first = await signed(W, d, st, dev, n), bad = await signed(W, d, st, dev, n + 1, { adds: ["e".repeat(64)] });
  const later = await signed(W, d, st, dev, n + 2, { adds: [kaddr(blob)] }), last = await signed(W, d, st, dev, n + 3);
  const rows1 = (await logOf()).length;
  const mid = await ws.ask({ t: "sops", ops: [first, bad, later, last] });
  const shape = mid?.ops?.map((o) => (o.seq !== undefined ? "seq" : o.code ?? (o.undecided === true ? "undecided" : "?")));
  ok(JSON.stringify(shape) === JSON.stringify(["seq", "missing", "undecided", "undecided"]), "[accepted, refused, two more]: the two after the refusal are undecided: " + JSON.stringify(mid?.ops));
  ok((await logOf()).length === rows1 + 1 && (await refs()) === 0, "…only the first is in the log, and the undecided one's reference wasn't counted");
  const w2 = await hello(await socket(s), "sealed-dev-s001");
  ok(w2?.next_dseq === n + 2, "…the next dseq is the first undecided one: the refused one was spent, the undecided ones weren't (" + w2?.next_dseq + ")");
  // (the answer lost, and the same message sent again: what comes after the refused one was sealed as following it)
  const whole = await ws.ask({ t: "sops", ops: [first, bad, later, last] });
  ok(J(whole?.ops) === J(mid?.ops) && (await logOf()).length === rows1 + 1 && (await refs()) === 0, "the same message again: the same answer, and nothing after the refused one is taken: " + J(whole?.ops));
  const w3 = await hello(await socket(s), "sealed-dev-s001");
  ok(w3?.next_dseq === n + 2, "…and no dseq was spent (" + w3?.next_dseq + ")");
  const alone = await ws.ask({ t: "sops", ops: [later, last] });
  ok(alone?.ops?.length === 2 && alone.ops.every((o) => o.undecided === true) && (await logOf()).length === rows1 + 1, "the two alone, still naming the refused one: undecided: " + J(alone?.ops));
  const again1 = await signed(W, d, st, dev, n + 2, { adds: [kaddr(blob)] }), again2 = await signed(W, d, st, dev, n + 3);
  const resent = await ws.ask({ t: "sops", ops: [again1, again2] });
  ok(resent?.ops?.every((o) => Number.isInteger(o.seq) && o.env_sha256 !== undefined) && (await refs()) === 1, "sealed again after the accepted one: decided as new, accepted, the reference counted: " + JSON.stringify(resent?.ops));
  otherAdd = { blob, seq: resent.ops[0].seq };
  const refusedAgain = await ws.ask({ t: "sops", ops: [bad] });
  ok(refusedAgain?.ops?.[0]?.code === "missing" && refusedAgain.ops[0].undecided === undefined, "the refused one sent again: its refusal, kept");
  // (a refused one with accepted ones since, sent again before a new one: the new one follows those, so it is decided)
  const past = await ws.ask({ t: "sops", ops: [bad, again1, again2, await signed(W, d, st, dev, n + 4)] });
  ok(past?.ops?.[0]?.code === "missing" && past.ops.length === 4 && past.ops.slice(1).every((o) => Number.isInteger(o.seq)), "an old refusal, two accepted since and a new one: the new one is taken: " + J(past?.ops));
  ws.ws.close();
});

await section("each op names the envelope it follows: this device's newest accepted one, or it isn't decided", async () => {
  const s = await enabled(FO), W = account(FO), g = await W.genesis(), d = g.d, st = g.next, dev = "sealed-dev-f001";
  ok((await post(s, FO, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const ws = await socket(s);
  await hello(ws, dev);
  const rows = async () => (await ws.ask({ t: "pull_index", after: 0 }))?.ops ?? [], next = async (x = dev) => { const w = await socket(s), r = await hello(w, x); w.ws.close(); return r.next_dseq; };
  const send = async (...ops) => (await ws.ask({ t: "sops", ops }))?.ops?.map((o) => (Number.isInteger(o.seq) ? "seq" : o.code ?? (o.undecided === true ? "undecided" : "?"))).join();
  const other = "Z".repeat(43);
  ok((await send(await signed(W, d, st, dev, 1, { after: other }), await signed(W, d, st, dev, 2))) === "undecided,undecided" && (await rows()).length === 0 && (await next()) === 1, "a device's first op that names one before it: undecided, with what comes after it; nothing stored, no dseq spent");
  const one = await signed(W, d, st, dev, 1), two = await signed(W, d, st, dev, 2);
  ok(one.after === "" && two.after === envHash(one.env) && (await send(one, two)) === "seq,seq", "the first names none, the next the one before it in the message: accepted");
  for (const [what, x] of [["an older accepted one", envHash(one.env)], ["none", ""], ["one nobody has", other]])
    ok((await send(await signed(W, d, st, dev, 3, { after: x }))) === "undecided" && (await next()) === 3, "naming " + what + " instead of the newest: undecided, no dseq spent");
  // (ops that name a refused one)
  const bad = await signed(W, d, st, dev, 3, { adds: ["e".repeat(64)] }), early = await signed(W, d, st, dev, 4), more = await signed(W, d, st, dev, 5);
  const [a1, a2, a3] = await Promise.all([send(bad), send(early), send(more)]);
  ok(a1 === "missing" && a2 === "undecided" && a3 !== "seq" && (await rows()).length === 2 && (await next()) === 4, "ops that name a refused one: none is taken: " + J([a1, a2, a3]));
  ok((await send(await signed(W, d, st, dev, 4))) === "seq", "sealed again after the newest accepted one: accepted");
  // (each device has its own)
  const dev2 = "sealed-dev-f002", ws2 = await socket(s);
  await hello(ws2, dev2);
  const theirs = await signed(W, d, st, dev2, 1, { after: envHash(two.env) }), own = await signed(W, d, st, dev2, 1);
  ok((await ws2.ask({ t: "sops", ops: [theirs] }))?.ops?.[0]?.undecided === true && Number.isInteger((await ws2.ask({ t: "sops", ops: [own] }))?.ops?.[0]?.seq), "another device's op names its own device's, never this one's");
  // (a form that isn't one spends its dseq as any malformed op does; `after` changed after it was signed is no signature)
  ok((await send({ ...(await signed(W, d, st, dev, 5)), after: "x" })) === "invalid", "a name that isn't an envelope's hash: refused, invalid");
  const six = await signed(W, d, st, dev, 6), n0 = (await rows()).length;
  const moved = await ws.ask({ t: "sops", ops: [{ ...six, after: other }] });
  ok(moved?.code === "forbidden" && (await rows()).length === n0, "the name changed after signing: forbidden, nothing stored");

  // (one that names none is malformed: refused as any such op, nothing stored)
  const { after: _none, ...bare } = await signed(W, d, st, dev, 6);
  ok((await send(bare)) === "invalid" && (await rows()).length === n0, "an op that names none: refused, invalid, nothing stored");
  ok((await send(await signed(W, d, st, dev, 7))) === "seq", "the next one, after the newest accepted: taken");
  const log = await rows();
  const good = await Promise.all(log.map(async (r) => verifyStrict(d.sign.raw, await sealedOpMessage({ account: W.ctx.account, syncGeneration: 1, chainGeneration: r.chain_gen, head: r.head, device: r.device, dseq: r.dseq, env: new Uint8Array(Buffer.from(r.env, "base64")), adds: r.adds ?? [], releases: r.releases ?? [], signer: r.signer, after: r.after }), unb64(r.sig, 64))));
  ok(good.every((x) => x === true), "every row's signature verifies as served: " + J(good));
  const newest = {};
  ok(log.every((r) => { const ok1 = r.after === (newest[r.device] ?? ""); newest[r.device] = envHash(r.env); return ok1; }), "and every one names its device's one before it in the log");
  ws.ws.close();
  ws2.ws.close();
});

await section("releases keyed to the add they end: exact, once, and only an index add", async () => {
  const s = await enabled(K);
  const W = account(K);
  const g = await W.genesis();
  ok((await post(s, K, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const d = g.d;
  const ad = await W.add(g.next, d);
  ok((await post(s, K, "/api/sync/v1/e2e/chain", ad.body)).status === 201, "(a second device: two can release)");
  const st = ad.next, phone = ad.nd;
  const ws = await socket(s), wp = await socket(s);
  const dev = "sealed-dev-k001", pdev = "sealed-dev-k002";
  let n = (await hello(ws, dev)).next_dseq;
  let m = (await hello(wp, pdev)).next_dseq;
  const acct = await objectOf(K);
  const b1 = Buffer.from("keyed releases: one"), b2 = Buffer.from("keyed releases: two"), b3 = Buffer.from("keyed releases: shared only");
  for (const b of [b1, b2, b3, otherAdd.blob]) ok((await putBlob(s, b)).status === 201, "(a blob held)");
  const one = async (b) => (await acct.inspect({ sha256: kaddr(b) }))?.refs;
  // (what a refusal must leave as it was: the log, every count, the index's references, this device's next dseq)
  const state = async () => J({
    log: ((await ws.ask({ t: "pull_index", after: 0 }))?.ops ?? []).map((o) => o.seq),
    refs: [await one(b1), await one(b2), await one(b3), await one(otherAdd.blob)],
    index_refs: (await acct.inspect({}))?.index_refs,
  });
  // (a sealed op with no references first, so K's seqs and S's differ: its seq is no add here)
  const pl = await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n)] });
  ok(Number.isInteger(pl?.ops?.[0]?.seq) && (await one(b3)) === 0, "(a sealed op naming no blob: b3's shared count is 0, and no index add)");
  n += 1;
  const addOp = async (sock, by, sdev, dseq, adds) => (await sock.ask({ t: "sops", ops: [await signed(W, by, st, sdev, dseq, { adds })] }))?.ops?.[0]?.seq;
  const s1 = await addOp(ws, d, dev, n, [kaddr(b1)]), s2 = await addOp(ws, d, dev, n + 1, [kaddr(b1)]), s3 = await addOp(ws, d, dev, n + 2, [kaddr(b2)]), s4 = await addOp(ws, d, dev, n + 3, [kaddr(b2)]);
  n += 4;
  ok([s1, s2, s3, s4].every(Number.isInteger) && (await one(b1)) === 2 && (await one(b2)) === 2, "(b1 added twice, b2 added twice: two live index adds each)");
  const ix = (await acct.inspect({}))?.index_refs ?? [];
  ok(J(ix) === J([[kaddr(b1), s1], [kaddr(b1), s2], [kaddr(b2), s3], [kaddr(b2), s4]].map(([address, add_seq]) => ({ address, add_seq, released_seq: null }))),
    "each accepted add is an index reference keyed by its op's seq: " + J(ix));

  // (every wrong release: refused invalid, the message ended there, and nothing it could touch changed; its dseq is spent as any refusal's)
  const refused = async (releases, what, malformed = false, code = "invalid") => {
    const before = await state();
    // (a malformed list can't be signed: it goes in place of a signed op's, as a device that isn't ours would send it)
    const op = malformed ? { ...(await signed(W, d, st, dev, n)), releases } : await signed(W, d, st, dev, n, { releases });
    const r = await ws.ask({ t: "sops", ops: [op] });
    n += 1;
    ok(r?.ops?.[0]?.code === code && (await state()) === before, `${what}: refused, ${code}, and the log, the counts and the index's references unchanged: ` + J(r?.ops ?? r));
  };
  await refused([{ address: kaddr(b1), add: s3 }], "the address right, the add wrong (s3 added b2, not b1)");
  await refused([{ address: kaddr(b2), add: s1 }], "the add right, the address wrong (s1 added b1, not b2)");
  ok(!(otherAdd.seq === s1 || otherAdd.seq === s2), "(S's add seq names no add of its blob here)");
  await refused([{ address: kaddr(otherAdd.blob), add: otherAdd.seq }], "another account's add (its blob held here too, its seq S's)");
  await refused([{ address: kaddr(b1), add: s4 + 1000 }], "a future add seq");
  await refused([{ address: kaddr(b3), add: pl.ops[0].seq }], "a seq that is an op, but no index add of the blob (a sealed op naming none)");
  await refused([{ address: kaddr(b1), add: s1 }, { address: kaddr(b2), add: s1 }], "one good release and one wrong one: the op whole");
  // (b3: held only by other kinds of reference, as a document's pin or a manifest holds one, never by an index add)
  await seam(K, { shareRefs: { sha256: kaddr(b3), n: 2 } });
  ok((await one(b3)) === 2, "(b3's shared count raised as two pins or manifests would: 2, still no index add)");
  await refused([{ address: kaddr(b3), add: s1 }], "a blob held only by a pin or a manifest: no index add of it to end");
  // (the same add twice in one op: a form error, so the op is refused before any check of the log)
  await refused([{ address: kaddr(b1), add: s1 }, { address: kaddr(b1), add: s1 }], "the same (address, add) twice in one op");
  // (a malformed release: an old bare address, a missing or zero add, an extra field)
  await refused([kaddr(b1)], "a bare address, the form before releases were keyed", true);
  await refused([{ address: kaddr(b1) }], "a release with no add", true);
  await refused([{ address: kaddr(b1), add: 0 }], "an add seq of 0", true);
  await refused([{ address: kaddr(b1), add: s1, n: 1 }], "a release with a field it doesn't have", true);
  // (at most 64 releases an op: 65 is refused by its form, and 64 distinct ones (none live) get as far as the log)
  const many = (k) => Array.from({ length: k }, (_, i) => ({ address: kaddr(b1), add: s4 + 2000 + i }));
  await refused(many(65), "65 releases in one op", false, "limit");
  await refused(many(64), "64 releases in one op, none of them live: past the form, refused by the log", false, "invalid");

  // (two live adds of one address, released independently, each once)
  const rel = async (releases) => (await ws.ask({ t: "sops", ops: [await signed(W, d, st, dev, n++, { releases })] }))?.ops?.[0];
  const x1 = await rel([{ address: kaddr(b1), add: s2 }]);
  ok(Number.isInteger(x1?.seq) && (await one(b1)) === 2, "the second add of b1 released: accepted, b1's shared count kept at 2: " + J(x1));
  await refused([{ address: kaddr(b1), add: s2 }], "the same add released again");
  const x2 = await rel([{ address: kaddr(b1), add: s1 }]);
  ok(Number.isInteger(x2?.seq) && (await one(b1)) === 2, "the first add of b1 released: accepted, b1's shared count still 2 (no release gives one back)");
  const ix2 = (await acct.inspect({}))?.index_refs ?? [];
  ok(J(ix2.filter((r) => r.address === kaddr(b1))) === J([{ address: kaddr(b1), add_seq: s1, released_seq: x2.seq }, { address: kaddr(b1), add_seq: s2, released_seq: x1.seq }]),
    "each add records the op that released it: " + J(ix2));

  // (two devices racing to release one add: both pass their checks before either commits; one commits, the other is refused, one decrement)
  await seam(K, { sealedHold: 1500 });
  const ra = signed(W, d, st, dev, n, { releases: [{ address: kaddr(b2), add: s3 }] }), rb = signed(W, phone, st, pdev, m, { releases: [{ address: kaddr(b2), add: s3 }] });
  const [opA, opB] = [await ra, await rb];
  const t0 = Date.now();
  const [ansA, ansB] = await Promise.all([ws.ask({ t: "sops", ops: [opA] }), wp.ask({ t: "sops", ops: [opB] })]);
  const took = Date.now() - t0;
  await seam(K, { sealedHold: 0 });
  ok(took >= 1500 && took < 2900, "(both were held at once, past their checks, before either committed: " + took + " ms, not two holds in turn)");
  n += 1, m += 1;
  const codes = [ansA?.ops?.[0], ansB?.ops?.[0]].map((o) => (Number.isInteger(o?.seq) ? "seq" : o?.code));
  ok(J(codes.slice().sort()) === J(["invalid", "seq"]) && (await one(b2)) === 2 && ((await acct.inspect({}))?.index_refs ?? []).filter((r) => r.address === kaddr(b2) && r.add_seq === s3 && r.released_seq !== null).length === 1, "two devices release one add at once: one accepted, one refused invalid, the add ended once: " + J({ codes, refs: await one(b2) }));
  const x3 = await (async () => (await wp.ask({ t: "sops", ops: [await signed(W, phone, st, pdev, m++, { releases: [{ address: kaddr(b2), add: s4 }] })] }))?.ops?.[0])();
  ok(Number.isInteger(x3?.seq) && (await one(b2)) === 2, "the other device releases b2's other add, which this device added: accepted, its shared count kept");
  ok((await one(b3)) === 2, "b3's shared count is still the pins', untouched by every refusal");
  ws.ws.close();
  wp.ws.close();
});

await section("an object made before the index's references: its restart makes the table, and an add and its release work", async () => {
  const s = await enabled(L);
  const ws0 = await socket(s);
  const n0 = (await hello(ws0, "sealed-dev-l001")).next_dseq;
  ok(Number.isInteger(n0), "(its device said hello: the object exists)");
  ws0.ws.close();
  const acct = await objectOf(L);
  ok((await acct.testOldIndexRefs()) === true, "(the table dropped, as an object made before it has none)");
  await acct.crash().catch(() => {});
  ok(await until(async () => (await (await objectOf(L)).inspect({}).catch(() => null)) !== null, 5_000), "(the object restarted)");
  const W = account(L);
  const g = await W.genesis();
  ok((await post(s, L, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const ws = await socket(s);
  let n = (await hello(ws, "sealed-dev-l001")).next_dseq;
  const blob = Buffer.from("an old object's blob");
  ok((await putBlob(s, blob)).status === 201, "(a blob held)");
  const a1 = await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, "sealed-dev-l001", n, { adds: [kaddr(blob)] })] });
  const r1 = Number.isInteger(a1?.ops?.[0]?.seq) ? await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, "sealed-dev-l001", n + 1, { releases: [{ address: kaddr(blob), add: a1.ops[0].seq }] })] }) : null;
  const ix = (await (await objectOf(L)).inspect({}))?.index_refs ?? [];
  ok(Number.isInteger(r1?.ops?.[0]?.seq) && ix.length === 1 && ix[0].released_seq === r1.ops[0].seq, "after the restart: an add and its release accepted, the add recorded and ended: " + J({ a1: a1?.ops ?? a1, r1: r1?.ops ?? r1, ix }));
  ws.ws.close();
});

await section("an index log is plaintext or sealed, never both", async () => {
  // (X: plaintext first; then a key chain begins: what was in the clear stays stored, and none of it is served)
  const s = await enabled(X);
  const ws = await socket(s);
  const n = (await hello(ws, "sealed-dev-x001")).next_dseq;
  const mk = await ws.ask({ t: "ops", ops: [{ dseq: n, t: Date.now(), by: "person", op: "mkdir", path: "/before", kind: "folder", fid: "0000000000000d01" }] });
  ok(Number.isInteger(mk?.ops?.[0]?.seq), "(a plaintext op, before the account has a key chain)");
  const ax = await objectOf(X);
  const W = account(X);
  const g = await W.genesis(), stored = J(await ax.testOps());
  ok(stored.includes("/before"), "(the plaintext op is stored)");
  const gr = await post(s, X, "/api/sync/v1/e2e/chain", g.body);
  const grb = await gr.json().catch(() => ({}));
  ok(gr.status === 201 && (await seam(X, {})).e2e_chain === 1, "a key chain begins over a log that holds a plaintext op: " + J({ status: gr.status, body: grb }));
  ok(J(await ax.testOps()) === stored, "the op stays stored as it was");
  const sees = async (w) => { const a = await w.ask({ t: "pull_index", after: 0 }); return a?.ops?.map((o) => o.path ?? "sealed"); };
  ok(J(await sees(ws)) === "[]", "and the log no longer serves it: " + J(await sees(ws)));
  const late = await ws.ask({ t: "ops", ops: [{ dseq: n + 1, t: Date.now(), by: "person", op: "mkdir", path: "/late", kind: "folder", fid: "0000000000000d03" }] });
  ok(late?.code === "conflict" && late.detail?.reason === "sealed_account", "a device that was connected all along adds nothing in the clear any more: " + J(late));
  const sx = await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, "sealed-dev-x001", n + 1)] });
  ok(Number.isInteger(sx?.ops?.[0]?.seq) && J(await sees(ws)) === '["sealed"]', "a sealed op is taken at that place, and the log serves it alone: " + J({ sx: sx?.ops, log: await sees(ws) }));
  const w2 = await socket(s);
  w2.send({ t: "hello", v: 3, device: "sealed-dev-x002", name: "test", index_after: 0 });
  await w2.next((m) => m.t === "welcome" || m.t === "error");
  const first = await w2.next((m) => m.t === "index");
  ok(J(first?.ops?.map((o) => o.path ?? "sealed")) === '["sealed"]', "a device that connects now is given the sealed op alone: " + J(first));
  w2.ws.close();
  // (a device proves its place (marks.ts) by what it was given: the digest of that one entry, from the log's start. Worked out here again)
  {
    const COVERED = ["device", "dseq", "t", "by", "op", "path", "to", "kind", "ref", "fid", "sha256", "size", "base", "parent", "head", "adds", "releases", "chain_gen", "signer", "sig"], o = first.ops[0];
    const digest = createHash("sha256").update("sagebrush sync mark 1\n\n" + J([o.seq, ...COVERED.map((k) => o[k] ?? null)])).digest("hex"), w3 = await socket(s);
    w3.send({ t: "hello", v: 3, device: "sealed-dev-x002", name: "test", index_after: o.seq, marks: [{ seq: o.seq, digest }] });
    const w = await w3.next((m) => m.t === "welcome" || m.t === "error");
    ok(w?.common === o.seq && w.place === digest, "and its place in the log is known by what it was given", w);
    w3.ws.close();
  }
  ws.ws.close();
  // (Y: a key chain first: its log takes no plaintext op, and sealed ops go on)
  const sy = await enabled(Y);
  const Wy = account(Y);
  const gy = await Wy.genesis();
  ok((await post(sy, Y, "/api/sync/v1/e2e/chain", gy.body)).status === 201, "(Y: a key chain first, over an empty log)");
  const wy = await socket(sy);
  const ny = (await hello(wy, "sealed-dev-y001")).next_dseq;
  const pl = await wy.ask({ t: "ops", ops: [{ dseq: ny, t: Date.now(), by: "person", op: "mkdir", path: "/after-chain", kind: "folder", fid: "0000000000000d02" }] });
  ok(pl?.t === "error" && pl.code === "conflict" && pl.detail?.reason === "sealed_account", "Y: a plaintext op after its key chain: refused (conflict, sealed_account): " + J(pl));
  const op = await signed(Wy, gy.d, gy.next, "sealed-dev-y001", ny);
  ok(Number.isInteger((await wy.ask({ t: "sops", ops: [op] }))?.ops?.[0]?.seq), "Y: …a sealed op at that dseq: accepted");
  wy.ws.close();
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

await section("a plaintext op raced against genesis: it is before the chain or refused, decided in the account object's own steps", async () => {
  const s = await enabled(G);
  const ws = await socket(s);
  const n = (await hello(ws, "sealed-dev-g001")).next_dseq;
  const W = account(G);
  const g = await W.genesis();
  // (genesis held between its checks and its transaction; the plaintext op lands then)
  await seam(G, { hold: 600 });
  const pending = post(s, G, "/api/sync/v1/e2e/chain", g.body);
  await new Promise((r) => setTimeout(r, 150));
  const op = await ws.ask({ t: "ops", ops: [{ dseq: n, t: Date.now(), by: "person", op: "mkdir", path: "/raced", kind: "folder", fid: "0000000000000a01" }] });
  const gr = await pending;
  await seam(G, { hold: 0 });
  const grb = await gr.json().catch(() => ({}));
  const log = await ws.ask({ t: "pull_index", after: 0 }), stored = await (await objectOf(G)).testOps();
  ok(Number.isInteger(op?.ops?.[0]?.seq) && gr.status === 201 && J(log?.ops) === "[]" && stored.length === 1 && stored[0].path === "/raced",
    "the plaintext op lands while genesis is held past its checks; the chain, decided in its own transaction, begins after it: the op is stored and not served: " + J({ op: op?.ops?.[0], genesis: gr.status, body: grb, log: log?.ops }));
  ws.ws.close();
});

await section("an end-to-end account's notebooks take sealed patches only, and its blobs keyed addresses only", async () => {
  const pid = (t, c) => t.toString(36).padStart(11, "0") + "_" + c;
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
  /** A batch of patches [cseq, id, parents, payload bytes, blobs?]. */
  const batchOf = (doc, patches, extra = {}) => ({ t: "batch", doc, epoch: 1, patches: patches.map((p) => ({ cseq: p[0], id: p[1], parents: p[2], size: p[3].length, ...(p[4] ? { blobs: p[4] } : {}) })), body: Buffer.concat(patches.map((p) => p[3])).toString("base64"), fgen: Object.fromEntries(patches.map((p) => [p[1].slice(12), 0])), ...extra });
  // (a sealed slice's form, as doc-seal.ts writes one: format 0x01, a cekId with its length, a key epoch, a seal id and a chunk)
  const slice = (o = {}) => Buffer.concat([Buffer.from([o.format ?? 1]), u32(o.len ?? 32), o.id ?? Buffer.from("a".repeat(o.len ?? 32)), u64(o.epoch ?? 1), randomBytes(o.rest ?? 32 + 16 + 20)]);
  const refusedSealed = (r) => r?.t === "error" && r.code === "conflict" && r.detail?.reason === "sealed_account";
  const s = await enabled(D);
  const W = account(D);
  const g = await W.genesis();
  ok((await post(s, D, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(D: a key chain, over an empty log)");
  const ws = await socket(s);
  await hello(ws, "sealed-dev-d001");
  const doc = "d0c0d0c0d0c0", C = "clientD001";
  // (this service makes a document and its client at their claim, before any batch)
  await ws.ask({ t: "doc_claim", doc, epoch: 1, client: C });
  const plain = await ws.ask(batchOf(doc, [[1, pid(1, C), [], Buffer.from('{"patch":"plain"}')]], { kind: "board" }));
  ok(refusedSealed(plain), "a plain patch to an end-to-end account's notebook: refused whole (conflict, sealed_account): " + J(plain));
  const first = await ws.ask(batchOf(doc, [[1, pid(1, C), [], slice()]], { kind: "board" }));
  ok(first?.t === "ack" && Number.isInteger(first.batch?.seq), "a patch of a sealed slice's form: taken (the server can't open it, only check its form): " + J(first));
  const near = {
    "format 2": slice({ format: 2 }), "a cekId of 0 bytes": slice({ len: 0, id: Buffer.alloc(0) }), "a cekId of 257 bytes": slice({ len: 257 }),
    "no room for a seal id and a tag": slice({ rest: 32 + 15 }), "a key epoch past 2^53 - 1": slice({ epoch: 2n ** 53n }),
    "a cekId that isn't UTF-8": slice({ len: 2, id: Buffer.from([0xff, 0xfe]) }),
  };
  let cseq = 2;
  for (const [what, b] of Object.entries(near)) {
    const r = await ws.ask(batchOf(doc, [[cseq, pid(cseq, C), [pid(1, C)], b]]));
    ok(refusedSealed(r), `a patch that isn't a sealed slice's form (${what}): refused`, r);
  }
  const withBlob = await ws.ask(batchOf(doc, [[cseq, pid(cseq, C), [pid(1, C)], slice(), ["c".repeat(64)]]]));
  ok(refusedSealed(withBlob), "a sealed-form patch that names blobs (an end-to-end patch goes inline): refused", withBlob);
  const mixed = await ws.ask(batchOf(doc, [[cseq, pid(cseq, C), [pid(1, C)], slice()], [cseq + 1, pid(cseq + 1, C), [pid(cseq, C)], Buffer.from('{"patch":"plain"}')]]));
  ok(refusedSealed(mixed), "a batch of one sealed patch and one plain: refused whole", mixed);
  const next = await ws.ask(batchOf(doc, [[cseq, pid(cseq, C), [pid(1, C)], slice()]]));
  ok(next?.t === "ack" && next.batch?.seq > first.batch.seq, "…and after every refusal, the next sealed patch is taken", next);
  // (a clear's root is a notebook's patch too: in the clear it is refused before anything is held, and nothing changes;
  // of a sealed slice's form it is taken, and the new epoch begins at it)
  const clearOf = (body) => ({ t: "clear", doc, expect_head: { epoch: 1, seq: next.batch.seq }, root: { patches: [{ cseq: 1, id: pid(1000, "clientD0R1"), parents: [], size: body.length }], body: body.toString("base64") }, fgen: { clientD0R1: 0 } });
  // (the root's client claimed first, at the epoch the clear ends, as this service asks of a clear)
  await ws.ask({ t: "doc_claim", doc, epoch: 1, client: "clientD0R1" });
  const plainRoot = await ws.ask(clearOf(Buffer.from('{"root":"plain"}')));
  ok(refusedSealed(plainRoot), "a clear whose root is in the clear, for an end-to-end account: refused (conflict, sealed_account)", plainRoot);
  const sealedRoot = await ws.ask(clearOf(slice()));
  ok(sealedRoot?.t === "ack" && sealedRoot.batch?.head?.epoch === 2, "…and the same clear with a sealed root: taken, the new epoch beginning at it (so the refusal above changed nothing): " + J(sealedRoot));
  ws.ws.close();
  // (its blobs: a bare SHA-256 can't be referenced from a sealed index, so it is never taken)
  const bytes = Buffer.from("an end-to-end account's blob");
  const bare = await putBlob(s, bytes, sha(bytes));
  const bb = await bare.json().catch(() => ({}));
  ok(bare.status === 409 && bb.reason === "sealed_account", "a PUT at a bare SHA-256 for an end-to-end account: refused (409, sealed_account): " + J({ status: bare.status, body: bb }));
  ok((await putBlob(s, bytes, "a1:" + sha(Buffer.from("D's keyed address")))).status === 201, "…at a keyed a1: address: held");
  const chk = await post(s, D, "/api/sync/v1/blobs/check", { blobs: [{ address: sha(bytes), ct_sha256: sha(bytes), size: bytes.length }] });
  ok(chk.status === 409, "a check naming a bare SHA-256: refused (409): " + chk.status);
  const chk2 = await post(s, D, "/api/sync/v1/blobs/check", { blobs: [{ address: "a1:" + sha(Buffer.from("D's other")), ct_sha256: sha(bytes), size: bytes.length }] });
  ok(chk2.status === 200, "a check of keyed addresses: answered (200)");
  // (and no chunked file: a manifest lists its chunks' hashes in the clear; refused before it is read)
  const mf = await post(s, D, "/api/sync/v1/manifest", { manifest: {} });
  const mfb = await mf.json().catch(() => ({}));
  ok(mf.status === 409 && mfb.reason === "sealed_account", "a chunked file's manifest for an end-to-end account: refused (409, sealed_account), before it is read: " + J({ status: mf.status, body: mfb }));
  // (a plaintext account is as before: plain patches and bare blobs)
  const sn = await enabled(N);
  const wn = await socket(sn);
  await hello(wn, "sealed-dev-n0d1");
  await wn.ask({ t: "doc_claim", doc: "d0c0d0c0d0c1", epoch: 1, client: "clientN0d1" });
  const pn = await wn.ask(batchOf("d0c0d0c0d0c1", [[1, pid(1, "clientN0d1"), [], Buffer.from('{"patch":"plain"}')]], { kind: "board" }));
  ok(pn?.t === "ack", "a plaintext account: a plain patch taken, as before", pn);
  await wn.ask({ t: "doc_claim", doc: "d0c0d0c0d0c1", epoch: 1, client: "clientN0R1" });
  const cn = await wn.ask({ t: "clear", doc: "d0c0d0c0d0c1", expect_head: { epoch: 1, seq: pn.batch.seq }, root: { patches: [{ cseq: 1, id: pid(1000, "clientN0R1"), parents: [], size: 4 }], body: Buffer.from("root").toString("base64") }, fgen: { clientN0R1: 0 } });
  ok(cn?.t === "ack" && cn.batch?.head?.epoch === 2, "…and a clear with a root in the clear, as before: " + J(cn));
  ok((await putBlob(sn, Buffer.from("N's blob"), sha(Buffer.from("N's blob")))).status === 201, "…and a blob at its bare SHA-256");
  const nm = await post(sn, N, "/api/sync/v1/manifest", { manifest: {} });
  const nmb = await nm.json().catch(() => ({}));
  ok(nmb.reason !== "sealed_account" && nm.status !== 409, "…and its manifest is read as before (this empty one invalid, not refused as sealed): " + J({ status: nm.status, body: nmb }));
  wn.ws.close();
});

await section("sync is encrypted here: an account with no key chain yet has nothing in the clear taken, and what it had stays", async () => {
  const pid = (t, c) => t.toString(36).padStart(11, "0") + "_" + c, body = Buffer.from('{"patch":"plain"}');
  const batch = (doc, client, t) => ({ t: "batch", doc, epoch: 1, patches: [{ cseq: t, id: pid(t, client), parents: [], size: body.length }], body: body.toString("base64"), fgen: { [client]: 0 }, kind: "board" });
  const folder = (n, path, fid) => ({ t: "ops", ops: [{ dseq: n, t: Date.now(), by: "person", op: "mkdir", path, kind: "folder", fid }] });
  const sealed = (r) => r?.t === "error" && r.code === "conflict" && r.detail?.reason === "sealed_account";
  // (from before: a folder and a board)
  const s = await enabled(NC), acct = await objectOf(NC);
  let ws = await socket(s);
  const n = (await hello(ws, "sealed-dev-nc01")).next_dseq, doc = "d0c0d0c0d0c7", client = "clientNC01";
  ok(Number.isInteger((await ws.ask(folder(n, "/before", "0000000000000e01")))?.ops?.[0]?.seq), "(a folder in the clear, from before)");
  await ws.ask({ t: "doc_claim", doc, epoch: 1, client });
  ok((await ws.ask(batch(doc, client, 1)))?.t === "ack", "(and a board's first change)");
  // (and an upload and a chunked file under way)
  const late = Buffer.from("NC's upload"), up = await acct.reserve({ account: NC, sha256: sha(late), ct_sha256: sha(late), size: late.length });
  ok(typeof up.ok?.id === "string" && (await seamAll(NC, { plant: "manifest" })).plain_files === 1, "(and an upload and a chunked file under way)");
  const had = J(await acct.testOps());
  await seamAll(NC, { plain: false });
  const op = await ws.ask(folder(n + 1, "/after", "0000000000000e02"));
  ok(sealed(op) && J(await acct.testOps()) === had, "a change to the index: refused (conflict, sealed_account), nothing added or removed", op);
  const more = await ws.ask({ ...batch(doc, client, 2), patches: [{ cseq: 2, id: pid(2, client), parents: [pid(1, client)], size: body.length }] });
  ok(sealed(more), "a board's next change: refused", more);
  const bytes = Buffer.from("NC's file"), put = await putBlob(s, bytes, sha(bytes));
  ok(put.status === 409 && (await put.json().catch(() => ({}))).reason === "sealed_account", "a file at its bare SHA-256: refused (409)");
  const chk = await post(s, NC, "/api/sync/v1/blobs/check", { blobs: [{ address: sha(bytes), ct_sha256: sha(bytes), size: bytes.length }] });
  ok(chk.status === 409, "asked whether it is there: refused too");
  const mf = await post(s, NC, "/api/sync/v1/manifest", { manifest: {} });
  ok(mf.status === 409 && (await mf.json().catch(() => ({}))).reason === "sealed_account", "a chunked file's manifest: refused");
  const end = await acct.finalize({ account: NC, id: up.ok.id, size: late.length }), check = await acct.verifyBegin({ account: NC, sha256: "f".repeat(64) }), now = await seamAll(NC, {});
  ok(end.error?.detail?.reason === "sealed_account" && check.error?.detail?.reason === "sealed_account" && now.plain_holdings === 0 && now.plain_files === 1, "the upload that was under way isn't finished, nor the chunked file's check: " + J({ end, check }));
  // (its key chain begins, and it goes on encrypted)
  const W = account(NC), g = await W.genesis();
  ok((await post(s, NC, "/api/sync/v1/e2e/chain", g.body)).status === 201, "its key chain begins");
  ok((await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, "sealed-dev-nc01", n + 1)] }))?.ops?.[0]?.seq !== undefined && J(await acct.testOps()).includes("/before"), "then a sealed change is taken at the same place, and what it had is stored as it was");
  ws.ws.close();
});

await section("a notebook synced in the clear, then a key chain: it stays stored, and is neither served nor written again", async () => {
  const s = await enabled(NB);
  const ws = await socket(s);
  await hello(ws, "sealed-dev-e001");
  const body = Buffer.from('{"patch":"plain"}');
  await ws.ask({ t: "doc_claim", doc: "e0e0e0e0e0e0", epoch: 1, client: "clientE001" });
  const b = await ws.ask({ t: "batch", doc: "e0e0e0e0e0e0", epoch: 1, kind: "board", patches: [{ cseq: 1, id: (1).toString(36).padStart(11, "0") + "_clientE001", parents: [], size: body.length }], body: body.toString("base64"), fgen: { clientE001: 0 } });
  ok(b?.t === "ack", "(a board's first batch, in the clear: its document made by its claim and this batch, no index op)", b);
  ok(J((await ws.ask({ t: "pull_index", after: 0 }))?.ops ?? []) === "[]", "(the index log is empty)");
  const DOC = "e0e0e0e0e0e0", pull = { t: "pull", doc: DOC, epoch: 1, after: 0 };
  ok((await ws.ask(pull))?.items?.length === 1, "(it is read, before)");
  const next = await ws.ask({ t: "batch", doc: DOC, epoch: 1, kind: "board", ...sealedPatch("clientE001", 2, body) });
  ok(next?.batch?.seq > b.batch.seq, "(and a second batch)", next);
  const early = await ws.ask({ t: "ticket", doc: DOC });
  ok(typeof early?.ticket === "string", "(and a ticket for its own connection given)");
  const open = await docSocket(s, DOC, (await ws.ask({ t: "ticket", doc: DOC })).ticket);
  ok(open.status === 101, "(and one connection opened: " + open.status + ")");
  const ns = await mf.getDurableObjectNamespace("SYNC_DOC", "on"), object = ns.get(ns.idFromName(`doc:${hashOf(NB)}:${DOC}`)), stored = J(await object.testDigest());
  const g = await account(NB).genesis();
  const gr = await post(s, NB, "/api/sync/v1/e2e/chain", g.body);
  ok(gr.status === 201, "a key chain begins over an account whose only plaintext is a notebook's: " + gr.status);
  const old = (r) => r?.t === "error" && r.code === "unknown_doc" && r.detail?.reason === "plain_doc" && r.detail.head === next.batch.seq;
  for (const [what, m] of everyPath(DOC, next.batch.seq)) {
    const r = await ws.ask(m);
    ok(old(r), `${what} of it, after: refused (unknown_doc, plain_doc), with how far its stored changes go`, r);
  }
  const lateTicket = await docSocket(s, DOC, early.ticket);
  ok(lateTicket.status !== 101, "a ticket given before the chain opens nothing after it: " + lateTicket.status);
  // (this deployment renews a connection's lease at its first message after a second)
  const after = async (c) => {
    const got = [];
    c.ws.addEventListener("message", (e) => got.push(((m) => m.t === "error" ? J(m) : m.t)(JSON.parse(e.data))));
    await new Promise((r) => setTimeout(r, 1100));
    c.ws.send(J({ t: "doc_claim", req: 1, doc: c.doc, epoch: 1, client: "clientE004" }));
    const closed = await Promise.race([c.closed.then(() => true), new Promise((r) => setTimeout(() => r(false), 2000))]);
    return { closed, got };
  };
  const was = await after(open);
  ok(was.closed && !was.got.includes("ack") && !was.got.includes("revoked"), "and a connection that was open ends when it is next renewed, taking nothing more, and not as a session that was ended: " + J(was));
  ok(J(await object.testDigest()) === stored, "its patches stay stored as they were");
  // (the same notebook goes on as a new document)
  const NEW = "e0e0e0e0e0e1";
  await ws.ask({ t: "doc_claim", doc: NEW, epoch: 1, client: "clientE003" });
  ok((await ws.ask({ t: "batch", doc: NEW, epoch: 1, kind: "board", ...sealedPatch("clientE003") }))?.t === "ack" && (await ws.ask({ ...pull, doc: NEW }))?.items?.length === 1, "a new document syncs, sealed");
  const own = await docSocket(s, NEW, (await ws.ask({ t: "ticket", doc: NEW })).ticket), now = await after(own);
  ok(own.status === 101 && !now.closed && now.got.includes("ack"), "over a connection of its own too: " + J(now));
  own.ws?.close();
  ws.ws.close();
});

await section("notebooks synced in the clear, one deleted for good before the key chain, one with its folder, one only in Trash, one kept; some of which only the index had anything", async () => {
  const s = await enabled(ND), ws = await socket(s), dev = "00000000000000d1";
  let n = (await hello(ws, dev)).next_dseq;
  const DOCS = { alone: "f0f0f0f0f0a1", folder: "f0f0f0f0f0a2", trash: "f0f0f0f0f0a3", kept: "f0f0f0f0f0a4", again: "f0f0f0f0f0a5" }, seqs = {};
  for (const doc of Object.values(DOCS)) {
    await ws.ask({ t: "doc_claim", doc, epoch: 1, client: "clientE001" });
    seqs[doc] = (await ws.ask({ t: "batch", doc, epoch: 1, kind: "notebook", ...sealedPatch("clientE001", 1, Buffer.from('{"patch":"plain"}')) }))?.batch?.seq;
  }
  const op = (o) => ({ dseq: n++, t: Date.now(), by: "person", kind: "notebook", ...o });
  const F = "00000000000000f1", TRASH = "/Trash";
  const ops = await ws.ask({ t: "ops", ops: [
    op({ op: "create", path: "/alone.ipynb", ref: DOCS.alone }), op({ op: "mkdir", path: "/f", kind: "folder", fid: F }), op({ op: "create", path: "/f/in.ipynb", ref: DOCS.folder, parent: F }),
    op({ op: "create", path: "/trash.ipynb", ref: DOCS.trash }), op({ op: "create", path: "/kept.ipynb", ref: DOCS.kept }), op({ op: "create", path: "/again.ipynb", ref: DOCS.again }),
    op({ op: "remove", path: "/alone.ipynb", ref: DOCS.alone }), op({ op: "forget", path: TRASH + "/alone.ipynb", ref: DOCS.alone }),
    op({ op: "remove", path: "/f", kind: "folder", fid: F }), op({ op: "forget", path: TRASH + "/f", kind: "folder", fid: F }),
    op({ op: "remove", path: "/trash.ipynb", ref: DOCS.trash }), op({ op: "remove", path: "/again.ipynb", ref: DOCS.again }), op({ op: "restore", path: TRASH + "/again.ipynb", ref: DOCS.again }),
  ] });
  ok(ops?.ops?.length === 13 && ops.ops.every((o) => Number.isInteger(o.seq)) && Object.values(seqs).every(Number.isInteger), "(five notebooks, synced in the clear)", ops);
  // (only in the index, and from a device whose id isn't 16 hex: nothing was sent for them, or that device deleted them)
  const NAMED = { named: "f0f0f0f0f0b1", namedGone: "f0f0f0f0f0b2", desktopGone: "f0f0f0f0f0b3" }, desk = await socket(s);
  await ws.ask({ t: "doc_claim", doc: NAMED.desktopGone, epoch: 1, client: "clientE001" });
  seqs[NAMED.desktopGone] = (await ws.ask({ t: "batch", doc: NAMED.desktopGone, epoch: 1, kind: "notebook", ...sealedPatch("clientE001", 1, Buffer.from('{"patch":"plain"}')) }))?.batch?.seq;
  const more = await ws.ask({ t: "ops", ops: [op({ op: "create", path: "/named.ipynb", ref: NAMED.named }), op({ op: "create", path: "/n.ipynb", ref: NAMED.namedGone }), op({ op: "remove", path: "/n.ipynb", ref: NAMED.namedGone }), op({ op: "forget", path: TRASH + "/n.ipynb", ref: NAMED.namedGone })] });
  n = (await hello(desk, "desktop-1")).next_dseq;
  const theirs = await desk.ask({ t: "ops", ops: [op({ op: "create", path: "/d.ipynb", ref: NAMED.desktopGone }), op({ op: "remove", path: "/d.ipynb", ref: NAMED.desktopGone }), op({ op: "forget", path: TRASH + "/d.ipynb", ref: NAMED.desktopGone })] });
  ok(more?.ops?.length === 4 && theirs?.ops?.length === 3 && [...more.ops, ...theirs.ops].every((o) => Number.isInteger(o.seq)), "(and three more: two only in the index, one deleted by a device with a name for its id)", { more, theirs });
  // (and one whose stored changes are still in an earlier version's tables: 2,500 clients' of it)
  const OLD = "f0f0f0f0f0b4", docs = await mf.getDurableObjectNamespace("SYNC_DOC", "on"), old = docs.get(docs.idFromName(`doc:${hashOf(ND)}:${OLD}`));
  await old.testV2Schema();
  ok((await old.init({ owner_account: ND, owner_hash: hashOf(ND), doc: OLD, kind: "notebook", fence_rows: 8, expires: Date.now() + 60_000 }))?.ok?.made === true, "(and one an earlier version stored)");
  await old.testSeedV2({ n: 2500 });
  const named = await desk.ask({ t: "ops", ops: [op({ op: "create", path: "/old.ipynb", ref: OLD })] });
  ok(Number.isInteger(named?.ops?.[0]?.seq), "(which the index names)", named);
  desk.ws.close();
  ok((await post(s, ND, "/api/sync/v1/e2e/chain", (await account(ND).genesis()).body)).status === 201, "(the key chain)");
  for (const [which, doc] of Object.entries({ ...DOCS, ...NAMED })) {
    const gone = which === "alone" || which === "folder" || which.endsWith("Gone"), got = [];
    for (const [what, m] of everyPath(doc, seqs[doc] ?? 1)) { const r = await ws.ask(m); got.push([what, r?.code, r?.detail?.reason ?? null, r?.detail?.message ?? r?.message ?? null, r?.detail?.head ?? null]); }
    ok(got.length === 10 && got.every(([, code, reason, , head]) => code === "unknown_doc" && reason === (gone ? null : "plain_doc") && head === (gone ? null : seqs[doc] ?? 0)), { alone: "deleted for good", folder: "deleted for good with its folder", trash: "in Trash", kept: "kept", again: "taken out of Trash", named: "only in the index", namedGone: "only in the index, deleted for good", desktopGone: "deleted for good by a device with a name for its id" }[which] + ": on every path " + (gone ? "a deleted document, never plain_doc" : "plain_doc"), got);
  }
  // (what it had taken of each client, said with the refusal of a pull: not known when that can't be read, busy while the
  // document is being brought to this version, then each client's)
  const said = async (doc) => { const r = await ws.ask({ t: "pull", doc, epoch: 1, after: 0 }); return [r?.code, r?.detail?.reason ?? null, r?.detail?.clients ?? null, r?.detail?.more ?? null]; };
  ok(J(await said(DOCS.kept)) === J(["unknown_doc", "plain_doc", [["clientE001", 1]], null]), "a pull's refusal says how much was taken of each client: " + J(await said(DOCS.kept)));
  await old.testFailNextMigratePage();
  const faulty = await said(OLD), upgrading = await said(OLD);
  ok(J(faulty) === J(["unknown_doc", "plain_doc", null, null]), "where that can't be read, it is refused all the same, and what it had taken left unsaid: " + J(faulty));
  ok(upgrading[0] === "busy" && upgrading[1] === null, "one still being brought to this version: busy, to be asked again: " + J(upgrading));
  let last = upgrading;
  for (let i = 0; i < 50 && last[0] === "busy"; i++) { await new Promise((r) => setTimeout(r, 200)); last = await said(OLD); }
  ok(last[1] === "plain_doc" && last[2]?.length === 200 && last[2].every(([, n]) => n === 1) && last[3] === true, "then what was taken of the first 200, and that there are more: " + J([last[0], last[1], last[2]?.length, last[3]]));
  ws.ws.close();
});

await section("files in the clear, then sync is encrypted here: until its key chain begins they can be read, and deleted when asked; nothing goes by itself", async () => {
  const s = await enabled(OP), acct = await objectOf(OP), hb = Buffer.from("OP's file in the clear");
  ok((await putBlob(s, hb, sha(hb))).status === 201, "(a file sent in the clear, from before)");
  let ws = await socket(s);
  const n = (await hello(ws, "sealed-dev-op01")).next_dseq;
  ok(Number.isInteger((await ws.ask({ t: "ops", ops: [{ dseq: n, t: Date.now(), by: "person", op: "create", path: "/op.txt", kind: "file", fid: "0000000000000f01", sha256: sha(hb), size: hb.length }] }))?.ops?.[0]?.seq), "(and its name)");
  ws.ws.close();
  const had = J(await acct.testOps());
  await seamAll(OP, { plain: false });
  const s2 = await enabled(OP, SITE, false);
  ws = await socket(s2);
  const w = await (async () => { ws.send({ t: "hello", v: 3, device: "sealed-dev-op02", name: "test", index_after: 0 }); await ws.next((m) => m.t === "welcome"); return ws.next((m) => m.t === "index"); })();
  ok(J(w?.ops ?? w).includes("/op.txt"), "another browser is still told of it", w);
  const got = await readBlob(s2, OP, sha(hb));
  ok(got === hb.toString(), "and gets its text: " + got);
  ok(J(await acct.testOps()) === had && (await seamAll(OP, {})).plain_holdings === 1, "nothing of it has gone");
  ws.ws.close();
  const del = await post(s2, OP, "/api/sync/v1/delete", { confirm: "delete", generation: 1 });
  ok(del.status === 202 && (await until(async () => (await db.prepare("SELECT state FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(OP)).first())?.state === "purged")), "Delete my synced data: taken, and done: " + del.status);
  const left = await seamAll(OP, {});
  ok(left.plain_holdings === undefined && left.e2e_chain === -1, "then none of it is stored: the account's tables are gone", left);
});

await section("files in the clear, then a key chain: they stay stored, none is served, and none lands once it has begun", async () => {
  const gateOn = (name, on) => at(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`, { method: "POST" });
  const begin = async (id, s, what, count) => {
    const before = await seamAll(id, {});
    const gr = await post(s, id, "/api/sync/v1/e2e/chain", (await account(id).genesis()).body);
    const after = await seamAll(id, {});
    ok(gr.status === 201 && after.e2e_chain === 1 && before[count] === 1 && after[count] === 1, `a key chain begins over ${what}, which stays stored: ` + J({ status: gr.status, after }));
  };
  // (over what is already there: a held blob, an upload in progress, a chunked file's manifest)
  const sh = await enabled(BH);
  const hb = Buffer.from("BH's blob in the clear");
  const bh = await objectOf(BH), readBH = () => bh.read({ account: BH, sha256: sha(hb), who: "devices" });
  ok((await putBlob(sh, hb, sha(hb))).status === 201 && typeof (await readBH()).ok?.key === "string", "(BH: a blob held at its bare SHA-256, and read)");
  const wb = await socket(sh), fid = "00000000000000b1", versions = async () => (await bh.versions({ account: BH, fid })).ok?.length;
  await wb.ask({ t: "ops", ops: [{ dseq: (await hello(wb, "00000000000000d2")).next_dseq, t: Date.now(), by: "person", op: "create", path: "/bh.bin", kind: "file", fid, sha256: sha(hb), size: hb.length }] });
  wb.ws.close();
  ok((await versions()) === 1, "(and a version of a file)");
  await begin(BH, sh, "a blob held at a bare SHA-256", "plain_holdings");
  ok((await readBH()).error?.detail?.reason === "sealed_account", "it is not served any more (conflict, sealed_account)");
  ok((await versions()) === 0, "nor listed as a version");
  const sr = await enabled(BR);
  ok((await seamAll(BR, { plant: "reservation" })).plain_reservations === 1, "(BR: an upload in progress at a bare SHA-256)");
  await begin(BR, sr, "an upload in progress at a bare SHA-256", "plain_reservations");
  const sm = await enabled(BM);
  ok((await seamAll(BM, { plant: "manifest" })).plain_files === 1, "(BM: a chunked file's manifest registered)");
  await begin(BM, sm, "a chunked file's manifest", "plain_files");
  {
    const o = await objectOf(BM), f = { account: BM, sha256: "f".repeat(64) };
    for (const [what, r] of [["read", await o.getManifest(f)], ["checked further", await o.verifyBegin(f)]]) ok(r.error?.detail?.reason === "sealed_account", `it is not ${what} any more: ` + J(r));
  }
  // (an upload that had its place before the chain began, and ends after)
  {
    const sf = await enabled(BF), o = await objectOf(BF), fb = Buffer.from("BF's upload"), r = await o.reserve({ account: BF, sha256: sha(fb), ct_sha256: sha(fb), size: fb.length });
    ok(typeof r.ok?.id === "string", "(BF: an upload has its place)");
    await begin(BF, sf, "that upload", "plain_reservations");
    const end = await o.finalize({ account: BF, id: r.ok.id, size: fb.length });
    ok(end.error?.detail?.reason === "sealed_account" && (await seamAll(BF, {})).plain_holdings === 0, "ended after the chain began: not taken: " + J(end));
  }
  // (a chunked file whose check had begun, and ends after)
  await setPlan(BV, { ...plan, max_file_bytes: 64 << 20 });
  try {
    const sv = await enabled(BV), o = await objectOf(BV), c1 = randomBytes(8 << 20), c2 = randomBytes(1 << 20), all = Buffer.concat([c1, c2]);
    for (const c of [c1, c2]) await putBlob(sv, c, sha(c));
    const reg = await post(sv, BV, "/api/sync/v1/manifest", { manifest: { v: 1, cdc: "fastcdc-gear-v1/1M/4M/8M", sha256: sha(all), size: all.length, chunks: [[sha(c1), c1.length], [sha(c2), c2.length]] } });
    const f = { account: BV, sha256: sha(all) }, b = (await o.verifyBegin(f)).ok;
    ok(reg.ok && typeof b?.attempt === "string", "(BV: a chunked file registered, its check begun)", { status: reg.status, b });
    await begin(BV, sv, "that file", "plain_files");
    const end = await o.verifyEnd({ ...f, reg: b.reg, vinc: b.vinc, mdigest: b.mdigest, attempt: b.attempt, from: b.position, to: b.to, keys: b.chunks.map((c) => c.key), sha_state: null, short: true });
    ok(end.error?.detail?.reason === "sealed_account" && (await seamAll(BV, {})).plain_files === 1, "its check ended after the chain began: not taken, and it stays stored: " + J(end));
  } finally {
    await setPlan(BV, plan);
  }
  // (a bare upload past its first check, held before its allocation, while genesis lands: refused at the allocation,
  // nothing reserved or held)
  const srr = await enabled(RR);
  const rb = Buffer.from("RR's blob, late");
  await gateOn("reserve-allocate", true);
  const late = putBlob(srr, rb, sha(rb));
  await new Promise((r) => setTimeout(r, 300));
  const g1 = await post(srr, RR, "/api/sync/v1/e2e/chain", (await account(RR).genesis()).body);
  ok(g1.status === 201, "(RR: genesis lands while the upload is held)");
  await gateOn("reserve-allocate", false);
  const lr = await late;
  const lrb = await lr.json().catch(() => ({}));
  const after = await seamAll(RR, {});
  ok(lr.status === 409 && lrb.reason === "sealed_account" && after.plain_reservations === 0 && after.plain_holdings === 0, "a bare upload held past its first check while genesis lands: refused at its allocation (409, sealed_account), nothing reserved or held: " + J({ status: lr.status, body: lrb, after }));
  // (a manifest past its first check, held before its write, while genesis lands: refused at the write, no row. Its
  // chunks, held in the clear, would refuse genesis themselves: dropped meanwhile (a seam), so the write's own check
  // is what decides; without it, the write would fail on the missing chunks instead)
  await setPlan(MR, { ...plan, max_file_bytes: 64 << 20 });
  try {
    const smr = await enabled(MR);
    const c1 = randomBytes(8 << 20), c2 = randomBytes(1 << 20), all = Buffer.concat([c1, c2]);
    for (const c of [c1, c2]) ok((await putBlob(smr, c, sha(c))).status === 201, "(MR: a chunk held, " + c.length + " bytes)");
    const m = { v: 1, cdc: "fastcdc-gear-v1/1M/4M/8M", sha256: sha(all), size: all.length, chunks: [[sha(c1), c1.length], [sha(c2), c2.length]] };
    await gateOn("manifest-write", true);
    const reg = post(smr, MR, "/api/sync/v1/manifest", { manifest: m });
    await new Promise((r) => setTimeout(r, 300));
    await seamAll(MR, { dropBare: true });
    const g2 = await post(smr, MR, "/api/sync/v1/e2e/chain", (await account(MR).genesis()).body);
    ok(g2.status === 201, "(MR: genesis lands while the manifest is held)");
    await gateOn("manifest-write", false);
    const mr = await reg;
    const mrb = await mr.json().catch(() => ({}));
    ok(mr.status === 409 && mrb.reason === "sealed_account" && (await seamAll(MR, {})).plain_files === 0, "a manifest held past its first check while genesis lands: refused at its write (409, sealed_account), no row: " + J({ status: mr.status, body: mrb }));
  } finally {
    await setPlan(MR, plan);
  }
});

await section("the sync generation: an op in flight when the synced data is deleted, and a replay after", async () => {
  const s = await enabled(P);
  const W = account(P);
  const g = await W.genesis();
  ok((await post(s, P, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const dev = "sealed-dev-p001";
  const ws = await socket(s);
  const w = await hello(ws, dev);
  const gen1 = (await db.prepare("SELECT generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(P)).first())?.generation;
  ok(gen1 === 1, "(sync generation 1)");
  // (a signed op held between its checks and its commit; meanwhile the synced data is deleted, sync is turned on
  // again (generation 2) and the same sync device comes back at the same dseq: the held op must not land there)
  const held = await signed(W, g.d, g.next, dev, w.next_dseq, { gen: 1 });
  await seam(P, { sealedHold: 12_000 });
  const sent = Date.now();
  const pending = ws.ask({ t: "sops", ops: [held] });
  await new Promise((r) => setTimeout(r, 200));
  const del = await at(SITE, "/api/sync/v1/delete", { method: "POST", headers: { cookie: s, origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete", generation: gen1 }) });
  ok(del.status === 202, "(the synced data's deletion starts while the op is held)");
  const acct = await objectOf(P);
  ok(await until(async () => { await acct.wakeNow().catch(() => {}); return (await acct.lifecycle())?.state === null; }, 8_000), "(the deletion finishes, still within the hold)");
  const s2 = await enabled(P);
  const gen2 = (await db.prepare("SELECT generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(P)).first())?.generation;
  ok(gen2 === 2, "(sync generation 2)");
  const ws2 = await socket(s2);
  const w2 = await hello(ws2, dev);
  ok(w2.next_dseq === held.dseq, `(the same sync device is back at the same dseq, ${w2.next_dseq}, before the held op's commit)`);
  const ans = await pending;
  // (until the hold is over and the held op's commit has run, whichever way it went)
  await new Promise((r) => setTimeout(r, Math.max(0, sent + 13_000 - Date.now())));
  await seam(P, { sealedHold: 0 });
  const log2 = (await ws2.ask({ t: "pull_index", after: 0 }))?.ops ?? [];
  ok(!Number.isInteger(ans?.ops?.[0]?.seq) && log2.every((o) => o.env !== held.env), "the held op lands in neither generation: refused at its commit, generation 2's log without it: " + JSON.stringify({ ans, log2: log2.length }));
  try { ws.ws.close(); } catch {}
  // (the exact generation-1 op, replayed in generation 2 at the same device and dseq; then a fresh signature)
  const replay = await ws2.ask({ t: "sops", ops: [held] });
  ok(replay?.code === "forbidden", "generation 1's exact signed op, replayed in generation 2 at the same device and dseq: forbidden: " + JSON.stringify(replay));
  const fresh = await ws2.ask({ t: "sops", ops: [await signed(W, g.d, g.next, dev, w2.next_dseq, { gen: 2 })] });
  ok(Number.isInteger(fresh?.ops?.[0]?.seq), "a fresh generation-2 signature at that dseq: accepted");
  ws2.ws.close();
});

await section("S07: a sealed op in flight when its session signs out is not committed", async () => {
  const s = await enabled(FS);
  const W = account(FS);
  const g = await W.genesis();
  ok((await post(s, FS, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const dev = "sealed-dev-f001";
  const ws = await socket(s);
  const w = await hello(ws, dev);
  const before = await signed(W, g.d, g.next, dev, w.next_dseq);
  ok(Number.isInteger((await ws.ask({ t: "sops", ops: [before] }))?.ops?.[0]?.seq), "(one op in the log)");
  // (a signed op held between its checks and its commit; meanwhile its session signs out through /auth/logout)
  const held = await signed(W, g.d, g.next, dev, w.next_dseq + 1);
  await seam(FS, { sealedHold: 1500 });
  const pending = ws.ask({ t: "sops", ops: [held] });
  await new Promise((r) => setTimeout(r, 200));
  const out = await at(SITE, "/auth/logout", { method: "POST", headers: { cookie: s, origin: SITE } });
  ok(out.status === 200, "(the op's session signs out while the op is held)");
  await pending;
  await new Promise((r) => setTimeout(r, 1600));
  await seam(FS, { sealedHold: 0 });
  // (another session of the account: the log, and the device's order)
  const s2 = await signIn(FS);
  const ws2 = await socket(s2);
  const w2 = await hello(ws2, dev);
  const log = (await ws2.ask({ t: "pull_index", after: 0 }))?.ops ?? [];
  ok(log.every((o) => o.env !== held.env) && log.some((o) => o.env === before.env), "an op held across its session's sign-out is not committed: the log has the op before it and not it");
  ok(w2.next_dseq === held.dseq, `and the device's order didn't move: its next dseq is still the held op's (${w2.next_dseq})`);
  // (a session that reaches its end during the hold, with no sign-out: refused at the commit, nothing stored)
  {
    const s3 = await signIn(FS);
    const until = Math.floor(Date.now() / 1000) + 4;
    await db.prepare("UPDATE sessions SET expires = ?1 WHERE token_hash = ?2").bind(until, createHash("sha256").update(decodeURIComponent(s3.split("=")[1])).digest("hex")).run();
    const ws3 = await socket(s3);
    const w3 = await hello(ws3, dev);
    const late = await signed(W, g.d, g.next, dev, w3.next_dseq);
    await seam(FS, { sealedHold: 6000 });
    const pend = ws3.ask({ t: "sops", ops: [late] });
    while (Date.now() < until * 1000 + 2500) await new Promise((r) => setTimeout(r, 100));
    await pend;
    await new Promise((r) => setTimeout(r, Math.max(0, until * 1000 + 3500 - Date.now())));
    await seam(FS, { sealedHold: 0 });
    const log3 = (await ws2.ask({ t: "pull_index", after: 0 }))?.ops ?? [];
    ok(log3.every((o) => o.env !== late.env), "a sealed op whose session reaches its end while it's held between its checks and its commit is not committed");
  }
  // (control: the same hold with the session kept commits)
  await seam(FS, { sealedHold: 600 });
  const kept = await ws2.ask({ t: "sops", ops: [await signed(W, g.d, g.next, dev, w2.next_dseq)] });
  await seam(FS, { sealedHold: 0 });
  ok(Number.isInteger(kept?.ops?.[0]?.seq), "control: the same hold, its session kept, is committed");
  ws2.ws.close();
});

await section("read-only, and the switch off", async () => {
  const s = await enabled(R);
  const W = account(R);
  const g = await W.genesis();
  ok((await post(s, R, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const ws = await socket(s);
  const w = await hello(ws, "sealed-dev-r001");
  await (await objectOf(R)).testReadonly();
  const ro = await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, "sealed-dev-r001", w.next_dseq)] });
  ok(ro?.code === "readonly", "a read-only account takes no sealed ops (they are content, unlike the key chain's own writes): " + JSON.stringify(ro));
  ws.ws.close();
  const so = await signIn(A, "https://off.test");
  await at("https://off.test", "/api/sync/v1/enable", { method: "POST", headers: { cookie: so, origin: "https://off.test", "content-type": "application/json" }, body: "{}" });
  const off = await socket(so, "https://off.test");
  const wo = off.status === 101 ? await hello(off, "sealed-dev-o001") : null;
  const o = wo ? await off.ask({ t: "sops", ops: [{ dseq: wo.next_dseq, head: "A".repeat(43), env: "AAAA", signer: "a".repeat(26), sig: "A".repeat(86) }] }) : null;
  ok(o?.code === "forbidden", "with SYNC_E2E off: forbidden: " + JSON.stringify(o));
  if (off.ws) off.ws.close();
});

// (this repository's release floors, the commit-time check: a sealed op admitted at its receipt, held past its signer,
// signature and hash checks while the compat floor rises above the page's release (none here), is refused stale_build
// in its commit, and nothing of the account changed: its ops, refusals, order (next_dseq) and the index's references)
await section("a sealed op held across a release floor's rise: refused stale_build at its commit, nothing changed", async () => {
  const s = await enabled(F);
  const W = account(F);
  const g = await W.genesis();
  ok((await post(s, F, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const ws = await socket(s);
  const w = await hello(ws, "sealed-dev-f001");
  const acct = await objectOf(F);
  const before = await acct.testDigest();
  ok(before && typeof before.digest === "string", "(the account's digest before)");
  await seam(F, { sealedHold: 1500 });
  const pending = ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, "sealed-dev-f001", w.next_dseq)] });
  await new Promise((r) => setTimeout(r, 300));
  // (the floor rises while the op is held: compat 1, which a page with no release is below; every cache made stale)
  await db.prepare("UPDATE client_floor SET c = 1 WHERE kind = 'compat'").run();
  await at(SITE, "/__test/floors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ advance_ms: 30_000 }) });
  const err = ws.next((m) => m.t === "error" && m.code === "stale_build");
  const [ans, stale] = await Promise.all([pending, err]);
  await seam(F, { sealedHold: 0 });
  ok(stale?.code === "stale_build" && ans === null, "the held op's commit is refused stale_build (no ack): " + JSON.stringify({ stale, ans }));
  ok(JSON.stringify(await acct.testDigest()) === JSON.stringify(before), "…and nothing changed: ops, refusals, next_dseq and index_refs as before");
  await db.prepare("UPDATE client_floor SET c = 0 WHERE kind = 'compat'").run();
  await at(SITE, "/__test/floors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ advance_ms: 30_000 }) });
  try { ws.ws.close(); } catch {}
});

// (last: it starts the site's Worker anew)
await section("encrypted sync, and the site's switch off for a while: what is stored stays, nothing in the clear is taken, and it goes on after", async () => {
  const s = await enabled(SO, SITE, false), W = account(SO), g = await W.genesis(), dev = "sealed-dev-so01";
  ok((await post(s, SO, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(its key chain)");
  const kb = Buffer.from("SO's sealed file"), ka = kaddr(kb);
  ok((await putBlob(s, kb, ka)).status === 201, "(a sealed file)");
  let ws = await socket(s);
  const n = (await hello(ws, dev)).next_dseq;
  ok(Number.isInteger((await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, dev, n, { adds: [ka] })] }))?.ops?.[0]?.seq), "(and a sealed change that names it)");
  ws.ws.close();
  const had = J(await (await objectOf(SO)).testOps()), stored = async () => { const { preflights, transitions, replays, ...rows } = await seamAll(SO, {}); return J(rows); }, counts = await stored(); // (without the three that count this run's work)
  await mf.setOptions(site(false));
  ok((await get(s, SO, "/api/sync/v1/e2e/chain?from=0")).status === 404, "the switch is off: the site has no keys' routes, so a page syncs nothing");
  const bare = Buffer.from("in the clear"), put = await putBlob(s, bare, sha(bare));
  ok(put.status === 409 && (await put.json().catch(() => ({}))).reason === "sealed_account", "and nothing in the clear is taken from this account: " + put.status);
  const now = [J(await (await objectOf(SO)).testOps()), await stored()];
  ok(now[0] === had && now[1] === counts, "all it had is stored as it was", [now[0] === had, counts, now[1]]);
  await mf.setOptions(site(true));
  const chain = await get(s, SO, "/api/sync/v1/e2e/chain?from=0"), got = await readBlob(s, SO, ka);
  ok(chain.status === 200 && got === kb.toString(), "on again: its keys and its file are there: " + J([chain.status, got]));
  ws = await socket(s);
  const n2 = (await hello(ws, dev)).next_dseq;
  ok(n2 === n + 1 && Number.isInteger((await ws.ask({ t: "sops", ops: [await signed(W, g.d, g.next, dev, n2)] }))?.ops?.[0]?.seq), "and its next change is taken", n2);
  ws.ws.close();
});

await mf.dispose();
console.log(failures ? `\n${failures} of ${count} FAILED` : `\nall ${count} passed`);
process.exit(failures ? 1 : 0);
