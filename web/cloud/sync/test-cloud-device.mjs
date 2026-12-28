// ci: web-sync.12 order=55
// Which devices reach an account's cloud volumes (web/cloud/sync/cloud-route.ts memberOf, volume.ts stillDevice), in
// Miniflare with real Durable Objects. No key chain: a signed-in session is a device. A key chain (made here with the E2E
// core, as a device makes it): only its current devices, each proving itself with a signature of a challenge made for its
// session (web/workspace/e2e/cloud-token.mjs). A removed device's token stops at once, and so does a commit of its that
// was already running. The page's own client (cloud-client.ts, cloud-device.ts) gets its token this way.
//
//   node web/cloud/sync/test-cloud-device.mjs
import { createHash } from "node:crypto";
import { buildEntry, startCloud } from "./test-harness.mjs";
import { b64u, chainOf, e2eIdOf, hashOf } from "./test-chain.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";

const page = (f) => import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/" + f)));
const [{ CloudClient, CloudError }, { pageDevice }] = await Promise.all([page("cloud-client.ts"), page("cloud-device.ts")]);

const A = "c1c1c1c1-0011-4c1c-8c1c-c1c1c1c1c111", B = "c1c1c1c1-0012-4c1c-8c1c-c1c1c1c1c112", C = "c1c1c1c1-0013-4c1c-8c1c-c1c1c1c1c113";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64 = (s) => Buffer.from(s).toString("base64");
const text = (b) => new TextDecoder().decode(b);

