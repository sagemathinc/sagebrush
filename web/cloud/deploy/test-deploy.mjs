// ci: web-sync.11 order=43
// The automatic DEV deploy's offline parts: the S3 signer (AWS's published example), the engine publisher against
// a fake bucket, the artifact's manifest, the DEV Worker-config check, the deploy gates and the log scan.
//   node --test web/cloud/deploy/test-deploy.mjs
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { makeS3, sign } from "./s3.mjs";
import { publishEngine, validate } from "./publish-engine.mjs";
import { makeManifest, verifyArtifact } from "./artifact.mjs";
import { checkDevOutput, checkKeysOutput, stripDomains, ALLOWED, KEYS_ALLOWED, KEYS_DOMAIN } from "./worker-config.mjs";
import { checkPay, readback as payReadback, payReport, PAY_WORKER } from "./pay-dev.mjs";
import { checkKeys, readback as keysReadback, health as keysHealth, keysReport, HEALTH_URL } from "./keys-dev.mjs";
import { adoptionOf, baselineOf, decideDeploy } from "./gates.mjs";
import { readRecords } from "./records.mjs";
import { hits, needles } from "./scan-log.mjs";
import { runChecks } from "./token-check.mjs";
import { gitOps } from "../auto-dev/git.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const sha = (b) => createHash("sha256").update(b).digest("hex");
// (every temporary directory of this file is made under one per run, removed when the run ends, passing or not: no
// /tmp/sd-deploy-test-* left behind, of which 44,439 had piled up by Oct 31; `after` for node --test, `exit` for a crash)
const TMP_ROOT = mkdtempSync(join(tmpdir(), "sd-deploy-test-"));
const dropTmp = () => rmSync(TMP_ROOT, { recursive: true, force: true });
after(dropTmp);
process.on("exit", dropTmp);
const tmp = () => mkdtempSync(join(TMP_ROOT, "t-"));
const put = (root, rel, data) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), data); };

