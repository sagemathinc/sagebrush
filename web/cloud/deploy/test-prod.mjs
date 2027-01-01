// ci: web-sync.11 order=45
// The PROD promotion's order rule (prod.mjs order): PROD never goes back; equal only for the same commit, a retry.
//   node --test web/cloud/deploy/test-prod.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { order, floor, artifactFloor, verifyServed } from "./prod.mjs";
import { artifactRules, policyFor, RULE_PAGES } from "./page-rules.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const S = (c) => c.repeat(40);
const M = S("a"), OLD = S("b");
const rec = (o) => ({ cloud: OLD, core: OLD, n: 80, state: "success", ...o });
test("prod order: the first deploy, or an n above PROD's last success, passes", () => {
  assert.equal(order([], { n: 90, core: M }, M).ok, true);
  assert.equal(order([rec({})], { n: 90, core: M }, M).ok, true);
  // (a failure record is never the last deploy)
  assert.equal(order([rec({ n: 95, state: "failure" }), rec({})], { n: 90, core: M }, M).ok, true);
});
test("prod order: below PROD's n, or equal for another commit, refused; equal for the same commit is a retry", () => {
  assert.match(order([rec({})], { n: 70, core: M }, M).reason, /never goes back/);
  assert.match(order([rec({})], { n: 80, core: M }, M).reason, /isn't above PROD's n80/);
  assert.equal(order([rec({ cloud: M, core: M })], { n: 80, core: M }, M).ok, true);
});
test("prod order: a release that isn't the commit's, or isn't a release, refused", () => {
  assert.match(order([], { n: 90, core: OLD }, M).reason, /not aaaaaaaa's/);
  for (const r of [null, { n: 0, core: M }, { n: 1.5, core: M }, { n: 9, core: "x" }]) assert.equal(order([], r, M).ok, false, JSON.stringify(r));
});
test("prod floor: the artifact's registry pruned at or below PROD's C passes; above it (DEV raised C first) refused", () => {
  assert.equal(floor(0, 0).ok, true);
  assert.equal(floor(40, 50).ok, true);
  assert.equal(floor(50, 50).ok, true);
  assert.match(floor(60, 50).reason, /above PROD's C 50: PROD would refuse its own clients from n50 to n59/);
  assert.equal(floor(51, 50).ok, false, "one above");
  for (const [b, p] of [[null, 0], [-1, 0], [0, null], [1.5, 2]]) assert.equal(floor(b, p).ok, false, JSON.stringify([b, p]));
});
test("prod floor: FLOOR.json counts only as the artifact's MANIFEST lists it", () => {
  const d = mkdtempSync(join(tmpdir(), "floor-"));
  try {
    const put = (text, listed = text) => {
      writeFileSync(join(d, "FLOOR.json"), text);
      writeFileSync(join(d, "MANIFEST.json"), JSON.stringify({ files: listed === null ? {} : { "FLOOR.json": { size: Buffer.byteLength(listed), sha256: createHash("sha256").update(listed).digest("hex") } } }));
    };
    put('{"compat":3}\n');
    assert.equal(artifactFloor(d), 3);
    put('{"compat":0}\n', '{"compat":3}\n');
    assert.equal(artifactFloor(d), null, "edited after the MANIFEST");
    put('{"compat":3}\n', null);
    assert.equal(artifactFloor(d), null, "not in the MANIFEST");
    put('{"compat":3,"x":1}\n');
    assert.equal(artifactFloor(d), null, "another shape");
    assert.equal(floor(artifactFloor(d), 5).ok, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
const HEADERS = "prod/output/v0/workers/default/assets/_headers";
const RULES = "/*\n  X-Content-Type-Options: nosniff\n# pages\n/\n  Content-Security-Policy: default-src 'self'\n/frame/*\n  Content-Security-Policy: default-src 'none'; frame-ancestors *\n  X-A: 1\n/runner/*\n  Cache-Control: no-cache\n  Content-Security-Policy: default-src 'none'; connect-src 'none'\n";
// (what RULES gives each page, written out: not by policyFor)
const WANT = { "/": "default-src 'self'", "/runner/": "default-src 'none'; connect-src 'none'", "/frame/board/": "default-src 'none'; frame-ancestors *" };
test("a page's policy in a _headers text: the one rule that matches; two, or one taken away and set again, is none", () => {
  assert.deepEqual(Object.keys(WANT), RULE_PAGES);
  for (const [page, want] of Object.entries(WANT)) assert.equal(policyFor(RULES, page), want);
  assert.equal(policyFor(RULES, "/other"), null);
  const all = "/*\n  Content-Security-Policy: default-src 'self'\n";
  assert.equal(policyFor(all, "/runner/"), "default-src 'self'");
  assert.equal(policyFor(all + "/runner/*\n  Content-Security-Policy: default-src 'none'\n", "/runner/"), null);
  assert.equal(policyFor(all + "/runner/*\n  ! Content-Security-Policy\n  Content-Security-Policy: default-src 'none'\n", "/runner/"), null);
});
test("the pages whose rules are read are pages the build writes: an address without one would answer 404 after every deploy", () => {
  const build = readFileSync(new URL("../../build.ts", import.meta.url), "utf8");
  for (const p of RULE_PAGES) {
    const parts = ["DIST", ...p.split("/").filter(Boolean).map((x) => JSON.stringify(x)), '"index.html"'].join(", ");
    assert.ok(build.includes(`join(${parts})`), `${p}: web/build.ts writes no join(${parts})`);
  }
});
test("prod verify: a place that still answers with the old version is asked again, for up to 2 minutes; an answer that stays wrong fails", async () => {
  const d = mkdtempSync(join(tmpdir(), "served-"));
  try {
    const release = { n: 90, core: M }, stamp = { ...release, built: "2026-12-28T09:00:00.000Z" }, old = { n: 80, core: OLD, built: "2026-12-27T09:00:00.000Z" };
    const put = (o) => {
      const texts = { "RELEASE.json": JSON.stringify(release), "STAMP.json": JSON.stringify(o), [HEADERS]: rulesText };
      mkdirSync(join(d, HEADERS, ".."), { recursive: true });
      for (const [f, text] of Object.entries(texts)) writeFileSync(join(d, f), text);
      writeFileSync(join(d, "MANIFEST.json"), JSON.stringify({ cloud: M, core: M, files: Object.fromEntries(Object.entries(texts).map(([f, text]) => [f, { size: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex") }])) }));
    };
    let rulesText = RULES;
    put(stamp);
    // (what PROD says at a time in seconds: the n of its floors and its stamp; the waiting is counted, not done)
    // (rule: the policy a page comes with at that time, as the artifact's file gives it unless a row says otherwise)
    const served = async (says, rule = (path) => WANT[path]) => {
      let t = 0, reads = 0;
      const answer = (b) => ({ status: 200, json: async () => b, text: async () => JSON.stringify(b) });
      const get = async (url) => {
        const [n, version] = says(t / 1000);
        if (new URL(url).origin !== "https://sagebrush.space") throw new Error(`not PROD: ${url}`);
        if (new URL(url).pathname === "/api/version") return answer(version);
        if (RULE_PAGES.includes(new URL(url).pathname)) { const csp = rule(new URL(url).pathname, t / 1000); return new Response("<!doctype html>", { status: 200, headers: csp === null ? {} : { "content-security-policy": csp } }); }
        reads++;
        return answer({ compat: 0, reload: 0, reload_effective: 0, served: n });
      };
      const v = await verifyServed(d, get, { sleep: async (ms) => { t += ms; }, now: () => t });
      return { ...v, reads, seconds: t / 1000 };
    };
    let v = await served(() => [90, stamp]);
    assert.deepEqual([v.ok, v.reads], [true, 2], "right from the start: two reads");
    v = await served((s) => (s < 100 ? [80, old] : [90, stamp]));
    assert.ok(v.ok && v.seconds >= 100 && v.seconds < 120, `late with the whole version: ${v.reason}`);
    v = await served((s) => [90, s < 60 ? old : stamp]);
    assert.ok(v.ok && v.seconds >= 60, `late with the stamp only: ${v.reason}`);
    v = await served((s) => (s === 5 ? [80, old] : [90, stamp]));
    assert.ok(v.ok && v.seconds >= 10, "a right answer, then an old one: not settled yet");
    for (const [says, why] of [[() => [80, old], /PROD serves n80, not the artifact's n90/], [() => [90, old], /\/api\/version is .*, not the artifact's/], [() => [90, null], /\/api\/version is null/]]) {
      v = await served(says);
      assert.equal(v.ok, false);
      assert.match(v.reason, why);
      assert.match(v.reason, /^still wrong after \d+ s, \d+ reads; /);
      assert.ok(v.seconds >= 110 && v.seconds <= 120, `asked for about two minutes: ${v.seconds} s`);
    }
    // (its three pages come with the artifact's rules: late is waited for, and one that stays without them, or has others, fails)
    const right = (path) => WANT[path], both = () => [90, stamp];
    v = await served(both, (path, s) => (path === "/runner/" && s < 60 ? null : right(path)));
    assert.ok(v.ok && v.seconds >= 60, `late with one page's rules: ${v.reason}`);
    for (const page of RULE_PAGES) for (const [other, why] of [[null, "came without its rules"], ["default-src *", "came with other rules than the artifact's"], [right(page) + "; img-src *", "came with other rules"]]) {
      v = await served(both, (path) => (path === page ? other : right(path)));
      assert.ok(!v.ok && v.reason.includes(`PROD's ${page} ${why}`) && v.seconds >= 110 && v.seconds <= 120, v.reason);
      assert.equal(v.reason.split("PROD's ").length, 2, "only the page that's wrong is named");
    }
    // (an artifact whose own file gives one of them no policy, or two: PROD isn't asked)
    for (const text of ["/*\n  X-A: 1\n", RULES.replace("/frame/*", "/framed/*"), RULES + "/runner/index.html\n  X-A: 1\n/*\n  Content-Security-Policy: default-src 'none'\n"]) {
      rulesText = text; put(stamp);
      v = await served(both);
      assert.deepEqual([v.ok, v.reads], [false, 0]);
      assert.match(v.reason, /^the artifact's _headers doesn't give \/.* one policy$/);
    }
    rulesText = RULES; put(stamp);
    writeFileSync(join(d, HEADERS), RULES + "\n");
    assert.deepEqual(artifactRules(d), { ok: false, reason: "_headers isn't the one the artifact's MANIFEST lists" });
    // (an artifact that isn't whole is refused at once, and PROD isn't asked)
    put({ ...stamp, n: 91 });
    v = await served(() => [90, stamp]);
    assert.deepEqual([v.ok, v.reads, v.reason], [false, 0, "STAMP.json isn't the artifact's release"]);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("prod success record: database_read is true only when this run read every database's list, before and after, and found it right", () => {
  const d = mkdtempSync(join(tmpdir(), "record-"));
  try {
    const release = JSON.stringify({ n: 90, core: M }), art = join(d, "release"), d1 = join(d, "d1");
    mkdirSync(art);
    writeFileSync(join(art, "RELEASE.json"), release);
    writeFileSync(join(art, "MANIFEST.json"), JSON.stringify({ cloud: M, core: M, engine: "e1", files: { "RELEASE.json": { size: Buffer.byteLength(release), sha256: createHash("sha256").update(release).digest("hex") } } }));
    const payload = (RUNNER_TEMP = d) => {
      const r = spawnSync(process.execPath, [new URL("./prod.mjs", import.meta.url).pathname, "payload", art, "7", "8"], { encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP } });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    };
    const { manifest_sha256, ...none } = payload();
    assert.deepEqual(none, { cloud: M, core: M, n: 90, engine: "e1", dev_run_id: "7", run_id: "8", database_read: false }, "no step ran");
    assert.match(manifest_sha256, /^[0-9a-f]{64}$/);
    mkdirSync(d1);
    const mark = (...names) => { for (const n of names) writeFileSync(join(d1, `${n}.ok`), ""); };
    writeFileSync(join(d1, "plan.json"), JSON.stringify({ mode: "prod", named: {} }));
    mark("share-before", "share-after");
    assert.equal(payload().database_read, false, "nothing planned");
    writeFileSync(join(d1, "plan.json"), JSON.stringify({ mode: "prod", named: { share: [], fleet: [] } }));
    mark("fleet-before");
    assert.equal(payload().database_read, false, "one list not read after");
    mark("fleet-after");
    assert.equal(payload().database_read, true);
    assert.equal(payload("").database_read, false, "no folder of the run");
    writeFileSync(join(d1, "plan.json"), "{");
    assert.equal(payload().database_read, false, "a plan that can't be read");
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("prod failure record: a failed record after a verified deploy says PROD runs it; a failed deploy step, unknown; earlier, not deployed", () => {
  const run = (step) => JSON.parse(spawnSync(process.execPath, [new URL("./prod.mjs", import.meta.url).pathname, "failure", "a".repeat(40), step, "x"], { encoding: "utf8" }).stdout).deployed;
  assert.deepEqual(["record-success", "cf-deploy-site", "cf-deploy-files", "verify", "check-artifact", "npm-ci"].map(run), ["true", "unknown", "unknown", "unknown", "false", "false"]);
});
test("engine-check's CLI: DEV's site, or PROD's only with --present (cloud-prod.yml's evidence job); any other site refused", () => {
  const cli = (site, flag) => spawnSync(process.execPath, [new URL("./engine-check.mjs", import.meta.url).pathname, site, "/nonexistent/manifest.json", ...(flag ? [flag] : [])], { encoding: "utf8" });
  const refused = (r) => r.status === 1 && /this check is for the DEV site/.test(r.stderr);
  assert.equal(refused(cli("https://sagebrush.space")), true);
  assert.equal(refused(cli("https://evil.example", "--present")), true);
  assert.equal(refused(cli("https://sagebrush.space.evil.example", "--present")), true);
  // (accepted: it gets as far as reading the manifest, which isn't there)
  for (const [site, flag] of [["https://sagebrush.space", "--present"], ["https://dev.sagebrush.space", "--present"], ["https://dev.sagebrush.space"]]) {
    const r = cli(site, flag);
    assert.notEqual(r.status, 0);
    assert.equal(/this check is for the DEV site/.test(r.stderr), false, `${site} ${flag}: ${r.stderr}`);
    assert.match(r.stderr, /ENOENT/);
  }
});
