// ci: web-sync.13 order=42
// The key chain of an account that never turned workspace sync on, and may not, as My files needs it: begun and read where
// cloud volumes are on, by the accounts listed for it, only in the account's own object; one that may only sync gets a 404 on
// every route of the chain, and one that has only the chain nothing of sync; the list of new browsers that wait to be answered; and the
// account's deletion, which leaves none of it. Miniflare with real Durable Objects.
//
//   node web/cloud/sync/test-my-files-chain.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage } from "../../workspace/e2e/volume-key.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what);
  if (!cond) failures++;
}
const J = JSON.stringify;
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));
const text = (b) => new TextDecoder().decode(b);
const A = "f11e5000-0001-4e2e-8e2e-e2e2e2e2e201", B = "f11e5000-0002-4e2e-8e2e-e2e2e2e2e202", OUT = "f11e5000-0003-4e2e-8e2e-e2e2e2e2e203", SYNCS = "f11e5000-0004-4e2e-8e2e-e2e2e2e2e204";
const CHAIN = "/api/sync/v1/e2e/chain", ENROLL = "/api/sync/v1/e2e/enroll";

/** An account's first device and its genesis, made as a browser makes them. */
async function genesis(id) {
  const ctx = { aud: "https://dev.sagebrush.space", account: e2eIdOf(id) };
  const did = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(), signer = E.deviceSigner(did, sign);
  const rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), S = E.newEpochSecret();
  const body = E.nextBody(null, ctx, "genesis", {
    device: { id: did, name: "Chrome on Linux", kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) },
    recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null },
  });
  const entry = await E.sealEntry(signer, body, sign, { recovery: rk.sign }), { state } = await E.applyChainEntry(null, entry, ctx), wrappers = [];
  for (const recipient of [{ kind: "device", id: did }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state, ctx, sender: { id: did, sign }, recipient, n: 0, S })));
  return { ctx, id: did, sign, append: { entry: text(entry), keyring: null, wrappers } };
}

