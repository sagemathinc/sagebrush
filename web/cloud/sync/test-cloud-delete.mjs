// ci: web-sync.10 order=47
// A4, deleting a cloud volume's objects (web/cloud/sync/r2-delete.mjs, volume.ts's sweep and purge;
// plans/cloud-drive-interfaces.md §6 and §1b), in Miniflare with real Durable Objects and bucket.  R2's S3 endpoint is a
// stand-in written here with Node's own crypto: it checks the credential (HS256 over the parent secret, its actions,
// paths and life) and the request's SigV4 signature before it deletes, and it can answer 200 and keep an object, name a
// key in <Error>, or fail.
//
//   node web/cloud/sync/test-cloud-delete.mjs
import { createHash, createHmac } from "node:crypto";
import { request } from "node:http";
import { startCloud } from "./test-harness.mjs";
import { authorization, r2Config } from "./r2-auth.mjs";
import { deleteBatch, deleteVolume } from "./r2-delete.mjs";

let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const mac = (k, d) => createHmac("sha256", k).update(d).digest();
const b64 = (s) => Buffer.from(s).toString("base64");
const throws = async (f) => { try { await f(); return false; } catch { return true; } };
const HOUR = 3600_000, DAY = 24 * HOUR;
const R2 = { R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", R2_PARENT_ACCESS_KEY_ID: "fedcba9876543210fedcba9876543210", R2_PARENT_SECRET_ACCESS_KEY: sha("parent token value") };
const cfg = r2Config(R2).ok;
const V1 = "a".repeat(26), V2 = "b".repeat(26);

// ---- the stand-in for R2's S3 endpoint
const r2 = { bucket: null, mode: "ok", keep: null, requests: [], refused: [] };
async function s3(req) {
  const body = Buffer.from(await req.arrayBuffer()), url = new URL(req.url), h = (n) => req.headers.get(n) ?? "";
  const refuse = (why) => { r2.refused.push(why); return new Response("<Error/>", { status: 403 }); };
  if (req.method !== "POST" || url.host !== `${R2.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` || url.pathname !== "/sagebrush-cloud-dev" || url.search !== "?delete=") return refuse("not a DeleteObjects on the bucket");
  const jwt = Buffer.from(h("x-amz-security-token"), "base64").toString().replace(/^jwt\//, ""), [a, b, c] = jwt.split(".");
  if (c !== createHmac("sha256", R2.R2_PARENT_SECRET_ACCESS_KEY).update(`${a}.${b}`).digest("base64url")) return refuse("the credential's signature");
  const cred = JSON.parse(Buffer.from(b, "base64url"));
  if (cred.exp - cred.iat > 60 || cred.exp * 1000 < Date.now()) return refuse("the credential's life");
  if (h("x-amz-content-sha256") !== sha(body) || h("content-md5") !== createHash("md5").update(body).digest("base64")) return refuse("the body's hashes");
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/((\d{8})\/auto\/s3\/aws4_request),SignedHeaders=([^,]+),Signature=([0-9a-f]{64})$/.exec(h("authorization"));
  if (!m || m[1] !== R2.R2_PARENT_ACCESS_KEY_ID) return refuse("the Authorization header");
  const canonical = ["POST", url.pathname, "delete=", ...m[4].split(";").map((n) => `${n}:${n === "host" ? url.host : h(n)}`), "", m[4], sha(body)].join("\n");
  const key = ["auto", "s3", "aws4_request"].reduce(mac, mac("AWS4" + sha(jwt), m[3]));
  if (mac(key, ["AWS4-HMAC-SHA256", h("x-amz-date"), m[2], sha(canonical)].join("\n")).toString("hex") !== m[5]) return refuse("the request's signature");
  const names = [...body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)].map((x) => x[1]);
  if (JSON.stringify(cred.actions) !== '["DeleteObjects"]' || names.length > 1000 || !names.every((n) => cred.paths.prefixPaths.some((p) => n.startsWith(p)))) return refuse("the credential's scope");
  r2.requests.push({ names, cred });
  if (r2.mode === "fail") return new Response("", { status: 503 });
  await r2.bucket.delete(names.filter((n) => !r2.keep || !n.endsWith(r2.keep)));
  return new Response(`<DeleteResult>${r2.mode === "errors" ? `<Error><Key>${r2.keep}</Key><Code>InternalError</Code></Error>` : ""}</DeleteResult>`, { status: 200 });
}

// ---- the signer: AWS's published header-signed GET, byte for byte
{
  const empty = sha("");
  const auth = await authorization({ method: "GET", path: "/test.txt", headers: { host: "examplebucket.s3.amazonaws.com", range: "bytes=0-9", "x-amz-content-sha256": empty, "x-amz-date": "20130524T000000Z" }, payloadHash: empty, region: "us-east-1", amzDate: "20130524T000000Z", keyId: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" });
  ok(auth.endsWith("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"), "AWS's header-signed GET example: " + auth);
}

// ---- a batch: only the volume's own keys, checked before anything is sent
{
  let sent = 0;
  const o = { fetch: async () => (sent++, new Response("")), md5: async (b) => createHash("md5").update(b).digest() };
  for (const k of [`v/${V2}/HEAD`, `up/${V2}/x`, `v/${V1}`, "HEAD", `x/v/${V1}/HEAD`]) ok(await throws(() => deleteBatch(cfg, V1, [`v/${V1}/config`, k], o)), `${k} in volume a's batch: refused`);
  ok(await throws(() => deleteBatch(cfg, "a", ["v/a/HEAD"], o)) && await throws(() => deleteBatch(cfg, V1, [], o)) && await throws(() => deleteBatch(cfg, V1, Array(1001).fill(`v/${V1}/x`), o)), "a bad volume id, no keys, 1001 keys: refused");
  ok(sent === 0, "nothing was sent");
  ok((await deleteBatch(cfg, V1, [`v/${V1}/config`], o)) === 200 && sent === 1, "a good batch is sent once");
}

// ---- a whole volume over a plain key set: batches of 1000, HEAD last, bounded a call
{
  const store = new Set([`v/${V1}/HEAD`, `v/${V1}/config`, `up/${V1}/p/x`, `v/${V2}/HEAD`]);
  for (let i = 0; i < 2500; i++) store.add(`v/${V1}/data/${i}`);
  const list = async ({ prefix, limit }) => ({ objects: [...store].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((key) => ({ key })), truncated: false });
  const batches = [];
  const send = async (ks) => { batches.push(ks); for (const k of ks) store.delete(k); return 200; };
  const first = await deleteVolume(V1, list, send, 2);
  ok(!first.done && !first.stuck && batches.length === 2 && store.has(`v/${V1}/HEAD`), "two batches allowed: not done, HEAD still there");
  ok((await deleteVolume(V1, list, send)).done && store.size === 1 && store.has(`v/${V2}/HEAD`), "called again: done, and the other volume untouched");
  ok(batches.at(-1).join() === `v/${V1}/HEAD`, "HEAD went last, alone");
  // (R2 may answer a short page, HEAD alone or nothing, and have more)
  for (const k of ["HEAD", "config", "data/1"]) store.add(`v/${V1}/${k}`);
  const short = async ({ prefix, cursor }) => {
    const all = [...store].filter((k) => k.startsWith(prefix)).sort(), i = Number(cursor ?? -1);
    return { objects: i < 0 ? [] : all.slice(i, i + 1).map((key) => ({ key })), truncated: i + 1 < all.length, cursor: String(i + 1) };
  };
  batches.length = 0;
  ok((await deleteVolume(V1, short, send)).done && store.size === 1 && batches.length === 3 && batches[2].join() === `v/${V1}/HEAD`, "pages of one key, the first empty: everything still goes, HEAD last: " + JSON.stringify(batches));

  // a batch that fails while an upload lands: the failure is reported, also when it was the call's last batch
  for (const pages of [0, 18, 19]) {
    const some = new Set([`v/${V1}/HEAD`, `v/${V1}/config`]);
    for (let i = 0; i < pages * 1000; i++) some.add(`up/${V1}/p/${i}`);
    const listed = async ({ prefix, limit }) => ({ objects: [...some].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((key) => ({ key })), truncated: false });
    let sends = 0;
    const r = await deleteVolume(V1, listed, async (ks) => {
      sends++;
      if (ks[0] === `v/${V1}/config`) { some.add(`up/${V1}/p/late`); return 503; }
      for (const k of ks) some.delete(k);
      return 200;
    });
    ok(sends === pages + 1 && !r.done && r.stuck && r.status === 503 && some.has(`v/${V1}/HEAD`), `${pages} pages of staging, then a 503 and a late upload: stuck, with the 503: ` + JSON.stringify([r, sends]));
  }

  // a staged object deleted, then uploaded again while the rest goes: deleted again, not "stuck"
  {
    const some = new Set([`v/${V1}/HEAD`, `v/${V1}/config`, `up/${V1}/p/x`]);
    const listed = async ({ prefix }) => ({ objects: [...some].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), truncated: false });
    const r = await deleteVolume(V1, listed, async (ks) => { for (const k of ks) some.delete(k); if (ks[0] === `v/${V1}/config`) some.add(`up/${V1}/p/x`); return 200; });
    ok(r.done && some.size === 0, "an object uploaded again: deleted again: " + JSON.stringify([r, ...some]));
  }

  // an upload that lands while v/ is listed for the last time
  const left = new Set([`v/${V1}/HEAD`]);
  let landed = false;
  const landing = async ({ prefix }) => {
    const objects = [...left].filter((k) => k.startsWith(prefix)).map((key) => ({ key }));
    if (prefix.startsWith("v/") && !objects.length && !landed) { landed = true; left.add(`up/${V1}/p/late`); }
    return { objects, truncated: false };
  };
  const d = await deleteVolume(V1, landing, async (ks) => { for (const k of ks) left.delete(k); return 200; });
  ok(landed && d.done && left.size === 0, "an upload landing during the last listing of v/ is deleted too: " + JSON.stringify([d, ...left]));
}

const A = "c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101", B = "c1c1c1c1-0002-4c1c-8c1c-c1c1c1c1c102";
const h = await startCloud({ accounts: [A, B], cloud: true, bindings: { ...R2, TEST_CLOUD_PUT_MS: "1500" }, outbound: s3 });
try {
  r2.bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
  const at = (vid) => ns.get(ns.idFromName("vol:" + vid));
  const under = async (vid) => [...(await r2.bucket.list({ prefix: `v/${vid}/` })).objects, ...(await r2.bucket.list({ prefix: `up/${vid}/` })).objects].map((o) => o.key);
  let n = 0;
  const own = { owner: "acct-a", device: "dev" };
  /** a volume at generation 0 (`old`: seen from three days later) */
  const make = async (old = true) => {
    const vid = Array.from(createHash("sha256").update("vol" + n++).digest(), (x) => "abcdefghijklmnopqrstuvwxyz234567"[x & 31]).join("").slice(0, 26), v = at(vid);
    await v.create({ ...own, vid, sealed_meta: "m", config: b64("config"), key_commitment: "kc", key: b64("key " + vid) });
    if (old) await v.testAhead({ ms: 3 * DAY });
    return { vid, v, sweep: (owner = own.owner) => v.sweep({ vid, owner, created_ms: 0 }), purge: (owner = own.owner) => v.purge({ vid, owner }) };
  };
  const stage = async (vid, push, bytes) => { await r2.bucket.put(`up/${vid}/${push}/${sha(bytes)}`, bytes, { sha256: sha(bytes) }); return sha(bytes); };
  const commit = async (x, base = 0) => {
    const p = (await x.v.push({ ...own, base_generation: base })).ok.push_id, snapshot = await stage(x.vid, p, "snapshot " + base);
    return { push_id: p, run: () => x.v.commit({ ...own, push_id: p, base_generation: base, snapshot, index: [], packs: [], locator: null, declared_bytes: 1 }) };
  };
  const kept = (r, why) => r.ok?.state === "kept" && r.ok.why === why;
  const whole = async (x, m = 3) => (await under(x.vid)).length >= m && "ok" in (await x.v.head(own));

  // ---- the sweep: an old volume never committed to goes, with its key file; its id is never used again
  {
    const x = await make();
    ok((await under(x.vid)).length === 3, "config, key and HEAD");
    const r = await x.sweep();
    ok(r.ok?.state === "deleted" && (await under(x.vid)).length === 0, "swept: nothing left: " + JSON.stringify(r));
    ok(r2.refused.length === 0 && r2.requests.at(-1).names.join() === `v/${x.vid}/HEAD`, "the stand-in accepted every request; HEAD last: " + r2.refused);
    ok(r2.requests.every((q) => JSON.stringify(q.cred.paths) === JSON.stringify({ prefixPaths: [`v/${x.vid}/`, `up/${x.vid}/`], objectPaths: [] })), "each credential reaches this volume only");
    const st = async (p) => (await p).error?.status;
    ok(await st(x.v.head(own)) === 410 && await st(x.v.push({ ...own, base_generation: 0 })) === 410 && await st(x.v.keyIds(own)) === 410, "every call on it: 410");
    ok((await x.v.head(own)).error.code === "deleted", "with a code of its own, so a device sees a missing volume (cloud-volume.ts), not a lost lease");
    ok(await st(x.v.create({ ...own, vid: x.vid, sealed_meta: "m", config: b64("c"), key_commitment: "k" })) === 409, "its id isn't created again");
    ok((await x.sweep()).ok?.state === "deleted", "swept again: still deleted");
  }

  // ---- what the sweep keeps, and that a kept volume works on
  {
    let x = await make(false);
    ok(kept(await x.sweep(), "young") && await whole(x), "minutes old: kept");
    await x.v.testAhead({ ms: DAY - HOUR });
    ok(kept(await x.sweep(), "young"), "23 hours old: kept");

    x = await make(false);
    const { push_id } = (await x.v.push({ ...own, base_generation: 0 })).ok;
    await x.v.testAhead({ ms: 2 * DAY - HOUR });
    ok(kept(await x.sweep(), "push") && await whole(x), "a push 47 hours ago, its lease long over: kept");
    ok("ok" in (await x.v.renew({ ...own, push_id })), "and that push renews");
    await x.v.testAhead({ ms: 2 * DAY + HOUR });
    await stage(x.vid, push_id, "late");
    ok(kept(await x.sweep(), "staged") && await whole(x, 4), "staged objects: kept");

    x = await make();
    ok((await (await commit(x)).run()).ok?.generation === 1, "a first commit");
    ok(kept(await x.sweep(), "committed") && await whole(x, 4), "committed: never swept, whatever the registry says");

    x = await make();
    const other = await x.sweep("acct-b");
    ok(kept(other, "owner") && other.ok.forget === true && await whole(x), "another account's registry row: kept, and that row is to be forgotten");
    ok((await x.v.sweep({ vid: V2, owner: own.owner, created_ms: 0 })).error?.status === 400 && await whole(x), "another volume's id: refused");

    x = await make();
    await r2.bucket.put(`v/${x.vid}/HEAD`, "not json");
    ok(kept(await x.sweep(), "unreadable") && (await under(x.vid)).length === 3, "an unreadable HEAD: kept");
    await r2.bucket.put(`v/${x.vid}/HEAD`, "{}");
    ok(kept(await x.sweep(), "unreadable"), "a HEAD without a generation: kept");
    // (a HEAD at generation 0 that says anything was stored contradicts itself)
    const zero = { v: 1, snapshot: null, generation: 0, device: "dev", time_ms: 1, declared_bytes: 0, index: [], locator: null, sealed_meta: "m" };
    for (const odd of [{ v: 2 }, { snapshot: sha("s") }, { index: [sha("i")] }, { index: undefined }, { index: "" }, { declared_bytes: 5 }, { locator: {} }]) {
      await r2.bucket.put(`v/${x.vid}/HEAD`, JSON.stringify({ ...zero, ...odd }));
      ok(kept(await x.sweep(), "unreadable") && (await under(x.vid)).length === 3, "a contradictory HEAD: kept: " + JSON.stringify(odd));
    }
    // (an object no create writes, on an owned volume)
    for (const k of ["data/aa/" + sha("p"), "keys/notes.txt", "keys/" + sha("k") + "/x", "other", "sbx/loc/notes/0a", "sbx/loc/" + sha("i") + "/0a/x", "sbx/loc/" + sha("i") + "/00a", "sbx/other"]) {
      x = await make();
      await r2.bucket.put(`v/${x.vid}/${k}`, "x");
      ok(kept(await x.sweep(), "unreadable") && await whole(x, 4), "an unexplained object: kept: " + k);
    }
    // (locator shards a first push stored before it was given up: explained, more than a listing's page of them, and
    // deleted with the rest; beside an object that isn't, kept)
    for (const odd of [false, true]) {
      x = await make();
      const names = Array.from({ length: 1001 }, (_, i) => `v/${x.vid}/sbx/loc/${i ? "set-" + "a".repeat(32) : sha("i")}/${i.toString(16).padStart(i ? 3 : 2, "0")}`);
      if (odd) names.push(`v/${x.vid}/snapshots/${sha("s")}`);
      for (let i = 0; i < names.length; i += 50) await Promise.all(names.slice(i, i + 50).map((k) => r2.bucket.put(k, "x")));
      const r = await x.sweep();
      ok(odd ? kept(r, "unreadable") && await whole(x, 1000) : r.ok?.state === "deleted" && (await under(x.vid)).length === 0, `an abandoned push's locator shards${odd ? " and a snapshot: kept" : ": swept"}: ` + JSON.stringify(r));
    }
    // (a first commit whose lease ended at the swap: what it copied is canonical, and its staging then expired)
    x = await make();
    const c = await commit(x);
    await x.v.testHold({ name: "swap" });
    const committing = c.run();
    await x.v.testReached();
    await x.v.testEndLease({ push_id: c.push_id });
    await x.v.testOpen({ name: "swap" });
    ok((await committing).error?.status === 410, "a first commit fails at the swap");
    await r2.bucket.delete((await under(x.vid)).filter((k) => k.startsWith("up/")));
    ok(kept(await x.sweep(), "unreadable") && await whole(x, 4), "the snapshot it copied: kept");
    ok((await x.purge()).ok?.state === "deleting" && !(await under(x.vid)).length, "and a purge deletes it");
    x = await make();
    await x.v.testFailGet();
    ok(kept(await x.sweep(), "unreadable") && await whole(x), "R2 not answering for HEAD: kept, and it works on");
    await r2.bucket.delete(`v/${x.vid}/HEAD`);
    ok(kept(await x.sweep(), "unreadable") && (await under(x.vid)).length === 2, "an owned volume with no HEAD: kept");
  }

  // ---- a create cut short: no owner row, some of config, a key file and HEAD
  {
    const cut = async (vid, names, ahead) => {
      for (const k of names) await r2.bucket.put(`v/${vid}/${k}`, k === "HEAD" ? '{"v":1,"snapshot":null,"generation":0,"device":"dev","time_ms":1,"declared_bytes":0,"index":[],"locator":null,"sealed_meta":"m"}' : "x");
      await at(vid).testAhead({ ms: ahead });
      return at(vid).sweep({ vid, owner: own.owner, created_ms: Date.now() - DAY });
    };
    const id = (c) => c.repeat(26);
    ok(kept(await cut(id("c"), ["config"], HOUR), "young"), "config an hour ago: kept");
    ok((await cut(id("c"), [], 2 * DAY)).ok?.state === "deleted" && !(await under(id("c"))).length, "two days on: swept");
    ok((await cut(id("d"), ["config", "keys/" + sha("k"), "HEAD"], 2 * DAY)).ok?.state === "deleted" && !(await under(id("d"))).length, "config, key and HEAD without an owner: swept");
    ok(kept(await cut(id("e"), ["config", "data/aa/" + sha("p")], 2 * DAY), "unreadable") && (await under(id("e"))).length === 2, "a pack beside it: unexplained, kept");
    ok(kept(await cut(id("k"), ["config", "keys/notes.txt"], 2 * DAY), "unreadable") && (await at(id("k")).purge({ vid: id("k"), owner: own.owner })).error?.status === 409 && (await under(id("k"))).length === 2, "a key file not named by a SHA-256: kept, and a purge refuses");
    ok((await cut(id("f"), [], HOUR)).ok?.state === "deleted", "a day-old row and nothing written at all: nothing to keep");
    const create = (vid) => at(vid).create({ ...own, vid, sealed_meta: "m", config: b64("config"), key_commitment: "kc" });
    ok((await create(id("f"))).error?.status === 409 && !(await under(id("f"))).length, "and that id can't be created any more");
    const g = at(id("g")), row = { vid: id("g"), owner: own.owner, created_ms: Date.now() };
    ok(kept(await g.sweep(row), "young") && "ok" in (await create(id("g"))), "a new row whose create hasn't started: kept, and the create works");
    ok((await g.sweep({ ...row, created_ms: undefined })).error?.status === 400, "no created_ms: refused");
    // (a create stopped just before HEAD: neither a sweep nor a purge runs under it)
    const v = at(id("j"));
    await v.testHold({ name: "create" });
    const creating = create(id("j"));
    await v.testReached();
    ok(kept(await v.sweep({ ...row, vid: id("j"), created_ms: 0 }), "creating"), "a create in progress: the sweep keeps it");
    ok((await v.purge({ vid: id("j"), owner: own.owner })).ok?.state === "deleting" && (await under(id("j"))).length === 1, "and a purge says call again, deleting nothing yet");
    await v.testOpen({ name: "create" });
    ok("ok" in (await creating) && (await v.purge({ vid: id("j"), owner: own.owner })).ok?.state === "deleting" && !(await under(id("j"))).length, "the create finished, the purge called again: gone");
  }

  // ---- a sweep and a first commit at once: one or the other
  {
    let x = await make();
    let c = await commit(x);
    await x.v.testHold({ name: "swap" });
    const committing = c.run();
    await x.v.testReached();
    const sweeping = x.sweep();
    await x.v.testOpen({ name: "swap" });
    ok((await committing).ok?.generation === 1 && kept(await sweeping, "committed") && await whole(x, 4), "the commit first: it wins, the sweep keeps the volume");

    x = await make();
    await x.v.testHold({ name: "sweep" });
    const deciding = x.sweep();
    await x.v.testReached();
    ok((await x.v.push({ ...own, base_generation: 0 })).error?.status === 410 && "ok" in (await x.v.head(own)), "while it decides: no new push, reads still answered");
    await x.v.testOpen({ name: "sweep" });
    ok((await deciding).ok?.state === "deleted" && !(await under(x.vid)).length, "the sweep first: the volume goes");

    // the object restarted while a sweep decides: nothing was decided, and the volume takes a commit again
    x = await make();
    await x.v.testHold({ name: "sweep" });
    const lost = x.sweep().then(() => false, () => true);
    await x.v.testReached();
    await x.v.testRestart().catch(() => {});
    ok(await lost, "the sweep is cut off by a restart");
    x.v = at(x.vid);
    ok((await (await commit(x)).run()).ok?.generation === 1 && await whole(x, 4), "the volume works on after it");
  }

  // ---- R2's word is not taken: a kept object is never reported deleted
  for (const mode of ["ok", "errors", "fail"]) {
    const x = await make();
    Object.assign(r2, { mode, keep: "config" });
    const r = await x.sweep();
    ok(r.ok?.state === "deleting" && r.ok.stuck === true && (await under(x.vid)).some((k) => k.endsWith("/HEAD")), `config kept (${mode === "ok" ? "a 200 that says nothing" : mode === "errors" ? "named in <Error>" : "a 503"}): deleting, stuck, HEAD still there: ${JSON.stringify(r)}`);
    ok(r.ok.status === (mode === "fail" ? 503 : 200), "with R2's status: " + r.ok.status);
    Object.assign(r2, { mode: "ok", keep: null });
    ok((await x.sweep()).ok?.state === "deleted" && !(await under(x.vid)).length, "called again when R2 obeys: deleted");
  }

  // ---- a purge: a committed volume with staging, all of it; not done until every upload URL has run out
  {
    const x = await make(false), y = await make(false);
    await (await commit(x)).run();
    const p = (await x.v.push({ ...own, base_generation: 1 })).ok.push_id;
    await stage(x.vid, p, "half a push");
    ok((await x.purge("acct-b")).error?.status === 403 && await whole(x, 5), "another account: 403, nothing deleted");
    ok((await x.v.purge({ vid: y.vid, owner: own.owner })).error?.status === 400 && await whole(y), "another volume's id: 400");
    // (never "deleted" or "missing" while objects are there)
    await r2.bucket.put(`v/${id26("z")}/config`, "x");
    const z = at(id26("z")), zp = () => z.purge({ vid: id26("z"), owner: own.owner });
    await r2.bucket.put(`v/${id26("z")}/snapshots/${sha("s")}`, "x");
    ok((await zp()).error?.status === 409 && (await under(id26("z"))).length === 2, "objects no account is recorded for, beyond a cut-short create's: refused, kept");
    await r2.bucket.delete(`v/${id26("z")}/snapshots/${sha("s")}`);
    await stage(id26("z"), "p", "staged by nobody");
    ok((await zp()).error?.status === 409 && (await under(id26("z"))).length === 2, "staging with no recorded account, beside config: refused, kept");
    await r2.bucket.delete(`v/${id26("z")}/config`);
    ok((await zp()).error?.status === 409 && (await under(id26("z"))).length === 1, "or alone: refused, kept");
    await r2.bucket.delete(await under(id26("z")));
    await r2.bucket.put(`v/${id26("z")}/config`, "x");
    await z.testFailGet();
    ok((await zp()).error?.status === 503 && (await under(id26("z"))).length === 1, "R2 not answering for HEAD: 503, call again");
    ok((await zp()).ok?.state === "deleting" && !(await under(id26("z"))).length, "a cut-short create's: gone at once, whatever its age");
    // (a commit under way finishes first; then everything goes)
    const w = await make(false), wc = await commit(w);
    await w.v.testHold({ name: "swap" });
    const committing = wc.run();
    await w.v.testReached();
    const purging = w.purge();
    await Promise.race([purging, new Promise((r) => setTimeout(r, 500))]);
    ok((await under(w.vid)).length === 5, "a purge asked for during a commit deletes nothing before it ends");
    await w.v.testOpen({ name: "swap" });
    ok((await committing).ok?.generation === 1 && (await purging).ok?.state === "deleting" && !(await under(w.vid)).length, "a purge during a commit: the commit finishes, then all of it goes");
    const r = await x.purge();
    ok(r.ok?.state === "deleting" && r.ok.stuck === false && !(await under(x.vid)).length, "everything gone, but an upload URL may still work: not done: " + JSON.stringify(r));
    ok((await x.v.renew({ ...own, push_id: p })).error?.status === 410 && (await x.v.lease({ ...own, push_id: p })).error?.status === 410, "its push is over: no more URLs");
    await stage(x.vid, p, "a late PUT");
    await x.v.testAhead({ ms: 600_000 });
    ok((await x.purge()).ok?.state === "deleting" && !(await under(x.vid)).length, "the late PUT is deleted; still not done at 10 minutes");
    await x.v.testAhead({ ms: 4_199_000 - 60_000 });
    ok((await x.purge()).ok?.state === "deleting", "nor an hour later, for a slow PUT begun at the last second");
    await x.v.testAhead({ ms: 4_201_000 });
    ok((await x.purge()).ok?.state === "deleted", "past the last URL's life and that hour: deleted");
    ok(await whole(y) && r2.refused.length === 0, "the other volume untouched; no request refused");
  }

  // ---- the proxied PUT has a deadline: a body that stalls is dropped, and nothing is stored
  {
    const cookie = await h.signIn(A), site = { cookie, origin: h.url };
    const { token } = await (await h.fetchAt(h.url, "/api/cloud/v1/token", { headers: site })).json();
    const post = async (path, json) => { const body = JSON.stringify(json); return (await h.fetchAt(h.url, "/api/cloud/v1/" + path, { method: "POST", headers: { ...site, authorization: "Bearer " + token, "content-type": "application/json", "content-length": String(body.length) }, body })).json(); };
    const { vid } = await post("volumes", { sealed_meta: "m", config: b64("config"), key_commitment: "kc" });
    const { push_id } = await post(`volumes/${vid}/pushes`, { base_generation: 0 });
    const bytes = Buffer.alloc(1000, 7);
    const status = await new Promise((resolve, reject) => {
      const q = request(`${h.url}/api/cloud/v1/volumes/${vid}/pushes/${push_id}/objects/${sha(bytes)}`, { method: "PUT", headers: { ...site, authorization: "Bearer " + token, "content-length": bytes.length } }, (r) => { r.resume(); resolve(r.statusCode); q.destroy(); });
      q.on("error", reject);
      q.setTimeout(20_000, () => { resolve("no answer"); q.destroy(); });
      q.write(bytes.subarray(0, 500)); // (and never the rest)
    });
    ok(status === 408 && !(await r2.bucket.list({ prefix: `up/${vid}/` })).objects.length, "half a body, then silence: 408 at the deadline, nothing stored: " + status);
  }
} finally {
  await h.stop();
}

// ---- without R2's values: nothing is decided or deleted
{
  const h = await startCloud({ accounts: [A], cloud: true });
  try {
    const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), v = ns.get(ns.idFromName("vol:" + V1)), own = { owner: "acct-a", device: "dev" };
    await v.create({ ...own, vid: V1, sealed_meta: "m", config: b64("config"), key_commitment: "kc" });
    await v.testAhead({ ms: 3 * DAY });
    const s = await v.sweep({ vid: V1, owner: own.owner, created_ms: 0 }), p = await v.purge({ vid: V1, owner: own.owner });
    ok([s, p].every((r) => r.error?.status === 503 && /R2_ACCOUNT_ID/.test(r.error.message)) && "ok" in (await v.push({ ...own, base_generation: 0 })), "sweep and purge: 503 naming R2_ACCOUNT_ID, and the volume works on");
  } finally {
    await h.stop();
  }
}
function id26(c) { return c.repeat(26); }

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
