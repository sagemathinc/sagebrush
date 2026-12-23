// ci: web-sync.12 order=57
// A cloud volume's locator (web/cloud/sync/cloud-route.ts .../locator, volume.ts), in Miniflare with real Durable Objects
// and R2: a push stores only its own shards (the deltas of index files it adds, one new set), never over one that is
// there; a compaction changes HEAD's locator alone, by compare-and-swap; a commit carries HEAD's set on; and shards are
// read back by the account that owns the volume only.
//
//   node web/cloud/sync/test-cloud-locator.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";

const A = "c1c1c1c1-0031-4c1c-8c1c-c1c1c1c1c131", B = "c1c1c1c1-0032-4c1c-8c1c-c1c1c1c1c132";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64 = (s) => Buffer.from(s).toString("base64");
const J = JSON.stringify;
const setId = (n) => "set-" + sha("set" + n).slice(0, 32);

const h = await startCloud({ accounts: [A, B], cloud: true, bindings: { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) }, outbound: () => new Response("", { status: 503 }) });
try {
  const who = async (account) => {
    const cookie = await h.signIn(account);
    const call = async (token, method, path, o = {}) => {
      const body = o.json !== undefined ? J(o.json) : o.body;
      return h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers: { cookie, origin: h.url, ...(token ? { authorization: "Bearer " + token } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}) }, body });
    };
    const { token } = await (await call(null, "GET", "token")).json();
    const api = async (method, path, o) => { const r = await call(token, method, path, o); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
    return { api, raw: (path) => call(token, "GET", path) };
  };
  const a = await who(A), a2 = await who(A), b = await who(B);
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync"), ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
  const vid = (await a.api("POST", "volumes", { json: { sealed_meta: "m", config: b64("config"), key_commitment: "kc" } })).vid, V = `volumes/${vid}`, vol = ns.get(ns.idFromName("vol:" + vid));
  const head = () => a.api("GET", `${V}/head`);
  const push = async (base, w = a) => (await w.api("POST", `${V}/pushes`, { json: { base_generation: base } })).push_id;
  const stage = async (p, bytes, w = a) => { const r = await w.api("PUT", `${V}/pushes/${p}/objects/${sha(bytes)}`, { body: bytes }); if (r.status !== 200) throw new Error("staging: " + J(r)); return sha(bytes); };
  const store = (p, object, shards, w = a) => w.api("POST", `${V}/pushes/${p}/locator`, { json: { object, shards } });
  const swap = (p, base, locator, w = a) => w.api("POST", `${V}/locator`, { json: { push_id: p, base_generation: base, locator } });
  const at = async (object, shard) => { const o = await bucket.get(`v/${vid}/sbx/loc/${object}/${shard}`); return o ? o.text() : null; };
  const staged = async (p) => (await bucket.list({ prefix: `up/${vid}/${p}/` })).objects.length;
  let gen = 0;
  /** a push's objects staged, and its commit's body */
  const prepare = async (tag, index, w = a) => {
    const p = await push(gen, w), [snapshot, idx, pack] = [await stage(p, "snap " + tag, w), await stage(p, "index " + tag, w), await stage(p, "pack " + tag, w)];
    return { p, idx, pack, body: (locator) => ({ push_id: p, base_generation: gen, snapshot, index: [...index, idx], packs: [pack], locator, declared_bytes: 1 }) };
  };
  const commit = async (json, w = a) => { const r = await w.api("POST", `${V}/commit`, { json }); if (r.status === 200) gen = r.generation; return r; };

  // ---- a first push: the delta of the index file it adds, stored before the commit
  const one = await prepare("one", []);
  const d1 = [{ shard: "0a", sha256: await stage(one.p, "delta 0a") }, { shard: "ff", sha256: await stage(one.p, "delta ff") }];
  ok((await store(one.p, sha("index never staged"), d1)).status === 410, "an index file this push hasn't staged: refused");
  let r = await store(one.p, one.idx, d1);
  ok(r.status === 200 && r.stored === 2, "a delta's shards stored: " + J(r));
  ok(await at(one.idx, "0a") === "delta 0a" && await at(one.idx, "ff") === "delta ff" && await staged(one.p) === 3, "in place under their names, and out of staging");
  ok((await store(one.p, one.idx, d1)).status === 200, "sent again (its answer lost): the same");
  const other = await stage(one.p, "delta 0a, another");
  r = await store(one.p, one.idx, [{ shard: "0a", sha256: other }]);
  ok(r.status === 409 && await at(one.idx, "0a") === "delta 0a", "another shard under a name taken: refused, the first stays");
  ok((await store(one.p, one.idx, [{ shard: "0b", sha256: sha("never staged") }])).status === 410 && await at(one.idx, "0b") === null, "a shard not staged: refused");
  for (const [object, shards, what] of [["HEAD", d1, "an object that is no index file"], ["set-xyz", d1, "a malformed set"], [one.idx, [], "no shards"], [one.idx, [{ shard: "../HEAD", sha256: other }], "a path for a shard"],
    [one.idx, [{ shard: "a", sha256: other }], "a shard of one digit"], [one.idx, [{ shard: "0c", sha256: "x" }], "no SHA-256"], [one.idx, [null], "null"], [one.idx, [{ shard: "0c", sha256: other }, { shard: "0c", sha256: other }], "a shard twice"],
    [one.idx, Array.from({ length: 201 }, (_, i) => ({ shard: i.toString(16).padStart(3, "0"), sha256: other })), "201 shards"]])
    ok((await store(one.p, object, shards)).status === 400, what + ": 400");
  const big = await stage(one.p, "x".repeat((1 << 20) + 1));
  ok((await store(one.p, one.idx, [{ shard: "0d", sha256: big }])).status === 400 && await at(one.idx, "0d") === null, "a shard over 1 MiB: refused");
  // (its staged index file named as a shard of its own: stored, and still there for the commit)
  ok((await store(one.p, one.idx, [{ shard: "0e", sha256: one.idx }])).status === 200 && (await bucket.head(`up/${vid}/${one.p}/${one.idx}`)) !== null, "the index file stays staged");
  ok((await swap(one.p, 0, { set: setId(0), p: 2, covers: [one.idx] })).status === 400, "a compaction of a volume with no index: refused");
  await bucket.delete([other, big].map((s) => `up/${vid}/${one.p}/${s}`));
  r = await commit(one.body("keep"));
  ok(r.status === 200 && (await head()).locator === null, "committed; \"keep\" with nothing to keep is none: " + J(r));
  ok((await bucket.list({ prefix: `v/${vid}/data/` })).objects.length === 1, "no shard was taken for a pack");
  const two = await prepare("two", [one.idx]);
  ok((await store(two.p, one.idx, [{ shard: "0f", sha256: two.pack }])).status === 409 && await at(one.idx, "0f") === null, "a delta of an index file HEAD has: refused");
  ok((await commit(two.body(null))).status === 200, "a second commit");

  // ---- a compaction: one new set, then HEAD's locator alone
  const before = JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
  // (a push made from this snapshot, in progress all the while)
  const slow = await prepare("slow", [one.idx, two.idx], a2);
  const c = await push(gen), S = setId(1), s1 = [{ shard: "001", sha256: await stage(c, "set 001") }], full = { set: S, p: 3, covers: [one.idx, two.idx] };
  ok((await swap(c, gen, full)).status === 400, "a set not stored yet: refused");
  ok((await store(c, S, s1)).status === 200 && await at(S, "001") === "set 001", "a set's shards stored");
  ok((await store(c, S, [{ shard: "002", sha256: await stage(c, "set 002") }])).status === 200, "and more of them");
  const extra = await stage(c, "extra");
  ok((await store(c, setId(2), [{ shard: "001", sha256: extra }])).status === 409, "a second set of the same push: refused");
  const thief = await push(gen);
  ok((await store(thief, S, [{ shard: "003", sha256: await stage(thief, "planted") }])).status === 409 && await at(S, "003") === null, "a set another push stores: refused");
  ok((await swap(thief, gen, full)).status === 400, "or names");
  ok((await store(c, S, s1, a2)).status === 410 && (await swap(c, gen, full, a2)).status === 410, "another device's push: refused");
  ok((await store(c, S, s1, b)).status === 403 && (await swap(c, gen, full, b)).status === 403, "another account: refused");
  for (const [l, what] of [[null, "none"], ["keep", "keep"], [{ ...full, p: 5 }, "p = 5"], [{ ...full, p: "3" }, "p a string"], [{ ...full, covers: [] }, "covers nothing"], [{ ...full, covers: [one.idx, one.idx] }, "covers one twice"], [{ ...full, covers: [sha("elsewhere")] }, "covers what HEAD hasn't"], [{ ...full, set: one.idx }, "a delta for a set"]])
    ok((await swap(c, gen, l)).status === 400, "a compaction's locator, " + what + ": 400");
  ok((await swap(c, gen - 1, full)).status === 409, "from an older generation: 409");
  // (HEAD changed under it, at the swap)
  await vol.testHold({ name: "swap" });
  const late = swap(c, gen, full);
  for (let i = 0; i < 200 && !(await vol.testWaiting({ name: "swap" })); i++) await new Promise((f) => setTimeout(f, 20));
  await bucket.put(`v/${vid}/HEAD`, J({ ...before, time_ms: before.time_ms + 1 }));
  await vol.testOpen({ name: "swap" });
  r = await late;
  ok(r.status === 409 && r.head?.generation === gen && (await head()).locator === null, "HEAD moved before the swap: 409, unchanged: " + J(r));
  await bucket.put(`v/${vid}/HEAD`, J(before));
  // (the lease ending at the swap)
  await vol.testHold({ name: "swap" });
  const dead = await push(gen);
  await store(dead, setId(3), [{ shard: "001", sha256: await stage(dead, "dead") }]);
  const lapsed = swap(dead, gen, { ...full, set: setId(3) });
  for (let i = 0; i < 200 && !(await vol.testWaiting({ name: "swap" })); i++) await new Promise((f) => setTimeout(f, 20));
  await vol.testEndLease({ push_id: dead });
  await vol.testOpen({ name: "swap" });
  ok((await lapsed).status === 410 && (await head()).locator === null, "its lease ended before the swap: 410, HEAD unchanged");
  r = await swap(c, gen, { ...full, note: "x" });
  ok(r.status === 200 && r.generation === gen, "compacted, at the same generation: " + J(r));
  const after = JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
  ok(J(after) === J({ ...before, locator: full }), "nothing else in HEAD changed, and nothing unknown was kept: " + J(after));
  ok((await swap(c, gen, full)).status === 410 && (await store(c, S, s1)).status === 410, "the push is over");
  const again = await push(gen);
  ok((await store(again, S, [{ shard: "004", sha256: await stage(again, "planted") }])).status === 409 && await at(S, "004") === null, "HEAD's set can't be added to");

  // ---- commits after it
  r = await a2.api("POST", `${V}/commit`, { json: slow.body({ ...full, covers: [one.idx] }) });
  ok(r.status === 400, "a commit naming a set that isn't its push's: 400 (it says \"keep\")");
  r = await commit(slow.body("keep"), a2);
  ok(r.status === 200 && J((await head()).locator) === J(full), "the push in progress commits, and keeps the new set: " + J(r));
  // (an index file dropped, as a prune would: the set no longer covers it)
  const three = await prepare("three", [two.idx]);
  ok((await commit(three.body("keep"))).status === 200 && J((await head()).locator) === J({ ...full, covers: [two.idx] }), "the set covers only index files still in HEAD");
  const four = await prepare("four", [two.idx, three.idx]), T = setId(4);
  await store(four.p, T, [{ shard: "aa", sha256: await stage(four.p, "T aa") }]);
  ok((await commit(four.body({ set: T, p: 2, covers: [sha("elsewhere")] }))).status === 400, "a commit's own set covering what it doesn't name: 400");
  ok((await commit(four.body({ set: T, p: 2, covers: [two.idx, four.idx] }))).status === 200 && (await head()).locator.set === T, "a commit with a set of its own");
  ok((await commit((await prepare("five", [])).body(undefined))).status === 200 && (await head()).locator === null, "no locator said: none");

  // ---- reading
  const get = await a.raw(`${V}/objects/locator/${one.idx}/0a`);
  ok(get.status === 200 && await get.text() === "delta 0a" && get.headers.get("content-disposition") === "attachment", "a shard read back");
  ok((await b.raw(`${V}/objects/locator/${one.idx}/0a`)).status === 403, "not by another account");
  for (const bad of [`${one.idx}/zz`, `${one.idx}`, `${one.idx}/0a/x`, "set-1/0a", `${one.idx}/0b`]) ok((await a.raw(`${V}/objects/locator/${bad}`)).status === 404, "no such shard: " + bad);
  await bucket.put(`v/${vid}/sbx/loc/notes/0a`, "x");
  ok((await a.raw(`${V}/objects/locator/notes/0a`)).status === 404, "nor anything there that isn't a shard");
  r = await a.api("POST", `${V}/read-urls`, { json: { objects: [{ kind: "locator", id: `${S}/001` }] } });
  ok(r.status === 200 && new URL(r.urls[0].url).pathname.endsWith(`/v/${vid}/sbx/loc/${S}/001`), "a read URL for a shard: " + J(r).slice(0, 200));
  for (const o of [{ kind: "locator", id: one.idx }, { kind: "locator", id: `${S}/../../HEAD` }, { kind: "data", id: `${S}/001` }, { kind: "locator" }]) ok((await a.api("POST", `${V}/read-urls`, { json: { objects: [o] } })).status === 400, "no read URL: " + J(o));

  // ---- a volume being deleted takes none
  await vol.purge({ vid, owner: createHash("sha256").update("sagebrush-account\n" + A).digest("hex") });
  ok((await store(again, S, s1)).status === 410 && (await swap(again, gen, full)).status === 410, "a deleted volume: 410");
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a cloud volume's locator, ${count} checks`);
process.exit(failures ? 1 : 0);
