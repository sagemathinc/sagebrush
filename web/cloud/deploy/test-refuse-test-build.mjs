// ci: web-sync.11 order=44
// A test build is never deployed (refuse-test-build.mjs): a site whose version.json says testHooks anything but false
// (web/build.ts writes true only with SAGEBRUSH_TEST_HOOKS=1) is refused, and so is one without a version.json; one
// from before the field, or with testHooks false, passes.  Then check-artifact.mjs, the DEV and PROD deploy jobs' first
// look at the artifact, on an artifact made from the real build's DEV Build Output: it refuses a test build's assets
// in DEV's output or in PROD's.  (build-release.sh and cocalc-entry.sh call the same command: test-cocalc-entry.mjs
// runs the entry's deploy against a test build.)
//   node web/cloud/deploy/test-refuse-test-build.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { refuseTestBuild } from "./refuse-test-build.mjs";
import { makeManifest } from "./artifact.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TMP_ROOT = mkdtempSync(join(tmpdir(), "sd-refuse-test-build-"));
const dropTmp = () => rmSync(TMP_ROOT, { recursive: true, force: true });
after(dropTmp);
process.on("exit", dropTmp);
const tmp = () => mkdtempSync(join(TMP_ROOT, "t-"));
// (`root`: one of tmp()'s; its path named from TMP_ROOT, so the temp-dir census (scripts/temp-dirs.mjs) sees where it is)
const put = (root, rel, data) => { mkdirSync(join(TMP_ROOT, basename(root), dirname(rel)), { recursive: true }); writeFileSync(join(root, rel), data); };
const site = (version) => { const d = tmp(); if (version !== undefined) put(d, "version.json", typeof version === "string" ? version : JSON.stringify(version)); return d; };
const BUILT = { core: "e".repeat(40), built: "2026-12-21T00:00:00.000Z", engine: "0123456789abcdef0123", latex: true, latexMode: "shipped" };

test("a build's site passes: testHooks false, or no testHooks (a build from before the field)", () => {
  assert.equal(refuseTestBuild(site({ ...BUILT, testHooks: false })).testHooks, false);
  assert.equal(refuseTestBuild(site(BUILT)).core, BUILT.core);
});

test("a test build is refused: testHooks true, or anything else but false", () => {
  assert.throws(() => refuseTestBuild(site({ ...BUILT, testHooks: true })), /testHooks true: a test build \(SAGEBRUSH_TEST_HOOKS=1\).*never deployed/);
  for (const v of ["true", 1, "1", null, {}]) assert.throws(() => refuseTestBuild(site({ ...BUILT, testHooks: v })), /a test build/, JSON.stringify(v));
});

