// ci: checks.6 order=36 test
// The engine publisher (scripts/engine-publish.mjs) and its S3 signer (scripts/engine-s3.mjs): AWS's published
// signature example; a new engine (lib objects, its files, its manifest LAST, read back); another manifest or a lib
// object of another size refuses before ANY write; an engine already published only gets its missing lib objects; an
// unclear GET stops; two engines published at once, sharing lib objects; a HEAD without a length (R2's compressed answer, Nov 22 2026) is settled by the object's sha256;
// reads ask for the stored bytes, unsigned; validation refuses a tampered file, a symlink, an unsafe key, a bad id;
// the environment.
//   node --test scripts/test-engine-publish.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sign } from "./engine-s3.mjs";
import { publishEngine, s3FromEnv, validate, BUCKET } from "./engine-publish.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "engine-publish-test-"));
process.on("exit", () => rmSync(ROOT, { recursive: true, force: true }));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const put = (rel, data) => { mkdirSync(dirname(join(ROOT, rel)), { recursive: true }); writeFileSync(join(ROOT, rel), data); };
let n = 0;

test("s3: AWS's published GET example signs to its published signature", () => {
  const { authorization } = sign({
    method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", headers: { range: "bytes=0-9" },
    payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", amzDate: "20130524T000000Z",
  });
  assert.equal(authorization, "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
});

const ID = "0123456789abcdef0123", BUILT = { commit: "c".repeat(40), node: "24.22.3", bun: "1.4.4", pnpm: "11.0.1" };
function engineDir(files, id = ID) {
  const rel = `e${n++}`, man = { id, files: {} };
  for (const [f, data] of Object.entries(files)) {
    put(join(rel, f), data);
    man.files[f] = { size: Buffer.byteLength(data), sha256: sha(data), headers: { "Content-Type": "application/octet-stream" } };
  }
  writeFileSync(join(ROOT, rel, "manifest.json"), JSON.stringify(man));
  writeFileSync(join(ROOT, rel, "built.json"), JSON.stringify({ id, ...BUILT }));
  return { dir: join(ROOT, rel), man };
}
function fakeS3(objects = new Map()) {
  const log = [];
  return {
    log, objects,
    async head(k) { log.push(["HEAD", k]); return objects.has(k) ? { status: 200, size: objects.get(k).length } : { status: 404, size: null }; },
    async get(k) { log.push(["GET", k]); return objects.has(k) ? { status: 200, body: objects.get(k) } : { status: 404, body: null }; },
    async put(k, b, _type, { onlyIfAbsent = false } = {}) {
      log.push(["PUT", k]);
      if (onlyIfAbsent && objects.has(k)) return { status: 412 };
      objects.set(k, Buffer.from(b));
      return { status: 200 };
    },
  };
}
const quiet = () => {};
const FILES = { "worker.js": "w", "lib/a.chunk": "aaaa", [`lib/tzdata/${"f".repeat(64)}.tzif`]: "tz" };

test("publish: a new engine: lib objects, its files, its manifest LAST, then read back", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3();
  const r = await publishEngine({ dir, s3, log: quiet });
  const puts = s3.log.filter(([m]) => m === "PUT").map(([, k]) => k);
  assert.equal(puts.at(-1), `engine/${ID}/manifest.json`);
  assert.ok(puts.includes("lib/a.chunk") && puts.includes(`engine/${ID}/worker.js`) && puts.includes(`engine/${ID}/lib/a.chunk`));
  assert.ok(!puts.includes(`engine/${ID}/lib/tzdata/${"f".repeat(64)}.tzif`), "the zone data only at lib/tzdata/");
  assert.equal(s3.log[0][0], "GET", "the published manifest is read first");
  assert.deepEqual(s3.log.at(-1), ["GET", `engine/${ID}/manifest.json`], "and read back last");
  assert.equal(r.uploaded, puts.length);
});
test("publish: a manifest that doesn't read back as written fails", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3();
  const put0 = s3.put;
  s3.put = async (k, b) => put0(k, k.endsWith("manifest.json") ? Buffer.from("{}") : b);
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /didn't read back/);
});
test("publish: what the engine was built with is beside it, before the manifest; the first commit that gave these bytes stays", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3(), at = `engine/${ID}/built.json`, puts = () => s3.log.filter(([m]) => m === "PUT").map(([, k]) => k);
  await publishEngine({ dir, s3, log: quiet });
  assert.deepEqual(JSON.parse(s3.objects.get(at).toString()), { id: ID, ...BUILT });
  assert.deepEqual(puts().slice(-2), [at, `engine/${ID}/manifest.json`]);
  // (the same engine from a later commit)
  writeFileSync(join(dir, "built.json"), JSON.stringify({ id: ID, ...BUILT, commit: "d".repeat(40) }));
  assert.equal((await publishEngine({ dir, s3, log: quiet })).uploaded, 0);
  assert.equal(JSON.parse(s3.objects.get(at).toString()).commit, BUILT.commit);
  // (it can't be written: no manifest)
  const t = fakeS3(), put0 = t.put; t.put = async (k, ...a) => (k === at ? { status: 500 } : put0(k, ...a));
  await assert.rejects(publishEngine({ dir, s3: t, log: quiet }), /built\.json: 500/); assert.ok(!t.objects.has(`engine/${ID}/manifest.json`));
});
test("publish: without what it was built with, or with anything else in its place, nothing is asked of the bucket", async () => {
  const good = { id: ID, ...BUILT }, { commit: _, ...without } = good;
  for (const bad of [null, "", "{", "null", "[]", without, { ...good, id: OTHER }, { ...good, commit: "main" }, { ...good, commit: [BUILT.commit] }, { ...good, node: "24" }, { ...good, bun: ["1.4.4"] }, { ...good, bun: "1.4.4\n<b>" }, { ...good, pnpm: undefined }]) {
    const { dir } = engineDir(FILES), s3 = fakeS3(), p = join(dir, "built.json");
    if (bad === null) rmSync(p); else writeFileSync(p, typeof bad === "string" ? bad : JSON.stringify(bad));
    await assert.rejects(publishEngine({ dir, s3, log: quiet }), /built\.json isn't/, JSON.stringify(bad)); assert.deepEqual(s3.log, []);
  }
  const { dir } = engineDir(FILES), s3 = fakeS3(); rmSync(join(dir, "built.json")); symlinkSync("/etc/hostname", join(dir, "built.json"));
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /built\.json isn't there/);
  // (only what was checked is written)
  const e = engineDir(FILES); writeFileSync(join(e.dir, "built.json"), JSON.stringify({ ...good, more: "text" }));
  await publishEngine({ dir: e.dir, s3, log: quiet }); assert.ok(!s3.objects.get(`engine/${ID}/built.json`).includes("more"));
});
test("publish: another manifest already published refuses before ANY write", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3(new Map([[`engine/${ID}/manifest.json`, Buffer.from('{"id":"x"}')]]));
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /ANOTHER manifest/);
  assert.equal(s3.log.filter(([m]) => m === "PUT").length, 0);
});
test("publish: a lib object there with another size refuses, never overwritten, and nothing is written", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3(new Map([["lib/a.chunk", Buffer.from("different")]]));
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /ANOTHER size/);
  assert.equal(s3.log.filter(([m]) => m === "PUT").length, 0);
});
// (Nov 22 2026, engine-publish's first runs: R2 answered HEAD on a lib JSON object 200 with no Content-Length)
const noLength = (s3) => { s3.head = async (k) => { s3.log.push(["HEAD", k]); return s3.objects.has(k) ? { status: 200, size: null } : { status: 404, size: null }; }; return s3; };
test("publish: a lib object there whose HEAD has no length: the same bytes are kept, by sha256", async () => {
  const { dir } = engineDir(FILES), s3 = noLength(fakeS3(new Map([["lib/a.chunk", Buffer.from("aaaa")]])));
  await publishEngine({ dir, s3, log: quiet });
  const puts = s3.log.filter(([m]) => m === "PUT").map(([, k]) => k);
  assert.ok(!puts.includes("lib/a.chunk"), "kept, not overwritten");
  assert.ok(s3.log.some(([m, k]) => m === "GET" && k === "lib/a.chunk"), "read to compare");
  assert.equal(puts.at(-1), `engine/${ID}/manifest.json`);
});
test("publish: a lib object there whose HEAD has no length, with other bytes (even of the same size), refuses before ANY write", async () => {
  for (const other of ["bbbb", "different"]) {
    const { dir } = engineDir(FILES), s3 = noLength(fakeS3(new Map([["lib/a.chunk", Buffer.from(other)]])));
    await assert.rejects(publishEngine({ dir, s3, log: quiet }), /ANOTHER content/, other);
    assert.equal(s3.log.filter(([m]) => m === "PUT").length, 0, other);
  }
  // (and a GET that then fails stops)
  const { dir } = engineDir(FILES), s3 = noLength(fakeS3(new Map([["lib/a.chunk", Buffer.from("aaaa")]])));
  const get0 = s3.get;
  s3.get = async (k) => (k === "lib/a.chunk" ? { status: 500, body: null } : get0(k));
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /GET lib\/a\.chunk: 500/);
  assert.equal(s3.log.filter(([m]) => m === "PUT").length, 0);
});
test("publish: already published with this manifest: only missing lib objects", async () => {
  const { dir } = engineDir(FILES);
  const s3 = fakeS3(new Map([[`engine/${ID}/manifest.json`, readFileSync(join(dir, "manifest.json"))]]));
  await publishEngine({ dir, s3, log: quiet });
  assert.deepEqual(s3.log.filter(([m]) => m === "PUT").map(([, k]) => k).sort(), [`engine/${ID}/built.json`, "lib/a.chunk", `lib/tzdata/${"f".repeat(64)}.tzif`]);
});
// (several publishes at once, .github/workflows/engine-publish.yml: every request takes a turn of its own, in an order the
// seed picks; a write to a key another write is still on is answered 429, as R2 does.  `writes`: how often each was written)
function busyS3(seed) {
  let x = seed;
  const rnd = (k) => (x = (Math.imul(x, 1103515245) + 12345) >>> 0, (x >>> 16) % k);
  const objects = new Map(), writing = new Set(), writes = new Map(), statuses = new Map();
  const turns = async () => { for (let i = rnd(6); i >= 0; i--) await new Promise((r) => setImmediate(r)); };
  const s3 = {
    async head(k) { await turns(); return objects.has(k) ? { status: 200, size: objects.get(k).length } : { status: 404, size: null }; },
    async get(k) { await turns(); return objects.has(k) ? { status: 200, body: objects.get(k) } : { status: 404, body: null }; },
    async put(k, b, _type, { onlyIfAbsent = false } = {}) {
      const answer = (status) => { statuses.set(status, (statuses.get(status) ?? 0) + 1); return { status }; };
      await turns();
      if (writing.has(k)) return answer(429);
      if (onlyIfAbsent && objects.has(k)) return answer(412);
      writing.add(k);
      await turns();
      const m = /^engine\/([0-9a-f]{20})\/manifest\.json$/.exec(k);
      // (the manifest last: everything it names is there as it is written)
      if (m) for (const f of Object.keys(JSON.parse(b.toString()).files)) assert.ok(objects.has(f.startsWith("lib/tzdata/") ? f : `engine/${m[1]}/${f}`), `${f} before its manifest`);
      objects.set(k, Buffer.from(b));
      writes.set(k, (writes.get(k) ?? 0) + 1);
      writing.delete(k);
      return answer(200);
    },
  };
  return { s3, objects, writes, statuses };
}
const nap = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const OTHER = "fedcba98765432100123";
test("publish: two engines sharing lib objects, at once: both whole, each shared object written once", async () => {
  const shared = Object.fromEntries([..."abcdefgh"].map((c) => [`lib/${c}.chunk`, c.repeat(9)]));
  const a = engineDir({ ...FILES, ...shared, "worker.js": "one" }), b = engineDir({ ...FILES, ...shared, "worker.js": "two" }, OTHER);
  const seen = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    const t = busyS3(seed);
    const rs = await Promise.all([a, b].map(({ dir }) => publishEngine({ dir, s3: t.s3, log: quiet, sleep: nap })));
    for (const { dir, man } of [a, b]) {
      assert.deepEqual(t.objects.get(`engine/${man.id}/manifest.json`), readFileSync(join(dir, "manifest.json")));
      for (const f of Object.keys(man.files)) assert.equal(sha(t.objects.get(f.startsWith("lib/tzdata/") ? f : `engine/${man.id}/${f}`)), man.files[f].sha256, `${seed} ${f}`);
    }
    for (const [k, times] of t.writes) assert.equal(times, 1, `${seed}: ${k} written ${times} times`);
    assert.equal(rs[0].uploaded + rs[1].uploaded, t.writes.size, "each counts what it wrote");
    for (const s of t.statuses.keys()) seen.add(s);
  }
  assert.deepEqual([...seen].sort(), [200, 412, 429], "the orders tried include both kinds of meeting");
});
// (a publisher from before this one, still under way as the workflow changes: it writes without a condition and stops at the
// first answer that isn't 200.  It may fail, with no manifest; the one beside it never does)
test("publish: beside an older publisher sharing lib objects: this engine is whole; the older one's is whole or not served", async () => {
  const shared = Object.fromEntries([..."abcdefgh"].map((c) => [`lib/${c}.chunk`, c.repeat(9)]));
  const a = engineDir({ ...FILES, ...shared, "worker.js": "one" }), b = engineDir({ ...FILES, ...shared, "worker.js": "two" }, OTHER);
  let stopped = 0;
  const older = async (s3) => {
    const put = async (k, bytes) => { const r = await s3.put(k, bytes); if (r.status !== 200) throw new Error(`PUT ${k}: ${r.status}`); };
    const lib = Object.keys(b.man.files).filter((f) => f.startsWith("lib/")), want = [];
    for (const f of lib) if ((await s3.head(f)).status === 404) want.push(f);
    for (const f of want) await put(f, readFileSync(join(b.dir, f)));
    for (const f of Object.keys(b.man.files)) if (!f.startsWith("lib/tzdata/")) await put(`engine/${OTHER}/${f}`, readFileSync(join(b.dir, f)));
    await put(`engine/${OTHER}/manifest.json`, readFileSync(join(b.dir, "manifest.json")));
  };
  for (let seed = 1; seed <= 200; seed++) {
    const t = busyS3(seed);
    const [, old] = await Promise.allSettled([publishEngine({ dir: a.dir, s3: t.s3, log: quiet, sleep: nap }).catch((e) => assert.fail(`${seed}: ${e.message}`)), older(t.s3)]).then((rs) => { if (rs[0].status === "rejected") throw rs[0].reason; return rs; });
    if (old.status === "rejected") { stopped++; assert.match(old.reason.message, /^PUT lib\/.*: 429$/); }
    assert.equal(t.objects.has(`engine/${OTHER}/manifest.json`), old.status === "fulfilled");
    for (const { man } of old.status === "fulfilled" ? [a, b] : [a]) for (const f of Object.keys(man.files)) assert.equal(sha(t.objects.get(f.startsWith("lib/tzdata/") ? f : `engine/${man.id}/${f}`)), man.files[f].sha256, `${seed} ${f}`);
  }
  assert.ok(stopped > 0, "the orders tried include the older one stopped by a 429: why the workflow runs its own commit's publisher");
});
test("publish: the same engine again, right after: nothing written; its manifest is the last thing the first one wrote", async () => {
  const { dir } = engineDir(FILES), t = busyS3(7);
  await publishEngine({ dir, s3: t.s3, log: quiet, sleep: nap });
  const before = [...t.writes];
  assert.equal(before.at(-1)[0], `engine/${ID}/manifest.json`);
  assert.equal((await publishEngine({ dir, s3: t.s3, log: quiet, sleep: nap })).uploaded, 0);
  assert.deepEqual([...t.writes], before);
});
// (the workflow's group keeps this from happening; should it, one may fail on R2's 429, and nothing half there is served)
test("publish: the same engine twice at once: a manifest is there only with every file it names", async () => {
  const { dir, man } = engineDir(FILES);
  let served = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const t = busyS3(seed);
    const rs = await Promise.allSettled([0, 1].map(() => publishEngine({ dir, s3: t.s3, log: quiet, sleep: nap })));
    for (const r of rs) if (r.status === "rejected") assert.match(r.reason.message, /^PUT engine\/.*: 429$/, String(seed));
    if (!t.objects.has(`engine/${ID}/manifest.json`)) continue;
    served++;
    for (const f of Object.keys(man.files)) assert.equal(sha(t.objects.get(f.startsWith("lib/tzdata/") ? f : `engine/${ID}/${f}`)), man.files[f].sha256, `${seed} ${f}`);
  }
  assert.ok(served > 100, `${served} of 200 served`);
});
test("publish: a lib object another publish put meanwhile with other bytes refuses, and no manifest is written", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3(), put0 = s3.put;
  s3.put = async (k, ...a) => { if (k === "lib/a.chunk") s3.objects.set(k, Buffer.from("bbbb")); return put0(k, ...a); };
  await assert.rejects(publishEngine({ dir, s3, log: quiet, sleep: nap }), /meanwhile with ANOTHER content/);
  assert.equal(s3.objects.get("lib/a.chunk").toString(), "bbbb");
  assert.ok(!s3.objects.has(`engine/${ID}/manifest.json`));
});
test("publish: a lib object's PUT answered 429: again while nothing is there, five times at most", async () => {
  const run = async (fails) => {
    const { dir } = engineDir(FILES), s3 = fakeS3(), put0 = s3.put, naps = [];
    let left = fails;
    s3.put = async (k, ...a) => (k === "lib/a.chunk" && left-- > 0 ? { status: 429 } : put0(k, ...a));
    return { naps, s3, done: publishEngine({ dir, s3, log: quiet, sleep: async (ms) => { naps.push(ms); } }) };
  };
  const ok = await run(4);
  await ok.done;
  assert.deepEqual(ok.naps, [1000, 2000, 3000, 4000]);
  const bad = await run(5);
  await assert.rejects(bad.done, /PUT lib\/a\.chunk: 429, 5 times/);
  assert.ok(!bad.s3.objects.has(`engine/${ID}/manifest.json`));
});
test("publish: a GET that is neither 200 nor 404, or a PUT that isn't 200, stops", async () => {
  const a = engineDir(FILES), s3 = fakeS3();
  s3.get = async () => ({ status: 403, body: null });
  await assert.rejects(publishEngine({ dir: a.dir, s3, log: quiet }), /couldn't tell/);
  const b = engineDir(FILES), t = fakeS3();
  t.put = async () => ({ status: 403 });
  await assert.rejects(publishEngine({ dir: b.dir, s3: t, log: quiet }), /PUT .*: 403/);
});
test("publish: validation refuses a file that doesn't match, a symlink, an unsafe key, a bad id", () => {
  const a = engineDir(FILES);
  writeFileSync(join(a.dir, "worker.js"), "tampered");
  assert.throws(() => validate(a.dir), /doesn't match/);
  const b = engineDir(FILES);
  rmSync(join(b.dir, "worker.js"));
  symlinkSync("/etc/hostname", join(b.dir, "worker.js"));
  assert.throws(() => validate(b.dir), /regular file/);
  const c = engineDir(FILES);
  writeFileSync(join(c.dir, "manifest.json"), JSON.stringify({ ...c.man, files: { ...c.man.files, "../x": c.man.files["worker.js"] } }));
  assert.throws(() => validate(c.dir), /unsafe/);
  assert.throws(() => validate(engineDir({ ...FILES, "built.json": "x" }).dir), /unsafe/, "built.json is the publisher's");
  const d = engineDir(FILES);
  writeFileSync(join(d.dir, "manifest.json"), JSON.stringify({ ...d.man, id: "ZZ" }));
  assert.throws(() => validate(d.dir), /id/);
});
test("environment: the wasm-publish environment's three names, an account id, the one bucket; a failure names the variable only", async () => {
  const ok = { R2_ACCOUNT_ID: "a".repeat(32), AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s" };
  for (const k of Object.keys(ok)) assert.throws(() => s3FromEnv({ ...ok, [k]: "" }), new RegExp(`${k} isn't set`));
  assert.throws(() => s3FromEnv({ ...ok, R2_ACCOUNT_ID: "not-an-account" }), /isn't an account id/);
  assert.equal(BUCKET, "sagebrush-releases");
  // (the request goes to the account's R2 endpoint, path-style in that bucket, signed; the secret never in a header)
  const seen = [];
  const s3 = s3FromEnv(ok, async (url, init) => { seen.push([url, init]); return new Response(null, { status: 404 }); });
  await s3.head("engine/x/manifest.json");
  assert.equal(seen[0][0], `https://${"a".repeat(32)}.r2.cloudflarestorage.com/sagebrush-releases/engine/x/manifest.json`);
  assert.ok(!JSON.stringify(seen[0][1].headers).includes('"s"') && /^AWS4-HMAC-SHA256 Credential=k\//.test(seen[0][1].headers.authorization));
  // (reads ask for the stored bytes, so the length comes back; the header is sent, not signed; a PUT doesn't send it)
  await s3.get("engine/x/manifest.json");
  await s3.put("lib/x", Buffer.from("x"), "text/plain");
  for (const [, init] of seen.slice(0, 2)) {
    assert.equal(init.headers["accept-encoding"], "identity", init.method);
    assert.ok(!/accept-encoding/.test(init.headers.authorization), init.method);
  }
  assert.equal(seen[2][1].headers["accept-encoding"], undefined);
});
test("s3: HEAD's size is the Content-Length of an unencoded answer only; an encoded one's (the compressed bytes') is no size", async () => {
  const ok = { R2_ACCOUNT_ID: "a".repeat(32), AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s" };
  const at = (headers) => s3FromEnv(ok, async () => new Response(null, { status: 200, headers }));
  assert.equal((await at({ "content-length": "445430" }).head("lib/x")).size, 445430);
  assert.equal((await at({ "content-length": "445430", "content-encoding": "identity" }).head("lib/x")).size, 445430);
  assert.equal((await at({ "content-length": "61234", "content-encoding": "gzip" }).head("lib/x")).size, null);
  assert.equal((await at({ "content-length": "61234", "content-encoding": "br" }).head("lib/x")).size, null);
  assert.equal((await at({}).head("lib/x")).size, null);
});
