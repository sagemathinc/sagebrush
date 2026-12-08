// ci: web-sync.11 order=49
// cloud-prod-d1.yml: PROD's D1 migrations alone.  Pins what makes it safe to approve: dispatch on master only, Environment
// prod, no Worker deploy, a required non-empty migrations input, the read-only bookmark before any list or apply, its own
// concurrency group with a no-cloud-prod-run guard before the bookmark and right before the apply, d1-migrate.mjs in mode
// prod for every check, the token only in the D1 step, and every cf output scanned.
//   node --test web/cloud/deploy/test-prod-d1.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const wf = readFileSync(ROOT + ".github/workflows/cloud-prod-d1.yml", "utf8");
const step = wf.slice(wf.indexOf("- name: PROD's D1 migrations"));

test("dispatch only, master only, Environment prod, read permissions only", () => {
  assert.match(wf, /\non:\n {2}workflow_dispatch:\n/);
  assert.doesNotMatch(wf, /\n {2}(push|pull_request|pull_request_target|schedule|workflow_run):/);
  assert.match(wf, /\n {4}if: github\.ref == 'refs\/heads\/master'\n/);
  assert.match(wf, /\n {4}environment: prod\n/);
  assert.match(wf, /\npermissions: \{\}\n/);
  assert.match(wf, /\n {4}permissions:\n {6}contents: read\n {6}actions: read\n {4}steps:/);
  assert.doesNotMatch(wf, /: write\b/);
});

test("no Worker deploy and no other secret: D1 only", () => {
  assert.doesNotMatch(wf, /cf deploy|wrangler|--prebuilt|download-artifact/);
  assert.deepEqual([...wf.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]), ["CF_PROD_D1_TOKEN"]);
  assert.ok(wf.indexOf("secrets.CF_PROD_D1_TOKEN") > wf.indexOf("- name: PROD's D1 migrations"), "the token only in the D1 step");
});

test("the migrations input is required, and empty is refused", () => {
  assert.match(wf, /\n {6}migrations:\n(?: {8}.*\n)* {8}required: true\n/);
  assert.match(step, /if \[ -z "\$M" \] \|\| \[ "\$M" = "\[\]" \]; then echo "::error::no migrations named: this workflow only applies named files"; exit 1; fi/);
});

test("its own lock, and the no-cloud-prod-run guard before the bookmark and right before the apply", () => {
  assert.match(wf, /\nconcurrency:\n {2}group: cloud-prod-d1\n {2}cancel-in-progress: false\n/);
  assert.match(step, /for s in queued in_progress waiting requested pending; do\n\s+c=\$\(GH_TOKEN="\$RUNS_TOKEN" gh api "repos\/\$GITHUB_REPOSITORY\/actions\/workflows\/cloud-prod\.yml\/runs\?status=\$s&per_page=1" --jq \.total_count\)\n\s+\[ "\$c" = 0 \] \|\| \{/);
  const at = (x) => step.indexOf(x);
  assert.ok(at("d1-migrate.mjs plan --mode prod") < at("\n          no_prod\n") && at("\n          no_prod\n") < at("get-bookmark"), "plan, then the guard, then the bookmark");
  assert.match(step, /\[ "\$phase" = apply \] && no_prod\n/);
});

test("the bookmark of each named database is taken, read-only, before any list or apply", () => {
  const at = (x) => step.indexOf(x);
  assert.ok(at("d1 time-travel get-bookmark") > 0 && at("d1 time-travel get-bookmark") < at("for phase in before apply after"));
  assert.doesNotMatch(step, /time-travel restore/);
});

test("every phase checked by d1-migrate.mjs (mode prod), fail closed, and every cf output scanned before printing", () => {
  assert.match(step, /set -euo pipefail\n/);
  assert.match(step, /node web\/cloud\/deploy\/d1-migrate\.mjs check "\$D" "\$db" "\$phase" "\$D\/\$db-\$phase"/);
  assert.match(step, /node web\/cloud\/deploy\/scan-log\.mjs "\$out" "\$out\.err"; echo/);
  assert.match(step, /SCAN_NAMES: CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(step, /--mode dev/);
});
