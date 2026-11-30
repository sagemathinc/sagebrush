// The automatic DEV deploy's offline parts: the S3 signer (AWS's published example), the engine publisher against
// a fake bucket, the artifact's manifest, the DEV Worker-config check, the deploy gates and the log scan.
//   node --test web/cloud/deploy/test-deploy.mjs
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { makeS3, sign } from "./s3.mjs";
import { publishEngine, validate } from "./publish-engine.mjs";
import { makeManifest, verifyArtifact } from "./artifact.mjs";
import { checkDevOutput, stripDomains, ALLOWED } from "./worker-config.mjs";
import { baselineOf, decideDeploy } from "./gates.mjs";
import { readRecords } from "./records.mjs";
import { hits, needles } from "./scan-log.mjs";
import { runChecks } from "./token-check.mjs";
import { planRebaseline, DEPLOY_OUTPUT } from "./rebaseline.mjs";
import { gitOps } from "../auto-dev/bump-plan.mjs";
import { factsFromGit } from "../auto-dev/body.mjs";
import { execFileSync } from "node:child_process";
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
  let r = devOut(); mkdirSync(join(r, "v0/containers")); refused(r, /holds .*containers/);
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
test("output: stripDomains removes exactly domains, and only from the DEV domain", () => {
  const w = { name: "sagebrush-site-dev", domains: ["dev.sagebrush.space"], env: { A: { type: "text", value: "1" } } };
  assert.deepEqual(JSON.parse(stripDomains(JSON.stringify(w))), { name: "sagebrush-site-dev", env: { A: { type: "text", value: "1" } } });
  assert.throws(() => stripDomains(JSON.stringify({ ...w, domains: ["sagebrush.space"] })), /DEV domains/);
  assert.throws(() => stripDomains(JSON.stringify({ name: "x" })), /DEV domains/);
});

