// ci: web-sync.11 order=45
// The PROD promotion's order rule (prod.mjs order): PROD never goes back; equal only for the same commit, a retry.
//   node --test web/cloud/deploy/test-prod.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { order, floor, artifactFloor } from "./prod.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