const rate = (ns) => ({ namespace_id: ns, simple: { limit: 1_000_000, period: 60 } });
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
// (two lists with nobody on both: A and B may begin a chain, SYNCS may sync)
const drive = await startCloud({ accounts: [A, B, SYNCS], cloud: true, bindings: { SYNC_ACCOUNTS: SYNCS, CLOUD_ACCOUNTS: `${A},${B}`, SYNC_E2E: "1", CLOUD_CLI: "1", CLOUD_CLI_JOIN: "1", ...R2 }, limits: { CLOUD_DEVICE_IP: rate("71401"), CLOUD_DEVICE_FAIL: rate("71402") } });
const plain = await startCloud({ accounts: [A], bindings: { SYNC_E2E: "1" } });
try {
  const caller = (c) => async (s, method, path, body, headers = {}) => {
    const r = await c.fetchAt(c.url, path, { method, headers: { ...(s ? { cookie: s } : {}), origin: c.url, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, ...(body === undefined ? {} : { body: J(body) }) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const call = caller(drive), elsewhere = caller(plain);
  const tables = async (c, id) => Object.fromEntries(Object.entries(await (await c.fetchAt(c.url, "/__test/e2e?account=" + id, { method: "POST", body: "{}" })).json() ?? {}).filter(([k]) => k.startsWith("e2e_")));

  // ---- where there are no cloud volumes: sync first, as before
  {
    const s = await plain.signIn(A), g = await genesis(A);
    const read = await elsewhere(s, "GET", CHAIN), begun = await elsewhere(s, "POST", CHAIN, g.append);
    ok(read.status === 403 && begun.status === 403 && begun.message === "turn on sync first", `no cloud volumes, sync never on: no chain read or begun (${read.status} ${begun.status} ${begun.message})`);
    ok(Object.values(await tables(plain, A)).every((n) => n === -1), "and nothing was stored");
  }

  // ---- a chain without sync
  const s = await drive.signIn(A), g = await genesis(A);
  const empty = await call(s, "GET", CHAIN);
  ok(empty.status === 200 && empty.head === null && empty.entries.length === 0 && empty.account === g.ctx.account, `sync never on: the account reads that it has no chain (${empty.status})`);
  ok(Object.values(await tables(drive, A)).every((n) => n === -1), "reading makes no table");
  const bound = [await call(s, "GET", CHAIN, undefined, { "x-sync-account": hashOf(A) }), await call(s, "GET", CHAIN, undefined, { "x-sync-generation": "1" })];
  ok(bound[0].status === 403 && bound[1].status === 409, `a request bound to a generation of sync there never was: refused (${bound.map((r) => r.status)})`);
  const theirs = await call(s, "POST", CHAIN, (await genesis(B)).append);
  ok(theirs.status === 400 && (await call(s, "GET", CHAIN)).head === null, `another account's first entry: refused (${theirs.status} ${theirs.reason})`);
  const first = await call(s, "POST", CHAIN, g.append), now = await call(s, "GET", CHAIN);
  ok(first.status === 201 && now.entries?.[0] === g.append.entry && now.head.seq === 0, `its own begins the chain (${first.status} ${first.message ?? ""})`);
  const again = await call(s, "POST", CHAIN, (await genesis(A)).append);
  ok(again.status === 400 && (await call(s, "GET", CHAIN)).entries[0] === g.append.entry, `a second first entry: refused, the first kept (${again.status})`);
  ok((await call(await drive.signIn(B), "GET", CHAIN)).head === null, "another account sees nothing of it");
  const out = await call(await drive.signIn(OUT), "GET", CHAIN);
  ok(out.status === 404 && !out.entries, `an account on no list: a 404 (${out.status})`);

  // ---- who may begin a chain, and who may sync, are two lists
  {
    const x = newId(), vid = "a".repeat(26), hash = "0".repeat(64);
    const routes = [["GET", "chain"], ["GET", "wrapper?kind=recovery"], ["GET", "keyring/1"], ["GET", "volume-key"], ["GET", "volume-key/" + vid], ["PUT", "volume-key/" + vid, {}], ["GET", "enroll-cli"], ["POST", "enroll-cli", { session: x, access_hash: hash }], ["POST", `enroll-cli/${x}/cancel`, {}], ["GET", "enroll"], ["GET", `enroll/${x}/1`], ["POST", `enroll/${x}/2`, { msg: "hello" }], ["POST", "chain", {}]];
    const each = async (s) => { const said = []; for (const [m, p, b] of routes) { const r = await call(s, m, "/api/sync/v1/e2e/" + p, b); said.push([`${m} ${p.replace(x, "<id>")}`, r.status, r.error, r.message]); } return said; };
    const syncs = await drive.signIn(SYNCS), ours = await each(s), theirs = await each(syncs);
    // (what is refused is refused for what was asked, in the route's own words)
    ok(ours.every(([, status, error, message]) => status !== 403 && !(status === 404 && error === "not found") && !/isn't enabled/.test(message ?? "")), `it may not sync, and every route of the chain answers it ${J(ours)}`);
    ok(theirs.every(([, status, error]) => status === 404 && error === "not found"), `one that may only sync: the same 404 on every one ${J(theirs)}`);
    ok(Object.values(await tables(drive, SYNCS)).every((n) => n === -1), "and nothing was stored for it");
    // (nothing of sync comes with the chain)
    const up = { upgrade: "websocket" }, doc = `/api/sync/v1/doc/${hashOf(A)}/0123456789ab`, addr = "a".repeat(64);
    const sync = [["GET", "/api/sync/v1/account", undefined, up], ["GET", doc, undefined, up], ["POST", "/api/sync/v1/enable", {}], ["POST", "/api/sync/v1/delete", { confirm: "delete", generation: 1 }], ["POST", "/api/sync/v1/blobs/check", { blobs: [] }], ["GET", "/api/sync/v1/compat"], ["GET", "/api/sync/v1/versions"], ["GET", "/api/sync/v1/grants"], ["GET", "/api/sync/v1/manifest/" + addr], ["POST", "/api/sync/v1/index/rebuild", {}]], got = [];
    for (const [m, p, b, more] of sync) got.push([`${m} ${p}`, (await call(s, m, p, b, more)).status]);
    ok(got.every(([, status]) => status === 403), `it gets nothing of sync, also with a chain: no socket, document, upload or grant ${J(got)}`);
    const st = [await call(s, "GET", "/api/sync/v1/status"), await call(syncs, "GET", "/api/sync/v1/status")];
    ok(st[0].available === false && st[1].available === true && (await drive.enable(syncs)).status === 200, `only the other may turn sync on ${J(st.map((x) => x.available))}`);
  }

  // ---- its volumes are open to an account on either list, and to no other
  const door = []; for (const id of [B, SYNCS, OUT]) { const r = await call(await drive.signIn(id), "GET", "/api/cloud/v1/token"); door.push([r.status, !!r.token]); }
  ok(J(door) === "[[200,true],[200,true],[404,false]]", `cloud volumes: for one that may begin a chain, one that may sync, and not for one on no list ${J(door)}`);

  // ---- its device opens the account's volumes, a session alone doesn't
  const asked = await call(s, "GET", "/api/cloud/v1/token");
  ok(asked.status === 200 && asked.challenge && !asked.token, "with a chain, a cloud token wants a device's signature");
  const token = await call(s, "POST", "/api/cloud/v1/token", { device: g.id, challenge: asked.challenge, sig: b64(await g.sign.sign(cloudTokenMessage({ ...g.ctx, challenge: asked.challenge, signer: g.id }))) });
  ok(token.status === 200 && typeof token.token === "string", `the device's signature gets one (${token.status})`);
  const made = await call(s, "POST", "/api/cloud/v1/volumes", { sealed_meta: "", config: Buffer.from("config").toString("base64"), key_commitment: "none" }, { authorization: "Bearer " + token.token });
  const auth = { authorization: "Bearer " + token.token };
  const files = await call(s, "GET", `/api/cloud/v1/volumes/${made.vid}/keys`, undefined, auth);
  ok(made.status === 201 && files.status === 200 && files.keys?.length === 0, `a volume is made with no key file (${made.status} ${J(files.keys)})`);
  const db = await drive.mf.getD1Database("SHARE_DB", "sync");
  const age = (ms) => db.prepare("UPDATE sessions SET reauth_ms = reauth_ms - ?2 WHERE token_hash = ?1").bind(createHash("sha256").update(s.split("=")[1]).digest("hex"), ms).run();

  // ---- the volume's key in the chain
  const store = async (vid) => {
    const sealed = new Uint8Array(SEALED_VOLUME_KEY).fill(7), commitment = b64(random(32));
    sealed[0] = 1;
    const row = { key_gen: 1, recipient_kind: "account-epoch", recipient_id: "0", alg: 1, commitment, signer: g.id };
    const msg = await volumeKeyPutMessage({ account: g.ctx.account, chainGeneration: now.head.generation ?? now.generation ?? now.head.hash, vid, keyGen: 1, recipientKind: "account-epoch", recipientId: "0", alg: 1, sealed, commitment, signer: g.id });
    return call(s, "PUT", "/api/sync/v1/e2e/volume-key/" + vid, { ...row, sealed: b64(sealed), sig: b64(await g.sign.sign(msg)) });
  };
  ok(J(await call(s, "GET", "/api/sync/v1/e2e/volume-key")) === J({ status: 200, volumes: [] }), "no volume has a key in the chain yet");
  const kept = await store(made.vid);
  ok(kept.status === 201 && J((await call(s, "GET", "/api/sync/v1/e2e/volume-key")).volumes) === J([{ vid: made.vid, epoch: 0 }]), `its key stored: listed, with the epoch it is sealed for (${kept.status} ${kept.message ?? ""})`);
  ok(J((await call(await drive.signIn(B), "GET", "/api/sync/v1/e2e/volume-key")).volumes) === "[]", "another account sees none of them");
  await age(16 * 60_000);
  const late = await call(s, "PUT", "/api/sync/v1/e2e/volume-key/" + made.vid, {});
  ok(late.status === 401 && late.error === "fresh_auth_required", `its key is stored only with a sign-in confirmed lately (${late.status} ${late.error})`);

  // ---- who waits to be answered
  const waiting = async (s) => (await call(s, "GET", ENROLL)).waiting;
  ok(J(await waiting(s)) === "[]", "nobody waits");
  const [one, two] = [newId(), newId()];
  for (const x of [one, two]) await call(s, "POST", `${ENROLL}/${x}/1`, { msg: "hello" });
  const both = await waiting(s);
  ok(both.length === 2 && J(both.map((w) => w.session).sort()) === J([one, two].sort()) && both.every((w) => J(Object.keys(w).sort()) === '["expires","session"]' && w.expires > Date.now()), "two wait: each by its session and when it ends, and nothing else: " + J(both));
  await call(s, "POST", `${ENROLL}/${one}/2`, { msg: "answer" });
  ok(J((await waiting(s)).map((w) => w.session)) === J([two]), "one answered: it no longer waits");
  ok(J(await waiting(await drive.signIn(B))) === "[]", "another account sees none of them");
  ok((await call(null, "GET", ENROLL)).status === 401 && (await call(s, "GET", ENROLL, undefined, { origin: "https://elsewhere.test" })).status === 403, "signed out, or from another site: refused");
  // (a command-line device under a one-time code: only the browser that made the code answers it)
  const ns = await drive.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), object = ns.get(ns.idFromName("acct:" + hashOf(A)));
  {
    const session = newId(), access = b64(random(32)), hash = createHash("sha256").update(Buffer.from(access, "base64url")).digest("base64url");
    const opened = await object.cliOpen({ account: A, session, access: hash }), used = await object.cliJoin({ account: A, session, access, msg: "hello" });
    ok(!opened.error && used.ok && J((await waiting(s)).map((w) => w.session)) === J([two]), `a command-line device that used its code isn't listed (${J(opened)} ${J(used)})`);
  }
  await drive.fetchAt(drive.url, "/__test/e2e?account=" + A, { method: "POST", body: J({ shift: 11 * 60_000 }) });
  ok(J(await waiting(s)) === "[]", "a session that ended isn't listed");

  // ---- the account deleted: nothing of the chain is left, with sync never on too
  ok((await tables(drive, A)).e2e_chain === 1, "(the chain is there)");
  const gone = await object.purge({ request_id: crypto.randomUUID(), kind: "admin" }), left = await tables(drive, A);
  ok(Object.values(left).every((n) => n === -1), `the account's deletion takes its chain and keys (${gone.state}): ${J(left)}`);
  const after = await object.e2eAppend({ account: A, ...g.append });
  ok(after.error?.code === "forbidden" && Object.values(await tables(drive, A)).every((n) => n === -1), `and none begins again (${J(after)})`);
} finally {
  await drive.stop();
  await plain.stop();
}
console.log(failures ? `\n${failures} of ${count} FAILED` : `\nall ${count} passed`);
process.exit(failures ? 1 : 0);
