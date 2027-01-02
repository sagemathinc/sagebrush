// ci: web-sync.10 order=100
// The E2E key chain and the enrollment mailbox on the sync server (design/e2e-encryption.md §2, PR 2c), in Miniflare
// with real Durable Objects (SQLite). Entries, keyrings and wrappers are made here with the E2E core
// (web/workspace/e2e/core), as a device makes them, and the server checks them with the same core. Behind SYNC_E2E,
// DEV only.
//
//   node web/cloud/sync/test-e2e-chain.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrate } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what);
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
const A = "e2e2e2e2-0001-4e2e-8e2e-e2e2e2e2e201"; // the main account
const B = "e2e2e2e2-0002-4e2e-8e2e-e2e2e2e2e202"; // another account
const P = "e2e2e2e2-0003-4e2e-8e2e-e2e2e2e2e203"; // a sync-data purge, then an account purge (kind admin, as CoCalc's removed signed purge made it)
const M = "e2e2e2e2-0004-4e2e-8e2e-e2e2e2e2e204"; // the mailbox
const R = "e2e2e2e2-0005-4e2e-8e2e-e2e2e2e2e205"; // read-only
const C = "e2e2e2e2-0006-4e2e-8e2e-e2e2e2e2e206"; // the length bound
const C2 = "e2e2e2e2-0021-4e2e-8e2e-e2e2e2e2e221"; // …and a new recovery code
const H = "e2e2e2e2-0022-4e2e-8e2e-e2e2e2e2e222"; // a recovery code replaced by a device from before
const U = "e2e2e2e2-0007-4e2e-8e2e-e2e2e2e2e207"; // UTF-8 pages
const X = "e2e2e2e2-0008-4e2e-8e2e-e2e2e2e2e208"; // a reset at the hard bound
const Y = "e2e2e2e2-0009-4e2e-8e2e-e2e2e2e2e209"; // a corrupted checkpoint hash
const Z = "e2e2e2e2-000a-4e2e-8e2e-e2e2e2e2e20a"; // a corrupted checkpoint state hash
const V = "e2e2e2e2-000b-4e2e-8e2e-e2e2e2e2e20b"; // the reset bucket
const K1 = "e2e2e2e2-000c-4e2e-8e2e-e2e2e2e2e20c"; // a missing stored keyring
const K2 = "e2e2e2e2-000d-4e2e-8e2e-e2e2e2e2e20d"; // a replaced stored keyring
const K3 = "e2e2e2e2-000e-4e2e-8e2e-e2e2e2e2e20e"; // epoch 1's keyring
const K4 = "e2e2e2e2-0011-4e2e-8e2e-e2e2e2e2e211"; // a stray stored keyring before epoch 1
const O = "e2e2e2e2-000f-4e2e-8e2e-e2e2e2e2e20f"; // the reset preflight and work bucket
const Q = "e2e2e2e2-0010-4e2e-8e2e-e2e2e2e2e210"; // invalid resets, then a valid one
const G = "e2e2e2e2-0012-4e2e-8e2e-e2e2e2e2e212"; // a provisioned GPU machine (the restricted tier)
const W1 = "e2e2e2e2-0013-4e2e-8e2e-e2e2e2e2e213"; // adding a device needs a recent sign-in
const W2 = "e2e2e2e2-0014-4e2e-8e2e-e2e2e2e2e214"; // so do the other changes of who opens the account's files
const D = "e2e2e2e2-0023-4e2e-8e2e-e2e2e2e2e223"; // the recovery code's keys asked for
const SITE = "https://sagebrush.test";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" };
// (every account's plan, from the test entry's plan seam: the test_plans table, written below)
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const objects = { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } };
const ratelimits = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } } });
const listed = [A, B, P, M, R, C, U, X, Y, Z, V, K1, K2, K3, O, Q, K4, G, W1, W2, C2, H, D].join(",");
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    { ...base, name: "on", bindings: { ...shareBindings, SYNC_ACCOUNTS: listed, SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" }, durableObjects: objects, routes: ["sagebrush.test/*"], ratelimits: ratelimits("4101") },
    { ...base, name: "off", bindings: { ...shareBindings, SYNC_ACCOUNTS: listed, SYNC_TEST_PIN_MS: "1000" }, durableObjects: objects, routes: ["off.test/*"], ratelimits: ratelimits("4102") },
  ],
}));
const db = await mf.getD1Database("SHARE_DB", "on");
// (this repository's copy: sharing's migrations as every suite here applies them, both directories, test-harness.mjs)
await migrate(db);
await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
for (const a of listed.split(",")) await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, JSON.stringify(plan)).run();
const at = (origin, path, init = {}) => dispatch(mf, origin + path, { redirect: "manual", ...init });
async function signIn(id, origin = SITE) {
  const r = await at(origin, "/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
}
const hdr = (s, id, origin, extra = {}) => ({ cookie: s, origin, "x-sync-account": hashOf(id), ...extra });
const post = (s, id, path, body, origin = SITE, extra = {}) => at(origin, path, { method: "POST", headers: { ...hdr(s, id, origin, extra), "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (s, id, path, origin = SITE, extra = {}) => at(origin, path, { headers: hdr(s, id, origin, extra) });
const answer = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });
async function enabled(id, origin = SITE) {
  const s = await signIn(id, origin);
  const e = await at(origin, "/api/sync/v1/enable", { method: "POST", headers: { cookie: s, origin, "content-type": "application/json" }, body: "{}" });
  ok(e.status === 200, `enable ${id.slice(-2)} on ${origin}: ${e.status}`);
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
  W.device = async (name, kind = "browser") => {
    const did = newId();
    const sign = await keyFromSeed(random(32));
    const kem = await E.newKem();
    return { id: did, sign, kem, rec: { id: did, name, kind, sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(did, sign) };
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
  /** `nd`: the device to add (a new phone by default); `extra`: more body fields (a provisioned add's labels). */
  W.add = async (state, by, nd = null, extra = {}) => {
    nd ??= await W.device("phone");
    const draft = E.nextBody(state, ctx, "add", { device: nd.rec, pop: null, ...extra });
    const pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, nd.kem.publicRaw, pre);
    const mac = await E.respond(hpke, nd.kem, ch.enc, pre);
    await E.checkResponse(ch.secret, ch.enc, pre, mac);
    const entry = await E.sealEntry(by.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, by.sign, { device: nd.sign });
    const n = state.epoch.n;
    return { ...(await W.pack(state, entry, by, [{ kind: "device", id: nd.id }], W.secrets.get(n), n)), nd };
  };
  /** The next epoch by itself. */
  W.next = async (state, by) => {
    const ep = await W.epoch(state);
    const entry = await E.sealEntry(by.signer, E.nextBody(state, ctx, "epoch", { epoch: ep.epoch }), by.sign);
    return { ...(await W.pack(state, entry, by, [...W.devices.map((d) => ({ kind: "device", id: d.id })), { kind: "recovery", id: ctx.account }], ep.S, ep.n, ep.ring)), ep };
  };
  /** A new recovery code. */
  W.replace = async (state, by) => {
    const rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const draft = E.nextBody(state, ctx, "replace-recovery", { recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, pop: null }), pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, rk.kem.publicRaw, pre), mac = await E.respond(hpke, rk.kem, ch.enc, pre);
    const entry = await E.sealEntry(by.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, by.sign, { recovery: rk.sign });
    return { ...(await W.pack(state, entry, by, [{ kind: "recovery", id: ctx.account }], W.secrets.get(state.epoch.n), state.epoch.n)), rk };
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

await section("the switch", async () => {
  const s = await enabled(A, "https://off.test");
  for (const [m, path] of [["GET", "/api/sync/v1/e2e/chain"], ["POST", "/api/sync/v1/e2e/chain"], ["GET", "/api/sync/v1/e2e/wrapper?kind=recovery&code=stays"], ["GET", "/api/sync/v1/e2e/keyring/1"], ["POST", `/api/sync/v1/e2e/enroll/${newId()}/1`]])
    ok((await (m === "GET" ? get(s, A, path, "https://off.test") : post(s, A, path, {}, "https://off.test"))).status === 404, `off: ${m} ${path.split("?")[0]} is a 404`);
});

let sA, WA, stA;
await section("the chain: genesis, add, remove", async () => {
  sA = await enabled(A);
  WA = account(A);
  const empty = await answer(await get(sA, A, "/api/sync/v1/e2e/chain"));
  ok(empty.status === 200 && empty.entries.length === 0 && empty.head === null && empty.account === WA.ctx.account && empty.aud === AUD, "no chain yet: an empty page, the account's E2E id and audience");
  ok((await seam(A, {})).e2e_chain === -1, "no E2E table exists before the first append (made on first use)");
  const g = await WA.genesis();
  const r = await answer(await post(sA, A, "/api/sync/v1/e2e/chain", g.body));
  ok(r.status === 201 && r.seq === 0 && r.head === g.next.head, "genesis with its package is stored: " + r.status);
  stA = g.next;
  const ch = await answer(await get(sA, A, "/api/sync/v1/e2e/chain"));
  ok(ch.entries.length === 1 && ch.entries[0] === g.body.entry && ch.head.seq === 0 && ch.head.hash === stA.head, "the chain reads back byte for byte, with its head");
  const wd = await answer(await get(sA, A, `/api/sync/v1/e2e/wrapper?kind=device&id=${g.d.id}`));
  ok(wd.status === 200 && wd.wrapper === g.body.wrappers[0] && wd.epoch === 0, "the device's wrapper for epoch 0");
  const got = await E.openWrapper({ hpke, state: stA, ctx: WA.ctx, bytes: new TextEncoder().encode(wd.wrapper), me: { kind: "device", id: g.d.id, recipient: g.d.kem }, seen: () => false });
  ok(Buffer.from(got.S).equals(Buffer.from(g.ep.S)), "and it opens on the device to the epoch's secret");
  const wr = await answer(await get(sA, A, "/api/sync/v1/e2e/wrapper?kind=recovery&code=stays"));
  ok(wr.status === 200 && wr.wrapper === g.body.wrappers[1], "the recovery key's wrapper, by account alone");
  const older = await get(sA, A, "/api/sync/v1/e2e/wrapper?kind=recovery"), said = await older.json();
  ok(older.status === 409 && said.error === "reload" && !("wrapper" in said), "a page that doesn't say it knows that a code stays gets none of it, and has to be loaded again", said);
  ok((await get(sA, A, `/api/sync/v1/e2e/wrapper?kind=recovery&code=stays&id=${WA.ctx.account}`)).status === 400, "a caller's id for the recovery key is refused");
  ok((await get(sA, A, `/api/sync/v1/e2e/wrapper?kind=device&id=${newId()}`)).status === 404, "no wrapper for a device that isn't current");
  ok((await get(sA, A, "/api/sync/v1/e2e/wrapper?kind=device&id=x")).status === 400, "a malformed device id is refused");

  // an add whose package lacks the new device's wrapper is refused, and nothing is stored
  const add = await WA.add(stA, g.d);
  const bad = await answer(await post(sA, A, "/api/sync/v1/e2e/chain", { ...add.body, wrappers: [] }));
  ok(bad.status === 400 && bad.reason === "bad_package", "an add without its wrapper is refused (bad_package): " + bad.status);
  ok((await seam(A, {})).e2e_chain === 1, "and nothing of it was stored");
  ok((await answer(await post(sA, A, "/api/sync/v1/e2e/chain", { ...add.body, keyring: b64(random(44)) }))).reason === "bad_package", "nor with a keyring where no epoch needs one");
  const ar = await answer(await post(sA, A, "/api/sync/v1/e2e/chain", add.body));
  ok(ar.status === 201 && ar.seq === 1, "the add with its wrapper is stored");
  stA = add.next;
  WA.devices.push(add.nd);

  // a stale append: another add, made on the head before the one just stored
  const stale = await WA.add(g.next, g.d);
  const sr = await answer(await post(sA, A, "/api/sync/v1/e2e/chain", stale.body));
  ok(sr.status === 409 && sr.reason === "chain_fork" && !JSON.stringify(sr).includes(stale.body.entry.slice(0, 40)), "an append on an old head is refused as stale (409), with no payload in the answer");
  ok(JSON.stringify(sr.head) === JSON.stringify({ seq: add.next.seq, hash: add.next.head }), "and it carries the current head, exactly { seq, hash }");

  // remove the phone: a new epoch, its keyring, wrappers to the laptop and recovery
  const rm = await WA.remove(stA, g.d, add.nd);
  const rr = await answer(await post(sA, A, "/api/sync/v1/e2e/chain", rm.body));
  ok(rr.status === 201 && rr.seq === 2, "a removal with its keyring and every wrapper is stored");
  stA = rm.next;
  WA.secrets.set(1, rm.ep.S);
  WA.devices = rm.left;
  const k1 = await answer(await get(sA, A, "/api/sync/v1/e2e/keyring/1"));
  ok(k1.status === 200 && k1.keyring === rm.body.keyring && k1.epoch === 1 && k1.prev_ring === "" && k1.generation === stA.generation, "the current epoch's keyring row, with its metadata");
  ok((await get(sA, A, "/api/sync/v1/e2e/keyring/2")).status === 404, "no keyring for an epoch that doesn't exist");
  ok((await get(sA, A, `/api/sync/v1/e2e/wrapper?kind=device&id=${add.nd.id}`)).status === 404, "the removed device has no wrapper any more");
  const wl = await answer(await get(sA, A, `/api/sync/v1/e2e/wrapper?kind=device&id=${g.d.id}`));
  ok(wl.epoch === 1 && wl.seq === 2, "the laptop's wrapper is the new epoch's");
  const rows = await seam(A, {});
  ok(rows.e2e_wrappers === 2 && rows.e2e_keyrings === 1 && rows.e2e_chain === 3, "only the current epoch's wrappers (laptop, recovery) are kept, and the one keyring: " + JSON.stringify(rows));
});

await section("refusals: another account, binding, form", async () => {
  const sB = await enabled(B);
  const WB = account(B);
  // (an entry made for A's account, posted to B's chain)
  const fresh = account(A);
  const ga = await fresh.genesis();
  const r = await answer(await post(sB, B, "/api/sync/v1/e2e/chain", ga.body));
  ok(r.status === 400 && r.reason === "bad_form", "another account's entry is refused before anything is stored: " + r.reason);
  ok((await seam(B, {})).e2e_chain <= 0, "nothing stored for B");
  ok((await post(sB, B, "/api/sync/v1/e2e/chain", (await WB.genesis()).body, SITE, { "x-sync-account": hashOf(A) })).status === 403, "a binding to another account is refused (403)");
  ok((await get(sB, B, "/api/sync/v1/e2e/chain", SITE, { "x-sync-generation": "99" })).status === 409, "a binding to another generation is refused (409)");
  ok((await post(sB, B, "/api/sync/v1/e2e/chain", { entry: "x", extra: 1 })).status === 400, "an unknown field is refused");
  ok((await post(sB, B, "/api/sync/v1/e2e/chain", { entry: 5, wrappers: [] })).status === 400, "an entry that isn't text is refused");
  ok((await post(sB, B, "/api/sync/v1/e2e/chain", { entry: "{}", wrappers: Array(65).fill("x") })).status === 400, "more than 64 wrappers are refused");
  ok((await get(sB, B, "/api/sync/v1/e2e/chain?from=-1")).status === 400, "a bad page start is refused");
  ok((await at(SITE, "/api/sync/v1/e2e/chain", { headers: { cookie: sB } })).status === 403, "from another site (no Origin), refused");
  ok((await at(SITE, "/api/sync/v1/e2e/chain", { headers: { origin: SITE } })).status === 401, "without a session, refused");
});

await section("concurrency and restart", async () => {
  // two removals of different devices on one head: exactly one is stored
  const ad = await WA.add(stA, WA.devices[0]);
  ok((await post(sA, A, "/api/sync/v1/e2e/chain", ad.body)).status === 201, "(another device added)");
  stA = ad.next;
  WA.devices.push(ad.nd);
  const ad2 = await WA.add(stA, WA.devices[0]);
  ok((await post(sA, A, "/api/sync/v1/e2e/chain", ad2.body)).status === 201, "(and another)");
  stA = ad2.next;
  WA.devices.push(ad2.nd);
  const x = await WA.remove(stA, WA.devices[0], ad.nd), y = await WA.remove(stA, WA.devices[0], ad2.nd);
  // (each append held between its checks and its transaction, so both pass their checks on the same head)
  await seam(A, { hold: 400 });
  const both = await Promise.all([post(sA, A, "/api/sync/v1/e2e/chain", x.body), post(sA, A, "/api/sync/v1/e2e/chain", y.body)]);
  await seam(A, { hold: 0 });
  const st = both.map((r) => r.status).sort();
  const lost = await answer(both.find((r) => r.status !== 201) ?? both[1]);
  ok(st.join() === "201,409" && lost.reason === "chain_fork", "two appends checked on one head at once: the transaction's own head check stores one and refuses the other as stale: " + st.join());
  const headNow = (await answer(await get(sA, A, "/api/sync/v1/e2e/chain"))).head;
  ok(JSON.stringify(lost.head) === JSON.stringify({ seq: headNow.seq, hash: headNow.hash }), "the transaction's stale refusal carries the current head in the same { seq, hash } shape");
  const won = both[0].status === 201 ? x : y;
  stA = won.next;
  WA.secrets.set(won.ep.n, won.ep.S);
  WA.devices = won.left;
  const rows = await seam(A, {});
  ok(rows.e2e_keyrings === 2, "a second new epoch: every keyring is kept (chained keyrings): " + rows.e2e_keyrings);
  const k1again = await answer(await get(sA, A, "/api/sync/v1/e2e/keyring/1"));
  const k2 = await answer(await get(sA, A, "/api/sync/v1/e2e/keyring/2"));
  ok(k1again.status === 200 && k2.prev_ring === createHash("sha256").update(Buffer.from(k1again.keyring, "base64url")).digest("base64url"), "the earlier epoch's keyring is served, and the next one names its hash");
  // (replacing the recovery code: its new wrapper replaces the old key's, for the same recipient)
  const rk2 = await E.recoveryKeys(E.newRecoverySeed(), WA.ctx.account, WA.ctx.aud);
  const draft = E.nextBody(stA, WA.ctx, "replace-recovery", { recovery: { sign: b64(rk2.sign.raw), kem: b64(rk2.kem.publicRaw) }, pop: null });
  const pre = await E.preEntryHash(draft);
  const chg = await E.challenge(hpke, rk2.kem.publicRaw, pre);
  const mac = await E.respond(hpke, rk2.kem, chg.enc, pre);
  await E.checkResponse(chg.secret, chg.enc, pre, mac);
  const rep = await E.sealEntry(WA.devices[0].signer, { ...draft, pop: { enc: b64(chg.enc), mac: b64(mac) } }, WA.devices[0].sign, { recovery: rk2.sign });
  const rp = await WA.pack(stA, rep, WA.devices[0], [{ kind: "recovery", id: WA.ctx.account }], won.ep.S, won.ep.n);
  const wrappersBefore = (await seam(A, {})).e2e_wrappers;
  ok((await post(sA, A, "/api/sync/v1/e2e/chain", rp.body)).status === 201, "(the recovery code replaced)");
  stA = rp.next;
  ok((await seam(A, {})).e2e_wrappers === wrappersBefore && (await answer(await get(sA, A, "/api/sync/v1/e2e/wrapper?kind=recovery&code=stays"))).wrapper === rp.body.wrappers[0], "the new recovery key's wrapper replaces the old one's (one row per recipient)");
  // the object restarts: its cache is gone, and the next append replays from storage
  await (await objectOf(A)).crash().catch(() => {});
  await until(async () => (await get(sA, A, "/api/sync/v1/e2e/chain")).status === 200);
  const ch = await answer(await get(sA, A, "/api/sync/v1/e2e/chain"));
  ok(ch.head.seq === stA.seq && ch.head.hash === stA.head, "after a restart, the chain and its head are the same");
  const ad3 = await WA.add(stA, WA.devices[0]);
  ok((await post(sA, A, "/api/sync/v1/e2e/chain", ad3.body)).status === 201, "and an append after the restart is checked and stored");
  stA = ad3.next;
  WA.devices.push(ad3.nd);
  // a commit that fails after its writes: nothing is stored, and the next append is checked against storage, not a
  // cache that already counted the failed one
  const ad4 = await WA.add(stA, WA.devices[0]);
  await seam(A, { failCommit: true });
  const before = await seam(A, {});
  const failed = await post(sA, A, "/api/sync/v1/e2e/chain", ad4.body).catch(() => ({ status: 0 }));
  const after = await seam(A, {});
  ok(failed.status >= 500 || failed.status === 0, "an append whose commit fails isn't answered as stored: " + failed.status);
  ok(after.e2e_chain === before.e2e_chain && after.e2e_wrappers === before.e2e_wrappers && after.e2e_head === before.e2e_head, "and none of its rows stay");
  ok((await post(sA, A, "/api/sync/v1/e2e/chain", ad4.body)).status === 201, "the same append again is checked against storage and stored");
  stA = ad4.next;
  WA.devices.push(ad4.nd);
  const page = await answer(await get(sA, A, "/api/sync/v1/e2e/chain?from=3"));
  ok(page.from === 3 && page.entries.length === stA.seq - 2, "a page from a position");
});

await section("the length bound keeps room for removal and recovery", async () => {
  const s = await enabled(C);
  const W = account(C);
  ok((await get(s, C, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
  await seam(C, { bounds: { entries: 4, reserve: 3 } });
  const g = await W.genesis();
  ok((await post(s, C, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis, entry 0)");
  let st = g.next;
  const extra = [];
  for (let i = 0; i < 3; i++) {
    const ad = await W.add(st, g.d);
    ok((await post(s, C, "/api/sync/v1/e2e/chain", ad.body)).status === 201, `(an add, entry ${i + 1})`);
    st = ad.next;
    W.devices.push(ad.nd);
    extra.push(ad.nd);
  }
  const over = await W.add(st, g.d);
  const r = await answer(await post(s, C, "/api/sync/v1/e2e/chain", over.body));
  ok(r.status === 413 && r.max === 4, "at the bound, an ordinary transition (an add) is refused: " + r.status);
  const rm = await W.remove(st, g.d, extra[0]);
  ok((await post(s, C, "/api/sync/v1/e2e/chain", rm.body)).status === 201, "a removal still goes in, into the reserve");
  st = rm.next;
  W.devices = rm.left;
  W.secrets.set(rm.ep.n, rm.ep.S);
  const rc = await W.recover(st);
  ok((await post(s, C, "/api/sync/v1/e2e/chain", rc.body)).status === 201, "and so does a recovery");
  st = rc.next;
  W.devices.push(rc.nd);
  W.secrets.set(rc.ep.n, rc.ep.S);
  W.rk = rc.rk2;
  const rm2 = await W.remove(st, rc.nd, extra[1]);
  ok((await post(s, C, "/api/sync/v1/e2e/chain", rm2.body)).status === 201, "another removal fills the reserve's last place");
  st = rm2.next;
  W.devices = rm2.left;
  W.secrets.set(rm2.ep.n, rm2.ep.S);
  const rm3 = await W.remove(st, rc.nd, extra[2]);
  const hard = await answer(await post(s, C, "/api/sync/v1/e2e/chain", rm3.body));
  ok(hard.status === 413 && hard.max === 7, "past the reserve, nothing goes in, not even a removal: " + hard.status);
});

await section("at the length bound, a new recovery code's epoch still goes in, once", async () => {
  const s = await enabled(C2), W = account(C2), chain = "/api/sync/v1/e2e/chain";
  ok((await get(s, C2, chain)).status === 200, "(the store is made)");
  await seam(C2, { bounds: { entries: 2, reserve: 3 } });
  const g = await W.genesis();
  ok((await post(s, C2, chain, g.body)).status === 201, "(genesis)");
  const rp = await W.replace(g.next, g.d);
  ok((await post(s, C2, chain, rp.body)).status === 201, "(the code replaced: the ordinary range is full)");
  const one = await W.next(rp.next, g.d);
  ok((await post(s, C2, chain, one.body)).status === 201, "the epoch it asks for goes in, into the reserve");
  W.secrets.set(one.ep.n, one.ep.S);
  const r = await answer(await post(s, C2, chain, (await W.next(one.next, g.d)).body));
  ok(r.status === 413 && r.max === 2, "and another, which nothing asks for, doesn't: " + r.status);
});

await section("a browser in by a recovery code that was replaced since: for a week it removes none from before it", async () => {
  const s = await enabled(H), W = account(H), chain = "/api/sync/v1/e2e/chain", put = async (x) => answer(await post(s, H, chain, x.body));
  const g = await W.genesis();
  let st = g.next;
  const go = async (x) => { const r = await put(x); if (r.status === 201) { st = x.next; if (x.ep) W.secrets.set(x.ep.n, x.ep.S); if (x.left) W.devices = x.left; } return r.status; };
  ok((await put(g)).status === 201, "(genesis: the laptop)");
  const rc = await W.recover(st);
  ok((await go(rc)) === 201, "(another comes in with the recovery code)");
  W.devices.push(rc.nd);
  const ad = await W.add(st, rc.nd);
  ok((await go(ad)) === 201, "(and lets a phone in)");
  W.devices.push(ad.nd);
  ok((await go(await W.replace(st, rc.nd))) === 201, "it may replace the code: nobody from before has");
  ok((await go(await W.replace(st, g.d))) === 201, "that holds the laptop back from nothing: it was here before, and replaces it too");
  const no = [await put(await W.remove(st, rc.nd, g.d)), await put(await W.remove(st, ad.nd, g.d)), await put(await W.replace(st, rc.nd)), await put(await W.replace(st, ad.nd))];
  ok(no.every((r) => r.status === 403 && r.reason === "code_replaced"), "from then on neither it nor the phone removes the laptop, or replaces the code: " + JSON.stringify(no.map((r) => [r.status, r.reason])));
  ok((await go(await W.remove(st, rc.nd, ad.nd))) === 201, "the phone, which it let in, it may remove");
  // (one that the laptop lets in afterwards came after it, and isn't its own)
  const mine = await W.add(st, g.d);
  ok((await go(mine)) === 201, "(the laptop lets a phone of its own in)");
  W.devices.push(mine.nd);
  const its = await put(await W.remove(st, rc.nd, mine.nd));
  ok(its.status === 403 && its.reason === "code_replaced", "a phone that the laptop let in after the code was replaced, it may not: " + its.reason);
  await seam(H, { bounds: { heldMs: 0 } });
  ok((await go(await W.remove(st, rc.nd, g.d))) === 201, "a week later it may remove the laptop: the person may have lost it");
});

await section("pages are bounded in UTF-8 bytes", async () => {
  const s = await enabled(U);
  const W = account(U);
  ok((await get(s, U, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
  const g = await W.genesis();
  ok((await post(s, U, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  // (a device named in three-byte characters: its entry's UTF-8 is longer than its string)
  const nd = await W.device("€".repeat(60));
  const draft = E.nextBody(g.next, W.ctx, "add", { device: nd.rec, pop: null });
  const pre = await E.preEntryHash(draft);
  const chg = await E.challenge(hpke, nd.kem.publicRaw, pre);
  const mac = await E.respond(hpke, nd.kem, chg.enc, pre);
  await E.checkResponse(chg.secret, chg.enc, pre, mac);
  const entry = await E.sealEntry(g.d.signer, { ...draft, pop: { enc: b64(chg.enc), mac: b64(mac) } }, g.d.sign, { device: nd.sign });
  const p = await W.pack(g.next, entry, g.d, [{ kind: "device", id: nd.id }], W.secrets.get(0), 0);
  ok((await post(s, U, "/api/sync/v1/e2e/chain", p.body)).status === 201, "(an add naming a device in multibyte characters)");
  const all = (await answer(await get(s, U, "/api/sync/v1/e2e/chain"))).entries;
  const chars = all[0].length + all[1].length, bytes = Buffer.byteLength(all[0]) + Buffer.byteLength(all[1]);
  ok(bytes > chars, "(the two entries' UTF-8 is longer than their strings)");
  await seam(U, { bounds: { pageBytes: chars } });
  const page = await answer(await get(s, U, "/api/sync/v1/e2e/chain"));
  ok(page.entries.length === 1, "a page bound between the strings' length and their UTF-8 bytes holds one entry, not two: " + page.entries.length);
  await seam(U, { bounds: { pageBytes: bytes } });
  ok((await answer(await get(s, U, "/api/sync/v1/e2e/chain"))).entries.length === 2, "and at their UTF-8 bytes, both");
});


await section("a reset: recovery at the hard bound, compacting the chain", async () => {
  const s = await enabled(X);
  const W = account(X);
  ok((await get(s, X, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
  await seam(X, { bounds: { entries: 4, reserve: 2 } });
  const g = await W.genesis();
  ok((await post(s, X, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  let st = g.next;
  // (a compromised device fills the ordinary range with new epochs, then the reserve by removing its peers)
  const bad = await W.add(st, g.d);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", bad.body)).status === 201, "(the compromised device, added)");
  st = bad.next; W.devices.push(bad.nd);
  const peer = await W.add(st, g.d);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", peer.body)).status === 201, "(a peer)");
  st = peer.next; W.devices.push(peer.nd);
  const ep = await W.epoch(st);
  const epochEntry = await E.sealEntry(bad.nd.signer, E.nextBody(st, W.ctx, "epoch", { epoch: ep.epoch }), bad.nd.sign);
  const pe = await W.pack(st, epochEntry, bad.nd, [...W.devices.map((d) => ({ kind: "device", id: d.id })), { kind: "recovery", id: W.ctx.account }], ep.S, ep.n, ep.ring);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", pe.body)).status === 201, "(an epoch transition by the compromised device: the ordinary range is full)");
  st = pe.next; W.secrets.set(ep.n, ep.S);
  for (const victim of [g.d, peer.nd]) {
    const rm = await W.remove(st, bad.nd, victim);
    ok((await post(s, X, "/api/sync/v1/e2e/chain", rm.body)).status === 201, "(it removes a peer, into the reserve)");
    st = rm.next; W.devices = rm.left; W.secrets.set(rm.ep.n, rm.ep.S);
  }
  const last = await W.add(st, bad.nd);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", last.body)).status === 413, "the chain is at its hard bound: nothing ordinary goes in");
  const before = await seam(X, {});
  const head0 = (await answer(await get(s, X, "/api/sync/v1/e2e/chain"))).head;
  // refusals at the hard bound, none of which changes storage
  const same = async () => JSON.stringify(await seam(X, {})) === JSON.stringify(before);
  const byDevice = await W.reset(st, { signWith: bad.nd.sign, signer: bad.nd.signer });
  ok((await post(s, X, "/api/sync/v1/e2e/chain", byDevice.body)).status === 400 && (await same()), "a reset signed by a device is refused, nothing stored");
  const oldRk = await E.recoveryKeys(E.newRecoverySeed(), W.ctx.account, W.ctx.aud);
  const byOld = await W.reset(st, { signWith: oldRk.sign });
  ok((await post(s, X, "/api/sync/v1/e2e/chain", byOld.body)).status === 400 && (await same()), "a reset under another recovery key is refused, nothing stored");
  const offBase = await W.reset(st, { body: { prev: g.next.head } });
  ok((await post(s, X, "/api/sync/v1/e2e/chain", offBase.body)).status === 409 && (await same()), "a reset whose base isn't the stored head is refused, nothing stored");
  const good = await W.reset(st);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", { ...good.body, keyring: null })).status === 400 && (await same()), "a torn reset (no keyring) is refused, nothing stored");
  ok((await post(s, X, "/api/sync/v1/e2e/chain", { ...good.body, wrappers: good.body.wrappers.slice(0, 1) })).status === 400 && (await same()), "a torn reset (no recovery wrapper) is refused, nothing stored");
  await seam(X, { failCommit: true });
  const failed = await post(s, X, "/api/sync/v1/e2e/chain", good.body).catch(() => ({ status: 0 }));
  ok((failed.status >= 500 || failed.status === 0) && (await same()), "a reset whose commit fails leaves the old full chain");
  const r = await answer(await post(s, X, "/api/sync/v1/e2e/chain", good.body));
  ok(r.status === 201 && r.seq === head0.seq + 1, "the valid reset commits at the hard bound, at the next logical position: " + r.status);
  const rows = await seam(X, {});
  ok(rows.e2e_chain === 1 && rows.e2e_keyrings === before.e2e_keyrings + 1 && rows.e2e_checkpoint === 1 && rows.e2e_wrappers === 2, "the chain is one entry; every keyring stays, plus the new one; a checkpoint is recorded: " + JSON.stringify(rows));
  const ch = await answer(await get(s, X, "/api/sync/v1/e2e/chain"));
  ok(ch.base === r.seq && ch.head.seq === r.seq && ch.entries.length === 1, "the kept chain starts at the reset (base), and positions go on");
  st = good.next; W.devices = [good.nd]; W.rk = good.rk2; W.secrets.set(good.ep.n, good.ep.S);
  // the old devices and their wrappers and entries are gone from the new generation
  ok((await get(s, X, `/api/sync/v1/e2e/wrapper?kind=device&id=${bad.nd.id}`)).status === 404, "the compromised device has no wrapper (it isn't a device of the new generation)");
  ok((await post(s, X, "/api/sync/v1/e2e/chain", last.body)).status === 409, "a pre-reset entry is refused in the new generation");
  // the new device: its wrapper, then a walk across both generations back to epoch 0
  const wd = await answer(await get(s, X, `/api/sync/v1/e2e/wrapper?kind=device&id=${good.nd.id}`));
  const got = await E.openWrapper({ hpke, state: st, ctx: W.ctx, bytes: new TextEncoder().encode(wd.wrapper), me: { kind: "device", id: good.nd.id, recipient: good.nd.kem }, seen: () => false });
  const rowOf = async (k) => { const x = await answer(await get(s, X, `/api/sync/v1/e2e/keyring/${k}`)); return { epoch: x.epoch, generation: x.generation, suite: x.suite, prev: x.prev, prev_ring: x.prev_ring, bytes: Uint8Array.from(Buffer.from(x.keyring, "base64url")) }; };
  const s0 = await E.walkBack({ S: got.S, n: got.n, expect: st.epoch.keyring.hash, to: 0, account: W.ctx.account, row: rowOf });
  ok(Buffer.from(s0).equals(Buffer.from(W.secrets.get(0))), "the recovered device walks back across the reset to epoch 0's secret (every old live secret retained)");
  // ordinary operations go on
  const R2 = await W.add(st, good.nd);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", R2.body)).status === 201, "after the reset, an ordinary add goes in again");
  st = R2.next;
  // a restart: the compacted chain is loaded under the recorded anchor and checkpoint
  await (await objectOf(X)).crash().catch(() => {});
  await until(async () => (await get(s, X, "/api/sync/v1/e2e/chain")).status === 200);
  const R3 = await W.add(st, good.nd);
  ok((await post(s, X, "/api/sync/v1/e2e/chain", R3.body)).status === 201, "after a restart, the compacted chain is rebuilt from its checkpoint and an append is checked against it");
});

await section("a reset never draws on the appends' bucket, and only verified resets spend their own", async () => {
  const s = await enabled(V);
  const W = account(V);
  ok((await get(s, V, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
  const g = await W.genesis();
  ok((await post(s, V, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const junk = await W.add(g.next, g.d);
  // (the server's E2E clock held still, so no bucket refills however long this section takes)
  await seam(V, { freeze: true });
  // (the appends' bucket drained, as a compromised device could)
  for (let i = 0; i < 31; i++) await post(s, V, "/api/sync/v1/e2e/chain", { ...junk.body, wrappers: [] });
  ok((await post(s, V, "/api/sync/v1/e2e/chain", junk.body)).status === 429, "(the appends' bucket is drained)");
  // (five invalid resets: refused, and they spend nothing of the reset bucket, which holds four)
  const oldRk = await E.recoveryKeys(E.newRecoverySeed(), W.ctx.account, W.ctx.aud);
  const byOld = await W.reset(g.next, { signWith: oldRk.sign });
  for (let i = 0; i < 5; i++) ok((await post(s, V, "/api/sync/v1/e2e/chain", byOld.body)).status === 400, `(an invalid reset, refused ${i + 1})`);
  const good = await W.reset(g.next);
  ok((await post(s, V, "/api/sync/v1/e2e/chain", good.body)).status === 201, "the valid reset still commits: the drained appends' bucket and the invalid resets spent nothing it needs");
  // (the reset bucket itself holds four verified resets a minute: three more go in, the fifth waits)
  let st = good.next;
  W.rk = good.rk2;
  W.secrets.set(good.ep.n, good.ep.S);
  for (let i = 0; i < 3; i++) {
    const r = await W.reset(st);
    ok((await post(s, V, "/api/sync/v1/e2e/chain", r.body)).status === 201, `(a verified reset, ${i + 2} of 4)`);
    st = r.next; W.rk = r.rk2; W.secrets.set(r.ep.n, r.ep.S);
  }
  const fifth = await W.reset(st);
  ok((await post(s, V, "/api/sync/v1/e2e/chain", fifth.body)).status === 429, "a fifth verified reset within the minute waits (the reset bucket is charged only by verified resets)");
  await seam(V, { freeze: false });
});

await section("each stored keyring links to the stored one before it", async () => {
  for (const [what, fault, id] of [["missing", "drop-last", K1], ["replaced", "swap-last", K2]]) {
    const s = await enabled(id);
    const W = account(id);
    ok((await get(s, id, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
    const g = await W.genesis();
    ok((await post(s, id, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
    let st = g.next;
    const e1 = await W.epoch(st);
    const x1 = await E.sealEntry(g.d.signer, E.nextBody(st, W.ctx, "epoch", { epoch: e1.epoch }), g.d.sign);
    const p1 = await W.pack(st, x1, g.d, [{ kind: "device", id: g.d.id }, { kind: "recovery", id: W.ctx.account }], e1.S, e1.n, e1.ring);
    ok((await post(s, id, "/api/sync/v1/e2e/chain", p1.body)).status === 201, "(epoch 1, its keyring stored)");
    st = p1.next; W.secrets.set(1, e1.S);
    await seam(id, { keyrings: fault });
    const before = await seam(id, {});
    const head = (await answer(await get(s, id, "/api/sync/v1/e2e/chain"))).head;
    const e2 = await W.epoch(st);
    const x2 = await E.sealEntry(g.d.signer, E.nextBody(st, W.ctx, "epoch", { epoch: e2.epoch }), g.d.sign);
    const p2 = await W.pack(st, x2, g.d, [{ kind: "device", id: g.d.id }, { kind: "recovery", id: W.ctx.account }], e2.S, e2.n, e2.ring);
    const r = await answer(await post(s, id, "/api/sync/v1/e2e/chain", p2.body));
    const after = await seam(id, {});
    const head2 = (await answer(await get(s, id, "/api/sync/v1/e2e/chain"))).head;
    ok(r.status === 400 && r.reason === "bad_package" && JSON.stringify(after) === JSON.stringify(before) && JSON.stringify(head2) === JSON.stringify(head),
      `a signed epoch whose stored predecessor keyring is ${what} is refused, with nothing changed: ${r.status} ${r.reason}`);
    const rs = await W.reset(st);
    const rr = await answer(await post(s, id, "/api/sync/v1/e2e/chain", rs.body));
    ok(rr.status === 400 && rr.reason === "bad_package" && JSON.stringify(await seam(id, {})) === JSON.stringify(before), `and so is a valid reset on it, with nothing changed (chain, head, keyrings, wrappers, checkpoint)`);
  }
  {
    // (epoch 1 has no predecessor: a stray earlier row, as a damaged store might hold, refuses epoch 1 with nothing changed)
    const s = await enabled(K4);
    const W = account(K4);
    ok((await get(s, K4, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
    const g = await W.genesis();
    ok((await post(s, K4, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
    const e1 = await W.epoch(g.next);
    const x1 = await E.sealEntry(g.d.signer, E.nextBody(g.next, W.ctx, "epoch", { epoch: e1.epoch }), g.d.sign);
    const p1 = await W.pack(g.next, x1, g.d, [{ kind: "device", id: g.d.id }, { kind: "recovery", id: W.ctx.account }], e1.S, e1.n, e1.ring);
    // (the store is made by the first write; the stray row goes in after genesis)
    await seam(K4, { keyrings: "stray-first" });
    const before = await seam(K4, {});
    const head = (await answer(await get(s, K4, "/api/sync/v1/e2e/chain"))).head;
    const r = await answer(await post(s, K4, "/api/sync/v1/e2e/chain", p1.body));
    ok(r.status === 400 && r.reason === "bad_package" && JSON.stringify(await seam(K4, {})) === JSON.stringify(before) && JSON.stringify((await answer(await get(s, K4, "/api/sync/v1/e2e/chain"))).head) === JSON.stringify(head),
      "epoch 1 with a stray stored row before it is refused, with nothing changed: " + r.status);
  }
  {
    // (epoch 1 has no predecessor: a stray earlier row breaks the link too)
    const s = await enabled(K3);
    const W = account(K3);
    ok((await get(s, K3, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
    const g = await W.genesis();
    ok((await post(s, K3, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
    const e1 = await W.epoch(g.next);
    const x1 = await E.sealEntry(g.d.signer, E.nextBody(g.next, W.ctx, "epoch", { epoch: e1.epoch }), g.d.sign);
    const p1 = await W.pack(g.next, x1, g.d, [{ kind: "device", id: g.d.id }, { kind: "recovery", id: W.ctx.account }], e1.S, e1.n, e1.ring);
    ok((await post(s, K3, "/api/sync/v1/e2e/chain", p1.body)).status === 201 && (await seam(K3, {})).e2e_keyrings === 1, "epoch 1's keyring is stored with no predecessor");
  }
});

await section("a claimed reset's preflight: one signature check before any package work", async () => {
  const s = await enabled(O);
  const W = account(O);
  ok((await get(s, O, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
  const g = await W.genesis();
  ok((await post(s, O, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  // (a cold object: restarted, nothing replayed yet; a bad signature must not make it replay either)
  await (await objectOf(O)).crash().catch(() => {});
  await until(async () => (await get(s, O, "/api/sync/v1/e2e/chain")).status === 200);
  const c0 = await seamAll(O, {});
  // (a) a claimed reset under another key: refused at the preflight, with no transition (package) check at all
  const oldRk = await E.recoveryKeys(E.newRecoverySeed(), W.ctx.account, W.ctx.aud);
  const forged = await W.reset(g.next, { signWith: oldRk.sign });
  for (let i = 0; i < 40; i++) ok((await post(s, O, "/api/sync/v1/e2e/chain", forged.body)).status === 400, `(a claimed reset under another key, refused ${i + 1})`);
  const c1 = await seamAll(O, {});
  ok(c1.preflights === c0.preflights && c1.transitions === c0.transitions && c1.replays === c0.replays && c0.replays === 0, "an invalid recovery signature costs no replay and no countersignature, keyring or wrapper check, even on a cold object: " + JSON.stringify([c0, c1].map((c) => [c.replays, c.transitions])));
  // (c) recovery-signed resets with a torn package: each passes the preflight and is charged to the work bucket (30)
  const torn = await W.reset(g.next);
  // (the server's E2E clock held still: the bucket doesn't refill, so the first refusal comes after exactly 30)
  await seam(O, { freeze: true });
  let checked = 0, limited = null;
  for (let i = 0; i < 80 && limited === null; i++) {
    const before = await seamAll(O, {});
    const st = (await post(s, O, "/api/sync/v1/e2e/chain", { ...torn.body, keyring: null })).status;
    const after = await seamAll(O, {});
    if (st === 400) { checked++; if (after.transitions !== before.transitions + 1) limited = "unchecked 400"; }
    else if (st === 429) limited = after.transitions === before.transitions && after.preflights === before.preflights + 1 ? "ok" : "429 with a check";
    else limited = "status " + st;
  }
  ok(checked === 30, "each recovery-signed attempt with a torn package runs its package check, 30 before any wait: " + checked);
  ok(limited === "ok", "then one waits: the work bucket bounds them, and the waiting one runs no package check: " + limited);
  await seam(O, { freeze: false });
});

await section("many invalid resets don't stop the next valid one", async () => {
  const s = await enabled(Q);
  const W = account(Q);
  ok((await get(s, Q, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
  const g = await W.genesis();
  ok((await post(s, Q, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const oldRk = await E.recoveryKeys(E.newRecoverySeed(), W.ctx.account, W.ctx.aud);
  const forged = await W.reset(g.next, { signWith: oldRk.sign });
  for (let i = 0; i < 60; i++) await post(s, Q, "/api/sync/v1/e2e/chain", forged.body);
  const good = await W.reset(g.next);
  ok((await post(s, Q, "/api/sync/v1/e2e/chain", good.body)).status === 201, "(b) after 60 claimed resets with invalid signatures, the valid reset commits");
});

await section("a corrupted checkpoint is refused after a restart", async () => {
  for (const field of ["state_hash", "hash"]) {
    const id = field === "hash" ? Y : Z;
    const s = await enabled(id);
    const W = account(id);
    ok((await get(s, id, "/api/sync/v1/e2e/chain")).status === 200, "(the store is made)");
    const g = await W.genesis();
    ok((await post(s, id, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
    const rs = await W.reset(g.next);
    ok((await post(s, id, "/api/sync/v1/e2e/chain", rs.body)).status === 201, "(a reset)");
    W.secrets.set(rs.ep.n, rs.ep.S);
    await seam(id, { corrupt: field });
    await (await objectOf(id)).crash().catch(() => {});
    await until(async () => (await get(s, id, "/api/sync/v1/e2e/chain")).status === 200);
    W.devices = [rs.nd];
    const ad = await W.add(rs.next, rs.nd);
    const r = await answer(await post(s, id, "/api/sync/v1/e2e/chain", ad.body));
    ok(r.status >= 400 && r.status !== 409 && r.error === "unavailable", `a checkpoint whose ${field} doesn't verify: the store refuses to build on it: ${r.status} ${r.error}`);
  }
});

await section("read-only accounts still change their chain", async () => {
  const s = await enabled(R);
  const W = account(R);
  const g = await W.genesis();
  ok((await post(s, R, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  // (the plan lapses: its plan, now without sync, asked again at once (the account object's testReplan), makes the
  // account read-only)
  await db.prepare("UPDATE test_plans SET plan = ?2 WHERE account_id = ?1").bind(R, JSON.stringify({ ...plan, sync: { ...plan.sync, enabled: false } })).run();
  const n = await (await objectOf(R)).testReplan();
  const st = await answer(await at(SITE, "/api/sync/v1/status", { headers: { cookie: s, origin: SITE } }));
  ok(n?.sync?.enabled === false && st.state === "readonly", "the account is read-only now: " + JSON.stringify(n?.sync) + " " + st.state);
  const ad = await W.add(g.next, g.d);
  ok((await post(s, R, "/api/sync/v1/e2e/chain", ad.body)).status === 201, "and a key-chain change still goes through (a safety action)");
  ok((await post(s, R, `/api/sync/v1/e2e/enroll/${newId()}/1`, { msg: "m" })).status === 201, "and so does the enrollment mailbox");
});

await section("the enrollment mailbox", async () => {
  const s = await enabled(M);
  const S1 = newId();
  const put = (sess, ph, msg) => post(s, M, `/api/sync/v1/e2e/enroll/${sess}/${ph}`, { msg });
  const read = (sess, ph) => get(s, M, `/api/sync/v1/e2e/enroll/${sess}/${ph}`);
  ok((await put(S1, 2, "m2")).status === 404, "phase 2 of a session that doesn't exist is refused");
  const p1 = await answer(await put(S1, 1, "m1"));
  ok(p1.status === 201 && p1.expires > Date.now() + 9 * 60_000, "phase 1 opens the session, for 10 minutes");
  ok((await put(S1, 3, "m3")).status === 400, "phase 3 before phase 2 is refused (order)");
  ok((await answer(await read(S1, 1))).msg === "m1", "phase 1 reads back");
  ok((await read(S1, 2)).status === 404, "phase 2 isn't there yet");
  const dup = await Promise.all([put(S1, 2, "a"), put(S1, 2, "b")]);
  ok(dup.map((r) => r.status).sort().join() === "201,400", "two posts of one phase at once: one is kept");
  ok((await put(S1, 1, "again")).status === 400, "a phase is written once");
  ok((await post(s, M, `/api/sync/v1/e2e/enroll/${S1}/6`, { msg: "x" })).status === 404 && (await post(s, M, `/api/sync/v1/e2e/enroll/${S1.toUpperCase()}/1`, { msg: "x" })).status === 404, "phases past 5 and non-canonical ids are not routes");
  ok((await put(newId(), 1, "x".repeat(16 << 10) + "x")).status === 400, "a message over 16 KiB is refused");
  // expiry: the server's clock moves past the deadline, and a read with no write in between is refused
  await seam(M, { shift: 11 * 60_000 });
  ok((await read(S1, 1)).status === 404, "after its deadline a session's messages aren't served (no sweep needed)");
  ok((await put(S1, 3, "late")).status === 404, "nor written");
  ok((await put(S1, 1, "reopen")).status === 404, "and its id can't be opened again (its rows stay, refusing it)");
  await seam(M, { shift: 0 });
  // the live-session bound
  const opened = [];
  for (let i = 0; i < 16; i++) opened.push((await put(newId(), 1, "m")).status);
  ok(opened.filter((x) => x === 201).length === 15 || opened.every((x) => x === 201), "(sessions opened up to the bound)");
  ok((await put(newId(), 1, "m")).status === 413, "a 17th live session is refused");
  // (asking which browsers wait counts as reading the mailbox does)
  await seam(M, { freeze: true });
  const asked = [], waiting = () => get(s, M, "/api/sync/v1/e2e/enroll");
  for (let i = 0; i < 260 && asked.at(-1) !== 429; i++) asked.push((await waiting()).status);
  ok(asked.length > 200 && asked.at(-1) === 429 && asked.slice(0, -1).every((x) => x === 200) && (await read(S1, 1)).status === 429, "asking which browsers wait, too often: told to wait, and so are the mailbox's reads", { n: asked.length, last: asked.at(-1) });
  await seam(M, { freeze: false });
});

await section("the provisioned tier: the store refuses what a provisioned key signs", async () => {
  // (notes provisioned-machine-enrollment r12.1 §1, r3: the server's chain store replays with the same core, so a
  //  service that relays an entry its machine signed, or makes one, can't get it stored)
  const s = await enabled(G), W = account(G);
  const g = await W.genesis();
  ok((await answer(await post(s, G, "/api/sync/v1/e2e/chain", g.body))).status === 201, "genesis");
  const gpu = await W.device("gpu-a100-3f2c", "provisioned");
  const labels = { reservation: "rsv_01JD8Y3Q", instance: "runpod:7f3a9c", retire_on: E.RETIRE_ON, approved: "start" };
  // (an add made by hand, with no package: the device side's own check refuses these before posting)
  const rawAdd = async (state, by, nd) => {
    const draft = E.nextBody(state, W.ctx, "add", { device: nd.rec, pop: null });
    const pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, nd.kem.publicRaw, pre);
    const entry = await E.sealEntry(by.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(await E.respond(hpke, nd.kem, ch.enc, pre)) } }, by.sign, { device: nd.sign });
    return { entry: text(entry), keyring: null, wrappers: [] };
  };
  ok((await answer(await post(s, G, "/api/sync/v1/e2e/chain", await rawAdd(g.next, g.d, gpu)))).reason === "bad_form", "a provisioned add without its labels is refused (bad_form)");
  const add = await W.add(g.next, g.d, gpu, { provisioned: labels });
  const ar = await answer(await post(s, G, "/api/sync/v1/e2e/chain", add.body));
  ok(ar.status === 201 && ar.seq === 1, "the laptop's add of the machine, with its labels, is stored: " + ar.status);
  W.devices.push(gpu);
  const wg = await answer(await get(s, G, `/api/sync/v1/e2e/wrapper?kind=device&id=${gpu.id}`));
  ok(wg.status === 200 && wg.epoch === 0, "the machine has its epoch wrapper, like any device");
  // (the machine signs: an add, a removal of the laptop, an epoch; each refused, nothing stored)
  const phone = await rawAdd(add.next, gpu, await W.device("phone"));
  const ep = await W.epoch(add.next);
  const rmLaptop = await E.sealEntry(gpu.signer, E.nextBody(add.next, W.ctx, "remove", { remove: g.d.id, epoch: ep.epoch }), gpu.sign);
  const epoch = await E.sealEntry(gpu.signer, E.nextBody(add.next, W.ctx, "epoch", { epoch: ep.epoch }), gpu.sign);
  const refused = [];
  for (const [what, body] of [["add", phone], ["remove", { entry: text(rmLaptop), keyring: b64(ep.ring.bytes), wrappers: [] }], ["epoch", { entry: text(epoch), keyring: b64(ep.ring.bytes), wrappers: [] }]]) {
    const r = await answer(await post(s, G, "/api/sync/v1/e2e/chain", body));
    if (r.status !== 400 || r.reason !== "provisioned_signer") refused.push([what, r.status, r.reason]);
  }
  const ch = await answer(await get(s, G, "/api/sync/v1/e2e/chain"));
  ok(refused.length === 0 && ch.entries.length === 2 && ch.head.hash === add.next.head, "the machine's add, removal and epoch are each refused (provisioned_signer); the chain is still [genesis, add]", refused);
  // (the laptop removes it: the next epoch, wrappers to the laptop and recovery only)
  const rm = await W.remove(add.next, g.d, gpu);
  const rr = await answer(await post(s, G, "/api/sync/v1/e2e/chain", rm.body));
  ok(rr.status === 201 && (await get(s, G, `/api/sync/v1/e2e/wrapper?kind=device&id=${gpu.id}`)).status === 404, "the laptop's removal of the machine is stored, and the machine has no wrapper any more");
});

await section("beginning the chain, and changing its devices or recovery code, needs a recent sign-in", async () => {
  // (two accounts: an account may append 30 times a minute)
  for (const id of [W1, W2]) {
  const s = await enabled(id), W = account(id), chain = "/api/sync/v1/e2e/chain";
  const row = createHash("sha256").update(s.split("=")[1]).digest("hex");
  const signedIn = async (ago) => db.prepare("UPDATE sessions SET reauth_ms = ?2 WHERE token_hash = ?1").bind(row, ago === null ? null : Date.now() - ago).run();
  const append = async (body) => { const r = await post(s, id, chain, body); return { status: r.status, text: await r.text() }; };
  const length = async () => (await answer(await get(s, id, chain))).entries.length;
  const MIN = 60_000, WANT = { error: "fresh_auth_required", max_age_ms: 15 * MIN, reauth: "/auth/login?reauth=1" };
  const STALE = [[null, "never confirmed"], [15 * MIN + 2000, "confirmed over 15 minutes ago"], [-6 * MIN, "dated ahead"]];
  // (`what` with the sign-in stale in each way, then confirmed: the same bytes)
  const needs = async (what, body) => {
    const n = await length();
    for (const [ago, how] of STALE) {
      await signedIn(ago);
      const r = await append(body);
      ok(r.status === 401 && JSON.stringify(JSON.parse(r.text)) === JSON.stringify(WANT) && (await length()) === n, `${what}, the sign-in ${how}: 401, the site's one answer, nothing stored (${r.status} ${r.text})`);
    }
    await signedIn(14 * MIN);
    ok((await append(body)).status === 201 && (await length()) === n + 1, `${what}: the same bytes, the sign-in confirmed 14 minutes ago: stored`);
  };
  const g = await W.genesis();
  if (id === W1) await needs("turning encryption on", g.body);
  else ok((await append(g.body)).status === 201, "(another account's chain)");
  let state = g.next, by = g.d;
  const labels = { reservation: "rsv_01JD8Y3Q", instance: null, retire_on: null, approved: "card" };
  for (const kind of id === W1 ? ["browser", "app", "cli", "vm", "computer", "provisioned"] : ["browser"]) {
    const nd = await W.device("new " + kind, kind), add = await W.add(state, by, nd, kind === "provisioned" ? { provisioned: labels } : {});
    await needs(`adding a ${kind}`, add.body);
    state = add.next;
    W.devices.push(nd);
  }
  // (a stale or a bad add is refused as what it is, so the person isn't asked to sign in for nothing)
  await signedIn(null);
  const late = await W.add(g.next, g.d);
  ok((await append(late.body)).status === 409, "an add at a head that moved: 409, not a sign-in");
  if (id === W1) continue;
  const rm = await W.remove(state, by, W.devices[1]);
  await needs("removing a device", rm.body);
  state = rm.next;
  W.secrets.set(rm.ep.n, rm.ep.S);
  W.devices = rm.left;
  const rk2 = await E.recoveryKeys(E.newRecoverySeed(), W.ctx.account, W.ctx.aud);
  const draft = E.nextBody(state, W.ctx, "replace-recovery", { recovery: { sign: b64(rk2.sign.raw), kem: b64(rk2.kem.publicRaw) }, pop: null }), pre = await E.preEntryHash(draft);
  const ch = await E.challenge(hpke, rk2.kem.publicRaw, pre), mac = await E.respond(hpke, rk2.kem, ch.enc, pre);
  const rep = await E.sealEntry(by.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, by.sign, { recovery: rk2.sign });
  const rp = await W.pack(state, rep, by, [{ kind: "recovery", id: W.ctx.account }], rm.ep.S, rm.ep.n);
  await needs("replacing the recovery code", rp.body);
  W.rk = rk2;
  const nx = await W.next(rp.next, by);
  await needs("beginning the next epoch", nx.body);
  W.secrets.set(nx.ep.n, nx.ep.S);
  const rec = await W.recover(nx.next);
  await needs("recovering", rec.body);
  W.rk = rec.rk2;
  W.secrets.set(rec.ep.n, rec.ep.S);
  const reset = await W.reset(rec.next), n = await length();
  for (const [ago, how] of STALE) {
    await signedIn(ago);
    const r = await append(reset.body);
    ok(r.status === 401 && JSON.stringify(JSON.parse(r.text)) === JSON.stringify(WANT) && (await length()) === n, `a reset, the sign-in ${how}: 401, the site's one answer, nothing stored (${r.status} ${r.text})`);
  }
  await signedIn(14 * MIN);
  ok((await append(reset.body)).status === 201 && (await length()) === 1, "a reset: the same bytes, the sign-in confirmed 14 minutes ago: stored, the chain begins at it");
  }
});

await section("asking for the keys that the recovery code opens", async () => {
  const s = await enabled(D), W = account(D), g = await W.genesis(), HOUR = 3_600_000, DAY = 24 * HOUR;
  const row = createHash("sha256").update(s.split("=")[1]).digest("hex"), signedIn = async (ago) => db.prepare("UPDATE sessions SET reauth_ms = ?2 WHERE token_hash = ?1").bind(row, ago === null ? null : Date.now() - ago).run();
  const ask = async () => answer(await get(s, D, "/api/sync/v1/e2e/wrapper?kind=recovery&code=stays")), asks = async () => (await answer(await get(s, D, "/api/sync/v1/e2e/enroll"))).code_asks;
  ok((await ask()).status === 404 && (await seam(D, {})).e2e_code_asks === -1, "no key chain: nothing is given, and nothing written");
  ok((await post(s, D, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  ok((await asks()) === undefined, "nobody asked yet: nothing is told");
  for (const [ago, how] of [[null, "never confirmed"], [15 * 60_000 + 2000, "confirmed over 15 minutes ago"]]) {
    await signedIn(ago);
    const r = await ask();
    ok(r.status === 401 && r.error === "fresh_auth_required" && !("wrapper" in r) && (await asks()) === undefined, `the sign-in ${how}: refused, and nothing is told`, r);
  }
  ok((await answer(await get(s, D, `/api/sync/v1/e2e/wrapper?kind=device&id=${g.d.id}`))).status === 200 && (await asks()) === undefined, "a device's own wrapper needs no new sign-in, and isn't told");
  await signedIn(0);
  await seam(D, { failCommit: true });
  const failed = await get(s, D, "/api/sync/v1/e2e/wrapper?kind=recovery&code=stays"), said = await failed.text();
  ok(failed.status >= 500 && !said.includes(g.body.wrappers[1].slice(0, 40)) && (await asks()) === undefined, "it can't be written down: no answer with the keys: " + failed.status);
  const one = await ask(), told = await asks();
  ok(one.status === 200 && one.wrapper === g.body.wrappers[1] && JSON.stringify(told) === JSON.stringify([{ at: one.asked, last: one.asked, n: 1 }]), "asked for, and the chain has no change after it: told, with its time: " + JSON.stringify(told));
  await (await objectOf(D)).crash().catch(() => {});
  ok(JSON.stringify(await asks()) === JSON.stringify(told), "…still after the object began anew");
  for (let i = 0; i < 24; i++) await ask();
  const many = await asks();
  ok(many.length === 1 && many[0].at === one.asked && many[0].n === 25 && many[0].last > many[0].at, "asked 25 times within an hour: told as one, with the first and the last time and how often: " + JSON.stringify(many));
  await seam(D, { shift: 59 * 60_000 });
  await ask();
  await seam(D, { shift: 62 * 60_000 });
  await ask();
  const hours = await asks();
  ok(hours.length === 2 && hours[0].at === one.asked && hours[0].n === 26 && hours[1].n === 1 && hours[1].at > one.asked + HOUR, "an hour after the first: one of its own, also where others came shortly before: " + JSON.stringify(hours));
  await seam(D, { shift: 29 * DAY });
  ok((await asks()).length === 2, "29 days later: still told");
  await seam(D, { shift: 31 * DAY });
  ok((await asks()) === undefined, "31 days later: no more");
  await ask();
  ok((await asks()).length === 1 && (await seam(D, {})).e2e_code_asks === 1, "…and the next one leaves no older row stored");
});

await section("deleting the synced data keeps the chain; deleting the account doesn't", async () => {
  const s = await enabled(P);
  const W = account(P);
  const g = await W.genesis();
  ok((await post(s, P, "/api/sync/v1/e2e/chain", g.body)).status === 201, "(genesis)");
  const ad = await W.add(g.next, g.d);
  ok((await post(s, P, "/api/sync/v1/e2e/chain", ad.body)).status === 201, "(an add)");
  ok((await post(s, P, `/api/sync/v1/e2e/enroll/${newId()}/1`, { msg: "m" })).status === 201, "(a mailbox message)");
  const gen = (await db.prepare("SELECT generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(P)).first())?.generation;
  const del = await at(SITE, "/api/sync/v1/delete", { method: "POST", headers: { cookie: s, origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete", generation: gen }) });
  ok(del.status === 202, "the synced data's deletion starts: " + del.status);
  ok((await get(s, P, "/api/sync/v1/e2e/chain")).status === 409 || (await get(s, P, "/api/sync/v1/e2e/chain")).status === 403, "while it runs, the chain is refused");
  const acct = await objectOf(P);
  ok(await until(async () => { await acct.wakeNow().catch(() => {}); return (await acct.lifecycle())?.state === null; }, 30_000), "the deletion finishes");
  const kept = await seam(P, {});
  ok(kept.e2e_chain === 2 && kept.e2e_head === 1 && kept.e2e_wrappers >= 2 && kept.e2e_mailbox === -1, "the chain, its head and its current wrappers stay; the mailbox goes: " + JSON.stringify(kept));
  const offChain = await get(s, P, "/api/sync/v1/e2e/chain");
  ok(offChain.status === 409 || offChain.status === 403, "with sync off, a request bound to the deleted generation is refused: " + offChain.status);
  const plain = await answer(await at(SITE, "/api/sync/v1/e2e/chain", { headers: { cookie: s, origin: SITE } }));
  ok(plain.head?.seq === 1 && plain.head.hash === ad.next.head, "with sync off, the account's devices still read their chain: " + JSON.stringify(plain.head));
  const s2 = await enabled(P);
  const ch = await answer(await get(s2, P, "/api/sync/v1/e2e/chain"));
  ok(ch.head?.seq === 1 && ch.head.hash === ad.next.head, "sync on again (a new generation): the same chain and head, so every device's pin still holds");
  ok((await get(s2, P, "/api/sync/v1/e2e/wrapper?kind=recovery&code=stays")).status === 200, "and recovery's wrapper is still there");
  // the account is deleted (an admin purge: CoCalc's signed /api/admin/purge made one and is removed; an account object
  // already in that state still finishes it): every E2E row goes
  ok((await acct.purge({ request_id: crypto.randomUUID(), kind: "admin" }))?.state === "deleting", "(the account is deleted)");
  ok(await until(async () => { await acct.wakeNow().catch(() => {}); return (await acct.lifecycle())?.state === null && (await acct.lifecycle())?.deleted === true; }, 30_000), "the account's deletion finishes");
  const gone = await seam(P, {});
  ok(Object.values(gone).every((n) => n === -1), "no E2E table is left: " + JSON.stringify(gone));
  const none = await acct.e2eChain({ account: P, from: 0 });
  ok(none.error?.code === "forbidden", "and a deleted account has no chain to read: " + JSON.stringify(none));
});

await mf.dispose();
console.log(failures ? `\n${failures} of ${count} FAILED` : `\nall ${count} passed`);
process.exit(failures ? 1 : 0);
