// ci: web-sync.12 order=56
// A command-line device's way to its account's cloud volumes with no browser session (web/cloud/sync/cloud-cli.ts), in
// Miniflare with real Durable Objects and a key chain made here with the E2E core: a challenge, its signature
// (web/workspace/e2e/cli-token.mjs), a token, and what that token opens. Every refusal of a sign-in is one answer; a
// challenge works once; failures are counted per address only; a removed device, another kind of device, an account
// being deleted, and a new generation of the chain each end it. A made-up account's object is never asked.
//
//   node web/cloud/sync/test-cloud-cli.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
import { b64 as b64u, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { CLI_CHALLENGE, cliTokenMessage } from "../../workspace/e2e/cli-token.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
const A = "c2c2c2c2-0011-4c2c-8c2c-c2c2c2c2c211", B = "c2c2c2c2-0012-4c2c-8c2c-c2c2c2c2c212", NEVER = "c2c2c2c2-0013-4c2c-8c2c-c2c2c2c2c213", UNLISTED = "c2c2c2c2-0014-4c2c-8c2c-c2c2c2c2c214";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64 = (s) => Buffer.from(s).toString("base64");
const text = (b) => new TextDecoder().decode(b);
const hashOf = (id) => sha("sagebrush-account\n" + id);
const e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));

const rate = (id, limit) => ({ namespace_id: id, simple: { limit, period: 60 } });
const limits = { CLOUD_DEVICE_IP: rate("71101", 60), CLOUD_DEVICE_FAIL: rate("71102", 5) };
const on = { SYNC_E2E: "1", CLOUD_CLI: "1" };