const h = await startCloud({ accounts: [A, B, C], cloud: true, bindings: { SYNC_E2E: "1" } });
try {
  const req = async (cookie, method, path, o = {}) => {
    const body = o.json !== undefined ? JSON.stringify(o.json) : o.body;
    const r = await h.fetchAt(h.url, path, { method, headers: { cookie, origin: h.url, ...(o.token ? { authorization: "Bearer " + o.token } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}), ...(o.headers ?? {}) }, ...(body !== undefined ? { body } : {}) });
    const t = await r.text();
    let v = {};
    try { v = JSON.parse(t); } catch {}
    return { status: r.status, ...v, code: v.error?.code };
  };
  const cloud = (cookie, token, method, path, o = {}) => req(cookie, method, "/api/cloud/v1/" + path, { ...o, token });
  const ask = (cookie) => cloud(cookie, null, "GET", "token");
  const cA1 = await h.signIn(A), cA2 = await h.signIn(A), cB = await h.signIn(B);
  for (const c of [cA1, cA2, cB]) ok((await h.enable(c)).status === 200, "sync on");

  // ---- the key chain's side
  const { ctx, device, genesis, add, remove } = await chainOf(e2eIdOf(A), (json) => req(cA1, "POST", "/api/sync/v1/e2e/chain", { json }), ok);

  // ---- a device's proof for a session, and the token it gets
  const sign = async (d, challenge, o = {}) => b64u(await (o.by ?? d).sign.sign(cloudTokenMessage({ ...ctx, challenge, signer: d.id, ...(o.signed ?? {}) })));
  const prove = async (cookie, d, o = {}) => {
    const challenge = o.challenge ?? (await ask(cookie)).challenge;
    return cloud(cookie, null, "POST", "token", { json: { device: d.id, challenge, sig: await sign(d, challenge, o), ...(o.body ?? {}) }, headers: o.headers });
  };

  // ---- no key chain: the session is the device, as before
  const t0 = await ask(cA1);
  ok(t0.status === 200 && /^\d+\.[0-9a-f]{64}$/.test(t0.token) && !("challenge" in t0), "no key chain: the session's own token: " + JSON.stringify(t0));
  const made = await cloud(cA1, t0.token, "POST", "volumes", { json: { sealed_meta: "sealed", config: b64("config"), key_commitment: "kc" } });
  const vid = made.vid;
  ok(made.status === 201, "a volume made by the session");
  const lap = await device("laptop"), phone = await device("phone"), stranger = await device("stranger");
  const c0 = `${Date.now() + 60_000}.${"0".repeat(64)}`;
  ok((await prove(cA1, lap, { challenge: c0 })).status === 401, "a challenge the server didn't make: 401");
  const push0 = await cloud(cA1, t0.token, "POST", `volumes/${vid}/pushes`, { json: { base_generation: 0 } });
  ok(push0.status === 201, "a push opened by the session");

  // (a feed (feed.ts): what it was told, and how it was closed)
  const feed = async (cookie, token) => {
    const r = await h.fetchAt(h.url, "/api/cloud/v1/feed", { headers: { cookie, origin: h.url, upgrade: "websocket", "sec-websocket-protocol": `sagebrush-drive-feed, token.${token}, account.${hashOf(A)}` } });
    if (r.status !== 101) return { status: r.status };
    const s = { status: 101, told: [], closed: null };
    r.webSocket.addEventListener("message", (e) => s.told.push(JSON.parse(e.data)));
    r.webSocket.addEventListener("close", (e) => (s.closed = e.code));
    r.webSocket.accept();
    return s;
  };
  const until = async (f) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); return f(); };
  const bySession = await feed(cA1, t0.token);
  ok(bySession.status === 101, "no key chain: a feed by the session's own token");

  // ---- the chain begins: a session's token, given before or not, is nothing now
  await genesis(lap);
  await add(lap, phone);
  const before = await cloud(cA1, t0.token, "GET", `volumes/${vid}/head`);
  ok(before.status === 401 && before.code === "forbidden", "a session's token once the chain began: 401, for a new one: " + before.status);
  const t1 = await ask(cA1);
  ok(t1.status === 200 && !("token" in t1) && /^\d+\.[0-9a-f]{64}$/.test(t1.challenge) && t1.expires_ms - Date.now() <= 120_000, "a session alone gets a challenge, never a token: " + JSON.stringify(t1));
  ok((await cloud(cA1, t1.challenge, "GET", `volumes/${vid}/head`)).status === 401, "a challenge isn't a token");

  // ---- the proof: a current device's, of this session's challenge, for this account and site
  const p1 = await prove(cA1, lap, { challenge: t1.challenge });
  ok(p1.status === 200 && p1.token.startsWith(lap.id + ".") && p1.expires_ms - Date.now() <= 15 * 60_000, "a current device's proof: a token naming it: " + JSON.stringify(p1));
  // (the signed bytes, written out by hand)
  const byHand = `sagebrush.e2e.cloud-token.v1\n{"account":"${ctx.account}","aud":"https://dev.sagebrush.space","challenge":"${t1.challenge}","signer":"${lap.id}"}`;
  ok(text(cloudTokenMessage({ ...ctx, challenge: t1.challenge, signer: lap.id })) === byHand, "the signed bytes are the domain line and the four fields, sorted");
  let threw = 0;
  for (const c of ["", "hello", t1.challenge + "\n", "x" + t1.challenge]) try { cloudTokenMessage({ ...ctx, challenge: c, signer: lap.id }); } catch { threw++; }
  ok(threw === 4, "a device signs nothing that isn't a challenge");
  for (const [what, p, status] of [
    ["a device the chain doesn't have", await prove(cA1, stranger), 403],
    ["another device's signature under this one's name", await prove(cA1, lap, { by: phone }), 403],
    ["a signature for another account", await prove(cA1, lap, { signed: { account: e2eIdOf(B) } }), 403],
    ["a signature for another site", await prove(cA1, lap, { signed: { aud: "https://sagebrush.space" } }), 403],
    ["a signature of another challenge", await prove(cA1, lap, { signed: { challenge: c0 } }), 403],
    ["a signature naming another signer", await prove(cA1, lap, { signed: { signer: phone.id } }), 403],
    ["another session's challenge", await prove(cA2, lap, { challenge: t1.challenge }), 401],
    ["a token as the challenge", await prove(cA1, lap, { challenge: t0.token }), 401],
    ["another origin's page", await prove(cA1, lap, { headers: { origin: "https://elsewhere.example" } }), 403],
    ["no signature", await prove(cA1, lap, { body: { sig: undefined } }), 400],
    ["a short signature", await prove(cA1, lap, { body: { sig: "AAAA" } }), 400],
    ["a device id that isn't one", await prove(cA1, lap, { body: { device: "x" } }), 400],
  ]) ok(p.status === status && !("token" in p), `${what}: ${status}, no token (${p.status} ${p.code})`);
  const late = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync").then((ns) => ns.get(ns.idFromName("acct:" + hashOf(A))).cloudProof({ account: B, device: lap.id, challenge: t1.challenge, sig: "A".repeat(86) }));
  ok(late.error?.code === "forbidden", "another account's id at this account's object: refused");
  const bTok = await ask(cB);
  ok("token" in bTok && (await cloud(cB, p1.token, "GET", `volumes/${vid}/head`)).status === 401, "another account keeps its session's token, and this one's token is nothing to it");

  // ---- the token: this session's, this device's; as a member it reaches its account's volumes, under its own id
  ok((await cloud(cA1, p1.token, "GET", `volumes/${vid}/head`)).status === 200, "the device reads the volume the session made");
  ok((await cloud(cA2, p1.token, "GET", `volumes/${vid}/head`)).status === 401, "its token in another session: 401");
  ok((await cloud(cA1, phone.id + p1.token.slice(26), "GET", `volumes/${vid}/head`)).status === 401, "its token under another device's name: 401");
  ok((await cloud(cA1, p1.token.slice(27), "GET", `volumes/${vid}/head`)).status === 401, "its token with no device: 401");
  const tPhone = (await prove(cA2, phone)).token;
  ok((await cloud(cB, bTok.token, "GET", `volumes/${vid}/head`)).status === 403, "another account's session: 403");

  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const head = async () => JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
  const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), volume = ns.get(ns.idFromName("vol:" + vid));
  const stage = async (cookie, token, base, tag) => {
    const { push_id } = await cloud(cookie, token, "POST", `volumes/${vid}/pushes`, { json: { base_generation: base } });
    const snap = "snap " + tag, index = "index " + tag, pack = "pack " + tag;
    for (const x of [snap, index, pack]) ok((await cloud(cookie, token, "PUT", `volumes/${vid}/pushes/${push_id}/objects/${sha(x)}`, { body: x })).status === 200, "staged: " + x);
    return { push_id, base_generation: base, snapshot: sha(snap), index: [sha(index)], packs: [sha(pack)], locator: null, declared_bytes: 1 };
  };
  const commit = (cookie, token, json) => cloud(cookie, token, "POST", `volumes/${vid}/commit`, { json });

  const byLap = await feed(cA1, p1.token), byPhone = await feed(cA2, tPhone);
  ok(byLap.status === 101 && byPhone.status === 101 && (await feed(cA2, p1.token)).status === 401 && (await feed(cA1, t0.token)).status === 401, "a feed by a device's token, in its own session only; none by a session's");
  const c1 = await commit(cA1, p1.token, await stage(cA1, p1.token, 0, "one"));
  const movedTo = (s, generation) => s.told.some((m) => m.t === "volume" && m.vid === vid && m.generation === generation);
  ok((await until(() => movedTo(byLap, 1) && movedTo(byPhone, 1))) && (await until(() => bySession.closed === 4411)) && !movedTo(bySession, 1), "a commit: both devices are told; the feed from before the chain is closed to connect again, told nothing: " + JSON.stringify([byLap, byPhone, bySession]));
  ok(c1.status === 200 && (await head()).device === lap.id, "a commit: HEAD names the device by its id in the chain: " + JSON.stringify(c1));
  // (the push the session opened before the chain began isn't the device's: nothing of it is committed)
  ok((await cloud(cA1, p1.token, "POST", `volumes/${vid}/pushes/${push0.push_id}/renew`, { json: {} })).status === 410, "a push opened by a session isn't a device's");

  // ---- a browser with none of an account's keys asks whether anything was ever stored for it: only what is known to be
  //      nothing is said to be, deleted files count, and the answer opens nothing
  {
    const cC = await h.signIn(C), empty = (cookie = cC, o) => cloud(cookie, null, "GET", "token?empty", o), said = (r) => r.status === 200 && r.empty === true && !("token" in r) && !("challenge" in r), not = (r) => r.status === 200 && !("empty" in r) && !("token" in r);
    const n1 = await empty();
    ok(!("empty" in n1), "an account with no keys: not said (the browser makes the first ones, as ever): " + JSON.stringify(n1));
    const { genesis: begin } = await chainOf(e2eIdOf(C), (json) => req(cC, "POST", "/api/sync/v1/e2e/chain", { json }), ok), one = await device("one");
    await begin(one);
    ok(said(await empty()), "keys, and nothing stored: said, with no token and no challenge");
    const ctxC = { ...ctx, account: e2eIdOf(C) }, { challenge } = await ask(cC);
    const tok = (await cloud(cC, null, "POST", "token", { json: { device: one.id, challenge, sig: b64u(await one.sign.sign(cloudTokenMessage({ ...ctxC, challenge, signer: one.id }))) } })).token;
    const { vid: v } = await cloud(cC, tok, "POST", "volumes", { json: { sealed_meta: "sealed", config: b64("config"), key_commitment: "kc" } });
    ok(v && said(await empty()), "a drive nothing was ever put in: said");
    const put = async (base, tag) => {
      const { push_id } = await cloud(cC, tok, "POST", `volumes/${v}/pushes`, { json: { base_generation: base } }), begun = await empty(), xs = ["snap ", "index ", "pack "].map((x) => x + tag);
      for (const x of xs) await cloud(cC, tok, "PUT", `volumes/${v}/pushes/${push_id}/objects/${sha(x)}`, { body: x });
      const r = await cloud(cC, tok, "POST", `volumes/${v}/commit`, { json: { push_id, base_generation: base, snapshot: sha(xs[0]), index: [sha(xs[1])], packs: [sha(xs[2])], locator: null, declared_bytes: 1 } });
      return { r, begun };
    };
    const first = await put(0, "a file");
    ok(first.r.status === 200 && not(first.begun) && not(await empty()), "a file on its way there, and once it is: no more said: " + JSON.stringify(first));
    const gone = await put(1, "the file deleted again");
    ok(gone.r.status === 200 && not(await empty()), "deleted again: never said again: " + JSON.stringify(gone));
    ok(not(await empty(cA1)), "an account with a drive that has files: not said");
    const own = "empty" in (await empty(cB)), out = await empty(""), far = await empty(cC, { headers: { origin: "https://elsewhere.example" } }), key = await cloud(cC, tok, "GET", "token?empty", { headers: { cookie: "" } });
    ok(!own && out.status === 401 && far.status === 403 && key.status === 401, "only the account's own session, on this site's pages, is told: " + JSON.stringify([out.status, far.status, key.status]));
  }

  // ---- removed: the phone's commit is held just before the swap, the laptop removes it, and nothing is published
  const w = await stage(cA2, tPhone, 1, "two");
  await volume.testHold({ name: "swap" });
  const running = commit(cA2, tPhone, w);
  await Promise.race([volume.testReached(), running.then((r) => { throw new Error("the commit wasn't held: " + JSON.stringify(r)); })]);
  await remove(lap, phone);
  await volume.testOpen({ name: "swap" });
  const cut = await running;
  ok(cut.status === 403 && cut.code === "removed" && (await head()).generation === 1, "removed while its commit ran: 403, HEAD where it was: " + JSON.stringify(cut));
  const all = [
    ["GET", `volumes/${vid}/head`], ["GET", `volumes/${vid}/keys`], ["GET", `volumes/${vid}/objects/config`], ["GET", "own"],
    ["POST", "own", { json: { vid } }], ["POST", "volumes", { json: { sealed_meta: "s", config: b64("c"), key_commitment: "kc" } }], ["POST", `volumes/${vid}/pushes`, { json: { base_generation: 1 } }],
    ["POST", `volumes/${vid}/pushes/${w.push_id}/renew`, { json: {} }], ["PUT", `volumes/${vid}/pushes/${w.push_id}/objects/${sha("x")}`, { body: "x" }], ["POST", `volumes/${vid}/commit`, { json: w }],
    ["POST", `volumes/${vid}/credentials`, { json: { mode: "read" } }], ["POST", `volumes/${vid}/read-urls`, { json: { objects: [{ kind: "config" }] } }], ["POST", `volumes/${vid}/pushes/${w.push_id}/upload-urls`, { json: { objects: [{ name: sha("x"), size: 1 }] } }],
  ];
  for (const [m, path, o] of all) {
    const r = await cloud(cA2, tPhone, m, path, o);
    ok(r.status === 403 && r.code === "removed", `removed: ${m} ${path.replace(vid, "<vid>").replace(w.push_id, "<push>")}: 403 (${r.status} ${r.code})`);
  }
  ok((await prove(cA2, phone)).status === 403, "a removed device gets no new token");
  ok((await cloud(cA1, p1.token, "GET", `volumes/${vid}/head`)).status === 200, "the device that stayed goes on with the token it had");
  // (the account can't say, at the swap: nothing is committed, and the same push commits when it can)
  {
    const again = await stage(cA1, p1.token, 1, "three");
    const accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), account = accounts.get(accounts.idFromName("acct:" + hashOf(A)));
    await volume.testHold({ name: "swap" });
    const held = commit(cA1, p1.token, again);
    await Promise.race([volume.testReached(), held.then((r) => { throw new Error("the commit wasn't held: " + JSON.stringify(r)); })]);
    await account.testFailDevice();
    await volume.testOpen({ name: "swap" });
    const unsaid = await held;
    ok(unsaid.status === 503 && (await head()).generation === 1, "the account can't say at the swap: 503, HEAD where it was: " + JSON.stringify(unsaid));
    const r = await commit(cA1, p1.token, again);
    ok(r.status === 200 && r.generation === 2, "and commits: " + JSON.stringify(r));
    ok((await until(() => movedTo(byLap, 2) && byPhone.closed === 4403)) && !movedTo(byPhone, 2), "the device that stayed is told; the removed one's feed is closed, told nothing: " + JSON.stringify([byLap, byPhone]));
    ok((await feed(cA2, tPhone)).status === 403, "and a removed device gets no feed");
    // (a compaction asks at its swap as well)
    const { push_id: p } = await cloud(cA1, p1.token, "POST", `volumes/${vid}/pushes`, { json: { base_generation: 2 } }), set = "set-" + "a".repeat(32);
    await cloud(cA1, p1.token, "PUT", `volumes/${vid}/pushes/${p}/objects/${sha("shard")}`, { body: "shard" });
    ok((await cloud(cA1, p1.token, "POST", `volumes/${vid}/pushes/${p}/locator`, { json: { object: set, shards: [{ shard: "00", sha256: sha("shard") }] } })).status === 200, "a set stored");
    const compact = () => cloud(cA1, p1.token, "POST", `volumes/${vid}/locator`, { json: { push_id: p, locator: { set, p: 2, covers: again.index } } });
    await volume.testHold({ name: "swap" });
    const swapping = compact();
    await Promise.race([volume.testReached(), swapping.then((r) => { throw new Error("the compaction wasn't held: " + JSON.stringify(r)); })]);
    await account.testFailDevice();
    await volume.testOpen({ name: "swap" });
    const no = await swapping;
    ok(no.status === 503 && (await head()).locator === null, "the account can't say at a compaction's swap: 503, HEAD as it was: " + JSON.stringify(no));
    ok((await compact()).status === 200 && (await head()).locator?.set === set, "and it compacts");
  }

  // ---- the account can't say what the device is: 503, said as JSON, on every kind of request; nothing is published
  {
    const accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), account = accounts.get(accounts.idFromName("acct:" + hashOf(A)));
    const w = await stage(cA1, p1.token, 2, "four"), challenge = (await ask(cA1)).challenge;
    for (const [what, send] of [
      ["GET token", () => ask(cA1)],
      ["GET head", () => cloud(cA1, p1.token, "GET", `volumes/${vid}/head`)],
      ["commit", () => commit(cA1, p1.token, w)],
    ]) {
      await account.testFailDevice();
      const r = await send();
      ok(r.status === 503 && r.code === "unavailable" && !("token" in r) && !("challenge" in r), `the account can't say: ${what}: 503 (${r.status} ${r.code})`);
    }
    await account.testFailProof();
    const r = await prove(cA1, lap, { challenge });
    ok(r.status === 503 && r.code === "unavailable" && !("token" in r), `the account can't say: POST token: 503 (${r.status} ${r.code})`);
    ok((await head()).generation === 2, "and HEAD is where it was");
    const c = await commit(cA1, p1.token, w);
    ok(c.status === 200 && c.generation === 3, "asked again, it commits: " + JSON.stringify(c));
  }

  // ---- the page's client: a challenge answered by this browser's device; none here, said so
  {
    const f = (cookie) => (u, init = {}) => h.fetchAt(h.url, u.slice(h.url.length), { ...init, headers: { ...(init.headers ?? {}), cookie, origin: h.url, ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}) } });
    let asked = 0, loaded = [];
    const keys = (d) => ({ cloudProof: async (challenge) => ({ device: d.id, sig: await sign(d, challenge) }) });
    const chunk = async () => ({ DeviceKeys: { load: async (expect) => (loaded.push(expect), keys(lap)) } });
    const mine = new CloudClient(h.url, { fetch: f(cA1), device: () => (asked++, pageDevice((p) => f(cA1)(h.url + p), chunk)) });
    const got = await Promise.all([mine.head(vid), mine.head(vid)]);
    ok(got.every((x) => x.generation === 3) && asked === 1, "the page's client: one proof for calls that start together: " + asked);
    ok(JSON.stringify(loaded) === JSON.stringify([ctx.account]), "its device loaded for the E2E account of the signed-in account: " + loaded);
    const fails = async (p) => { try { await p; return null; } catch (e) { return e; } };
    const none = await fails(new CloudClient(h.url, { fetch: f(cA1), device: async () => null }).head(vid));
    ok(none instanceof CloudError && none.status === 403 && none.code === "device" && none.fromToken, "a browser that isn't one of the devices: refused, saying so: " + none);
    const gone = await fails(new CloudClient(h.url, { fetch: f(cA2), device: async () => keys(phone) }).head(vid));
    ok(gone instanceof CloudError && gone.status === 403 && gone.code === "device" && gone.fromToken, "a removed one: refused: " + gone);
    asked = 0;
    const plain = await new CloudClient(h.url, { fetch: f(cB), device: async () => (asked++, null) }).createVolume({ sealed_meta: "s", config: b64("c"), key_commitment: "kc" });
    ok(plain.generation === 0 && asked === 0, "an account with no key chain: no device is asked for");
    const signedOut = await fails(pageDevice(async () => new Response("{}", { status: 401 }), chunk));
    ok(signedOut instanceof Error && loaded.length === 1, "signed out: no device is loaded");
  }

  // ---- "Delete my synced data" keeps the chain, and so who the devices are: a session alone is still not one
  const gen = (await req(cA1, "GET", "/api/sync/v1/status")).generation;
  const del = await req(cA1, "POST", "/api/sync/v1/delete", { json: { confirm: "delete", generation: gen } });
  let st;
  for (let i = 0; i < 100 && (st = (await req(cA1, "GET", "/api/sync/v1/status")).state) !== "off"; i++) await new Promise((r) => setTimeout(r, 100));
  ok(del.status === 202 && st === "off", `synced data deleted: ${del.status} ${st}`);
  ok("challenge" in (await ask(cA1)) && (await cloud(cA1, t0.token, "GET", `volumes/${vid}/head`)).status === 401, "with sync's data deleted, a session alone still gets no token");
  // (a current device goes on: its token, a new one, and the chain the page checks itself against)
  ok((await cloud(cA1, p1.token, "GET", `volumes/${vid}/head`)).status === 200, "a current device's token goes on");
  const off = await prove(cA1, lap);
  ok(off.status === 200 && off.token.startsWith(lap.id + "."), "and it proves itself for a new one: " + off.status);
  ok((await cloud(cA1, off.token, "GET", `volumes/${vid}/head`)).status === 200, "which opens the volume");
  const chain = await req(cA1, "GET", "/api/sync/v1/e2e/chain?from=0");
  ok(chain.status === 200 && chain.account === ctx.account && chain.entries.length === 3, `the page reads the account's chain: ${chain.status}`);
  ok((await prove(cA2, phone)).status === 403, "a removed one still gets none");
  // (a lost device is still removed with sync off, and stops at once)
  const tablet = await device("tablet");
  await add(lap, tablet);
  const tTablet = (await prove(cA2, tablet)).token;
  ok((await cloud(cA2, tTablet, "GET", `volumes/${vid}/head`)).status === 200, "a device added with sync off opens the volume");
  await remove(lap, tablet);
  const cutOff = await cloud(cA2, tTablet, "GET", `volumes/${vid}/head`);
  ok(cutOff.status === 403 && cutOff.code === "removed", `and removed with sync off, no longer: ${cutOff.status} ${cutOff.code}`);
  // (another account at this object, and an account with no chain)
  const accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), account = accounts.get(accounts.idFromName("acct:" + hashOf(A)));
  ok((await account.e2eChain({ account: B, from: 0 })).error?.code === "forbidden" && (await account.cloudProof({ account: B, device: lap.id, challenge: t1.challenge, sig: "A".repeat(86) })).error?.code === "forbidden", "with sync off, another account's id at this account's object: refused");
  const genB = (await req(cB, "GET", "/api/sync/v1/status")).generation;
  await req(cB, "POST", "/api/sync/v1/delete", { json: { confirm: "delete", generation: genB } });
  let stB;
  for (let i = 0; i < 100 && (stB = (await req(cB, "GET", "/api/sync/v1/status")).state) !== "off"; i++) await new Promise((r) => setTimeout(r, 100));
  const none = await req(cB, "GET", "/api/sync/v1/e2e/chain?from=0");
  ok(stB === "off" && none.status === 200 && none.entries.length === 0 && "token" in (await ask(cB)), `an account with no chain, sync off: it is told that there is none (it may begin one, for its cloud volumes: test-my-files-chain.mjs), and its session is the device: ${none.status}`);
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: who reaches an account's cloud volumes, ${count} checks`);
process.exit(failures ? 1 : 0);
