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
  const swap = (p, locator, w = a) => w.api("POST", `${V}/locator`, { json: { push_id: p, locator } });
  const packs = async () => (await bucket.list({ prefix: `v/${vid}/data/` })).objects.map((o) => o.key.split("/").at(-1)).sort();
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
  ok(r.status === 200 && r.stored === 2 && r.kept.length === 0, "a delta's shards stored: " + J(r));
  ok(await at(one.idx, "0a") === "delta 0a" && await at(one.idx, "ff") === "delta ff" && await staged(one.p) === 3, "in place under their names, and out of staging");
  ok((await store(one.p, one.idx, d1)).status === 200, "sent again (its answer lost): the same");
  const other = await stage(one.p, "delta 0a, another");
  r = await store(one.p, one.idx, [{ shard: "0a", sha256: other }, { shard: "0b", sha256: await stage(one.p, "delta 0b") }]);
  ok(r.status === 200 && r.stored === 1 && J(r.kept) === J(["0a"]) && await at(one.idx, "0a") === "delta 0a" && await at(one.idx, "0b") === "delta 0b", "another shard under a name taken: the first is kept, and said so; the others are stored: " + J(r));
  ok(await staged(one.p) === 3, "neither is left in staging");
  await stage(one.p, "delta 0a, another");
  ok((await store(one.p, one.idx, [{ shard: "1b", sha256: sha("never staged") }])).status === 410 && await at(one.idx, "1b") === null, "a shard not staged: refused");
  for (const [object, shards, what] of [["HEAD", d1, "an object that is no index file"], ["set-xyz", d1, "a malformed set"], [one.idx, [], "no shards"], [one.idx, [{ shard: "../HEAD", sha256: other }], "a path for a shard"],
    [one.idx, [{ shard: "a", sha256: other }], "a shard of one digit"], [one.idx, [{ shard: "00c", sha256: other }], "a delta's shard of three digits"], [setId(9), [{ shard: "0000c", sha256: other }], "a set's of five"], [one.idx, [{ shard: "0c", sha256: "x" }], "no SHA-256"], [one.idx, [null], "null"], [one.idx, [{ shard: "0c", sha256: other }, { shard: "0c", sha256: other }], "a shard twice"],
    [setId(9), Array.from({ length: 201 }, (_, i) => ({ shard: i.toString(16).padStart(3, "0"), sha256: other })), "201 shards"]])
    ok((await store(one.p, object, shards)).status === 400, what + ": 400");
  const big = await stage(one.p, "x".repeat((1 << 20) + 1));
  ok((await store(one.p, one.idx, [{ shard: "0d", sha256: big }])).status === 400 && await at(one.idx, "0d") === null, "a shard over 1 MiB: refused");
  // (its staged index file named as a shard of its own: stored, and still there for the commit)
  ok((await store(one.p, one.idx, [{ shard: "0e", sha256: one.idx }])).status === 200 && (await bucket.head(`up/${vid}/${one.p}/${one.idx}`)) !== null, "the index file stays staged");
  ok((await swap(one.p, { set: setId(0), p: 2, covers: [one.idx] })).status === 400, "a compaction with a set never stored: refused");
  r = await commit(one.body("keep"));
  ok(r.status === 400 && r.error.code === "unnamed" && r.error.message.startsWith("2 ") && (await head()).generation === 0 && (await packs()).length === 0, "staged objects the commit doesn't name: refused, with their number, and nothing copied: " + J(r));
  r = await commit({ ...one.body("keep"), packs: [one.pack, sha("lost")] });
  ok(r.status === 410, "a named pack that is missing is said first (410: the client stages them all again)");
  r = await commit({ ...one.body("keep"), leave: 1 });
  ok(r.status === 400, "leave: only true");
  r = await commit({ ...one.body("keep"), leave: true });
  ok(r.status === 200 && (await head()).locator === null, "committed; \"keep\" with nothing to keep is none: " + J(r));
  ok(await staged(one.p) === 5 && J(await packs()) === J([one.pack]), "shards still staged at the commit aren't taken for packs, nor for anything");
  const two = await prepare("two", [one.idx]);
  ok((await store(two.p, one.idx, [{ shard: "0f", sha256: two.pack }])).status === 409 && await at(one.idx, "0f") === null, "a delta of an index file HEAD has: refused");
  ok((await commit(two.body(null))).status === 200, "a second commit");

  // ---- a compaction: one new set, then HEAD's locator alone
  const usage = async () => { const u = await a.api("GET", `${V}/usage`); return { bytes: u.bytes, generation: u.generation }; }, stored = async () => (await bucket.list({ prefix: `v/${vid}/` })).objects.reduce((n, o) => n + o.size, 0);
  const was = await usage();
  ok(was.bytes === await stored() && was.generation === gen, "what the volume takes: " + J(was));
  const before = JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
  // (a push made from this snapshot, in progress all the while)
  const slow = await prepare("slow", [one.idx, two.idx], a2);
  const c = await push(gen), S = setId(1), s1 = [{ shard: "001", sha256: await stage(c, "set 001") }], full = { set: S, p: 3, covers: [one.idx, two.idx] };
  ok((await swap(c, full)).status === 400, "a set not stored yet: refused");
  ok((await store(c, S, s1)).status === 200 && await at(S, "001") === "set 001", "a set's shards stored");
  ok((await store(c, S, [{ shard: "002", sha256: await stage(c, "set 002") }])).status === 200, "and more of them");
  const extra = await stage(c, "extra");
  ok((await store(c, setId(2), [{ shard: "001", sha256: extra }])).status === 409, "a second set of the same push: refused");
  r = await store(c, S, [{ shard: "001", sha256: await stage(c, "set 001, made again") }]);
  ok(r.status === 409 && r.error.message.includes("001") && await at(S, "001") === "set 001", "another shard of a set under a name taken: refused, by its name: " + J(r));
  const thief = await push(gen);
  ok((await store(thief, S, [{ shard: "003", sha256: await stage(thief, "planted") }])).status === 409 && await at(S, "003") === null, "a set another push stores: refused");
  ok((await swap(thief, full)).status === 400, "or names");
  // (a set is one push's from its first call, even if that stored nothing)
  const early = await push(gen);
  ok((await store(early, setId(5), [{ shard: "001", sha256: sha("not staged") }])).status === 410 && (await store(thief, setId(5), [{ shard: "001", sha256: await stage(thief, "planted") }])).status === 409, "a set another push named first: refused");
  ok((await store(c, S, s1, a2)).status === 410 && (await swap(c, full, a2)).status === 410, "another device's push: refused");
  ok((await store(c, S, s1, b)).status === 403 && (await swap(c, full, b)).status === 403, "another account: refused");
  for (const [l, what] of [[null, "none"], ["keep", "keep"], [{ ...full, p: 5 }, "p = 5"], [{ ...full, p: "3" }, "p a string"], [{ ...full, covers: [] }, "covers nothing"], [{ ...full, covers: [one.idx, one.idx] }, "covers one twice"], [{ ...full, set: one.idx }, "a delta for a set"]])
    ok((await swap(c, l)).status === 400, "a compaction's locator, " + what + ": 400");
  r = await swap(c, { ...full, covers: [sha("elsewhere")] });
  ok(r.status === 409 && r.head.generation === gen, "a set for no index file HEAD has: 409, with HEAD: " + J(r));
  // (HEAD changed under it, at the swap)
  await vol.testHold({ name: "swap" });
  const late = swap(c, full);
  for (let i = 0; i < 200 && !(await vol.testWaiting({ name: "swap" })); i++) await new Promise((f) => setTimeout(f, 20));
  await bucket.put(`v/${vid}/HEAD`, J({ ...before, time_ms: before.time_ms + 1 }));
  await vol.testOpen({ name: "swap" });
  r = await late;
  ok(r.status === 503 && (await head()).locator === null, "HEAD changed before the swap: 503, unchanged, and the push goes on (below): " + J(r));
  await bucket.put(`v/${vid}/HEAD`, J(before));
  // (the lease ending at the swap)
  await vol.testHold({ name: "swap" });
  const dead = await push(gen);
  await store(dead, setId(3), [{ shard: "001", sha256: await stage(dead, "dead") }]);
  const lapsed = swap(dead, { ...full, set: setId(3) });
  for (let i = 0; i < 200 && !(await vol.testWaiting({ name: "swap" })); i++) await new Promise((f) => setTimeout(f, 20));
  await vol.testEndLease({ push_id: dead });
  await vol.testOpen({ name: "swap" });
  ok((await lapsed).status === 410 && (await head()).locator === null, "its lease ended before the swap: 410, HEAD unchanged");
  r = await swap(c, { ...full, note: "x" });
  ok(r.status === 200 && r.generation === gen, "compacted, at the same generation: " + J(r));
  const after = JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text());
  ok(J(after) === J({ ...before, locator: full }), "nothing else in HEAD changed, and nothing unknown was kept: " + J(after));
  const now = await usage();
  ok(now.bytes === await stored() && now.bytes > was.bytes && now.generation === gen, "what it takes is told anew, though its generation is the same: " + J([was, now, await stored()]));
  ok((await swap(c, full)).status === 410 && (await store(c, S, s1)).status === 410, "the push is over");
  const again = await push(gen);
  ok((await store(again, S, [{ shard: "004", sha256: await stage(again, "planted") }])).status === 409 && await at(S, "004") === null, "HEAD's set can't be added to");

  // ---- commits after it
  r = await a2.api("POST", `${V}/commit`, { json: slow.body({ ...full, covers: [one.idx] }) });
  ok(r.status === 400, "a commit naming a set that isn't its push's: 400 (it says \"keep\")");
  r = await commit(slow.body("keep"), a2);
  ok(r.status === 200 && J((await head()).locator) === J(full), "the push in progress commits, and keeps the new set: " + J(r));
  // (a compaction begun before two pushes: taken for the index files HEAD still names)
  const wide = await push(gen), W = setId(6), narrow = await push(gen), N = setId(7);
  await store(wide, W, [{ shard: "01", sha256: await stage(wide, "W 01") }]);
  await store(narrow, N, [{ shard: "01", sha256: await stage(narrow, "N 01") }]);
  // (an index file dropped, as a prune would: the set no longer covers it)
  const three = await prepare("three", [two.idx]);
  ok((await commit(three.body("keep"))).status === 200 && J((await head()).locator) === J({ ...full, covers: [two.idx] }), "the set covers only index files still in HEAD");
  r = await swap(wide, { set: W, p: 2, covers: [one.idx, two.idx, three.idx] });
  ok(r.status === 200 && r.generation === gen && J((await head()).locator) === J({ set: W, p: 2, covers: [two.idx, three.idx] }), "a compaction begun before a push: taken, for the index files HEAD still names: " + J(r));
  r = await swap(narrow, { set: N, p: 2, covers: [one.idx, two.idx] });
  ok(r.status === 409 && (await head()).locator.set === W, "a set that covers fewer than HEAD's: 409: " + J(r));
  const four = await prepare("four", [two.idx, three.idx]), T = setId(4);
  await store(four.p, T, [{ shard: "aa", sha256: await stage(four.p, "T aa") }]);
  ok((await commit(four.body({ set: T, p: 2, covers: [sha("elsewhere")] }))).status === 400, "a commit's own set covering what it doesn't name: 400");
  ok((await commit(four.body({ set: T, p: 2, covers: [two.idx, four.idx] }))).status === 200 && (await head()).locator.set === T, "a commit with a set of its own");
  ok((await commit((await prepare("five", [two.idx, three.idx, four.idx])).body(undefined))).status === 200 && (await head()).locator?.set === T, "no locator said: HEAD's is kept");
  ok((await commit((await prepare("six", [two.idx, three.idx, four.idx])).body(null))).status === 200 && (await head()).locator === null, "null: none");

  // ---- a HEAD from before there were sets: its locator was whatever the client gave
  const seed = async (locator) => { const h = JSON.parse(await (await bucket.get(`v/${vid}/HEAD`)).text()); await bucket.put(`v/${vid}/HEAD`, J({ ...h, locator })); };
  const prior = async () => (await head()).index;
  const odd = [{ covers: 1 }, {}, "x", 7, [], { set: "set-1", p: 3, covers: [one.idx] }];
  for (const [i, l] of odd.entries()) {
    await seed(l);
    ok((await head()).locator === null, "HEAD's locator read as none: " + J(l));
    r = await commit((await prepare("odd" + i, await prior())).body(undefined));
    ok(r.status === 200 && (await head()).locator === null, `a commit over the locator ${J(l)}: taken, with none: ` + J(r));
    await seed(l);
    const q = await push(gen), s = setId("odd" + i);
    await store(q, s, [{ shard: "001", sha256: await stage(q, "odd " + i) }]);
    r = await swap(q, { set: s, p: 3, covers: await prior() });
    ok(r.status === 200 && (await head()).locator?.set === s, `and a compaction: ` + J(r));
  }

  // ---- a set has a shard, and shards of one width, before HEAD may name it
  {
    // (nothing stored: the first shard's staging missing, or its copy failing)
    const none = await prepare("none", await prior()), S1 = setId("none"), L = { set: S1, p: 3, covers: [none.idx] };
    ok((await store(none.p, S1, [{ shard: "001", sha256: sha("never staged") }])).status === 410, "(a set begun with a shard that isn't staged)");
    ok((await swap(none.p, { ...L, covers: await prior() })).status === 400 && (await commit({ ...none.body(L) })).status === 400, "an empty set: neither compacted to nor committed");
    const good = [{ shard: "001", sha256: await stage(none.p, "none 001") }];
    await vol.testFailPut({ suffix: `${S1}/001` });
    ok((await store(none.p, S1, good)).status === 503 && (await swap(none.p, { ...L, covers: await prior() })).status === 400, "nor after a copy that failed");
    const w = [await stage(none.p, "wide"), await stage(none.p, "wider")];
    ok((await store(none.p, S1, [...good, { shard: "0002", sha256: w[0] }])).status === 400 && await at(S1, "001") === null, "shards of two widths in one call: 400, none stored");
    ok((await store(none.p, S1, good)).status === 200, "(one stored)");
    ok((await store(none.p, S1, [{ shard: "02", sha256: w[0] }])).status === 400 && await at(S1, "02") === null, "a shard of another width later: 400");
    for (const p of [2, 4]) ok((await swap(none.p, { ...L, p, covers: await prior() })).status === 400 && (await commit(none.body({ ...L, p }))).status === 400, `p = ${p} for shards of 3 digits: 400`);
    ok((await commit({ ...none.body(L), leave: true })).status === 200 && (await head()).locator.set === S1, "its own width: committed");
  }

  // ---- HEAD written, its answer lost: the set it names takes nothing more, and the answer is asked for again
  {
    const x = await prepare("lost", await prior()), S2 = setId("lost"), L = { set: S2, p: 3, covers: [x.idx] };
    await store(x.p, S2, [{ shard: "001", sha256: await stage(x.p, "lost 001") }]);
    const later = await stage(x.p, "lost 002");
    await vol.testLosePut({ suffix: "/HEAD" });
    r = await a.api("POST", `${V}/commit`, { json: { ...x.body(L), leave: true } });
    ok(r.status >= 500 && (await head()).locator?.set === S2, "(a commit whose HEAD landed, its answer lost: " + r.status + ")");
    gen = (await head()).generation;
    r = await store(x.p, S2, [{ shard: "002", sha256: later }]);
    ok(r.status === 409 && await at(S2, "002") === null, "the set HEAD names takes no more: " + J(r));
    const y = await push(gen), S3 = setId("lost too"), M = { set: S3, p: 3, covers: await prior() };
    await store(y, S3, [{ shard: "001", sha256: await stage(y, "lost3 001") }]);
    const more = await stage(y, "lost3 002");
    await vol.testLosePut({ suffix: "/HEAD" });
    r = await swap(y, M);
    ok(r.status >= 500 && (await head()).locator?.set === S3, "(a compaction whose HEAD landed, its answer lost: " + r.status + ")");
    ok((await store(y, S3, [{ shard: "002", sha256: more }])).status === 409 && await at(S3, "002") === null, "that set takes no more either");
    r = await swap(y, M);
    ok(r.status === 200 && (await head()).locator?.set === S3, "sent again, the compaction is done: " + J(r));
  }

  // ---- a push that ended: 410 however late it asks, before and after its set is forgotten
  {
    const x = await prepare("ended", await prior()), S4 = setId("ended"), L = { set: S4, p: 3, covers: [x.idx] };
    await store(x.p, S4, [{ shard: "001", sha256: await stage(x.p, "ended 001") }]);
    await vol.testEndLease({ push_id: x.p });
    const once = await a.api("POST", `${V}/commit`, { json: x.body(L) });
    await push(gen);
    const twice = await a.api("POST", `${V}/commit`, { json: x.body(L) });
    ok(once.status === 410 && twice.status === 410 && twice.error.code === "gone", "a lapsed push's commit: 410 each time: " + J([once.status, twice.status]));
    const z = await prepare("done", await prior()), S5 = setId("done"), N = { set: S5, p: 3, covers: [z.idx] };
    await store(z.p, S5, [{ shard: "001", sha256: await stage(z.p, "done 001") }]);
    const body = z.body(N);
    ok((await commit(body)).status === 200 && (await a.api("POST", `${V}/commit`, { json: body })).status === 410, "a commit with its own set, sent again once done: 410");
  }

  // ---- reading
  const get = await a.raw(`${V}/objects/locator/${one.idx}/0a`);
  ok(get.status === 200 && await get.text() === "delta 0a" && get.headers.get("content-disposition") === "attachment", "a shard read back");
  ok((await b.raw(`${V}/objects/locator/${one.idx}/0a`)).status === 403, "not by another account");
  for (const bad of [`${one.idx}/zz`, `${one.idx}`, `${one.idx}/0a/x`, "set-1/0a", `${one.idx}/9b`]) ok((await a.raw(`${V}/objects/locator/${bad}`)).status === 404, "no such shard: " + bad);
  await bucket.put(`v/${vid}/sbx/loc/notes/0a`, "x");
  ok((await a.raw(`${V}/objects/locator/notes/0a`)).status === 404, "nor anything there that isn't a shard");
  r = await a.api("POST", `${V}/read-urls`, { json: { objects: [{ kind: "locator", id: `${S}/001` }] } });
  ok(r.status === 200 && new URL(r.urls[0].url).pathname.endsWith(`/v/${vid}/sbx/loc/${S}/001`), "a read URL for a shard: " + J(r).slice(0, 200));
  for (const o of [{ kind: "locator", id: one.idx }, { kind: "locator", id: `${S}/../../HEAD` }, { kind: "data", id: `${S}/001` }, { kind: "locator" }]) ok((await a.api("POST", `${V}/read-urls`, { json: { objects: [o] } })).status === 400, "no read URL: " + J(o));

  // ---- a volume being deleted takes none
  await vol.purge({ vid, owner: createHash("sha256").update("sagebrush-account\n" + A).digest("hex") });
  ok((await store(again, S, s1)).status === 410 && (await swap(again, full)).status === 410, "a deleted volume: 410");
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a cloud volume's locator, ${count} checks`);
process.exit(failures ? 1 : 0);
