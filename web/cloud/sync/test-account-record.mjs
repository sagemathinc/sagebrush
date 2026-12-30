// ci: web-sync.13 order=64
// The account's own record on the sync server (web/workspace/e2e/account-record.mjs), in Miniflare with real Durable
// Objects: one row, replaced only by a later version that names it, and only with a signature by a browser or an app current in the
// account's key chain (made here with the E2E core, as a browser makes it), for the chain as it stands. A session alone
// changes nothing; what is refused leaves the stored version as it was; deleting the synced data keeps it.
//
//   node web/cloud/sync/test-account-record.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed, verifyStrict } from "../../workspace/fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { parse, signedBytes, TYPES } from "../../workspace/e2e/core/envelope.mjs";
import { ACCOUNT_RECORD_DOMAIN, accountRecordHash, accountRecordMessage, RECORD_MAX, RECORD_SIZES } from "../../workspace/e2e/account-record.mjs";
import { volumeKeyPutMessage } from "../../workspace/e2e/volume-key.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 500) : "")); if (!c) failures++; };
const J = JSON.stringify, text = (b) => new TextDecoder().decode(b), sha = (s) => createHash("sha256").update(s).digest();
const hashOf = (id) => sha("sagebrush-account\n" + id).toString("hex"), e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));
const A = "7ec07d00-0101-4e2e-8e2e-e2e2e2e2e201", N = "7ec07d00-0102-4e2e-8e2e-e2e2e2e2e202"; // the account; one with no key chain
const PATH = "/api/sync/v1/e2e/record";

