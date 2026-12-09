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
  assert.match(step, /node -e 'let m = null; try \{ m = JSON\.parse\(process\.env\.MIGRATIONS \?\? ""\); \} catch \{\} if \(!Array\.isArray\(m\) \|\| !m\.length\) process\.exit\(1\)' \\\n\s+\|\| \{ echo "::error::no migrations named: this workflow only applies named files"; exit 1; \}/);
});

test("its own lock, and the no-cloud-prod-run guard before the bookmark and right before the apply", () => {
  assert.match(wf, /\nconcurrency:\n {2}group: cloud-prod-d1\n {2}cancel-in-progress: false\n/);
  assert.match(step, /c=\$\(GH_TOKEN="\$RUNS_TOKEN" gh api --paginate "repos\/\$GITHUB_REPOSITORY\/actions\/workflows\/cloud-prod\.yml\/runs\?per_page=100" --jq '\.workflow_runs\[\] \| select\(\.status != "completed"\) \| \.id' \| wc -l\)\n\s+\[ "\$c" = 0 \] \|\| \{/);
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
  assert.match(step, /node web\/cloud\/deploy\/d1-migrate\.mjs check "\$D" "\$db" "\$phase" "\$D\/\$db-\$phase\.out"/);
  assert.match(step, /node web\/cloud\/deploy\/scan-log\.mjs "\$out" "\$out\.err"; echo/);
  assert.match(step, /SCAN_NAMES: CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(step, /--mode dev/);
  // (every phase only for a database with named files: an unnamed one is never listed, as cf's list would create its
  //  migrations table there with no bookmark taken; PROD has no fleet database yet, so the shell test below can't reach it)
  assert.match(step, /for db in share fleet; do\n\s+# \(only a database with named files[^\n]*\n\s+\[ -d "\$D\/\$db-apply" \] \|\| continue\n\s+id=/);
  assert.doesNotMatch(step, /\$db\.id" \] \|\| continue/);
});

// The step's own shell, run as written (TESTS round 1 on #6162: the regexes above pinned a log name that collided with
// the apply dir, so no run could ever apply).  npx (cf) and gh are stand-ins on PATH that log each call; d1-migrate.mjs
// plan and check, scan-log.mjs and the config are the real ones, at this checkout.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

const script = (() => {
  const lines = step.split("\n");
  const at = lines.findIndex((l) => l === "        run: |");
  const out = [];
  for (const l of lines.slice(at + 1)) { if (l && !l.startsWith("          ")) break; out.push(l.slice(10)); }
  return out.join("\n");
})();
const F21 = "web/cloud/share/migrations/0021_admin_form_tokens.sql";
const SHA21 = createHash("sha256").update(readFileSync(ROOT + F21)).digest("hex");
const TOKEN = "fake-d1-token-0123456789";
// cf: bookmark, list (before: $LIST_BEFORE; after: $LIST_AFTER) and apply (logs the apply dir's files); gh: the count of
// active cloud-prod runs, $ACTIVE (call n: $ACTIVE_AT, when set, is the call that sees one); $FAIL: a call that fails
const NPX = `#!/bin/bash
echo "$*" >> "$CALLS"
case "$3 $4" in
  "time-travel get-bookmark") [ "$FAIL" = bookmark ] && exit 1; echo "bookmark 0000-x" ;;
  "migrations list") n=$(grep -c "migrations list" "$CALLS"); if [ "$n" = 1 ]; then echo "$LIST_BEFORE"; else echo "$LIST_AFTER"; fi; if [ "$LEAK" = 1 ]; then echo "$CLOUDFLARE_API_TOKEN"; fi ;;
  "migrations apply") [ "$FAIL" = apply ] && exit 1; echo "applied from: $(ls "\${@: -1}" | tr '\\n' ' ')" >> "$CALLS"; echo '[{"name":"0021_admin_form_tokens.sql"}]' ;;
esac`;
const GH = `#!/bin/bash
echo "gh" >> "$CALLS"
[ "$FAIL" = gh ] && { echo "HTTP 401" >&2; exit 1; }
n=$(grep -c "^gh$" "$CALLS")
# (--paginate: every page's matching ids, one per line; the active run sits on page 2, behind a full page of completed ones)
case " $* " in *" --paginate "*) ;; *) echo "not paginated" >&2; exit 1 ;; esac
if [ -n "$ACTIVE_AT" ] && [ "$n" = "$ACTIVE_AT" ]; then echo 4242; fi
exit 0`;
function runStep(env = {}) {
  const t = mkdtempSync(join(tmpdir(), "prod-d1-"));
  mkdirSync(join(t, "bin"));
  writeFileSync(join(t, "bin", "npx"), NPX); chmodSync(join(t, "bin", "npx"), 0o755);
  writeFileSync(join(t, "bin", "gh"), GH); chmodSync(join(t, "bin", "gh"), 0o755);
  const calls = join(t, "calls"); writeFileSync(calls, "");
  let rc = 0, out = "";
  try {
    out = execFileSync("bash", ["-c", script], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: {
      PATH: `${join(t, "bin")}:${process.env.PATH}`, RUNNER_TEMP: t, CALLS: calls, GITHUB_REPOSITORY: "o/r", RUNS_TOKEN: "x",
      CLOUDFLARE_API_TOKEN: TOKEN, SCAN_NAMES: "CLOUDFLARE_API_TOKEN",
      MIGRATIONS: JSON.stringify([{ name: F21, sha256: SHA21 }]),
      LIST_BEFORE: '[{"name":"0021_admin_form_tokens.sql"}]', LIST_AFTER: "[]", ...env } });
  } catch (e) { rc = e.status; out = `${e.stdout}${e.stderr}`; }
  const result = { rc, out, calls: readFileSync(calls, "utf8").trim().split("\n").filter(Boolean), t, leftLog: existsSync(join(t, "d1", "share-before.out")) };
  rmSync(t, { recursive: true, force: true });
  return result;
}
const cf = (r) => r.calls.filter((c) => c.startsWith("cf ")).map((c) => c.split(" ").slice(1, 4).join(" "));

test("the step as written: bookmark, list, apply (from a dir with only the named file), list []; exit 0", () => {
  const r = runStep();
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(cf(r), ["d1 time-travel get-bookmark", "d1 migrations list", "d1 migrations apply", "d1 migrations list"]);
  assert.ok(r.calls.includes("applied from: 0021_admin_form_tokens.sql "), r.calls.join("\n"));
  assert.match(r.out, /prod share before: ok[\s\S]*prod share apply: ok[\s\S]*prod share after: ok/);
});

test("the step as written: an active cloud-prod run at either guard, a failing gh, bookmark or apply: no apply, or nothing after it; fail closed", () => {
  for (const [env, want] of [[{ ACTIVE_AT: "1" }, []], [{ ACTIVE_AT: "2" }, ["d1 time-travel get-bookmark", "d1 migrations list"]], [{ FAIL: "gh" }, []], [{ FAIL: "bookmark" }, ["d1 time-travel get-bookmark"]], [{ FAIL: "apply" }, ["d1 time-travel get-bookmark", "d1 migrations list", "d1 migrations apply"]]]) {
    const r = runStep(env);
    assert.notEqual(r.rc, 0, JSON.stringify(env));
    assert.deepEqual(cf(r), want, JSON.stringify(env));
  }
  // (PROD's pending list not exactly the named file, before: no apply; a pending file left after: refused)
  for (const LIST_BEFORE of ["[]", '[{"name":"0021_admin_form_tokens.sql"},{"name":"0022_x.sql"}]']) assert.deepEqual(cf(runStep({ LIST_BEFORE })), ["d1 time-travel get-bookmark", "d1 migrations list"], LIST_BEFORE);
  assert.notEqual(runStep({ LIST_AFTER: '[{"name":"0021_admin_form_tokens.sql"}]' }).rc, 0);
});

test("the step as written: nothing named (blank, [], or whitespace JSON.parse refuses) is refused before any call; the token in cf's output is never printed", () => {
  for (const MIGRATIONS of ["", "[]", " ", " ", "﻿", "null", "{}"]) {
    const r = runStep({ MIGRATIONS });
    assert.equal(r.rc, 1, JSON.stringify(MIGRATIONS));
    assert.match(r.out, /no migrations named: this workflow only applies named files/);
    assert.deepEqual(r.calls, [], JSON.stringify(MIGRATIONS));
  }
  const r = runStep({ LEAK: "1" });
  assert.notEqual(r.rc, 0);
  assert.ok(!r.out.includes(TOKEN));
  assert.ok(!r.leftLog, "the log holding the token is deleted");
});