// ---- the S3 signer: AWS's "GET Object" example (Signature Version 4, examplebucket, test.txt, bytes 0-9)
test("s3: AWS's published GET example signs to its published signature", () => {
  const { authorization } = sign({
    method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", headers: { range: "bytes=0-9" },
    payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", amzDate: "20130524T000000Z",
  });
  assert.equal(authorization, "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
});

// ---- the engine publisher, against a fake bucket that records every request
const ID = "0123456789abcdef0123";
function engineDir(files) {
  const dir = tmp(), man = { id: ID, files: {} };
  for (const [f, data] of Object.entries(files)) {
    put(dir, f, data);
    man.files[f] = { size: Buffer.byteLength(data), sha256: sha(data), headers: { "Content-Type": "application/octet-stream" } };
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(man));
  return { dir, man };
}
function fakeS3(objects = new Map()) {
  const log = [];
  return {
    log, objects,
    async head(k) { log.push(["HEAD", k]); return objects.has(k) ? { status: 200, size: objects.get(k).length } : { status: 404, size: null }; },
    async get(k) { log.push(["GET", k]); return objects.has(k) ? { status: 200, body: objects.get(k) } : { status: 404, body: null }; },
    async put(k, b) { log.push(["PUT", k]); objects.set(k, Buffer.from(b)); return { status: 200 }; },
  };
}
const quiet = () => {};
const FILES = { "worker.js": "w", "lib/a.chunk": "aaaa", [`lib/tzdata/${"f".repeat(64)}.tzif`]: "tz" };

test("publish: a new engine: lib objects, its files, and its manifest LAST", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3();
  const r = await publishEngine({ dir, s3, log: quiet });
  const puts = s3.log.filter(([m]) => m === "PUT").map(([, k]) => k);
  assert.equal(puts.at(-1), `engine/${ID}/manifest.json`);
  assert.ok(puts.includes("lib/a.chunk") && puts.includes(`engine/${ID}/worker.js`) && puts.includes(`engine/${ID}/lib/a.chunk`));
  assert.ok(!puts.includes(`engine/${ID}/lib/tzdata/${"f".repeat(64)}.tzif`), "the zone data only at lib/tzdata/");
  assert.equal(s3.log[0][0], "GET", "the published manifest is read first");
  assert.equal(r.uploaded, puts.length);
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
// (Nov 22 2026, core's engine-publish (core #1647): R2 answered HEAD on a lib JSON object 200 with no Content-Length)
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
  const { dir } = engineDir(FILES), s3 = noLength(fakeS3(new Map([["lib/a.chunk", Buffer.from("aaaa")]])));
  const get0 = s3.get;
  s3.get = async (k) => (k === "lib/a.chunk" ? { status: 500, body: null } : get0(k));
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /GET lib\/a\.chunk: 500/);
  assert.equal(s3.log.filter(([m]) => m === "PUT").length, 0);
});
test("s3: reads ask for the stored bytes (Accept-Encoding: identity), sent but not signed; a PUT doesn't send it", async () => {
  const seen = [];
  const s3 = makeS3({ endpoint: "https://example.r2.cloudflarestorage.com/", bucket: "sagebrush-releases", accessKeyId: "k", secretAccessKey: "s",
    fetch: async (url, init) => { seen.push(init); return new Response(null, { status: 404 }); } });
  await s3.head("lib/x");
  await s3.get("lib/x");
  await s3.put("lib/x", Buffer.from("x"), "text/plain");
  for (const init of seen.slice(0, 2)) {
    assert.equal(init.headers["accept-encoding"], "identity", init.method);
    assert.ok(!/accept-encoding/.test(init.headers.authorization), init.method);
  }
  assert.equal(seen[2].headers["accept-encoding"], undefined);
});
test("s3: HEAD's size is the Content-Length of an unencoded answer only; an encoded one's (the compressed bytes') is no size", async () => {
  const at = (headers) => makeS3({ endpoint: "https://example.r2.cloudflarestorage.com/", bucket: "sagebrush-releases", accessKeyId: "k", secretAccessKey: "s",
    fetch: async () => new Response(null, { status: 200, headers }) });
  assert.equal((await at({ "content-length": "445430" }).head("lib/x")).size, 445430);
  assert.equal((await at({ "content-length": "445430", "content-encoding": "identity" }).head("lib/x")).size, 445430);
  assert.equal((await at({ "content-length": "61234", "content-encoding": "gzip" }).head("lib/x")).size, null);
  assert.equal((await at({ "content-length": "61234", "content-encoding": "br" }).head("lib/x")).size, null);
  assert.equal((await at({}).head("lib/x")).size, null);
});
test("publish: already published with this manifest: only missing lib objects", async () => {
  const { dir } = engineDir(FILES);
  const s3 = fakeS3(new Map([[`engine/${ID}/manifest.json`, readFileSync(join(dir, "manifest.json"))]]));
  await publishEngine({ dir, s3, log: quiet });
  assert.deepEqual(s3.log.filter(([m]) => m === "PUT").map(([, k]) => k).sort(), ["lib/a.chunk", `lib/tzdata/${"f".repeat(64)}.tzif`]);
});
test("publish: a GET that is neither 200 nor 404 stops", async () => {
  const { dir } = engineDir(FILES), s3 = fakeS3();
  s3.get = async () => ({ status: 403, body: null });
  await assert.rejects(publishEngine({ dir, s3, log: quiet }), /couldn't tell/);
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
  writeFileSync(join(c.dir, "manifest.json"), JSON.stringify({ ...c.man, files: { ...c.man.files, "../../../scripts/x": c.man.files["worker.js"] } }));
  assert.throws(() => validate(c.dir), /unsafe/);
  const d = engineDir(FILES);
  writeFileSync(join(d.dir, "manifest.json"), JSON.stringify({ ...d.man, id: "ZZ" }));
  assert.throws(() => validate(d.dir), /id/);
});

// ---- the artifact
const C = "c".repeat(40), K = "e".repeat(40), DEVCFG = "dev/output/v0/workers/default/worker.config.json";
function artifact() {
  const root = tmp();
  put(root, "dev/output/v0/config.json", "{}");
  put(root, DEVCFG, '{"name":"sagebrush-site-dev"}');
  put(root, "prod/output/v0/config.json", "{}");
  put(root, `engine/${ID}/manifest.json`, "{}");
  const transforms = [{ name: "stripDomains", file: DEVCFG, before: "b".repeat(64), after: sha('{"name":"sagebrush-site-dev"}') }];
  writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { cloud: C, core: K, engine: ID, runId: 7, transforms })));
  return root;
}
test("artifact: what the build made verifies", () => {
  assert.equal(verifyArtifact(artifact(), { cloud: C, core: K, runId: 7 }).engine, ID);
});
test("artifact: another commit or run, a tampered, added, missing or executable file, a symlink: refused", () => {
  assert.throws(() => verifyArtifact(artifact(), { cloud: K, core: K, runId: 7 }), /cloud/);
  assert.throws(() => verifyArtifact(artifact(), { cloud: C, core: C, runId: 7 }), /core/);
  assert.throws(() => verifyArtifact(artifact(), { cloud: C, core: K, runId: 8 }), /run/);
  let r = artifact(); writeFileSync(join(r, "prod/output/v0/config.json"), "{ }");
  assert.throws(() => verifyArtifact(r, { cloud: C, core: K, runId: 7 }), /doesn't match/);
  r = artifact(); put(r, "dev/extra.js", "x");
  assert.throws(() => verifyArtifact(r, { cloud: C, core: K, runId: 7 }), /isn't listed/);
  r = artifact(); rmSync(join(r, "prod/output/v0/config.json"));
  assert.throws(() => verifyArtifact(r, { cloud: C, core: K, runId: 7 }), /missing/);
  r = artifact(); chmodSync(join(r, "prod/output/v0/config.json"), 0o755);
  assert.throws(() => verifyArtifact(r, { cloud: C, core: K, runId: 7 }), /executable/);
  r = artifact(); symlinkSync("/etc/hostname", join(r, "dev/link"));
  assert.throws(() => verifyArtifact(r, { cloud: C, core: K, runId: 7 }), /symlink/);
});
test("artifact: a path outside the roots, or a transform that isn't exactly stripDomains, refused", () => {
  const r = tmp(); put(r, "other/x", "x");
  assert.throws(() => makeManifest(r, { cloud: C, core: K, engine: ID, runId: 7 }), /isn't under/);
  const a = artifact(), m = JSON.parse(readFileSync(join(a, "MANIFEST.json"), "utf8"));
  writeFileSync(join(a, "MANIFEST.json"), JSON.stringify({ ...m, transforms: [] }));
  assert.throws(() => verifyArtifact(a, { cloud: C, core: K, runId: 7 }), /transforms/);
  writeFileSync(join(a, "MANIFEST.json"), JSON.stringify({ ...m, transforms: [{ ...m.transforms[0], name: "other" }] }));
  assert.throws(() => verifyArtifact(a, { cloud: C, core: K, runId: 7 }), /transforms/);
});

// ---- the keys Worker in the artifact: keys-dev/ only with MANIFEST's keys "built" and exactly one stripKeysDomains on
// its config, after the site's stripDomains; without it, the validation is exactly as before
const KEYSCFG = "keys-dev/output/v0/workers/default/worker.config.json", KEYSW = '{"name":"sagebrush-keys-dev"}';
const keysT = { name: "stripKeysDomains", file: KEYSCFG, before: "a".repeat(64), after: sha(KEYSW) };
function keysArtifact({ keys = "built", transforms } = {}) {
  const root = tmp();
  put(root, "dev/output/v0/config.json", "{}");
  put(root, DEVCFG, '{"name":"sagebrush-site-dev"}');
  put(root, "prod/output/v0/config.json", "{}");
  put(root, `engine/${ID}/manifest.json`, "{}");
  put(root, "keys-dev/output/v0/config.json", "{}");
  put(root, KEYSCFG, KEYSW);
  const site = { name: "stripDomains", file: DEVCFG, before: "b".repeat(64), after: sha('{"name":"sagebrush-site-dev"}') };
  writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { cloud: C, core: K, engine: ID, runId: 7, keys, transforms: transforms ?? [site, keysT] })));
  return root;
}
const remanifest = (root, patch) => {
  const m = JSON.parse(readFileSync(join(root, "MANIFEST.json"), "utf8"));
  writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(patch(m)));
  return root;
};
const V7 = { cloud: C, core: K, runId: 7 };
test("artifact, keys: without keys-dev/ (keys absent, or a MANIFEST from before the field) verifies exactly as before; with it, the two transforms", () => {
  assert.equal(verifyArtifact(artifact(), V7).keys, "absent");
  // (a MANIFEST without `keys`, as every artifact before the keys Worker: absent)
  assert.equal(verifyArtifact(remanifest(artifact(), ({ keys, ...m }) => m), V7).engine, ID);
  const a = keysArtifact();
  const m = verifyArtifact(a, V7);
  assert.equal(m.keys, "built");
  assert.deepEqual(m.transforms.map((t) => [t.name, t.file]), [["stripDomains", DEVCFG], ["stripKeysDomains", KEYSCFG]]);
  // (a failed keys build: no keys-dev/, the site's transform alone)
  const f = artifact();
  remanifest(f, (x) => ({ ...x, keys: "build failed" }));
  assert.equal(verifyArtifact(f, V7).keys, "build failed");
});
test("artifact, keys: the keys transform missing, twice, on the wrong file, first, or without keys-dev/: refused", () => {
  const ref = (root, re = /transforms/) => assert.throws(() => verifyArtifact(root, V7), re);
  const site = (m) => m.transforms[0];
  // (keys-dev/ with the site's transform alone)
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [site(m)] })));
  // (two keys transforms)
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [site(m), m.transforms[1], m.transforms[1]] })));
  // (on the wrong file: the site's config, or another keys file)
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [site(m), { ...m.transforms[1], file: DEVCFG, after: m.files[DEVCFG].sha256 }] })));
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [site(m), { ...m.transforms[1], file: "keys-dev/output/v0/config.json", after: m.files["keys-dev/output/v0/config.json"].sha256 }] })));
  // (named as the site's, or in the other order, or a hash that isn't the file's)
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [site(m), { ...m.transforms[1], name: "stripDomains" }] })));
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [m.transforms[1], site(m)] })));
  ref(remanifest(keysArtifact(), (m) => ({ ...m, transforms: [site(m), { ...m.transforms[1], after: "0".repeat(64) }] })));
  // (a keys transform with no keys-dev/: the site's artifact never carries one)
  const a = artifact();
  ref(remanifest(a, (m) => ({ ...m, transforms: [...m.transforms, keysT] })));
  // (keys-dev/ that MANIFEST doesn't call built, or "built" with no keys-dev/, or a state that isn't one)
  ref(remanifest(keysArtifact(), (m) => ({ ...m, keys: "absent" })), /keys is absent, but the artifact holds keys-dev/);
  ref(remanifest(keysArtifact(), ({ keys, ...m }) => m), /keys is absent, but the artifact holds keys-dev/);
  ref(remanifest(artifact(), (m) => ({ ...m, keys: "built" })), /keys is built, but the artifact has no keys-dev/);
  ref(remanifest(artifact(), (m) => ({ ...m, keys: "yes" })), /keys is "yes"/);
  assert.throws(() => makeManifest(tmp(), { cloud: C, core: K, engine: ID, runId: 7, keys: "maybe" }), /keys Worker's state/);
  // (a keys-dev file tampered, added or missing is the artifact's, like any other)
  let r = keysArtifact(); writeFileSync(join(r, "keys-dev/output/v0/config.json"), "{ }"); ref(r, /doesn't match/);
  r = keysArtifact(); put(r, "keys-dev/output/v0/extra.js", "x"); ref(r, /isn't listed/);
});
test("make-artifact.mjs: the site's stripDomains, then the keys Worker's stripKeysDomains; keys-dev/ exactly when built", () => {
  const make = (root, keys) => execFileSync(process.execPath, [fileURLToPath(new URL("./make-artifact.mjs", import.meta.url)), root, C, K, ID, "7", keys], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const site = (root) => {
    put(root, "dev/output/v0/config.json", "{}");
    put(root, DEVCFG, JSON.stringify({ name: "sagebrush-site-dev", domains: ["dev.sagebrush.space"] }));
    put(root, `engine/${ID}/manifest.json`, "{}");
    return root;
  };
  const withKeys = (root) => {
    cpSync(new URL("./fixtures/keys-dev-output", import.meta.url).pathname, join(root, "keys-dev/output"), { recursive: true });
    const w = JSON.parse(readFileSync(join(root, KEYSCFG), "utf8"));
    writeFileSync(join(root, KEYSCFG), JSON.stringify({ ...w, domains: [KEYS_DOMAIN] }));
    return root;
  };
  // (no keys Worker in the commit: exactly as before, one transform)
  let r = site(tmp());
  make(r, "absent");
  let m = verifyArtifact(r, V7);
  assert.deepEqual([m.keys, m.transforms.map((t) => t.name)], ["absent", ["stripDomains"]]);
  // (built: both, each recorded; the keys output then passes its own check, domains gone)
  r = withKeys(site(tmp()));
  make(r, "built");
  m = verifyArtifact(r, V7);
  assert.deepEqual([m.keys, m.transforms.map((t) => t.name)], ["built", ["stripDomains", "stripKeysDomains"]]);
  const kw = JSON.parse(readFileSync(join(r, KEYSCFG), "utf8"));
  assert.deepEqual([kw.domains, kw.workersDev, kw.previewUrls], [undefined, false, false]);
  assert.equal(checkKeysOutput(join(r, "keys-dev/output"), keysExpected).name, "sagebrush-keys-dev");
  // (a state that doesn't match keys-dev/, or a keys Worker with another domain: refused, nothing written)
  assert.throws(() => make(withKeys(site(tmp())), "absent"), /keys-dev exists/);
  assert.throws(() => make(site(tmp()), "built"), /keys-dev doesn't exist/);
  r = withKeys(site(tmp()));
  writeFileSync(join(r, KEYSCFG), JSON.stringify({ name: "sagebrush-keys-dev", domains: ["keys.sagebrush.space"] }));
  assert.throws(() => make(r, "built"), /DEV domains/);
  assert.throws(() => readFileSync(join(r, "MANIFEST.json")), /ENOENT/);
});


// ---- the DEV Build Output's control data (a reviewer's AD-I3-1): the real build's control files, then mutations of them
const expected = JSON.parse(readFileSync(new URL("./dev-output.expected.json", import.meta.url), "utf8"));
const FIX = new URL("./fixtures/dev-output", import.meta.url).pathname;
// (a copy of the real-build fixture, with its worker.config.json and config.json changed by w(...) and c(...))
function devOut(w = (x) => x, c = (x) => x) {
  const root = join(tmp(), "output");
  cpSync(FIX, root, { recursive: true });
  const wp = join(root, "v0/workers/default/worker.config.json"), cp = join(root, "v0/config.json");
  writeFileSync(wp, JSON.stringify(w(JSON.parse(readFileSync(wp, "utf8")))));
  writeFileSync(cp, JSON.stringify(c(JSON.parse(readFileSync(cp, "utf8")))));
  return root;
}
const set = (path, value) => (o) => {
  const keys = path.split(".");
  let t = o;
  for (const k of keys.slice(0, -1)) t = t[k];
  if (value === undefined) delete t[keys.at(-1)]; else t[keys.at(-1)] = value;
  return o;
};
const refused = (root, re) => assert.throws(() => checkDevOutput(root, expected), re);

test("output: the real build's DEV control data (domains stripped) passes; expected holds every binding field", () => {
  assert.equal(checkDevOutput(devOut(), expected).name, "sagebrush-site-dev");
  assert.deepEqual(expected.worker.env.SYNC_DOC, { type: "durable-object", worker: "sagebrush-site-dev", exportName: "SyncDoc" });
  assert.deepEqual(expected.worker.env.SYNC_PREAUTH, { type: "rate-limit", namespace: "4101", simple: { limit: 60, period: 60 } });
  assert.deepEqual(expected.worker.env.SYNC_INGRESS_IP, { type: "rate-limit", namespace: "4108", simple: { limit: 1000000, period: 60 } });
  assert.deepEqual(expected.worker.env.SYNC_ACCOUNT_INGRESS, { type: "rate-limit", namespace: "4109", simple: { limit: 3000, period: 60 } });
  assert.deepEqual(expected.worker.exports.SyncDoc, { type: "durable-object", storage: "sqlite" });
});
test("output: the fleet's DEV bindings: its own D1 and audience, its lease secrets declared once the seed is set, nothing of PROD's", () => {
  // (cloud #263/#265/#266: the fleet mounted in the site Worker, DEV's database bound; the lease key id and seed are
  //  declared only once the lease-seed command has set them, since a deploy refuses a declared secret without a value
  //  (run 46485380320): DEV's has run, so both are declared, as placeholders; the PROD names and origin are refused
  //  anywhere in the output by checkDevOutput itself)
  const env = expected.worker.env;
  assert.deepEqual(env.FLEET_DB, { type: "d1", name: "sagebrush-fleet-dev", id: "d98bf41f-98d0-471c-889e-d00e6bd41adf" });
  assert.deepEqual(env.FLEET_AUD, { type: "text", value: "https://dev.sagebrush.space" });
  assert.deepEqual([env.LEASE_KEY_ID, env.LEASE_KEY_SEED], [{ type: "secret" }, { type: "secret" }], "both lease secrets declared, as placeholders");
  refused(devOut(set("env.FLEET_DB.name", "sagebrush-fleet")), /PROD resource sagebrush-fleet|control data differs.*env.FLEET_DB/);
  refused(devOut(set("env.LEASE_KEY_SEED", { type: "text", value: "x" })), /control data differs.*env.LEASE_KEY_SEED|secret/);
});
test("output: the config's DEV Durable Object bindings are exactly the expected file's, each a class dev.ts exports", () => {
  // (a review's r111 D3: a misspelled exportName in web/cloud/site/cloudflare.config.ts would pass CI and only be refused at the
  // deploy's exact comparison; read statically here, from this checkout: the config's dev branch, and dev.ts)
  const web = new URL("../site/", import.meta.url);
  const cfg = readFileSync(new URL("cloudflare.config.ts", web), "utf8");
  const devTs = readFileSync(new URL("src/dev.ts", web), "utf8");
  const names = [...cfg.matchAll(/(\w+): bindings\.durableObject\(\{ worker: "sagebrush-site-dev", exportName: "(\w+)" \}\)/g)].map((m) => `${m[1]}=${m[2]}`).sort();
  const want = Object.entries(expected.worker.env).filter(([, b]) => b.type === "durable-object").map(([k, b]) => `${k}=${b.exportName}`).sort();
  assert.deepEqual(names, want);
  for (const n of want.map((x) => x.split("=")[1])) {
    assert.equal(expected.worker.exports[n]?.type, "durable-object", `exports.${n}`);
    assert.match(devTs, new RegExp(`^export \\{ ${n} \\} from `, "m"), `dev.ts exports ${n}`);
  }
});
test("output: a Durable Object's worker or export, a rate limit's namespace or limit, changed: refused", () => {
  refused(devOut(set("env.SYNC_DOC.worker", "another-worker")), /control data differs.*env.SYNC_DOC/);
  refused(devOut(set("env.SYNC_DOC.exportName", "SyncAccount")), /env.SYNC_DOC/);
  refused(devOut(set("env.SYNC_DOC.worker", "sagebrush-site")), /PROD resource sagebrush-site/);
  refused(devOut(set("env.SYNC_PREAUTH.namespace", "9999")), /env.SYNC_PREAUTH/);
  refused(devOut(set("env.SYNC_PREAUTH.simple.limit", 100000)), /env.SYNC_PREAUTH/);
  refused(devOut(set("env.SYNC_INGRESS_IP.simple.limit", 60)), /env.SYNC_INGRESS_IP/);
  refused(devOut(set("env.SYNC_ACCOUNT_INGRESS.namespace", "9999")), /env.SYNC_ACCOUNT_INGRESS/);
  refused(devOut(set("env.SYNC_ACCOUNT_INGRESS", undefined)), /env.SYNC_ACCOUNT_INGRESS/);
});
test("output: an export deleted, renamed or transferred, or a new one: refused", () => {
  refused(devOut(set("exports.SyncDoc", { type: "durable-object", state: "deleted" })), /exports.SyncDoc/);
  refused(devOut(set("exports.SyncDoc", { type: "durable-object", state: "renamed", from: "SyncDoc", to: "SyncDoc2" })), /exports.SyncDoc/);
  refused(devOut(set("exports.SyncDoc", { type: "durable-object", state: "transferred", from: "SyncDoc", fromScript: "sagebrush-site-dev", to: "x" })), /exports.SyncDoc/);
  refused(devOut(set("exports.Box", { type: "container" })), /exports.Box/);
  refused(devOut(set("exports.SyncDoc", undefined)), /exports.SyncDoc/);
});
test("output: triggers, compatibility date, assets settings or manifest changed: refused", () => {
  refused(devOut(set("triggers", [])), /triggers/);
  refused(devOut(set("compatibilityDate", "2099-01-01")), /compatibilityDate/);
  refused(devOut(set("assets.notFoundHandling", "single-page-application")), /assets.notFoundHandling/);
  refused(devOut(set("manifest.mainModule", "other.js")), /manifest.mainModule/);
});
test("output: the root's account, a container, another Worker, any extra file: refused", () => {
  refused(devOut(undefined, set("accountId", "0".repeat(32))), /config.json isn't the reviewed one/);
  refused(devOut(undefined, set("buildContext.mode", "production")), /config.json isn't the reviewed one/);
  // (a containers dir, made by copying one in: the copy is the dir, under devOut's tmp() root)
  let r = devOut(); cpSync(join(r, "v0/workers"), join(r, "v0/containers"), { recursive: true }); refused(r, /holds .*containers/);
  r = devOut(); cpSync(join(r, "v0/workers/default"), join(r, "v0/workers/other"), { recursive: true }); refused(r, /holds .*other/);
  r = devOut(); writeFileSync(join(r, "v0/extra.json"), "{}"); refused(r, /holds .*extra.json/);
  r = devOut(); writeFileSync(join(r, "v0/workers/default/extra.json"), "{}"); refused(r, /holds .*extra.json/);
});
test("output: domains, routes or any other field; PROD's name; a secret carrying a value: refused", () => {
  for (const f of ["domains", "routes", "route", "customDomains", "workers_dev", "containers"]) refused(devOut(set(f, [])), /never manages domains or routes/);
  refused(devOut(set("name", "sagebrush-site")), /not sagebrush-site-dev/);
  refused(devOut(set("env.SITE_ORIGIN", { type: "text", value: "https://sagebrush.space" })), /PROD origin/);
  refused(devOut(set("env.SHARE_DB.id", "45ab1876-8005-4aeb-a6bb-dce86856eb2f")), /PROD D1/);
  refused(devOut(set("env.SESSION_KEY", { type: "secret", value: "x".repeat(40) })), /secret binding/);
  refused(devOut(set("env.EXTRA", { type: "text", value: "1" })), /env.EXTRA/);
  assert.deepEqual(ALLOWED, ["assets", "compatibilityDate", "env", "exports", "manifest", "name", "triggers"]);
});
// ---- the keys Worker's DEV Build Output: its own reviewed control data, exactly (the real cf build's, domains stripped)
const keysExpected = JSON.parse(readFileSync(new URL("./keys-dev-output.expected.json", import.meta.url), "utf8"));
const KFIX = new URL("./fixtures/keys-dev-output", import.meta.url).pathname;
function keysOut(w = (x) => x) {
  const root = join(tmp(), "output");
  cpSync(KFIX, root, { recursive: true });
  const wp = join(root, "v0/workers/default/worker.config.json");
  writeFileSync(wp, JSON.stringify(w(JSON.parse(readFileSync(wp, "utf8")))));
  return root;
}
test("output, keys: the real build's DEV keys control data passes; assets, domains, another binding, a secret, PROD: refused", () => {
  assert.deepEqual(checkKeysOutput(keysOut(), keysExpected), { name: "sagebrush-keys-dev", bindings: 1 });
  assert.deepEqual(keysExpected.worker.env, { KEYS_ORIGIN: { type: "text", value: "https://keys-dev.sagebrush.space" } });
  const no = (root, re) => assert.throws(() => checkKeysOutput(root, keysExpected), re);
  // (no static assets, ever: the site's would be same-origin with the signer)
  // (an assets dir, made by copying the bundle in: the copy is the dir, under keysOut's tmp() root)
  let r = keysOut(); cpSync(join(r, "v0/workers/default/bundle"), join(r, "v0/workers/default/assets"), { recursive: true }); no(r, /holds .*assets/);
  no(keysOut(set("assets", { notFoundHandling: "404-page" })), /takes only/);
  for (const f of ["domains", "routes", "triggers", "exports"]) no(keysOut(set(f, [])), /takes only/);
  no(keysOut(set("name", "sagebrush-keys")), /not sagebrush-keys-dev/);
  no(keysOut(set("env.KEYS_ORIGIN.value", "https://keys.sagebrush.space")), /PROD keys origin/);
  no(keysOut(set("env.SESSION_KEY", { type: "secret" })), /neither reviewed form/);
  no(keysOut(set("env.SITE", { type: "service", service: "sagebrush-site-dev" })), /neither reviewed form/);
  no(keysOut(set("compatibilityDate", "2099-01-01")), /neither reviewed form/);
  r = keysOut(); cpSync(join(r, "v0/workers/default"), join(r, "v0/workers/other"), { recursive: true }); no(r, /holds .*other/);
  // (an extra entry at v0/, as the site's check refuses: a containers dir, copied in, or another file)
  r = keysOut(); cpSync(join(r, "v0/workers"), join(r, "v0/containers"), { recursive: true }); no(r, /holds .*containers/);
  r = keysOut(); writeFileSync(join(r, "v0/extra.json"), "{}"); no(r, /holds .*extra.json/);
  // (the site's check never takes the keys Worker, nor the keys check the site)
  assert.throws(() => checkDevOutput(keysOut(), expected), /holds|not sagebrush-site-dev/);
  assert.throws(() => checkKeysOutput(devOut(), keysExpected), /holds .*assets/);
});
// (form (b): the service binding SITE, exactly as cf build --mode dev wrote bindings.worker({ worker: "sagebrush-site-dev",
// exportName: "SignerGate" }) for a copy of the keys config with it added)
const SITE_BINDING = { type: "worker", worker: "sagebrush-site-dev", exportName: "SignerGate" };
test("output, keys: the two reviewed forms pass, (a) one text binding and (b) plus SITE to sagebrush-site-dev's SignerGate; nothing else", () => {
  const no = (root, re) => assert.throws(() => checkKeysOutput(root, keysExpected), re);
  // (a) today's
  assert.deepEqual(checkKeysOutput(keysOut(), keysExpected), { name: "sagebrush-keys-dev", bindings: 1 });
  // (b) the expected file's second form is (a) plus exactly SITE
  assert.deepEqual(keysExpected.workerWithSite, { ...keysExpected.worker, env: { ...keysExpected.worker.env, SITE: SITE_BINDING } });
  assert.deepEqual(checkKeysOutput(keysOut(set("env.SITE", { ...SITE_BINDING })), keysExpected), { name: "sagebrush-keys-dev", bindings: 2 });
  // (b) with PROD's site, another entrypoint, the default entrypoint, props, or another Worker: refused
  no(keysOut(set("env.SITE", { ...SITE_BINDING, worker: "sagebrush-site" })), /PROD resource sagebrush-site/);
  no(keysOut(set("env.SITE", { ...SITE_BINDING, exportName: "default" })), /neither reviewed form/);
  no(keysOut(set("env.SITE", { ...SITE_BINDING, exportName: "SyncDoc" })), /neither reviewed form/);
  no(keysOut(set("env.SITE", { type: "worker", worker: "sagebrush-site-dev" })), /neither reviewed form/);
  no(keysOut(set("env.SITE", { ...SITE_BINDING, props: { admin: true } })), /neither reviewed form/);
  no(keysOut(set("env.SITE", { ...SITE_BINDING, worker: "sagebrush-files-dev" })), /neither reviewed form/);
  // (a second service binding, beside SITE or under another name; SITE without the origin)
  no(keysOut((w) => set("env.SITE2", { ...SITE_BINDING })(set("env.SITE", { ...SITE_BINDING })(w))), /neither reviewed form/);
  no(keysOut(set("env.FILES", { type: "worker", worker: "sagebrush-files-dev" })), /neither reviewed form/);
  no(keysOut(set("env.SIGNER", { ...SITE_BINDING })), /neither reviewed form/);
  no(keysOut((w) => set("env.KEYS_ORIGIN", undefined)(set("env.SITE", { ...SITE_BINDING })(w))), /neither reviewed form/);
  // (an expected file missing either form refuses everything rather than accepting less)
  assert.throws(() => checkKeysOutput(keysOut(), { ...keysExpected, workerWithSite: undefined }), /both reviewed forms/);
});
// (workersDev and previewUrls, each false, as cf build --mode dev writes them from web/cloud/keys/cloudflare.config.ts:
// with --prebuilt a missing field is cf's default, which turns the workers.dev name and preview URLs on, so a form
// without either, or with either true, is refused, and the domain strip never touches them)
test("output, keys: workersDev and previewUrls are false in both forms; missing or true, refused; the strip leaves them byte-identical", () => {
  const no = (root, re) => assert.throws(() => checkKeysOutput(root, keysExpected), re);
  assert.deepEqual(KEYS_ALLOWED, ["compatibilityDate", "env", "manifest", "name", "previewUrls", "workersDev"]);
  for (const f of ["worker", "workerWithSite"]) assert.deepEqual([keysExpected[f].workersDev, keysExpected[f].previewUrls], [false, false], f);
  const site = set("env.SITE", { ...SITE_BINDING });
  for (const form of [(w) => w, site]) {
    no(keysOut((w) => set("workersDev", undefined)(form(w))), /neither reviewed form/);
    no(keysOut((w) => set("workersDev", true)(form(w))), /neither reviewed form/);
    no(keysOut((w) => set("previewUrls", undefined)(form(w))), /neither reviewed form/);
    no(keysOut((w) => set("previewUrls", true)(form(w))), /neither reviewed form/);
    no(keysOut((w) => set("previewUrls", undefined)(set("workersDev", undefined)(form(w)))), /neither reviewed form/);
  }
  // (cf build's text at 7895dc23, domains and all: the strip removes exactly the domains entry, byte for byte, and the
  // result is the fixture's)
  const built = '{"name":"sagebrush-keys-dev","compatibilityDate":"2026-10-01","domains":["keys-dev.sagebrush.space"],"workersDev":false,"previewUrls":false,"env":{"KEYS_ORIGIN":{"type":"text","value":"https://keys-dev.sagebrush.space"}},"manifest":{"type":"partial","mainModule":"index.js","modules":{}}}';
  const stripped = stripDomains(built, KEYS_DOMAIN);
  assert.equal(stripped, built.replace('"domains":["keys-dev.sagebrush.space"],', ""));
  assert.ok(stripped.includes('"workersDev":false,"previewUrls":false'));
  assert.equal(stripped, readFileSync(join(KFIX, "v0/workers/default/worker.config.json"), "utf8"));
});
test("output, keys: stripDomains with the keys domain removes exactly that one", () => {
  const w = { name: "sagebrush-keys-dev", domains: [KEYS_DOMAIN] };
  assert.deepEqual(JSON.parse(stripDomains(JSON.stringify(w), KEYS_DOMAIN)), { name: "sagebrush-keys-dev" });
  assert.throws(() => stripDomains(JSON.stringify(w)), /DEV domains/);
  assert.throws(() => stripDomains(JSON.stringify({ ...w, domains: ["keys.sagebrush.space"] }), KEYS_DOMAIN), /DEV domains/);
  assert.throws(() => stripDomains(JSON.stringify({ ...w, domains: [KEYS_DOMAIN, "dev.sagebrush.space"] }), KEYS_DOMAIN), /DEV domains/);
});

test("output: stripDomains removes exactly domains, and only from the DEV domain", () => {
  const w = { name: "sagebrush-site-dev", domains: ["dev.sagebrush.space"], env: { A: { type: "text", value: "1" } } };
  assert.deepEqual(JSON.parse(stripDomains(JSON.stringify(w))), { name: "sagebrush-site-dev", env: { A: { type: "text", value: "1" } } });
  assert.throws(() => stripDomains(JSON.stringify({ ...w, domains: ["sagebrush.space"] })), /DEV domains/);
  assert.throws(() => stripDomains(JSON.stringify({ name: "x" })), /DEV domains/);
});

// ---- the deploy gates (a review's N2: a stop is never a baseline)
const M = "a".repeat(40), B0 = "b".repeat(40), CO = "d".repeat(40);
const MIG = [{ name: "0001_init.sql", sha256: "1".repeat(64) }];
const seed = { cloud: B0, core: CO, n: 63, state: "success", seed: true, creator: "wstein-agents", migrations_applied: MIG };
const green = { green: true };
const go = (o = {}) => decideDeploy({ main: M, n: 70, history: { ok: true }, ci: green, records: [seed], migrations: MIG, drift: [], syncChanged: [], enabled: true, ...o });
test("gates: a new green main over the seed deploys", () => {
  assert.equal(go().action, "deploy");
});
test("gates: ack_version only on a person's dispatch in mode deploy, one exact full version id, never with adopt_run", () => {
  const V = "7c023c7d-3944-499c-95b5-398637d088a3";
  const person = { event: "workflow_dispatch", mode: "deploy" };
  assert.equal(go({ ...person, ackVersion: V }).action, "deploy");
  for (const o of [{ event: "schedule", mode: null }, { event: "schedule", mode: "deploy" }, { event: "workflow_dispatch", mode: "plan-only" }, { event: "workflow_dispatch", mode: "build-only" }]) {
    const r = go({ ...o, ackVersion: V });
    assert.equal(r.action, "stop", JSON.stringify(o));
    assert.match(r.reason, /ack_version is only for a person's dispatch in mode deploy/);
  }
  // (exact only: a prefix, an upper-case id, a pattern, padding or another shape is refused)
  for (const bad of [V.slice(0, 8), V.toUpperCase(), "*", `${V} `, `${V}x`, "7c023c7d39444499c95b5398637d088a3", ""]) {
    const r = go({ ...person, ackVersion: bad });
    assert.equal(r.action, "stop", JSON.stringify(bad));
    assert.match(r.reason, /ack_version isn't a full version id/);
  }
  assert.match(go({ ...person, resume: true, ackVersion: V, adoption: { n: 70, version: V, cloud: M, migrations_applied: [] } }).reason, /ack_version and adopt_run together/);
  assert.equal(go({ ...person, ackVersion: null }).action, "deploy");
});
test("gates: CI not green, or M already handled (deployed or stopped), skips", () => {
  assert.equal(go({ ci: { green: false, reason: "in progress" } }).action, "skip");
  assert.equal(go({ records: [{ ...seed, cloud: M, seed: false }] }).action, "skip");
  assert.equal(go({ records: [{ cloud: M, core: CO, state: "failure", reason: "x" }, seed] }).action, "skip");
});
test("gates: no baseline; a stop is never the baseline", () => {
  assert.match(go({ records: [] }).reason, /no baseline/);
  const stop = { cloud: "e".repeat(40), core: CO, state: "failure", migrations_applied: [] };
  assert.deepEqual(baselineOf([stop, seed]), seed);
  assert.equal(go({ records: [stop, seed] }).action, "deploy");
});
test("gates: a new, changed or removed migration stops", () => {
  assert.match(go({ migrations: [...MIG, { name: "0002_x.sql", sha256: "2".repeat(64) }] }).reason, /D1/);
  assert.match(go({ migrations: [{ ...MIG[0], sha256: "3".repeat(64) }] }).reason, /D1/);
  assert.match(go({ migrations: [] }).reason, /D1/);
});
test("gates: drift in doc.ts, charge.ts, the probe, migrations, config, manifests or the credentialed surface stops", () => {
  for (const f of ["web/cloud/sync/doc.ts", "web/cloud/sync/charge.ts", "web/cloud/sync/dev-probe.ts", "web/cloud/sync/dev-purge-canary.mjs", "web/cloud/sync/dev-delete-probe.ts", "web/cloud/sync/dev-delete-probe.mjs", "web/cloud/hostrelay/dev-session.mjs", "web/cloud/sync/dev-volume-check.mjs", "web/share/migrations/0006.sql", "web/cloud/site/cloudflare.config.ts", "web/cloud/site/package-lock.json", "package-lock.json", "pnpm-lock.yaml", ".github/workflows/cloud-dev.yml", ".github/workflows/cloud-prod.yml", ".github/CODEOWNERS", "web/cloud/deploy/s3.mjs", "web/cloud/deploy/auto-dev.config.json", "web/cloud/auto-dev/plan.mjs"]) {
    assert.equal(go({ drift: [f] }).action, "stop", f);
  }
  assert.equal(go({ drift: ["web/share/server.ts", "README.md", "web/cloud/sync/server.ts", ".github/workflows/ci.yml"] }).action, "deploy");
});
// (the signer: the keys Worker, the SignerGate entrypoint's exports and the session lookup the site and the signer share;
// each changed alone stops the cycle for a person, as a config change does; the site's other files don't)
const SIGNER = ["web/cloud/keys/keys.ts", "web/cloud/keys/cloudflare.config.ts", "web/cloud/keys/src/dev.ts", "web/cloud/site/src/index.ts", "web/cloud/site/src/prod.ts", "web/cloud/site/src/dev.ts", "web/cloud/share/signer.ts", "scripts/test-session-lookup-census.mjs", "scripts/test-signer-gate-census.mjs"];
test("gates: a change to the keys Worker, SignerGate's exports or the share signer alone stops the cycle", () => {
  for (const f of SIGNER) {
    const d = go({ drift: [f] });
    assert.equal(d.action, "stop", f);
    assert.deepEqual(d.drift, [f], f);
  }
  for (const f of ["web/cloud/site/src/linux.ts", "web/cloud/site/src/admin/x.ts", "web/cloud/share/periods.ts", "web/cloud/keysx/a.ts", "web/share/server.ts", "web/cloud/site/src/index.tsx", "web/cloud/share/signer.tsx", "web/cloud/share/signers.ts", "scripts/session-lookup-census.mjs", "scripts/test-signer-gate-census.mjs.bak"]) assert.equal(go({ drift: [f] }).action, "deploy", f);
  // (the share server itself no longer stops: its signer code lives in share/signer.ts, and server.ts keeps only call sites)
  assert.equal(go({ drift: ["web/cloud/share/server.ts"] }).action, "deploy");
});
test("gates: git's own answer, on a real repository: each signer path changed alone is the drift, and stops", () => {
  const repo = tmp();
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  git("init", "-q");
  const others = ["web/cloud/site/src/linux.ts", "web/cloud/share/periods.ts", "README.md"];
  for (const f of [...SIGNER, ...others]) put(repo, f, "0\n");
  git("add", "-A"); git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  const touch = (f) => { git("checkout", "-q", base); writeFileSync(join(repo, f), `${f}\n`); git("commit", "-qam", f); return git("rev-parse", "HEAD"); };
  for (const f of SIGNER) {
    const drift = gitOps(repo).diffNames(base, touch(f), []);
    assert.deepEqual(drift, [f]);
    assert.equal(go({ drift }).action, "stop", f);
  }
  for (const f of others) assert.equal(go({ drift: gitOps(repo).diffNames(base, touch(f), []) }).action, "deploy", f);
});
test("gates: a core sync-protocol change stops for the probe", () => {
  assert.match(go({ syncChanged: ["web/sync-protocol/protocol.ts"] }).reason, /probe/);
  // (documentation only, a Markdown file, doesn't; with code beside it, the stop names only the code)
  assert.equal(go({ syncChanged: ["web/sync-protocol/README.md"] }).action, "deploy");
  assert.equal(go({ syncChanged: ["web/sync-protocol/NOTES.MD", "web/sync-protocol/a/b.md"] }).action, "deploy");
  const mixed = go({ syncChanged: ["web/sync-protocol/README.md", "web/workspace/paths.ts"] });
  assert.equal(mixed.action, "stop");
  assert.match(mixed.reason, /the sync protocol changed web\/workspace\/paths\.ts: /);
  // (not a file name: a missing clone's sentinel still stops; a name only ending in "md" is code)
  assert.equal(go({ syncChanged: ["(core commits missing from the clone)"] }).action, "stop");
  assert.equal(go({ syncChanged: ["web/sync-protocol/cmd"] }).action, "stop");
});
test("gates: the release order: n above the baseline's deploys; below it, or equal for another commit, stops; no n stops", () => {
  assert.equal(go({ n: 64 }).action, "deploy");
  assert.match(go({ n: 63 }).reason, /isn't above DEV's n 63/);
  assert.match(go({ n: 50 }).reason, /a deploy never goes back/);
  const dep = { cloud: "c".repeat(40), core: "c".repeat(40), n: 80, state: "success", creator: "github-actions[bot]", migrations_applied: MIG };
  assert.match(go({ records: [dep, seed], n: 80 }).reason, /isn't above DEV's n 80/);
  assert.equal(go({ records: [dep, seed], n: 81 }).action, "deploy");
  for (const n of [null, 0, -1, 1.5, "70"]) assert.match(go({ n }).reason, /no release n/, String(n));
});
test("gates: a success record by anyone but the workflow (or a seed by its writer) is never the baseline", () => {
  assert.match(go({ records: [{ ...seed, creator: "someone" }] }).reason, /no baseline/);
  const forged = { cloud: "f".repeat(40), core: "f".repeat(40), n: 99, state: "success", creator: "someone", migrations_applied: MIG };
  assert.deepEqual(baselineOf([forged, seed]), seed);
  assert.equal(baselineOf([{ ...forged, seed: true }, seed]), seed, "a seed by another writer");
  assert.equal(baselineOf([{ ...forged, creator: "github-actions[bot]" }, seed]).cloud, "f".repeat(40));
  // (a seed counts only as the oldest record: one written after a workflow record, by the seed's own writer, is ignored)
  const dep = { ...forged, cloud: "c".repeat(40), creator: "github-actions[bot]" };
  const late = { ...seed, cloud: "d".repeat(40) };
  assert.equal(baselineOf([late, dep, seed]).cloud, "c".repeat(40), "a later seed isn't a baseline");
  assert.equal(baselineOf([late, seed]), seed, "nor a second seed");
});
test("gates: master's history not holding the records (a baseline off M's first-parent line, or its n changed) stops", () => {
  assert.match(go({ history: { ok: false, reason: "the baseline bbbbbbbb isn't on aaaaaaaa's first-parent line" } }).reason, /history doesn't hold the records: the baseline/);
  assert.equal(go({ history: undefined }).action, "stop", "no history given is no history held");
});
test("gates: the switch: the schedule deploys only with it on; a person's dispatch whatever it says", () => {
  for (const enabled of [false, undefined, "true"]) assert.match(go({ enabled }).reason, /automatic deploy is off/, String(enabled));
  assert.equal(go({ enabled: false, event: "workflow_dispatch" }).action, "deploy");
});
test("gates: a halt (rollback, failed restore, unknown) newer than the newest success skips every cycle until a person resumes", () => {
  const halt = { cloud: "e".repeat(40), core: CO, state: "failure", halt: true, outcome: "rolled back", run_id: "77" };
  const r = go({ records: [halt, seed] });
  assert.equal(r.action, "skip");
  assert.match(r.reason, /halted since run 77 \(rolled back\)/);
  assert.equal(go({ records: [halt, seed], event: "workflow_dispatch" }).action, "skip", "a dispatch without resume");
  assert.equal(go({ records: [halt, seed], resume: true }).action, "skip", "resume from the schedule isn't a person's");
  assert.match(go({ records: [halt, seed], event: "workflow_dispatch", resume: true }).reason, /resuming after the halt/);
  // (a stop for one commit isn't a halt; a success after the halt ends it)
  assert.equal(go({ records: [{ ...halt, halt: false }, seed] }).action, "deploy");
  assert.equal(go({ records: [{ ...seed, cloud: "f".repeat(40) }, halt, seed] }).action, "deploy");
  // (a halt record that is also for main itself: resume redeploys it)
  assert.equal(go({ records: [{ ...halt, cloud: M }, seed], event: "workflow_dispatch", resume: true }).action, "deploy");
});
test("gates: migrations: a person's dispatch acknowledges exactly the new files; never a changed or removed one", () => {
  const NEW = { name: "web/cloud/share/migrations/0017_x.sql", sha256: "2".repeat(64) };
  const pend = (o) => go({ migrations: [...MIG, NEW], event: "workflow_dispatch", ...o });
  assert.match(pend({ ack: [NEW] }).reason, /1 migration\(s\) acknowledged/);
  assert.equal(pend({ ack: [NEW] }).action, "deploy");
  assert.match(pend({ ack: null }).reason, /no acknowledgment/);
  assert.match(go({ migrations: [...MIG, NEW], ack: [NEW] }).reason, /no acknowledgment/, "the schedule can't acknowledge");
  assert.match(pend({ ack: [] }).reason, /no migrations_applied/);
  assert.match(pend({ ack: [NEW, NEW] }).reason, /twice/);
  assert.match(pend({ ack: [NEW, MIG[0]] }).reason, /isn't exactly the new files/);
  assert.match(pend({ ack: [{ ...NEW, sha256: "3".repeat(64) }] }).reason, /isn't exactly the new files/);
  assert.match(pend({ ack: [{ name: NEW.name }] }).reason, /exactly \{name, sha256\}/);
  assert.match(pend({ ack: "unparseable" }).reason, /no migrations_applied/);
  // (changed or removed: refused whatever the input says)
  assert.match(go({ migrations: [{ ...MIG[0], sha256: "3".repeat(64) }], event: "workflow_dispatch", ack: [{ ...MIG[0], sha256: "3".repeat(64) }] }).reason, /changed or removed migration files can't be acknowledged/);
  assert.match(go({ migrations: [], event: "workflow_dispatch", ack: [] }).reason, /changed or removed/);
});
test("records: a payload never overrides the status, the id or the creator", async () => {
  const gh = { list: async () => ({ items: [{ id: 5, created_at: "t", creator: { login: "github-actions[bot]" }, payload: { state: "success", id: 99, creator: "x", cloud: M } }], complete: true }), get: async () => [{ state: "failure" }] };
  const { records } = await readRecords(gh, "o/r");
  assert.deepEqual([records[0].state, records[0].id, records[0].creator, records[0].cloud], ["failure", 5, "github-actions[bot]", M]);
});

test("ack_drift: a person's dispatch deploys past drift only acknowledging exactly the drifted files; the schedule never", async () => {
  const { driftAckRefusal } = await import("./gates.mjs");
  const D = ["web/cloud/site/cloudflare.config.ts", "web/cloud/deploy/write-secrets.mjs"];
  const drift = [...D, "README.md"];
  const by = (o) => go({ drift, event: "workflow_dispatch", ...o });
  // (the stop lists every drifted file, the machinery's and not README.md, for the person to read and acknowledge)
  const stop = go({ drift });
  assert.equal(stop.action, "stop");
  assert.deepEqual(stop.drift, D);
  assert.doesNotMatch(stop.reason, /ack_drift/, "a stop with no acknowledgment reads as before");
  // (acknowledged exactly, in any order: deploy, saying so)
  for (const ack of [D, [...D].reverse()]) {
    const r = by({ ackDrift: ack });
    assert.equal(r.action, "deploy", JSON.stringify(ack));
    assert.match(r.reason, /with 2 drifted file\(s\) acknowledged/);
  }
  // (the schedule can't acknowledge, and a plain dispatch without the input is the stop)
  assert.equal(go({ drift, ackDrift: D }).action, "stop");
  assert.equal(by({}).action, "stop");
  // (each refusal stops, naming why)
  for (const [ack, re] of [[[], /no ack_drift input/], ["unparseable", /no ack_drift input/], [[D[0]], /isn't exactly the drifted files/], [[...D, "README.md"], /isn't exactly the drifted files/],
    [[...D, "web/x.ts"], /isn't exactly/], [[D[0], D[0], D[1]], /twice/], [[D[0], 7], /isn't a list of file paths/], [[D[0], ""], /isn't a list of file paths/]]) {
    const r = by({ ackDrift: ack });
    assert.equal(r.action, "stop", JSON.stringify(ack));
    assert.match(r.reason, re);
    assert.deepEqual(r.drift, D);
  }
  assert.equal(driftAckRefusal(D, D), null);
  // (drift acknowledged doesn't pass the other gates: a migration still needs its own acknowledgment, and core's sync
  // change its own stop)
  assert.match(by({ ackDrift: D, migrations: [...MIG, { name: "web/share/migrations/9999_x.sql", sha256: "4".repeat(64) }] }).reason, /D1: migration files differ/);
  assert.match(by({ ackDrift: D, syncChanged: ["web/sync-protocol/x.ts"] }).reason, /the sync protocol changed/);
  // (and nothing drifted: an ack_drift input changes nothing)
  assert.equal(go({ event: "workflow_dispatch", ackDrift: D }).action, "deploy");
  assert.doesNotMatch(go({ event: "workflow_dispatch", ackDrift: D }).reason, /drifted/);
});

test("ack_sync: a person's dispatch deploys past core's sync change only acknowledging exactly the changed files, and the deploy then runs the probe; the schedule never", async () => {
  const { syncAckRefusal } = await import("./gates.mjs");
  const S = ["web/sync-protocol/protocol.ts", "web/workspace/paths.ts"];
  const syncChanged = [...S, "web/sync-protocol/README.md"];
  const by = (o) => go({ syncChanged, event: "workflow_dispatch", ...o });
  // (the stop lists every changed sync file but the documentation, for the person to read and acknowledge)
  const stop = go({ syncChanged });
  assert.equal(stop.action, "stop");
  assert.deepEqual(stop.sync, S);
  assert.equal(stop.probe, undefined);
  assert.doesNotMatch(stop.reason, /ack_sync/, "a stop with no acknowledgment reads as before");
  // (acknowledged exactly, in any order: deploy, saying so, with the probe and canary to run after it)
  for (const ack of [S, [...S].reverse()]) {
    const r = by({ ackSync: ack });
    assert.equal(r.action, "deploy", JSON.stringify(ack));
    assert.equal(r.probe, true);
    assert.deepEqual(r.sync, S);
    assert.match(r.reason, /with 2 sync file\(s\) acknowledged: the DEV size probe and purge canary run after it/);
  }
  // (the schedule can't acknowledge, and a plain dispatch without the input is the stop)
  assert.equal(go({ syncChanged, ackSync: S }).action, "stop");
  assert.equal(by({}).action, "stop");
  // (each refusal stops, naming why: the documentation isn't acknowledged, since it isn't in the list)
  for (const [ack, re] of [[[], /no ack_sync input/], ["unparseable", /no ack_sync input/], [[S[0]], /isn't exactly the changed sync files/],
    [[...S, "web/sync-protocol/README.md"], /isn't exactly/], [[S[0], S[0], S[1]], /twice/], [[S[0], 7], /isn't a list of file paths/], [[S[0], ""], /isn't a list of file paths/]]) {
    const r = by({ ackSync: ack });
    assert.equal(r.action, "stop", JSON.stringify(ack));
    assert.match(r.reason, re);
    assert.deepEqual(r.sync, S);
    assert.equal(r.probe, undefined);
  }
  assert.equal(syncAckRefusal(S, S), null);
  // (a sync acknowledgment doesn't pass the other gates: drift still needs ack_drift, a migration migrations_applied)
  assert.match(by({ ackSync: S, drift: ["web/cloud/deploy/gates.mjs"] }).reason, /changed since the baseline/);
  assert.equal(by({ ackSync: S, drift: ["web/cloud/deploy/gates.mjs"], ackDrift: ["web/cloud/deploy/gates.mjs"] }).action, "deploy");
  assert.match(by({ ackSync: S, migrations: [...MIG, { name: "web/share/migrations/9999_x.sql", sha256: "4".repeat(64) }] }).reason, /D1: migration files differ/);
  // (nothing changed, or only documentation: an ack_sync input changes nothing, and no probe runs)
  for (const sc of [[], ["web/sync-protocol/README.md"]]) {
    const r = go({ event: "workflow_dispatch", ackSync: S, syncChanged: sc });
    assert.equal(r.action, "deploy", JSON.stringify(sc));
    assert.equal(r.probe, undefined);
    assert.doesNotMatch(r.reason, /sync file/);
  }
});

// ---- adopting a failed rollback (adopt_run): ONLY the prior-state identity check changes; every gate keeps the real baseline
{
  const RUN = "47541768323", AD = "9".repeat(40), BOT = "github-actions[bot]";
  const V0 = "16fe8a04-3040-4694-bfc4-738e19cad3f5", V1 = "0800eb97-4bd2-4b00-9217-b35d9181a857", MSG = `auto-dev run ${RUN} attempt 1`;
  const attemptRec = { attempt: true, cloud: AD, core: AD, run_id: RUN, run_attempt: "1", message: MSG, prior_version: V0, state: "failure", creator: BOT };
  const failRec = { cloud: AD, core: AD, run_id: RUN, deployed: "true", halt: true, outcome: "rollback failed", reason: "the deploy failed at post-deploy-checks (POST sagebrush-site-dev/deployments: 400)", step: "post-deploy-checks", state: "failure", creator: BOT };
  const later = { cloud: M, core: M, run_id: "47589558842", deployed: "none", halt: false, outcome: "none", reason: "stopped before any deploy, at prior-state", step: "prior-state", state: "failure", creator: BOT };
  const REC = [later, failRec, attemptRec, seed];
  // (plan.mjs adoptionFor's answer: adoptionOf's facts, the run's derived n, the version it deployed, DEV's D1 inventory
  // (the baseline's plus what the run acknowledged; here nothing))
  const facts = (records = REC, run = RUN, inv = MIG) => { const a = adoptionOf(records, run); if (a.reason) return a; const { deployed_version, ...f } = a; return { ...f, n: 66, version: deployed_version ?? V1, version_from: deployed_version ? "record and log" : "log", migrations_applied: inv }; };
  const by = (o = {}) => go({ records: REC, event: "workflow_dispatch", mode: "deploy", resume: true, adoption: facts(o.records ?? REC), ...o });
  test("adopt_run: the run's attempt and failed-rollback records, both the workflow's, name its live deploy; every gate stays the real baseline's", () => {
    assert.deepEqual(adoptionOf(REC, RUN), { run_id: RUN, run_attempt: "1", message: MSG, cloud: AD, core: AD, outcome: "rollback failed", deployed_version: null });
    assert.equal(adoptionOf([later, { ...failRec, deployed_version: V1 }, attemptRec, seed], RUN).deployed_version, V1);
    // (an unknown outcome that names its version, deployed true and halted: adoptable; plan.mjs then proves the version from
    // the run's own log and prior requires it live)
    assert.deepEqual(adoptionOf([later, { ...failRec, outcome: "unknown", deployed_version: V1 }, attemptRec, seed], RUN), { run_id: RUN, run_attempt: "1", message: MSG, cloud: AD, core: AD, outcome: "unknown", deployed_version: V1 });
    const d = by();
    assert.equal(d.action, "deploy", d.reason);
    assert.match(d.reason, new RegExp(`over the baseline bbbbbbbb \\(the seed\\), adopting run ${RUN}'s live deploy \\(${V1}, its rollback failed\\) for the prior-state check, resuming after the halt`));
    assert.equal(by({ records: [later, { ...failRec, outcome: "restore check failed" }, attemptRec, seed] }).action, "deploy");
    // (drift from the real baseline's cloud, never the adopted run's)
    assert.match(by({ drift: ["web/cloud/deploy/gates.mjs"] }).reason, /changed since the baseline bbbbbbbb/);
    // (the order: above the real baseline, and never below the n DEV serves, the adopted run's)
    assert.match(by({ n: 65 }).reason, /release n 65 isn't above the adopted run's n 66 \(99999999\), which DEV serves/);
    assert.match(by({ n: 66 }).reason, /isn't above the adopted run's n 66/);
    assert.equal(by({ n: 66, main: AD }).action, "deploy", "the adopted commit itself, redeployed");
    assert.match(by({ n: 63 }).reason, /isn't above DEV's n 63/);
    // (without adopt_run, nothing changes: the halt holds, and a resume deploys over the seed with no adoption)
    assert.match(go({ records: REC }).reason, /halted since run 47541768323 \(rollback failed\)/);
    assert.doesNotMatch(go({ records: REC, event: "workflow_dispatch", resume: true }).reason, /adopting/);
  });
  test("adopt_run (finding 2): a sync change since the real baseline's core still needs ack_sync, and the deploy runs the probe and canary", () => {
    // (the failed run changed sync code, its probe failed and so did its rollback: the change is still unverified)
    const S = ["web/sync-protocol/protocol.ts"];
    const stop = by({ syncChanged: S });
    assert.equal(stop.action, "stop");
    assert.deepEqual(stop.sync, S);
    assert.match(stop.reason, /the DEV size probe and purge canary are needed/);
    const d = by({ syncChanged: S, ackSync: S });
    assert.deepEqual([d.action, d.probe, d.sync], ["deploy", true, S]);
  });
  test("adopt_run (finding 4): the D1 inventory stays the real baseline's: a removed applied file is gone and stops; a new one needs migrations_applied", () => {
    const gone = by({ migrations: [] });
    assert.equal(gone.action, "stop");
    assert.match(gone.reason, /D1: .*gone: 0001_init\.sql/);
    assert.match(by({ migrations: [], ack: [] }).reason, /changed or removed migration files can't be acknowledged/);
    const NEW = { name: "web/share/migrations/0002_x.sql", sha256: "2".repeat(64) };
    assert.match(by({ migrations: [...MIG, NEW] }).reason, /D1: migration files differ/);
    assert.match(by({ migrations: [...MIG, NEW], ack: [NEW] }).reason, /with 1 migration\(s\) acknowledged as applied/);
  });
  test("adopt_run (final review, finding 1): D1's inventory includes what the adopted run acknowledged: a file of it removed since is gone and stops", () => {
    // (the operator applied 0002 and acknowledged it on run 47541768323's dispatch, whose rollback failed; the newer
    // candidate removed the file: D1 still has it, so it is gone, exactly as the D1 gate answers given that inventory)
    const M2 = { name: "web/share/migrations/0002.sql", sha256: "2".repeat(64) };
    const adoption = facts(REC, RUN, [...MIG, M2]);
    const gone = by({ adoption, migrations: MIG });
    assert.equal(gone.action, "stop");
    assert.match(gone.reason, /^D1: migration files differ from the baseline's \(with run 47541768323's acknowledged files\) \(new or changed: none; gone: web\/share\/migrations\/0002\.sql 2{64}\)/);
    assert.match(by({ adoption, migrations: MIG, ack: [] }).reason, /changed or removed migration files can't be acknowledged \(web\/share\/migrations\/0002\.sql/);
    // (changed since: gone too, and the new content new)
    assert.match(by({ adoption, migrations: [...MIG, { ...M2, sha256: "3".repeat(64) }] }).reason, /new or changed: web\/share\/migrations\/0002\.sql 3{64}; gone: web\/share\/migrations\/0002\.sql 2{64}/);
    // (still there: already applied, no acknowledgment again; a newer file still needs one)
    assert.equal(by({ adoption, migrations: [...MIG, M2] }).action, "deploy");
    const M3 = { name: "web/share/migrations/0003.sql", sha256: "4".repeat(64) };
    assert.match(by({ adoption, migrations: [...MIG, M2, M3] }).reason, /D1: .*new or changed: web\/share\/migrations\/0003\.sql/);
    assert.match(by({ adoption, migrations: [...MIG, M2, M3], ack: [M2, M3] }).reason, /migrations_applied isn't exactly the new files/);
    assert.equal(by({ adoption, migrations: [...MIG, M2, M3], ack: [M3] }).action, "deploy");
    // (an adoption with no D1 inventory: stopped)
    const { migrations_applied, ...bare } = adoption;
    assert.match(by({ adoption: bare }).reason, /no n, version or D1 inventory/);
  });
  test("adopt_run: only a person's dispatch in mode deploy with resume; never the schedule", () => {
    for (const [o, re] of [[{ event: "schedule" }, /event schedule/], [{ event: "schedule", enabled: false }, /event schedule/], [{ mode: "plan-only" }, /mode plan-only/], [{ mode: "build-only" }, /mode build-only/], [{ mode: null }, /mode none/], [{ resume: false }, /resume false/]]) {
      const d = by(o);
      assert.equal(d.action, "stop", JSON.stringify(o));
      assert.match(d.reason, /adopt_run is only for a person's dispatch in mode deploy with resume/);
      assert.match(d.reason, re);
    }
    // (an adoption without its n or version: stopped)
    assert.match(by({ adoption: { ...facts(), version: null } }).reason, /no n, version or D1 inventory/);
    assert.match(by({ adoption: { ...facts(), n: null } }).reason, /no n, version or D1 inventory/);
  });
  test("adopt_run: refused, the cycle stopped with the reason, unless the run is positively the workflow's own failed rollback", () => {
    const someone = "someone";
    for (const [records, re, run] of [
      [[later, failRec, seed], /isn't the newest deploy attempt after the baseline bbbbbbbb \(there is none\)/],
      [[later, attemptRec, seed], /no failure record of the run after its attempt with deployed true and outcome rollback failed or restore check failed, or unknown with its deployed_version \(none\)/],
      // (an unknown outcome is adoptable only WITH its version: run 48350159035's kind, Dec 9, written before recover named it)
      [[later, { ...failRec, outcome: "unknown" }, attemptRec, seed], /no failure record .*\(unknown without version\)/],
      [[later, { ...failRec, outcome: "unknown", deployed_version: "x" }, attemptRec, seed], /no failure record .*\(unknown without version\)/],
      [[later, { ...failRec, outcome: "unknown", deployed: "unknown", deployed_version: V1 }, attemptRec, seed], /no failure record .*\(unknown with version\)/],
      [[later, { ...failRec, outcome: "unknown", halt: false, deployed_version: V1 }, attemptRec, seed], /no failure record/],
      [[later, { ...failRec, creator: someone }, attemptRec, seed], /written by someone, not github-actions\[bot\]/],
      [[later, failRec, { ...attemptRec, creator: someone }, seed], /written by someone/],
      [[{ ...failRec, creator: someone, state: "success" }, attemptRec, seed], /written by someone/],
      [[later, { ...failRec, outcome: "rolled back, restore verified" }, attemptRec, seed], /no failure record .*\(rolled back, restore verified\)/],
      [[later, { ...failRec, outcome: "not ours" }, attemptRec, seed], /no failure record/],
      [[later, { ...failRec, outcome: "unknown", deployed: "unknown" }, attemptRec, seed], /no failure record/],
      [[later, { ...failRec, deployed: "unknown" }, attemptRec, seed], /no failure record/],
      [[later, { ...failRec, halt: false }, attemptRec, seed], /no failure record/],
      [[later, attemptRec, failRec, seed], /no failure record/],
      [[later, { ...failRec, core: M }, attemptRec, seed], /failure record's commits aren't its attempt's/],
      [[later, { ...failRec, deployed_version: "x" }, attemptRec, seed], /deployed_version isn't a version id/],
      [[later, failRec, { ...attemptRec, message: "auto-dev run 1 attempt 1" }, seed], /isn't a finished failure with this run's message/],
      [[later, failRec, { ...attemptRec, run_attempt: "2" }, seed], /isn't a finished failure with this run's message/],
      [[later, failRec, { ...attemptRec, state: "in_progress" }, seed], /isn't a finished failure/],
      // (another deploy attempted after it: only the newest attempt can be what DEV serves)
      [[{ ...attemptRec, run_id: "47600000000", message: "auto-dev run 47600000000 attempt 1" }, later, failRec, attemptRec, seed], /isn't the newest deploy attempt .*that is run 47600000000/],
      // (records older than the baseline are never adopted)
      [[{ ...seed, cloud: "e".repeat(40), seed: false, creator: BOT }, failRec, attemptRec, seed], /there is none/],
      [REC, /isn't a run id/, "47541768323; rm"],
      [REC, /isn't a run id/, "0"],
      [[], /no baseline/],
    ]) {
      const d = go({ records, event: "workflow_dispatch", mode: "deploy", resume: true, adoption: facts(records, run ?? RUN) });
      assert.equal(d.action, "stop", String(re));
      assert.match(d.reason, re);
      assert.match(d.reason, /^adopt_run "/);
    }
  });
  test("adopt_run (finding 5, backlog): a second failed rollback, the adopting run's own, is adopted by its newest run; a run's newest attempt counts", () => {
    // (run 77 left V1 live; run 78, adopting 77, deployed V2 and its rollback failed too: 78 is the newest attempt, its
    // prior V1, and its failure record names V2)
    const V2 = "22222222-2222-4222-8222-222222222222", C78 = "8".repeat(40);
    const at78 = { ...attemptRec, cloud: C78, core: C78, run_id: "78", message: "auto-dev run 78 attempt 1", prior_version: V1 };
    const f78 = { ...failRec, cloud: C78, core: C78, run_id: "78", deployed_version: V2 };
    const rec = [f78, at78, failRec, attemptRec, seed];
    assert.deepEqual([adoptionOf(rec, "78").deployed_version, adoptionOf(rec, "78").cloud], [V2, C78]);
    assert.match(adoptionOf(rec, RUN).reason, /that is run 78/);
    // (attempt 1 failed before its upload, attempt 2 deployed and its rollback failed: the newest attempt, 2)
    const a2 = { ...attemptRec, run_attempt: "2", message: `auto-dev run ${RUN} attempt 2` };
    const early = { ...failRec, deployed: "none", halt: false, outcome: "none" };
    assert.deepEqual([adoptionOf([failRec, a2, early, attemptRec, seed], RUN).run_attempt, adoptionOf([failRec, a2, early, attemptRec, seed], RUN).message], ["2", `auto-dev run ${RUN} attempt 2`]);
    assert.match(adoptionOf([a2, failRec, attemptRec, seed], RUN).reason, /no failure record of the run after its attempt/);
  });
}

// ---- the log scan
test("scan: a secret, its base64 or its URL form, is found; short values never match", () => {
  const ns = needles(["s3cr3t-value-ABC/+=", "short", ""]);
  assert.equal(hits("ok\nnothing here\n", ns), 0);
  assert.equal(hits("token s3cr3t-value-ABC/+= end", ns), 1);
  assert.equal(hits(Buffer.from("s3cr3t-value-ABC/+=").toString("base64"), ns), 1);
  assert.equal(hits(encodeURIComponent("s3cr3t-value-ABC/+="), ns), 1);
  assert.equal(hits("short short", ns), 0);
});

// ---- the record payloads (G-R3-4: a failure says which step, and whether DEV runs M)
test("payload: a failure carries its step, deployed, outcome and halt; success is the next baseline with n and the Worker version", () => {
  const dir = tmp(), dec = join(dir, "decision.json");
  writeFileSync(dec, JSON.stringify({ deploy: { main: M, core: CO, migrations: MIG, versionRoute: true } }));
  const run = (...a) => JSON.parse(execFileSync("node", [new URL("./payload.mjs", import.meta.url).pathname, dec, "77", ...a], { encoding: "utf8" }));
  const out = (o) => { const f = join(dir, `o${Math.random()}.json`); writeFileSync(f, JSON.stringify(o)); return f; };
  // (a gate's stop: no outcome, no halt)
  assert.deepEqual(run("failure", "a gate's stop"), { cloud: M, core: CO, run_id: "77", reason: "a gate's stop", step: "none", deployed: "none", outcome: "none", halt: false });
  // (nothing deployed: no halt; anything else halts)
  assert.equal(run("failure", "x", "cf-deploy", out({ outcome: "nothing deployed", deployed: "false", halt: false })).halt, false);
  for (const o of [{ outcome: "rolled back, restore verified", deployed: "true", halt: true }, { outcome: "rollback failed", deployed: "true", halt: true }, { outcome: "restore check failed", deployed: "true", halt: true }, { outcome: "not ours", deployed: "true", halt: true }, { outcome: "unknown", deployed: "unknown", halt: true }, { outcome: "nothing deployed", deployed: "unknown", halt: false }]) {
    const p = run("failure", "x", "post-deploy-checks", out(o));
    assert.equal(p.halt, true, JSON.stringify(o));
    assert.equal(p.outcome, o.outcome);
  }
  // (an outcome file that can't be read after the deploy began: unknown, halted)
  const u = run("failure", "x", "cf-deploy", join(dir, "missing.json"));
  assert.deepEqual([u.outcome, u.deployed, u.halt], ["unknown", "unknown", true]);
  assert.throws(() => run("failure", "x", "s", out({ outcome: "fine", deployed: "true" })));
  assert.throws(() => run("failure", "x", "s", out({ outcome: "unknown", deployed: "maybe" })));
  // (success: the artifact's n, the Worker version this run deployed, the stamp)
  const art = artifactFor(M, CO, { n: 38, core: CO });
  const V = "0f1e2d3c-4b5a-4968-8776-655443322110";
  const p = run("success", art, out({ deployed: "true", ours: V }));
  assert.deepEqual([p.cloud, p.core, p.n, p.engine, p.worker_version, p.stamp, p.migrations_applied, p.run_id], [M, CO, 38, ID, V, true, MIG, "77"]);
  assert.match(p.manifest_sha256, /^[0-9a-f]{64}$/);
  assert.throws(() => run("success", art, out({ deployed: "unknown", ours: null })), /no Worker version/);
  assert.throws(() => run("success", artifactFor(M, CO), out({ deployed: "true", ours: V })), /RELEASE/);
  assert.equal(p.adopted_run, undefined, "no adopt_run: the record as before");
  // (a failure after cf deploy names the version this run deployed, when recover identified it, for adopt_run)
  assert.equal(run("failure", "x", "post-deploy-checks", out({ outcome: "rollback failed", deployed: "true", halt: true, version: V })).deployed_version, V);
  // (recover's "the prior version is live, but this run's version exists": unknown, deployed true, with its version)
  assert.equal(run("failure", "x", "post-deploy-checks", out({ outcome: "unknown", deployed: "true", halt: true, version: V })).deployed_version, V);
  assert.equal(run("failure", "x", "post-deploy-checks", out({ outcome: "unknown", deployed: "unknown", halt: true, version: V })).deployed_version, undefined);
  assert.equal(run("failure", "x", "post-deploy-checks", out({ outcome: "rollback failed", deployed: "true", halt: true, version: "x" })).deployed_version, undefined);
  // (a deploy with adopt_run notes the run it adopted: an audit note only)
  writeFileSync(dec, JSON.stringify({ deploy: { main: M, core: CO, migrations: MIG, versionRoute: true, adoption: { run_id: "47541768323", version: "0800eb97-4bd2-4b00-9217-b35d9181a857", migrations_applied: MIG } } }));
  const ap = run("success", art, out({ deployed: "true", ours: V }));
  assert.deepEqual([ap.adopted_run, ap.worker_version, ap.migrations_applied, ap.cloud], ["47541768323", V, MIG, M]);
  // (the success record's migrations_applied holds the adopted run's D1 inventory, all of it, or there is no record)
  for (const inv of [[...MIG, { name: "web/share/migrations/0002.sql", sha256: "2".repeat(64) }], undefined]) {
    writeFileSync(dec, JSON.stringify({ deploy: { main: M, core: CO, migrations: MIG, versionRoute: true, adoption: { run_id: "47541768323", version: "0800eb97-4bd2-4b00-9217-b35d9181a857", migrations_applied: inv } } }));
    assert.throws(() => run("success", art, out({ deployed: "true", ours: V })), /doesn't hold the adopted run's D1 inventory/);
  }
});
function artifactFor(cloud, core, release) {
  const root = tmp();
  put(root, DEVCFG, "{}");
  put(root, `engine/${ID}/manifest.json`, "{}");
  if (release) writeFileSync(join(root, "RELEASE.json"), JSON.stringify(release));
  writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { cloud, core, engine: ID, runId: 77, transforms: [{ name: "stripDomains", file: DEVCFG, before: "b".repeat(64), after: sha("{}") }] })));
  return root;
}

// ---- the token pre-live check: DEV answers, PROD refuses, reads only (r3: the Worker token alone, no R2 key)
function tokenWorld(cfStatus) {
  const calls = [];
  const cf = async (path) => { calls.push(["GET", path]); const [, , , , , script, part] = path.split("/"); return cfStatus[`${script}/${part}`] ?? cfStatus[script]; };
  return { calls, args: { cf, account: "a".repeat(32) } };
}
const goodCf = { "sagebrush-site-dev": 200, "sagebrush-site": 403, "sagebrush-files": 403 };
test("token-check: DEV's settings, deployments and secret names readable, PROD denied: passes; only GETs", async () => {
  const w = tokenWorld(goodCf);
  const r = await runChecks(w.args);
  assert.ok(r.every((x) => x.ok), JSON.stringify(r));
  assert.equal(r.length, 5);
  assert.ok(w.calls.every(([m]) => m === "GET"));
  for (const part of ["settings", "deployments", "secrets"]) assert.ok(w.calls.some(([, p]) => p.endsWith(`/sagebrush-site-dev/${part}`)), part);
});
test("token-check: a PROD script that answers 200 (or anything but 401/403) fails; DEV not answering fails", async () => {
  for (const [cf, which] of [
    [{ ...goodCf, "sagebrush-site": 200 }, "sagebrush-site/"],
    [{ ...goodCf, "sagebrush-files": 404 }, "sagebrush-files"],
    [{ ...goodCf, "sagebrush-site-dev/deployments": 403 }, "sagebrush-site-dev/deployments"],
    [{ ...goodCf, "sagebrush-site-dev/secrets": 403 }, "sagebrush-site-dev/secrets"],
  ]) {
    const r = await runChecks(tokenWorld(cf).args);
    const bad = r.filter((x) => !x.ok);
    assert.equal(bad.length, 1, which);
    assert.ok(bad[0].name.includes(which), which);
  }
  assert.equal((await runChecks(tokenWorld({ ...goodCf, "sagebrush-site": 401 }).args)).every((x) => x.ok), true, "401 is denied");
});

// ---- the served release (force-reload cloud PR A census r3 §5, §8 Q-A3: MB1a-k; a reviewer's construction)
import { derive as deriveRelease, registry as releaseRegistry, append as appendRelease, verify as verifyRelease, releaseLine, ANCHOR, ANCHOR_N, FROZEN_SHA256 } from "./release-id.mjs";
import { checkCompat, readFloors, compatGate, artifactRelease } from "./gates.mjs";
{
  const C1 = "1".repeat(40), C2 = "2".repeat(40);
  const reg = JSON.stringify([{ n: 1, core: C1 }, { n: 2, core: C2 }]);
  const BID = 'export const BUILD = "abc";\n';
  // (the release n of a commit: ANCHOR_N plus its first-parent distance from the anchor, on a synthetic master)
  test("release: derive counts master's first-parent line from the anchor; a side branch's commits, a merge's second parent, a shallow clone or an off-line anchor: refused", () => {
    assert.equal(ANCHOR, "e27cb7314b7eb10f225c9402b6be5d572aa5c0b1");
    assert.equal(ANCHOR_N, 64, "the frozen registry ends at n63: the anchor is 64");
    const committed = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "sync", "releases.json"));
    assert.equal(createHash("sha256").update(committed).digest("hex"), FROZEN_SHA256, "web/cloud/sync/releases.json is the frozen registry");
    assert.deepEqual(JSON.parse(committed).at(-1), { n: 63, core: "177d860e9153b515379ae1d466eeb804f10254e6" });
    const d = mkdtempSync(join(tmpdir(), "derive-"));
    try {
      const g = (...a) => execFileSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).trim();
      g("init", "-q", "-b", "master");
      const commit = (m) => { g("commit", "-q", "--allow-empty", "-m", m); return g("rev-parse", "HEAD"); };
      commit("before");
      const A = commit("anchor"), A1 = commit("one"), A2 = commit("two");
      const n = (m, anchor = A) => deriveRelease(d, m, { anchor, anchorN: 64 });
      assert.deepEqual([n(A), n(A1), n(A2)], [64, 65, 66]);
      // (a side branch merged into master: the merge counts once; the side's own commits are on no first-parent line from master)
      g("checkout", "-q", "-b", "side", A1);
      const S1 = commit("side one"), S2 = commit("side two");
      g("checkout", "-q", "master");
      g("merge", "-q", "--no-ff", "-m", "merge side", "side");
      const MG = g("rev-parse", "HEAD");
      assert.equal(n(MG), 67, "a merge commit on master counts once");
      // (a side branch's own commit has its own first-parent line through the anchor: its n says nothing about master,
      // which is why only master's head is ever built for a deploy, and the plan checks the baseline is on M's line)
      assert.equal(n(S2), 67);
      assert.throws(() => n(MG, S1), /isn't on .*first-parent line/, "an anchor on a side branch merged in");
      assert.throws(() => n("0".repeat(40)), /isn't in the clone/);
      assert.throws(() => n("x"), /not a commit/);
      // (the registry a build bundles: the frozen list as committed, then one entry per first-parent commit from the
      // anchor, the merge once and the side branch's commits never; a frozen list that changed is refused)
      const frozen = "[\n" + [1, 2, 3].map((k) => `  {"n": ${k}, "core": "${String(k).repeat(40)}"}`).join(",\n") + "\n]\n";
      const fsha = createHash("sha256").update(frozen).digest("hex");
      const reg = JSON.parse(releaseRegistry(d, MG, frozen, { floor: 0, anchor: A, anchorN: 4, frozenSha: fsha }));
      assert.deepEqual(reg.map((e) => [e.n, e.core]), [[1, "1".repeat(40)], [2, "2".repeat(40)], [3, "3".repeat(40)], [4, A], [5, A1], [6, A2], [7, MG]]);
      assert.ok(releaseRegistry(d, MG, frozen, { floor: 0, anchor: A, anchorN: 4, frozenSha: fsha }).startsWith(frozen.slice(0, -3)), "the frozen entries byte for byte");
      assert.throws(() => releaseRegistry(d, MG, frozen.replace('"n": 3', '"n": 4'), { floor: 0, anchor: A, anchorN: 4, frozenSha: fsha }), /isn't the frozen registry/);
      assert.throws(() => releaseRegistry(d, MG, frozen, { floor: 0, anchor: A, anchorN: 5, frozenSha: fsha }), /isn't n1\.\.n4/);
      // (pruned below the compat floor C: kept from C on, the served n always the last; C above it, or no C, refused)
      const at = (floor) => JSON.parse(releaseRegistry(d, MG, frozen, { floor, anchor: A, anchorN: 4, frozenSha: fsha })).map((e) => e.n);
      assert.deepEqual(at(0), [1, 2, 3, 4, 5, 6, 7]);
      assert.deepEqual(at(1), [1, 2, 3, 4, 5, 6, 7]);
      assert.deepEqual(at(3), [3, 4, 5, 6, 7]);
      assert.deepEqual(at(6), [6, 7]);
      assert.deepEqual(at(7), [7], "C at the served n: only it");
      for (const C of [0, 2, 5, 7]) assert.ok(at(C).includes(7) && at(C).every((k) => k >= C) && at(C).length === 7 - Math.max(C, 1) + 1, `C ${C}: nothing at or above C dropped`);
      assert.throws(() => at(8), /below the compat floor C 8/);
      for (const bad of [undefined, -1, 1.5, "3"]) assert.throws(() => at(bad), /isn't a natural number/, String(bad));
      // (a shallow clone would miscount: refused before counting)
      const sh = d + "-shallow";
      execFileSync("git", ["clone", "-q", "--depth", "2", `file://${d}`, sh]);
      try { assert.throws(() => deriveRelease(sh, MG, { anchor: A, anchorN: 64 }), /shallow/); } finally { rmSync(sh, { recursive: true, force: true }); }
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
  test("release: append needs exactly one BUILD (MB1e, MB1f)", () => {
    assert.throws(() => appendRelease("", 1, C1), /exactly one BUILD/);
    assert.throws(() => appendRelease(BID + BID, 1, C1), /exactly one BUILD/);
  });
  test("release: append refuses a pre-existing RELEASE (MB1g)", () => assert.throws(() => appendRelease(BID + releaseLine(1, C1) + "\n", 2, C2), /already has a RELEASE/));
  test("release: append writes the fixed line, and verify reads exactly it back", () => {
    const t = appendRelease(BID, 2, C2);
    assert.equal(t, BID + 'export const RELEASE = {"n":2,"core":"' + C2 + '"};\n');
    verifyRelease(t, 2, C2);
  });
  test("release: verify refuses a wrong or a duplicated append (MB1h, MB1i)", () => {
    assert.throws(() => verifyRelease(appendRelease(BID, 1, C1), 2, C2), /isn't exactly/);
    assert.throws(() => verifyRelease(appendRelease(BID, 2, C2) + releaseLine(2, C2) + "\n", 2, C2), /exactly one RELEASE/);
  });
  test("release: build-release.sh derives, appends and READS BACK the served release, after web/build.ts and before cf build (MB1j)", () => {
    const sh = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "build-release.sh"), "utf8");
    const at = (re) => { const m = re.exec(sh); return m ? m.index : -1; };
    const sel = at(/release-id\.mjs derive \. "\$SHA"/), web = at(/\nbun web\/build\.ts/), app = at(/release-id\.mjs append /), ver = at(/release-id\.mjs verify /), cf = at(/\ncfbuild web\/cloud\/site --mode dev/);
    assert.ok(sel > 0 && web > sel && app > web && ver > app && cf > ver, JSON.stringify({ sel, web, app, ver, cf }));
    assert.match(sh, /export SB_RELEASE SB_CORE/);
  });
  test("build: core's wasm modules are fetched and held to their pins, the pins this core's own build (core-wasm.mjs --release, failing the build), before core's own build", () => {
    const sh = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "build-release.sh"), "utf8");
    const at = (re) => { const m = re.exec(sh); return m ? m.index : -1; };
    const wasm = at(/\nnode web\/cloud\/deploy\/core-wasm\.mjs \. --release \|\| die /), install = at(/\npnpm install --frozen-lockfile\n/);
    assert.ok(wasm > 0 && install > wasm, JSON.stringify({ wasm, install }));
  });
  // (the compat gate, census r3 §6: n >= C; the served site's floors read with no credential; anything but a 200 with
  // the closed shape is a STOP (MB2))
  test("gates: checkCompat refuses n < C and a release with no n", () => {
    assert.equal(checkCompat({ release: { n: 3 }, floors: { compat: 3 } }).ok, true);
    assert.equal(checkCompat({ release: { n: 2 }, floors: { compat: 3 } }).ok, false);
    assert.equal(checkCompat({ release: { n: 0 }, floors: { compat: 0 } }).ok, false);
  });
  test("gates: readFloors is a STOP on a 404, a non-200, a malformed body or a failed fetch (MB2)", async () => {
    const at = (status, body) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
    const good = { compat: 1, reload: 2, reload_effective: 2, served: 3 };
    assert.deepEqual(await readFloors("https://dev.test", at(200, good)), { ok: true, floors: good });
    for (const f of [at(404, { error: "x" }), at(503, { error: "busy" }), at(200, "not json"), at(200, { ...good, extra: 1 }), at(200, { ...good, compat: -1 }), async () => { throw new Error("down"); }]) {
      assert.equal((await readFloors("https://dev.test", f)).ok, false);
    }
  });
  // (the deploy's compat gate, the coordinator's ruling and the review's T-1: one row per outcome; MB3, MB3-404)
  const at = (status, body) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  const fl = (compat) => ({ compat, reload: 0, reload_effective: 0, served: 1 });
  test("compat gate: n >= C passes, exit 0, and logs C and n (MB3)", async () => {
    const r = await compatGate("https://dev.test", "2", at(200, fl(2)));
    assert.equal(r.code, 0);
    assert.match(r.line, /^compat gate PASS https:\/\/dev\.test: C=2 reload=0 reload_effective=0 served=1 n=2: /);
  });
  test("compat gate: n < C refuses, non-zero (MB3)", async () => {
    const r = await compatGate("https://dev.test", "1", at(200, fl(2)));
    assert.equal(r.code, 1);
    assert.match(r.line, /^compat gate REFUSE https:\/\/dev\.test: C=2 .* n=1: release n 1 is below the compat floor C 2/);
  });
  test("compat gate: a 404 refuses, non-zero, with no exemption (MB3-404)", async () => {
    const r = await compatGate("https://dev.test", "1", at(404, { error: "not found" }));
    assert.equal(r.code, 1);
    assert.match(r.line, /REFUSE .*answered 404/);
  });
  test("compat gate: a non-200 refuses, non-zero", async () => assert.equal((await compatGate("https://dev.test", "1", at(503, { error: "busy" }))).code, 1));
  test("compat gate: a malformed body refuses, non-zero", async () => {
    assert.equal((await compatGate("https://dev.test", "1", at(200, "not json"))).code, 1);
    assert.equal((await compatGate("https://dev.test", "1", at(200, { ...fl(0), extra: 1 }))).code, 1);
  });
  test("compat gate: an unreachable site refuses, non-zero", async () => assert.equal((await compatGate("https://dev.test", "1", async () => { throw new Error("down"); })).code, 1));
  test("compat gate: no n, or no https origin, is usage (64)", async () => {
    for (const [o, n] of [["https://dev.test", "0"], ["https://dev.test", "x"], ["http://dev.test", "1"], [undefined, "1"]]) assert.equal((await compatGate(o, n, at(200, fl(0)))).code, 64);
  });
  test("compat gate: n is the built artifact's (RELEASE.json, in its MANIFEST, its core the MANIFEST's)", () => {
    const d = mkdtempSync(join(tmpdir(), "rel-"));
    const rel = '{"n":3,"core":"' + C1 + '"}\n';
    const put = (r, core) => {
      writeFileSync(join(d, "RELEASE.json"), r);
      writeFileSync(join(d, "MANIFEST.json"), JSON.stringify({ v: 1, core, files: { "RELEASE.json": { size: Buffer.byteLength(rel), sha256: createHash("sha256").update(rel).digest("hex") } } }));
    };
    put(rel, C1);
    assert.deepEqual(artifactRelease(d), { ok: true, release: { n: 3, core: C1 } });
    put(rel, C2);
    assert.match(artifactRelease(d).reason, /isn't the MANIFEST's/);
    put(rel.replace('"n":3', '"n":4'), C1);
    assert.match(artifactRelease(d).reason, /isn't the one the artifact's MANIFEST lists/);
    rmSync(d, { recursive: true, force: true });
    assert.equal(artifactRelease(d).ok, false);
  });
  // (the REAL pipeline, CA-ARTIFACT-1 and the review's A-1..A-3: build-release.sh's own RELEASE.json line, run as written;
  // the real makeManifest, verifyArtifact and artifactRelease, on a whole artifact; MB-artifact-path)
  const releaseLine0 = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "build-release.sh"), "utf8").split("\n").filter((l) => l.includes('> "$OUT/RELEASE.json"'));
  const built = (n, core, manifestCore = core) => {
    const root = mkdtempSync(join(tmpdir(), "art-"));
    assert.equal(releaseLine0.length, 1, "build-release.sh writes RELEASE.json in exactly one line");
    execFileSync("bash", ["-c", releaseLine0[0]], { env: { ...process.env, OUT: root, SB_RELEASE: String(n), SB_CORE: core } });
    for (const [rel, body] of [["dev/output/v0/config.json", "{}"], [DEVCFG, '{"name":"sagebrush-site-dev"}'], ["prod/output/v0/config.json", "{}"], [`engine/${ID}/manifest.json`, "{}"]]) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), body);
    }
    const transforms = [{ name: "stripDomains", file: DEVCFG, before: "b".repeat(64), after: sha('{"name":"sagebrush-site-dev"}') }];
    writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { cloud: C, core: manifestCore, engine: ID, runId: 7, transforms })));
    return root;
  };
  test("compat gate, the real pipeline: build-release's RELEASE.json -> makeManifest -> verifyArtifact -> artifactRelease (MB-artifact-path)", () => {
    const a = built(4, K);
    assert.equal(readFileSync(join(a, "RELEASE.json"), "utf8"), '{"n":4,"core":"' + K + '"}\n');
    assert.equal(verifyArtifact(a, { cloud: C, core: K, runId: 7 }).files["RELEASE.json"].size, Buffer.byteLength('{"n":4,"core":"' + K + '"}\n'));
    assert.deepEqual(artifactRelease(a), { ok: true, release: { n: 4, core: K } });
  });
  test("compat gate, the real pipeline: a tampered n, a missing RELEASE.json, a core not the MANIFEST's: refused", () => {
    let a = built(4, K);
    writeFileSync(join(a, "RELEASE.json"), '{"n":9,"core":"' + K + '"}\n');
    assert.throws(() => verifyArtifact(a, { cloud: C, core: K, runId: 7 }), /RELEASE.json doesn't match/);
    assert.match(artifactRelease(a).reason, /isn't the one the artifact's MANIFEST lists/);
    a = built(4, K);
    rmSync(join(a, "RELEASE.json"));
    assert.throws(() => verifyArtifact(a, { cloud: C, core: K, runId: 7 }), /RELEASE.json is listed but missing/);
    assert.equal(artifactRelease(a).ok, false);
    a = built(4, C1, K);
    assert.match(artifactRelease(a).reason, /isn't the MANIFEST's/);
  });
  test("compat gate: the CLI exits 64 on usage and 1 on an unreadable artifact", () => {
    const cli = fileURLToPath(new URL("./gates.mjs", import.meta.url));
    const run = (...a) => { try { execFileSync(process.execPath, [cli, ...a], { stdio: "pipe" }); return 0; } catch (e) { return e.status; } };
    assert.equal(run("compat", "https://dev.test", "0"), 64);
    assert.equal(run("nope"), 64);
    assert.equal(run("compat", "https://dev.test", "--artifact", "/nonexistent-artifact"), 1);
  });
}

test("rate-limit namespaces: within each mode, every one the site, files and support Workers bind is distinct (they're account-wide)", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const cfg = readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8");
  const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev), prodEnd = cfg.indexOf("\n            }),", envEnd);
  assert.ok(envDev > 0 && envEnd > envDev && prodEnd > envEnd, "the site config's two env branches");
  const byMode = { dev: [], prod: [] };
  for (const m of cfg.matchAll(/namespace: "(\d+)"/g)) {
    if (m.index > envDev && m.index < envEnd) byMode.dev.push(m[1]);
    else if (m.index > envEnd && m.index < prodEnd) byMode.prod.push(m[1]);
    else assert.fail(`the site config binds namespace ${m[1]} outside both env branches`);
  }
  for (const f of ["web/cloud/files/cloudflare.config.ts", "web/cloud/support/cloudflare.config.ts"]) {
    const t = readFileSync(join(root, f), "utf8");
    const both = [...t.matchAll(/namespace: dev \? "(\d+)" : "(\d+)"/g)];
    assert.ok(both.length >= 1 && [...t.matchAll(/namespace:/g)].length === both.length, `${f}: every namespace is a dev/production pair`);
    for (const m of both) { byMode.dev.push(m[1]); byMode.prod.push(m[2]); }
  }
  for (const [mode, list] of Object.entries(byMode)) assert.equal(new Set(list).size, list.length, `the ${mode} namespaces repeat: ${list.join(", ")}`);
  assert.ok(byMode.dev.length > 0 && byMode.prod.length > 0 && !byMode.prod.some((n) => byMode.dev.includes(n)), "no namespace is both a DEV one and a production one");
});

test("REMOTE_ACCOUNTS: the DEV config's list, dev-output.expected.json's and the fixture's are the same, a comma list of distinct ids", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  // (the DEV env branch's binding: production binds a list of its own, in its own branch)
  const cfg = readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8");
  const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev);
  assert.ok(envDev > 0 && envEnd > envDev);
  const bound = [...cfg.matchAll(/REMOTE_ACCOUNTS: bindings\.text\("([^"]*)"\)/g)].filter((m) => m.index > envDev && m.index < envEnd).map((m) => m[1]);
  assert.equal(bound.length, 1);
  const find = (o) => (o && typeof o === "object" ? (o.REMOTE_ACCOUNTS ?? Object.values(o).map(find).find((x) => x !== undefined)) : undefined);
  assert.deepEqual(find(expected), { type: "text", value: bound[0] });
  assert.deepEqual(find(JSON.parse(readFileSync(join(FIX, "v0/workers/default/worker.config.json"), "utf8"))), { type: "text", value: bound[0] });
  const ids = bound[0].split(",").map((x) => x.trim()).filter(Boolean);
  assert.ok(ids.length >= 1 && new Set(ids).size === ids.length && ids.every((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)), bound[0]);
});

test("HOST_RELAY_ACCOUNTS: the DEV config's list, dev-output.expected.json's and the fixture's are the same, and exactly REMOTE_ACCOUNTS'", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const cfg = readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8");
  const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev);
  assert.ok(envDev > 0 && envEnd > envDev);
  const bound = [...cfg.matchAll(/HOST_RELAY_ACCOUNTS: bindings\.text\("([^"]*)"\)/g)].filter((m) => m.index > envDev && m.index < envEnd).map((m) => m[1]);
  assert.equal(bound.length, 1);
  const fixture = JSON.parse(readFileSync(join(FIX, "v0/workers/default/worker.config.json"), "utf8"));
  for (const env of [expected.worker.env, fixture.env]) {
    assert.deepEqual(env.HOST_RELAY_ACCOUNTS, { type: "text", value: bound[0] });
    assert.deepEqual(env.HOST_RELAY_ACCOUNTS, env.REMOTE_ACCOUNTS);
  }
});

test("RELAY_EMAIL_DOMAIN: the DEV config's domain, dev-output.expected.json's and the fixture's are the same, exactly sagemath.com, DEV only", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const cfg = readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8");
  const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev);
  assert.ok(envDev > 0 && envEnd > envDev);
  // (bound once, in the DEV env branch: production has no relay route)
  const all = [...cfg.matchAll(/RELAY_EMAIL_DOMAIN: bindings\.text\("([^"]*)"\)/g)];
  assert.equal(all.length, 1);
  assert.ok(all[0].index > envDev && all[0].index < envEnd);
  assert.equal(all[0][1], "sagemath.com");
  const find = (o) => (o && typeof o === "object" ? (o.RELAY_EMAIL_DOMAIN ?? Object.values(o).map(find).find((x) => x !== undefined)) : undefined);
  assert.deepEqual(find(expected), { type: "text", value: "sagemath.com" });
  assert.deepEqual(find(JSON.parse(readFileSync(join(FIX, "v0/workers/default/worker.config.json"), "utf8"))), { type: "text", value: "sagemath.com" });
});

test("REMOTE_TIERS (CoCalc tiers, gone with CoCalc's sign-in): bound nowhere, in the config, dev-output.expected.json or the fixture", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  assert.ok(!readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8").includes("REMOTE_TIERS"));
  const find = (o) => (o && typeof o === "object" ? (o.REMOTE_TIERS ?? Object.values(o).map(find).find((x) => x !== undefined)) : undefined);
  assert.equal(find(expected), undefined);
  assert.equal(find(JSON.parse(readFileSync(join(FIX, "v0/workers/default/worker.config.json"), "utf8"))), undefined);
});

test("text bindings: every one the config gives DEV is in dev-output.expected.json and the fixture, with its DEV value, and no other", () => {
  // (run 47136286685: the signer origin's SIGNER_ORIGIN was bound in the config but not added here, and the deploy
  // stopped at check-artifact; this test sees such a change in CI, where the fixture alone never did)
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const cfg = readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8");
  const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev);
  assert.ok(envDev > 0 && envEnd > envDev);
  // (each text binding before the production branch: a literal, or dev ? "<DEV's>" : "<PROD's>"; any other argument,
  // filesOrigin("dev") say, is checked by name and type only)
  const dev = new Map();
  for (const m of cfg.matchAll(/\b([A-Z][A-Z0-9_]*): bindings\.text\(([^)]*\)?)\)/g)) {
    if (m.index > envEnd) continue;
    const v = /^"([^"]*)"$/.exec(m[2]) ?? /^dev \? "([^"]*)" : "[^"]*"$/.exec(m[2]);
    assert.ok(!dev.has(m[1]), `${m[1]} is bound twice for DEV`);
    dev.set(m[1], v ? v[1] : undefined);
  }
  assert.ok(dev.has("SIGNER_ORIGIN") && dev.has("FLEET_AUD") && dev.has("FILES_ORIGIN"), [...dev.keys()].join(", "));
  const texts = (env) => new Map(Object.entries(env).filter(([, b]) => b.type === "text").map(([k, b]) => [k, b.value]));
  const fixture = JSON.parse(readFileSync(join(FIX, "v0/workers/default/worker.config.json"), "utf8"));
  for (const [what, got] of [["dev-output.expected.json", texts(expected.worker.env)], ["the fixture", texts(fixture.env)]]) {
    assert.deepEqual([...got.keys()].sort(), [...dev.keys()].sort(), `${what}'s text bindings aren't the config's DEV ones`);
    for (const [k, v] of dev) if (v !== undefined) assert.equal(got.get(k), v, `${what}'s ${k}`);
  }
});

test("gitOps(core).migrations: core's two migration directories at a commit, merged by name; a name in both refused", async () => {
  const { gitOps } = await import("../auto-dev/git.mjs");
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { createHash } = await import("node:crypto");
  const repo = mkdtempSync(join(tmpdir(), "core-migrations-"));
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { encoding: "utf8" }).trim();
  const sha = (t) => createHash("sha256").update(t).digest("hex");
  try {
    git("init", "-q");
    mkdirSync(join(repo, "web/share/migrations"), { recursive: true });
    mkdirSync(join(repo, "web/cloud/share/migrations"), { recursive: true });
    writeFileSync(join(repo, "web/share/migrations/0001_init.sql"), "a;\n");
    writeFileSync(join(repo, "web/share/migrations/0003_c.sql"), "c;\n");
    writeFileSync(join(repo, "web/cloud/share/migrations/0002_b.sql"), "b;\n");
    writeFileSync(join(repo, "web/cloud/share/migrations/0004_d.sql"), "d;\n");
    git("add", "-A"); git("commit", "-q", "-m", "x");
    const c1 = git("rev-parse", "HEAD");
    // (each by its full, directory-qualified path, dev-auto-deploy r3 §5; sorted by that path)
    assert.deepEqual(gitOps(repo).migrations(c1), [
      { name: "web/cloud/share/migrations/0002_b.sql", sha256: sha("b;\n") }, { name: "web/cloud/share/migrations/0004_d.sql", sha256: sha("d;\n") },
      { name: "web/share/migrations/0001_init.sql", sha256: sha("a;\n") }, { name: "web/share/migrations/0003_c.sql", sha256: sha("c;\n") },
    ]);
    writeFileSync(join(repo, "web/cloud/share/migrations/0003_c.sql"), "c;\n");
    git("add", "-A"); git("commit", "-q", "-m", "y");
    assert.throws(() => gitOps(repo).migrations(git("rev-parse", "HEAD")), /migration 0003_c\.sql is in both web\/share\/migrations and web\/cloud\/share\/migrations/);
    // (the fleet database's migrations are tracked too, by full path, with their own numbering: a fleet file named like
    //  a share one is no clash, and a share clash is still refused with the fleet's present)
    rmSync(join(repo, "web/cloud/share/migrations/0003_c.sql"));
    mkdirSync(join(repo, "web/cloud/fleet/migrations"), { recursive: true });
    writeFileSync(join(repo, "web/cloud/fleet/migrations/0001_init.sql"), "f;\n");
    writeFileSync(join(repo, "web/cloud/fleet/migrations/0002_fleet_x.sql"), "g;\n");
    git("add", "-A"); git("commit", "-q", "-m", "f");
    assert.deepEqual(gitOps(repo).migrations(git("rev-parse", "HEAD")), [
      { name: "web/cloud/fleet/migrations/0001_init.sql", sha256: sha("f;\n") }, { name: "web/cloud/fleet/migrations/0002_fleet_x.sql", sha256: sha("g;\n") },
      { name: "web/cloud/share/migrations/0002_b.sql", sha256: sha("b;\n") }, { name: "web/cloud/share/migrations/0004_d.sql", sha256: sha("d;\n") },
      { name: "web/share/migrations/0001_init.sql", sha256: sha("a;\n") }, { name: "web/share/migrations/0003_c.sql", sha256: sha("c;\n") },
    ]);
    writeFileSync(join(repo, "web/cloud/share/migrations/0003_c.sql"), "c;\n");
    git("add", "-A"); git("commit", "-q", "-m", "g");
    assert.throws(() => gitOps(repo).migrations(git("rev-parse", "HEAD")), /migration 0003_c\.sql is in both web\/share\/migrations and web\/cloud\/share\/migrations/);
    // (a commit before web/cloud existed: core's directory alone, as a core.lock older than the move reads)
    rmSync(join(repo, "web/cloud"), { recursive: true, force: true });
    git("add", "-A"); git("commit", "-q", "-m", "z");
    assert.deepEqual(gitOps(repo).migrations(git("rev-parse", "HEAD")).map((m) => m.name), ["web/share/migrations/0001_init.sql", "web/share/migrations/0003_c.sql"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("gitOps.firstParents: a commit and those before it on its first-parent line, newest first, at most max; a merged branch's commits never", async () => {
  const { gitOps } = await import("../auto-dev/git.mjs");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const repo = mkdtempSync(join(tmpdir(), "first-parents-"));
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { encoding: "utf8" }).trim();
  try {
    git("init", "-q", "-b", "master");
    git("commit", "-q", "--allow-empty", "-m", "a"); const a = git("rev-parse", "HEAD");
    git("commit", "-q", "--allow-empty", "-m", "b"); const b = git("rev-parse", "HEAD");
    git("checkout", "-q", "-b", "side");
    git("commit", "-q", "--allow-empty", "-m", "s"); const s = git("rev-parse", "HEAD");
    git("checkout", "-q", "master");
    git("merge", "-q", "--no-ff", "-m", "m", "side"); const m = git("rev-parse", "HEAD");
    const g = gitOps(repo);
    assert.deepEqual(g.firstParents(m, 10), [m, b, a]);
    assert.ok(!g.firstParents(m, 10).includes(s));
    assert.deepEqual(g.firstParents(m, 2), [m, b]);
    // (no commit, or no positive max: none)
    for (const [rev, max] of [["HEAD", 3], [m, 0], [m, -1], [m, 1.5], [m, undefined]]) assert.deepEqual(g.firstParents(rev, max), [], `${rev} ${max}`);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// ---- the release build's core wasm (web/cloud/deploy/core-wasm.mjs --release): a core whose pins are another source's build
// is refused before anything is fetched; one whose pins are its own passes that check.  A tiny core checkout with
// core's pinsState rule (its shape: sourceOf over SOURCE_PATHS at HEAD, against pins.json's source).
test("core-wasm --release: pending pins are refused before any fetch; pins of this source pass the check", async () => {
  const { spawnSync } = await import("node:child_process");
  const here = dirname(new URL(import.meta.url).pathname), script = join(here, "core-wasm.mjs");
  const core = mkdtempSync(join(tmpdir(), "sb-corewasm-"));
  const git = (...a) => spawnSync("git", ["-C", core, ...a], { encoding: "utf8" });
  try {
    git("init", "-q");
    mkdirSync(join(core, "scripts"), { recursive: true });
    mkdirSync(join(core, "wasm"), { recursive: true });
    mkdirSync(join(core, "engine"), { recursive: true });
    writeFileSync(join(core, "engine", "lib.rs"), "fn main() {}\n");
    writeFileSync(join(core, "scripts", "wasm-modules.mjs"), [
      'import { createHash } from "node:crypto";',
      'import { execFileSync } from "node:child_process";',
      'import { readFileSync } from "node:fs";',
      'import { join } from "node:path";',
      'const id = (root, p) => { try { return execFileSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `HEAD:${p}`], { encoding: "utf8" }).trim(); } catch { return "-"; } };',
      'export function pinsState(root) {',
      '  const h = createHash("sha256").update("wasm-source v1\\n");',
      '  for (const p of ["engine"]) h.update(`${p} ${id(root, p)}\\n`);',
      '  return JSON.parse(readFileSync(join(root, "wasm", "pins.json"), "utf8")).source === h.digest("hex") ? "current" : "pending";',
      "}",
      "",
    ].join("\n"));
    const pinsWith = (source) => writeFileSync(join(core, "wasm", "pins.json"), JSON.stringify({ v: 1, source, modules: { "sagebrush-engine.wasm": { sha256: "0".repeat(64), bytes: 1 } } }));
    pinsWith("0".repeat(64));
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "core");
    const run = (...a) => spawnSync(process.execPath, [script, core, ...a], { encoding: "utf8", cwd: core });
    const pending = run("--release");
    assert.equal(pending.status, 1);
    assert.match(pending.stderr, /pins are pending: they record another source's build/);
    assert.doesNotMatch(pending.stderr, /wasm-fetch/, "refused before any fetch");
    // (the pins of this commit's own source: the check passes, and the fetch is reached; this core has no fetch script)
    const own = createHash("sha256").update("wasm-source v1\n").update(`engine ${git("rev-parse", "HEAD:engine").stdout.trim()}\n`).digest("hex");
    pinsWith(own);
    const current = run("--release");
    assert.match(current.stderr, /the pins are this core's own build/);
    assert.match(current.stderr, /wasm-fetch\.mjs failed/);
    // (the release build calls it so: every core-wasm.mjs call in build-release.sh has --release)
    const calls = readFileSync(join(here, "build-release.sh"), "utf8").split("\n").filter((l) => /core-wasm\.mjs/.test(l) && !/^\s*#/.test(l));
    assert.ok(calls.length >= 1 && calls.every((l) => /core-wasm\.mjs \. --release\b/.test(l)), "build-release.sh runs core-wasm.mjs with --release: " + JSON.stringify(calls));
    // (without --release: no pins check)
    pinsWith("0".repeat(64));
    assert.doesNotMatch(run().stderr, /pins are pending/);
  } finally {
    rmSync(core, { recursive: true, force: true });
  }
});

test("files key (token-check.mjs): the check passes only when the files Worker holds the same SYNC_URL_KEY", async () => {
  const { filesKeyChecks } = await import("./token-check.mjs");
  // (a files Worker as web/cloud/sync/server.ts's handleSyncFiles checks a device URL: exp, then HMAC-SHA256 under its
  //  own key of "p\n<key>\n<exp>" (WebCrypto, as the server, not the checker's node:crypto), then the object lookup)
  const hmacHex = async (key, msg) => {
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg))).toString("hex");
  };
  const worker = (key, { checks = true } = {}) => async (u) => {
    const url = new URL(u), m = url.pathname.match(/^\/p\/(s\/[0-9a-f]{32}\/[0-9a-f]{36})$/);
    if (!m) return { status: 404, text: "" };
    if (checks && url.searchParams.get("sig") !== (await hmacHex(key, `p\n${m[1]}\n${url.searchParams.get("exp")}`))) return { status: 403, text: "not a valid link" };
    return { status: 404, text: "not found" };
  };
  const run = (key, get) => filesKeyChecks({ key, get, now: 1_800_000_000_000 });
  assert.deepEqual((await run("k-dev", worker("k-dev"))).map((r) => r.ok), [true, true]);
  assert.deepEqual((await run("k-dev", worker("k-old"))).map((r) => r.ok), [false, true], "a stale key on the files Worker fails the signed URL");
  assert.deepEqual((await run("k-dev", worker("k-dev", { checks: false }))).map((r) => r.ok), [true, false], "a Worker that checks no signature fails the broken one");
  assert.deepEqual((await run("k-dev", async () => ({ status: 403, text: "not a valid link" }))).map((r) => r.ok), [false, true]);
  // (the refusal and the lookup are told apart by their text too: an expired link is a 403 for another reason, and a
  //  404 for a path the Worker doesn't serve isn't the object lookup)
  assert.deepEqual((await run("k-dev", async () => ({ status: 403, text: "this link has expired" }))).map((r) => r.ok), [false, false]);
  assert.deepEqual((await run("k-dev", async () => ({ status: 404, text: "" }))).map((r) => r.ok), [false, false]);
  const res = await run("k-dev", worker("k-dev"));
  assert.ok(res.every((r) => !JSON.stringify(r).includes("k-dev")), "no check result carries the key");
});

// ---- the keys Worker's job (keys-dev.mjs): fail-safe, read-only, reported
test("issue note: open: false comments on the open auto-dev issue, and with none open opens nothing", async () => {
  const { note } = await import("./issue.mjs");
  const world = (items) => {
    const sent = [];
    return { sent, gh: { list: async () => ({ complete: true, items }), send: async (method, path, body) => { sent.push([method, path, body]); return { status: 201, data: { number: 9 } }; } } };
  };
  let w = world([]);
  assert.equal(await note({ gh: w.gh, repo: "o/r", title: "", body: "b", open: false }), null);
  assert.deepEqual(w.sent, []);
  w = world([{ number: 4 }]);
  assert.equal(await note({ gh: w.gh, repo: "o/r", title: "", body: "b", open: false }), "commented #4");
  assert.deepEqual(w.sent, [["POST", "/repos/o/r/issues/4/comments", { body: "b" }]]);
  // (the site's notes, with no open: as before, one is opened)
  w = world([]);
  assert.equal(await note({ gh: w.gh, repo: "o/r", title: "t", body: "b" }), "opened #9");
});
test("keys-dev check: absent, a failed build, the reviewed keys Worker, and one that isn't: each its own report, never a throw", () => {
  const exp = keysExpected;
  assert.deepEqual(checkKeys(artifact(), { ...V7, expected: exp }), { keys: "absent", deploy: "no", ok: true, reason: "keys Worker: not in this commit" });
  const f = remanifest(artifact(), (m) => ({ ...m, keys: "build failed" }));
  assert.deepEqual({ ...checkKeys(f, { ...V7, expected: exp }), reason: "" }, { keys: "build failed", deploy: "no", ok: false, reason: "" });
  // (the artifact's own keys Worker: a real build's output, then MANIFEST over it)
  const real = (w = (x) => x) => {
    const root = tmp();
    put(root, "dev/output/v0/config.json", "{}");
    put(root, DEVCFG, "{}");
    put(root, `engine/${ID}/manifest.json`, "{}");
    cpSync(keysOut(w), join(root, "keys-dev/output"), { recursive: true });
    const t = [{ name: "stripDomains", file: DEVCFG, before: "b".repeat(64), after: sha("{}") }, { name: "stripKeysDomains", file: KEYSCFG, before: "a".repeat(64), after: sha(readFileSync(join(root, KEYSCFG))) }];
    writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { cloud: C, core: K, engine: ID, runId: 7, keys: "built", transforms: t })));
    return root;
  };
  assert.equal(checkKeys(real(), { ...V7, expected: exp }).deploy, "yes");
  const bad = checkKeys(real(set("env.EXTRA", { type: "text", value: "x" })), { ...V7, expected: exp });
  assert.deepEqual([bad.deploy, bad.ok], ["no", false]);
  assert.match(bad.reason, /not the reviewed one, not deployed/);
  const other = checkKeys(real(), { cloud: C, core: K, runId: 8, expected: exp });
  assert.deepEqual([other.deploy, other.ok], ["no", false]);
});
test("keys-dev readback: the live version is the one this run's cf deploy reported; anything else is a keys failure; reads only", async () => {
  const V = "4b51ff35-0000-4000-8000-000000000001", W = "4b51ff35-0000-4000-8000-000000000002";
  const log = `│  Current Version ID: ${V}\n`;
  const calls = [];
  const cf = (live, annotated = null) => ({
    activeVersion: async () => { calls.push("activeVersion"); if (live instanceof Error) throw live; return live; },
    ownedBy: async () => { calls.push("ownedBy"); return annotated; },
    rollbackTo: async () => { calls.push("rollbackTo"); },
  });
  const msg = "auto-dev run 1 attempt 1";
  assert.equal((await keysReadback({ cf: cf(V, V), message: msg, deployLog: log })).ok, true);
  assert.equal((await keysReadback({ cf: cf(V), message: msg, deployLog: log })).ok, true);
  for (const [c, l] of [[cf(W, V), log], [cf(V, W), log], [cf(V, V), "no id here"], [cf(new Error("403")), log]]) {
    const r = await keysReadback({ cf: c, message: msg, deployLog: l });
    assert.equal(r.ok, false);
    assert.match(r.reason, /isn't positively this run's/);
  }
  assert.ok(!calls.includes("rollbackTo"), "the keys Worker is never rolled back");
});
// ---- the payments Worker's job (pay-dev.mjs): the same way
test("pay-dev check: absent, only PROD's, the Worker as cf build makes it, and one that isn't right: each its own report, never a throw", () => {
  const w = { name: "sagebrush-pay-dev", compatibilityDate: "2026-10-01", workersDev: false, previewUrls: false, env: { TILL: { type: "durable-object", worker: "sagebrush-pay-dev", exportName: "Till" }, SHARE_DB: { type: "d1", name: "sagebrush-share-dev", id: "94675861-6f72-4cbc-a419-b28647eb9e9e" }, AUTH_ENV: { type: "text", value: "dev" } }, exports: { Till: { type: "durable-object", storage: "sqlite" } }, triggers: [{ type: "scheduled", schedule: "*/5 * * * *" }], manifest: { type: "partial", mainModule: "index.js", modules: {} } };
  const made = (over, top = { buildContext: { isPreview: false, mode: "dev" } }, more = {}, inner = { pay: "built" }) => {
    const root = artifact();
    if (over) put(root, "pay-prod/output/v0/config.json", "{}");
    if (over) for (const [f, x] of Object.entries({ "config.json": JSON.stringify(top), "workers/default/worker.config.json": JSON.stringify({ ...w, ...over }), "workers/default/bundle/index.js": "x", ...more })) put(root, `pay-dev/output/v0/${f}`, x);
    const m = JSON.parse(readFileSync(join(root, "MANIFEST.json"), "utf8"));
    rmSync(join(root, "MANIFEST.json"));
    writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { ...m, inner })));
    return root;
  };
  assert.equal(PAY_WORKER, "sagebrush-pay-dev");
  assert.deepEqual(checkPay(artifact(), V7), { deploy: "no", ok: true, reason: "payments Worker: not in this commit" });
  assert.deepEqual([checkPay(made({}), V7).deploy, checkPay(made({}), V7).ok], ["yes", true]);
  const no = (root, re, at = V7) => { const r = checkPay(root, at); assert.deepEqual([r.deploy, r.ok], ["no", false], r.reason); assert.match(r.reason, re); };
  no(made(null, undefined, {}, { pay: "failed" }), /its build failed/);
  no(made(null), /doesn't verify: .*pay-prod\/ is missing/);
  no(made({}, undefined, {}, {}), /doesn't verify: .*pay as absent, but pay-prod\/ is there/);
  no(made({}, undefined, {}, { pay: "built", other: "built" }), /inner names "other"/);
  no(made({}), /doesn't verify/, { ...V7, runId: 8 });
  no(made({ name: "sagebrush-pay" }), /another Worker's/);
  no(made({ workersDev: true }), /workers\.dev/);
  no(made({ domains: ["pay.example"] }), /domains/);
  no(made({}, undefined, { "workers/default/assets/index.html": "x" }), /holds more than/);
  no(made({}, { buildContext: { mode: "production" } }), /wasn't built for DEV/);
  no(made({ env: { K: { type: "secret" } } }), /declare the secret K/);
  // (resources of DEV's, by each kind; and PROD's of each, under any binding)
  for (const x of [{ type: "worker", worker: "sagebrush-site-dev", exportName: "Pay" }, { type: "r2", name: "sagebrush-cloud-dev" }, { type: "d1", name: "sagebrush-fleet-dev", id: "d98bf41f-98d0-471c-889e-d00e6bd41adf" }, { type: "rate-limit", namespace: "4115", simple: { limit: 1, period: 60 } }, { type: "text", value: "https://dev.sagebrush.space/x https://keys-dev.sagebrush.space" }, { type: "version-metadata" }])
    assert.equal(checkPay(made({ env: { ...w.env, X: x } }), V7).deploy, "yes", JSON.stringify(x));
  for (const x of [{ type: "worker", worker: "sagebrush-site" }, { type: "worker", worker: "sagebrush-keys" }, { type: "durable-object", worker: "sagebrush-pay", exportName: "Till" }, { type: "r2", name: "sagebrush-cloud" }, { type: "r2", name: "another" }, { type: "d1", name: "sagebrush-fleet", id: "d98bf41f-98d0-471c-889e-d00e6bd41adf" }, { type: "d1", name: "sagebrush-share-dev", id: "45ab1876-8005-4aeb-a6bb-dce86856eb2f" }, { type: "d1", name: "sagebrush-new-dev", id: "00000000-0000-4000-8000-000000000000" }, { type: "rate-limit", namespace: "4205", simple: { limit: 1, period: 60 } }, { type: "kv", name: "sagebrush-x-dev" }, { type: "constructor" }])
    no(made({ env: { X: x } }), /binding X isn't to a resource of DEV's/);
  for (const value of ["https://sagebrush.space/x", "see https://keys.sagebrush.space", "https://files.cocalcusercontent.com", "sagebrush-cloud"]) no(made({ env: { X: { type: "text", value } } }), /something of PROD's/);
  no(made({ tail: [{ service: "sagebrush-keys" }] }), /something of PROD's/);
  no(made({}, "not an object"), /wasn't built for DEV/);
  // (a dot at the end, capitals, no scheme, a field's name; and hosts that aren't PROD's)
  for (const value of ["https://sagebrush.space.", "https://sagebrush.space./x", "see keys.sagebrush.space.", "HTTPS://Keys.Sagebrush.Space", "https://FILES.CocalcUserContent.com/x", "files.cocalcusercontent.com.", "Sagebrush-Cloud", "45AB1876-8005-4aeb-a6bb-dce86856eb2f"]) no(made({ env: { X: { type: "text", value } } }), /something of PROD's/);
  no(made({ env: { "https://sagebrush.space": { type: "text", value: "x" } } }), /something of PROD's/);
  for (const value of ["https://dev.sagebrush.space./x", "https://sagebrush.space.example.com", "https://files.cocalcusercontent.dev"]) assert.equal(checkPay(made({ env: { X: { type: "text", value } } }), V7).deploy, "yes", value);
  // (only fields that are known: at the top, in config.json, in a binding, an export, a trigger)
  for (const x of [{ observability: { enabled: true } }, { unsafe: {} }, { domains: [] }]) no(made(x), /its settings have (?:observability|unsafe|domains), which pay-dev\.mjs doesn't know/);
  no(made({}, { buildContext: { isPreview: false, mode: "dev" }, more: 1 }), /config\.json isn't the one of a DEV build/);
  for (const x of [{ type: "worker", worker: "sagebrush-site-dev", more: 1 }, { type: ["text"], value: "x" }, { type: "text", value: { a: 1 } }]) no(made({ env: { X: x } }), /binding X isn't to a resource of DEV's/);
  no(made({ exports: { Till: { type: "workflow" } } }), /its exports hold something/);
  for (const x of [{ type: "queue", queue: "another" }, { type: "scheduled", schedule: "1 1 * * *", more: 1 }]) no(made({ triggers: [x] }), /its triggers hold something/);
  // (nothing beside the Worker: a file or a folder, at each level)
  for (const f of ["more/x", "workers/more/x", "x.json", "../more/x"]) no(made({}, undefined, { [f]: "x" }), /holds more than/);
});
test("build-inner.sh: both outputs, or neither when a build fails or there is no lockfile; the state reaches MANIFEST", () => {
  const sh = fileURLToPath(new URL("./build-inner.sh", import.meta.url)), bin = tmp();
  put(bin, "npm", "#!/bin/bash\necho npm $* >> calls\n");
  put(bin, "npx", '#!/bin/bash\necho npx $* >> calls\n[ "${FAIL:-}" != "$*" ] || exit 1\nmkdir -p .cloudflare/output/v0 && echo "{\\"built\\":\\"$*\\"}" > .cloudflare/output/v0/config.json\n');
  for (const f of ["npm", "npx"]) chmodSync(join(bin, f), 0o755);
  const go = (FAIL, lock = true) => {
    const d = tmp(), root = artifact(); put(d, "package.json", "{}"); if (lock) put(d, "package-lock.json", "{}");
    const r = spawnSync("bash", [sh, d, join(root, "pay-dev"), join(root, "pay-prod")], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAIL } });
    return { r, root, d, there: ["pay-dev", "pay-prod"].map((x) => existsSync(join(root, x))) };
  };
  const good = go("");
  assert.deepEqual([good.r.status, good.there], [0, [true, true]], good.r.stderr);
  assert.equal(readFileSync(join(good.d, "calls"), "utf8"), "npm ci --silent --ignore-scripts\nnpx cf build --mode dev\nnpx cf build\n");
  assert.deepEqual(["pay-dev", "pay-prod"].map((x) => JSON.parse(readFileSync(join(good.root, x, "output/v0/config.json"), "utf8")).built), ["cf build --mode dev", "cf build"]);
  for (const x of [go("cf build --mode dev"), go("cf build"), go("", false)]) { assert.notEqual(x.r.status, 0); assert.deepEqual(x.there, [false, false]); }
  // (build-release.sh's own lines around it: the site's build goes on, and says which)
  const all = readFileSync(new URL("./build-release.sh", import.meta.url), "utf8"), part = all.slice(all.indexOf('INNER_STATES=""\n'), all.indexOf("mkdir -p \"$OUT/engine\""));
  for (const [FAIL, want] of [["", "pay=built"], ["cf build", "pay=failed"]]) {
    const at = tmp(); put(at, "web/cloud/pay/package-lock.json", "{}"); put(at, "web/cloud/deploy/build-inner.sh", readFileSync(sh, "utf8"));
    const r = spawnSync("bash", ["-c", `set -euo pipefail; OUT=out; INNER=web/cloud/pay:pay-prod\n${part}\necho "$INNER_STATES"; ls out 2>/dev/null || true`], { cwd: at, encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAIL } });
    assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout.split("\n").filter((l) => /^pay/.test(l)).join(), FAIL ? want : `${want},pay-dev,pay-prod`);
  }
});
test("pay-dev readback and report: only this run's own version is a success; a failure is only reported", async () => {
  const V = "4b51ff35-0000-4000-8000-000000000001", W = "4b51ff35-0000-4000-8000-000000000002", deployLog = `│  Current Version ID: ${V}\n`, message = "auto-dev run 1 attempt 1";
  const cf = (live, own) => ({ activeVersion: async () => live, ownedBy: async () => own, rollbackTo: async () => assert.fail("never rolled back") });
  assert.equal((await payReadback({ cf: cf(V, V), message, deployLog })).ok, true);
  for (const c of [cf(W, V), cf(V, W)]) assert.equal((await payReadback({ cf: c, message, deployLog, waitMs: 0 })).ok, false);
  const check = { deploy: "yes", ok: true, reason: "checked" }, rb = { ok: true, reason: "live" };
  assert.deepEqual(payReport({ check: { deploy: "no", ok: true, reason: "not in this commit" }, npm: "skipped", deploy: "skipped" }), { failed: false, lines: ["not in this commit"] });
  assert.deepEqual(payReport({ check, npm: "success", deploy: "success", readback: rb }), { failed: false, lines: ["checked", "live"] });
  for (const s of [{ check: null }, { check: { deploy: "no", ok: false, reason: "x" } }, { check, npm: "failure", deploy: "skipped" }, { check, npm: "success", deploy: "cancelled" }, { check, npm: "success", deploy: "success", readback: null }, { check, npm: "success", deploy: "success", readback: { ok: false, reason: "not ours" } }])
    assert.equal(payReport(s).failed, true, JSON.stringify(s));
  // (without its token: not deployed, said, and no failure; a deploy that failed with one is a failure)
  const none = payReport({ check, npm: "success", deploy: "failure", token: "missing" });
  assert.deepEqual([none.failed, none.missing, /not deployed: .*CF_DEV_PAY_TOKEN/.test(none.lines.at(-1))], [false, true, true]);
  // (the step itself, as the workflow has it, with no token: it stops before cf; then the report)
  const yml = readFileSync(new URL("../../../.github/workflows/cloud-dev.yml", import.meta.url), "utf8"), job = yml.slice(yml.indexOf("\n  pay-dev:\n")), step = job.slice(job.indexOf("- name: deploy the DEV payments Worker"));
  const run = step.slice(step.indexOf("run: |\n") + 7).split(/\n {6}- /)[0], temp = tmp(), pay = join(temp, "pay"), sum = join(temp, "summary.md");
  put(temp, "pay/check.json", JSON.stringify(check));
  const env = { PATH: process.env.PATH, RUNNER_TEMP: temp, GITHUB_WORKSPACE: temp, CLOUDFLARE_API_TOKEN: "", AUTO_DEV_MESSAGE: "m" }, went = spawnSync("bash", ["-e", "-c", run], { encoding: "utf8", env });
  assert.deepEqual([went.status, went.stdout, readdirSync(temp).sort()], [1, "not deployed: the environment dev has no CF_DEV_PAY_TOKEN\n", ["pay"]]);
  const said = spawnSync(process.execPath, [fileURLToPath(new URL("./pay-dev.mjs", import.meta.url)), "report", pay], { encoding: "utf8", env: { PATH: process.env.PATH, PAY_NPM: "success", PAY_DEPLOY: "failure", GITHUB_STEP_SUMMARY: sum } });
  assert.equal(said.status, 0, said.stderr);
  assert.match(readFileSync(sum, "utf8"), /^### The payments Worker \(sagebrush-pay-dev, DEV\): not deployed\n[^]*no CF_DEV_PAY_TOKEN/);
});
test("keys-dev cfApi: the keys Worker's own script path; the site's stays the default; any other name refused", async () => {
  const { cfApi } = await import("./dev-state.mjs");
  const seen = [];
  const fetchImpl = async (u) => { seen.push(new URL(u).pathname); return new Response(JSON.stringify({ success: true, result: { deployments: [{ created_on: "2026-12-01T00:00:00Z", versions: [{ version_id: "4b51ff35-0000-4000-8000-000000000001", percentage: 100 }] }] } }), { status: 200 }); };
  const A = "0".repeat(32);
  await cfApi({ token: "t", account: A, fetchImpl, worker: "sagebrush-keys-dev" }).activeVersion();
  await cfApi({ token: "t", account: A, fetchImpl, worker: "sagebrush-pay-dev" }).activeVersion();
  await cfApi({ token: "t", account: A, fetchImpl }).activeVersion();
  assert.deepEqual(seen, [`/client/v4/accounts/${A}/workers/scripts/sagebrush-keys-dev/deployments`, `/client/v4/accounts/${A}/workers/scripts/sagebrush-pay-dev/deployments`, `/client/v4/accounts/${A}/workers/scripts/sagebrush-site-dev/deployments`]);
  for (const w of ["sagebrush-site", "sagebrush-keys", "sagebrush-pay", "sagebrush-files-dev"]) assert.throws(() => cfApi({ token: "t", account: A, fetchImpl, worker: w }), /not a Worker this deploy reads/);
});
test("keys-dev health: exactly the line; a name that doesn't resolve is 'not attached yet' (expected); anything else fails, bounded", async () => {
  const seen = [];
  const answer = (status, body) => async (u, init) => { seen.push([u, init.redirect]); return new Response(body, { status }); };
  assert.equal((await keysHealth({ fetchImpl: answer(200, "sagebrush-keys ok\n"), pause: 0 })).state, "ok");
  assert.deepEqual(seen[0], [HEALTH_URL, "error"]);
  assert.equal(HEALTH_URL, "https://keys-dev.sagebrush.space/healthz");
  const dns = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("getaddrinfo ENOTFOUND keys-dev.sagebrush.space"), { code: "ENOTFOUND" }) });
  let n = 0;
  const nx = await keysHealth({ fetchImpl: async () => { n++; throw dns; }, pause: 0 });
  assert.equal(nx.state, "not attached");
  assert.match(nx.reason, /^keys domain not attached yet/);
  assert.equal(n, 1, "a name that doesn't resolve isn't retried");
  for (const f of [answer(200, "sagebrush-keys ok"), answer(200, "sagebrush-keys ok\n\n"), answer(404, ""), answer(421, ""), answer(522, "origin"), async () => { throw new Error("The operation was aborted due to timeout"); }]) {
    let k = 0;
    const r = await keysHealth({ fetchImpl: async (...a) => { k++; return f(...a); }, tries: 3, pause: 0 });
    assert.equal(r.state, "failed");
    assert.equal(k, 3, "at most three tries");
  }
});
test("keys-dev report: absent and 'not attached yet' are no failure; any other keys failure is, and only reported", () => {
  const ok = { keys: "built", deploy: "yes", ok: true, reason: "checked" };
  const rb = { ok: true, reason: "keys Worker: live version v, this run's" };
  const healthy = { state: "ok", reason: "healthz ok" };
  assert.deepEqual(keysReport({ check: { keys: "absent", deploy: "no", ok: true, reason: "keys Worker: not in this commit" }, npm: "skipped", deploy: "skipped" }), { failed: false, lines: ["keys Worker: not in this commit"] });
  assert.equal(keysReport({ check: ok, npm: "success", deploy: "success", readback: rb, health: healthy }).failed, false);
  const na = keysReport({ check: ok, npm: "success", deploy: "success", readback: rb, health: { state: "not attached", reason: "keys domain not attached yet (...)" } });
  assert.equal(na.failed, false);
  assert.ok(na.lines.some((l) => l.startsWith("keys domain not attached yet")));
  for (const s of [
    { check: null },
    { check: { keys: "build failed", deploy: "no", ok: false, reason: "build failed" } },
    { check: ok, npm: "failure", deploy: "skipped" },
    { check: ok, npm: "success", deploy: "failure" },
    { check: ok, npm: "success", deploy: "cancelled" },
    { check: ok, npm: "success", deploy: "success", readback: { ok: false, reason: "not ours" }, health: healthy },
    { check: ok, npm: "success", deploy: "success", readback: null, health: healthy },
    { check: ok, npm: "success", deploy: "success", readback: rb, health: { state: "failed", reason: "404" } },
    { check: ok, npm: "success", deploy: "success", readback: rb, health: null },
  ]) assert.equal(keysReport(s).failed, true, JSON.stringify(s));
});

test("the release checks that the hosted site serves every file the service worker precaches, after prepare-site", () => {
  const sh = readFileSync(new URL("./build-release.sh", import.meta.url), "utf8");
  assert.match(sh, /node web\/site-shell\.mjs web\/cloud\/site\/public\/sw\.js web\/cloud\/site\/public \|\| die/);
  assert.ok(sh.indexOf("node web/site-shell.mjs") > sh.indexOf("node web/cloud/prepare-site.mjs"), "the check reads prepare-site's copy");
});