const C = await startCloud({ accounts: [A, N], bindings: { SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" } });
try {
  const answer = async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) });
  const call = async (s, id, method, path, body, headers = {}) => answer(await C.fetchAt(C.url, path, { method, headers: { ...(s ? { cookie: s } : {}), origin: C.url, "x-sync-account": hashOf(id), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, ...(body !== undefined ? { body: typeof body === "string" ? body : J(body) } : {}) }));
  const seam = async (o = {}) => (await C.fetchAt(C.url, "/__test/e2e?account=" + A, { method: "POST", body: J(o) })).json();
  const s = await C.signIn(A), n = await C.signIn(N);
  for (const x of [s, n]) if ((await C.enable(x)).status !== 200) throw new Error("sync isn't on");
  // (the server counts an account's writes by the minute: this test's own minutes)
  let minutes = 0;
  const minute = () => seam({ shift: ++minutes * 61_000 });
  const get = (seen) => call(s, A, "GET", PATH + (seen !== undefined ? "?seen=" + seen : ""));

  // ---- the devices' side, with the E2E core
  const ctx = { aud: (await call(s, A, "GET", "/api/sync/v1/e2e/chain?from=0")).aud, account: e2eIdOf(A) };
  const secrets = new Map(), signs = new Map();
  let state = null;
  const device = async (name, kind = "browser") => {
    const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem();
    signs.set(id, sign);
    return { id, sign, kem, rec: { id, name, kind, sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(id, sign) };
  };
  const epochAfter = async (generation) => {
    const k = state ? state.epoch.n + 1 : 0, S = E.newEpochSecret();
    let ring = null;
    if (k > 0) ring = await E.sealKeyring({ S, account: ctx.account, meta: { epoch: k, generation: generation ?? state.generation, suite: 1, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: secrets.get(k - 1) });
    secrets.set(k, S);
    return { n: k, S, ring, epoch: { n: k, suite: 1, commit: await E.epochCommit(S, ctx.account, k), keyring: ring && { hash: ring.hash } } };
  };
  const append = async (entry, by, who, ring = null) => {
    const next = (await E.applyChainEntry(state, entry, ctx)).state, wrappers = [];
    for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: by, recipient: r, n: next.epoch.n, S: secrets.get(next.epoch.n) })));
    const r = await call(s, A, "POST", "/api/sync/v1/e2e/chain", { entry: text(entry), keyring: ring ? b64(ring.bytes) : null, wrappers });
    if (r.status !== 201) throw new Error("the chain didn't take it: " + J(r));
    state = next;
  };
  const REC = { kind: "recovery", id: ctx.account }, dev = (d) => ({ kind: "device", id: d.id });
  const add = async (by, d, more = {}) => {
    const draft = { ...E.nextBody(state, ctx, "add", { device: d.rec, pop: null, ...more }) }, pre = await E.preEntryHash(draft), ch = await E.challenge(hpke, d.kem.publicRaw, pre);
    await append(await E.sealEntry(by.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(await E.respond(hpke, d.kem, ch.enc, pre)) } }, by.sign, { device: d.sign }), by, [dev(d)]);
  };
  const remove = async (by, d, left) => { const ep = await epochAfter(); await append(await E.sealEntry(by.signer, E.nextBody(state, ctx, "remove", { remove: d.id, epoch: ep.epoch }), by.sign), by, [...left.map(dev), REC], ep.ring); };

  // a version as a browser writes it: what the signature covers is what is sent, unless a case says otherwise
  let last = null; // (the last version stored, as it is given back)
  const SEALED = (fill, size = RECORD_SIZES[0]) => new Uint8Array(size).fill(fill);
  const make = async (by, sealed, o = {}) => {
    const row = { version: (last?.version ?? 0) + 1, prev: last?.hash ?? "", head: state.head, epoch: state.epoch.n, signer: by.id, ...o.row };
    const msg = await accountRecordMessage({ aud: ctx.aud, account: ctx.account, generation: state.generation, ...row, sealed, ...o.signed });
    return { body: { ...row, sealed: b64(sealed), sig: b64(await by.sign.sign(msg)), ...o.body }, hash: await accountRecordHash(msg) };
  };
  const send = (m, session = s) => call(session, A, "PUT", PATH, m.body);
  /** `m` is stored, and becomes the last. */
  const stored = async (m, what) => {
    const r = await send(m), g = await get();
    const want = { ...m.body, hash: m.hash, generation: state.generation };
    const same = g.record && Object.keys(g.record).length === Object.keys(want).length && Object.keys(want).every((k) => g.record[k] === want[k]);
    ok(r.status === 201 && r.stored === "new" && r.version === m.body.version && r.hash === m.hash && same, what, { r, g: { ...g.record, sealed: undefined } });
    last = g.record;
  };
  /** `r` is a refusal, and what is stored is what was. */
  const refused = async (r, status, error, what, reason) => {
    const g = await get();
    ok(r.status === status && r.error === error && (reason === undefined || r.reason === reason) && J(g.record) === J(last), `${what}: refused, and nothing changed (${r.status} ${r.error}${r.reason ? " " + r.reason : ""})`, { r, version: g.record?.version });
  };

  // ---- before there is one
  let r = await get();
  ok(r.status === 200 && r.record === null, "an account with no key chain has no record", r);
  const lap = await device("laptop"), rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
  {
    const b = { version: 1, prev: "", head: b64(random(32)), epoch: 0, signer: lap.id, sealed: b64(SEALED(1)), sig: b64(random(64)) };
    r = await call(n, N, "PUT", PATH, b);
    ok(r.status === 404 && r.error === "missing", "and none can be written for it", r);
    const ep = await epochAfter();
    await append(await E.sealEntry(lap.signer, E.nextBody(null, ctx, "genesis", { device: lap.rec, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: ep.epoch }), lap.sign, { recovery: rk.sign }), lap, [dev(lap), REC]);
  }
  const phone = await device("phone"), machine = await device("machine", "provisioned"), cli = await device("terminal", "cli"), app = await device("desktop", "app");
  await add(lap, phone);
  r = await get();
  ok(r.status === 200 && r.record === null && (await call(s, A, "GET", "/api/sync/v1/e2e/enroll")).record === 0, "with a key chain and nothing written yet: none, and version 0", r);

  // ---- written, read back, replaced
  const first = await make(lap, SEALED(1));
  await stored(first, "a current browser's first version is stored, and read back as sent, with the chain's generation");
  {
    const k = last, msg = await accountRecordMessage({ aud: ctx.aud, account: ctx.account, generation: k.generation, head: k.head, epoch: k.epoch, version: k.version, prev: k.prev, sealed: new Uint8Array(Buffer.from(k.sealed, "base64url")), signer: k.signer });
    ok(await verifyStrict(lap.sign.raw, msg, new Uint8Array(Buffer.from(k.sig, "base64url"))) && (await accountRecordHash(msg)) === k.hash, "its signature and hash can be checked from what is given");
    const canon = `{"account":"${ctx.account}","aud":"${ctx.aud}","epoch":0,"generation":"${state.generation}","head":"${state.head}","prev":"","sealed":"${sha(SEALED(1)).toString("base64url")}","signer":"${lap.id}","version":1}`;
    ok(text(msg) === ACCOUNT_RECORD_DOMAIN + canon, "the signed bytes are the label, then every field in canonical JSON", text(msg));
  }
  r = await send(first);
  ok(r.status === 200 && r.stored === "same" && r.hash === first.hash, "the same write again is answered as stored", r);
  r = await get(last.hash);
  ok(r.status === 200 && r.record.version === 1 && r.record.hash === last.hash && !("sealed" in r.record), "a browser that has this version gets it without its bytes", r.record && { ...r.record, sealed: r.record.sealed?.length });
  r = await get(b64(random(32)));
  ok(r.record?.sealed === last.sealed && (await get("x")).status === 400, "one that has another gets them; what isn't a hash is refused");
  await stored(await make(phone, SEALED(2)), "another current browser writes the next version");
  ok((await call(s, A, "GET", "/api/sync/v1/e2e/enroll")).record === 2 && (await seam()).e2e_record === 1, "the version is told with the browsers that wait; one row is all there is");

  // ---- the order of versions
  await refused(await send(first), 409, "conflict", "the first version again, after the second", "record_moved");
  r = await send(await make(lap, SEALED(3), { row: { version: 2, prev: first.hash } }));
  await refused(r, 409, "conflict", "a second version made from the first, as by a browser that hadn't seen this one", "record_moved");
  ok(r.version === 2 && r.hash === last.hash, "and it says which version is there", r);
  await refused(await send(await make(lap, SEALED(3), { row: { prev: first.hash } })), 409, "conflict", "the next number after another version", "record_moved");
  await refused(await send(await make(lap, SEALED(3), { row: { version: 2 } })), 409, "conflict", "the same number again, after the one there is", "record_moved");
  await refused(await send(await make(lap, SEALED(3), { row: { version: last.version + 1_000_001 } })), 409, "conflict", "a number further on than any browser gets", "record_moved");
  await refused(await send(await make(lap, SEALED(3), { row: { version: 1, prev: "" } })), 409, "conflict", "a first version where there is one", "record_moved");
  // (two at once, of the same version: one is stored)
  {
    const two = [await make(lap, SEALED(4)), await make(phone, SEALED(5))], got = await Promise.all(two.map((m) => send(m))), won = got.findIndex((x) => x.status === 201);
    last = (await get()).record;
    ok(J(got.map((x) => x.status).sort()) === J([201, 409]) && got[1 - won].reason === "record_moved" && last.hash === two[won].hash && last.version === 3, "of two browsers' third versions sent at once, one is stored and the other told", got);
  }

  // (a browser that has seen a later version than this one writes above that, and still after this one)
  await minute();
  {
    const was = last;
    await stored(await make(lap, SEALED(5), { row: { version: was.version + 7 } }), "numbers skipped: stored, when it names the version it comes after");
    await refused(await send(await make(lap, SEALED(5), { row: { version: was.version + 1, prev: was.hash } })), 409, "conflict", "a number between the two", "record_moved");
    await seam({ record: "keep" });
    await stored(await make(phone, SEALED(5)), "(the next one)");
    const newest = last;
    await seam({ record: "back" });
    last = (await get()).record;
    ok(last.version === newest.version - 1, "(a store from before it)");
    await stored(await make(phone, SEALED(6), { row: { version: newest.version + 1 } }), "…and by one that has the later one, above both");
  }

  // ---- who signs, and over what
  await minute();
  await add(lap, app);
  await add(lap, cli, {}).catch((e) => { throw new Error("the command-line device wasn't added: " + e.message); });
  await add(lap, machine, { provisioned: { reservation: "r1", instance: null, retire_on: null, approved: "card" } });
  await stored(await make(app, SEALED(6)), "the app writes one too");
  const stranger = await device("stranger");
  const V = "v".repeat(26), asVolumeKey = async (sealed) => volumeKeyPutMessage({ account: ctx.account, chainGeneration: state.generation, vid: V, keyGen: 1, recipientKind: "account-epoch", recipientId: "0", alg: 1, sealed, commitment: b64(random(32)), signer: lap.id });
  for (const [what, m] of [
    ["a session with no device's signature", { body: { ...(await make(lap, SEALED(7))).body, sig: b64(random(64)) } }],
    ["a device that isn't in the key chain", await make(stranger, SEALED(7))],
    ["a command-line device", await make(cli, SEALED(7))],
    ["a machine", await make(machine, SEALED(7))],
    ["one browser in another's name", await make(lap, SEALED(7), { row: { signer: phone.id } })],
    ["a signature for another site", await make(lap, SEALED(7), { signed: { aud: "https://other.example" } })],
    ["a signature for another account", await make(lap, SEALED(7), { signed: { account: e2eIdOf(N) } })],
    ["a signature for another chain generation", await make(lap, SEALED(7), { signed: { generation: newId() } })],
    ["a signature at another point of the chain", await make(lap, SEALED(7), { signed: { head: b64(random(32)) } })],
    ["a signature for another epoch", await make(lap, SEALED(7), { signed: { epoch: 1 } })],
    ["a signature for another version", await make(lap, SEALED(7), { signed: { version: 9 } })],
    ["a signature after another version", await make(lap, SEALED(7), { signed: { prev: first.hash } })],
    ["a signature for other bytes", await make(lap, SEALED(7), { signed: { sealed: SEALED(8) } })],
    ["a signature made for a volume's key", { body: { ...(await make(lap, SEALED(7))).body, sig: b64(await lap.sign.sign(await asVolumeKey(SEALED(7)))) } }],
  ]) await refused(await send(m), 403, "forbidden", what);
  // (what a browser signs for the key chain isn't a record's signature, nor the other way round)
  {
    const m = await make(lap, SEALED(7)), row = { ...m.body }, own = await accountRecordMessage({ aud: ctx.aud, account: ctx.account, generation: state.generation, version: row.version, prev: row.prev, head: row.head, epoch: row.epoch, signer: row.signer, sealed: SEALED(7) });
    for (const [type, { prefix }] of Object.entries(TYPES)) {
      const chain = signedBytes(type, { kind: "device", id: lap.id, alg: "ed25519", key: b64(random(16)) }, { ...ctx, op: "add" }), sig = await lap.sign.sign(chain);
      await refused(await send({ body: { ...m.body, sig: b64(sig) } }), 403, "forbidden", `a signature under ${prefix}`);
      ok((await verifyStrict(lap.sign.raw, chain, sig)) && !(await verifyStrict(lap.sign.raw, chain, new Uint8Array(Buffer.from(m.body.sig, "base64url")))), "…and a record's isn't one of its");
    }
    let read = true; try { parse(own, ctx); } catch { read = false; }
    ok(!read, "a record's signed bytes don't read as an entry of the key chain");
  }
  r = await call(n, N, "GET", PATH);
  ok(r.status === 200 && r.record === null, "another person's session reads its own account's, never this one");
  for (const [what, headers] of [["signed out", {}], ["with a token in place of a session", { authorization: "Bearer " + b64(random(32)) }]])
    ok((await call(null, A, "GET", PATH, undefined, headers)).status === 401 && (await call(null, A, "PUT", PATH, (await make(lap, SEALED(7))).body, headers)).status === 401, `${what}: neither read nor written`);

  const other = (x) => { const A64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"; return x.slice(0, -1) + A64[A64.indexOf(x.at(-1)) | 1]; };
  // ---- its form (each signed as it is sent, so it is the form that is refused)
  await minute();
  const row = (o) => make(lap, SEALED(7), { row: o }), body = (o) => make(lap, SEALED(7), { body: o });
  for (const [what, m] of [
    ["version 0", await row({ version: 0 })],
    ["a version that isn't whole", await body({ version: 4.5 })],
    ["a version as text", await body({ version: "5" })],
    ["a later version after none", await row({ prev: "" })],
    ["a first version after another", await row({ version: 1 })],
    ["an epoch the key chain isn't at", await row({ epoch: 1 })],
    ["a head that isn't a hash", await body({ head: "x" })],
    ["a signer that isn't a device id", await body({ signer: "x" })],
    ["one byte less than the smaller size", await make(lap, SEALED(7, RECORD_SIZES[0] - 1))],
    ["one byte more", await make(lap, SEALED(7, RECORD_SIZES[0] + 1))],
    ["a size between the two", await make(lap, SEALED(7, 128 << 10))],
    ["bytes that aren't base64url", await body({ sealed: "*".repeat(100) })],
    ["base64url in another spelling", await body({ sealed: b64(SEALED(7)) + "=" })],
    // (the last character's unused bits, set: the same bytes, written another way)
    ["base64url with its spare bits set", await (async () => { const m = await make(lap, SEALED(7)); return { body: { ...m.body, sealed: other(m.body.sealed) } }; })()],
    ["a signature with its spare bits set", await (async () => { const m = await make(lap, SEALED(7)); return { body: { ...m.body, sig: other(m.body.sig) } }; })()],
    ["a signature of 63 bytes", await body({ sig: b64(random(63)) })],
    ["a field too many", await body({ generation: state.generation })],
    ["a field too few", await body({ prev: undefined })],
  ]) await refused(await send(m), 400, "invalid", what);
  await refused(await call(s, A, "PUT", PATH, "not json"), 400, "invalid", "what isn't JSON");
  await refused(await call(s, A, "PUT", PATH, "x".repeat((360 << 10) + 1)), 413, "limit", "a body past any record's");
  await stored(await make(lap, SEALED(8, RECORD_SIZES[1])), "one of the larger size is stored");
  ok(RECORD_SIZES[1] - RECORD_MAX < 128 && Buffer.byteLength(J((await make(lap, SEALED(8, RECORD_SIZES[1]))).body)) < 360 << 10, "and the most a record holds goes in one request");
  await stored(await make(lap, SEALED(9)), "and the smaller again after it");

  // ---- the key chain moves
  await minute();
  const early = await make(phone, SEALED(10)), mine = await make(lap, SEALED(11));
  // (a write whose signer is removed after it was checked and before it is stored)
  {
    await seam({ hold: 1500 });
    const held = send(early);
    await new Promise((x) => setTimeout(x, 400));
    await seam({ hold: 0 });
    await remove(lap, phone, [lap, app, cli, machine]);
    await refused(await held, 409, "conflict", "a browser removed while its write was under way", "chain_fork");
  }
  await refused(await send(early), 409, "conflict", "a removed browser's, made before its removal", "chain_fork");
  await refused(await send(await make(phone, SEALED(10))), 403, "forbidden", "a removed browser's, made after it");
  await refused(await send(mine), 409, "conflict", "a current browser's, made before the chain moved", "chain_fork");
  await refused(await send(await make(lap, SEALED(11), { row: { epoch: 0 } })), 400, "invalid", "one sealed for the epoch that is over");
  ok((await get()).record.signer === lap.id && last.epoch === 0, "the version from before it is still given, with the epoch it is sealed for");
  await stored(await make(lap, SEALED(11)), "written again for the new epoch");
  ok(last.epoch === 1 && last.head === state.head, "(which it names)");

  // ---- how often
  await minute();
  {
    await seam({ freeze: true });
    const got = [];
    for (let i = 0; i < 34; i++) got.push((await call(s, A, "PUT", PATH, (await make(lap, SEALED(12), { row: { version: last.version + 1_000_001 } })).body)).status);
    const over = await send(await make(lap, SEALED(12)));
    ok(got.includes(429) && got.indexOf(429) <= 30 && over.status === 429 && over.retry_after > 0, "writes past the bound for a minute wait", { got, over });
    await seam({ freeze: false });
    await minute();
    await stored(await make(lap, SEALED(12)), "and go on after it");
  }

  // ---- "Delete my synced data" keeps it, as it keeps the key chain
  {
    const db = await C.mf.getD1Database("SHARE_DB", "sync"), gen = (await db.prepare("SELECT generation FROM sync_accounts WHERE account_hash = ?1").bind(hashOf(A)).first())?.generation;
    const del = await call(s, A, "POST", "/api/sync/v1/delete", { confirm: "delete", generation: gen });
    const ns = await C.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), acct = ns.get(ns.idFromName("acct:" + hashOf(A)));
    let done = false;
    for (const t = Date.now(); Date.now() - t < 30_000 && !done; await new Promise((x) => setTimeout(x, 100))) { await acct.wakeNow().catch(() => {}); done = (await acct.lifecycle())?.state === null; }
    const again = await C.signIn(A);
    await C.enable(again);
    const kept = await call(again, A, "GET", PATH);
    ok(del.status === 202 && done && J(kept.record) === J(last), "deleting the synced data keeps the record", { del, done, v: kept.record?.version });
    await acct.crash().catch(() => {});
    ok(J((await call(again, A, "GET", PATH)).record) === J(last), "and so does the server starting again");
  }
} catch (e) {
  ok(false, "it ran to its end", String(e?.stack ?? e));
} finally {
  await C.stop();
}
console.log(failures ? `account-record: ${failures} of ${count} FAILED` : `account-record: all ${count} passed`);
process.exit(failures ? 1 : 0);
