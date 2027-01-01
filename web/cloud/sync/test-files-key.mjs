// ci: web-sync.13 order=41
// A cloud volume's later keys (web/sync/e2e-chain.ts, web/cloud/sync/volume.ts), in Miniflare with real Durable Objects and a
// key chain made as devices make it. A key after the first is begun for a new epoch, and its number is that epoch's and one
// more. HEAD names the key it is under, never an older one than before, with the sealed list of what was before that key. From
// the time CLOUD_KEY_NEEDED_FROM says, a save under an older key than the epoch asks for is refused.
//
//   node web/cloud/sync/test-files-key.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { b64u, chainOf, e2eIdOf, hashOf } from "./test-chain.mjs";
import { random } from "../../workspace/fleet/core/bytes.mjs";
import { cliTokenMessage } from "../../workspace/e2e/cli-token.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage } from "../../workspace/e2e/volume-key.mjs";

const A = "c1c1c1c1-0021-4c1c-8c1c-c1c1c1c1c121", B = "c1c1c1c1-0022-4c1c-8c1c-c1c1c1c1c122";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const J = JSON.stringify, sha = (b) => createHash("sha256").update(b).digest("hex"), b64 = (s) => Buffer.from(s).toString("base64");
const time = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
const HOUR = 3600_000;