// ---- the deploy gates (a review's N2: a stop is never a baseline)
const M = "a".repeat(40), B0 = "b".repeat(40), CO = "d".repeat(40);
const MIG = [{ name: "0001_init.sql", sha256: "1".repeat(64) }];
const seed = { cloud: B0, core: CO, state: "success", seed: true, migrations_applied: MIG };
const green = { green: true };
const go = (o = {}) => decideDeploy({ main: M, ci: green, records: [seed], migrations: MIG, drift: [], syncChanged: [], enabled: true, ...o });
test("gates: a new green main over the seed deploys", () => {
  assert.equal(go().action, "deploy");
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
  for (const f of ["web/cloud/sync/doc.ts", "web/cloud/sync/charge.ts", "web/cloud/sync/dev-probe.ts", "web/cloud/sync/dev-purge-canary.mjs", "web/share/migrations/0006.sql", "web/cloud/site/cloudflare.config.ts", "web/cloud/site/package-lock.json", ".github/workflows/auto-dev.yml", "web/cloud/deploy/s3.mjs", "web/cloud/auto-dev/select.mjs"]) {
    assert.equal(go({ drift: [f] }).action, "stop", f);
  }
  assert.equal(go({ drift: ["web/share/server.ts", "README.md", "core.lock"] }).action, "deploy");
});
test("gates: a core sync-protocol change stops for the probe", () => {
  assert.match(go({ syncChanged: ["web/sync-protocol/protocol.ts"] }).reason, /probe/);
  // (documentation only, a Markdown file, doesn't; with code beside it, the stop names only the code)
  assert.equal(go({ syncChanged: ["web/sync-protocol/README.md"] }).action, "deploy");
  assert.equal(go({ syncChanged: ["web/sync-protocol/NOTES.MD", "web/sync-protocol/a/b.md"] }).action, "deploy");
  const mixed = go({ syncChanged: ["web/sync-protocol/README.md", "web/workspace/paths.ts"] });
  assert.equal(mixed.action, "stop");
  assert.match(mixed.reason, /core changed web\/workspace\/paths\.ts: /);
  // (not a file name: a missing clone's sentinel still stops; a name only ending in "md" is code)
  assert.equal(go({ syncChanged: ["(core commits missing from the clone)"] }).action, "stop");
  assert.equal(go({ syncChanged: ["web/sync-protocol/cmd"] }).action, "stop");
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
  assert.match(by({ ackDrift: D, syncChanged: ["web/sync-protocol/x.ts"] }).reason, /core changed/);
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

// ---- a person's re-baseline after a machinery-only change (rebaseline.mjs)
const T = "c".repeat(40);
const rb = (o = {}) => planRebaseline({ base: { ...seed, engine: "7b88dff446fe93b0f4e6" }, target: T, changed: [".github/workflows/auto-dev.yml", "web/cloud/deploy/gates.mjs", "web/cloud/auto-dev/plan.mjs", "scripts/check-auto-dev-workflow.mjs", "scripts/test-check-auto-dev-workflow.mjs"], coreAtTarget: CO, migrationsAtTarget: MIG, note: "the coordinator: #65 is machinery only", ...o });
const refusedFor = (o, re) => {
  const r = rb(o);
  assert.equal(r.ok, false);
  assert.equal(r.payload, null);
  assert.equal(r.problems.length, 1, JSON.stringify(r.problems));
  assert.match(r.problems[0], re);
};
test("rebaseline: machinery-only drift records a success at the target, with the note, the drift and the baseline's content", () => {
  const r = rb();
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.payload, { seed: true, cloud: T, core: CO, engine: "7b88dff446fe93b0f4e6", migrations_applied: MIG, run_id: "rebaseline", from: B0, drift: rb().payload.drift, next_deploy: [".github/workflows/auto-dev.yml"], note: "the coordinator: #65 is machinery only" });
  // (and the deploy gates take it as the baseline: the next main over it deploys; the target itself was handled)
  const rec = { ...r.payload, state: "success" };
  assert.deepEqual(baselineOf([rec, seed]), rec);
  assert.equal(go({ records: [rec, seed] }).action, "deploy");
  assert.equal(go({ main: T, records: [rec, seed] }).action, "skip");
});
test("rebaseline: the switch (scripts/auto-dev.config.json) is machinery: alone, and as the enabling PR changes it; with web/ beside it, still refused", () => {
  for (const changed of [["scripts/auto-dev.config.json"], [".github/workflows/auto-dev.yml", "web/cloud/auto-dev/test-auto-bump.mjs", "scripts/auto-dev.config.json"]]) {
    const r = rb({ changed });
    assert.deepEqual(r.problems, [], JSON.stringify(changed));
    assert.deepEqual(r.payload.drift, changed);
    // (the switch shapes no deploy's output: only auto-dev.yml is listed as taking effect at the next real deploy)
    assert.deepEqual(r.payload.next_deploy, changed.filter((f) => f === ".github/workflows/auto-dev.yml"));
  }
  refusedFor({ changed: ["scripts/auto-dev.config.json", "web/cloud/site/src/index.ts"] }, /changed outside the auto-dev machinery \(that needs a deploy\): web\/site\/src\/index\.ts$/);
  refusedFor({ changed: [".github/workflows/auto-dev.yml", "scripts/auto-dev.config.json", "web/cloud/sync/doc.ts"] }, /outside the auto-dev machinery \(that needs a deploy\): web\/sync\/doc\.ts$/);
  // (only that exact file: a neighbour named like it is not the switch)
  refusedFor({ changed: ["scripts/auto-dev.config.json.bak"] }, /outside the auto-dev machinery/);
  refusedFor({ changed: ["scripts/x/auto-dev.config.json"] }, /outside the auto-dev machinery/);
});
test("rebaseline: each refusal for its own reason", () => {
  refusedFor({ base: null, coreAtTarget: undefined }, /no success record/);
  refusedFor({ target: "c".repeat(39) }, /isn't a commit/);
  refusedFor({ target: B0 }, /already the baseline/);
  refusedFor({ note: "   ok      " }, /a note of at least 10/);
  refusedFor({ note: undefined }, /a note of at least 10/);
  refusedFor({ coreAtTarget: "e".repeat(40) }, /core\.lock differs/);
  refusedFor({ migrationsAtTarget: [...MIG, { name: "0002_x.sql", sha256: "2".repeat(64) }] }, /migrations differ/);
  refusedFor({ migrationsAtTarget: [{ ...MIG[0], sha256: "3".repeat(64) }] }, /migrations differ/);
  for (const f of ["web/cloud/site/src/app.ts", "web/cloud/sync/doc.ts", "core.lock", "README.md", ".github/workflows/ci.yml", "scripts/check-ci-workflow.mjs", "scripts/deployx/a.mjs", "web/share/migrations/0002_x.sql"]) {
    refusedFor({ changed: [".github/workflows/auto-dev.yml", f] }, /outside the auto-dev machinery/);
  }
  refusedFor({ changed: [] }, /nothing changed/);
  refusedFor({ base: { ...seed } }, /no engine/);
  refusedFor({ base: { ...seed, engine: "" } }, /no engine/);
});
test("rebaseline: the files that shape the next deploy are listed apart (G-RB-2)", () => {
  const changed = [".github/workflows/auto-dev.yml", "web/cloud/deploy/build-release.sh", "web/cloud/deploy/worker-config.mjs", "web/cloud/deploy/dev-output.expected.json", "web/cloud/deploy/fixtures/dev-output/a.json", "web/cloud/deploy/gates.mjs", "web/cloud/deploy/README.md", "web/cloud/auto-dev/plan.mjs", "scripts/check-auto-dev-workflow.mjs"];
  assert.deepEqual(rb({ changed }).payload.next_deploy, changed.slice(0, 5));
  assert.deepEqual(rb({ changed: ["web/cloud/deploy/README.md"] }).payload.next_deploy, []);
  for (const f of ["build-release.sh", "worker-config.mjs", "make-artifact.mjs", "artifact.mjs", "check-artifact.mjs", "payload.mjs", "publish-engine.mjs", "s3.mjs", "write-secrets.mjs", "engine-check.mjs", "smoke-dev.sh", "dev-output.expected.json"]) {
    assert.ok(DEPLOY_OUTPUT.some((re) => re.test(`web/cloud/deploy/${f}`)), f);
  }
});
test("renames list both paths (G-RB-1, AD-RB-1): a move out of web/ is refused; a renamed DRIFT path stops; the overlay sees it", () => {
  const repo = mkdtempSync(join(tmpdir(), "renames-"));
  try {
    const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    mkdirSync(join(repo, "web/cloud/site"), { recursive: true });
    mkdirSync(join(repo, "web/cloud/sync"), { recursive: true });
    mkdirSync(join(repo, "web/cloud/deploy"), { recursive: true });
    writeFileSync(join(repo, "web/cloud/site/cloudflare.config.ts"), "export default { name: 'sagebrush-site-dev', routes: [] };\n".repeat(4));
    writeFileSync(join(repo, "web/cloud/sync/doc.ts"), "export const doc = 1;\n".repeat(8));
    mkdirSync(join(repo, "web/share/migrations"), { recursive: true });
    writeFileSync(join(repo, "web/share/migrations/0001_init.sql"), "create table t (x integer);\n".repeat(4));
    git("add", "-A"); git("commit", "-qm", "base");
    const a = git("rev-parse", "HEAD");
    git("mv", "web/cloud/site/cloudflare.config.ts", "web/cloud/deploy/moved-config.ts");
    git("commit", "-qm", "move"); const b = git("rev-parse", "HEAD");
    git("mv", "web/cloud/sync/doc.ts", "web/cloud/sync/doc2.ts");
    git("commit", "-qm", "rename"); const c = git("rev-parse", "HEAD");
    // (git itself would see renames here: the control)
    assert.equal(git("diff", "--name-only", a, b), "web/cloud/deploy/moved-config.ts");
    const ops = gitOps(repo);
    assert.deepEqual(ops.diffNames(a, b, []).sort(), ["web/cloud/deploy/moved-config.ts", "web/cloud/site/cloudflare.config.ts"]);
    const r = rb({ changed: ops.diffNames(a, b, []) });
    assert.equal(r.ok, false);
    assert.match(r.problems.join(), /outside the auto-dev machinery[^\n]*web\/site\/cloudflare\.config\.ts/);
    assert.deepEqual(ops.diffNames(b, c, []).sort(), ["web/cloud/sync/doc.ts", "web/cloud/sync/doc2.ts"]);
    assert.equal(go({ drift: ops.diffNames(b, c, []) }).action, "stop");
    assert.match(go({ drift: ops.diffNames(b, c, []) }).reason, /web\/sync\/doc\.ts/);
    assert.deepEqual(factsFromGit(repo, a, b).protected, ["web/cloud/site/cloudflare.config.ts"]);
    // (the bump body's migrations list, over the whole tree: a migration moved out of migrations/ is still listed)
    mkdirSync(join(repo, "web/share/old"));
    git("mv", "web/share/migrations/0001_init.sql", "web/share/old/0001_init.sql");
    git("commit", "-qm", "move a migration"); const d = git("rev-parse", "HEAD");
    assert.deepEqual(factsFromGit(repo, c, d).migrations, ["web/share/migrations/0001_init.sql"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("rebaseline CLI: a dry run writes nothing; --write writes the one record; a web/ change or a target off main: refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "rebaseline-"));
  try {
    const repo = join(dir, "repo");
    // (the migrations are core's, at the target's core.lock: a core clone with them, given as CORE_CLONE)
    const coreRepo = join(dir, "core");
    mkdirSync(join(coreRepo, "web/share/migrations"), { recursive: true });
    const cgit = (...a) => execFileSync("git", ["-C", coreRepo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
    cgit("init", "-q");
    writeFileSync(join(coreRepo, "web/share/migrations/0001_init.sql"), "create table t (x);\n");
    cgit("add", "-A"); cgit("commit", "-qm", "core");
    const CORE = cgit("rev-parse", "HEAD");
    mkdirSync(join(repo, "web/cloud/deploy"), { recursive: true });
    const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    writeFileSync(join(repo, "core.lock"), CORE + "\n");
    writeFileSync(join(repo, "web/cloud/deploy/x.mjs"), "1\n");
    mkdirSync(join(repo, "web/cloud/site"), { recursive: true });
    writeFileSync(join(repo, "web/cloud/site/cloudflare.config.ts"), "export default { name: 'sagebrush-site-dev', routes: [] };\n".repeat(4));
    git("add", "-A"); git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(repo, "web/cloud/deploy/x.mjs"), "2\n");
    git("commit", "-qam", "machinery"); const target = git("rev-parse", "HEAD");
    writeFileSync(join(repo, "web/cloud/site/a.ts"), "x\n");
    git("add", "-A"); git("commit", "-qm", "web"); const web = git("rev-parse", "HEAD");
    git("checkout", "-q", "-b", "side", target);
    git("mv", "web/cloud/site/cloudflare.config.ts", "web/cloud/deploy/moved-config.ts");
    git("commit", "-qm", "move"); const moved = git("rev-parse", "HEAD");
    const mig = [{ name: "web/share/migrations/0001_init.sql", sha256: createHash("sha256").update("create table t (x);\n").digest("hex") }];
    // (a fake GitHub: the compare, one success record at base, and the two POSTs, logged)
    const log = join(dir, "posts.jsonl"), fake = join(dir, "fake.mjs");
    writeFileSync(fake, `import { appendFileSync } from "node:fs";
const P = ${JSON.stringify({ seed: true, cloud: base, core: CORE, engine: "e1", migrations_applied: mig })};
const j = (status, data) => new Response(JSON.stringify(data), { status });
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url);
  if (o.method !== "GET") { appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method: o.method, path: u.pathname, body: JSON.parse(o.body) }) + "\\n"); return j(201, { id: 42 }); }
  if (u.pathname.includes("/compare/")) return j(200, { status: u.pathname.includes(process.env.OFF_MAIN ?? "-") ? "diverged" : "ahead" });
  if (u.pathname.endsWith("/deployments")) return j(200, [{ id: 7, created_at: "t", payload: P }]);
  if (u.pathname.endsWith("/deployments/7/statuses")) return j(200, [{ state: "success" }]);
  return j(404, {});
};
`);
    const cli = fileURLToPath(new URL("./rebaseline.mjs", import.meta.url));
    const run = (args, env = {}) => {
      try { return { code: 0, out: execFileSync(process.execPath, ["--import", pathToFileURL(fake).href, cli, ...args], { cwd: repo, encoding: "utf8", stdio: "pipe", env: { ...process.env, REPO: "o/r", GITHUB_TOKEN: "x", CORE_CLONE: coreRepo, ...env } }) }; }
      catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` }; }
    };
    const posts = () => { try { return readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
    // (no core clone, or one without the target's core.lock: refused before anything is decided)
    let r = run([target, "@person: machinery only, #99"], { CORE_CLONE: "" });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /CORE_CLONE must be a clone of public sagebrush with core/);
    r = run([target, "@person: machinery only, #99"], { CORE_CLONE: repo });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /CORE_CLONE must be a clone of public sagebrush with core/);
    r = run([target, "@person: machinery only, #99"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /a dry run/);
    assert.match(r.out, /no changed file shapes the next deploy/);
    assert.equal(posts().length, 0);
    r = run([web, "@person: machinery only, #99"]);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /outside the auto-dev machinery[^\n]*web\/site\/a\.ts/);
    r = run([moved, "@person: machinery only, #99", "--write"]);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /outside the auto-dev machinery[^\n]*web\/site\/cloudflare\.config\.ts/);
    const orphan = git("commit-tree", `${target}^{tree}`, "-m", "unrelated");
    r = run([orphan, "@person: machinery only, #99", "--write"]);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /doesn't descend from the baseline/);
    r = run([target, "@person: machinery only, #99", "--write"], { OFF_MAIN: target });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /isn't on main/);
    assert.equal(posts().length, 0);
    r = run([target, "@person: machinery only, #99", "--write"]);
    assert.equal(r.code, 0, r.out);
    const p = posts();
    assert.deepEqual(p.map((x) => `${x.method} ${x.path}`), ["POST /repos/o/r/deployments", "POST /repos/o/r/deployments/42/statuses"]);
    assert.equal(p[0].body.ref, target);
    assert.equal(p[0].body.environment, "dev-site");
    assert.deepEqual(p[0].body.payload, { seed: true, cloud: target, core: CORE, engine: "e1", migrations_applied: mig, run_id: "rebaseline", from: base, drift: ["web/cloud/deploy/x.mjs"], next_deploy: [], note: "@person: machinery only, #99" });
    assert.equal(p[1].body.state, "success");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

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
import { select as selectRelease, append as appendRelease, verify as verifyRelease, releaseLine } from "./release-id.mjs";
import { checkCompat, readFloors, compatGate, artifactRelease } from "./gates.mjs";
{
  const C1 = "1".repeat(40), C2 = "2".repeat(40);
  const reg = JSON.stringify([{ n: 1, core: C1 }, { n: 2, core: C2 }]);
  const BID = 'export const BUILD = "abc";\n';
  test("release: select: core.lock listed exactly once gives its n", () => assert.equal(selectRelease(reg, C2), 2));
  test("release: select refuses a core missing from the registry (MB1a)", () => assert.throws(() => selectRelease(reg, "3".repeat(40)), /listed 0 times/));
  test("release: select refuses a duplicate pair (MB1b)", () => assert.throws(() => selectRelease(JSON.stringify([{ n: 1, core: C1 }, { n: 2, core: C1 }]), C1), /registered twice|listed 2 times/));
  test("release: select refuses a malformed or wrong-sha registry (MB1c)", () => {
    assert.throws(() => selectRelease("not json", C1), /isn't JSON/);
    assert.throws(() => selectRelease(JSON.stringify([{ n: 1, core: "x" }]), C1), /40 lowercase hex/);
    assert.throws(() => selectRelease(reg, "zz"), /40-hex/);
  });
  test("release: select refuses n 0 (MB1d)", () => assert.throws(() => selectRelease(JSON.stringify([{ n: 0, core: C1 }]), C1), /not 1/));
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
  test("release: build-release.sh selects, appends and READS BACK the served release, after web/build.ts and before cf build (MB1j)", () => {
    const sh = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "build-release.sh"), "utf8");
    const at = (re) => { const m = re.exec(sh); return m ? m.index : -1; };
    const sel = at(/release-id\.mjs" select /), web = at(/\nbun web\/build\.ts/), app = at(/release-id\.mjs" append /), ver = at(/release-id\.mjs" verify /), cf = at(/\ncfbuild web\/site --mode dev/);
    assert.ok(sel > 0 && web > sel && app > web && ver > app && cf > ver, JSON.stringify({ sel, web, app, ver, cf }));
    assert.match(sh, /export SB_RELEASE SB_CORE/);
  });
  test("build: core's wasm modules are fetched and held to their pins, the pins this core's own build (core-wasm.mjs --release, failing the build), before core's own build", () => {
    const sh = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "build-release.sh"), "utf8");
    const at = (re) => { const m = re.exec(sh); return m ? m.index : -1; };
    const wasm = at(/\nnode "\$CLOUD\/scripts\/core-wasm\.mjs" "\$CORE" --release \|\| die /), install = at(/\npnpm install --frozen-lockfile\n/);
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
  for (const f of ["web/cloud/files/cloudflare.config.ts", "web/support/cloudflare.config.ts"]) {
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

test("REMOTE_TIERS: the DEV config's tiers, dev-output.expected.json's and the fixture's are the same, exactly admin", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const bound = [...readFileSync(join(root, "web/cloud/site/cloudflare.config.ts"), "utf8").matchAll(/REMOTE_TIERS: bindings\.text\("([^"]*)"\)/g)].map((m) => m[1]);
  assert.deepEqual(bound, ["admin"]);
  const find = (o) => (o && typeof o === "object" ? (o.REMOTE_TIERS ?? Object.values(o).map(find).find((x) => x !== undefined)) : undefined);
  assert.deepEqual(find(expected), { type: "text", value: "admin" });
  assert.deepEqual(find(JSON.parse(readFileSync(join(FIX, "v0/workers/default/worker.config.json"), "utf8"))), { type: "text", value: "admin" });
});

test("gitOps(core).migrations: core's two migration directories at a commit, merged by name; a name in both refused", async () => {
  const { gitOps } = await import("../auto-dev/bump-plan.mjs");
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
    // (a commit before web/cloud existed: core's directory alone, as a core.lock older than the move reads)
    rmSync(join(repo, "web/cloud"), { recursive: true, force: true });
    git("add", "-A"); git("commit", "-q", "-m", "z");
    assert.deepEqual(gitOps(repo).migrations(git("rev-parse", "HEAD")).map((m) => m.name), ["web/share/migrations/0001_init.sql", "web/share/migrations/0003_c.sql"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// ---- the release build's core wasm (scripts/core-wasm.mjs --release): a core whose pins are another source's build
// is refused before anything is fetched; one whose pins are its own passes that check.  A tiny core checkout with
// core's pinsState rule (its shape: sourceOf over SOURCE_PATHS at HEAD, against pins.json's source).
test("core-wasm --release: pending pins are refused before any fetch; pins of this source pass the check", async () => {
  const { spawnSync } = await import("node:child_process");
  const here = dirname(new URL(import.meta.url).pathname), script = join(here, "..", "core-wasm.mjs");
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
    assert.ok(calls.length >= 1 && calls.every((l) => /core-wasm\.mjs"? "\$CORE" --release\b/.test(l)), "build-release.sh runs core-wasm.mjs with --release: " + JSON.stringify(calls));
    // (without --release, as with-core.sh calls it: no pins check, as before)
    pinsWith("0".repeat(64));
    assert.doesNotMatch(run().stderr, /pins are pending/);
  } finally {
    rmSync(core, { recursive: true, force: true });
  }
});