test("a site that isn't a build's is refused: no version.json, not JSON, not an object", () => {
  assert.throws(() => refuseTestBuild(site()), /version\.json isn't there/);
  assert.throws(() => refuseTestBuild(site("{not json")), /isn't JSON/);
  assert.throws(() => refuseTestBuild(site("[1]")), /isn't an object/);
  assert.throws(() => refuseTestBuild(site("null")), /isn't an object/);
});

const cli = (...dirs) => spawnSync(process.execPath, [join(here, "refuse-test-build.mjs"), ...dirs], { encoding: "utf8" });
test("the command: every dir given checked; exit 1, saying which and why, on a test build; no dir is a usage error", () => {
  const good = site({ ...BUILT, testHooks: false }), bad = site({ ...BUILT, testHooks: true });
  const ok = cli(good, site(BUILT));
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /not a test build/);
  const no = cli(good, bad);
  assert.equal(no.status, 1);
  assert.ok(no.stderr.includes(join(bad, "version.json")), no.stderr);
  assert.match(no.stderr, /^FAILED: .*testHooks true/m);
  assert.equal(cli().status, 1);
});

test("the command run through a symlink checks too: a linked checkout, a linked script", () => {
  const bad = site({ ...BUILT, testHooks: true }), links = tmp();
  symlinkSync(here, join(links, "deploy"));
  symlinkSync(join(here, "refuse-test-build.mjs"), join(links, "refuse.mjs"));
  for (const p of [join(links, "deploy", "refuse-test-build.mjs"), join(links, "refuse.mjs")]) {
    const r = spawnSync(process.execPath, [p, bad], { encoding: "utf8" });
    assert.equal(r.status, 1, `${p}: ${r.stdout}`);
    assert.match(r.stderr, /testHooks true/);
  }
});

// ---- check-artifact.mjs: an artifact as build-release.sh makes it, with the real build's DEV Build Output (the
// fixture test-deploy.mjs checks the control data of) as both DEV's and PROD's, each with the site's version.json
const FIX = join(here, "fixtures", "dev-output");
// (a repository with two commits, one with the payments Worker's folder and one without: either can be the one deployed)
const REPO = tmp();
const git = (...a) => { const r = spawnSync("git", ["-C", REPO, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
git("init", "-q");
put(REPO, "web/cloud/site/a", "a"); git("add", "."); git("commit", "-qm", "without");
const C = git("rev-parse", "HEAD");
put(REPO, "web/cloud/pay/a", "a"); git("add", "."); git("commit", "-qm", "with");
const PAID = git("rev-parse", "HEAD");
const K = "e".repeat(40), ID = "0123456789abcdef0123", RUN = 7;
const DEVCFG = "dev/output/v0/workers/default/worker.config.json";
const ASSETS = (mode) => `${mode}/output/v0/workers/default/assets/version.json`;
/** `pay`: the payments Worker's settings, for a commit that has it */
function artifact(dev, prod, pay, more = [], cloud = pay ? PAID : C, inner = pay ? { pay: "built" } : {}) {
  const root = tmp();
  if (pay) put(root, "pay-prod/output/v0/workers/default/worker.config.json", JSON.stringify(pay));
  if (pay) for (const f of ["bundle/index.js", ...more]) put(root, `pay-prod/output/v0/workers/default/${f}`, "x");
  if (pay) put(root, "pay-dev/output/v0/config.json", "{}");
  for (const mode of ["dev", "prod"]) cpSync(FIX, join(root, mode, "output"), { recursive: true });
  put(root, ASSETS("dev"), JSON.stringify(dev));
  put(root, ASSETS("prod"), JSON.stringify(prod));
  put(root, `engine/${ID}/manifest.json`, "{}");
  const after = createHash("sha256").update(readFileSync(join(root, DEVCFG))).digest("hex");
  writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { inner, cloud, core: K, engine: ID, runId: RUN, transforms: [{ name: "stripDomains", file: DEVCFG, before: "b".repeat(64), after }] })));
  return root;
}
/** `cloud`: the commit deployed; `out`: the one checked out */
const check = (root, cloud = C, out = cloud, ...to) => {
  git("checkout", "-q", out);
  return spawnSync(process.execPath, [join(here, "check-artifact.mjs"), root, cloud, K, String(RUN), ...to], { encoding: "utf8", cwd: REPO });
};

test("check-artifact: a release build's artifact passes, saying it isn't a test build", () => {
  const r = check(artifact({ ...BUILT, testHooks: false }, { ...BUILT, testHooks: false }));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /artifact OK: .*not a test build/);
  const before = check(artifact(BUILT, BUILT));
  assert.equal(before.status, 0, before.stderr);
});

test("check-artifact: the payments Worker, when the artifact has it, has no address of its own", () => {
  const b = { ...BUILT, testHooks: false }, pay = { name: "sagebrush-pay", compatibilityDate: "2026-10-01", workersDev: false, previewUrls: false, env: {}, manifest: {} };
  const r = check(artifact(b, b, pay), PAID); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /; sagebrush-pay: no address\n$/);
  assert.doesNotMatch(check(artifact(b, b)).stdout, /sagebrush-pay/);
  for (const x of [{ workersDev: true }, { workersDev: undefined }, { previewUrls: undefined }, { domains: ["pay.example"] }, { routes: ["pay.example/*"] }, { name: "sagebrush-site" }, { assets: {} }, { env: { A: { type: "assets" } } }]) {
    const no = check(artifact(b, b, { ...pay, ...x }), PAID); assert.equal(no.status, 1, JSON.stringify(x)); assert.match(no.stderr, /^FAILED: sagebrush-pay: /m);
  }
  // (files cf would take for static ones, though the settings don't name them)
  for (const f of ["assets/index.html", "other.json"]) { const no = check(artifact(b, b, pay, [f]), PAID); assert.equal(no.status, 1, f); assert.match(no.stderr, /^FAILED: sagebrush-pay: its Build Output holds more/m); }
});

test("check-artifact: the payments Worker is in the artifact exactly when the commit deployed has it, whichever is checked out", () => {
  const b = { ...BUILT, testHooks: false }, pay = { name: "sagebrush-pay", compatibilityDate: "2026-10-01", workersDev: false, previewUrls: false, env: {}, manifest: {} };
  for (const out of [C, PAID]) {
    for (const [root, cloud] of [[artifact(b, b), C], [artifact(b, b, pay), PAID]]) { const r = check(root, cloud, out); assert.equal(r.status, 0, r.stderr); }
    for (const [root, cloud, says] of [[artifact(b, b, undefined, [], PAID), PAID, /the commit has web\/cloud\/pay, and the artifact no pay-prod\//], [artifact(b, b, pay, [], C), C, /the artifact has pay-prod\/, and the commit no web\/cloud\/pay/]]) {
      const no = check(root, cloud, out); assert.equal(no.status, 1); assert.match(no.stderr, says);
    }
  }
  // (its build failed: DEV goes on without it, PROD refuses the release; never where nothing says that it failed, or where the output is there all the same)
  const failed = artifact(b, b, undefined, [], PAID, { pay: "failed" }), goes = check(failed, PAID, PAID, "dev"), stays = check(failed, PAID);
  assert.equal(goes.status, 0, goes.stderr); assert.equal(stays.status, 1); assert.match(stays.stderr, /the build of web\/cloud\/pay failed: this release isn't for PROD/);
  assert.equal(check(artifact(b, b, undefined, [], PAID), PAID, PAID, "dev").status, 1);
  const both = check(artifact(b, b, pay, [], PAID, { pay: "failed" }), PAID, PAID, "dev"); assert.equal(both.status, 1); assert.match(both.stderr, /inner has pay as failed, but pay-prod\/ is there/);
  assert.equal(check(failed, PAID, PAID, "prod").status, 1);
  // (a commit that isn't there, something else's number, a branch's name, none: never taken for one without the folder)
  for (const cloud of ["d".repeat(40), git("rev-parse", `${C}^{tree}`)]) { const no = check(artifact(b, b, undefined, [], cloud), cloud, C); assert.equal(no.status, 1); assert.match(no.stderr, /^FAILED: the commit [0-9a-f]{40} can't be read here: /m); }
  for (const cloud of ["HEAD", ""]) { const no = check(artifact(b, b), cloud, C); assert.equal(no.status, 1, cloud); assert.match(no.stderr, /^FAILED: /m); }
  // (git itself failing)
  const no = spawnSync(process.execPath, [join(here, "check-artifact.mjs"), artifact(b, b), C, K, String(RUN)], { encoding: "utf8", cwd: tmp() });
  assert.equal(no.status, 1); assert.match(no.stderr, /can't be read here/);
});

test("check-artifact: a test build's assets, in DEV's output or in PROD's, are refused before anything is used", () => {
  for (const [dev, prod, mode] of [[true, false, "dev"], [false, true, "prod"]]) {
    const r = check(artifact({ ...BUILT, testHooks: dev }, { ...BUILT, testHooks: prod }));
    assert.equal(r.status, 1, r.stdout);
    assert.ok(r.stderr.includes(join(mode, "output", "v0", "workers", "default", "assets", "version.json")), r.stderr);
    assert.match(r.stderr, /^FAILED: .*testHooks true.*never deployed/m);
    assert.doesNotMatch(r.stdout, /artifact OK/);
  }
  const none = artifact(BUILT, BUILT);
  rmSync(join(none, ASSETS("prod")));
  writeFileSync(join(none, "MANIFEST.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(none, "MANIFEST.json"), "utf8")), files: Object.fromEntries(Object.entries(JSON.parse(readFileSync(join(none, "MANIFEST.json"), "utf8")).files).filter(([f]) => f !== ASSETS("prod"))) }));
  const r = check(none);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /version\.json isn't there/);
});
