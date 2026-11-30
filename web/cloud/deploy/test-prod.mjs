// ci: web-sync.11 order=45
// The PROD promotion's order rule (prod.mjs order): PROD never goes back; equal only for the same commit, a retry.
//   node --test web/cloud/deploy/test-prod.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { order } from "./prod.mjs";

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