const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
let bucket = null;
// (R2's DeleteObjects, done on the test's bucket)
const outbound = async (req) => {
  await bucket.delete([...(await req.text()).matchAll(/<Key>([^<]*)<\/Key>/g)].map((x) => x[1]));
  return new Response("<DeleteResult></DeleteResult>");
};
const h = await startCloud({ limits: Object.fromEntries(["CLOUD_DEVICE_IP", "CLOUD_DEVICE_FAIL"].map((n, i) => [n, { namespace_id: "7110" + i, simple: { limit: 1000, period: 60 } }])), accounts: [A, B], cloud: true, bindings: { SYNC_E2E: "1", ...R2 }, outbound });
try {
  const cookie = await h.signIn(A);
  let token = null;
  const raw = (method, path, o = {}) => {
    const body = o.json !== undefined ? J(o.json) : o.body;
    return h.fetchAt(h.url, path, { method, headers: { cookie, origin: h.url, ...(token ? { authorization: "Bearer " + token } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}) }, ...(body !== undefined ? { body } : {}) });
  };
  const req = async (method, path, o) => {
    const r = await raw(method, path, o), v = await r.json().catch(() => ({}));
    return { ...v, status: r.status, code: v.error?.code };
  };
  const cloud = (method, path, o) => req(method, "/api/cloud/v1/" + path, o);
  ok((await h.enable(cookie)).status === 200, "sync on");
  const { ctx, device, genesis, add, turn, state } = await chainOf(e2eIdOf(A), (json) => req("POST", "/api/sync/v1/e2e/chain", { json }), ok);
  const lap = await device("laptop");
  await genesis(lap);
  const { challenge } = await cloud("GET", "token");
  token = (await cloud("POST", "token", { json: { device: lap.id, challenge, sig: b64u(await lap.sign.sign(cloudTokenMessage({ ...ctx, challenge, signer: lap.id }))) } })).token;
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const objects = async (name, id) => { const ns = await h.mf.getDurableObjectNamespace(name, "sync"); return ns.get(ns.idFromName(id)); };
  const volume = (vid) => objects("SYNC_VOLUME", "vol:" + vid);
  const make = async () => (await cloud("POST", "volumes", { json: { sealed_meta: "m", config: b64("config"), key_commitment: "kc" } })).vid;

  // ---- a key's rows
  const K = "/api/sync/v1/e2e/volume-key";
  const signed = async (vid, number, epoch = state().epoch.n, commitment = b64u(Buffer.from(sha(`key ${number} of ${vid}`), "hex"))) => {
    const sealed = random(SEALED_VOLUME_KEY);
    sealed[0] = 1;
    const row = { key_gen: number, recipient_kind: "account-epoch", recipient_id: String(epoch), alg: 1, commitment, signer: lap.id };
    const sig = b64u(await lap.sign.sign(await volumeKeyPutMessage({ account: ctx.account, chainGeneration: state().generation, vid, keyGen: number, recipientKind: row.recipient_kind, recipientId: row.recipient_id, alg: 1, sealed, commitment, signer: lap.id })));
    return { ...row, sealed: b64u(sealed), sig };
  };
  const put = async (vid, ...a) => req("PUT", `${K}/${vid}`, { json: await signed(vid, ...a) });
  const rows = async (vid) => (await req("GET", `${K}/${vid}`)).keys.map((k) => [k.key_gen, k.recipient_id, "before_gen" in k ? k.before_gen : "not known"].join());
  const listed = async (vid) => { const v = (await req("GET", K)).volumes.find((x) => x.vid === vid); return v && [v.key_gen, v.epoch].join(); };
  const is = (r, status, what, more = () => true) => ok(r.status === status && more(r), `${what}: ${status} (${J(r)})`);

  /** the numbers of a volume's keys that the list says aren't sealed for the epoch now */
  const unsealed = async (...vids) => { const v = new Map((await req("GET", K)).volumes.map((x) => [x.vid, x.unsealed])); return vids.map((x) => J(v.get(x))).join(" "); };

  const vid = await make(), V = `volumes/${vid}`, vol = await volume(vid);
  is(await put(vid, 1), 201, "the first key");
  is(await put(vid, 2), 400, "a second in the first epoch");
  const three = await make(), many = [];
  for (let i = 0; i < 12; i++) many.push(await make());
  for (const v of [three, ...many]) is(await put(v, 1), 201, "another volume's first key");
  ok(await unsealed(vid, three, ...many) === [vid, three, ...many].map(() => "[]").join(" "), "sealed for the epoch now: none is told of");
  for (const n of [0, -1, 1.5, "1"]) is(await req("PUT", `${K}/${vid}`, { json: { key_gen: n } }), 400, `a key numbered ${J(n)}`);
  await turn(lap);
  const account = () => objects("SYNC_ACCOUNT", "acct:" + hashOf(A)), HOST = "v_" + "a".repeat(22);
  const hosts = await (await account()).e2eVolumeKeyPut({ account: A, volume: HOST, body: await signed(HOST, 2) });
  ok(hosts.error?.code === "invalid" && hosts.error.message.includes("key 1 alone"), "a host's saved folder has no second key: " + J(hosts));
  is(await put(vid, 2), 201, "the second key, in the second epoch");
  is(await put(three, 2), 201, "another volume's second");
  is(await put(vid, 2, undefined, b64u(random(32))), 409, "another key of the same number", (r) => r.reason === "commit_mismatch");
  await turn(lap);
  is(await put(three, 3), 201, "and its third");
  for (const v of many.slice(6)) is(await put(v, 1), 201, "a first key, sealed for this epoch too");
  ok(await unsealed(three, vid) === "[1,2] [1,2]" && await listed(three) === "3,2", "of three keys the two that aren't sealed for the epoch now, though the last one is: " + await unsealed(three, vid));
  ok(await unsealed(...many) === many.map((_, i) => (i < 6 ? "[1]" : "[]")).join(" "), "each of many volumes has its own: " + await unsealed(...many));
  is(await put(three, 1), 201, "the first of the three, sealed again");
  ok(await unsealed(three) === "[2]", "one between them is left: " + await unsealed(three));
  is(await put(three, 2), 201, "and the second");
  ok(await unsealed(three) === "[]", "none is left: " + await unsealed(three));
  await turn(lap);
  ok(await unsealed(three) === "[1,2,3]", "a new epoch: all of them again, in order: " + await unsealed(three));
  {
    // (an account without a key chain: a browser that asked to be let in has made the tables)
    const its = await objects("SYNC_ACCOUNT", "acct:" + hashOf(B)), list = async () => J(await its.e2eVolumesSealed({ account: B }).catch((e) => String(e)));
    const before = await list(), asked = await its.e2eMailPost({ account: B, session: "a".repeat(26), phase: 1, msg: "let me in" });
    ok(!!asked.ok && before === '{"ok":{"volumes":[]}}' && (await list()) === before, `no key chain, and its tables there: no volumes (${J(asked)} ${before} ${await list()})`);
  }
  // (epoch 3 now: 4 is its key, and 3 never was)
  is(await put(vid, 3), 409, "a key of an epoch that is over", (r) => r.reason === "epoch_over");
  is(await put(vid, 5), 400, "a key of an epoch to come");
  is(await put(vid, 1), 201, "the first key, sealed for this epoch too");
  ok(await listed(vid) === "2,1", "the list gives the last key's number and epoch, not the first one's newer row: " + await listed(vid));
  is(await put(vid, 4), 201, "the fourth key");
  ok(J(await rows(vid)) === J(["1,0,", "1,3,", "2,1,1", "4,3,2"]), "each row says which key was before its own: " + J(await rows(vid)));
  await turn(lap);
  is(await put(vid, 4), 201, "the fourth key, sealed for the next epoch");
  ok((await rows(vid)).at(-1) === "4,4,2" && (await listed(vid)) === "4,4", "it says the same key before it, and the list the newer epoch: " + J(await rows(vid)));
  const late = await make();
  is(await put(late, 5), 201, "a volume whose first row is of a later key");
  is(await put(late, 1), 409, "none comes in below it", (r) => r.reason === "key_over" && r.key_gen === 5);
  ok(J(await rows(late)) === J(["5,4,"]), "nothing was before it: " + J(await rows(late)));

  await (await account()).testE2E({ noBefore: late });
  ok(J(await rows(late)) === J(["5,4,not known"]) && (await rows(vid))[0] === "1,0,", "a later key whose line is missing: what was before it isn't said, which isn't the same as nothing: " + J(await rows(late)));

  // ---- HEAD's key
  const stored = async (v = vid) => (await bucket.get(`v/${v}/HEAD`)).text();
  const generation = async () => JSON.parse(await stored()).generation;
  /** a push with its objects staged, and its commit's body; `list`: what the list of what was before holds */
  const stage = async (tag, { key_gen, list, of = V, base, deletes } = {}) => {
    const gen = base ?? (await generation()), p = await cloud("POST", `${of}/pushes`, { json: { base_generation: gen, key_gen, deletes } });
    if (p.status !== 201) return p;
    for (const x of ["snap " + tag, "index " + tag, "pack " + tag, ...(list ? [list] : [])]) is(await cloud("PUT", `${of}/pushes/${p.push_id}/objects/${sha(x)}`, { body: x }), 200, "staged " + x);
    return { push_id: p.push_id, base_generation: gen, snapshot: sha("snap " + tag), index: [sha("index " + tag)], packs: [sha("pack " + tag)], locator: null, declared_bytes: 1, ...(key_gen === undefined ? {} : { key_gen }), ...(list ? { before: sha(list) } : {}) };
  };
  const commit = (json, of = V) => cloud("POST", `${of}/commit`, { json });
  const refused = async (json, status, code, what) => {
    const was = await stored(), r = await commit(json);
    ok(r.status === status && r.code === code && (await stored()) === was, `${what}: ${status} ${code}, HEAD as it was (${J(r)})`);
    return r;
  };

  // (no number and no switch: HEAD and the answers have the fields they had before there were later keys)
  const plain = await stage("plain");
  is(await commit(plain), 200, "a commit that says no key");
  const first = JSON.parse(await stored());
  ok(J(first) === J({ v: 1, snapshot: plain.snapshot, generation: 1, device: lap.id, time_ms: first.time_ms, declared_bytes: 1, index: plain.index, locator: null, sealed_meta: "m" }), "HEAD has no new field: " + J(first));
  const answer = await (await raw("GET", `/api/cloud/v1/${V}/head`)).json();
  ok(J(Object.keys(answer)) === J(["snapshot", "generation", "etag", "index", "locator", "sealed_meta"]), "nor has the answer: " + J(answer));
  is(await commit(await stage("one", { key_gen: 1 })), 200, "a commit that says the first key");
  ok(!("key_gen" in JSON.parse(await stored())), "is the same as one that says none");

  // (the refusals, and their order)
  const LIST = "the first list", OTHER = "another list";
  const t = await stage("turn", { key_gen: 4, list: LIST });
  await refused({ ...t, key_gen: "4" }, 400, "invalid", "a number that is none");
  await refused({ ...t, before: "x" }, 400, "invalid", "a list's name that is none");
  await refused({ ...t, before: t.snapshot }, 400, "invalid", "one object as the snapshot and the list");
  await refused({ ...t, base_generation: 1, key_gen: 9 }, 409, "conflict", "a stale base comes before the key");
  await refused({ ...t, key_gen: 3, before: undefined }, 400, "key_unknown", "a key that was never stored, before its missing list");
  await refused({ ...t, key_gen: 6 }, 400, "key_unknown", "a key of an epoch to come");
  await refused({ ...t, before: undefined }, 400, "before_missing", "a newer key without the list");
  await refused({ ...t, key_gen: 1 }, 400, "before_differs", "a list under the same key");
  await refused({ ...t, before: sha("never staged") }, 410, "gone", "a list that isn't staged");
  // (opened now, under the first key: refused as they are committed)
  const old = await stage("old", { base: 3 }), older = await stage("older", { key_gen: 2, list: LIST, base: 3 }), stale = await stage("stale");
  is(await commit(t), 200, "the turn to the fourth key");
  let now = await cloud("GET", `${V}/head`);
  ok(now.key_gen === 4 && now.before === sha(LIST) && now.generation === 3, "HEAD names the key and the list: " + J(now));

  const LOWER = (r, n) => r.error.needed === n && r.error.message === "Reload this page, or update sb-cloud. My files have a new key, and what you changed here waits until then.";
  ok(LOWER(await refused(old, 400, "key_lower", "a save that says no key, on a later one"), 4), "in the words of a key that is needed");
  ok(LOWER(await refused(older, 400, "key_lower", "a save under the second key"), 4), "the same");
  const moved = (r) => r.code === "conflict" && r.head.key_gen === 4 && r.head.before === sha(LIST) && r.head.generation === 3 && r.head.snapshot === t.snapshot;
  is(await commit(stale), 409, "a save on a base that HEAD has left: HEAD's key and list are in the answer", moved);
  for (const n of [undefined, 1, 2, 3]) is(await cloud("POST", `${V}/pushes`, { json: { base_generation: 3, key_gen: n } }), 409, `a push under key ${n}: refused as it is opened`, moved);
  const byCli = await vol.push({ owner: hashOf(A), device: lap.id, base_generation: 3, cli: true });
  ok(byCli.error?.code === "key_lower" && byCli.error.needed === 4, "a command line isn't told to try again, but which key is needed: " + J(byCli));
  const other = await stage("other", { key_gen: 4, list: OTHER });
  await refused(other, 400, "before_differs", "the same key with another list");
  await refused({ ...other, before: undefined }, 400, "before_differs", "the same key with no list");
  const again = await stage("again", { key_gen: 4 });
  is(await commit({ ...again, before: sha(LIST) }), 200, "the next save under it, with its list");

  // (the list read: through the Worker, and by an address of the store's own)
  const read = await raw("GET", `/api/cloud/v1/${V}/objects/before/${sha(LIST)}`);
  ok(read.status === 200 && (await read.text()) === LIST, "the list is read through the Worker: " + read.status);
  const direct = await cloud("POST", `${V}/read-urls`, { json: { objects: [{ kind: "before", id: sha(LIST) }] } });
  ok(direct.status === 200 && direct.urls[0].url.includes(`/v/${vid}/before/${sha(LIST)}?`), "and an address is given for it: " + J(direct));

  // (a compaction and the sweep leave both as they are)
  const l = await stage("locator", { key_gen: 4 }), set = "set-" + sha("set").slice(0, 32), shard = "a shard";
  is(await cloud("PUT", `${V}/pushes/${l.push_id}/objects/${sha(shard)}`, { body: shard }), 200, "a shard staged");
  is(await cloud("POST", `${V}/pushes/${l.push_id}/locator`, { json: { object: set, shards: [{ shard: "001", sha256: sha(shard) }] } }), 200, "and in place");
  is(await cloud("POST", `${V}/locator`, { json: { push_id: l.push_id, locator: { set, p: 3, covers: again.index } } }), 200, "a compaction");
  await vol.testAhead({ ms: 40 * 24 * HOUR });
  await vol.testAlarm();
  await vol.testAhead({ ms: 0 });
  now = await cloud("GET", `${V}/head`);
  ok(now.locator?.set === set && now.key_gen === 4 && now.before === sha(LIST) && (await bucket.head(`v/${vid}/before/${sha(LIST)}`)) !== null, "after a compaction and the sweep HEAD names both, and the list is there: " + J(now));

  // (the account can't be asked: nothing is committed, and the same push commits when it can)
  await turn(lap);
  is(await put(vid, 6), 201, "the sixth key");
  const w = await stage("asked", { key_gen: 6, list: OTHER });
  await vol.testNoAccount({ on: true });
  await refused(w, 503, "unavailable", "the account can't say");
  await vol.testNoAccount({ on: false });

  // (two browsers turn to it at once: one HEAD)
  const w2 = await stage("asked too", { key_gen: 6, list: OTHER });
  const both = await Promise.all([commit(w), commit(w2)]);
  ok(J(both.map((r) => r.status).sort()) === "[200,409]" && (await generation()) === 5, "two at once: one is HEAD, the other is told to read it: " + J(both));

  // ---- from a time on: a save under an older key than the epoch asks for
  const NEEDED = "Reload this page, or update sb-cloud. My files have a new key, and what you changed here waits until then.";
  const from = (t) => vol.testEnv({ CLOUD_KEY_NEEDED_FROM: t });
  const opened = (key_gen) => cloud("POST", `${V}/pushes`, { json: { base_generation: 5, key_gen } });
  const needed = (r) => r.code === "key_needed" && r.error.needed === 7 && r.error.message === NEEDED;
  await turn(lap);
  // (epoch 6 now, which asks for 7)
  for (const [t, what] of [[undefined, "unset"], ["", "empty"], ["soon", "not a time"], [time(Date.now() + HOUR), "an epoch begun before the time"]]) {
    await from(t);
    is(await opened(6), 201, `the time ${what}: the sixth key goes on`);
  }
  const held = await stage("held", { key_gen: 6 });
  await from(time(Date.now() - HOUR));
  is(await opened(6), 403, "an epoch begun after the time: no push under the sixth key", needed);
  is(await opened(undefined), 409, "nor under the first, which HEAD has left", (r) => r.head.key_gen === 6);
  ok(needed(await refused({ ...held, before: sha(OTHER) }, 403, "key_needed", "nor a commit of a push opened before")), "it says which key is needed, in the page's words");
  ok((await bucket.head(`v/${vid}/data/${held.packs[0].slice(0, 2)}/${held.packs[0]}`)) === null, "and nothing of it is copied");
  await refused({ ...held, before: undefined }, 400, "before_differs", "a wrong list is said first");
  is(await put(vid, 7), 201, "the seventh key");
  const seven = await stage("seven", { key_gen: 7, list: "the third list" });
  is(await commit(seven), 200, "and a save under it");

  // (a new epoch while a commit is just before its swap)
  const racing = await stage("racing", { key_gen: 7 }), was = await stored();
  await vol.testHold({ name: "swap" });
  const running = commit({ ...racing, before: seven.before });
  await Promise.race([vol.testReached(), running.then((r) => { throw new Error("the commit wasn't held: " + J(r)); })]);
  await turn(lap);
  await vol.testOpen({ name: "swap" });
  const cut = await running;
  ok(cut.status === 403 && cut.code === "key_needed" && cut.error.needed === 8 && (await stored()) === was, "an epoch begun during a commit: refused at its swap: " + J(cut));

  // (the account's object in memory for nothing else yet: it reads its chain for this)
  await h.rebind({ SYNC_E2E: "1", ...R2, CLOUD_KEY_NEEDED_FROM: time(Date.now() - HOUR) });
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const direct2 = await (await volume(vid)).push({ owner: hashOf(A), device: lap.id, base_generation: 6, key_gen: 7 });
  ok(direct2.error?.code === "key_needed" && direct2.error.needed === 8, "the same by the site's own setting, asked first after a restart: " + J(direct2));

  // (the time taken back: older keys than the epoch's go on, but never one older than HEAD's)
  await h.rebind({ SYNC_E2E: "1", ...R2 });
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  is(await cloud("POST", `${V}/pushes`, { json: { base_generation: 6, key_gen: 6 } }), 409, "with the time unset, a lower key, also after a restart", (r) => r.head.key_gen === 7);
  is(await commit({ ...(await stage("same", { key_gen: 7 })), before: seven.before }), 200, "HEAD's own key goes on");

  // (an account with no room: what only deletes files goes up, and takes the new key with it)
  await h.rebind({ SYNC_E2E: "1", ...R2, CLOUD_STORED_BYTES: "0" });
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  is(await put(vid, 8), 201, "without room: a new key is stored");
  is(await stage("more", { key_gen: 8, list: "the fourth list" }), 507, "and nothing more goes up under it");
  is(await commit(await stage("less", { key_gen: 8, list: "the fourth list", deletes: true })), 200, "but for a save that only deletes, with its list");
  now = await cloud("GET", `${V}/head`);
  ok(now.key_gen === 8 && now.before === sha("the fourth list"), "HEAD is under the new key: " + J(now));

  // ---- the command line: refused in words of its own
  await h.rebind({ SYNC_E2E: "1", ...R2, CLOUD_CLI: "1", CLOUD_KEY_NEEDED_FROM: time(Date.now() - HOUR) });
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const server = await device("server"), SB = "My files have a new key. Update sb-cloud, then run this again. Nothing was changed in Cloud.";
  server.rec.kind = "cli";
  await add(lap, server);
  const cli = async (method, path, json, bearer) => {
    const r = await h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers: { "content-type": "application/json", ...(bearer ? { authorization: "Bearer " + bearer } : {}) }, ...(json ? { body: J(json) } : {}) }), v = await r.json();
    return { ...v, status: r.status, code: v.error?.code };
  };
  const asks = (await cli("POST", "device/challenge", { account: A, device: server.id })).challenge;
  const its = (await cli("POST", "device/token", { account: A, device: server.id, challenge: asks, sig: b64u(await server.sign.sign(cliTokenMessage({ ...ctx, challenge: asks, signer: server.id }))) })).token;
  is(await cli("POST", `${V}/pushes`, { base_generation: 8 }, its), 400, "a push that says no key", (r) => r.code === "key_lower" && r.error.needed === 8 && r.error.message === SB);
  const now8 = await cli("POST", `${V}/pushes`, { base_generation: 8, key_gen: 8 }, its);
  is(now8, 201, "under HEAD's key it is opened");
  is(await cli("POST", `${V}/commit`, { push_id: now8.push_id, base_generation: 8, snapshot: sha("a"), index: [sha("b")], packs: [], locator: null, declared_bytes: 1 }, its), 400, "a commit that says no key", (r) => r.code === "key_lower" && r.error.message === SB);
  await turn(lap, [lap, server]);
  const again9 = (await cli("POST", "device/challenge", { account: A, device: server.id })).challenge;
  const its9 = (await cli("POST", "device/token", { account: A, device: server.id, challenge: again9, sig: b64u(await server.sign.sign(cliTokenMessage({ ...ctx, challenge: again9, signer: server.id }))) })).token;
  is(await cli("POST", `${V}/pushes`, { base_generation: 8, key_gen: 8 }, its9), 403, "under a key that the epoch has left", (r) => r.code === "key_needed" && r.error.needed === 9 && r.error.message === SB);

  // (the chain's head and its entries never agree: it can't be said, and that is answered)
  await (await account()).testE2E({ headBy: 1 });
  is(await cloud("POST", `${V}/pushes`, { json: { base_generation: 8, key_gen: 8 } }), 503, "an account whose epoch can't be told", (r) => r.code === "unavailable");
  await (await account()).testE2E({ headBy: -1 });

  // ---- a volume deleted: its keys' rows go with it, and its lists
  const kept = async () => (await (await account()).testE2E({})).e2e_volume_before, had = await kept(), last = await volume(vid);
  let gone = await last.purge({ vid, owner: hashOf(A) });
  // (it is done once no address given for an upload can still be used)
  await last.testAhead({ ms: 24 * HOUR });
  for (let i = 0; i < 10 && gone.ok?.state === "deleting"; i++) gone = await last.purge({ vid, owner: hashOf(A) });
  ok(gone.ok?.state === "deleted" && had === 7 && (await kept()) === 2 && (await rows(vid)).length === 0 && (await bucket.list({ prefix: `v/${vid}/before/` })).objects.length === 0, `deleted, with its keys and lists: ${J(gone)} ${had} ${await kept()}`);
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a cloud volume's later keys, ${count} checks`);
process.exit(failures ? 1 : 0);