// ---- off unless everything it needs is there
await Promise.all([
  ["without its switch", { bindings: { SYNC_E2E: "1" }, limits }],
  ["without the key chain's switch", { bindings: { CLOUD_CLI: "1" }, limits }],
  ["without its limits", { bindings: on }],
  ["without the failures' limit", { bindings: on, limits: { CLOUD_DEVICE_IP: limits.CLOUD_DEVICE_IP } }],
  ["not on DEV", { bindings: { ...on, SHARE_DEV: "0" }, limits }],
].map(async ([what, o]) => {
  const h = await startCloud({ accounts: [A], cloud: true, ...o });
  try {
    const r = await h.fetchAt(h.url, "/api/cloud/v1/device/challenge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: A, device: newId() }) });
    ok(r.status === 404, `${what}: 404 (${r.status})`);
    const t = await h.fetchAt(h.url, "/api/cloud/v1/own", { headers: { authorization: `Bearer sbd1.${A}.${newId()}.${"0".repeat(64)}.${Date.now() + 60000}.${"0".repeat(64)}` } });
    ok(t.status === 404, `${what}: a token too (${t.status})`);
  } finally { await h.stop(); }
}));

// (A had sync on once and may not sync any more: its drive and its key chain, and with them its devices, need no more)
const h = await startCloud({ accounts: [A, B, NEVER], cloud: true, bindings: { ...on, SYNC_ACCOUNTS: `${B},${NEVER}` }, limits });
try {
  let addr = 0;
  // (each request from an address of its own, unless it names one: the limits are per address)
  const req = async (method, path, o = {}) => {
    const body = o.json !== undefined ? JSON.stringify(o.json) : o.body;
    const r = await h.fetchAt(h.url, path, { method, headers: { "cf-connecting-ip": o.ip ?? `10.0.${++addr >> 8}.${addr & 255}`, ...(o.cookie ? { cookie: o.cookie, origin: h.url } : {}), ...(o.token ? { authorization: "Bearer " + o.token } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}), ...(o.headers ?? {}) }, ...(body !== undefined ? { body } : {}) });
    const t = await r.text();
    let v = {};
    try { v = JSON.parse(t); } catch {}
    return { status: r.status, ...v, code: v.error?.code, raw: t };
  };
  const cloud = (token, method, path, o = {}) => req(method, "/api/cloud/v1/" + path, { ...o, token });
  const cA1 = await h.signIn(A), cB = await h.signIn(B);
  await (await h.mf.getD1Database("SHARE_DB", "sync")).prepare("INSERT INTO sync_accounts (account_hash, prefix, state, created, generation) VALUES (?1, substr(?1, 1, 32), 'active', 1, 1)").bind(hashOf(A)).run();
  ok((await h.enable(cA1)).status === 403 && (await h.enable(cB)).status === 200, "sync on for B, and not to be had for A");
  await h.signIn(NEVER);

  // ---- the key chain's side, with the E2E core
  const ctx = { aud: "https://dev.sagebrush.space", account: e2eIdOf(A) };
  const secrets = new Map();
  const device = async (name, kind = "cli") => {
    const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem();
    return { id, sign, kem, rec: { id, name, kind, sign: b64u(sign.raw), kem: b64u(kem.publicRaw) }, signer: E.deviceSigner(id, sign) };
  };
  const epoch = async (state, generation = state?.generation) => {
    const n = state ? state.epoch.n + 1 : 0, S = E.newEpochSecret();
    const ring = n ? await E.sealKeyring({ S, account: ctx.account, meta: { epoch: n, generation, suite: 1, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: secrets.get(n - 1) }) : null;
    return { n, S, ring, epoch: { n, suite: 1, commit: await E.epochCommit(S, ctx.account, n), keyring: ring ? { hash: ring.hash } : null } };
  };
  let state = null, members = [];
  const append = async (entry, by, who, S, n, ring = null) => {
    const next = (await E.applyChainEntry(state, entry, ctx)).state, wrappers = [];
    for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: by, recipient: r, n, S })));
    const r = await req("POST", "/api/sync/v1/e2e/chain", { cookie: cA1, json: { entry: text(entry), keyring: ring ? b64u(ring.bytes) : null, wrappers } });
    ok(r.status === 201, `chain append: ${r.status} ${JSON.stringify(r)}`);
    secrets.set(n, S);
    state = next;
    members = [...next.devices].filter(([, d]) => d.removed === null).map(([id]) => ({ kind: "device", id }));
  };
  const rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
  const toRecovery = { kind: "recovery", id: ctx.account };
  const genesis = async (d) => {
    const ep = await epoch(null);
    await append(await E.sealEntry(d.signer, E.nextBody(null, ctx, "genesis", { device: d.rec, recovery: { sign: b64u(rk.sign.raw), kem: b64u(rk.kem.publicRaw) }, epoch: ep.epoch }), d.sign, { recovery: rk.sign }), d, [{ kind: "device", id: d.id }, toRecovery], ep.S, 0);
  };
  const add = async (by, d) => {
    const draft = E.nextBody(state, ctx, "add", { device: d.rec, pop: null }), pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, d.kem.publicRaw, pre), mac = await E.respond(hpke, d.kem, ch.enc, pre);
    await append(await E.sealEntry(by.signer, { ...draft, pop: { enc: b64u(ch.enc), mac: b64u(mac) } }, by.sign, { device: d.sign }), by, [{ kind: "device", id: d.id }], secrets.get(state.epoch.n), state.epoch.n);
  };
  const remove = async (by, d) => {
    const ep = await epoch(state);
    await append(await E.sealEntry(by.signer, E.nextBody(state, ctx, "remove", { remove: d.id, epoch: ep.epoch }), by.sign), by, [...members.filter((m) => m.id !== d.id), toRecovery], ep.S, ep.n, ep.ring);
  };

  const reset = async (d) => {
    const generation = newId(), ep = await epoch(state, generation), rk2 = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const draft = E.nextBody(state, ctx, "reset", { generation, device: d.rec, recovery: { sign: b64u(rk2.sign.raw), kem: b64u(rk2.kem.publicRaw) }, epoch: ep.epoch, min_suite: 1 });
    await append(await E.sealEntry(E.recoverySigner(ctx.account, rk.sign), draft, rk.sign, { device: d.sign, recovery: rk2.sign }), d, [{ kind: "device", id: d.id }, toRecovery], ep.S, ep.n, ep.ring);
  };

  // ---- the sign-in
  const ask = (account, device, o = {}) => cloud(null, "POST", "device/challenge", { json: { account, device }, ...o });
  const sign = async (d, challenge, o = {}) => b64u(await (o.by ?? d).sign.sign((o.message ?? cliTokenMessage)({ ...ctx, challenge, signer: d.id, ...(o.signed ?? {}) })));
  const prove = async (d, o = {}) => {
    const account = o.account ?? A, challenge = o.challenge ?? (await ask(account, d.id)).challenge;
    return cloud(null, "POST", "device/token", { json: { account, device: d.id, challenge, sig: await sign(d, challenge, o), ...(o.body ?? {}) }, headers: o.headers, ip: o.ip });
  };
  const accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), object = (id) => accounts.get(accounts.idFromName("acct:" + hashOf(id)));

  const lap = await device("laptop", "browser"), cli = await device("server"), vm = await device("vm", "vm"), stranger = await device("stranger");
  // (the volume, made by the browser before the chain begins, and a push of another device's)
  const t0 = (await cloud(null, "GET", "token", { cookie: cA1 })).token;
  const vid = (await cloud(t0, "POST", "volumes", { cookie: cA1, json: { sealed_meta: "sealed", config: b64("config"), key_commitment: "kc" } })).vid;
  const foreign = (await cloud(t0, "POST", `volumes/${vid}/pushes`, { cookie: cA1, json: { base_generation: 0 } })).push_id;
  ok((await prove(cli)).status === 403, "an account with no key chain: no command-line device");
  await genesis(lap);
  await add(lap, cli);
  await add(lap, vm);

  const c1 = await ask(A, cli.id);
  ok(c1.status === 200 && CLI_CHALLENGE.test(c1.challenge) && c1.expires_ms - Date.now() <= 120_000 && Object.keys(JSON.parse(c1.raw)).join() === "challenge,expires_ms", "a challenge: " + c1.raw);
  const c2 = await ask("00000000-0000-4000-8000-000000000000", newId());
  ok(c2.status === 200 && CLI_CHALLENGE.test(c2.challenge), "the same for an account and a device that don't exist");
  ok((await ask(A, cli.id)).challenge !== (await ask(A, cli.id)).challenge, "no two are alike");
  const byHand = `sagebrush.e2e.cli-token.v1\n{"account":"${ctx.account}","aud":"https://dev.sagebrush.space","challenge":"${c1.challenge}","expires":"${c1.expires_ms}","signer":"${cli.id}"}`;
  ok(text(cliTokenMessage({ ...ctx, challenge: c1.challenge, signer: cli.id })) === byHand, "the signed bytes: the domain line and five fields, sorted");
  let threw = 0;
  for (const c of ["", "hello", c1.challenge + "\n", "x" + c1.challenge, `${c1.expires_ms}.${"0".repeat(64)}`]) try { cliTokenMessage({ ...ctx, challenge: c, signer: cli.id }); } catch { threw++; }
  ok(threw === 5, "a device signs nothing that isn't such a challenge");
  const p1 = await prove(cli, { challenge: c1.challenge });
  ok(p1.status === 200 && p1.token.startsWith(`sbd1.${A}.${cli.id}.`) && p1.expires_ms - Date.now() <= 15 * 60_000, "its signature: a token: " + p1.raw);

  // ---- every refusal is one answer
  const lapsed = await ask(A, cli.id), [, value] = lapsed.challenge.split(".");
  const hmac = async (msg) => { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("cloud-url-key"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg))).toString("hex"); };
  const made = async (until, label = "cloud-cli-challenge-v1") => `${until}.${value}.${await hmac([label, A, cli.id, until, value].join("\n"))}`;
  ok(await made(Number(lapsed.challenge.split(".")[0])) === lapsed.challenge, "(the server's MAC, made here)");
  const refusals = [
    ["a challenge used before", await prove(cli, { challenge: c1.challenge })],
    ["one that lapsed", await prove(cli, { challenge: await made(Date.now() - 1) })],
    ["one for far too long", await prove(cli, { challenge: await made(Date.now() + 3600_000) })],
    ["one the server didn't make", await prove(cli, { challenge: `${Date.now() + 60_000}.${value}.${"0".repeat(64)}` })],
    ["another device's challenge", await prove(cli, { challenge: (await ask(A, stranger.id)).challenge })],
    ["another account's challenge", await prove(cli, { challenge: (await ask(B, cli.id)).challenge })],
    ["another device's signature", await prove(cli, { by: lap })],
    ["a signature for another account", await prove(cli, { signed: { account: e2eIdOf(B) } })],
    ["a signature for another site", await prove(cli, { signed: { aud: "https://sagebrush.space" } })],
    ["a signature of another challenge", await prove(cli, { signed: { challenge: c1.challenge } })],
    ["a signature naming another signer", await prove(cli, { signed: { signer: lap.id } })],
    ["a browser's kind of signature", await prove(cli, { message: (p) => cloudTokenMessage({ ...p, challenge: p.challenge.replace(/\.[a-z2-7]{26}\./, ".") }) })],
    ["a device the chain doesn't have", await prove(stranger)],
    ["a browser", await prove(lap)],
    ["a machine", await prove(vm)],
    ["an account that doesn't exist", await prove(cli, { account: "00000000-0000-4000-8000-000000000000" })],
    ["an account that never turned sync on", await prove(cli, { account: NEVER })],
    ["an account that may not sync", await prove(cli, { account: UNLISTED })],
    ["another account, with no chain", await prove(cli, { account: B })],
  ];
  for (const [what, r] of refusals) ok(r.status === 403 && r.raw === refusals[0][1].raw, `${what}: the one refusal (${r.status} ${r.raw})`);
  ok((await object(NEVER).testCliAsked()) === 0 && (await object(UNLISTED).testCliAsked()) === 0 && (await object("00000000-0000-4000-8000-000000000000").testCliAsked()) === 0 && (await object(B).testCliAsked()) === 1, "an account that isn't registered: its object is never asked");
  for (const [what, r] of [
    ["no device", await cloud(null, "POST", "device/challenge", { json: { account: A } })],
    ["an account that isn't an id", await ask("x", cli.id)],
    ["a short signature", await prove(cli, { body: { sig: "AAAA" } })],
    ["no signature", await prove(cli, { body: { sig: undefined } })],
    ["a body that isn't JSON", await cloud(null, "POST", "device/token", { body: "hello" })],
    ["a long body", await cloud(null, "POST", "device/token", { json: { x: "x".repeat(3000) } })],
  ]) ok(r.status === 400 && !("token" in r), `${what}: 400 (${r.status} ${r.code})`);
  ok((await cloud(null, "GET", "device/challenge")).status === 405, "only POST");

  // ---- one use, also for two at once; and a device's own limit, which only its good signatures count to
  {
    const c = (await ask(A, cli.id)).challenge, two = await Promise.all([1, 2, 3].map(() => prove(cli, { challenge: c })));
    ok(two.filter((r) => r.status === 200).length === 1 && two.filter((r) => r.status === 403).length === 2, "one challenge sent three times at once: one token: " + two.map((r) => r.status));
  }

  // ---- no cookie and no web page, on the sign-in and with the token; the token in its header only
  for (const headers of [{ cookie: "x=1" }, { cookie: cA1 }, { origin: h.url }, { origin: "null" }]) {
    const what = JSON.stringify(headers).replace(cA1, "<session>");
    ok((await ask(A, cli.id, { headers })).status === 403, "a challenge with " + what + ": 403");
    ok((await prove(cli, { headers })).status === 403, "a token asked for with " + what + ": 403");
    const r = await cloud(p1.token, "GET", `volumes/${vid}/head`, { headers });
    ok(r.status === 403 && r.code === "forbidden", "used with " + what + ": 403 " + r.status);
  }
  const both = await cloud(p1.token, "GET", "token", { cookie: cA1 });
  ok(both.status === 403 && !("challenge" in both), "with a browser's session too, on the browser's own route: 403 (" + both.status + ")");
  ok((await req("GET", `/api/cloud/v1/volumes/${vid}/head?token=${p1.token}`)).status === 403, "in the URL it is nothing");

  // ---- what the token opens: the list, and nothing else
  const g = await cloud(p1.token, "GET", `volumes/${vid}/head`);
  ok(g.status === 200 && g.generation === 0, "it reads its account's volume");
  const altered = [
    p1.token.replace(cli.id, lap.id), p1.token.replace(A, B), p1.token.slice(0, -1) + (p1.token.endsWith("0") ? "1" : "0"),
    p1.token.replace(/\.(\d+)\./, (_, n) => `.${Number(n) + 1}.`), p1.token.replace(/\.[0-9a-f]{64}\./, "." + "0".repeat(64) + "."), "sbd1.x",
  ];
  for (const t of altered) ok((await cloud(t, "GET", `volumes/${vid}/head`)).status === 401, "an altered token: 401");
  {
    const [, a, d, bind] = p1.token.split("."), old = Date.now() - 1, far = Date.now() + 3600_000;
    for (const e of [old, far]) ok((await cloud(`sbd1.${a}.${d}.${bind}.${e}.${await hmac(["cloud-cli-token-v1", a, d, bind, e].join("\n"))}`, "GET", `volumes/${vid}/head`)).status === 401, "a token past its time, or made for too long: 401");
  }
  const stage = async (token, base, tag) => {
    const { push_id } = await cloud(token, "POST", `volumes/${vid}/pushes`, { json: { base_generation: base } });
    const snap = "snap " + tag, index = "index " + tag, pack = "pack " + tag;
    for (const x of [snap, index, pack]) ok((await cloud(token, "PUT", `volumes/${vid}/pushes/${push_id}/objects/${sha(x)}`, { body: x })).status === 200, "staged: " + x);
    return { push_id, base_generation: base, snapshot: sha(snap), index: [sha(index)], packs: [sha(pack)], locator: null, declared_bytes: 1 };
  };
  const w1 = await stage(p1.token, 0, "one"), done = await cloud(p1.token, "POST", `volumes/${vid}/commit`, { json: w1 });
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync"), head = async () => JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
  ok(done.status === 200 && (await head()).device === cli.id, "a push and its commit: HEAD names the device: " + done.raw);
  const open = [
    ["GET", "own", 200], ["GET", `volumes/${vid}/keys`, 200], ["GET", `volumes/${vid}/objects/config`, 200], ["GET", `volumes/${vid}/objects/data/${w1.packs[0]}`, 200],
    ["POST", `volumes/${vid}/pushes`, 201, { base_generation: 1 }], ["POST", `volumes/${vid}/credentials`, 503, { mode: "read" }], ["POST", `volumes/${vid}/read-urls`, 503, { objects: [{ kind: "config" }] }],
    ["POST", `volumes/${vid}/pushes/${foreign}/renew`, 410, {}], ["POST", `volumes/${vid}/pushes/${foreign}/upload-urls`, 503, { objects: [{ name: sha("x"), size: 1 }] }],
  ];
  for (const [m, path, status, json] of open) { const r = await cloud(p1.token, m, path, json ? { json } : {}); ok(r.status === status, `open: ${m} ${path.replace(vid, "<vid>").replace(foreign, "<push>")}: ${status} (${r.status} ${r.code})`); }
  const shut = [
    ["POST", "volumes", { sealed_meta: "s", config: b64("c"), key_commitment: "kc" }], ["POST", "own", { vid }], ["DELETE", `volumes/${vid}`], ["POST", `volumes/${vid}/delete`, {}], ["POST", `volumes/${vid}/purge`, {}],
    ["GET", "token"], ["POST", "token", {}], ["GET", `volumes/${vid}/feed`], ["GET", "feed"], ["GET", `volumes/${vid}/anything-new`], ["GET", ""], ["GET", "device"], ["GET", "device/"],
    ["POST", "device/chain", { entry: "x" }], ["PUT", `device/volume-key/${vid}`, {}], ["GET", `device/enroll/${newId()}/1`], ["GET", "device/keyring/0"], ["GET", `volumes/${vid}/head/`], ["GET", `volumes/${vid}/head/x`],
  ];
  for (const [m, path, json] of shut) { const r = await cloud(p1.token, m, path, json ? { json } : {}); ok(r.status === 403 && r.code === "forbidden", `not open: ${m} ${path.replace(vid, "<vid>")}: 403 (${r.status} ${r.code})`); }
  ok((await head()).generation === 1 && (await bucket.list({ prefix: "v/" })).objects.every((o) => o.key.startsWith(`v/${vid}/`)), "and none of them did anything");
  for (const path of ["/api/sync/v1/e2e/chain?from=0", "/api/sync/v1/status", "/api/share/me"]) ok([401, 403].includes((await req("GET", path, { token: p1.token })).status), "nothing outside /api/cloud/v1: " + path);
  const bVid = await (async () => { const t = (await cloud(null, "GET", "token", { cookie: cB })).token; return (await cloud(t, "POST", "volumes", { cookie: cB, json: { sealed_meta: "s", config: b64("c"), key_commitment: "kc" } })).vid; })();
  ok((await cloud(p1.token, "GET", `volumes/${bVid}/head`)).status === 403, "another account's volume: 403");

  // ---- what it opens its volumes' keys with
  const chain = await cloud(p1.token, "GET", "device/chain?from=0");
  ok(chain.status === 200 && chain.account === ctx.account && chain.entries.length === state.seq + 1, "the chain, as it checks it for itself");
  const wrap = await cloud(p1.token, "GET", `device/wrapper?kind=device&id=${lap.id}`);
  const got = wrap.status === 200 && (await E.openWrapper({ hpke, state, ctx, bytes: new TextEncoder().encode(wrap.wrapper), me: { kind: "device", id: cli.id, recipient: cli.kem }, seen: () => false }));
  ok(got && Buffer.from(got.S).equals(Buffer.from(secrets.get(0))), "its own wrapper, whichever it asks for; it opens the epoch");
  const vk = await cloud(p1.token, "GET", `device/volume-key/${vid}`);
  ok(vk.status === 200 && vk.vid === vid && Array.isArray(vk.keys), "a volume's stored keys: " + vk.raw);
  ok((await cloud(p1.token, "GET", "device/keyring/7")).status === 404 && (await cloud(p1.token, "GET", "device/chain?from=x")).status === 400, "no such keyring: 404; no such place: 400");

  // ---- the limits: per address, and failures apart; no one else is stopped by them
  {
    // (a limit counts within a minute of the clock: begun early in one, and the many sent together, none straddles two)
    const early = async () => { const s = Date.now() % 60_000; if (s > 30_000) await new Promise((r) => setTimeout(r, 60_100 - s)); };
    await early();
    const bad = []; for (let i = 0; i < 7; i++) bad.push((await prove(cli, { by: lap, ip: "10.9.0.1", challenge: (await ask(A, cli.id)).challenge })).status);
    ok(bad.slice(0, 5).every((s) => s === 403) && bad.slice(5).every((s) => s === 429), "five failures from one address in a minute, then 429: " + bad);
    ok((await prove(cli, { ip: "10.9.0.1", challenge: (await ask(A, cli.id)).challenge })).status === 200, "the device itself, from that address too, still signs in");
    await early();
    const many = (await Promise.all(Array.from({ length: 62 }, () => ask(A, cli.id, { ip: "10.9.0.2" })))).map((r) => r.status);
    ok(many.filter((s) => s === 200).length === 60 && many.filter((s) => s === 429).length === 2, "sixty requests from one address in a minute, then 429");
    const own = []; for (let i = 0; i < 24; i++) own.push((await prove(cli)).status);
    const first = own.indexOf(429);
    ok(first > 10 && own.slice(0, first).every((s) => s === 200) && own.slice(first).every((s) => s === 429), "a device's own limit on tokens: " + own);
    const cli2 = await device("another server");
    await add(lap, cli2);
    ok((await prove(cli2)).status === 200, "which is no other device's");
    ok((await cloud(p1.token, "GET", `volumes/${vid}/head`)).status === 200, "and the token it has goes on");
  }

  // ---- the account can't say: 503, and the same challenge works after
  {
    const d = await device("third server");
    await add(lap, d);
    const challenge = (await ask(A, d.id)).challenge;
    await object(A).testFailCli();
    const r = await prove(d, { challenge });
    ok(r.status === 503 && !("token" in r), "no answer to a sign-in: 503");
    ok((await prove(d, { challenge })).status === 200, "asked again, it signs in");
    await object(A).testFailCli();
    ok((await cloud(p1.token, "GET", `volumes/${vid}/head`)).status === 503, "no answer about a token: 503");
  }

  // ---- removed while its commit runs; then nothing at all
  const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), volume = ns.get(ns.idFromName("vol:" + vid));
  const w2 = await stage(p1.token, 1, "two");
  await volume.testHold({ name: "swap" });
  const running = cloud(p1.token, "POST", `volumes/${vid}/commit`, { json: w2 });
  await Promise.race([volume.testReached(), running.then((r) => { throw new Error("the commit wasn't held: " + r.raw); })]);
  await remove(lap, cli);
  await volume.testOpen({ name: "swap" });
  const cut = await running;
  ok(cut.status === 403 && (await head()).generation === 1, "removed while its commit ran: 403, HEAD where it was: " + cut.raw);
  for (const path of [`volumes/${vid}/head`, "own", "device/chain", "device/wrapper", `device/volume-key/${vid}`]) { const r = await cloud(p1.token, "GET", path); ok(r.status === 403 && r.code === "removed", `removed: ${path.replace(vid, "<vid>")}: 403 removed (${r.status} ${r.code})`); }
  ok((await prove(cli)).raw === refusals[0][1].raw, "and no new token");

  // ---- "Delete my synced data" keeps the chain: a device goes on. A new generation of the chain, or an account that is
  //      being deleted: it doesn't
  const next = await device("next server");
  await add(lap, next);
  const p2 = await prove(next), used = (await ask(A, next.id)).challenge;
  ok(p2.status === 200 && (await prove(next, { challenge: used })).status === 200, "(another command-line device)");
  const gen = (await req("GET", "/api/sync/v1/status", { cookie: cA1 })).generation;
  await req("POST", "/api/sync/v1/delete", { cookie: cA1, json: { confirm: "delete", generation: gen } });
  let st;
  for (let i = 0; i < 100 && (st = (await req("GET", "/api/sync/v1/status", { cookie: cA1 })).state) !== "off"; i++) await new Promise((r) => setTimeout(r, 100));
  ok(st === "off" && (await cloud(p2.token, "GET", `volumes/${vid}/head`)).status === 200 && (await prove(next)).status === 200, "with sync's data deleted, its token goes on, and it gets another");
  ok((await prove(next, { challenge: used })).status === 403, "a challenge used before that is still used");
  // (a reset is a browser's: a command-line device joins only by an add, so it is added again)
  const lap2 = await device("laptop again", "browser");
  await reset(lap2);
  await add(lap2, next);
  const re = await cloud(p2.token, "GET", `volumes/${vid}/head`);
  ok(re.status === 401, "the same device in a new generation of the chain: its old token is nothing (" + re.status + ")");
  const p3 = await prove(next);
  ok(p3.status === 200 && (await cloud(p3.token, "GET", `volumes/${vid}/head`)).status === 200, "and it signs in anew");
  const db = await h.mf.getD1Database("SHARE_DB", "sync");
  for (const column of ["deleting", "disabled"]) {
    const set = (v) => db.prepare(`UPDATE accounts SET ${column} = ?2 WHERE account_id = ?1`).bind(A, v).run();
    await set(1);
    const off = await cloud(p3.token, "GET", `volumes/${vid}/head`), key = await cloud(p3.token, "GET", "device/chain");
    ok(off.status === 403 && off.code === "forbidden" && key.status === 403, `an account's ${column} set: its token is refused: ${off.status} ${key.status}`);
    ok((await prove(next)).raw === refusals[0][1].raw, `an account's ${column} set: no token is given, by the one refusal`);
    await set(null);
    ok((await cloud(p3.token, "GET", `volumes/${vid}/head`)).status === 200, `(${column} set back: the same token goes on)`);
  }
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a command-line device's way to its account's volumes, ${count} checks`);
process.exit(failures ? 1 : 0);
